import { WHISPER_MODELS } from '../constants/models';

export function ReferenceSections() {
  return (
    <div className="mt-16 space-y-16 border-t border-[#E5E4DF] pt-14">
      <section id="modelos" className="scroll-mt-8">
        <div className="max-w-2xl">
          <h2 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#18181B]">
            Modelos Whisper ONNX multilingües
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
            Todos los modelos se ejecutan localmente mediante Transformers.js sobre ONNX Runtime Web.
            Tras la primera descarga, los pesos permanecen en la caché del navegador.
          </p>
        </div>

        <div className="mt-6 overflow-x-auto rounded-xl border border-[#E5E4DF] bg-white">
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
            Tus archivos MP3 y MP4 nunca abandonan el dispositivo. FFmpeg.wasm extrae la pista de
            audio y la normaliza a PCM mono de 16 kHz en un Web Worker dedicado; después, otro Web
            Worker ejecuta Whisper sin bloquear la interfaz.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-[#52525B]">
            Para audios largos, el audio normalizado se procesa en ventanas de 30 segundos con 5
            segundos de solapamiento, manteniendo continuidad en los bordes de cada frase.
          </p>
        </div>
      </section>
    </div>
  );
}
