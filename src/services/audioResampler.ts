export const TARGET_SAMPLE_RATE = 16000;

export interface PcmValidationResult {
  valid: boolean;
  effectiveSampleRate: number;
  sampleCount: number;
  nonFiniteCount: number;
  peakAmplitude: number;
  rms: number;
  reason?: string;
}

export function downmixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0);
  }

  const length = channels[0].length;
  if (length === 0) {
    return new Float32Array(0);
  }

  const mono = new Float32Array(length);

  if (channels.length === 1) {
    const ch = channels[0];
    for (let i = 0; i < length; i++) {
      const sample = ch[i];
      mono[i] = Number.isFinite(sample) ? sample : 0;
    }
    return mono;
  }

  const channelCount = channels.length;
  const invCount = 1 / channelCount;

  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let c = 0; c < channelCount; c++) {
      const sample = channels[c][i];
      if (Number.isFinite(sample)) {
        sum += sample;
      }
    }
    mono[i] = sum * invCount;
  }

  return mono;
}

export function validateResampledPcm16k(
  samples: Float32Array,
  effectiveSampleRate: number
): PcmValidationResult {
  if (effectiveSampleRate !== TARGET_SAMPLE_RATE) {
    return {
      valid: false,
      effectiveSampleRate,
      sampleCount: samples.length,
      nonFiniteCount: 0,
      peakAmplitude: 0,
      rms: 0,
      reason: `Frecuencia efectiva inválida (${effectiveSampleRate} Hz en lugar de ${TARGET_SAMPLE_RATE} Hz).`,
    };
  }

  if (samples.length === 0) {
    return {
      valid: false,
      effectiveSampleRate,
      sampleCount: 0,
      nonFiniteCount: 0,
      peakAmplitude: 0,
      rms: 0,
      reason: 'El bloque remuestreado está vacío.',
    };
  }

  let nonFiniteCount = 0;
  let peakAmplitude = 0;
  let sumSquares = 0;

  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    if (!Number.isFinite(v)) {
      nonFiniteCount += 1;
      continue;
    }
    const abs = v < 0 ? -v : v;
    if (abs > peakAmplitude) peakAmplitude = abs;
    sumSquares += v * v;
  }

  const validSamples = samples.length - nonFiniteCount;
  const rms = validSamples > 0 ? Math.sqrt(sumSquares / validSamples) : 0;

  if (nonFiniteCount > 0) {
    return {
      valid: false,
      effectiveSampleRate,
      sampleCount: samples.length,
      nonFiniteCount,
      peakAmplitude,
      rms,
      reason: `Se detectaron ${nonFiniteCount} muestras no finitas (NaN/Inf).`,
    };
  }

  return {
    valid: true,
    effectiveSampleRate,
    sampleCount: samples.length,
    nonFiniteCount: 0,
    peakAmplitude,
    rms,
  };
}

/**
 * Stateful polyphase windowed-sinc FIR antialiasing resampler.
 * Converts arbitrary AudioContext sample rates (e.g. 44100 Hz, 48000 Hz)
 * to 16000 Hz mono PCM without aliasing or boundary discontinuities.
 */
export class PolyphaseFirResampler {
  public readonly sourceSampleRate: number;
  public readonly targetSampleRate: number;
  private readonly step: number;
  private readonly halfTaps: number;
  private readonly numTaps: number;
  private readonly numPhases: number;
  private readonly phaseBank: Float32Array[];

  private buffer: Float32Array = new Float32Array(0);
  private pos: number = 0;
  private initialized: boolean = false;
  private totalInputSamples: number = 0;
  private totalOutputSamples: number = 0;

  constructor(
    sourceSampleRate: number,
    targetSampleRate: number = TARGET_SAMPLE_RATE,
    halfTaps: number = 16,
    numPhases: number = 256
  ) {
    if (!Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0) {
      throw new Error(`Frecuencia de origen inválida: ${sourceSampleRate}`);
    }
    if (!Number.isFinite(targetSampleRate) || targetSampleRate <= 0) {
      throw new Error(`Frecuencia de destino inválida: ${targetSampleRate}`);
    }

    this.sourceSampleRate = sourceSampleRate;
    this.targetSampleRate = targetSampleRate;
    this.step = sourceSampleRate / targetSampleRate;
    this.halfTaps = halfTaps;
    this.numTaps = halfTaps * 2 + 1;
    this.numPhases = numPhases;
    this.phaseBank = this.buildPhaseBank();
  }

  private buildPhaseBank(): Float32Array[] {
    const bank: Float32Array[] = new Array(this.numPhases);
    // Low-pass cutoff below target Nyquist to prevent aliasing during decimation
    const cutoffHz = 0.45 * Math.min(this.sourceSampleRate, this.targetSampleRate);
    const fc = cutoffHz / this.sourceSampleRate;
    const span = this.halfTaps * 2;

    for (let p = 0; p < this.numPhases; p++) {
      const frac = p / this.numPhases;
      const coeffs = new Float32Array(this.numTaps);
      let sum = 0;

      for (let t = 0; t < this.numTaps; t++) {
        const k = t - this.halfTaps;
        const x = k - frac;
        const sinc =
          Math.abs(x) < 1e-8
            ? 2 * fc
            : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);

        // Blackman window over [-halfTaps, +halfTaps] shifted by fractional phase
        const windowPos = (k + this.halfTaps - frac) / span;
        const clampedPos = Math.max(0, Math.min(1, windowPos));
        const blackman =
          0.42 -
          0.5 * Math.cos(2 * Math.PI * clampedPos) +
          0.08 * Math.cos(4 * Math.PI * clampedPos);

        const weight = sinc * blackman;
        coeffs[t] = weight;
        sum += weight;
      }

      if (sum !== 0) {
        const invSum = 1 / sum;
        for (let t = 0; t < this.numTaps; t++) {
          coeffs[t] *= invSum;
        }
      }

      bank[p] = coeffs;
    }

    return bank;
  }

  public reset(): void {
    this.buffer = new Float32Array(0);
    this.pos = 0;
    this.initialized = false;
    this.totalInputSamples = 0;
    this.totalOutputSamples = 0;
  }

  public process(input: Float32Array): Float32Array {
    if (input.length === 0) {
      return new Float32Array(0);
    }

    if (this.sourceSampleRate === this.targetSampleRate) {
      const copy = new Float32Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const v = input[i];
        copy[i] = Number.isFinite(v) ? v : 0;
      }
      this.totalInputSamples += input.length;
      this.totalOutputSamples += copy.length;
      return copy;
    }

    const prefixZeros = this.initialized ? 0 : this.halfTaps;
    const combined = new Float32Array(prefixZeros + this.buffer.length + input.length);
    if (this.buffer.length > 0) {
      combined.set(this.buffer, prefixZeros);
    }

    const inputOffset = prefixZeros + this.buffer.length;
    for (let i = 0; i < input.length; i++) {
      const v = input[i];
      combined[inputOffset + i] = Number.isFinite(v) ? v : 0;
    }

    if (!this.initialized) {
      this.pos = this.halfTaps;
      this.initialized = true;
    }

    this.totalInputSamples += input.length;

    const maxCenter = combined.length - 1 - this.halfTaps;
    if (this.pos > maxCenter) {
      this.buffer = combined;
      return new Float32Array(0);
    }

    const maxOutCount = Math.floor((maxCenter - this.pos) / this.step) + 1;
    const output = new Float32Array(maxOutCount);
    let outIdx = 0;

    while (this.pos <= maxCenter && outIdx < maxOutCount) {
      const center = Math.floor(this.pos);
      const frac = this.pos - center;
      const phaseIdx = Math.min(this.numPhases - 1, Math.floor(frac * this.numPhases));
      const coeffs = this.phaseBank[phaseIdx];

      let acc = 0;
      const base = center - this.halfTaps;
      for (let t = 0; t < this.numTaps; t++) {
        acc += combined[base + t] * coeffs[t];
      }

      output[outIdx++] = acc;
      this.pos += this.step;
    }

    this.totalOutputSamples += outIdx;

    const keepFrom = Math.max(0, Math.floor(this.pos) - this.halfTaps);
    this.buffer = combined.slice(keepFrom);
    this.pos -= keepFrom;

    return outIdx === output.length ? output : output.subarray(0, outIdx);
  }

  public flush(): Float32Array {
    if (!this.initialized || this.totalInputSamples === 0) {
      this.reset();
      return new Float32Array(0);
    }

    if (this.sourceSampleRate === this.targetSampleRate) {
      this.reset();
      return new Float32Array(0);
    }

    const expectedTotalOutput = Math.round(
      (this.totalInputSamples * this.targetSampleRate) / this.sourceSampleRate
    );
    const remainingNeeded = Math.max(0, expectedTotalOutput - this.totalOutputSamples);

    if (remainingNeeded === 0) {
      this.reset();
      return new Float32Array(0);
    }

    const trailingZerosNeeded = Math.max(
      this.halfTaps + 2,
      Math.ceil(this.pos + remainingNeeded * this.step) + this.halfTaps + 2 - this.buffer.length
    );
    const padded = new Float32Array(this.buffer.length + trailingZerosNeeded);
    padded.set(this.buffer, 0);

    const output = new Float32Array(remainingNeeded);
    let outIdx = 0;
    const maxCenter = padded.length - 1 - this.halfTaps;

    while (outIdx < remainingNeeded && this.pos <= maxCenter) {
      const center = Math.floor(this.pos);
      const frac = this.pos - center;
      const phaseIdx = Math.min(this.numPhases - 1, Math.floor(frac * this.numPhases));
      const coeffs = this.phaseBank[phaseIdx];

      let acc = 0;
      const base = center - this.halfTaps;
      for (let t = 0; t < this.numTaps; t++) {
        acc += padded[base + t] * coeffs[t];
      }

      output[outIdx++] = acc;
      this.pos += this.step;
    }

    this.reset();
    return outIdx === output.length ? output : output.subarray(0, outIdx);
  }
}

export function resampleMonoTo16k(
  monoInput: Float32Array,
  sourceSampleRate: number
): Float32Array {
  const resampler = new PolyphaseFirResampler(sourceSampleRate, TARGET_SAMPLE_RATE);
  const body = resampler.process(monoInput);
  const tail = resampler.flush();
  if (tail.length === 0) return body;
  const merged = new Float32Array(body.length + tail.length);
  merged.set(body, 0);
  merged.set(tail, body.length);
  return merged;
}
