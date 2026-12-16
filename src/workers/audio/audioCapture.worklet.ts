declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new () => AudioWorkletProcessor
): void;

const BATCH_SAMPLES = 1024;

class EscribaLiveCaptureProcessor extends AudioWorkletProcessor {
  private batch: Float32Array = new Float32Array(BATCH_SAMPLES);
  private offset: number = 0;
  private stopped: boolean = false;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'stop') {
        this.flushRemainder();
        this.stopped = true;
      }
    };
  }

  private flushRemainder(): void {
    if (this.offset <= 0) return;
    const chunk = this.batch.slice(0, this.offset);
    this.port.postMessage({ type: 'audio', samples: chunk }, [chunk.buffer]);
    this.offset = 0;
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.stopped) {
      return false;
    }

    const inputChannels = inputs[0];
    if (!inputChannels || inputChannels.length === 0) {
      return true;
    }

    const frameLen = inputChannels[0].length;
    if (frameLen === 0) {
      return true;
    }

    const channelCount = inputChannels.length;
    const invChannels = 1 / channelCount;

    for (let i = 0; i < frameLen; i++) {
      let sum = 0;
      for (let c = 0; c < channelCount; c++) {
        const sample = inputChannels[c][i];
        if (Number.isFinite(sample)) {
          sum += sample;
        }
      }
      this.batch[this.offset++] = sum * invChannels;

      if (this.offset >= BATCH_SAMPLES) {
        const out = this.batch;
        this.batch = new Float32Array(BATCH_SAMPLES);
        this.offset = 0;
        this.port.postMessage({ type: 'audio', samples: out }, [out.buffer]);
      }
    }

    return true;
  }
}

registerProcessor('escriba-live-capture', EscribaLiveCaptureProcessor);
