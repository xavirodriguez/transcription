import { TtsSession, WASM_BASE } from '@mintplex-labs/piper-tts-web';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import { DEFAULT_TTS_SEGMENTATION } from '../../constants/ttsProfiles';
import type {
  TTSAudioResult,
  TTSEngine,
  TTSEngineConfig,
  TTSProgressInfo,
  TTSSynthesisOptions,
} from '../../types/tts';
import { segmentTextDeterministically } from '../../utils/textSegmentation';
import { concatPcmWithPauses, decodeWavToPcm } from '../../utils/wavEncoder';

export class PiperEngine implements TTSEngine {
  private session: TtsSession | null = null;
  private loadedVoiceId: string | null = null;
  private cancelled = false;
  private downloadedBytesTotal = 0;

  public async load(
    config: TTSEngineConfig,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<void> {
    if (config.backend === 'webgpu') {
      throw new Error(
        'Piper VITS solo ejecuta inferencia en WebAssembly (CPU). Selecciona WebAssembly para probar Piper.'
      );
    }

    if (this.session && this.loadedVoiceId === config.voiceId) {
      this.cancelled = false;
      this.downloadedBytesTotal = 0;
      return;
    }

    await this.dispose();
    this.cancelled = false;
    this.downloadedBytesTotal = 0;

    onProgress?.({
      stage: 'downloading',
      message: `Cargando Piper (${config.voiceId}) y runtime WASM…`,
      progress: 0,
    });

    try {
      this.session = await TtsSession.create({
        voiceId: config.voiceId,
        wasmPaths: {
          // Usar los binarios locales exactos de onnxruntime-web instalados en node_modules
          onnxWasm: { wasm: ortWasmUrl, mjs: ortMjsUrl } as unknown as string,
          piperData: `${WASM_BASE}.data`,
          piperWasm: `${WASM_BASE}.wasm`,
        },
        progress: (p) => {
          if (this.cancelled) return;
          if (
            typeof p.loaded === 'number' &&
            p.loaded > this.downloadedBytesTotal &&
            !p.url.startsWith('tts://')
          ) {
            this.downloadedBytesTotal = p.loaded;
          }
          if (p.url.startsWith('tts://')) return;
          const pct = p.total > 0 ? Math.min(100, Math.round((p.loaded / p.total) * 100)) : 50;
          onProgress?.({
            stage: 'downloading',
            message: `Descargando ${config.voiceId}…`,
            progress: pct,
            file: p.url,
            loadedBytes: p.loaded,
            totalBytes: p.total,
          });
        },
      });
    } catch (error) {
      await this.dispose();
      throw error;
    }

    if (this.cancelled) {
      await this.dispose();
      throw new Error('CANCELLED');
    }

    this.loadedVoiceId = config.voiceId;
  }

  public getDownloadedBytes(): number {
    return this.downloadedBytesTotal;
  }

  public async synthesize(
    text: string,
    options: TTSSynthesisOptions,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<TTSAudioResult> {
    if (!this.session) {
      throw new Error('El modelo Piper no está cargado todavía.');
    }

    this.cancelled = false;
    const segConfig = options.segmentation ?? DEFAULT_TTS_SEGMENTATION;
    const segments = segmentTextDeterministically(
      text,
      segConfig.maxCharsPerSegment,
      segConfig.paragraphPauseMs,
      segConfig.sentencePauseMs
    );

    if (segments.length === 0) {
      throw new Error('El texto introducido está vacío.');
    }

    const warnings: string[] = [];
    const items: Array<{ pcm: Float32Array; pauseAfterMs: number; text: string; index: number }> = [];
    let sampleRate = 22050;
    let channels = 1;

    for (let i = 0; i < segments.length; i++) {
      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const segment = segments[i];
      const progressPct = Math.min(95, Math.max(8, Math.round((i / segments.length) * 90) + 5));
      onProgress?.({
        stage: 'synthesizing',
        message: `Sintetizando con Piper (${options.voiceId}) · fragmento ${i + 1}/${segments.length}…`,
        progress: progressPct,
      });

      const wavBlob = await this.session.predict(segment.text);
      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const wavBuffer = await wavBlob.arrayBuffer();
      const decoded = decodeWavToPcm(wavBuffer);
      if (decoded.pcm.length === 0) {
        warnings.push(`El fragmento ${i + 1} no produjo muestras de audio.`);
        continue;
      }

      sampleRate = decoded.sampleRate;
      channels = decoded.channels;
      items.push({
        pcm: decoded.pcm,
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
      throw new Error('Piper no generó muestras de audio válidas.');
    }

    onProgress?.({
      stage: 'encoding',
      message: 'Concatenando segmentos PCM…',
      progress: 98,
    });

    return {
      pcm: merged,
      sampleRate,
      channels,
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
    this.session = null;
    this.loadedVoiceId = null;
    // Limpiar singleton interno de piper-tts-web para liberar referencias
    (TtsSession as unknown as { _instance: TtsSession | null })._instance = null;
  }
}
