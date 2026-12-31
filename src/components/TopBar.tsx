import {Usb} from 'lucide-react';
import type {AppView, FirmwareTheme} from '../types/firmware';

interface TopBarProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  connectedChip: string | null;
  historyCount: number;
  isBusy: boolean;
  onConnectClick: () => void;
  theme: FirmwareTheme;
}

const NAV_ITEMS: Array<{id: AppView; label: string; shortLabel: string}> = [
  {id: 'select', label: 'Network', shortLabel: 'Net'},
  {id: 'studio', label: 'Studio', shortLabel: 'Code'},
  {id: 'workbench', label: 'Flash', shortLabel: 'Flash'},
  {id: 'emulator', label: 'Emulate', shortLabel: 'Emu'},
  {id: 'submit', label: 'Add Project', shortLabel: 'Add'},
];

export function TopBar({
  activeView,
  onChangeView,
  connectedChip,
  historyCount,
  isBusy,
  onConnectClick,
  theme,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 shrink-0 border-b border-[#28e5f5]/55 bg-[#030d10]/96 shadow-[inset_0_2px_0_rgba(255,62,58,0.82)]">
      <div className="mx-auto flex h-14 max-w-[1440px] items-end justify-between gap-1.5 px-2.5 pb-0 sm:h-16 sm:gap-8 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="/"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
              return;
            }
            event.preventDefault();
            onChangeView('select');
          }}
          className="mb-3 font-display text-sm font-bold tracking-[0.1em] text-[#28e5f5] no-underline transition-opacity hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer sm:mb-3.5 sm:text-lg sm:tracking-[0.14em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#28e5f5]"
        >
          ESPHUB
        </a>

        {/* Zone 2: Angled folder-style terminal tabs matching reference */}
        <nav aria-label="Primary" className="flex items-end gap-0.5 sm:gap-2.5">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeView === item.id || (item.id === 'select' && activeView === 'repo');
            const suffix = item.id === 'history' && historyCount > 0 ? ` (${historyCount})` : '';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className={`chamfer-tab relative px-2.5 pt-2 pb-2 font-display text-[11px] font-semibold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer sm:px-6 sm:pt-2.5 sm:pb-2.5 sm:text-sm sm:tracking-wider focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5] ${
                  isActive
                    ? 'border-t border-x border-[#28e5f5] bg-[#072129] text-[#8df4ff] shadow-[0_-4px_18px_rgba(40,229,245,0.18)]'
                    : 'border-t border-x border-[#16606b]/60 bg-[#041318]/80 text-[#66b2bd] hover:border-[#28e5f5]/50 hover:text-[#b6f6ff]'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="hidden sm:inline">{item.label}{suffix}</span>
                <span className="sm:hidden">{item.shortLabel}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-[2px]"
                    style={{backgroundColor: theme.accent}}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary USB action */}
        <button
          type="button"
          onClick={onConnectClick}
          disabled={isBusy}
          className={`chamfer-sm mb-2 inline-flex items-center gap-1 border px-2 py-1.5 font-mono text-[11px] font-semibold tracking-wide transition-all hover:brightness-115 active:scale-[0.98] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer sm:mb-2.5 sm:gap-2 sm:px-4 sm:py-2 sm:text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5] ${
            connectedChip
              ? 'border-[#4ade80] bg-[#4ade80]/20 text-[#bbf7d0]'
              : 'border-[#28e5f5] bg-[#28e5f5]/15 text-[#28e5f5] hover:bg-[#28e5f5]/25'
          }`}
        >
          <Usb className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{connectedChip ? connectedChip : 'Connect USB'}</span>
          <span className="sm:hidden">{connectedChip ? connectedChip.replace('ESP32-', '') : 'USB'}</span>
        </button>
      </div>
    </header>
  );
}
