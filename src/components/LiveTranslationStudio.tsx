import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  History,
  Languages,
  Loader2,
  Mic,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import { LIVE_TRANSLATION_MODELS } from '../constants/models';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  INTERPRETER_LANGUAGES,
  INTERPRETER_TRANSLATOR_LABEL,
  buildSegmentColumnText,
  countWords,
  formatInterpreterExport,
  getInterpreterLanguageLabel,
  resolveLanguagePairChange,
  swapInterpreterLanguages,
} from '../services/interpreterLanguages';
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
  InterpreterExportMode,
  InterpreterWhisperLanguage,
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
  M3IconButton,
  M3LinearProgress,
  M3SegmentedButtons,
  M3SelectField,
} from './ui/m3';

interface LiveTranslationStudioProps {
  webgpuAvailable: boolean | null;
  isActiveTab: boolean;
  sttBusy: boolean;
  onActiveStateChange: (active: boolean) => void;
}

const EXPORT_MODE_OPTIONS: readonly { value: InterpreterExportMode; label: string }[] = [
  { value: 'translated', label: 'Traducción' },
  { value: 'source', label: 'Original' },
  { value: 'both', label: 'Ambos' },
];

export function LiveTranslationStudio({
  webgpuAvailable,
  isActiveTab,
  sttBusy,
  onActiveStateChange,
}: LiveTranslationStudioProps) {
  const engineRef = useRef<LiveTranslationEngine | null>(null);
  const sourceScrollRef = useRef<HTMLDivElement | null>(null);
  const targetScrollRef = useRef<HTMLDivElement | null>(null);

  const [config, setConfig] = useState<LiveTranslationConfig>({
    sourceLanguage: 'spanish',
    targetLanguage: 'english',
    modelId: 'onnx-community/whisper-base',
    devicePreference: 'auto',
  });
  const [snapshot, setSnapshot] = useState<LiveSessionSnapshot>(createInitialLiveSnapshot);
  const [exportMode, setExportMode] = useState<InterpreterExportMode>('translated');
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
    if (isActiveTab || !engineRef.current) return;
    if (engineRef.current.isRunning()) {
      void engineRef.current.stop().then(() => {
        engineRef.current?.releaseTranslatorMemory();
      });
    } else {
      engineRef.current.releaseTranslatorMemory();
    }
  }, [isActiveTab]);

  useEffect(() => {
    if (snapshot.segments.length > 0 || snapshot.provisionalText) {
      sourceScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [snapshot.segments.length, snapshot.provisionalText]);

  useEffect(() => {
    if (snapshot.segments.length > 0 || snapshot.translationPending) {
      targetScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [snapshot.segments.length, snapshot.translationPending]);

  const sourceLanguageLabel = useMemo(
    () => getInterpreterLanguageLabel(config.sourceLanguage),
    [config.sourceLanguage]
  );

  const targetLanguageLabel = useMemo(
    () => getInterpreterLanguageLabel(config.targetLanguage),
    [config.targetLanguage]
  );

  const selectedLiveModel = useMemo(
    () => LIVE_TRANSLATION_MODELS.find((model) => model.id === config.modelId),
    [config.modelId]
  );

  const translatedFullText = useMemo(
    () => buildSegmentColumnText(snapshot.segments, 'translated'),
    [snapshot.segments]
  );

  const sourceFullText = useMemo(
    () => buildSegmentColumnText(snapshot.segments, 'source'),
    [snapshot.segments]
  );

  const exportText = useMemo(
    () =>
      formatInterpreterExport(
        snapshot.segments,
        exportMode,
        sourceLanguageLabel,
        targetLanguageLabel
      ),
    [snapshot.segments, exportMode, sourceLanguageLabel, targetLanguageLabel]
  );

  const translatedWordCount = useMemo(() => countWords(translatedFullText), [translatedFullText]);
  const sourceWordCount = useMemo(() => countWords(sourceFullText), [sourceFullText]);

  const micMeterPercent = useMemo(() => {
    if (!isCapturingMic) return 0;
    return Math.min(100, Math.round(snapshot.micLevelRms * 550));
  }, [snapshot.micLevelRms, isCapturingMic]);

  const handleLanguageChange = (side: 'source' | 'target', nextValue: InterpreterWhisperLanguage) => {
    setConfig((prev) => {
      const pair = resolveLanguagePairChange(
        prev.sourceLanguage,
        prev.targetLanguage,
        side,
        nextValue
      );
      return {
        ...prev,
        sourceLanguage: pair.sourceLanguage,
        targetLanguage: pair.targetLanguage,
      };
    });
  };

  const handleSwapLanguages = () => {
    setConfig((prev) => {
      const swapped = swapInterpreterLanguages(prev.sourceLanguage, prev.targetLanguage);
      return {
        ...prev,
        sourceLanguage: swapped.sourceLanguage,
        targetLanguage: swapped.targetLanguage,
      };
    });
  };

  const handleStart = () => {
    if (!engineRef.current || isSessionBusy || sttBusy || !envDiagnostics.supported) return;
    setRecoverableSession(null);
    void engineRef.current.start(config, (next) => {
      setSnapshot(next);
    });
  };

  const handleRestoreSession = () => {
    if (!engineRef.current || !recoverableSession) return;
    setConfig((prev) => ({
      ...prev,
      sourceLanguage: recoverableSession.sourceLanguage,
      targetLanguage: recoverableSession.targetLanguage,
    }));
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
    if (!exportText.trim()) return;
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = exportText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadTxt = () => {
    if (!exportText.trim()) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const suffix =
      exportMode === 'source'
        ? 'original'
        : exportMode === 'both'
          ? 'bilingue'
          : 'traduccion';
    downloadTextFile(
      exportText,
      `interprete-${suffix}-${stamp}.txt`,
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
          title:
            snapshot.loadingPhase === 'translator'
              ? `Cargando ${INTERPRETER_TRANSLATOR_LABEL}…`
              : 'Cargando Whisper…',
          hint:
            snapshot.modelProgress?.substageLabel ??
            'Los modelos se descargan una vez y quedan guardados localmente.',
        };
      case 'listening':
        return {
          title: 'Escuchando',
          hint: `${sourceLanguageLabel} → ${targetLanguageLabel}`,
        };
      case 'translating':
        return {
          title: snapshot.translationPending ? 'Traduciendo…' : 'Reconociendo…',
          hint: snapshot.translationPending
            ? `Interpretando hacia ${targetLanguageLabel}.`
            : 'El texto provisional aparece en el panel Original.',
        };
      case 'stopping':
        return { title: 'Terminando…', hint: 'Procesando los últimos fragmentos.' };
      default:
        return {
          title: 'Micrófono inactivo',
          hint: `${sourceLanguageLabel} → ${targetLanguageLabel}`,
        };
    }
  })();

  const captureBadgeLabel = isCapturingMic
    ? 'En directo'
    : isSessionBusy
      ? 'Preparando'
      : 'Inactivo';

  const canPressCapture =
    envDiagnostics.supported &&
    !sttBusy &&
    snapshot.status !== 'stopping' &&
    config.sourceLanguage !== config.targetLanguage;

  const hasContent = snapshot.segments.length > 0 || Boolean(snapshot.provisionalText);

  return (
    <div
      className={`grid grid-cols-1 items-start gap-5 md:grid-cols-[312px_minmax(0,1fr)] lg:gap-6 ${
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
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                isCapturingMic ? 'text-md-success' : 'text-md-on-surface-variant'
              }`}
            >
              {isCapturingMic && (
                <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-md-success" />
              )}
              {captureBadgeLabel}
            </span>
          </header>

          <div className="flex flex-col items-center gap-3 rounded-[var(--radius-md-md)] bg-md-surface-container-lowest px-4 pb-5 pt-6 text-center">
            <button
              type="button"
              onClick={isSessionBusy ? handleStop : handleStart}
              disabled={isSessionBusy ? snapshot.status === 'stopping' : !canPressCapture}
              aria-label={isSessionBusy ? 'Detener captura' : 'Iniciar intérprete'}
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
              <p className="md-typescale-body-small mx-auto mt-0.5 max-w-[228px] text-balance text-md-on-surface-variant">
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
              <div className="w-full space-y-1.5">
                <M3LinearProgress
                  value={
                    snapshot.modelProgress.overallProgress > 0
                      ? snapshot.modelProgress.overallProgress
                      : null
                  }
                  ariaLabel={snapshot.modelProgress.substageLabel}
                />
                <p className="font-mono text-[11px] tabular-nums text-md-on-surface-variant">
                  {snapshot.modelProgress.overallProgress > 0
                    ? `${snapshot.modelProgress.overallProgress}%`
                    : 'Preparando…'}
                </p>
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
          aria-label="Ajustes del intérprete"
          className="rounded-[var(--radius-md-lg)] bg-md-surface-container-low p-4 sm:p-5"
        >
          <header className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <span className="md-overline text-md-primary">02</span>
              <h2 className="md-typescale-title-medium text-md-on-surface">Idiomas y motor</h2>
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
            <div className="space-y-2">
              <M3SelectField
                id="live-source-lang"
                label="Idioma de origen"
                value={config.sourceLanguage}
                disabled={isSessionBusy}
                onChange={(e) =>
                  handleLanguageChange('source', e.target.value as InterpreterWhisperLanguage)
                }
              >
                {INTERPRETER_LANGUAGES.map((lang) => (
                  <option key={lang.whisperCode} value={lang.whisperCode}>
                    {lang.label}
                  </option>
                ))}
              </M3SelectField>

              <div className="flex items-center justify-end">
                <M3Button
                  variant="text"
                  size="sm"
                  disabled={isSessionBusy}
                  onClick={handleSwapLanguages}
                  aria-label="Intercambiar idiomas de origen y destino"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Intercambiar</span>
                </M3Button>
              </div>

              <M3SelectField
                id="live-target-lang"
                label="Idioma de destino"
                value={config.targetLanguage}
                disabled={isSessionBusy}
                onChange={(e) =>
                  handleLanguageChange('target', e.target.value as InterpreterWhisperLanguage)
                }
                hint={`Traducción local con ${INTERPRETER_TRANSLATOR_LABEL} (10 idiomas europeos).`}
              >
                {INTERPRETER_LANGUAGES.map((lang) => (
                  <option key={lang.whisperCode} value={lang.whisperCode}>
                    {lang.label}
                  </option>
                ))}
              </M3SelectField>
            </div>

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

        {snapshot.fallbackNotice && (
          <M3Banner tone="info">{snapshot.fallbackNotice}</M3Banner>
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

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md-lg)] border border-md-outline-variant bg-md-surface-container-lowest px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-md-on-surface-variant">
            <span className="md-typescale-title-small text-md-on-surface">
              {sourceLanguageLabel} → {targetLanguageLabel}
            </span>
            {snapshot.segments.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] tabular-nums">
                  {snapshot.segments.length}{' '}
                  {snapshot.segments.length === 1 ? 'intervención' : 'intervenciones'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <M3SegmentedButtons
              ariaLabel="Contenido para copiar o exportar"
              value={exportMode}
              onChange={setExportMode}
              options={EXPORT_MODE_OPTIONS}
            />

            <M3IconButton
              icon={Eraser}
              label="Limpiar paneles"
              variant="outlined"
              size="sm"
              onClick={handleClear}
              disabled={!hasContent}
            />

            <M3Button
              variant="outlined"
              size="sm"
              onClick={handleCopy}
              disabled={!exportText.trim()}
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
              disabled={!exportText.trim()}
              aria-label="Descargar archivo TXT"
              title="Descargar TXT"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TXT</span>
            </M3Button>
          </div>
        </div>

        {showRecoveryBanner && recoverableSession && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md-lg)] bg-md-tertiary-container px-4 py-3 text-md-on-tertiary-container sm:px-5">
            <span className="inline-flex items-center gap-2 text-xs font-medium">
              <History className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Sesión anterior · {getInterpreterLanguageLabel(recoverableSession.sourceLanguage)} →{' '}
                {getInterpreterLanguageLabel(recoverableSession.targetLanguage)} ·{' '}
                {recoverableSession.segments.length} fragmentos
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

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section
            aria-label={`Texto original en ${sourceLanguageLabel}`}
            className="flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-[var(--radius-md-lg)] border border-md-outline-variant bg-md-surface-container-lowest lg:min-h-[480px]"
          >
            <header className="flex items-center justify-between gap-2 border-b border-md-outline-variant px-4 py-3 sm:px-5">
              <h2 className="md-typescale-title-medium text-md-on-surface">Original</h2>
              <span className="font-mono text-[11px] text-md-on-surface-variant">
                {sourceLanguageLabel}
              </span>
            </header>

            {snapshot.segments.length === 0 && !snapshot.provisionalText ? (
              <M3EmptyState
                icon={Mic}
                title="Sin voz reconocida"
                description={`El texto que reconozca Whisper en ${sourceLanguageLabel.toLowerCase()} aparecerá aquí.`}
                className="py-12"
              />
            ) : (
              <div className="max-h-[520px] flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                <ol className="space-y-3">
                  {snapshot.segments.map((segment) => (
                    <li
                      key={`${segment.id}-src`}
                      className="border-b border-md-outline-variant/70 pb-3 text-[15px] leading-[1.7] text-md-on-surface last:border-b-0 sm:text-[15.5px]"
                    >
                      {segment.sourceText ? (
                        segment.sourceText
                      ) : (
                        <span className="italic text-md-on-surface-variant">
                          Sin texto original guardado.
                        </span>
                      )}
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
                <div ref={sourceScrollRef} />
              </div>
            )}

            {sourceWordCount > 0 && (
              <footer className="border-t border-md-outline-variant px-4 py-2 font-mono text-[11px] tabular-nums text-md-on-surface-variant sm:px-5">
                {sourceWordCount} palabras
              </footer>
            )}
          </section>

          <section
            aria-label={`Traducción en ${targetLanguageLabel}`}
            className="flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-[var(--radius-md-lg)] border border-md-outline-variant bg-md-surface-container-lowest lg:min-h-[480px]"
          >
            <header className="flex items-center justify-between gap-2 border-b border-md-outline-variant px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2">
                <h2 className="md-typescale-title-medium text-md-on-surface">Traducción</h2>
                {snapshot.translationPending && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin text-md-primary"
                    aria-hidden="true"
                  />
                )}
              </div>
              <span className="font-mono text-[11px] text-md-on-surface-variant">
                {targetLanguageLabel}
              </span>
            </header>

            {snapshot.segments.length === 0 && !snapshot.translationPending ? (
              <M3EmptyState
                icon={Languages}
                title="Aún no hay traducción"
                description={`Cada frase confirmada se traducirá automáticamente a ${targetLanguageLabel.toLowerCase()}.`}
                className="py-12"
              />
            ) : (
              <div className="max-h-[520px] flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                <ol className="space-y-3">
                  {snapshot.segments.map((segment) => (
                    <li
                      key={`${segment.id}-tgt`}
                      className="border-b border-md-outline-variant/70 pb-3 text-[15px] leading-[1.7] text-md-on-surface last:border-b-0 sm:text-[15.5px]"
                    >
                      {segment.translatedText || (
                        <span className="italic text-md-on-surface-variant">
                          Sin traducción disponible.
                        </span>
                      )}
                    </li>
                  ))}
                </ol>

                {snapshot.translationPending && (
                  <p
                    aria-live="polite"
                    className="mt-3 rounded-[var(--radius-md-md)] bg-md-surface-container-low px-3.5 py-2.5 text-sm italic text-md-on-surface-variant"
                  >
                    Traduciendo a {targetLanguageLabel.toLowerCase()}…
                  </p>
                )}
                <div ref={targetScrollRef} />
              </div>
            )}

            {translatedWordCount > 0 && (
              <footer className="border-t border-md-outline-variant px-4 py-2 font-mono text-[11px] tabular-nums text-md-on-surface-variant sm:px-5">
                {translatedWordCount} palabras
              </footer>
            )}
          </section>
        </div>
      </div>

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
