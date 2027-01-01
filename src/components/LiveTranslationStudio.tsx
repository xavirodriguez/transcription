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
  M3EmptyState,
  M3LinearProgress,
  M3SelectField,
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

  const selectedLiveModel = useMemo(() => {
    return LIVE_TRANSLATION_MODELS.find((model) => model.id === config.modelId);
  }, [config.modelId]);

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

  const captureStatus = (() => {
    switch (snapshot.status) {
      case 'requesting_mic':
        return {
          title: 'Abriendo micrófono…',
          hint: 'Acepta el permiso del navegador para empezar.',
        };
      case 'loading_model':
        return {
          title: 'Cargando modelo…',
          hint: 'Se descarga una vez y queda guardado en la caché local.',
        };
      case 'listening':
        return {
          title: 'Escuchando',
          hint: 'Habla con normalidad; la traducción aparece a la derecha.',
        };
      case 'translating':
        return {
          title: 'Traduciendo',
          hint: 'El texto provisional se confirma al cerrar cada frase.',
        };
      case 'stopping':
        return { title: 'Terminando…', hint: 'Procesando los últimos fragmentos.' };
      default:
        return {
          title: 'Micrófono inactivo',
          hint: 'Pulsa el micrófono para empezar a escuchar.',
        };
    }
  })();

  const captureBadgeLabel = isCapturingMic
    ? 'En directo'
    : isSessionBusy
      ? 'Preparando'
      : 'Inactivo';

  const canPressCapture =
    envDiagnostics.supported && !sttBusy && snapshot.status !== 'stopping';

  return (
    <div
      className={`grid grid-cols-1 items-start gap-5 md:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[344px_minmax(0,1fr)] lg:gap-6 ${
        isSessionBusy ? 'pb-24 md:pb-0' : ''
      }`}
    >
      <div className="min-w-0 space-y-4">
        <section
          aria-label="Control de captura"
          className="rounded-[var(--radius-md-lg)] bg-md-surface-container-low p-4 sm:p-5"
        >
          <header className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <span className="md-overline text-md-primary">01</span>
              <h2 className="md-typescale-title-medium text-md-on-surface">Micrófono</h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-[var(--radius-md-full)] px-2.5 py-1 text-[11px] font-semibold ${
                isCapturingMic
                  ? 'bg-md-success-container text-md-on-success-container'
                  : 'bg-md-surface-container text-md-on-surface-variant'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  isCapturingMic ? 'animate-pulse bg-md-success' : 'bg-md-outline'
                }`}
              />
              {captureBadgeLabel}
            </span>
          </header>

          <div className="flex flex-col items-center gap-3 rounded-[var(--radius-md-md)] bg-md-surface-container-lowest px-4 pb-5 pt-6 text-center">
            <button
              type="button"
              onClick={isSessionBusy ? handleStop : handleStart}
              disabled={isSessionBusy ? snapshot.status === 'stopping' : !canPressCapture}
              aria-label={isSessionBusy ? 'Detener captura' : 'Iniciar captura de micrófono'}
              className={`m3-state flex h-20 w-20 items-center justify-center rounded-[var(--radius-md-full)] transition-colors duration-[var(--duration-md-short)] disabled:cursor-not-allowed disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/50 ${
                isSessionBusy ? 'bg-md-error text-md-on-error' : 'bg-md-primary text-md-on-primary'
              }`}
            >
              {isSessionBusy ? (
                <Square className="h-7 w-7" aria-hidden="true" />
              ) : (
                <Mic className="h-8 w-8" aria-hidden="true" />
              )}
            </button>

            <div aria-live="polite">
              <p className="md-typescale-title-small text-md-on-surface">{captureStatus.title}</p>
              <p className="md-typescale-body-small mx-auto mt-0.5 max-w-[230px] text-balance text-md-on-surface-variant">
                {captureStatus.hint}
              </p>
            </div>

            {isSessionBusy && snapshot.sessionElapsedMs > 0 && (
              <p className="font-mono text-xs tabular-nums text-md-on-surface-variant">
                {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
              </p>
            )}

            {isCapturingMic && (
              <div className="w-full">
                <M3LinearProgress
                  value={micMeterPercent}
                  tone={snapshot.intakePaused ? 'tertiary' : 'success'}
                  ariaLabel="Nivel de micrófono"
                />
              </div>
            )}

            {snapshot.status === 'loading_model' && snapshot.modelProgress && (
              <div className="w-full">
                <M3LinearProgress
                  value={snapshot.modelProgress.overallProgress}
                  ariaLabel="Cargando modelo"
                />
              </div>
            )}
          </div>

          {snapshot.queue.warningMessage && (
            <M3Banner tone="warning" className="mt-3">
              {snapshot.queue.warningMessage}
            </M3Banner>
          )}

          {isSessionBusy && snapshot.queue.pendingCount > 0 && (
            <M3Button
              variant="outlined"
              size="sm"
              fullWidth
              className="mt-3"
              onClick={handleDiscardPending}
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Descartar cola ({snapshot.queue.pendingCount})</span>
            </M3Button>
          )}
        </section>

        <section
          aria-label="Ajustes de traducción"
          className="rounded-[var(--radius-md-lg)] bg-md-surface-container-low p-4 sm:p-5"
        >
          <header className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <span className="md-overline text-md-primary">02</span>
              <h2 className="md-typescale-title-medium text-md-on-surface">Ajustes</h2>
            </div>
            {isSessionBusy && (
              <button
                type="button"
                onClick={() => setMobileConfigExpanded((prev) => !prev)}
                aria-expanded={mobileConfigExpanded}
                className="md-typescale-label-large inline-flex items-center gap-1 rounded-[var(--radius-md-full)] px-2 py-1 text-md-primary md:hidden"
              >
                <span>{mobileConfigExpanded ? 'Ocultar' : 'Mostrar'}</span>
                {mobileConfigExpanded ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}
          </header>

          <div
            className={`space-y-3.5 ${
              isSessionBusy && !mobileConfigExpanded ? 'hidden md:block' : 'block'
            }`}
          >
            <M3SelectField
              id="live-source-lang"
              label="Idioma de origen"
              value={config.sourceLanguage}
              disabled={isSessionBusy}
              onChange={(e) => setConfig({ ...config, sourceLanguage: e.target.value })}
              hint="Se traduce siempre al inglés."
            >
              {LIVE_SOURCE_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </M3SelectField>

            <M3SelectField
              id="live-model-select"
              label="Modelo Whisper"
              value={config.modelId}
              disabled={isSessionBusy}
              hint={selectedLiveModel?.recommendedFor}
              onChange={(e) =>
                setConfig({ ...config, modelId: e.target.value as LiveTranslationModelId })
              }
            >
              {LIVE_TRANSLATION_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.shortLabel} · {model.approxSizeLabel}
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
        </section>

        {!envDiagnostics.supported && envDiagnostics.reason && (
          <M3Banner tone="error" role="alert" icon={AlertTriangle} className="space-y-1.5">
            <p>{envDiagnostics.reason}</p>
            {envDiagnostics.inIframe && (
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 whitespace-nowrap"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>Abrir en una pestaña nueva</span>
              </a>
            )}
          </M3Banner>
        )}

        {envDiagnostics.supported &&
          envDiagnostics.blockingCause === 'user_denied' &&
          snapshot.status !== 'error' && (
            <M3Banner tone="warning" className="flex-wrap items-center justify-between gap-2">
              <span>Permiso de micrófono denegado.</span>
              <button
                type="button"
                onClick={handleStart}
                disabled={sttBusy || isSessionBusy}
                className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 whitespace-nowrap disabled:opacity-45"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reintentar</span>
              </button>
            </M3Banner>
          )}

        {sttBusy && (
          <M3Banner tone="warning">
            Hay una transcripción en curso. Espera a que termine para usar el micrófono.
          </M3Banner>
        )}

        {snapshot.deviceNotice && (
          <M3Banner tone="warning" icon={AlertTriangle}>
            {snapshot.deviceNotice}
          </M3Banner>
        )}

        {snapshot.errorMessage && (
          <M3Banner tone="error" role="alert" icon={AlertTriangle} className="space-y-1.5">
            <p>{snapshot.errorMessage}</p>
            {(snapshot.errorReason === 'iframe_policy' || snapshot.errorReason === 'user_denied') &&
              envDiagnostics.inIframe && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium underline underline-offset-2 whitespace-nowrap"
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  <span>Abrir en una pestaña nueva</span>
                </a>
              )}
          </M3Banner>
        )}
      </div>

      <section
        aria-label="Traducción al inglés"
        className="flex min-h-[520px] min-w-0 flex-col overflow-hidden rounded-[var(--radius-md-lg)] border border-md-outline-variant bg-md-surface-container-lowest"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-md-outline-variant px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <h2 className="md-typescale-title-medium text-md-on-surface">Traducción</h2>
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md-full)] bg-md-surface-container px-2.5 py-1 font-mono text-[11px] text-md-on-surface-variant">
              {isCapturingMic && (
                <span
                  className="h-1.5 w-1.5 animate-pulse rounded-full bg-md-success"
                  aria-hidden="true"
                />
              )}
              {sourceLanguageLabel} → Inglés
            </span>
          </div>

          <div className="flex items-center gap-2">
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
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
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
              aria-label="Descargar traducción en TXT"
              title="Descargar TXT"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TXT</span>
            </M3Button>
          </div>
        </header>

        {showRecoveryBanner && recoverableSession && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-md-outline-variant bg-md-tertiary-container px-4 py-3 text-md-on-tertiary-container sm:px-5">
            <span className="inline-flex items-center gap-2 text-xs font-medium">
              <History className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Sesión anterior sin cerrar · {recoverableSession.segments.length} fragmentos
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <M3Button
                variant="outlined"
                size="sm"
                onClick={handleRestoreSession}
                className="border-current text-current"
              >
                Recuperar
              </M3Button>
              <M3Button
                variant="text"
                size="sm"
                onClick={handleDismissRecoverableSession}
                className="text-current"
              >
                Descartar
              </M3Button>
            </div>
          </div>
        )}

        {snapshot.segments.length === 0 && !snapshot.provisionalText ? (
          <M3EmptyState
            icon={Mic}
            title="Aún no hay traducción"
            description="Pulsa el botón del micrófono y habla con normalidad: verás el texto en inglés a medida que se procesa."
          />
        ) : (
          <div className="max-h-[560px] flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
            <ol className="space-y-3">
              {snapshot.segments.map((segment) => (
                <li
                  key={segment.id}
                  className="border-b border-md-outline-variant/70 pb-3 text-[15.5px] leading-[1.75] text-md-on-surface last:border-b-0 sm:text-base"
                >
                  {segment.text}
                </li>
              ))}
            </ol>

            {snapshot.provisionalText && (
              <p
                aria-live="polite"
                className="mt-3 rounded-[var(--radius-md-md)] border border-dashed border-md-outline bg-md-surface-container-low px-3.5 py-2.5 text-[15px] italic leading-[1.65] text-md-on-surface-variant"
              >
                {snapshot.provisionalText}
              </p>
            )}
            <div ref={scrollBottomRef} />
          </div>
        )}

        {snapshot.segments.length > 0 && (
          <footer className="flex items-center gap-2 border-t border-md-outline-variant px-4 py-2.5 font-mono text-[11px] tabular-nums text-md-on-surface-variant sm:px-5">
            <span>{snapshot.segments.length} fragmentos</span>
            <span aria-hidden="true">·</span>
            <span>{wordCount} palabras</span>
          </footer>
        )}
      </section>

      {isSessionBusy && (
        <div className="fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 mx-3 flex items-center justify-between gap-3 rounded-[var(--radius-md-full)] border border-md-outline-variant bg-md-surface-container-high/95 px-4 py-2 shadow-[var(--shadow-md-2)] backdrop-blur-md md:hidden">
          <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-md-on-surface">
            {isCapturingMic && (
              <span className="h-2 w-2 animate-pulse rounded-full bg-md-success" aria-hidden="true" />
            )}
            <span>
              {formatDuration(Math.floor(snapshot.sessionElapsedMs / 1000))}
              {snapshot.queue.pendingCount > 0 ? ` · Cola ${snapshot.queue.pendingCount}` : ''}
            </span>
          </div>
          <M3Button
            variant="danger-tonal"
            size="sm"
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
