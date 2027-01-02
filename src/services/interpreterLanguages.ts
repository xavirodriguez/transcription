import type {
  InterpreterExportMode,
  InterpreterIsoLanguage,
  InterpreterWhisperLanguage,
  LiveTranslationSegment,
  VadSplitReason,
} from '../types/liveTranslation';
import type { ActiveBackend } from '../types/transcription';

export const INTERPRETER_TRANSLATOR_MODEL_ID = 'onnx-community/versorMT-EU10-ONNX' as const;
export const INTERPRETER_TRANSLATOR_LABEL = 'versorMT-EU10' as const;

export interface InterpreterLanguageOption {
  whisperCode: InterpreterWhisperLanguage;
  isoCode: InterpreterIsoLanguage;
  label: string;
}

export const INTERPRETER_LANGUAGES: readonly InterpreterLanguageOption[] = [
  { whisperCode: 'spanish', isoCode: 'es', label: 'Español' },
  { whisperCode: 'english', isoCode: 'en', label: 'Inglés' },
  { whisperCode: 'french', isoCode: 'fr', label: 'Francés' },
  { whisperCode: 'german', isoCode: 'de', label: 'Alemán' },
  { whisperCode: 'italian', isoCode: 'it', label: 'Italiano' },
  { whisperCode: 'portuguese', isoCode: 'pt', label: 'Portugués' },
  { whisperCode: 'dutch', isoCode: 'nl', label: 'Neerlandés' },
  { whisperCode: 'polish', isoCode: 'pl', label: 'Polaco' },
  { whisperCode: 'greek', isoCode: 'el', label: 'Griego' },
  { whisperCode: 'romanian', isoCode: 'ro', label: 'Rumano' },
];

const BY_WHISPER_CODE = new Map<string, InterpreterLanguageOption>(
  INTERPRETER_LANGUAGES.map((lang) => [lang.whisperCode, lang])
);

const BY_ISO_CODE = new Map<string, InterpreterLanguageOption>(
  INTERPRETER_LANGUAGES.map((lang) => [lang.isoCode, lang])
);

export function getInterpreterLanguage(code: string): InterpreterLanguageOption | undefined {
  return BY_WHISPER_CODE.get(code) ?? BY_ISO_CODE.get(code);
}

export function isInterpreterWhisperLanguage(code: string): code is InterpreterWhisperLanguage {
  return BY_WHISPER_CODE.has(code);
}

export function normalizeInterpreterLanguage(
  code: string | undefined,
  fallback: InterpreterWhisperLanguage
): InterpreterWhisperLanguage {
  if (!code) return fallback;
  const match = getInterpreterLanguage(code);
  return match ? match.whisperCode : fallback;
}

export function toIsoLanguageCode(code: InterpreterWhisperLanguage): InterpreterIsoLanguage {
  const match = BY_WHISPER_CODE.get(code);
  if (!match) {
    throw new Error(`Idioma no soportado por ${INTERPRETER_TRANSLATOR_LABEL}: ${code}`);
  }
  return match.isoCode;
}

export function getInterpreterLanguageLabel(code: string): string {
  return getInterpreterLanguage(code)?.label ?? code;
}

export function resolveLanguagePairChange(
  currentSource: InterpreterWhisperLanguage,
  currentTarget: InterpreterWhisperLanguage,
  changedSide: 'source' | 'target',
  nextValue: InterpreterWhisperLanguage
): {
  sourceLanguage: InterpreterWhisperLanguage;
  targetLanguage: InterpreterWhisperLanguage;
  swapped: boolean;
} {
  if (changedSide === 'source') {
    if (nextValue === currentTarget) {
      return {
        sourceLanguage: nextValue,
        targetLanguage: currentSource,
        swapped: true,
      };
    }
    return {
      sourceLanguage: nextValue,
      targetLanguage: currentTarget,
      swapped: false,
    };
  }

  if (nextValue === currentSource) {
    return {
      sourceLanguage: currentTarget,
      targetLanguage: nextValue,
      swapped: true,
    };
  }

  return {
    sourceLanguage: currentSource,
    targetLanguage: nextValue,
    swapped: false,
  };
}

export function swapInterpreterLanguages(
  sourceLanguage: InterpreterWhisperLanguage,
  targetLanguage: InterpreterWhisperLanguage
): {
  sourceLanguage: InterpreterWhisperLanguage;
  targetLanguage: InterpreterWhisperLanguage;
} {
  return {
    sourceLanguage: targetLanguage,
    targetLanguage: sourceLanguage,
  };
}

function asBackend(value: unknown, fallback: ActiveBackend): ActiveBackend {
  return value === 'webgpu' || value === 'wasm' ? value : fallback;
}

function asSplitReason(value: unknown): VadSplitReason {
  return value === 'silence' || value === 'max_duration' || value === 'stop_flush'
    ? value
    : 'silence';
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function normalizeRecoveredSegment(
  raw: unknown,
  fallbackIndex: number,
  fallbackSourceLanguage: InterpreterWhisperLanguage,
  fallbackTargetLanguage: InterpreterWhisperLanguage
): LiveTranslationSegment | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  const legacyText = typeof record.text === 'string' ? record.text.trim() : '';
  const sourceText =
    typeof record.sourceText === 'string' ? record.sourceText.trim() : '';
  const translatedText =
    typeof record.translatedText === 'string'
      ? record.translatedText.trim()
      : legacyText;

  if (!sourceText && !translatedText) {
    return null;
  }

  const backendUsed = asBackend(record.backendUsed, 'wasm');
  const translationBackendUsed = asBackend(record.translationBackendUsed, backendUsed);
  const processingMs = asFiniteNumber(record.processingMs, 0);
  const asrProcessingMs = asFiniteNumber(record.asrProcessingMs, processingMs);
  const translationProcessingMs = asFiniteNumber(record.translationProcessingMs, 0);

  return {
    id:
      typeof record.id === 'string' && record.id.trim()
        ? record.id
        : `recovered-${fallbackIndex}`,
    index: asFiniteNumber(record.index, fallbackIndex),
    sourceText,
    translatedText,
    sourceLanguage: normalizeInterpreterLanguage(
      typeof record.sourceLanguage === 'string' ? record.sourceLanguage : undefined,
      fallbackSourceLanguage
    ),
    targetLanguage: normalizeInterpreterLanguage(
      typeof record.targetLanguage === 'string' ? record.targetLanguage : undefined,
      fallbackTargetLanguage
    ),
    capturedAt: asFiniteNumber(record.capturedAt, 0),
    completedAt: asFiniteNumber(record.completedAt, 0),
    audioDurationMs: asFiniteNumber(record.audioDurationMs, 0),
    asrProcessingMs,
    translationProcessingMs,
    processingMs: processingMs > 0 ? processingMs : asrProcessingMs + translationProcessingMs,
    latencyMs: asFiniteNumber(record.latencyMs, 0),
    backendUsed,
    translationBackendUsed,
    splitReason: asSplitReason(record.splitReason),
  };
}

export function buildSegmentColumnText(
  segments: readonly LiveTranslationSegment[],
  column: 'source' | 'translated'
): string {
  return segments
    .map((seg) => (column === 'source' ? seg.sourceText : seg.translatedText).trim())
    .filter(Boolean)
    .join('\n\n');
}

export function formatInterpreterExport(
  segments: readonly LiveTranslationSegment[],
  mode: InterpreterExportMode,
  sourceLabel?: string,
  targetLabel?: string
): string {
  if (mode === 'source') {
    return buildSegmentColumnText(segments, 'source');
  }
  if (mode === 'translated') {
    return buildSegmentColumnText(segments, 'translated');
  }

  const srcHeading = sourceLabel?.trim() || 'Original';
  const tgtHeading = targetLabel?.trim() || 'Traducción';

  return segments
    .map((seg) => {
      const src = seg.sourceText.trim();
      const tgt = seg.translatedText.trim();
      const parts: string[] = [];
      if (src) parts.push(`[${srcHeading}] ${src}`);
      if (tgt) parts.push(`[${tgtHeading}] ${tgt}`);
      return parts.join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

export function countWords(text: string): number {
  const clean = text.trim();
  return clean ? clean.split(/\s+/).length : 0;
}
