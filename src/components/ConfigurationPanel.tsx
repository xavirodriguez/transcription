import { AlertTriangle, Play, Square } from 'lucide-react';
import { LANGUAGE_OPTIONS, WHISPER_MODELS } from '../constants/models';
import type { DeviceRecommendation } from '../services/deviceProfile';
import type {
  DevicePreference,
  TranscriptionConfig,
  WhisperModelId,
} from '../types/transcription';
import { M3Banner, M3Button, M3SelectField, M3StepCard, M3Switch } from './ui/m3';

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
    <M3StepCard
      step="02"
      title="Modelo y motor"
      trailing={
        hasManualModelOverride ? (
          <button
            type="button"
            onClick={onResetModelOverride}
            disabled={isProcessing}
            className="rounded-[var(--radius-md-xs)] text-xs font-medium text-md-primary underline-offset-2 hover:underline disabled:opacity-45"
          >
            Volver a automático
          </button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <M3SelectField
          id="model-select"
          label="Modelo Whisper"
          value={config.modelId}
          disabled={isProcessing}
          onChange={(e) =>
            onChangeConfig({ ...config, modelId: e.target.value as WhisperModelId })
          }
        >
          {availableModels.map((model) => (
            <option key={model.id} value={model.id}>
              {model.shortLabel} · {model.approxSizeLabel}
            </option>
          ))}
        </M3SelectField>

        {showLargeTurboWarning && (
          <M3Banner tone="warning" icon={AlertTriangle}>
            Large v3 Turbo requiere WebGPU. Cambia a un modelo Base o Small, o usa el motor WASM.
          </M3Banner>
        )}

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-1">
          <M3SelectField
            id="language-select"
            label="Idioma del audio"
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

        <M3Switch
          checked={config.includeTimestamps}
          disabled={isProcessing}
          onChange={(next) => onChangeConfig({ ...config, includeTimestamps: next })}
          label="Incluir marcas de tiempo"
        />

        <div className="space-y-2 border-t border-md-outline-variant/70 pt-4">
          {!isProcessing ? (
            <>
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
              {!hasMedia && (
                <p className="md-typescale-body-small text-center text-md-on-surface-variant">
                  Carga un archivo para empezar.
                </p>
              )}
            </>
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
        </div>

        <div className="flex min-h-[36px] items-center justify-between gap-2">
          <span
            role="status"
            className="md-typescale-body-small truncate text-md-on-surface-variant"
          >
            {cacheNotice ? 'Caché local vaciada.' : ''}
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
    </M3StepCard>
  );
}
