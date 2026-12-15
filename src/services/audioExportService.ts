import type { AudioExportState, TTSMp3Bitrate, TTSMp3EvaluationReport, TTSSessionTake } from '../types/tts';
import { TTSMp3Exporter, type MP3ExportProgress } from './ttsMp3Exporter';

export type TakeExportExtension = 'wav' | 'mp3' | 'srt' | 'vtt';

export type ExportMp3ActionResult =
  | {
      status: 'completed';
      mp3Blob: Blob;
      report: TTSMp3EvaluationReport;
      filename: string;
    }
  | {
      status: 'cancelled';
    };

export function createInitialAudioExportState(bitrateKbps: TTSMp3Bitrate = 128): AudioExportState {
  return {
    status: 'idle',
    activeTakeId: null,
    activeTakeLabel: null,
    format: null,
    bitrateKbps,
    progress: 0,
    message: 'Listo para exportar WAV maestro o MP3 bajo demanda.',
    errorMessage: null,
  };
}

export function buildTakeFilename(
  take: Pick<TTSSessionTake, 'createdAt' | 'engineId' | 'voiceId'>,
  ext: TakeExportExtension
): string {
  const dateStamp = new Date(take.createdAt).toISOString().slice(0, 10);
  return `frances_${take.engineId}_${take.voiceId}_${dateStamp}.${ext}`;
}

export function summarizeTakeLabel(take: Pick<TTSSessionTake, 'text'>): string {
  const clean = take.text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 42) return clean;
  return `${clean.slice(0, 41)}…`;
}

export function estimateMp3Bytes(durationSeconds: number, bitrateKbps: TTSMp3Bitrate): number {
  const safeDuration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 1;
  return Math.max(1024, Math.round((safeDuration * bitrateKbps * 1000) / 8));
}

function mapExportErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'No se pudo completar la exportación de audio.';
  if (/concur|en curso/i.test(raw)) {
    return 'Ya hay otra exportación de audio en progreso. Espera a que termine o cancélala antes de iniciar otra.';
  }
  if (/vac[ií]o|dañado|inválido|wav/i.test(raw)) {
    return raw;
  }
  if (/ffmpeg|wasm|fetch|network|cargar/i.test(raw)) {
    return raw;
  }
  return `Error al exportar MP3: ${raw}`;
}

export class AudioExportService {
  private readonly mp3Exporter = new TTSMp3Exporter();
  private readonly revokeTimers = new Set<number>();

  public isFfmpegLoaded(): boolean {
    return this.mp3Exporter.isLoaded();
  }

  public isBusy(): boolean {
    return this.mp3Exporter.getIsBusy();
  }

  public downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    const timerId = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      this.revokeTimers.delete(timerId);
    }, 1500);
    this.revokeTimers.add(timerId);
  }

  public downloadWav(take: TTSSessionTake): { filename: string; bytes: number } {
    if (!(take.wavBlob instanceof Blob) || take.wavBlob.size < 44) {
      throw new Error('No hay un WAV maestro válido disponible para descargar en esta lección.');
    }
    const filename = buildTakeFilename(take, 'wav');
    this.downloadBlob(take.wavBlob, filename);
    return { filename, bytes: take.wavBlob.size };
  }

  public downloadStoredMp3(take: TTSSessionTake): { filename: string; bytes: number } {
    if (!(take.mp3Blob instanceof Blob) || take.mp3Blob.size === 0) {
      throw new Error('Esta lección no tiene ningún archivo MP3 almacenado todavía.');
    }
    const filename = buildTakeFilename(take, 'mp3');
    this.downloadBlob(take.mp3Blob, filename);
    return { filename, bytes: take.mp3Blob.size };
  }

  public async exportMp3FromTake(
    take: TTSSessionTake,
    bitrateKbps: TTSMp3Bitrate,
    onProgress?: (progress: MP3ExportProgress) => void
  ): Promise<ExportMp3ActionResult> {
    if (!(take.wavBlob instanceof Blob) || take.wavBlob.size < 44) {
      throw new Error('El WAV maestro de esta toma está vacío o incompleto.');
    }

    try {
      const outcome = await this.mp3Exporter.encodeWavToMp3(
        take.wavBlob,
        bitrateKbps,
        onProgress
      );

      if (outcome.status === 'cancelled') {
        return { status: 'cancelled' };
      }

      const filename = buildTakeFilename(take, 'mp3');
      this.downloadBlob(outcome.mp3Blob, filename);

      return {
        status: 'completed',
        mp3Blob: outcome.mp3Blob,
        report: outcome.report,
        filename,
      };
    } catch (err) {
      throw new Error(mapExportErrorMessage(err));
    }
  }

  public cancelMp3(): void {
    this.mp3Exporter.cancel();
  }

  public disposeFfmpeg(): void {
    this.mp3Exporter.dispose();
  }

  public disposeAll(): void {
    this.mp3Exporter.dispose();
    for (const timerId of this.revokeTimers) {
      window.clearTimeout(timerId);
    }
    this.revokeTimers.clear();
  }
}
