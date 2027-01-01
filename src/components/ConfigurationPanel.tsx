import { AlertTriangle, Play, Square } from 'lucide-react';
import { LANGUAGE_OPTIONS, WHISPER_MODELS } from '../constants/models';
import type { DeviceRecommendation } from '../services/deviceProfile';
import type {
  DevicePreference,
  TranscriptionConfig,
  WhisperModelId,
} from '../types/transcription';

interface ConfigurationPanelProps {
  config: TranscriptionConfig;
  webgpuAvailable: boolean | null;
  deviceRecommendation: DeviceRecommendation;
  hasManualModelOverride: boolean;
  hasMedia: boolean;
  isProcessing: boolean;
  isClearingCache: boolean;
  cacheNotice: string | null;
  onChangeConfig: (next: TranscriptionConfig) => void;
  onResetModelOverride: () => void;
  onStartTranscription: () => void;
  onCancelTranscription: () => void;
  onClearCaches: () => void;
}

export function ConfigurationPanel({
  config,
  webgpuAvailable,
  deviceRecommendation,
  hasManualModelOverride,
  hasMedia,
  isProcessing,
  isClearingCache,
  cacheNotice,
  onChangeConfig,
  onResetModelOverride,
  onStartTranscription,
  onCancelTranscription,
  onClearCaches,
}: ConfigurationPanelProps) {
  const availableModels = WHISPER_MODELS.filter(
    (m) => !deviceRecommendation.hiddenModelIds.includes(m.id)
  );
  const selectedModel =
    availableModels.find((m) => m.id === config.modelId) ??
    WHISPER_MODELS.find((m) => m.id === config.modelId) ??
    availableModels[0] ??
    WHISPER_MODELS[1];

  const showLargeTurboWarning =
    selectedModel.requiresStrongWebGPU &&
    (webgpuAvailable === false || config.devicePreference === 'wasm');

  return (
    <aside className="rounded-xl border border-[#E5E4DF] bg-white p-4 sm:p-5">
      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="model-select" className="text-xs font-medium text-[#52525B]">
              Modelo
            </label>
            {hasManualModelOverride && (
              <button
                type="button"
                onClick={onResetModelOverride}
                className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
              >
                Automático
              </button>
            )}
          </div>
          <select
            id="model-select"
            value={config.modelId}
            disabled={isProcessing}
            onChange={(e) =>
              onChangeConfig({ ...config, modelId: e.target.value as WhisperModelId })
            }
            className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
          >
            {availableModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.shortLabel} · {model.approxSizeLabel}
              </option>
            ))}
          </select>
        </div>

        {showLargeTurboWarning && (
          <p className="flex items-center gap-1.5 text-xs text-[#92400E]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Large v3 Turbo requiere WebGPU.</span>
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <div>
            <label htmlFor="language-select" className="block text-xs font-medium text-[#52525B]">
              Idioma
            </label>
            <select
              id="language-select"
              value={config.language}
              disabled={isProcessing}
              onChange={(e) => onChangeConfig({ ...config, language: e.target.value })}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
            >
              {LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="device-select" className="block text-xs font-medium text-[#52525B]">
              Motor
            </label>
            <select
              id="device-select"
              value={config.devicePreference}
              disabled={isProcessing}
              onChange={(e) =>
                onChangeConfig({ ...config, devicePreference: e.target.value as DevicePreference })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
            >
              <option value="auto">Automático</option>
              <option value="webgpu" disabled={webgpuAvailable === false}>
                WebGPU
              </option>
              <option value="wasm">CPU (WASM)</option>
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#18181B]">
          <input
            type="checkbox"
            checked={config.includeTimestamps}
            disabled={isProcessing}
            onChange={(e) =>
              onChangeConfig({ ...config, includeTimestamps: e.target.checked })
            }
            className="h-4 w-4 rounded border-[#D4D4CE] accent-[#1D4ED8]"
          />
          <span>Marcas de tiempo</span>
        </label>

        {!isProcessing ? (
          <button
            type="button"
            onClick={onStartTranscription}
            disabled={!hasMedia}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Transcribir</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onCancelTranscription}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-sm font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            <span>Cancelar</span>
          </button>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
          <span className="truncate text-[#71717A]">
            {cacheNotice ? 'Caché vaciada.' : ''}
          </span>
          <button
            type="button"
            onClick={onClearCaches}
            disabled={isProcessing || isClearingCache}
            className="text-[#71717A] transition-colors hover:text-[#18181B] hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isClearingCache ? 'Limpiando…' : 'Limpiar caché'}
          </button>
        </div>
      </div>
    </aside>
  );
}
