import { Upload } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  onPickFileClick: () => void;
  isProcessing: boolean;
}

export function TopBar({ onPickFileClick, isProcessing }: TopBarProps) {
  return (
    <header className="border-b border-[#E5E4DF] bg-[#FAF9F6]/95 backdrop-blur-sm pt-safe">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3 sm:gap-8 sm:px-6 sm:py-4">
        <a
          href="#estudio"
          className="font-[var(--font-display)] text-lg font-semibold tracking-tight text-[#18181B] sm:text-xl whitespace-nowrap shrink-0"
        >
          Escriba Local
        </a>

        <nav
          aria-label="Navegación principal"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#52525B]"
        >
          <a
            href="#estudio"
            className="hover:text-[#18181B] transition-colors whitespace-nowrap shrink-0"
          >
            Estudio
          </a>
          <a
            href="#modelos"
            className="hover:text-[#18181B] transition-colors whitespace-nowrap shrink-0"
          >
            Modelos
          </a>
          <a
            href="#fidelidad"
            className="hover:text-[#18181B] transition-colors whitespace-nowrap shrink-0"
          >
            Fidelidad
          </a>
          <a
            href="#privacidad"
            className="hover:text-[#18181B] transition-colors whitespace-nowrap shrink-0"
          >
            Privacidad
          </a>
          <a
            href="#offline"
            className="hover:text-[#18181B] transition-colors whitespace-nowrap shrink-0"
          >
            Sin conexión
          </a>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onPickFileClick}
            disabled={isProcessing}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#18181B] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#27272A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[40px] sm:px-4 sm:text-sm whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Cargar archivo</span>
            <span className="sm:hidden">Cargar</span>
          </button>
        </div>
      </div>
    </header>
  );
}
