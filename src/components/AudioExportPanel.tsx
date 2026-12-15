import { Check, Download, Loader2, RefreshCw, Square, Trash2 } from 'lucide-react';
import { estimateMp3Bytes } from '../services/audioExportService';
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
  ffmpegLoaded,
  exportState,
  onChangeMp3Bitrate,
  onToggleSaveMp3InLibrary,
  onDownloadWav,
  onDownloadStoredMp3,
  onExportOrDownloadMp3,
  onForceReencodeMp3,
  onRemoveStoredMp3,
  onCancelMp3,
  onDisposeFfmpeg,
  onClearExportFeedback,
}: AudioExportPanelProps) {
  const isExportActive =
    exportState.status === 'loading_ffmpeg' || exportState.status === 'encoding';
  const isCurrentTakeExporting = isExportActive && exportState.activeTakeId === take.id;

  const estimatedBytes = estimateMp3Bytes(take.durationSeconds, mp3Bitrate);
  const storedMp3Report = take.mp3Blob && take.mp3Report ? take.mp3Report : null;
  const hasMatchingStoredMp3 = Boolean(
    storedMp3Report && storedMp3Report.bitrateKbps === mp3Bitrate
  );
  const hasDifferentBitrateStoredMp3 = Boolean(
    storedMp3Report && storedMp3Report.bitrateKbps !== mp3Bitrate
  );

  const sampleRateLabel = `${(take.sampleRate / 1000).toFixed(2).replace(/\.00$/, '')} kHz`;

  const statusBadgeText = (() => {
    switch (exportState.status) {
      case 'loading_ffmpeg':
        return 'Cargando FFmpeg.wasm';
      case 'encoding':
        return 'Codificando MP3';
      case 'completed':
        return 'Exportación completada';
      case 'cancelled':
        return 'Cancelado';
      case 'error':
        return 'Error recuperable';
      default:
        return 'Listo';
    }
  })();

  return (
    <div
      aria-label="Panel unificado de exportación de audio"
      className="border-t border-[#F0EFEA] pt-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-xs font-semibold text-[#18181B]">
            Exportación de audio (WAV maestro y MP3 bajo demanda)
          </h4>
          <p className="mt-0.5 text-xs text-[#52525B]">
            {ffmpegLoaded
              ? 'FFmpeg.wasm activo en segundo plano (libmp3lame). Reutilizable sin volver a cargar.'
              : 'FFmpeg.wasm no se carga en el arranque: solo al pulsar exportar MP3.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] tabular-nums text-[#52525B]">
            Estado: <strong className="font-medium text-[#18181B]">{statusBadgeText}</strong>
          </span>
          {ffmpegLoaded && !isExportActive && (
            <button
              type="button"
              onClick={onDisposeFfmpeg}
              className="rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F0EFEA] hover:text-[#18181B] whitespace-nowrap shrink-0"
            >
              Liberar FFmpeg
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-lg border border-[#E5E4DF] bg-[#FAF9F6]/70 p-3.5">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[#18181B]">
                WAV maestro (sin recodificación)
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-[#18181B]">
                {formatBytes(take.wavSizeBytes)}
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] tabular-nums text-[#52525B]">
              PCM 16-bit · {sampleRateLabel} · Guardado en IndexedDB
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#52525B]">
              Descarga directa sin pérdidas ni FFmpeg
            </span>
            <button
              type="button"
              onClick={() => onDownloadWav(take)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Descargar WAV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-[#E5E4DF] bg-[#FAF9F6]/70 p-3.5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18181B]">
                MP3 local (FFmpeg libmp3lame)
              </span>
              <select
                aria-label="Calidad MP3"
                value={mp3Bitrate}
                disabled={isExportActive || isBusyTts}
                onChange={(e) => onChangeMp3Bitrate(Number(e.target.value) as TTSMp3Bitrate)}
                className="rounded-md border border-[#D4D4CE] bg-white px-2 py-1 font-mono text-xs tabular-nums text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
              </select>
            </div>

            <p className="mt-1 font-mono text-[11px] tabular-nums text-[#52525B]">
              {hasMatchingStoredMp3 && storedMp3Report
                ? `Real: ${formatBytes(storedMp3Report.mp3SizeBytes)} (−${storedMp3Report.savingsPercent}%) · Guardado a ${storedMp3Report.bitrateKbps} kbps`
                : hasDifferentBitrateStoredMp3 && storedMp3Report
                  ? `Guardado: ${storedMp3Report.bitrateKbps} kbps (${formatBytes(storedMp3Report.mp3SizeBytes)}) · Estimado ${mp3Bitrate}k: ~${formatBytes(estimatedBytes)}`
                  : `Tamaño estimado (${mp3Bitrate} kbps): ~${formatBytes(estimatedBytes)}`}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {isCurrentTakeExporting ? (
              <button
                type="button"
                onClick={onCancelMp3}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cancelar MP3</span>
              </button>
            ) : hasMatchingStoredMp3 ? (
              <>
                <button
                  type="button"
                  disabled={isExportActive || isBusyTts}
                  onClick={() => onForceReencodeMp3(take)}
                  title="Volver a codificar MP3 desde el WAV maestro"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F0EFEA] hover:text-[#18181B] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Recodificar</span>
                </button>
                <button
                  type="button"
                  disabled={isExportActive}
                  onClick={() => onExportOrDownloadMp3(take)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Descargar MP3 ({mp3Bitrate}k)</span>
                </button>
              </>
            ) : (
              <>
                {hasDifferentBitrateStoredMp3 && storedMp3Report && (
                  <button
                    type="button"
                    disabled={isExportActive}
                    onClick={() => onDownloadStoredMp3(take)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>Descargar {storedMp3Report.bitrateKbps}k</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isExportActive || isBusyTts}
                  onClick={() => onExportOrDownloadMp3(take)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {hasDifferentBitrateStoredMp3
                      ? `Recodificar a ${mp3Bitrate} kbps`
                      : `Exportar MP3 (${mp3Bitrate}k)`}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E4DF] bg-white px-3.5 py-2.5">
        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#18181B]">
          <input
            type="checkbox"
            checked={saveMp3InLibrary}
            disabled={isExportActive}
            onChange={(e) => onToggleSaveMp3InLibrary(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 rounded border-[#D4D4CE] accent-[#1D4ED8]"
          />
          <span>
            <span className="font-medium">Guardar MP3 generado en IndexedDB</span>
            <span className="block text-[11px] text-[#52525B]">
              {saveMp3InLibrary
                ? 'El MP3 generado se conservará junto al WAV maestro (reemplazando calidades anteriores).'
                : 'Se descargará solo a tu equipo y se conservará únicamente el WAV maestro en IndexedDB.'}
            </span>
          </span>
        </label>

        {storedMp3Report && !isExportActive && (
          <button
            type="button"
            onClick={() => onRemoveStoredMp3(take.id)}
            className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#52525B] transition-colors hover:bg-[#F0EFEA] hover:text-[#991B1B] whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span>Quitar MP3 guardado</span>
          </button>
        )}
      </div>

      {isExportActive && (
        <div
          aria-live="polite"
          className="mt-3 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 font-medium text-[#18181B]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" aria-hidden="true" />
              <span>
                {exportState.activeTakeLabel
                  ? `${exportState.message} · «${exportState.activeTakeLabel}»`
                  : exportState.message}
              </span>
            </span>
            <div className="flex items-center gap-2.5">
              <span className="font-mono tabular-nums text-[#18181B]">
                {exportState.progress}%
              </span>
              <button
                type="button"
                onClick={onCancelMp3}
                className="inline-flex items-center gap-1 rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                <span>Cancelar</span>
              </button>
            </div>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E4DF]">
            <div
              className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
              style={{ width: `${Math.max(4, exportState.progress)}%` }}
            />
          </div>
        </div>
      )}

      {exportState.status === 'completed' && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D1FAE5] bg-[#ECFDF5] px-3 py-2 text-xs text-[#065F46]">
          <span className="flex items-center gap-1.5 font-medium">
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{exportState.message}</span>
          </span>
          <button
            type="button"
            onClick={onClearExportFeedback}
            className="text-[11px] font-medium hover:underline whitespace-nowrap shrink-0"
          >
            Ocultar
          </button>
        </div>
      )}

      {exportState.status === 'cancelled' && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
          <span>{exportState.message}</span>
          <button
            type="button"
            onClick={onClearExportFeedback}
            className="text-[11px] font-medium hover:underline whitespace-nowrap shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {exportState.status === 'error' && exportState.errorMessage && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]"
        >
          <p className="min-w-0 flex-1">{exportState.errorMessage}</p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onForceReencodeMp3(take)}
              className="rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={onClearExportFeedback}
              className="text-[11px] font-medium hover:underline whitespace-nowrap"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      {storedMp3Report && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-[#52525B]">
          <span>
            WAV {formatBytes(storedMp3Report.wavSizeBytes)} → MP3{' '}
            {formatBytes(storedMp3Report.mp3SizeBytes)} (−{storedMp3Report.savingsPercent}%)
          </span>
          <span aria-hidden="true">·</span>
          <span>{storedMp3Report.bitrateKbps} kbps</span>
          <span aria-hidden="true">·</span>
          <span>
            Carga FFmpeg:{' '}
            {storedMp3Report.fromLoadedInstance
              ? '0.00 s (en memoria)'
              : `${(storedMp3Report.loadTimeMs / 1000).toFixed(2)} s`}
          </span>
          <span aria-hidden="true">·</span>
          <span>Codificación: {(storedMp3Report.encodeTimeMs / 1000).toFixed(2)} s</span>
        </div>
      )}
    </div>
  );
}
