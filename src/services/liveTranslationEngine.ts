import TranslationWorker from '../workers/translation.worker?worker';
import {
  INTERPRETER_TRANSLATOR_LABEL,
  getInterpreterLanguageLabel,
  toIsoLanguageCode,
} from './interpreterLanguages';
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
  TranslationRequest,
  TranslationResult,
  VadSplitReason,
} from '../types/liveTranslation';

const PREPARE_TIMEOUT_MS = 90_000;
const CHUNK_TIMEOUT_WEBGPU_MS = 60_000;
const CHUNK_TIMEOUT_WASM_MS = 120_000;
const TRANSLATE_TEXT_TIMEOUT_MS = 45_000;

export function createInitialLiveSnapshot(): LiveSessionSnapshot {
  return {
    status: 'idle',
    statusMessage: 'Listo para escuchar y traducir localmente entre dos idiomas.',
    loadingPhase: null,
    activeBackend: null,
    activeTranslationBackend: null,
    fallbackNotice: null,
    errorMessage: null,
    errorReason: null,
    provisionalText: '',
    translationPending: false,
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

  private translationWorker: Worker | null = null;
  private snapshot: LiveSessionSnapshot = createInitialLiveSnapshot();
  private onUpdate: ((next: LiveSessionSnapshot) => void) | null = null;

  private sessionToken: string | null = null;
  private activeConfig: LiveTranslationConfig | null = null;
  private effectiveAsrPreference: DevicePreference = 'auto';
  private effectiveTranslatorPreference: DevicePreference = 'auto';
  private isListeningActive: boolean = false;
  private isStopping: boolean = false;
  private segmentCounter: number = 0;
  private startedAtMs: number = 0;
  private elapsedTimerId: ReturnType<typeof setInterval> | null = null;
  private abortActiveRequest: (() => void) | null = null;

  private getTranslationWorker(): Worker {
    if (!this.translationWorker) {
      this.translationWorker = new TranslationWorker();
    }
    return this.translationWorker;
  }

  private resetTranslationWorker(): void {
    if (this.translationWorker) {
      this.translationWorker.terminate();
      this.translationWorker = null;
    }
  }

  public releaseTranslatorMemory(): void {
    if (this.isRunning()) return;
    if (!this.translationWorker) return;
    const worker = this.translationWorker;
    try {
      worker.postMessage({ id: `dispose-${Date.now()}`, action: 'dispose' });
    } catch {
      // Ignorar si ya estaba cerrándose
    }
    this.resetTranslationWorker();
  }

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

    if (config.sourceLanguage === config.targetLanguage) {
      this.emit({
        status: 'error',
        errorMessage: 'El idioma de origen y el de destino deben ser diferentes.',
        statusMessage: 'Elige dos idiomas distintos para iniciar el intérprete.',
      });
      return;
    }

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
    this.effectiveAsrPreference = config.devicePreference;
    this.effectiveTranslatorPreference = config.devicePreference;
    this.isListeningActive = false;
    this.isStopping = false;
    this.queue.resetAll();

    this.emit({
      status: 'requesting_mic',
      loadingPhase: null,
      statusMessage: 'Solicitando permiso de micrófono…',
      errorMessage: null,
      errorReason: null,
      fallbackNotice: null,
      provisionalText: '',
      translationPending: false,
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
      loadingPhase: 'whisper',
      statusMessage: 'Preparando modelo Whisper (reconocimiento)…',
      modelProgress: {
        overallProgress: 0,
        substageLabel: 'Paso 1/2 · Whisper ASR',
        message: 'Verificando caché y compilando sesión ONNX…',
      },
    });

    try {
      const asrPrep = await this.prepareWhisperWithFallback(token, config);
      if (this.sessionToken !== token || this.isStopping) {
        await this.capture.releaseAllImmediate();
        sharedWhisperWorker.release('live', token);
        return;
      }

      if (asrPrep.fallbackNotice) {
        this.effectiveAsrPreference = 'wasm';
      }

      this.emit({
        status: 'loading_model',
        loadingPhase: 'translator',
        activeBackend: asrPrep.backendUsed,
        fallbackNotice: asrPrep.fallbackNotice,
        statusMessage: `Preparando traductor ${INTERPRETER_TRANSLATOR_LABEL}…`,
        modelProgress: {
          overallProgress: 0,
          substageLabel: `Paso 2/2 · ${INTERPRETER_TRANSLATOR_LABEL}`,
          message: `Verificando caché de ${INTERPRETER_TRANSLATOR_LABEL}…`,
        },
      });

      const mtPrep = await this.prepareTranslatorWithFallback(token, config);
      if (this.sessionToken !== token || this.isStopping) {
        await this.capture.releaseAllImmediate();
        sharedWhisperWorker.release('live', token);
        return;
      }

      if (mtPrep.fallbackNotice) {
        this.effectiveTranslatorPreference = 'wasm';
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
      const combinedFallback = mtPrep.fallbackNotice ?? asrPrep.fallbackNotice ?? null;

      this.emit({
        status: 'listening',
        loadingPhase: null,
        statusMessage: 'Escuchando tu voz continuamente…',
        activeBackend: asrPrep.backendUsed,
        activeTranslationBackend: mtPrep.backendUsed,
        fallbackNotice: combinedFallback,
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
            : 'No se pudo inicializar el intérprete en directo.';
      if (message === null) {
        await this.capture.releaseAllImmediate();
        sharedWhisperWorker.release('live', token);
        this.emit({
          status: 'stopped',
          loadingPhase: null,
          statusMessage: 'Escucha detenida.',
          modelProgress: null,
          translationPending: false,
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
            translationPending: false,
            intakePaused: this.queue.isAtCapacity(),
          });
        }
        return;
      }

      const config = this.activeConfig;
      if (!config) return;

      const targetLabel = getInterpreterLanguageLabel(config.targetLanguage);
      this.emit({
        status: this.isStopping ? 'stopping' : 'translating',
        statusMessage: this.isStopping
          ? 'Procesando fragmentos pendientes…'
          : `Transcribiendo y traduciendo a ${targetLabel}…`,
        provisionalText: '',
        translationPending: false,
      });

      try {
        // Etapa 1: Whisper ASR (task: 'transcribe') -> texto original
        const transcribed = await this.transcribeChunkWithFallback(token, next);
        if (this.sessionToken !== token) return;

        const cleanSource = transcribed.text.trim();
        let nextSegments = this.snapshot.segments;

        if (cleanSource.length === 0) {
          const completedAt = Date.now();
          const latencyMs = completedAt - next.capturedAt;
          this.queue.markFinished(latencyMs, transcribed.processingTimeMs);

          if (!this.queue.isAtCapacity() && this.isListeningActive) {
            this.capture.setIntakePaused(false);
          }

          this.emit({
            activeBackend: transcribed.backendUsed,
            provisionalText: '',
            translationPending: false,
            intakePaused: this.isListeningActive && this.queue.isAtCapacity(),
          });
          continue;
        }

        // Etapa 2: Traductor textual versorMT-EU10
        this.emit({
          activeBackend: transcribed.backendUsed,
          provisionalText: cleanSource,
          translationPending: true,
        });

        const translationRequest: TranslationRequest = {
          text: cleanSource,
          sourceLanguage: toIsoLanguageCode(config.sourceLanguage),
          targetLanguage: toIsoLanguageCode(config.targetLanguage),
        };

        const translated = await this.translateTextWithFallback(token, translationRequest);
        if (this.sessionToken !== token) return;

        const completedAt = Date.now();
        const totalProcessingMs = transcribed.processingTimeMs + translated.processingTimeMs;
        const latencyMs = completedAt - next.capturedAt;

        this.queue.markFinished(latencyMs, totalProcessingMs);

        if (!this.queue.isAtCapacity() && this.isListeningActive) {
          this.capture.setIntakePaused(false);
        }

        this.segmentCounter += 1;
        const newSegment: LiveTranslationSegment = {
          id: next.id,
          index: this.segmentCounter,
          sourceText: cleanSource,
          translatedText: translated.translatedText.trim(),
          sourceLanguage: config.sourceLanguage,
          targetLanguage: config.targetLanguage,
          capturedAt: next.capturedAt,
          completedAt,
          audioDurationMs: next.audioDurationMs,
          asrProcessingMs: transcribed.processingTimeMs,
          translationProcessingMs: translated.processingTimeMs,
          processingMs: totalProcessingMs,
          latencyMs,
          backendUsed: transcribed.backendUsed,
          translationBackendUsed: translated.backendUsed,
          splitReason: next.meta,
        };
        nextSegments = [...this.snapshot.segments, newSegment];

        this.emit({
          activeBackend: transcribed.backendUsed,
          activeTranslationBackend: translated.backendUsed,
          provisionalText: '',
          translationPending: false,
          segments: nextSegments,
          intakePaused: this.isListeningActive && this.queue.isAtCapacity(),
        });

        void saveRecoverableLiveSession({
          sourceLanguage: config.sourceLanguage,
          targetLanguage: config.targetLanguage,
          modelId: config.modelId,
          segments: nextSegments,
          elapsedMs: this.snapshot.sessionElapsedMs,
          interruptionReason: null,
        });
      } catch (err) {
        this.queue.markFinished();
        if (this.sessionToken !== token) return;

        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo completar la interpretación del fragmento.';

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
          loadingPhase: null,
          statusMessage: 'Error durante la interpretación en directo.',
          errorMessage: msg,
          provisionalText: '',
          translationPending: false,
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
      this.resetTranslationWorker();
      this.sessionToken = null;
      this.isStopping = false;
      this.emit({
        status: 'stopped',
        loadingPhase: null,
        statusMessage: 'Sesión detenida.',
        modelProgress: null,
        provisionalText: '',
        translationPending: false,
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
        loadingPhase: null,
        statusMessage: 'Escucha detenida.',
        provisionalText: '',
        translationPending: false,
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
      translationPending: false,
    });
  }

  public clearOutput(): void {
    this.queue.resetMetrics();
    this.segmentCounter = 0;
    void clearRecoverableLiveSession();
    this.emit({
      segments: [],
      provisionalText: '',
      translationPending: false,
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
    this.resetTranslationWorker();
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
        targetLanguage: this.activeConfig.targetLanguage,
        modelId: this.activeConfig.modelId,
        segments: this.snapshot.segments,
        elapsedMs: this.snapshot.sessionElapsedMs,
        interruptionReason: reason,
      });
    }
    this.emit({
      status: 'error',
      loadingPhase: null,
      statusMessage: 'Se interrumpió la captura del micrófono.',
      errorMessage: reason,
      provisionalText: '',
      translationPending: false,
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
      loadingPhase: null,
      statusMessage: 'No se pudo iniciar el intérprete en directo.',
      errorMessage,
      errorReason,
      modelProgress: null,
      provisionalText: '',
      translationPending: false,
      micLevelRms: 0,
      intakePaused: false,
    });
  }

  private async prepareWhisperWithFallback(
    token: string,
    config: LiveTranslationConfig
  ): Promise<{ backendUsed: ActiveBackend; fallbackNotice: string | null }> {
    try {
      return await this.runPrepareWhisperOnce(token, config.modelId, config.devicePreference);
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
      const fallbackNotice = `WebGPU no pudo preparar Whisper (${reason}). Usando WebAssembly (CPU).`;
      this.emit({ fallbackNotice });

      const wasmRes = await this.runPrepareWhisperOnce(token, config.modelId, 'wasm');
      return { backendUsed: wasmRes.backendUsed, fallbackNotice };
    }
  }

  private runPrepareWhisperOnce(
    token: string,
    modelId: LiveTranslationConfig['modelId'],
    devicePreference: DevicePreference
  ): Promise<{ backendUsed: ActiveBackend; fallbackNotice: string | null }> {
    return new Promise((resolve, reject) => {
      const worker = sharedWhisperWorker.getWorker();
      const requestId = `prep-asr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const fileProgress: Record<string, { progress: number; loaded?: number; total?: number }> = {};

      let substageLabel = 'Paso 1/2 · Whisper ASR';
      let message = 'Inicializando motor Whisper…';

      const timer = setTimeout(() => {
        cleanup();
        sharedWhisperWorker.resetWorker('live');
        reject(new Error('Tiempo de espera agotado al preparar el modelo Whisper.'));
      }, PREPARE_TIMEOUT_MS);

      const computeProgress = (): LiveModelProgress =>
        computeAggregateProgress(fileProgress, substageLabel, message);

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== requestId || this.sessionToken !== token) return;

        if (data.type === 'stage') {
          if (typeof data.substageLabel === 'string') {
            substageLabel = `Paso 1/2 · ${data.substageLabel}`;
          }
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

  private async prepareTranslatorWithFallback(
    token: string,
    config: LiveTranslationConfig
  ): Promise<{ backendUsed: ActiveBackend; fallbackNotice: string | null }> {
    try {
      return await this.runPrepareTranslatorOnce(token, config.devicePreference);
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
      const fallbackNotice = `WebGPU no pudo preparar ${INTERPRETER_TRANSLATOR_LABEL} (${reason}). Usando WebAssembly (CPU).`;
      this.emit({ fallbackNotice });

      const wasmRes = await this.runPrepareTranslatorOnce(token, 'wasm');
      return { backendUsed: wasmRes.backendUsed, fallbackNotice };
    }
  }

  private runPrepareTranslatorOnce(
    token: string,
    devicePreference: DevicePreference
  ): Promise<{ backendUsed: ActiveBackend; fallbackNotice: string | null }> {
    return new Promise((resolve, reject) => {
      const worker = this.getTranslationWorker();
      const requestId = `prep-mt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const fileProgress: Record<string, { progress: number; loaded?: number; total?: number }> = {};

      let substageLabel = `Paso 2/2 · ${INTERPRETER_TRANSLATOR_LABEL}`;
      let message = `Preparando ${INTERPRETER_TRANSLATOR_LABEL}…`;

      const timer = setTimeout(() => {
        cleanup();
        this.resetTranslationWorker();
        reject(
          new Error(
            `Tiempo de espera agotado al preparar ${INTERPRETER_TRANSLATOR_LABEL}.`
          )
        );
      }, PREPARE_TIMEOUT_MS);

      const computeProgress = (): LiveModelProgress =>
        computeAggregateProgress(fileProgress, substageLabel, message);

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== requestId || this.sessionToken !== token) return;

        if (data.type === 'stage') {
          if (typeof data.substageLabel === 'string') {
            substageLabel = `Paso 2/2 · ${data.substageLabel}`;
          }
          if (typeof data.message === 'string') message = data.message;
          this.emit({ modelProgress: computeProgress() });
        } else if (data.type === 'model-progress') {
          const file = String(data.file || 'traductor');
          const pct =
            data.status === 'done' || data.status === 'ready'
              ? 100
              : typeof data.progress === 'number'
                ? Math.round(data.progress)
                : 0;
          fileProgress[file] = { progress: pct, loaded: data.loaded, total: data.total };
          this.emit({ modelProgress: computeProgress() });
        } else if (data.type === 'prepare-translator-result') {
          cleanup();
          resolve({
            backendUsed: data.backendUsed === 'webgpu' ? 'webgpu' : 'wasm',
            fallbackNotice:
              typeof data.fallbackNotice === 'string' ? data.fallbackNotice : null,
          });
        } else if (data.type === 'prepare-translator-error') {
          cleanup();
          reject(
            new Error(
              data.error || `No se pudo cargar ${INTERPRETER_TRANSLATOR_LABEL}.`
            )
          );
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        this.resetTranslationWorker();
        reject(
          new Error(
            err.message || `Fallo interno en el worker de ${INTERPRETER_TRANSLATOR_LABEL}.`
          )
        );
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
        action: 'prepare-translator',
        devicePreference,
      });
    });
  }

  private async transcribeChunkWithFallback(
    token: string,
    item: QueuedAudioItem<VadSplitReason>
  ): Promise<{ text: string; backendUsed: ActiveBackend; processingTimeMs: number }> {
    const config = this.activeConfig;
    if (!config) {
      throw new Error('Configuración del intérprete no disponible.');
    }

    const canFallback = this.effectiveAsrPreference === 'auto';
    const copyBuffer = item.samples.slice(0).buffer;
    const backupBuffer = canFallback ? item.samples.slice(0).buffer : null;

    try {
      return await this.runTranscribeChunkOnce(
        token,
        copyBuffer,
        config.modelId,
        config.sourceLanguage,
        this.effectiveAsrPreference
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
      const fallbackNotice = `WebGPU falló durante el reconocimiento (${reason}). Cambiando Whisper a WebAssembly (CPU).`;
      this.effectiveAsrPreference = 'wasm';
      this.emit({ fallbackNotice, activeBackend: 'wasm', provisionalText: '' });

      return this.runTranscribeChunkOnce(
        token,
        backupBuffer,
        config.modelId,
        config.sourceLanguage,
        'wasm'
      );
    }
  }

  private runTranscribeChunkOnce(
    token: string,
    pcmBuffer: ArrayBuffer,
    modelId: LiveTranslationConfig['modelId'],
    sourceLanguage: string,
    devicePreference: DevicePreference
  ): Promise<{ text: string; backendUsed: ActiveBackend; processingTimeMs: number }> {
    return new Promise((resolve, reject) => {
      const worker = sharedWhisperWorker.getWorker();
      const requestId = `live-asr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const timeoutMs =
        devicePreference === 'wasm' ? CHUNK_TIMEOUT_WASM_MS : CHUNK_TIMEOUT_WEBGPU_MS;

      const timer = setTimeout(() => {
        cleanup();
        sharedWhisperWorker.resetWorker('live');
        reject(
          new Error(
            `Sin respuesta tras ${Math.round(timeoutMs / 1000)} s al transcribir un fragmento.`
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
          reject(new Error(data.error || 'Error al reconocer el fragmento de voz.'));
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

  private async translateTextWithFallback(
    token: string,
    request: TranslationRequest
  ): Promise<TranslationResult> {
    const canFallback = this.effectiveTranslatorPreference === 'auto';
    try {
      return await this.runTranslateTextOnce(
        token,
        request,
        this.effectiveTranslatorPreference
      );
    } catch (err) {
      if (
        !canFallback ||
        this.sessionToken !== token ||
        (err instanceof Error && err.message === 'CANCELLED_LIVE')
      ) {
        throw err;
      }

      const reason = err instanceof Error ? err.message : 'WebGPU no respondió';
      const fallbackNotice = `WebGPU falló al traducir (${reason}). Cambiando ${INTERPRETER_TRANSLATOR_LABEL} a WebAssembly (CPU).`;
      this.effectiveTranslatorPreference = 'wasm';
      this.emit({ fallbackNotice, activeTranslationBackend: 'wasm' });

      return this.runTranslateTextOnce(token, request, 'wasm');
    }
  }

  private runTranslateTextOnce(
    token: string,
    request: TranslationRequest,
    devicePreference: DevicePreference
  ): Promise<TranslationResult> {
    return new Promise((resolve, reject) => {
      const worker = this.getTranslationWorker();
      const requestId = `live-mt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const timer = setTimeout(() => {
        cleanup();
        this.resetTranslationWorker();
        reject(
          new Error(
            `Sin respuesta tras ${Math.round(TRANSLATE_TEXT_TIMEOUT_MS / 1000)} s al traducir con ${INTERPRETER_TRANSLATOR_LABEL}.`
          )
        );
      }, TRANSLATE_TEXT_TIMEOUT_MS);

      const handleMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || data.id !== requestId || this.sessionToken !== token) return;

        if (data.type === 'translate-result') {
          cleanup();
          resolve({
            translatedText:
              typeof data.translatedText === 'string' ? data.translatedText : '',
            processingTimeMs:
              typeof data.processingTimeMs === 'number' ? data.processingTimeMs : 0,
            backendUsed: data.backendUsed === 'webgpu' ? 'webgpu' : 'wasm',
            fallbackNotice:
              typeof data.fallbackNotice === 'string' ? data.fallbackNotice : null,
          });
        } else if (data.type === 'translate-error') {
          cleanup();
          reject(
            new Error(
              data.error || `Error al traducir con ${INTERPRETER_TRANSLATOR_LABEL}.`
            )
          );
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        this.resetTranslationWorker();
        reject(
          new Error(
            err.message || `Fallo interno en el worker de ${INTERPRETER_TRANSLATOR_LABEL}.`
          )
        );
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
        action: 'translate',
        request,
        devicePreference,
      });
    });
  }
}

function computeAggregateProgress(
  fileProgress: Record<string, { progress: number; loaded?: number; total?: number }>,
  substageLabel: string,
  message: string
): LiveModelProgress {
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
}
