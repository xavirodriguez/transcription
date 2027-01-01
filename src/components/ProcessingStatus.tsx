import { useEffect, useState } from 'react';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import type {
  ProgressSnapshot,
  TranscriptionFailureInfo,
} from '../types/transcription';
import { formatDuration } from '../utils/formatters';
import { M3Banner, M3Button, M3LinearProgress } from './ui/m3';

interface ProcessingStatusProps {
  progress: ProgressSnapshot;
  errorMessage: string | null;
  failure?: TranscriptionFailureInfo | null;
  onRetry?: () => void;
  onRetryWithWasm?: () => void;
}

export function ProcessingStatus({
  progress,
  errorMessage,
  failure = null,
  onRetry,
  onRetryWithWasm,
}: ProcessingStatusProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isActiveStage =
    progress.stage === 'extracting_audio' ||
    progress.stage === 'loading_model' ||
    progress.stage === 'transcribing';

  useEffect(() => {
    if (!isActiveStage) return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isActiveStage]);

  if (errorMessage) {
    return (
      <M3Banner tone="error" role="alert" icon={AlertCircle} className="p-4">
        <p className="md-typescale-body-medium font-medium">No se pudo completar la transcripción</p>
        <p className="md-typescale-body-small mt-1 opacity-90">{errorMessage}</p>
        {(onRetryWithWasm || onRetry) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {failure?.canRetryWithWasm && onRetryWithWasm && (
              <M3Button variant="filled" size="sm" onClick={onRetryWithWasm}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reintentar con CPU</span>
              </M3Button>
            )}
            {onRetry && (
              <M3Button
                variant="outlined"
                size="sm"
                onClick={onRetry}
                className="border-current text-current"
              >
                Reintentar
              </M3Button>
            )}
          </div>
        )}
      </M3Banner>
    );
  }

  if (
    progress.stage === 'idle' ||
    progress.stage === 'completed' ||
    progress.stage === 'cancelled'
  ) {
    return null;
  }

  const activeStepBar =
    progress.stage === 'extracting_audio'
      ? progress.ffmpegProgress
      : progress.stage === 'loading_model'
        ? progress.overallModelProgress
        : progress.transcriptionProgress;

  const stepLabel =
    progress.stage === 'extracting_audio'
      ? 'Preparando audio'
      : progress.stage === 'loading_model'
        ? 'Cargando modelo'
        : 'Transcribiendo';

  const stepHint =
    progress.stage === 'extracting_audio'
      ? 'FFmpeg convierte el archivo a PCM en tu equipo.'
      : progress.stage === 'loading_model'
        ? 'Los pesos se descargan una vez y quedan en caché local.'
        : 'Whisper procesa el audio por fragmentos.';

  const elapsedSeconds =
    progress.startedAt > 0 ? Math.max(0, Math.floor((nowMs - progress.startedAt) / 1000)) : 0;

  return (
    <section
      aria-label="Progreso de la transcripción"
      className="rounded-[var(--radius-md-lg)] bg-md-surface-container-low p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-md-primary" aria-hidden="true" />
          <h2 className="md-typescale-title-small truncate text-md-on-surface">
            {stepLabel}
            {typeof progress.totalChunks === 'number' &&
              progress.totalChunks > 0 &&
              typeof progress.currentChunk === 'number' &&
              ` · ${progress.currentChunk}/${progress.totalChunks}`}
          </h2>
        </div>
        <span className="shrink-0 font-mono text-xs tabular-nums text-md-on-surface-variant">
          {formatDuration(elapsedSeconds)}
        </span>
      </div>

      <div className="mt-3">
        <M3LinearProgress
          value={activeStepBar > 0 ? activeStepBar : null}
          ariaLabel={stepLabel}
        />
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-md-on-surface-variant">
        <span className="truncate">{progress.message || stepHint}</span>
        <span className="shrink-0 font-mono tabular-nums">{activeStepBar}%</span>
      </div>

      {progress.stage === 'transcribing' && progress.streamingPreview.trim().length > 0 && (
        <p className="mt-3 max-h-24 overflow-y-auto border-t border-md-outline-variant/70 pt-3 text-xs leading-relaxed text-md-on-surface-variant">
          {progress.streamingPreview}
        </p>
      )}
    </section>
  );
}
