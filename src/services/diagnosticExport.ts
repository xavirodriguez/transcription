import { MODEL_CATALOG } from '../constants/modelCatalog';
import { detectDeviceCapabilities, recommendModelForDevice } from './deviceProfile';
import { runLocalOfflineAudit } from './offlineAudit';
import { getBrowserAndOSInfo } from './ttsController';
import type { EngineDiagnosticReport } from '../types/transcription';

export interface StorageQuotaSnapshot {
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
  supported: boolean;
}

export interface ExportableAndroidDiagnosticReport {
  exportedAtIso: string;
  verificationStatus: 'sin verificar en dispositivo Android físico';
  browser: string;
  os: string;
  userAgent: string;
  isOnline: boolean;
  isSecureContext: boolean;
  crossOriginIsolated: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  webgpuAvailable: boolean | null;
  deviceProfile: {
    tier: string;
    isAndroid: boolean;
    isMobile: boolean;
    recommendedModelId: string;
    wasmThreadCap: number;
    maxAudioDurationSeconds: number | null;
  };
  storage: StorageQuotaSnapshot;
  timings: {
    lastWhisperReport: EngineDiagnosticReport | null;
    note: string;
  };
  offlineAuditSummary: {
    serviceWorkerState: string;
    appShellOfflineReady: boolean;
    anyWhisperOfflineReady: boolean;
    anyVoiceOfflineReady: boolean;
    totalLocalBytes: number;
    whisperCacheBytes: number;
    kokoroBytes: number;
    piperBytes: number;
    pocketBytes: number;
    supertonicBytes: number;
    indexedDbBytes: number;
    warnings: string[];
  };
  modelCatalog: typeof MODEL_CATALOG;
}

export async function inspectStorageQuota(): Promise<StorageQuotaSnapshot> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return {
      usageBytes: null,
      quotaBytes: null,
      persisted: null,
      supported: false,
    };
  }

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let persisted: boolean | null = null;

  if (typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
    } catch {
      usageBytes = null;
      quotaBytes = null;
    }
  }

  if (typeof navigator.storage.persisted === 'function') {
    try {
      persisted = await navigator.storage.persisted();
    } catch {
      persisted = null;
    }
  }

  return {
    usageBytes,
    quotaBytes,
    persisted,
    supported: true,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function buildExportableDiagnosticReport(
  webgpuAvailable: boolean | null,
  lastWhisperReport: EngineDiagnosticReport | null = null
): Promise<ExportableAndroidDiagnosticReport> {
  const { browser, os } = getBrowserAndOSInfo();
  const caps = detectDeviceCapabilities(webgpuAvailable);
  const rec = recommendModelForDevice(caps);
  const [storage, audit] = await Promise.all([inspectStorageQuota(), runLocalOfflineAudit()]);

  return {
    exportedAtIso: new Date().toISOString(),
    verificationStatus: 'sin verificar en dispositivo Android físico',
    browser,
    os,
    userAgent: caps.userAgent,
    isOnline: audit.isOnline,
    isSecureContext: audit.isSecureContext,
    crossOriginIsolated: caps.crossOriginIsolated,
    hardwareConcurrency: caps.hardwareConcurrency,
    deviceMemoryGb: caps.deviceMemoryGb,
    webgpuAvailable,
    deviceProfile: {
      tier: rec.tier,
      isAndroid: rec.isAndroid,
      isMobile: rec.isMobile,
      recommendedModelId: rec.recommendedModelId,
      wasmThreadCap: rec.wasmThreadCap,
      maxAudioDurationSeconds: rec.maxAudioDurationSeconds,
    },
    storage,
    timings: {
      lastWhisperReport,
      note: lastWhisperReport
        ? 'Tiempos medidos en la última ejecución de autodiagnóstico en este navegador.'
        : 'Aún no se ha ejecutado una micro-prueba Whisper en esta sesión («sin verificar»).',
    },
    offlineAuditSummary: {
      serviceWorkerState: audit.serviceWorkerState,
      appShellOfflineReady: audit.appShellOfflineReady,
      anyWhisperOfflineReady: audit.anyWhisperOfflineReady,
      anyVoiceOfflineReady: audit.anyVoiceOfflineReady,
      totalLocalBytes: audit.totalLocalBytes,
      whisperCacheBytes: audit.whisperCacheBytes,
      kokoroBytes: audit.kokoroBytes,
      piperBytes: audit.piperBytes,
      pocketBytes: audit.pocketBytes,
      supertonicBytes: audit.supertonicBytes,
      indexedDbBytes: audit.indexedDbBytes,
      warnings: audit.warnings,
    },
    modelCatalog: MODEL_CATALOG,
  };
}

export function downloadDiagnosticJson(report: ExportableAndroidDiagnosticReport): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `escriba-local-diagnostico-${stamp}.json`;
  const json = JSON.stringify(report, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}
