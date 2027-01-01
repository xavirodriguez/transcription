import { Upload } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  onPickFileClick: () => void;
  isProcessing: boolean;
}

export function TopBar({ onPickFileClick, isProcessing }: TopBarProps) {
  return (
    <header className="border-b border-[#E5E4DF] bg-[#FAF9F6]/95 backdrop-blur-sm pt-safe">
      <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <span className="font-[var(--font-display)] text-lg font-semibold tracking-tight text-[#18181B] whitespace-nowrap shrink-0">
          Escriba Local
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onPickFileClick}
            disabled={isProcessing}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#18181B] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#27272A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Cargar</span>
          </button>
        </div>
      </div>
    </header>
  );
}
