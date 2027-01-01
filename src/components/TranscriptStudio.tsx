import { useMemo, useState } from 'react';
import { Check, Copy, Download, Volume2 } from 'lucide-react';
import type { TranscriptChunk, TranscriptResult } from '../types/transcription';
import {
  downloadTextFile,
  formatTimestampShort,
  generateSrt,
  generateVtt,
  stripExtension,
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
    return { words };
  }, [editableText]);

  const baseName = sourceFileName ? stripExtension(sourceFileName) : 'transcripcion';

  const handleCopy = async () => {
    if (!editableText.trim()) return;
    try {
      await navigator.clipboard.writeText(editableText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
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
      aria-label="Transcripción"
      className="flex h-full min-h-[460px] flex-col rounded-xl border border-[#E5E4DF] bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E4DF] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-1 rounded-lg bg-[#F4F3EE] p-1">
          <button
            type="button"
            onClick={() => setViewMode('continuous')}
            className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'continuous'
                ? 'bg-white text-[#18181B] shadow-xs'
                : 'text-[#52525B] hover:text-[#18181B]'
            }`}
          >
            Continuo
          </button>
          <button
            type="button"
            onClick={() => setViewMode('segments')}
            disabled={!hasChunks}
            className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
              activeView === 'segments'
                ? 'bg-white text-[#18181B] shadow-xs'
                : 'text-[#52525B] hover:text-[#18181B]'
            }`}
          >
            Segmentos
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            disabled={!editableText.trim()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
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
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>TXT</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSrt}
            disabled={!hasChunks}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <span>SRT</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadVtt}
            disabled={!hasChunks}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <span>VTT</span>
          </button>

          {onPracticeInTts && (
            <button
              type="button"
              onClick={() => onPracticeInTts(editableText)}
              disabled={!editableText.trim()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#1D4ED8]/30 bg-[#1D4ED8]/[0.06] px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#1D4ED8]/[0.12] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Voz</span>
            </button>
          )}
        </div>
      </div>

      {!result && !editableText ? (
        <div className="flex flex-1 items-center justify-center px-6 py-16 text-center text-sm text-[#A1A1AA]">
          La transcripción aparecerá aquí.
        </div>
      ) : activeView === 'continuous' ? (
        <div className="flex flex-1 flex-col p-4 sm:p-5">
          {result && !editableText.trim() && (
            <p className="mb-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
              Sin voz detectada.
            </p>
          )}
          <textarea
            aria-label="Texto transcrito"
            value={editableText}
            onChange={(e) => onChangeText(e.target.value)}
            spellCheck={false}
            placeholder="La transcripción aparecerá aquí…"
            className="min-h-[380px] w-full flex-1 resize-y rounded-lg bg-transparent p-1 text-[15px] leading-[1.7] text-[#18181B] placeholder:text-[#A1A1AA] focus:outline-none"
          />
        </div>
      ) : (
        <div className="max-h-[540px] flex-1 overflow-y-auto divide-y divide-[#F0EFEA] px-4 sm:px-5">
          {editableChunks.map((chunk) => (
            <div
              key={chunk.id}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
            >
              <button
                type="button"
                onClick={() => onSeekTo(chunk.start)}
                className="shrink-0 self-start rounded-md border border-[#E5E4DF] bg-[#FAF9F6] px-2 py-1 font-mono text-[11px] tabular-nums text-[#1D4ED8] hover:border-[#1D4ED8] whitespace-nowrap"
              >
                {formatTimestampShort(chunk.start)} – {formatTimestampShort(chunk.end)}
              </button>
              <textarea
                aria-label={`Segmento de ${formatTimestampShort(chunk.start)}`}
                value={chunk.text}
                rows={Math.max(1, Math.ceil(chunk.text.length / 68))}
                onChange={(e) => onChangeChunkText(chunk.id, e.target.value)}
                spellCheck={false}
                className="w-full resize-none rounded-md bg-transparent px-1 py-0.5 text-[15px] leading-[1.6] text-[#18181B] focus:bg-[#FAF9F6]/60 focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}

      {(editableText.trim() || hasChunks) && (
        <div className="flex items-center gap-2 border-t border-[#F0EFEA] px-4 py-2.5 font-mono text-[11px] tabular-nums text-[#71717A] sm:px-5">
          <span>{stats.words} palabras</span>
          {hasChunks && (
            <>
              <span aria-hidden="true">·</span>
              <span>{editableChunks.length} segmentos</span>
            </>
          )}
        </div>
      )}
    </section>
  );
}
