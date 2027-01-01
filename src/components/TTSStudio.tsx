import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Eye, FileUp, Loader2, Play, Repeat, Square, Trash2 } from 'lucide-react';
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
      aria-label="Texto a voz"
      className="min-w-0 flex flex-col rounded-xl border border-[#E5E4DF] bg-white"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Importar archivo de texto"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E4DF] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {TTS_STUDY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isBusy}
              onClick={() => onSelectPreset(preset.text)}
              className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                text.trim() === preset.text.trim()
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.06] text-[#1D4ED8]'
                  : 'border-[#E5E4DF] bg-[#FAF9F6] text-[#18181B] hover:bg-[#F0EFEA]'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileUp className="h-3 w-3" aria-hidden="true" />
            <span>TXT</span>
          </button>
          {text.length > 0 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onClearText}
              className="min-h-[32px] rounded-md px-2 py-1 text-xs font-medium text-[#71717A] hover:text-[#18181B] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {maskEditor ? (
          <div className="flex min-h-[140px] flex-col items-center justify-center rounded-lg border border-dashed border-[#D4D4CE] bg-[#FAF9F6] px-4 py-6 text-center">
            <p className="text-xs font-medium text-[#52525B]">Texto oculto (dictado)</p>
            <button
              type="button"
              onClick={() => setHideEditorInDictation(false)}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA]"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mostrar</span>
            </button>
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
            className="w-full resize-y rounded-lg border border-[#E5E4DF] bg-[#FAF9F6]/60 p-3.5 text-[15px] leading-[1.7] text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
        )}

        <div className="mt-2 flex items-center justify-end font-mono text-[11px] tabular-nums text-[#71717A]">
          <span className={stats.isOverLimit ? 'font-semibold text-[#DC2626]' : ''}>
            {stats.chars} / {TTS_MAX_LONG_CHARS}
          </span>
        </div>

        {errorState && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
          >
            <p className="font-medium">{errorState.message}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {(errorState.code === 'CACHE_CORRUPTED' || errorState.code === 'DOWNLOAD_FAILED') && (
                <button
                  type="button"
                  onClick={onRecoverClearCurrentEngineCache}
                  className="rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1 font-medium hover:bg-[#FEE2E2]"
                >
                  Limpiar caché
                </button>
              )}
              {errorState.code === 'WEBGPU_UNAVAILABLE' && (
                <button
                  type="button"
                  onClick={() => onRecoverSwitchProfile('kokoro-wasm-q8')}
                  className="rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1 font-medium hover:bg-[#FEE2E2]"
                >
                  Usar Kokoro q8
                </button>
              )}
              {(errorState.code === 'OUT_OF_MEMORY' ||
                errorState.code === 'OFFLINE_MODEL_MISSING' ||
                errorState.code === 'WORKER_CRASHED' ||
                errorState.code === 'PHONEMIZATION_FAILED') && (
                <>
                  {errorState.code === 'OUT_OF_MEMORY' && (
                    <button
                      type="button"
                      onClick={onRecoverDisposeMemory}
                      className="rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1 font-medium hover:bg-[#FEE2E2]"
                    >
                      Liberar memoria
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRecoverSwitchProfile('piper-wasm-siwis')}
                    className="rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1 font-medium hover:bg-[#FEE2E2]"
                  >
                    Usar Piper
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {currentTake && (
        <div className="space-y-4 border-t border-[#E5E4DF] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs tabular-nums text-[#52525B]">
              {currentTake.profileLabel} · {currentTake.durationSeconds.toFixed(1)} s
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!currentTake.segments?.length}
                onClick={() => handleDownloadSubtitles(currentTake, 'srt')}
                className="min-h-[32px] rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40"
              >
                SRT
              </button>
              <button
                type="button"
                disabled={!currentTake.segments?.length}
                onClick={() => handleDownloadSubtitles(currentTake, 'vtt')}
                className="min-h-[32px] rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40"
              >
                VTT
              </button>
            </div>
          </div>

          <audio
            ref={audioRef}
            src={currentTake.audioUrl}
            controls
            onTimeUpdate={handleAudioTimeUpdate}
            onEnded={handleAudioEnded}
            className="w-full"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#F4F3EE] p-1">
              {PLAYBACK_RATES.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setPlaybackRate(rate)}
                  className={`rounded-md px-2 py-0.5 font-mono text-xs tabular-nums transition-colors ${
                    playbackRate === rate
                      ? 'bg-white font-medium text-[#18181B] shadow-xs'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  {rate.toFixed(2).replace(/\.00$/, '')}x
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-[#F4F3EE] p-1">
              <button
                type="button"
                onClick={() => setStudyMode('reading')}
                className={`rounded-md px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  studyMode === 'reading'
                    ? 'bg-white text-[#18181B] shadow-xs'
                    : 'text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                Lectura
              </button>
              <button
                type="button"
                onClick={() => setStudyMode('dictation')}
                className={`rounded-md px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  studyMode === 'dictation'
                    ? 'bg-white text-[#18181B] shadow-xs'
                    : 'text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                Dictado
              </button>
            </div>
          </div>

          {studyMode === 'reading' && currentTake.segments && currentTake.segments.length > 0 && (
            <div className="max-h-60 divide-y divide-[#F0EFEA] overflow-y-auto rounded-lg border border-[#E5E4DF]">
              {currentTake.segments.map((seg) => {
                const isActive = activeSegmentIndex === seg.index;
                const isLooped = loopSegmentIndex === seg.index;
                return (
                  <div
                    key={seg.index}
                    className={`flex flex-wrap items-start justify-between gap-2.5 px-3 py-2.5 ${
                      isActive ? 'bg-[#1D4ED8]/[0.05]' : 'bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSeekSegment(seg.index, seg.startSec)}
                      className="shrink-0 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#1D4ED8] hover:border-[#1D4ED8] whitespace-nowrap"
                    >
                      {formatTimestampShort(seg.startSec)}
                    </button>

                    <p
                      lang="fr"
                      className={`min-w-0 flex-1 text-sm leading-relaxed ${
                        isActive ? 'font-medium text-[#18181B]' : 'text-[#3F3F46]'
                      }`}
                    >
                      {seg.text}
                    </p>

                    <button
                      type="button"
                      onClick={() => handleToggleLoopSegment(seg.index, seg.startSec)}
                      aria-pressed={isLooped}
                      aria-label={isLooped ? 'Detener repetición' : 'Repetir fragmento'}
                      className={`inline-flex items-center rounded-md border p-1.5 transition-colors shrink-0 ${
                        isLooped
                          ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                          : 'border-[#E5E4DF] bg-[#FAF9F6] text-[#52525B] hover:text-[#18181B]'
                      }`}
                    >
                      <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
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
      )}

      {history.length > 0 && (
        <div className="border-t border-[#E5E4DF] px-4 py-3.5 sm:px-5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#52525B]">Historial ({history.length})</span>
            <button
              type="button"
              onClick={onClearHistory}
              className="text-[#71717A] hover:text-[#18181B] hover:underline"
            >
              Vaciar
            </button>
          </div>

          <ul className="mt-2 divide-y divide-[#F0EFEA]">
            {history.map((item) => {
              const isSelected = currentTake?.id === item.id;
              const isRowExporting = isExportActive && exportState.activeTakeId === item.id;

              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTake(item)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      className={`truncate text-sm ${
                        isSelected ? 'font-medium text-[#1D4ED8]' : 'text-[#18181B]'
                      }`}
                    >
                      {item.text}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-[#71717A]">
                      {item.durationSeconds.toFixed(1)} s · {formatBytes(item.wavSizeBytes)}
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectTake(item)}
                      aria-label="Cargar toma"
                      className="rounded-md border border-[#E5E4DF] bg-[#FAF9F6] p-1.5 text-[#18181B] hover:bg-[#F0EFEA]"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadTakeWav(item)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F0EFEA]"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span>WAV</span>
                    </button>
                    {isRowExporting ? (
                      <button
                        type="button"
                        onClick={onCancelMp3}
                        className="inline-flex items-center gap-1 rounded-md border border-[#FCA5A5] bg-[#FEF2F2] px-2 py-1 text-[11px] font-medium text-[#991B1B]"
                      >
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        <Square className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isExportActive || isBusy}
                        onClick={() => onExportOrDownloadMp3(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-45"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>MP3</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Eliminar toma"
                      onClick={() => onDeleteTake(item.id)}
                      className="rounded-md p-1.5 text-[#71717A] hover:bg-[#F4F3EE] hover:text-[#991B1B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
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
