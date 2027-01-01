import { WHISPER_MODELS } from '../constants/models';
import { TTS_PROFILES } from '../constants/ttsProfiles';
import type { EngineDiagnosticReport } from '../types/transcription';
import { OfflineReadinessPanel } from './OfflineReadinessPanel';

interface ReferenceSectionsProps {
  webgpuAvailable?: boolean | null;
  lastWhisperReport?: EngineDiagnosticReport | null;
  deferSwReload?: boolean;
}

export function ReferenceSections({
  webgpuAvailable,
  lastWhisperReport,
  deferSwReload,
}: ReferenceSectionsProps) {
  return (
    <div className="mt-16 space-y-16 border-t border-[#E5E4DF] pt-14">
      <section id="modelos" className="scroll-mt-8 space-y-10">
        <div>
          <div className="max-w-2xl">
            <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#18181B]">
              Modelos Whisper ONNX multilingües
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
              Todos los modelos de transcripción se ejecutan localmente mediante Transformers.js
              sobre ONNX Runtime Web. Tras la primera descarga, los pesos permanecen en la caché del
              navegador.
            </p>
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border border-[#E5E4DF] bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[#E5E4DF] bg-[#FAF9F6] text-xs font-medium text-[#52525B]">
                <tr>
                  <th className="px-5 py-3">Modelo</th>
                  <th className="px-5 py-3">Descarga estimada</th>
                  <th className="px-5 py-3">Motor recomendado</th>
                  <th className="px-5 py-3">Criterio de uso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA] text-[#18181B]">
                {WHISPER_MODELS.map((model) => (
                  <tr key={model.id} className="hover:bg-[#FAF9F6]/60">
                    <td className="px-5 py-3.5 font-medium">{model.shortLabel}</td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-[#52525B]">
                      {model.approxSizeLabel}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[#52525B]">
                      {model.requiresStrongWebGPU
                        ? 'WebGPU potente (≥4 GB VRAM)'
                        : 'WebGPU o WebAssembly'}
                    </td>
                    <td className="px-5 py-3.5 text-sm text-[#52525B]">{model.recommendedFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <div className="max-w-2xl">
            <h3 className="font-[var(--font-display)] text-xl font-semibold tracking-tight text-[#18181B]">
              Modelos locales de texto a voz (Francés europeo)
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
              Los motores de síntesis fonemizan el francés y generan audio WAV íntegramente en un
              Web Worker dedicado, guardando los modelos en Cache Storage u OPFS para reutilizarlos
              sin conexión.
            </p>
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border border-[#E5E4DF] bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[#E5E4DF] bg-[#FAF9F6] text-xs font-medium text-[#52525B]">
                <tr>
                  <th className="px-5 py-3">Perfil</th>
                  <th className="px-5 py-3">Voz</th>
                  <th className="px-5 py-3">Descarga estimada</th>
                  <th className="px-5 py-3">Licencias</th>
                  <th className="px-5 py-3">Criterio de uso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA] text-[#18181B]">
                {TTS_PROFILES.map((profile) => (
                  <tr key={profile.profileId} className="hover:bg-[#FAF9F6]/60">
                    <td className="px-5 py-3.5 font-medium">{profile.shortLabel}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#52525B]">
                      {profile.voices
                        ? `${profile.voices.length} voces (${profile.voices[0].id}–${profile.voices[profile.voices.length - 1].id})`
                        : profile.voiceId}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-[#52525B]">
                      {profile.approxDownloadLabel}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[#52525B]">
                      {profile.modelLicense} · {profile.voiceLicense}
                    </td>
                    <td className="px-5 py-3.5 text-sm text-[#52525B]">{profile.recommendedFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section
        id="fidelidad"
        className="grid grid-cols-1 gap-10 border-t border-[#E5E4DF] pt-12 md:grid-cols-2"
      >
        <div>
          <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#18181B]">
            Fidelidad literal al audio original
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#52525B]">
            La tubería de reconocimiento fuerza explícitamente el modo{' '}
            <code className="rounded bg-[#F0EFEA] px-1.5 py-0.5 font-mono text-xs text-[#18181B]">
              task: &apos;transcribe&apos;
            </code>{' '}
            en lugar de traducción, evitando cualquier modificación generativa posterior.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-[#52525B]">
            <li>· No traduce el idioma hablado ni resume el discurso.</li>
            <li>· No corrige gramática ni elimina repeticiones o muletillas.</li>
            <li>· No completa frases interrumpidas ni reescribe expresiones coloquiales.</li>
          </ul>
        </div>

        <div id="privacidad" className="scroll-mt-8">
          <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#18181B]">
            Procesamiento local y arquitectura en Workers
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#52525B]">
            Tus archivos MP3 y MP4 y los textos que escribes en francés nunca abandonan el
            dispositivo. FFmpeg.wasm, Whisper ONNX, Kokoro-82M, Piper, Pocket TTS (port comunitario)
            y Supertonic 3 se ejecutan en Web Workers dedicados sin bloquear la interfaz.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-[#52525B]">
            En transcripción larga, el audio normalizado a PCM de 16 kHz se procesa en ventanas de
            30 segundos con 5 segundos de solapamiento y puede enviarse localmente al estudio de voz;
            en texto a voz, los textos largos se segmentan de forma determinista con pausas
            configurables, marcas de tiempo por fragmento, repetición en bucle, modo dictado con
            comprobación de acentos, velocidad de estudio, biblioteca persistente en IndexedDB y
            exportación local a WAV, MP3, SRT y VTT.
          </p>
        </div>
      </section>

      <OfflineReadinessPanel
        webgpuAvailable={webgpuAvailable}
        lastWhisperReport={lastWhisperReport}
        deferSwReload={deferSwReload}
      />
    </div>
  );
}
