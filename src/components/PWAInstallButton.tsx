import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { M3Button } from './ui/m3';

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
      <M3Button
        variant="tonal"
        size={compact ? 'md' : 'lg'}
        onClick={() => void install()}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Instalar</span>
      </M3Button>
    );
  }

  if (!isAndroid && !isIOS) {
    return null;
  }

  return (
    <>
      <M3Button
        variant="outlined"
        size={compact ? 'md' : 'lg'}
        onClick={() => setShowGuide(true)}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Instalar</span>
      </M3Button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div className="w-full max-w-sm rounded-[var(--radius-md-xl)] border border-md-outline-variant bg-md-surface-container-lowest p-6 shadow-[var(--shadow-md-3)]">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="pwa-install-guide-title"
                className="font-[var(--font-display)] text-lg font-semibold text-md-on-surface"
              >
                Instalar Escriba Local
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar instrucciones de instalación"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-md-on-surface-variant hover:bg-md-surface-container"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {isAndroid ? (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-md-on-surface-variant">
                <li>Abre el menú de tres puntos de Chrome.</li>
                <li>
                  Pulsa <strong className="text-md-on-surface">Instalar aplicación</strong>.
                </li>
              </ol>
            ) : (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-md-on-surface-variant">
                <li>
                  Pulsa <strong className="text-md-on-surface">Compartir</strong> en Safari.
                </li>
                <li>
                  Elige <strong className="text-md-on-surface">Añadir a pantalla de inicio</strong>.
                </li>
              </ol>
            )}
            <M3Button
              variant="filled"
              size="lg"
              fullWidth
              className="mt-5"
              onClick={() => setShowGuide(false)}
            >
              Entendido
            </M3Button>
          </div>
        </div>
      )}
    </>
  );
}
