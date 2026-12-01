import type { MediaFileInfo, TranscriptChunk } from '../types/transcription';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  return `${value >= 100 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimestampShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatSubtitleTime(seconds: number, decimalSeparator: ',' | '.'): string {
  const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safeSeconds * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;

  return (
    `${String(hours).padStart(2, '0')}:` +
    `${String(minutes).padStart(2, '0')}:` +
    `${String(secs).padStart(2, '0')}` +
    `${decimalSeparator}${String(ms).padStart(3, '0')}`
  );
}

export function generateSrt(chunks: TranscriptChunk[]): string {
  return chunks
    .map((chunk, index) => {
      const start = formatSubtitleTime(chunk.start, ',');
      const end = formatSubtitleTime(Math.max(chunk.end, chunk.start + 0.2), ',');
      return `${index + 1}\n${start} --> ${end}\n${chunk.text.trim()}`;
    })
    .join('\n\n')
    .concat('\n');
}

export function generateVtt(chunks: TranscriptChunk[]): string {
  const body = chunks
    .map((chunk) => {
      const start = formatSubtitleTime(chunk.start, '.');
      const end = formatSubtitleTime(Math.max(chunk.end, chunk.start + 0.2), '.');
      return `${start} --> ${end}\n${chunk.text.trim()}`;
    })
    .join('\n\n');

  return `WEBVTT\n\n${body}\n`;
}

export function detectAllowedFormat(file: File): 'mp3' | 'mp4' | null {
  const lowerName = file.name.toLowerCase();
  const mime = file.type.toLowerCase();

  if (lowerName.endsWith('.mp3') || mime === 'audio/mpeg' || mime === 'audio/mp3') {
    return 'mp3';
  }
  if (lowerName.endsWith('.mp4') || mime === 'video/mp4') {
    return 'mp4';
  }
  return null;
}

export async function inspectMediaFile(file: File): Promise<MediaFileInfo> {
  const format = detectAllowedFormat(file);
  if (!format) {
    throw new Error('Formato no compatible. Selecciona exclusivamente un archivo MP3 o MP4.');
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const durationSeconds = await new Promise<number>((resolve, reject) => {
      const mediaEl = document.createElement(format === 'mp4' ? 'video' : 'audio');
      mediaEl.preload = 'metadata';

      const cleanup = () => {
        mediaEl.onloadedmetadata = null;
        mediaEl.onerror = null;
        mediaEl.removeAttribute('src');
        mediaEl.load();
      };

      mediaEl.onloadedmetadata = () => {
        const dur = Number.isFinite(mediaEl.duration) ? mediaEl.duration : 0;
        cleanup();
        resolve(dur);
      };

      mediaEl.onerror = () => {
        cleanup();
        reject(new Error('No se pudieron leer los metadatos multimedia del archivo seleccionado.'));
      };

      mediaEl.src = objectUrl;
    });

    return {
      file,
      name: file.name,
      sizeBytes: file.size,
      durationSeconds,
      format,
      mimeType: file.type || (format === 'mp4' ? 'video/mp4' : 'audio/mpeg'),
      objectUrl,
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

export function stripExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');
  return dotIndex > 0 ? filename.slice(0, dotIndex) : filename;
}

export function downloadTextFile(content: string, filename: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
