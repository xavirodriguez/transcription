import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Repeat, RotateCcw } from 'lucide-react';
import type { TTSTimedSegment } from '../types/tts';
import { evaluateFrenchDictation, type DictationEvaluationResult } from '../utils/frenchDictation';
import { formatTimestampShort } from '../utils/formatters';
import { M3Button, M3Surface } from './ui/m3';

interface DictationExerciseProps {
  takeId: string;
  referenceText: string;
  segments: TTSTimedSegment[];
  activeSegmentIndex: number | null;
  loopSegmentIndex: number | null;
  hideEditorText: boolean;
  onToggleHideEditorText: (hidden: boolean) => void;
  onSeekSegment: (index: number, startSec: number) => void;
  onToggleLoopSegment: (index: number, startSec: number) => void;
}

export function DictationExercise({
  takeId,
  referenceText,
  segments,
  activeSegmentIndex,
  loopSegmentIndex,
  hideEditorText,
  onToggleHideEditorText,
  onSeekSegment,
  onToggleLoopSegment,
}: DictationExerciseProps) {
  const [attempt, setAttempt] = useState<string>('');
  const [checkedAttempt, setCheckedAttempt] = useState<string | null>(null);
  const [showSolution, setShowSolution] = useState<boolean>(false);

  useEffect(() => {
    setAttempt('');
    setCheckedAttempt(null);
    setShowSolution(false);
  }, [takeId]);

  const evaluation: DictationEvaluationResult | null = useMemo(() => {
    if (checkedAttempt === null) return null;
    return evaluateFrenchDictation(referenceText, checkedAttempt);
  }, [checkedAttempt, referenceText]);

  return (
    <div className="mt-2 space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-md-on-surface-variant">
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={hideEditorText}
            onChange={(e) => onToggleHideEditorText(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-md-outline accent-md-primary"
          />
          <span>Ocultar editor</span>
        </label>

        <M3Button
          variant="text"
          size="sm"
          onClick={() => setShowSolution((prev) => !prev)}
          className="text-md-primary"
        >
          {showSolution ? (
            <>
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ocultar solución</span>
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ver solución</span>
            </>
          )}
        </M3Button>
      </div>

      {segments.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {segments.map((seg) => {
            const isActive = activeSegmentIndex === seg.index;
            const isLooped = loopSegmentIndex === seg.index;
            return (
              <div
                key={seg.index}
                className={`inline-flex items-center overflow-hidden rounded-full border text-xs ${
                  isActive
                    ? 'border-md-primary/40 bg-md-primary-container'
                    : 'border-md-outline-variant bg-md-surface-container-low'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSeekSegment(seg.index, seg.startSec)}
                  className="px-2.5 py-1 font-mono text-[11px] tabular-nums text-md-on-surface hover:bg-md-surface-container"
                >
                  {formatTimestampShort(seg.startSec)}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLoopSegment(seg.index, seg.startSec)}
                  aria-label={`Repetir fragmento ${seg.index + 1}`}
                  aria-pressed={isLooped}
                  className={`border-l px-2 py-1 transition-colors ${
                    isLooped
                      ? 'border-md-primary bg-md-primary text-md-on-primary'
                      : 'border-md-outline-variant text-md-on-surface-variant hover:bg-md-surface-container hover:text-md-on-surface'
                  }`}
                >
                  <Repeat className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <textarea
        aria-label="Respuesta de dictado en francés"
        lang="fr"
        rows={4}
        spellCheck={false}
        value={attempt}
        onChange={(e) => setAttempt(e.target.value)}
        placeholder="Écrivez ici ce que vous entendez en français…"
        className="w-full resize-y rounded-[var(--radius-md-md)] border border-md-outline-variant bg-md-surface-container-low/60 p-3 text-sm leading-relaxed text-md-on-surface placeholder:text-md-on-surface-variant/55 focus:border-md-primary focus:bg-md-surface-container-lowest focus:outline-none"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <M3Button
            variant="filled"
            size="sm"
            disabled={!attempt.trim()}
            onClick={() => setCheckedAttempt(attempt)}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Comprobar</span>
          </M3Button>

          {(attempt.length > 0 || checkedAttempt !== null) && (
            <M3Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setAttempt('');
                setCheckedAttempt(null);
              }}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Limpiar</span>
            </M3Button>
          )}
        </div>

        {evaluation && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-md-on-surface-variant">
            <span className="font-semibold text-md-primary">{evaluation.accuracyPercent}%</span>
            <span aria-hidden="true">·</span>
            <span>
              {evaluation.exactMatches}/{evaluation.totalReferenceWords}
            </span>
            {evaluation.accentMismatches > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-md-tertiary">{evaluation.accentMismatches} tildes</span>
              </>
            )}
            {evaluation.missingOrWrong > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-md-error">{evaluation.missingOrWrong} errores</span>
              </>
            )}
          </div>
        )}
      </div>

      {evaluation && evaluation.items.length > 0 && (
        <M3Surface tone="low" className="p-3.5 text-sm leading-loose">
          <div lang="fr" className="flex flex-wrap gap-x-1.5 gap-y-1">
            {evaluation.items.map((item, idx) => {
              if (item.status === 'correct') {
                return (
                  <span key={idx} className="text-md-on-surface">
                    {item.expected}
                  </span>
                );
              }
              if (item.status === 'accent_mismatch') {
                return (
                  <span
                    key={idx}
                    className="rounded-[var(--radius-md-xs)] bg-md-tertiary-container px-1 text-md-on-tertiary-container"
                  >
                    <span className="line-through opacity-70">{item.actual}</span>{' '}
                    <span className="font-medium">{item.expected}</span>
                  </span>
                );
              }
              if (item.status === 'wrong') {
                return (
                  <span
                    key={idx}
                    className="rounded-[var(--radius-md-xs)] bg-md-error-container px-1 text-md-on-error-container"
                  >
                    <span className="line-through opacity-70">{item.actual}</span>{' '}
                    <span className="font-medium">{item.expected}</span>
                  </span>
                );
              }
              if (item.status === 'missing') {
                return (
                  <span
                    key={idx}
                    className="rounded-[var(--radius-md-xs)] border border-dashed border-md-error/50 bg-md-error-container px-1 font-medium text-md-on-error-container"
                  >
                    {item.expected}
                  </span>
                );
              }
              return (
                <span
                  key={idx}
                  className="rounded-[var(--radius-md-xs)] bg-md-surface-container-high px-1 text-md-on-surface-variant line-through"
                >
                  {item.actual}
                </span>
              );
            })}
          </div>
        </M3Surface>
      )}

      {showSolution && (
        <M3Surface tone="lowest" className="p-3.5">
          <p lang="fr" className="whitespace-pre-wrap text-sm leading-relaxed text-md-on-surface">
            {referenceText}
          </p>
        </M3Surface>
      )}
    </div>
  );
}
