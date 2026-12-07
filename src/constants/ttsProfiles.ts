import type { TTSEngineProfile, TTSSegmentationSettings, TTSStudyPreset } from '../types/tts';

export const TTS_PROFILES: TTSEngineProfile[] = [
  {
    profileId: 'kokoro-webgpu-fp32',
    engineId: 'kokoro',
    label: 'Kokoro-82M · Voz ff_siwis · WebGPU (fp32)',
    shortLabel: 'Kokoro-82M (WebGPU)',
    modelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    modelRepo: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX',
    voiceId: 'ff_siwis',
    voiceLabel: 'ff_siwis (Francés europeo · SIWIS)',
    backend: 'webgpu',
    dtype: 'fp32',
    modelLicense: 'Apache-2.0',
    voiceLicense: 'CC-BY-4.0 (SIWIS) · espeak-phonemizer GPL-3.0',
    approxDownloadLabel: '~320 MB',
    recommendedFor: 'Máxima naturalidad y rapidez cuando hay WebGPU disponible.',
    supportsSpeedControl: true,
  },
  {
    profileId: 'kokoro-wasm-q8',
    engineId: 'kokoro',
    label: 'Kokoro-82M · Voz ff_siwis · WebAssembly (q8)',
    shortLabel: 'Kokoro-82M (WASM q8)',
    modelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    modelRepo: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX',
    voiceId: 'ff_siwis',
    voiceLabel: 'ff_siwis (Francés europeo · SIWIS)',
    backend: 'wasm',
    dtype: 'q8',
    modelLicense: 'Apache-2.0',
    voiceLicense: 'CC-BY-4.0 (SIWIS) · espeak-phonemizer GPL-3.0',
    approxDownloadLabel: '~88 MB',
    recommendedFor: 'Equilibrio entre naturalidad francesa y compatibilidad CPU.',
    supportsSpeedControl: true,
  },
  {
    profileId: 'piper-wasm-siwis',
    engineId: 'piper',
    label: 'Piper VITS · Voz fr_FR-siwis-medium · WebAssembly',
    shortLabel: 'Piper SIWIS (WASM)',
    modelId: 'fr_FR-siwis-medium',
    modelRepo: 'https://huggingface.co/rhasspy/piper-voices',
    voiceId: 'fr_FR-siwis-medium',
    voiceLabel: 'fr_FR-siwis-medium (Francés europeo · SIWIS)',
    backend: 'wasm',
    dtype: 'fp32',
    modelLicense: 'MIT',
    voiceLicense: 'CC-BY-4.0 (SIWIS) · piper-wasm GPL-3.0',
    approxDownloadLabel: '~63 MB',
    recommendedFor: 'El motor más ágil y ligero en ordenadores sin aceleración GPU.',
    supportsSpeedControl: false,
  },
];

export const TTS_STUDY_PRESETS: TTSStudyPreset[] = [
  {
    id: 'saludos',
    label: 'Saludos',
    description: 'Frases breves con entonación cotidiana para practicar vocales y ritmo.',
    text: "Bonjour ! Je m'appelle Claire et j'habite à Lyon. Aujourd'hui, nous allons pratiquer la prononciation française avec un rythme clair et naturel.",
  },
  {
    id: 'horas-fechas',
    label: 'Horas y fechas',
    description: 'Lectura natural de cifras, fechas completas y horarios habituales.',
    text: "Aujourd'hui, j'ai rendez-vous à huit heures et demie. Nous sommes le vingt-trois avril deux mille vingt-six. Mon train part à dix-neuf heures quarante-cinq, voie quatre.",
  },
  {
    id: 'liaisons',
    label: 'Liaisons',
    description: 'Enlaces obligatorios entre palabras, vocales nasales y nombres propios.',
    text: "Les enfants arrivent à Paris en automne. C'est un très grand hôtel près des Champs-Élysées, mais je travaille à Saint-Denis. Ils ont acheté trois oranges et six œufs.",
  },
  {
    id: 'dialogo',
    label: 'Cafetería',
    description: 'Conversación de viaje y cafetería con preguntas y cortesía.',
    text: "Bonjour monsieur, je voudrais un café allongé et un croissant au beurre, s'il vous plaît. Est-ce que je peux payer par carte sans contact ? Merci beaucoup et bonne journée !",
  },
  {
    id: 'lectura-larga',
    label: 'Lectura larga',
    description: 'Texto largo multipárrafo para probar segmentación determinista y pausas.',
    text: [
      "Le matin à Lyon, M. Bernard quitte son appartement vers sept heures quarante-cinq pour prendre le tramway. Il achète toujours le journal près de la gare et salue ses voisins avec le sourire.",
      "Pendant le trajet, il écoute des podcasts en français afin d'améliorer sa compréhension orale. Même lorsque la rame est pleine, il garde un rythme calme et relit ses notes de réunion, avec des chiffres précis comme 12.5 % d'augmentation annuelle, etc.",
      "À midi, il retrouve ses collègues dans un petit bistrot du quartier. Ils commandent un menu du jour, discutent de leurs projets d'automne à Marseille et prennent le temps de savourer un café avant de reprendre le travail à quatorze heures.",
    ].join('\n\n'),
  },
];

export const DEFAULT_TTS_SEGMENTATION: TTSSegmentationSettings = {
  maxCharsPerSegment: 240,
  sentencePauseMs: 220,
  paragraphPauseMs: 480,
};

export const TTS_TEST_TEXT_PRIMARY = TTS_STUDY_PRESETS[0].text;
export const TTS_TEST_TEXT_EVALUATION = TTS_STUDY_PRESETS[1].text;

export const TTS_MAX_LONG_CHARS = 15000;
export const TTS_MAX_MVP_CHARS = TTS_MAX_LONG_CHARS;
