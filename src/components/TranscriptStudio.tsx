import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileText, Volume2 } from 'lucide-react';
import type { TranscriptChunk, TranscriptResult } from '../types/transcription';
import {
  downloadTextFile,
  formatTimestampShort,
  generateSrt,
  generateVtt,
  stripExtension,
} from '../utils/formatters';
import { M3Banner, M3Button, M3SegmentedButtons } from './ui/m3';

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
      className="flex h-full min-h-[480px] flex-col rounded-[var(--radius-md-lg)] border border-md-outline-variant/80 bg-md-surface-container-lowest"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-md-outline-variant/60 px-4 py-3 sm:px-5">
        <M3SegmentedButtons
          ariaLabel="Vista de transcripción"
          value={activeView}
          onChange={setViewMode}
          options={[
            { value: 'continuous', label: 'Continuo' },
            { value: 'segments', label: 'Segmentos', disabled: !hasChunks },
          ]}
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleCopy}
            disabled={!editableText.trim()}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-md-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </M3Button>

          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleDownloadTxt}
            disabled={!editableText.trim()}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>TXT</span>
          </M3Button>

          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleDownloadSrt}
            disabled={!hasChunks}
          >
            <span>SRT</span>
          </M3Button>

          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleDownloadVtt}
            disabled={!hasChunks}
          >
            <span>VTT</span>
          </M3Button>

          {onPracticeInTts && (
            <M3Button
              variant="tonal"
              size="sm"
              onClick={() => onPracticeInTts(editableText)}
              disabled={!editableText.trim()}
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Voz</span>
            </M3Button>
          )}
        </div>
      </div>

      {!result && !editableText ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 py-16 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-md-surface-container text-md-on-surface-variant">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm text-md-on-surface-variant">La transcripción aparecerá aquí.</p>
        </div>
      ) : activeView === 'continuous' ? (
        <div className="flex flex-1 flex-col p-4 sm:p-5">
          {result && !editableText.trim() && (
            <M3Banner tone="warning" className="mb-3 py-2">
              Sin voz detectada.
            </M3Banner>
          )}
          <textarea
            aria-label="Texto transcrito"
            value={editableText}
            onChange={(e) => onChangeText(e.target.value)}
            spellCheck={false}
            placeholder="La transcripción aparecerá aquí…"
            className="min-h-[380px] w-full flex-1 resize-y rounded-[var(--radius-md-sm)] bg-transparent p-1 text-[15px] leading-[1.75] text-md-on-surface placeholder:text-md-on-surface-variant/55 focus:outline-none"
          />
        </div>
      ) : (
        <div className="max-h-[560px] flex-1 overflow-y-auto divide-y divide-md-outline-variant/50 px-4 sm:px-5">
          {editableChunks.map((chunk) => (
            <div
              key={chunk.id}
              className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:gap-4"
            >
              <button
                type="button"
                onClick={() => onSeekTo(chunk.start)}
                className="shrink-0 self-start rounded-full bg-md-secondary-container px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-md-on-secondary-container transition-colors hover:bg-md-primary-container hover:text-md-on-primary-container whitespace-nowrap"
              >
                {formatTimestampShort(chunk.start)} – {formatTimestampShort(chunk.end)}
              </button>
              <textarea
                aria-label={`Segmento de ${formatTimestampShort(chunk.start)}`}
                value={chunk.text}
                rows={Math.max(1, Math.ceil(chunk.text.length / 68))}
                onChange={(e) => onChangeChunkText(chunk.id, e.target.value)}
                spellCheck={false}
                className="w-full resize-none rounded-[var(--radius-md-sm)] bg-transparent px-1.5 py-0.5 text-[15px] leading-[1.65] text-md-on-surface focus:bg-md-surface-container-low focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}

      {(editableText.trim() || hasChunks) && (
        <div className="flex items-center gap-2 border-t border-md-outline-variant/50 px-4 py-2.5 font-mono text-[11px] tabular-nums text-md-on-surface-variant sm:px-5">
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
