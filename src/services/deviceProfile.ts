import type { WhisperModelId } from '../types/transcription';

export type DeviceTier = 'minimum' | 'medium' | 'high';

export interface DeviceCapabilitiesInput {
  userAgent: string;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number;
  webgpuAvailable: boolean | null;
  crossOriginIsolated: boolean;
}

export interface DeviceRecommendation {
  tier: DeviceTier;
  isAndroid: boolean;
  isMobile: boolean;
  recommendedModelId: WhisperModelId;
  hiddenModelIds: WhisperModelId[];
  maxAudioDurationSeconds: number | null;
  wasmThreadCap: number;
  reason: string;
  unverifiedNotice: string;
}

export interface BrowserActivityState {
  isTranscribing: boolean;
  isLiveActive: boolean;
  isTtsBusy: boolean;
  isExportingMp3: boolean;
}

export const MODEL_OVERRIDE_STORAGE_KEY = 'escriba-local:whisper-model-override';
export const MINIMUM_PROFILE_MAX_AUDIO_SECONDS = 180; // 3 minutos en perfil mínimo para evitar OOM

interface NavigatorWithDeviceMemory {
  deviceMemory?: number;
}

export function isAndroidUserAgent(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

export function isMobileUserAgent(userAgent: string): boolean {
  return /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini|mobile/i.test(userAgent);
}

export function detectDeviceCapabilities(
  webgpuAvailable: boolean | null = null
): DeviceCapabilitiesInput {
  if (typeof navigator === 'undefined') {
    return {
      userAgent: '',
      deviceMemoryGb: null,
      hardwareConcurrency: 2,
      webgpuAvailable,
      crossOriginIsolated: false,
    };
  }

  const navWithMem = navigator as Navigator & NavigatorWithDeviceMemory;
  const rawMemory = navWithMem.deviceMemory;
  const deviceMemoryGb =
    typeof rawMemory === 'number' && Number.isFinite(rawMemory) && rawMemory > 0
      ? rawMemory
      : null;

  const rawCores = navigator.hardwareConcurrency;
  const hardwareConcurrency =
    typeof rawCores === 'number' && Number.isFinite(rawCores) && rawCores >= 1
      ? Math.floor(rawCores)
      : 2;

  const isolated =
    typeof globalThis !== 'undefined' && 'crossOriginIsolated' in globalThis
      ? Boolean(globalThis.crossOriginIsolated)
      : false;

  return {
    userAgent: navigator.userAgent || '',
    deviceMemoryGb,
    hardwareConcurrency,
    webgpuAvailable,
    crossOriginIsolated: isolated,
  };
}

/**
 * Limita el número de hilos WASM para no saturar RAM ni CPU en Android.
 * Sin aislamiento COOP/COEP solo es posible 1 hilo.
 */
export function computeSafeWasmThreads(
  crossOriginIsolated: boolean,
  hardwareConcurrency: number,
  isMobile: boolean
): number {
  if (!crossOriginIsolated) {
    return 1;
  }
  const safeCores =
    Number.isFinite(hardwareConcurrency) && hardwareConcurrency >= 1
      ? Math.floor(hardwareConcurrency)
      : 1;
  if (safeCores <= 1) {
    return 1;
  }
  if (isMobile) {
    return Math.min(2, safeCores);
  }
  if (safeCores <= 2) {
    return 2;
  }
  if (safeCores <= 4) {
    return 2;
  }
  return Math.min(4, safeCores - 1);
}

/**
 * Clasifica el dispositivo de forma determinista y sin efectos secundarios.
 * Las métricas en hardware Android físico siguen marcadas como «sin verificar».
 */
export function recommendModelForDevice(input: DeviceCapabilitiesInput): DeviceRecommendation {
  const isAndroid = isAndroidUserAgent(input.userAgent);
  const isMobile = isAndroid || isMobileUserAgent(input.userAgent);
  const mem = input.deviceMemoryGb;
  const cores = input.hardwareConcurrency;
  const hasWebGpu = input.webgpuAvailable === true;

  let tier: DeviceTier;
  let recommendedModelId: WhisperModelId;
  let reason: string;

  if (isMobile) {
    if ((mem !== null && mem <= 4) || (mem === null && cores <= 4)) {
      tier = 'minimum';
      recommendedModelId = 'onnx-community/whisper-tiny';
      reason =
        mem !== null
          ? `Dispositivo móvil con ≤${mem} GB de RAM reportados: se recomienda Whisper Tiny para evitar cierres por memoria.`
          : 'Dispositivo móvil con pocos núcleos o RAM no reportada: se recomienda Whisper Tiny por seguridad.';
    } else if (mem !== null && mem > 8 && hasWebGpu) {
      tier = 'high';
      recommendedModelId = 'onnx-community/whisper-base';
      reason = `Dispositivo móvil con >8 GB de RAM (${mem} GB) y WebGPU disponible: se recomienda Base (Small disponible manualmente).`;
    } else {
      tier = 'medium';
      recommendedModelId = 'onnx-community/whisper-base';
      reason =
        mem !== null
          ? `Dispositivo móvil de gama media (${mem} GB de RAM reportados): se recomienda Whisper Base.`
          : 'Dispositivo móvil de gama media: se recomienda Whisper Base como punto de partida.';
    }
  } else {
    if (mem !== null && mem <= 4 && !hasWebGpu) {
      tier = 'minimum';
      recommendedModelId = 'onnx-community/whisper-tiny';
      reason = 'Equipo de escritorio con memoria limitada (≤4 GB) y sin WebGPU: se recomienda Whisper Tiny.';
    } else if (hasWebGpu && (mem === null || mem >= 8) && cores >= 4) {
      tier = 'high';
      recommendedModelId = 'onnx-community/whisper-base';
      reason = 'Equipo de escritorio con WebGPU activo: Base recomendado (Small y Large v3 Turbo disponibles).';
    } else {
      tier = 'medium';
      recommendedModelId = 'onnx-community/whisper-base';
      reason = 'Equipo de escritorio estándar: Whisper Base ofrece buen equilibrio entre fidelidad y velocidad.';
    }
  }

  const hiddenModelIds: WhisperModelId[] = isMobile
    ? ['onnx-community/whisper-large-v3-turbo']
    : [];

  const maxAudioDurationSeconds =
    tier === 'minimum' ? MINIMUM_PROFILE_MAX_AUDIO_SECONDS : null;

  const wasmThreadCap = computeSafeWasmThreads(input.crossOriginIsolated, cores, isMobile);

  return {
    tier,
    isAndroid,
    isMobile,
    recommendedModelId,
    hiddenModelIds,
    maxAudioDurationSeconds,
    wasmThreadCap,
    reason,
    unverifiedNotice: isMobile
      ? 'Perfil orientativo («sin verificar» en dispositivo Android físico). Ajusta según los tiempos de tu informe de diagnóstico.'
      : 'Perfil calculado en el navegador. Las métricas móviles permanecen «sin verificar» hasta probar en Android físico.',
  };
}

export function shouldDeferSwReload(activity: BrowserActivityState): boolean {
  return (
    activity.isTranscribing ||
    activity.isLiveActive ||
    activity.isTtsBusy ||
    activity.isExportingMp3
  );
}

const VALID_WHISPER_IDS: ReadonlySet<WhisperModelId> = new Set<WhisperModelId>([
  'onnx-community/whisper-tiny',
  'onnx-community/whisper-base',
  'onnx-community/whisper-small',
  'onnx-community/whisper-large-v3-turbo',
]);

export function loadUserModelOverride(): WhisperModelId | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MODEL_OVERRIDE_STORAGE_KEY);
    if (raw && VALID_WHISPER_IDS.has(raw as WhisperModelId)) {
      return raw as WhisperModelId;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveUserModelOverride(modelId: WhisperModelId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MODEL_OVERRIDE_STORAGE_KEY, modelId);
  } catch {
    // Ignorar si almacenamiento local está restringido
  }
}

export function clearUserModelOverride(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MODEL_OVERRIDE_STORAGE_KEY);
  } catch {
    // Ignorar
  }
}

export function tierLabelEs(tier: DeviceTier): string {
  switch (tier) {
    case 'minimum':
      return 'Mínimo';
    case 'medium':
      return 'Medio';
    case 'high':
      return 'Alto';
  }
}
