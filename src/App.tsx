import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { ConfigurationPanel } from './components/ConfigurationPanel';
import { LiveTranslationStudio } from './components/LiveTranslationStudio';
import { MediaDropzone } from './components/MediaDropzone';
import { ProcessingStatus } from './components/ProcessingStatus';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { TranscriptStudio } from './components/TranscriptStudio';
import { TTSWorkspace } from './components/TTSWorkspace';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import { M3Banner, M3Button } from './components/ui/m3';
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
  MediaFileInfo,
  ProgressSnapshot,
  TranscriptChunk,
  TranscriptResult,
  TranscriptionConfig,
  TranscriptionFailureInfo,
} from './types/transcription';
import { inspectMediaFile } from './utils/formatters';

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
  const [isClearingCache, setIsClearingCache] = useState<boolean>(false);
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
      !isClearingCache &&
      sharedWhisperWorker.getActiveOwner() === null
    ) {
      sharedWhisperWorker.resetWorker();
    }
  }, [activeTab, isClearingCache, isLiveActive, isProcessing]);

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
          message: 'Cancelado.',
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
          : 'Error durante la transcripción.';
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
      message: 'Cancelado.',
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
    void el.play().catch(() => {});
  };

  const handlePracticeInTts = (textToPractice: string) => {
    const clean = textToPractice.trim();
    if (!clean) return;
    setIncomingTtsRequest({ text: clean, id: Date.now() });
    setActiveTab('tts');
  };

  const handleClearCaches = async () => {
    if (!engineRef.current || isProcessing || isClearingCache) return;
    setIsClearingCache(true);
    setCacheNotice(null);

    try {
      await engineRef.current.clearLocalCaches();
      setCacheNotice('ok');
    } catch {
      setCacheNotice(null);
    } finally {
      setIsClearingCache(false);
    }
  };

  const showStatusRow = !isOnline || (swState.needRefresh && !deferSwReload);

  return (
    <div className="min-h-screen bg-md-surface text-md-on-surface">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.mp4,audio/mpeg,video/mp4"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Seleccionar archivo MP3 o MP4"
      />

      <TopBar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onPickFileClick={triggerFilePicker}
        isProcessing={isProcessing || isLiveActive}
      />

      <main
        className={`mx-auto w-full px-4 pb-[calc(92px+env(safe-area-inset-bottom))] pt-5 sm:px-6 md:pb-12 md:pt-7 ${
          activeTab === 'live' ? 'max-w-[1360px]' : 'max-w-[1200px]'
        }`}
      >
        {showStatusRow && (
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {!isOnline && (
              <M3Banner tone="warning" className="py-1.5">
                Sin conexión. Los modelos ya descargados siguen disponibles.
              </M3Banner>
            )}
            {swState.needRefresh && !deferSwReload && (
              <M3Button
                variant="tonal"
                size="sm"
                onClick={() => void applyServiceWorkerUpdate()}
                className="ml-auto"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Actualizar</span>
              </M3Button>
            )}
          </div>
        )}

        <div
          className={
            activeTab === 'stt'
              ? 'grid grid-cols-1 items-start gap-5 md:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[344px_minmax(0,1fr)] lg:gap-6'
              : 'hidden'
          }
        >
          <WorkspaceHeader
            className="col-span-full"
            overline="Módulo 01 · Transcripción"
            title="Transcribir"
            description="Convierte MP3 y MP4 en texto editable con Whisper, sin salir del navegador."
          >
            <span className="hidden items-center gap-1.5 rounded-[var(--radius-md-full)] bg-md-surface-container px-3.5 py-1.5 text-xs font-medium text-md-on-surface-variant md:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Se procesa en tu dispositivo
            </span>
          </WorkspaceHeader>

          <div className="min-w-0 space-y-4">
            <MediaDropzone
              media={media}
              mediaError={mediaError}
              isProcessing={isProcessing}
              mediaElementRef={mediaElementRef}
              onFileSelected={(file) => void handleFileSelected(file)}
              onTriggerFilePicker={triggerFilePicker}
            />

            <ConfigurationPanel
              config={config}
              webgpuAvailable={webgpuAvailable}
              deviceRecommendation={deviceRecommendation}
              hasManualModelOverride={hasManualModelOverride}
              hasMedia={Boolean(media)}
              isProcessing={isProcessing}
              isClearingCache={isClearingCache}
              cacheNotice={cacheNotice}
              onChangeConfig={handleChangeConfig}
              onResetModelOverride={handleResetModelOverride}
              onStartTranscription={() => void handleStartTranscription()}
              onCancelTranscription={handleCancelTranscription}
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

        <div className={activeTab === 'live' ? '' : 'hidden'}>
          <WorkspaceHeader
            className="mb-5 md:mb-6"
            overline="Módulo 02 · Intérprete en vivo"
            title="En directo"
            description="Escucha en un idioma y lee el texto original junto con su traducción en tiempo real, sin salir del navegador."
          />
          <LiveTranslationStudio
            webgpuAvailable={webgpuAvailable}
            isActiveTab={activeTab === 'live'}
            sttBusy={isProcessing || isClearingCache}
            onActiveStateChange={setIsLiveActive}
          />
        </div>

        {activeTab === 'tts' && (
          <>
            <WorkspaceHeader
              className="mb-5 md:mb-6"
              overline="Módulo 03 · Síntesis de voz"
              title="Voz (FR)"
              description="Genera voz francesa con motores locales y practica con lectura o dictado."
            />
            <TTSWorkspace
              webgpuAvailable={webgpuAvailable}
              incomingTextRequest={incomingTtsRequest}
              isMobile={deviceRecommendation.isMobile}
              onBusyChange={setIsTtsBusy}
            />
          </>
        )}
      </main>
    </div>
  );
}
