import { useEffect, useState } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import type {
  ProgressSnapshot,
  TranscriptionFailureInfo,
} from '../types/transcription';
import { formatDuration } from '../utils/formatters';
import { M3Banner, M3Button, M3LinearProgress, M3Surface } from './ui/m3';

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
      <M3Banner tone="error" role="alert" className="p-4">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <p className="leading-relaxed">{errorMessage}</p>
            {(onRetryWithWasm || onRetry) && (
              <div className="flex flex-wrap items-center gap-2">
                {failure?.canRetryWithWasm && onRetryWithWasm && (
                  <M3Button variant="danger" size="sm" onClick={onRetryWithWasm}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Usar CPU</span>
                  </M3Button>
                )}
                {onRetry && (
                  <M3Button
                    variant="outlined"
                    size="sm"
                    onClick={onRetry}
                    className="border-md-error/30 bg-md-surface-container-lowest text-md-error hover:bg-md-error/5"
                  >
                    Reintentar
                  </M3Button>
                )}
              </div>
            )}
          </div>
        </div>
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
      ? 'Preparando audio…'
      : progress.stage === 'loading_model'
        ? 'Cargando modelo…'
        : 'Transcribiendo…';

  const elapsedSeconds =
    progress.startedAt > 0 ? Math.max(0, Math.floor((nowMs - progress.startedAt) / 1000)) : 0;

  return (
    <M3Surface tone="low" className="p-4">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium text-md-on-surface">
          {stepLabel}
          {typeof progress.totalChunks === 'number' &&
            progress.totalChunks > 0 &&
            typeof progress.currentChunk === 'number' &&
            ` (${progress.currentChunk}/${progress.totalChunks})`}
        </span>
        <span className="font-mono tabular-nums text-md-on-surface-variant shrink-0">
          {formatDuration(elapsedSeconds)} · {activeStepBar}%
        </span>
      </div>

      <div className="mt-2.5">
        <M3LinearProgress value={activeStepBar} ariaLabel={stepLabel} />
      </div>

      {progress.stage === 'transcribing' && progress.streamingPreview.trim().length > 0 && (
        <p className="mt-3 max-h-24 overflow-y-auto border-t border-md-outline-variant/60 pt-2.5 text-xs leading-relaxed text-md-on-surface-variant">
          {progress.streamingPreview}
        </p>
      )}
    </M3Surface>
  );
}
