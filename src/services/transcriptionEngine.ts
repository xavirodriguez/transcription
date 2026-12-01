import FFmpegWorker from '../workers/ffmpeg.worker?worker';
import WhisperWorker from '../workers/whisper.worker?worker';
import type {
  ActiveBackend,
  MediaFileInfo,
  ProgressSnapshot,
  TranscriptResult,
  TranscriptionConfig,
} from '../types/transcription';

export async function detectWebGPUSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return false;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export class LocalTranscriptionEngine {
  private ffmpegWorker: Worker | null = null;
  private whisperWorker: Worker | null = null;
  private activeJobId: string | null = null;
  private activeReject: ((reason?: unknown) => void) | null = null;

  private ensureFFmpegWorker(): Worker {
    if (!this.ffmpegWorker) {
      this.ffmpegWorker = new FFmpegWorker();
    }
    return this.ffmpegWorker;
  }

  private ensureWhisperWorker(): Worker {
    if (!this.whisperWorker) {
      this.whisperWorker = new WhisperWorker();
    }
    return this.whisperWorker;
  }

  public cancel(): void {
    this.activeJobId = null;

    if (this.ffmpegWorker) {
      this.ffmpegWorker.terminate();
      this.ffmpegWorker = null;
    }
    if (this.whisperWorker) {
      this.whisperWorker.terminate();
      this.whisperWorker = null;
    }

    if (this.activeReject) {
      this.activeReject(new Error('CANCELLED_BY_USER'));
      this.activeReject = null;
    }
  }

  public dispose(): void {
    this.cancel();
  }

  public async transcribeMedia(
    media: MediaFileInfo,
    config: TranscriptionConfig,
    onProgress: (snapshot: ProgressSnapshot) => void
  ): Promise<TranscriptResult> {
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.activeJobId = jobId;

    let currentSnapshot: ProgressSnapshot = {
      stage: 'extracting_audio',
      message:
        media.format === 'mp4'
          ? 'Preparando extracción de audio del vídeo MP4…'
          : 'Preparando normalización del audio MP3 a PCM 16 kHz…',
      ffmpegProgress: 0,
      modelFiles: {},
      overallModelProgress: 0,
      transcriptionProgress: 0,
      streamingPreview: '',
      activeBackend: null,
    };

    const emit = (patch: Partial<ProgressSnapshot>) => {
      if (this.activeJobId !== jobId) return;
      currentSnapshot = { ...currentSnapshot, ...patch };
      onProgress(currentSnapshot);
    };

    emit({});

    const pcmBuffer = await this.runFFmpegExtraction(jobId, media, (progress, message) => {
      emit({
        stage: 'extracting_audio',
        ...(typeof progress === 'number' ? { ffmpegProgress: progress } : {}),
        ...(message ? { message } : {}),
      });
    });

    if (this.activeJobId !== jobId) {
      throw new Error('CANCELLED_BY_USER');
    }

    emit({
      stage: 'loading_model',
      ffmpegProgress: 100,
      message: 'Inicializando modelo Whisper ONNX…',
    });

    const result = await this.runWhisperInference(
      jobId,
      pcmBuffer,
      media.durationSeconds,
      config,
      (patch) => emit(patch)
    );

    emit({
      stage: 'completed',
      transcriptionProgress: 100,
      message: 'Transcripción completada localmente.',
      activeBackend: result.backendUsed,
    });

    this.activeJobId = null;
    return result;
  }

  private runFFmpegExtraction(
    jobId: string,
    media: MediaFileInfo,
    onUpdate: (progress?: number, message?: string) => void
  ): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      this.activeReject = reject;
      const worker = this.ensureFFmpegWorker();

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data) return;

        if (data.type === 'progress') {
          onUpdate(data.progress, undefined);
          return;
        }

        if (data.id !== jobId) return;

        if (data.type === 'status') {
          onUpdate(undefined, data.message);
        } else if (data.type === 'result') {
          cleanup();
          resolve(data.pcmBuffer as ArrayBuffer);
        } else if (data.type === 'error') {
          cleanup();
          reject(new Error(data.error || 'Error al procesar el audio con FFmpeg.wasm.'));
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        reject(new Error(err.message || 'Fallo interno en el Web Worker de FFmpeg.'));
      };

      const cleanup = () => {
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        if (this.activeReject === reject) {
          this.activeReject = null;
        }
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      worker.postMessage({
        id: jobId,
        action: 'extract',
        file: media.file,
        format: media.format,
      });
    });
  }

  private runWhisperInference(
    jobId: string,
    pcmBuffer: ArrayBuffer,
    durationSeconds: number,
    config: TranscriptionConfig,
    onPatch: (patch: Partial<ProgressSnapshot>) => void
  ): Promise<TranscriptResult> {
    return new Promise((resolve, reject) => {
      this.activeReject = reject;
      const worker = this.ensureWhisperWorker();
      const fileMap: Record<string, { file: string; status: string; progress: number; loaded?: number; total?: number }> = {};

      const computeOverallModelProgress = (): number => {
        const entries = Object.values(fileMap);
        if (entries.length === 0) return 0;
        let loadedSum = 0;
        let totalSum = 0;
        let hasBytes = false;

        for (const item of entries) {
          if (typeof item.total === 'number' && item.total > 0 && typeof item.loaded === 'number') {
            hasBytes = true;
            loadedSum += item.loaded;
            totalSum += item.total;
          }
        }

        if (hasBytes && totalSum > 0) {
          return Math.min(100, Math.round((loadedSum / totalSum) * 100));
        }

        const avg = entries.reduce((acc, item) => acc + (item.progress || 0), 0) / entries.length;
        return Math.min(100, Math.round(avg));
      };

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== jobId) return;

        if (data.type === 'stage') {
          onPatch({
            stage: data.stage,
            message: data.message,
            activeBackend: (data.backend as ActiveBackend) || null,
          });
        } else if (data.type === 'model-progress') {
          const filename = String(data.file || 'modelo');
          const progressValue =
            data.status === 'done'
              ? 100
              : typeof data.progress === 'number'
                ? Math.round(data.progress)
                : 0;

          fileMap[filename] = {
            file: filename,
            status: data.status,
            progress: progressValue,
            loaded: data.loaded,
            total: data.total,
          };

          onPatch({
            modelFiles: { ...fileMap },
            overallModelProgress: computeOverallModelProgress(),
          });
        } else if (data.type === 'transcribe-progress') {
          onPatch({
            stage: 'transcribing',
            transcriptionProgress: typeof data.progress === 'number' ? data.progress : 0,
            streamingPreview: typeof data.previewText === 'string' ? data.previewText : '',
          });
        } else if (data.type === 'result') {
          cleanup();
          resolve(data.result as TranscriptResult);
        } else if (data.type === 'error') {
          cleanup();
          reject(new Error(data.error || 'Error durante la inferencia con Whisper.'));
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        reject(new Error(err.message || 'Fallo interno en el Web Worker de Whisper.'));
      };

      const cleanup = () => {
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        if (this.activeReject === reject) {
          this.activeReject = null;
        }
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      worker.postMessage(
        {
          id: jobId,
          action: 'transcribe',
          pcmBuffer,
          modelId: config.modelId,
          language: config.language,
          devicePreference: config.devicePreference,
          includeTimestamps: config.includeTimestamps,
          durationSeconds,
        },
        [pcmBuffer]
      );
    });
  }
}
