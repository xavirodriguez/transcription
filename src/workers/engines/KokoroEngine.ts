import { KokoroTTS } from 'kokoro-js';
import {
  getPhonemes as getEspeakPhonemes,
  initialize as initEspeak,
  setVoice as setEspeakVoice,
} from 'espeak-phonemizer';
import espeakWasmUrl from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import espeakDataUrl from 'espeak-phonemizer/dist/data/data.data?url';
import espeakManifestUrl from 'espeak-phonemizer/dist/data/manifest.json?url';
import { DEFAULT_TTS_SEGMENTATION } from '../../constants/ttsProfiles';
import type {
  TTSAudioResult,
  TTSEngine,
  TTSEngineConfig,
  TTSProgressInfo,
  TTSSynthesisOptions,
} from '../../types/tts';
import { segmentTextDeterministically } from '../../utils/textSegmentation';
import { concatPcmWithPauses } from '../../utils/wavEncoder';

let espeakInitialized = false;

async function ensureFrenchEspeakReady(): Promise<void> {
  if (!espeakInitialized) {
    await initEspeak({
      wasm: espeakWasmUrl,
      manifest: espeakManifestUrl,
      data: espeakDataUrl,
    });
    espeakInitialized = true;
  }
  await setEspeakVoice('fr');
}

function normalizeFrenchForPhonemizer(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}

function cleanEspeakIpaClause(ipa: string): string {
  return ipa
    // Eliminar etiquetas de cambio de idioma que eSpeak inserta en préstamos, p. ej. (en)...(fr)
    .replace(/\([a-z]{2,3}(?:-[a-z0-9]+)?\)/gi, '')
    // Eliminar guiones de enlace clítico propios de eSpeak-NG (no presentes en el vocabulario de Kokoro)
    .replace(/-/g, '')
    .replace(/ɬ/g, 'l')
    .replace(/\s+/g, ' ')
    .trim();
}

async function phonemizeFrenchForKokoro(text: string): Promise<string> {
  await ensureFrenchEspeakReady();
  const normalized = normalizeFrenchForPhonemizer(text);
  if (!normalized) return '';

  const clauses = getEspeakPhonemes(normalized);
  const parts: string[] = [];

  for (const clause of clauses) {
    const cleaned = cleanEspeakIpaClause(clause.phonemes);
    if (!cleaned) continue;
    const terminator =
      clause.terminator && ['.', ',', ';', ':', '!', '?'].includes(clause.terminator)
        ? clause.terminator
        : '';
    parts.push(`${cleaned}${terminator}`);
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function findUnmappedPhonemeChars(tts: KokoroTTS, phonemes: string): string[] {
  const tokensMap = (
    tts.tokenizer as unknown as {
      model?: { tokens_to_ids?: Map<string, number> };
    }
  )?.model?.tokens_to_ids;

  if (!(tokensMap instanceof Map)) {
    return [];
  }

  const missing = new Set<string>();
  for (const ch of phonemes) {
    if (!tokensMap.has(ch)) {
      missing.add(ch);
    }
  }
  return Array.from(missing);
}

export class KokoroEngine implements TTSEngine {
  private tts: KokoroTTS | null = null;
  private loadedKey: string | null = null;
  private cancelled = false;
  private downloadedBytesTotal = 0;

  public async load(
    config: TTSEngineConfig,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<void> {
    const key = `${config.modelId}::${config.backend}::${config.dtype}`;
    if (this.tts && this.loadedKey === key) {
      this.cancelled = false;
      this.downloadedBytesTotal = 0;
      await ensureFrenchEspeakReady();
      return;
    }

    await this.dispose();
    this.cancelled = false;
    this.downloadedBytesTotal = 0;
    const seenFiles = new Map<string, number>();

    onProgress?.({
      stage: 'initializing',
      message: 'Inicializando fonemizador francés eSpeak-NG (WASM)…',
      progress: 0,
    });

    await ensureFrenchEspeakReady();
    if (this.cancelled) {
      throw new Error('CANCELLED');
    }

    onProgress?.({
      stage: 'downloading',
      message: `Cargando Kokoro-82M (${config.backend.toUpperCase()}, ${config.dtype})…`,
      progress: 5,
    });

    const fileProgress = new Map<string, { loaded: number; total: number; progress: number }>();

    const kokoroDtype: 'fp16' | 'fp32' | 'q8' =
      config.dtype === 'fp32' || config.dtype === 'fp16' || config.dtype === 'q8'
        ? config.dtype
        : 'q8';
    const kokoroDevice: 'wasm' | 'webgpu' =
      config.backend === 'webgpu' ? 'webgpu' : 'wasm';

    this.tts = await KokoroTTS.from_pretrained(config.modelId, {
      dtype: kokoroDtype,
      device: kokoroDevice,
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
            ? Math.min(100, Math.round((totalLoaded / totalExpected) * 100))
            : Math.min(
                100,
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

    if (this.cancelled) {
      await this.dispose();
      throw new Error('CANCELLED');
    }

    this.loadedKey = key;
  }

  public getDownloadedBytes(): number {
    return this.downloadedBytesTotal;
  }

  public async synthesize(
    text: string,
    options: TTSSynthesisOptions,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<TTSAudioResult> {
    if (!this.tts) {
      throw new Error('El modelo Kokoro no está cargado todavía.');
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
    const collectedPhonemes: string[] = [];
    const pcmItems: Array<{ pcm: Float32Array; pauseAfterMs: number; text: string; index: number }> = [];
    let sampleRate = 24000;

    for (let i = 0; i < segments.length; i++) {
      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const segment = segments[i];
      const basePct = Math.round((i / segments.length) * 100);

      onProgress?.({
        stage: 'phonemizing',
        message: `Fonemizando francés (espeak-ng fr) · fragmento ${i + 1}/${segments.length}…`,
        progress: Math.min(90, basePct + 5),
      });

      const phonemes = await phonemizeFrenchForKokoro(segment.text);
      if (!phonemes) {
        warnings.push(`El fragmento ${i + 1} no produjo fonemas.`);
        continue;
      }
      collectedPhonemes.push(phonemes);

      const unmapped = findUnmappedPhonemeChars(this.tts, phonemes);
      if (unmapped.length > 0) {
        warnings.push(
          `Símbolos IPA fuera del vocabulario Kokoro en fragmento ${i + 1}: ${unmapped.join(', ')}`
        );
      }

      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      onProgress?.({
        stage: 'synthesizing',
        message: `Generando audio Kokoro (${options.voiceId}) · fragmento ${i + 1}/${segments.length}…`,
        progress: Math.min(95, Math.round(((i + 0.5) / segments.length) * 100)),
      });

      const encoded = this.tts.tokenizer(phonemes, { truncation: true });
      const tokenLen = encoded.input_ids.dims?.at(-1) ?? 0;
      if (tokenLen >= 510) {
        warnings.push(
          `El fragmento ${i + 1} alcanzó el límite de tokens de Kokoro (${tokenLen}); puede haberse truncado.`
        );
      }

      const rawAudio = await this.tts.generate_from_ids(encoded.input_ids, {
        voice: options.voiceId as never,
        speed: options.speed ?? 1,
      });

      sampleRate = rawAudio.sampling_rate || 24000;
      const chunkPcm =
        rawAudio.audio instanceof Float32Array
          ? rawAudio.audio
          : new Float32Array(rawAudio.audio);

      pcmItems.push({
        pcm: chunkPcm,
        pauseAfterMs: segment.pauseAfterMs,
        text: segment.text,
        index: segment.index,
      });
    }

    if (this.cancelled || options.signal?.aborted) {
      throw new Error('CANCELLED');
    }

    const { merged, totalPauseMs, timings } = concatPcmWithPauses(pcmItems, sampleRate);
    if (merged.length === 0) {
      throw new Error('Kokoro no generó muestras de audio para el texto introducido.');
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
      phonemes: collectedPhonemes.join(' | '),
      warnings,
    };
  }

  public async cancel(): Promise<void> {
    this.cancelled = true;
  }

  public async dispose(): Promise<void> {
    this.cancelled = true;
    if (
      this.tts &&
      typeof (this.tts.model as unknown as { dispose?: () => Promise<void> })?.dispose === 'function'
    ) {
      try {
        await (this.tts.model as unknown as { dispose: () => Promise<void> }).dispose();
      } catch {
        // Ignorar errores menores al liberar sesión ONNX
      }
    }
    this.tts = null;
    this.loadedKey = null;
  }
}
