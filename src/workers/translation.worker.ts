/// <reference lib="webworker" />
import {
  env,
  LogLevel,
  pipeline,
  type TranslationPipeline,
} from '@huggingface/transformers';
import ortAsyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortAsyncifyMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import {
  INTERPRETER_TRANSLATOR_LABEL,
  INTERPRETER_TRANSLATOR_MODEL_ID,
} from '../services/interpreterLanguages';
import type { TranslationRequest } from '../types/liveTranslation';
import type { ActiveBackend, DevicePreference } from '../types/transcription';

type GPUAdapterWithDetails = GPUAdapter & {
  isFallbackAdapter?: boolean;
};

interface PrepareTranslatorMessage {
  id: string;
  action: 'prepare-translator';
  devicePreference: DevicePreference;
}

interface TranslateTextMessage {
  id: string;
  action: 'translate';
  request: TranslationRequest;
  devicePreference: DevicePreference;
}

interface DisposeTranslatorMessage {
  id: string;
  action: 'dispose';
}

type TranslationWorkerRequest =
  | PrepareTranslatorMessage
  | TranslateTextMessage
  | DisposeTranslatorMessage;

let cachedTranslator: TranslationPipeline | null = null;
let cachedKey: string | null = null;
let activeOperation: { id: string; action: TranslationWorkerRequest['action'] } | null = null;

function configureLocalOnnxRuntime(adapter: GPUAdapterWithDetails | null): void {
  env.allowLocalModels = false;
  env.logLevel = LogLevel.WARNING;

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

async function probeWebGPU(): Promise<{
  available: boolean;
  reason: string | null;
  adapter: GPUAdapterWithDetails | null;
}> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
    return {
      available: false,
      reason: 'Este navegador no expone WebGPU; ejecutando el traductor en WebAssembly.',
      adapter: null,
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
        reason: 'No se detectó adaptador WebGPU; ejecutando el traductor en WebAssembly.',
        adapter: null,
      };
    }

    if (adapter.isFallbackAdapter) {
      return {
        available: false,
        reason: 'WebGPU emulado por software; ejecutando el traductor en WebAssembly.',
        adapter: null,
      };
    }

    return { available: true, reason: null, adapter };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Error desconocido';
    return {
      available: false,
      reason: `No se pudo iniciar WebGPU (${detail}); ejecutando el traductor en WebAssembly.`,
      adapter: null,
    };
  }
}

async function resolveBackend(preference: DevicePreference): Promise<{
  backend: ActiveBackend;
  fallbackNotice: string | null;
  adapter: GPUAdapterWithDetails | null;
}> {
  if (preference === 'wasm') {
    return { backend: 'wasm', fallbackNotice: null, adapter: null };
  }

  const probe = await probeWebGPU();
  if (preference === 'webgpu') {
    if (!probe.available) {
      throw new Error(
        probe.reason || 'WebGPU no está disponible para el traductor. Usa Automático o CPU (WASM).'
      );
    }
    return { backend: 'webgpu', fallbackNotice: null, adapter: probe.adapter };
  }

  if (probe.available) {
    return { backend: 'webgpu', fallbackNotice: null, adapter: probe.adapter };
  }

  return { backend: 'wasm', fallbackNotice: probe.reason, adapter: null };
}

function postStage(
  id: string,
  substageLabel: string,
  message: string,
  backend: ActiveBackend
): void {
  self.postMessage({
    type: 'stage',
    id,
    substageLabel,
    message,
    backend,
  });
}

async function disposeCachedTranslator(): Promise<void> {
  if (!cachedTranslator) return;
  try {
    await cachedTranslator.dispose();
  } catch {
    // Ignorar errores menores al liberar sesión ONNX
  }
  cachedTranslator = null;
  cachedKey = null;
}

async function getTranslator(
  backend: ActiveBackend,
  adapter: GPUAdapterWithDetails | null,
  requestId: string,
  emitUiProgress: boolean
): Promise<TranslationPipeline> {
  const dtype: 'q4f16' | 'q8' =
    backend === 'webgpu' && adapter?.features.has('shader-f16') ? 'q4f16' : 'q8';
  const key = `${INTERPRETER_TRANSLATOR_MODEL_ID}::${backend}::${dtype}`;

  if (cachedTranslator && cachedKey === key) {
    if (emitUiProgress) {
      postStage(
        requestId,
        `Reutilizando ${INTERPRETER_TRANSLATOR_LABEL} en memoria`,
        backend === 'webgpu'
          ? 'Traductor WebGPU listo.'
          : 'Traductor WebAssembly listo.',
        backend
      );
    }
    return cachedTranslator;
  }

  await disposeCachedTranslator();
  configureLocalOnnxRuntime(adapter);

  if (emitUiProgress) {
    postStage(
      requestId,
      `Cargando ${INTERPRETER_TRANSLATOR_LABEL}`,
      backend === 'webgpu'
        ? `Verificando y cargando ${INTERPRETER_TRANSLATOR_LABEL} en WebGPU…`
        : `Verificando y cargando ${INTERPRETER_TRANSLATOR_LABEL} en WebAssembly (CPU)…`,
      backend
    );
  }

  const trackedFiles = new Map<string, string>();
  let announcedCompile = false;

  const loaded = await pipeline('translation', INTERPRETER_TRANSLATOR_MODEL_ID, {
    device: backend,
    dtype,
    progress_callback: (info: {
      status?: string;
      file?: string;
      progress?: number;
      loaded?: number;
      total?: number;
    }) => {
      if (!emitUiProgress || info.status === 'progress_total' || !info.file) return;
      const status = info.status || 'progress';
      trackedFiles.set(info.file, status);

      self.postMessage({
        type: 'model-progress',
        id: requestId,
        file: info.file,
        status,
        progress: typeof info.progress === 'number' ? info.progress : 0,
        loaded: info.loaded,
        total: info.total,
      });

      if (!announcedCompile && trackedFiles.size > 0) {
        const allDone = Array.from(trackedFiles.values()).every(
          (st) => st === 'done' || st === 'ready'
        );
        if (allDone) {
          announcedCompile = true;
          postStage(
            requestId,
            `Inicializando ${INTERPRETER_TRANSLATOR_LABEL}`,
            backend === 'webgpu'
              ? 'Archivos listos; compilando sesión del traductor en WebGPU…'
              : 'Archivos listos; iniciando traductor en WebAssembly…',
            backend
          );
        }
      }
    },
  });

  cachedTranslator = loaded;
  cachedKey = key;
  return loaded;
}

async function handlePrepare(msg: PrepareTranslatorMessage): Promise<void> {
  let currentBackend: ActiveBackend = msg.devicePreference === 'wasm' ? 'wasm' : 'webgpu';
  try {
    const resolved = await resolveBackend(msg.devicePreference);
    currentBackend = resolved.backend;

    await getTranslator(currentBackend, resolved.adapter, msg.id, true);
    const effectiveBackend: ActiveBackend = cachedKey?.includes('::webgpu::') ? 'webgpu' : 'wasm';

    self.postMessage({
      type: 'prepare-translator-result',
      id: msg.id,
      backendUsed: effectiveBackend,
      fallbackNotice: resolved.fallbackNotice,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : `No se pudo cargar el modelo ${INTERPRETER_TRANSLATOR_LABEL}.`;
    self.postMessage({
      type: 'prepare-translator-error',
      id: msg.id,
      backend: currentBackend,
      error: message,
      canRetryWithWasm: currentBackend === 'webgpu',
    });
  }
}

async function handleTranslate(msg: TranslateTextMessage): Promise<void> {
  const startedAt = performance.now();
  let currentBackend: ActiveBackend = msg.devicePreference === 'wasm' ? 'wasm' : 'webgpu';

  try {
    const cleanInput = msg.request.text.trim();
    if (!cleanInput) {
      self.postMessage({
        type: 'translate-result',
        id: msg.id,
        translatedText: '',
        processingTimeMs: 0,
        backendUsed: currentBackend,
        fallbackNotice: null,
      });
      return;
    }

    const resolved = await resolveBackend(msg.devicePreference);
    currentBackend = resolved.backend;

    const translator = await getTranslator(currentBackend, resolved.adapter, msg.id, false);
    const effectiveBackend: ActiveBackend = cachedKey?.includes('::webgpu::') ? 'webgpu' : 'wasm';
    currentBackend = effectiveBackend;

    const output = await translator(cleanInput, {
      src_lang: msg.request.sourceLanguage,
      tgt_lang: msg.request.targetLanguage,
      max_new_tokens: 384,
    });

    const first = Array.isArray(output) ? output[0] : undefined;
    const translatedText =
      first && typeof first.translation_text === 'string'
        ? first.translation_text.trim()
        : '';

    const processingTimeMs = Math.round(performance.now() - startedAt);
    self.postMessage({
      type: 'translate-result',
      id: msg.id,
      translatedText,
      processingTimeMs,
      backendUsed: effectiveBackend,
      fallbackNotice: resolved.fallbackNotice,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : `Error al traducir el texto con ${INTERPRETER_TRANSLATOR_LABEL}.`;
    self.postMessage({
      type: 'translate-error',
      id: msg.id,
      backend: currentBackend,
      error: message,
      canRetryWithWasm: currentBackend === 'webgpu',
    });
  }
}

self.onmessage = async (event: MessageEvent<TranslationWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.action === 'dispose') {
    if (activeOperation !== null) return;
    await disposeCachedTranslator();
    self.postMessage({ type: 'dispose-result', id: msg.id });
    return;
  }

  if (activeOperation !== null) {
    const busyMsg = `El traductor local está ocupado (${activeOperation.action}).`;
    self.postMessage({
      type:
        msg.action === 'prepare-translator'
          ? 'prepare-translator-error'
          : 'translate-error',
      id: msg.id,
      backend: 'wasm',
      error: busyMsg,
      canRetryWithWasm: false,
    });
    return;
  }

  activeOperation = { id: msg.id, action: msg.action };
  try {
    if (msg.action === 'prepare-translator') {
      await handlePrepare(msg);
      return;
    }
    if (msg.action === 'translate') {
      await handleTranslate(msg);
    }
  } finally {
    activeOperation = null;
  }
};
