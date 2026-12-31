import {useEffect, useMemo, useState} from 'react';
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Github,
  LayoutGrid,
  List,
  Plus,
  Search,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import type {
  EspChipFamily,
  FirmwareProject,
  HubSortOption,
  RepoCategory,
  RepoHubMetrics,
} from '../types/firmware';
import {getMethodShortLabel} from '../utils/flashUtils';
import {
  ALL_ESP_CHIPS,
  buildEspHubManifest,
  buildReadmeBadgeMarkdown,
  filterAndSortRepos,
  formatCompactCount,
  REPO_CATEGORY_LABELS,
  resolveRepoMetrics,
} from '../utils/hubUtils';
import {buildRepoPageUrl, getRepoDossier} from '../utils/repoDocs';
import {FirmwareCardArt, FirmwareEmblem} from './FirmwareEmblem';
import {PreviewCanvas} from './PreviewCanvas';

interface SquadSelectorViewProps {
  catalog: FirmwareProject[];
  selected: FirmwareProject;
  metricsOverrides: Record<string, Partial<RepoHubMetrics>>;
  upvotedIds: string[];
  pendingRequestCount: number;
  connectedChip: string | null;
  onSelect: (id: string) => void;
  onOpenRepoPage: (id: string) => void;
  onOpenWorkbench: (boardId?: string) => void;
  onToggleVote: (firmwareId: string) => void;
  onOpenSubmit: () => void;
  latestTag: string | null;
}

const SORT_OPTIONS: Array<{id: HubSortOption; label: string}> = [
  {id: 'stars', label: 'Most Stars'},
  {id: 'installs', label: 'Top Installed'},
  {id: 'votes', label: 'Most Voted'},
  {id: 'updated', label: 'Latest Push'},
  {id: 'name', label: 'Name A–Z'},
];

export function SquadSelectorView({
  catalog,
  selected,
  metricsOverrides,
  upvotedIds,
  pendingRequestCount,
  connectedChip,
  onSelect,
  onOpenRepoPage,
  onOpenWorkbench,
  onToggleVote,
  onOpenSubmit,
  latestTag,
}: SquadSelectorViewProps) {
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<EspChipFamily | 'all'>('all');
  const [category, setCategory] = useState<RepoCategory | 'all'>('all');
  const [sort, setSort] = useState<HubSortOption>('stars');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [selectedBoardId, setSelectedBoardId] = useState<string>(selected.boards[0]?.id ?? '');
  const [copiedKind, setCopiedKind] = useState<'badge' | 'manifest' | null>(null);

  useEffect(() => {
    setSelectedBoardId(selected.boards[0]?.id ?? '');
    setCopiedKind(null);
  }, [selected.id, selected.boards]);

  const upvotedSet = useMemo(() => new Set(upvotedIds), [upvotedIds]);

  const filtered = useMemo(
    () =>
      filterAndSortRepos(
        catalog,
        {query, chip, category, readyOnly: false, sort},
        metricsOverrides,
      ),
    [catalog, query, chip, category, sort, metricsOverrides],
  );

  // Game-style keyboard navigation matching reference terminal ([←/→] browse, [F] select, [R] request repo)
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const list = filtered.length > 0 ? filtered : catalog;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const idx = list.findIndex((item) => item.id === selected.id);
        event.preventDefault();
        const nextIdx =
          idx === -1
            ? 0
            : event.key === 'ArrowRight'
              ? (idx + 1) % list.length
              : (idx - 1 + list.length) % list.length;
        onSelect(list[nextIdx].id);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        onOpenWorkbench(selectedBoardId || undefined);
      } else if (event.key.toLowerCase() === 'i') {
        event.preventDefault();
        onOpenRepoPage(selected.id);
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        onOpenSubmit();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [catalog, filtered, selected.id, selectedBoardId, onSelect, onOpenRepoPage, onOpenWorkbench, onOpenSubmit]);

  const activeBoard =
    selected.boards.find((b) => b.id === selectedBoardId) ?? selected.boards[0];
  const activeMetrics = resolveRepoMetrics(selected, metricsOverrides);
  const selectedDossier = useMemo(() => getRepoDossier(selected), [selected]);
  const isSelectedUpvoted = upvotedSet.has(selected.id);

  const copyText = async (kind: 'badge' | 'manifest', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => setCopiedKind(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://esphub.devs.dev';

  return (
    <main className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col justify-between gap-3 px-3 py-3 sm:px-6 sm:py-4 lg:overflow-hidden lg:px-8">
      {/* Main Keystone-style Intranet Terminal Window */}
      <div className="chamfer-lg relative flex min-h-0 flex-1 flex-col border border-[#28e5f5]/75 bg-[#041419]/92 shadow-[0_0_40px_rgba(40,229,245,0.09)]">
        {/* Top Browser Address Bar inside terminal */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/45 bg-[#061f27]/95 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <Cpu className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
            <span className="font-display text-sm font-bold tracking-[0.2em] text-[#8df4ff]">
              ESPHUB
            </span>
          </div>

          <div className="min-w-[180px] flex-1 max-w-2xl border border-[#28e5f5]/40 bg-[#07262e]/85 px-3 py-1 font-mono text-xs text-[#8df4ff] truncate">
            NETDRV://ESP32/{selected.id.toUpperCase()}
          </div>

          <div className="hidden items-center gap-2.5 font-mono text-[11px] tracking-wider text-[#66b2bd] md:flex">
            <span>{catalog.length} REPOS</span>
            <span aria-hidden="true">/</span>
            <button
              type="button"
              onClick={onOpenSubmit}
              className="text-[#8df4ff] hover:text-[#28e5f5] hover:underline cursor-pointer"
            >
              {pendingRequestCount > 0 ? `${pendingRequestCount} REQUESTS` : 'REQUEST REPO'}
            </button>
            <span aria-hidden="true">/</span>
            <span>WEB SERIAL</span>
          </div>
        </div>

        {/* Intranet Content Grid */}
        <div className="custom-scroll relative grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto p-4 sm:p-6 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
          {/* Left: Square Icon Tile Grid (original node-selector layout) + compact repo filters */}
          <section
            aria-label="Firmware selector roster"
            className="relative z-10 flex min-h-0 flex-col gap-3.5 lg:col-span-7"
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
              <div className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5]/55 bg-[#08262e] px-3.5 py-1 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                SUPPORTED FIRMWARE
              </div>

              <div className="flex items-center gap-2">
                {connectedChip && ALL_ESP_CHIPS.includes(connectedChip as EspChipFamily) && (
                  <button
                    type="button"
                    onClick={() =>
                      setChip(chip === connectedChip ? 'all' : (connectedChip as EspChipFamily))
                    }
                    className={`border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                      chip === connectedChip
                        ? 'border-[#4ade80] bg-[#4ade80]/20 text-[#bbf7d0]'
                        : 'border-[#4ade80]/40 bg-[#031217] text-[#86efac] hover:border-[#4ade80]'
                    }`}
                  >
                    Match {connectedChip}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenSubmit}
                  className="chamfer-sm inline-flex items-center gap-1 border border-[#ff7a3d]/70 bg-[#2a130f]/80 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#ff9c6e] transition-colors hover:border-[#ff7a3d] hover:text-white cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Request Repo</span>
                </button>
              </div>
            </div>

            {/* Compact terminal search / chip / category / sort strip */}
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div className="relative min-w-[160px] flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#66b2bd]"
                  aria-hidden="true"
                />
                <label htmlFor="node-search" className="sr-only">
                  Search firmware repositories
                </label>
                <input
                  id="node-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search repos, chips, features..."
                  className="w-full border border-[#28e5f5]/30 bg-[#020b0e]/90 py-1.5 pl-8 pr-7 font-mono text-xs text-[#e0fbff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7adbe6] hover:text-white cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <label htmlFor="node-chip" className="sr-only">
                Filter by chip
              </label>
              <select
                id="node-chip"
                value={chip}
                onChange={(e) => setChip(e.target.value as EspChipFamily | 'all')}
                className="border border-[#28e5f5]/30 bg-[#020b0e]/90 px-2.5 py-1.5 font-mono text-[11px] text-[#c8f5fb] outline-none focus:border-[#28e5f5] cursor-pointer"
              >
                <option value="all">All Chips</option>
                {ALL_ESP_CHIPS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <label htmlFor="node-cat" className="sr-only">
                Filter by category
              </label>
              <select
                id="node-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as RepoCategory | 'all')}
                className="border border-[#28e5f5]/30 bg-[#020b0e]/90 px-2.5 py-1.5 font-mono text-[11px] text-[#c8f5fb] outline-none focus:border-[#28e5f5] cursor-pointer"
              >
                <option value="all">All Types</option>
                {(Object.keys(REPO_CATEGORY_LABELS) as RepoCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {REPO_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>

              <label htmlFor="node-sort" className="sr-only">
                Sort repositories
              </label>
              <select
                id="node-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as HubSortOption)}
                className="border border-[#28e5f5]/30 bg-[#020b0e]/90 px-2.5 py-1.5 font-mono text-[11px] text-[#c8f5fb] outline-none focus:border-[#28e5f5] cursor-pointer"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div
                className="flex border border-[#28e5f5]/30 bg-[#020b0e]/90"
                role="group"
                aria-label="Node view layout"
              >
                <button
                  type="button"
                  onClick={() => setLayout('grid')}
                  aria-label="Grid view"
                  aria-pressed={layout === 'grid'}
                  className={`p-1.5 transition-colors cursor-pointer ${
                    layout === 'grid' ? 'bg-[#08262e] text-[#28e5f5]' : 'text-[#66b2bd] hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('list')}
                  aria-label="List view"
                  aria-pressed={layout === 'list'}
                  className={`p-1.5 transition-colors cursor-pointer ${
                    layout === 'list' ? 'bg-[#08262e] text-[#28e5f5]' : 'text-[#66b2bd] hover:text-white'
                  }`}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 border border-[#28e5f5]/25 bg-[#020a0d]/85 py-16 text-center">
                <p className="font-display text-sm font-semibold text-[#e0fbff]">
                  No matching nodes found
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setChip('all');
                      setCategory('all');
                    }}
                    className="border border-[#28e5f5]/45 px-3 py-1.5 font-mono text-[11px] text-[#8df4ff] hover:border-[#28e5f5] cursor-pointer"
                  >
                    Reset Filters
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSubmit}
                    className="border border-[#ff7a3d]/70 bg-[#2a130f]/80 px-3 py-1.5 font-mono text-[11px] text-[#ff9c6e] hover:border-[#ff7a3d] cursor-pointer"
                  >
                    Request Repo
                  </button>
                </div>
              </div>
            ) : layout === 'grid' ? (
              <div className="custom-scroll max-h-[65vh] min-h-0 overflow-y-auto pr-1 lg:max-h-none lg:flex-1">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-3">
                  {filtered.map((fw, index) => {
                  const isSelected = fw.id === selected.id;
                  const m = resolveRepoMetrics(fw, metricsOverrides);
                  return (
                    <a
                      key={fw.id}
                      href={buildRepoPageUrl(fw.id)}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                          return;
                        }
                        event.preventDefault();
                        onSelect(fw.id);
                      }}
                      aria-current={isSelected ? 'true' : undefined}
                      aria-label={`${fw.name} — preview firmware and open guide`}
                      style={{
                        borderColor: isSelected ? fw.theme.accent : 'rgba(40, 229, 245, 0.28)',
                        backgroundColor: isSelected ? 'rgba(9, 44, 54, 0.94)' : 'rgba(3, 17, 21, 0.86)',
                        boxShadow: isSelected ? `0 0 22px ${fw.theme.accent}30` : undefined,
                      }}
                      className="card-sheen chamfer-sm group relative flex flex-col items-center gap-2 overflow-hidden border p-3.5 text-center no-underline transition-all duration-150 hover:-translate-y-0.5 hover:border-[#28e5f5] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5]"
                    >
                      {/* Active top accent bar */}
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 top-0 h-[3px]"
                          style={{backgroundColor: fw.theme.accent}}
                        />
                      )}

                      {/* Quiet top-row rank & GitHub stars */}
                      <div className="flex w-full items-center justify-between font-mono text-[10px] text-[#66b2bd] tabular-nums">
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        {fw.repo ? (
                          <span
                            className="inline-flex items-center gap-1 text-[#d8f8fc]"
                            title={`${m.stars.toLocaleString()} GitHub stars`}
                          >
                            <Star className="h-3 w-3 text-[#fbbf24]" aria-hidden="true" />
                            {formatCompactCount(m.stars)}
                          </span>
                        ) : (
                          <span title={`${m.installs.toLocaleString()} installs`}>
                            {formatCompactCount(m.installs)}
                          </span>
                        )}
                      </div>

                      {/* Square emblem tile */}
                      <div
                        className="flex h-14 w-14 items-center justify-center border bg-[#020a0d] transition-transform duration-200 group-hover:scale-105"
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
                    </a>
                  );
                  })}
                </div>
              </div>
            ) : (
              <div className="custom-scroll flex max-h-[65vh] min-h-0 flex-col gap-1.5 overflow-y-auto pr-1 lg:max-h-none lg:flex-1">
                {filtered.map((fw, index) => {
                  const isSelected = fw.id === selected.id;
                  const m = resolveRepoMetrics(fw, metricsOverrides);
                  return (
                    <div
                      key={fw.id}
                      style={{
                        borderColor: isSelected ? fw.theme.accent : 'rgba(40, 229, 245, 0.22)',
                        backgroundColor: isSelected ? 'rgba(9, 44, 54, 0.94)' : 'rgba(3, 17, 21, 0.86)',
                      }}
                      className="flex w-full items-center justify-between gap-2 border px-3 py-2 transition-colors hover:border-[#28e5f5]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelect(fw.id)}
                        aria-pressed={isSelected}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                      >
                        <span className="w-5 shrink-0 font-mono text-[11px] text-[#66b2bd] tabular-nums">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <FirmwareEmblem scene={fw.scene} accent={fw.theme.accent} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-display text-sm font-bold text-[#e0fbff]">
                              {fw.name}
                            </span>
                            {fw.isCommunity && (
                              <span className="font-mono text-[10px] text-[#fbbf24]">Community</span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[10px] text-[#6dbcc6]">
                            {fw.chips.slice(0, 3).join(' · ')} · {fw.sampleReleaseTag}
                          </div>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] tabular-nums">
                        {fw.repo && (
                          <span className="hidden items-center gap-1 text-[#d8f8fc] sm:inline-flex">
                            <Star className="h-3 w-3 text-[#fbbf24]" aria-hidden="true" />
                            {formatCompactCount(m.stars)}
                          </span>
                        )}
                        <span className="hidden text-[#8df4ff] md:inline">{formatCompactCount(m.installs)}</span>
                        <a
                          href={buildRepoPageUrl(fw.id)}
                          onClick={(event) => {
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                              return;
                            }
                            event.preventDefault();
                            onOpenRepoPage(fw.id);
                          }}
                          aria-label={`Open full guide for ${fw.name}`}
                          className="border border-[#28e5f5]/35 bg-[#020b0e] px-2 py-1 text-[10px] text-[#8df4ff] no-underline transition-colors hover:border-[#28e5f5] hover:bg-[#08262e] cursor-pointer whitespace-nowrap"
                        >
                          Guide
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right: Active Firmware Node Dossier + Select & Flash CTA */}
          <section
            key={selected.id}
            className="custom-scroll relative z-10 flex min-h-0 flex-col justify-between gap-4 border border-[#28e5f5]/45 bg-[#031217]/95 p-4 sm:p-5 lg:col-span-5 lg:overflow-y-auto"
          >
            <div className="flex flex-col gap-3.5">
              {/* Visual header banner */}
              <div className="relative h-40 w-full overflow-hidden border border-[#28e5f5]/35 bg-[#02090c]">
                {selected.imageUrl ? (
                  <PreviewCanvas
                    src={selected.imageUrl}
                    alt={`${selected.name} preview`}
                    opacityClassName="opacity-80"
                  />
                ) : (
                  <FirmwareCardArt scene={selected.scene} accent={selected.theme.accent} />
                )}
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(to top, rgba(3,18,23,0.96) 0%, rgba(3,18,23,0.22) 60%, transparent 100%)',
                  }}
                />
                <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span style={{color: selected.theme.accentSoft}}>
                    {selected.role}
                    {selected.isCommunity ? ' · Community' : ''}
                  </span>
                  <span className="text-[#8df4ff] tabular-nums">
                    {latestTag ?? selected.sampleReleaseTag}
                  </span>
                </div>
              </div>

              {/* Title & concise description + upvote */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1
                    className="font-display text-3xl font-bold tracking-tight text-[#e8fcff]"
                    style={{textWrap: 'balance'}}
                  >
                    {selected.name}
                  </h1>
                  <p className="mt-1 text-sm leading-relaxed text-[#a8dce4]">{selected.tagline}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleVote(selected.id)}
                  aria-pressed={isSelectedUpvoted}
                  aria-label={`${isSelectedUpvoted ? 'Remove upvote from' : 'Upvote'} ${selected.name}`}
                  className={`chamfer-sm inline-flex shrink-0 flex-col items-center border px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                    isSelectedUpvoted
                      ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#8df4ff]'
                      : 'border-[#28e5f5]/35 bg-[#020b0e] text-[#c8f5fb] hover:border-[#28e5f5]'
                  }`}
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{formatCompactCount(activeMetrics.votes)}</span>
                </button>
              </div>

              {/* Blunt 'What it is NOT' caveat so users never misunderstand a repo */}
              <div className="border border-[#ff7a3d]/35 bg-[#1b0d09]/80 px-3 py-2 text-xs leading-relaxed text-[#ffd4bf]">
                <span className="font-mono font-semibold text-[#ff9c6e]">What it is NOT: </span>
                {selectedDossier.oneLineNot}
              </div>

              {/* Hardware & hub summary matrix */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-y border-[#28e5f5]/20 py-3 font-mono text-xs">
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Supported Chips</span>
                  <span className="text-[#e0fbff]">{selected.chips.slice(0, 3).join(', ')}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Boot Method</span>
                  <span className="text-[#ff9c6e]">
                    {activeBoard ? getMethodShortLabel(activeBoard.programmingMethod) : 'BOOT + EN'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Hub Stats</span>
                  <span className="text-[#e0fbff] tabular-nums">
                    {selected.repo
                      ? `${formatCompactCount(activeMetrics.stars)} ★ · ${formatCompactCount(activeMetrics.forks)} forks · `
                      : ''}
                    {formatCompactCount(activeMetrics.installs)} installs
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-[#66b2bd]">Default Offset</span>
                  <span className="text-[#8df4ff] tabular-nums">
                    {activeBoard?.defaultOffset ?? '0x0'}
                  </span>
                </div>
              </div>

              {/* Quick Board Selector inside dossier */}
              {selected.boards.length > 1 && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="dossier-board" className="font-mono text-[10px] text-[#66b2bd]">
                    Target Board Profile
                  </label>
                  <select
                    id="dossier-board"
                    value={activeBoard?.id ?? ''}
                    onChange={(e) => setSelectedBoardId(e.target.value)}
                    className="border border-[#28e5f5]/30 bg-[#020b0e] px-2.5 py-1.5 font-mono text-xs text-[#e0fbff] outline-none focus:border-[#28e5f5] cursor-pointer"
                  >
                    {selected.boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label} ({b.chip})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Terminal command preview */}
              <div className="terminal-scanlines flex items-center gap-2 overflow-hidden border border-[#28e5f5]/25 bg-[#02080a] px-3 py-2 font-mono text-[11px] text-[#7adbe6]">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-[#28e5f5]" aria-hidden="true" />
                <span className="truncate">
                  {selected.terminalPrompt}$ flash {selected.sampleBinaryName}
                </span>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2 pt-1">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onOpenWorkbench(activeBoard?.id)}
                  className="chamfer-sm inline-flex w-full items-center justify-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2.5 font-display text-sm font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] active:scale-[0.99] cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5]"
                >
                  <span>Select &amp; Flash</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <a
                  href={buildRepoPageUrl(selected.id)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                      return;
                    }
                    event.preventDefault();
                    onOpenRepoPage(selected.id);
                  }}
                  className="chamfer-sm inline-flex w-full items-center justify-center gap-2 border border-[#28e5f5]/65 bg-[#07262e] px-4 py-2.5 font-display text-sm font-bold tracking-wider text-[#8df4ff] no-underline transition-all hover:border-[#28e5f5] hover:bg-[#0c3945] hover:text-white active:scale-[0.99] cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28e5f5]"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Full Guide</span>
                </a>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {selected.repoUrl ? (
                  <a
                    href={selected.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="chamfer-sm inline-flex items-center justify-center gap-1 border border-[#28e5f5]/35 bg-[#041419] px-2 py-2 font-mono text-[11px] text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-[#e0fbff] whitespace-nowrap"
                  >
                    <span>Repo</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(activeBoard?.id)}
                    className="chamfer-sm inline-flex items-center justify-center border border-[#ff7a3d]/55 bg-[#2a130f]/80 px-2 py-2 font-mono text-[11px] text-[#ffb085] transition-colors hover:border-[#ff7a3d] cursor-pointer whitespace-nowrap"
                  >
                    FTDI Guide
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => copyText('badge', buildReadmeBadgeMarkdown(selected, origin))}
                  className="chamfer-sm inline-flex items-center justify-center gap-1 border border-[#28e5f5]/30 bg-[#041419] px-2 py-2 font-mono text-[11px] text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-[#e0fbff] cursor-pointer whitespace-nowrap"
                >
                  {copiedKind === 'badge' ? (
                    <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{copiedKind === 'badge' ? 'Copied' : 'Badge'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => copyText('manifest', buildEspHubManifest(selected))}
                  className="chamfer-sm inline-flex items-center justify-center gap-1 border border-[#28e5f5]/30 bg-[#041419] px-2 py-2 font-mono text-[11px] text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-[#e0fbff] cursor-pointer whitespace-nowrap"
                >
                  {copiedKind === 'manifest' ? (
                    <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{copiedKind === 'manifest' ? 'Copied' : 'Manifest'}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Transparency card + bottom-right Cyberpunk keybind hints */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-1 font-mono text-xs text-[#ff9c6e]">
        <a
          href="https://github.com/raaaas/esp-hub"
          target="_blank"
          rel="noreferrer"
          aria-label="View the public ESPHub source code on GitHub"
          title="github.com/raaaas/esp-hub"
          className="inline-flex items-center gap-2.5 border border-[#28e5f5]/35 bg-[#031217]/90 px-3 py-1.5 text-[11px] text-[#8df4ff] transition-colors hover:border-[#28e5f5] hover:text-white"
        >
          <span>
            <span className="font-semibold text-[#e0fbff]">100% transparent:</span> all code is
            public and visible to everyone on GitHub
          </span>
          <Github className="h-4 w-4 shrink-0" aria-hidden="true" />
        </a>

        <div className="flex flex-wrap items-center justify-end gap-5">
          <span className="inline-flex items-center gap-1.5">
            <span>Full Guide</span>
            <span className="keycap">I</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>Select &amp; Flash</span>
            <span className="keycap">F</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>Switch Node</span>
            <span className="keycap">←</span>
            <span className="keycap">→</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>Request Repo</span>
            <span className="keycap">R</span>
          </span>
        </div>
      </div>
    </main>
  );
}
