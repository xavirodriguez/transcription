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
import {
  M3Banner,
  M3Button,
  M3LinearProgress,
  M3SelectField,
  M3Surface,
} from './ui/m3';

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
      className={`grid grid-cols-1 items-start gap-5 lg:grid-cols-[328px_1fr] ${
        isSessionBusy ? 'pb-24 lg:pb-0' : ''
      }`}
    >
      <M3Surface tone="low" className="p-4 sm:p-5">
        <div className="space-y-4">
          {isSessionBusy && (
            <M3Button
              variant="outlined"
              size="sm"
              fullWidth
              onClick={() => setMobileConfigExpanded((prev) => !prev)}
              className="justify-between bg-md-surface-container-lowest lg:hidden"
            >
              <span>{mobileConfigExpanded ? 'Ocultar ajustes' : 'Ajustes'}</span>
              {mobileConfigExpanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </M3Button>
          )}

          <div
            className={`space-y-3.5 ${
              isSessionBusy && !mobileConfigExpanded ? 'hidden lg:block' : 'block'
            }`}
          >
            <M3SelectField
              id="live-source-lang"
              label="Idioma → Inglés"
              value={config.sourceLanguage}
              disabled={isSessionBusy}
              onChange={(e) => setConfig({ ...config, sourceLanguage: e.target.value })}
            >
              {LIVE_SOURCE_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </M3SelectField>

            <M3SelectField
              id="live-model-select"
              label="Modelo"
              value={config.modelId}
              disabled={isSessionBusy}
              onChange={(e) =>
                setConfig({ ...config, modelId: e.target.value as LiveTranslationModelId })
              }
            >
              {LIVE_TRANSLATION_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label} · {model.approxSizeLabel}
                </option>
              ))}
            </M3SelectField>

            <M3SelectField
              id="live-device-select"
              label="Motor"
              value={config.devicePreference}
              disabled={isSessionBusy}
              onChange={(e) =>
                setConfig({ ...config, devicePreference: e.target.value as DevicePreference })
              }
            >
              <option value="auto">Automático</option>
              <option value="webgpu" disabled={webgpuAvailable === false}>
                WebGPU
              </option>
              <option value="wasm">CPU (WASM)</option>
            </M3SelectField>
          </div>

          {!envDiagnostics.supported && envDiagnostics.reason && (
            <M3Banner tone="error" role="alert" className="space-y-1.5">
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
            </M3Banner>
          )}

          {envDiagnostics.supported &&
            envDiagnostics.blockingCause === 'user_denied' &&
            snapshot.status !== 'error' && (
              <M3Banner tone="warning" className="flex flex-wrap items-center justify-between gap-2">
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
              </M3Banner>
            )}

          {sttBusy && (
            <M3Banner tone="warning" className="py-2">
              Transcripción en curso.
            </M3Banner>
          )}

          <div>
            {!isSessionBusy ? (
              <M3Button
                variant="filled"
                size="lg"
                fullWidth
                onClick={handleStart}
                disabled={!envDiagnostics.supported || sttBusy}
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Iniciar</span>
              </M3Button>
            ) : (
              <div className="space-y-2">
                <M3Button
                  variant="danger-tonal"
                  size="lg"
                  fullWidth
                  onClick={handleStop}
                  disabled={snapshot.status === 'stopping'}
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  <span>{snapshot.status === 'stopping' ? 'Terminando…' : 'Detener'}</span>
                </M3Button>

                {snapshot.queue.pendingCount > 0 && (
                  <M3Button
                    variant="outlined"
                    size="sm"
                    fullWidth
                    onClick={handleDiscardPending}
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Descartar cola ({snapshot.queue.pendingCount})</span>
                  </M3Button>
                )}
              </div>
            )}
          </div>

          {(isSessionBusy || snapshot.errorMessage || snapshot.deviceNotice) && (
            <div className="space-y-2.5 border-t border-md-outline-variant/60 pt-3 text-xs">
              {isSessionBusy && (
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium text-md-on-surface">
                    {isCapturingMic && (
                      <span
                        className="h-2 w-2 rounded-full bg-md-success animate-pulse"
                        aria-hidden="true"
                      />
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
                    <span className="font-mono tabular-nums text-md-on-surface-variant">
                      {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
                    </span>
                  )}
                </div>
              )}

              {isCapturingMic && (
                <M3LinearProgress
                  value={micMeterPercent}
                  tone={snapshot.intakePaused ? 'tertiary' : 'success'}
                  ariaLabel="Nivel de micrófono"
                />
              )}

              {snapshot.status === 'loading_model' && snapshot.modelProgress && (
                <M3LinearProgress
                  value={snapshot.modelProgress.overallProgress}
                  tone="primary"
                  ariaLabel="Cargando modelo"
                />
              )}

              {snapshot.queue.warningMessage && (
                <p className="text-md-on-tertiary-container">{snapshot.queue.warningMessage}</p>
              )}

              {snapshot.deviceNotice && (
                <M3Banner tone="warning" className="flex items-start gap-2 py-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{snapshot.deviceNotice}</span>
                </M3Banner>
              )}

              {snapshot.errorMessage && (
                <M3Banner tone="error" role="alert" className="space-y-1.5 py-2">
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
                </M3Banner>
              )}
            </div>
          )}
        </div>
      </M3Surface>

      <section
        aria-label="Traducción al inglés"
        className="flex min-h-[480px] flex-col rounded-[var(--radius-md-lg)] border border-md-outline-variant/80 bg-md-surface-container-lowest"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-md-outline-variant/60 px-4 py-3 sm:px-5">
          <span className="inline-flex items-center gap-2 font-mono text-xs text-md-on-surface-variant">
            {isCapturingMic && (
              <span className="h-2 w-2 rounded-full bg-md-success animate-pulse" aria-hidden="true" />
            )}
            <span>{sourceLanguageLabel} → Inglés</span>
          </span>

          <div className="flex items-center gap-1.5">
            <M3Button
              variant="outlined"
              size="sm"
              onClick={handleClear}
              disabled={snapshot.segments.length === 0 && !snapshot.provisionalText}
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpiar</span>
            </M3Button>

            <M3Button
              variant="outlined"
              size="sm"
              onClick={handleCopy}
              disabled={!fullEnglishText.trim()}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-md-success" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </M3Button>

            <M3Button
              variant="outlined"
              size="sm"
              onClick={handleDownloadTxt}
              disabled={!fullEnglishText.trim()}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TXT</span>
            </M3Button>
          </div>
        </div>

        {showRecoveryBanner && recoverableSession && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-md-tertiary/20 bg-md-tertiary-container px-4 py-2.5 text-xs text-md-on-tertiary-container sm:px-5">
            <span className="flex items-center gap-1.5 font-medium">
              <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Sesión anterior ({recoverableSession.segments.length})</span>
            </span>
            <div className="flex items-center gap-2">
              <M3Button
                variant="outlined"
                size="sm"
                onClick={handleRestoreSession}
                className="border-md-tertiary/40 bg-md-surface-container-lowest text-md-on-tertiary-container hover:bg-md-surface-container"
              >
                Recuperar
              </M3Button>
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
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 py-16 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-md-surface-container text-md-on-surface-variant">
              <Mic className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm text-md-on-surface-variant">La traducción aparecerá aquí.</p>
          </div>
        ) : (
          <div className="max-h-[560px] flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
            {snapshot.segments.map((segment) => (
              <p
                key={segment.id}
                className="border-b border-md-outline-variant/50 pb-3 text-[15px] leading-[1.75] text-md-on-surface last:border-b-0"
              >
                {segment.text}
              </p>
            ))}

            {snapshot.provisionalText && (
              <p
                aria-live="polite"
                className="rounded-[var(--radius-md-md)] border border-dashed border-md-outline/60 bg-md-surface-container-low px-3.5 py-2.5 text-[15px] leading-[1.65] italic text-md-on-surface-variant"
              >
                {snapshot.provisionalText}
              </p>
            )}
            <div ref={scrollBottomRef} />
          </div>
        )}

        {snapshot.segments.length > 0 && (
          <div className="flex items-center gap-2 border-t border-md-outline-variant/50 px-4 py-2.5 font-mono text-[11px] tabular-nums text-md-on-surface-variant sm:px-5">
            <span>{snapshot.segments.length} fragmentos</span>
            <span aria-hidden="true">·</span>
            <span>{wordCount} palabras</span>
          </div>
        )}
      </section>

      {isSessionBusy && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-md-outline-variant bg-md-surface-container-low/95 px-4 py-2.5 shadow-[var(--shadow-md-2)] backdrop-blur-sm pb-safe lg:hidden">
          <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-md-on-surface">
            {isCapturingMic && (
              <span className="h-2 w-2 rounded-full bg-md-success animate-pulse" aria-hidden="true" />
            )}
            <span>
              {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
              {snapshot.queue.pendingCount > 0 ? ` · Cola ${snapshot.queue.pendingCount}` : ''}
            </span>
          </div>
          <M3Button
            variant="danger-tonal"
            size="md"
            onClick={handleStop}
            disabled={snapshot.status === 'stopping'}
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Detener</span>
          </M3Button>
        </div>
      )}
    </div>
  );
}
