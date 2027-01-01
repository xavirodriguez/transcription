export interface ModelCatalogEntry {
  id: string;
  name: string;
  kind: 'STT' | 'TTS' | 'Runtime';
  approxSize: string;
  origin: string;
  license: string;
  mobileNote: string;
  verifiedOnPhysicalAndroid: boolean;
}

export const MODEL_CATALOG: ModelCatalogEntry[] = [
  {
    id: 'onnx-community/whisper-tiny',
    name: 'Whisper Tiny (Multilingüe)',
    kind: 'STT',
    approxSize: '~45–75 MB',
    origin: 'Hugging Face CDN (onnx-community/whisper-tiny)',
    license: 'MIT (pesos Whisper OpenAI · conversión ONNX comunitaria)',
    mobileNote: 'Recomendado para perfil mínimo (Android 11, 4 GB RAM). «sin verificar» en móvil físico.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'onnx-community/whisper-base',
    name: 'Whisper Base (Multilingüe)',
    kind: 'STT',
    approxSize: '~80–140 MB',
    origin: 'Hugging Face CDN (onnx-community/whisper-base)',
    license: 'MIT (pesos Whisper OpenAI · conversión ONNX comunitaria)',
    mobileNote: 'Recomendado para perfil medio (6–8 GB RAM) y alto. «sin verificar» en móvil físico.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'onnx-community/whisper-small',
    name: 'Whisper Small (Multilingüe)',
    kind: 'STT',
    approxSize: '~250–450 MB',
    origin: 'Hugging Face CDN (onnx-community/whisper-small)',
    license: 'MIT (pesos Whisper OpenAI · conversión ONNX comunitaria)',
    mobileNote: 'Solo sugerido en perfil alto (>8 GB RAM y WebGPU). «sin verificar» en móvil físico.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'onnx-community/whisper-large-v3-turbo',
    name: 'Whisper Large v3 Turbo',
    kind: 'STT',
    approxSize: '~800 MB–1,2 GB',
    origin: 'Hugging Face CDN (onnx-community/whisper-large-v3-turbo)',
    license: 'MIT (pesos Whisper OpenAI)',
    mobileNote: 'Oculto en móvil por riesgo elevado de falta de memoria. Solo escritorio con WebGPU potente.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'kokoro-wasm-q8',
    name: 'Kokoro-82M · ff_siwis (WASM q8)',
    kind: 'TTS',
    approxSize: '~88 MB',
    origin: 'Hugging Face CDN (onnx-community/Kokoro-82M-v1.0-ONNX) + espeak-phonemizer local',
    license: 'Apache-2.0 (modelo) · CC-BY-4.0 (SIWIS) · GPL-3.0 (espeak-phonemizer)',
    mobileNote: 'Habilitado con aviso de memoria en Android. «sin verificar» en móvil físico.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'kokoro-webgpu-fp32',
    name: 'Kokoro-82M · ff_siwis (WebGPU fp32)',
    kind: 'TTS',
    approxSize: '~320 MB',
    origin: 'Hugging Face CDN (onnx-community/Kokoro-82M-v1.0-ONNX) + espeak-phonemizer local',
    license: 'Apache-2.0 (modelo) · CC-BY-4.0 (SIWIS) · GPL-3.0 (espeak-phonemizer)',
    mobileNote: 'Descarga y VRAM elevadas; requiere WebGPU real. «sin verificar» en móvil físico.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'piper-wasm-siwis',
    name: 'Piper VITS · fr_FR-siwis-medium',
    kind: 'TTS',
    approxSize: '~63 MB + fonemizador',
    origin: 'Hugging Face CDN (rhasspy/piper-voices) + fonemizador WASM en jsDelivr (bajo demanda)',
    license: 'MIT (modelo) · CC-BY-4.0 (SIWIS) · GPL-3.0 (piper-wasm / espeak-ng)',
    mobileNote: 'Opción más ligera en CPU/WASM; requiere primera red para fijar el fonemizador. «sin verificar».',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'pocket-wasm-estelle',
    name: 'Pocket TTS · estelle (experimental)',
    kind: 'TTS',
    approxSize: '~119 MB',
    origin: 'Hugging Face CDN (justdataplz/pocket-tts-web)',
    license: 'CC-BY-4.0 (pesos y port web) · MIT (código base Kyutai) · CC0 (voz estelle)',
    mobileNote: 'Port comunitario experimental; elevado uso de CPU/RAM en móvil. «sin verificar».',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'supertonic-auto-fr',
    name: 'Supertonic 3 · Francés (F1–F5, M1–M5)',
    kind: 'TTS',
    approxSize: '~207 MB',
    origin: 'Hugging Face CDN (open-world-group/Supertonic-3-ONNX)',
    license: 'BigScience OpenRAIL-M (pesos y estilos) · MIT (SDK)',
    mobileNote: 'Peso elevado con respaldo automático WebGPU → WASM. «sin verificar» en móvil físico.',
    verifiedOnPhysicalAndroid: false,
  },
  {
    id: 'runtimes-wasm',
    name: 'Runtimes locales (FFmpeg.wasm, ORT Web, espeak-ng)',
    kind: 'Runtime',
    approxSize: 'Bajo demanda (fuera de precarga inicial)',
    origin: 'Mismo origen (empaquetados en el build y cacheados al usarlos)',
    license: 'LGPL-2.1/MIT (FFmpeg.wasm) · MIT (ONNX Runtime Web) · GPL-3.0 (espeak-phonemizer)',
    mobileNote: 'Excluidos del precache inicial para acelerar la instalación PWA y ahorrar datos.',
    verifiedOnPhysicalAndroid: false,
  },
];

export const ANDROID_MANUAL_TEST_SCRIPT: string[] = [
  '1. Abrir la URL HTTPS de Vercel en Chrome Android y anotar versión de Chrome, modelo de móvil y RAM física.',
  '2. Comprobar en el informe JSON exportado que crossOriginIsolated sea «true», los hilos WASM aplicados y la cuota disponible.',
  '3. Instalar la PWA desde el botón «Instalar aplicación», cerrarla y abrirla desde el icono de la pantalla de inicio.',
  '4. Usar un audio francés fijo de 30 segundos (p. ej. generado con Piper o grabado localmente).',
  '5. Probar Transcripción Whisper (Tiny primero, luego Base si cabe en RAM) y exportar tiempos de carga e inferencia.',
  '6. Probar Traducción en directo: conceder permiso de micrófono, bloquear/reactivar pantalla, simular llamada breve o cambio a auriculares Bluetooth y verificar recuperación.',
  '7. Probar los cuatro motores TTS (Piper, Kokoro q8, Pocket TTS, Supertonic 3) con una frase corta en francés; anotar cuáles cargan, tardan o agotan memoria.',
  '8. Activar modo avión y confirmar que la interfaz abre, la biblioteca IndexedDB reproduce y al menos un modelo STT y uno TTS cacheados siguen funcionando.',
];
