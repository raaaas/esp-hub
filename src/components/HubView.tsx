import {useMemo, useState} from 'react';
import {
  ArrowRight,
  ArrowUp,
  Download,
  ExternalLink,
  LayoutGrid,
  List,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  EspChipFamily,
  FirmwareProject,
  HubSortOption,
  HubViewMode,
  RepoCategory,
  RepoHubMetrics,
} from '../types/firmware';
import {
  ALL_ESP_CHIPS,
  filterAndSortRepos,
  formatCompactCount,
  formatRelativeDate,
  REPO_CATEGORY_LABELS,
  resolveRepoMetrics,
} from '../utils/hubUtils';
import {FirmwareEmblem} from './FirmwareEmblem';

interface HubViewProps {
  catalog: FirmwareProject[];
  metricsOverrides: Record<string, Partial<RepoHubMetrics>>;
  upvotedIds: string[];
  pendingRequestCount: number;
  connectedChip: string | null;
  onInspect: (firmwareId: string) => void;
  onInstall: (firmwareId: string) => void;
  onToggleVote: (firmwareId: string) => void;
  onOpenSubmit: () => void;
}

const CATEGORY_TABS: Array<{id: RepoCategory | 'all'; label: string}> = [
  {id: 'all', label: 'All'},
  {id: 'rf-security', label: 'RF & Security'},
  {id: 'radio-mesh', label: 'Radio & Mesh'},
  {id: 'ai-voice', label: 'AI & Voice'},
  {id: 'sensors-sdr', label: 'Sensors & SDR'},
  {id: 'smart-home', label: 'Smart Home'},
  {id: 'utilities', label: 'Utilities'},
];

const SORT_OPTIONS: Array<{id: HubSortOption; label: string}> = [
  {id: 'installs', label: 'Most Installed'},
  {id: 'stars', label: 'Most Starred'},
  {id: 'votes', label: 'Most Upvoted'},
  {id: 'updated', label: 'Recently Updated'},
  {id: 'name', label: 'Name A–Z'},
];

export function HubView({
  catalog,
  metricsOverrides,
  upvotedIds,
  pendingRequestCount,
  connectedChip,
  onInspect,
  onInstall,
  onToggleVote,
  onOpenSubmit,
}: HubViewProps) {
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<EspChipFamily | 'all'>('all');
  const [category, setCategory] = useState<RepoCategory | 'all'>('all');
  const [readyOnly, setReadyOnly] = useState(false);
  const [sort, setSort] = useState<HubSortOption>('installs');
  const [viewMode, setViewMode] = useState<HubViewMode>('list');

  const upvotedSet = useMemo(() => new Set(upvotedIds), [upvotedIds]);

  const filtered = useMemo(
    () =>
      filterAndSortRepos(
        catalog,
        {query, chip, category, readyOnly, sort},
        metricsOverrides,
      ),
    [catalog, query, chip, category, readyOnly, sort, metricsOverrides],
  );

  // Top 3 leaderboard repos (unfiltered so users always see who leads the hub)
  const spotlight = useMemo(() => {
    const byInstalls = filterAndSortRepos(
      catalog,
      {query: '', chip: 'all', category: 'all', readyOnly: true, sort: 'installs'},
      metricsOverrides,
    );
    return byInstalls.slice(0, 3);
  }, [catalog, metricsOverrides]);

  const totalInstalls = useMemo(
    () =>
      catalog.reduce(
        (sum, fw) => sum + resolveRepoMetrics(fw, metricsOverrides).installs,
        0,
      ),
    [catalog, metricsOverrides],
  );

  const readyCount = useMemo(
    () => catalog.filter((fw) => resolveRepoMetrics(fw, metricsOverrides).hasMergedBin).length,
    [catalog, metricsOverrides],
  );

  const hasActiveFilter = query.trim() !== '' || chip !== 'all' || category !== 'all' || readyOnly;

  const resetFilters = () => {
    setQuery('');
    setChip('all');
    setCategory('all');
    setReadyOnly(false);
  };

  return (
    <main className="mx-auto flex w-full max-w-[1380px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Compact Hub Header */}
      <section className="flex flex-col gap-4 border-b border-[#28e5f5]/25 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h1
            className="font-display text-3xl font-bold tracking-tight text-[#e8fcff] sm:text-4xl"
            style={{textWrap: 'balance'}}
          >
            ESP32 Repository Hub
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#9ad5de]">
            Discover open-source ESP32 firmware, filter by your board silicon, and flash directly from GitHub releases over Web Serial.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[#72bec9] tabular-nums">
            <span>{catalog.length} listed repos</span>
            <span aria-hidden="true">·</span>
            <span>{readyCount} ready-to-flash</span>
            <span aria-hidden="true">·</span>
            <span>{formatCompactCount(totalInstalls)} total installs</span>
            {pendingRequestCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenSubmit}
                  className="text-[#8df4ff] hover:underline cursor-pointer"
                >
                  {pendingRequestCount} pending request{pendingRequestCount === 1 ? '' : 's'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {connectedChip && ALL_ESP_CHIPS.includes(connectedChip as EspChipFamily) && (
            <button
              type="button"
              onClick={() => setChip(chip === connectedChip ? 'all' : (connectedChip as EspChipFamily))}
              className={`border px-3 py-2 font-mono text-xs transition-colors cursor-pointer whitespace-nowrap ${
                chip === connectedChip
                  ? 'border-[#4ade80] bg-[#4ade80]/15 text-[#bbf7d0]'
                  : 'border-[#4ade80]/40 bg-[#041419] text-[#86efac] hover:border-[#4ade80]'
              }`}
            >
              Match {connectedChip}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSubmit}
            className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Request Repo</span>
          </button>
        </div>
      </section>

      {/* Top 3 Leaderboard Strip (shown cleanly when unfiltered) */}
      {!hasActiveFilter && spotlight.length > 0 && (
        <section aria-label="Top installed repositories" className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {spotlight.map((fw, idx) => {
            const m = resolveRepoMetrics(fw, metricsOverrides);
            return (
              <div
                key={fw.id}
                className="chamfer-md flex flex-col justify-between gap-3 border border-[#28e5f5]/35 bg-[#041419]/92 p-4 transition-colors hover:border-[#28e5f5]/70"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <FirmwareEmblem scene={fw.scene} accent={fw.theme.accent} size="md" />
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] text-[#7adbe6] tabular-nums">
                        #{idx + 1} · {REPO_CATEGORY_LABELS[fw.category ?? 'utilities']}
                      </div>
                      <button
                        type="button"
                        onClick={() => onInspect(fw.id)}
                        className="block truncate text-left font-display text-base font-bold text-[#e8fcff] hover:text-[#28e5f5] cursor-pointer"
                      >
                        {fw.name}
                      </button>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-[#8df4ff] tabular-nums">
                    {formatCompactCount(m.installs)} installs
                  </span>
                </div>
                <p className="line-clamp-2 text-xs leading-relaxed text-[#9ad5de]">{fw.tagline}</p>
                <div className="flex items-center justify-between gap-2 border-t border-[#28e5f5]/15 pt-2.5">
                  <span className="truncate font-mono text-[11px] text-[#6dbcc6]">
                    {fw.chips.slice(0, 3).join(' · ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => onInstall(fw.id)}
                    className="inline-flex shrink-0 items-center gap-1 border border-[#28e5f5]/50 bg-[#072129] px-3 py-1 font-mono text-[11px] font-semibold text-[#8df4ff] transition-colors hover:border-[#28e5f5] hover:bg-[#28e5f5] hover:text-[#021217] cursor-pointer whitespace-nowrap"
                  >
                    <span>Install</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Search, Chip Selector, Category Tabs & Sort Toolbar */}
      <section aria-label="Filter repositories" className="flex flex-col gap-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Search input */}
          <div className="relative flex-1 lg:max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66b2bd]"
              aria-hidden="true"
            />
            <label htmlFor="hub-search" className="sr-only">
              Search ESP32 repositories
            </label>
            <input
              id="hub-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search repos, owners, chips, or features..."
              className="w-full border border-[#28e5f5]/35 bg-[#031015] py-2 pl-9 pr-9 text-sm text-[#e8fcff] placeholder-[#5a9aa3] outline-none transition-colors focus:border-[#28e5f5]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7adbe6] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Chip dropdown */}
            <label htmlFor="hub-chip-filter" className="sr-only">
              Filter by ESP32 chip
            </label>
            <select
              id="hub-chip-filter"
              value={chip}
              onChange={(e) => setChip(e.target.value as EspChipFamily | 'all')}
              className="border border-[#28e5f5]/35 bg-[#031015] px-3 py-2 font-mono text-xs text-[#d8f8fc] outline-none focus:border-[#28e5f5] cursor-pointer"
            >
              <option value="all">All Chips</option>
              {ALL_ESP_CHIPS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {/* Sort dropdown */}
            <label htmlFor="hub-sort" className="sr-only">
              Sort repositories
            </label>
            <select
              id="hub-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as HubSortOption)}
              className="border border-[#28e5f5]/35 bg-[#031015] px-3 py-2 font-mono text-xs text-[#d8f8fc] outline-none focus:border-[#28e5f5] cursor-pointer"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            {/* Ready to flash filter toggle */}
            <button
              type="button"
              onClick={() => setReadyOnly((v) => !v)}
              aria-pressed={readyOnly}
              className={`border px-3 py-2 font-mono text-xs transition-colors cursor-pointer whitespace-nowrap ${
                readyOnly
                  ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                  : 'border-[#28e5f5]/30 bg-[#031015] text-[#8bc9d1] hover:border-[#28e5f5]/60 hover:text-[#e8fcff]'
              }`}
            >
              Ready .bin only
            </button>

            {/* View mode toggle */}
            <div className="flex border border-[#28e5f5]/35 bg-[#031015]" role="group" aria-label="Layout view">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={`p-2 transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[#08262e] text-[#28e5f5]'
                    : 'text-[#6dbcc6] hover:text-[#e8fcff]'
                }`}
              >
                <List className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={`p-2 transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-[#08262e] text-[#28e5f5]'
                    : 'text-[#6dbcc6] hover:text-[#e8fcff]'
                }`}
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Interactive category filter buttons */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#28e5f5]/20 pb-0">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`relative px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#8df4ff]'
                    : 'text-[#7ab3bc] hover:text-[#d8f8fc]'
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#28e5f5]"
                  />
                )}
              </button>
            );
          })}
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto px-3 py-2 font-mono text-[11px] text-[#ff9c6e] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      </section>

      {/* Repository Directory: List or Grid */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 border border-[#28e5f5]/25 bg-[#041419]/80 px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold text-[#e8fcff]">
            No matching ESP32 repositories
          </p>
          <p className="max-w-md text-sm text-[#8bc9d1]">
            Try clearing your filters, or request a GitHub repository to be added to the hub.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={resetFilters}
              className="border border-[#28e5f5]/45 px-4 py-2 text-xs font-medium text-[#d8f8fc] hover:border-[#28e5f5] cursor-pointer"
            >
              Clear Filters
            </button>
            <button
              type="button"
              onClick={onOpenSubmit}
              className="chamfer-sm border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#021217] cursor-pointer"
            >
              Request Repo
            </button>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <section
          aria-label="Repository directory"
          className="overflow-x-auto border border-[#28e5f5]/35 bg-[#031015]/92"
        >
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#28e5f5]/25 bg-[#061c23] font-mono text-[11px] font-medium text-[#7adbe6]">
                <th className="w-12 py-3 pl-4 pr-2">#</th>
                <th className="py-3 pr-4">Repository</th>
                <th className="py-3 pr-4">Chips &amp; Release</th>
                <th className="w-20 py-3 pr-4 text-right">Stars</th>
                <th className="w-24 py-3 pr-4 text-right">Installs</th>
                <th className="w-24 py-3 pr-4 text-right">Votes</th>
                <th className="w-40 py-3 pr-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((fw, index) => {
                const m = resolveRepoMetrics(fw, metricsOverrides);
                const voted = upvotedSet.has(fw.id);
                return (
                  <tr
                    key={fw.id}
                    className="group border-b border-[#28e5f5]/12 transition-colors hover:bg-[#072129]/75"
                  >
                    <td className="py-3.5 pl-4 pr-2 font-mono text-xs text-[#66b2bd] tabular-nums">
                      {String(index + 1).padStart(2, '0')}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-start gap-3">
                        <FirmwareEmblem scene={fw.scene} accent={fw.theme.accent} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => onInspect(fw.id)}
                              className="font-display text-sm font-bold text-[#e8fcff] transition-colors hover:text-[#28e5f5] cursor-pointer"
                            >
                              {fw.name}
                            </button>
                            <span className="font-mono text-[11px] text-[#6dbcc6]">
                              {fw.repo ?? 'local-bin'}
                            </span>
                            {fw.isCommunity && (
                              <span className="font-mono text-[11px] text-[#fbbf24]">
                                Community
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-[#9ad5de]">
                            {fw.tagline}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono text-[11px] text-[#66b2bd]">
                            <span>{REPO_CATEGORY_LABELS[fw.category ?? 'utilities']}</span>
                            <span aria-hidden="true">·</span>
                            <span>{m.hasMergedBin ? 'Web Serial ready' : 'Local upload'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeDate(m.updatedAt)}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 align-middle font-mono text-xs">
                      <div className="text-[#d8f8fc]">{fw.chips.slice(0, 3).join(' / ')}</div>
                      <div className="mt-0.5 text-[11px] text-[#6dbcc6] tabular-nums">
                        {fw.sampleReleaseTag} · {fw.boards.length} board{fw.boards.length === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-xs text-[#d8f8fc] tabular-nums">
                      {fw.repo ? (
                        <span className="inline-flex items-center justify-end gap-1">
                          <Star className="h-3 w-3 text-[#fbbf24]" aria-hidden="true" />
                          <span>{formatCompactCount(m.stars)}</span>
                        </span>
                      ) : (
                        <span className="text-[#548e96]">—</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-xs text-[#8df4ff] tabular-nums">
                      {formatCompactCount(m.installs)}
                    </td>
                    <td className="py-3.5 pr-4 text-right">
                      <button
                        type="button"
                        onClick={() => onToggleVote(fw.id)}
                        aria-pressed={voted}
                        aria-label={`${voted ? 'Remove upvote from' : 'Upvote'} ${fw.name}`}
                        className={`inline-flex items-center justify-end gap-1 border px-2 py-1 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                          voted
                            ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                            : 'border-[#28e5f5]/25 bg-[#041419] text-[#a8dce4] hover:border-[#28e5f5]/70 hover:text-white'
                        }`}
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                        <span>{formatCompactCount(m.votes)}</span>
                      </button>
                    </td>
                    <td className="py-3.5 pr-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onInspect(fw.id)}
                          aria-label={`Details for ${fw.name}`}
                          className="border border-[#28e5f5]/30 px-2.5 py-1.5 text-xs font-medium text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Info
                        </button>
                        <button
                          type="button"
                          onClick={() => onInstall(fw.id)}
                          aria-label={`Install ${fw.name}`}
                          className="chamfer-sm inline-flex items-center gap-1 border border-[#28e5f5] bg-[#28e5f5]/16 px-3 py-1.5 font-mono text-xs font-semibold text-[#8df4ff] transition-colors hover:bg-[#28e5f5] hover:text-[#021217] cursor-pointer whitespace-nowrap"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" />
                          <span>Install</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <section
          aria-label="Repository directory grid"
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {filtered.map((fw) => {
            const m = resolveRepoMetrics(fw, metricsOverrides);
            const voted = upvotedSet.has(fw.id);
            return (
              <article
                key={fw.id}
                className="chamfer-md flex flex-col justify-between gap-4 border border-[#28e5f5]/32 bg-[#041419]/92 p-4 transition-colors hover:border-[#28e5f5]/75"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <FirmwareEmblem scene={fw.scene} accent={fw.theme.accent} size="md" />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onInspect(fw.id)}
                          className="block truncate text-left font-display text-base font-bold text-[#e8fcff] hover:text-[#28e5f5] cursor-pointer"
                        >
                          {fw.name}
                        </button>
                        <div className="truncate font-mono text-[11px] text-[#6dbcc6]">
                          {fw.repo ?? 'Local .bin loader'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleVote(fw.id)}
                      aria-pressed={voted}
                      aria-label={`${voted ? 'Remove upvote from' : 'Upvote'} ${fw.name}`}
                      className={`inline-flex shrink-0 items-center gap-1 border px-2 py-1 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                        voted
                          ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                          : 'border-[#28e5f5]/25 bg-[#031015] text-[#a8dce4] hover:border-[#28e5f5]'
                      }`}
                    >
                      <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      <span>{formatCompactCount(m.votes)}</span>
                    </button>
                  </div>

                  <p className="line-clamp-2 text-xs leading-relaxed text-[#a8dce4]">{fw.tagline}</p>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#72bec9] tabular-nums">
                    <span>{REPO_CATEGORY_LABELS[fw.category ?? 'utilities']}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fw.sampleReleaseTag}</span>
                    {fw.repo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatCompactCount(m.stars)} stars</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatCompactCount(m.installs)} installs</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[#28e5f5]/18 pt-3">
                  <span className="truncate font-mono text-[11px] text-[#8bc9d1]">
                    {fw.chips.slice(0, 3).join(' · ')}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onInspect(fw.id)}
                      className="border border-[#28e5f5]/30 px-2.5 py-1.5 text-xs font-medium text-[#a8dce4] hover:border-[#28e5f5] hover:text-white cursor-pointer"
                    >
                      Info
                    </button>
                    <button
                      type="button"
                      onClick={() => onInstall(fw.id)}
                      className="chamfer-sm inline-flex items-center gap-1 border border-[#28e5f5] bg-[#28e5f5] px-3 py-1.5 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff] cursor-pointer"
                    >
                      <span>Install</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Open Registry / Competitive Hub Footer Strip */}
      <section className="flex flex-col justify-between gap-4 border border-[#28e5f5]/28 bg-[#041419]/88 p-5 sm:flex-row sm:items-center">
        <div className="max-w-2xl">
          <h2 className="font-display text-base font-bold text-[#e8fcff]">
            Build an ESP32 project? List it for one-click Web Serial installs.
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#9ad5de]">
            Add a GitHub release `.bin` (or an optional <span className="font-mono text-[#8df4ff]">espdeck.json</span> manifest), embed the install badge in your README, and submit your repo to the community queue.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <a
            href="https://github.com/espressif/esptool-js"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 border border-[#28e5f5]/30 px-3.5 py-2 text-xs font-medium text-[#a8dce4] hover:border-[#28e5f5] hover:text-white whitespace-nowrap"
          >
            <span>esptool-js Docs</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={onOpenSubmit}
            className="chamfer-sm inline-flex items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#021217] hover:bg-[#8df4ff] cursor-pointer whitespace-nowrap"
          >
            <span>Submit a Repo</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    </main>
  );
}
