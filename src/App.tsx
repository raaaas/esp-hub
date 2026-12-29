/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ApiPortalView} from './components/ApiPortalView';
import {EmulatorWorkbenchView} from './components/EmulatorWorkbenchView';
import {FirmwareBackdrop} from './components/FirmwareBackdrop';
import {FlashWorkbenchView} from './components/FlashWorkbenchView';
import {HistoryView} from './components/HistoryView';
import {RepoDetailView} from './components/RepoDetailView';
import {SquadSelectorView} from './components/SquadSelectorView';
import {SubmitRepoView} from './components/SubmitRepoView';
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
import type {EspChipTarget} from './utils/espEmuBridge';
import {repoSubmissionToFirmwareProject} from './utils/hubUtils';
import {
  connectEsp32,
  disconnectEsp32,
  eraseEsp32Flash,
  flashEsp32Segments,
  runSimulatedFlash,
  type ConnectedDevice,
  type FlashSegmentInput,
} from './utils/webSerialFlasher';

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
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    if (view === 'workbench' || params.get('autostart') === '1') return 'workbench';
    if (view === 'emulator') return 'emulator';
    if (view === 'repo') return 'repo';
    if (view === 'submit') return 'submit';
    if (view === 'api') return 'api';
    if (view === 'history') return 'history';
  } catch {
    // ignore URL parse issues
  }
  return 'select';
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
    const params = new URLSearchParams(window.location.search);
    const fw = params.get('fw');
    if (fw) return fw;
    return readMigratedStorage(LAST_FW_KEY) || 'space-observatory';
  } catch {
    return 'space-observatory';
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>(getInitialView);
  const [selectedFwId, setSelectedFwId] = useState<string>(getInitialFirmwareId);

  // Hub server-backed state (repo stats, GitHub stars/forks & community submissions)
  const [repoStats, setRepoStats] = useState<Record<string, {installs: number; votes: number}>>({});
  const [githubStats, setGithubStats] = useState<Record<string, GitHubRepoStats>>({});
  const [submissions, setSubmissions] = useState<RepoSubmission[]>([]);
  const [upvotedIds, setUpvotedIds] = useState<string[]>(() => loadStringArray(UPVOTED_REPOS_KEY));
  const [votedRequestIds, setVotedRequestIds] = useState<string[]>(() =>
    loadStringArray(VOTED_REQUESTS_KEY),
  );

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
    refreshHubState();
  }, [refreshHubState]);

  // Track anonymous visit once per browser session for /api/v1/analytics
  useEffect(() => {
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
  const [history, setHistory] = useState<FlashHistoryItem[]>(loadHistory);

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
    async (idOrSlug: string, dossier: Partial<RepoDossier>) => {
      try {
        const res = await fetch(`/api/hub/requests/${encodeURIComponent(idOrSlug)}/guide`, {
          method: 'PATCH',
          headers: {'Content-Type': 'application/json'},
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

  // Sync URL query string so each repo guide page is directly linkable & survives reload
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (activeView === 'repo') {
        url.searchParams.set('view', 'repo');
        url.searchParams.set('fw', selectedFwId);
      } else if (activeView === 'select') {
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
      if (url.toString() !== window.location.href) {
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore history errors
    }
  }, [activeView, selectedFwId]);

  useEffect(() => {
    const onPopState = () => {
      setActiveView(getInitialView());
      setSelectedFwId(getInitialFirmwareId());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
      if (deviceRef.current) {
        await disconnectEsp32(deviceRef.current, appendLog);
        deviceRef.current = null;
      }
      const dev = await connectEsp32(baudrate, appendLog);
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
      await disconnectEsp32(deviceRef.current, appendLog);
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
      let dev = deviceRef.current;
      if (!dev) {
        setStatusLabel('Selecting USB Serial port...');
        dev = await connectEsp32(baudrate, appendLog);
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
        const res = await fetch(
          `/api/firmware/download?url=${encodeURIComponent(selectedAsset.downloadUrl)}`,
        );
        if (!res.ok) {
          throw new Error(`Download failed (${res.status}). Upload a local .bin file instead.`);
        }
        const buf = await res.arrayBuffer();
        const check = validateFlashOffset(selectedBoard.defaultOffset);
        segmentsToFlash.push({
          fileName: selectedAsset.name,
          address: check.ok ? check.address : 0,
          data: new Uint8Array(buf),
        });
        appendLog('ok', `Downloaded ${buf.byteLength.toLocaleString()} bytes.`);
      } else {
        throw new Error('Select a GitHub release .bin or upload a local .bin file first.');
      }

      await flashEsp32Segments(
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
      await runSimulatedFlash(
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
      await eraseEsp32Flash(deviceRef.current, appendLog);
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
      </div>
    </div>
  );
}
