import { useEffect, useState } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import type {
  ProgressSnapshot,
  TranscriptionFailureInfo,
} from '../types/transcription';
import { formatDuration } from '../utils/formatters';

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
      <div
        role="alert"
        className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <p className="leading-relaxed">{errorMessage}</p>
            {(onRetryWithWasm || onRetry) && (
              <div className="flex flex-wrap items-center gap-2">
                {failure?.canRetryWithWasm && onRetryWithWasm && (
                  <button
                    type="button"
                    onClick={onRetryWithWasm}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 font-medium text-white hover:bg-[#7F1D1D] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Usar CPU</span>
                  </button>
                )}
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-[#FCA5A5] bg-white px-3 py-1.5 font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                  >
                    Reintentar
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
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
    <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium text-[#18181B]">
          {stepLabel}
          {typeof progress.totalChunks === 'number' &&
            progress.totalChunks > 0 &&
            typeof progress.currentChunk === 'number' &&
            ` (${progress.currentChunk}/${progress.totalChunks})`}
        </span>
        <span className="font-mono tabular-nums text-[#52525B] shrink-0">
          {formatDuration(elapsedSeconds)} · {activeStepBar}%
        </span>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
        <div
          className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
          style={{ width: `${Math.max(4, activeStepBar)}%` }}
        />
      </div>

      {progress.stage === 'transcribing' && progress.streamingPreview.trim().length > 0 && (
        <p className="mt-3 max-h-24 overflow-y-auto border-t border-[#F0EFEA] pt-2.5 text-xs leading-relaxed text-[#52525B]">
          {progress.streamingPreview}
        </p>
      )}
    </div>
  );
}
