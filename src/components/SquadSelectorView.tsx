import {useEffect} from 'react';
import {ArrowRight, Cpu, ExternalLink, Terminal} from 'lucide-react';
import type {FirmwareProject} from '../types/firmware';
import {getMethodShortLabel} from '../utils/flashUtils';
import {FirmwareCardArt, FirmwareEmblem} from './FirmwareEmblem';

interface SquadSelectorViewProps {
  catalog: FirmwareProject[];
  selected: FirmwareProject;
  onSelect: (id: string) => void;
  onOpenWorkbench: () => void;
  latestTag: string | null;
}

export function SquadSelectorView({
  catalog,
  selected,
  onSelect,
  onOpenWorkbench,
  latestTag,
}: SquadSelectorViewProps) {
  // Game-style keyboard navigation matching reference terminal ([←/→] browse, [F] select)
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const idx = catalog.findIndex((item) => item.id === selected.id);
        if (idx === -1) return;
        event.preventDefault();
        const nextIdx =
          event.key === 'ArrowRight'
            ? (idx + 1) % catalog.length
            : (idx - 1 + catalog.length) % catalog.length;
        onSelect(catalog[nextIdx].id);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        onOpenWorkbench();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [catalog, selected.id, onSelect, onOpenWorkbench]);

  const primaryBoard = selected.boards[0];

  return (
    <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col justify-between gap-4 px-3 py-5 sm:px-6 lg:px-8">
      {/* Main Keystone-style Intranet Terminal Window */}
      <div className="chamfer-lg relative flex flex-1 flex-col border border-[#28e5f5]/75 bg-[#041419]/92 shadow-[0_0_40px_rgba(40,229,245,0.09)]">
        {/* Top Browser Address Bar inside terminal */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/45 bg-[#061f27]/95 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <Cpu className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
            <span className="font-display text-sm font-bold tracking-[0.2em] text-[#8df4ff]">
              ESPDECK
            </span>
          </div>

          <div className="min-w-[180px] flex-1 max-w-2xl border border-[#28e5f5]/40 bg-[#07262e]/85 px-3 py-1 font-mono text-xs text-[#8df4ff] truncate">
            NETDRV://ESP32/{selected.id.toUpperCase()}
          </div>

          <div className="hidden items-center gap-2 font-mono text-[11px] tracking-wider text-[#66b2bd] md:flex">
            <span>{catalog.length} PROJECTS</span>
            <span aria-hidden="true">/</span>
            <span>WEB SERIAL</span>
          </div>
        </div>

        {/* Intranet Content Grid */}
        <div className="relative grid flex-1 grid-cols-1 gap-6 overflow-hidden p-4 sm:p-6 lg:grid-cols-12">
          {/* Subtle centered geometric PCB reticle SVG */}
          <svg
            viewBox="0 0 400 400"
            className="pointer-events-none absolute left-1/2 top-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 opacity-[0.07]"
            aria-hidden="true"
          >
            <circle cx="200" cy="200" r="155" fill="none" stroke="#28e5f5" strokeWidth="2" />
            <circle cx="200" cy="200" r="112" fill="none" stroke="#28e5f5" strokeWidth="1.5" strokeDasharray="10 8" />
            <rect x="148" y="148" width="104" height="104" fill="none" stroke="#28e5f5" strokeWidth="2" />
            <circle cx="200" cy="200" r="24" fill="none" stroke="#28e5f5" strokeWidth="2" />
          </svg>

          {/* Left: Square Icon Tile Grid matching reference screenshot */}
          <section aria-label="Firmware selector roster" className="relative z-10 flex flex-col gap-4 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5]/55 bg-[#08262e] px-3.5 py-1 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                SUPPORTED FIRMWARE
              </div>
              <span className="hidden font-mono text-[11px] text-[#6dbcc6] sm:inline">
                Click a node to inspect specs
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-3">
              {catalog.map((fw, index) => {
                const isSelected = fw.id === selected.id;
                return (
                  <button
                    key={fw.id}
                    type="button"
                    onClick={() => onSelect(fw.id)}
                    aria-pressed={isSelected}
                    style={{
                      animationDelay: `${index * 28}ms`,
                      borderColor: isSelected ? fw.theme.accent : 'rgba(40, 229, 245, 0.28)',
                      backgroundColor: isSelected ? 'rgba(9, 44, 54, 0.94)' : 'rgba(3, 17, 21, 0.86)',
                      boxShadow: isSelected ? `0 0 22px ${fw.theme.accent}30` : undefined,
                    }}
                    className="card-sheen animate-roster-pop chamfer-sm group relative flex flex-col items-center gap-2.5 overflow-hidden border p-3.5 text-center transition-all duration-150 hover:-translate-y-0.5 hover:border-[#28e5f5] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5]"
                  >
                    {/* Active corner accent bar */}
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 h-[3px]"
                        style={{backgroundColor: fw.theme.accent}}
                      />
                    )}

                    {/* Square emblem tile */}
                    <div
                      className="flex h-16 w-16 items-center justify-center border bg-[#020a0d] transition-transform duration-200 group-hover:scale-105"
                      style={{borderColor: `${fw.theme.accent}88`}}
                    >
                      <FirmwareEmblem scene={fw.scene} accent={fw.theme.accent} size="lg" />
                    </div>

                    <div className="flex w-full flex-col gap-0.5 min-w-0">
                      <span className="truncate font-display text-sm font-bold tracking-wide text-[#e0fbff]">
                        {fw.shortName}
                      </span>
                      <span className="truncate font-mono text-[10px] text-[#7adbe6]">
                        {fw.role}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right: Active Firmware Node Dossier + Select & Flash CTA */}
          <section
            key={selected.id}
            className="animate-panel-enter relative z-10 flex flex-col justify-between gap-4 border border-[#28e5f5]/45 bg-[#031217]/95 p-4 sm:p-5 lg:col-span-5"
          >
            <div className="flex flex-col gap-4">
              {/* Visual header banner */}
              <div className="relative h-44 w-full overflow-hidden border border-[#28e5f5]/35 bg-[#02090c]">
                {selected.imageUrl ? (
                  <img
                    src={selected.imageUrl}
                    alt={`${selected.name} preview`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover opacity-80"
                  />
                ) : (
                  <FirmwareCardArt scene={selected.scene} accent={selected.theme.accent} />
                )}
                <div
                  className="absolute inset-0"
                  style={{
                    background: 'linear-gradient(to top, rgba(3,18,23,0.96) 0%, rgba(3,18,23,0.22) 60%, transparent 100%)',
                  }}
                />
                <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span style={{color: selected.theme.accentSoft}}>{selected.role}</span>
                  <span className="text-[#8df4ff] tabular-nums">
                    {latestTag ?? selected.sampleReleaseTag}
                  </span>
                </div>
              </div>

              {/* Title & concise description */}
              <div>
                <h1
                  className="font-display text-3xl font-bold tracking-tight text-[#e8fcff]"
                  style={{textWrap: 'balance'}}
                >
                  {selected.name}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[#a8dce4]">
                  {selected.tagline}
                </p>
              </div>

              {/* Hardware & Programming summary matrix */}
              <div className="grid grid-cols-2 gap-2 border-y border-[#28e5f5]/20 py-3 font-mono text-xs">
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Supported Chips</span>
                  <span className="text-[#e0fbff]">{selected.chips.slice(0, 3).join(', ')}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Boot Method</span>
                  <span className="text-[#ff9c6e]">
                    {primaryBoard ? getMethodShortLabel(primaryBoard.programmingMethod) : 'BOOT + EN'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Board Profiles</span>
                  <span className="text-[#e0fbff] tabular-nums">
                    {selected.boards.length} verified target{selected.boards.length > 1 ? 's' : ''}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Default Offset</span>
                  <span className="text-[#8df4ff] tabular-nums">{primaryBoard?.defaultOffset ?? '0x0'}</span>
                </div>
              </div>

              {/* Terminal command preview */}
              <div className="terminal-scanlines flex items-center gap-2 overflow-hidden border border-[#28e5f5]/25 bg-[#02080a] px-3 py-2 font-mono text-[11px] text-[#7adbe6]">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-[#28e5f5]" aria-hidden="true" />
                <span className="truncate">
                  {selected.terminalPrompt}$ flash {selected.sampleBinaryName}
                </span>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2.5 pt-2">
              <button
                type="button"
                onClick={onOpenWorkbench}
                className="chamfer-sm inline-flex w-full items-center justify-center gap-2.5 border border-[#28e5f5] bg-[#28e5f5] px-5 py-3 font-display text-sm font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] active:scale-[0.99] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5]"
              >
                <span>Select &amp; Flash</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              {selected.repoUrl ? (
                <a
                  href={selected.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="chamfer-sm inline-flex w-full items-center justify-center gap-1.5 border border-[#28e5f5]/35 bg-[#041419] px-3 py-2 text-xs font-medium text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-[#e0fbff]"
                >
                  <span>Source Repo</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={onOpenWorkbench}
                  className="chamfer-sm inline-flex w-full items-center justify-center gap-1.5 border border-[#ff7a3d]/55 bg-[#2a130f]/80 px-3 py-2 text-xs font-medium text-[#ffb085] transition-colors hover:border-[#ff7a3d] cursor-pointer"
                >
                  <span>ESP32-CAM FTDI Wiring</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Bottom-right Cyberpunk keybind hints matching reference screenshot */}
      <div className="flex flex-wrap items-center justify-end gap-5 px-1 font-mono text-xs text-[#ff9c6e]">
        <span className="inline-flex items-center gap-1.5">
          <span>Select &amp; Flash</span>
          <span className="keycap">F</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span>Switch Node</span>
          <span className="keycap">←</span>
          <span className="keycap">→</span>
        </span>
      </div>
    </main>
  );
}
