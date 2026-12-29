import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  Cpu,
  KeyRound,
  RefreshCw,
  Send,
  ShieldCheck,
  Terminal,
  Users,
} from 'lucide-react';
import type {
  AnalyticsSnapshot,
  ApiAuthStatus,
  FirmwareProject,
  RepoCategory,
} from '../types/firmware';
import {formatCompactCount, REPO_CATEGORY_LABELS} from '../utils/hubUtils';

interface ApiPortalViewProps {
  catalog: FirmwareProject[];
  onReposMutated: () => Promise<void>;
  onBackToNetwork: () => void;
}

type SnippetId = 'add' | 'update' | 'delete' | 'analytics' | 'list';

const WINDOW_OPTIONS = [7, 14, 30] as const;

export function ApiPortalView({
  catalog,
  onReposMutated,
  onBackToNetwork,
}: ApiPortalViewProps) {
  const [windowDays, setWindowDays] = useState<(typeof WINDOW_OPTIONS)[number]>(14);
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  const [authStatus, setAuthStatus] = useState<ApiAuthStatus | null>(null);
  const [sessionApiKey, setSessionApiKey] = useState('');
  const [freshKeyBanner, setFreshKeyBanner] = useState<string | null>(null);
  const [customKeyInput, setCustomKeyInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeSnippet, setActiveSnippet] = useState<SnippetId>('add');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Live POST /api/v1/repos tester state
  const [testRepo, setTestRepo] = useState('');
  const [testName, setTestName] = useState('');
  const [testTagline, setTestTagline] = useState('');
  const [testCategory, setTestCategory] = useState<RepoCategory>('utilities');
  const [testStatus, setTestStatus] = useState<'approved' | 'pending'>('approved');
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: number;
    ok: boolean;
    body: string;
  } | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url';

  const loadAnalytics = useCallback(async (days: number) => {
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    try {
      const res = await fetch(`/api/v1/analytics?days=${days}`);
      if (!res.ok) {
        setAnalyticsError(`Could not load analytics (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as AnalyticsSnapshot;
      setAnalytics(data);
    } catch {
      setAnalyticsError('Unable to reach /api/v1/analytics.');
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/auth/status');
      if (!res.ok) return;
      const data = (await res.json()) as ApiAuthStatus;
      setAuthStatus(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadAnalytics(windowDays);
  }, [loadAnalytics, windowDays]);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleClaimKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const payload = customKeyInput.trim() ? {apiKey: customKeyInput.trim()} : {};
      const res = await fetch('/api/v1/auth/claim', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || `Failed to create API key (${res.status}).`);
        return;
      }
      setSessionApiKey(json.apiKey);
      setFreshKeyBanner(json.apiKey);
      setCustomKeyInput('');
      setAuthStatus({configured: true, source: 'claimed', keyHint: json.keyHint});
    } catch {
      setAuthError('Unable to reach /api/v1/auth/claim.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRotateKey = async () => {
    if (!sessionApiKey.trim()) {
      setAuthError('Enter your current API key below to rotate it.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/v1/auth/rotate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionApiKey.trim()}`,
        },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || `Rotate failed (${res.status}).`);
        return;
      }
      setSessionApiKey(json.apiKey);
      setFreshKeyBanner(json.apiKey);
      setAuthStatus({configured: true, source: 'claimed', keyHint: json.keyHint});
    } catch {
      setAuthError('Unable to reach /api/v1/auth/rotate.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTestPushRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testRepo.trim()) {
      setTestResult({
        status: 400,
        ok: false,
        body: JSON.stringify({error: 'Enter a GitHub repository URL or owner/repo first.'}, null, 2),
      });
      return;
    }
    setTestBusy(true);
    setTestResult(null);
    try {
      const body: Record<string, unknown> = {
        repo: testRepo.trim(),
        category: testCategory,
        status: testStatus,
        fetchGithub: true,
      };
      if (testName.trim()) body.name = testName.trim();
      if (testTagline.trim()) body.tagline = testTagline.trim();

      const headers: Record<string, string> = {'Content-Type': 'application/json'};
      if (sessionApiKey.trim()) {
        headers.Authorization = `Bearer ${sessionApiKey.trim()}`;
      }

      const res = await fetch('/api/v1/repos', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const json = await res.json();
      setTestResult({
        status: res.status,
        ok: res.ok,
        body: JSON.stringify(json, null, 2),
      });
      if (res.ok) {
        setTestRepo('');
        setTestName('');
        setTestTagline('');
        await Promise.all([onReposMutated(), loadAnalytics(windowDays)]);
      }
    } catch (err) {
      setTestResult({
        status: 0,
        ok: false,
        body: JSON.stringify(
          {error: err instanceof Error ? err.message : 'Request failed'},
          null,
          2,
        ),
      });
    } finally {
      setTestBusy(false);
    }
  };

  const keyTokenForDocs = sessionApiKey.trim() || '$ESPDECK_API_KEY';

  const snippets: Record<SnippetId, {label: string; method: string; path: string; note: string; cmd: string}> =
    useMemo(
      () => ({
        add: {
          label: 'Add Repo',
          method: 'POST',
          path: '/api/v1/repos',
          note: 'Adds or updates a GitHub repo in ESPDeck (auto-fetches stars, tag, chips if omitted) and returns live visit & new-user counts.',
          cmd: `curl -X POST "${origin}/api/v1/repos" \\
  -H "Authorization: Bearer ${keyTokenForDocs}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "repo": "Aircoookie/WLED",
    "category": "smart-home",
    "status": "approved"
  }'`,
        },
        update: {
          label: 'Update Repo',
          method: 'PATCH',
          path: '/api/v1/repos/:idOrSlug',
          note: 'Updates metadata or status (approved / pending) for an existing community repo and returns current analytics.',
          cmd: `curl -X PATCH "${origin}/api/v1/repos/req-wled" \\
  -H "Authorization: Bearer ${keyTokenForDocs}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "status": "approved",
    "latestTag": "v0.15.1"
  }'`,
        },
        delete: {
          label: 'Remove Repo',
          method: 'DELETE',
          path: '/api/v1/repos/:idOrSlug',
          note: 'Removes a community repository from the ESPDeck directory and returns current analytics.',
          cmd: `curl -X DELETE "${origin}/api/v1/repos/req-wled" \\
  -H "Authorization: Bearer ${keyTokenForDocs}"`,
        },
        analytics: {
          label: 'Analytics',
          method: 'GET',
          path: '/api/v1/analytics?days=14',
          note: 'Returns total visits, unique users, new users today/7d/30d, daily series, and per-repo traffic.',
          cmd: `curl "${origin}/api/v1/analytics?days=${windowDays}"`,
        },
        list: {
          label: 'List Repos',
          method: 'GET',
          path: '/api/v1/repos',
          note: 'Lists built-in and community repositories with per-repo visits, unique users, installs, and votes.',
          cmd: `curl "${origin}/api/v1/repos"`,
        },
      }),
      [keyTokenForDocs, origin, windowDays],
    );

  const activeDoc = snippets[activeSnippet];

  const maxDailyValue = useMemo(() => {
    const pts = analytics?.daily ?? [];
    return Math.max(1, ...pts.map((p) => Math.max(p.visits, p.newUsers)));
  }, [analytics]);

  const repoTrafficRows = useMemo(() => {
    const stats = analytics?.repoStats ?? {};
    const catalogMap = new Map(catalog.map((fw) => [fw.id, fw]));
    const keys = new Set([...Object.keys(stats), ...catalog.map((fw) => fw.id)]);
    return Array.from(keys)
      .map((id) => {
        const fw = catalogMap.get(id);
        const s = stats[id] ?? {visits: 0, uniqueUsers: 0, installs: 0, votes: 0};
        return {
          id,
          name: fw?.name ?? id,
          repo: fw?.repo ?? null,
          ...s,
        };
      })
      .sort((a, b) => b.visits - a.visits || b.installs - a.installs)
      .slice(0, 12);
  }, [analytics, catalog]);

  return (
    <main className="custom-scroll mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-4 overflow-y-auto px-3 py-5 sm:px-6 lg:px-8">
      <div className="chamfer-lg relative flex flex-1 flex-col border border-[#28e5f5]/75 bg-[#041419]/92 shadow-[0_0_40px_rgba(40,229,245,0.09)]">
        {/* Address Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/45 bg-[#061f27]/95 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <Cpu className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
            <span className="font-display text-sm font-bold tracking-[0.2em] text-[#8df4ff]">
              ESPDECK
            </span>
          </div>

          <div className="min-w-[180px] flex-1 max-w-2xl border border-[#28e5f5]/40 bg-[#07262e]/85 px-3 py-1 font-mono text-xs text-[#8df4ff] truncate">
            NETDRV://ESP32/API-ANALYTICS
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

        <div className="flex flex-col gap-5 p-4 sm:p-6">
          {/* Header & Window Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5]/55 bg-[#08262e] px-3.5 py-1 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                <BarChart3 className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                <span>REPO API &amp; VISITOR STATS</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 font-mono text-[11px]">
              {WINDOW_OPTIONS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setWindowDays(days)}
                  aria-pressed={windowDays === days}
                  className={`border px-2.5 py-1 transition-colors cursor-pointer ${
                    windowDays === days
                      ? 'border-[#28e5f5] bg-[#08262e] text-[#8df4ff]'
                      : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#6dbcc6] hover:text-white'
                  }`}
                >
                  {days}D
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  loadAnalytics(windowDays);
                  loadAuthStatus();
                }}
                aria-label="Refresh analytics"
                className="inline-flex items-center gap-1 border border-[#28e5f5]/35 bg-[#020a0d] px-2.5 py-1 text-[#8df4ff] hover:border-[#28e5f5] cursor-pointer"
              >
                <RefreshCw
                  className={`h-3 w-3 ${analyticsLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          {analyticsError && (
            <div
              role="alert"
              className="flex items-center gap-2 border border-[#ff3e3a]/55 bg-[#2a1010] px-3 py-2 font-mono text-xs text-[#ffb4b2]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{analyticsError}</span>
            </div>
          )}

          {/* KPI Strip */}
          <section aria-label="Visitor summary metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="chamfer-sm border border-[#28e5f5]/35 bg-[#031217]/95 p-3.5">
              <div className="font-mono text-[10px] tracking-wider text-[#6dbcc6]">TOTAL VISITS</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#8df4ff] tabular-nums sm:text-3xl">
                {analytics ? formatCompactCount(analytics.totalVisits) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#5c9da6] tabular-nums">
                {analytics ? `${analytics.visitsToday} today · ${analytics.visits7d} in 7d` : 'Loading…'}
              </div>
            </div>

            <div className="chamfer-sm border border-[#4ade80]/35 bg-[#031217]/95 p-3.5">
              <div className="font-mono text-[10px] tracking-wider text-[#86efac]">UNIQUE USERS</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#bbf7d0] tabular-nums sm:text-3xl">
                {analytics ? formatCompactCount(analytics.uniqueUsers) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#66b289] tabular-nums">
                {analytics ? `${analytics.newUsers30d} new in 30d` : 'Loading…'}
              </div>
            </div>

            <div className="chamfer-sm border border-[#28e5f5]/30 bg-[#031217]/95 p-3.5">
              <div className="font-mono text-[10px] tracking-wider text-[#6dbcc6]">NEW TODAY</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#e8fcff] tabular-nums sm:text-3xl">
                {analytics ? formatCompactCount(analytics.newUsersToday) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#5c9da6]">First-time visitors (UTC)</div>
            </div>

            <div className="chamfer-sm border border-[#ff7a3d]/35 bg-[#031217]/95 p-3.5">
              <div className="font-mono text-[10px] tracking-wider text-[#ff9c6e]">NEW (7D)</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#ffd1bd] tabular-nums sm:text-3xl">
                {analytics ? formatCompactCount(analytics.newUsers7d) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[#c28368]">Deduplicated &amp; hashed</div>
            </div>
          </section>

          {/* Daily Visits & New Users Bar Chart */}
          <section
            aria-label="Daily visits and new users chart"
            className="border border-[#28e5f5]/30 bg-[#031217]/95 p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                DAILY TRAFFIC ({windowDays} DAYS)
              </h2>
              <div className="flex items-center gap-4 font-mono text-[10px] text-[#9ad5de]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 bg-[#28e5f5]" aria-hidden="true" />
                  Visits
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 bg-[#4ade80]" aria-hidden="true" />
                  New Users
                </span>
              </div>
            </div>

            <div className="flex h-36 items-end gap-1.5 border-b border-[#28e5f5]/25 pb-1 pt-2 sm:gap-2">
              {(analytics?.daily ?? []).map((pt) => {
                const visitPct = pt.visits > 0 ? Math.max(8, Math.round((pt.visits / maxDailyValue) * 100)) : 2;
                const newPct = pt.newUsers > 0 ? Math.max(8, Math.round((pt.newUsers / maxDailyValue) * 100)) : 2;
                const shortDate = pt.date.slice(5);
                return (
                  <div
                    key={pt.date}
                    title={`${pt.date}: ${pt.visits} visits, ${pt.newUsers} new users`}
                    className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                  >
                    <div className="flex w-full flex-1 items-end justify-center gap-[2px]">
                      <div
                        className="w-1/2 max-w-[14px] bg-[#28e5f5]/80 transition-all group-hover:bg-[#28e5f5]"
                        style={{height: `${visitPct}%`}}
                      />
                      <div
                        className="w-1/2 max-w-[14px] bg-[#4ade80]/80 transition-all group-hover:bg-[#4ade80]"
                        style={{height: `${newPct}%`}}
                      />
                    </div>
                    <span className="hidden truncate font-mono text-[9px] text-[#5c9da6] sm:block">
                      {shortDate}
                    </span>
                  </div>
                );
              })}
              {(!analytics || analytics.daily.length === 0) && (
                <div className="flex w-full items-center justify-center py-8 font-mono text-xs text-[#6dbcc6]">
                  Waiting for visitor traffic…
                </div>
              )}
            </div>
          </section>

          {/* Main 2-Column Split: Auth + Docs (Left) | Live Tester + Per-Repo Traffic (Right) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column */}
            <div className="flex flex-col gap-4 lg:col-span-6">
              {/* API Key Setup / Status */}
              <section
                aria-label="API key management"
                className="border border-[#28e5f5]/35 bg-[#031217]/95 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="inline-flex items-center gap-2 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                    <KeyRound className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                    <span>API AUTHENTICATION</span>
                  </h2>
                  {authStatus?.configured ? (
                    <span className="inline-flex items-center gap-1 border border-[#4ade80]/50 bg-[#061c12] px-2 py-0.5 font-mono text-[10px] text-[#86efac]">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      {authStatus.source === 'env'
                        ? `ENV SECRET (${authStatus.keyHint})`
                        : `ACTIVE (${authStatus.keyHint})`}
                    </span>
                  ) : (
                    <span className="border border-[#ff7a3d]/55 bg-[#2a130f]/80 px-2 py-0.5 font-mono text-[10px] text-[#ff9c6e]">
                      SETUP REQUIRED
                    </span>
                  )}
                </div>

                {freshKeyBanner && (
                  <div className="mt-3 flex flex-col gap-2 border border-[#4ade80]/60 bg-[#061c12] p-3">
                    <div className="font-mono text-[11px] text-[#bbf7d0]">
                      Copy this key now — it is only hashed on the server and will not be shown again:
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 overflow-x-auto border border-[#4ade80]/30 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#86efac]">
                        {freshKeyBanner}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText('fresh-key', freshKeyBanner)}
                        className="chamfer-sm inline-flex shrink-0 items-center gap-1 border border-[#4ade80] bg-[#4ade80] px-3 py-1.5 font-mono text-[11px] font-bold text-[#031209] cursor-pointer"
                      >
                        {copiedId === 'fresh-key' ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{copiedId === 'fresh-key' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {authError && (
                  <p role="alert" className="mt-2 font-mono text-[11px] text-[#ff7a77]">
                    {authError}
                  </p>
                )}

                {authStatus?.source === 'none' && (
                  <form onSubmit={handleClaimKey} className="mt-3 flex flex-col gap-2.5">
                    <p className="font-mono text-[11px] leading-relaxed text-[#9ad5de]">
                      Generate a write key to allow <code className="text-[#8df4ff]">POST</code> /{' '}
                      <code className="text-[#8df4ff]">PATCH</code> /{' '}
                      <code className="text-[#8df4ff]">DELETE</code> on{' '}
                      <code className="text-[#8df4ff]">/api/v1/repos</code>. You can also set{' '}
                      <code className="text-[#8df4ff]">ESPDECK_API_KEY</code> in Settings &rarr; Secrets.
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <label htmlFor="custom-api-key" className="sr-only">
                        Optional custom API key
                      </label>
                      <input
                        id="custom-api-key"
                        type="password"
                        value={customKeyInput}
                        onChange={(e) => setCustomKeyInput(e.target.value)}
                        placeholder="Optional custom key (min 16 chars) or leave blank"
                        className="flex-1 border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                      />
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="chamfer-sm inline-flex items-center justify-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#021217] hover:bg-[#8df4ff] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{authBusy ? 'Creating…' : 'Generate API Key'}</span>
                      </button>
                    </div>
                  </form>
                )}

                {authStatus?.source === 'claimed' && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#9ad5de]">
                    <span>Pass key via Authorization: Bearer or X-API-Key header.</span>
                    <button
                      type="button"
                      onClick={handleRotateKey}
                      disabled={authBusy}
                      className="border border-[#28e5f5]/40 bg-[#020a0d] px-2.5 py-1 text-[11px] text-[#8df4ff] hover:border-[#28e5f5] disabled:opacity-50 cursor-pointer"
                    >
                      Rotate Key
                    </button>
                  </div>
                )}

                {authStatus?.source === 'env' && (
                  <p className="mt-2 font-mono text-[11px] text-[#9ad5de]">
                    Write requests verify against the server-side <code className="text-[#8df4ff]">ESPDECK_API_KEY</code> environment variable.
                  </p>
                )}
              </section>

              {/* Endpoint Reference & Copyable cURL */}
              <section
                aria-label="API endpoint documentation"
                className="flex flex-1 flex-col gap-3 border border-[#28e5f5]/35 bg-[#031217]/95 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="inline-flex items-center gap-2 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                    <Terminal className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                    <span>ENDPOINTS &amp; CURL</span>
                  </h2>
                </div>

                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="API endpoint examples">
                  {(Object.keys(snippets) as SnippetId[]).map((id) => {
                    const active = activeSnippet === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveSnippet(id)}
                        className={`border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-[#28e5f5] bg-[#08262e] text-[#8df4ff]'
                            : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#6dbcc6] hover:text-white'
                        }`}
                      >
                        {snippets[id].label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-2 border border-[#28e5f5]/25 bg-[#020a0d] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-xs text-[#e8fcff] truncate">
                      <span
                        className={
                          activeDoc.method === 'GET'
                            ? 'mr-2 text-[#4ade80]'
                            : activeDoc.method === 'DELETE'
                              ? 'mr-2 text-[#ff7a77]'
                              : 'mr-2 text-[#fbbf24]'
                        }
                      >
                        {activeDoc.method}
                      </span>
                      <span>{activeDoc.path}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(`snippet-${activeSnippet}`, activeDoc.cmd)}
                      className="inline-flex shrink-0 items-center gap-1 border border-[#28e5f5]/35 bg-[#05181e] px-2 py-1 font-mono text-[10px] text-[#8df4ff] hover:border-[#28e5f5] cursor-pointer"
                    >
                      {copiedId === `snippet-${activeSnippet}` ? (
                        <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{copiedId === `snippet-${activeSnippet}` ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="font-mono text-[11px] leading-relaxed text-[#7ab3bc]">
                    {activeDoc.note}
                  </p>
                  <pre className="custom-scroll overflow-x-auto border border-[#28e5f5]/15 bg-[#010709] p-3 font-mono text-[11px] leading-relaxed text-[#c8f5fb]">
                    {activeDoc.cmd}
                  </pre>
                </div>
              </section>
            </div>

            {/* Right Column: Live Tester + Per-Repo Traffic */}
            <div className="flex flex-col gap-4 lg:col-span-6">
              {/* Live Repo Push Tester */}
              <section
                aria-label="Live API tester"
                className="border border-[#28e5f5]/35 bg-[#031217]/95 p-4"
              >
                <h2 className="font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                  TEST POST /API/V1/REPOS
                </h2>

                <form onSubmit={handleTestPushRepo} className="mt-3 flex flex-col gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="api-key-input" className="font-mono text-[11px] text-[#8df4ff]">
                      API Key (kept in memory only)
                    </label>
                    <input
                      id="api-key-input"
                      type="password"
                      value={sessionApiKey}
                      onChange={(e) => setSessionApiKey(e.target.value)}
                      placeholder="Paste your ESPDECK_API_KEY or generate one on the left"
                      className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <label htmlFor="api-repo-input" className="font-mono text-[11px] text-[#8df4ff]">
                        GitHub Repo (owner/repo or URL)
                      </label>
                      <input
                        id="api-repo-input"
                        type="text"
                        value={testRepo}
                        onChange={(e) => setTestRepo(e.target.value)}
                        placeholder="Aircoookie/WLED"
                        className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <label htmlFor="api-status-select" className="font-mono text-[11px] text-[#8df4ff]">
                        Status
                      </label>
                      <select
                        id="api-status-select"
                        value={testStatus}
                        onChange={(e) => setTestStatus(e.target.value as 'approved' | 'pending')}
                        className="border border-[#28e5f5]/35 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5] cursor-pointer"
                      >
                        <option value="approved">approved (live)</option>
                        <option value="pending">pending (queue)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="api-name-input" className="font-mono text-[11px] text-[#8df4ff]">
                        Name (optional)
                      </label>
                      <input
                        id="api-name-input"
                        type="text"
                        value={testName}
                        onChange={(e) => setTestName(e.target.value)}
                        placeholder="Auto from GitHub"
                        className="border border-[#28e5f5]/35 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                      />
                    </div>

                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <label htmlFor="api-category-select" className="font-mono text-[11px] text-[#8df4ff]">
                        Category
                      </label>
                      <select
                        id="api-category-select"
                        value={testCategory}
                        onChange={(e) => setTestCategory(e.target.value as RepoCategory)}
                        className="border border-[#28e5f5]/35 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] outline-none focus:border-[#28e5f5] cursor-pointer"
                      >
                        {(Object.keys(REPO_CATEGORY_LABELS) as RepoCategory[]).map((cat) => (
                          <option key={cat} value={cat}>
                            {REPO_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="api-tagline-input" className="font-mono text-[11px] text-[#8df4ff]">
                      Tagline (optional)
                    </label>
                    <input
                      id="api-tagline-input"
                      type="text"
                      value={testTagline}
                      onChange={(e) => setTestTagline(e.target.value)}
                      placeholder="Auto-filled from GitHub description when omitted"
                      className="border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#e8fcff] placeholder-[#55929b] outline-none focus:border-[#28e5f5]"
                    />
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={testBusy}
                      className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#021217] hover:bg-[#8df4ff] disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{testBusy ? 'Sending…' : 'Send POST /api/v1/repos'}</span>
                    </button>
                  </div>
                </form>

                {testResult && (
                  <div className="mt-3 flex flex-col gap-1.5 border border-[#28e5f5]/25 bg-[#02080a] p-2.5">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className={testResult.ok ? 'text-[#4ade80]' : 'text-[#ff7a77]'}>
                        HTTP {testResult.status} {testResult.ok ? 'OK' : 'ERROR'}
                      </span>
                      <span className="text-[#6dbcc6]">JSON Response</span>
                    </div>
                    <pre className="custom-scroll max-h-52 overflow-auto font-mono text-[10px] leading-relaxed text-[#c8f5fb]">
                      {testResult.body}
                    </pre>
                  </div>
                )}
              </section>

              {/* Per-Repo Traffic Table */}
              <section
                aria-label="Per-repository traffic breakdown"
                className="border border-[#28e5f5]/35 bg-[#031217]/95 p-4"
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 className="inline-flex items-center gap-2 font-display text-xs font-semibold tracking-widest text-[#8df4ff]">
                    <Users className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                    <span>TRAFFIC BY REPO</span>
                  </h2>
                  <span className="font-mono text-[10px] text-[#6dbcc6]">{repoTrafficRows.length} tracked</span>
                </div>

                <div className="custom-scroll max-h-[240px] overflow-x-auto overflow-y-auto">
                  <table className="w-full min-w-[360px] text-left font-mono text-[11px]">
                    <thead className="border-b border-[#28e5f5]/25 text-[10px] text-[#6dbcc6]">
                      <tr>
                        <th className="py-1.5 pr-2 font-medium">REPO</th>
                        <th className="py-1.5 px-2 text-right font-medium">VISITS</th>
                        <th className="py-1.5 px-2 text-right font-medium">USERS</th>
                        <th className="py-1.5 px-2 text-right font-medium">INSTALLS</th>
                        <th className="py-1.5 pl-2 text-right font-medium">VOTES</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#28e5f5]/10 text-[#c8f5fb] tabular-nums">
                      {repoTrafficRows.map((row) => (
                        <tr key={row.id} className="hover:bg-[#072129]/60">
                          <td className="py-1.5 pr-2">
                            <div className="font-medium text-[#e8fcff]">{row.name}</div>
                            {row.repo && (
                              <div className="text-[10px] text-[#5c9da6]">{row.repo}</div>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-right text-[#8df4ff]">
                            {formatCompactCount(row.visits)}
                          </td>
                          <td className="py-1.5 px-2 text-right text-[#86efac]">
                            {formatCompactCount(row.uniqueUsers)}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            {formatCompactCount(row.installs)}
                          </td>
                          <td className="py-1.5 pl-2 text-right text-[#ff9c6e]">
                            {formatCompactCount(row.votes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
