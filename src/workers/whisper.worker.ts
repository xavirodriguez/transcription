/// <reference lib="webworker" />
import {
  pipeline,
  env,
  WhisperTextStreamer,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';
import { WHISPER_MODELS } from '../constants/models';
import type {
  ActiveBackend,
  DevicePreference,
  TranscriptChunk,
  WhisperModelId,
} from '../types/transcription';

// Usar descarga desde Hugging Face Hub y caché local del navegador (Cache API)
env.allowLocalModels = false;

interface TranscribeRequest {
  id: string;
  action: 'transcribe';
  pcmBuffer: ArrayBuffer;
  modelId: WhisperModelId;
  language: string;
  devicePreference: DevicePreference;
  includeTimestamps: boolean;
  durationSeconds: number;
}

let cachedPipeline: AutomaticSpeechRecognitionPipeline | null = null;
let cachedKey: string | null = null;

async function checkWebGPUAvailability(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return false;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function resolveBackend(preference: DevicePreference): Promise<ActiveBackend> {
  const webgpuAvailable = await checkWebGPUAvailability();
  if (preference === 'wasm') return 'wasm';
  if (preference === 'webgpu') {
    if (!webgpuAvailable) {
      throw new Error(
        'WebGPU no está disponible en este navegador o dispositivo. Selecciona «Automático» o «WebAssembly».'
      );
    }
    return 'webgpu';
  }
  return webgpuAvailable ? 'webgpu' : 'wasm';
}

async function getTranscriber(
  modelId: WhisperModelId,
  backend: ActiveBackend,
  requestId: string
): Promise<AutomaticSpeechRecognitionPipeline> {
  const key = `${modelId}::${backend}`;
  if (cachedPipeline && cachedKey === key) {
    return cachedPipeline;
  }

  if (cachedPipeline) {
    try {
      await cachedPipeline.dispose();
    } catch {
      // Ignorar errores menores al liberar sesiones anteriores
    }
    cachedPipeline = null;
    cachedKey = null;
  }

  const modelSpec = WHISPER_MODELS.find((m) => m.id === modelId);
  const dtype =
    backend === 'webgpu'
      ? modelSpec?.webgpuDtype ?? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
      : modelSpec?.wasmDtype ?? 'q8';

  const loaded = await pipeline('automatic-speech-recognition', modelId, {
    device: backend,
    dtype,
    progress_callback: (info: {
      status?: string;
      file?: string;
      progress?: number;
      loaded?: number;
      total?: number;
    }) => {
      self.postMessage({
        type: 'model-progress',
        id: requestId,
        file: info.file || 'modelo',
        status: info.status || 'progress',
        progress: typeof info.progress === 'number' ? info.progress : 0,
        loaded: info.loaded,
        total: info.total,
      });
    },
  });

  cachedPipeline = loaded;
  cachedKey = key;
  return loaded;
}

self.onmessage = async (event: MessageEvent<TranscribeRequest>) => {
  const msg = event.data;
  if (!msg || msg.action !== 'transcribe') return;

  const {
    id,
    pcmBuffer,
    modelId,
    language,
    devicePreference,
    includeTimestamps,
    durationSeconds,
  } = msg;

  const startedAt = performance.now();

  try {
    const backend = await resolveBackend(devicePreference);

    self.postMessage({
      type: 'stage',
      id,
      stage: 'loading_model',
      backend,
      message:
        backend === 'webgpu'
          ? 'Cargando modelo Whisper ONNX con aceleración WebGPU…'
          : 'Cargando modelo Whisper ONNX en WebAssembly (CPU)…',
    });

    let transcriber: AutomaticSpeechRecognitionPipeline;
    try {
      transcriber = await getTranscriber(modelId, backend, id);
    } catch (primaryErr) {
      if (devicePreference === 'auto' && backend === 'webgpu') {
        // Respaldo automático a WebAssembly si falla la inicialización WebGPU
        self.postMessage({
          type: 'stage',
          id,
          stage: 'loading_model',
          backend: 'wasm',
          message: 'WebGPU no pudo inicializar el modelo; cambiando a WebAssembly…',
        });
        transcriber = await getTranscriber(modelId, 'wasm', id);
      } else {
        throw primaryErr;
      }
    }

    const effectiveBackend: ActiveBackend = cachedKey?.endsWith('::webgpu') ? 'webgpu' : 'wasm';
    const audio = new Float32Array(pcmBuffer);
    const audioSeconds = durationSeconds > 0 ? durationSeconds : audio.length / 16000;
    const totalEstimatedChunks = Math.max(1, Math.ceil(audioSeconds / 25)); // 30s con 5s de solapamiento

    self.postMessage({
      type: 'stage',
      id,
      stage: 'transcribing',
      backend: effectiveBackend,
      message: 'Transcribiendo audio localmente (modo literal)…',
    });

    let completedChunks = 0;
    let accumulatedPreview = '';
    let streamer: WhisperTextStreamer | undefined;

    if (transcriber.tokenizer) {
      try {
        streamer = new WhisperTextStreamer(transcriber.tokenizer as any, {
          time_precision: 0.02,
          skip_prompt: true,
          skip_special_tokens: true,
          on_chunk_start: () => {
            const pct = Math.min(95, Math.round((completedChunks / totalEstimatedChunks) * 100));
            self.postMessage({
              type: 'transcribe-progress',
              id,
              progress: pct,
              previewText: accumulatedPreview,
            });
          },
          callback_function: (piece: string) => {
            if (piece) {
              accumulatedPreview += piece;
              const pct = Math.min(96, Math.round((completedChunks / totalEstimatedChunks) * 100));
              self.postMessage({
                type: 'transcribe-progress',
                id,
                progress: pct,
                previewText: accumulatedPreview,
              });
            }
          },
          on_chunk_end: () => {
            completedChunks += 1;
            const pct = Math.min(98, Math.round((completedChunks / totalEstimatedChunks) * 100));
            self.postMessage({
              type: 'transcribe-progress',
              id,
              progress: pct,
              previewText: accumulatedPreview,
            });
          },
        });
      } catch {
        streamer = undefined;
      }
    }

    const output = await transcriber(audio, {
      // Prioridad absoluta a la fidelidad: siempre modo transcribe, nunca translate
      task: 'transcribe',
      language: language === 'auto' ? undefined : language,
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: includeTimestamps,
      ...(streamer ? { streamer } : {}),
    });

    const rawText = (output.text || '').trim();
    const rawChunks = Array.isArray(output.chunks) ? output.chunks : [];

    const chunks: TranscriptChunk[] = rawChunks
      .filter((c) => Boolean(c && typeof c.text === 'string' && c.text.trim().length > 0))
      .map((chunk, index) => {
        const start = Array.isArray(chunk.timestamp) && typeof chunk.timestamp[0] === 'number'
          ? chunk.timestamp[0]
          : 0;
        const rawEnd = Array.isArray(chunk.timestamp) ? chunk.timestamp[1] : null;
        const end =
          typeof rawEnd === 'number' && Number.isFinite(rawEnd)
            ? rawEnd
            : Math.max(start + 1.5, audioSeconds);
        return {
          id: `chunk-${index + 1}`,
          start: Math.max(0, start),
          end: Math.max(start + 0.1, end),
          text: chunk.text.trim(),
        };
      });

    const processingTimeMs = Math.round(performance.now() - startedAt);

    self.postMessage({
      type: 'result',
      id,
      result: {
        text: rawText,
        chunks,
        backendUsed: effectiveBackend,
        modelId,
        languageSetting: language,
        processingTimeMs,
        audioDurationSeconds: audioSeconds,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Error inesperado durante la transcripción local con Whisper.';
    self.postMessage({
      type: 'error',
      id,
      error: message,
    });
  }
};
