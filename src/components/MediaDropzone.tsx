import { useState, type DragEvent, type RefObject } from 'react';
import { AlertTriangle, FileAudio, FileVideo, RefreshCw, Upload } from 'lucide-react';
import { MAX_RECOMMENDED_FILE_BYTES } from '../constants/models';
import type { MediaFileInfo } from '../types/transcription';
import { formatBytes, formatDuration } from '../utils/formatters';
import { M3Banner, M3Button } from './ui/m3';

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
        className={`rounded-[var(--radius-md-lg)] border border-dashed px-5 py-7 text-center transition-colors ${
          isDragging
            ? 'border-md-primary bg-md-primary-container/50'
            : 'border-md-outline/50 bg-md-surface-container-low hover:border-md-outline hover:bg-md-surface-container'
        }`}
      >
        <div className="mx-auto flex flex-col items-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-md-primary-container text-md-on-primary-container">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-md-on-surface">MP3 o MP4</p>
          <M3Button
            variant="tonal"
            size="md"
            onClick={onTriggerFilePicker}
            className="mt-3.5"
          >
            Elegir archivo
          </M3Button>

          {mediaError && (
            <M3Banner tone="error" role="alert" className="mt-3 flex w-full items-start gap-2 text-left">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{mediaError}</span>
            </M3Banner>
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
      className={`rounded-[var(--radius-md-lg)] border bg-md-surface-container-low p-4 transition-colors ${
        isDragging ? 'border-md-primary bg-md-primary-container/40' : 'border-md-outline-variant/70'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-md-secondary-container text-md-on-secondary-container">
            {media.format === 'mp4' ? (
              <FileVideo className="h-4 w-4" aria-hidden="true" />
            ) : (
              <FileAudio className="h-4 w-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-md-on-surface">{media.name}</p>
            <p className="font-mono text-[11px] tabular-nums text-md-on-surface-variant">
              {formatBytes(media.sizeBytes)} · {formatDuration(media.durationSeconds)}
            </p>
          </div>
        </div>

        <M3Button
          variant="outlined"
          size="sm"
          onClick={onTriggerFilePicker}
          disabled={isProcessing}
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          <span>Cambiar</span>
        </M3Button>
      </div>

      <div className="mt-3">
        {media.format === 'mp4' ? (
          <video
            ref={mediaElementRef as RefObject<HTMLVideoElement | null>}
            src={media.objectUrl}
            controls
            preload="metadata"
            className="max-h-48 w-full rounded-[var(--radius-md-md)] bg-md-on-surface"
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
        <M3Banner tone="warning" className="mt-2.5 py-1.5">
          Archivo &gt; 500 MB.
        </M3Banner>
      )}

      {mediaError && (
        <M3Banner tone="error" role="alert" className="mt-2.5 flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{mediaError}</span>
        </M3Banner>
      )}
    </div>
  );
}
