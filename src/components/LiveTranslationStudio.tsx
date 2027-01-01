import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  History,
  Mic,
  RotateCcw,
  Square,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import {
  LIVE_SOURCE_LANGUAGE_OPTIONS,
  LIVE_TRANSLATION_MODELS,
} from '../constants/models';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  checkLiveAudioEnvironment,
  inspectLiveMicrophonePermissions,
} from '../services/liveAudioCapture';
import {
  LiveTranslationEngine,
  createInitialLiveSnapshot,
} from '../services/liveTranslationEngine';
import {
  clearRecoverableLiveSession,
  loadRecoverableLiveSession,
  type RecoverableLiveSession,
} from '../services/recordingRecoveryDb';
import type {
  LiveAudioEnvironmentDiagnostics,
  LiveSessionSnapshot,
  LiveTranslationConfig,
  LiveTranslationModelId,
} from '../types/liveTranslation';
import type { DevicePreference } from '../types/transcription';
import { downloadTextFile, formatDuration } from '../utils/formatters';

interface LiveTranslationStudioProps {
  webgpuAvailable: boolean | null;
  isActiveTab: boolean;
  sttBusy: boolean;
  onActiveStateChange: (active: boolean) => void;
}

function buildFinalizedText(snapshot: LiveSessionSnapshot): string {
  return snapshot.segments.map((seg) => seg.text.trim()).filter(Boolean).join('\n\n');
}

export function LiveTranslationStudio({
  webgpuAvailable,
  isActiveTab,
  sttBusy,
  onActiveStateChange,
}: LiveTranslationStudioProps) {
  const engineRef = useRef<LiveTranslationEngine | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);

  const [config, setConfig] = useState<LiveTranslationConfig>({
    sourceLanguage: 'spanish',
    modelId: 'onnx-community/whisper-base',
    devicePreference: 'auto',
  });
  const [snapshot, setSnapshot] = useState<LiveSessionSnapshot>(createInitialLiveSnapshot);
  const [copied, setCopied] = useState<boolean>(false);
  const [envDiagnostics, setEnvDiagnostics] = useState<LiveAudioEnvironmentDiagnostics>(() =>
    checkLiveAudioEnvironment()
  );
  const [recoverableSession, setRecoverableSession] = useState<RecoverableLiveSession | null>(null);
  const [mobileConfigExpanded, setMobileConfigExpanded] = useState<boolean>(true);

  const standaloneUrl = useMemo(() => {
    return typeof window !== 'undefined' ? window.location.href : '/';
  }, []);

  useEffect(() => {
    const engine = new LiveTranslationEngine();
    engineRef.current = engine;
    let cancelled = false;
    void loadRecoverableLiveSession().then((saved) => {
      if (!cancelled && saved && saved.segments.length > 0) {
        setRecoverableSession(saved);
      }
    });
    return () => {
      cancelled = true;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isActiveTab) return;
    let cancelled = false;
    void inspectLiveMicrophonePermissions().then((diag) => {
      if (!cancelled) {
        setEnvDiagnostics(diag);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isActiveTab, snapshot.status]);

  const isSessionBusy =
    snapshot.status === 'requesting_mic' ||
    snapshot.status === 'loading_model' ||
    snapshot.status === 'listening' ||
    snapshot.status === 'translating' ||
    snapshot.status === 'stopping';

  const isCapturingMic =
    snapshot.status === 'listening' || snapshot.status === 'translating';

  const wakeLock = useWakeLock(isCapturingMic);

  useEffect(() => {
    onActiveStateChange(isSessionBusy);
    if (isSessionBusy) {
      setMobileConfigExpanded(false);
    } else {
      setMobileConfigExpanded(true);
    }
  }, [isSessionBusy, onActiveStateChange]);

  useEffect(() => {
    if (!isActiveTab && engineRef.current?.isRunning()) {
      void engineRef.current.stop();
    }
  }, [isActiveTab]);

  useEffect(() => {
    if (snapshot.segments.length > 0 || snapshot.provisionalText) {
      scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [snapshot.segments.length, snapshot.provisionalText]);

  const sourceLanguageLabel = useMemo(() => {
    return (
      LIVE_SOURCE_LANGUAGE_OPTIONS.find((lang) => lang.code === config.sourceLanguage)?.label ??
      config.sourceLanguage
    );
  }, [config.sourceLanguage]);

  const fullEnglishText = useMemo(() => buildFinalizedText(snapshot), [snapshot]);

  const wordCount = useMemo(() => {
    const clean = fullEnglishText.trim();
    return clean ? clean.split(/\s+/).length : 0;
  }, [fullEnglishText]);

  const micMeterPercent = useMemo(() => {
    if (snapshot.status !== 'listening' && snapshot.status !== 'translating') {
      return 0;
    }
    return Math.min(100, Math.round(snapshot.micLevelRms * 550));
  }, [snapshot.micLevelRms, snapshot.status]);

  const handleStart = () => {
    if (!engineRef.current || isSessionBusy || sttBusy || !envDiagnostics.supported) return;
    setRecoverableSession(null);
    void engineRef.current.start(config, (next) => {
      setSnapshot(next);
    });
  };

  const handleRestoreSession = () => {
    if (!engineRef.current || !recoverableSession) return;
    engineRef.current.restoreSegments(recoverableSession.segments, recoverableSession.elapsedMs);
    setRecoverableSession(null);
  };

  const handleDismissRecoverableSession = () => {
    setRecoverableSession(null);
    void clearRecoverableLiveSession();
  };

  const handleStop = () => {
    if (!engineRef.current) return;
    void engineRef.current.stop();
  };

  const handleDiscardPending = () => {
    engineRef.current?.discardPending();
  };

  const handleClear = () => {
    engineRef.current?.clearOutput();
    setRecoverableSession(null);
  };

  const handleCopy = async () => {
    if (!fullEnglishText.trim()) return;
    try {
      await navigator.clipboard.writeText(fullEnglishText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = fullEnglishText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadTxt = () => {
    if (!fullEnglishText.trim()) return;
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      fullEnglishText,
      `traduccion-en-directo-${stamp}.txt`,
      'text/plain;charset=utf-8'
    );
  };

  const showRecoveryBanner =
    recoverableSession !== null && snapshot.segments.length === 0 && !isSessionBusy;

  return (
    <div
      className={`grid grid-cols-1 items-start gap-6 lg:grid-cols-[390px_1fr] ${
        isSessionBusy ? 'pb-24 lg:pb-0' : ''
      }`}
    >
      <aside className="rounded-xl border border-[#E5E4DF] bg-white p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-3 border-b border-[#F0EFEA] pb-3.5">
          <h2 className="text-sm font-semibold text-[#18181B]">Traducción en directo</h2>
          <span className="text-xs text-[#52525B]">
            {webgpuAvailable === null
              ? 'Comprobando GPU…'
              : webgpuAvailable
                ? 'WebGPU disponible'
                : 'Solo WebAssembly'}
          </span>
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#F0EFEA] pb-3 text-xs">
            <span className="text-[#52525B]">Dirección activa</span>
            <span className="font-mono font-medium text-[#18181B]">
              {sourceLanguageLabel} → Inglés
            </span>
          </div>

          {isSessionBusy && (
            <button
              type="button"
              onClick={() => setMobileConfigExpanded((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#3F3F46] lg:hidden"
            >
              <span>{mobileConfigExpanded ? 'Ocultar ajustes' : 'Ver ajustes de escucha'}</span>
              {mobileConfigExpanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}

          <div
            className={`space-y-4 ${
              isSessionBusy && !mobileConfigExpanded ? 'hidden lg:block' : 'block'
            }`}
          >
            <div>
              <label htmlFor="live-source-lang" className="block text-xs font-medium text-[#3F3F46]">
                Idioma de entrada
              </label>
              <select
                id="live-source-lang"
                value={config.sourceLanguage}
                disabled={isSessionBusy}
                onChange={(e) => setConfig({ ...config, sourceLanguage: e.target.value })}
                className="mt-1.5 min-h-[48px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
              >
                {LIVE_SOURCE_LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              {isSessionBusy && (
                <p className="mt-1 text-[11px] text-[#52525B]">
                  Bloqueado durante la escucha activa para evitar cortes de contexto.
                </p>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-[#3F3F46]">Idioma de salida</span>
              <div className="mt-1.5 w-full rounded-lg border border-[#E5E4DF] bg-[#F4F3EE] px-3 py-2 text-sm text-[#52525B]">
                Inglés (fijo, salida directa de Whisper)
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <div>
                <label htmlFor="live-model-select" className="block text-xs font-medium text-[#3F3F46]">
                  Motor Whisper
                </label>
                <select
                  id="live-model-select"
                  value={config.modelId}
                  disabled={isSessionBusy}
                  onChange={(e) =>
                    setConfig({ ...config, modelId: e.target.value as LiveTranslationModelId })
                  }
                  className="mt-1.5 min-h-[48px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
                >
                  {LIVE_TRANSLATION_MODELS.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label} · {model.approxSizeLabel}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-[#52525B]">
                  Solo modelos multilingües con soporte nativo de traducción (Turbo excluido).
                </p>
              </div>

              <div>
                <label htmlFor="live-device-select" className="block text-xs font-medium text-[#3F3F46]">
                  Dispositivo de cálculo
                </label>
                <select
                  id="live-device-select"
                  value={config.devicePreference}
                  disabled={isSessionBusy}
                  onChange={(e) =>
                    setConfig({ ...config, devicePreference: e.target.value as DevicePreference })
                  }
                  className="mt-1.5 min-h-[48px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
                >
                  <option value="auto">Automático (WebGPU si existe, si no WASM)</option>
                  <option value="webgpu" disabled={webgpuAvailable === false}>
                    Forzar WebGPU (aceleración GPU)
                  </option>
                  <option value="wasm">Forzar WebAssembly (CPU)</option>
                </select>
              </div>
            </div>
          </div>

          {!envDiagnostics.supported && envDiagnostics.reason && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{envDiagnostics.reason}</span>
              </div>
              {envDiagnostics.inIframe && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:text-[#7F1D1D] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Abrir en pestaña independiente</span>
                </a>
              )}
            </div>
          )}

          {envDiagnostics.supported &&
            envDiagnostics.blockingCause === 'user_denied' &&
            snapshot.status !== 'error' &&
            envDiagnostics.reason && (
              <div
                role="status"
                className="space-y-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{envDiagnostics.reason}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={handleStart}
                    disabled={sttBusy || isSessionBusy}
                    className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:text-[#78350F] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reintentar permiso</span>
                  </button>
                  {envDiagnostics.inIframe && (
                    <a
                      href={standaloneUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:text-[#78350F] whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Abrir en pestaña independiente</span>
                    </a>
                  )}
                </div>
              </div>
            )}

          {sttBusy && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Hay una transcripción de archivo en curso. Espere o cancélela antes de iniciar el
                micrófono.
              </span>
            </div>
          )}

          <div className="border-t border-[#F0EFEA] pt-4">
            {!isSessionBusy ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={!envDiagnostics.supported || sttBusy}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Iniciar escucha</span>
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleStop}
                  disabled={snapshot.status === 'stopping'}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-sm font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {snapshot.status === 'stopping'
                      ? 'Procesando pendientes…'
                      : 'Detener'}
                  </span>
                </button>

                {snapshot.queue.pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={handleDiscardPending}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F0EFEA] hover:text-[#18181B] whitespace-nowrap shrink-0 sm:min-h-0"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Descartar pendientes ({snapshot.queue.pendingCount})</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {(snapshot.status !== 'idle' || snapshot.errorMessage) && (
            <div className="space-y-2.5 border-t border-[#F0EFEA] pt-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-[#18181B]">
                  {isCapturingMic && (
                    <span
                      className="h-2 w-2 rounded-full bg-[#16A34A]"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {snapshot.status === 'requesting_mic'
                      ? 'Solicitando micrófono'
                      : snapshot.status === 'loading_model'
                        ? 'Cargando modelo'
                        : snapshot.status === 'listening'
                          ? 'Escuchando'
                          : snapshot.status === 'translating'
                            ? 'Traduciendo (escucha activa)'
                            : snapshot.status === 'stopping'
                              ? 'Procesando fragmentos pendientes'
                              : snapshot.status === 'stopped'
                                ? 'Detenido'
                                : 'Error'}
                  </span>
                </div>

                {snapshot.sessionElapsedMs > 0 && (
                  <span className="font-mono tabular-nums text-[#52525B]">
                    {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
                  </span>
                )}
              </div>

              <p className="text-[#52525B]">{snapshot.statusMessage}</p>

              {isCapturingMic && (
                <div className="space-y-2">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717A]">
                      <span>
                        {snapshot.nativeSampleRate
                          ? `Entrada ${snapshot.nativeSampleRate} Hz → 16 kHz`
                          : 'Señal de entrada (16 kHz)'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {snapshot.intakePaused ? 'Pausada por cola llena' : 'Activa'}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-150 ${
                          snapshot.intakePaused ? 'bg-[#D97706]' : 'bg-[#16A34A]'
                        }`}
                        style={{ width: `${micMeterPercent}%` }}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-[#52525B]">
                    Mantén la app en primer plano mientras grabas.
                    {wakeLock.supported
                      ? wakeLock.active
                        ? ' Bloqueo de pantalla activo.'
                        : ' Bloqueo de pantalla en espera.'
                      : ' Evita bloquear la pantalla manualmente en Android.'}
                  </p>
                </div>
              )}

              {snapshot.deviceNotice && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{snapshot.deviceNotice}</span>
                </div>
              )}

              {snapshot.status === 'loading_model' && snapshot.modelProgress && (
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                    <span className="truncate">{snapshot.modelProgress.substageLabel}</span>
                    <span className="font-mono tabular-nums">
                      {snapshot.modelProgress.overallProgress}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
                    <div
                      className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
                      style={{ width: `${Math.max(4, snapshot.modelProgress.overallProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {snapshot.queue.pendingCount > 0 && (
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[#52525B]">
                  <span>
                    Cola pendiente: {snapshot.queue.pendingCount}/{snapshot.queue.maxPendingCount}
                  </span>
                  <span>{(snapshot.queue.pendingDurationMs / 1000).toFixed(1)} s</span>
                </div>
              )}

              {snapshot.queue.warningMessage && (
                <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{snapshot.queue.warningMessage}</span>
                </div>
              )}

              {snapshot.fallbackNotice && (
                <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{snapshot.fallbackNotice}</span>
                </div>
              )}

              {snapshot.errorMessage && (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]"
                >
                  <p>{snapshot.errorMessage}</p>
                  {(snapshot.errorReason === 'iframe_policy' ||
                    snapshot.errorReason === 'user_denied') && (
                    <div className="flex flex-wrap items-center gap-3">
                      {envDiagnostics.supported && (
                        <button
                          type="button"
                          onClick={handleStart}
                          disabled={sttBusy || isSessionBusy}
                          className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:text-[#7F1D1D] whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reintentar permiso</span>
                        </button>
                      )}
                      {envDiagnostics.inIframe && (
                        <a
                          href={standaloneUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:text-[#7F1D1D] whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Abrir en pestaña independiente</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="border-t border-[#F0EFEA] pt-3 text-[11px] leading-relaxed text-[#71717A]">
            Captura únicamente tu micrófono (no el audio de auriculares o pestañas) mediante buffers
            en memoria, sin subir audio ni generar archivos.
          </p>
        </div>
      </aside>

      <section
        aria-label="Traducción simultánea al inglés"
        className="flex min-h-[540px] flex-col rounded-xl border border-[#E5E4DF] bg-white"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E4DF] px-5 py-3.5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[#18181B]">Traducción al inglés</h2>
            <span className="font-mono text-xs text-[#71717A]">
              {sourceLanguageLabel} → Inglés
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleClear}
              disabled={snapshot.segments.length === 0 && !snapshot.provisionalText}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpiar</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              disabled={!fullEnglishText.trim()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTxt}
              disabled={!fullEnglishText.trim()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TXT</span>
            </button>
          </div>
        </div>

        {showRecoveryBanner && recoverableSession && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#FDE68A] bg-[#FFFBEB] px-5 py-3 text-xs text-[#92400E]">
            <div className="flex items-start gap-2">
              <History className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Sesión previa recuperable ({recoverableSession.segments.length}{' '}
                {recoverableSession.segments.length === 1 ? 'fragmento' : 'fragmentos'},{' '}
                {new Date(recoverableSession.updatedAt).toLocaleString('es-ES')}).
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRestoreSession}
                className="min-h-[40px] rounded-md border border-[#F59E0B] bg-white px-3 py-1.5 font-medium text-[#92400E] hover:bg-[#FEF3C7] whitespace-nowrap shrink-0 sm:min-h-0"
              >
                Recuperar sesión
              </button>
              <button
                type="button"
                onClick={handleDismissRecoverableSession}
                className="min-h-[40px] rounded-md px-2.5 py-1.5 font-medium text-[#92400E] underline underline-offset-2 hover:text-[#78350F] whitespace-nowrap shrink-0 sm:min-h-0"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {snapshot.segments.length === 0 && !snapshot.provisionalText ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 py-16 text-center">
            <p className="font-[var(--font-display)] text-lg font-medium text-[#18181B]">
              La traducción al inglés aparecerá aquí
            </p>
            <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-[#52525B]">
              Elige tu idioma hablado, pulsa{' '}
              <strong className="font-medium text-[#18181B]">Iniciar escucha</strong> y habla con
              naturalidad. Cada pausa breve consolidará el fragmento traducido al inglés mientras
              el micrófono sigue escuchando.
            </p>
          </div>
        ) : (
          <div className="max-h-[580px] flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {snapshot.segments.map((segment) => (
              <article
                key={segment.id}
                className="border-b border-[#F0EFEA] pb-3.5 last:border-b-0"
              >
                <p className="text-[15px] leading-[1.7] text-[#18181B]">{segment.text}</p>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-[#71717A]">
                  #{segment.index} · {new Date(segment.completedAt).toLocaleTimeString('es-ES')} ·{' '}
                  audio {(segment.audioDurationMs / 1000).toFixed(1)} s · latencia{' '}
                  {(segment.latencyMs / 1000).toFixed(2)} s
                </p>
              </article>
            ))}

            {snapshot.provisionalText && (
              <div
                aria-live="polite"
                className="rounded-lg border border-dashed border-[#D4D4CE] bg-[#FAF9F6] px-4 py-3"
              >
                <p className="text-[11px] font-medium text-[#52525B]">
                  Traducción provisional (en curso, sujeta a cambios al completar el fragmento)
                </p>
                <p className="mt-1 text-[15px] leading-[1.65] italic text-[#3F3F46]">
                  {snapshot.provisionalText}
                </p>
              </div>
            )}
            <div ref={scrollBottomRef} />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E4DF] px-5 py-3 text-xs text-[#52525B]">
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span>{snapshot.segments.length} fragmentos</span>
            <span aria-hidden="true">·</span>
            <span>{wordCount} palabras</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            {snapshot.metrics.lastLatencyMs !== null && (
              <>
                <span>Última latencia: {(snapshot.metrics.lastLatencyMs / 1000).toFixed(2)} s</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            {snapshot.metrics.avgLatencyMs !== null && (
              <>
                <span>Media: {(snapshot.metrics.avgLatencyMs / 1000).toFixed(2)} s</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            {snapshot.metrics.p95LatencyMs !== null && (
              <>
                <span>p95: {(snapshot.metrics.p95LatencyMs / 1000).toFixed(2)} s</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>
              {snapshot.activeBackend
                ? snapshot.activeBackend === 'webgpu'
                  ? 'WebGPU'
                  : 'WebAssembly'
                : 'En espera'}
            </span>
          </div>
        </div>
      </section>

      {isSessionBusy && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-[#E5E4DF] bg-[#FAF9F6]/95 px-4 py-2.5 backdrop-blur-sm pb-safe lg:hidden">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[#18181B]">
              {snapshot.status === 'stopping'
                ? 'Procesando pendientes…'
                : snapshot.status === 'loading_model'
                  ? 'Cargando modelo…'
                  : 'Escucha activa'}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-[#52525B]">
              {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
              {snapshot.queue.pendingCount > 0 ? ` · Cola ${snapshot.queue.pendingCount}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleStop}
            disabled={snapshot.status === 'stopping'}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-5 py-2 text-sm font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            <span>Detener</span>
          </button>
        </div>
      )}
    </div>
  );
}
