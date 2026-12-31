/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {FirmwareBackdrop} from './components/FirmwareBackdrop';
import {RepoDetailView} from './components/RepoDetailView';
import {SquadSelectorView} from './components/SquadSelectorView';
import {TopBar} from './components/TopBar';
import {FIRMWARE_CATALOG, getFirmwareById} from './data/catalog';
import type {
  AppView,
  BinarySegment,
  DetectedBoardInfo,
  EspChipFamily,
  FlashHistoryItem,
  GitHubRepoStats,
  ReleaseAsset,
  ReleaseMetadata,
  RepoCategory,
  RepoDossier,
  RepoHubMetrics,
  RepoSubmission,
  TerminalEntry,
} from './types/firmware';
import {
  getChipHardwareProfile,
  isWebSerialSupported,
  makeTimestamp,
  matchReleaseAsset,
  validateFlashOffset,
} from './utils/flashUtils';
import {
  MAX_FIRMWARE_BYTES,
  readStreamWithSizeLimit,
  verifyFirmwareIntegrity,
} from './utils/integrityUtils';
import type {EspChipTarget} from './utils/espEmuBridge';
import {repoSubmissionToFirmwareProject} from './utils/hubUtils';
import {getRepoDossier} from './utils/repoDocs';
import {applyDocumentMeta, getMetaForView} from './seo/pageMeta';
import type {ConnectedDevice, FlashSegmentInput} from './utils/webSerialFlasher';
import type {AppInitialState} from './utils/initialState';
import {buildRepoPath, parseAppRoute} from './utils/routeUtils';

const loadFlasher = () => import('./utils/webSerialFlasher');

// Heavy/workbench views load on demand so the home + guide pages hydrate with a small bundle.
const FlashWorkbenchView = lazy(() =>
  import('./components/FlashWorkbenchView').then((mod) => ({default: mod.FlashWorkbenchView})),
);
const EmulatorWorkbenchView = lazy(() =>
  import('./components/EmulatorWorkbenchView').then((mod) => ({default: mod.EmulatorWorkbenchView})),
);
const StudioWorkbenchView = lazy(() =>
  import('./components/StudioWorkbenchView').then((mod) => ({default: mod.StudioWorkbenchView})),
);
const SubmitRepoView = lazy(() =>
  import('./components/SubmitRepoView').then((mod) => ({default: mod.SubmitRepoView})),
);
const ApiPortalView = lazy(() =>
  import('./components/ApiPortalView').then((mod) => ({default: mod.ApiPortalView})),
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((mod) => ({default: mod.HistoryView})),
);

function ViewLoadingFallback() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16 font-mono text-xs text-[#8df4ff]">
      Loading workbench…
    </main>
  );
}

const HISTORY_STORAGE_KEY = 'esphub.flashHistory.v1';
const LAST_FW_KEY = 'esphub.lastFirmware.v1';
const UPVOTED_REPOS_KEY = 'esphub.upvotedRepos.v1';
const VOTED_REQUESTS_KEY = 'esphub.votedRequests.v1';
const VISITOR_ID_KEY = 'esphub.visitorId.v1';
const SESSION_TRACKED_KEY = 'esphub.sessionTracked.v1';

function readMigratedStorage(key: string): string | null {
  try {
    const current = localStorage.getItem(key);
    if (current !== null) return current;
    const legacyKey = key.replace(/^esphub\./, 'espdeck.');
    if (legacyKey === key) return null;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy !== null) {
      localStorage.setItem(key, legacy);
      localStorage.removeItem(legacyKey);
    }
    return legacy;
  } catch {
    return null;
  }
}

function getOrCreateVisitorId(): string {
  try {
    const existing = readMigratedStorage(VISITOR_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(VISITOR_ID_KEY, generated);
    return generated;
  } catch {
    return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function loadStringArray(key: string): string[] {
  try {
    const raw = readMigratedStorage(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveStringArray(key: string, items: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function loadHistory(): FlashHistoryItem[] {
  try {
    const raw = readMigratedStorage(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getInitialView(): AppView {
  try {
    if (
      window.location.hash.startsWith('#project=') ||
      window.location.hash.startsWith('#replay=')
    ) {
      return 'studio';
    }
    return parseAppRoute(window.location.pathname, window.location.search).view;
  } catch {
    return 'select';
  }
}

function toEmulatorChip(chip: EspChipFamily): EspChipTarget {
  switch (chip) {
    case 'ESP32':
      return 'esp32';
    case 'ESP32-S2':
      return 'esp32s2';
    case 'ESP32-S3':
      return 'esp32s3';
    case 'ESP32-C3':
      return 'esp32c3';
    case 'ESP32-C5':
      return 'esp32c5';
    case 'ESP32-C6':
      return 'esp32c6';
    case 'ESP32-H2':
      return 'esp32h2';
    case 'ESP32-P4':
      return 'esp32p4';
  }
}

function getInitialFirmwareId(): string {
  try {
    const route = parseAppRoute(window.location.pathname, window.location.search);
    if (route.fwId) return route.fwId;
    return readMigratedStorage(LAST_FW_KEY) || 'space-observatory';
  } catch {
    return 'space-observatory';
  }
}

export default function App({initial}: {initial?: AppInitialState} = {}) {
  const [activeView, setActiveView] = useState<AppView>(initial?.view ?? getInitialView);
  useEffect(() => {
    if (
      window.location.hash.startsWith('#project=') ||
      window.location.hash.startsWith('#replay=')
    ) {
      setActiveView('studio');
    }
  }, []);
  const [selectedFwId, setSelectedFwId] = useState<string>(
    initial?.fwId ?? getInitialFirmwareId,
  );

  // Hub server-backed state (repo stats, GitHub stars/forks & community submissions).
  // Seeded from SSR (window.__ESPHUB_INITIAL__) so hydration matches server markup.
  const [repoStats, setRepoStats] = useState<Record<string, {installs: number; votes: number}>>(
    () => initial?.hubState?.repoStats ?? {},
  );
  const [githubStats, setGithubStats] = useState<Record<string, GitHubRepoStats>>(
    () => initial?.hubState?.githubStats ?? {},
  );
  const [submissions, setSubmissions] = useState<RepoSubmission[]>(
    () => initial?.hubState?.submissions ?? [],
  );
  const [upvotedIds, setUpvotedIds] = useState<string[]>([]);
  const [votedRequestIds, setVotedRequestIds] = useState<string[]>([]);

  // Fetch persistent hub registry state from Express backend
  const refreshHubState = useCallback(async () => {
    try {
      const res = await fetch('/api/hub/state');
      if (!res.ok) return;
      const data = await res.json();
      if (data.repoStats && typeof data.repoStats === 'object') {
        setRepoStats(data.repoStats);
      }
      if (data.githubStats && typeof data.githubStats === 'object') {
        setGithubStats(data.githubStats);
      }
      if (Array.isArray(data.submissions)) {
        setSubmissions(data.submissions);
      }
    } catch {
      // Offline / static fallback keeps built-in catalog usable
    }
  }, []);

  useEffect(() => {
    if (initial?.hubState) return;
    refreshHubState();
  }, [initial?.hubState, refreshHubState]);

  // Track anonymous visit once per browser session for /api/v1/analytics
  useEffect(() => {
    const sendTrack = () => {
      try {
        if (sessionStorage.getItem(SESSION_TRACKED_KEY) === '1') return;
        sessionStorage.setItem(SESSION_TRACKED_KEY, '1');
      } catch {
        // proceed even if sessionStorage is unavailable
      }
      const visitorId = getOrCreateVisitorId();
      fetch('/api/v1/track', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({visitorId, repoId: selectedFwId, kind: 'visit'}),
      }).catch(() => {
        // ignore offline tracking errors
      });
    };
    const w = window as Window & {requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number};
    const schedule = () => {
      if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(sendTrack, {timeout: 4000});
      } else {
        window.setTimeout(sendTrack, 2000);
      }
    };
    if (document.readyState === 'complete') schedule();
    else window.addEventListener('load', schedule, {once: true});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Merge built-in catalog with approved community repos
  const fullCatalog = useMemo(() => {
    const builtInRepos = new Set(
      FIRMWARE_CATALOG.map((fw) => fw.repo?.toLowerCase()).filter(Boolean),
    );
    const approved = submissions
      .filter((s) => s.status === 'approved' && !builtInRepos.has(s.repo.toLowerCase()))
      .map(repoSubmissionToFirmwareProject);
    return [...FIRMWARE_CATALOG, ...approved];
  }, [submissions]);

  const findFirmware = useCallback(
    (id: string) => fullCatalog.find((item) => item.id === id) ?? getFirmwareById(id),
    [fullCatalog],
  );

  // Live metrics: stars/forks come from the daily GitHub Action sync in
  // hub-store.json, installs/votes come from real server counters (no hardcoded numbers).
  const metricsOverrides = useMemo<Record<string, Partial<RepoHubMetrics>>>(() => {
    const out: Record<string, Partial<RepoHubMetrics>> = {};
    for (const fw of fullCatalog) {
      const serverDelta = repoStats[fw.id];
      const gh = fw.repo ? githubStats[fw.repo.toLowerCase()] : undefined;
      out[fw.id] = {
        stars: gh?.stars ?? fw.baselineStars ?? 0,
        forks: gh?.forks ?? 0,
        installs: (fw.baselineInstalls ?? 0) + (serverDelta?.installs ?? 0),
        votes: (fw.baselineVotes ?? 0) + (serverDelta?.votes ?? 0),
        updatedAt: gh?.updatedAt ?? fw.lastUpdated,
      };
    }
    return out;
  }, [fullCatalog, repoStats, githubStats]);

  const firmware = useMemo(() => findFirmware(selectedFwId), [findFirmware, selectedFwId]);

  const [selectedBoardId, setSelectedBoardId] = useState<string>(firmware.boards[0].id);
  const selectedBoard = useMemo(
    () => firmware.boards.find((b) => b.id === selectedBoardId) ?? firmware.boards[0],
    [firmware, selectedBoardId],
  );

  // GitHub release metadata cache per firmware
  const [releaseMap, setReleaseMap] = useState<Record<string, ReleaseMetadata>>({});
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<ReleaseAsset | null>(null);

  // Custom / local .bin segments
  const [customSegments, setCustomSegments] = useState<BinarySegment[]>([]);

  // Flash options
  const [baudrate, setBaudrate] = useState<number>(firmware.defaultBaud);
  const [eraseAll, setEraseAll] = useState<boolean>(false);

  // Web Serial device & console state
  const deviceRef = useRef<ConnectedDevice | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [connectedChip, setConnectedChip] = useState<string | null>(null);
  const [detectedBoard, setDetectedBoard] = useState<DetectedBoardInfo | null>(null);
  const [detectStatus, setDetectStatus] = useState<string | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('Idle · waiting for device');
  const [logs, setLogs] = useState<TerminalEntry[]>([]);
  const [history, setHistory] = useState<FlashHistoryItem[]>([]);

  // Restore browser-only preferences after hydration (kept out of SSR render).
  useEffect(() => {
    const storedUpvoted = loadStringArray(UPVOTED_REPOS_KEY);
    if (storedUpvoted.length > 0) setUpvotedIds(storedUpvoted);
    const storedVotedRequests = loadStringArray(VOTED_REQUESTS_KEY);
    if (storedVotedRequests.length > 0) setVotedRequestIds(storedVotedRequests);
    const storedHistory = loadHistory();
    if (storedHistory.length > 0) setHistory(storedHistory);
    if (initial?.restoreLastFw === false) return;
    try {
      const route = parseAppRoute(window.location.pathname, window.location.search);
      if (route.fwId) return;
    } catch {
      return;
    }
    const stored = readMigratedStorage(LAST_FW_KEY);
    if (!stored) return;
    const target = fullCatalog.find((item) => item.id === stored);
    if (target && target.id !== selectedFwId) {
      setSelectedFwId(target.id);
      setSelectedBoardId(target.boards[0]?.id ?? '');
      setBaudrate(target.defaultBaud);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const appendLog = useCallback((level: TerminalEntry['level'], text: string) => {
    setLogs((prev) => [
      ...prev.slice(-240),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        time: makeTimestamp(),
        level,
        text,
      },
    ]);
  }, []);

  const recordHistory = useCallback((entry: FlashHistoryItem) => {
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, 40);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const incrementRepoInstall = useCallback((fwId: string) => {
    setRepoStats((prev) => {
      const cur = prev[fwId] ?? {installs: 0, votes: 0};
      return {...prev, [fwId]: {installs: cur.installs + 1, votes: cur.votes}};
    });
    fetch(`/api/hub/repos/${encodeURIComponent(fwId)}/install`, {method: 'POST'}).catch(() => {
      // ignore offline sync error
    });
  }, []);

  const handleToggleRepoVote = useCallback(
    (fwId: string) => {
      const already = upvotedIds.includes(fwId);
      const delta = already ? -1 : 1;
      const nextIds = already ? upvotedIds.filter((x) => x !== fwId) : [...upvotedIds, fwId];
      setUpvotedIds(nextIds);
      saveStringArray(UPVOTED_REPOS_KEY, nextIds);
      setRepoStats((prev) => {
        const cur = prev[fwId] ?? {installs: 0, votes: 0};
        return {...prev, [fwId]: {installs: cur.installs, votes: Math.max(0, cur.votes + delta)}};
      });
      fetch(`/api/hub/repos/${encodeURIComponent(fwId)}/vote`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({delta}),
      }).catch(() => {
        // ignore offline sync error
      });
    },
    [upvotedIds],
  );

  const handleSubmitRequest = useCallback(
    async (payload: {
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
    }) => {
      const {apiKey, ...body} = payload;
      try {
        const res = await fetch('/api/hub/requests', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey && apiKey.trim() ? {Authorization: `Bearer ${apiKey.trim()}`} : {}),
          },
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok) {
          return {ok: false, error: json.error || `Request failed (${res.status})`};
        }
        const created = json as RepoSubmission;
        setSubmissions((prev) => [created, ...prev]);
        return {ok: true};
      } catch {
        return {ok: false, error: 'Unable to reach server to save your project.'};
      }
    },
    [],
  );

  const handleUpdateRepoGuide = useCallback(
    async (idOrSlug: string, dossier: Partial<RepoDossier>, ownerToken?: string) => {
      try {
        const headers: Record<string, string> = {'Content-Type': 'application/json'};
        const trimmedToken = ownerToken?.trim();
        if (trimmedToken) {
          headers.Authorization = `Bearer ${trimmedToken}`;
        }
        const res = await fetch(`/api/hub/requests/${encodeURIComponent(idOrSlug)}/guide`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({dossier}),
        });
        const json = await res.json();
        if (!res.ok) {
          return {ok: false, error: json.error || `Update failed (${res.status})`};
        }
        const updated = json as RepoSubmission;
        setSubmissions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        return {ok: true};
      } catch {
        return {ok: false, error: 'Unable to reach server to update guide.'};
      }
    },
    [],
  );

  const handleVoteRequest = useCallback(
    (id: string) => {
      const already = votedRequestIds.includes(id);
      const delta = already ? -1 : 1;
      const nextIds = already ? votedRequestIds.filter((x) => x !== id) : [...votedRequestIds, id];
      setVotedRequestIds(nextIds);
      saveStringArray(VOTED_REQUESTS_KEY, nextIds);
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === id ? {...item, votes: Math.max(0, item.votes + delta)} : item,
        ),
      );
      fetch(`/api/hub/requests/${encodeURIComponent(id)}/vote`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({delta}),
      }).catch(() => {
        // ignore offline sync error
      });
    },
    [votedRequestIds],
  );

  const handleApproveRequest = useCallback(
    async (id: string, apiKey?: string): Promise<{ok: boolean; error?: string}> => {
      const key = (apiKey ?? '').trim();
      if (!key) {
        return {ok: false, error: 'Owner API key is required to approve submissions.'};
      }
      try {
        const res = await fetch(`/api/hub/requests/${encodeURIComponent(id)}/approve`, {
          method: 'POST',
          headers: {Authorization: `Bearer ${key}`},
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          return {
            ok: false,
            error:
              (json as {error?: string} | null)?.error ||
              `Approve failed (${res.status}). Check the owner API key.`,
          };
        }
        const updated = json as RepoSubmission;
        setSubmissions((prev) => prev.map((item) => (item.id === id ? updated : item)));
        return {ok: true};
      } catch {
        return {ok: false, error: 'Unable to reach server to approve.'};
      }
    },
    [],
  );

  // Sync CSS theme variables with the active firmware
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--fw-accent', firmware.theme.accent);
    root.style.setProperty('--fw-accent-soft', firmware.theme.accentSoft);
    root.style.setProperty('--fw-accent-glow', firmware.theme.accentGlow);
    root.style.setProperty('--fw-bg', firmware.theme.bgBase);
    try {
      localStorage.setItem(LAST_FW_KEY, firmware.id);
    } catch {
      // ignore
    }
  }, [firmware]);

  const handleSelectFirmware = useCallback(
    (id: string, boardId?: string) => {
      const nextFw = findFirmware(id);
      setSelectedFwId(nextFw.id);
      const nextBoard =
        (boardId && nextFw.boards.find((b) => b.id === boardId)) || nextFw.boards[0];
      setSelectedBoardId(nextBoard.id);
      setBaudrate(nextFw.defaultBaud);
      setSelectedAsset(null);
      setReleaseError(null);
      fetch('/api/v1/track', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          visitorId: getOrCreateVisitorId(),
          repoId: nextFw.id,
          kind: 'repo_view',
        }),
      }).catch(() => {
        // ignore offline tracking errors
      });
    },
    [findFirmware],
  );

  const handleInstallFromHub = useCallback(
    (id: string, boardId?: string) => {
      handleSelectFirmware(id, boardId);
      setActiveView('workbench');
    },
    [handleSelectFirmware],
  );

  const handleOpenRepoPage = useCallback(
    (id: string) => {
      handleSelectFirmware(id);
      setActiveView('repo');
      if (typeof window !== 'undefined') {
        window.scrollTo({top: 0, behavior: 'auto'});
      }
    },
    [handleSelectFirmware],
  );

  // Sync URL so each repo guide has a clean /repo/<id> URL (legacy query URLs still parse)
  useEffect(() => {
    try {
      if (activeView === 'repo') {
        const targetPath = buildRepoPath(selectedFwId);
        if (window.location.pathname !== targetPath || window.location.search) {
          window.history.replaceState(null, '', targetPath);
        }
        return;
      }
      const url = new URL(window.location.href);
      url.pathname = '/';
      if (activeView === 'select') {
        url.searchParams.delete('view');
        url.searchParams.delete('fw');
      } else {
        url.searchParams.set('view', activeView);
        if (activeView === 'workbench' || activeView === 'emulator') {
          url.searchParams.set('fw', selectedFwId);
        } else {
          url.searchParams.delete('fw');
        }
      }
      const next = url.pathname + url.search + url.hash;
      if (next !== window.location.pathname + window.location.search + window.location.hash) {
        window.history.replaceState(null, '', next);
      }
    } catch {
      // ignore history errors
    }
  }, [activeView, selectedFwId]);

  useEffect(() => {
    const onPopState = () => {
      try {
        const route = parseAppRoute(window.location.pathname, window.location.search);
        setActiveView(route.view);
        if (route.fwId) {
          const target = fullCatalog.find((item) => item.id === route.fwId);
          if (target) {
            setSelectedFwId(target.id);
            setSelectedBoardId(target.boards[0]?.id ?? '');
            setBaudrate(target.defaultBaud);
          }
        }
      } catch {
        // ignore URL parse issues
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [fullCatalog]);

  // Fetch GitHub release metadata when visiting workbench for a repo-backed firmware
  const fetchRelease = useCallback(
    async (fwId: string, force = false) => {
      const target = findFirmware(fwId);
      if (!target.repo) return;
      if (!force && releaseMap[fwId]) {
        const matched = matchReleaseAsset(releaseMap[fwId].assets, target.boards[0]);
        setSelectedAsset(matched);
        return;
      }

      setReleaseLoading(true);
      setReleaseError(null);
      try {
        const res = await fetch(`/api/firmware/${encodeURIComponent(fwId)}/latest`);
        const json = await res.json();
        if (!res.ok) {
          setReleaseError(json.error || `HTTP ${res.status}`);
          setSelectedAsset(null);
          return;
        }
        const meta = json as ReleaseMetadata;
        setReleaseMap((prev) => ({...prev, [fwId]: meta}));
        const matched = matchReleaseAsset(meta.assets, selectedBoard);
        setSelectedAsset(matched);
      } catch (err) {
        setReleaseError(err instanceof Error ? err.message : 'Network error');
        setSelectedAsset(null);
      } finally {
        setReleaseLoading(false);
      }
    },
    [findFirmware, releaseMap, selectedBoard],
  );

  useEffect(() => {
    if ((activeView === 'workbench' || activeView === 'emulator') && firmware.repo) {
      fetchRelease(firmware.id);
    }
  }, [activeView, firmware.id, firmware.repo, fetchRelease]);

  // Re-match asset when target board changes
  useEffect(() => {
    const rel = releaseMap[firmware.id];
    if (rel && rel.assets.length > 0) {
      setSelectedAsset(matchReleaseAsset(rel.assets, selectedBoard));
    }
  }, [selectedBoard, firmware.id, releaseMap]);

  // Monitor USB Web Serial hotplug events
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serial' in navigator) || !navigator.serial) {
      return;
    }

    const serial = navigator.serial;
    const onConnect = () => {
      setDetectStatus('USB serial device plugged in — click Detect Board to probe chip.');
    };
    const onDisconnect = () => {
      if (deviceRef.current) {
        deviceRef.current = null;
        setConnectedChip(null);
        setDetectedBoard(null);
        setStatusLabel('USB device disconnected');
        appendLog('warn', 'USB serial device was disconnected.');
      }
    };

    serial.addEventListener('connect', onConnect);
    serial.addEventListener('disconnect', onDisconnect);
    return () => {
      serial.removeEventListener('connect', onConnect);
      serial.removeEventListener('disconnect', onDisconnect);
    };
  }, [appendLog]);

  const toDetectedBoardInfo = useCallback(
    (dev: ConnectedDevice): DetectedBoardInfo => {
      const profile = getChipHardwareProfile(dev.chipName);
      return {
        chipName: dev.chipName,
        chipFamily: dev.chipFamily,
        macAddress: dev.macAddress,
        bridgeLabel: dev.bridgeLabel,
        vendorId: dev.vendorId,
        productId: dev.productId,
        recommendedFormFactor: dev.recommendedFormFactor,
        wifiSpec: profile.wifiSpec,
        bluetoothSpec: profile.bluetoothSpec,
        storageSpec: `${profile.typicalFlash} · ${profile.typicalPsram}`,
        builder: profile.builder,
        cpuSpec: profile.cpuSpec,
        programmingMethod: profile.defaultMethod,
        isSimulated: false,
      };
    },
    [],
  );

  const handleDetectBoard = useCallback(async () => {
    if (isDetecting) return;
    if (!isWebSerialSupported()) {
      const msg = 'Web Serial requires desktop Chrome or Edge over HTTPS to probe real USB boards.';
      setDetectStatus(msg);
      appendLog('warn', msg);
      return;
    }

    setIsDetecting(true);
    setDetectStatus('Waiting for USB serial port selection...');
    try {
      const flasher = await loadFlasher();
      if (deviceRef.current) {
        await flasher.disconnectEsp32(deviceRef.current, appendLog);
        deviceRef.current = null;
      }
      const dev = await flasher.connectEsp32(baudrate, appendLog);
      deviceRef.current = dev;
      const info = toDetectedBoardInfo(dev);
      setConnectedChip(dev.chipFamily);
      setDetectedBoard(info);
      setStatusLabel(`Detected · ${dev.chipName}`);
      setDetectStatus(null);

      const normalizedChip = dev.chipFamily.toLowerCase();
      const matchedBoard = firmware.boards.find(
        (b) => b.chip.toLowerCase() === normalizedChip || b.formFactor === dev.recommendedFormFactor,
      );
      if (matchedBoard) {
        setSelectedBoardId(matchedBoard.id);
        appendLog('info', `Auto-matched target profile: ${matchedBoard.label}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Board detection cancelled.';
      setDetectStatus(msg);
      appendLog('warn', msg);
    } finally {
      setIsDetecting(false);
    }
  }, [appendLog, baudrate, firmware.boards, isDetecting, toDetectedBoardInfo]);

  const handleSimulateDetect = useCallback(async () => {
    if (isDetecting) return;
    setIsDetecting(true);
    setDetectStatus(null);
    appendLog('info', `Scanning USB serial bus for ${selectedBoard.label}...`);
    await new Promise((resolve) => window.setTimeout(resolve, 1800));
    const isFtdi = selectedBoard.programmingMethod === 'ftdi-cam-jumper';
    const fakeMac = isFtdi ? 'A4:CF:12:8B:4E:10' : '3C:84:27:F1:09:AC';
    const simInfo: DetectedBoardInfo = {
      chipName:
        selectedBoard.chip === 'ESP32' && isFtdi
          ? 'ESP32-CAM v1 (D0WD)'
          : `${selectedBoard.chip} (Rev v0.2)`,
      chipFamily: selectedBoard.chip,
      macAddress: fakeMac,
      bridgeLabel:
        selectedBoard.usbMode === 'FTDI USB-to-Serial'
          ? 'FTDI FT232RL USB-to-Serial'
          : selectedBoard.usbMode,
      vendorId: isFtdi ? 0x0403 : 0x303a,
      productId: isFtdi ? 0x6001 : 0x1001,
      recommendedFormFactor: selectedBoard.formFactor,
      wifiSpec: selectedBoard.wifiSpec,
      bluetoothSpec: selectedBoard.bluetoothSpec,
      storageSpec: `${selectedBoard.flashSize} Flash · ${selectedBoard.psramSize}`,
      builder: selectedBoard.builder,
      cpuSpec: selectedBoard.cpuSpec,
      programmingMethod: selectedBoard.programmingMethod,
      isSimulated: true,
    };
    setDetectedBoard(simInfo);
    setStatusLabel(`Simulated · ${simInfo.chipName}`);
    appendLog('ok', `[SIM] Locked ${simInfo.chipName} · ${simInfo.builder} · MAC ${fakeMac}`);
    setIsDetecting(false);
  }, [appendLog, isDetecting, selectedBoard]);

  const handleResetDetection = useCallback(() => {
    setDetectedBoard(null);
    setDetectStatus(null);
  }, []);

  const handleConnectClick = useCallback(async () => {
    if (deviceRef.current) {
      const flasher = await loadFlasher();
      await flasher.disconnectEsp32(deviceRef.current, appendLog);
      deviceRef.current = null;
      setConnectedChip(null);
      setDetectedBoard(null);
      setDetectStatus(null);
      setStatusLabel('Disconnected');
      return;
    }

    setActiveView('workbench');
    await handleDetectBoard();
  }, [appendLog, handleDetectBoard]);

  const handleAddCustomSegment = useCallback(
    async (file: File) => {
      try {
        const buffer = await file.arrayBuffer();
        const data = new Uint8Array(buffer);
        const suggestedOffset =
          customSegments.length === 0 ? selectedBoard.defaultOffset : '0x10000';
        setCustomSegments((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            offsetHex: suggestedOffset,
            fileName: file.name,
            data,
            size: data.byteLength,
          },
        ]);
        appendLog(
          'info',
          `Loaded local binary: ${file.name} (${data.byteLength.toLocaleString()} bytes)`,
        );
      } catch {
        appendLog('err', `Could not read ${file.name}`);
      }
    },
    [appendLog, customSegments.length, selectedBoard.defaultOffset],
  );

  const handleUpdateSegmentOffset = useCallback((id: string, offsetHex: string) => {
    setCustomSegments((prev) => prev.map((s) => (s.id === id ? {...s, offsetHex} : s)));
  }, []);

  const handleRemoveSegment = useCallback((id: string) => {
    setCustomSegments((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleFlashHardware = useCallback(async () => {
    if (isFlashing) return;
    setIsFlashing(true);
    setProgress(0);
    const startedAt = performance.now();

    try {
      const flasher = await loadFlasher();
      let dev = deviceRef.current;
      if (!dev) {
        setStatusLabel('Selecting USB Serial port...');
        dev = await flasher.connectEsp32(baudrate, appendLog);
        deviceRef.current = dev;
        setConnectedChip(dev.chipFamily);
        setDetectedBoard(toDetectedBoardInfo(dev));
        setDetectStatus(null);
      }

      const segmentsToFlash: FlashSegmentInput[] = [];

      if (customSegments.length > 0) {
        for (const seg of customSegments) {
          const check = validateFlashOffset(seg.offsetHex);
          if (!check.ok) {
            throw new Error(
              `Invalid offset "${seg.offsetHex}" for ${seg.fileName}: ${check.message}`,
            );
          }
          if (!seg.data) continue;
          segmentsToFlash.push({
            fileName: seg.fileName,
            address: check.address,
            data: seg.data,
          });
        }
      } else if (selectedAsset) {
        setStatusLabel(`Downloading ${selectedAsset.name}...`);
        appendLog('info', `Fetching ${selectedAsset.name} via ESPHub release proxy...`);
        const expectedSha256 = selectedAsset.sha256 ?? null;
        const query = new URLSearchParams({url: selectedAsset.downloadUrl});
        if (expectedSha256) query.set('expectedSha256', expectedSha256);

        const res = await fetch(`/api/firmware/download?${query.toString()}`);
        if (!res.ok) {
          let detail = `Download failed (${res.status}).`;
          try {
            const errJson = (await res.json()) as {error?: string};
            if (errJson?.error) detail = errJson.error;
          } catch {
            // ignore JSON parse error on non-JSON failure body
          }
          throw new Error(`${detail} Flashing blocked.`);
        }

        const contentLenHeader = res.headers.get('content-length');
        const expectedLen =
          contentLenHeader && Number.isFinite(Number(contentLenHeader))
            ? Number(contentLenHeader)
            : null;
        const streamed = await readStreamWithSizeLimit(res.body, MAX_FIRMWARE_BYTES, expectedLen);
        if (!streamed.ok) {
          throw new Error(`${streamed.error} Flashing blocked.`);
        }

        setStatusLabel('Verifying firmware SHA-256 integrity...');
        const integrity = await verifyFirmwareIntegrity({
          bytes: streamed.bytes,
          expectedSha256,
          maxBytes: MAX_FIRMWARE_BYTES,
          allowUnverified: true,
        });
        if (!integrity.ok) {
          throw new Error(integrity.message);
        }
        if (integrity.verified) {
          appendLog('ok', integrity.message);
        } else {
          appendLog('warn', integrity.message);
        }

        const check = validateFlashOffset(selectedBoard.defaultOffset);
        segmentsToFlash.push({
          fileName: selectedAsset.name,
          address: check.ok ? check.address : 0,
          data: streamed.bytes,
        });
        appendLog('ok', `Downloaded ${streamed.bytes.byteLength.toLocaleString()} bytes.`);
      } else {
        throw new Error('Select a GitHub release .bin or upload a local .bin file first.');
      }

      await flasher.flashEsp32Segments(
        dev,
        segmentsToFlash,
        eraseAll,
        (pct, label) => {
          setProgress(pct);
          setStatusLabel(label);
        },
        appendLog,
      );

      const durationSec = (performance.now() - startedAt) / 1000;
      setStatusLabel('Flash complete · board reset');
      incrementRepoInstall(firmware.id);
      recordHistory({
        id: `${Date.now()}`,
        timestamp: makeTimestamp(),
        firmwareId: firmware.id,
        firmwareName: firmware.name,
        boardLabel: selectedBoard.label,
        chip: dev.chipFamily,
        binaryName: segmentsToFlash[0].fileName,
        offsetHex: `0x${segmentsToFlash[0].address.toString(16)}`,
        baudrate,
        mode: 'hardware',
        durationSec,
        status: 'success',
        accent: firmware.theme.accent,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Flashing failed';
      appendLog('err', msg);
      setStatusLabel('Flash stopped');
      recordHistory({
        id: `${Date.now()}`,
        timestamp: makeTimestamp(),
        firmwareId: firmware.id,
        firmwareName: firmware.name,
        boardLabel: selectedBoard.label,
        chip: connectedChip ?? selectedBoard.chip,
        binaryName:
          selectedAsset?.name ?? customSegments[0]?.fileName ?? firmware.sampleBinaryName,
        offsetHex: selectedBoard.defaultOffset,
        baudrate,
        mode: 'hardware',
        durationSec: (performance.now() - startedAt) / 1000,
        status: 'error',
        accent: firmware.theme.accent,
      });
    } finally {
      setIsFlashing(false);
    }
  }, [
    appendLog,
    baudrate,
    connectedChip,
    customSegments,
    eraseAll,
    firmware,
    incrementRepoInstall,
    isFlashing,
    recordHistory,
    selectedAsset,
    selectedBoard,
    toDetectedBoardInfo,
  ]);

  const handleRunDryRun = useCallback(async () => {
    if (isFlashing) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setIsFlashing(true);
    setProgress(0);
    const startedAt = performance.now();

    const binaryName =
      customSegments[0]?.fileName ?? selectedAsset?.name ?? firmware.sampleBinaryName;
    const offsetHex = customSegments[0]?.offsetHex ?? selectedBoard.defaultOffset;

    try {
      const flasher = await loadFlasher();
      await flasher.runSimulatedFlash(
        firmware,
        selectedBoard,
        binaryName,
        offsetHex,
        baudrate,
        eraseAll,
        (pct, label) => {
          setProgress(pct);
          setStatusLabel(label);
        },
        appendLog,
        controller.signal,
      );
      setStatusLabel('Dry-run complete · ready for USB');
      incrementRepoInstall(firmware.id);
      recordHistory({
        id: `${Date.now()}`,
        timestamp: makeTimestamp(),
        firmwareId: firmware.id,
        firmwareName: firmware.name,
        boardLabel: selectedBoard.label,
        chip: selectedBoard.chip,
        binaryName,
        offsetHex,
        baudrate,
        mode: 'dry-run',
        durationSec: (performance.now() - startedAt) / 1000,
        status: 'success',
        accent: firmware.theme.accent,
      });
    } catch {
      appendLog('warn', 'Dry-run aborted.');
      setStatusLabel('Aborted');
    } finally {
      abortRef.current = null;
      setIsFlashing(false);
    }
  }, [
    appendLog,
    baudrate,
    customSegments,
    eraseAll,
    firmware,
    incrementRepoInstall,
    isFlashing,
    recordHistory,
    selectedAsset,
    selectedBoard,
  ]);

  const handleAbortFlash = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleEraseChip = useCallback(async () => {
    if (!deviceRef.current || isFlashing) return;
    setIsFlashing(true);
    setStatusLabel('Erasing SPI flash...');
    try {
      const flasher = await loadFlasher();
      await flasher.eraseEsp32Flash(deviceRef.current, appendLog);
      setStatusLabel('Chip erased');
    } catch (err) {
      appendLog('err', err instanceof Error ? err.message : 'Erase failed');
      setStatusLabel('Erase failed');
    } finally {
      setIsFlashing(false);
    }
  }, [appendLog, isFlashing]);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const activeRelease = releaseMap[firmware.id] ?? null;

  // Keep <title>, canonical, OG/Twitter tags and JSON-LD fresh during client-side navigation.
  useEffect(() => {
    const meta = getMetaForView(
      activeView,
      firmware,
      getRepoDossier(firmware),
      activeRelease?.tagName ?? null,
    );
    applyDocumentMeta(meta);
  }, [activeView, firmware, activeRelease?.tagName]);

  const pendingRequestCount = useMemo(
    () => submissions.filter((s) => s.status === 'pending').length,
    [submissions],
  );

  return (
    <div className="relative isolate flex h-dvh flex-col overflow-hidden text-[#eef2f7]">
      <FirmwareBackdrop
        scene={firmware.scene}
        theme={firmware.theme}
        imageUrl={firmware.imageUrl}
        subtle={activeView !== 'select'}
      />

      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        connectedChip={connectedChip}
        historyCount={history.length}
        isBusy={isFlashing}
        onConnectClick={handleConnectClick}
        theme={firmware.theme}
      />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
        <Suspense fallback={<ViewLoadingFallback />}>
        {activeView === 'select' && (
          <SquadSelectorView
            catalog={fullCatalog}
            selected={firmware}
            metricsOverrides={metricsOverrides}
            upvotedIds={upvotedIds}
            pendingRequestCount={pendingRequestCount}
            connectedChip={connectedChip}
            onSelect={(id) => handleSelectFirmware(id)}
            onOpenRepoPage={handleOpenRepoPage}
            onOpenWorkbench={(boardId) => handleInstallFromHub(firmware.id, boardId)}
            onToggleVote={handleToggleRepoVote}
            onOpenSubmit={() => setActiveView('submit')}
            latestTag={activeRelease?.tagName ?? null}
          />
        )}

        {activeView === 'repo' && (
          <RepoDetailView
            firmware={firmware}
            catalog={fullCatalog}
            metricsOverrides={metricsOverrides}
            isUpvoted={upvotedIds.includes(firmware.id)}
            latestTag={activeRelease?.tagName ?? null}
            onToggleVote={handleToggleRepoVote}
            onSelectRepoPage={handleOpenRepoPage}
            onFlashFirmware={handleInstallFromHub}
            onUpdateGuide={handleUpdateRepoGuide}
            onBackToNetwork={() => setActiveView('select')}
          />
        )}

        {activeView === 'studio' && (
          <StudioWorkbenchView
            onOpenFlashWorkbench={() => setActiveView('workbench')}
          />
        )}

        {activeView === 'workbench' && (
          <FlashWorkbenchView
            catalog={fullCatalog}
            firmware={firmware}
            onSelectFirmware={(id) => handleSelectFirmware(id)}
            selectedBoard={selectedBoard}
            onSelectBoard={setSelectedBoardId}
            release={activeRelease}
            releaseLoading={releaseLoading}
            releaseError={releaseError}
            onRefreshRelease={() => fetchRelease(firmware.id, true)}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            customSegments={customSegments}
            onAddCustomSegment={handleAddCustomSegment}
            onUpdateSegmentOffset={handleUpdateSegmentOffset}
            onRemoveSegment={handleRemoveSegment}
            baudrate={baudrate}
            onChangeBaudrate={setBaudrate}
            eraseAll={eraseAll}
            onToggleEraseAll={setEraseAll}
            connectedChip={connectedChip}
            detectedBoard={detectedBoard}
            isDetecting={isDetecting}
            detectStatus={detectStatus}
            onDetectBoard={handleDetectBoard}
            onSimulateDetect={handleSimulateDetect}
            onResetDetection={handleResetDetection}
            isFlashing={isFlashing}
            progress={progress}
            statusLabel={statusLabel}
            logs={logs}
            onClearLogs={() => setLogs([])}
            onFlashHardware={handleFlashHardware}
            onRunDryRun={handleRunDryRun}
            onAbortFlash={handleAbortFlash}
            onEraseChip={handleEraseChip}
            onBackToSelect={() => setActiveView('select')}
            onOpenRepoPage={() => handleOpenRepoPage(firmware.id)}
            onEmulate={() => setActiveView('emulator')}
          />
        )}

        {activeView === 'emulator' && (
          <EmulatorWorkbenchView
            initialFirmwareUrl={selectedAsset?.downloadUrl}
            initialFirmwareName={firmware.name}
            initialChip={toEmulatorChip(selectedBoard.chip)}
          />
        )}

        {activeView === 'submit' && (
          <SubmitRepoView
            submissions={submissions}
            votedRequestIds={votedRequestIds}
            onSubmitRequest={handleSubmitRequest}
            onVoteRequest={handleVoteRequest}
            onApproveRequest={handleApproveRequest}
            onInstallApproved={(id) => handleInstallFromHub(id)}
            onOpenGuide={handleOpenRepoPage}
            onBackToNetwork={() => setActiveView('select')}
          />
        )}

        {activeView === 'api' && (
          <ApiPortalView
            catalog={fullCatalog}
            onReposMutated={refreshHubState}
            onBackToNetwork={() => setActiveView('select')}
          />
        )}

        {activeView === 'history' && (
          <HistoryView
            items={history}
            onClear={handleClearHistory}
            onSelectFirmware={(id) => {
              handleSelectFirmware(id);
              setActiveView('workbench');
            }}
            theme={firmware.theme}
          />
        )}
        </Suspense>
      </div>
    </div>
  );
}
