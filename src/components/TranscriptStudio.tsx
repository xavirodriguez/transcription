import { useMemo, useState } from 'react';
import { Check, Copy, FileText, Volume2 } from 'lucide-react';
import type { TranscriptChunk, TranscriptResult } from '../types/transcription';
import {
  downloadTextFile,
  formatTimestampShort,
  generateSrt,
  generateVtt,
  stripExtension,
} from '../utils/formatters';
import { M3Banner, M3Button, M3EmptyState, M3SegmentedButtons } from './ui/m3';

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
  const hasText = editableText.trim().length > 0;

  const handleCopy = async () => {
    if (!hasText) return;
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
    if (!hasText) return;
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
      className="flex h-full min-h-[520px] min-w-0 flex-col overflow-hidden rounded-[var(--radius-md-lg)] border border-md-outline-variant bg-md-surface-container-lowest"
    >
      <header className="border-b border-md-outline-variant px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 className="md-typescale-title-medium shrink-0 text-md-on-surface">Transcripción</h2>
            {sourceFileName && (
              <span
                className="min-w-0 truncate rounded-[var(--radius-md-sm)] bg-md-surface-container px-2 py-0.5 font-mono text-[11px] text-md-on-surface-variant"
                title={sourceFileName}
              >
                {sourceFileName}
              </span>
            )}
          </div>

          <M3SegmentedButtons
            ariaLabel="Vista de transcripción"
            value={activeView}
            onChange={setViewMode}
            options={[
              { value: 'continuous', label: 'Continuo' },
              { value: 'segments', label: 'Segmentos', disabled: !hasChunks },
            ]}
          />
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <M3Button variant="outlined" size="sm" onClick={handleCopy} disabled={!hasText}>
            {copied ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </M3Button>

          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleDownloadTxt}
            disabled={!hasText}
            aria-label="Descargar transcripción en TXT"
            title="Descargar TXT"
          >
            TXT
          </M3Button>

          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleDownloadSrt}
            disabled={!hasChunks}
            aria-label="Descargar subtítulos en SRT"
            title="Descargar SRT"
          >
            SRT
          </M3Button>

          <M3Button
            variant="outlined"
            size="sm"
            onClick={handleDownloadVtt}
            disabled={!hasChunks}
            aria-label="Descargar subtítulos en VTT"
            title="Descargar VTT"
          >
            VTT
          </M3Button>

          {onPracticeInTts && (
            <M3Button
              variant="tonal"
              size="sm"
              onClick={() => onPracticeInTts(editableText)}
              disabled={!hasText}
              title="Llevar el texto al estudio de voz"
              className="ml-auto"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Practicar</span>
            </M3Button>
          )}
        </div>
      </header>

      {!result && !editableText ? (
        <M3EmptyState
          icon={FileText}
          title="Aún no hay transcripción"
          description="Carga un MP3 o MP4, ajusta el modelo y pulsa Transcribir. El texto aparecerá aquí listo para editar y exportar."
        />
      ) : activeView === 'continuous' ? (
        <div className="flex flex-1 flex-col p-4 sm:p-5">
          {result && !hasText && (
            <M3Banner tone="warning" className="mb-3">
              No se detectó voz en el audio. Prueba con otro idioma o modelo.
            </M3Banner>
          )}
          <textarea
            aria-label="Texto transcrito"
            value={editableText}
            onChange={(e) => onChangeText(e.target.value)}
            spellCheck={false}
            placeholder="La transcripción aparecerá aquí…"
            className="md-typescale-body-large min-h-[380px] w-full flex-1 resize-y rounded-[var(--radius-md-sm)] bg-transparent text-[15.5px] leading-[1.8] text-md-on-surface placeholder:text-md-on-surface-variant/60 focus:outline-none sm:text-base"
          />
        </div>
      ) : (
        <div className="max-h-[600px] flex-1 divide-y divide-md-outline-variant overflow-y-auto px-3 sm:px-4">
          {editableChunks.map((chunk) => (
            <div
              key={chunk.id}
              className="flex flex-col gap-2 rounded-[var(--radius-md-sm)] px-1 py-3.5 sm:flex-row sm:items-start sm:gap-4"
            >
              <button
                type="button"
                onClick={() => onSeekTo(chunk.start)}
                title="Reproducir desde este punto"
                className="m3-state shrink-0 self-start rounded-[var(--radius-md-full)] bg-md-secondary-container px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-md-on-secondary-container whitespace-nowrap"
              >
                {formatTimestampShort(chunk.start)} – {formatTimestampShort(chunk.end)}
              </button>
              <textarea
                aria-label={`Segmento de ${formatTimestampShort(chunk.start)}`}
                value={chunk.text}
                rows={Math.max(1, Math.ceil(chunk.text.length / 68))}
                onChange={(e) => onChangeChunkText(chunk.id, e.target.value)}
                spellCheck={false}
                className="w-full resize-none rounded-[var(--radius-md-sm)] bg-transparent px-1.5 py-0.5 text-[15.5px] leading-[1.7] text-md-on-surface focus:bg-md-surface-container-low focus:outline-none sm:text-base"
              />
            </div>
          ))}
        </div>
      )}

      {(hasText || hasChunks) && (
        <footer className="flex items-center gap-2 border-t border-md-outline-variant px-4 py-2.5 font-mono text-[11px] tabular-nums text-md-on-surface-variant sm:px-5">
          <span>{stats.words} palabras</span>
          {hasChunks && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {editableChunks.length} {editableChunks.length === 1 ? 'segmento' : 'segmentos'}
              </span>
            </>
          )}
          <span className="ml-auto hidden sm:inline">Editable antes de exportar</span>
        </footer>
      )}
    </section>
  );
}
