import { AlertTriangle, ChevronDown, Cpu, Loader2, Play, Square, Trash2 } from 'lucide-react';
import { DEFAULT_TTS_SEGMENTATION, TTS_PROFILES } from '../constants/ttsProfiles';
import type {
  TTSCacheStatus,
  TTSEngineProfile,
  TTSProgressInfo,
  TTSSegmentationSettings,
} from '../types/tts';
import { formatBytes } from '../utils/formatters';
import {
  M3Banner,
  M3Button,
  M3LinearProgress,
  M3SelectField,
  M3Slider,
  M3StepCard,
} from './ui/m3';

interface TTSConfigPanelProps {
  selectedProfileId: string;
  selectedProfile: TTSEngineProfile;
  selectedVoiceId: string;
  webgpuAvailable: boolean | null;
  wasmSupported: boolean;
  isOnline: boolean;
  isMobile?: boolean;
  speed: number;
  segmentation: TTSSegmentationSettings;
  isBusy: boolean;
  loadedProfileId: string | null;
  cacheStatus: TTSCacheStatus | null;
  progress: TTSProgressInfo | null;
  onSelectProfile: (profileId: string) => void;
  onSelectVoice: (voiceId: string) => void;
  onChangeSpeed: (speed: number) => void;
  onChangeSegmentation: (next: TTSSegmentationSettings) => void;
  onPreloadModel: () => void;
  onDisposeModel: () => void;
  onGenerate: () => void;
  onCancel: () => void;
  onClearKokoroCache: () => void;
  onClearPiperCache: () => void;
  onClearPocketCache: () => void;
  onClearSupertonicCache: () => void;
  onClearAllTtsCache: () => void;
}

interface CacheRowProps {
  label: string;
  bytes: number | null;
  disabled: boolean;
  onClear: () => void;
}

function CacheRow({ label, bytes, disabled, onClear }: CacheRowProps) {
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="text-md-on-surface-variant">{label}</span>
      <button
        type="button"
        onClick={onClear}
        disabled={disabled}
        className="m3-state rounded-[var(--radius-md-full)] px-2.5 py-1 font-mono text-[11px] tabular-nums text-md-on-surface-variant transition-colors disabled:cursor-not-allowed disabled:opacity-40"
      >
        {bytes === null ? '—' : `${formatBytes(bytes)} · Borrar`}
      </button>
    </li>
  );
}

export function TTSConfigPanel({
  selectedProfileId,
  selectedProfile,
  selectedVoiceId,
  webgpuAvailable,
  wasmSupported,
  isOnline,
  isMobile = false,
  speed,
  segmentation,
  isBusy,
  loadedProfileId,
  cacheStatus,
  progress,
  onSelectProfile,
  onSelectVoice,
  onChangeSpeed,
  onChangeSegmentation,
  onPreloadModel,
  onDisposeModel,
  onGenerate,
  onCancel,
  onClearKokoroCache,
  onClearPiperCache,
  onClearPocketCache,
  onClearSupertonicCache,
  onClearAllTtsCache,
}: TTSConfigPanelProps) {
  const webgpuMismatch = selectedProfile.backend === 'webgpu' && webgpuAvailable === false;
  const cannotRun = webgpuMismatch || !wasmSupported;
  const isSelectedLoaded = loadedProfileId === selectedProfile.profileId;

  const isSelectedCachedOffline = (() => {
    if (!cacheStatus) return false;
    if (selectedProfile.engineId === 'piper') {
      return cacheStatus.piperOpfsVoices.includes(selectedVoiceId);
    }
    if (selectedProfile.engineId === 'pocket') {
      return cacheStatus.pocketCached;
    }
    if (selectedProfile.engineId === 'supertonic') {
      return cacheStatus.supertonicCached;
    }
    const hasWeights =
      selectedProfile.dtype === 'fp32'
        ? cacheStatus.kokoroFp32Cached
        : cacheStatus.kokoroQ8Cached;
    return hasWeights && cacheStatus.kokoroVoicesCached;
  })();

  const segmentationChanged =
    segmentation.maxCharsPerSegment !== DEFAULT_TTS_SEGMENTATION.maxCharsPerSegment ||
    segmentation.sentencePauseMs !== DEFAULT_TTS_SEGMENTATION.sentencePauseMs ||
    segmentation.paragraphPauseMs !== DEFAULT_TTS_SEGMENTATION.paragraphPauseMs;

  return (
    <aside className="min-w-0 space-y-4">
      <M3StepCard step="01" title="Motor de voz">
        <div className="space-y-4">
          <div>
            <M3SelectField
              id="tts-profile-select"
              label="Modelo"
              value={selectedProfileId}
              disabled={isBusy}
              onChange={(e) => onSelectProfile(e.target.value)}
            >
              {TTS_PROFILES.map((profile) => (
                <option key={profile.profileId} value={profile.profileId}>
                  {profile.shortLabel} · {profile.approxDownloadLabel}
                </option>
              ))}
            </M3SelectField>
            <p className="md-typescale-body-small mt-1.5 text-md-on-surface-variant">
              {selectedProfile.recommendedFor}
            </p>
            {(isSelectedLoaded || isSelectedCachedOffline) && (
              <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-md-success">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-md-success" />
                {isSelectedLoaded ? 'Cargado en memoria' : 'Disponible sin conexión'}
              </p>
            )}
            {isMobile && (
              <p className="md-typescale-body-small mt-1.5 text-md-tertiary">
                En móvil, Piper y Kokoro q8 usan menos memoria.
              </p>
            )}
          </div>

          {selectedProfile.voices && selectedProfile.voices.length > 0 && (
            <M3SelectField
              id="tts-voice-select"
              label="Voz"
              value={selectedVoiceId}
              disabled={isBusy}
              onChange={(e) => onSelectVoice(e.target.value)}
            >
              {selectedProfile.voices.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label}
                </option>
              ))}
            </M3SelectField>
          )}

          {!wasmSupported && (
            <M3Banner tone="error" role="alert" icon={AlertTriangle}>
              WebAssembly no está disponible en este navegador.
            </M3Banner>
          )}

          {webgpuMismatch && (
            <M3Banner tone="warning" icon={AlertTriangle}>
              Este modelo requiere WebGPU. Elige Kokoro q8, Supertonic o Piper.
            </M3Banner>
          )}

          {!isOnline && !isSelectedCachedOffline && !isSelectedLoaded && (
            <M3Banner tone="warning" icon={AlertTriangle}>
              Sin conexión: este modelo no está en la caché local.
            </M3Banner>
          )}

          <M3Slider
            id="tts-speed-range"
            label="Velocidad"
            valueLabel={selectedProfile.supportsSpeedControl ? `${speed.toFixed(2)}x` : '1.00x'}
            min={0.75}
            max={1.25}
            step={0.05}
            disabled={isBusy || !selectedProfile.supportsSpeedControl}
            value={selectedProfile.supportsSpeedControl ? speed : 1.0}
            onChange={onChangeSpeed}
            hint={
              selectedProfile.supportsSpeedControl
                ? undefined
                : 'Este motor no permite ajustar la velocidad.'
            }
          />

          <details className="group border-t border-md-outline-variant/70 pt-1">
            <summary className="flex min-h-[40px] cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--radius-md-sm)] text-[13px] font-medium text-md-on-surface-variant transition-colors hover:text-md-on-surface [&::-webkit-details-marker]:hidden">
              <span>Pausas y caché</span>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 transition-transform duration-[var(--duration-md-short)] group-open:rotate-180"
              />
            </summary>

            <div className="mt-2 space-y-3">
              <M3Slider
                id="tts-sentence-pause"
                label="Pausa entre frases"
                valueLabel={`${segmentation.sentencePauseMs} ms`}
                min={0}
                max={800}
                step={20}
                disabled={isBusy}
                value={segmentation.sentencePauseMs}
                onChange={(value) =>
                  onChangeSegmentation({ ...segmentation, sentencePauseMs: value })
                }
              />

              <M3Slider
                id="tts-paragraph-pause"
                label="Pausa entre párrafos"
                valueLabel={`${segmentation.paragraphPauseMs} ms`}
                min={0}
                max={1400}
                step={50}
                disabled={isBusy}
                value={segmentation.paragraphPauseMs}
                onChange={(value) =>
                  onChangeSegmentation({ ...segmentation, paragraphPauseMs: value })
                }
              />

              <M3SelectField
                id="tts-segment-size"
                label="Fragmento máximo"
                value={segmentation.maxCharsPerSegment}
                disabled={isBusy}
                onChange={(e) =>
                  onChangeSegmentation({
                    ...segmentation,
                    maxCharsPerSegment: Number(e.target.value),
                  })
                }
              >
                <option value={160}>160 caracteres</option>
                <option value={240}>240 caracteres</option>
                <option value={320}>320 caracteres</option>
              </M3SelectField>

              {segmentationChanged && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSegmentation(DEFAULT_TTS_SEGMENTATION)}
                  className="text-xs font-semibold text-md-primary underline-offset-2 hover:underline disabled:opacity-45"
                >
                  Restablecer pausas
                </button>
              )}

              <ul className="space-y-0.5 border-t border-md-outline-variant/70 pt-2.5 text-xs">
                <CacheRow
                  label="Kokoro"
                  bytes={cacheStatus ? cacheStatus.kokoroBytes : null}
                  disabled={isBusy || !cacheStatus || cacheStatus.kokoroBytes === 0}
                  onClear={onClearKokoroCache}
                />
                <CacheRow
                  label="Piper"
                  bytes={cacheStatus ? cacheStatus.piperBytes : null}
                  disabled={isBusy || !cacheStatus || cacheStatus.piperBytes === 0}
                  onClear={onClearPiperCache}
                />
                <CacheRow
                  label="Pocket"
                  bytes={cacheStatus ? cacheStatus.pocketBytes : null}
                  disabled={isBusy || !cacheStatus || cacheStatus.pocketBytes === 0}
                  onClear={onClearPocketCache}
                />
                <CacheRow
                  label="Supertonic"
                  bytes={cacheStatus ? cacheStatus.supertonicBytes : null}
                  disabled={isBusy || !cacheStatus || cacheStatus.supertonicBytes === 0}
                  onClear={onClearSupertonicCache}
                />
                <li className="flex items-center justify-between gap-2 border-t border-md-outline-variant/70 pt-1.5">
                  <span className="font-medium text-md-on-surface-variant">Total</span>
                  <button
                    type="button"
                    onClick={onClearAllTtsCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.totalTtsBytes === 0}
                    className="m3-state rounded-[var(--radius-md-full)] px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-md-error transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Vaciar ({cacheStatus ? formatBytes(cacheStatus.totalTtsBytes) : '0 B'})
                  </button>
                </li>
              </ul>
            </div>
          </details>

          <div className="space-y-2 border-t border-md-outline-variant/70 pt-4">
            {!isBusy ? (
              <M3Button
                variant="filled"
                size="lg"
                fullWidth
                onClick={onGenerate}
                disabled={cannotRun}
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Generar voz</span>
              </M3Button>
            ) : (
              <M3Button variant="danger-tonal" size="lg" fullWidth onClick={onCancel}>
                <Square className="h-4 w-4" aria-hidden="true" />
                <span>Cancelar</span>
              </M3Button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <M3Button
                variant="outlined"
                size="sm"
                onClick={onPreloadModel}
                disabled={isBusy || cannotRun}
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Precargar</span>
              </M3Button>

              <M3Button
                variant="outlined"
                size="sm"
                onClick={onDisposeModel}
                disabled={isBusy || !loadedProfileId}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Liberar</span>
              </M3Button>
            </div>
          </div>
        </div>
      </M3StepCard>

      {progress && (
        <section
          aria-label="Progreso de síntesis"
          className="rounded-[var(--radius-md-lg)] bg-md-surface-container-low p-4"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-md-on-surface">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-md-primary" aria-hidden="true" />
              <span className="truncate">{progress.message}</span>
            </span>
            <span className="shrink-0 font-mono tabular-nums text-md-on-surface">
              {progress.progress}%
            </span>
          </div>
          <div className="mt-2.5">
            <M3LinearProgress value={progress.progress} ariaLabel="Generando voz" />
          </div>
        </section>
      )}
    </aside>
  );
}
