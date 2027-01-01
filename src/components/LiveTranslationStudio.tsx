import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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

  useWakeLock(isCapturingMic);

  useEffect(() => {
    onActiveStateChange(isSessionBusy);
    setMobileConfigExpanded(!isSessionBusy);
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
    if (!isCapturingMic) return 0;
    return Math.min(100, Math.round(snapshot.micLevelRms * 550));
  }, [snapshot.micLevelRms, isCapturingMic]);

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
      `traduccion-${stamp}.txt`,
      'text/plain;charset=utf-8'
    );
  };

  const showRecoveryBanner =
    recoverableSession !== null && snapshot.segments.length === 0 && !isSessionBusy;

  return (
    <div
      className={`grid grid-cols-1 items-start gap-5 lg:grid-cols-[320px_1fr] ${
        isSessionBusy ? 'pb-24 lg:pb-0' : ''
      }`}
    >
      <aside className="rounded-xl border border-[#E5E4DF] bg-white p-4 sm:p-5">
        <div className="space-y-4">
          {isSessionBusy && (
            <button
              type="button"
              onClick={() => setMobileConfigExpanded((prev) => !prev)}
              className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#3F3F46] lg:hidden"
            >
              <span>{mobileConfigExpanded ? 'Ocultar ajustes' : 'Ajustes'}</span>
              {mobileConfigExpanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}

          <div
            className={`space-y-3.5 ${
              isSessionBusy && !mobileConfigExpanded ? 'hidden lg:block' : 'block'
            }`}
          >
            <div>
              <label htmlFor="live-source-lang" className="block text-xs font-medium text-[#52525B]">
                Idioma → Inglés
              </label>
              <select
                id="live-source-lang"
                value={config.sourceLanguage}
                disabled={isSessionBusy}
                onChange={(e) => setConfig({ ...config, sourceLanguage: e.target.value })}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
              >
                {LIVE_SOURCE_LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="live-model-select" className="block text-xs font-medium text-[#52525B]">
                Modelo
              </label>
              <select
                id="live-model-select"
                value={config.modelId}
                disabled={isSessionBusy}
                onChange={(e) =>
                  setConfig({ ...config, modelId: e.target.value as LiveTranslationModelId })
                }
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
              >
                {LIVE_TRANSLATION_MODELS.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label} · {model.approxSizeLabel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="live-device-select" className="block text-xs font-medium text-[#52525B]">
                Motor
              </label>
              <select
                id="live-device-select"
                value={config.devicePreference}
                disabled={isSessionBusy}
                onChange={(e) =>
                  setConfig({ ...config, devicePreference: e.target.value as DevicePreference })
                }
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
              >
                <option value="auto">Automático</option>
                <option value="webgpu" disabled={webgpuAvailable === false}>
                  WebGPU
                </option>
                <option value="wasm">CPU (WASM)</option>
              </select>
            </div>
          </div>

          {!envDiagnostics.supported && envDiagnostics.reason && (
            <div
              role="alert"
              className="space-y-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
            >
              <p>{envDiagnostics.reason}</p>
              {envDiagnostics.inIframe && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium underline underline-offset-2 whitespace-nowrap"
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  <span>Abrir aparte</span>
                </a>
              )}
            </div>
          )}

          {envDiagnostics.supported &&
            envDiagnostics.blockingCause === 'user_denied' &&
            snapshot.status !== 'error' && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]"
              >
                <span>Permiso de micrófono denegado.</span>
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={sttBusy || isSessionBusy}
                  className="inline-flex items-center gap-1 font-medium underline underline-offset-2 whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
              </div>
            )}

          {sttBusy && (
            <p className="text-xs text-[#92400E]">Transcripción en curso.</p>
          )}

          <div>
            {!isSessionBusy ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={!envDiagnostics.supported || sttBusy}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Iniciar</span>
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleStop}
                  disabled={snapshot.status === 'stopping'}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  <span>{snapshot.status === 'stopping' ? 'Terminando…' : 'Detener'}</span>
                </button>

                {snapshot.queue.pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={handleDiscardPending}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Descartar cola ({snapshot.queue.pendingCount})</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {(isSessionBusy || snapshot.errorMessage || snapshot.deviceNotice) && (
            <div className="space-y-2.5 border-t border-[#F0EFEA] pt-3 text-xs">
              {isSessionBusy && (
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium text-[#18181B]">
                    {isCapturingMic && (
                      <span className="h-2 w-2 rounded-full bg-[#16A34A]" aria-hidden="true" />
                    )}
                    <span>
                      {snapshot.status === 'requesting_mic'
                        ? 'Abriendo micrófono…'
                        : snapshot.status === 'loading_model'
                          ? 'Cargando modelo…'
                          : snapshot.status === 'stopping'
                            ? 'Terminando…'
                            : 'Escuchando'}
                    </span>
                  </span>
                  {snapshot.sessionElapsedMs > 0 && (
                    <span className="font-mono tabular-nums text-[#71717A]">
                      {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
                    </span>
                  )}
                </div>
              )}

              {isCapturingMic && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-150 ${
                      snapshot.intakePaused ? 'bg-[#D97706]' : 'bg-[#16A34A]'
                    }`}
                    style={{ width: `${micMeterPercent}%` }}
                  />
                </div>
              )}

              {snapshot.status === 'loading_model' && snapshot.modelProgress && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
                  <div
                    className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
                    style={{ width: `${Math.max(4, snapshot.modelProgress.overallProgress)}%` }}
                  />
                </div>
              )}

              {snapshot.queue.warningMessage && (
                <p className="text-[#92400E]">{snapshot.queue.warningMessage}</p>
              )}

              {snapshot.deviceNotice && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[#92400E]"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{snapshot.deviceNotice}</span>
                </div>
              )}

              {snapshot.errorMessage && (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[#991B1B]"
                >
                  <p>{snapshot.errorMessage}</p>
                  {(snapshot.errorReason === 'iframe_policy' ||
                    snapshot.errorReason === 'user_denied') &&
                    envDiagnostics.inIframe && (
                      <a
                        href={standaloneUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium underline underline-offset-2 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        <span>Abrir aparte</span>
                      </a>
                    )}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      <section
        aria-label="Traducción al inglés"
        className="flex min-h-[460px] flex-col rounded-xl border border-[#E5E4DF] bg-white"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E4DF] px-4 py-3 sm:px-5">
          <span className="font-mono text-xs text-[#71717A]">
            {sourceLanguageLabel} → Inglés
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleClear}
              disabled={snapshot.segments.length === 0 && !snapshot.provisionalText}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpiar</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              disabled={!fullEnglishText.trim()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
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
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TXT</span>
            </button>
          </div>
        </div>

        {showRecoveryBanner && recoverableSession && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E] sm:px-5">
            <span className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Sesión anterior ({recoverableSession.segments.length})</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRestoreSession}
                className="rounded-md border border-[#F59E0B] bg-white px-2.5 py-1 font-medium hover:bg-[#FEF3C7] whitespace-nowrap"
              >
                Recuperar
              </button>
              <button
                type="button"
                onClick={handleDismissRecoverableSession}
                className="font-medium underline underline-offset-2 whitespace-nowrap"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {snapshot.segments.length === 0 && !snapshot.provisionalText ? (
          <div className="flex flex-1 items-center justify-center px-6 py-16 text-center text-sm text-[#A1A1AA]">
            La traducción aparecerá aquí.
          </div>
        ) : (
          <div className="max-h-[540px] flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
            {snapshot.segments.map((segment) => (
              <p
                key={segment.id}
                className="border-b border-[#F0EFEA] pb-3 text-[15px] leading-[1.7] text-[#18181B] last:border-b-0"
              >
                {segment.text}
              </p>
            ))}

            {snapshot.provisionalText && (
              <p
                aria-live="polite"
                className="rounded-lg border border-dashed border-[#D4D4CE] bg-[#FAF9F6] px-3.5 py-2.5 text-[15px] leading-[1.65] italic text-[#52525B]"
              >
                {snapshot.provisionalText}
              </p>
            )}
            <div ref={scrollBottomRef} />
          </div>
        )}

        {snapshot.segments.length > 0 && (
          <div className="flex items-center gap-2 border-t border-[#F0EFEA] px-4 py-2.5 font-mono text-[11px] tabular-nums text-[#71717A] sm:px-5">
            <span>{snapshot.segments.length} fragmentos</span>
            <span aria-hidden="true">·</span>
            <span>{wordCount} palabras</span>
          </div>
        )}
      </section>

      {isSessionBusy && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-[#E5E4DF] bg-[#FAF9F6]/95 px-4 py-2.5 backdrop-blur-sm pb-safe lg:hidden">
          <span className="font-mono text-xs tabular-nums text-[#18181B]">
            {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
            {snapshot.queue.pendingCount > 0 ? ` · Cola ${snapshot.queue.pendingCount}` : ''}
          </span>
          <button
            type="button"
            onClick={handleStop}
            disabled={snapshot.status === 'stopping'}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-5 py-2 text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Detener</span>
          </button>
        </div>
      )}
    </div>
  );
}
