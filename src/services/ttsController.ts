import TTSWorker from '../workers/tts.worker?worker';
import type {
  TTSAppError,
  TTSBackend,
  TTSCacheStatus,
  TTSDiagnosticReport,
  TTSEngineConfig,
  TTSProgressInfo,
  TTSSegmentationSettings,
  TTSTimedSegment,
  TTSWorkerRequest,
  TTSWorkerResponse,
} from '../types/tts';
import { DEFAULT_TTS_SEGMENTATION, TTS_MAX_LONG_CHARS } from '../constants/ttsProfiles';
import { encodePcmToWav } from '../utils/wavEncoder';

const POCKET_CACHE_NAME = 'pocket-tts-fr-cache';
const SUPERTONIC_VOICES_CACHE_NAME = 'supertonic-voices-cache';

export function getBrowserAndOSInfo(): { browser: string; os: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let browser = 'Desconocido';
  if (ua.includes('Edg/')) {
    const match = ua.match(/Edg\/([\d.]+)/);
    browser = `Microsoft Edge ${match?.[1] ?? ''}`.trim();
  } else if (ua.includes('Chrome/') && !ua.includes('Chromium/')) {
    const match = ua.match(/Chrome\/([\d.]+)/);
    browser = `Google Chrome ${match?.[1] ?? ''}`.trim();
  } else if (ua.includes('Firefox/')) {
    const match = ua.match(/Firefox\/([\d.]+)/);
    browser = `Mozilla Firefox ${match?.[1] ?? ''}`.trim();
  } else if (ua.includes('Safari/') && !ua.includes('Chrome/')) {
    const match = ua.match(/Version\/([\d.]+)/);
    browser = `Safari ${match?.[1] ?? ''}`.trim();
  }

  let os = 'Desconocido';
  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';

  return { browser, os };
}

export function getApproxMemoryMB(): number | null {
  const perf = performance as unknown as {
    memory?: { usedJSHeapSize?: number };
  };
  if (perf?.memory && typeof perf.memory.usedJSHeapSize === 'number') {
    return Math.round(perf.memory.usedJSHeapSize / (1024 * 1024));
  }
  return null;
}

async function getCachedResponseSize(cache: Cache, req: Request): Promise<number> {
  try {
    const res = await cache.match(req);
    if (!res) return 0;
    const clHeader = res.headers.get('content-length');
    const parsed = clHeader ? Number(clHeader) : 0;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    const blob = await res.clone().blob();
    return blob.size;
  } catch {
    return 0;
  }
}

export async function inspectLocalTTSCacheStatus(): Promise<TTSCacheStatus> {
  let kokoroVoicesCached = false;
  let kokoroFp32Cached = false;
  let kokoroQ8Cached = false;
  let kokoroBytes = 0;
  let piperBytes = 0;
  const piperOpfsVoices: string[] = [];

  let pocketCached = false;
  let pocketBytes = 0;

  let supertonicFp16Cached = false;
  let supertonicWasmCached = false;
  let supertonicVoicesCached = 0;
  let supertonicBytes = 0;

  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys();
      if (names.includes('kokoro-voices')) {
        const voiceCache = await caches.open('kokoro-voices');
        const keys = await voiceCache.keys();
        kokoroVoicesCached = keys.length > 0;
        const sizes = await Promise.all(keys.map((req) => getCachedResponseSize(voiceCache, req)));
        kokoroBytes += sizes.reduce((acc, s) => acc + s, 0);
      }

      if (names.includes(POCKET_CACHE_NAME)) {
        const pocketCache = await caches.open(POCKET_CACHE_NAME);
        const keys = await pocketCache.keys();
        const hasMain = keys.some((req) => req.url.includes('flow_lm_main.onnx'));
        const hasFlow = keys.some((req) => req.url.includes('flow_lm_flow.onnx'));
        const hasDecoder = keys.some((req) => req.url.includes('mimi_decoder.onnx'));
        const hasVoice = keys.some((req) => req.url.includes('estelle.bin'));
        pocketCached = hasMain && hasFlow && hasDecoder && hasVoice;
        const sizes = await Promise.all(keys.map((req) => getCachedResponseSize(pocketCache, req)));
        pocketBytes = sizes.reduce((acc, s) => acc + s, 0);
      }

      if (names.includes(SUPERTONIC_VOICES_CACHE_NAME)) {
        const stVoiceCache = await caches.open(SUPERTONIC_VOICES_CACHE_NAME);
        const keys = await stVoiceCache.keys();
        supertonicVoicesCached = keys.length;
        const sizes = await Promise.all(keys.map((req) => getCachedResponseSize(stVoiceCache, req)));
        supertonicBytes += sizes.reduce((acc, s) => acc + s, 0);
      }

      if (names.includes('transformers-cache')) {
        const tfCache = await caches.open('transformers-cache');
        const keys = await tfCache.keys();

        const kokoroKeys = keys.filter((req) => req.url.includes('Kokoro-82M'));
        kokoroFp32Cached = kokoroKeys.some((req) => req.url.endsWith('/model.onnx'));
        kokoroQ8Cached = kokoroKeys.some(
          (req) => req.url.includes('model_quantized.onnx') || req.url.includes('model_q8')
        );
        const kokoroSizes = await Promise.all(
          kokoroKeys.map((req) => getCachedResponseSize(tfCache, req))
        );
        kokoroBytes += kokoroSizes.reduce((acc, s) => acc + s, 0);

        const stKeys = keys.filter((req) => req.url.includes('Supertonic-3-ONNX'));
        supertonicFp16Cached =
          stKeys.some((req) => req.url.includes('text_encoder') && req.url.includes('fp16')) &&
          stKeys.some((req) => req.url.includes('latent_denoiser') && req.url.includes('fp16')) &&
          stKeys.some((req) => req.url.includes('voice_decoder') && req.url.includes('fp16'));
        supertonicWasmCached =
          stKeys.some((req) => req.url.includes('text_encoder.onnx')) &&
          stKeys.some((req) => req.url.includes('latent_denoiser_quantized.onnx')) &&
          stKeys.some((req) => req.url.includes('voice_decoder.onnx'));
        const stSizes = await Promise.all(stKeys.map((req) => getCachedResponseSize(tfCache, req)));
        supertonicBytes += stSizes.reduce((acc, s) => acc + s, 0);
      }
    } catch {
      // Ignorar si Cache API no está accesible
    }
  }

  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const piperDir = await root.getDirectoryHandle('piper');
      for await (const [entryName, handle] of piperDir as unknown as AsyncIterable<
        [string, FileSystemHandle]
      >) {
        if (handle.kind === 'file') {
          const fileHandle = handle as FileSystemFileHandle;
          const file = await fileHandle.getFile();
          piperBytes += file.size;
          if (entryName.endsWith('.onnx') && file.size > 1024 * 1024) {
            piperOpfsVoices.push(entryName.replace('.onnx', ''));
          }
        }
      }
    } catch {
      // Directorio OPFS 'piper' aún no existe
    }
  }

  const kokoroCached = kokoroFp32Cached || kokoroQ8Cached;
  const piperCached = piperOpfsVoices.length > 0;
  const supertonicCached =
    (supertonicWasmCached || supertonicFp16Cached) && supertonicVoicesCached > 0;

  return {
    kokoroCached,
    kokoroFp32Cached,
    kokoroQ8Cached,
    kokoroVoicesCached,
    kokoroBytes,
    piperCached,
    piperOpfsVoices,
    piperBytes,
    pocketCached,
    pocketBytes,
    supertonicCached,
    supertonicFp16Cached,
    supertonicWasmCached,
    supertonicVoicesCached,
    supertonicBytes,
    totalTtsBytes: kokoroBytes + piperBytes + pocketBytes + supertonicBytes,
  };
}

export async function clearKokoroCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete('kokoro-voices');
    const names = await caches.keys();
    if (names.includes('transformers-cache')) {
      const tfCache = await caches.open('transformers-cache');
      const keys = await tfCache.keys();
      await Promise.all(
        keys.filter((req) => req.url.includes('Kokoro-82M')).map((req) => tfCache.delete(req))
      );
    }
  } catch {
    // Ignorar
  }
}

export async function clearPiperCache(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry('piper', { recursive: true });
  } catch {
    // Ignorar si no existe
  }
}

export async function clearPocketCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(POCKET_CACHE_NAME);
  } catch {
    // Ignorar
  }
}

export async function clearSupertonicCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(SUPERTONIC_VOICES_CACHE_NAME);
    const names = await caches.keys();
    if (names.includes('transformers-cache')) {
      const tfCache = await caches.open('transformers-cache');
      const keys = await tfCache.keys();
      await Promise.all(
        keys
          .filter((req) => req.url.includes('Supertonic-3-ONNX'))
          .map((req) => tfCache.delete(req))
      );
    }
  } catch {
    // Ignorar
  }
}

export async function clearLocalTTSCache(): Promise<void> {
  await Promise.all([
    clearKokoroCache(),
    clearPiperCache(),
    clearPocketCache(),
    clearSupertonicCache(),
  ]);
}

export interface TTSControllerCallbacks {
  onProgress?: (info: TTSProgressInfo) => void;
}

export class TTSController {
  private worker: Worker | null = null;
  private isBusy = false;
  private loadedProfileKey: string | null = null;
  private lastLoadStats: {
    loadTimeMs: number;
    downloadedBytes: number;
    fromCacheLikely: boolean;
    actualBackend?: TTSBackend;
    warnings: string[];
  } | null = null;

  private pendingResolve: ((value: unknown) => void) | null = null;
  private pendingReject: ((reason?: unknown) => void) | null = null;
  private activeRequestId: string | null = null;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new TTSWorker();
    }
    return this.worker;
  }

  public getIsBusy(): boolean {
    return this.isBusy;
  }

  private async runPreflightChecks(
    config: TTSEngineConfig,
    webgpuAvailable: boolean | null
  ): Promise<void> {
    if (typeof WebAssembly === 'undefined') {
      throw {
        code: 'WASM_UNSUPPORTED',
        title: 'Navegador sin soporte de WebAssembly',
        message: 'Este navegador no soporta WebAssembly, necesario para fonemizar y ejecutar TTS local.',
        recoverable: false,
        suggestedAction: 'Abre la aplicación en Chrome, Edge, Firefox o Safari actualizado.',
      } satisfies TTSAppError;
    }

    if (config.backend === 'webgpu' && webgpuAvailable === false) {
      throw {
        code: 'WEBGPU_UNAVAILABLE',
        title: 'WebGPU no disponible en este navegador',
        message: 'No se ha detectado ningún adaptador WebGPU activo.',
        recoverable: true,
        suggestedAction: 'Cambia a Kokoro WebAssembly (q8), Supertonic 3 (con respaldo WASM) o Piper WASM.',
      } satisfies TTSAppError;
    }

    const requestKey = `${config.engineId}::${config.modelId}::${config.backend}::${config.dtype}::${config.voiceId}`;
    const alreadyInMemory = this.worker !== null && this.loadedProfileKey === requestKey;

    if (!alreadyInMemory && typeof navigator !== 'undefined' && navigator.onLine === false) {
      const cache = await inspectLocalTTSCacheStatus();
      const hasEngineCached =
        config.engineId === 'piper'
          ? cache.piperOpfsVoices.includes(config.voiceId)
          : config.engineId === 'pocket'
            ? cache.pocketCached
            : config.engineId === 'supertonic'
              ? cache.supertonicCached
              : config.dtype === 'fp32'
                ? cache.kokoroFp32Cached && cache.kokoroVoicesCached
                : cache.kokoroQ8Cached && cache.kokoroVoicesCached;

      if (!hasEngineCached) {
        throw {
          code: 'OFFLINE_MODEL_MISSING',
          title: 'Sin conexión a internet para descargar el modelo',
          message:
            'Estás sin conexión y este modelo aún no está guardado por completo en la caché local.',
          recoverable: true,
          suggestedAction:
            'Conéctate una primera vez para descargarlo o cambia a un motor que figure en caché.',
        } satisfies TTSAppError;
      }
    }
  }

  public async loadModel(
    config: TTSEngineConfig,
    webgpuAvailable: boolean | null,
    callbacks?: TTSControllerCallbacks
  ): Promise<{
    loadTimeMs: number;
    downloadedBytes: number;
    fromCacheLikely: boolean;
    actualBackend?: TTSBackend;
    warnings: string[];
  }> {
    if (this.isBusy) {
      throw {
        code: 'CONCURRENT_GENERATION',
        title: 'Operación en curso',
        message: 'Ya hay una carga o generación activa. Cancélala antes de iniciar otra.',
        recoverable: true,
        suggestedAction: 'Espera a que termine o pulsa «Cancelar generación».',
      } satisfies TTSAppError;
    }

    await this.runPreflightChecks(config, webgpuAvailable);

    this.isBusy = true;
    const requestId = `load-${Date.now()}`;
    this.activeRequestId = requestId;

    try {
      const result = await this.sendWorkerRequest<{
        loadTimeMs: number;
        downloadedBytes: number;
        fromCacheLikely: boolean;
        actualBackend?: TTSBackend;
        warnings: string[];
      }>(
        {
          type: 'LOAD_MODEL',
          requestId,
          payload: config,
        },
        callbacks?.onProgress
      );
      this.lastLoadStats = result;
      this.loadedProfileKey = `${config.engineId}::${config.modelId}::${config.backend}::${config.dtype}::${config.voiceId}`;
      return result;
    } finally {
      this.isBusy = false;
      this.activeRequestId = null;
    }
  }

  public async synthesize(
    text: string,
    config: TTSEngineConfig,
    webgpuAvailable: boolean | null,
    speed = 1,
    callbacks?: TTSControllerCallbacks,
    segmentation: TTSSegmentationSettings = DEFAULT_TTS_SEGMENTATION
  ): Promise<{
    wavBlob: Blob;
    sampleRate: number;
    channels: number;
    report: TTSDiagnosticReport;
  }> {
    const trimmed = text.trim();
    if (!trimmed) {
      throw {
        code: 'EMPTY_TEXT',
        title: 'Texto vacío',
        message: 'Introduce un texto en francés antes de generar audio.',
        recoverable: true,
        suggestedAction: 'Escribe una frase o carga uno de los ejemplos de estudio.',
      } satisfies TTSAppError;
    }

    if (text.length > TTS_MAX_LONG_CHARS) {
      throw {
        code: 'TEXT_TOO_LONG',
        title: 'Límite de caracteres superado',
        message: `El texto tiene ${text.length} caracteres y supera el límite máximo de ${TTS_MAX_LONG_CHARS}.`,
        recoverable: true,
        suggestedAction: 'Divide el texto en bloques más cortos antes de generar.',
      } satisfies TTSAppError;
    }

    if (this.isBusy) {
      throw {
        code: 'CONCURRENT_GENERATION',
        title: 'Generación simultánea bloqueada',
        message: 'Ya existe una generación en curso.',
        recoverable: true,
        suggestedAction: 'Cancela la ejecución actual o espera a que finalice.',
      } satisfies TTSAppError;
    }

    await this.runPreflightChecks(config, webgpuAvailable);

    this.isBusy = true;
    const requestId = `synth-${Date.now()}`;
    this.activeRequestId = requestId;

    const loadStartStats = {
      loadTimeMs: this.lastLoadStats?.loadTimeMs ?? 0,
      downloadedBytes: this.lastLoadStats?.downloadedBytes ?? 0,
      fromCacheLikely: this.lastLoadStats?.fromCacheLikely ?? false,
      actualBackend: this.lastLoadStats?.actualBackend,
      warnings: [...(this.lastLoadStats?.warnings ?? [])],
    };

    try {
      const responsePayload = await this.sendWorkerRequest<{
        pcmBuffer: ArrayBuffer;
        sampleRate: number;
        channels: number;
        durationSeconds: number;
        generationTimeMs: number;
        segmentCount: number;
        totalPauseMs: number;
        segments: TTSTimedSegment[];
        phonemes?: string;
        warnings: string[];
      }>(
        {
          type: 'SYNTHESIZE',
          requestId,
          payload: { text: trimmed, config, speed, segmentation },
        },
        callbacks?.onProgress,
        (loadPayload) => {
          loadStartStats.loadTimeMs = loadPayload.loadTimeMs;
          loadStartStats.downloadedBytes = loadPayload.downloadedBytes;
          loadStartStats.fromCacheLikely = loadPayload.fromCacheLikely;
          loadStartStats.actualBackend = loadPayload.actualBackend;
          loadStartStats.warnings = [...loadPayload.warnings];
          this.lastLoadStats = { ...loadStartStats };
          this.loadedProfileKey = `${config.engineId}::${config.modelId}::${config.backend}::${config.dtype}::${config.voiceId}`;
        }
      );

      const pcm = new Float32Array(responsePayload.pcmBuffer);
      if (pcm.length === 0) {
        throw {
          code: 'EMPTY_AUDIO',
          title: 'Audio vacío',
          message: 'El modelo finalizó sin producir muestras PCM.',
          recoverable: true,
          suggestedAction: 'Revisa el texto en francés o prueba otro motor.',
        } satisfies TTSAppError;
      }

      callbacks?.onProgress?.({
        stage: 'encoding',
        message: 'Codificando muestras PCM a formato WAV…',
        progress: 98,
      });

      const wavBlob = encodePcmToWav(
        pcm,
        responsePayload.sampleRate,
        responsePayload.channels
      );

      const generationSec = responsePayload.generationTimeMs / 1000;
      const durationSec = responsePayload.durationSeconds;
      const realTimeFactor = durationSec > 0 ? generationSec / durationSec : 0;
      const { browser, os } = getBrowserAndOSInfo();

      const report: TTSDiagnosticReport = {
        browser,
        os,
        webgpuAvailable: Boolean(webgpuAvailable),
        engineId: config.engineId,
        modelId: config.modelId,
        voiceId: config.voiceId,
        backend: loadStartStats.actualBackend ?? config.backend,
        downloadedBytes: loadStartStats.downloadedBytes,
        fromCacheLikely: loadStartStats.fromCacheLikely,
        loadTimeMs: loadStartStats.loadTimeMs,
        generationTimeMs: responsePayload.generationTimeMs,
        audioDurationSeconds: durationSec,
        segmentCount: responsePayload.segmentCount,
        totalPauseMs: responsePayload.totalPauseMs,
        segments: responsePayload.segments,
        realTimeFactor,
        approxMemoryMB: getApproxMemoryMB(),
        phonemes: responsePayload.phonemes,
        warnings: [...loadStartStats.warnings, ...responsePayload.warnings],
      };

      return {
        wavBlob,
        sampleRate: responsePayload.sampleRate,
        channels: responsePayload.channels,
        report,
      };
    } finally {
      this.isBusy = false;
      this.activeRequestId = null;
    }
  }

  public async cancel(): Promise<void> {
    if (!this.worker) return;

    try {
      this.worker.postMessage({ type: 'CANCEL', requestId: this.activeRequestId ?? undefined });
    } catch {
      // Ignorar
    }

    this.worker.terminate();
    this.worker = null;
    this.loadedProfileKey = null;
    this.lastLoadStats = null;
    this.isBusy = false;
    this.activeRequestId = null;

    if (this.pendingReject) {
      const reject = this.pendingReject;
      this.pendingResolve = null;
      this.pendingReject = null;
      reject({
        code: 'CANCELLED',
        title: 'Generación cancelada',
        message: 'La generación se detuvo y el Web Worker fue reiniciado limpiamente.',
        recoverable: true,
        suggestedAction: 'Tu texto se ha conservado intacto; puedes intentarlo de nuevo cuando quieras.',
      } satisfies TTSAppError);
    }
  }

  public async dispose(): Promise<void> {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'DISPOSE' } satisfies TTSWorkerRequest);
      } catch {
        // Ignorar
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.loadedProfileKey = null;
    this.lastLoadStats = null;
    this.isBusy = false;
    this.activeRequestId = null;
    this.pendingResolve = null;
    this.pendingReject = null;
  }

  private sendWorkerRequest<T>(
    request: TTSWorkerRequest,
    onProgress?: (info: TTSProgressInfo) => void,
    onModelReadyDuringSynth?: (info: {
      loadTimeMs: number;
      downloadedBytes: number;
      fromCacheLikely: boolean;
      actualBackend?: TTSBackend;
      warnings: string[];
    }) => void
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const worker = this.ensureWorker();
      this.pendingResolve = resolve as (value: unknown) => void;
      this.pendingReject = reject;

      const cleanup = () => {
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
        if (this.pendingResolve === (resolve as (value: unknown) => void)) {
          this.pendingResolve = null;
          this.pendingReject = null;
        }
      };

      const handleMessage = (event: MessageEvent<TTSWorkerResponse>) => {
        const msg = event.data;
        if (!msg) return;
        if (msg.requestId && 'requestId' in request && msg.requestId !== request.requestId) {
          return;
        }

        if (msg.type === 'MODEL_PROGRESS' || msg.type === 'SYNTHESIS_PROGRESS') {
          onProgress?.(msg.payload);
          return;
        }

        if (msg.type === 'MODEL_READY') {
          if (request.type === 'LOAD_MODEL') {
            cleanup();
            resolve(msg.payload as T);
          } else {
            onModelReadyDuringSynth?.(msg.payload);
          }
          return;
        }

        if (msg.type === 'SYNTHESIS_COMPLETE') {
          cleanup();
          resolve(msg.payload as T);
          return;
        }

        if (msg.type === 'CANCELLED') {
          cleanup();
          reject({
            code: 'CANCELLED',
            title: 'Generación cancelada',
            message: 'La operación se detuvo correctamente.',
            recoverable: true,
            suggestedAction: 'Tu texto se ha conservado; puedes volver a intentarlo cuando quieras.',
          } satisfies TTSAppError);
          return;
        }

        if (msg.type === 'ERROR') {
          cleanup();
          reject(msg.payload);
        }
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        this.worker?.terminate();
        this.worker = null;
        this.loadedProfileKey = null;
        this.lastLoadStats = null;
        reject({
          code: 'WORKER_CRASHED',
          title: 'El Web Worker de voz se detuvo inesperadamente',
          message: err.message || 'Fallo interno en tiempo de ejecución del Worker.',
          recoverable: true,
          suggestedAction:
            'El Worker se reiniciará automáticamente en el próximo intento. Si usabas WebGPU, prueba Kokoro WASM o Piper.',
        } satisfies TTSAppError);
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.postMessage(request);
    });
  }
}
