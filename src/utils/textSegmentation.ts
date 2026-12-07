export interface TextSegment {
  index: number;
  text: string;
  pauseAfterMs: number;
  pauseReason: 'sentence' | 'paragraph' | 'split' | 'end';
}

const FRENCH_ABBREVIATIONS = new Set([
  'm.',
  'mme.',
  'mlle.',
  'dr.',
  'prof.',
  'st.',
  'ste.',
  'etc.',
  'av.',
  'bd.',
  'n°',
  'p.',
  'pp.',
  'vol.',
  'env.',
]);

/**
 * Segmentación determinista para textos largos.
 * No reescribe ni corrige el texto introducido; divide párrafos y frases
 * respetando abreviaturas francesas comunes, decimales y puntuación.
 */
export function segmentTextDeterministically(
  input: string,
  maxCharsPerSegment = 240,
  paragraphPauseMs = 480,
  sentencePauseMs = 220
): TextSegment[] {
  const normalized = input.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const clampedMaxChars = Math.max(100, Math.min(400, Math.round(maxCharsPerSegment)));
  const clampedParagraphPause = Math.max(0, Math.min(2000, Math.round(paragraphPauseMs)));
  const clampedSentencePause = Math.max(0, Math.min(1500, Math.round(sentencePauseMs)));

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const segments: TextSegment[] = [];

  for (let pIndex = 0; pIndex < paragraphs.length; pIndex++) {
    const paragraph = paragraphs[pIndex];
    const sentences = splitParagraphIntoSentences(paragraph);

    let buffer = '';
    for (let sIndex = 0; sIndex < sentences.length; sIndex++) {
      const sentence = sentences[sIndex];

      if (sentence.length > clampedMaxChars) {
        if (buffer.trim()) {
          segments.push({
            index: segments.length,
            text: buffer.trim(),
            pauseAfterMs: clampedSentencePause,
            pauseReason: 'sentence',
          });
          buffer = '';
        }
        const subChunks = splitLongSentence(sentence, clampedMaxChars);
        for (let cIndex = 0; cIndex < subChunks.length; cIndex++) {
          const isLastSub = cIndex === subChunks.length - 1;
          segments.push({
            index: segments.length,
            text: subChunks[cIndex],
            pauseAfterMs: isLastSub ? clampedSentencePause : 80,
            pauseReason: isLastSub ? 'sentence' : 'split',
          });
        }
        continue;
      }

      const candidate = buffer ? `${buffer} ${sentence}` : sentence;
      if (candidate.length <= clampedMaxChars) {
        buffer = candidate;
      } else {
        if (buffer.trim()) {
          segments.push({
            index: segments.length,
            text: buffer.trim(),
            pauseAfterMs: clampedSentencePause,
            pauseReason: 'sentence',
          });
        }
        buffer = sentence;
      }
    }

    if (buffer.trim()) {
      const isLastParagraph = pIndex === paragraphs.length - 1;
      segments.push({
        index: segments.length,
        text: buffer.trim(),
        pauseAfterMs: isLastParagraph ? 0 : clampedParagraphPause,
        pauseReason: isLastParagraph ? 'end' : 'paragraph',
      });
    }
  }

  // Garantizar que el último segmento nunca añada silencio final innecesario
  if (segments.length > 0) {
    segments[segments.length - 1].pauseAfterMs = 0;
    segments[segments.length - 1].pauseReason = 'end';
  }

  return segments;
}

function splitParagraphIntoSentences(paragraph: string): string[] {
  const result: string[] = [];
  let start = 0;

  for (let i = 0; i < paragraph.length; i++) {
    const ch = paragraph[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue;

    // Respetar decimales (ej. 12.5) y elipsis seguidas
    const prev = i > 0 ? paragraph[i - 1] : '';
    const next = i + 1 < paragraph.length ? paragraph[i + 1] : '';
    if (ch === '.' && /\d/.test(prev) && /\d/.test(next)) continue;
    if (ch === '.' && next === '.') continue;

    // Comprobar abreviatura francesa justo antes del punto
    if (ch === '.') {
      const sliceBefore = paragraph.slice(start, i + 1);
      const lastToken = sliceBefore.split(/\s+/).at(-1)?.toLowerCase() ?? '';
      if (FRENCH_ABBREVIATIONS.has(lastToken)) continue;
    }

    // Avanzar si hay comillas de cierre o paréntesis pegados
    let end = i + 1;
    while (end < paragraph.length && /["»”’)]/.test(paragraph[end])) {
      end++;
    }

    // Solo cortar si sigue espacio o fin de cadena
    if (end === paragraph.length || /\s/.test(paragraph[end])) {
      const sentence = paragraph.slice(start, end).trim();
      if (sentence) result.push(sentence);
      start = end;
      while (start < paragraph.length && /\s/.test(paragraph[start])) {
        start++;
      }
      i = start - 1;
    }
  }

  const tail = paragraph.slice(start).trim();
  if (tail) result.push(tail);
  return result;
}

function splitLongSentence(sentence: string, maxChars: number): string[] {
  const words = sentence.split(/\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = word;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
