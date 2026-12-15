/// <reference lib="webworker" />
import type {
  TTSAppError,
  TTSEngine,
  TTSEngineId,
  TTSWorkerRequest,
  TTSWorkerResponse,
} from '../types/tts';
import { KokoroEngine } from './engines/KokoroEngine';
import { PiperEngine } from './engines/PiperEngine';
import { PocketTTSEngine } from './engines/PocketTTSEngine';
import { SupertonicEngine } from './engines/SupertonicEngine';

let activeEngine: TTSEngine | null = null;
let activeEngineId: TTSEngineId | null = null;
let activeAbortController: AbortController | null = null;

function mapErrorToAppError(error: unknown): TTSAppError {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();

  if (rawMessage === 'CANCELLED' || lower.includes('abort')) {
    return {
      code: 'CANCELLED',
      title: 'Generación cancelada',
      message: 'La operación se detuvo antes de finalizar y tu texto se ha conservado.',
      recoverable: true,
      suggestedAction: 'Puedes volver a pulsar «Generar voz en francés» cuando lo necesites.',
    };
  }

  if (lower.includes('vacío') && lower.includes('texto')) {
    return {
      code: 'EMPTY_TEXT',
      title: 'Texto vacío',
      message: rawMessage,
      recoverable: true,
      suggestedAction: 'Escribe o elige una frase de práctica en francés antes de generar audio.',
    };
  }

  if (lower.includes('no generó muestras') || lower.includes('muestras de audio') || lower.includes('audio válidas')) {
    return {
      code: 'EMPTY_AUDIO',
      title: 'No se generó audio válido',
      message: 'El texto no produjo fragmentos pronunciables (por ejemplo, solo signos o símbolos).',
      recoverable: true,
      suggestedAction: 'Introduce palabras en francés legibles y vuelve a intentarlo.',
    };
  }

  if (lower.includes('webassembly') && (lower.includes('not supported') || lower.includes('undefined'))) {
    return {
      code: 'WASM_UNSUPPORTED',
      title: 'WebAssembly no compatible',
      message: rawMessage,
      recoverable: false,
      suggestedAction: 'Utiliza un navegador moderno como Chrome, Edge, Firefox o Safari actualizado.',
    };
  }

  if (lower.includes('webgpu') || lower.includes('adapter') || lower.includes('gpu')) {
    return {
      code: 'WEBGPU_UNAVAILABLE',
      title: 'WebGPU no disponible o incompatible',
      message: rawMessage,
      recoverable: true,
      suggestedAction:
        'Cambia al perfil Kokoro WebAssembly (q8), Supertonic 3 (con respaldo WASM) o Piper WASM.',
    };
  }

  if (
    lower.includes('memory') ||
    lower.includes('oom') ||
    lower.includes('allocation') ||
    lower.includes('out of bounds')
  ) {
    return {
      code: 'OUT_OF_MEMORY',
      title: 'Memoria insuficiente en el navegador',
      message: rawMessage,
      recoverable: true,
      suggestedAction:
        'Pulsa «Liberar memoria», reduce la longitud del texto o usa Kokoro WASM (q8) / Piper.',
    };
  }

  if (
    lower.includes('protobuf') ||
    lower.includes('invalid wire') ||
    lower.includes('magic number') ||
    lower.includes('unexpected end') ||
    lower.includes('corrupt') ||
    lower.includes('quota') ||
    lower.includes('opfs') ||
    lower.includes('indexeddb') ||
    lower.includes('json') ||
    lower.includes('pkv1') ||
    lower.includes('pts1') ||
    lower.includes('incompleto') ||
    lower.includes('truncado')
  ) {
    return {
      code: 'CACHE_CORRUPTED',
      title: 'Posible caché o archivo de modelo corrupto',
      message: rawMessage,
      recoverable: true,
      suggestedAction:
        'Limpia la caché local de este motor desde el panel izquierdo y vuelve a descargarlo.',
    };
  }

  if (
    lower.includes('fetch') ||
    lower.includes('network') ||
    lower.includes('404') ||
    lower.includes('failed to load') ||
    lower.includes('no se pudo descargar')
  ) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      return {
        code: 'OFFLINE_MODEL_MISSING',
        title: 'Sin conexión y modelo no guardado en caché',
        message: 'No hay conexión a internet para descargar los archivos necesarios de este motor.',
        recoverable: true,
        suggestedAction:
          'Conéctate a internet para descargarlo una primera vez o elige otro motor que ya figure «En caché».',
      };
    }

    return {
      code: 'DOWNLOAD_FAILED',
      title: 'Error al descargar archivos del modelo',
      message: rawMessage,
      recoverable: true,
      suggestedAction:
        'Comprueba tu conexión o limpia la caché de este motor si la descarga quedó incompleta.',
    };
  }

  if (lower.includes('phonem') || lower.includes('espeak')) {
    return {
      code: 'PHONEMIZATION_FAILED',
      title: 'Error en la fonemización francesa',
      message: rawMessage,
      recoverable: true,
      suggestedAction: 'Revisa símbolos inusuales en el texto o cambia de motor.',
    };
  }

  return {
    code: 'UNKNOWN',
    title: 'No se pudo completar la generación de voz',
    message: rawMessage,
    recoverable: true,
    suggestedAction: 'Vuelve a intentarlo o cambia de motor en el panel lateral.',
  };
}

function postResponse(response: TTSWorkerResponse, transferables?: Transferable[]): void {
  if (transferables && transferables.length > 0) {
    self.postMessage(response, transferables);
  } else {
    self.postMessage(response);
  }
}

function readEngineMetrics(
  engine: TTSEngine,
  requestedBackend: TTSWorkerRequest extends never ? never : 'webgpu' | 'wasm' | 'auto'
) {
  const downloadedBytes =
    engine instanceof KokoroEngine ||
    engine instanceof PiperEngine ||
    engine instanceof PocketTTSEngine ||
    engine instanceof SupertonicEngine
      ? engine.getDownloadedBytes()
      : 0;
  const actualBackend =
    engine instanceof SupertonicEngine ? engine.getActualBackend() : requestedBackend;
  const warnings = engine instanceof SupertonicEngine ? engine.getLoadWarnings() : [];
  return { downloadedBytes, actualBackend, warnings };
}

async function ensureEngine(engineId: TTSEngineId): Promise<TTSEngine> {
  if (activeEngine && activeEngineId === engineId) {
    return activeEngine;
  }

  if (activeEngine) {
    await activeEngine.dispose();
    activeEngine = null;
    activeEngineId = null;
  }

  if (engineId === 'kokoro') activeEngine = new KokoroEngine();
  else if (engineId === 'piper') activeEngine = new PiperEngine();
  else if (engineId === 'pocket') activeEngine = new PocketTTSEngine();
  else activeEngine = new SupertonicEngine();

  activeEngineId = engineId;
  return activeEngine;
}

self.onmessage = async (event: MessageEvent<TTSWorkerRequest>) => {
  const req = event.data;
  if (!req) return;

  if (req.type === 'CANCEL') {
    activeAbortController?.abort();
    if (activeEngine) {
      await activeEngine.cancel();
    }
    postResponse({ type: 'CANCELLED', requestId: req.requestId });
    return;
  }

  if (req.type === 'DISPOSE') {
    activeAbortController?.abort();
    if (activeEngine) {
      await activeEngine.dispose();
      activeEngine = null;
      activeEngineId = null;
    }
    postResponse({ type: 'DISPOSED', requestId: req.requestId });
    return;
  }

  if (req.type === 'LOAD_MODEL') {
    const startMs = performance.now();
    try {
      const engine = await ensureEngine(req.payload.engineId);
      await engine.load(req.payload, (info) => {
        postResponse({
          type: 'MODEL_PROGRESS',
          requestId: req.requestId,
          payload: info,
        });
      });

      const loadTimeMs = Math.round(performance.now() - startMs);
      const { downloadedBytes, actualBackend, warnings } = readEngineMetrics(
        engine,
        req.payload.backend
      );

      postResponse({
        type: 'MODEL_READY',
        requestId: req.requestId,
        payload: {
          loadTimeMs,
          downloadedBytes,
          fromCacheLikely: downloadedBytes === 0,
          actualBackend,
          warnings,
        },
      });
    } catch (error) {
      const mapped = mapErrorToAppError(error);
      if (mapped.code === 'CANCELLED') {
        postResponse({ type: 'CANCELLED', requestId: req.requestId });
      } else {
        postResponse({ type: 'ERROR', requestId: req.requestId, payload: mapped });
      }
    }
    return;
  }

  if (req.type === 'SYNTHESIZE') {
    const loadStartMs = performance.now();
    activeAbortController = new AbortController();

    try {
      const engine = await ensureEngine(req.payload.config.engineId);
      await engine.load(req.payload.config, (info) => {
        postResponse({
          type: 'MODEL_PROGRESS',
          requestId: req.requestId,
          payload: info,
        });
      });

      const loadTimeMs = Math.round(performance.now() - loadStartMs);
      const { downloadedBytes, actualBackend, warnings } = readEngineMetrics(
        engine,
        req.payload.config.backend
      );

      postResponse({
        type: 'MODEL_READY',
        requestId: req.requestId,
        payload: {
          loadTimeMs,
          downloadedBytes,
          fromCacheLikely: downloadedBytes === 0,
          actualBackend,
          warnings,
        },
      });

      const synthStartMs = performance.now();
      const result = await engine.synthesize(
        req.payload.text,
        {
          voiceId: req.payload.config.voiceId,
          speed: req.payload.speed ?? 1,
          language: req.payload.config.language,
          segmentation: req.payload.segmentation,
          signal: activeAbortController.signal,
        },
        (info) => {
          postResponse({
            type: 'SYNTHESIS_PROGRESS',
            requestId: req.requestId,
            payload: info,
          });
        }
      );

      const generationTimeMs = Math.round(performance.now() - synthStartMs);
      const pcmBuffer = result.pcm.buffer as ArrayBuffer;

      postResponse(
        {
          type: 'SYNTHESIS_COMPLETE',
          requestId: req.requestId,
          payload: {
            pcmBuffer,
            sampleRate: result.sampleRate,
            channels: result.channels,
            durationSeconds: result.durationSeconds,
            generationTimeMs,
            segmentCount: result.segmentCount,
            totalPauseMs: result.totalPauseMs,
            segments: result.segments,
            phonemes: result.phonemes,
            warnings: result.warnings ?? [],
          },
        },
        [pcmBuffer]
      );
    } catch (error) {
      const mapped = mapErrorToAppError(error);
      if (mapped.code === 'CANCELLED') {
        postResponse({ type: 'CANCELLED', requestId: req.requestId });
      } else {
        postResponse({ type: 'ERROR', requestId: req.requestId, payload: mapped });
      }
    } finally {
      activeAbortController = null;
    }
  }
};
