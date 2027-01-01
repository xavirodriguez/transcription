import { AlertTriangle, Cpu, Loader2, Play, Square, Trash2 } from 'lucide-react';
import { DEFAULT_TTS_SEGMENTATION, TTS_PROFILES } from '../constants/ttsProfiles';
import type {
  TTSCacheStatus,
  TTSEngineProfile,
  TTSProgressInfo,
  TTSSegmentationSettings,
} from '../types/tts';
import { formatBytes } from '../utils/formatters';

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
      <div className="rounded-xl border border-[#E5E4DF] bg-white p-4 sm:p-5">
        <div className="space-y-4">
          <div>
            <label htmlFor="tts-profile-select" className="block text-xs font-medium text-[#52525B]">
              Modelo
            </label>
            <select
              id="tts-profile-select"
              value={selectedProfileId}
              disabled={isBusy}
              onChange={(e) => onSelectProfile(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
            >
              {TTS_PROFILES.map((profile) => (
                <option key={profile.profileId} value={profile.profileId}>
                  {profile.shortLabel} · {profile.approxDownloadLabel}
                </option>
              ))}
            </select>
            {isMobile && (
              <p className="mt-1 text-[11px] text-[#92400E]">
                En móvil, Piper y Kokoro q8 usan menos memoria.
              </p>
            )}
          </div>

          {selectedProfile.voices && selectedProfile.voices.length > 0 && (
            <div>
              <label htmlFor="tts-voice-select" className="block text-xs font-medium text-[#52525B]">
                Voz
              </label>
              <select
                id="tts-voice-select"
                value={selectedVoiceId}
                disabled={isBusy}
                onChange={(e) => onSelectVoice(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60 sm:min-h-[38px]"
              >
                {selectedProfile.voices.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!wasmSupported && (
            <p className="flex items-center gap-1.5 text-xs text-[#991B1B]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>WebAssembly no disponible.</span>
            </p>
          )}

          {webgpuMismatch && (
            <p className="flex items-center gap-1.5 text-xs text-[#92400E]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Requiere WebGPU. Elige Kokoro q8, Supertonic o Piper.</span>
            </p>
          )}

          {!isOnline && !isSelectedCachedOffline && !isSelectedLoaded && (
            <p className="flex items-center gap-1.5 text-xs text-[#92400E]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Sin conexión: este modelo no está en caché.</span>
            </p>
          )}

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[#52525B]">
              <label htmlFor="tts-speed-range">Velocidad</label>
              <span className="font-mono tabular-nums text-[#18181B]">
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
              className="mt-1.5 w-full accent-[#1D4ED8] disabled:opacity-50"
            />
          </div>

          <details className="border-t border-[#F0EFEA] pt-3">
            <summary className="cursor-pointer select-none text-xs font-medium text-[#52525B] hover:text-[#18181B]">
              Pausas y caché
            </summary>

            <div className="mt-3 space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs text-[#52525B]">
                  <label htmlFor="tts-sentence-pause">Frase</label>
                  <span className="font-mono tabular-nums text-[#18181B]">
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
                  className="mt-1 w-full accent-[#1D4ED8] disabled:opacity-50"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-[#52525B]">
                  <label htmlFor="tts-paragraph-pause">Párrafo</label>
                  <span className="font-mono tabular-nums text-[#18181B]">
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
                  className="mt-1 w-full accent-[#1D4ED8] disabled:opacity-50"
                />
              </div>

              <div>
                <label htmlFor="tts-segment-size" className="block text-xs text-[#52525B]">
                  Fragmento máx.
                </label>
                <select
                  id="tts-segment-size"
                  value={segmentation.maxCharsPerSegment}
                  disabled={isBusy}
                  onChange={(e) =>
                    onChangeSegmentation({
                      ...segmentation,
                      maxCharsPerSegment: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
                >
                  <option value={160}>160 car.</option>
                  <option value={240}>240 car.</option>
                  <option value={320}>320 car.</option>
                </select>
              </div>

              {segmentationChanged && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSegmentation(DEFAULT_TTS_SEGMENTATION)}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline disabled:opacity-50"
                >
                  Restablecer pausas
                </button>
              )}

              <div className="space-y-1.5 border-t border-[#F0EFEA] pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#52525B]">Kokoro</span>
                  <button
                    type="button"
                    onClick={onClearKokoroCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.kokoroBytes === 0}
                    className="font-mono text-[#71717A] hover:text-[#18181B] hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.kokoroBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#52525B]">Piper</span>
                  <button
                    type="button"
                    onClick={onClearPiperCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.piperBytes === 0}
                    className="font-mono text-[#71717A] hover:text-[#18181B] hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.piperBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#52525B]">Pocket</span>
                  <button
                    type="button"
                    onClick={onClearPocketCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.pocketBytes === 0}
                    className="font-mono text-[#71717A] hover:text-[#18181B] hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.pocketBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#52525B]">Supertonic</span>
                  <button
                    type="button"
                    onClick={onClearSupertonicCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.supertonicBytes === 0}
                    className="font-mono text-[#71717A] hover:text-[#18181B] hover:underline disabled:opacity-40"
                  >
                    {cacheStatus ? `${formatBytes(cacheStatus.supertonicBytes)} · Borrar` : '—'}
                  </button>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[#52525B]">Total</span>
                  <button
                    type="button"
                    onClick={onClearAllTtsCache}
                    disabled={isBusy || !cacheStatus || cacheStatus.totalTtsBytes === 0}
                    className="font-medium text-[#991B1B] hover:underline disabled:opacity-40"
                  >
                    Vaciar ({cacheStatus ? formatBytes(cacheStatus.totalTtsBytes) : '0 B'})
                  </button>
                </div>
              </div>
            </div>
          </details>

          <div className="space-y-2 border-t border-[#F0EFEA] pt-3.5">
            {!isBusy ? (
              <button
                type="button"
                onClick={onGenerate}
                disabled={cannotRun}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Generar voz</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                <span>Cancelar</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onPreloadModel}
                disabled={isBusy || cannotRun}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Precargar</span>
              </button>

              <button
                type="button"
                onClick={onDisposeModel}
                disabled={isBusy || !loadedProfileId}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F0EFEA] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Liberar</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {progress && (
        <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-[#18181B]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8] shrink-0" aria-hidden="true" />
              <span className="truncate">{progress.message}</span>
            </span>
            <span className="font-mono tabular-nums text-[#18181B] shrink-0">
              {progress.progress}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E4DF]">
            <div
              className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
              style={{ width: `${Math.max(4, progress.progress)}%` }}
            />
          </div>
        </div>
      )}
    </aside>
  );
}
