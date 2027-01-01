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

  const supertonicSegmentCapped = Boolean(
    selectedProfile.maxSegmentCharsOverride &&
      segmentation.maxCharsPerSegment > selectedProfile.maxSegmentCharsOverride
  );

  return (
    <aside className="min-w-0 space-y-5">
      <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
        <div className="flex items-baseline justify-between gap-3 border-b border-[#F0EFEA] pb-3.5">
          <h2 className="text-sm font-semibold text-[#18181B]">Parámetros de voz</h2>
          <span className="text-xs text-[#52525B]">
            {webgpuAvailable === null
              ? 'Comprobando GPU…'
              : webgpuAvailable
                ? 'WebGPU disponible'
                : 'Solo WebAssembly'}
          </span>
        </div>

        <div className="mt-4 space-y-4">
          {isMobile && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Los cuatro motores siguen habilitados en móvil (<strong>«sin verificar»</strong> en
                Android físico). <strong>Piper (~63 MB)</strong> y{' '}
                <strong>Kokoro q8 (~88 MB)</strong> consumen menos memoria que Pocket TTS (~119 MB),
                Supertonic 3 (~207 MB) o Kokoro fp32 (~320 MB).
              </span>
            </div>
          )}

          <div>
            <label htmlFor="tts-profile-select" className="block text-xs font-medium text-[#3F3F46]">
              Motor y voz en francés europeo
            </label>
            <select
              id="tts-profile-select"
              value={selectedProfileId}
              disabled={isBusy}
              onChange={(e) => onSelectProfile(e.target.value)}
              className="mt-1.5 min-h-[48px] w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2.5 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 sm:py-2"
            >
              {TTS_PROFILES.map((profile) => (
                <option key={profile.profileId} value={profile.profileId}>
                  {profile.label} · {profile.approxDownloadLabel}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
              {selectedProfile.recommendedFor}
            </p>
          </div>

          {selectedProfile.voices && selectedProfile.voices.length > 0 && (
            <div>
              <label htmlFor="tts-voice-select" className="block text-xs font-medium text-[#3F3F46]">
                Voz francesa validada ({selectedProfile.shortLabel})
              </label>
              <select
                id="tts-voice-select"
                value={selectedVoiceId}
                disabled={isBusy}
                onChange={(e) => onSelectVoice(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#D4D4CE] bg-[#FAF9F6] px-3 py-2 text-sm text-[#18181B] focus:border-[#1D4ED8] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {selectedProfile.voices.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedProfile.isExperimental && selectedProfile.experimentalNote && (
            <div className="rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs leading-relaxed text-[#52525B]">
              <strong className="font-medium text-[#18181B]">Soporte experimental:</strong>{' '}
              {selectedProfile.experimentalNote}
            </div>
          )}

          {selectedProfile.backend === 'auto' && webgpuAvailable === false && (
            <div className="rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs leading-relaxed text-[#52525B]">
              WebGPU no detectado: {selectedProfile.shortLabel} usará automáticamente el respaldo en{' '}
              <strong className="font-medium text-[#18181B]">WebAssembly</strong>.
            </div>
          )}

          {!wasmSupported && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Este navegador no expone soporte de WebAssembly. Actualiza Chrome, Edge, Firefox o
                Safari para generar voz localmente.
              </span>
            </div>
          )}

          {webgpuMismatch && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Este navegador no tiene WebGPU activo. Selecciona{' '}
                <strong>Kokoro-82M WebAssembly (q8)</strong>, <strong>Supertonic 3</strong> o{' '}
                <strong>Piper SIWIS</strong>.
              </span>
            </div>
          )}

          {!isOnline && !isSelectedCachedOffline && !isSelectedLoaded && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Sin conexión a internet y este motor aún no está en caché local. Conéctate para
                descargarlo una primera vez o cambia a un modelo ya guardado.
              </span>
            </div>
          )}

          <dl className="space-y-1.5 border-t border-[#F0EFEA] pt-3.5 text-xs text-[#52525B]">
            <div className="flex items-baseline justify-between gap-3">
              <dt>Voz e idioma</dt>
              <dd className="font-mono text-[#18181B]">
                {selectedVoiceId} · {selectedProfile.languageScope}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0">Licencia modelo</dt>
              <dd className="text-right text-[#18181B]">{selectedProfile.modelLicense}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0">Licencia voz</dt>
              <dd className="text-right text-[#18181B]">{selectedProfile.voiceLicense}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt>Estado en memoria</dt>
              <dd className="text-[#18181B]">
                {isSelectedLoaded ? 'Cargado en Worker' : 'Sin cargar'}
              </dd>
            </div>
          </dl>

          <div className="border-t border-[#F0EFEA] pt-3.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#3F3F46]">
              <label htmlFor="tts-speed-range">Velocidad de habla</label>
              <span className="font-mono tabular-nums text-[#18181B]">
                {selectedProfile.supportsSpeedControl ? `${speed.toFixed(2)}x` : '1.00x (fija)'}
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
              className="mt-1.5 w-full accent-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50"
            />
            {!selectedProfile.supportsSpeedControl && (
              <p className="mt-1 text-xs text-[#71717A]">
                {selectedProfile.shortLabel} utiliza velocidad fija (1.00x); puedes ajustar el ritmo
                de escucha en el reproductor.
              </p>
            )}
          </div>

          <div className="space-y-3 border-t border-[#F0EFEA] pt-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#18181B]">
                Segmentación y pausas
              </h3>
              {segmentationChanged && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSegmentation(DEFAULT_TTS_SEGMENTATION)}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Restablecer
                </button>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#3F3F46]">
                <label htmlFor="tts-sentence-pause">Pausa entre frases</label>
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
              <div className="flex items-center justify-between text-xs text-[#3F3F46]">
                <label htmlFor="tts-paragraph-pause">Pausa entre párrafos</label>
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
              <label htmlFor="tts-segment-size" className="block text-xs text-[#3F3F46]">
                Tamaño de fragmento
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
                <option value={160}>Breve (máx. 160 car. por fragmento)</option>
                <option value={240}>Equilibrado (máx. 240 car. por fragmento)</option>
                <option value={320}>Amplio (máx. 320 car. por fragmento)</option>
              </select>
              {supertonicSegmentCapped && selectedProfile.maxSegmentCharsOverride && (
                <p className="mt-1 text-xs text-[#71717A]">
                  Supertonic 3 ajusta automáticamente el máximo a{' '}
                  {selectedProfile.maxSegmentCharsOverride} caracteres por fragmento.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[#F0EFEA] pt-4">
            {!isBusy ? (
              <button
                type="button"
                onClick={onGenerate}
                disabled={cannotRun}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] disabled:cursor-not-allowed disabled:bg-[#E4E4E7] disabled:text-[#71717A] whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Generar voz en francés</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626] whitespace-nowrap shrink-0"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                <span>Cancelar generación</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onPreloadModel}
                disabled={isBusy || cannotRun}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Precargar</span>
              </button>

              <button
                type="button"
                onClick={onDisposeModel}
                disabled={isBusy || !loadedProfileId}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Liberar RAM</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {progress && (
        <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-[#18181B]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8] shrink-0" aria-hidden="true" />
              <span className="truncate">{progress.message}</span>
            </span>
            <span className="font-mono tabular-nums text-[#18181B] shrink-0">
              {progress.progress}%
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E4DF]">
            <div
              className="h-full rounded-full bg-[#1D4ED8] transition-[width] duration-200"
              style={{ width: `${Math.max(4, progress.progress)}%` }}
            />
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
        <div className="flex items-baseline justify-between gap-3 border-b border-[#F0EFEA] pb-3">
          <h2 className="text-sm font-semibold text-[#18181B]">Caché local de voz</h2>
          <span className="font-mono text-xs tabular-nums text-[#52525B]">
            {isOnline ? 'En línea' : 'Sin conexión'}
            <span aria-hidden="true"> · </span>
            {cacheStatus ? formatBytes(cacheStatus.totalTtsBytes) : '—'}
          </span>
        </div>

        <div className="mt-3 divide-y divide-[#F0EFEA] text-xs">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="font-medium text-[#18181B]">Kokoro-82M (ff_siwis)</p>
              <p className="mt-0.5 font-mono tabular-nums text-[#52525B]">
                {cacheStatus
                  ? `${formatBytes(cacheStatus.kokoroBytes)} · ${
                      cacheStatus.kokoroCached && cacheStatus.kokoroVoicesCached
                        ? 'En caché (sin conexión)'
                        : cacheStatus.kokoroCached
                          ? 'Pesos en caché'
                          : 'No descargado'
                    }`
                  : 'Comprobando…'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearKokoroCache}
              disabled={isBusy || !cacheStatus || cacheStatus.kokoroBytes === 0}
              className="text-xs font-medium text-[#1D4ED8] hover:underline disabled:cursor-not-allowed disabled:text-[#A1A1AA] disabled:no-underline whitespace-nowrap shrink-0"
            >
              Limpiar
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="font-medium text-[#18181B]">Piper SIWIS (fr_FR)</p>
              <p className="mt-0.5 font-mono tabular-nums text-[#52525B]">
                {cacheStatus
                  ? `${formatBytes(cacheStatus.piperBytes)} · ${
                      cacheStatus.piperCached ? 'En caché (OPFS)' : 'No descargado'
                    }`
                  : 'Comprobando…'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearPiperCache}
              disabled={isBusy || !cacheStatus || cacheStatus.piperBytes === 0}
              className="text-xs font-medium text-[#1D4ED8] hover:underline disabled:cursor-not-allowed disabled:text-[#A1A1AA] disabled:no-underline whitespace-nowrap shrink-0"
            >
              Limpiar
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="font-medium text-[#18181B]">Pocket TTS (estelle · exp.)</p>
              <p className="mt-0.5 font-mono tabular-nums text-[#52525B]">
                {cacheStatus
                  ? `${formatBytes(cacheStatus.pocketBytes)} · ${
                      cacheStatus.pocketCached ? 'En caché (sin conexión)' : 'No descargado'
                    }`
                  : 'Comprobando…'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearPocketCache}
              disabled={isBusy || !cacheStatus || cacheStatus.pocketBytes === 0}
              className="text-xs font-medium text-[#1D4ED8] hover:underline disabled:cursor-not-allowed disabled:text-[#A1A1AA] disabled:no-underline whitespace-nowrap shrink-0"
            >
              Limpiar
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="font-medium text-[#18181B]">Supertonic 3 (FR · F1–M5)</p>
              <p className="mt-0.5 font-mono tabular-nums text-[#52525B]">
                {cacheStatus
                  ? `${formatBytes(cacheStatus.supertonicBytes)} · ${
                      cacheStatus.supertonicCached
                        ? `En caché (${cacheStatus.supertonicVoicesCached} voces)`
                        : cacheStatus.supertonicWasmCached || cacheStatus.supertonicFp16Cached
                          ? 'Pesos en caché'
                          : 'No descargado'
                    }`
                  : 'Comprobando…'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearSupertonicCache}
              disabled={isBusy || !cacheStatus || cacheStatus.supertonicBytes === 0}
              className="text-xs font-medium text-[#1D4ED8] hover:underline disabled:cursor-not-allowed disabled:text-[#A1A1AA] disabled:no-underline whitespace-nowrap shrink-0"
            >
              Limpiar
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#F0EFEA] pt-3 text-xs">
          <span className="text-[#71717A]">Los modelos Whisper no se eliminan.</span>
          <button
            type="button"
            onClick={onClearAllTtsCache}
            disabled={isBusy || !cacheStatus || cacheStatus.totalTtsBytes === 0}
            className="font-medium text-[#991B1B] hover:underline disabled:cursor-not-allowed disabled:text-[#A1A1AA] disabled:no-underline whitespace-nowrap shrink-0"
          >
            Vaciar caché TTS
          </button>
        </div>
      </div>
    </aside>
  );
}
