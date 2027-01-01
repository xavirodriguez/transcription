import { useState, type DragEvent, type RefObject } from 'react';
import { AlertTriangle, FileAudio, FileVideo, RefreshCw, Upload } from 'lucide-react';
import { MAX_RECOMMENDED_FILE_BYTES } from '../constants/models';
import type { MediaFileInfo } from '../types/transcription';
import { formatBytes, formatDuration } from '../utils/formatters';
import { M3AudioPlayer } from './ui/M3AudioPlayer';
import { M3Banner, M3Button, M3IconButton, M3StepCard } from './ui/m3';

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

  return (
    <M3StepCard step="01" title="Archivo">
      {!media ? (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-[var(--radius-md-md)] border border-dashed px-4 py-6 text-center transition-colors duration-[var(--duration-md-short)] ${
            isDragging
              ? 'border-md-primary bg-md-primary-container/60'
              : 'border-md-outline bg-md-surface-container-lowest'
          }`}
        >
          <span
            aria-hidden="true"
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-[var(--radius-md-md)] bg-md-primary-container text-md-on-primary-container"
          >
            <Upload className="h-5 w-5" />
          </span>
          <p className="md-typescale-body-medium mt-3 font-semibold text-md-on-surface">
            Arrastra un MP3 o MP4
          </p>
          <p className="md-typescale-body-small mt-0.5 text-md-on-surface-variant">
            o elige un archivo de tu dispositivo
          </p>
          <M3Button variant="tonal" size="md" onClick={onTriggerFilePicker} className="mt-4">
            Elegir archivo
          </M3Button>

          {mediaError && (
            <M3Banner tone="error" role="alert" icon={AlertTriangle} className="mt-4 text-left">
              {mediaError}
            </M3Banner>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-md-md)] bg-md-surface-container-lowest p-3">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md-sm)] bg-md-secondary-container text-md-on-secondary-container"
              >
                {media.format === 'mp4' ? (
                  <FileVideo className="h-[18px] w-[18px]" />
                ) : (
                  <FileAudio className="h-[18px] w-[18px]" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="md-typescale-title-small truncate text-md-on-surface">{media.name}</p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-md-on-surface-variant">
                  {formatBytes(media.sizeBytes)} · {formatDuration(media.durationSeconds)}
                </p>
              </div>
              <M3IconButton
                icon={RefreshCw}
                label="Cambiar archivo"
                variant="outlined"
                size="sm"
                onClick={onTriggerFilePicker}
                disabled={isProcessing}
              />
            </div>

            <div className="mt-3">
              {media.format === 'mp4' ? (
                <video
                  ref={mediaElementRef as RefObject<HTMLVideoElement | null>}
                  src={media.objectUrl}
                  controls
                  preload="metadata"
                  className="max-h-48 w-full rounded-[var(--radius-md-sm)] bg-md-inverse-surface"
                />
              ) : (
                <M3AudioPlayer
                  src={media.objectUrl}
                  audioRef={mediaElementRef as RefObject<HTMLAudioElement | null>}
                  label="archivo de audio"
                />
              )}
            </div>
          </div>

          {isLargeFile && (
            <M3Banner tone="warning" icon={AlertTriangle}>
              Archivo &gt; 500 MB: el procesado puede consumir mucha memoria.
            </M3Banner>
          )}

          {mediaError && (
            <M3Banner tone="error" role="alert" icon={AlertTriangle}>
              {mediaError}
            </M3Banner>
          )}
        </div>
      )}
    </M3StepCard>
  );
}
