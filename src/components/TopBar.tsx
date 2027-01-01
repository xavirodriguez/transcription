import { AudioLines, FileAudio, Mic, Upload } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { M3Button } from './ui/m3';

export type WorkspaceTab = 'stt' | 'live' | 'tts';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  onPickFileClick: () => void;
  isProcessing: boolean;
}

const NAV_ITEMS: readonly { id: WorkspaceTab; label: string; icon: typeof FileAudio }[] = [
  { id: 'stt', label: 'Transcribir', icon: FileAudio },
  { id: 'live', label: 'En directo', icon: Mic },
  { id: 'tts', label: 'Voz (FR)', icon: AudioLines },
];

export function TopBar({
  activeTab,
  onChangeTab,
  onPickFileClick,
  isProcessing,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-md-outline-variant/70 bg-md-surface/95 backdrop-blur-sm pt-safe">
      <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-4 py-2.5 sm:px-6 sm:py-3">
        <span className="font-[var(--font-display)] text-lg font-semibold tracking-tight text-md-on-surface whitespace-nowrap shrink-0">
          Escriba Local
        </span>

        <nav
          role="tablist"
          aria-label="Módulos"
          className="hidden md:flex items-center gap-1 rounded-full bg-md-surface-container p-1"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onChangeTab(id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-md-primary-container text-md-on-primary-container'
                    : 'text-md-on-surface-variant hover:bg-md-surface-container-high hover:text-md-on-surface'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <M3Button
            variant="filled"
            size="md"
            onClick={onPickFileClick}
            disabled={isProcessing}
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Cargar</span>
          </M3Button>
        </div>
      </div>

      {/* M3 compact bottom row on mobile */}
      <nav
        role="tablist"
        aria-label="Módulos"
        className="grid grid-cols-3 gap-1 border-t border-md-outline-variant/60 bg-md-surface-container-low px-3 py-1.5 md:hidden"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChangeTab(id)}
              className={`inline-flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md-md)] px-2 py-1 text-[11px] font-medium transition-colors ${
                selected
                  ? 'bg-md-primary-container text-md-on-primary-container'
                  : 'text-md-on-surface-variant hover:bg-md-surface-container-high'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
