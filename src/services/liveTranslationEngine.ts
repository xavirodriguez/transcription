import { LiveAudioCaptureSession, MicrophoneCaptureError } from './liveAudioCapture';
import {
  BoundedLiveTranslationQueue,
  type QueuedAudioItem,
} from './liveTranslationQueue';
import type { VadSegmentOutput } from './liveVad';
import { sharedWhisperWorker } from './sharedWhisperWorker';
import type { ActiveBackend, DevicePreference } from '../types/transcription';
import {
  clearRecoverableLiveSession,
  saveRecoverableLiveSession,
} from './recordingRecoveryDb';
import type {
  LiveModelProgress,
  LiveSessionSnapshot,
  LiveTranslationConfig,
  LiveTranslationSegment,
  MicFailureReason,
  VadSplitReason,
} from '../types/liveTranslation';

const PREPARE_TIMEOUT_MS = 90_000;
const CHUNK_TIMEOUT_WEBGPU_MS = 60_000;
const CHUNK_TIMEOUT_WASM_MS = 120_000;

export function createInitialLiveSnapshot(): LiveSessionSnapshot {
  return {
    status: 'idle',
    statusMessage: 'Listo para escuchar en tu idioma y traducir al inglés localmente.',
    activeBackend: null,
    fallbackNotice: null,
    errorMessage: null,
    errorReason: null,
    provisionalText: '',
    segments: [],
    queue: {
      pendingCount: 0,
      pendingDurationMs: 0,
      maxPendingCount: 3,
      maxPendingDurationMs: 45_000,
      isProcessing: false,
      saturated: false,
      warningMessage: null,
      rejectedCount: 0,
    },
    metrics: {
      completedCount: 0,
      lastLatencyMs: null,
      avgLatencyMs: null,
      p95LatencyMs: null,
      lastProcessingMs: null,
    },
    modelProgress: null,
    micLevelRms: 0,
    sessionElapsedMs: 0,
    intakePaused: false,
    deviceNotice: null,
    nativeSampleRate: null,
  };
}

export class LiveTranslationEngine {
  private readonly capture = new LiveAudioCaptureSession();
  private readonly queue = new BoundedLiveTranslationQueue<VadSplitReason>();

  private snapshot: LiveSessionSnapshot = createInitialLiveSnapshot();
  private onUpdate: ((next: LiveSessionSnapshot) => void) | null = null;

  private sessionToken: string | null = null;
  private activeConfig: LiveTranslationConfig | null = null;
  private effectivePreference: DevicePreference = 'auto';
  private isListeningActive: boolean = false;
  private isStopping: boolean = false;
  private segmentCounter: number = 0;
  private startedAtMs: number = 0;
  private elapsedTimerId: ReturnType<typeof setInterval> | null = null;
  private abortActiveRequest: (() => void) | null = null;

  private emit(patch: Partial<LiveSessionSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      queue: this.queue.getSnapshot(),
      metrics: this.queue.getMetrics(),
      sessionElapsedMs:
        this.startedAtMs > 0 &&
        (this.snapshot.status === 'listening' ||
          this.snapshot.status === 'translating' ||
          this.snapshot.status === 'stopping')
          ? Math.max(0, Date.now() - this.startedAtMs)
          : this.snapshot.sessionElapsedMs,
    };
    this.onUpdate?.(this.snapshot);
  }

  private startElapsedTimer(): void {
    this.stopElapsedTimer();
    this.startedAtMs = Date.now();
    this.elapsedTimerId = setInterval(() => {
      if (!this.isListeningActive && !this.isStopping) return;
      this.emit({});
    }, 1000);
  }

  private stopElapsedTimer(): void {
    if (this.elapsedTimerId !== null) {
      clearInterval(this.elapsedTimerId);
      this.elapsedTimerId = null;
    }
  }

  public isRunning(): boolean {
    return (
      this.snapshot.status === 'requesting_mic' ||
      this.snapshot.status === 'loading_model' ||
      this.snapshot.status === 'listening' ||
      this.snapshot.status === 'translating' ||
      this.snapshot.status === 'stopping'
    );
  }

  public async start(
    config: LiveTranslationConfig,
    onUpdate: (next: LiveSessionSnapshot) => void
  ): Promise<void> {
    if (this.isRunning()) {
      return;
    }

    this.onUpdate = onUpdate;
    const token = `live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      sharedWhisperWorker.acquire('live', token);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'El motor Whisper está ocupado en este momento.';
      this.emit({
        status: 'error',
        errorMessage: msg,
        statusMessage: 'No se pudo iniciar la escucha.',
      });
      return;
    }

    this.sessionToken = token;
    this.activeConfig = config;
    this.effectivePreference = config.devicePreference;
    this.isListeningActive = false;
    this.isStopping = false;
    this.queue.resetAll();

    this.emit({
      status: 'requesting_mic',
      statusMessage: 'Solicitando permiso de micrófono…',
      errorMessage: null,
      errorReason: null,
      fallbackNotice: null,
      provisionalText: '',
      modelProgress: null,
      micLevelRms: 0,
      sessionElapsedMs: 0,
      intakePaused: false,
    });

    try {
      await this.capture.acquireMicrophone();
    } catch (err) {
      const reason: MicFailureReason =
        err instanceof MicrophoneCaptureError ? err.causeType : 'other';
      await this.cleanupOnFailure(
        token,
        err instanceof Error ? err.message : 'No se pudo acceder al micrófono.',
        reason
      );
      return;
    }

    if (this.sessionToken !== token || this.isStopping) {
      await this.capture.releaseAllImmediate();
      sharedWhisperWorker.release('live', token);
      return;
    }

    this.emit({
      status: 'loading_model',
      statusMessage: 'Preparando modelo Whisper para traducción directa…',
      modelProgress: {
        overallProgress: 0,
        substageLabel: 'Inicializando modelo Whisper',
        message: 'Verificando caché y compilando sesión ONNX…',
      },
    });

    try {
      const prep = await this.prepareModelWithFallback(token, config);
      if (this.sessionToken !== token || this.isStopping) {
        await this.capture.releaseAllImmediate();
        sharedWhisperWorker.release('live', token);
        return;
      }

      if (prep.fallbackNotice) {
        this.effectivePreference = 'wasm';
      }

      const streamMeta = await this.capture.startStreaming({
        onSegment: (segment) => {
          this.handleVadSegment(token, segment);
        },
        onRmsLevel: (rms) => {
          if (!this.isListeningActive || this.sessionToken !== token) return;
          this.emit({ micLevelRms: rms });
        },
        onUnexpectedStop: (reason) => {
          if (this.sessionToken !== token) return;
          void this.handleUnexpectedMicLoss(token, reason);
        },
        onDeviceNotice: (notice) => {
          if (this.sessionToken !== token) return;
          this.emit({ deviceNotice: notice || null });
        },
      });

      this.isListeningActive = true;
      this.startElapsedTimer();
      this.emit({
        status: 'listening',
        statusMessage: 'Escuchando tu voz continuamente…',
        activeBackend: prep.backendUsed,
        fallbackNotice: prep.fallbackNotice,
        modelProgress: null,
        errorMessage: null,
        deviceNotice: null,
        nativeSampleRate: streamMeta.nativeSampleRate,
      });
    } catch (err) {
      const message =
        err instanceof Error && err.message === 'CANCELLED_LIVE'
          ? null
          : err instanceof Error
            ? err.message
            : 'No se pudo inicializar la sesión de traducción en directo.';
      if (message === null) {
        await this.capture.releaseAllImmediate();
        sharedWhisperWorker.release('live', token);
        this.emit({
          status: 'stopped',
          statusMessage: 'Escucha detenida.',
          modelProgress: null,
          micLevelRms: 0,
        });
      } else {
        await this.cleanupOnFailure(token, message);
      }
    }
  }

  private handleVadSegment(token: string, segment: VadSegmentOutput): void {
    if (this.sessionToken !== token || (!this.isListeningActive && !this.isStopping)) {
      return;
    }

    const item: QueuedAudioItem<VadSplitReason> = {
      id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      samples: segment.samples,
      audioDurationMs: segment.durationMs,
      capturedAt: segment.capturedAt,
      meta: segment.splitReason,
    };

    const enqueued = this.queue.enqueue(item);
    if (enqueued.saturatedNow) {
      this.capture.setIntakePaused(true);
      this.emit({ intakePaused: true });
    } else {
      this.emit({});
    }

    if (enqueued.accepted) {
      void this.pumpQueue(token);
    }
  }

  private async pumpQueue(token: string): Promise<void> {
    if (this.sessionToken !== token) return;

    while (this.sessionToken === token) {
      const next = this.queue.dequeueNext();
      if (!next) {
        if (!this.queue.isAtCapacity() && this.isListeningActive) {
          this.capture.setIntakePaused(false);
        }
        if (this.isListeningActive && !this.isStopping) {
          this.emit({
            status: 'listening',
            statusMessage: 'Escuchando tu voz continuamente…',
            provisionalText: '',
            intakePaused: this.queue.isAtCapacity(),
          });
        }
        return;
      }

      this.emit({
        status: this.isStopping ? 'stopping' : 'translating',
        statusMessage: this.isStopping
          ? 'Procesando fragmentos pendientes…'
          : 'Traduciendo intervención al inglés…',
        provisionalText: '',
      });

      try {
        const translated = await this.translateChunkWithFallback(token, next);
        const completedAt = Date.now();
        const latencyMs = completedAt - next.capturedAt;

        this.queue.markFinished(latencyMs, translated.processingTimeMs);

        if (this.sessionToken !== token) return;

        if (!this.queue.isAtCapacity() && this.isListeningActive) {
          this.capture.setIntakePaused(false);
        }

        const cleanText = translated.text.trim();
        let nextSegments = this.snapshot.segments;

        if (cleanText.length > 0) {
          this.segmentCounter += 1;
          const newSegment: LiveTranslationSegment = {
            id: next.id,
            index: this.segmentCounter,
            text: cleanText,
            capturedAt: next.capturedAt,
            completedAt,
            audioDurationMs: next.audioDurationMs,
            processingMs: translated.processingTimeMs,
            latencyMs,
            backendUsed: translated.backendUsed,
            splitReason: next.meta,
          };
          nextSegments = [...this.snapshot.segments, newSegment];
        }

        this.emit({
          activeBackend: translated.backendUsed,
          provisionalText: '',
          segments: nextSegments,
          intakePaused: this.isListeningActive && this.queue.isAtCapacity(),
        });

        if (this.activeConfig && nextSegments.length > 0) {
          void saveRecoverableLiveSession({
            sourceLanguage: this.activeConfig.sourceLanguage,
            modelId: this.activeConfig.modelId,
            segments: nextSegments,
            elapsedMs: this.snapshot.sessionElapsedMs,
            interruptionReason: null,
          });
        }
      } catch (err) {
        this.queue.markFinished();
        if (this.sessionToken !== token) return;

        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo traducir el fragmento de audio.';

        if (msg === 'CANCELLED_LIVE') {
          return;
        }

        await this.capture.releaseAllImmediate();
        this.isListeningActive = false;
        this.isStopping = false;
        this.stopElapsedTimer();
        sharedWhisperWorker.release('live', token);
        this.sessionToken = null;

        this.emit({
          status: 'error',
          statusMessage: 'Error durante la traducción en directo.',
          errorMessage: msg,
          provisionalText: '',
          micLevelRms: 0,
          intakePaused: false,
        });
        return;
      }
    }
  }

  public async stop(): Promise<void> {
    const token = this.sessionToken;
    if (!token || !this.isRunning()) {
      return;
    }

    if (this.snapshot.status === 'requesting_mic' || this.snapshot.status === 'loading_model') {
      this.isStopping = true;
      this.abortActiveRequest?.();
      await this.capture.releaseAllImmediate();
      sharedWhisperWorker.resetWorker('live');
      sharedWhisperWorker.release('live', token);
      this.sessionToken = null;
      this.isStopping = false;
      this.emit({
        status: 'stopped',
        statusMessage: 'Sesión detenida.',
        modelProgress: null,
        provisionalText: '',
        micLevelRms: 0,
        intakePaused: false,
      });
      return;
    }

    this.isListeningActive = false;
    this.isStopping = true;

    this.emit({
      status: 'stopping',
      statusMessage: 'Procesando fragmentos pendientes…',
      micLevelRms: 0,
      intakePaused: false,
    });

    const trailingSegments = await this.capture.stopAndFlush();
    for (const seg of trailingSegments) {
      if (this.sessionToken !== token) break;
      const item: QueuedAudioItem<VadSplitReason> = {
        id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        samples: seg.samples,
        audioDurationMs: seg.durationMs,
        capturedAt: seg.capturedAt,
        meta: seg.splitReason,
      };
      this.queue.enqueue(item);
    }

    if (trailingSegments.length > 0 && this.sessionToken === token) {
      void this.pumpQueue(token);
    }

    await this.queue.waitUntilIdle();

    this.stopElapsedTimer();
    this.isStopping = false;
    if (this.sessionToken === token) {
      sharedWhisperWorker.release('live', token);
      this.sessionToken = null;
    }

    if (this.snapshot.status !== 'error') {
      this.emit({
        status: 'stopped',
        statusMessage: 'Escucha detenida.',
        provisionalText: '',
        micLevelRms: 0,
        intakePaused: false,
      });
    }
  }

  public discardPending(): void {
    const cleared = this.queue.clearPending();
    if (cleared > 0 && this.isListeningActive) {
      this.capture.setIntakePaused(false);
    }
    this.emit({
      intakePaused: false,
    });
  }

  public restoreSegments(segments: LiveTranslationSegment[], elapsedMs = 0): void {
    if (segments.length === 0) return;
    this.segmentCounter = segments.reduce((max, s) => Math.max(max, s.index), 0);
    this.emit({
      segments: [...segments],
      sessionElapsedMs: elapsedMs,
      statusMessage: 'Sesión recuperada desde almacenamiento local.',
      errorMessage: null,
      deviceNotice: null,
    });
  }

  public clearOutput(): void {
    // Limpiar borra texto, vista provisional y métricas manteniendo activa la escucha
    this.queue.resetMetrics();
    this.segmentCounter = 0;
    void clearRecoverableLiveSession();
    this.emit({
      segments: [],
      provisionalText: '',
      deviceNotice: null,
      errorMessage: this.snapshot.status === 'error' ? null : this.snapshot.errorMessage,
    });
  }

  public dispose(): void {
    this.abortActiveRequest?.();
    this.stopElapsedTimer();
    this.isListeningActive = false;
    this.isStopping = false;
    const token = this.sessionToken;
    this.sessionToken = null;
    this.queue.resetAll();
    void this.capture.releaseAllImmediate();
    if (token) {
      sharedWhisperWorker.resetWorker('live');
      sharedWhisperWorker.release('live', token);
    }
    this.onUpdate = null;
  }

  private async handleUnexpectedMicLoss(token: string, reason: string): Promise<void> {
    this.isListeningActive = false;
    this.isStopping = true;
    await this.queue.waitUntilIdle();
    this.stopElapsedTimer();
    this.isStopping = false;
    if (this.sessionToken === token) {
      sharedWhisperWorker.release('live', token);
      this.sessionToken = null;
    }
    if (this.activeConfig && this.snapshot.segments.length > 0) {
      void saveRecoverableLiveSession({
        sourceLanguage: this.activeConfig.sourceLanguage,
        modelId: this.activeConfig.modelId,
        segments: this.snapshot.segments,
        elapsedMs: this.snapshot.sessionElapsedMs,
        interruptionReason: reason,
      });
    }
    this.emit({
      status: 'error',
      statusMessage: 'Se interrumpió la captura del micrófono.',
      errorMessage: reason,
      provisionalText: '',
      micLevelRms: 0,
      intakePaused: false,
      deviceNotice: null,
    });
  }

  private async cleanupOnFailure(
    token: string,
    errorMessage: string,
    errorReason: MicFailureReason | null = null
  ): Promise<void> {
    this.isListeningActive = false;
    this.isStopping = false;
    this.stopElapsedTimer();
    await this.capture.releaseAllImmediate();
    sharedWhisperWorker.release('live', token);
    if (this.sessionToken === token) {
      this.sessionToken = null;
    }
    this.emit({
      status: 'error',
      statusMessage: 'No se pudo iniciar Traducción en directo.',
      errorMessage,
      errorReason,
      modelProgress: null,
      provisionalText: '',
      micLevelRms: 0,
      intakePaused: false,
    });
  }

  private async prepareModelWithFallback(
    token: string,
    config: LiveTranslationConfig
  ): Promise<{ backendUsed: ActiveBackend; fallbackNotice: string | null }> {
    try {
      return await this.runPrepareOnce(token, config.modelId, config.devicePreference);
    } catch (err) {
      if (
        config.devicePreference !== 'auto' ||
        this.sessionToken !== token ||
        this.isStopping ||
        (err instanceof Error && err.message === 'CANCELLED_LIVE')
      ) {
        throw err;
      }

      const reason = err instanceof Error ? err.message : 'WebGPU no respondió';
      const fallbackNotice = `WebGPU no pudo preparar el modelo (${reason}). Usando WebAssembly (CPU).`;
      this.emit({ fallbackNotice });

      const wasmRes = await this.runPrepareOnce(token, config.modelId, 'wasm');
      return {
        backendUsed: wasmRes.backendUsed,
        fallbackNotice,
      };
    }
  }

  private runPrepareOnce(
    token: string,
    modelId: LiveTranslationConfig['modelId'],
    devicePreference: DevicePreference
  ): Promise<{ backendUsed: ActiveBackend; fallbackNotice: string | null }> {
    return new Promise((resolve, reject) => {
      const worker = sharedWhisperWorker.getWorker();
      const requestId = `prep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const fileProgress: Record<string, { progress: number; loaded?: number; total?: number }> = {};

      let substageLabel = 'Verificando modelo Whisper';
      let message = 'Inicializando motor Whisper…';

      const timer = setTimeout(() => {
        cleanup();
        sharedWhisperWorker.resetWorker('live');
        reject(new Error('Tiempo de espera agotado al preparar el modelo Whisper.'));
      }, PREPARE_TIMEOUT_MS);

      const computeProgress = (): LiveModelProgress => {
        const items = Object.values(fileProgress);
        if (items.length === 0) {
          return { overallProgress: 0, substageLabel, message };
        }
        let loaded = 0;
        let total = 0;
        let hasBytes = false;
        for (const item of items) {
          if (typeof item.loaded === 'number' && typeof item.total === 'number' && item.total > 0) {
            hasBytes = true;
            loaded += item.loaded;
            total += item.total;
          }
        }
        const pct =
          hasBytes && total > 0
            ? Math.min(100, Math.round((loaded / total) * 100))
            : Math.min(
                100,
                Math.round(items.reduce((acc, item) => acc + item.progress, 0) / items.length)
              );
        return { overallProgress: pct, substageLabel, message };
      };

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== requestId || this.sessionToken !== token) return;

        if (data.type === 'stage') {
          if (typeof data.substageLabel === 'string') substageLabel = data.substageLabel;
          if (typeof data.message === 'string') message = data.message;
          this.emit({ modelProgress: computeProgress() });
        } else if (data.type === 'model-progress') {
          const file = String(data.file || 'modelo');
          const pct =
            data.status === 'done' || data.status === 'ready'
              ? 100
              : typeof data.progress === 'number'
                ? Math.round(data.progress)
                : 0;
          fileProgress[file] = { progress: pct, loaded: data.loaded, total: data.total };
          this.emit({ modelProgress: computeProgress() });
        } else if (data.type === 'prepare-model-result') {
          cleanup();
          resolve({
            backendUsed: data.backendUsed === 'webgpu' ? 'webgpu' : 'wasm',
            fallbackNotice:
              typeof data.fallbackNotice === 'string' ? data.fallbackNotice : null,
          });
        } else if (data.type === 'prepare-model-error') {
          cleanup();
          reject(new Error(data.error || 'No se pudo cargar el modelo Whisper.'));
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        sharedWhisperWorker.resetWorker('live');
        reject(new Error(err.message || 'Fallo interno al preparar el worker Whisper.'));
      };

      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        this.abortActiveRequest = null;
      };

      this.abortActiveRequest = () => {
        cleanup();
        reject(new Error('CANCELLED_LIVE'));
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.postMessage({
        id: requestId,
        action: 'prepare-model',
        modelId,
        devicePreference,
      });
    });
  }

  private async translateChunkWithFallback(
    token: string,
    item: QueuedAudioItem<VadSplitReason>
  ): Promise<{ text: string; backendUsed: ActiveBackend; processingTimeMs: number }> {
    const config = this.activeConfig;
    if (!config) {
      throw new Error('Configuración de traducción no disponible.');
    }

    const canFallback = this.effectivePreference === 'auto';
    const copyBuffer = item.samples.slice(0).buffer;
    const backupBuffer = canFallback ? item.samples.slice(0).buffer : null;

    try {
      return await this.runTranslateChunkOnce(
        token,
        copyBuffer,
        config.modelId,
        config.sourceLanguage,
        this.effectivePreference
      );
    } catch (err) {
      if (
        !canFallback ||
        !backupBuffer ||
        this.sessionToken !== token ||
        (err instanceof Error && err.message === 'CANCELLED_LIVE')
      ) {
        throw err;
      }

      const reason = err instanceof Error ? err.message : 'WebGPU no respondió';
      const fallbackNotice = `WebGPU falló durante la traducción (${reason}). Cambiando automáticamente a WebAssembly (CPU).`;
      this.effectivePreference = 'wasm';
      this.emit({ fallbackNotice, activeBackend: 'wasm', provisionalText: '' });

      return this.runTranslateChunkOnce(
        token,
        backupBuffer,
        config.modelId,
        config.sourceLanguage,
        'wasm'
      );
    }
  }

  private runTranslateChunkOnce(
    token: string,
    pcmBuffer: ArrayBuffer,
    modelId: LiveTranslationConfig['modelId'],
    sourceLanguage: string,
    devicePreference: DevicePreference
  ): Promise<{ text: string; backendUsed: ActiveBackend; processingTimeMs: number }> {
    return new Promise((resolve, reject) => {
      const worker = sharedWhisperWorker.getWorker();
      const requestId = `live-chunk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const timeoutMs =
        devicePreference === 'wasm' ? CHUNK_TIMEOUT_WASM_MS : CHUNK_TIMEOUT_WEBGPU_MS;

      const timer = setTimeout(() => {
        cleanup();
        sharedWhisperWorker.resetWorker('live');
        reject(
          new Error(
            `Sin respuesta tras ${Math.round(timeoutMs / 1000)} s al traducir un fragmento.`
          )
        );
      }, timeoutMs);

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== requestId || this.sessionToken !== token) return;

        if (data.type === 'translate-chunk-progress') {
          this.emit({
            provisionalText:
              typeof data.provisionalText === 'string' ? data.provisionalText : '',
          });
        } else if (data.type === 'translate-chunk-result') {
          cleanup();
          resolve({
            text: typeof data.text === 'string' ? data.text : '',
            backendUsed: data.backendUsed === 'webgpu' ? 'webgpu' : 'wasm',
            processingTimeMs:
              typeof data.processingTimeMs === 'number' ? data.processingTimeMs : 0,
          });
        } else if (data.type === 'translate-chunk-error') {
          cleanup();
          reject(new Error(data.error || 'Error al traducir el fragmento de voz.'));
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        sharedWhisperWorker.resetWorker('live');
        reject(new Error(err.message || 'Fallo interno en el worker de Whisper.'));
      };

      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        this.abortActiveRequest = null;
      };

      this.abortActiveRequest = () => {
        cleanup();
        reject(new Error('CANCELLED_LIVE'));
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.postMessage(
        {
          id: requestId,
          action: 'translate-chunk',
          pcmBuffer,
          modelId,
          sourceLanguage,
          devicePreference,
        },
        [pcmBuffer]
      );
    });
  }
}
