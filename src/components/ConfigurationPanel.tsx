import { AlertTriangle, Play, Square } from 'lucide-react';
import { LANGUAGE_OPTIONS, WHISPER_MODELS } from '../constants/models';
import type {
  DevicePreference,
  TranscriptionConfig,
  WhisperModelId,
} from '../types/transcription';

interface ConfigurationPanelProps {
  config: TranscriptionConfig;
  webgpuAvailable: boolean | null;
  hasMedia: boolean;
  isProcessing: boolean;
  onChangeConfig: (next: TranscriptionConfig) => void;
  onStartTranscription: () => void;
  onCancelTranscription: () => void;
}

export function ConfigurationPanel({
  config,
  webgpuAvailable,
  hasMedia,
  isProcessing,
  onChangeConfig,
  onStartTranscription,
  onCancelTranscription,
}: ConfigurationPanelProps) {
  const selectedModel = WHISPER_MODELS.find((m) => m.id === config.modelId) ?? WHISPER_MODELS[1];

  const showLargeTurboWarning =
    selectedModel.requiresStrongWebGPU &&
    (webgpuAvailable === false || config.devicePreference === 'wasm');

  const handleModelChange = (modelId: WhisperModelId) => {
    onChangeConfig({ ...config, modelId });
  };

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
        </div>
      </div>
    </aside>
  );
}
