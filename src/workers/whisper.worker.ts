/// <reference lib="webworker" />
import {
  env,
  LogLevel,
  pipeline,
  Tensor,
  WhisperTextStreamer,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';
import ortAsyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortAsyncifyMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { WHISPER_MODELS } from '../constants/models';
import type {
  ActiveBackend,
  DevicePreference,
  DiagnosticLogEntry,
  PcmSignalStats,
  TranscriptChunk,
  WebGpuAdapterSummary,
  WhisperModelId,
} from '../types/transcription';

type WhisperTokenizerArg = ConstructorParameters<typeof WhisperTextStreamer>[0];
type GPUAdapterWithDetails = GPUAdapter & {
  isFallbackAdapter?: boolean;
  info?: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  };
};

interface GPUUncapturedErrorEventLike extends Event {
  readonly error?: {
    message?: string;
    constructor?: { name?: string };
  };
}

interface GPUDeviceLostInfoLike {
  readonly reason?: string;
  readonly message?: string;
}

interface GPUDeviceWithEvents {
  addEventListener?: (
    type: string,
    listener: (event: GPUUncapturedErrorEventLike) => void
  ) => void;
  removeEventListener?: (
    type: string,
    listener: (event: GPUUncapturedErrorEventLike) => void
  ) => void;
  lost?: Promise<GPUDeviceLostInfoLike>;
}

interface WhisperTokenizerInstance {
  timestamp_begin: number;
  decode: (tokens: bigint[], options?: { skip_special_tokens?: boolean }) => string;
  _decode_asr: (
    sequences: Array<{
      tokens: bigint[];
      stride: number[];
    }>,
    options?: {
      return_timestamps?: boolean;
      time_precision?: number;
      force_full_sequences?: boolean;
    }
  ) => unknown;
}

interface WhisperFeatureProcessor {
  (audio: Float32Array): Promise<{ input_features?: Tensor }>;
  tokenizer?: unknown;
  feature_extractor?: {
    config?: {
      sampling_rate?: number;
      hop_length?: number;
    };
  };
}

interface TranscribeRequest {
  id: string;
  action: 'transcribe';
  pcmBuffer: ArrayBuffer;
  pcmStats?: PcmSignalStats;
  modelId: WhisperModelId;
  language: string;
  devicePreference: DevicePreference;
  includeTimestamps: boolean;
  durationSeconds: number;
}

interface DiagnoseRequest {
  id: string;
  action: 'diagnose';
  modelId: WhisperModelId;
}

interface PrepareModelRequest {
  id: string;
  action: 'prepare-model';
  modelId: WhisperModelId;
  devicePreference: DevicePreference;
}

interface TranslateChunkRequest {
  id: string;
  action: 'translate-chunk';
  pcmBuffer: ArrayBuffer;
  modelId: WhisperModelId;
  sourceLanguage: string;
  devicePreference: DevicePreference;
}

type WorkerRequest =
  | TranscribeRequest
  | DiagnoseRequest
  | PrepareModelRequest
  | TranslateChunkRequest;

interface WebGPUCheckResult {
  available: boolean;
  reason: string | null;
  adapter: GPUAdapterWithDetails | null;
  summary: WebGpuAdapterSummary | null;
}

interface ChunkWindow {
  offset: number;
  end: number;
  isFirst: boolean;
  isLast: boolean;
}

const CHUNK_LENGTH_S = 30;
const STRIDE_LENGTH_S = 5;
const MAX_DIAGNOSTIC_LOGS = 40;

let cachedPipeline: AutomaticSpeechRecognitionPipeline | null = null;
let cachedKey: string | null = null;
let activeOperation: { id: string; action: WorkerRequest['action'] } | null = null;

function createLogger(
  requestId: string,
  streamLogsToMain: boolean
): {
  entries: DiagnosticLogEntry[];
  push: (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ) => void;
} {
  const entries: DiagnosticLogEntry[] = [];
  const push = (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ): void => {
    const clean = message.trim();
    if (!clean) return;
    const entry: DiagnosticLogEntry = {
      timestamp: Date.now(),
      level,
      source,
      message: clean.slice(0, 400),
    };
    entries.push(entry);
    if (entries.length > MAX_DIAGNOSTIC_LOGS) {
      entries.shift();
    }
    if (streamLogsToMain) {
      self.postMessage({
        type: 'diagnostic-log',
        id: requestId,
        entry,
      });
    }
  };
  return { entries, push };
}

function formatUnknownArgs(args: unknown[]): string {
  return args
    .map((item) => {
      if (item instanceof Error) return item.message;
      if (typeof item === 'string') return item;
      try {
        return JSON.stringify(item);
      } catch {
        return String(item);
      }
    })
    .join(' ')
    .trim();
}

function isRelevantOrtOrGpuMessage(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('onnx') ||
    lower.includes('ort') ||
    lower.includes('webgpu') ||
    lower.includes('wgsl') ||
    lower.includes('shader') ||
    lower.includes('gpu') ||
    lower.includes('wasm') ||
    lower.includes('session') ||
    lower.includes('whisper') ||
    lower.includes('buffer') ||
    lower.includes('adapter') ||
    lower.includes('failed') ||
    lower.includes('error')
  );
}

async function withConsoleCapture<T>(
  pushLog: (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ) => void,
  fn: () => Promise<T>
): Promise<T> {
  const origWarn = console.warn;
  const origError = console.error;

  console.warn = (...args: unknown[]) => {
    const text = formatUnknownArgs(args);
    if (text && isRelevantOrtOrGpuMessage(text)) {
      pushLog('warn', 'ort', text);
    }
    origWarn.apply(console, args);
  };

  console.error = (...args: unknown[]) => {
    const text = formatUnknownArgs(args);
    if (text && isRelevantOrtOrGpuMessage(text)) {
      pushLog('error', 'ort', text);
    }
    origError.apply(console, args);
  };

  try {
    return await fn();
  } finally {
    console.warn = origWarn;
    console.error = origError;
  }
}

function configureLocalOnnxRuntime(
  adapter?: GPUAdapterWithDetails | null,
  verboseOrt = false
): void {
  env.allowLocalModels = false;
  env.logLevel = verboseOrt ? LogLevel.INFO : LogLevel.WARNING;

  const onnxEnv = env.backends?.onnx;
  if (!onnxEnv) return;

  if (onnxEnv.wasm) {
    onnxEnv.wasm.wasmPaths = {
      wasm: ortAsyncifyWasmUrl,
      mjs: ortAsyncifyMjsUrl,
    };
    onnxEnv.wasm.proxy = false;
    const isolated = typeof self !== 'undefined' && Boolean(self.crossOriginIsolated);
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
    onnxEnv.wasm.numThreads = !isolated
      ? 1
      : isMobile
        ? Math.min(2, Math.max(1, cores))
        : cores <= 4
          ? Math.min(2, Math.max(1, cores))
          : Math.min(4, cores - 1);
  }

  if (adapter && onnxEnv.webgpu) {
    onnxEnv.webgpu.adapter = adapter;
  }
}

function isWhisperTokenizer(tok: unknown): tok is WhisperTokenizerArg & WhisperTokenizerInstance {
  return Boolean(
    tok &&
      (typeof tok === 'object' || typeof tok === 'function') &&
      'timestamp_begin' in tok &&
      'decode' in tok &&
      typeof (tok as { decode?: unknown }).decode === 'function' &&
      '_decode_asr' in tok &&
      typeof (tok as { _decode_asr?: unknown })._decode_asr === 'function'
  );
}

function isCallableProcessor(proc: unknown): proc is WhisperFeatureProcessor {
  return typeof proc === 'function';
}

function summarizeAdapter(adapter: GPUAdapterWithDetails): WebGpuAdapterSummary {
  const info = adapter.info ?? {};
  return {
    vendor: info.vendor || 'desconocido',
    architecture: info.architecture || 'desconocida',
    device: info.device || 'GPU WebGPU',
    description: info.description || '',
    isFallbackAdapter: Boolean(adapter.isFallbackAdapter),
    hasShaderF16: adapter.features.has('shader-f16'),
    maxBufferSize: adapter.limits.maxBufferSize,
    maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
  };
}

async function checkWebGPUAvailability(): Promise<WebGPUCheckResult> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return {
      available: false,
      reason: 'Este navegador no expone WebGPU; ejecutando en WebAssembly.',
      adapter: null,
      summary: null,
    };
  }

  try {
    let adapter = (await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    })) as GPUAdapterWithDetails | null;

    if (!adapter) {
      adapter = (await navigator.gpu.requestAdapter()) as GPUAdapterWithDetails | null;
    }

    if (!adapter) {
      return {
        available: false,
        reason: 'No se detectó adaptador WebGPU activo; ejecutando en WebAssembly.',
        adapter: null,
        summary: null,
      };
    }

    const summary = summarizeAdapter(adapter);

    if (adapter.isFallbackAdapter) {
      return {
        available: false,
        reason:
          'Solo se detectó WebGPU emulado por software; usando WebAssembly para evitar bloqueos.',
        adapter,
        summary,
      };
    }

    return {
      available: true,
      reason: null,
      adapter,
      summary,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Error desconocido';
    return {
      available: false,
      reason: `No se pudo consultar el adaptador WebGPU (${detail}); ejecutando en WebAssembly.`,
      adapter: null,
      summary: null,
    };
  }
}

async function resolveBackend(
  preference: DevicePreference
): Promise<{
  backend: ActiveBackend;
  fallbackNotice: string | null;
  adapter: GPUAdapterWithDetails | null;
  summary: WebGpuAdapterSummary | null;
}> {
  if (preference === 'wasm') {
    return { backend: 'wasm', fallbackNotice: null, adapter: null, summary: null };
  }

  const probe = await checkWebGPUAvailability();
  if (preference === 'webgpu') {
    if (!probe.available) {
      throw new Error(
        probe.reason ||
          'WebGPU no está disponible en este navegador o dispositivo. Selecciona «Automático» o «WebAssembly».'
      );
    }
    return {
      backend: 'webgpu',
      fallbackNotice: null,
      adapter: probe.adapter,
      summary: probe.summary,
    };
  }

  if (probe.available) {
    return {
      backend: 'webgpu',
      fallbackNotice: null,
      adapter: probe.adapter,
      summary: probe.summary,
    };
  }

  return {
    backend: 'wasm',
    fallbackNotice: probe.reason,
    adapter: null,
    summary: probe.summary,
  };
}

function postStage(
  id: string,
  stage: 'loading_model' | 'transcribing',
  substageLabel: string,
  backend: ActiveBackend,
  message: string,
  fallbackNotice?: string | null
): void {
  self.postMessage({
    type: 'stage',
    id,
    stage,
    substageLabel,
    backend,
    message,
    ...(fallbackNotice !== undefined ? { fallbackNotice } : {}),
  });
}

async function attachWebGpuErrorMonitor(
  pushLog: (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ) => void
): Promise<{
  fatalPromise: Promise<never>;
  cleanup: () => void;
}> {
  let rejectFatal: ((err: Error) => void) | null = null;
  const fatalPromise = new Promise<never>((_resolve, reject) => {
    rejectFatal = reject;
  });

  let activeDevice: GPUDeviceWithEvents | null = null;
  let errorListener: ((event: GPUUncapturedErrorEventLike) => void) | null = null;
  let disposed = false;

  try {
    const devicePromise = env.backends?.onnx?.webgpu?.device;
    if (devicePromise) {
      const device = (await devicePromise) as GPUDeviceWithEvents | undefined;
      if (device && !disposed) {
        activeDevice = device;
        errorListener = (event: GPUUncapturedErrorEventLike) => {
          const errName = event.error?.constructor?.name || 'GPUError';
          const errMsg = event.error?.message || 'Error WebGPU no capturado';
          const formatted = `${errName}: ${errMsg}`;
          pushLog('error', 'webgpu', formatted);
          if (rejectFatal) {
            rejectFatal(new Error(`Fallo de WebGPU durante inferencia (${formatted}).`));
            rejectFatal = null;
          }
        };
        device.addEventListener?.('uncapturederror', errorListener);

        if (device.lost) {
          void device.lost.then((lostInfo) => {
            if (disposed || lostInfo?.reason === 'destroyed') return;
            const lostMsg = lostInfo?.message || lostInfo?.reason || 'dispositivo perdido';
            pushLog('error', 'webgpu', `GPUDevice perdido: ${lostMsg}`);
            if (rejectFatal) {
              rejectFatal(new Error(`WebGPU perdió el dispositivo gráfico (${lostMsg}).`));
              rejectFatal = null;
            }
          });
        }
      }
    }
  } catch {
    // Si ORT aún no ha inicializado device, no bloquear ejecución
  }

  return {
    fatalPromise,
    cleanup: () => {
      disposed = true;
      rejectFatal = null;
      if (activeDevice && errorListener) {
        activeDevice.removeEventListener?.('uncapturederror', errorListener);
      }
    },
  };
}

async function getTranscriber(
  modelId: WhisperModelId,
  backend: ActiveBackend,
  requestId: string,
  adapter: GPUAdapterWithDetails | null,
  pushLog: (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ) => void,
  emitUiProgress = true
): Promise<AutomaticSpeechRecognitionPipeline> {
  const key = `${modelId}::${backend}`;
  if (cachedPipeline && cachedKey === key) {
    if (emitUiProgress) {
      postStage(
        requestId,
        'loading_model',
        'Reutilizando sesión Whisper en caché',
        backend,
        backend === 'webgpu'
          ? 'Modelo Whisper WebGPU listo en memoria.'
          : 'Modelo Whisper WebAssembly listo en memoria.'
      );
    }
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

  configureLocalOnnxRuntime(adapter, !emitUiProgress);

  const modelSpec = WHISPER_MODELS.find((m) => m.id === modelId);
  const dtype =
    backend === 'webgpu'
      ? modelSpec?.webgpuDtype ?? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
      : modelSpec?.wasmDtype ?? 'q8';

  pushLog(
    'info',
    'whisper',
    `Cargando ${modelId} en ${backend} (dtype=${JSON.stringify(dtype)})`
  );

  if (emitUiProgress) {
    postStage(
      requestId,
      'loading_model',
      'Descargando / verificando pesos del modelo',
      backend,
      backend === 'webgpu'
        ? 'Cargando modelo Whisper ONNX con aceleración WebGPU…'
        : 'Cargando modelo Whisper ONNX en WebAssembly (CPU)…'
    );
  }

  const trackedFiles = new Map<string, string>();
  let announcedSessionCompile = false;

  const loaded = await withConsoleCapture(pushLog, () =>
    pipeline('automatic-speech-recognition', modelId, {
      device: backend,
      dtype,
      progress_callback: (info: {
        status?: string;
        file?: string;
        progress?: number;
        loaded?: number;
        total?: number;
      }) => {
        if (!emitUiProgress || info.status === 'progress_total' || !info.file) {
          return;
        }
        const fileName = info.file;
        const status = info.status || 'progress';
        trackedFiles.set(fileName, status);

        self.postMessage({
          type: 'model-progress',
          id: requestId,
          file: fileName,
          status,
          progress: typeof info.progress === 'number' ? info.progress : 0,
          loaded: info.loaded,
          total: info.total,
        });

        if (!announcedSessionCompile && trackedFiles.size > 0) {
          const allDone = Array.from(trackedFiles.values()).every(
            (st) => st === 'done' || st === 'ready'
          );
          if (allDone) {
            announcedSessionCompile = true;
            postStage(
              requestId,
              'loading_model',
              backend === 'webgpu'
                ? 'Compilando sesión ONNX en WebGPU'
                : 'Inicializando sesión ONNX en WebAssembly',
              backend,
              backend === 'webgpu'
                ? 'Archivos listos; creando sesión Whisper en WebGPU…'
                : 'Archivos listos; inicializando sesión Whisper en WebAssembly…'
            );
          }
        }
      },
    })
  );

  cachedPipeline = loaded;
  cachedKey = key;
  pushLog('info', 'whisper', `Sesiones ONNX inicializadas correctamente en ${backend}.`);
  return loaded;
}

function buildChunkWindows(totalSamples: number, samplingRate: number): ChunkWindow[] {
  const windowSamples = samplingRate * CHUNK_LENGTH_S;
  const strideSamples = samplingRate * STRIDE_LENGTH_S;
  const jumpSamples = windowSamples - 2 * strideSamples;

  if (totalSamples <= windowSamples) {
    return [{ offset: 0, end: totalSamples, isFirst: true, isLast: true }];
  }

  const windows: ChunkWindow[] = [];
  let offset = 0;

  while (true) {
    const end = Math.min(offset + windowSamples, totalSamples);
    const isFirst = offset === 0;
    const isLast = offset + windowSamples >= totalSamples;
    windows.push({ offset, end, isFirst, isLast });
    if (isLast) break;
    offset += jumpSamples;
  }

  return windows;
}

function extractTokenIdsFromGenerateOutput(output: unknown): bigint[] {
  if (output instanceof Tensor) {
    const rawList: unknown = output.tolist();
    if (Array.isArray(rawList) && rawList.length > 0) {
      const firstRow: unknown = Array.isArray(rawList[0]) ? rawList[0] : rawList;
      if (Array.isArray(firstRow)) {
        return firstRow.map((v) => (typeof v === 'bigint' ? v : BigInt(Number(v))));
      }
    }
  }

  if (output && typeof output === 'object' && 'sequences' in output) {
    const seq = (output as { sequences?: unknown }).sequences;
    return extractTokenIdsFromGenerateOutput(seq);
  }

  return [];
}

async function extractInputFeatures(
  processor: WhisperFeatureProcessor,
  audioSlice: Float32Array,
  pushLog: (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ) => void
): Promise<Tensor> {
  const rawResult: unknown = await withConsoleCapture<unknown>(pushLog, () =>
    Promise.resolve(processor(audioSlice))
  );
  if (
    rawResult &&
    typeof rawResult === 'object' &&
    'input_features' in rawResult &&
    (rawResult as { input_features?: unknown }).input_features instanceof Tensor
  ) {
    return (rawResult as { input_features: Tensor }).input_features;
  }
  throw new Error('WhisperFeatureExtractor no devolvió input_features válidos.');
}

interface DecodedAsrChunkRaw {
  timestamp?: Array<number | null>;
  text?: string;
}

function decodeSequencesSafely(
  tokenizer: WhisperTokenizerInstance,
  sequences: Array<{ tokens: bigint[]; stride: number[] }>,
  timePrecision: number,
  includeTimestamps: boolean
): { text: string; chunks: DecodedAsrChunkRaw[] } {
  if (sequences.length === 0) {
    return { text: '', chunks: [] };
  }

  const decoded = tokenizer._decode_asr(sequences, {
    time_precision: timePrecision,
    return_timestamps: includeTimestamps,
    force_full_sequences: false,
  });

  if (!Array.isArray(decoded)) {
    return { text: '', chunks: [] };
  }

  const text = typeof decoded[0] === 'string' ? decoded[0].trim() : '';
  const optional = decoded[1];
  const chunks =
    optional &&
    typeof optional === 'object' &&
    'chunks' in optional &&
    Array.isArray((optional as { chunks?: unknown }).chunks)
      ? ((optional as { chunks: DecodedAsrChunkRaw[] }).chunks ?? [])
      : [];

  return { text, chunks };
}

function yieldToWorkerLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function inspectWhisperCacheStats(): Promise<{ files: number; bytes: number }> {
  if (typeof caches === 'undefined') {
    return { files: 0, bytes: 0 };
  }
  try {
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    let files = 0;
    let bytes = 0;
    for (const req of keys) {
      const url = req.url.toLowerCase();
      if (!url.includes('whisper') && !url.includes('ort-wasm')) continue;
      files += 1;
      const res = await cache.match(req);
      if (res) {
        const lenHeader = res.headers.get('content-length');
        const parsed = lenHeader ? Number(lenHeader) : NaN;
        if (Number.isFinite(parsed) && parsed > 0) {
          bytes += parsed;
        } else {
          const buf = await res.clone().arrayBuffer();
          bytes += buf.byteLength;
        }
      }
    }
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

function createSyntheticTestAudio(): Float32Array {
  const sampleRate = 16000;
  const samples = new Float32Array(sampleRate);
  for (let i = 0; i < sampleRate; i++) {
    const t = i / sampleRate;
    const envelope = Math.sin(Math.PI * t);
    samples[i] =
      envelope *
      0.18 *
      (Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 440 * t));
  }
  return samples;
}

async function runSingleSecondProbe(
  modelId: WhisperModelId,
  backend: ActiveBackend,
  requestId: string,
  adapter: GPUAdapterWithDetails | null,
  pushLog: (
    level: DiagnosticLogEntry['level'],
    source: DiagnosticLogEntry['source'],
    message: string
  ) => void
): Promise<{ elapsedMs: number; text: string }> {
  const t0 = performance.now();
  const transcriber = await getTranscriber(modelId, backend, requestId, adapter, pushLog, false);
  const processor = transcriber.processor;
  if (!isCallableProcessor(processor)) {
    throw new Error('El procesador de características de Whisper no está disponible.');
  }

  const testAudio = createSyntheticTestAudio();
  const gpuMonitor =
    backend === 'webgpu'
      ? await attachWebGpuErrorMonitor(pushLog)
      : { fatalPromise: new Promise<never>(() => {}), cleanup: () => {} };

  try {
    const inputFeatures = await extractInputFeatures(processor, testAudio, pushLog);

    const generatePromise = withConsoleCapture(pushLog, () =>
      transcriber.model.generate({
        inputs: inputFeatures,
        task: 'transcribe',
        return_timestamps: false,
        num_frames: 100,
        max_new_tokens: 16,
      })
    );

    let output: unknown;
    try {
      output =
        backend === 'webgpu'
          ? await Promise.race([generatePromise, gpuMonitor.fatalPromise])
          : await generatePromise;
    } finally {
      inputFeatures.dispose();
    }
    const tokenIds = extractTokenIdsFromGenerateOutput(output);
    const decoded = transcriber.tokenizer
      ? transcriber.tokenizer.decode(tokenIds, { skip_special_tokens: true }).trim()
      : '';

    return {
      elapsedMs: Math.round(performance.now() - t0),
      text: decoded,
    };
  } finally {
    gpuMonitor.cleanup();
  }
}

async function handleDiagnose(msg: DiagnoseRequest): Promise<void> {
  const { id, modelId } = msg;
  const logger = createLogger(id, false);
  const gpuProbe = await checkWebGPUAvailability();
  const cacheStats = await inspectWhisperCacheStats();

  if (gpuProbe.summary) {
    logger.push(
      'info',
      'webgpu',
      `Adaptador: ${gpuProbe.summary.vendor} / ${gpuProbe.summary.architecture} (${gpuProbe.summary.device}), shader-f16=${gpuProbe.summary.hasShaderF16}, fallback=${gpuProbe.summary.isFallbackAdapter}`
    );
  } else if (gpuProbe.reason) {
    logger.push('warn', 'webgpu', gpuProbe.reason);
  }

  let webgpuProbeMs: number | null = null;
  let webgpuProbeError: string | null = null;
  let webgpuProbeText: string | null = null;

  if (gpuProbe.available && gpuProbe.adapter) {
    try {
      const res = await runSingleSecondProbe(
        modelId,
        'webgpu',
        id,
        gpuProbe.adapter,
        logger.push
      );
      webgpuProbeMs = res.elapsedMs;
      webgpuProbeText = res.text;
      logger.push('info', 'webgpu', `Micro-prueba WebGPU completada en ${res.elapsedMs} ms.`);
    } catch (err) {
      webgpuProbeError = err instanceof Error ? err.message : String(err);
      logger.push('error', 'webgpu', `Fallo en micro-prueba WebGPU: ${webgpuProbeError}`);
    }
  } else {
    webgpuProbeError = gpuProbe.reason || 'Adaptador WebGPU no disponible.';
  }

  let wasmProbeMs: number | null = null;
  let wasmProbeError: string | null = null;
  let wasmProbeText: string | null = null;

  try {
    const res = await runSingleSecondProbe(modelId, 'wasm', id, null, logger.push);
    wasmProbeMs = res.elapsedMs;
    wasmProbeText = res.text;
    logger.push('info', 'whisper', `Micro-prueba WebAssembly completada en ${res.elapsedMs} ms.`);
  } catch (err) {
    wasmProbeError = err instanceof Error ? err.message : String(err);
    logger.push('error', 'whisper', `Fallo en micro-prueba WebAssembly: ${wasmProbeError}`);
  }

  self.postMessage({
    type: 'diagnose-result',
    id,
    report: {
      checkedAt: Date.now(),
      modelId,
      crossOriginIsolated: typeof self !== 'undefined' ? Boolean(self.crossOriginIsolated) : false,
      hardwareConcurrency:
        typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1,
      swRegistrations: 0,
      whisperCacheFiles: cacheStats.files,
      whisperCacheBytes: cacheStats.bytes,
      webgpuSupported: gpuProbe.available,
      webgpuAdapter: gpuProbe.summary,
      webgpuProbeMs,
      webgpuProbeError,
      webgpuProbeText,
      wasmProbeMs,
      wasmProbeError,
      wasmProbeText,
      logs: logger.entries,
    },
  });
}

async function handleTranscribe(msg: TranscribeRequest): Promise<void> {
  const {
    id,
    pcmBuffer,
    pcmStats,
    modelId,
    language,
    devicePreference,
    includeTimestamps,
    durationSeconds,
  } = msg;

  const startedAt = performance.now();
  const logger = createLogger(id, true);
  let currentStage: 'loading_model' | 'transcribing' = 'loading_model';
  let currentSubstage = 'Comprobando motor de ejecución';
  let currentBackend: ActiveBackend = devicePreference === 'wasm' ? 'wasm' : 'webgpu';
  let gpuCleanup: (() => void) | null = null;

  try {
    if (!(pcmBuffer instanceof ArrayBuffer) || pcmBuffer.byteLength < 4 || pcmBuffer.byteLength % 4 !== 0) {
      throw new Error('El flujo de audio PCM recibido de FFmpeg está vacío o no es válido.');
    }

    const audio = new Float32Array(pcmBuffer);
    if (audio.length === 0) {
      throw new Error('No se encontraron muestras de audio válidas para transcribir.');
    }

    if (pcmStats) {
      logger.push(
        'info',
        'ffmpeg',
        `PCM válido: ${pcmStats.sampleCount} muestras (${pcmStats.durationSeconds.toFixed(1)} s), pico=${pcmStats.peakAmplitude.toFixed(3)}, RMS=${pcmStats.rms.toFixed(4)}`
      );
    }

    const resolved = await resolveBackend(devicePreference);
    currentBackend = resolved.backend;

    if (resolved.summary) {
      logger.push(
        'info',
        'webgpu',
        `GPU detectada: ${resolved.summary.vendor} (${resolved.summary.architecture}), shader-f16=${resolved.summary.hasShaderF16}, maxBuffer=${Math.round(resolved.summary.maxBufferSize / (1024 * 1024))} MB`
      );
    }

    if (resolved.fallbackNotice) {
      logger.push('warn', 'webgpu', resolved.fallbackNotice);
      postStage(
        id,
        'loading_model',
        'Respaldo automático a WebAssembly',
        'wasm',
        'Iniciando Whisper en WebAssembly (CPU)…',
        resolved.fallbackNotice
      );
    }

    currentSubstage =
      currentBackend === 'webgpu'
        ? 'Cargando modelo e inicializando WebGPU'
        : 'Cargando modelo e inicializando WebAssembly';

    const transcriber = await getTranscriber(
      modelId,
      currentBackend,
      id,
      resolved.adapter,
      logger.push,
      true
    );

    const effectiveBackend: ActiveBackend = cachedKey?.endsWith('::webgpu') ? 'webgpu' : 'wasm';
    currentBackend = effectiveBackend;

    const processor = transcriber.processor;
    if (!isCallableProcessor(processor)) {
      throw new Error('El extractor de características de Whisper no pudo inicializarse.');
    }
    const candidateTokenizer: unknown = transcriber.tokenizer ?? processor.tokenizer;
    if (!isWhisperTokenizer(candidateTokenizer)) {
      throw new Error('El tokenizador de Whisper no está disponible en la sesión.');
    }
    const tokenizer = candidateTokenizer;

    const samplingRate = processor.feature_extractor?.config?.sampling_rate ?? 16000;
    const hopLength = processor.feature_extractor?.config?.hop_length ?? 160;
    const maxSourcePositions =
      typeof transcriber.model.config === 'object' &&
      transcriber.model.config &&
      'max_source_positions' in transcriber.model.config &&
      typeof (transcriber.model.config as { max_source_positions?: unknown }).max_source_positions ===
        'number'
        ? (transcriber.model.config as { max_source_positions: number }).max_source_positions
        : 1500;

    const timePrecision = CHUNK_LENGTH_S / maxSourcePositions;
    const audioSeconds = durationSeconds > 0 ? durationSeconds : audio.length / samplingRate;
    const windows = buildChunkWindows(audio.length, samplingRate);
    const totalChunks = windows.length;

    const gpuMonitor =
      effectiveBackend === 'webgpu'
        ? await attachWebGpuErrorMonitor(logger.push)
        : { fatalPromise: new Promise<never>(() => {}), cleanup: () => {} };
    gpuCleanup = gpuMonitor.cleanup;

    currentStage = 'transcribing';
    currentSubstage = `Iniciando inferencia por ventanas (0/${totalChunks} fragmentos)`;
    postStage(
      id,
      'transcribing',
      currentSubstage,
      effectiveBackend,
      `Transcribiendo ${totalChunks} ${totalChunks === 1 ? 'fragmento' : 'fragmentos'} en ${
        effectiveBackend === 'webgpu' ? 'WebGPU' : 'WebAssembly (CPU)'
      }…`
    );

    const decodedSequences: Array<{ tokens: bigint[]; stride: number[] }> = [];
    let accumulatedPreview = '';

    for (let i = 0; i < totalChunks; i++) {
      const win = windows[i];
      const chunkIndex = i + 1;
      const basePct = Math.round((i / totalChunks) * 95);

      await yieldToWorkerLoop();

      const melLabel = `Extrayendo espectrograma (${chunkIndex}/${totalChunks})`;
      currentSubstage = melLabel;
      self.postMessage({
        type: 'transcribe-progress',
        id,
        substageLabel: melLabel,
        progress: basePct,
        previewText: accumulatedPreview,
        currentChunk: chunkIndex,
        totalChunks,
      });

      const subarr = audio.subarray(win.offset, win.end);
      const inputFeatures = await extractInputFeatures(processor, subarr, logger.push);

      const inferLabel =
        chunkIndex === 1 && effectiveBackend === 'webgpu'
          ? `Compilando shaders WebGPU y transcribiendo (1/${totalChunks})`
          : `Ejecutando Whisper (${chunkIndex}/${totalChunks})`;
      currentSubstage = inferLabel;
      self.postMessage({
        type: 'transcribe-progress',
        id,
        substageLabel: inferLabel,
        progress: Math.min(96, basePct + Math.round(45 / totalChunks)),
        previewText: accumulatedPreview,
        currentChunk: chunkIndex,
        totalChunks,
      });

      let chunkLiveText = '';
      let streamer: WhisperTextStreamer | undefined;
      try {
        streamer = new WhisperTextStreamer(tokenizer, {
          time_precision: timePrecision,
          skip_prompt: true,
          skip_special_tokens: true,
          callback_function: (piece: string) => {
            if (!piece) return;
            chunkLiveText += piece;
            const liveMerged = accumulatedPreview
              ? `${accumulatedPreview} ${chunkLiveText.trim()}`.trim()
              : chunkLiveText.trim();
            self.postMessage({
              type: 'transcribe-progress',
              id,
              substageLabel: inferLabel,
              progress: Math.min(97, basePct + Math.round(65 / totalChunks)),
              previewText: liveMerged,
              currentChunk: chunkIndex,
              totalChunks,
            });
          },
        });
      } catch {
        streamer = undefined;
      }

      const chunkStartMs = performance.now();
      const generatePromise = withConsoleCapture(logger.push, () =>
        transcriber.model.generate({
          inputs: inputFeatures,
          task: 'transcribe',
          language: language === 'auto' ? undefined : language,
          return_timestamps: includeTimestamps,
          num_frames: Math.floor(subarr.length / hopLength),
          max_new_tokens: 384,
          ...(streamer ? { streamer } : {}),
        })
      );

      let output: unknown;
      try {
        output =
          effectiveBackend === 'webgpu'
            ? await Promise.race([generatePromise, gpuMonitor.fatalPromise])
            : await generatePromise;
      } finally {
        inputFeatures.dispose();
      }

      const chunkElapsedMs = Math.round(performance.now() - chunkStartMs);
      const tokenIds = extractTokenIdsFromGenerateOutput(output);
      logger.push(
        'info',
        'whisper',
        `Fragmento ${chunkIndex}/${totalChunks} (${effectiveBackend}): ${tokenIds.length} tokens en ${chunkElapsedMs} ms`
      );

      decodedSequences.push({
        tokens: tokenIds,
        stride: [
          subarr.length / samplingRate,
          win.isFirst ? 0 : STRIDE_LENGTH_S,
          win.isLast ? 0 : STRIDE_LENGTH_S,
        ],
      });

      const partial = decodeSequencesSafely(
        tokenizer,
        decodedSequences,
        timePrecision,
        includeTimestamps
      );
      if (partial.text) {
        accumulatedPreview = partial.text;
      }

      const donePct = Math.min(98, Math.round((chunkIndex / totalChunks) * 98));
      const doneLabel = `Completados ${chunkIndex}/${totalChunks} fragmentos`;
      currentSubstage = doneLabel;
      self.postMessage({
        type: 'transcribe-progress',
        id,
        substageLabel: doneLabel,
        progress: donePct,
        previewText: accumulatedPreview,
        currentChunk: chunkIndex,
        totalChunks,
      });
    }

    const finalDecoded = decodeSequencesSafely(
      tokenizer,
      decodedSequences,
      timePrecision,
      includeTimestamps
    );

    const rawText = finalDecoded.text;
    const chunks: TranscriptChunk[] = finalDecoded.chunks
      .filter((c) => Boolean(c && typeof c.text === 'string' && c.text.trim().length > 0))
      .map((chunk, index) => {
        const start =
          Array.isArray(chunk.timestamp) && typeof chunk.timestamp[0] === 'number'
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
          text: (chunk.text || '').trim(),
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
        ...(pcmStats ? { pcmStats } : {}),
        diagnosticLogs: logger.entries,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Error inesperado durante la transcripción local con Whisper.';
    logger.push('error', currentBackend === 'webgpu' ? 'webgpu' : 'whisper', message);
    self.postMessage({
      type: 'error',
      id,
      stage: currentStage,
      substageLabel: currentSubstage,
      backend: currentBackend,
      error: message,
      diagnosticLogs: logger.entries,
    });
  } finally {
    gpuCleanup?.();
  }
}

async function handlePrepareModel(msg: PrepareModelRequest): Promise<void> {
  const { id, modelId, devicePreference } = msg;
  const logger = createLogger(id, false);
  let currentBackend: ActiveBackend = devicePreference === 'wasm' ? 'wasm' : 'webgpu';

  try {
    const resolved = await resolveBackend(devicePreference);
    currentBackend = resolved.backend;

    if (resolved.fallbackNotice) {
      logger.push('warn', 'webgpu', resolved.fallbackNotice);
    }

    await getTranscriber(modelId, currentBackend, id, resolved.adapter, logger.push, true);
    const effectiveBackend: ActiveBackend = cachedKey?.endsWith('::webgpu') ? 'webgpu' : 'wasm';

    self.postMessage({
      type: 'prepare-model-result',
      id,
      backendUsed: effectiveBackend,
      fallbackNotice: resolved.fallbackNotice,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'No se pudo cargar el modelo Whisper para traducción en directo.';
    self.postMessage({
      type: 'prepare-model-error',
      id,
      backend: currentBackend,
      error: message,
      canRetryWithWasm: currentBackend === 'webgpu',
    });
  }
}

async function handleTranslateChunk(msg: TranslateChunkRequest): Promise<void> {
  const { id, pcmBuffer, modelId, sourceLanguage, devicePreference } = msg;
  const startedAt = performance.now();
  const logger = createLogger(id, false);
  let currentBackend: ActiveBackend = devicePreference === 'wasm' ? 'wasm' : 'webgpu';
  let gpuCleanup: (() => void) | null = null;

  try {
    if (!(pcmBuffer instanceof ArrayBuffer) || pcmBuffer.byteLength < 4 || pcmBuffer.byteLength % 4 !== 0) {
      throw new Error('El fragmento de audio recibido está vacío o no es válido.');
    }

    const audio = new Float32Array(pcmBuffer);
    if (audio.length === 0) {
      throw new Error('El fragmento de audio está vacío.');
    }

    const resolved = await resolveBackend(devicePreference);
    currentBackend = resolved.backend;

    const transcriber = await getTranscriber(
      modelId,
      currentBackend,
      id,
      resolved.adapter,
      logger.push,
      false
    );

    const effectiveBackend: ActiveBackend = cachedKey?.endsWith('::webgpu') ? 'webgpu' : 'wasm';
    currentBackend = effectiveBackend;

    const processor = transcriber.processor;
    if (!isCallableProcessor(processor)) {
      throw new Error('El extractor de características de Whisper no pudo inicializarse.');
    }
    const candidateTokenizer: unknown = transcriber.tokenizer ?? processor.tokenizer;
    if (!isWhisperTokenizer(candidateTokenizer)) {
      throw new Error('El tokenizador de Whisper no está disponible en la sesión.');
    }
    const tokenizer = candidateTokenizer;

    const hopLength = processor.feature_extractor?.config?.hop_length ?? 160;
    const maxSourcePositions =
      typeof transcriber.model.config === 'object' &&
      transcriber.model.config &&
      'max_source_positions' in transcriber.model.config &&
      typeof (transcriber.model.config as { max_source_positions?: unknown }).max_source_positions ===
        'number'
        ? (transcriber.model.config as { max_source_positions: number }).max_source_positions
        : 1500;
    const timePrecision = CHUNK_LENGTH_S / maxSourcePositions;

    const gpuMonitor =
      effectiveBackend === 'webgpu'
        ? await attachWebGpuErrorMonitor(logger.push)
        : { fatalPromise: new Promise<never>(() => {}), cleanup: () => {} };
    gpuCleanup = gpuMonitor.cleanup;

    const inputFeatures = await extractInputFeatures(processor, audio, logger.push);

    let provisional = '';
    let streamer: WhisperTextStreamer | undefined;
    try {
      streamer = new WhisperTextStreamer(tokenizer, {
        time_precision: timePrecision,
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (piece: string) => {
          if (!piece) return;
          provisional += piece;
          self.postMessage({
            type: 'translate-chunk-progress',
            id,
            provisionalText: provisional.trim(),
          });
        },
      });
    } catch {
      streamer = undefined;
    }

    const generatePromise = withConsoleCapture(logger.push, () =>
      transcriber.model.generate({
        inputs: inputFeatures,
        task: 'transcribe',
        language: sourceLanguage,
        return_timestamps: false,
        num_frames: Math.floor(audio.length / hopLength),
        max_new_tokens: 384,
        ...(streamer ? { streamer } : {}),
      })
    );

    let output: unknown;
    try {
      output =
        effectiveBackend === 'webgpu'
          ? await Promise.race([generatePromise, gpuMonitor.fatalPromise])
          : await generatePromise;
    } finally {
      inputFeatures.dispose();
    }

    const tokenIds = extractTokenIdsFromGenerateOutput(output);
    const decodedText = tokenizer.decode(tokenIds, { skip_special_tokens: true }).trim();
    const processingTimeMs = Math.round(performance.now() - startedAt);

    self.postMessage({
      type: 'translate-chunk-result',
      id,
      text: decodedText,
      backendUsed: effectiveBackend,
      processingTimeMs,
      fallbackNotice: resolved.fallbackNotice,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Error inesperado al traducir el fragmento de voz.';
    self.postMessage({
      type: 'translate-chunk-error',
      id,
      backend: currentBackend,
      error: message,
      canRetryWithWasm: currentBackend === 'webgpu',
    });
  } finally {
    gpuCleanup?.();
  }
}

function postBusyRejection(msg: WorkerRequest, runningAction: WorkerRequest['action']): void {
  const busyMessage = `El motor Whisper está ocupado con otra operación (${runningAction}).`;
  if (msg.action === 'diagnose') {
    self.postMessage({ type: 'diagnose-error', id: msg.id, error: busyMessage });
    return;
  }
  if (msg.action === 'prepare-model') {
    self.postMessage({
      type: 'prepare-model-error',
      id: msg.id,
      backend: 'wasm',
      error: busyMessage,
      canRetryWithWasm: false,
    });
    return;
  }
  if (msg.action === 'translate-chunk') {
    self.postMessage({
      type: 'translate-chunk-error',
      id: msg.id,
      backend: 'wasm',
      error: busyMessage,
      canRetryWithWasm: false,
    });
    return;
  }
  self.postMessage({
    type: 'error',
    id: msg.id,
    stage: 'loading_model',
    substageLabel: 'Sesión Whisper ocupada',
    backend: 'wasm',
    error: busyMessage,
  });
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (activeOperation !== null) {
    postBusyRejection(msg, activeOperation.action);
    return;
  }

  activeOperation = { id: msg.id, action: msg.action };
  try {
    if (msg.action === 'diagnose') {
      await handleDiagnose(msg);
      return;
    }

    if (msg.action === 'prepare-model') {
      await handlePrepareModel(msg);
      return;
    }

    if (msg.action === 'translate-chunk') {
      await handleTranslateChunk(msg);
      return;
    }

    if (msg.action === 'transcribe') {
      await handleTranscribe(msg);
    }
  } finally {
    activeOperation = null;
  }
};
