import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { ConfigurationPanel } from './components/ConfigurationPanel';
import { LiveTranslationStudio } from './components/LiveTranslationStudio';
import { MediaDropzone } from './components/MediaDropzone';
import { ProcessingStatus } from './components/ProcessingStatus';
import { ReferenceSections } from './components/ReferenceSections';
import { TopBar } from './components/TopBar';
import { TranscriptStudio } from './components/TranscriptStudio';
import { TTSWorkspace } from './components/TTSWorkspace';
import {
  clearUserModelOverride,
  detectDeviceCapabilities,
  loadUserModelOverride,
  recommendModelForDevice,
  saveUserModelOverride,
  shouldDeferSwReload,
} from './services/deviceProfile';
import {
  applyServiceWorkerUpdate,
  subscribeServiceWorkerState,
  type ServiceWorkerUpdateState,
} from './services/offlineAudit';
import { sharedWhisperWorker } from './services/sharedWhisperWorker';
import {
  LocalTranscriptionEngine,
  TranscriptionStageError,
  detectWebGPUSupport,
} from './services/transcriptionEngine';
import type {
  EngineDiagnosticReport,
  MediaFileInfo,
  ProgressSnapshot,
  TranscriptChunk,
  TranscriptResult,
  TranscriptionConfig,
  TranscriptionFailureInfo,
} from './types/transcription';
import { formatDuration, inspectMediaFile } from './utils/formatters';

const INITIAL_PROGRESS: ProgressSnapshot = {
  stage: 'idle',
  substageLabel: '',
  message: '',
  ffmpegProgress: 0,
  modelFiles: {},
  overallModelProgress: 0,
  transcriptionProgress: 0,
  streamingPreview: '',
  activeBackend: null,
  startedAt: 0,
  lastActivityAt: 0,
  fallbackNotice: null,
  pcmStats: null,
  diagnosticLogs: [],
};

type WorkspaceTab = 'stt' | 'live' | 'tts';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaElementRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const engineRef = useRef<LocalTranscriptionEngine | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('stt');
  const [webgpuAvailable, setWebgpuAvailable] = useState<boolean | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [media, setMedia] = useState<MediaFileInfo | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const deviceRecommendation = useMemo(() => {
    return recommendModelForDevice(detectDeviceCapabilities(webgpuAvailable));
  }, [webgpuAvailable]);

  const [hasManualModelOverride, setHasManualModelOverride] = useState<boolean>(
    () => loadUserModelOverride() !== null
  );

  const [config, setConfig] = useState<TranscriptionConfig>(() => {
    const initialRec = recommendModelForDevice(detectDeviceCapabilities(null));
    const override = loadUserModelOverride();
    const validOverride =
      override && !initialRec.hiddenModelIds.includes(override) ? override : null;
    return {
      modelId: validOverride ?? initialRec.recommendedModelId,
      language: 'auto',
      devicePreference: 'auto',
      includeTimestamps: true,
    };
  });

  const [progress, setProgress] = useState<ProgressSnapshot>(INITIAL_PROGRESS);
  const [processError, setProcessError] = useState<string | null>(null);
  const [processFailure, setProcessFailure] = useState<TranscriptionFailureInfo | null>(null);
  const [result, setResult] = useState<TranscriptResult | null>(null);
  const [editableText, setEditableText] = useState<string>('');
  const [editableChunks, setEditableChunks] = useState<TranscriptChunk[]>([]);
  const [incomingTtsRequest, setIncomingTtsRequest] = useState<{
    text: string;
    id: number;
  } | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState<boolean>(false);
  const [isClearingCache, setIsClearingCache] = useState<boolean>(false);
  const [diagnosticReport, setDiagnosticReport] = useState<EngineDiagnosticReport | null>(null);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [isLiveActive, setIsLiveActive] = useState<boolean>(false);
  const [isTtsBusy, setIsTtsBusy] = useState<boolean>(false);
  const [swState, setSwState] = useState<ServiceWorkerUpdateState>({
    needRefresh: false,
    offlineReady: false,
  });

  useEffect(() => {
    engineRef.current = new LocalTranscriptionEngine();
    detectWebGPUSupport().then(setWebgpuAvailable);

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const unsubSw = subscribeServiceWorkerState((next) => {
      setSwState(next);
    });

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsubSw();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (media?.objectUrl) {
        URL.revokeObjectURL(media.objectUrl);
      }
    };
  }, [media]);

  const isProcessing =
    progress.stage === 'extracting_audio' ||
    progress.stage === 'loading_model' ||
    progress.stage === 'transcribing';

  const deferSwReload = shouldDeferSwReload({
    isTranscribing: isProcessing,
    isLiveActive,
    isTtsBusy,
    isExportingMp3: isTtsBusy,
  });

  useEffect(() => {
    if (isProcessing) return;
    if (deviceRecommendation.hiddenModelIds.includes(config.modelId)) {
      clearUserModelOverride();
      setHasManualModelOverride(false);
      setConfig((prev) => ({ ...prev, modelId: deviceRecommendation.recommendedModelId }));
      return;
    }
    if (!hasManualModelOverride && config.modelId !== deviceRecommendation.recommendedModelId) {
      setConfig((prev) => ({ ...prev, modelId: deviceRecommendation.recommendedModelId }));
    }
  }, [config.modelId, deviceRecommendation, hasManualModelOverride, isProcessing]);

  // Libera el worker pesado de Whisper al pasar al estudio TTS para no acumular dos modelos en RAM
  useEffect(() => {
    if (
      activeTab === 'tts' &&
      !isProcessing &&
      !isLiveActive &&
      !isDiagnosing &&
      !isClearingCache &&
      sharedWhisperWorker.getActiveOwner() === null
    ) {
      sharedWhisperWorker.resetWorker();
    }
  }, [activeTab, isClearingCache, isDiagnosing, isLiveActive, isProcessing]);

  const handleChangeConfig = (next: TranscriptionConfig) => {
    if (next.modelId !== config.modelId) {
      saveUserModelOverride(next.modelId);
      setHasManualModelOverride(true);
    }
    setConfig(next);
  };

  const handleResetModelOverride = () => {
    clearUserModelOverride();
    setHasManualModelOverride(false);
    setConfig((prev) => ({ ...prev, modelId: deviceRecommendation.recommendedModelId }));
  };

  const mediaExceedsMinimumLimit =
    media !== null &&
    deviceRecommendation.maxAudioDurationSeconds !== null &&
    media.durationSeconds > deviceRecommendation.maxAudioDurationSeconds;

  const triggerFilePicker = () => {
    if (isProcessing || isLiveActive) return;
    setActiveTab('stt');
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (file: File) => {
    setMediaError(null);
    setProcessError(null);
    setProcessFailure(null);

    try {
      const inspected = await inspectMediaFile(file);
      setMedia(inspected);
      setResult(null);
      setEditableText('');
      setEditableChunks([]);
      setProgress(INITIAL_PROGRESS);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'No se pudo leer el archivo seleccionado.';
      setMediaError(msg);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleFileSelected(file);
    }
  };

  const runTranscription = async (targetConfig: TranscriptionConfig) => {
    if (!media || !engineRef.current || isProcessing) return;

    setProcessError(null);
    setProcessFailure(null);
    setResult(null);
    setEditableText('');
    setEditableChunks([]);

    try {
      const output = await engineRef.current.transcribeMedia(media, targetConfig, (snapshot) => {
        setProgress(snapshot);
      });

      setResult(output);
      setEditableText(output.text);
      setEditableChunks(output.chunks);
    } catch (error) {
      if (error instanceof Error && error.message === 'CANCELLED_BY_USER') {
        setProgress({
          ...INITIAL_PROGRESS,
          stage: 'cancelled',
          message: 'Procesamiento cancelado por el usuario.',
        });
        return;
      }

      if (error instanceof TranscriptionStageError) {
        setProcessFailure(error.failure);
        setProcessError(error.failure.message);
        setProgress((prev) => ({
          ...prev,
          stage: 'error',
          substageLabel: error.failure.substageLabel,
          message: error.failure.message,
        }));
        return;
      }

      const msg =
        error instanceof Error
          ? error.message
          : 'Ocurrió un error inesperado durante la transcripción local.';
      setProcessFailure(null);
      setProcessError(msg);
      setProgress((prev) => ({
        ...prev,
        stage: 'error',
        message: msg,
      }));
    }
  };

  const handleStartTranscription = async () => {
    await runTranscription(config);
  };

  const handleRetryWithWasm = () => {
    const nextConfig: TranscriptionConfig = { ...config, devicePreference: 'wasm' };
    setConfig(nextConfig);
    void runTranscription(nextConfig);
  };

  const handleCancelTranscription = () => {
    engineRef.current?.cancel();
    setProcessFailure(null);
    setProgress({
      ...INITIAL_PROGRESS,
      stage: 'cancelled',
      message: 'Procesamiento cancelado.',
    });
  };

  const handleChunkTextChange = (chunkId: string, nextChunkText: string) => {
    setEditableChunks((prev) => {
      const updated = prev.map((chunk) =>
        chunk.id === chunkId ? { ...chunk, text: nextChunkText } : chunk
      );
      setEditableText(updated.map((chunk) => chunk.text.trim()).filter(Boolean).join(' '));
      return updated;
    });
  };

  const handleSeekTo = (seconds: number) => {
    const el = mediaElementRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    void el.play().catch(() => {
      // Ignorar si el navegador bloquea reproducción automática tras el salto
    });
  };

  const handlePracticeInTts = (textToPractice: string) => {
    const clean = textToPractice.trim();
    if (!clean) return;
    setIncomingTtsRequest({ text: clean, id: Date.now() });
    setActiveTab('tts');
  };

  const handleRunDiagnostics = async () => {
    if (!engineRef.current || isProcessing || isDiagnosing || isClearingCache) return;
    setIsDiagnosing(true);
    setDiagnosticError(null);
    setCacheNotice(null);

    try {
      const report = await engineRef.current.runDiagnostics(config.modelId);
      setDiagnosticReport(report);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'No se pudo completar el diagnóstico del motor Whisper.';
      setDiagnosticError(msg);
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleClearCaches = async () => {
    if (!engineRef.current || isProcessing || isDiagnosing || isClearingCache) return;
    setIsClearingCache(true);
    setCacheNotice(null);
    setDiagnosticError(null);

    try {
      const { deletedEntries, unregisteredWorkers } = await engineRef.current.clearLocalCaches();
      setDiagnosticReport(null);
      setCacheNotice(
        `Caché limpiada (${deletedEntries} elementos eliminados, ${unregisteredWorkers} Service Workers retirados). El próximo uso descargará los pesos desde cero.`
      );
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'No se pudo limpiar la caché local.';
      setDiagnosticError(msg);
    } finally {
      setIsClearingCache(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B]">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.mp4,audio/mpeg,video/mp4"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Seleccionar archivo MP3 o MP4"
      />

      <TopBar onPickFileClick={triggerFilePicker} isProcessing={isProcessing || isLiveActive} />

      <main id="estudio" className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <h1 className="font-[var(--font-display)] text-[clamp(1.85rem,3vw,2.6rem)] font-semibold leading-[1.15] tracking-tight text-[#18181B] [text-wrap:balance]">
              {activeTab === 'stt'
                ? 'Transcripción fiel de audio y vídeo sin salir de tu navegador'
                : activeTab === 'live'
                  ? 'Traducción simultánea de voz al inglés directamente en tu navegador'
                  : 'Síntesis de voz en francés europeo directamente en tu navegador'}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-[#52525B]">
              {activeTab === 'stt'
                ? 'Extrae el audio de archivos MP4 o normaliza MP3 con FFmpeg.wasm y ejecuta modelos Whisper ONNX mediante WebGPU o WebAssembly, respetando el habla original palabra por palabra.'
                : activeTab === 'live'
                  ? 'Captura tu micrófono mediante AudioWorklet, convierte la señal a PCM 16 kHz con remuestreo antialiasing y traduce cada intervención al inglés localmente mediante Whisper.'
                  : 'Practica la pronunciación francesa con Kokoro-82M, Piper, Pocket TTS y Supertonic 3 mediante WebGPU o WebAssembly. Tu texto se sintetiza localmente en audio WAV sin enviarse a servidores externos.'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Módulo del estudio"
            className="grid w-full grid-cols-3 gap-1 rounded-lg border border-[#E5E4DF] bg-[#F2F1EC] p-1 sm:inline-flex sm:w-auto sm:flex-wrap sm:items-center shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stt'}
              onClick={() => setActiveTab('stt')}
              className={`min-h-[48px] rounded-md px-2 py-1.5 text-center text-xs font-medium leading-tight transition-colors sm:min-h-0 sm:px-3.5 sm:whitespace-nowrap shrink-0 ${
                activeTab === 'stt'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Transcripción
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              onClick={() => setActiveTab('live')}
              className={`min-h-[48px] rounded-md px-2 py-1.5 text-center text-xs font-medium leading-tight transition-colors sm:min-h-0 sm:px-3.5 sm:whitespace-nowrap shrink-0 ${
                activeTab === 'live'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Traducción en directo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tts'}
              onClick={() => setActiveTab('tts')}
              className={`min-h-[48px] rounded-md px-2 py-1.5 text-center text-xs font-medium leading-tight transition-colors sm:min-h-0 sm:px-3.5 sm:whitespace-nowrap shrink-0 ${
                activeTab === 'tts'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Texto a voz
            </button>
          </div>
        </div>

        {swState.needRefresh && !deferSwReload && (
          <div
            role="status"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-xs text-[#1E3A8A]"
          >
            <span>Nueva versión de Escriba Local disponible para instalar en este dispositivo.</span>
            <button
              type="button"
              onClick={() => void applyServiceWorkerUpdate()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3 py-1.5 font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Actualizar ahora</span>
            </button>
          </div>
        )}

        {!isOnline && (
          <div
            role="status"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]"
          >
            <span>
              Modo sin conexión activo: puedes reproducir lecciones guardadas en IndexedDB y usar
              los modelos previamente descargados en caché.
            </span>
            <a
              href="#offline"
              className="font-medium underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              Ver auditoría local
            </a>
          </div>
        )}

        <div className={activeTab === 'stt' ? 'mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[390px_1fr]' : 'hidden'}>
          <div className="space-y-5">
            <MediaDropzone
              media={media}
              mediaError={mediaError}
              isProcessing={isProcessing}
              mediaElementRef={mediaElementRef}
              onFileSelected={(file) => void handleFileSelected(file)}
              onTriggerFilePicker={triggerFilePicker}
            />

            {mediaExceedsMinimumLimit && media && deviceRecommendation.maxAudioDurationSeconds !== null && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Este archivo dura {formatDuration(Math.floor(media.durationSeconds))}. En perfil
                  mínimo se recomienda no superar{' '}
                  {formatDuration(deviceRecommendation.maxAudioDurationSeconds)} para evitar cierres
                  por memoria en el móvil.
                </span>
              </div>
            )}

            <ConfigurationPanel
              config={config}
              webgpuAvailable={webgpuAvailable}
              deviceRecommendation={deviceRecommendation}
              hasManualModelOverride={hasManualModelOverride}
              hasMedia={Boolean(media)}
              isProcessing={isProcessing}
              isDiagnosing={isDiagnosing}
              isClearingCache={isClearingCache}
              diagnosticReport={diagnosticReport}
              diagnosticError={diagnosticError}
              cacheNotice={cacheNotice}
              onChangeConfig={handleChangeConfig}
              onResetModelOverride={handleResetModelOverride}
              onStartTranscription={() => void handleStartTranscription()}
              onCancelTranscription={handleCancelTranscription}
              onRunDiagnostics={() => void handleRunDiagnostics()}
              onClearCaches={() => void handleClearCaches()}
            />

            <ProcessingStatus
              progress={progress}
              errorMessage={processError}
              failure={processFailure}
              onRetry={() => void handleStartTranscription()}
              onRetryWithWasm={handleRetryWithWasm}
            />
          </div>

          <TranscriptStudio
            result={result}
            editableText={editableText}
            editableChunks={editableChunks}
            sourceFileName={media?.name ?? null}
            onChangeText={setEditableText}
            onChangeChunkText={handleChunkTextChange}
            onSeekTo={handleSeekTo}
            onPracticeInTts={handlePracticeInTts}
          />
        </div>

        <div className={activeTab === 'live' ? 'mt-8' : 'hidden'}>
          <LiveTranslationStudio
            webgpuAvailable={webgpuAvailable}
            isActiveTab={activeTab === 'live'}
            sttBusy={isProcessing || isDiagnosing || isClearingCache}
            onActiveStateChange={setIsLiveActive}
          />
        </div>

        {activeTab === 'tts' && (
          <div className="mt-8">
            <TTSWorkspace
              webgpuAvailable={webgpuAvailable}
              incomingTextRequest={incomingTtsRequest}
              isMobile={deviceRecommendation.isMobile}
              onBusyChange={setIsTtsBusy}
            />
          </div>
        )}

        <ReferenceSections
          webgpuAvailable={webgpuAvailable}
          lastWhisperReport={diagnosticReport}
          deferSwReload={deferSwReload}
        />
      </main>

      <footer className="mt-16 border-t border-[#E5E4DF] py-7 pb-safe">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#71717A] sm:px-6">
          <span>Escriba Local · Ejecución íntegra en navegador mediante FFmpeg.wasm, Transformers.js y ONNX Runtime Web</span>
          <span>Sin subida de archivos ni posprocesamiento generativo</span>
        </div>
      </footer>
    </div>
  );
}
