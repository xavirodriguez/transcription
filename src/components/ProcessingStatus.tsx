import { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, RotateCcw } from 'lucide-react';
import type {
  DiagnosticLogEntry,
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

function stageLabelForFailure(stage: TranscriptionFailureInfo['stage']): string {
  if (stage === 'extracting_audio') return 'Etapa 1 · Extracción de audio (FFmpeg)';
  if (stage === 'loading_model') return 'Etapa 2 · Carga del modelo Whisper';
  return 'Etapa 3 · Inferencia Whisper';
}

function DiagnosticLogsDisclosure({
  logs,
  borderClass = 'border-[#F0EFEA]',
}: {
  logs: DiagnosticLogEntry[];
  borderClass?: string;
}) {
  if (logs.length === 0) return null;

  return (
    <details className={`mt-3 border-t ${borderClass} pt-2.5`}>
      <summary className="cursor-pointer select-none text-xs font-medium text-[#52525B] hover:text-[#18181B]">
        Registro técnico de ejecución ({logs.length})
      </summary>
      <div className="mt-2 max-h-40 space-y-1 overflow-y-auto font-mono text-[11px] leading-relaxed">
        {logs.map((entry, index) => {
          const timeText = new Date(entry.timestamp).toLocaleTimeString('es-ES');
          const colorClass =
            entry.level === 'error'
              ? 'text-[#991B1B]'
              : entry.level === 'warn'
                ? 'text-[#92400E]'
                : 'text-[#52525B]';
          return (
            <div key={`${entry.timestamp}-${index}`} className={`break-words ${colorClass}`}>
              <span className="tabular-nums text-[#71717A]">[{timeText}]</span> [{entry.source}]{' '}
              {entry.message}
            </div>
          );
        })}
      </div>
    </details>
  );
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
    const failureLogs =
      failure?.diagnosticLogs && failure.diagnosticLogs.length > 0
        ? failure.diagnosticLogs
        : progress.diagnosticLogs;

    return (
      <div
        role="alert"
        className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">No se pudo completar la transcripción</p>
            {failure && (
              <p className="mt-1 text-xs text-[#991B1B]/85">
                <span>{stageLabelForFailure(failure.stage)}</span>
                {failure.substageLabel && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{failure.substageLabel}</span>
                  </>
                )}
              </p>
            )}
            <p className="mt-1.5 text-xs leading-relaxed text-[#7F1D1D]">{errorMessage}</p>

            {(onRetryWithWasm || onRetry) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {failure?.canRetryWithWasm && onRetryWithWasm && (
                  <button
                    type="button"
                    onClick={onRetryWithWasm}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#7F1D1D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991B1B] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reintentar en WebAssembly (CPU)</span>
                  </button>
                )}
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEF2F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991B1B] whitespace-nowrap shrink-0"
                  >
                    <span>Reintentar</span>
                  </button>
                )}
              </div>
            )}

            <DiagnosticLogsDisclosure logs={failureLogs} borderClass="border-[#FECACA]" />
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

  const modelFilesList = Object.values(progress.modelFiles);
  const activeStepBar =
    progress.stage === 'extracting_audio'
      ? progress.ffmpegProgress
      : progress.stage === 'loading_model'
        ? progress.overallModelProgress
        : progress.transcriptionProgress;

  const stepLabel =
    progress.stage === 'extracting_audio'
      ? 'Etapa 1 de 3 · Preparación de audio (FFmpeg.wasm)'
      : progress.stage === 'loading_model'
        ? 'Etapa 2 de 3 · Carga y caché del modelo ONNX'
        : 'Etapa 3 de 3 · Inferencia Whisper local';

  const elapsedSeconds =
    progress.startedAt > 0 ? Math.max(0, Math.floor((nowMs - progress.startedAt) / 1000)) : 0;
  const idleSeconds =
    progress.lastActivityAt > 0
      ? Math.max(0, Math.floor((nowMs - progress.lastActivityAt) / 1000))
      : 0;

  return (
    <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-[#52525B]">{stepLabel}</p>
          <p className="mt-0.5 text-sm font-semibold text-[#18181B]">{progress.message}</p>
          {progress.substageLabel && (
            <p className="mt-1 text-xs text-[#52525B]">
              <span>Subpaso: {progress.substageLabel}</span>
              {typeof progress.totalChunks === 'number' &&
                progress.totalChunks > 0 &&
                typeof progress.currentChunk === 'number' && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums">
                      fragmento {progress.currentChunk}/{progress.totalChunks}
                    </span>
                  </>
                )}
              {idleSeconds >= 12 && (
                <>
                  <span className="mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    esperando respuesta ({idleSeconds} s)
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[#52525B] font-mono tabular-nums shrink-0">
          {progress.activeBackend && (
            <>
              <span>{progress.activeBackend === 'webgpu' ? 'WebGPU' : 'WASM'}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{formatDuration(elapsedSeconds)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[#18181B]">{activeStepBar}%</span>
        </div>
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
        <div
          className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
          style={{ width: `${Math.max(4, activeStepBar)}%` }}
        />
      </div>

      {progress.pcmStats && progress.stage !== 'extracting_audio' && (
        <p className="mt-2.5 font-mono text-[11px] tabular-nums text-[#52525B]">
          Audio PCM 16 kHz: {progress.pcmStats.durationSeconds.toFixed(1)} s · pico{' '}
          {progress.pcmStats.peakAmplitude.toFixed(3)} · RMS {progress.pcmStats.rms.toFixed(4)}
        </p>
      )}

      {progress.fallbackNotice && (
        <div className="mt-3.5 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="leading-relaxed">{progress.fallbackNotice}</span>
        </div>
      )}

      {progress.stage === 'loading_model' && modelFilesList.length > 0 && (
        <div className="mt-4 space-y-1.5 border-t border-[#F0EFEA] pt-3">
          {modelFilesList.slice(0, 5).map((fileItem) => (
            <div
              key={fileItem.file}
              className="flex items-center justify-between gap-4 text-xs text-[#52525B]"
            >
              <span className="truncate font-mono">{fileItem.file}</span>
              <span className="shrink-0 font-mono tabular-nums text-[#18181B]">
                {fileItem.progress}%
              </span>
            </div>
          ))}
        </div>
      )}

      {progress.stage === 'transcribing' && progress.streamingPreview.trim().length > 0 && (
        <div className="mt-4 border-t border-[#F0EFEA] pt-3">
          <p className="text-xs font-medium text-[#52525B]">Vista previa en curso</p>
          <p className="mt-1.5 max-h-28 overflow-y-auto text-sm leading-relaxed text-[#3F3F46]">
            {progress.streamingPreview}
          </p>
        </div>
      )}

      <DiagnosticLogsDisclosure logs={progress.diagnosticLogs} />
    </div>
  );
}
