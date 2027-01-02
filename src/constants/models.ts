import type { LanguageOption, WhisperModelOption } from '../types/transcription';

export const WHISPER_MODELS: WhisperModelOption[] = [
  {
    id: 'onnx-community/whisper-tiny',
    label: 'Whisper Tiny (Multilingüe)',
    shortLabel: 'Tiny',
    approxSizeLabel: '~45–75 MB',
    recommendedFor: 'Pruebas rápidas y equipos con CPU o poca memoria',
    requiresStrongWebGPU: false,
    webgpuDtype: {
      encoder_model: 'fp32',
      decoder_model_merged: 'q4',
    },
    wasmDtype: 'q8',
  },
  {
    id: 'onnx-community/whisper-base',
    label: 'Whisper Base (Multilingüe)',
    shortLabel: 'Base',
    approxSizeLabel: '~80–140 MB',
    recommendedFor: 'Equilibrio recomendado entre velocidad y fidelidad',
    requiresStrongWebGPU: false,
    webgpuDtype: {
      encoder_model: 'fp32',
      decoder_model_merged: 'q4',
    },
    wasmDtype: 'q8',
  },
  {
    id: 'onnx-community/whisper-small',
    label: 'Whisper Small (Multilingüe)',
    shortLabel: 'Small',
    approxSizeLabel: '~250–450 MB',
    recommendedFor: 'Mayor precisión en español y grabaciones complejas',
    requiresStrongWebGPU: false,
    webgpuDtype: {
      encoder_model: 'fp32',
      decoder_model_merged: 'q4',
    },
    wasmDtype: 'q8',
  },
  {
    id: 'onnx-community/whisper-large-v3-turbo',
    label: 'Whisper Large v3 Turbo (Multilingüe)',
    shortLabel: 'Large v3 Turbo',
    approxSizeLabel: '~800 MB–1,2 GB',
    recommendedFor: 'Máxima fidelidad; requiere WebGPU potente y ≥4 GB VRAM',
    requiresStrongWebGPU: true,
    webgpuDtype: {
      encoder_model: 'fp16',
      decoder_model_merged: 'q4',
    },
    wasmDtype: 'q4',
  },
];

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'auto', label: 'Detección automática' },
  { code: 'spanish', label: 'Español' },
  { code: 'english', label: 'Inglés' },
  { code: 'catalan', label: 'Catalán' },
  { code: 'galician', label: 'Gallego' },
  { code: 'basque', label: 'Euskera' },
  { code: 'portuguese', label: 'Portugués' },
  { code: 'french', label: 'Francés' },
  { code: 'italian', label: 'Italiano' },
  { code: 'german', label: 'Alemán' },
  { code: 'dutch', label: 'Neerlandés' },
  { code: 'polish', label: 'Polaco' },
  { code: 'greek', label: 'Griego' },
  { code: 'romanian', label: 'Rumano' },
  { code: 'russian', label: 'Ruso' },
  { code: 'japanese', label: 'Japonés' },
  { code: 'chinese', label: 'Chino' },
  { code: 'arabic', label: 'Árabe' },
];

export const DEFAULT_MODEL_ID = 'onnx-community/whisper-base' as const;
export const MAX_RECOMMENDED_FILE_BYTES = 500 * 1024 * 1024; // 500 MB warning threshold

export const LIVE_TRANSLATION_MODELS = WHISPER_MODELS.filter(
  (model) => !model.requiresStrongWebGPU
);

const VERSOR_EU10_CODES = new Set([
  'spanish',
  'english',
  'french',
  'german',
  'italian',
  'portuguese',
  'dutch',
  'polish',
  'greek',
  'romanian',
]);

export const LIVE_SOURCE_LANGUAGE_OPTIONS: LanguageOption[] = LANGUAGE_OPTIONS.filter(
  (lang) => VERSOR_EU10_CODES.has(lang.code)
);
