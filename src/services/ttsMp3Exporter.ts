import TTSMp3Worker from '../workers/ttsMp3.worker?worker';
import type { TTSMp3Bitrate, TTSMp3EvaluationReport } from '../types/tts';
import type { TTSMp3WorkerRequest, TTSMp3WorkerResponse } from '../workers/ttsMp3.worker';

export interface MP3ExportProgress {
  stage: 'loading_ffmpeg' | 'encoding';
  message: string;
  progress: number;
}

export class TTSMp3Exporter {
  private worker: Worker | null = null;
  private isBusy = false;
  private hasLoadedOnce = false;
  private pendingReject: ((reason?: unknown) => void) | null = null;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new TTSMp3Worker();
    }
    return this.worker;
  }

  public isLoaded(): boolean {
    return this.worker !== null && this.hasLoadedOnce;
  }

  public async encodeWavToMp3(
    wavBlob: Blob,
    bitrateKbps: TTSMp3Bitrate,
    onProgress?: (progress: MP3ExportProgress) => void
  ): Promise<{ mp3Blob: Blob; report: TTSMp3EvaluationReport }> {
    if (this.isBusy) {
      throw new Error('Ya hay una exportación a MP3 en curso.');
    }

    this.isBusy = true;
    const requestId = `mp3-${Date.now()}`;
    const wavBuffer = await wavBlob.arrayBuffer();
    const wavSizeBytes = wavBlob.size;

    try {
      const result = await new Promise<{
        mp3Buffer: ArrayBuffer;
        loadTimeMs: number;
        encodeTimeMs: number;
        fromLoadedInstance: boolean;
      }>((resolve, reject) => {
        const worker = this.ensureWorker();
        this.pendingReject = reject;

        const cleanup = () => {
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleError);
          if (this.pendingReject === reject) {
            this.pendingReject = null;
          }
        };

        const handleMessage = (event: MessageEvent<TTSMp3WorkerResponse>) => {
          const msg = event.data;
          if (!msg || (msg.requestId && msg.requestId !== requestId)) return;

          if (msg.type === 'MP3_PROGRESS') {
            onProgress?.(msg.payload);
            return;
          }

          if (msg.type === 'MP3_COMPLETE') {
            cleanup();
            resolve(msg.payload);
            return;
          }

          if (msg.type === 'ERROR') {
            cleanup();
            reject(new Error(msg.payload.message));
          }
        };

        const handleError = (err: ErrorEvent) => {
          cleanup();
          this.worker?.terminate();
          this.worker = null;
          this.hasLoadedOnce = false;
          reject(new Error(err.message || 'El Web Worker de exportación MP3 se detuvo.'));
        };

        worker.addEventListener('message', handleMessage);
        worker.addEventListener('error', handleError);
        worker.postMessage(
          {
            type: 'ENCODE_MP3',
            requestId,
            payload: { wavBuffer, bitrateKbps },
          } satisfies TTSMp3WorkerRequest,
          [wavBuffer]
        );
      });

      this.hasLoadedOnce = true;
      const mp3Blob = new Blob([result.mp3Buffer], { type: 'audio/mpeg' });
      const mp3SizeBytes = mp3Blob.size;
      const savingsPercent =
        wavSizeBytes > 0 ? Math.max(0, Math.round((1 - mp3SizeBytes / wavSizeBytes) * 100)) : 0;

      return {
        mp3Blob,
        report: {
          bitrateKbps,
          loadTimeMs: result.loadTimeMs,
          encodeTimeMs: result.encodeTimeMs,
          wavSizeBytes,
          mp3SizeBytes,
          savingsPercent,
          fromLoadedInstance: result.fromLoadedInstance,
        },
      };
    } finally {
      this.isBusy = false;
    }
  }

  public cancel(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.hasLoadedOnce = false;
    this.isBusy = false;
    if (this.pendingReject) {
      const reject = this.pendingReject;
      this.pendingReject = null;
      reject(new Error('Exportación MP3 cancelada por el usuario.'));
    }
  }

  public dispose(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'DISPOSE' } satisfies TTSMp3WorkerRequest);
      } catch {
        // Ignorar
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.hasLoadedOnce = false;
    this.isBusy = false;
    this.pendingReject = null;
  }
}
