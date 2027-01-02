import type { ActiveBackend, DevicePreference } from './transcription';

export type LiveTranslationModelId =
  | 'onnx-community/whisper-tiny'
  | 'onnx-community/whisper-base'
  | 'onnx-community/whisper-small';

export type InterpreterWhisperLanguage =
  | 'spanish'
  | 'english'
  | 'french'
  | 'german'
  | 'italian'
  | 'portuguese'
  | 'dutch'
  | 'polish'
  | 'greek'
  | 'romanian';

export type InterpreterIsoLanguage =
  | 'es'
  | 'en'
  | 'fr'
  | 'de'
  | 'it'
  | 'pt'
  | 'nl'
  | 'pl'
  | 'el'
  | 'ro';

export type InterpreterExportMode = 'translated' | 'source' | 'both';

export type LiveSessionStatus =
  | 'idle'
  | 'requesting_mic'
  | 'loading_model'
  | 'listening'
  | 'translating'
  | 'stopping'
  | 'stopped'
  | 'error';

export type LiveLoadingPhase = 'whisper' | 'translator' | null;

export type VadSplitReason = 'silence' | 'max_duration' | 'stop_flush';

export interface TranslationRequest {
  text: string;
  sourceLanguage: InterpreterIsoLanguage;
  targetLanguage: InterpreterIsoLanguage;
}

export interface TranslationResult {
  translatedText: string;
  processingTimeMs: number;
  backendUsed: ActiveBackend;
  fallbackNotice?: string | null;
}

export interface LiveTranslationConfig {
  sourceLanguage: InterpreterWhisperLanguage;
  targetLanguage: InterpreterWhisperLanguage;
  modelId: LiveTranslationModelId;
  devicePreference: DevicePreference;
}

export interface LiveTranslationSegment {
  id: string;
  index: number;
  sourceText: string;
  translatedText: string;
  sourceLanguage: InterpreterWhisperLanguage;
  targetLanguage: InterpreterWhisperLanguage;
  capturedAt: number;
  completedAt: number;
  audioDurationMs: number;
  asrProcessingMs: number;
  translationProcessingMs: number;
  processingMs: number;
  latencyMs: number;
  backendUsed: ActiveBackend;
  translationBackendUsed: ActiveBackend;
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
  loadingPhase: LiveLoadingPhase;
  activeBackend: ActiveBackend | null;
  activeTranslationBackend: ActiveBackend | null;
  fallbackNotice: string | null;
  errorMessage: string | null;
  errorReason: MicFailureReason | null;
  provisionalText: string;
  translationPending: boolean;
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
