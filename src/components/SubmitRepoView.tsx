import {useMemo, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitPullRequest,
  Loader2,
  Search,
  Star,
} from 'lucide-react';
import {BAUD_RATES} from '../data/catalog';
import type {
  EspChipFamily,
  GitHubInspectResult,
  RepoCategory,
  RepoSubmission,
} from '../types/firmware';
import {
  ALL_ESP_CHIPS,
  formatCompactCount,
  parseGitHubRepoInput,
  REPO_CATEGORY_LABELS,
  slugifyRepoId,
  validateRepoRequest,
  type RepoRequestDraft,
} from '../utils/hubUtils';

interface SubmitRepoViewProps {
  submissions: RepoSubmission[];
  votedRequestIds: string[];
  onSubmitRequest: (payload: {
    repo: string;
    name: string;
    tagline: string;
    category: RepoCategory;
    chips: EspChipFamily[];
    defaultOffset: string;
    defaultBaud: number;
    hasReleaseBin: boolean;
    latestTag?: string;
    stars?: number;
    license?: string;
    submitterHandle: string;
    notes: string;
  }) => Promise<{ok: boolean; error?: string}>;
  onVoteRequest: (id: string) => void;
  onApproveRequest: (id: string) => Promise<void>;
  onInstallApproved: (repoSlug: string) => void;
}

const INITIAL_DRAFT: RepoRequestDraft = {
  repoInput: '',
  name: '',
  tagline: '',
  category: 'utilities',
  chips: ['ESP32', 'ESP32-S3'],
  defaultOffset: '0x0',
  defaultBaud: 921600,
  submitterHandle: '',
  notes: '',
};

const OFFSET_PRESETS = ['0x0', '0x1000', '0x10000', '0x20000'];

export function SubmitRepoView({
  submissions,
  votedRequestIds,
  onSubmitRequest,
  onVoteRequest,
  onApproveRequest,
  onInstallApproved,
}: SubmitRepoViewProps) {
  const [draft, setDraft] = useState<RepoRequestDraft>(INITIAL_DRAFT);
  const [errors, setErrors] = useState<ReturnType<typeof validateRepoRequest>['errors']>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<GitHubInspectResult | null>(null);

  const [queueTab, setQueueTab] = useState<'pending' | 'approved'>('pending');
  const [copiedJson, setCopiedJson] = useState(false);

  const votedSet = useMemo(() => new Set(votedRequestIds), [votedRequestIds]);
  const pendingItems = useMemo(
    () => submissions.filter((s) => s.status === 'pending').sort((a, b) => b.votes - a.votes),
    [submissions],
  );
  const approvedItems = useMemo(
    () => submissions.filter((s) => s.status === 'approved'),
    [submissions],
  );

  const handleInspect = async () => {
    const slug = parseGitHubRepoInput(draft.repoInput);
    if (!slug) {
      setInspectError('Enter a valid GitHub URL or owner/repo first (e.g. Aircoookie/WLED).');
      return;
    }

    setInspecting(true);
    setInspectError(null);
    setSubmitSuccess(null);
    try {
      const res = await fetch(`/api/hub/inspect?repo=${encodeURIComponent(slug)}`);
      const json = await res.json();
      if (!res.ok) {
        setInspectError(json.error || 'Could not inspect repository.');
        setInspected(null);
        return;
      }
      const data = json as GitHubInspectResult;
      setInspected(data);
      setDraft((prev) => ({
        ...prev,
        repoInput: data.repo,
        name: prev.name.trim() ? prev.name : data.name,
        tagline: prev.tagline.trim() ? prev.tagline : data.description.slice(0, 140),
        chips: data.detectedChips.length > 0 ? data.detectedChips : prev.chips,
      }));
    } catch {
      setInspectError('Unable to reach GitHub API right now. You can still fill the details manually.');
      setInspected(null);
    } finally {
      setInspecting(false);
    }
  };

  const toggleChip = (chip: EspChipFamily) => {
    setDraft((prev) => {
      const exists = prev.chips.includes(chip);
      const next = exists ? prev.chips.filter((c) => c !== chip) : [...prev.chips, chip];
      return {...prev, chips: next};
    });
    if (errors.chips) setErrors((prev) => ({...prev, chips: undefined}));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const validation = validateRepoRequest(draft);
    setErrors(validation.errors);
    if (!validation.ok || !validation.repoSlug) return;

    setIsSubmitting(true);
    const result = await onSubmitRequest({
      repo: validation.repoSlug,
      name: draft.name.trim(),
      tagline: draft.tagline.trim(),
      category: draft.category,
      chips: draft.chips,
      defaultOffset: draft.defaultOffset.trim(),
      defaultBaud: draft.defaultBaud,
      hasReleaseBin: inspected?.hasMergedBin ?? false,
      latestTag: inspected?.latestTag ?? undefined,
      stars: inspected?.stars,
      license: inspected?.license ?? undefined,
      submitterHandle: draft.submitterHandle.trim() || '@community',
      notes: draft.notes.trim(),
    });
    setIsSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error || 'Could not save repo request.');
      return;
    }

    setSubmitSuccess(`${validation.repoSlug} added to the community request queue.`);
    setQueueTab('pending');
    setDraft(INITIAL_DRAFT);
    setInspected(null);
    setErrors({});
  };

  const manifestSnippet = useMemo(() => {
    const slug = parseGitHubRepoInput(draft.repoInput) ?? 'owner/repo';
    return JSON.stringify(
      {
        schema: 'espdeck/v1',
        name: draft.name.trim() || 'My ESP32 Project',
        repo: slug,
        category: draft.category,
        tagline: draft.tagline.trim() || 'Short project description',
        chips: draft.chips.length > 0 ? draft.chips : ['ESP32'],
        defaultOffset: draft.defaultOffset.trim() || '0x0',
        defaultBaud: draft.defaultBaud,
      },
      null,
      2,
    );
  }, [draft]);

  const copyManifest = async () => {
    try {
      await navigator.clipboard.writeText(manifestSnippet);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const shownQueue = queueTab === 'pending' ? pendingItems : approvedItems;

  return (
    <main className="mx-auto flex w-full max-w-[1380px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <section className="flex flex-col gap-2 border-b border-[#28e5f5]/25 pb-5">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#e8fcff] sm:text-4xl">
          Request &amp; Submit a Repository
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[#9ad5de]">
          Propose any open-source ESP32 GitHub repo to join the ESPDeck Hub. Paste a URL to pull release metadata automatically, vote on community requests, or approve listings directly into your hub.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Submission Form */}
        <section
          aria-label="Submit repository form"
          className="chamfer-lg flex flex-col gap-5 border border-[#28e5f5]/45 bg-[#041419]/92 p-5 lg:col-span-7 sm:p-6"
        >
          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            {/* Repo URL + Live Inspect */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="repo-input" className="font-display text-xs font-semibold text-[#8df4ff]">
                GitHub repository URL or owner/repo
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="repo-input"
                  type="text"
                  value={draft.repoInput}
                  onChange={(e) => {
                    setDraft((p) => ({...p, repoInput: e.target.value}));
                    if (errors.repoInput) setErrors((p) => ({...p, repoInput: undefined}));
                  }}
                  placeholder="https://github.com/Aircoookie/WLED or owner/repo"
                  className="flex-1 border border-[#28e5f5]/35 bg-[#031015] px-3.5 py-2.5 font-mono text-xs text-[#e8fcff] placeholder-[#5a9aa3] outline-none focus:border-[#28e5f5]"
                />
                <button
                  type="button"
                  onClick={handleInspect}
                  disabled={inspecting}
                  className="inline-flex items-center justify-center gap-2 border border-[#28e5f5]/60 bg-[#072129] px-4 py-2.5 font-mono text-xs font-semibold text-[#8df4ff] transition-colors hover:border-[#28e5f5] hover:bg-[#0b313c] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {inspecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{inspecting ? 'Inspecting…' : 'Inspect GitHub'}</span>
                </button>
              </div>
              {errors.repoInput && (
                <p className="text-xs text-[#ff7a77]" role="alert">
                  {errors.repoInput}
                </p>
              )}
              {inspectError && (
                <p className="flex items-start gap-1.5 text-xs text-[#fbbf24]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{inspectError}</span>
                </p>
              )}
              {inspected && (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border border-[#4ade80]/40 bg-[#061c12] px-3 py-2 font-mono text-xs text-[#bbf7d0]">
                  <span>
                    Loaded {inspected.repo} · {formatCompactCount(inspected.stars)} stars ·{' '}
                    {inspected.latestTag ?? 'no release'} · {inspected.binAssets.length} asset
                    {inspected.binAssets.length === 1 ? '' : 's'}
                  </span>
                  <span className="text-[#4ade80]">
                    {inspected.hasMergedBin ? 'Ready .bin found' : 'No .bin asset'}
                  </span>
                </div>
              )}
            </div>

            {/* Name & Category */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="repo-name" className="font-display text-xs font-semibold text-[#8df4ff]">
                  Project name
                </label>
                <input
                  id="repo-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => {
                    setDraft((p) => ({...p, name: e.target.value}));
                    if (errors.name) setErrors((p) => ({...p, name: undefined}));
                  }}
                  placeholder="e.g. WLED"
                  className="border border-[#28e5f5]/35 bg-[#031015] px-3.5 py-2 text-sm text-[#e8fcff] placeholder-[#5a9aa3] outline-none focus:border-[#28e5f5]"
                />
                {errors.name && (
                  <p className="text-xs text-[#ff7a77]" role="alert">
                    {errors.name}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="repo-category" className="font-display text-xs font-semibold text-[#8df4ff]">
                  Category
                </label>
                <select
                  id="repo-category"
                  value={draft.category}
                  onChange={(e) => setDraft((p) => ({...p, category: e.target.value as RepoCategory}))}
                  className="border border-[#28e5f5]/35 bg-[#031015] px-3.5 py-2 text-sm text-[#e8fcff] outline-none focus:border-[#28e5f5] cursor-pointer"
                >
                  {(Object.keys(REPO_CATEGORY_LABELS) as RepoCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {REPO_CATEGORY_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Tagline */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="repo-tagline" className="font-display text-xs font-semibold text-[#8df4ff]">
                Short summary
              </label>
              <input
                id="repo-tagline"
                type="text"
                value={draft.tagline}
                onChange={(e) => {
                  setDraft((p) => ({...p, tagline: e.target.value}));
                  if (errors.tagline) setErrors((p) => ({...p, tagline: undefined}));
                }}
                placeholder="One-line explanation of what this firmware does on an ESP32"
                className="border border-[#28e5f5]/35 bg-[#031015] px-3.5 py-2 text-sm text-[#e8fcff] placeholder-[#5a9aa3] outline-none focus:border-[#28e5f5]"
              />
              {errors.tagline && (
                <p className="text-xs text-[#ff7a77]" role="alert">
                  {errors.tagline}
                </p>
              )}
            </div>

            {/* Compatible Chips */}
            <div className="flex flex-col gap-1.5">
              <span className="font-display text-xs font-semibold text-[#8df4ff]">
                Compatible ESP32 chips
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ESP_CHIPS.map((chip) => {
                  const active = draft.chips.includes(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => toggleChip(chip)}
                      aria-pressed={active}
                      className={`border px-2.5 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#8df4ff]'
                          : 'border-[#28e5f5]/25 bg-[#031015] text-[#8bc9d1] hover:border-[#28e5f5]/60'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
              {errors.chips && (
                <p className="text-xs text-[#ff7a77]" role="alert">
                  {errors.chips}
                </p>
              )}
            </div>

            {/* Flash Offset, Baud & Submitter Handle */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="repo-offset" className="font-display text-xs font-semibold text-[#8df4ff]">
                  Default offset
                </label>
                <input
                  id="repo-offset"
                  type="text"
                  value={draft.defaultOffset}
                  onChange={(e) => {
                    setDraft((p) => ({...p, defaultOffset: e.target.value}));
                    if (errors.defaultOffset) setErrors((p) => ({...p, defaultOffset: undefined}));
                  }}
                  list="offset-presets"
                  className="border border-[#28e5f5]/35 bg-[#031015] px-3 py-2 font-mono text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5]"
                />
                <datalist id="offset-presets">
                  {OFFSET_PRESETS.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
                {errors.defaultOffset && (
                  <p className="text-xs text-[#ff7a77]" role="alert">
                    {errors.defaultOffset}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="repo-baud" className="font-display text-xs font-semibold text-[#8df4ff]">
                  Default baud
                </label>
                <select
                  id="repo-baud"
                  value={draft.defaultBaud}
                  onChange={(e) => setDraft((p) => ({...p, defaultBaud: Number(e.target.value)}))}
                  className="border border-[#28e5f5]/35 bg-[#031015] px-3 py-2 font-mono text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5] cursor-pointer"
                >
                  {BAUD_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="repo-handle" className="font-display text-xs font-semibold text-[#8df4ff]">
                  Your handle (optional)
                </label>
                <input
                  id="repo-handle"
                  type="text"
                  value={draft.submitterHandle}
                  onChange={(e) => setDraft((p) => ({...p, submitterHandle: e.target.value}))}
                  placeholder="@yourname"
                  className="border border-[#28e5f5]/35 bg-[#031015] px-3 py-2 font-mono text-xs text-[#e8fcff] placeholder-[#5a9aa3] outline-none focus:border-[#28e5f5]"
                />
              </div>
            </div>

            {/* Notes */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="repo-notes" className="font-display text-xs font-semibold text-[#8df4ff]">
                Flashing notes or board hints (optional)
              </label>
              <textarea
                id="repo-notes"
                rows={2}
                value={draft.notes}
                onChange={(e) => setDraft((p) => ({...p, notes: e.target.value}))}
                placeholder="Mention merged binary filenames, required antennas, or BOOT button quirks."
                className="border border-[#28e5f5]/35 bg-[#031015] px-3.5 py-2 text-xs text-[#e8fcff] placeholder-[#5a9aa3] outline-none focus:border-[#28e5f5]"
              />
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-center gap-2 border border-[#ff3e3a]/55 bg-[#2a1010] px-3.5 py-2.5 text-xs text-[#ffb4b2]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            {submitSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 border border-[#4ade80]/55 bg-[#071f14] px-3.5 py-2.5 text-xs text-[#bbf7d0]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{submitSuccess}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#28e5f5]/20 pt-4">
              <button
                type="button"
                onClick={copyManifest}
                className="inline-flex items-center gap-1.5 border border-[#28e5f5]/35 bg-[#031015] px-3 py-2 font-mono text-xs text-[#c8f5fb] hover:border-[#28e5f5] cursor-pointer"
              >
                {copiedJson ? (
                  <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedJson ? 'Copied espdeck.json' : 'Copy espdeck.json'}</span>
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-5 py-2.5 font-display text-xs font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] disabled:opacity-50 cursor-pointer"
              >
                <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSubmitting ? 'Submitting…' : 'Submit Request'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Right: Community Request Queue */}
        <section
          aria-label="Community request queue"
          className="flex flex-col gap-4 lg:col-span-5"
        >
          <div className="chamfer-lg flex flex-1 flex-col border border-[#28e5f5]/38 bg-[#041419]/92">
            <div className="flex items-center justify-between gap-2 border-b border-[#28e5f5]/25 px-4 pt-3.5 pb-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQueueTab('pending')}
                  className={`relative px-3 pb-3 text-xs font-semibold transition-colors cursor-pointer ${
                    queueTab === 'pending' ? 'text-[#8df4ff]' : 'text-[#72bec9] hover:text-white'
                  }`}
                >
                  Pending ({pendingItems.length})
                  {queueTab === 'pending' && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#28e5f5]"
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setQueueTab('approved')}
                  className={`relative px-3 pb-3 text-xs font-semibold transition-colors cursor-pointer ${
                    queueTab === 'approved' ? 'text-[#8df4ff]' : 'text-[#72bec9] hover:text-white'
                  }`}
                >
                  Added to Hub ({approvedItems.length})
                  {queueTab === 'approved' && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#28e5f5]"
                    />
                  )}
                </button>
              </div>
              <span className="pb-3 font-mono text-[11px] text-[#66b2bd]">Vote to prioritize</span>
            </div>

            <div className="flex flex-1 flex-col divide-y divide-[#28e5f5]/15">
              {shownQueue.length === 0 ? (
                <div className="px-5 py-12 text-center text-xs text-[#7ab3bc]">
                  {queueTab === 'pending'
                    ? 'No pending requests right now. Submit a GitHub repo on the left to start.'
                    : 'No community repos approved yet. Click "Add to Hub" on any pending request.'}
                </div>
              ) : (
                shownQueue.map((item) => {
                  const voted = votedSet.has(item.id);
                  return (
                    <article key={item.id} className="flex flex-col gap-2.5 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <h3 className="font-display text-sm font-bold text-[#e8fcff]">
                              {item.name}
                            </h3>
                            <a
                              href={item.repoUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#7adbe6] hover:text-[#28e5f5]"
                            >
                              <span className="truncate">{item.repo}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            </a>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#9ad5de]">
                            {item.tagline}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => onVoteRequest(item.id)}
                          aria-pressed={voted}
                          aria-label={`${voted ? 'Remove vote from' : 'Upvote'} request ${item.name}`}
                          className={`inline-flex shrink-0 flex-col items-center border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                            voted
                              ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                              : 'border-[#28e5f5]/25 bg-[#031015] text-[#a8dce4] hover:border-[#28e5f5]'
                          }`}
                        >
                          <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          <span>{item.votes}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#66b2bd] tabular-nums">
                        <span>{REPO_CATEGORY_LABELS[item.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.chips.slice(0, 3).join(' / ')}</span>
                        {item.stars !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="h-2.5 w-2.5 text-[#fbbf24]" aria-hidden="true" />
                              {formatCompactCount(item.stars)}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>by {item.submitterHandle}</span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="font-mono text-[11px] text-[#72bec9]">
                          {item.hasReleaseBin ? `Release ${item.latestTag ?? 'ready'} · .bin` : `Offset ${item.defaultOffset}`}
                        </span>
                        {item.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => onApproveRequest(item.id)}
                            className="border border-[#4ade80]/55 bg-[#072115] px-3 py-1 font-mono text-[11px] font-semibold text-[#86efac] transition-colors hover:border-[#4ade80] hover:bg-[#4ade80] hover:text-[#031209] cursor-pointer whitespace-nowrap"
                          >
                            Approve to Hub
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onInstallApproved(slugifyRepoId(item.repo))}
                            className="inline-flex items-center gap-1 border border-[#28e5f5]/55 bg-[#072129] px-3 py-1 font-mono text-[11px] font-semibold text-[#8df4ff] transition-colors hover:bg-[#28e5f5] hover:text-[#021217] cursor-pointer whitespace-nowrap"
                          >
                            <span>Open Flasher</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>

          {/* Lightweight registry spec hint */}
          <div className="border border-[#28e5f5]/25 bg-[#031015]/90 p-4">
            <h2 className="font-display text-xs font-semibold text-[#e8fcff]">
              How to make any repo ESPDeck-ready
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#8bc9d1]">
              Attach a merged <span className="font-mono text-[#8df4ff]">.bin</span> file to your latest GitHub Release (name it with chip tags like <span className="font-mono text-[#c8f5fb]">s3</span>, <span className="font-mono text-[#c8f5fb]">c6</span>, or <span className="font-mono text-[#c8f5fb]">merged</span>). ESPDeck automatically matches it to connected boards during install.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
