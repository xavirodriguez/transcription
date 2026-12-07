export type TTSEngineId = 'kokoro' | 'piper';
export type TTSBackend = 'webgpu' | 'wasm';
export type TTSMp3Bitrate = 128 | 192;

export interface TTSSegmentationSettings {
  maxCharsPerSegment: number;
  sentencePauseMs: number;
  paragraphPauseMs: number;
}

export interface TTSTimedSegment {
  index: number;
  text: string;
  startSec: number;
  endSec: number;
  pauseAfterMs: number;
}

export interface TTSEngineProfile {
  profileId: string;
  engineId: TTSEngineId;
  label: string;
  shortLabel: string;
  modelId: string;
  modelRepo: string;
  voiceId: string;
  voiceLabel: string;
  backend: TTSBackend;
  dtype: 'fp32' | 'q8';
  modelLicense: string;
  voiceLicense: string;
  approxDownloadLabel: string;
  recommendedFor: string;
  supportsSpeedControl: boolean;
}

export interface TTSEngineConfig {
  engineId: TTSEngineId;
  modelId: string;
  voiceId: string;
  backend: TTSBackend;
  dtype: 'fp32' | 'q8';
}

export interface TTSSynthesisOptions {
  voiceId: string;
  speed?: number;
  segmentation?: TTSSegmentationSettings;
  signal?: AbortSignal;
}

export interface TTSProgressInfo {
  stage: 'downloading' | 'initializing' | 'phonemizing' | 'synthesizing' | 'encoding';
  message: string;
  progress: number; // 0..100
  file?: string;
  loadedBytes?: number;
  totalBytes?: number;
}

export interface TTSAudioResult {
  pcm: Float32Array;
  sampleRate: number;
  channels: number;
  durationSeconds: number;
  segmentCount: number;
  totalPauseMs: number;
  segments: TTSTimedSegment[];
  phonemes?: string;
  warnings?: string[];
}

export interface TTSEngine {
  load(config: TTSEngineConfig, onProgress?: (info: TTSProgressInfo) => void): Promise<void>;
  synthesize(
    text: string,
    options: TTSSynthesisOptions,
    onProgress?: (info: TTSProgressInfo) => void
  ): Promise<TTSAudioResult>;
  cancel(): Promise<void>;
  dispose(): Promise<void>;
}

export interface TTSDiagnosticReport {
  browser: string;
  os: string;
  webgpuAvailable: boolean;
  engineId: TTSEngineId;
  modelId: string;
  voiceId: string;
  backend: TTSBackend;
  downloadedBytes: number;
  fromCacheLikely: boolean;
  loadTimeMs: number;
  generationTimeMs: number;
  audioDurationSeconds: number;
  segmentCount: number;
  totalPauseMs: number;
  segments: TTSTimedSegment[];
  realTimeFactor: number;
  approxMemoryMB: number | null;
  phonemes?: string;
  warnings: string[];
}

export type TTSErrorCode =
  | 'WEBGPU_UNAVAILABLE'
  | 'WASM_UNSUPPORTED'
  | 'OFFLINE_MODEL_MISSING'
  | 'OUT_OF_MEMORY'
  | 'DOWNLOAD_FAILED'
  | 'CACHE_CORRUPTED'
  | 'PHONEMIZATION_FAILED'
  | 'EMPTY_TEXT'
  | 'TEXT_TOO_LONG'
  | 'EMPTY_AUDIO'
  | 'CONCURRENT_GENERATION'
  | 'CANCELLED'
  | 'WORKER_CRASHED'
  | 'UNKNOWN';

export interface TTSAppError {
  code: TTSErrorCode;
  title: string;
  message: string;
  recoverable: boolean;
  suggestedAction: string;
}

export interface TTSCacheStatus {
  kokoroCached: boolean;
  kokoroFp32Cached: boolean;
  kokoroQ8Cached: boolean;
  kokoroVoicesCached: boolean;
  kokoroBytes: number;
  piperCached: boolean;
  piperOpfsVoices: string[];
  piperBytes: number;
  totalTtsBytes: number;
}

export interface TTSStudyPreset {
  id: string;
  label: string;
  description: string;
  text: string;
}

export interface TTSMp3EvaluationReport {
  bitrateKbps: TTSMp3Bitrate;
  loadTimeMs: number;
  encodeTimeMs: number;
  wavSizeBytes: number;
  mp3SizeBytes: number;
  savingsPercent: number;
  fromLoadedInstance: boolean;
}

export interface TTSSessionTake {
  id: string;
  text: string;
  createdAt: number;
  audioUrl: string;
  wavBlob: Blob;
  wavSizeBytes: number;
  sampleRate: number;
  profileId: string;
  profileLabel: string;
  engineId: TTSEngineId;
  voiceId: string;
  backend: TTSBackend;
  durationSeconds: number;
  generationTimeMs: number;
  loadTimeMs: number;
  downloadedBytes: number;
  fromCacheLikely: boolean;
  realTimeFactor: number;
  speed: number;
  segmentCount: number;
  totalPauseMs: number;
  segments: TTSTimedSegment[];
  phonemes?: string;
  warnings: string[];
  mp3Url?: string;
  mp3Blob?: Blob;
  mp3Report?: TTSMp3EvaluationReport;
}

export type TTSWorkerRequest =
  | {
      type: 'LOAD_MODEL';
      requestId: string;
      payload: TTSEngineConfig;
    }
  | {
      type: 'SYNTHESIZE';
      requestId: string;
      payload: {
        text: string;
        config: TTSEngineConfig;
        speed?: number;
        segmentation?: TTSSegmentationSettings;
      };
    }
  | {
      type: 'CANCEL';
      requestId?: string;
    }
  | {
      type: 'DISPOSE';
      requestId?: string;
    };

export type TTSWorkerResponse =
  | {
      type: 'MODEL_PROGRESS';
      requestId: string;
      payload: TTSProgressInfo;
    }
  | {
      type: 'MODEL_READY';
      requestId: string;
      payload: {
        loadTimeMs: number;
        downloadedBytes: number;
        fromCacheLikely: boolean;
        warnings: string[];
      };
    }
  | {
      type: 'SYNTHESIS_PROGRESS';
      requestId: string;
      payload: TTSProgressInfo;
    }
  | {
      type: 'SYNTHESIS_COMPLETE';
      requestId: string;
      payload: {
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
      };
    }
  | {
      type: 'CANCELLED';
      requestId?: string;
    }
  | {
      type: 'DISPOSED';
      requestId?: string;
    }
  | {
      type: 'ERROR';
      requestId?: string;
      payload: TTSAppError;
    };
