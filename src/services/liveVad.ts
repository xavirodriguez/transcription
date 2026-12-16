import { TARGET_SAMPLE_RATE } from './audioResampler';
import type { VadSplitReason } from '../types/liveTranslation';

export interface AdaptiveVadConfig {
  sampleRate?: number;
  frameMs?: number;
  preBufferMs?: number;
  silenceCloseMs?: number;
  minVoiceMs?: number;
  maxFragmentMs?: number;
  initialNoiseFloorRms?: number;
  minStartThreshold?: number;
  minContinueThreshold?: number;
  triggerFramesRequired?: number;
}

export interface VadSegmentOutput {
  samples: Float32Array;
  durationMs: number;
  voicedMs: number;
  capturedAt: number;
  splitReason: VadSplitReason;
  peakAmplitude: number;
  rms: number;
}

export interface VadStatusSnapshot {
  isSpeaking: boolean;
  noiseFloorRms: number;
  startThreshold: number;
  continueThreshold: number;
  currentSpeechMs: number;
  lastFrameRms: number;
}

function computeFrameRmsAndPeak(frame: Float32Array): { rms: number; peak: number } {
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i];
    const abs = v < 0 ? -v : v;
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  return {
    rms: frame.length > 0 ? Math.sqrt(sumSq / frame.length) : 0,
    peak,
  };
}

function concatFrames(frames: readonly Float32Array[]): Float32Array {
  let total = 0;
  for (const frame of frames) {
    total += frame.length;
  }
  const out = new Float32Array(total);
  let offset = 0;
  for (const frame of frames) {
    out.set(frame, offset);
    offset += frame.length;
  }
  return out;
}

export class AdaptiveEnergyVad {
  public readonly sampleRate: number;
  public readonly frameMs: number;
  public readonly frameSamples: number;
  public readonly preBufferFrames: number;
  public readonly silenceCloseFrames: number;
  public readonly minVoiceFrames: number;
  public readonly maxFragmentFrames: number;

  private readonly minStartThreshold: number;
  private readonly minContinueThreshold: number;
  private readonly triggerFramesRequired: number;
  private readonly initialNoiseFloorRms: number;

  private remainder: Float32Array = new Float32Array(0);
  private preBuffer: Float32Array[] = [];
  private activeFrames: Float32Array[] = [];
  private pendingTriggerFrames: Float32Array[] = [];

  private isSpeaking: boolean = false;
  private voicedFrames: number = 0;
  private trailingSilenceFrames: number = 0;
  private noiseFloorRms: number;
  private lastFrameRms: number = 0;

  constructor(config: AdaptiveVadConfig = {}) {
    this.sampleRate = config.sampleRate ?? TARGET_SAMPLE_RATE;
    this.frameMs = config.frameMs ?? 30;
    this.frameSamples = Math.round((this.sampleRate * this.frameMs) / 1000);

    const preBufferMs = config.preBufferMs ?? 250;
    const silenceCloseMs = config.silenceCloseMs ?? 700;
    const minVoiceMs = config.minVoiceMs ?? 120;
    const maxFragmentMs = config.maxFragmentMs ?? 18_000;

    this.preBufferFrames = Math.max(1, Math.ceil(preBufferMs / this.frameMs));
    this.silenceCloseFrames = Math.max(1, Math.ceil(silenceCloseMs / this.frameMs));
    this.minVoiceFrames = Math.max(1, Math.ceil(minVoiceMs / this.frameMs));
    this.maxFragmentFrames = Math.max(this.minVoiceFrames + 1, Math.floor(maxFragmentMs / this.frameMs));

    this.initialNoiseFloorRms = config.initialNoiseFloorRms ?? 0.008;
    this.noiseFloorRms = this.initialNoiseFloorRms;
    this.minStartThreshold = config.minStartThreshold ?? 0.014;
    this.minContinueThreshold = config.minContinueThreshold ?? 0.008;
    this.triggerFramesRequired = config.triggerFramesRequired ?? 2;
  }

  public getThresholds(): { startThreshold: number; continueThreshold: number } {
    const startThreshold = Math.max(this.minStartThreshold, this.noiseFloorRms * 2.6);
    const continueThreshold = Math.min(
      startThreshold * 0.72,
      Math.max(this.minContinueThreshold, this.noiseFloorRms * 1.65)
    );
    return {
      startThreshold,
      continueThreshold: Math.min(continueThreshold, startThreshold * 0.8),
    };
  }

  public getStatus(): VadStatusSnapshot {
    const { startThreshold, continueThreshold } = this.getThresholds();
    return {
      isSpeaking: this.isSpeaking,
      noiseFloorRms: this.noiseFloorRms,
      startThreshold,
      continueThreshold,
      currentSpeechMs: this.activeFrames.length * this.frameMs,
      lastFrameRms: this.lastFrameRms,
    };
  }

  public reset(): void {
    this.remainder = new Float32Array(0);
    this.preBuffer = [];
    this.activeFrames = [];
    this.pendingTriggerFrames = [];
    this.isSpeaking = false;
    this.voicedFrames = 0;
    this.trailingSilenceFrames = 0;
    this.noiseFloorRms = this.initialNoiseFloorRms;
    this.lastFrameRms = 0;
  }

  private pushPreBuffer(frame: Float32Array): void {
    this.preBuffer.push(frame);
    if (this.preBuffer.length > this.preBufferFrames) {
      this.preBuffer.shift();
    }
  }

  private updateNoiseFloor(rms: number): void {
    // Asymmetric adaptation: drop reasonably fast when quiet, rise slowly in steady fan noise,
    // and never chase sudden loud transients.
    if (rms < this.noiseFloorRms) {
      this.noiseFloorRms = this.noiseFloorRms * 0.92 + rms * 0.08;
    } else if (rms < this.noiseFloorRms * 2.2) {
      this.noiseFloorRms = this.noiseFloorRms * 0.98 + rms * 0.02;
    }
    this.noiseFloorRms = Math.max(0.002, Math.min(0.055, this.noiseFloorRms));
  }

  private finalizeActiveSegment(
    splitReason: VadSplitReason,
    nowMs: number,
    trimSilenceTail: boolean
  ): VadSegmentOutput | null {
    if (this.voicedFrames < this.minVoiceFrames || this.activeFrames.length === 0) {
      this.activeFrames = [];
      this.isSpeaking = false;
      this.voicedFrames = 0;
      this.trailingSilenceFrames = 0;
      return null;
    }

    let framesToEmit = this.activeFrames;
    if (trimSilenceTail && this.trailingSilenceFrames > 6) {
      // Keep ~180 ms (6 frames) of natural trailing breath/room tail instead of full 700 ms silence
      const trimCount = this.trailingSilenceFrames - 6;
      const keepLen = Math.max(this.minVoiceFrames, framesToEmit.length - trimCount);
      framesToEmit = framesToEmit.slice(0, keepLen);
    }

    const samples = concatFrames(framesToEmit);
    const { rms, peak } = computeFrameRmsAndPeak(samples);
    const durationMs = Math.round((samples.length / this.sampleRate) * 1000);
    const voicedMs = this.voicedFrames * this.frameMs;

    if (splitReason === 'max_duration') {
      // Preserve last preBufferFrames into preBuffer so continuous speech doesn't clip across split
      const overlap = framesToEmit.slice(-this.preBufferFrames);
      this.preBuffer = overlap.map((f) => new Float32Array(f));
    } else {
      this.preBuffer = [];
    }

    this.activeFrames = [];
    this.pendingTriggerFrames = [];
    this.isSpeaking = false;
    this.voicedFrames = 0;
    this.trailingSilenceFrames = 0;

    return {
      samples,
      durationMs,
      voicedMs,
      capturedAt: nowMs,
      splitReason,
      peakAmplitude: peak,
      rms,
    };
  }

  public pushSamples(pcm16k: Float32Array, nowMs: number = Date.now()): VadSegmentOutput[] {
    if (pcm16k.length === 0) return [];

    const combined =
      this.remainder.length > 0
        ? (() => {
            const buf = new Float32Array(this.remainder.length + pcm16k.length);
            buf.set(this.remainder, 0);
            buf.set(pcm16k, this.remainder.length);
            return buf;
          })()
        : pcm16k;

    const emitted: VadSegmentOutput[] = [];
    let offset = 0;

    while (offset + this.frameSamples <= combined.length) {
      const frame = combined.slice(offset, offset + this.frameSamples);
      offset += this.frameSamples;

      const { rms } = computeFrameRmsAndPeak(frame);
      this.lastFrameRms = rms;
      const { startThreshold, continueThreshold } = this.getThresholds();

      if (!this.isSpeaking) {
        if (rms >= startThreshold) {
          this.pendingTriggerFrames.push(frame);
          if (this.pendingTriggerFrames.length >= this.triggerFramesRequired) {
            this.isSpeaking = true;
            this.voicedFrames = this.pendingTriggerFrames.length;
            this.trailingSilenceFrames = 0;
            this.activeFrames = [...this.preBuffer, ...this.pendingTriggerFrames];
            this.pendingTriggerFrames = [];
            this.preBuffer = [];
          }
        } else {
          if (this.pendingTriggerFrames.length > 0) {
            for (const f of this.pendingTriggerFrames) {
              this.pushPreBuffer(f);
            }
            this.pendingTriggerFrames = [];
          }
          this.updateNoiseFloor(rms);
          this.pushPreBuffer(frame);
        }
      } else {
        this.activeFrames.push(frame);

        if (rms >= continueThreshold) {
          this.voicedFrames += 1;
          this.trailingSilenceFrames = 0;
        } else {
          this.trailingSilenceFrames += 1;
        }

        if (this.trailingSilenceFrames >= this.silenceCloseFrames) {
          const segment = this.finalizeActiveSegment('silence', nowMs, true);
          if (segment) emitted.push(segment);
        } else if (this.activeFrames.length >= this.maxFragmentFrames) {
          const segment = this.finalizeActiveSegment('max_duration', nowMs, false);
          if (segment) emitted.push(segment);
        }
      }
    }

    this.remainder = offset < combined.length ? combined.slice(offset) : new Float32Array(0);
    return emitted;
  }

  public flushPartial(nowMs: number = Date.now()): VadSegmentOutput | null {
    if (!this.isSpeaking) {
      this.remainder = new Float32Array(0);
      this.pendingTriggerFrames = [];
      return null;
    }

    if (this.remainder.length > 0) {
      const { rms } = computeFrameRmsAndPeak(this.remainder);
      const { continueThreshold } = this.getThresholds();
      this.activeFrames.push(this.remainder);
      if (rms >= continueThreshold) {
        this.voicedFrames += 1;
      }
      this.remainder = new Float32Array(0);
    }

    return this.finalizeActiveSegment('stop_flush', nowMs, true);
  }
}
