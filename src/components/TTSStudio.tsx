import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Eye, FileUp, Loader2, Play, Repeat, Square, Trash2 } from 'lucide-react';
import { TTS_MAX_LONG_CHARS, TTS_STUDY_PRESETS } from '../constants/ttsProfiles';
import type { MP3ExportProgress } from '../services/ttsMp3Exporter';
import type {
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
import { DictationExercise } from './DictationExercise';

interface TTSStudioProps {
  text: string;
  segmentation: TTSSegmentationSettings;
  isBusy: boolean;
  errorState: TTSAppError | null;
  currentTake: TTSSessionTake | null;
  history: TTSSessionTake[];
  mp3Bitrate: TTSMp3Bitrate;
  isExportingMp3: boolean;
  mp3Progress: MP3ExportProgress | null;
  mp3Error: string | null;
  ffmpegLoaded: boolean;
  onChangeText: (next: string) => void;
  onSelectPreset: (presetText: string) => void;
  onImportTextFile: (file: File) => void;
  onClearText: () => void;
  onDownloadTakeWav: (take: TTSSessionTake) => void;
  onDownloadTakeMp3: (take: TTSSessionTake) => void;
  onExportMp3: (take: TTSSessionTake) => void;
  onCancelMp3: () => void;
  onDisposeFfmpeg: () => void;
  onChangeMp3Bitrate: (bitrate: TTSMp3Bitrate) => void;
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
  isExportingMp3,
  mp3Progress,
  mp3Error,
  ffmpegLoaded,
  onChangeText,
  onSelectPreset,
  onImportTextFile,
  onClearText,
  onDownloadTakeWav,
  onDownloadTakeMp3,
  onExportMp3,
  onCancelMp3,
  onDisposeFfmpeg,
  onChangeMp3Bitrate,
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

  const libraryBytes = useMemo(
    () =>
      history.reduce(
        (acc, item) => acc + item.wavSizeBytes + (item.mp3Blob?.size ?? 0),
        0
      ),
    [history]
  );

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
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = text.length;
    const segments = trimmed
      ? segmentTextDeterministically(
          trimmed,
          segmentation.maxCharsPerSegment,
          segmentation.paragraphPauseMs,
          segmentation.sentencePauseMs
        )
      : [];
    const totalPauseMs = segments.reduce((acc, seg) => acc + seg.pauseAfterMs, 0);
    return {
      words,
      chars,
      segments,
      totalPauseMs,
      isOverLimit: chars > TTS_MAX_LONG_CHARS,
    };
  }, [text, segmentation]);

  const reasonLabel = (reason: 'sentence' | 'paragraph' | 'split' | 'end') => {
    if (reason === 'paragraph') return 'párrafo';
    if (reason === 'sentence') return 'frase';
    if (reason === 'split') return 'división';
    return 'final';
  };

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
    const dateStamp = new Date(take.createdAt).toISOString().slice(0, 10);
    const baseName = `frances_${take.engineId}_${take.voiceId}_${dateStamp}`;
    if (format === 'srt') {
      downloadTextFile(generateSrt(chunks), `${baseName}.srt`, 'application/x-subrip;charset=utf-8');
    } else {
      downloadTextFile(generateVtt(chunks), `${baseName}.vtt`, 'text/vtt;charset=utf-8');
    }
  };

  return (
    <section
      aria-label="Estudio de texto a voz en francés"
      className="min-w-0 flex flex-col rounded-xl border border-[#E5E4DF] bg-white"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Importar archivo de texto local"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E4DF] px-5 py-3.5">
        <h2 className="text-sm font-semibold text-[#18181B]">Texto en francés</h2>

        <div className="flex flex-wrap items-center gap-1.5">
          {TTS_STUDY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isBusy}
              title={preset.description}
              onClick={() => onSelectPreset(preset.text)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-50 ${
                text.trim() === preset.text.trim()
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.06] text-[#1D4ED8]'
                  : 'border-[#E5E4DF] bg-[#FAF9F6] text-[#18181B] hover:bg-[#F0EFEA]'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileUp className="h-3 w-3" aria-hidden="true" />
            <span>Importar TXT</span>
          </button>
          {text.length > 0 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onClearText}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-[#52525B] hover:bg-[#F4F3EE] hover:text-[#18181B] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Vaciar
            </button>
          )}
        </div>
      </div>

      <div className="p-5">
        {maskEditor ? (
          <div className="flex min-h-[188px] flex-col items-center justify-center rounded-lg border border-dashed border-[#D4D4CE] bg-[#FAF9F6] px-6 py-8 text-center">
            <p className="text-sm font-medium text-[#18181B]">
              Texto oculto durante el modo dictado
            </p>
            <p className="mt-1 max-w-[48ch] text-xs leading-relaxed text-[#52525B]">
              Así puedes practicar la escucha activa en francés sin ver las palabras de referencia.
            </p>
            <button
              type="button"
              onClick={() => setHideEditorInDictation(false)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mostrar texto del editor</span>
            </button>
          </div>
        ) : (
          <textarea
            aria-label="Texto en francés para convertir a voz"
            lang="fr"
            value={text}
            onChange={(e) => onChangeText(e.target.value)}
            rows={7}
            spellCheck={false}
            placeholder="Escribe, pega o importa un archivo .txt/.md en francés europeo para escucharlo localmente…"
            className="w-full resize-y rounded-lg border border-[#D4D4CE] bg-[#FAF9F6]/60 p-3.5 text-[15px] leading-[1.7] text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
        )}

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525B]">
          <span>
            Texto largo segmentado de forma determinista sin alterar palabras ni puntuación.
          </span>
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span>{stats.words} palabras</span>
            <span aria-hidden="true">·</span>
            <span>{stats.segments.length} fragmentos</span>
            {stats.totalPauseMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>+{(stats.totalPauseMs / 1000).toFixed(2)} s pausas</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={stats.isOverLimit ? 'font-semibold text-[#DC2626]' : ''}>
              {stats.chars} / {TTS_MAX_LONG_CHARS} car.
            </span>
          </div>
        </div>

        {stats.segments.length > 1 && (
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-medium text-[#52525B] hover:text-[#18181B]">
              Ver segmentación determinista ({stats.segments.length} fragmentos)
            </summary>
            <ol className="mt-2 max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] p-3">
              {stats.segments.map((seg) => (
                <li
                  key={seg.index}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#F0EFEA] pb-1.5 last:border-b-0 last:pb-0"
                >
                  <span className="min-w-0 flex-1 text-[#18181B]">
                    <span className="font-mono text-[#71717A]">{seg.index + 1}.</span> {seg.text}
                  </span>
                  <span className="font-mono tabular-nums text-[#52525B] shrink-0">
                    {seg.text.length} car.
                    {seg.pauseAfterMs > 0
                      ? ` · +${seg.pauseAfterMs} ms (${reasonLabel(seg.pauseReason)})`
                      : ' · fin'}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        )}

        {errorState && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]"
          >
            <p className="font-semibold">{errorState.title}</p>
            <p className="mt-1 leading-relaxed">{errorState.message}</p>
            <p className="mt-1.5 font-medium text-[#7F1D1D]">
              Acción sugerida: {errorState.suggestedAction}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {(errorState.code === 'CACHE_CORRUPTED' || errorState.code === 'DOWNLOAD_FAILED') && (
                <button
                  type="button"
                  onClick={onRecoverClearCurrentEngineCache}
                  className="rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                >
                  Limpiar caché de este motor
                </button>
              )}

              {errorState.code === 'WEBGPU_UNAVAILABLE' && (
                <button
                  type="button"
                  onClick={() => onRecoverSwitchProfile('kokoro-wasm-q8')}
                  className="rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                >
                  Cambiar a Kokoro WASM (q8)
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
                      className="rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                    >
                      Liberar memoria ahora
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRecoverSwitchProfile('piper-wasm-siwis')}
                    className="rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                  >
                    Probar con Piper WASM
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-[#E5E4DF] p-5">
        {!currentTake ? (
          <div className="flex min-h-[170px] flex-col items-center justify-center rounded-lg border border-dashed border-[#E5E4DF] bg-[#FAF9F6]/60 px-6 py-8 text-center">
            <p className="font-[var(--font-display)] text-base font-medium text-[#18181B]">
              El reproductor y la lectura sincronizada aparecerán aquí
            </p>
            <p className="mt-1.5 max-w-[54ch] text-xs leading-relaxed text-[#52525B]">
              Selecciona una frase de estudio o pega un texto largo en francés y pulsa{' '}
              <strong className="font-medium text-[#18181B]">Generar voz en francés</strong>. Podrás
              escuchar por fragmentos en bucle y exportar WAV, MP3, SRT o VTT.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#18181B]">Audio generado</h3>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-[#52525B]">
                  {currentTake.profileLabel}
                  <span aria-hidden="true"> · </span>
                  {currentTake.voiceId}
                  <span aria-hidden="true"> · </span>
                  {(currentTake.sampleRate / 1000).toFixed(2).replace(/\.00$/, '')} kHz
                  <span aria-hidden="true"> · </span>
                  {currentTake.speed.toFixed(2)}x
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDownloadTakeWav(currentTake)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3.5 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Descargar WAV</span>
                </button>
                <button
                  type="button"
                  disabled={!currentTake.segments?.length}
                  onClick={() => handleDownloadSubtitles(currentTake, 'srt')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>SRT</span>
                </button>
                <button
                  type="button"
                  disabled={!currentTake.segments?.length}
                  onClick={() => handleDownloadSubtitles(currentTake, 'vtt')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>VTT</span>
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

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525B]">
              <div className="flex flex-wrap items-center gap-2">
                <span>Ritmo de escucha:</span>
                <div className="inline-flex items-center gap-1 rounded-lg bg-[#F4F3EE] p-1">
                  {PLAYBACK_RATES.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setPlaybackRate(rate)}
                      className={`rounded-md px-2 py-0.5 font-mono text-xs tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                        playbackRate === rate
                          ? 'bg-white font-medium text-[#18181B] shadow-xs'
                          : 'text-[#52525B] hover:text-[#18181B]'
                      }`}
                    >
                      {rate.toFixed(2).replace(/\.00$/, '')}x
                    </button>
                  ))}
                </div>
              </div>

              {loopSegmentIndex !== null && (
                <button
                  type="button"
                  onClick={() => setLoopSegmentIndex(null)}
                  className="font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
                >
                  Detener bucle (fragmento {loopSegmentIndex + 1})
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#F0EFEA] pt-3 font-mono text-xs tabular-nums text-[#52525B]">
              <span>Duración: {currentTake.durationSeconds.toFixed(2)} s</span>
              <span aria-hidden="true">·</span>
              <span>
                {currentTake.segmentCount}{' '}
                {currentTake.segmentCount === 1 ? 'fragmento' : 'fragmentos'}
              </span>
              {currentTake.totalPauseMs > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Pausas: {(currentTake.totalPauseMs / 1000).toFixed(2)} s</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Generación: {(currentTake.generationTimeMs / 1000).toFixed(2)} s</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#1D4ED8]">
                Factor: {currentTake.realTimeFactor.toFixed(2)}x
              </span>
              <span aria-hidden="true">·</span>
              <span>WAV: {formatBytes(currentTake.wavSizeBytes)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {currentTake.downloadedBytes > 0
                  ? `Descarga: ${formatBytes(currentTake.downloadedBytes)}`
                  : currentTake.fromCacheLikely
                    ? 'Desde caché local'
                    : 'Modelo en memoria'}
              </span>
            </div>

            <div className="border-t border-[#F0EFEA] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#18181B]">
                    {studyMode === 'reading'
                      ? 'Lectura sincronizada por fragmentos'
                      : 'Práctica de dictado en francés'}
                  </h4>
                  <span className="text-xs text-[#52525B]">
                    {studyMode === 'reading'
                      ? 'Pulsa un tiempo para saltar o activa el bucle para repetir una frase.'
                      : 'Evaluación ortográfica y de acentos 100 % local sin modelos generativos.'}
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Modo de estudio"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#F4F3EE] p-1"
                >
                  <button
                    type="button"
                    onClick={() => setStudyMode('reading')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      studyMode === 'reading'
                        ? 'bg-white text-[#18181B] shadow-xs'
                        : 'text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    Lectura visible
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudyMode('dictation')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      studyMode === 'dictation'
                        ? 'bg-white text-[#18181B] shadow-xs'
                        : 'text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    Modo dictado
                  </button>
                </div>
              </div>

              {studyMode === 'reading' && currentTake.segments && currentTake.segments.length > 0 && (
                <div className="mt-2.5 max-h-64 divide-y divide-[#F0EFEA] overflow-y-auto rounded-lg border border-[#E5E4DF]">
                  {currentTake.segments.map((seg) => {
                    const isActive = activeSegmentIndex === seg.index;
                    const isLooped = loopSegmentIndex === seg.index;
                    return (
                      <div
                        key={seg.index}
                        className={`flex flex-wrap items-start justify-between gap-3 px-3.5 py-2.5 transition-colors ${
                          isActive ? 'bg-[#1D4ED8]/[0.05]' : 'bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSeekSegment(seg.index, seg.startSec)}
                          title="Reproducir desde este fragmento"
                          className="shrink-0 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2 py-1 font-mono text-xs tabular-nums text-[#1D4ED8] transition-colors hover:border-[#1D4ED8] hover:bg-[#1D4ED8]/[0.06] whitespace-nowrap"
                        >
                          {formatTimestampShort(seg.startSec)} – {formatTimestampShort(seg.endSec)}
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
                          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isLooped
                              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                              : 'border-[#E5E4DF] bg-[#FAF9F6] text-[#52525B] hover:text-[#18181B]'
                          }`}
                        >
                          <Repeat className="h-3 w-3" aria-hidden="true" />
                          <span>{isLooped ? 'En bucle' : 'Repetir'}</span>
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
            </div>

            <div className="border-t border-[#F0EFEA] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold text-[#18181B]">
                    Exportación MP3 bajo demanda (FFmpeg.wasm)
                  </h4>
                  <p className="mt-0.5 text-xs text-[#52525B]">
                    {ffmpegLoaded
                      ? 'FFmpeg.wasm cargado en segundo plano (libmp3lame).'
                      : 'FFmpeg.wasm no se carga hasta que pulses exportar.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Tasa de bits MP3"
                    value={mp3Bitrate}
                    disabled={isExportingMp3 || isBusy}
                    onChange={(e) => onChangeMp3Bitrate(Number(e.target.value) as TTSMp3Bitrate)}
                    className="rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-2.5 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
                  >
                    <option value={128}>128 kbps</option>
                    <option value={192}>192 kbps</option>
                  </select>

                  {!isExportingMp3 ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onExportMp3(currentTake)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {currentTake.mp3Report ? 'Reexportar MP3' : 'Exportar MP3'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onCancelMp3}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
                    >
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cancelar MP3</span>
                    </button>
                  )}

                  {currentTake.mp3Blob && (
                    <button
                      type="button"
                      onClick={() => onDownloadTakeMp3(currentTake)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Descargar MP3</span>
                    </button>
                  )}

                  {ffmpegLoaded && !isExportingMp3 && (
                    <button
                      type="button"
                      onClick={onDisposeFfmpeg}
                      className="text-xs font-medium text-[#52525B] hover:text-[#18181B] hover:underline whitespace-nowrap shrink-0"
                    >
                      Liberar FFmpeg
                    </button>
                  )}
                </div>
              </div>

              {mp3Progress && (
                <div className="mt-3 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] p-3">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-2 font-medium text-[#18181B]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" aria-hidden="true" />
                      <span>{mp3Progress.message}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#18181B]">
                      {mp3Progress.progress}%
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E4DF]">
                    <div
                      className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
                      style={{ width: `${Math.max(4, mp3Progress.progress)}%` }}
                    />
                  </div>
                </div>
              )}

              {mp3Error && (
                <p role="alert" className="mt-2 text-xs text-[#991B1B]">
                  {mp3Error}
                </p>
              )}

              {currentTake.mp3Report && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-[#52525B]">
                  <span>
                    WAV {formatBytes(currentTake.mp3Report.wavSizeBytes)} → MP3{' '}
                    {formatBytes(currentTake.mp3Report.mp3SizeBytes)} (
                    −{currentTake.mp3Report.savingsPercent}%)
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{currentTake.mp3Report.bitrateKbps} kbps</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Carga FFmpeg:{' '}
                    {currentTake.mp3Report.fromLoadedInstance
                      ? '0.00 s (en memoria)'
                      : `${(currentTake.mp3Report.loadTimeMs / 1000).toFixed(2)} s`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Codificación: {(currentTake.mp3Report.encodeTimeMs / 1000).toFixed(2)} s
                  </span>
                </div>
              )}
            </div>

            {currentTake.phonemes && (
              <details className="border-t border-[#F0EFEA] pt-3 text-xs">
                <summary className="cursor-pointer font-medium text-[#52525B] hover:text-[#18181B]">
                  Ver transcripción fonética IPA (referencia de estudio)
                </summary>
                <p className="mt-2 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] p-3 font-mono text-xs leading-relaxed text-[#18181B]">
                  {currentTake.phonemes}
                </p>
              </details>
            )}

            {currentTake.warnings.length > 0 && (
              <p className="text-xs text-[#92400E]">
                Aviso: {currentTake.warnings.join(' · ')}
              </p>
            )}
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div className="border-t border-[#E5E4DF] px-5 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-[#18181B]">
                Biblioteca local guardada ({history.length})
              </h3>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#71717A]">
                IndexedDB ({formatBytes(libraryBytes)}) · Disponible al recargar o sin conexión
              </p>
            </div>
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs font-medium text-[#52525B] hover:text-[#18181B] hover:underline whitespace-nowrap shrink-0"
            >
              Limpiar historial
            </button>
          </div>

          <ul className="mt-3 divide-y divide-[#F0EFEA]">
            {history.map((item) => {
              const isSelected = currentTake?.id === item.id;
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm ${
                        isSelected ? 'font-medium text-[#1D4ED8]' : 'text-[#18181B]'
                      }`}
                    >
                      {item.text}
                    </p>
                    <p className="mt-0.5 font-mono text-xs tabular-nums text-[#52525B]">
                      {item.profileLabel}
                      <span aria-hidden="true"> · </span>
                      {item.durationSeconds.toFixed(2)} s
                      <span aria-hidden="true"> · </span>
                      {item.segmentCount} frag.
                      <span aria-hidden="true"> · </span>
                      {formatBytes(item.wavSizeBytes)}
                      {item.mp3Report && (
                        <>
                          <span aria-hidden="true"> · </span>
                          MP3 {formatBytes(item.mp3Report.mp3SizeBytes)}
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectTake(item)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>{isSelected ? 'Activo' : 'Cargar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadTakeWav(item)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span>WAV</span>
                    </button>
                    {item.mp3Blob && (
                      <button
                        type="button"
                        onClick={() => onDownloadTakeMp3(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>MP3</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Eliminar toma del historial"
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
