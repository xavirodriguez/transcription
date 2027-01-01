import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import { ConfigurationPanel } from './components/ConfigurationPanel';
import { LiveTranslationStudio } from './components/LiveTranslationStudio';
import { MediaDropzone } from './components/MediaDropzone';
import { ProcessingStatus } from './components/ProcessingStatus';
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

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] pb-safe">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.mp4,audio/mpeg,video/mp4"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Seleccionar archivo MP3 o MP4"
      />

      <TopBar onPickFileClick={triggerFilePicker} isProcessing={isProcessing || isLiveActive} />

      <main className="mx-auto max-w-[1120px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Módulo"
            className="grid w-full grid-cols-3 gap-1 rounded-lg border border-[#E5E4DF] bg-[#F2F1EC] p-1 sm:inline-flex sm:w-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stt'}
              onClick={() => setActiveTab('stt')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-center text-xs font-medium transition-colors sm:min-h-[34px] sm:px-4 whitespace-nowrap shrink-0 ${
                activeTab === 'stt'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Transcribir
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              onClick={() => setActiveTab('live')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-center text-xs font-medium transition-colors sm:min-h-[34px] sm:px-4 whitespace-nowrap shrink-0 ${
                activeTab === 'live'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              En directo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tts'}
              onClick={() => setActiveTab('tts')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-center text-xs font-medium transition-colors sm:min-h-[34px] sm:px-4 whitespace-nowrap shrink-0 ${
                activeTab === 'tts'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Voz (FR)
            </button>
          </div>

          <div className="flex items-center gap-2 empty:hidden">
            {!isOnline && (
              <span className="text-xs font-medium text-[#92400E]">Sin conexión</span>
            )}
            {swState.needRefresh && !deferSwReload && (
              <button
                type="button"
                onClick={() => void applyServiceWorkerUpdate()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3 py-1 text-xs font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Actualizar</span>
              </button>
            )}
          </div>
        </div>

        <div
          className={
            activeTab === 'stt'
              ? 'mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[320px_1fr]'
              : 'hidden'
          }
        >
          <div className="space-y-4">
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

        <div className={activeTab === 'live' ? 'mt-5' : 'hidden'}>
          <LiveTranslationStudio
            webgpuAvailable={webgpuAvailable}
            isActiveTab={activeTab === 'live'}
            sttBusy={isProcessing || isClearingCache}
            onActiveStateChange={setIsLiveActive}
          />
        </div>

        {activeTab === 'tts' && (
          <div className="mt-5">
            <TTSWorkspace
              webgpuAvailable={webgpuAvailable}
              incomingTextRequest={incomingTtsRequest}
              isMobile={deviceRecommendation.isMobile}
              onBusyChange={setIsTtsBusy}
            />
          </div>
        )}
      </main>
    </div>
  );
}
