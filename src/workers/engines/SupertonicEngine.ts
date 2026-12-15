import { env, pipeline, type TextToAudioPipeline } from '@huggingface/transformers';
import ortAsyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortAsyncifyMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { DEFAULT_TTS_SEGMENTATION } from '../../constants/ttsProfiles';
import type {
  TTSAudioResult,
  TTSBackend,
  TTSEngine,
  TTSEngineConfig,
  TTSProgressInfo,
  TTSSynthesisOptions,
} from '../../types/tts';
import { segmentTextDeterministically } from '../../utils/textSegmentation';
import { concatPcmWithPauses } from '../../utils/wavEncoder';

export const SUPERTONIC_VOICES_CACHE_NAME = 'supertonic-voices-cache';
export const SUPERTONIC_MODEL_ID = 'open-world-group/Supertonic-3-ONNX';
export const SUPERTONIC_MAX_SEGMENT_CHARS = 280;

const SUPERTONIC_VOICES_BASE_URL =
  'https://huggingface.co/open-world-group/Supertonic-3-ONNX/resolve/main/voices';

const SUPERTONIC_WASM_DTYPE = {
  text_encoder: 'fp32',
  latent_denoiser: 'q8',
  voice_decoder: 'fp32',
} as const;

function configureLocalTransformersOnnxWasm(): void {
  env.allowLocalModels = false;
  const wasmEnv = env.backends?.onnx?.wasm as
    | { wasmPaths?: { wasm: string; mjs: string }; proxy?: boolean }
    | undefined;
  if (wasmEnv) {
    wasmEnv.wasmPaths = {
      wasm: ortAsyncifyWasmUrl,
      mjs: ortAsyncifyMjsUrl,
    };
    wasmEnv.proxy = false;
  }
}

function formatSupertonicInput(text: string, language = 'fr'): string {
  const clean = language.trim().toLowerCase();
  const code = clean.startsWith('fr') ? 'fr' : clean || 'fr';
  return `<${code}>${text}</${code}>`;
}

export class SupertonicEngine implements TTSEngine {
  private synthesizer: TextToAudioPipeline | null = null;
  private loadedKey: string | null = null;
  private actualBackend: TTSBackend = 'wasm';
  private loadWarnings: string[] = [];
  private cancelled = false;
  private downloadedBytesTotal = 0;

  public getDownloadedBytes(): number {
    return this.downloadedBytesTotal;
  }

  public getActualBackend(): TTSBackend {
    return this.actualBackend;
  }

  public getLoadWarnings(): string[] {
    return [...this.loadWarnings];
  }

  private async loadVoiceEmbedding(voiceId: string): Promise<Float32Array> {
    const cleanVoice = voiceId || 'F1';
    const url = `${SUPERTONIC_VOICES_BASE_URL}/${cleanVoice}.bin`;
    const cache =
      typeof caches !== 'undefined'
        ? await caches.open(SUPERTONIC_VOICES_CACHE_NAME)
        : null;

    if (cache) {
      const matched = await cache.match(url);
      if (matched) {
        const buf = await matched.arrayBuffer();
        if (buf.byteLength >= 512 && buf.byteLength % 4 === 0) {
          return new Float32Array(buf);
        }
        await cache.delete(url);
      }
    }

    if (this.cancelled) {
      throw new Error('CANCELLED');
    }

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`No se pudo descargar la voz ${cleanVoice} de Supertonic 3 (HTTP ${res.status}).`);
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength < 512 || buffer.byteLength % 4 !== 0) {
      throw new Error(`El archivo de estilo ${cleanVoice}.bin no tiene un tamaño válido.`);
    }

    this.downloadedBytesTotal += buffer.byteLength;

    if (cache) {
      await cache.put(
        url,
        new Response(buffer.slice(0), {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(buffer.byteLength),
          },
        })
      );
    }

    return new Float32Array(buffer);
  }

  private async createPipeline(
    device: 'webgpu' | 'wasm',
    dtype: 'fp16' | 'fp32' | typeof SUPERTONIC_WASM_DTYPE,
    seenFiles: Map<string, number>,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<TextToAudioPipeline> {
    const fileProgress = new Map<string, { loaded: number; total: number; progress: number }>();

    const created = await pipeline('text-to-speech', SUPERTONIC_MODEL_ID, {
      device,
      dtype: dtype as never,
      progress_callback: (info: {
        status?: string;
        file?: string;
        progress?: number;
        loaded?: number;
        total?: number;
      }) => {
        if (this.cancelled) return;
        const fileName = info.file || 'modelo';

        if (typeof info.loaded === 'number' && info.loaded > 0) {
          const prev = seenFiles.get(fileName) ?? 0;
          if (info.loaded > prev) {
            seenFiles.set(fileName, info.loaded);
            this.downloadedBytesTotal = Array.from(seenFiles.values()).reduce((a, b) => a + b, 0);
          }
        }

        const pct =
          info.status === 'done'
            ? 100
            : typeof info.progress === 'number'
              ? Math.round(info.progress)
              : 0;

        fileProgress.set(fileName, {
          loaded: info.loaded ?? 0,
          total: info.total ?? 0,
          progress: pct,
        });

        let totalLoaded = 0;
        let totalExpected = 0;
        for (const entry of fileProgress.values()) {
          if (entry.total > 0) {
            totalLoaded += entry.loaded;
            totalExpected += entry.total;
          }
        }

        const aggregate =
          totalExpected > 0
            ? Math.min(95, Math.round((totalLoaded / totalExpected) * 95))
            : Math.min(
                95,
                Math.round(
                  Array.from(fileProgress.values()).reduce((acc, e) => acc + e.progress, 0) /
                    Math.max(1, fileProgress.size)
                )
              );

        onProgress?.({
          stage: 'downloading',
          message: `Descargando / verificando caché de ${fileName}…`,
          progress: aggregate,
          file: fileName,
          loadedBytes: totalLoaded || this.downloadedBytesTotal,
          totalBytes: totalExpected || undefined,
        });
      },
    });

    return created;
  }

  public async load(
    config: TTSEngineConfig,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<void> {
    const key = `${config.modelId}::${config.backend}`;
    if (this.synthesizer && this.loadedKey === key) {
      this.cancelled = false;
      this.downloadedBytesTotal = 0;
      this.loadWarnings = [];
      return;
    }

    await this.dispose();
    this.cancelled = false;
    this.downloadedBytesTotal = 0;
    this.loadWarnings = [];

    configureLocalTransformersOnnxWasm();
    const seenFiles = new Map<string, number>();

    let tryWebgpu = false;
    let hasF16 = false;
    let fallbackReason: string | null = null;

    if (config.backend !== 'wasm') {
      const gpu = typeof navigator !== 'undefined' ? navigator.gpu : undefined;
      if (gpu) {
        try {
          const adapter = await gpu.requestAdapter();
          const isFallback = Boolean(
            (adapter as (GPUAdapter & { isFallbackAdapter?: boolean }) | null)?.isFallbackAdapter
          );
          if (adapter && !isFallback) {
            tryWebgpu = true;
            hasF16 = adapter.features.has('shader-f16');
          } else if (adapter && isFallback) {
            fallbackReason =
              'Solo se detectó un adaptador WebGPU por software; usando respaldo automático en WebAssembly.';
          } else {
            fallbackReason = 'No se detectó adaptador WebGPU activo; ejecutando en WebAssembly.';
          }
        } catch {
          fallbackReason = 'No se pudo inicializar WebGPU; ejecutando en WebAssembly.';
        }
      } else {
        fallbackReason = 'Este navegador no expone WebGPU; ejecutando en WebAssembly.';
      }
    }

    if (config.backend === 'webgpu' && !tryWebgpu) {
      throw new Error(fallbackReason || 'WebGPU no está disponible en este navegador.');
    }

    if (tryWebgpu) {
      onProgress?.({
        stage: 'downloading',
        message: `Cargando Supertonic 3 en WebGPU (${hasF16 ? 'fp16' : 'fp32'})…`,
        progress: 4,
      });

      try {
        this.synthesizer = await this.createPipeline(
          'webgpu',
          hasF16 ? 'fp16' : 'fp32',
          seenFiles,
          onProgress
        );
        this.actualBackend = 'webgpu';
      } catch (err) {
        if (this.cancelled) throw new Error('CANCELLED');
        if (config.backend === 'webgpu') {
          await this.dispose();
          throw err;
        }
        const msg = err instanceof Error ? err.message : String(err);
        this.loadWarnings.push(
          `WebGPU no completó la carga (${msg}); respaldo automático a WebAssembly aplicado.`
        );
        onProgress?.({
          stage: 'downloading',
          message: 'Respaldo automático a WebAssembly para Supertonic 3…',
          progress: 6,
        });
        this.synthesizer = await this.createPipeline(
          'wasm',
          SUPERTONIC_WASM_DTYPE,
          seenFiles,
          onProgress
        );
        this.actualBackend = 'wasm';
      }
    } else {
      if (fallbackReason && config.backend === 'auto') {
        this.loadWarnings.push(fallbackReason);
      }
      onProgress?.({
        stage: 'downloading',
        message: 'Cargando Supertonic 3 en WebAssembly (text_encoder fp32 · denoiser q8 · decoder fp32)…',
        progress: 4,
      });
      this.synthesizer = await this.createPipeline(
        'wasm',
        SUPERTONIC_WASM_DTYPE,
        seenFiles,
        onProgress
      );
      this.actualBackend = 'wasm';
    }

    if (this.cancelled) {
      await this.dispose();
      throw new Error('CANCELLED');
    }

    onProgress?.({
      stage: 'initializing',
      message: `Verificando estilo vocal ${config.voiceId || 'F1'} en caché…`,
      progress: 96,
    });
    await this.loadVoiceEmbedding(config.voiceId || 'F1');

    if (this.cancelled) {
      await this.dispose();
      throw new Error('CANCELLED');
    }

    this.loadedKey = key;
  }

  public async synthesize(
    text: string,
    options: TTSSynthesisOptions,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<TTSAudioResult> {
    if (!this.synthesizer) {
      throw new Error('El modelo Supertonic 3 no está cargado todavía.');
    }

    this.cancelled = false;
    const segConfig = options.segmentation ?? DEFAULT_TTS_SEGMENTATION;
    const effectiveMaxChars = Math.min(segConfig.maxCharsPerSegment, SUPERTONIC_MAX_SEGMENT_CHARS);
    const segments = segmentTextDeterministically(
      text,
      effectiveMaxChars,
      segConfig.paragraphPauseMs,
      segConfig.sentencePauseMs
    );

    if (segments.length === 0) {
      throw new Error('El texto introducido está vacío.');
    }

    const warnings: string[] = [];
    if (segConfig.maxCharsPerSegment > SUPERTONIC_MAX_SEGMENT_CHARS) {
      warnings.push(
        `Supertonic 3 limita los fragmentos a ${SUPERTONIC_MAX_SEGMENT_CHARS} caracteres para mantener estabilidad en francés.`
      );
    }

    onProgress?.({
      stage: 'initializing',
      message: `Cargando estilo vocal ${options.voiceId}…`,
      progress: 4,
    });
    const speakerEmbeddings = await this.loadVoiceEmbedding(options.voiceId);

    if (this.cancelled || options.signal?.aborted) {
      throw new Error('CANCELLED');
    }

    const items: Array<{ pcm: Float32Array; pauseAfterMs: number; text: string; index: number }> = [];
    let sampleRate = 44100;
    const languageCode = options.language ?? 'fr';

    for (let i = 0; i < segments.length; i++) {
      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const segment = segments[i];
      const progressPct = Math.min(95, Math.max(8, Math.round((i / segments.length) * 86) + 8));
      onProgress?.({
        stage: 'synthesizing',
        message: `Sintetizando con Supertonic 3 (${options.voiceId} · ${this.actualBackend.toUpperCase()}) · fragmento ${i + 1}/${segments.length}…`,
        progress: progressPct,
      });

      const formatted = formatSupertonicInput(segment.text, languageCode);
      const output = await this.synthesizer(formatted, {
        speaker_embeddings: speakerEmbeddings,
        num_inference_steps: 5,
        speed: options.speed ?? 1.0,
      } as never);

      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const single = Array.isArray(output) ? output[0] : output;
      sampleRate = single.sampling_rate || 44100;
      const chunkPcm =
        single.audio instanceof Float32Array ? single.audio : new Float32Array(single.audio);

      if (chunkPcm.length === 0) {
        warnings.push(`El fragmento ${i + 1} no produjo muestras de audio.`);
        continue;
      }

      items.push({
        pcm: chunkPcm,
        pauseAfterMs: segment.pauseAfterMs,
        text: segment.text,
        index: segment.index,
      });
    }

    if (this.cancelled || options.signal?.aborted) {
      throw new Error('CANCELLED');
    }

    const { merged, totalPauseMs, timings } = concatPcmWithPauses(items, sampleRate);
    if (merged.length === 0) {
      throw new Error('Supertonic 3 no generó muestras de audio válidas.');
    }

    onProgress?.({
      stage: 'encoding',
      message: 'Concatenando segmentos PCM…',
      progress: 98,
    });

    return {
      pcm: merged,
      sampleRate,
      channels: 1,
      durationSeconds: merged.length / sampleRate,
      segmentCount: segments.length,
      totalPauseMs,
      segments: timings,
      warnings,
    };
  }

  public async cancel(): Promise<void> {
    this.cancelled = true;
  }

  public async dispose(): Promise<void> {
    this.cancelled = true;
    if (
      this.synthesizer &&
      typeof (this.synthesizer as unknown as { dispose?: () => Promise<void> }).dispose ===
        'function'
    ) {
      try {
        await (this.synthesizer as unknown as { dispose: () => Promise<void> }).dispose();
      } catch {
        // Ignorar errores menores al liberar sesión ONNX
      }
    }
    this.synthesizer = null;
    this.loadedKey = null;
    this.actualBackend = 'wasm';
  }
}
