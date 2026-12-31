import {useMemo, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  GitPullRequest,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import {BAUD_RATES} from '../data/catalog';
import type {
  EspChipFamily,
  GitHubInspectResult,
  RepoCategory,
  RepoDossier,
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
import {parseBulletLines, parseStepLines, sanitizeCustomDossier} from '../utils/repoDocs';
import type {AiInspectResult} from '../utils/aiRepoUtils';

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
    imageUrl?: string;
    submitterHandle: string;
    notes: string;
    approveImmediately?: boolean;
    dossier?: Partial<RepoDossier>;
    apiKey?: string;
  }) => Promise<{ok: boolean; error?: string}>;
  onVoteRequest: (id: string) => void;
  onApproveRequest: (id: string, apiKey?: string) => Promise<{ok: boolean; error?: string}>;
  onInstallApproved: (repoSlug: string) => void;
  onOpenGuide: (fwId: string) => void;
  onBackToNetwork: () => void;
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

interface GuideDraft {
  plainSummary: string;
  oneLineNot: string;
  isLines: string;
  isNotLines: string;
  needsExtraHardware: string;
  howItWorksLines: string;
  bestForLines: string;
  skipIfLines: string;
  legalOrSafetyNote: string;
}

const INITIAL_GUIDE: GuideDraft = {
  plainSummary: '',
  oneLineNot: '',
  isLines: '',
  isNotLines: '',
  needsExtraHardware: '',
  howItWorksLines: '',
  bestForLines: '',
  skipIfLines: '',
  legalOrSafetyNote: '',
};

const OFFSET_PRESETS = ['0x0', '0x1000', '0x10000', '0x20000'];

export function SubmitRepoView({
  submissions,
  votedRequestIds,
  onSubmitRequest,
  onVoteRequest,
  onApproveRequest,
  onInstallApproved,
  onOpenGuide,
  onBackToNetwork,
}: SubmitRepoViewProps) {
  const [draft, setDraft] = useState<RepoRequestDraft>(INITIAL_DRAFT);
  const [guide, setGuide] = useState<GuideDraft>(INITIAL_GUIDE);
  const [showMoreGuide, setShowMoreGuide] = useState(false);
  const [ownerApiKey, setOwnerApiKey] = useState('');
  const [approveImmediately, setApproveImmediately] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [errors, setErrors] = useState<ReturnType<typeof validateRepoRequest>['errors']>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<{message: string; fwId: string | null} | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const hasOwnerKey = ownerApiKey.trim().length > 0;

  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<GitHubInspectResult | null>(null);
  const [aiResult, setAiResult] = useState<AiInspectResult | null>(null);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [regeneratingCover, setRegeneratingCover] = useState(false);

  const [queueTab, setQueueTab] = useState<'pending' | 'approved'>(() =>
    submissions.some((s) => s.status === 'approved') ? 'approved' : 'pending',
  );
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
      setAiResult(null);
      setDraft((prev) => ({
        ...prev,
        repoInput: data.repo,
        name: prev.name.trim() ? prev.name : data.name,
        tagline: prev.tagline.trim() ? prev.tagline : data.description.slice(0, 140),
        chips: data.detectedChips.length > 0 ? data.detectedChips : prev.chips,
      }));
    } catch {
      setInspectError('Unable to reach GitHub API right now. You can still fill details manually.');
      setInspected(null);
    } finally {
      setInspecting(false);
    }
  };

  const applyAiResultToForm = (data: AiInspectResult) => {
    setInspected({
      repo: data.repo,
      repoUrl: data.repoUrl,
      name: data.name,
      description: data.description,
      stars: data.stars,
      forks: data.forks,
      license: data.license,
      topics: data.topics,
      updatedAt: data.updatedAt,
      homepageUrl: data.homepageUrl,
      latestTag: data.latestTag,
      binAssets: data.binAssets,
      hasMergedBin: data.hasMergedBin,
      detectedChips: data.detectedChips,
    });
    setAiResult(data);
    setCoverImageUrl(data.imageUrl);
    setDraft((prev) => ({
      ...prev,
      repoInput: data.repo,
      name: data.name,
      tagline: data.tagline,
      category: data.category,
      chips: data.chips.length > 0 ? data.chips : prev.chips,
      defaultOffset: data.defaultOffset || prev.defaultOffset,
      defaultBaud: data.defaultBaud || prev.defaultBaud,
      notes: data.notes || prev.notes,
    }));
    const d = data.dossier;
    if (d) {
      setGuide({
        plainSummary: d.plainSummary ?? '',
        oneLineNot: d.oneLineNot ?? '',
        isLines: Array.isArray(d.isList) ? d.isList.join('\n') : '',
        isNotLines: Array.isArray(d.isNotList) ? d.isNotList.join('\n') : '',
        needsExtraHardware: d.needsExtraHardware ?? '',
        howItWorksLines: Array.isArray(d.howItWorks)
          ? d.howItWorks.map((s) => `${s.title}: ${s.detail}`).join('\n')
          : '',
        bestForLines: Array.isArray(d.bestFor) ? d.bestFor.join('\n') : '',
        skipIfLines: Array.isArray(d.skipIf) ? d.skipIf.join('\n') : '',
        legalOrSafetyNote: d.legalOrSafetyNote ?? '',
      });
      if (d.howItWorks?.length || d.bestFor?.length || d.skipIf?.length || d.legalOrSafetyNote) {
        setShowMoreGuide(true);
      }
    }
    setErrors({});
  };

  const handleAiInspect = async (forceGenerateCover = false) => {
    const slug = parseGitHubRepoInput(draft.repoInput);
    if (!slug) {
      setInspectError('Enter a valid GitHub URL or owner/repo first (e.g. Aircoookie/WLED).');
      return;
    }
    const key = ownerApiKey.trim();
    if (!key) {
      setInspectError('Enter your owner API key to use A.I repo auto-populate.');
      return;
    }

    if (forceGenerateCover) setRegeneratingCover(true);
    else setInspecting(true);
    setInspectError(null);
    setSubmitSuccess(null);

    try {
      const res = await fetch('/api/hub/ai-inspect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({repo: slug, forceGenerateCover}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setInspectError(
          (json as {error?: string}).error || `AI inspect failed (${res.status}).`,
        );
        return;
      }
      applyAiResultToForm(json as AiInspectResult);
    } catch {
      setInspectError('Unable to reach the server for AI repo analysis right now.');
    } finally {
      setInspecting(false);
      setRegeneratingCover(false);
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

  const handleApproveClick = async (id: string) => {
    setApproveError(null);
    const key = ownerApiKey.trim();
    if (!key) {
      setApproveError('Owner API key is required to approve submissions.');
      return;
    }
    setApprovingId(id);
    const result = await onApproveRequest(id, key);
    setApprovingId(null);
    if (!result.ok) {
      setApproveError(result.error || 'Approve failed. Check the owner API key.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const validation = validateRepoRequest(draft);
    setErrors(validation.errors);
    if (!validation.ok || !validation.repoSlug) return;

    const dossier = sanitizeCustomDossier({
      plainSummary: guide.plainSummary,
      oneLineNot: guide.oneLineNot,
      isList: parseBulletLines(guide.isLines),
      isNotList: parseBulletLines(guide.isNotLines),
      needsExtraHardware: guide.needsExtraHardware,
      howItWorks: parseStepLines(guide.howItWorksLines),
      bestFor: parseBulletLines(guide.bestForLines, 8, 220),
      skipIf: parseBulletLines(guide.skipIfLines, 8, 220),
      legalOrSafetyNote: guide.legalOrSafetyNote,
    });

    const fwId = slugifyRepoId(validation.repoSlug);
    const publishImmediately = approveImmediately && hasOwnerKey;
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
      imageUrl: coverImageUrl ?? undefined,
      submitterHandle: draft.submitterHandle.trim() || '@community',
      notes: draft.notes.trim(),
      approveImmediately: publishImmediately,
      dossier,
      apiKey: publishImmediately ? ownerApiKey.trim() : undefined,
    });
    setIsSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error || 'Could not save project.');
      return;
    }

    setSubmitSuccess({
      message: publishImmediately
        ? `${draft.name.trim()} is live in the catalog with its guide page.`
        : `${validation.repoSlug} added to the review queue.`,
      fwId: publishImmediately ? fwId : null,
    });
    setQueueTab(publishImmediately ? 'approved' : 'pending');
    setDraft(INITIAL_DRAFT);
    setGuide(INITIAL_GUIDE);
    setShowMoreGuide(false);
    setInspected(null);
    setAiResult(null);
    setCoverImageUrl(null);
    setErrors({});
  };

  const manifestSnippet = useMemo(() => {
    const slug = parseGitHubRepoInput(draft.repoInput) ?? 'owner/repo';
    return JSON.stringify(
      {
        schema: 'esphub/v1',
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
    <main className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col justify-between gap-3 px-3 py-3 sm:px-6 sm:py-4 lg:overflow-hidden lg:px-8">
      {/* Unified CRT Keystone Intranet Window */}
      <div className="chamfer-lg relative flex min-h-0 flex-1 flex-col border border-[#28e5f5]/75 bg-[#041419]/92 shadow-[0_0_40px_rgba(40,229,245,0.09)]">
        {/* Internal Terminal Address Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/45 bg-[#061f27]/95 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <Cpu className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
            <span className="font-display text-sm font-bold tracking-[0.2em] text-[#8df4ff]">
              ESPHUB
            </span>
          </div>

          <div className="min-w-[180px] flex-1 max-w-2xl border border-[#28e5f5]/40 bg-[#07262e]/85 px-3 py-1 font-mono text-xs text-[#8df4ff] truncate">
            NETDRV://ESP32/ADD-PROJECT
          </div>

          <button
            type="button"
            onClick={onBackToNetwork}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-wider text-[#8df4ff] hover:text-[#28e5f5] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            <span>BACK TO NODES</span>
          </button>
        </div>

        {/* Window Content Grid */}
        <div className="custom-scroll relative grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto p-4 sm:p-6 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
          {/* Left: Submission Form */}
          <section
            aria-label="Add project form"
            className="custom-scroll relative z-10 flex flex-col gap-4 lg:col-span-7 lg:min-h-0 lg:overflow-y-auto lg:pr-1"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5]/55 bg-[#08262e] px-3.5 py-1 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                ADD PROJECT &amp; GUIDE
              </div>
              <span className="hidden font-mono text-[11px] text-[#6dbcc6] sm:inline">
                Write what it is &amp; what it is not right here
              </span>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3.5 border border-[#28e5f5]/35 bg-[#031217]/95 p-4 sm:p-5"
              noValidate
            >
              {/* Repo URL + Live Inspect */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="repo-input" className="font-mono text-[11px] text-[#8df4ff]">
                  GitHub Repository URL or owner/repo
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
                    className="flex-1 border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                  />
                  <button
                    type="button"
                    onClick={hasOwnerKey ? () => handleAiInspect(false) : handleInspect}
                    disabled={inspecting || regeneratingCover}
                    aria-label={
                      hasOwnerKey
                        ? 'Analyze repo with A.I and auto-populate project, cover, and hardware'
                        : 'Inspect GitHub repository metadata'
                    }
                    className={`chamfer-sm inline-flex items-center justify-center gap-1.5 px-4 py-2 font-mono text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap border ${
                      hasOwnerKey
                        ? 'border-[#fbbf24] bg-[#2a1f05] text-[#fde68a] shadow-[0_0_16px_rgba(251,191,36,0.2)] hover:bg-[#fbbf24] hover:text-[#161002]'
                        : 'border-[#28e5f5]/65 bg-[#08262e] text-[#8df4ff] hover:border-[#28e5f5] hover:bg-[#0d3540]'
                    }`}
                  >
                    {inspecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : hasOwnerKey ? (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {inspecting
                        ? hasOwnerKey
                          ? 'Generating…'
                          : 'Inspecting…'
                        : hasOwnerKey
                          ? 'A.I'
                          : 'Inspect'}
                    </span>
                  </button>
                </div>
                {hasOwnerKey && (
                  <p className="font-mono text-[10px] text-[#fcd34d]/90">
                    Owner A.I active — reads the repo, populates all fields &amp; guide, creates a cover image if needed, and generates missing ESP boards or sensor modules.
                  </p>
                )}
                {errors.repoInput && (
                  <p className="font-mono text-[11px] text-[#ff7a77]" role="alert">
                    {errors.repoInput}
                  </p>
                )}
                {inspectError && (
                  <p className="flex items-start gap-1.5 font-mono text-[11px] text-[#fbbf24]" role="alert">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{inspectError}</span>
                  </p>
                )}
                {inspected && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border border-[#4ade80]/45 bg-[#061c12] px-3 py-1.5 font-mono text-[11px] text-[#bbf7d0]">
                    <span>
                      {inspected.repo} · {formatCompactCount(inspected.stars)} ★ ·{' '}
                      {inspected.latestTag ?? 'no release'} · {inspected.binAssets.length} asset
                      {inspected.binAssets.length === 1 ? '' : 's'}
                    </span>
                    <span className="text-[#4ade80]">
                      {inspected.hasMergedBin ? 'Ready .bin' : 'No .bin'}
                    </span>
                  </div>
                )}
                {aiResult && (
                  <div className="flex flex-col gap-2.5 border border-[#fbbf24]/45 bg-[#120f04]/90 p-3 font-mono text-[11px] text-[#fef3c7]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#fde68a]">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{aiResult.summaryNote}</span>
                      </span>
                      <span className="text-[10px] text-[#d6b96c]">{aiResult.aiModel}</span>
                    </div>

                    {coverImageUrl && (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="relative h-24 w-full shrink-0 overflow-hidden border border-[#28e5f5]/40 bg-[#020c10] sm:w-44">
                          <img
                            src={coverImageUrl}
                            alt={`${aiResult.name} cover preview`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="flex flex-1 flex-col gap-1.5">
                          <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#9ad5de]">
                            <ImageIcon className="h-3 w-3 text-[#28e5f5]" aria-hidden="true" />
                            <span>
                              {aiResult.coverSource === 'generated'
                                ? 'Generated schematic cover saved'
                                : 'Cover image found in README'}
                            </span>
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleAiInspect(true)}
                              disabled={regeneratingCover || inspecting}
                              className="inline-flex items-center gap-1 border border-[#fbbf24]/50 bg-[#2a1f05] px-2.5 py-1 text-[10px] text-[#fde68a] hover:bg-[#fbbf24] hover:text-[#161002] disabled:opacity-50 cursor-pointer"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${regeneratingCover ? 'animate-spin' : ''}`}
                                aria-hidden="true"
                              />
                              <span>
                                {aiResult.coverSource === 'generated'
                                  ? 'Regenerate Cover'
                                  : 'Generate Custom Cover'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setCoverImageUrl(null)}
                              className="border border-[#28e5f5]/25 bg-[#020a0d] px-2.5 py-1 text-[10px] text-[#9ad5de] hover:text-white cursor-pointer"
                            >
                              Remove Cover
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {(aiResult.createdBoards.length > 0 || aiResult.createdModules.length > 0) && (
                      <div className="flex flex-col gap-1.5 border-t border-[#fbbf24]/25 pt-2">
                        <span className="text-[10px] uppercase tracking-wider text-[#86efac]">
                          Auto-created in Studio hardware library:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {aiResult.createdBoards.map((b) => (
                            <span
                              key={b.id}
                              className="border border-[#28e5f5]/50 bg-[#062027] px-2 py-0.5 text-[10px] text-[#8df4ff]"
                            >
                              Board: {b.name} ({b.chip.toUpperCase()}, {b.leftPins.length + b.rightPins.length} pins)
                            </span>
                          ))}
                          {aiResult.createdModules.map((m) => (
                            <span
                              key={m.id}
                              className="border border-[#4ade80]/50 bg-[#072115] px-2 py-0.5 text-[10px] text-[#86efac]"
                            >
                              {m.kind.toUpperCase()}: {m.name} ({m.bus}, {m.pins.length} pins)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {aiResult.matchedExistingHardware.length > 0 && (
                      <p className="text-[10px] text-[#9ad5de]">
                        Matched existing hardware: {aiResult.matchedExistingHardware.join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Name & Category */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor="repo-name" className="font-mono text-[11px] text-[#8df4ff]">
                    Project Name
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
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 text-sm text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                  />
                  {errors.name && (
                    <p className="font-mono text-[11px] text-[#ff7a77]" role="alert">
                      {errors.name}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="repo-category" className="font-mono text-[11px] text-[#8df4ff]">
                    Category
                  </label>
                  <select
                    id="repo-category"
                    value={draft.category}
                    onChange={(e) => setDraft((p) => ({...p, category: e.target.value as RepoCategory}))}
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 text-sm text-[#e8fcff] outline-none focus:border-[#28e5f5] cursor-pointer"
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
              <div className="flex flex-col gap-1">
                <label htmlFor="repo-tagline" className="font-mono text-[11px] text-[#8df4ff]">
                  Short Summary
                </label>
                <input
                  id="repo-tagline"
                  type="text"
                  value={draft.tagline}
                  onChange={(e) => {
                    setDraft((p) => ({...p, tagline: e.target.value}));
                    if (errors.tagline) setErrors((p) => ({...p, tagline: undefined}));
                  }}
                  placeholder="One-line summary of what this ESP32 firmware does"
                  className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 text-sm text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                />
                {errors.tagline && (
                  <p className="font-mono text-[11px] text-[#ff7a77]" role="alert">
                    {errors.tagline}
                  </p>
                )}
              </div>

              {/* Compatible Chips */}
              <div className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] text-[#8df4ff]">Compatible Chips</span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_ESP_CHIPS.map((chip) => {
                    const active = draft.chips.includes(chip);
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => toggleChip(chip)}
                        aria-pressed={active}
                        className={`border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#8df4ff]'
                            : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#7ab3bc] hover:border-[#28e5f5]/60'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
                {errors.chips && (
                  <p className="font-mono text-[11px] text-[#ff7a77]" role="alert">
                    {errors.chips}
                  </p>
                )}
              </div>

              {/* Offset, Baud, Handle */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="repo-offset" className="font-mono text-[11px] text-[#8df4ff]">
                    Default Offset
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
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5]"
                  />
                  <datalist id="offset-presets">
                    {OFFSET_PRESETS.map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                  {errors.defaultOffset && (
                    <p className="font-mono text-[11px] text-[#ff7a77]" role="alert">
                      {errors.defaultOffset}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="repo-baud" className="font-mono text-[11px] text-[#8df4ff]">
                    Default Baud
                  </label>
                  <select
                    id="repo-baud"
                    value={draft.defaultBaud}
                    onChange={(e) => setDraft((p) => ({...p, defaultBaud: Number(e.target.value)}))}
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5] cursor-pointer"
                  >
                    {BAUD_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        {rate}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="repo-handle" className="font-mono text-[11px] text-[#8df4ff]">
                    Handle (Optional)
                  </label>
                  <input
                    id="repo-handle"
                    type="text"
                    value={draft.submitterHandle}
                    onChange={(e) => setDraft((p) => ({...p, submitterHandle: e.target.value}))}
                    placeholder="@yourname"
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="repo-notes" className="font-mono text-[11px] text-[#8df4ff]">
                  Flash Notes (Optional)
                </label>
                <textarea
                  id="repo-notes"
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => setDraft((p) => ({...p, notes: e.target.value}))}
                  placeholder="Binary filename hints, wiring notes, or BOOT button quirks."
                  className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                />
              </div>

              {/* Project Explanation (What It Is / What It Is Not) */}
              <div className="flex flex-col gap-3 border-t border-[#28e5f5]/25 pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                    <span className="font-display text-xs font-bold tracking-wider text-[#e8fcff]">
                      PROJECT EXPLANATION (WHAT IT IS &amp; IS NOT)
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-[#6dbcc6]">
                    Shown on its dedicated guide page
                  </span>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="guide-summary" className="font-mono text-[11px] text-[#8df4ff]">
                    Plain-English Overview
                  </label>
                  <textarea
                    id="guide-summary"
                    rows={2}
                    value={guide.plainSummary}
                    onChange={(e) => setGuide((p) => ({...p, plainSummary: e.target.value}))}
                    placeholder="What does this project actually do when you flash it onto a board?"
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="guide-caveat" className="font-mono text-[11px] text-[#ff9c6e]">
                    Bottom-line Caveat (one blunt sentence on what it is NOT)
                  </label>
                  <input
                    id="guide-caveat"
                    type="text"
                    value={guide.oneLineNot}
                    onChange={(e) => setGuide((p) => ({...p, oneLineNot: e.target.value}))}
                    placeholder="e.g. Not a Wi-Fi router; only controls addressable LED strips on your local network."
                    className="border border-[#ff7a3d]/35 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#7f6a60] outline-none focus:border-[#ff7a3d]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="guide-is" className="font-mono text-[11px] text-[#86efac]">
                      What It IS (one per line)
                    </label>
                    <textarea
                      id="guide-is"
                      rows={3}
                      value={guide.isLines}
                      onChange={(e) => setGuide((p) => ({...p, isLines: e.target.value}))}
                      placeholder={'A local web UI for LED animations\nWorks with Home Assistant'}
                      className="border border-[#4ade80]/35 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#587c66] outline-none focus:border-[#4ade80]"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="guide-is-not" className="font-mono text-[11px] text-[#ff9c6e]">
                      What It Is NOT (one per line)
                    </label>
                    <textarea
                      id="guide-is-not"
                      rows={3}
                      value={guide.isNotLines}
                      onChange={(e) => setGuide((p) => ({...p, isNotLines: e.target.value}))}
                      placeholder={'Not a cloud smart-home hub\nNot able to power long strips via USB'}
                      className="border border-[#ff7a3d]/35 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#7f6a60] outline-none focus:border-[#ff7a3d]"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="guide-hw" className="font-mono text-[11px] text-[#8df4ff]">
                    Extra Hardware Needed (Optional)
                  </label>
                  <input
                    id="guide-hw"
                    type="text"
                    value={guide.needsExtraHardware}
                    onChange={(e) => setGuide((p) => ({...p, needsExtraHardware: e.target.value}))}
                    placeholder="e.g. Bare ESP32 boots fine; add a WS2812B strip and 5V supply for real use."
                    className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setShowMoreGuide((v) => !v)}
                  className="inline-flex w-fit items-center gap-1.5 font-mono text-[11px] text-[#7adbe6] hover:text-[#e8fcff] cursor-pointer"
                >
                  {showMoreGuide ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {showMoreGuide
                      ? 'Hide optional details'
                      : 'Add how it works, best for / skip if, safety note'}
                  </span>
                </button>

                {showMoreGuide && (
                  <div className="flex flex-col gap-3 border border-[#28e5f5]/20 bg-[#020c10] p-3">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="guide-steps" className="font-mono text-[11px] text-[#8df4ff]">
                        How It Works (one step per line — &ldquo;Title: detail&rdquo;)
                      </label>
                      <textarea
                        id="guide-steps"
                        rows={3}
                        value={guide.howItWorksLines}
                        onChange={(e) => setGuide((p) => ({...p, howItWorksLines: e.target.value}))}
                        placeholder={'Join hotspot: Connect to the setup AP after first boot.\nSave config: Pick your LED pin and Wi-Fi credentials.'}
                        className="border border-[#28e5f5]/30 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor="guide-best" className="font-mono text-[11px] text-[#86efac]">
                          Best For (one per line)
                        </label>
                        <textarea
                          id="guide-best"
                          rows={2}
                          value={guide.bestForLines}
                          onChange={(e) => setGuide((p) => ({...p, bestForLines: e.target.value}))}
                          className="border border-[#28e5f5]/30 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5]"
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <label htmlFor="guide-skip" className="font-mono text-[11px] text-[#ff9c6e]">
                          Skip It If (one per line)
                        </label>
                        <textarea
                          id="guide-skip"
                          rows={2}
                          value={guide.skipIfLines}
                          onChange={(e) => setGuide((p) => ({...p, skipIfLines: e.target.value}))}
                          className="border border-[#28e5f5]/30 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label htmlFor="guide-safety" className="font-mono text-[11px] text-[#fcd34d]">
                        Safety or Legal Note
                      </label>
                      <input
                        id="guide-safety"
                        type="text"
                        value={guide.legalOrSafetyNote}
                        onChange={(e) => setGuide((p) => ({...p, legalOrSafetyNote: e.target.value}))}
                        placeholder="Optional wiring, RF, or regulatory warning."
                        className="border border-[#fbbf24]/30 bg-[#020a0d] px-3 py-2 text-xs text-[#e8fcff] placeholder-[#7d7351] outline-none focus:border-[#fbbf24]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <label
                className={`flex items-start gap-2.5 border border-[#28e5f5]/25 bg-[#020c10] px-3 py-2.5 text-xs text-[#c8f5fb] ${
                  hasOwnerKey ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={approveImmediately && hasOwnerKey}
                  disabled={!hasOwnerKey}
                  onChange={(e) => setApproveImmediately(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#28e5f5]"
                />
                <span>
                  Publish straight to the Network catalog and create its guide page immediately
                  <span className="mt-0.5 block font-mono text-[10px] text-[#7ab3bc]">
                    Owner only — enter your API key in the queue panel. Without it, submissions go
                    to the pending queue for review.
                  </span>
                </span>
              </label>

              {submitError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 border border-[#ff3e3a]/55 bg-[#2a1010] px-3 py-2 text-xs text-[#ffb4b2]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}

              {submitSuccess && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 border border-[#4ade80]/55 bg-[#071f14] px-3 py-2 text-xs text-[#bbf7d0]"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{submitSuccess.message}</span>
                  </div>
                  {submitSuccess.fwId && (
                    <button
                      type="button"
                      onClick={() => onOpenGuide(submitSuccess.fwId!)}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#4ade80] underline underline-offset-4 hover:text-white cursor-pointer"
                    >
                      <span>Open Guide Page</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#28e5f5]/20 pt-3">
                <button
                  type="button"
                  onClick={copyManifest}
                  className="chamfer-sm inline-flex items-center gap-1.5 border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 font-mono text-[11px] text-[#c8f5fb] hover:border-[#28e5f5] cursor-pointer"
                >
                  {copiedJson ? (
                    <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedJson ? 'Copied esphub.json' : 'Copy esphub.json'}</span>
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-5 py-2.5 font-display text-xs font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] disabled:opacity-50 cursor-pointer"
                >
                  <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isSubmitting
                      ? 'Saving…'
                      : approveImmediately
                        ? 'Add Project'
                        : 'Submit Request'}
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* Right: Community Request Queue */}
          <section
            aria-label="Added projects and queue"
            className="relative z-10 flex flex-col gap-3.5 lg:col-span-5 lg:min-h-0"
          >
            <div className="flex shrink-0 items-center justify-between gap-2">
              <div className="chamfer-sm inline-flex items-center gap-2 border border-[#ff7a3d]/55 bg-[#2a130f]/80 px-3.5 py-1 font-display text-xs font-semibold tracking-widest text-[#ff9c6e]">
                PROJECTS &amp; QUEUE
              </div>
              <div className="flex items-center gap-1 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setQueueTab('pending')}
                  className={`border px-2.5 py-1 transition-colors cursor-pointer ${
                    queueTab === 'pending'
                      ? 'border-[#28e5f5] bg-[#08262e] text-[#8df4ff]'
                      : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#6dbcc6] hover:text-white'
                  }`}
                >
                  Pending ({pendingItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueTab('approved')}
                  className={`border px-2.5 py-1 transition-colors cursor-pointer ${
                    queueTab === 'approved'
                      ? 'border-[#4ade80] bg-[#072115] text-[#86efac]'
                      : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#6dbcc6] hover:text-white'
                  }`}
                >
                  Added ({approvedItems.length})
                </button>
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-1.5 border border-[#28e5f5]/25 bg-[#020a0d] px-3 py-2.5">
              <label
                htmlFor="owner-api-key"
                className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#7ab3bc]"
              >
                <KeyRound className="h-3 w-3 text-[#fbbf24]" aria-hidden="true" />
                <span>Owner API key (kept in memory only)</span>
              </label>
              <input
                id="owner-api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={ownerApiKey}
                onChange={(e) => {
                  setOwnerApiKey(e.target.value);
                  setApproveError(null);
                }}
                placeholder="ESPHUB_API_KEY — required to approve or publish immediately"
                className="border border-[#28e5f5]/25 bg-[#020b0e] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] placeholder-[#5c8d96] outline-none focus:border-[#28e5f5]"
              />
              {approveError && (
                <div
                  role="alert"
                  className="flex items-center gap-1.5 font-mono text-[11px] text-[#ff9c9a]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{approveError}</span>
                </div>
              )}
            </div>

            <div className="custom-scroll flex max-h-[60vh] min-h-0 flex-col gap-2.5 overflow-y-auto border border-[#28e5f5]/35 bg-[#031217]/95 p-3 lg:max-h-none lg:flex-1">
              {shownQueue.length === 0 ? (
                <div className="px-4 py-12 text-center font-mono text-xs text-[#7ab3bc]">
                  {queueTab === 'pending'
                    ? 'No pending requests. Uncheck immediate publish to queue an item.'
                    : 'No custom projects added yet. Add one on the left with its explanation.'}
                </div>
              ) : (
                shownQueue.map((item) => {
                  const voted = votedSet.has(item.id);
                  const fwId = slugifyRepoId(item.repo);
                  const hasCustomGuide = Boolean(
                    item.dossier &&
                      (item.dossier.plainSummary ||
                        item.dossier.isList?.length ||
                        item.dossier.isNotList?.length),
                  );
                  return (
                    <article
                      key={item.id}
                      className="flex flex-col gap-2 border border-[#28e5f5]/25 bg-[#020b0e]/92 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2.5">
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
                          className={`chamfer-sm inline-flex shrink-0 flex-col items-center border px-2 py-1 font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                            voted
                              ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                              : 'border-[#28e5f5]/25 bg-[#031015] text-[#a8dce4] hover:border-[#28e5f5]'
                          }`}
                        >
                          <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          <span>{item.votes}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-[#66b2bd] tabular-nums">
                        <span>{REPO_CATEGORY_LABELS[item.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.chips.slice(0, 3).join(' / ')}</span>
                        {hasCustomGuide && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#86efac]">Guide included</span>
                          </>
                        )}
                        {item.stars !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="h-2.5 w-2.5 text-[#fbbf24]" aria-hidden="true" />
                              {formatCompactCount(item.stars)}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#28e5f5]/15 pt-2">
                        <span className="font-mono text-[10px] text-[#72bec9]">
                          {item.hasReleaseBin ? `Release ${item.latestTag ?? 'ready'} · .bin` : `Offset ${item.defaultOffset}`}
                        </span>
                        {item.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => handleApproveClick(item.id)}
                            disabled={!hasOwnerKey || approvingId === item.id}
                            title={
                              hasOwnerKey
                                ? undefined
                                : 'Enter the owner API key above to approve submissions'
                            }
                            className="chamfer-sm border border-[#4ade80]/55 bg-[#072115] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#86efac] transition-colors hover:border-[#4ade80] hover:bg-[#4ade80] hover:text-[#031209] cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#4ade80]/55 disabled:hover:bg-[#072115] disabled:hover:text-[#86efac]"
                          >
                            {approvingId === item.id ? 'Approving…' : 'Approve to Nodes'}
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenGuide(fwId)}
                              className="chamfer-sm inline-flex items-center gap-1 border border-[#4ade80]/45 bg-[#061c12] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#bbf7d0] transition-colors hover:border-[#4ade80] hover:text-white cursor-pointer whitespace-nowrap"
                            >
                              <BookOpen className="h-3 w-3" aria-hidden="true" />
                              <span>Open Guide</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onInstallApproved(fwId)}
                              className="chamfer-sm inline-flex items-center gap-1 border border-[#28e5f5]/55 bg-[#072129] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#8df4ff] transition-colors hover:bg-[#28e5f5] hover:text-[#021217] cursor-pointer whitespace-nowrap"
                            >
                              <span>Flash</span>
                              <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
