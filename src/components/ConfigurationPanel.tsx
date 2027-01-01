import { AlertTriangle, Play, Square } from 'lucide-react';
import { LANGUAGE_OPTIONS, WHISPER_MODELS } from '../constants/models';
import type { DeviceRecommendation } from '../services/deviceProfile';
import type {
  DevicePreference,
  TranscriptionConfig,
  WhisperModelId,
} from '../types/transcription';
import { M3Banner, M3Button, M3SelectField, M3Surface } from './ui/m3';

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
    <M3Surface tone="low" className="p-4 sm:p-5">
      <div className="space-y-4">
        <M3SelectField
          id="model-select"
          label="Modelo"
          value={config.modelId}
          disabled={isProcessing}
          onChange={(e) =>
            onChangeConfig({ ...config, modelId: e.target.value as WhisperModelId })
          }
          action={
            hasManualModelOverride ? (
              <button
                type="button"
                onClick={onResetModelOverride}
                className="text-[11px] font-medium text-md-primary hover:underline"
              >
                Automático
              </button>
            ) : undefined
          }
        >
          {availableModels.map((model) => (
            <option key={model.id} value={model.id}>
              {model.shortLabel} · {model.approxSizeLabel}
            </option>
          ))}
        </M3SelectField>

        {showLargeTurboWarning && (
          <M3Banner tone="warning" className="flex items-center gap-2 py-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Large v3 Turbo requiere WebGPU.</span>
          </M3Banner>
        )}

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-1">
          <M3SelectField
            id="language-select"
            label="Idioma"
            value={config.language}
            disabled={isProcessing}
            onChange={(e) => onChangeConfig({ ...config, language: e.target.value })}
          >
            {LANGUAGE_OPTIONS.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </M3SelectField>

          <M3SelectField
            id="device-select"
            label="Motor"
            value={config.devicePreference}
            disabled={isProcessing}
            onChange={(e) =>
              onChangeConfig({ ...config, devicePreference: e.target.value as DevicePreference })
            }
          >
            <option value="auto">Automático</option>
            <option value="webgpu" disabled={webgpuAvailable === false}>
              WebGPU
            </option>
            <option value="wasm">CPU (WASM)</option>
          </M3SelectField>
        </div>

        <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm text-md-on-surface">
          <input
            type="checkbox"
            checked={config.includeTimestamps}
            disabled={isProcessing}
            onChange={(e) =>
              onChangeConfig({ ...config, includeTimestamps: e.target.checked })
            }
            className="h-4 w-4 rounded border-md-outline accent-md-primary"
          />
          <span>Marcas de tiempo</span>
        </label>

        {!isProcessing ? (
          <M3Button
            variant="filled"
            size="lg"
            fullWidth
            onClick={onStartTranscription}
            disabled={!hasMedia}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Transcribir</span>
          </M3Button>
        ) : (
          <M3Button
            variant="danger-tonal"
            size="lg"
            fullWidth
            onClick={onCancelTranscription}
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            <span>Cancelar</span>
          </M3Button>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
          <span className="truncate text-md-on-surface-variant">
            {cacheNotice ? 'Caché vaciada.' : ''}
          </span>
          <M3Button
            variant="text"
            size="sm"
            onClick={onClearCaches}
            disabled={isProcessing || isClearingCache}
            className="-mr-2 px-2.5"
          >
            {isClearingCache ? 'Limpiando…' : 'Limpiar caché'}
          </M3Button>
        </div>
      </div>
    </M3Surface>
  );
}
