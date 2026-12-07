export type DictationDiffStatus =
  | 'correct'
  | 'accent_mismatch'
  | 'wrong'
  | 'missing'
  | 'extra';

export interface DictationDiffItem {
  status: DictationDiffStatus;
  expected?: string;
  actual?: string;
}

export interface DictationEvaluationResult {
  items: DictationDiffItem[];
  totalReferenceWords: number;
  exactMatches: number;
  accentMismatches: number;
  missingOrWrong: number;
  extraWords: number;
  accuracyPercent: number;
}

function normalizeFrenchWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function stripDiacritics(word: string): string {
  return word.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function tokenizeFrenchWords(text: string): { display: string; norm: string; base: string }[] {
  const cleaned = text.replace(/[’‘`]/g, "'");
  const matches = cleaned.match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) ?? [];
  return matches
    .map((token) => {
      const norm = normalizeFrenchWord(token);
      return {
        display: token,
        norm,
        base: stripDiacritics(norm),
      };
    })
    .filter((item) => item.norm.length > 0);
}

export function evaluateFrenchDictation(
  referenceText: string,
  attemptText: string
): DictationEvaluationResult {
  const refTokens = tokenizeFrenchWords(referenceText);
  const attTokens = tokenizeFrenchWords(attemptText);

  const n = refTokens.length;
  const m = attTokens.length;

  if (n === 0) {
    return {
      items: [],
      totalReferenceWords: 0,
      exactMatches: 0,
      accentMismatches: 0,
      missingOrWrong: 0,
      extraWords: m,
      accuracyPercent: 0,
    };
  }

  // Alineación determinista LCS basada en raíz sin acentos (distingue faltas de tilde vs palabras distintas)
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (refTokens[i].base === attTokens[j].base) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const rawItems: DictationDiffItem[] = [];
  let i = 0;
  let j = 0;

  while (i < n && j < m) {
    if (refTokens[i].base === attTokens[j].base) {
      if (refTokens[i].norm === attTokens[j].norm) {
        rawItems.push({
          status: 'correct',
          expected: refTokens[i].display,
          actual: attTokens[j].display,
        });
      } else {
        rawItems.push({
          status: 'accent_mismatch',
          expected: refTokens[i].display,
          actual: attTokens[j].display,
        });
      }
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rawItems.push({
        status: 'missing',
        expected: refTokens[i].display,
      });
      i++;
    } else {
      rawItems.push({
        status: 'extra',
        actual: attTokens[j].display,
      });
      j++;
    }
  }

  while (i < n) {
    rawItems.push({ status: 'missing', expected: refTokens[i].display });
    i++;
  }
  while (j < m) {
    rawItems.push({ status: 'extra', actual: attTokens[j].display });
    j++;
  }

  // Compactar pares adyacentes missing + extra en 'wrong' para lectura más natural
  const items: DictationDiffItem[] = [];
  for (let idx = 0; idx < rawItems.length; idx++) {
    const curr = rawItems[idx];
    const next = rawItems[idx + 1];
    if (curr.status === 'missing' && next?.status === 'extra') {
      items.push({
        status: 'wrong',
        expected: curr.expected,
        actual: next.actual,
      });
      idx++;
    } else if (curr.status === 'extra' && next?.status === 'missing') {
      items.push({
        status: 'wrong',
        expected: next.expected,
        actual: curr.actual,
      });
      idx++;
    } else {
      items.push(curr);
    }
  }

  let exactMatches = 0;
  let accentMismatches = 0;
  let missingOrWrong = 0;
  let extraWords = 0;

  for (const item of items) {
    if (item.status === 'correct') exactMatches++;
    else if (item.status === 'accent_mismatch') accentMismatches++;
    else if (item.status === 'missing' || item.status === 'wrong') missingOrWrong++;
    else if (item.status === 'extra') extraWords++;
  }

  // Ponderación: acento incorrecto cuenta 0.5 acierto, palabra exacta 1.0
  const score = exactMatches + accentMismatches * 0.5;
  const accuracyPercent = Math.max(
    0,
    Math.min(100, Math.round((score / Math.max(1, n)) * 100))
  );

  return {
    items,
    totalReferenceWords: n,
    exactMatches,
    accentMismatches,
    missingOrWrong,
    extraWords,
    accuracyPercent,
  };
}
