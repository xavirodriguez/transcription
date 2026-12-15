import { useMemo, useState } from 'react';
import { Check, Copy, Download, Volume2 } from 'lucide-react';
import type { TranscriptChunk, TranscriptResult } from '../types/transcription';
import {
  formatTimestampShort,
  generateSrt,
  generateVtt,
  stripExtension,
  downloadTextFile,
} from '../utils/formatters';

interface TranscriptStudioProps {
  result: TranscriptResult | null;
  editableText: string;
  editableChunks: TranscriptChunk[];
  sourceFileName: string | null;
  onChangeText: (nextText: string) => void;
  onChangeChunkText: (chunkId: string, nextText: string) => void;
  onSeekTo: (seconds: number) => void;
  onPracticeInTts?: (text: string) => void;
}

type ViewMode = 'continuous' | 'segments';

export function TranscriptStudio({
  result,
  editableText,
  editableChunks,
  sourceFileName,
  onChangeText,
  onChangeChunkText,
  onSeekTo,
  onPracticeInTts,
}: TranscriptStudioProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('continuous');
  const [copied, setCopied] = useState(false);

  const hasChunks = editableChunks.length > 0;
  const activeView: ViewMode = viewMode === 'segments' && hasChunks ? 'segments' : 'continuous';

  const stats = useMemo(() => {
    const trimmed = editableText.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = editableText.length;
    return { words, chars };
  }, [editableText]);

  const baseName = sourceFileName ? stripExtension(sourceFileName) : 'transcripcion';

  const handleCopy = async () => {
    if (!editableText.trim()) return;
    try {
      await navigator.clipboard.writeText(editableText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback en caso de restricción de portapapeles
      const textarea = document.createElement('textarea');
      textarea.value = editableText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadTxt = () => {
    if (!editableText.trim()) return;
    downloadTextFile(editableText, `${baseName}.txt`, 'text/plain;charset=utf-8');
  };

  const handleDownloadSrt = () => {
    if (!hasChunks) return;
    downloadTextFile(generateSrt(editableChunks), `${baseName}.srt`, 'application/x-subrip;charset=utf-8');
  };

  const handleDownloadVtt = () => {
    if (!hasChunks) return;
    downloadTextFile(generateVtt(editableChunks), `${baseName}.vtt`, 'text/vtt;charset=utf-8');
  };

  return (
    <section
      aria-label="Editor de transcripción"
      className="flex h-full flex-col rounded-xl border border-[#E5E4DF] bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E4DF] px-5 py-3.5">
        <div className="flex items-center gap-4">
          <h2 className="text-sm font-semibold text-[#18181B]">Transcripción</h2>

          <div className="flex items-center gap-1 rounded-lg bg-[#F4F3EE] p-1">
            <button
              type="button"
              onClick={() => setViewMode('continuous')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'continuous'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Texto continuo
            </button>
            <button
              type="button"
              onClick={() => setViewMode('segments')}
              disabled={!hasChunks}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-45 ${
                activeView === 'segments'
                  ? 'bg-white text-[#18181B] shadow-xs'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Segmentos con tiempo
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            disabled={!editableText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadTxt}
            disabled={!editableText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>TXT</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSrt}
            disabled={!hasChunks}
            title={
              hasChunks
                ? 'Descargar subtítulos en formato SubRip (.srt)'
                : 'Activa marcas de tiempo para exportar SRT'
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>SRT</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadVtt}
            disabled={!hasChunks}
            title={
              hasChunks
                ? 'Descargar subtítulos en formato WebVTT (.vtt)'
                : 'Activa marcas de tiempo para exportar VTT'
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>VTT</span>
          </button>

          {onPracticeInTts && (
            <button
              type="button"
              onClick={() => onPracticeInTts(editableText)}
              disabled={!editableText.trim()}
              title={
                editableText.trim()
                  ? 'Enviar el texto transcrito al estudio local de texto a voz'
                  : 'Transcribe o escribe texto antes de enviarlo a texto a voz'
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8]/30 bg-[#1D4ED8]/[0.06] px-3 py-1.5 text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#1D4ED8]/[0.12] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Practicar en voz</span>
            </button>
          )}
        </div>
      </div>

      {!result && !editableText ? (
        <div className="flex min-h-[420px] flex-1 flex-col items-center justify-center px-8 py-16 text-center">
          <p className="font-[var(--font-display)] text-lg font-medium text-[#18181B]">
            El manuscrito aparecerá aquí
          </p>
          <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-[#52525B]">
            Carga un archivo MP3 o MP4, elige el modelo Whisper ONNX y pulsa{' '}
            <strong className="font-medium text-[#18181B]">Transcribir localmente</strong>. El
            resultado conservará el contenido literal sin correcciones ni reformulaciones.
          </p>
        </div>
      ) : activeView === 'continuous' ? (
        <div className="flex flex-1 flex-col p-5">
          {result && !editableText.trim() && (
            <div className="mb-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs leading-relaxed text-[#92400E]">
              <p className="font-medium">
                Whisper completó la inferencia (
                {result.backendUsed === 'webgpu' ? 'WebGPU' : 'WebAssembly'},{' '}
                {(result.processingTimeMs / 1000).toFixed(1)} s) sin detectar habla reconocible.
              </p>
              {result.pcmStats && (
                <p className="mt-1 font-mono text-[11px] tabular-nums">
                  Señal PCM extraída: {result.pcmStats.durationSeconds.toFixed(1)} s · pico{' '}
                  {result.pcmStats.peakAmplitude.toFixed(3)} · RMS {result.pcmStats.rms.toFixed(4)}.
                </p>
              )}
              <p className="mt-1">
                Si el archivo contiene voz audible, prueba fijar el idioma manualmente o usar el
                modelo Whisper Small.
              </p>
            </div>
          )}
          <textarea
            aria-label="Texto transcrito editable"
            value={editableText}
            onChange={(e) => onChangeText(e.target.value)}
            spellCheck={false}
            placeholder="La transcripción aparecerá aquí…"
            className="min-h-[420px] w-full flex-1 resize-y rounded-lg border border-transparent bg-transparent p-1 text-[15px] leading-[1.7] text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#E5E4DF] focus:bg-[#FAF9F6]/50 focus:outline-none"
          />
        </div>
      ) : (
        <div className="max-h-[540px] flex-1 overflow-y-auto divide-y divide-[#F0EFEA] px-5">
          {editableChunks.map((chunk) => (
            <div key={chunk.id} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:gap-5">
              <button
                type="button"
                onClick={() => onSeekTo(chunk.start)}
                title="Reproducir desde este instante"
                className="shrink-0 self-start rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 font-mono text-xs tabular-nums text-[#1D4ED8] transition-colors hover:border-[#1D4ED8] hover:bg-[#1D4ED8]/[0.05] whitespace-nowrap"
              >
                {formatTimestampShort(chunk.start)} – {formatTimestampShort(chunk.end)}
              </button>
              <textarea
                aria-label={`Segmento de ${formatTimestampShort(chunk.start)}`}
                value={chunk.text}
                rows={Math.max(1, Math.ceil(chunk.text.length / 68))}
                onChange={(e) => onChangeChunkText(chunk.id, e.target.value)}
                spellCheck={false}
                className="w-full resize-none rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[15px] leading-[1.6] text-[#18181B] focus:border-[#E5E4DF] focus:bg-[#FAF9F6]/60 focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E4DF] px-5 py-3 text-xs text-[#52525B]">
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          <span>{stats.words} palabras</span>
          <span aria-hidden="true">·</span>
          <span>{stats.chars} caracteres</span>
          {hasChunks && (
            <>
              <span aria-hidden="true">·</span>
              <span>{editableChunks.length} segmentos</span>
            </>
          )}
        </div>

        {result && (
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span>{result.backendUsed === 'webgpu' ? 'WebGPU' : 'WebAssembly'}</span>
            <span aria-hidden="true">·</span>
            <span>{result.modelId.replace('onnx-community/', '')}</span>
            <span aria-hidden="true">·</span>
            <span>{(result.processingTimeMs / 1000).toFixed(1)} s</span>
          </div>
        )}
      </div>
    </section>
  );
}
