import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  applyServiceWorkerUpdate,
  runLocalOfflineAudit,
  subscribeServiceWorkerState,
  type OfflineAuditReport,
  type ServiceWorkerUpdateState,
} from '../services/offlineAudit';
import { formatBytes } from '../utils/formatters';

const NODE_PORTABLE_CMD = 'npm run build && node serve.mjs';
const PYTHON_PORTABLE_CMD = 'python -m http.server 3000 -d dist';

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

export function OfflineReadinessPanel() {
  const [report, setReport] = useState<OfflineAuditReport | null>(null);
  const [isAuditing, setIsAuditing] = useState<boolean>(false);
  const [swState, setSwState] = useState<ServiceWorkerUpdateState>({
    offlineReady: false,
    needRefresh: false,
  });
  const [copiedKey, setCopiedKey] = useState<'node' | 'python' | null>(null);

  const handleRunAudit = useCallback(async () => {
    setIsAuditing(true);
    try {
      const next = await runLocalOfflineAudit();
      setReport(next);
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
    <section id="offline" className="scroll-mt-8 border-t border-[#E5E4DF] pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#18181B]">
            Estado sin conexión y auditoría local
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
            La aplicación funciona directamente en una pestaña del navegador sin instalación ni
            permisos de administrador. Tras la primera carga, el Service Worker conserva la
            interfaz y los motores locales para trabajar sin red.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {swState.needRefresh && (
            <button
              type="button"
              onClick={() => void applyServiceWorkerUpdate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8]/40 bg-[#1D4ED8]/[0.06] px-3.5 py-2 text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#1D4ED8]/[0.12] whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Actualizar caché de aplicación</span>
            </button>
          )}

          <button
            type="button"
            disabled={isAuditing}
            onClick={() => void handleRunAudit()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAuditing ? 'Comprobando…' : 'Ejecutar auditoría local'}</span>
          </button>
        </div>
      </div>

      {report && (
        <div className="mt-6 rounded-xl border border-[#E5E4DF] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E4DF] px-5 py-3.5 text-xs">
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
                Comprobado:{' '}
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
                  <th className="px-5 py-2.5 text-right">Tamaño / Elementos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA] text-xs text-[#18181B]">
                <tr>
                  <td className="px-5 py-3 font-medium">Service Worker y shell web</td>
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
                    {report.shellCacheEntries} archivos · {formatBytes(report.shellCacheBytes)}
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Runtimes WASM (FFmpeg, ORT, fonemizador)</td>
                  <td className="px-5 py-3 text-[#52525B]">
                    {report.wasmAssetsCachedCount > 0
                      ? 'Binarios WASM/datos en caché del navegador'
                      : 'Se fijan en caché tras la primera compilación o síntesis'}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {report.wasmAssetsCachedCount} recursos WASM
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Transcripción Whisper ONNX</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.anyWhisperOfflineReady ? 'text-[#16A34A] font-medium' : 'text-[#52525B]'
                      }
                    >
                      {report.anyWhisperOfflineReady
                        ? 'Listo sin conexión (Cache Storage)'
                        : 'Sin descargar todavía'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {report.whisperCacheFiles} archivos · {formatBytes(report.whisperCacheBytes)}
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Voz francesa Kokoro-82M (ff_siwis)</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.kokoroReadyOffline ? 'text-[#16A34A] font-medium' : 'text-[#52525B]'
                      }
                    >
                      {report.kokoroReadyOffline
                        ? 'Listo sin conexión (pesos + voz)'
                        : 'Pendiente de primera descarga'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {formatBytes(report.kokoroBytes)}
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">Voz francesa Piper SIWIS (fr_FR)</td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.piperReadyOffline ? 'text-[#16A34A] font-medium' : 'text-[#52525B]'
                      }
                    >
                      {report.piperReadyOffline
                        ? `Listo en OPFS${report.piperPhonemizerCached ? ' + fonemizador cacheado' : ''}`
                        : 'Pendiente de primera descarga'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {formatBytes(report.piperBytes)}
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">
                    Voz francesa Pocket TTS (estelle · experimental)
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.pocketReadyOffline ? 'text-[#16A34A] font-medium' : 'text-[#52525B]'
                      }
                    >
                      {report.pocketReadyOffline
                        ? 'Listo sin conexión (Cache Storage)'
                        : 'Pendiente de descarga bajo demanda'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {formatBytes(report.pocketBytes)}
                  </td>
                </tr>

                <tr>
                  <td className="px-5 py-3 font-medium">
                    Supertonic 3 (francés europeo · voces F1–F5, M1–M5)
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={
                        report.supertonicReadyOffline
                          ? 'text-[#16A34A] font-medium'
                          : 'text-[#52525B]'
                      }
                    >
                      {report.supertonicReadyOffline
                        ? `Listo sin conexión (${report.supertonicVoicesCached} estilos en caché)`
                        : 'Pendiente de descarga bajo demanda'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B]">
                    {formatBytes(report.supertonicBytes)}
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
                    {report.indexedDbCount} lecciones · {formatBytes(report.indexedDbBytes)}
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

          <details className="border-t border-[#E5E4DF] px-5 py-3.5 text-xs">
            <summary className="cursor-pointer font-medium text-[#18181B] hover:text-[#1D4ED8]">
              Ejecución portable sin permisos de administrador (solo Node o Python)
            </summary>
            <div className="mt-3 space-y-3 text-[#52525B]">
              <p className="leading-relaxed">
                No requiere instaladores, acceso al registro del sistema ni privilegios elevados.
                Tras generar la carpeta estática{' '}
                <code className="rounded bg-[#F0EFEA] px-1.5 py-0.5 font-mono text-[#18181B]">
                  dist/
                </code>
                , puedes abrir la aplicación en{' '}
                <code className="rounded bg-[#F0EFEA] px-1.5 py-0.5 font-mono text-[#18181B]">
                  http://127.0.0.1:3000
                </code>{' '}
                con cualquiera de estas dos opciones de usuario estándar:
              </p>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium text-[#18181B]">Con Node.js (servidor nativo sin deps)</p>
                    <code className="mt-0.5 block truncate font-mono text-[11px] text-[#52525B]">
                      {NODE_PORTABLE_CMD}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand('node', NODE_PORTABLE_CMD)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-white px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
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
                    <p className="font-medium text-[#18181B]">Con Python 3 estándar</p>
                    <code className="mt-0.5 block truncate font-mono text-[11px] text-[#52525B]">
                      {PYTHON_PORTABLE_CMD}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand('python', PYTHON_PORTABLE_CMD)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E4DF] bg-white px-2.5 py-1 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] whitespace-nowrap shrink-0"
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
