import { AlertCircle } from 'lucide-react';
import type { ProgressSnapshot } from '../types/transcription';

interface ProcessingStatusProps {
  progress: ProgressSnapshot;
  errorMessage: string | null;
}

export function ProcessingStatus({ progress, errorMessage }: ProcessingStatusProps) {
  if (errorMessage) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">No se pudo completar la transcripción</p>
            <p className="mt-1 text-xs leading-relaxed text-[#7F1D1D]">{errorMessage}</p>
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

  return (
    <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-[#52525B]">{stepLabel}</p>
          <p className="mt-0.5 text-sm font-semibold text-[#18181B]">{progress.message}</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-[#52525B] font-mono tabular-nums">
          {progress.activeBackend && (
            <>
              <span>{progress.activeBackend === 'webgpu' ? 'WebGPU' : 'WASM'}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="font-medium text-[#18181B]">{activeStepBar}%</span>
        </div>
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
        <div
          className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
          style={{ width: `${Math.max(4, activeStepBar)}%` }}
        />
      </div>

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
    </div>
  );
}
