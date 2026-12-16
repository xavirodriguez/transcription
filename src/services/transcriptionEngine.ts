import FFmpegWorker from '../workers/ffmpeg.worker?worker';
import {
  clearWhisperAndOnnxCaches,
  countActiveServiceWorkers,
} from './offlineAudit';
import { sharedWhisperWorker } from './sharedWhisperWorker';
import type {
  ActiveBackend,
  DiagnosticLogEntry,
  EngineDiagnosticReport,
  MediaFileInfo,
  PcmSignalStats,
  ProgressSnapshot,
  TranscriptResult,
  TranscriptionConfig,
  TranscriptionFailureInfo,
  WhisperModelId,
} from '../types/transcription';

type GPUAdapterWithFallback = GPUAdapter & { isFallbackAdapter?: boolean };

const FFMPEG_INACTIVITY_TIMEOUT_MS = 45_000;
const WHISPER_LOAD_INACTIVITY_TIMEOUT_MS = 90_000;
const WHISPER_WEBGPU_INFER_TIMEOUT_MS = 75_000;
const WHISPER_WASM_INFER_TIMEOUT_MS = 180_000;
const DIAGNOSTIC_TIMEOUT_MS = 60_000;

export class TranscriptionStageError extends Error {
  public readonly failure: TranscriptionFailureInfo;

  constructor(failure: TranscriptionFailureInfo) {
    super(failure.message);
    this.name = 'TranscriptionStageError';
    this.failure = failure;
  }
}

export async function detectWebGPUSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return false;
  }
  try {
    let adapter = (await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    })) as GPUAdapterWithFallback | null;
    if (!adapter) {
      adapter = (await navigator.gpu.requestAdapter()) as GPUAdapterWithFallback | null;
    }
    if (!adapter || adapter.isFallbackAdapter) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export class LocalTranscriptionEngine {
  private ffmpegWorker: Worker | null = null;
  private activeJobId: string | null = null;
  private activeReject: ((reason?: unknown) => void) | null = null;
  private activeTimeoutId: ReturnType<typeof setTimeout> | null = null;

  private ensureFFmpegWorker(): Worker {
    if (!this.ffmpegWorker) {
      this.ffmpegWorker = new FFmpegWorker();
    }
    return this.ffmpegWorker;
  }

  private ensureWhisperWorker(): Worker {
    return sharedWhisperWorker.getWorker();
  }

  private clearActiveTimeout(): void {
    if (this.activeTimeoutId !== null) {
      clearTimeout(this.activeTimeoutId);
      this.activeTimeoutId = null;
    }
  }

  private resetFFmpegWorker(): void {
    if (this.ffmpegWorker) {
      this.ffmpegWorker.terminate();
      this.ffmpegWorker = null;
    }
  }

  private resetWhisperWorker(): void {
    sharedWhisperWorker.resetWorker('stt');
  }

  public cancel(): void {
    const cancelledJobId = this.activeJobId;
    this.activeJobId = null;
    this.clearActiveTimeout();
    this.resetFFmpegWorker();
    this.resetWhisperWorker();
    if (cancelledJobId) {
      sharedWhisperWorker.release('stt', cancelledJobId);
    }

    if (this.activeReject) {
      this.activeReject(new Error('CANCELLED_BY_USER'));
      this.activeReject = null;
    }
  }

  public dispose(): void {
    this.cancel();
  }

  public async clearLocalCaches(): Promise<{
    deletedEntries: number;
    unregisteredWorkers: number;
  }> {
    if (sharedWhisperWorker.isBusyFor('stt')) {
      throw new Error(
        'Detén la sesión de traducción en directo antes de limpiar la caché del motor Whisper.'
      );
    }
    this.resetWhisperWorker();
    return clearWhisperAndOnnxCaches();
  }

  public async runDiagnostics(modelId: WhisperModelId): Promise<EngineDiagnosticReport> {
    if (this.activeJobId || sharedWhisperWorker.isBusyFor('diagnose')) {
      throw new Error(
        'Espera o detén la operación activa de Whisper antes de ejecutar el diagnóstico.'
      );
    }

    const swRegistrations = await countActiveServiceWorkers();
    const diagId = `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const worker = sharedWhisperWorker.acquire('diagnose', diagId);

    try {
      const report = await new Promise<EngineDiagnosticReport>((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup();
          sharedWhisperWorker.resetWorker('diagnose');
          reject(
            new Error(
              'El autodiagnóstico superó 60 s sin completar la micro-prueba en WebGPU/WebAssembly.'
            )
          );
        }, DIAGNOSTIC_TIMEOUT_MS);

        const handleMessage = (event: MessageEvent) => {
          const data = event.data;
          if (!data || data.id !== diagId) return;
          if (data.type === 'diagnose-result' && data.report) {
            cleanup();
            resolve({
              ...(data.report as EngineDiagnosticReport),
              swRegistrations,
            });
          } else if (data.type === 'diagnose-error') {
            cleanup();
            reject(new Error(data.error || 'No se pudo completar el autodiagnóstico.'));
          }
        };

        const handleError = (err: ErrorEvent) => {
          cleanup();
          sharedWhisperWorker.resetWorker('diagnose');
          reject(new Error(err.message || 'Error interno al ejecutar el diagnóstico en el worker.'));
        };

        const cleanup = () => {
          clearTimeout(timer);
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleError);
        };

        worker.addEventListener('message', handleMessage);
        worker.addEventListener('error', handleError);
        worker.postMessage({
          id: diagId,
          action: 'diagnose',
          modelId,
        });
      });

      return report;
    } finally {
      sharedWhisperWorker.release('diagnose', diagId);
    }
  }

  public async transcribeMedia(
    media: MediaFileInfo,
    config: TranscriptionConfig,
    onProgress: (snapshot: ProgressSnapshot) => void
  ): Promise<TranscriptResult> {
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sharedWhisperWorker.acquire('stt', jobId);
    this.activeJobId = jobId;
    const startedAt = Date.now();
    const collectedLogs: DiagnosticLogEntry[] = [];

    const appendLog = (entry: DiagnosticLogEntry) => {
      const isDuplicate = collectedLogs.some(
        (existing) =>
          existing.timestamp === entry.timestamp &&
          existing.source === entry.source &&
          existing.message === entry.message
      );
      if (isDuplicate) return;
      collectedLogs.push(entry);
      if (collectedLogs.length > 60) {
        collectedLogs.shift();
      }
    };

    let currentSnapshot: ProgressSnapshot = {
      stage: 'extracting_audio',
      substageLabel: 'Iniciando extracción de audio',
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
      startedAt,
      lastActivityAt: startedAt,
      fallbackNotice: null,
      pcmStats: null,
      diagnosticLogs: [],
    };

    const emit = (patch: Partial<ProgressSnapshot>) => {
      if (this.activeJobId !== jobId) return;
      currentSnapshot = {
        ...currentSnapshot,
        ...patch,
        diagnosticLogs: [...collectedLogs],
        lastActivityAt: Date.now(),
      };
      onProgress(currentSnapshot);
    };

    try {
      emit({});

      const extraction = await this.runFFmpegExtraction(
        jobId,
        media,
        (progress, substageLabel, message) => {
          emit({
            stage: 'extracting_audio',
            ...(substageLabel ? { substageLabel } : {}),
            ...(typeof progress === 'number' ? { ffmpegProgress: progress } : {}),
            ...(message ? { message } : {}),
          });
        }
      );

      if (this.activeJobId !== jobId) {
        throw new Error('CANCELLED_BY_USER');
      }

      if (extraction.pcmStats) {
        appendLog({
          timestamp: Date.now(),
          level: 'info',
          source: 'ffmpeg',
          message: `Audio PCM 16 kHz válido (${extraction.pcmStats.durationSeconds.toFixed(1)} s, pico ${extraction.pcmStats.peakAmplitude.toFixed(3)}, RMS ${extraction.pcmStats.rms.toFixed(4)}).`,
        });
      }

      emit({
        stage: 'loading_model',
        substageLabel: 'Preparando entorno Whisper ONNX',
        ffmpegProgress: 100,
        pcmStats: extraction.pcmStats,
        message: 'Inicializando modelo Whisper ONNX…',
      });

      const result = await this.runWhisperWithFallback(
        jobId,
        extraction.pcmBuffer,
        extraction.pcmStats,
        media.durationSeconds,
        config,
        (patch) => emit(patch),
        appendLog,
        () => [...collectedLogs]
      );

      emit({
        stage: 'completed',
        substageLabel: 'Transcripción finalizada',
        transcriptionProgress: 100,
        message: 'Transcripción completada localmente.',
        activeBackend: result.backendUsed,
      });

      return {
        ...result,
        pcmStats: extraction.pcmStats ?? result.pcmStats,
        diagnosticLogs: [...collectedLogs],
      };
    } finally {
      if (this.activeJobId === jobId) {
        this.activeJobId = null;
      }
      sharedWhisperWorker.release('stt', jobId);
    }
  }

  private runFFmpegExtraction(
    jobId: string,
    media: MediaFileInfo,
    onUpdate: (progress?: number, substageLabel?: string, message?: string) => void
  ): Promise<{ pcmBuffer: ArrayBuffer; pcmStats: PcmSignalStats | null }> {
    return new Promise((resolve, reject) => {
      this.activeReject = reject;
      const worker = this.ensureFFmpegWorker();
      let currentSubstage = 'Inicializando núcleo FFmpeg.wasm';

      const armWatchdog = () => {
        this.clearActiveTimeout();
        this.activeTimeoutId = setTimeout(() => {
          cleanup();
          this.resetFFmpegWorker();
          reject(
            new TranscriptionStageError({
              stage: 'extracting_audio',
              substageLabel: currentSubstage,
              message: `La extracción de audio con FFmpeg se detuvo sin respuesta durante ${Math.round(
                FFMPEG_INACTIVITY_TIMEOUT_MS / 1000
              )} s en «${currentSubstage}».`,
              canRetryWithWasm: false,
              timedOut: true,
            })
          );
        }, FFMPEG_INACTIVITY_TIMEOUT_MS);
      };

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== jobId) return;

        armWatchdog();

        if (data.type === 'progress') {
          onUpdate(
            typeof data.progress === 'number' ? data.progress : undefined,
            undefined,
            undefined
          );
        } else if (data.type === 'status') {
          if (typeof data.substageLabel === 'string' && data.substageLabel) {
            currentSubstage = data.substageLabel;
          }
          onUpdate(
            typeof data.progress === 'number' ? data.progress : undefined,
            currentSubstage,
            typeof data.message === 'string' ? data.message : undefined
          );
        } else if (data.type === 'result') {
          cleanup();
          resolve({
            pcmBuffer: data.pcmBuffer as ArrayBuffer,
            pcmStats: (data.pcmStats as PcmSignalStats | undefined) ?? null,
          });
        } else if (data.type === 'error') {
          cleanup();
          const ffmpegLogs = Array.isArray(data.ffmpegLogs)
            ? (data.ffmpegLogs as string[]).map((line) => ({
                timestamp: Date.now(),
                level: 'error' as const,
                source: 'ffmpeg' as const,
                message: line,
              }))
            : undefined;
          reject(
            new TranscriptionStageError({
              stage: 'extracting_audio',
              substageLabel: currentSubstage,
              message: data.error || 'Error al procesar el audio con FFmpeg.wasm.',
              canRetryWithWasm: false,
              timedOut: false,
              diagnosticLogs: ffmpegLogs,
            })
          );
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        this.resetFFmpegWorker();
        reject(
          new TranscriptionStageError({
            stage: 'extracting_audio',
            substageLabel: currentSubstage,
            message: err.message || 'Fallo interno en el Web Worker de FFmpeg.',
            canRetryWithWasm: false,
            timedOut: false,
          })
        );
      };

      const handleMessageError = () => {
        cleanup();
        this.resetFFmpegWorker();
        reject(
          new TranscriptionStageError({
            stage: 'extracting_audio',
            substageLabel: currentSubstage,
            message: 'Error de deserialización al comunicarse con el worker de FFmpeg.',
            canRetryWithWasm: false,
            timedOut: false,
          })
        );
      };

      const cleanup = () => {
        this.clearActiveTimeout();
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        worker.removeEventListener('messageerror', handleMessageError);
        if (this.activeReject === reject) {
          this.activeReject = null;
        }
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.addEventListener('messageerror', handleMessageError);
      armWatchdog();

      worker.postMessage({
        id: jobId,
        action: 'extract',
        file: media.file,
        format: media.format,
      });
    });
  }

  private async runWhisperWithFallback(
    jobId: string,
    pcmBuffer: ArrayBuffer,
    pcmStats: PcmSignalStats | null,
    durationSeconds: number,
    config: TranscriptionConfig,
    onPatch: (patch: Partial<ProgressSnapshot>) => void,
    onLog: (entry: DiagnosticLogEntry) => void,
    getLogs: () => DiagnosticLogEntry[]
  ): Promise<TranscriptResult> {
    const canAutoFallback = config.devicePreference === 'auto';
    const fallbackBuffer = canAutoFallback ? pcmBuffer.slice(0) : null;

    try {
      return await this.runWhisperInferenceOnce(
        jobId,
        pcmBuffer,
        pcmStats,
        durationSeconds,
        config,
        onPatch,
        onLog,
        getLogs
      );
    } catch (primaryErr) {
      if (
        !canAutoFallback ||
        !fallbackBuffer ||
        this.activeJobId !== jobId ||
        (primaryErr instanceof Error && primaryErr.message === 'CANCELLED_BY_USER')
      ) {
        throw primaryErr;
      }

      const reason =
        primaryErr instanceof TranscriptionStageError
          ? primaryErr.failure.message
          : primaryErr instanceof Error
            ? primaryErr.message
            : 'WebGPU no respondió';

      if (
        primaryErr instanceof TranscriptionStageError &&
        !primaryErr.failure.canRetryWithWasm
      ) {
        throw primaryErr;
      }

      this.resetWhisperWorker();

      const fallbackNotice = `WebGPU no completó la etapa (${reason}). Cambiando automáticamente a WebAssembly (CPU).`;
      onLog({
        timestamp: Date.now(),
        level: 'warn',
        source: 'webgpu',
        message: fallbackNotice,
      });

      onPatch({
        stage: 'loading_model',
        substageLabel: 'Cambiando a respaldo WebAssembly (CPU)',
        message: 'Reiniciando Whisper en modo compatible WebAssembly…',
        activeBackend: 'wasm',
        overallModelProgress: 0,
        transcriptionProgress: 0,
        streamingPreview: '',
        fallbackNotice,
      });

      return this.runWhisperInferenceOnce(
        `${jobId}-wasm`,
        fallbackBuffer,
        pcmStats,
        durationSeconds,
        { ...config, devicePreference: 'wasm' },
        onPatch,
        onLog,
        getLogs,
        jobId
      );
    }
  }

  private runWhisperInferenceOnce(
    requestId: string,
    pcmBuffer: ArrayBuffer,
    pcmStats: PcmSignalStats | null,
    durationSeconds: number,
    config: TranscriptionConfig,
    onPatch: (patch: Partial<ProgressSnapshot>) => void,
    onLog: (entry: DiagnosticLogEntry) => void,
    getLogs: () => DiagnosticLogEntry[],
    expectedActiveJobId: string = requestId
  ): Promise<TranscriptResult> {
    return new Promise((resolve, reject) => {
      this.activeReject = reject;
      const worker = this.ensureWhisperWorker();
      const fileMap: Record<
        string,
        { file: string; status: string; progress: number; loaded?: number; total?: number }
      > = {};

      let activeStage: 'loading_model' | 'transcribing' = 'loading_model';
      let activeSubstage = 'Inicializando motor Whisper';
      let activeBackend: ActiveBackend = config.devicePreference === 'wasm' ? 'wasm' : 'webgpu';

      const armWatchdog = () => {
        this.clearActiveTimeout();
        const timeoutMs =
          activeStage === 'loading_model'
            ? WHISPER_LOAD_INACTIVITY_TIMEOUT_MS
            : activeBackend === 'webgpu'
              ? WHISPER_WEBGPU_INFER_TIMEOUT_MS
              : WHISPER_WASM_INFER_TIMEOUT_MS;

        this.activeTimeoutId = setTimeout(() => {
          cleanup();
          this.resetWhisperWorker();
          const msg = `Sin avance durante ${Math.round(timeoutMs / 1000)} s en «${activeSubstage}» (${
            activeBackend === 'webgpu' ? 'WebGPU' : 'WebAssembly'
          }).`;
          onLog({
            timestamp: Date.now(),
            level: 'error',
            source: activeBackend === 'webgpu' ? 'webgpu' : 'whisper',
            message: msg,
          });
          reject(
            new TranscriptionStageError({
              stage: activeStage,
              substageLabel: activeSubstage,
              message: msg,
              canRetryWithWasm: activeBackend === 'webgpu' || config.devicePreference !== 'wasm',
              timedOut: true,
              diagnosticLogs: getLogs(),
            })
          );
        }, timeoutMs);
      };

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
        if (!data || data.id !== requestId || this.activeJobId !== expectedActiveJobId) return;

        if (data.type === 'diagnostic-log' && data.entry) {
          onLog(data.entry as DiagnosticLogEntry);
          onPatch({});
          return;
        }

        if (data.type === 'stage') {
          if (data.stage === 'loading_model' || data.stage === 'transcribing') {
            activeStage = data.stage;
          }
          if (typeof data.substageLabel === 'string' && data.substageLabel) {
            activeSubstage = data.substageLabel;
          }
          if (data.backend === 'webgpu' || data.backend === 'wasm') {
            activeBackend = data.backend;
          }
          armWatchdog();
          onPatch({
            stage: activeStage,
            substageLabel: activeSubstage,
            message: data.message,
            activeBackend,
            ...(typeof data.fallbackNotice === 'string'
              ? { fallbackNotice: data.fallbackNotice }
              : {}),
          });
        } else if (data.type === 'model-progress') {
          armWatchdog();
          const filename = String(data.file || 'modelo');
          const progressValue =
            data.status === 'done' || data.status === 'ready'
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
          activeStage = 'transcribing';
          if (typeof data.substageLabel === 'string' && data.substageLabel) {
            activeSubstage = data.substageLabel;
          }
          armWatchdog();
          onPatch({
            stage: 'transcribing',
            substageLabel: activeSubstage,
            transcriptionProgress: typeof data.progress === 'number' ? data.progress : 0,
            streamingPreview: typeof data.previewText === 'string' ? data.previewText : '',
            ...(typeof data.currentChunk === 'number' ? { currentChunk: data.currentChunk } : {}),
            ...(typeof data.totalChunks === 'number' ? { totalChunks: data.totalChunks } : {}),
          });
        } else if (data.type === 'result') {
          cleanup();
          resolve(data.result as TranscriptResult);
        } else if (data.type === 'error') {
          cleanup();
          const errStage: 'loading_model' | 'transcribing' =
            data.stage === 'transcribing' ? 'transcribing' : activeStage;
          const errBackend: ActiveBackend =
            data.backend === 'wasm' || data.backend === 'webgpu' ? data.backend : activeBackend;
          const errSubstage =
            typeof data.substageLabel === 'string' && data.substageLabel
              ? data.substageLabel
              : activeSubstage;

          if (Array.isArray(data.diagnosticLogs)) {
            for (const item of data.diagnosticLogs as DiagnosticLogEntry[]) {
              onLog(item);
            }
          }

          reject(
            new TranscriptionStageError({
              stage: errStage,
              substageLabel: errSubstage,
              message: data.error || 'Error durante la inferencia con Whisper.',
              canRetryWithWasm: errBackend === 'webgpu',
              timedOut: false,
              diagnosticLogs: getLogs(),
            })
          );
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        this.resetWhisperWorker();
        reject(
          new TranscriptionStageError({
            stage: activeStage,
            substageLabel: activeSubstage,
            message: err.message || 'Fallo interno en el Web Worker de Whisper.',
            canRetryWithWasm: activeBackend === 'webgpu',
            timedOut: false,
            diagnosticLogs: getLogs(),
          })
        );
      };

      const handleMessageError = () => {
        cleanup();
        this.resetWhisperWorker();
        reject(
          new TranscriptionStageError({
            stage: activeStage,
            substageLabel: activeSubstage,
            message: 'Error de comunicación con el Web Worker de Whisper.',
            canRetryWithWasm: activeBackend === 'webgpu',
            timedOut: false,
            diagnosticLogs: getLogs(),
          })
        );
      };

      const cleanup = () => {
        this.clearActiveTimeout();
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        worker.removeEventListener('messageerror', handleMessageError);
        if (this.activeReject === reject) {
          this.activeReject = null;
        }
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.addEventListener('messageerror', handleMessageError);
      armWatchdog();

      worker.postMessage(
        {
          id: requestId,
          action: 'transcribe',
          pcmBuffer,
          ...(pcmStats ? { pcmStats } : {}),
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
