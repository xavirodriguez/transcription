import { AlertTriangle, Cpu, Loader2, Play, Square, Trash2 } from 'lucide-react';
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
  M3Surface,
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
      <M3Surface tone="low" className="p-4 sm:p-5">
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
            {isMobile && (
              <p className="mt-1.5 text-[11px] text-md-tertiary">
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
            <M3Banner tone="error" role="alert" className="flex items-center gap-2 py-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>WebAssembly no disponible.</span>
            </M3Banner>
          )}

          {webgpuMismatch && (
            <M3Banner tone="warning" className="flex items-center gap-2 py-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Requiere WebGPU. Elige Kokoro q8, Supertonic o Piper.</span>
            </M3Banner>
          )}

          {!isOnline && !isSelectedCachedOffline && !isSelectedLoaded && (
            <M3Banner tone="warning" className="flex items-center gap-2 py-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Sin conexión: este modelo no está en caché.</span>
            </M3Banner>
          )}

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-md-on-surface-variant">
              <label htmlFor="tts-speed-range">Velocidad</label>
              <span className="font-mono tabular-nums text-md-on-surface">
                {selectedProfile.supportsSpeedControl ? `${speed.toFixed(2)}x` : '1.00x'}
              </span>
            </div>
            <input
              id="tts-speed-range"
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              disabled={isBusy || !selectedProfile.supportsSpeedControl}
              value={selectedProfile.supportsSpeedControl ? speed : 1.0}
              onChange={(e) => onChangeSpeed(Number(e.target.value))}
              className="mt-2 w-full accent-md-primary disabled:opacity-45"
            />
          </div>

          <details className="border-t border-md-outline-variant/60 pt-3">
            <summary className="cursor-pointer select-none text-xs font-medium text-md-on-surface-variant hover:text-md-on-surface">
              Pausas y caché
            </summary>

            <div className="mt-3 space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
                  <label htmlFor="tts-sentence-pause">Frase</label>
                  <span className="font-mono tabular-nums text-md-on-surface">
                    {segmentation.sentencePauseMs} ms
                  </span>
                </div>
                <input
                  id="tts-sentence-pause"
                  type="range"
                  min={0}
                  max={800}
                  step={20}
                  disabled={isBusy}
                  value={segmentation.sentencePauseMs}
                  onChange={(e) =>
                    onChangeSegmentation({
                      ...segmentation,
                      sentencePauseMs: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-md-primary disabled:opacity-45"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
                  <label htmlFor="tts-paragraph-pause">Párrafo</label>
                  <span className="font-mono tabular-nums text-md-on-surface">
                    {segmentation.paragraphPauseMs} ms
                  </span>
                </div>
                <input
                  id="tts-paragraph-pause"
                  type="range"
                  min={0}
                  max={1400}
                  step={50}
                  disabled={isBusy}
                  value={segmentation.paragraphPauseMs}
                  onChange={(e) =>
                    onChangeSegmentation({
                      ...segmentation,
                      paragraphPauseMs: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-md-primary disabled:opacity-45"
                />
              </div>

              <M3SelectField
                id="tts-segment-size"
                label="Fragmento máx."
                value={segmentation.maxCharsPerSegment}
                disabled={isBusy}
                onChange={(e) =>
                  onChangeSegmentation({
                    ...segmentation,
                    maxCharsPerSegment: Number(e.target.value),
                  })
                }
              >
                <option value={160}>160 car.</option>
                <option value={240}>240 car.</option>
                <option value={320}>320 car.</option>
              </M3SelectField>

              {segmentationChanged && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSegmentation(DEFAULT_TTS_SEGMENTATION)}
                  className="text-xs font-medium text-md-primary hover:underline disabled:opacity-45"
                >
                  Restablecer pausas
                </button>
              )}

              <div className="space-y-2 border-t border-md-outline-variant/60 pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-md-on-surface-variant">Kokoro</span>
                  <button
                    type="button"
                    onClick={onClearKokoroCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.kokoroBytes === 0}
                    className="font-mono text-md-on-surface-variant hover:text-md-on-surface hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.kokoroBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-md-on-surface-variant">Piper</span>
                  <button
                    type="button"
                    onClick={onClearPiperCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.piperBytes === 0}
                    className="font-mono text-md-on-surface-variant hover:text-md-on-surface hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.piperBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-md-on-surface-variant">Pocket</span>
                  <button
                    type="button"
                    onClick={onClearPocketCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.pocketBytes === 0}
                    className="font-mono text-md-on-surface-variant hover:text-md-on-surface hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.pocketBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-md-on-surface-variant">Supertonic</span>
                  <button
                    type="button"
                    onClick={onClearSupertonicCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.supertonicBytes === 0}
                    className="font-mono text-md-on-surface-variant hover:text-md-on-surface hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.supertonicBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-md-on-surface-variant">Total</span>
                  <button
                    type="button"
                    onClick={onClearAllTtsCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.totalTtsBytes === 0}
                    className="font-medium text-md-error hover:underline disabled:opacity-40"
                  >
                    Vaciar ({cacheStatus ? formatBytes(cacheStatus.totalTtsBytes) : '0 B'})
                  </button>
                </div>
              </div>
            </div>
          </details>

          <div className="space-y-2 border-t border-md-outline-variant/60 pt-3.5">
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
      </M3Surface>

      {progress && (
        <M3Surface tone="low" className="p-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-md-on-surface">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-md-primary shrink-0" aria-hidden="true" />
              <span className="truncate">{progress.message}</span>
            </span>
            <span className="font-mono tabular-nums text-md-on-surface shrink-0">
              {progress.progress}%
            </span>
          </div>
          <div className="mt-2.5">
            <M3LinearProgress value={progress.progress} ariaLabel="Generando voz" />
          </div>
        </M3Surface>
      )}
    </aside>
  );
}
