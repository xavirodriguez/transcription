import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState<boolean>(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#1D4ED8]/30 bg-[#1D4ED8]/[0.07] font-medium text-[#1D4ED8] transition-colors hover:bg-[#1D4ED8]/[0.14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[40px] px-3 py-2 text-xs' : 'min-h-[48px] px-4 py-2.5 text-sm sm:min-h-[40px] sm:py-2 sm:text-xs'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Instalar app</span>
      </button>
    );
  }

  if (!isAndroid && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#D4D4CE] bg-white font-medium text-[#18181B] transition-colors hover:bg-[#F0EFEA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[40px] px-3 py-2 text-xs' : 'min-h-[48px] px-4 py-2.5 text-sm sm:min-h-[40px] sm:py-2 sm:text-xs'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Instalar</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E4DF] bg-white p-5 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="pwa-install-guide-title"
                className="font-[var(--font-display)] text-lg font-semibold text-[#18181B]"
              >
                Instalar Escriba Local
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar instrucciones de instalación"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F0EFEA]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {isAndroid ? (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[#3F3F46]">
                <li>Abre el menú de tres puntos de Chrome en la esquina superior derecha.</li>
                <li>
                  Pulsa <strong>Instalar aplicación</strong> o <strong>Añadir a pantalla de inicio</strong>.
                </li>
                <li>La app se abrirá en ventana independiente y conservará tus modelos en local.</li>
              </ol>
            ) : (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[#3F3F46]">
                <li>
                  Pulsa el botón <strong>Compartir</strong> en la barra inferior de Safari.
                </li>
                <li>
                  Elige <strong>Añadir a la pantalla de inicio</strong> y confirma.
                </li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center rounded-lg bg-[#18181B] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#27272A]"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
