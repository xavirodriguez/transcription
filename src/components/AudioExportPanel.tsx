import { Download, Loader2, RefreshCw, Square, Trash2 } from 'lucide-react';
import type { AudioExportState, TTSMp3Bitrate, TTSSessionTake } from '../types/tts';
import { formatBytes } from '../utils/formatters';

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
    <div className="space-y-2.5 border-t border-[#F0EFEA] pt-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onDownloadWav(take)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>WAV ({formatBytes(take.wavSizeBytes)})</span>
          </button>

          <select
            aria-label="Calidad MP3"
            value={mp3Bitrate}
            disabled={isExportActive || isBusyTts}
            onChange={(e) => onChangeMp3Bitrate(Number(e.target.value) as TTSMp3Bitrate)}
            className="min-h-[36px] rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-2 py-1 font-mono text-xs tabular-nums text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
          >
            <option value={128}>128 kbps</option>
            <option value={192}>192 kbps</option>
          </select>

          {isCurrentTakeExporting ? (
            <button
              type="button"
              onClick={onCancelMp3}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>{exportState.progress}%</span>
              <Square className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={isExportActive || isBusyTts}
              onClick={() => onExportOrDownloadMp3(take)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>MP3 {mp3Bitrate}k</span>
            </button>
          )}

          {hasMatchingStoredMp3 && !isExportActive && (
            <button
              type="button"
              disabled={isBusyTts}
              onClick={() => onForceReencodeMp3(take)}
              aria-label="Recodificar MP3"
              className="inline-flex min-h-[36px] items-center rounded-lg border border-[#E5E4DF] bg-white px-2.5 text-[#52525B] hover:bg-[#F0EFEA] hover:text-[#18181B]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-xs text-[#52525B]">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={saveMp3InLibrary}
              disabled={isExportActive}
              onChange={(e) => onToggleSaveMp3InLibrary(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#D4D4CE] accent-[#1D4ED8]"
            />
            <span>Guardar MP3</span>
          </label>

          {storedMp3Report && !isExportActive && (
            <button
              type="button"
              onClick={() => onRemoveStoredMp3(take.id)}
              aria-label="Quitar MP3 guardado"
              className="rounded-md p-1 text-[#71717A] hover:bg-[#F0EFEA] hover:text-[#991B1B]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {exportState.status === 'error' && exportState.errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
        >
          <p className="min-w-0 flex-1">{exportState.errorMessage}</p>
          <button
            type="button"
            onClick={onClearExportFeedback}
            className="font-medium underline underline-offset-2 whitespace-nowrap"
          >
            Cerrar
          </button>
        </div>
      )}
    </div>
  );
}
