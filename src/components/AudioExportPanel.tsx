import { CheckCircle2, Download, Info, Loader2, RefreshCw, Square, Trash2 } from 'lucide-react';
import type { AudioExportState, TTSMp3Bitrate, TTSSessionTake } from '../types/tts';
import { formatBytes } from '../utils/formatters';
import { M3Banner, M3Button, M3IconButton, M3SegmentedButtons, M3Switch } from './ui/m3';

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

const BITRATE_OPTIONS: readonly { value: TTSMp3Bitrate; label: string }[] = [
  { value: 128, label: '128 kbps' },
  { value: 192, label: '192 kbps' },
];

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
  const feedbackBelongsToTake =
    exportState.activeTakeId === null || exportState.activeTakeId === take.id;

  return (
    <div className="space-y-3 border-t border-md-outline-variant/70 pt-4">
      <div className="flex items-center gap-3">
        <span className="md-overline text-md-on-surface-variant">Exportar</span>
        <span aria-hidden="true" className="h-px flex-1 bg-md-outline-variant/70" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <M3Button variant="outlined" size="sm" onClick={() => onDownloadWav(take)}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>WAV ({formatBytes(take.wavSizeBytes)})</span>
          </M3Button>

          <M3SegmentedButtons
            ariaLabel="Calidad del MP3"
            value={mp3Bitrate}
            onChange={(next) => onChangeMp3Bitrate(next as TTSMp3Bitrate)}
            options={BITRATE_OPTIONS.map((option) => ({
              ...option,
              disabled: isExportActive || isBusyTts,
            }))}
          />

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
              <span>MP3 {mp3Bitrate} kbps</span>
            </M3Button>
          )}

          {hasMatchingStoredMp3 && !isExportActive && (
            <M3IconButton
              icon={RefreshCw}
              label="Recodificar MP3"
              variant="outlined"
              size="sm"
              disabled={isBusyTts}
              onClick={() => onForceReencodeMp3(take)}
            />
          )}
        </div>

        <div className="flex items-center gap-1">
          <M3Switch
            checked={saveMp3InLibrary}
            disabled={isExportActive}
            onChange={onToggleSaveMp3InLibrary}
            label="Guardar MP3 en la biblioteca"
          />
          {storedMp3Report && !isExportActive && (
            <M3IconButton
              icon={Trash2}
              label="Quitar MP3 guardado"
              variant="standard"
              size="sm"
              onClick={() => onRemoveStoredMp3(take.id)}
            />
          )}
        </div>
      </div>

      {feedbackBelongsToTake && exportState.status === 'completed' && exportState.message && (
        <M3Banner tone="success" icon={CheckCircle2} >
          {exportState.message}
        </M3Banner>
      )}

      {feedbackBelongsToTake && exportState.status === 'cancelled' && exportState.message && (
        <M3Banner tone="info" icon={Info} >
          {exportState.message}
        </M3Banner>
      )}

      {exportState.status === 'error' && exportState.errorMessage && (
        <M3Banner tone="error" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1">{exportState.errorMessage}</p>
            <button
              type="button"
              onClick={onClearExportFeedback}
              className="font-semibold underline underline-offset-2 whitespace-nowrap"
            >
              Cerrar
            </button>
          </div>
        </M3Banner>
      )}
    </div>
  );
}
