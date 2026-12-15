import { Activity, AlertTriangle, CheckCircle2, Play, Square, Trash2 } from 'lucide-react';
import { LANGUAGE_OPTIONS, WHISPER_MODELS } from '../constants/models';
import type {
  DevicePreference,
  EngineDiagnosticReport,
  TranscriptionConfig,
  WhisperModelId,
} from '../types/transcription';
import { formatBytes } from '../utils/formatters';

interface ConfigurationPanelProps {
  config: TranscriptionConfig;
  webgpuAvailable: boolean | null;
  hasMedia: boolean;
  isProcessing: boolean;
  isDiagnosing: boolean;
  isClearingCache: boolean;
  diagnosticReport: EngineDiagnosticReport | null;
  diagnosticError: string | null;
  cacheNotice: string | null;
  onChangeConfig: (next: TranscriptionConfig) => void;
  onStartTranscription: () => void;
  onCancelTranscription: () => void;
  onRunDiagnostics: () => void;
  onClearCaches: () => void;
}

export function ConfigurationPanel({
  config,
  webgpuAvailable,
  hasMedia,
  isProcessing,
  isDiagnosing,
  isClearingCache,
  diagnosticReport,
  diagnosticError,
  cacheNotice,
  onChangeConfig,
  onStartTranscription,
  onCancelTranscription,
  onRunDiagnostics,
  onClearCaches,
}: ConfigurationPanelProps) {
  const selectedModel = WHISPER_MODELS.find((m) => m.id === config.modelId) ?? WHISPER_MODELS[1];

  const showLargeTurboWarning =
    selectedModel.requiresStrongWebGPU &&
    (webgpuAvailable === false || config.devicePreference === 'wasm');

  const handleModelChange = (modelId: WhisperModelId) => {
    onChangeConfig({ ...config, modelId });
  };

  const maintenanceBusy = isProcessing || isDiagnosing || isClearingCache;

  return (
    <aside className="rounded-xl border border-[#E5E4DF] bg-white p-5">
      <div className="flex items-baseline justify-between gap-3 border-b border-[#F0EFEA] pb-3.5">
        <h2 className="text-sm font-semibold text-[#18181B]">Parámetros de transcripción</h2>
        <span className="text-xs text-[#52525B]">
          {webgpuAvailable === null
            ? 'Comprobando GPU…'
            : webgpuAvailable
              ? 'WebGPU disponible'
              : 'Solo WebAssembly'}
        </span>
      </div>

      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="model-select" className="block text-xs font-medium text-[#3F3F46]">
            Modelo Whisper ONNX
          </label>
          <select
            id="model-select"
            value={config.modelId}
            disabled={isProcessing}
            onChange={(e) => handleModelChange(e.target.value as WhisperModelId)}
            className="mt-1.5 w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            {WHISPER_MODELS.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label} · {model.approxSizeLabel}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-[#52525B]">
            {selectedModel.recommendedFor}. Se descarga una vez y se guarda en caché local.
          </p>
        </div>

        {showLargeTurboWarning && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Large v3 Turbo</strong> (~1 GB) sin WebGPU activo puede ser extremadamente
              lento o agotar la memoria WASM. Para CPU se recomienda <em>Tiny</em>, <em>Base</em> o{' '}
              <em>Small</em>.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <div>
            <label htmlFor="language-select" className="block text-xs font-medium text-[#3F3F46]">
              Idioma del audio
            </label>
            <select
              id="language-select"
              value={config.language}
              disabled={isProcessing}
              onChange={(e) => onChangeConfig({ ...config, language: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="device-select" className="block text-xs font-medium text-[#3F3F46]">
              Motor de ejecución
            </label>
            <select
              id="device-select"
              value={config.devicePreference}
              disabled={isProcessing}
              onChange={(e) =>
                onChangeConfig({ ...config, devicePreference: e.target.value as DevicePreference })
              }
              className="mt-1.5 w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="auto">Automático (WebGPU si existe, si no WASM)</option>
              <option value="webgpu" disabled={webgpuAvailable === false}>
                Forzar WebGPU (aceleración GPU)
              </option>
              <option value="wasm">Forzar WebAssembly (CPU)</option>
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-sm text-[#18181B]">
          <input
            type="checkbox"
            checked={config.includeTimestamps}
            disabled={isProcessing}
            onChange={(e) =>
              onChangeConfig({ ...config, includeTimestamps: e.target.checked })
            }
            className="mt-0.5 h-4 w-4 rounded border-[#D4D4CE] text-[#1D4ED8] focus:ring-[#1D4ED8]"
          />
          <span>
            <span className="block text-sm font-medium text-[#18181B]">
              Incluir marcas de tiempo
            </span>
            <span className="block text-xs text-[#52525B]">
              Necesario para navegar por segmentos y exportar SRT o VTT.
            </span>
          </span>
        </label>

        <div className="border-t border-[#F0EFEA] pt-4">
          <div className="mb-3 flex items-center justify-between text-xs text-[#52525B]">
            <span>Modo Whisper</span>
            <span className="font-mono text-[#18181B]">transcribe (literal, sin traducción)</span>
          </div>

          {!isProcessing ? (
            <button
              type="button"
              onClick={onStartTranscription}
              disabled={!hasMedia}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Transcribir localmente</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onCancelTranscription}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-sm font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626] whitespace-nowrap shrink-0"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
              <span>Cancelar procesamiento</span>
            </button>
          )}

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRunDiagnostics}
              disabled={maintenanceBusy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isDiagnosing ? 'Diagnosticando…' : 'Diagnosticar motor'}</span>
            </button>

            <button
              type="button"
              onClick={onClearCaches}
              disabled={maintenanceBusy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isClearingCache ? 'Limpiando…' : 'Limpiar caché'}</span>
            </button>
          </div>

          {cacheNotice && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#166534]">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{cacheNotice}</span>
            </div>
          )}

          {diagnosticError && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{diagnosticError}</span>
            </div>
          )}

          {diagnosticReport && (
            <div className="mt-3 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] p-3 text-xs text-[#3F3F46]">
              <div className="flex items-center justify-between gap-2 border-b border-[#E5E4DF] pb-2">
                <span className="font-semibold text-[#18181B]">
                  Diagnóstico ({diagnosticReport.modelId.replace('onnx-community/', '')})
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                  {new Date(diagnosticReport.checkedAt).toLocaleTimeString('es-ES')}
                </span>
              </div>

              <dl className="mt-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-[#52525B]">WebGPU (1 s):</dt>
                  <dd
                    className={
                      diagnosticReport.webgpuProbeMs !== null
                        ? 'text-[#166534]'
                        : 'text-[#991B1B]'
                    }
                  >
                    {diagnosticReport.webgpuProbeMs !== null
                      ? `OK (${diagnosticReport.webgpuProbeMs.toFixed(0)} ms)`
                      : 'Fallo'}
                  </dd>
                </div>
                {diagnosticReport.webgpuAdapter && (
                  <p className="text-[11px] leading-snug text-[#52525B]">
                    Adaptador: {diagnosticReport.webgpuAdapter.vendor}/
                    {diagnosticReport.webgpuAdapter.architecture}
                    {diagnosticReport.webgpuAdapter.description
                      ? ` (${diagnosticReport.webgpuAdapter.description})`
                      : ''}
                    {' · '}f16: {diagnosticReport.webgpuAdapter.hasShaderF16 ? 'sí' : 'no'}
                    {' · '}maxBuf: {formatBytes(diagnosticReport.webgpuAdapter.maxBufferSize)}
                  </p>
                )}
                {diagnosticReport.webgpuProbeError && (
                  <p className="break-words text-[11px] leading-snug text-[#991B1B]">
                    Error WebGPU: {diagnosticReport.webgpuProbeError}
                  </p>
                )}

                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <dt className="text-[#52525B]">WebAssembly (1 s):</dt>
                  <dd
                    className={
                      diagnosticReport.wasmProbeMs !== null ? 'text-[#166534]' : 'text-[#991B1B]'
                    }
                  >
                    {diagnosticReport.wasmProbeMs !== null
                      ? `OK (${diagnosticReport.wasmProbeMs.toFixed(0)} ms)`
                      : 'Fallo'}
                  </dd>
                </div>
                {diagnosticReport.wasmProbeError && (
                  <p className="break-words text-[11px] leading-snug text-[#991B1B]">
                    Error WASM: {diagnosticReport.wasmProbeError}
                  </p>
                )}

                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <dt className="text-[#52525B]">Aislamiento COOP/COEP:</dt>
                  <dd className="text-[#18181B]">
                    {diagnosticReport.crossOriginIsolated ? 'Sí (multi-hilo)' : 'No (1 hilo WASM)'}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-[#52525B]">Caché Whisper/ORT:</dt>
                  <dd className="text-[#18181B]">
                    {diagnosticReport.whisperCacheFiles} arch. (
                    {formatBytes(diagnosticReport.whisperCacheBytes)})
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-[#52525B]">Service Workers:</dt>
                  <dd className="text-[#18181B]">{diagnosticReport.swRegistrations}</dd>
                </div>
              </dl>

              {diagnosticReport.logs.length > 0 && (
                <details className="mt-2.5 border-t border-[#E5E4DF] pt-2">
                  <summary className="cursor-pointer text-[11px] font-medium text-[#3F3F46]">
                    Ver bitácora del diagnóstico ({diagnosticReport.logs.length})
                  </summary>
                  <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto font-mono text-[11px] leading-snug">
                    {diagnosticReport.logs.map((entry, idx) => (
                      <div
                        key={`${entry.timestamp}-${idx}`}
                        className={
                          entry.level === 'error'
                            ? 'text-[#991B1B]'
                            : entry.level === 'warn'
                              ? 'text-[#92400E]'
                              : 'text-[#52525B]'
                        }
                      >
                        [{entry.source}] {entry.message}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
