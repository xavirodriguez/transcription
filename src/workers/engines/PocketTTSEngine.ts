import * as ort from 'onnxruntime-web/wasm';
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
import { concatPcmWithPauses } from '../../utils/wavEncoder';

export const POCKET_CACHE_NAME = 'pocket-tts-fr-cache';
const POCKET_FR_BASE_URL = 'https://huggingface.co/justdataplz/pocket-tts-web/resolve/main/french';
const MIN_FRAMES_BEFORE_EOS = 6;

interface PocketBundleFile {
  name: string;
  bytes: number;
  sha256?: string;
}

interface PocketBundleConfig {
  format: number;
  language: string;
  sample_rate: number;
  samples_per_frame: number;
  latent_dim: number;
  conditioning_dim: number;
  layers: number;
  heads: number;
  head_dim: number;
  capacity: number;
  temperature: number;
  eos_threshold: number;
  frames_after_eos: number | null;
  max_tokens: number;
  text: {
    remove_semicolons?: boolean;
    append_terminal_punctuation?: boolean;
    capitalize_first_letter?: boolean;
    pad_with_spaces_for_short_inputs?: boolean;
    replace_characters?: Record<string, string>;
  };
  files: PocketBundleFile[];
}

interface PocketTokenizerJson {
  pieces: Array<[string, number, number]>;
  unk: number;
  byte_fallback?: boolean;
  add_dummy_prefix?: boolean;
  remove_extra_whitespaces?: boolean;
}

interface ParsedPkv1 {
  layers: number;
  seq: number;
  heads: number;
  headDim: number;
  data: HalfFloatBuffer;
}

interface ParsedPts1Entry {
  dtype: 'float32' | 'int64' | 'bool' | 'float16';
  dims: number[];
  bytes: Uint8Array;
}

type HalfFloatBuffer = Float16Array | Uint16Array;

const HalfFloatCtor: {
  new (length: number): HalfFloatBuffer;
  new (buffer: ArrayBuffer, byteOffset: number, length: number): HalfFloatBuffer;
  new (other: ArrayLike<number>): HalfFloatBuffer;
} = (typeof Float16Array !== 'undefined' ? Float16Array : Uint16Array) as never;

function cloneTypedStateData(data: ort.Tensor['data']): ort.Tensor['data'] {
  if (typeof Float16Array !== 'undefined' && data instanceof Float16Array) {
    return new Float16Array(data) as unknown as ort.Tensor['data'];
  }
  if (data instanceof Uint16Array) return new Uint16Array(data);
  if (data instanceof Float32Array) return new Float32Array(data);
  if (data instanceof BigInt64Array) return new BigInt64Array(data);
  if (data instanceof Uint8Array) return new Uint8Array(data);
  if (data instanceof Int32Array) return new Int32Array(data);
  throw new Error('Tipo de tensor no compatible en estado Pocket TTS.');
}

function createFloat16Tensor(data: HalfFloatBuffer, dims: number[]): ort.Tensor {
  return new ort.Tensor('float16', data as unknown as Uint16Array, dims);
}

function getContentTypeForPocketFile(filePath: string): string {
  if (filePath.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

function randomNormalPair(): [number, number] {
  let u1 = 0;
  let u2 = 0;
  while (u1 <= 1e-12) u1 = Math.random();
  u2 = Math.random();
  const mag = Math.sqrt(-2.0 * Math.log(u1));
  return [mag * Math.cos(2.0 * Math.PI * u2), mag * Math.sin(2.0 * Math.PI * u2)];
}

function createGaussianNoise(length: number, std: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 2) {
    const [z0, z1] = randomNormalPair();
    out[i] = z0 * std;
    if (i + 1 < length) {
      out[i + 1] = z1 * std;
    }
  }
  return out;
}

class SentencePieceUnigram {
  private readonly pieceMap = new Map<string, { id: number; score: number }>();
  private readonly byteTokens = new Array<number>(256).fill(0);
  private readonly unkId: number;
  private readonly byteFallback: boolean;
  private readonly addDummyPrefix: boolean;
  private readonly removeExtraWhitespaces: boolean;
  private readonly maxPieceLen: number;
  private readonly textEncoder = new TextEncoder();

  constructor(json: PocketTokenizerJson) {
    this.unkId = json.unk ?? 0;
    this.byteFallback = json.byte_fallback ?? true;
    this.addDummyPrefix = json.add_dummy_prefix ?? true;
    this.removeExtraWhitespaces = json.remove_extra_whitespaces ?? false;

    let maxLen = 1;
    for (let id = 0; id < json.pieces.length; id++) {
      const [piece, score, type] = json.pieces[id];
      const byteMatch = /^<0x([0-9A-Fa-f]{2})>$/.exec(piece);
      if (byteMatch && type === 6) {
        const byteVal = Number.parseInt(byteMatch[1], 16);
        this.byteTokens[byteVal] = id;
        continue;
      }
      if (type === 2 || type === 3) {
        continue;
      }
      this.pieceMap.set(piece, { id, score });
      if (piece.length > maxLen) {
        maxLen = piece.length;
      }
    }
    this.maxPieceLen = maxLen;
  }

  public encode(rawText: string): number[] {
    let text = rawText;
    if (this.removeExtraWhitespaces) {
      text = text.replace(/\s+/g, ' ').trim();
    } else {
      text = text.replace(/[^\S\n]+/g, ' ').trim();
    }
    if (!text) return [];

    let spText = text.replace(/ /g, '\u2581');
    if (this.addDummyPrefix && !spText.startsWith('\u2581')) {
      spText = `\u2581${spText}`;
    }

    const chars = Array.from(spText);
    const n = chars.length;
    const bestScore = new Float64Array(n + 1).fill(Number.NEGATIVE_INFINITY);
    const bestPrev = new Int32Array(n + 1).fill(-1);
    const bestTokens: number[][] = Array.from({ length: n + 1 }, () => []);
    bestScore[0] = 0;

    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(bestScore[i])) continue;
      let substr = '';
      let matchedAny = false;
      const limit = Math.min(n, i + this.maxPieceLen);
      for (let j = i + 1; j <= limit; j++) {
        substr += chars[j - 1];
        const entry = this.pieceMap.get(substr);
        if (entry) {
          matchedAny = true;
          const nextScore = bestScore[i] + entry.score;
          if (nextScore > bestScore[j]) {
            bestScore[j] = nextScore;
            bestPrev[j] = i;
            bestTokens[j] = [entry.id];
          }
        }
      }

      if (!matchedAny) {
        const fallbackScore = bestScore[i] - 100.0;
        if (fallbackScore > bestScore[i + 1]) {
          bestScore[i + 1] = fallbackScore;
          bestPrev[i + 1] = i;
          if (this.byteFallback) {
            const utf8 = this.textEncoder.encode(chars[i]);
            bestTokens[i + 1] = Array.from(utf8, (b) => this.byteTokens[b] ?? this.unkId);
          } else {
            bestTokens[i + 1] = [this.unkId];
          }
        }
      }
    }

    const reversedGroups: number[][] = [];
    let cursor = n;
    while (cursor > 0) {
      const prev = bestPrev[cursor];
      if (prev < 0) break;
      reversedGroups.push(bestTokens[cursor]);
      cursor = prev;
    }

    const ids: number[] = [];
    for (let idx = reversedGroups.length - 1; idx >= 0; idx--) {
      for (const tok of reversedGroups[idx]) {
        ids.push(tok);
      }
    }
    return ids;
  }
}

function preparePocketText(rawText: string, rules: PocketBundleConfig['text']): string {
  let text = rawText.replace(/\r\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  if (rules.replace_characters) {
    for (const [from, to] of Object.entries(rules.replace_characters)) {
      text = text.split(from).join(to);
    }
  }

  if (rules.remove_semicolons) {
    text = text.replace(/;/g, ',');
  }

  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return '';

  if (rules.capitalize_first_letter && text.length > 0) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  if (rules.append_terminal_punctuation && !/[.!?…]$/.test(text)) {
    text = `${text}.`;
  }

  return text;
}

function parsePkv1(buffer: ArrayBuffer): ParsedPkv1 {
  if (buffer.byteLength < 20) {
    throw new Error('El archivo de voz estelle.bin (PKV1) está incompleto.');
  }
  const view = new DataView(buffer);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (magic !== 'PKV1') {
    throw new Error(`Cabecera de voz inesperada en Pocket TTS: ${magic}`);
  }
  const layers = view.getUint32(4, true);
  const seq = view.getUint32(8, true);
  const heads = view.getUint32(12, true);
  const headDim = view.getUint32(16, true);
  const expectedValues = layers * 2 * heads * seq * headDim;
  const expectedBytes = 20 + expectedValues * 2;
  if (buffer.byteLength < expectedBytes) {
    throw new Error('El archivo estelle.bin está truncado o corrupto.');
  }
  const data = new HalfFloatCtor(buffer, 20, expectedValues);
  return { layers, seq, heads, headDim, data };
}

function parsePts1(buffer: ArrayBuffer): ParsedPts1Entry[] {
  if (buffer.byteLength < 8) {
    throw new Error('El archivo mimi_init.bin (PTS1) está incompleto.');
  }
  const view = new DataView(buffer);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (magic !== 'PTS1') {
    throw new Error(`Cabecera PTS1 inválida en mimi_init.bin: ${magic}`);
  }

  const count = view.getUint32(4, true);
  const entries: ParsedPts1Entry[] = [];
  let offset = 8;

  for (let i = 0; i < count; i++) {
    const dtypeCode = view.getUint8(offset);
    offset += 1;
    const rank = view.getUint8(offset);
    offset += 1;

    const dims: number[] = [];
    for (let d = 0; d < rank; d++) {
      dims.push(view.getUint32(offset, true));
      offset += 4;
    }

    const byteLen = view.getUint32(offset, true);
    offset += 4;
    if (offset + byteLen > buffer.byteLength) {
      throw new Error('Entrada truncada dentro de mimi_init.bin.');
    }

    const bytes = new Uint8Array(buffer.slice(offset, offset + byteLen));
    offset += byteLen;

    let dtype: ParsedPts1Entry['dtype'];
    if (dtypeCode === 0) dtype = 'float32';
    else if (dtypeCode === 1) dtype = 'int64';
    else if (dtypeCode === 2) dtype = 'bool';
    else if (dtypeCode === 3) dtype = 'float16';
    else throw new Error(`Tipo PTS1 no soportado: ${dtypeCode}`);

    entries.push({ dtype, dims, bytes });
  }

  return entries;
}

function instantiateMimiState(
  template: ParsedPts1Entry[],
  inputNames: readonly string[]
): Record<string, ort.Tensor> {
  const stateNames = inputNames.filter((n) => n.startsWith('state_'));
  const state: Record<string, ort.Tensor> = {};

  for (let i = 0; i < template.length; i++) {
    const entry = template[i];
    const name = stateNames[i] ?? `state_${i}`;
    const copy = new Uint8Array(entry.bytes);
    if (entry.dtype === 'float32') {
      state[name] = new ort.Tensor('float32', new Float32Array(copy.buffer), entry.dims);
    } else if (entry.dtype === 'int64') {
      state[name] = new ort.Tensor('int64', new BigInt64Array(copy.buffer), entry.dims);
    } else if (entry.dtype === 'bool') {
      state[name] = new ort.Tensor('bool', copy, entry.dims);
    } else {
      const f16 = new HalfFloatCtor(copy.buffer, 0, copy.byteLength / 2);
      state[name] = createFloat16Tensor(f16, entry.dims);
    }
  }
  return state;
}

function instantiateVoiceKvState(
  pkv: ParsedPkv1,
  capacity: number
): Record<string, ort.Tensor> {
  const state: Record<string, ort.Tensor> = {};
  const { layers, seq, heads, headDim, data } = pkv;
  const layerStride = 2 * heads * seq * headDim;
  const kvStride = heads * seq * headDim;
  const srcHeadStride = seq * headDim;
  const dstHeadStride = capacity * headDim;

  for (let l = 0; l < layers; l++) {
    const kOut = new HalfFloatCtor(heads * capacity * headDim);
    const vOut = new HalfFloatCtor(heads * capacity * headDim);
    const baseLayer = l * layerStride;

    for (let h = 0; h < heads; h++) {
      const kSrcStart = baseLayer + h * srcHeadStride;
      const vSrcStart = baseLayer + kvStride + h * srcHeadStride;
      const dstStart = h * dstHeadStride;
      for (let i = 0; i < srcHeadStride; i++) {
        kOut[dstStart + i] = data[kSrcStart + i];
        vOut[dstStart + i] = data[vSrcStart + i];
      }
    }

    state[`state_${3 * l + 0}`] = createFloat16Tensor(kOut, [1, heads, capacity, headDim]);
    state[`state_${3 * l + 1}`] = createFloat16Tensor(vOut, [1, heads, capacity, headDim]);
    state[`state_${3 * l + 2}`] = new ort.Tensor(
      'int64',
      new BigInt64Array([BigInt(seq)]),
      [1]
    );
  }
  return state;
}

function mergeKvDeltaState(
  state: Record<string, ort.Tensor>,
  outputs: ort.InferenceSession.OnnxValueMapType,
  layers: number,
  heads: number,
  capacity: number,
  headDim: number
): number {
  let latestStep = 0;
  for (let l = 0; l < layers; l++) {
    const kKey = `state_${3 * l + 0}`;
    const vKey = `state_${3 * l + 1}`;
    const stepKey = `state_${3 * l + 2}`;

    const outK = outputs[`out_${kKey}`] as ort.Tensor | undefined;
    const outV = outputs[`out_${vKey}`] as ort.Tensor | undefined;
    const prevStepTensor = state[stepKey];
    const prevStep = Number((prevStepTensor.data as BigInt64Array)[0]);

    if (outK && outV) {
      const deltaLen = outK.dims[2] ?? 0;
      const copyRows = Math.max(0, Math.min(deltaLen, capacity - prevStep));

      if (copyRows > 0) {
        const curK = cloneTypedStateData(state[kKey].data) as HalfFloatBuffer;
        const curV = cloneTypedStateData(state[vKey].data) as HalfFloatBuffer;
        const outKData = outK.data as HalfFloatBuffer;
        const outVData = outV.data as HalfFloatBuffer;

        for (let h = 0; h < heads; h++) {
          const srcOffset = h * deltaLen * headDim;
          const dstOffset = (h * capacity + prevStep) * headDim;
          const elemCount = copyRows * headDim;
          for (let j = 0; j < elemCount; j++) {
            curK[dstOffset + j] = outKData[srcOffset + j];
            curV[dstOffset + j] = outVData[srcOffset + j];
          }
        }

        state[kKey] = createFloat16Tensor(curK, [1, heads, capacity, headDim]);
        state[vKey] = createFloat16Tensor(curV, [1, heads, capacity, headDim]);
      }

      const nextStep = Math.min(capacity, prevStep + deltaLen);
      state[stepKey] = new ort.Tensor('int64', new BigInt64Array([BigInt(nextStep)]), [1]);
      latestStep = Math.max(latestStep, nextStep);
    }
  }
  return latestStep;
}

export class PocketTTSEngine implements TTSEngine {
  private bundle: PocketBundleConfig | null = null;
  private tokenizer: SentencePieceUnigram | null = null;
  private pkvVoice: ParsedPkv1 | null = null;
  private mimiTemplate: ParsedPts1Entry[] | null = null;
  private textConditioner: ort.InferenceSession | null = null;
  private flowLmMain: ort.InferenceSession | null = null;
  private flowLmFlow: ort.InferenceSession | null = null;
  private mimiDecoder: ort.InferenceSession | null = null;
  private loadedKey: string | null = null;
  private cancelled = false;
  private downloadedBytesTotal = 0;

  public getDownloadedBytes(): number {
    return this.downloadedBytesTotal;
  }

  private async fetchAndCacheFile(
    relativePath: string,
    expectedBytes: number | undefined,
    onChunkProgress: (loaded: number, total: number) => void
  ): Promise<ArrayBuffer> {
    const url = `${POCKET_FR_BASE_URL}/${relativePath}`;
    const cache =
      typeof caches !== 'undefined' ? await caches.open(POCKET_CACHE_NAME) : null;

    if (cache) {
      const matched = await cache.match(url);
      if (matched) {
        const buf = await matched.arrayBuffer();
        const validSize =
          expectedBytes && expectedBytes > 0
            ? buf.byteLength === expectedBytes
            : buf.byteLength > 0;
        if (validSize) {
          onChunkProgress(buf.byteLength, buf.byteLength);
          return buf;
        }
        await cache.delete(url);
      }
    }

    if (this.cancelled) {
      throw new Error('CANCELLED');
    }

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`No se pudo descargar ${relativePath} (HTTP ${response.status}).`);
    }

    const contentLengthHeader = Number(response.headers.get('content-length') ?? 0);
    const total =
      expectedBytes && expectedBytes > 0
        ? expectedBytes
        : Number.isFinite(contentLengthHeader) && contentLengthHeader > 0
          ? contentLengthHeader
          : 0;

    let buffer: ArrayBuffer;
    if (response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        if (this.cancelled) {
          await reader.cancel().catch(() => {});
          throw new Error('CANCELLED');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          received += value.byteLength;
          onChunkProgress(received, total || received);
        }
      }
      const merged = new Uint8Array(received);
      let pos = 0;
      for (const chunk of chunks) {
        merged.set(chunk, pos);
        pos += chunk.byteLength;
      }
      buffer = merged.buffer;
    } else {
      buffer = await response.arrayBuffer();
      onChunkProgress(buffer.byteLength, total || buffer.byteLength);
    }

    if (expectedBytes && expectedBytes > 0 && buffer.byteLength !== expectedBytes) {
      throw new Error(
        `Archivo ${relativePath} incompleto (${buffer.byteLength} de ${expectedBytes} bytes).`
      );
    }

    this.downloadedBytesTotal += buffer.byteLength;

    if (cache) {
      await cache.put(
        url,
        new Response(buffer.slice(0), {
          status: 200,
          headers: {
            'content-type': getContentTypeForPocketFile(relativePath),
            'content-length': String(buffer.byteLength),
          },
        })
      );
    }

    return buffer;
  }

  public async load(
    config: TTSEngineConfig,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<void> {
    if (config.backend === 'webgpu') {
      throw new Error(
        'Este port comunitario de Pocket TTS solo ejecuta inferencia en WebAssembly (CPU).'
      );
    }

    const key = `${config.modelId}::${config.voiceId}::wasm`;
    if (
      this.loadedKey === key &&
      this.bundle &&
      this.tokenizer &&
      this.pkvVoice &&
      this.mimiTemplate &&
      this.textConditioner &&
      this.flowLmMain &&
      this.flowLmFlow &&
      this.mimiDecoder
    ) {
      this.cancelled = false;
      this.downloadedBytesTotal = 0;
      return;
    }

    await this.dispose();
    this.cancelled = false;
    this.downloadedBytesTotal = 0;

    ort.env.wasm.wasmPaths = { wasm: ortWasmUrl, mjs: ortMjsUrl };
    ort.env.wasm.proxy = false;
    const isolated = typeof crossOriginIsolated !== 'undefined' && Boolean(crossOriginIsolated);
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
    ort.env.wasm.numThreads = !isolated
      ? 1
      : isMobile
        ? Math.min(2, Math.max(1, cores))
        : cores <= 4
          ? Math.min(2, Math.max(1, cores))
          : Math.min(4, cores - 1);

    try {
      onProgress?.({
        stage: 'downloading',
        message: 'Comprobando manifiesto Pocket TTS (francés · estelle)…',
        progress: 2,
      });

      const bundleBuf = await this.fetchAndCacheFile('bundle.json', undefined, () => {});
      const bundle = JSON.parse(new TextDecoder().decode(bundleBuf)) as PocketBundleConfig;
      if (!bundle || !Array.isArray(bundle.files)) {
        throw new Error('El manifiesto bundle.json de Pocket TTS no es válido.');
      }
      this.bundle = bundle;

      const voiceRel = `voices/${config.voiceId || 'estelle'}.bin`;
      const manifestItems: Array<{ name: string; bytes?: number }> = [
        ...bundle.files.map((f) => ({ name: f.name, bytes: f.bytes })),
        { name: voiceRel, bytes: 3784724 },
      ];

      const totalManifestBytes = manifestItems.reduce((acc, item) => acc + (item.bytes ?? 0), 0);
      const loadedMap = new Map<string, number>();
      const buffers = new Map<string, ArrayBuffer>();

      for (const item of manifestItems) {
        if (this.cancelled) throw new Error('CANCELLED');
        const buf = await this.fetchAndCacheFile(item.name, item.bytes, (loaded, total) => {
          loadedMap.set(item.name, loaded);
          const sumLoaded = Array.from(loadedMap.values()).reduce((a, b) => a + b, 0);
          const denom = Math.max(1, totalManifestBytes || total);
          const pct = Math.min(88, Math.max(4, Math.round((sumLoaded / denom) * 84) + 4));
          onProgress?.({
            stage: 'downloading',
            message: `Descargando / verificando caché de ${item.name}…`,
            progress: pct,
            file: item.name,
            loadedBytes: sumLoaded,
            totalBytes: totalManifestBytes || undefined,
          });
        });
        loadedMap.set(item.name, buf.byteLength);
        buffers.set(item.name, buf);
      }

      if (this.cancelled) throw new Error('CANCELLED');

      onProgress?.({
        stage: 'initializing',
        message: 'Inicializando sesiones ONNX de Pocket TTS en WebAssembly…',
        progress: 92,
      });

      const tokenizerJson = JSON.parse(
        new TextDecoder().decode(buffers.get('tokenizer.json')!)
      ) as PocketTokenizerJson;
      this.tokenizer = new SentencePieceUnigram(tokenizerJson);
      this.pkvVoice = parsePkv1(buffers.get(voiceRel)!);
      this.mimiTemplate = parsePts1(buffers.get('mimi_init.bin')!);

      const sessionOpts: ort.InferenceSession.SessionOptions = {
        executionProviders: ['wasm'],
      };

      this.textConditioner = await ort.InferenceSession.create(
        buffers.get('text_conditioner.onnx')!,
        sessionOpts
      );
      this.flowLmMain = await ort.InferenceSession.create(
        buffers.get('flow_lm_main.onnx')!,
        sessionOpts
      );
      this.flowLmFlow = await ort.InferenceSession.create(
        buffers.get('flow_lm_flow.onnx')!,
        sessionOpts
      );
      this.mimiDecoder = await ort.InferenceSession.create(
        buffers.get('mimi_decoder.onnx')!,
        sessionOpts
      );

      if (this.cancelled) {
        await this.dispose();
        throw new Error('CANCELLED');
      }

      this.loadedKey = key;
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }

  private splitTextByMaxTokens(text: string, maxTokens: number): string[] {
    if (!this.tokenizer || !this.bundle) return [text];
    const prepared = preparePocketText(text, this.bundle.text);
    if (!prepared) return [];
    const tokens = this.tokenizer.encode(prepared);
    if (tokens.length <= maxTokens) {
      return [prepared];
    }

    const words = prepared.split(/\s+/).filter(Boolean);
    const chunks: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      const candPrepared = preparePocketText(candidate, this.bundle.text);
      if (this.tokenizer.encode(candPrepared).length <= maxTokens) {
        current = candidate;
      } else {
        if (current) {
          chunks.push(preparePocketText(current, this.bundle.text));
        }
        current = word;
      }
    }
    if (current) {
      chunks.push(preparePocketText(current, this.bundle.text));
    }
    return chunks.filter(Boolean);
  }

  private async synthesizeSubChunk(
    chunkText: string,
    signal?: AbortSignal
  ): Promise<Float32Array> {
    if (
      !this.bundle ||
      !this.tokenizer ||
      !this.pkvVoice ||
      !this.mimiTemplate ||
      !this.textConditioner ||
      !this.flowLmMain ||
      !this.flowLmFlow ||
      !this.mimiDecoder
    ) {
      throw new Error('Pocket TTS no está cargado todavía.');
    }

    const tokenIds = this.tokenizer.encode(chunkText);
    if (tokenIds.length === 0) {
      return new Float32Array(0);
    }

    const condInName = this.textConditioner.inputNames[0] ?? 'token_ids';
    const condOutName = this.textConditioner.outputNames[0] ?? 'text_embeddings';
    const idsBigInt = BigInt64Array.from(tokenIds, (t) => BigInt(t));
    const condResult = await this.textConditioner.run({
      [condInName]: new ort.Tensor('int64', idsBigInt, [1, tokenIds.length]),
    });
    const textEmbeddings = condResult[condOutName];

    const kvState = instantiateVoiceKvState(this.pkvVoice, this.bundle.capacity);
    const emptySeq = new ort.Tensor('float32', new Float32Array(0), [
      1,
      0,
      this.bundle.latent_dim,
    ]);
    const promptOut = await this.flowLmMain.run({
      sequence: emptySeq,
      text_embeddings: textEmbeddings,
      ...kvState,
    });
    let step = mergeKvDeltaState(
      kvState,
      promptOut,
      this.bundle.layers,
      this.bundle.heads,
      this.bundle.capacity,
      this.bundle.head_dim
    );

    const emptyTextEmb = new ort.Tensor('float32', new Float32Array(0), [
      1,
      0,
      this.bundle.conditioning_dim,
    ]);
    const wordCount = chunkText.split(/\s+/).filter(Boolean).length;
    const framesAfterEos = (wordCount <= 4 ? 3 : 1) + 2;
    const maxFrames = Math.max(
      12,
      Math.min(
        Math.ceil((wordCount + 1) * 18 + 25),
        this.bundle.capacity - step - 1
      )
    );
    const noiseStd = Math.sqrt(Math.max(0.01, this.bundle.temperature));
    const sTensor = new ort.Tensor('float32', new Float32Array([0.0]), [1, 1]);
    const tTensor = new ort.Tensor('float32', new Float32Array([1.0]), [1, 1]);

    let eosStep: number | null = null;
    let prevLatent: Float32Array | null = null;
    const mimiState = instantiateMimiState(this.mimiTemplate, this.mimiDecoder.inputNames);
    const mimiLatentInputName =
      this.mimiDecoder.inputNames.find((n) => !n.startsWith('state_')) ?? 'latent';
    const mimiAudioOutputName =
      this.mimiDecoder.outputNames.find((n) => !n.startsWith('out_state_')) ?? 'audio';
    const audioFrames: Float32Array[] = [];

    for (let frame = 0; frame < maxFrames; frame++) {
      if (this.cancelled || signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const seqBuf = new Float32Array(this.bundle.latent_dim);
      if (prevLatent) {
        seqBuf.set(prevLatent);
      } else {
        seqBuf.fill(Number.NaN);
      }

      const mainOut = await this.flowLmMain.run({
        sequence: new ort.Tensor('float32', seqBuf, [1, 1, this.bundle.latent_dim]),
        text_embeddings: emptyTextEmb,
        ...kvState,
      });

      step = mergeKvDeltaState(
        kvState,
        mainOut,
        this.bundle.layers,
        this.bundle.heads,
        this.bundle.capacity,
        this.bundle.head_dim
      );

      const conditioning = mainOut.conditioning;
      const eosLogit = Number((mainOut.eos_logit.data as Float32Array)[0]);
      if (
        eosStep === null &&
        frame >= MIN_FRAMES_BEFORE_EOS &&
        eosLogit > this.bundle.eos_threshold
      ) {
        eosStep = frame;
      }

      const noise = createGaussianNoise(this.bundle.latent_dim, noiseStd);
      const flowOut = await this.flowLmFlow.run({
        c: conditioning,
        s: sTensor,
        t: tTensor,
        x: new ort.Tensor('float32', noise, [1, this.bundle.latent_dim]),
      });

      const flowDirName = this.flowLmFlow.outputNames[0] ?? 'flow_dir';
      const flowDir = flowOut[flowDirName].data as Float32Array;
      const nextLatent = new Float32Array(this.bundle.latent_dim);
      for (let d = 0; d < this.bundle.latent_dim; d++) {
        nextLatent[d] = noise[d] + flowDir[d];
      }
      prevLatent = nextLatent;

      const mimiOut = await this.mimiDecoder.run({
        [mimiLatentInputName]: new ort.Tensor('float32', nextLatent, [
          1,
          1,
          this.bundle.latent_dim,
        ]),
        ...mimiState,
      });

      for (const name of Object.keys(mimiState)) {
        const nextTensor = mimiOut[`out_${name}`] as ort.Tensor | undefined;
        if (nextTensor) {
          mimiState[name] = nextTensor;
        }
      }

      const rawPcm = mimiOut[mimiAudioOutputName].data as Float32Array;
      audioFrames.push(new Float32Array(rawPcm));

      if (eosStep !== null && frame >= eosStep + framesAfterEos) {
        break;
      }
      if (step >= this.bundle.capacity - 1) {
        break;
      }
    }

    if (audioFrames.length === 0) {
      return new Float32Array(0);
    }

    const totalSamples = audioFrames.reduce((acc, f) => acc + f.length, 0);
    const pcm = new Float32Array(totalSamples);
    let offset = 0;
    for (const framePcm of audioFrames) {
      pcm.set(framePcm, offset);
      offset += framePcm.length;
    }

    // 5 ms fade-in al inicio del fragmento para evitar clics del estado inicial Mimi
    const fadeSamples = Math.min(pcm.length, Math.round(this.bundle.sample_rate / 200));
    for (let i = 0; i < fadeSamples; i++) {
      pcm[i] *= i / fadeSamples;
    }

    return pcm;
  }

  public async synthesize(
    text: string,
    options: TTSSynthesisOptions,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<TTSAudioResult> {
    if (!this.bundle || !this.flowLmMain) {
      throw new Error('El modelo Pocket TTS no está cargado todavía.');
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
    const sampleRate = this.bundle.sample_rate || 24000;

    for (let i = 0; i < segments.length; i++) {
      if (this.cancelled || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      const segment = segments[i];
      const subChunks = this.splitTextByMaxTokens(segment.text, this.bundle.max_tokens);
      if (subChunks.length === 0) {
        warnings.push(`El fragmento ${i + 1} no contenía texto pronunciable.`);
        continue;
      }

      const subPcms: Float32Array[] = [];
      for (let sIdx = 0; sIdx < subChunks.length; sIdx++) {
        if (this.cancelled || options.signal?.aborted) {
          throw new Error('CANCELLED');
        }
        const pct = Math.min(
          95,
          Math.max(8, Math.round(((i + sIdx / subChunks.length) / segments.length) * 86) + 6)
        );
        onProgress?.({
          stage: 'synthesizing',
          message: `Sintetizando con Pocket TTS (${options.voiceId}) · fragmento ${i + 1}/${segments.length}…`,
          progress: pct,
        });

        const subPcm = await this.synthesizeSubChunk(subChunks[sIdx], options.signal);
        if (subPcm.length > 0) {
          subPcms.push(subPcm);
        }
      }

      const totalLen = subPcms.reduce((acc, a) => acc + a.length, 0);
      if (totalLen === 0) {
        warnings.push(`El fragmento ${i + 1} no produjo muestras de audio.`);
        continue;
      }

      const mergedSeg = new Float32Array(totalLen);
      let cursor = 0;
      for (const p of subPcms) {
        mergedSeg.set(p, cursor);
        cursor += p.length;
      }

      items.push({
        pcm: mergedSeg,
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
      throw new Error('Pocket TTS no generó muestras de audio válidas.');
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
    const sessions = [
      this.textConditioner,
      this.flowLmMain,
      this.flowLmFlow,
      this.mimiDecoder,
    ];
    for (const session of sessions) {
      if (session && typeof session.release === 'function') {
        try {
          await session.release();
        } catch {
          // Ignorar errores menores al liberar sesiones ORT
        }
      }
    }
    this.textConditioner = null;
    this.flowLmMain = null;
    this.flowLmFlow = null;
    this.mimiDecoder = null;
    this.bundle = null;
    this.tokenizer = null;
    this.pkvVoice = null;
    this.mimiTemplate = null;
    this.loadedKey = null;
  }
}
