import { useState, type DragEvent, type RefObject } from 'react';
import { AlertTriangle, FileAudio, FileVideo, RefreshCw, Upload } from 'lucide-react';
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
        className={`rounded-xl border border-dashed bg-white px-5 py-7 text-center transition-colors ${
          isDragging
            ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.03]'
            : 'border-[#D4D4CE] hover:border-[#A1A19A]'
        }`}
      >
        <div className="mx-auto flex flex-col items-center">
          <Upload className="mb-2.5 h-5 w-5 text-[#52525B]" aria-hidden="true" />
          <p className="text-sm font-medium text-[#18181B]">MP3 o MP4</p>
          <button
            type="button"
            onClick={onTriggerFilePicker}
            className="mt-3.5 inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-4 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] whitespace-nowrap shrink-0 sm:min-h-[38px]"
          >
            Elegir archivo
          </button>

          {mediaError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-left text-xs text-[#991B1B]"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
      className={`rounded-xl border bg-white p-4 transition-colors ${
        isDragging ? 'border-[#1D4ED8]' : 'border-[#E5E4DF]'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {media.format === 'mp4' ? (
            <FileVideo className="h-4 w-4 shrink-0 text-[#52525B]" aria-hidden="true" />
          ) : (
            <FileAudio className="h-4 w-4 shrink-0 text-[#52525B]" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[#18181B]">{media.name}</p>
            <p className="font-mono text-[11px] tabular-nums text-[#71717A]">
              {formatBytes(media.sizeBytes)} · {formatDuration(media.durationSeconds)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerFilePicker}
          disabled={isProcessing}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F2F1EC] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          <span>Cambiar</span>
        </button>
      </div>

      <div className="mt-3">
        {media.format === 'mp4' ? (
          <video
            ref={mediaElementRef as RefObject<HTMLVideoElement | null>}
            src={media.objectUrl}
            controls
            preload="metadata"
            className="max-h-48 w-full rounded-lg bg-[#18181B]"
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
        <p className="mt-2.5 text-xs text-[#92400E]">Archivo &gt; 500 MB.</p>
      )}

      {mediaError && (
        <div
          role="alert"
          className="mt-2.5 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{mediaError}</span>
        </div>
      )}
    </div>
  );
}
