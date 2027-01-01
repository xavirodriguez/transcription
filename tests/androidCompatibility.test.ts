import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MINIMUM_PROFILE_MAX_AUDIO_SECONDS,
  computeSafeWasmThreads,
  recommendModelForDevice,
  shouldDeferSwReload,
} from '../src/services/deviceProfile';
import { isCachedEntryIncomplete } from '../src/services/cacheValidation';

test('recommendModelForDevice: Android 4 GB uses minimum profile with Whisper Tiny and hides Turbo', () => {
  const rec = recommendModelForDevice({
    userAgent: 'Mozilla/5.0 (Linux; Android 11; Pixel 4a) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
    deviceMemoryGb: 4,
    hardwareConcurrency: 8,
    webgpuAvailable: false,
    crossOriginIsolated: true,
  });

  assert.equal(rec.isAndroid, true);
  assert.equal(rec.isMobile, true);
  assert.equal(rec.tier, 'minimum');
  assert.equal(rec.recommendedModelId, 'onnx-community/whisper-tiny');
  assert.ok(rec.hiddenModelIds.includes('onnx-community/whisper-large-v3-turbo'));
  assert.equal(rec.maxAudioDurationSeconds, MINIMUM_PROFILE_MAX_AUDIO_SECONDS);
  assert.equal(rec.wasmThreadCap, 2);
  assert.match(rec.unverifiedNotice, /sin verificar/i);
});

test('recommendModelForDevice: Android 6 GB uses medium profile with Whisper Base', () => {
  const rec = recommendModelForDevice({
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A546B) Chrome/122.0.0.0 Mobile Safari/537.36',
    deviceMemoryGb: 6,
    hardwareConcurrency: 8,
    webgpuAvailable: false,
    crossOriginIsolated: true,
  });

  assert.equal(rec.tier, 'medium');
  assert.equal(rec.recommendedModelId, 'onnx-community/whisper-base');
  assert.ok(rec.hiddenModelIds.includes('onnx-community/whisper-large-v3-turbo'));
  assert.equal(rec.maxAudioDurationSeconds, null);
  assert.equal(rec.wasmThreadCap, 2);
});

test('recommendModelForDevice: Android >8 GB with WebGPU uses high profile with Base default and Turbo hidden', () => {
  const rec = recommendModelForDevice({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 9 Pro) Chrome/128.0.0.0 Mobile Safari/537.36',
    deviceMemoryGb: 12,
    hardwareConcurrency: 8,
    webgpuAvailable: true,
    crossOriginIsolated: true,
  });

  assert.equal(rec.tier, 'high');
  assert.equal(rec.recommendedModelId, 'onnx-community/whisper-base');
  assert.ok(rec.hiddenModelIds.includes('onnx-community/whisper-large-v3-turbo'));
  assert.equal(rec.maxAudioDurationSeconds, null);
});

test('recommendModelForDevice: Desktop with WebGPU keeps all models visible and allows Turbo', () => {
  const rec = recommendModelForDevice({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36',
    deviceMemoryGb: 8,
    hardwareConcurrency: 12,
    webgpuAvailable: true,
    crossOriginIsolated: true,
  });

  assert.equal(rec.isAndroid, false);
  assert.equal(rec.isMobile, false);
  assert.equal(rec.tier, 'high');
  assert.deepEqual(rec.hiddenModelIds, []);
  assert.equal(rec.maxAudioDurationSeconds, null);
  assert.equal(rec.wasmThreadCap, 4);
});

test('computeSafeWasmThreads: enforces 1 thread without crossOriginIsolated and safe caps otherwise', () => {
  assert.equal(computeSafeWasmThreads(false, 16, false), 1);
  assert.equal(computeSafeWasmThreads(false, 8, true), 1);
  assert.equal(computeSafeWasmThreads(true, 1, false), 1);
  assert.equal(computeSafeWasmThreads(true, 2, true), 2);
  assert.equal(computeSafeWasmThreads(true, 8, true), 2);
  assert.equal(computeSafeWasmThreads(true, 4, false), 2);
  assert.equal(computeSafeWasmThreads(true, 8, false), 4);
  assert.equal(computeSafeWasmThreads(true, 16, false), 4);
});

test('shouldDeferSwReload: defers reload whenever any processing activity is active', () => {
  assert.equal(
    shouldDeferSwReload({
      isTranscribing: false,
      isLiveActive: false,
      isTtsBusy: false,
      isExportingMp3: false,
    }),
    false
  );
  assert.equal(
    shouldDeferSwReload({
      isTranscribing: true,
      isLiveActive: false,
      isTtsBusy: false,
      isExportingMp3: false,
    }),
    true
  );
  assert.equal(
    shouldDeferSwReload({
      isTranscribing: false,
      isLiveActive: true,
      isTtsBusy: false,
      isExportingMp3: false,
    }),
    true
  );
  assert.equal(
    shouldDeferSwReload({
      isTranscribing: false,
      isLiveActive: false,
      isTtsBusy: true,
      isExportingMp3: false,
    }),
    true
  );
  assert.equal(
    shouldDeferSwReload({
      isTranscribing: false,
      isLiveActive: false,
      isTtsBusy: false,
      isExportingMp3: true,
    }),
    true
  );
});

test('isCachedEntryIncomplete: flags zero-byte and truncated entries relative to content-length', () => {
  assert.equal(isCachedEntryIncomplete(0, null).incomplete, true);
  assert.equal(isCachedEntryIncomplete(0, '1024').incomplete, true);
  assert.equal(isCachedEntryIncomplete(512, '1024').incomplete, true);
  assert.equal(isCachedEntryIncomplete(1024, '1024').incomplete, false);
  assert.equal(isCachedEntryIncomplete(2048, '1024').incomplete, false);
  assert.equal(isCachedEntryIncomplete(256, null).incomplete, false);
  assert.equal(isCachedEntryIncomplete(256, 'invalid').incomplete, false);
});
