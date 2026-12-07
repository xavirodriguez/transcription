import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Repeat, RotateCcw } from 'lucide-react';
import type { TTSTimedSegment } from '../types/tts';
import { evaluateFrenchDictation, type DictationEvaluationResult } from '../utils/frenchDictation';
import { formatTimestampShort } from '../utils/formatters';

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
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52525B]">
        <span>
          Escucha el audio, repite fragmentos en bucle si lo necesitas y escribe en francés lo que oigas.
        </span>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#3F3F46]">
            <input
              type="checkbox"
              checked={hideEditorText}
              onChange={(e) => onToggleHideEditorText(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#D4D4CE] accent-[#1D4ED8]"
            />
            <span>Ocultar editor superior</span>
          </label>

          <button
            type="button"
            onClick={() => setShowSolution((prev) => !prev)}
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
          >
            {showSolution ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ocultar solución</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Revelar solución</span>
              </>
            )}
          </button>
        </div>
      </div>

      {segments.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {segments.map((seg) => {
            const isActive = activeSegmentIndex === seg.index;
            const isLooped = loopSegmentIndex === seg.index;
            return (
              <div
                key={seg.index}
                className={`inline-flex items-center overflow-hidden rounded-md border text-xs ${
                  isActive
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.06]'
                    : 'border-[#E5E4DF] bg-[#FAF9F6]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSeekSegment(seg.index, seg.startSec)}
                  title={`Escuchar fragmento ${seg.index + 1}`}
                  className="px-2 py-1 font-mono tabular-nums text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap"
                >
                  Frag. {seg.index + 1} ({formatTimestampShort(seg.startSec)})
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLoopSegment(seg.index, seg.startSec)}
                  aria-label={`Repetir en bucle fragmento ${seg.index + 1}`}
                  aria-pressed={isLooped}
                  className={`border-l px-2 py-1 transition-colors ${
                    isLooped
                      ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                      : 'border-[#E5E4DF] text-[#52525B] hover:bg-[#F0EFEA] hover:text-[#18181B]'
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
        className="w-full resize-y rounded-lg border border-[#D4D4CE] bg-[#FAF9F6]/70 p-3 text-sm leading-relaxed text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!attempt.trim()}
            onClick={() => setCheckedAttempt(attempt)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Comprobar dictado</span>
          </button>

          {(attempt.length > 0 || checkedAttempt !== null) && (
            <button
              type="button"
              onClick={() => {
                setAttempt('');
                setCheckedAttempt(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F0EFEA] hover:text-[#18181B] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Limpiar respuesta</span>
            </button>
          )}
        </div>

        {evaluation && (
          <div className="flex flex-wrap items-center gap-2.5 font-mono text-xs tabular-nums text-[#52525B]">
            <span className="font-semibold text-[#1D4ED8]">
              Precisión: {evaluation.accuracyPercent}%
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {evaluation.exactMatches}/{evaluation.totalReferenceWords} exactas
            </span>
            {evaluation.accentMismatches > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#92400E]">
                  {evaluation.accentMismatches} tildes/apóstrofos
                </span>
              </>
            )}
            {evaluation.missingOrWrong > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#991B1B]">{evaluation.missingOrWrong} por corregir</span>
              </>
            )}
          </div>
        )}
      </div>

      {evaluation && evaluation.items.length > 0 && (
        <div
          aria-label="Corrección del dictado"
          className="rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] p-3.5 text-sm leading-loose"
        >
          <p className="mb-2 text-xs font-medium text-[#52525B]">
            Comparación palabra por palabra (azul: exacto · ámbar: tilde/grafía · rojo: faltante o distinto)
          </p>
          <div lang="fr" className="flex flex-wrap gap-x-1.5 gap-y-1">
            {evaluation.items.map((item, idx) => {
              if (item.status === 'correct') {
                return (
                  <span key={idx} className="text-[#18181B]">
                    {item.expected}
                  </span>
                );
              }
              if (item.status === 'accent_mismatch') {
                return (
                  <span
                    key={idx}
                    title={`Escribiste «${item.actual}»`}
                    className="rounded bg-[#FEF3C7] px-1 text-[#92400E]"
                  >
                    <span className="line-through opacity-75">{item.actual}</span>{' '}
                    <span className="font-medium">{item.expected}</span>
                  </span>
                );
              }
              if (item.status === 'wrong') {
                return (
                  <span key={idx} className="rounded bg-[#FEE2E2] px-1 text-[#991B1B]">
                    <span className="line-through opacity-75">{item.actual}</span>{' '}
                    <span className="font-medium">{item.expected}</span>
                  </span>
                );
              }
              if (item.status === 'missing') {
                return (
                  <span
                    key={idx}
                    className="rounded border border-dashed border-[#FCA5A5] bg-[#FEF2F2] px-1 font-medium text-[#991B1B]"
                  >
                    {item.expected}
                  </span>
                );
              }
              return (
                <span
                  key={idx}
                  className="rounded bg-[#F4F3EE] px-1 text-[#71717A] line-through"
                >
                  {item.actual}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {showSolution && (
        <div className="rounded-lg border border-[#E5E4DF] bg-white p-3.5">
          <p className="text-xs font-medium text-[#52525B]">Texto original de referencia</p>
          <p lang="fr" className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#18181B]">
            {referenceText}
          </p>
        </div>
      )}
    </div>
  );
}
