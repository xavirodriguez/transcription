import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AudioLines,
  Download,
  Eye,
  FileUp,
  Loader2,
  Play,
  Repeat,
  Square,
  Trash2,
} from 'lucide-react';
import { TTS_MAX_LONG_CHARS, TTS_STUDY_PRESETS } from '../constants/ttsProfiles';
import { buildTakeFilename } from '../services/audioExportService';
import type {
  AudioExportState,
  TTSAppError,
  TTSMp3Bitrate,
  TTSSegmentationSettings,
  TTSSessionTake,
} from '../types/tts';
import {
  downloadTextFile,
  formatBytes,
  formatTimestampShort,
  generateSrt,
  generateVtt,
} from '../utils/formatters';
import { segmentTextDeterministically } from '../utils/textSegmentation';
import { AudioExportPanel } from './AudioExportPanel';
import { DictationExercise } from './DictationExercise';
import { M3AudioPlayer } from './ui/M3AudioPlayer';
import {
  M3Banner,
  M3Button,
  M3Chip,
  M3EmptyState,
  M3IconButton,
  M3SegmentedButtons,
} from './ui/m3';

interface TTSStudioProps {
  text: string;
  segmentation: TTSSegmentationSettings;
  isBusy: boolean;
  errorState: TTSAppError | null;
  currentTake: TTSSessionTake | null;
  history: TTSSessionTake[];
  mp3Bitrate: TTSMp3Bitrate;
  saveMp3InLibrary: boolean;
  exportState: AudioExportState;
  ffmpegLoaded: boolean;
  onChangeText: (next: string) => void;
  onSelectPreset: (presetText: string) => void;
  onImportTextFile: (file: File) => void;
  onClearText: () => void;
  onDownloadTakeWav: (take: TTSSessionTake) => void;
  onDownloadStoredTakeMp3: (take: TTSSessionTake) => void;
  onExportOrDownloadMp3: (take: TTSSessionTake) => void;
  onForceReencodeMp3: (take: TTSSessionTake) => void;
  onRemoveStoredMp3: (takeId: string) => void;
  onCancelMp3: () => void;
  onDisposeFfmpeg: () => void;
  onClearExportFeedback: () => void;
  onChangeMp3Bitrate: (bitrate: TTSMp3Bitrate) => void;
  onToggleSaveMp3InLibrary: (save: boolean) => void;
  onSelectTake: (take: TTSSessionTake) => void;
  onDeleteTake: (takeId: string) => void;
  onClearHistory: () => void;
  onRecoverSwitchProfile: (profileId: string) => void;
  onRecoverClearCurrentEngineCache: () => void;
  onRecoverDisposeMemory: () => void;
}

const PLAYBACK_RATES = [0.75, 0.9, 1.0, 1.15] as const;

export function TTSStudio({
  text,
  segmentation,
  isBusy,
  errorState,
  currentTake,
  history,
  mp3Bitrate,
  saveMp3InLibrary,
  exportState,
  ffmpegLoaded,
  onChangeText,
  onSelectPreset,
  onImportTextFile,
  onClearText,
  onDownloadTakeWav,
  onDownloadStoredTakeMp3,
  onExportOrDownloadMp3,
  onForceReencodeMp3,
  onRemoveStoredMp3,
  onCancelMp3,
  onDisposeFfmpeg,
  onClearExportFeedback,
  onChangeMp3Bitrate,
  onToggleSaveMp3InLibrary,
  onSelectTake,
  onDeleteTake,
  onClearHistory,
  onRecoverSwitchProfile,
  onRecoverClearCurrentEngineCache,
  onRecoverDisposeMemory,
}: TTSStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null);
  const [loopSegmentIndex, setLoopSegmentIndex] = useState<number | null>(null);
  const [studyMode, setStudyMode] = useState<'reading' | 'dictation'>('reading');
  const [hideEditorInDictation, setHideEditorInDictation] = useState<boolean>(true);

  const maskEditor = Boolean(currentTake && studyMode === 'dictation' && hideEditorInDictation);

  useEffect(() => {
    setActiveSegmentIndex(null);
    setLoopSegmentIndex(null);
  }, [currentTake?.id]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.preservesPitch = true;
    }
  }, [playbackRate, currentTake?.id]);

  const stats = useMemo(() => {
    const trimmed = text.trim();
    const chars = text.length;
    const segments = trimmed
      ? segmentTextDeterministically(
          trimmed,
          segmentation.maxCharsPerSegment,
          segmentation.paragraphPauseMs,
          segmentation.sentencePauseMs
        )
      : [];
    return {
      chars,
      segments,
      isOverLimit: chars > TTS_MAX_LONG_CHARS,
    };
  }, [text, segmentation]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      onImportTextFile(file);
    }
  };

  const handleAudioTimeUpdate = () => {
    const el = audioRef.current;
    if (!el || !currentTake || currentTake.segments.length === 0) return;
    const t = el.currentTime;

    if (loopSegmentIndex !== null) {
      const target = currentTake.segments.find((s) => s.index === loopSegmentIndex);
      if (target && t >= target.endSec) {
        el.currentTime = target.startSec;
        if (el.paused) {
          void el.play().catch(() => {});
        }
        setActiveSegmentIndex(target.index);
        return;
      }
    }

    const active = currentTake.segments.find(
      (seg) => t >= Math.max(0, seg.startSec - 0.04) && t <= seg.endSec + seg.pauseAfterMs / 1000
    );
    setActiveSegmentIndex(active ? active.index : null);
  };

  const handleAudioEnded = () => {
    const el = audioRef.current;
    if (el && loopSegmentIndex !== null && currentTake) {
      const target = currentTake.segments.find((s) => s.index === loopSegmentIndex);
      if (target) {
        el.currentTime = target.startSec;
        void el.play().catch(() => {});
        return;
      }
    }
    setActiveSegmentIndex(null);
  };

  const handleSeekSegment = (index: number, startSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, startSec);
    el.playbackRate = playbackRate;
    setActiveSegmentIndex(index);
    void el.play().catch(() => {});
  };

  const handleToggleLoopSegment = (index: number, startSec: number) => {
    if (loopSegmentIndex === index) {
      setLoopSegmentIndex(null);
      return;
    }
    setLoopSegmentIndex(index);
    handleSeekSegment(index, startSec);
  };

  const handleDownloadSubtitles = (take: TTSSessionTake, format: 'srt' | 'vtt') => {
    if (!take.segments || take.segments.length === 0) return;
    const chunks = take.segments.map((seg) => ({
      id: `tts-seg-${seg.index}`,
      start: seg.startSec,
      end: seg.endSec,
      text: seg.text,
    }));
    const filename = buildTakeFilename(take, format);
    if (format === 'srt') {
      downloadTextFile(generateSrt(chunks), filename, 'application/x-subrip;charset=utf-8');
    } else {
      downloadTextFile(generateVtt(chunks), filename, 'text/vtt;charset=utf-8');
    }
  };

  const isExportActive =
    exportState.status === 'loading_ffmpeg' || exportState.status === 'encoding';

  return (
    <section
      aria-label="Estudio de voz"
      className="flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-md-lg)] border border-md-outline-variant bg-md-surface-container-lowest"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Importar archivo de texto"
      />

      <header className="flex flex-col gap-3 border-b border-md-outline-variant px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <h2 className="md-typescale-title-medium mr-1 shrink-0 text-md-on-surface">Texto</h2>
          {TTS_STUDY_PRESETS.map((preset) => (
            <M3Chip
              key={preset.id}
              selected={text.trim() === preset.text.trim()}
              disabled={isBusy}
              onClick={() => onSelectPreset(preset.text)}
            >
              {preset.label}
            </M3Chip>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <M3Button
            variant="outlined"
            size="sm"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Importar texto desde un archivo TXT o MD"
            title="Importar TXT o MD"
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Importar</span>
          </M3Button>
          {text.length > 0 && (
            <M3Button variant="text" size="sm" disabled={isBusy} onClick={onClearText}>
              Limpiar
            </M3Button>
          )}
        </div>
      </header>

      <div className="p-4 sm:p-5">
        {maskEditor ? (
          <div className="flex min-h-[160px] flex-col items-center justify-center rounded-[var(--radius-md-md)] border border-dashed border-md-outline bg-md-surface-container-low px-4 py-6 text-center">
            <p className="md-typescale-body-medium font-medium text-md-on-surface-variant">
              Texto oculto para el dictado
            </p>
            <p className="md-typescale-body-small mt-0.5 text-md-on-surface-variant">
              Escucha el audio y escribe lo que oigas. Después podrás comprobarlo.
            </p>
            <M3Button
              variant="outlined"
              size="sm"
              className="mt-3 bg-md-surface-container-lowest"
              onClick={() => setHideEditorInDictation(false)}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mostrar texto</span>
            </M3Button>
          </div>
        ) : (
          <textarea
            aria-label="Texto en francés"
            lang="fr"
            value={text}
            onChange={(e) => onChangeText(e.target.value)}
            rows={6}
            spellCheck={false}
            placeholder="Escribe o pega texto en francés…"
            className="md-typescale-body-large min-h-[168px] w-full resize-y rounded-[var(--radius-md-md)] border border-md-outline bg-md-surface-container-low p-3.5 text-[15.5px] leading-[1.8] text-md-on-surface transition-colors duration-[var(--duration-md-short)] placeholder:text-md-on-surface-variant/60 focus:border-md-primary focus:bg-md-surface-container-lowest focus:outline-none sm:text-base"
          />
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="md-typescale-body-small text-md-on-surface-variant">
            {stats.segments.length > 0
              ? `${stats.segments.length} ${stats.segments.length === 1 ? 'fragmento' : 'fragmentos'} para sintetizar`
              : 'El texto se divide en fragmentos antes de sintetizar.'}
          </span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              stats.isOverLimit ? 'font-semibold text-md-error' : 'text-md-on-surface-variant'
            }`}
          >
            {stats.chars} / {TTS_MAX_LONG_CHARS}
          </span>
        </div>

        {errorState && (
          <M3Banner tone="error" role="alert" className="mt-3">
            <p className="md-typescale-body-medium font-semibold">{errorState.message}</p>
            {errorState.suggestedAction && (
              <p className="md-typescale-body-small mt-0.5 opacity-90">{errorState.suggestedAction}</p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-2 empty:hidden">
              {(errorState.code === 'CACHE_CORRUPTED' || errorState.code === 'DOWNLOAD_FAILED') && (
                <M3Button
                  variant="outlined"
                  size="sm"
                  onClick={onRecoverClearCurrentEngineCache}
                  className="border-current text-current"
                >
                  Limpiar caché
                </M3Button>
              )}
              {errorState.code === 'WEBGPU_UNAVAILABLE' && (
                <M3Button
                  variant="outlined"
                  size="sm"
                  onClick={() => onRecoverSwitchProfile('kokoro-wasm-q8')}
                  className="border-current text-current"
                >
                  Usar Kokoro q8
                </M3Button>
              )}
              {(errorState.code === 'OUT_OF_MEMORY' ||
                errorState.code === 'OFFLINE_MODEL_MISSING' ||
                errorState.code === 'WORKER_CRASHED' ||
                errorState.code === 'PHONEMIZATION_FAILED') && (
                <>
                  {errorState.code === 'OUT_OF_MEMORY' && (
                    <M3Button
                      variant="outlined"
                      size="sm"
                      onClick={onRecoverDisposeMemory}
                      className="border-current text-current"
                    >
                      Liberar memoria
                    </M3Button>
                  )}
                  <M3Button
                    variant="outlined"
                    size="sm"
                    onClick={() => onRecoverSwitchProfile('piper-wasm-siwis')}
                    className="border-current text-current"
                  >
                    Usar Piper
                  </M3Button>
                </>
              )}
            </div>
          </M3Banner>
        )}
      </div>

      {currentTake ? (
        <div className="space-y-4 border-t border-md-outline-variant p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-3">
              <h2 className="md-typescale-title-medium shrink-0 text-md-on-surface">Resultado</h2>
              <span className="truncate font-mono text-[11px] tabular-nums text-md-on-surface-variant">
                {currentTake.profileLabel} · {currentTake.durationSeconds.toFixed(1)} s ·{' '}
                {formatBytes(currentTake.wavSizeBytes)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <M3Button
                variant="outlined"
                size="sm"
                disabled={!currentTake.segments?.length}
                onClick={() => handleDownloadSubtitles(currentTake, 'srt')}
                aria-label="Descargar subtítulos en SRT"
                title="Descargar SRT"
              >
                SRT
              </M3Button>
              <M3Button
                variant="outlined"
                size="sm"
                disabled={!currentTake.segments?.length}
                onClick={() => handleDownloadSubtitles(currentTake, 'vtt')}
                aria-label="Descargar subtítulos en VTT"
                title="Descargar VTT"
              >
                VTT
              </M3Button>
            </div>
          </div>

          <div className="rounded-[var(--radius-md-md)] bg-md-surface-container-low px-3.5 py-3">
            <M3AudioPlayer
              src={currentTake.audioUrl}
              audioRef={audioRef}
              onTimeUpdate={handleAudioTimeUpdate}
              onEnded={handleAudioEnded}
              label="voz generada"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <M3SegmentedButtons
              ariaLabel="Velocidad de reproducción"
              value={playbackRate}
              onChange={setPlaybackRate}
              options={PLAYBACK_RATES.map((rate) => ({
                value: rate,
                label: `${rate.toFixed(2).replace(/\.00$/, '')}x`,
              }))}
            />

            <M3SegmentedButtons
              ariaLabel="Modo de estudio"
              value={studyMode}
              onChange={setStudyMode}
              options={[
                { value: 'reading', label: 'Lectura' },
                { value: 'dictation', label: 'Dictado' },
              ]}
            />
          </div>

          {studyMode === 'reading' && currentTake.segments && currentTake.segments.length > 0 && (
            <div className="max-h-60 divide-y divide-md-outline-variant/70 overflow-y-auto rounded-[var(--radius-md-md)] border border-md-outline-variant">
              {currentTake.segments.map((seg) => {
                const isActive = activeSegmentIndex === seg.index;
                const isLooped = loopSegmentIndex === seg.index;
                return (
                  <div
                    key={seg.index}
                    className={`flex flex-wrap items-start justify-between gap-2.5 px-3.5 py-2.5 transition-colors duration-[var(--duration-md-short)] ${
                      isActive ? 'bg-md-primary-container/60' : 'bg-md-surface-container-lowest'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSeekSegment(seg.index, seg.startSec)}
                      title="Reproducir desde este fragmento"
                      className="m3-state shrink-0 rounded-[var(--radius-md-full)] bg-md-secondary-container px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-md-on-secondary-container whitespace-nowrap"
                    >
                      {formatTimestampShort(seg.startSec)}
                    </button>

                    <p
                      lang="fr"
                      className={`min-w-0 flex-1 text-sm leading-relaxed ${
                        isActive ? 'font-medium text-md-on-surface' : 'text-md-on-surface-variant'
                      }`}
                    >
                      {seg.text}
                    </p>

                    <M3IconButton
                      icon={Repeat}
                      label={isLooped ? 'Detener repetición' : 'Repetir fragmento'}
                      variant={isLooped ? 'filled' : 'outlined'}
                      size="sm"
                      aria-pressed={isLooped}
                      onClick={() => handleToggleLoopSegment(seg.index, seg.startSec)}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {studyMode === 'dictation' && (
            <DictationExercise
              takeId={currentTake.id}
              referenceText={currentTake.text}
              segments={currentTake.segments ?? []}
              activeSegmentIndex={activeSegmentIndex}
              loopSegmentIndex={loopSegmentIndex}
              hideEditorText={hideEditorInDictation}
              onToggleHideEditorText={setHideEditorInDictation}
              onSeekSegment={handleSeekSegment}
              onToggleLoopSegment={handleToggleLoopSegment}
            />
          )}

          <AudioExportPanel
            take={currentTake}
            isBusyTts={isBusy}
            mp3Bitrate={mp3Bitrate}
            saveMp3InLibrary={saveMp3InLibrary}
            ffmpegLoaded={ffmpegLoaded}
            exportState={exportState}
            onChangeMp3Bitrate={onChangeMp3Bitrate}
            onToggleSaveMp3InLibrary={onToggleSaveMp3InLibrary}
            onDownloadWav={onDownloadTakeWav}
            onDownloadStoredMp3={onDownloadStoredTakeMp3}
            onExportOrDownloadMp3={onExportOrDownloadMp3}
            onForceReencodeMp3={onForceReencodeMp3}
            onRemoveStoredMp3={onRemoveStoredMp3}
            onCancelMp3={onCancelMp3}
            onDisposeFfmpeg={onDisposeFfmpeg}
            onClearExportFeedback={onClearExportFeedback}
          />
        </div>
      ) : (
        <div className="flex border-t border-md-outline-variant">
          <M3EmptyState
            icon={AudioLines}
            title="Sin audio todavía"
            description="Escribe o elige un texto en francés y pulsa Generar voz. El reproductor, los fragmentos y las opciones de exportación aparecerán aquí."
          />
        </div>
      )}

      {history.length > 0 && (
        <div className="border-t border-md-outline-variant px-4 py-3.5 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="md-typescale-title-small text-md-on-surface-variant">
              Historial ({history.length})
            </h2>
            <M3Button variant="text" size="sm" onClick={onClearHistory} className="-mr-2 px-2.5">
              Vaciar
            </M3Button>
          </div>

          <ul className="mt-1 divide-y divide-md-outline-variant/70">
            {history.map((item) => {
              const isSelected = currentTake?.id === item.id;
              const isRowExporting = isExportActive && exportState.activeTakeId === item.id;

              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTake(item)}
                    aria-current={isSelected ? 'true' : undefined}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      className={`truncate text-sm ${
                        isSelected ? 'font-semibold text-md-primary' : 'text-md-on-surface'
                      }`}
                    >
                      {item.text}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-md-on-surface-variant">
                      {item.durationSeconds.toFixed(1)} s · {formatBytes(item.wavSizeBytes)}
                    </p>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <M3IconButton
                      icon={Play}
                      label="Cargar toma"
                      variant="outlined"
                      size="sm"
                      onClick={() => onSelectTake(item)}
                    />
                    <M3Button
                      variant="outlined"
                      size="sm"
                      onClick={() => onDownloadTakeWav(item)}
                      aria-label="Descargar WAV"
                      title="Descargar WAV"
                      className="px-2.5"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span>WAV</span>
                    </M3Button>
                    {isRowExporting ? (
                      <M3Button
                        variant="danger-tonal"
                        size="sm"
                        onClick={onCancelMp3}
                        aria-label="Cancelar exportación MP3"
                        className="px-2.5"
                      >
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        <Square className="h-2.5 w-2.5" aria-hidden="true" />
                      </M3Button>
                    ) : (
                      <M3Button
                        variant="outlined"
                        size="sm"
                        disabled={isExportActive || isBusy}
                        onClick={() => onExportOrDownloadMp3(item)}
                        aria-label="Exportar MP3"
                        title="Exportar MP3"
                        className="px-2.5"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>MP3</span>
                      </M3Button>
                    )}
                    <M3IconButton
                      icon={Trash2}
                      label="Eliminar toma"
                      variant="standard"
                      size="sm"
                      onClick={() => onDeleteTake(item.id)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
