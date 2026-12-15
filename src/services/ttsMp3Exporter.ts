import TTSMp3Worker from '../workers/ttsMp3.worker?worker';
import type { TTSMp3Bitrate, TTSMp3EvaluationReport } from '../types/tts';
import type { TTSMp3WorkerRequest, TTSMp3WorkerResponse } from '../workers/ttsMp3.worker';

export interface MP3ExportProgress {
  stage: 'loading_ffmpeg' | 'encoding';
  message: string;
  progress: number;
}

export type MP3EncodeResult =
  | {
      status: 'completed';
      mp3Blob: Blob;
      report: TTSMp3EvaluationReport;
    }
  | {
      status: 'cancelled';
    };

export class TTSMp3Exporter {
  private worker: Worker | null = null;
  private isBusy = false;
  private hasLoadedOnce = false;
  private pendingResolve: ((value: MP3EncodeResult) => void) | null = null;
  private pendingCleanup: (() => void) | null = null;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new TTSMp3Worker();
    }
    return this.worker;
  }

  public isLoaded(): boolean {
    return this.worker !== null && this.hasLoadedOnce;
  }

  public getIsBusy(): boolean {
    return this.isBusy;
  }

  public async encodeWavToMp3(
    wavBlob: Blob,
    bitrateKbps: TTSMp3Bitrate,
    onProgress?: (progress: MP3ExportProgress) => void
  ): Promise<MP3EncodeResult> {
    if (this.isBusy) {
      throw new Error('Ya hay una exportación a MP3 en curso.');
    }
    if (!(wavBlob instanceof Blob) || wavBlob.size < 44) {
      throw new Error('El archivo WAV maestro no es válido para exportar a MP3.');
    }

    this.isBusy = true;
    const requestId = `mp3-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const wavBuffer = await wavBlob.arrayBuffer();
    const wavSizeBytes = wavBlob.size;

    try {
      const outcome = await new Promise<MP3EncodeResult>((resolve, reject) => {
        const worker = this.ensureWorker();
        this.pendingResolve = resolve;

        const cleanup = () => {
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleError);
          if (this.pendingResolve === resolve) {
            this.pendingResolve = null;
            this.pendingCleanup = null;
          }
        };
        this.pendingCleanup = cleanup;

        const handleMessage = (event: MessageEvent<TTSMp3WorkerResponse>) => {
          const msg = event.data;
          if (!msg || (msg.requestId && msg.requestId !== requestId)) return;

          if (msg.type === 'MP3_PROGRESS') {
            onProgress?.(msg.payload);
            return;
          }

          if (msg.type === 'MP3_COMPLETE') {
            cleanup();
            this.hasLoadedOnce = true;
            const mp3Blob = new Blob([msg.payload.mp3Buffer], { type: 'audio/mpeg' });
            const mp3SizeBytes = mp3Blob.size;
            const savingsPercent =
              wavSizeBytes > 0
                ? Math.max(0, Math.round((1 - mp3SizeBytes / wavSizeBytes) * 100))
                : 0;
            resolve({
              status: 'completed',
              mp3Blob,
              report: {
                bitrateKbps,
                loadTimeMs: msg.payload.loadTimeMs,
                encodeTimeMs: msg.payload.encodeTimeMs,
                wavSizeBytes,
                mp3SizeBytes,
                savingsPercent,
                fromLoadedInstance: msg.payload.fromLoadedInstance,
              },
            });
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
          reject(new Error(err.message || 'El Web Worker de exportación MP3 se detuvo inesperadamente.'));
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

      return outcome;
    } finally {
      this.isBusy = false;
    }
  }

  public cancel(): void {
    this.pendingCleanup?.();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.hasLoadedOnce = false;
    this.isBusy = false;
    if (this.pendingResolve) {
      const resolve = this.pendingResolve;
      this.pendingResolve = null;
      this.pendingCleanup = null;
      resolve({ status: 'cancelled' });
    }
  }

  public dispose(): void {
    this.pendingCleanup?.();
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
    if (this.pendingResolve) {
      const resolve = this.pendingResolve;
      this.pendingResolve = null;
      this.pendingCleanup = null;
      resolve({ status: 'cancelled' });
    }
  }
}
