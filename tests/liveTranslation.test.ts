import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PolyphaseFirResampler,
  TARGET_SAMPLE_RATE,
  downmixToMono,
  resampleMonoTo16k,
  validateResampledPcm16k,
} from '../src/services/audioResampler';
import { AdaptiveEnergyVad } from '../src/services/liveVad';
import {
  BoundedLiveTranslationQueue,
  DEFAULT_MAX_PENDING_COUNT,
  DEFAULT_MAX_PENDING_DURATION_MS,
} from '../src/services/liveTranslationQueue';
import { classifyMicrophoneError } from '../src/services/micPermissionDiagnostics';

function generateSine(freqHz: number, sampleRate: number, durationSec: number, amplitude = 0.5): Float32Array {
  const count = Math.round(sampleRate * durationSec);
  const out = new Float32Array(count);
  const angular = 2 * Math.PI * freqHz;
  for (let i = 0; i < count; i++) {
    out[i] = amplitude * Math.sin((angular * i) / sampleRate);
  }
  return out;
}

function computeRms(samples: Float32Array, start = 0, end = samples.length): number {
  const len = Math.max(0, end - start);
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = start; i < end; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / len);
}

function computeToneMagnitudeAtFreq(
  samples: Float32Array,
  sampleRate: number,
  targetFreqHz: number,
  start = 0,
  end = samples.length
): number {
  const len = Math.max(0, end - start);
  if (len === 0) return 0;
  let re = 0;
  let im = 0;
  const omega = (2 * Math.PI * targetFreqHz) / sampleRate;
  for (let i = 0; i < len; i++) {
    const s = samples[start + i];
    const angle = omega * i;
    re += s * Math.cos(angle);
    im -= s * Math.sin(angle);
  }
  return (2 * Math.hypot(re, im)) / len;
}

test('PolyphaseFirResampler converts 48 kHz and 44.1 kHz to exact 16 kHz sample counts and preserves 1 kHz tone', () => {
  const tone48 = generateSine(1000, 48000, 1.0, 0.5);
  const out48 = resampleMonoTo16k(tone48, 48000);
  assert.equal(out48.length, 16000);

  // Skip filter edge transient (first/last 500 samples)
  const inRms48 = computeRms(tone48);
  const outRms48 = computeRms(out48, 500, out48.length - 500);
  assert.ok(outRms48 / inRms48 > 0.92, `Expected 1 kHz passband preservation at 48k, got ratio ${outRms48 / inRms48}`);

  const mag1k = computeToneMagnitudeAtFreq(out48, TARGET_SAMPLE_RATE, 1000, 500, out48.length - 500);
  assert.ok(mag1k > 0.45, `Expected strong 1 kHz component (~0.5), got ${mag1k}`);

  const tone441 = generateSine(1000, 44100, 1.0, 0.5);
  const out441 = resampleMonoTo16k(tone441, 44100);
  assert.equal(out441.length, 16000);
  const outRms441 = computeRms(out441, 500, out441.length - 500);
  assert.ok(outRms441 / computeRms(tone441) > 0.92, 'Expected 1 kHz passband preservation at 44.1k');
});

test('PolyphaseFirResampler attenuates above-Nyquist 12 kHz tone by > 40 dB during 48 kHz -> 16 kHz decimation', () => {
  const aliasTone = generateSine(12000, 48000, 1.0, 0.8);
  const out = resampleMonoTo16k(aliasTone, 48000);

  const inRms = computeRms(aliasTone);
  const outRms = computeRms(out, 500, out.length - 500);
  const attenuationDb = 20 * Math.log10(Math.max(outRms, 1e-12) / inRms);

  assert.ok(
    attenuationDb < -40,
    `Expected > 40 dB antialiasing attenuation for 12 kHz tone, got ${attenuationDb.toFixed(2)} dB`
  );
});

test('PolyphaseFirResampler streaming chunked processing matches single-shot resampling seamlessly', () => {
  const signal = generateSine(440, 48000, 0.8, 0.6);
  const singleShot = resampleMonoTo16k(signal, 48000);

  const streaming = new PolyphaseFirResampler(48000, TARGET_SAMPLE_RATE);
  const parts: Float32Array[] = [];
  for (let offset = 0; offset < signal.length; offset += 1024) {
    const chunk = signal.subarray(offset, Math.min(signal.length, offset + 1024));
    const out = streaming.process(chunk);
    if (out.length > 0) parts.push(out);
  }
  const tail = streaming.flush();
  if (tail.length > 0) parts.push(tail);

  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  assert.equal(totalLen, singleShot.length);

  const stitched = new Float32Array(totalLen);
  let pos = 0;
  for (const part of parts) {
    stitched.set(part, pos);
    pos += part.length;
  }

  let maxDiff = 0;
  for (let i = 0; i < stitched.length; i++) {
    const d = Math.abs(stitched[i] - singleShot[i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.ok(maxDiff < 1e-6, `Expected streaming parity with single-shot, maxDiff=${maxDiff}`);
});

test('downmixToMono and validateResampledPcm16k sanitize stereo channels and reject invalid PCM', () => {
  const left = new Float32Array([0.4, -0.2, Number.NaN, 0.8]);
  const right = new Float32Array([0.2, 0.6, 0.5, Number.POSITIVE_INFINITY]);
  const mono = downmixToMono([left, right]);

  assert.ok(Math.abs(mono[0] - 0.3) < 1e-6);
  assert.ok(Math.abs(mono[1] - 0.2) < 1e-6);
  assert.ok(Math.abs(mono[2] - 0.25) < 1e-6);
  assert.ok(Math.abs(mono[3] - 0.4) < 1e-6);

  const valid = validateResampledPcm16k(mono, TARGET_SAMPLE_RATE);
  assert.equal(valid.valid, true);
  assert.equal(valid.sampleCount, 4);

  const badRate = validateResampledPcm16k(mono, 48000);
  assert.equal(badRate.valid, false);

  const badSamples = validateResampledPcm16k(new Float32Array([0.1, Number.NaN, 0.2]), TARGET_SAMPLE_RATE);
  assert.equal(badSamples.valid, false);
  assert.equal(badSamples.nonFiniteCount, 1);
});

test('AdaptiveEnergyVad captures speech with pre-buffer, ignores brief clicks, and closes on 700 ms pause', () => {
  const vad = new AdaptiveEnergyVad();

  // Brief 60 ms click spike should NOT emit a segment
  const click = new Float32Array([
    ...new Float32Array(16000 * 0.3),
    ...generateSine(1000, 16000, 0.06, 0.25),
    ...new Float32Array(16000 * 1.0),
  ]);
  const clickSegments = vad.pushSamples(click, 1000);
  assert.equal(clickSegments.length, 0);

  vad.reset();

  // 500 ms silence -> 900 ms voice -> 900 ms silence
  const leadSilence = new Float32Array(16000 * 0.5);
  const voice = generateSine(300, 16000, 0.9, 0.18);
  const trailSilence = new Float32Array(16000 * 0.9);
  const utterance = new Float32Array(leadSilence.length + voice.length + trailSilence.length);
  utterance.set(leadSilence, 0);
  utterance.set(voice, leadSilence.length);
  utterance.set(trailSilence, leadSilence.length + voice.length);

  const segments = vad.pushSamples(utterance, 5000);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].splitReason, 'silence');
  assert.ok(
    segments[0].durationMs >= 1000 && segments[0].durationMs <= 1450,
    `Expected pre-buffered & silence-trimmed duration (~1150-1350ms), got ${segments[0].durationMs} ms`
  );
  assert.ok(segments[0].voicedMs >= 840);
});

test('AdaptiveEnergyVad adapts noise floor, respects hysteresis, splits at 18 s, and flushes partial speech', () => {
  const vad = new AdaptiveEnergyVad();

  // Steady low-level fan noise (0.015 amplitude sine ~ 0.0106 RMS) should adapt noise floor without triggering
  const steadyNoise = generateSine(120, 16000, 2.5, 0.015);
  const noiseSegments = vad.pushSamples(steadyNoise, 1000);
  assert.equal(noiseSegments.length, 0);
  const status = vad.getStatus();
  assert.ok(status.noiseFloorRms > 0.008, 'Expected noiseFloorRms to adapt upward under steady noise');
  assert.ok(status.startThreshold > status.continueThreshold, 'Expected hysteresis thresholds');

  vad.reset();

  // Continuous 20 s speech should auto-split at 18 s with max_duration, then emit remaining ~2s on flushPartial
  const longSpeech = generateSine(350, 16000, 20.0, 0.2);
  const longSegments = vad.pushSamples(longSpeech, 10_000);
  assert.equal(longSegments.length, 1);
  assert.equal(longSegments[0].splitReason, 'max_duration');
  assert.ok(longSegments[0].durationMs >= 17_900 && longSegments[0].durationMs <= 18_100);

  const flushed = vad.flushPartial(30_000);
  assert.ok(flushed !== null, 'Expected remaining active speech to flush on stop');
  assert.equal(flushed.splitReason, 'stop_flush');
  assert.ok(flushed.durationMs >= 2000, `Expected overlap + remaining ~2s, got ${flushed.durationMs} ms`);
});

test('BoundedLiveTranslationQueue enforces FIFO order, 3-item / 45 s capacity limits, clearPending, and latency metrics', async () => {
  const queue = new BoundedLiveTranslationQueue<{ label: string }>();
  assert.equal(queue.maxPendingCount, DEFAULT_MAX_PENDING_COUNT);
  assert.equal(queue.maxPendingDurationMs, DEFAULT_MAX_PENDING_DURATION_MS);

  const makeItem = (id: string, durationMs: number) => ({
    id,
    samples: new Float32Array(Math.round((durationMs / 1000) * 16000)),
    audioDurationMs: durationMs,
    capturedAt: 1000,
    meta: { label: id },
  });

  // 3 items accepted, 4th rejected due to maxPendingCount=3
  assert.equal(queue.enqueue(makeItem('a', 4000)).accepted, true);
  assert.equal(queue.enqueue(makeItem('b', 4000)).accepted, true);
  const third = queue.enqueue(makeItem('c', 4000));
  assert.equal(third.accepted, true);
  assert.equal(third.saturatedNow, true);

  const fourth = queue.enqueue(makeItem('d', 4000));
  assert.equal(fourth.accepted, false);
  assert.equal(fourth.saturatedNow, true);
  assert.equal(fourth.snapshot.rejectedCount, 1);
  assert.equal(fourth.snapshot.pendingCount, 3);

  // Dequeue FIFO order
  const firstOut = queue.dequeueNext();
  assert.equal(firstOut?.id, 'a');
  assert.equal(queue.getSnapshot().isProcessing, true);
  assert.equal(queue.dequeueNext(), null, 'Should not dequeue while item is still processing');

  queue.markFinished(400, 350);
  const secondOut = queue.dequeueNext();
  assert.equal(secondOut?.id, 'b');

  // Duration cap check (pending currently has 'c' = 4000ms; adding 42000ms exceeds 45000ms)
  const tooLong = queue.enqueue(makeItem('too-long', 42_000));
  assert.equal(tooLong.accepted, false);
  assert.equal(tooLong.snapshot.rejectedCount, 2);

  // Clear pending removes 'c', waitUntilIdle waits for active 'b' to finish
  const cleared = queue.clearPending();
  assert.equal(cleared, 1);
  assert.equal(queue.getSnapshot().pendingCount, 0);

  let drained = false;
  const idlePromise = queue.waitUntilIdle().then(() => {
    drained = true;
  });
  assert.equal(drained, false);
  queue.markFinished(600, 500);
  await idlePromise;
  assert.equal(drained, true);

  // Add more latencies to verify avg & p95
  queue.markFinished(800, 700);
  queue.markFinished(1000, 900);
  queue.markFinished(2000, 1800);
  const metrics = queue.getMetrics();
  assert.equal(metrics.completedCount, 5);
  assert.equal(metrics.lastLatencyMs, 2000);
  assert.equal(metrics.avgLatencyMs, 960);
  assert.equal(metrics.p95LatencyMs, 2000);

  queue.resetMetrics();
  const clearedMetrics = queue.getMetrics();
  assert.equal(clearedMetrics.completedCount, 0);
  assert.equal(clearedMetrics.avgLatencyMs, null);
  assert.equal(clearedMetrics.p95LatencyMs, null);
});

test('classifyMicrophoneError distinguishes iframe Permissions Policy blocks from user denial and device errors', () => {
  const policyBlocked = classifyMicrophoneError(
    Object.assign(new Error('Permission denied by permissions policy'), { name: 'NotAllowedError' }),
    { inIframe: true, policyAllowsMic: false }
  );
  assert.equal(policyBlocked.cause, 'iframe_policy');
  assert.ok(policyBlocked.message.includes('marco integrado'));

  const systemDenied = classifyMicrophoneError(
    Object.assign(new Error('Permission denied by system'), { name: 'NotAllowedError' }),
    { inIframe: true, policyAllowsMic: true }
  );
  assert.equal(systemDenied.cause, 'user_denied');
  assert.ok(systemDenied.message.includes('sistema operativo'));

  const iframeDenied = classifyMicrophoneError(
    Object.assign(new Error('Permission dismissed'), { name: 'NotAllowedError' }),
    { inIframe: true, policyAllowsMic: true, permissionState: 'prompt' }
  );
  assert.equal(iframeDenied.cause, 'user_denied');
  assert.ok(iframeDenied.message.includes('pestaña independiente'));

  const standaloneDenied = classifyMicrophoneError(
    Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
    { inIframe: false, policyAllowsMic: true }
  );
  assert.equal(standaloneDenied.cause, 'user_denied');
  assert.ok(standaloneDenied.message.includes('barra de direcciones'));

  const noDevice = classifyMicrophoneError(
    Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }),
    { inIframe: false, policyAllowsMic: true }
  );
  assert.equal(noDevice.cause, 'no_device');

  const inUse = classifyMicrophoneError(
    Object.assign(new Error('Could not start audio source'), { name: 'NotReadableError' }),
    { inIframe: false, policyAllowsMic: true }
  );
  assert.equal(inUse.cause, 'in_use');
});
