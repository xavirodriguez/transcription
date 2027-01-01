import type { ActiveBackend, DevicePreference } from './transcription';

export type LiveTranslationModelId =
  | 'onnx-community/whisper-tiny'
  | 'onnx-community/whisper-base'
  | 'onnx-community/whisper-small';

export type LiveSessionStatus =
  | 'idle'
  | 'requesting_mic'
  | 'loading_model'
  | 'listening'
  | 'translating'
  | 'stopping'
  | 'stopped'
  | 'error';

export type VadSplitReason = 'silence' | 'max_duration' | 'stop_flush';

export interface LiveTranslationConfig {
  sourceLanguage: string;
  modelId: LiveTranslationModelId;
  devicePreference: DevicePreference;
}

export interface LiveTranslationSegment {
  id: string;
  index: number;
  text: string;
  capturedAt: number;
  completedAt: number;
  audioDurationMs: number;
  processingMs: number;
  latencyMs: number;
  backendUsed: ActiveBackend;
  splitReason: VadSplitReason;
}

export interface LiveQueueSnapshot {
  pendingCount: number;
  pendingDurationMs: number;
  maxPendingCount: number;
  maxPendingDurationMs: number;
  isProcessing: boolean;
  saturated: boolean;
  warningMessage: string | null;
  rejectedCount: number;
}

export interface LiveLatencyMetrics {
  completedCount: number;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  lastProcessingMs: number | null;
}

export interface LiveModelProgress {
  overallProgress: number;
  substageLabel: string;
  message: string;
}

export type MicPermissionState = 'granted' | 'prompt' | 'denied' | 'unknown';

export type MicFailureReason =
  | 'iframe_policy'
  | 'user_denied'
  | 'no_device'
  | 'in_use'
  | 'unsupported'
  | 'other';

export interface LiveAudioEnvironmentDiagnostics {
  supported: boolean;
  inIframe: boolean;
  policyAllowsMic: boolean | null;
  permissionState: MicPermissionState;
  blockingCause: MicFailureReason | null;
  reason: string | null;
}

export interface LiveSessionSnapshot {
  status: LiveSessionStatus;
  statusMessage: string;
  activeBackend: ActiveBackend | null;
  fallbackNotice: string | null;
  errorMessage: string | null;
  errorReason: MicFailureReason | null;
  provisionalText: string;
  segments: LiveTranslationSegment[];
  queue: LiveQueueSnapshot;
  metrics: LiveLatencyMetrics;
  modelProgress: LiveModelProgress | null;
  micLevelRms: number;
  sessionElapsedMs: number;
  intakePaused: boolean;
  deviceNotice?: string | null;
  nativeSampleRate?: number | null;
}
