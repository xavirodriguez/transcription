export type WhisperModelId =
  | 'onnx-community/whisper-tiny'
  | 'onnx-community/whisper-base'
  | 'onnx-community/whisper-small'
  | 'onnx-community/whisper-large-v3-turbo';

export type DevicePreference = 'auto' | 'webgpu' | 'wasm';
export type ActiveBackend = 'webgpu' | 'wasm';

export type PipelineStage =
  | 'idle'
  | 'extracting_audio'
  | 'loading_model'
  | 'transcribing'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface WhisperModelOption {
  id: WhisperModelId;
  label: string;
  shortLabel: string;
  approxSizeLabel: string;
  recommendedFor: string;
  requiresStrongWebGPU: boolean;
  webgpuDtype: {
    encoder_model: 'fp32' | 'fp16' | 'q4';
    decoder_model_merged: 'q4' | 'q8' | 'fp16';
  };
  wasmDtype: 'q8' | 'q4';
}

export interface LanguageOption {
  code: string;
  label: string;
}

export interface MediaFileInfo {
  file: File;
  name: string;
  sizeBytes: number;
  durationSeconds: number;
  format: 'mp3' | 'mp4';
  mimeType: string;
  objectUrl: string;
}

export interface TranscriptionConfig {
  modelId: WhisperModelId;
  language: string; // 'auto' or Whisper language name e.g. 'spanish'
  devicePreference: DevicePreference;
  includeTimestamps: boolean;
}

export interface ModelFileProgress {
  file: string;
  status: string;
  progress: number;
  loaded?: number;
  total?: number;
}

export interface TranscriptChunk {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface TranscriptResult {
  text: string;
  chunks: TranscriptChunk[];
  backendUsed: ActiveBackend;
  modelId: WhisperModelId;
  languageSetting: string;
  processingTimeMs: number;
  audioDurationSeconds: number;
}

export interface ProgressSnapshot {
  stage: PipelineStage;
  message: string;
  ffmpegProgress: number; // 0..100
  modelFiles: Record<string, ModelFileProgress>;
  overallModelProgress: number; // 0..100
  transcriptionProgress: number; // 0..100
  streamingPreview: string;
  activeBackend: ActiveBackend | null;
}
