import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERPRETER_LANGUAGES,
  INTERPRETER_TRANSLATOR_MODEL_ID,
  countWords,
  formatInterpreterExport,
  getInterpreterLanguageLabel,
  normalizeRecoveredSegment,
  resolveLanguagePairChange,
  swapInterpreterLanguages,
  toIsoLanguageCode,
} from '../src/services/interpreterLanguages';
import { normalizeRecoveredSessionRecord } from '../src/services/recordingRecoveryDb';
import type {
  InterpreterIsoLanguage,
  InterpreterWhisperLanguage,
} from '../src/types/liveTranslation';

test('INTERPRETER_LANGUAGES defines all 10 versorMT-EU10 languages with exact ISO 639-1 mapping', () => {
  assert.equal(INTERPRETER_TRANSLATOR_MODEL_ID, 'onnx-community/versorMT-EU10-ONNX');
  assert.equal(INTERPRETER_LANGUAGES.length, 10);

  const expectedPairs: ReadonlyArray<[InterpreterWhisperLanguage, InterpreterIsoLanguage]> = [
    ['spanish', 'es'],
    ['english', 'en'],
    ['french', 'fr'],
    ['german', 'de'],
    ['italian', 'it'],
    ['portuguese', 'pt'],
    ['dutch', 'nl'],
    ['polish', 'pl'],
    ['greek', 'el'],
    ['romanian', 'ro'],
  ];

  for (const [whisperCode, isoCode] of expectedPairs) {
    assert.equal(toIsoLanguageCode(whisperCode), isoCode);
    assert.ok(getInterpreterLanguageLabel(whisperCode).length > 0);
  }
});

test('resolveLanguagePairChange auto-swaps when selecting the opposite active language', () => {
  const autoSwapSource = resolveLanguagePairChange('spanish', 'english', 'source', 'english');
  assert.deepEqual(autoSwapSource, {
    sourceLanguage: 'english',
    targetLanguage: 'spanish',
    swapped: true,
  });

  const autoSwapTarget = resolveLanguagePairChange('french', 'german', 'target', 'french');
  assert.deepEqual(autoSwapTarget, {
    sourceLanguage: 'german',
    targetLanguage: 'french',
    swapped: true,
  });

  const regularChange = resolveLanguagePairChange('spanish', 'english', 'target', 'greek');
  assert.deepEqual(regularChange, {
    sourceLanguage: 'spanish',
    targetLanguage: 'greek',
    swapped: false,
  });

  assert.deepEqual(swapInterpreterLanguages('polish', 'romanian'), {
    sourceLanguage: 'romanian',
    targetLanguage: 'polish',
  });
});

test('normalizeRecoveredSegment and normalizeRecoveredSessionRecord handle legacy and bilingual sessions', () => {
  const legacySession = normalizeRecoveredSessionRecord({
    id: 'latest',
    updatedAt: 123456,
    sourceLanguage: 'french',
    modelId: 'onnx-community/whisper-base',
    elapsedMs: 14000,
    interruptionReason: null,
    segments: [
      {
        id: 'seg-1',
        index: 1,
        text: 'Hello everyone, welcome back.',
        capturedAt: 1000,
        completedAt: 2200,
        audioDurationMs: 3000,
        processingMs: 1200,
        latencyMs: 1200,
        backendUsed: 'wasm',
        splitReason: 'silence',
      },
    ],
  });

  assert.ok(legacySession !== null);
  assert.equal(legacySession.sourceLanguage, 'french');
  assert.equal(legacySession.targetLanguage, 'english');
  assert.equal(legacySession.segments[0].sourceText, '');
  assert.equal(legacySession.segments[0].translatedText, 'Hello everyone, welcome back.');
  assert.equal(legacySession.segments[0].asrProcessingMs, 1200);
  assert.equal(legacySession.segments[0].translationProcessingMs, 0);

  const bilingualSeg = normalizeRecoveredSegment(
    {
      id: 'seg-2',
      index: 2,
      sourceText: 'Buenos días a todos.',
      translatedText: 'Bonjour à tous.',
      sourceLanguage: 'spanish',
      targetLanguage: 'french',
      capturedAt: 2000,
      completedAt: 3500,
      audioDurationMs: 2200,
      asrProcessingMs: 900,
      translationProcessingMs: 300,
      processingMs: 1200,
      latencyMs: 1500,
      backendUsed: 'webgpu',
      translationBackendUsed: 'wasm',
      splitReason: 'silence',
    },
    2,
    'spanish',
    'french'
  );

  assert.ok(bilingualSeg !== null);
  assert.equal(bilingualSeg.sourceText, 'Buenos días a todos.');
  assert.equal(bilingualSeg.translatedText, 'Bonjour à tous.');
  assert.equal(bilingualSeg.backendUsed, 'webgpu');
  assert.equal(bilingualSeg.translationBackendUsed, 'wasm');
});

test('formatInterpreterExport formats translated, source, and paired bilingual outputs accurately', () => {
  const seg = normalizeRecoveredSegment(
    {
      id: 'seg-1',
      index: 1,
      sourceText: '¿Dónde está la estación?',
      translatedText: 'Gdzie jest stacja?',
      sourceLanguage: 'spanish',
      targetLanguage: 'polish',
    },
    1,
    'spanish',
    'polish'
  );
  assert.ok(seg !== null);

  assert.equal(formatInterpreterExport([seg], 'translated'), 'Gdzie jest stacja?');
  assert.equal(formatInterpreterExport([seg], 'source'), '¿Dónde está la estación?');
  assert.equal(
    formatInterpreterExport([seg], 'both', 'Español', 'Polaco'),
    '[Español] ¿Dónde está la estación?\n[Polaco] Gdzie jest stacja?'
  );
  assert.equal(countWords('   '), 0);
  assert.equal(countWords('¿Dónde está la estación?'), 4);
});
