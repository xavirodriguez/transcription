import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { M3Button, M3IconButton } from './ui/m3';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState<boolean>(false);

  useEffect(() => {
    if (!showGuide) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showGuide]);

  if (isInstalled) {
    return null;
  }

  const triggersGuide = !isInstallable && (isAndroid || isIOS);
  const handleClick = isInstallable ? () => void install() : () => setShowGuide(true);

  return (
    <>
      {compact ? (
        <M3IconButton
          icon={Download}
          label="Instalar aplicación"
          variant={isInstallable ? 'tonal' : 'outlined'}
          size="md"
          onClick={handleClick}
        />
      ) : (
        <M3Button variant={isInstallable ? 'tonal' : 'outlined'} size="lg" onClick={handleClick}>
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Instalar</span>
        </M3Button>
      )}

      {showGuide && triggersGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center sm:p-6"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full max-w-md rounded-[var(--radius-md-xl)] bg-md-surface-container-high p-6 shadow-[var(--shadow-md-4)]">
            <h2
              id="pwa-install-guide-title"
              className="md-typescale-headline-small text-md-on-surface"
            >
              Instalar Escriba Local
            </h2>
            {isAndroid ? (
              <ol className="md-typescale-body-medium mt-3 list-decimal space-y-2 pl-5 text-md-on-surface-variant">
                <li>Abre el menú de tres puntos de Chrome.</li>
                <li>
                  Pulsa <strong className="font-semibold text-md-on-surface">Instalar aplicación</strong>.
                </li>
              </ol>
            ) : (
              <ol className="md-typescale-body-medium mt-3 list-decimal space-y-2 pl-5 text-md-on-surface-variant">
                <li>
                  Pulsa <strong className="font-semibold text-md-on-surface">Compartir</strong> en Safari.
                </li>
                <li>
                  Elige{' '}
                  <strong className="font-semibold text-md-on-surface">Añadir a pantalla de inicio</strong>.
                </li>
              </ol>
            )}
            <div className="mt-6 flex justify-end">
              <M3Button
                variant="filled"
                size="md"
                autoFocus
                onClick={() => setShowGuide(false)}
              >
                Entendido
              </M3Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
