import { AudioLines, FileAudio, Mic, PenLine, Upload } from 'lucide-react';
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

export function TopBar({ activeTab, onChangeTab, onPickFileClick, isProcessing }: TopBarProps) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-md-outline-variant bg-md-surface/90 pt-safe backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-6 px-4 sm:px-6 md:h-16">
          <div className="flex shrink-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-md-sm)] bg-md-primary text-md-on-primary"
            >
              <PenLine className="h-[18px] w-[18px]" />
            </span>
            <span className="font-[var(--font-display)] text-[19px] font-semibold tracking-tight text-md-on-surface whitespace-nowrap">
              Escriba Local
            </span>
          </div>

          <nav role="tablist" aria-label="Módulos" className="hidden h-full items-stretch gap-1 md:flex">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onChangeTab(id)}
                  className={`m3-state md-typescale-label-large relative flex h-full items-center gap-2 rounded-[var(--radius-md-sm)] px-3.5 whitespace-nowrap transition-colors duration-[var(--duration-md-short)] ${
                    selected ? 'text-md-primary' : 'text-md-on-surface-variant'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-md-primary"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <PWAInstallButton compact />
            <M3Button
              variant="filled"
              size="md"
              onClick={onPickFileClick}
              disabled={isProcessing}
              className="max-md:min-h-[44px] max-md:min-w-[44px] max-md:px-3"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only md:not-sr-only">Cargar</span>
            </M3Button>
          </div>
        </div>
      </header>

      {/* Barra de navegación M3 para ventanas compactas */}
      <nav
        role="tablist"
        aria-label="Módulos"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-md-outline-variant bg-md-surface-container pb-safe pt-2 md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 px-2">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onChangeTab(id)}
                className="flex flex-col items-center gap-1 rounded-[var(--radius-md-sm)] px-1 pb-1 text-md-on-surface"
              >
                <span
                  className={`flex h-8 w-16 items-center justify-center rounded-[var(--radius-md-full)] transition-colors duration-[var(--duration-md-short)] ${
                    selected
                      ? 'bg-md-secondary-container text-md-on-secondary-container'
                      : 'bg-transparent text-md-on-surface-variant'
                  }`}
                >
                  <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
                </span>
                <span
                  className={`text-xs leading-4 ${
                    selected ? 'font-semibold text-md-on-surface' : 'font-medium text-md-on-surface-variant'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
