import { useState, type DragEvent, type RefObject } from 'react';
import { FileAudio, FileVideo, RefreshCw, Upload, AlertTriangle } from 'lucide-react';
import { MAX_RECOMMENDED_FILE_BYTES } from '../constants/models';
import type { MediaFileInfo } from '../types/transcription';
import { formatBytes, formatDuration } from '../utils/formatters';

interface MediaDropzoneProps {
  media: MediaFileInfo | null;
  mediaError: string | null;
  isProcessing: boolean;
  mediaElementRef: RefObject<HTMLAudioElement | HTMLVideoElement | null>;
  onFileSelected: (file: File) => void;
  onTriggerFilePicker: () => void;
}

export function MediaDropzone({
  media,
  mediaError,
  isProcessing,
  mediaElementRef,
  onFileSelected,
  onTriggerFilePicker,
}: MediaDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isProcessing) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isProcessing) return;

    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      onFileSelected(droppedFile);
    }
  };

  const isLargeFile = media ? media.sizeBytes > MAX_RECOMMENDED_FILE_BYTES : false;

  if (!media) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed bg-white px-6 py-10 text-center transition-colors ${
          isDragging
            ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.03]'
            : 'border-[#D4D4CE] hover:border-[#A1A19A]'
        }`}
      >
        <div className="mx-auto flex max-w-md flex-col items-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] text-[#18181B]">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-[#18181B]">
            Selecciona o arrastra un archivo MP3 o MP4
          </h2>
          <p className="mt-1.5 text-sm text-[#52525B]">
            El audio se extrae, normaliza a PCM de 16 kHz y transcribe directamente en tu navegador.
          </p>
          <button
            type="button"
            onClick={onTriggerFilePicker}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            Elegir archivo MP3 o MP4
          </button>
          <p className="mt-3 text-xs text-[#71717A]">
            Formatos admitidos: audio .mp3 y vídeo .mp4 · Sin subida a servidores
          </p>

          {mediaError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-left text-sm text-[#991B1B]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{mediaError}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-xl border bg-white p-5 transition-colors ${
        isDragging ? 'border-[#1D4ED8]' : 'border-[#E5E4DF]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] text-[#18181B]">
            {media.format === 'mp4' ? (
              <FileVideo className="h-5 w-5" aria-hidden="true" />
            ) : (
              <FileAudio className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#18181B]" title={media.name}>
              {media.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#52525B] font-mono tabular-nums">
              <span>{media.format.toUpperCase()}</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(media.sizeBytes)}</span>
              <span aria-hidden="true">·</span>
              <span>Duración {formatDuration(media.durationSeconds)}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerFilePicker}
          disabled={isProcessing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F2F1EC] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Cambiar archivo</span>
        </button>
      </div>

      <div className="mt-4 border-t border-[#F0EFEA] pt-4">
        {media.format === 'mp4' ? (
          <video
            ref={mediaElementRef as RefObject<HTMLVideoElement | null>}
            src={media.objectUrl}
            controls
            preload="metadata"
            className="max-h-56 w-full rounded-lg bg-[#18181B]"
          />
        ) : (
          <audio
            ref={mediaElementRef as RefObject<HTMLAudioElement | null>}
            src={media.objectUrl}
            controls
            preload="metadata"
            className="w-full"
          />
        )}
      </div>

      {isLargeFile && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Archivo superior a 500 MB. Al procesarse completamente en la memoria del navegador,
            cierra otras pestañas pesadas para evitar límites de RAM en WebAssembly.
          </span>
        </div>
      )}

      {mediaError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mediaError}</span>
        </div>
      )}
    </div>
  );
}
