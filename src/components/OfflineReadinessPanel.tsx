import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ANDROID_MANUAL_TEST_SCRIPT, MODEL_CATALOG } from '../constants/modelCatalog';
import {
  buildExportableDiagnosticReport,
  downloadDiagnosticJson,
  inspectStorageQuota,
  requestPersistentStorage,
  type StorageQuotaSnapshot,
} from '../services/diagnosticExport';
import {
  applyServiceWorkerUpdate,
  cleanIncompleteModelEntries,
  clearSingleWhisperModelCache,
  detectIncompleteModelEntries,
  runLocalOfflineAudit,
  subscribeServiceWorkerState,
  type IncompleteCacheEntry,
  type OfflineAuditReport,
  type ServiceWorkerUpdateState,
} from '../services/offlineAudit';
import {
  clearKokoroCache,
  clearPiperCache,
  clearPocketCache,
  clearSupertonicCache,
} from '../services/ttsController';
import type { EngineDiagnosticReport } from '../types/transcription';
import { formatBytes } from '../utils/formatters';

const NODE_PORTABLE_CMD = 'npm run build && node serve.mjs';
const PYTHON_PORTABLE_CMD = 'python -m http.server 3000 -d dist';

interface OfflineReadinessPanelProps {
  webgpuAvailable?: boolean | null;
  lastWhisperReport?: EngineDiagnosticReport | null;
  deferSwReload?: boolean;
}

function swStateLabel(state: OfflineAuditReport['serviceWorkerState']): string {
  switch (state) {
    case 'active':
      return 'Activo en pestaña';
    case 'waiting':
      return 'Actualización lista';
    case 'installing':
      return 'Cacheando recursos…';
    case 'unregistered':
      return 'Sin registrar todavía';
    case 'unsupported':
      return 'No disponible en este origen';
  }
}

export function OfflineReadinessPanel({
  webgpuAvailable = null,
  lastWhisperReport = null,
  deferSwReload = false,
}: OfflineReadinessPanelProps) {
  const [report, setReport] = useState<OfflineAuditReport | null>(null);
  const [quota, setQuota] = useState<StorageQuotaSnapshot | null>(null);
  const [incompleteEntries, setIncompleteEntries] = useState<IncompleteCacheEntry[]>([]);
  const [isAuditing, setIsAuditing] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isRequestingPersist, setIsRequestingPersist] = useState<boolean>(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [swState, setSwState] = useState<ServiceWorkerUpdateState>({
    offlineReady: false,
    needRefresh: false,
  });
  const [copiedKey, setCopiedKey] = useState<'node' | 'python' | null>(null);

  const handleRunAudit = useCallback(async () => {
    setIsAuditing(true);
    try {
      const [next, nextQuota, broken] = await Promise.all([
        runLocalOfflineAudit(),
        inspectStorageQuota(),
        detectIncompleteModelEntries(),
      ]);
      setReport(next);
      setQuota(nextQuota);
      setIncompleteEntries(broken);
    } finally {
      setIsAuditing(false);
    }
  }, []);

  useEffect(() => {
    void handleRunAudit();
    const unsub = subscribeServiceWorkerState((next) => {
      setSwState(next);
      if (next.offlineReady) {
        void handleRunAudit();
      }
    });

    const handleConnectivityChange = () => {
      void handleRunAudit();
    };
    window.addEventListener('online', handleConnectivityChange);
    window.addEventListener('offline', handleConnectivityChange);

    return () => {
      unsub();
      window.removeEventListener('online', handleConnectivityChange);
      window.removeEventListener('offline', handleConnectivityChange);
    };
  }, [handleRunAudit]);

  const handleExportReport = async () => {
    setIsExporting(true);
    setActionNotice(null);
    try {
      const exportPayload = await buildExportableDiagnosticReport(
        webgpuAvailable,
        lastWhisperReport
      );
      const filename = downloadDiagnosticJson(exportPayload);
      setActionNotice(`Informe exportado: ${filename}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleRequestPersistence = async () => {
    setIsRequestingPersist(true);
    setActionNotice(null);
    try {
      const granted = await requestPersistentStorage();
      const updatedQuota = await inspectStorageQuota();
      setQuota(updatedQuota);
      setActionNotice(
        granted
          ? 'El navegador concedió almacenamiento persistente para proteger tus modelos.'
          : 'El navegador no concedió persistencia automática todavía (puede depender de instalar la PWA o del uso frecuente).'
      );
    } finally {
      setIsRequestingPersist(false);
    }
  };

  const handleCleanIncomplete = async () => {
    if (deferSwReload || incompleteEntries.length === 0) return;
    const removed = await cleanIncompleteModelEntries(incompleteEntries);
    setActionNotice(`Se limpiaron ${removed} archivo(s) incompleto(s) o truncado(s).`);
    await handleRunAudit();
  };

  const handleDeleteModelBucket = async (kind: 'whisper-all' | 'whisper-tiny' | 'whisper-base' | 'whisper-small' | 'kokoro' | 'piper' | 'pocket' | 'supertonic') => {
    if (deferSwReload) {
      setActionNotice('Detén la grabación o procesamiento activo antes de borrar modelos.');
      return;
    }
    setActionNotice(null);
    if (kind === 'kokoro') await clearKokoroCache();
    else if (kind === 'piper') await clearPiperCache();
    else if (kind === 'pocket') await clearPocketCache();
    else if (kind === 'supertonic') await clearSupertonicCache();
    else if (kind === 'whisper-tiny') await clearSingleWhisperModelCache('whisper-tiny');
    else if (kind === 'whisper-base') await clearSingleWhisperModelCache('whisper-base');
    else if (kind === 'whisper-small') await clearSingleWhisperModelCache('whisper-small');
    else {
      await clearSingleWhisperModelCache('whisper');
    }
    setActionNotice('Caché seleccionada eliminada. El próximo uso la descargará de nuevo.');
    await handleRunAudit();
  };

  const handleCopyCommand = async (kind: 'node' | 'python', cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = cmd;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const overallReady = Boolean(report?.appShellOfflineReady && report?.anyVoiceOfflineReady);

  return (
    <section id="offline" className="scroll-mt-8 border-t border-[#E5E4DF] pt-10 sm:pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#18181B]">
            Diagnóstico, almacenamiento y uso sin conexión
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
            La precarga inicial guarda solo la interfaz ligera. Los modelos Whisper, las voces y
            los binarios WebAssembly se descargan bajo demanda para ahorrar datos y memoria en
            móvil.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {swState.needRefresh && !deferSwReload && (
            <button
              type="button"
              onClick={() => void applyServiceWorkerUpdate()}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-lg border border-[#1D4ED8]/40 bg-[#1D4ED8]/[0.06] px-3.5 py-2 text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#1D4ED8]/[0.12] sm:min-h-[40px] whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Actualizar aplicación</span>
            </button>
          )}

          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleExportReport()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#E5E4DF] bg-white px-4 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:opacity-60 sm:min-h-[40px] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isExporting ? 'Exportando…' : 'Exportar diagnóstico JSON'}</span>
          </button>

          <button
            type="button"
            disabled={isAuditing}
            onClick={() => void handleRunAudit()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60 sm:min-h-[40px] whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAuditing ? 'Comprobando…' : 'Ejecutar auditoría'}</span>
          </button>
        </div>
      </div>

      {actionNotice && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-[#E5E4DF] bg-white px-4 py-2.5 text-xs text-[#3F3F46]"
        >
          {actionNotice}
        </div>
      )}

      {quota && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E5E4DF] bg-white px-4 py-3.5 text-xs sm:px-5">
          <div className="flex flex-wrap items-center gap-2 text-[#52525B]">
            <HardDrive className="h-4 w-4 text-[#18181B] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#18181B]">Cuota del navegador</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {quota.usageBytes !== null ? formatBytes(quota.usageBytes) : '—'} /{' '}
              {quota.quotaBytes !== null ? formatBytes(quota.quotaBytes) : 'no disponible'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Persistencia:{' '}
              <strong className={quota.persisted ? 'text-[#16A34A]' : 'text-[#52525B]'}>
                {quota.persisted === true
                  ? 'Protegida'
                  : quota.persisted === false
                    ? 'Temporal'
                    : 'Sin datos'}
              </strong>
            </span>
          </div>

          {quota.persisted === false && (
            <button
              type="button"
              disabled={isRequestingPersist}
              onClick={() => void handleRequestPersistence()}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-50 sm:min-h-[36px] whitespace-nowrap shrink-0"
            >
              {isRequestingPersist ? 'Solicitando…' : 'Proteger almacenamiento'}
            </button>
          )}
        </div>
      )}

      {incompleteEntries.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Se detectaron <strong>{incompleteEntries.length}</strong> archivo(s) de modelo
              incompleto(s) o vacío(s). Limpiarlos evita fallos al cargar offline.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleCleanIncomplete()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-white px-3 py-1.5 font-medium text-[#92400E] hover:bg-[#FEF3C7] sm:min-h-[36px] whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpiar incompletos</span>
          </button>
        </div>
      )}

      {report && (
        <div className="mt-5 rounded-xl border border-[#E5E4DF] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E4DF] px-4 py-3.5 text-xs sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-semibold ${
                  overallReady ? 'text-[#16A34A]' : 'text-[#92400E]'
                }`}
              >
                {overallReady
                  ? 'Preparada para trabajar sin conexión'
                  : report.appShellOfflineReady
                    ? 'Interfaz cacheada · Falta precargar al menos una voz'
                    : 'Pendiente de completar caché local'}
              </span>
              <span aria-hidden="true" className="text-[#D4D4CE]">
                ·
              </span>
              <span className="text-[#52525B]">
                Red: {report.isOnline ? 'En línea' : 'Sin conexión (modo local)'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[#52525B]">
              <span>Total local: {formatBytes(report.totalLocalBytes)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {new Date(report.checkedAt).toLocaleTimeString('es-ES', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[#F0EFEA] bg-[#FAF9F6] text-xs font-medium text-[#52525B]">
                <tr>
                  <th className="px-5 py-2.5">Componente local</th>
                  <th className="px-5 py-2.5">Estado real verificado</th>
                  <th className="px-5 py-2.5 text-right">Tamaño / Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA] text-xs text-[#18181B]">
                <tr>
                  <td className="px-5 py-3 font-medium">Service Worker y shell ligero</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.appShellOfflineReady ? 'font-medium text-[#16A34A]' : 'text-[#92400E]'
                      }
                    >
                      {swStateLabel(report.serviceWorkerState)}
                    </span>
                    {report.shellHtmlCached ? ' · HTML y scripts cacheados' : ''}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {report.shellCacheEntries} arch. · {formatBytes(report.shellCacheBytes)}
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Runtimes WASM (bajo demanda)</td>
                  <td className="px-5 py-3 text-[#52525B]">
                    {report.wasmAssetsCachedCount > 0
                      ? 'Cacheados tras su primer uso'
                      : 'Excluidos de la precarga inicial para ahorrar datos'}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {report.wasmAssetsCachedCount} recursos
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Transcripción Whisper ONNX</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.anyWhisperOfflineReady ? 'font-medium text-[#16A34A]' : 'text-[#52525B]'
                      }
                    >
                      {report.anyWhisperOfflineReady
                        ? 'En caché local'
                        : 'Sin descargar todavía'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-3 font-mono tabular-nums text-[#52525B]">
                      <span>{formatBytes(report.whisperCacheBytes)}</span>
                      {report.whisperCacheBytes > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteModelBucket('whisper-all')}
                          className="font-sans font-medium text-[#991B1B] hover:underline"
                        >
                          Borrar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Kokoro-82M (ff_siwis)</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.kokoroReadyOffline ? 'font-medium text-[#16A34A]' : 'text-[#52525B]'
                      }
                    >
                      {report.kokoroReadyOffline ? 'Listo sin conexión' : 'Pendiente de descarga'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-3 font-mono tabular-nums text-[#52525B]">
                      <span>{formatBytes(report.kokoroBytes)}</span>
                      {report.kokoroBytes > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteModelBucket('kokoro')}
                          className="font-sans font-medium text-[#991B1B] hover:underline"
                        >
                          Borrar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Piper SIWIS (fr_FR)</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.piperReadyOffline ? 'font-medium text-[#16A34A]' : 'text-[#52525B]'
                      }
                    >
                      {report.piperReadyOffline
                        ? `Listo en OPFS${report.piperPhonemizerCached ? ' + fonemizador' : ''}`
                        : 'Pendiente de descarga'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-3 font-mono tabular-nums text-[#52525B]">
                      <span>{formatBytes(report.piperBytes)}</span>
                      {report.piperBytes > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteModelBucket('piper')}
                          className="font-sans font-medium text-[#991B1B] hover:underline"
                        >
                          Borrar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Pocket TTS (estelle · exp.)</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.pocketReadyOffline ? 'font-medium text-[#16A34A]' : 'text-[#52525B]'
                      }
                    >
                      {report.pocketReadyOffline ? 'Listo sin conexión' : 'Bajo demanda'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-3 font-mono tabular-nums text-[#52525B]">
                      <span>{formatBytes(report.pocketBytes)}</span>
                      {report.pocketBytes > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteModelBucket('pocket')}
                          className="font-sans font-medium text-[#991B1B] hover:underline"
                        >
                          Borrar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Supertonic 3 (F1–F5, M1–M5)</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.supertonicReadyOffline
                          ? 'font-medium text-[#16A34A]'
                          : 'text-[#52525B]'
                      }
                    >
                      {report.supertonicReadyOffline
                        ? `Listo (${report.supertonicVoicesCached} voces)`
                        : 'Bajo demanda'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-3 font-mono tabular-nums text-[#52525B]">
                      <span>{formatBytes(report.supertonicBytes)}</span>
                      {report.supertonicBytes > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteModelBucket('supertonic')}
                          className="font-sans font-medium text-[#991B1B] hover:underline"
                        >
                          Borrar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Biblioteca de estudio (IndexedDB)</td>
                  <td className="px-5 py-3 text-[#52525B]">
                    {report.indexedDbCount > 0
                      ? 'Audios WAV/MP3 y dictados guardados localmente'
                      : 'Sin lecciones guardadas aún'}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {report.indexedDbCount} · {formatBytes(report.indexedDbBytes)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {report.warnings.length > 0 && (
            <div className="border-t border-[#F0EFEA] bg-[#FFFBEB]/60 px-5 py-3 text-xs text-[#92400E]">
              {report.warnings.map((warn, idx) => (
                <p key={idx} className={idx > 0 ? 'mt-1' : ''}>
                  Nota: {warn}
                </p>
              ))}
            </div>
          )}

          <details className="border-t border-[#E5E4DF] px-4 py-3.5 text-xs sm:px-5">
            <summary className="min-h-[40px] cursor-pointer py-1 font-medium text-[#18181B] hover:text-[#1D4ED8]">
              Inventario de modelos, orígenes y licencias (estado Android «sin verificar»)
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-[#E5E4DF] text-[#52525B]">
                  <tr>
                    <th className="py-2 pr-4">Modelo / Runtime</th>
                    <th className="py-2 pr-4">Tipo</th>
                    <th className="py-2 pr-4">Tamaño aprox.</th>
                    <th className="py-2 pr-4">Licencia</th>
                    <th className="py-2">Estado Android</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA] text-[#3F3F46]">
                  {MODEL_CATALOG.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-4">
                        <p className="font-medium text-[#18181B]">{item.name}</p>
                        <p className="mt-0.5 text-[11px] text-[#71717A]">{item.origin}</p>
                      </td>
                      <td className="py-2.5 pr-4 font-mono">{item.kind}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">{item.approxSize}</td>
                      <td className="py-2.5 pr-4">{item.license}</td>
                      <td className="py-2.5 text-[#92400E]">sin verificar</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <details className="border-t border-[#E5E4DF] px-4 py-3.5 text-xs sm:px-5">
            <summary className="min-h-[40px] cursor-pointer py-1 font-medium text-[#18181B] hover:text-[#1D4ED8]">
              Guion de prueba manual en Android (audio francés de 30 segundos)
            </summary>
            <ol className="mt-3 space-y-2 text-[#3F3F46]">
              {ANDROID_MANUAL_TEST_SCRIPT.map((step) => (
                <li key={step} className="leading-relaxed">
                  {step}
                </li>
              ))}
            </ol>
          </details>

          <details className="border-t border-[#E5E4DF] px-4 py-3.5 text-xs sm:px-5">
            <summary className="min-h-[40px] cursor-pointer py-1 font-medium text-[#18181B] hover:text-[#1D4ED8]">
              Ejecución portable de escritorio (Node o Python, sin privilegios)
            </summary>
            <div className="mt-3 space-y-3 text-[#52525B]">
              <p className="leading-relaxed">
                El servidor portable{' '}
                <code className="rounded bg-[#F0EFEA] px-1.5 py-0.5 font-mono text-[#18181B]">
                  serve.mjs
                </code>{' '}
                ahora incluye las cabeceras COOP/COEP necesarias para multi-hilo en escritorio.
              </p>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium text-[#18181B]">Con Node.js (cabeceras COOP/COEP)</p>
                    <code className="mt-0.5 block truncate font-mono text-[11px] text-[#52525B]">
                      {NODE_PORTABLE_CMD}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand('node', NODE_PORTABLE_CMD)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-md border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'node' ? (
                      <Check className="h-3 w-3 text-[#16A34A]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{copiedKey === 'node' ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium text-[#18181B]">Con Python 3 estándar (1 hilo)</p>
                    <code className="mt-0.5 block truncate font-mono text-[11px] text-[#52525B]">
                      {PYTHON_PORTABLE_CMD}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand('python', PYTHON_PORTABLE_CMD)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-md border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'python' ? (
                      <Check className="h-3 w-3 text-[#16A34A]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{copiedKey === 'python' ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
              </div>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
