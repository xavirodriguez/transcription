import { Download, Loader2, RefreshCw, Square, Trash2 } from 'lucide-react';
import type { AudioExportState, TTSMp3Bitrate, TTSSessionTake } from '../types/tts';
import { formatBytes } from '../utils/formatters';
import { M3Banner, M3Button } from './ui/m3';

interface AudioExportPanelProps {
  take: TTSSessionTake;
  isBusyTts: boolean;
  mp3Bitrate: TTSMp3Bitrate;
  saveMp3InLibrary: boolean;
  ffmpegLoaded: boolean;
  exportState: AudioExportState;
  onChangeMp3Bitrate: (bitrate: TTSMp3Bitrate) => void;
  onToggleSaveMp3InLibrary: (save: boolean) => void;
  onDownloadWav: (take: TTSSessionTake) => void;
  onDownloadStoredMp3: (take: TTSSessionTake) => void;
  onExportOrDownloadMp3: (take: TTSSessionTake) => void;
  onForceReencodeMp3: (take: TTSSessionTake) => void;
  onRemoveStoredMp3: (takeId: string) => void;
  onCancelMp3: () => void;
  onDisposeFfmpeg: () => void;
  onClearExportFeedback: () => void;
}

export function AudioExportPanel({
  take,
  isBusyTts,
  mp3Bitrate,
  saveMp3InLibrary,
  exportState,
  onChangeMp3Bitrate,
  onToggleSaveMp3InLibrary,
  onDownloadWav,
  onExportOrDownloadMp3,
  onForceReencodeMp3,
  onRemoveStoredMp3,
  onCancelMp3,
  onClearExportFeedback,
}: AudioExportPanelProps) {
  const isExportActive =
    exportState.status === 'loading_ffmpeg' || exportState.status === 'encoding';
  const isCurrentTakeExporting = isExportActive && exportState.activeTakeId === take.id;
  const storedMp3Report = take.mp3Blob && take.mp3Report ? take.mp3Report : null;
  const hasMatchingStoredMp3 = Boolean(
    storedMp3Report && storedMp3Report.bitrateKbps === mp3Bitrate
  );

  return (
    <div className="space-y-2.5 border-t border-md-outline-variant/60 pt-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <M3Button variant="outlined" size="sm" onClick={() => onDownloadWav(take)}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>WAV ({formatBytes(take.wavSizeBytes)})</span>
          </M3Button>

          <select
            aria-label="Calidad MP3"
            value={mp3Bitrate}
            disabled={isExportActive || isBusyTts}
            onChange={(e) => onChangeMp3Bitrate(Number(e.target.value) as TTSMp3Bitrate)}
            className="min-h-[36px] rounded-full border border-md-outline-variant bg-md-surface-container-low px-3 py-1 font-mono text-xs tabular-nums text-md-on-surface focus:border-md-primary focus:outline-none disabled:opacity-55"
          >
            <option value={128}>128 kbps</option>
            <option value={192}>192 kbps</option>
          </select>

          {isCurrentTakeExporting ? (
            <M3Button variant="danger-tonal" size="sm" onClick={onCancelMp3}>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>{exportState.progress}%</span>
              <Square className="h-3 w-3" aria-hidden="true" />
            </M3Button>
          ) : (
            <M3Button
              variant="filled"
              size="sm"
              disabled={isExportActive || isBusyTts}
              onClick={() => onExportOrDownloadMp3(take)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>MP3 {mp3Bitrate}k</span>
            </M3Button>
          )}

          {hasMatchingStoredMp3 && !isExportActive && (
            <M3Button
              variant="outlined"
              size="sm"
              disabled={isBusyTts}
              onClick={() => onForceReencodeMp3(take)}
              aria-label="Recodificar MP3"
              className="px-2.5"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </M3Button>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-xs text-md-on-surface-variant">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={saveMp3InLibrary}
              disabled={isExportActive}
              onChange={(e) => onToggleSaveMp3InLibrary(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-md-outline accent-md-primary"
            />
            <span>Guardar MP3</span>
          </label>

          {storedMp3Report && !isExportActive && (
            <button
              type="button"
              onClick={() => onRemoveStoredMp3(take.id)}
              aria-label="Quitar MP3 guardado"
              className="rounded-full p-1.5 text-md-on-surface-variant hover:bg-md-surface-container hover:text-md-error"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {exportState.status === 'error' && exportState.errorMessage && (
        <M3Banner tone="error" role="alert" className="flex flex-wrap items-center justify-between gap-2 py-2">
          <p className="min-w-0 flex-1">{exportState.errorMessage}</p>
          <button
            type="button"
            onClick={onClearExportFeedback}
            className="font-medium underline underline-offset-2 whitespace-nowrap"
          >
            Cerrar
          </button>
        </M3Banner>
      )}
    </div>
  );
}
