import express, {type Request, type Response, type NextFunction} from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import {
  buildAnalyticsSummary,
  createEmptyAnalyticsStore,
  extractApiKeyFromHeaders,
  generateApiKey,
  hashApiKey,
  makeApiKeyHint,
  normalizeAnalyticsStore,
  normalizeApiRepoPayload,
  recordVisitEvent,
  VALID_CATEGORIES,
  VALID_CHIPS,
  ALLOWED_BAUDS,
  verifyApiKey,
  type AnalyticsStore,
  type ApiAuthStore,
} from './src/utils/apiUtils';
import {sanitizeCustomDossier} from './src/utils/repoDocs';
import type {RepoDossier} from './src/types/firmware';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_ALLOWLIST: Record<string, string> = {
  bruce: 'pr3y/Bruce',
  'space-observatory': 'Keven-Crick/esp32-space-observatory',
  signalsweep: 'B0z0dcl0wn/SignalSweep',
  aiocgate: 's1lviu/aiocgate',
  xiaozhi: '78/xiaozhi-esp32',
  meshtastic: 'meshtastic/firmware',
  marauder: 'justcallmekoko/ESP32Marauder',
  ruview: 'ruvnet/RuView',
};

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const GITHUB_SLUG_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

interface CachedRelease {
  expiresAt: number;
  payload: unknown;
}

interface StoredSubmission {
  id: string;
  repo: string;
  repoUrl: string;
  name: string;
  tagline: string;
  category: string;
  chips: string[];
  defaultOffset: string;
  defaultBaud: number;
  hasReleaseBin: boolean;
  latestTag?: string;
  stars?: number;
  forks?: number;
  imageUrl?: string;
  license?: string;
  submitterHandle: string;
  notes: string;
  votes: number;
  status: 'pending' | 'approved';
  createdAt: string;
  approvedAt?: string;
  dossier?: Partial<RepoDossier>;
}

interface GitHubRepoStats {
  stars: number;
  forks: number;
  updatedAt?: string;
}

interface HubStore {
  repoStats: Record<string, {installs: number; votes: number}>;
  submissions: StoredSubmission[];
  githubStats: Record<string, GitHubRepoStats>;
  analytics: AnalyticsStore;
  apiAuth: ApiAuthStore | null;
}

const DEFAULT_SUBMISSIONS: StoredSubmission[] = [
  {
    id: 'req-wled',
    repo: 'Aircoookie/WLED',
    repoUrl: 'https://github.com/Aircoookie/WLED',
    name: 'WLED',
    tagline: 'Control WS2812B and addressable RGBW LED strips over Wi-Fi with presets and DDP sync.',
    category: 'smart-home',
    chips: ['ESP32', 'ESP32-S3', 'ESP32-C3', 'ESP32-S2'],
    defaultOffset: '0x0',
    defaultBaud: 921600,
    hasReleaseBin: true,
    latestTag: 'v0.15.0',
    stars: 15800,
    license: 'MIT',
    submitterHandle: '@community-maker',
    notes: 'Official GitHub releases ship ready-to-flash ESP32 binaries.',
    votes: 42,
    status: 'pending',
    createdAt: '2026-12-21',
  },
  {
    id: 'req-openmqttgateway',
    repo: '1technophile/OpenMQTTGateway',
    repoUrl: 'https://github.com/1technophile/OpenMQTTGateway',
    name: 'OpenMQTTGateway',
    tagline: 'Bridge BLE, 433MHz RF, IR, and LoRa sensors directly into MQTT and Home Assistant.',
    category: 'smart-home',
    chips: ['ESP32', 'ESP32-S3', 'ESP32-C3'],
    defaultOffset: '0x0',
    defaultBaud: 921600,
    hasReleaseBin: true,
    latestTag: 'v1.8.0',
    stars: 3900,
    license: 'GPL-3.0',
    submitterHandle: '@rf-bridge',
    notes: 'Multi-protocol sensor gateway with strong board matrix support.',
    votes: 27,
    status: 'pending',
    createdAt: '2026-12-24',
  },
  {
    id: 'req-esp32-nerdminer',
    repo: 'BitMaker-hub/NerdMiner_v2',
    repoUrl: 'https://github.com/BitMaker-hub/NerdMiner_v2',
    name: 'NerdMiner v2',
    tagline: 'Educational solo-mining desk monitor with live hash stats on CYD and TTGO displays.',
    category: 'utilities',
    chips: ['ESP32', 'ESP32-S3'],
    defaultOffset: '0x0',
    defaultBaud: 921600,
    hasReleaseBin: true,
    latestTag: 'v1.7.0',
    stars: 2800,
    license: 'GPL-3.0',
    submitterHandle: '@desk-lcd',
    notes: 'Popular starter project for Cheap Yellow Display (2432S028) owners.',
    votes: 19,
    status: 'pending',
    createdAt: '2026-12-26',
  },
];

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'hub-store.json');
const BASELINE_STATS_PATH = path.join(DATA_DIR, 'stats-baseline.json');
const GITHUB_STATS_PATH = path.join(DATA_DIR, 'github-stats.json');
const COMMUNITY_IMAGES_PATH = path.join(DATA_DIR, 'community-images.json');

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  } catch (err) {
    console.warn(`Could not read ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function normalizeGithubStatsMap(raw: unknown): Record<string, GitHubRepoStats> {
  const out: Record<string, GitHubRepoStats> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const entry = value as Partial<GitHubRepoStats>;
    out[key.toLowerCase()] = {
      stars: Math.max(0, Number(entry.stars) || 0),
      forks: Math.max(0, Number(entry.forks) || 0),
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
    };
  }
  return out;
}

function loadBaselineRepoStats(): Record<string, {installs: number; votes: number}> {
  const raw = readJsonFile<Record<string, {installs?: number; votes?: number}>>(
    BASELINE_STATS_PATH,
    {},
  );
  const out: Record<string, {installs: number; votes: number}> = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object') continue;
    const installs = Math.max(0, Number(value.installs) || 0);
    const votes = Math.max(0, Number(value.votes) || 0);
    if (installs > 0 || votes > 0) out[id] = {installs, votes};
  }
  return out;
}

function loadGithubStatsFile(): Record<string, GitHubRepoStats> {
  return normalizeGithubStatsMap(readJsonFile<unknown>(GITHUB_STATS_PATH, {}));
}

function loadCommunityImages(): Record<string, string> {
  const raw = readJsonFile<Record<string, unknown>>(COMMUNITY_IMAGES_PATH, {});
  const out: Record<string, string> = {};
  for (const [repo, imageUrl] of Object.entries(raw)) {
    if (typeof imageUrl === 'string' && imageUrl.trim()) {
      out[repo.toLowerCase()] = imageUrl.trim();
    }
  }
  return out;
}

// Optional durable persistence: mirror data/hub-store.json to the GitHub repo so
// runtime submissions/approvals/votes survive Cloud Run restarts and redeploys.
const GITHUB_STORE_REPO = (process.env.GITHUB_STORE_REPO ?? 'raaaas/esp-hub').trim();
const GITHUB_STORE_BRANCH = (process.env.GITHUB_STORE_BRANCH ?? 'main').trim();
const GITHUB_STORE_PATH = 'data/hub-store.json';
const GITHUB_STORE_TOKEN = (process.env.GITHUB_TOKEN ?? process.env.GITHUB_STORE_TOKEN ?? '').trim();
const GITHUB_STORE_ENABLED = GITHUB_STORE_TOKEN.length > 0;

// Accept both the new secret name and the legacy ESPDECK_API_KEY name.
function getEnvApiKey(): string {
  return (process.env.ESPHUB_API_KEY ?? process.env.ESPDECK_API_KEY ?? '').trim();
}

function normalizeHubStore(raw: Partial<HubStore>): HubStore {
  const apiAuth =
    raw.apiAuth &&
    typeof raw.apiAuth === 'object' &&
    typeof raw.apiAuth.salt === 'string' &&
    typeof raw.apiAuth.hash === 'string'
      ? {
          salt: raw.apiAuth.salt,
          hash: raw.apiAuth.hash,
          keyHint:
            typeof raw.apiAuth.keyHint === 'string' ? raw.apiAuth.keyHint : '****',
          createdAt:
            typeof raw.apiAuth.createdAt === 'string'
              ? raw.apiAuth.createdAt
              : new Date().toISOString(),
        }
      : null;
  const githubStats = normalizeGithubStatsMap(raw.githubStats);
  return {
    repoStats: raw.repoStats && typeof raw.repoStats === 'object' ? raw.repoStats : {},
    submissions: Array.isArray(raw.submissions) ? raw.submissions : [...DEFAULT_SUBMISSIONS],
    githubStats,
    analytics: normalizeAnalyticsStore(raw.analytics),
    apiAuth,
  };
}

function loadHubStore(): HubStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<HubStore>;
      return normalizeHubStore(raw);
    }
  } catch (err) {
    console.warn('Could not read hub store, using defaults:', err);
  }
  return {
    repoStats: {},
    submissions: [...DEFAULT_SUBMISSIONS],
    githubStats: {},
    analytics: createEmptyAnalyticsStore(),
    apiAuth: null,
  };
}

function writeLocalHubStore(store: HubStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.warn('Could not persist hub store:', err);
  }
}

let githubSyncTimer: ReturnType<typeof setTimeout> | null = null;
let githubSyncInFlight = false;
let githubSyncPending = false;
let latestStoreForSync: HubStore | null = null;
let lastGithubSyncAt = 0;
let lastSyncedSnapshot = '';

async function pushRemoteHubStore(store: HubStore): Promise<void> {
  if (!GITHUB_STORE_ENABLED || githubSyncInFlight) {
    if (githubSyncInFlight) githubSyncPending = true;
    return;
  }
  githubSyncInFlight = true;
  try {
    const content = Buffer.from(JSON.stringify(store, null, 2), 'utf-8').toString('base64');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const metaRes = await fetch(
        `https://api.github.com/repos/${GITHUB_STORE_REPO}/contents/${GITHUB_STORE_PATH}?ref=${encodeURIComponent(GITHUB_STORE_BRANCH)}`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${GITHUB_STORE_TOKEN}`,
            'User-Agent': 'ESPHub-Hub-Store-Sync',
          },
          signal: AbortSignal.timeout(8000),
        },
      );
      let sha: string | undefined;
      if (metaRes.ok) {
        const meta = (await metaRes.json()) as {sha?: string};
        sha = typeof meta.sha === 'string' ? meta.sha : undefined;
      } else if (metaRes.status !== 404) {
        throw new Error(`GitHub contents lookup failed (${metaRes.status})`);
      }
      const putRes = await fetch(
        `https://api.github.com/repos/${GITHUB_STORE_REPO}/contents/${GITHUB_STORE_PATH}`,
        {
          method: 'PUT',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${GITHUB_STORE_TOKEN}`,
            'Content-Type': 'application/json',
            'User-Agent': 'ESPHub-Hub-Store-Sync',
          },
          body: JSON.stringify({
            message: 'chore: sync hub store',
            content,
            branch: GITHUB_STORE_BRANCH,
            ...(sha ? {sha} : {}),
          }),
          signal: AbortSignal.timeout(10000),
        },
      );
      if (putRes.ok) {
        lastGithubSyncAt = Date.now();
        lastSyncedSnapshot = JSON.stringify(store);
        return;
      }
      if ((putRes.status === 409 || putRes.status === 422) && attempt === 0) continue;
      throw new Error(`GitHub contents update failed (${putRes.status})`);
    }
  } catch (err) {
    console.warn('Could not sync hub store to GitHub:', err instanceof Error ? err.message : err);
  } finally {
    githubSyncInFlight = false;
    if (githubSyncPending) {
      githubSyncPending = false;
      const next = latestStoreForSync;
      latestStoreForSync = null;
      if (next) scheduleRemoteHubStoreSync(next);
    }
  }
}

function scheduleRemoteHubStoreSync(store: HubStore): void {
  if (!GITHUB_STORE_ENABLED) return;
  if (JSON.stringify(store) === lastSyncedSnapshot) return;
  latestStoreForSync = store;
  if (githubSyncTimer) clearTimeout(githubSyncTimer);
  const delay = Math.max(1500, 8000 - (Date.now() - lastGithubSyncAt));
  githubSyncTimer = setTimeout(() => {
    githubSyncTimer = null;
    const payload = latestStoreForSync;
    latestStoreForSync = null;
    if (payload) void pushRemoteHubStore(payload);
  }, delay);
}

async function fetchRemoteHubStore(): Promise<HubStore | null> {
  if (!GITHUB_STORE_ENABLED) return null;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_STORE_REPO}/contents/${GITHUB_STORE_PATH}?ref=${encodeURIComponent(GITHUB_STORE_BRANCH)}`,
      {
        headers: {
          Accept: 'application/vnd.github.raw+json',
          Authorization: `Bearer ${GITHUB_STORE_TOKEN}`,
          'User-Agent': 'ESPHub-Hub-Store-Sync',
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      if (res.status !== 404) {
        console.warn(`Remote hub store fetch failed (${res.status}); using local baseline.`);
      }
      return null;
    }
    const raw = (await res.json()) as Partial<HubStore>;
    return normalizeHubStore(raw);
  } catch (err) {
    console.warn(
      'Could not load remote hub store; using local baseline:',
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

function saveHubStore(store: HubStore): void {
  writeLocalHubStore(store);
  scheduleRemoteHubStoreSync(store);
}

function slugifyRepoId(repoSlug: string): string {
  return `gh-${repoSlug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

function parseRepoSlug(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (GITHUB_SLUG_RE.test(trimmed) && !trimmed.includes('..')) {
    return trimmed.replace(/\.git$/i, '');
  }
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    if (url.hostname.toLowerCase() !== 'github.com' && url.hostname.toLowerCase() !== 'www.github.com') {
      return null;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const slug = `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
    if (!GITHUB_SLUG_RE.test(slug) || slug.includes('..')) return null;
    return slug;
  } catch {
    return null;
  }
}

function detectChips(text: string): string[] {
  const upper = text.toUpperCase();
  const found: string[] = [];
  const checks: Array<[string, RegExp]> = [
    ['ESP32-S3', /ESP32[-\s]?S3|\bS3\b/],
    ['ESP32-C6', /ESP32[-\s]?C6|\bC6\b/],
    ['ESP32-C5', /ESP32[-\s]?C5|\bC5\b/],
    ['ESP32-C3', /ESP32[-\s]?C3|\bC3\b/],
    ['ESP32-S2', /ESP32[-\s]?S2|\bS2\b/],
    ['ESP32-H2', /ESP32[-\s]?H2|\bH2\b/],
    ['ESP32-P4', /ESP32[-\s]?P4|\bP4\b/],
    ['ESP32', /ESP32(?!-?[SCPH][0-9])/],
  ];
  for (const [chip, re] of checks) {
    if (re.test(upper)) found.push(chip);
  }
  return found.length > 0 ? found : ['ESP32', 'ESP32-S3'];
}

const releaseCache = new Map<string, CachedRelease>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function isAllowedDownloadUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchGitHubRelease(repo: string, id: string) {
  const apiRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ESPHub-WebSerial-Flasher',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!apiRes.ok) {
    return {
      ok: false as const,
      status: apiRes.status,
      body: {
        error: `GitHub API returned ${apiRes.status}`,
        repo,
        releasesUrl: `https://github.com/${repo}/releases`,
      },
    };
  }

  const data = (await apiRes.json()) as {
    tag_name?: string;
    name?: string;
    published_at?: string;
    html_url?: string;
    body?: string;
    assets?: Array<{
      name: string;
      size: number;
      browser_download_url: string;
      content_type: string;
    }>;
  };

  const binAssets = (data.assets ?? [])
    .filter((asset) => /\.(bin|zip)$/i.test(asset.name))
    .slice(0, 60)
    .map((asset) => ({
      name: asset.name,
      size: asset.size,
      downloadUrl: asset.browser_download_url,
      isBinary: /\.bin$/i.test(asset.name),
    }));

  const payload = {
    id,
    repo,
    tagName: data.tag_name ?? 'latest',
    releaseName: data.name || data.tag_name || 'Latest Release',
    publishedAt: data.published_at ?? null,
    htmlUrl: data.html_url ?? `https://github.com/${repo}/releases`,
    summary: (data.body ?? '').slice(0, 360),
    assets: binAssets,
    fetchedAt: new Date().toISOString(),
  };

  return {ok: true as const, payload};
}

async function createApp() {
  const app = express();
  app.use(express.json({limit: '128kb'}));
  const isProd = process.env.NODE_ENV === 'production';
  let hubStore = loadHubStore();
  if (GITHUB_STORE_ENABLED) {
    const remoteStore = await fetchRemoteHubStore();
    if (remoteStore) {
      hubStore = remoteStore;
      writeLocalHubStore(hubStore);
    }
  }

  function getMergedRepoStats(): Record<string, {installs: number; votes: number}> {
    const baseline = loadBaselineRepoStats();
    const out: Record<string, {installs: number; votes: number}> = {};
    const ids = new Set([...Object.keys(baseline), ...Object.keys(hubStore.repoStats)]);
    for (const id of ids) {
      const base = baseline[id] ?? {installs: 0, votes: 0};
      const live = hubStore.repoStats[id] ?? {installs: 0, votes: 0};
      out[id] = {
        installs: base.installs + Math.max(0, Number(live.installs) || 0),
        votes: base.votes + Math.max(0, Number(live.votes) || 0),
      };
    }
    return out;
  }

  function getEnrichedSubmissions(): StoredSubmission[] {
    const images = loadCommunityImages();
    return hubStore.submissions.map((item) => {
      if (item.imageUrl) return item;
      const imageUrl = images[item.repo.toLowerCase()];
      return imageUrl ? {...item, imageUrl} : item;
    });
  }

  function getGithubStats(): Record<string, GitHubRepoStats> {
    return {...hubStore.githubStats, ...loadGithubStatsFile()};
  }

  function resolveAllowedRepo(id: string): string | null {
    if (REPO_ALLOWLIST[id]) return REPO_ALLOWLIST[id];
    const approved = hubStore.submissions.find(
      (item) => item.status === 'approved' && slugifyRepoId(item.repo) === id,
    );
    return approved ? approved.repo : null;
  }

  const trackRateMap = new Map<string, {count: number; resetAt: number}>();

  function getAuthSource(): {configured: boolean; source: 'env' | 'claimed' | 'none'; keyHint: string | null} {
    const envKey = getEnvApiKey();
    if (envKey) {
      return {configured: true, source: 'env', keyHint: makeApiKeyHint(envKey)};
    }
    if (hubStore.apiAuth) {
      return {configured: true, source: 'claimed', keyHint: hubStore.apiAuth.keyHint};
    }
    return {configured: false, source: 'none', keyHint: null};
  }

  function requestHasValidApiKey(req: Request): boolean {
    const authStatus = getAuthSource();
    if (!authStatus.configured) return false;
    const candidate = extractApiKeyFromHeaders(
      req.header('authorization'),
      req.header('x-api-key'),
    );
    return verifyApiKey(candidate, getEnvApiKey(), hubStore.apiAuth);
  }

  function requireApiKey(req: Request, res: Response, next: NextFunction): void {
    const authStatus = getAuthSource();
    if (!authStatus.configured) {
      res.status(503).json({
        error: 'API key is not configured yet. Generate a key in the API tab or set ESPHUB_API_KEY in Secrets.',
      });
      return;
    }
    if (!requestHasValidApiKey(req)) {
      res.status(401).json({
        error: 'Invalid or missing API key. Pass Authorization: Bearer <key> or X-API-Key: <key>.',
      });
      return;
    }
    next();
  }

  function buildFullAnalyticsPayload(windowDays = 14) {
    const summary = buildAnalyticsSummary(hubStore.analytics, windowDays);
    const mergedRepoStats = getMergedRepoStats();
    const repoIds = new Set<string>([
      ...Object.keys(REPO_ALLOWLIST),
      'custom',
      ...Object.keys(mergedRepoStats),
      ...Object.keys(hubStore.analytics.repoTraffic),
      ...hubStore.submissions
        .filter((s) => s.status === 'approved')
        .map((s) => slugifyRepoId(s.repo)),
    ]);
    const repoStats: Record<
      string,
      {visits: number; uniqueUsers: number; installs: number; votes: number}
    > = {};
    for (const id of repoIds) {
      const traffic = hubStore.analytics.repoTraffic[id];
      const hub = mergedRepoStats[id];
      repoStats[id] = {
        visits: traffic?.visits ?? 0,
        uniqueUsers: traffic?.uniqueHashes.length ?? 0,
        installs: hub?.installs ?? 0,
        votes: hub?.votes ?? 0,
      };
    }
    return {...summary, repoStats};
  }

  async function inspectGitHubRepo(slug: string) {
    const [repoRes, releaseRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${slug}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'ESPHub-WebSerial-Flasher',
        },
        signal: AbortSignal.timeout(7000),
      }),
      fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'ESPHub-WebSerial-Flasher',
        },
        signal: AbortSignal.timeout(7000),
      }),
    ]);

    if (!repoRes.ok) {
      return {
        ok: false as const,
        status: repoRes.status,
      };
    }

    const repoJson = (await repoRes.json()) as {
      full_name?: string;
      name?: string;
      description?: string | null;
      html_url?: string;
      homepage?: string | null;
      stargazers_count?: number;
      forks_count?: number;
      pushed_at?: string;
      topics?: string[];
      license?: {spdx_id?: string; name?: string} | null;
    };

    let latestTag: string | null = null;
    let binAssets: Array<{name: string; size: number; downloadUrl: string; isBinary: boolean}> = [];
    if (releaseRes.ok) {
      const relJson = (await releaseRes.json()) as {
        tag_name?: string;
        assets?: Array<{name: string; size: number; browser_download_url: string}>;
      };
      latestTag = relJson.tag_name ?? null;
      binAssets = (relJson.assets ?? [])
        .filter((a) => /\.(bin|zip)$/i.test(a.name))
        .slice(0, 30)
        .map((a) => ({
          name: a.name,
          size: a.size,
          downloadUrl: a.browser_download_url,
          isBinary: /\.bin$/i.test(a.name),
        }));
    }

    const combinedText = [
      repoJson.name ?? '',
      repoJson.description ?? '',
      ...(repoJson.topics ?? []),
      ...binAssets.map((a) => a.name),
    ].join(' ');

    return {
      ok: true as const,
      data: {
        repo: repoJson.full_name || slug,
        repoUrl: repoJson.html_url || `https://github.com/${slug}`,
        name: repoJson.name || slug.split('/')[1],
        description: repoJson.description || '',
        stars: repoJson.stargazers_count ?? 0,
        forks: repoJson.forks_count ?? 0,
        license: repoJson.license?.spdx_id || repoJson.license?.name || null,
        topics: (repoJson.topics ?? []).slice(0, 8),
        updatedAt: (repoJson.pushed_at ?? new Date().toISOString()).slice(0, 10),
        homepageUrl: repoJson.homepage || null,
        latestTag,
        binAssets,
        hasMergedBin: binAssets.some((a) => a.isBinary),
        detectedChips: detectChips(combinedText),
      },
    };
  }

  function findSubmissionByIdOrSlug(idOrSlug: string): StoredSubmission | undefined {
    const decoded = idOrSlug.trim().toLowerCase();
    return hubStore.submissions.find(
      (item) =>
        item.id.toLowerCase() === decoded ||
        slugifyRepoId(item.repo) === decoded ||
        item.repo.toLowerCase() === decoded,
    );
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      persistence: GITHUB_STORE_ENABLED ? 'github' : 'local',
    });
  });

  app.get('/api/hub/state', (_req, res) => {
    res.json({
      repoStats: getMergedRepoStats(),
      submissions: getEnrichedSubmissions(),
      githubStats: getGithubStats(),
    });
  });

  // ---- API v1 Auth Management ----
  app.get('/api/v1/auth/status', (_req, res) => {
    res.json(getAuthSource());
  });

  app.post('/api/v1/auth/claim', (req, res) => {
    const envKey = getEnvApiKey();
    if (envKey) {
      res.status(409).json({error: 'API key is already managed by the ESPHUB_API_KEY environment secret.'});
      return;
    }
    if (hubStore.apiAuth) {
      res.status(409).json({error: 'An API key has already been claimed. Use Rotate with the current key.'});
      return;
    }
    const customRaw = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (customRaw && customRaw.length < 16) {
      res.status(400).json({error: 'Custom API key must be at least 16 characters.'});
      return;
    }
    const plainKey = customRaw || generateApiKey();
    hubStore.apiAuth = hashApiKey(plainKey);
    saveHubStore(hubStore);
    res.status(201).json({
      apiKey: plainKey,
      keyHint: hubStore.apiAuth.keyHint,
      source: 'claimed',
      message: 'Save this key now — only its hash is stored on the server.',
    });
  });

  app.post('/api/v1/auth/rotate', requireApiKey, (req, res) => {
    const envKey = getEnvApiKey();
    if (envKey) {
      res.status(409).json({error: 'Cannot rotate while ESPHUB_API_KEY environment secret is set.'});
      return;
    }
    const customRaw = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (customRaw && customRaw.length < 16) {
      res.status(400).json({error: 'Custom API key must be at least 16 characters.'});
      return;
    }
    const plainKey = customRaw || generateApiKey();
    hubStore.apiAuth = hashApiKey(plainKey);
    saveHubStore(hubStore);
    res.json({
      apiKey: plainKey,
      keyHint: hubStore.apiAuth.keyHint,
      source: 'claimed',
      message: 'API key rotated. Update your clients with this new key.',
    });
  });

  // ---- API v1 Visit & New-User Tracking ----
  app.post('/api/v1/track', (req, res) => {
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const ipKey = crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 16);
    const nowMs = Date.now();
    const rate = trackRateMap.get(ipKey);
    if (rate && rate.resetAt > nowMs) {
      if (rate.count >= 120) {
        res.status(429).json({error: 'Too many tracking events'});
        return;
      }
      rate.count += 1;
    } else {
      trackRateMap.set(ipKey, {count: 1, resetAt: nowMs + 60_000});
      if (trackRateMap.size > 5000) {
        for (const [k, v] of trackRateMap.entries()) {
          if (v.resetAt <= nowMs) trackRateMap.delete(k);
        }
      }
    }

    const body = (req.body ?? {}) as {
      visitorId?: unknown;
      repoId?: unknown;
      kind?: unknown;
    };
    const rawVisitor = typeof body.visitorId === 'string' ? body.visitorId.trim() : '';
    if (!rawVisitor || rawVisitor.length < 8 || rawVisitor.length > 128) {
      res.status(400).json({error: 'visitorId (8–128 chars) is required.'});
      return;
    }
    const kind = body.kind === 'repo_view' ? 'repo_view' : 'visit';
    const repoId = typeof body.repoId === 'string' ? body.repoId.trim().toLowerCase() : null;

    const result = recordVisitEvent(hubStore.analytics, {
      visitorToken: rawVisitor,
      repoId,
      kind,
    });
    saveHubStore(hubStore);

    const summary = buildAnalyticsSummary(hubStore.analytics, 14);
    res.json({
      recorded: true,
      isNewUser: result.isNewUser,
      totalVisits: summary.totalVisits,
      uniqueUsers: summary.uniqueUsers,
      newUsersToday: summary.newUsersToday,
      newUsers7d: summary.newUsers7d,
      newUsers30d: summary.newUsers30d,
    });
  });

  app.get('/api/v1/analytics', (req, res) => {
    const rawDays = Number(req.query.days ?? 14);
    const days = Number.isFinite(rawDays) ? Math.min(90, Math.max(1, Math.round(rawDays))) : 14;
    const payload = buildFullAnalyticsPayload(days);
    const repoFilter = typeof req.query.repo === 'string' ? req.query.repo.trim().toLowerCase() : '';
    if (repoFilter) {
      const normalizedId = repoFilter.includes('/') ? slugifyRepoId(repoFilter) : repoFilter;
      res.json({
        ...payload,
        repo: {
          id: normalizedId,
          ...(payload.repoStats[normalizedId] ?? {visits: 0, uniqueUsers: 0, installs: 0, votes: 0}),
        },
      });
      return;
    }
    res.json(payload);
  });

  // ---- API v1 Repository Directory & CRUD ----
  app.get('/api/v1/repos', (req, res) => {
    const statusFilter = String(req.query.status ?? 'all').toLowerCase();
    const mergedRepoStats = getMergedRepoStats();
    const builtIn = Object.entries(REPO_ALLOWLIST).map(([id, repo]) => ({
      id,
      repo,
      repoUrl: `https://github.com/${repo}`,
      source: 'built-in' as const,
      status: 'approved' as const,
      stats: {
        visits: hubStore.analytics.repoTraffic[id]?.visits ?? 0,
        uniqueUsers: hubStore.analytics.repoTraffic[id]?.uniqueHashes.length ?? 0,
        installs: mergedRepoStats[id]?.installs ?? 0,
        votes: mergedRepoStats[id]?.votes ?? 0,
      },
    }));

    const community = getEnrichedSubmissions()
      .filter((item) => statusFilter === 'all' || item.status === statusFilter)
      .map((item) => {
        const fwId = slugifyRepoId(item.repo);
        return {
          ...item,
          fwId,
          source: 'community' as const,
          stats: {
            visits: hubStore.analytics.repoTraffic[fwId]?.visits ?? 0,
            uniqueUsers: hubStore.analytics.repoTraffic[fwId]?.uniqueHashes.length ?? 0,
            installs: mergedRepoStats[fwId]?.installs ?? 0,
            votes: mergedRepoStats[fwId]?.votes ?? 0,
          },
        };
      });

    const items = statusFilter === 'pending' ? community : [...builtIn, ...community];
    res.json({
      count: items.length,
      repos: items,
      analytics: buildAnalyticsSummary(hubStore.analytics, 14),
    });
  });

  app.post('/api/v1/repos', requireApiKey, async (req, res) => {
    const parsed = normalizeApiRepoPayload(req.body);
    if (!parsed.ok) {
      res.status(400).json({error: parsed.error});
      return;
    }

    const input = parsed.data;
    const builtInMatch = Object.values(REPO_ALLOWLIST).find(
      (repo) => repo.toLowerCase() === input.repo.toLowerCase(),
    );
    if (builtInMatch) {
      res.status(409).json({
        error: `${builtInMatch} is already a built-in repository in ESPHub.`,
        analytics: buildAnalyticsSummary(hubStore.analytics, 14),
      });
      return;
    }

    let ghData:
      | {
          repo: string;
          repoUrl: string;
          name: string;
          description: string;
          stars: number;
          license: string | null;
          latestTag: string | null;
          hasMergedBin: boolean;
          detectedChips: string[];
        }
      | null = null;

    if (input.fetchGithub && (!input.name || !input.tagline || !input.chips)) {
      try {
        const inspected = await inspectGitHubRepo(input.repo);
        if (inspected.ok) {
          ghData = inspected.data;
        }
      } catch {
        // Fallback cleanly to provided/default fields if GitHub is unreachable
      }
    }

    const canonicalSlug = ghData?.repo ?? input.repo;
    const repoName = input.name ?? ghData?.name ?? canonicalSlug.split('/')[1];
    const repoTagline =
      input.tagline ??
      (ghData?.description ? ghData.description.slice(0, 180) : '') ??
      '';
    const finalTagline =
      repoTagline.length >= 8
        ? repoTagline
        : `Community ESP32 firmware repository (${canonicalSlug}).`;
    const finalChips =
      input.chips && input.chips.length > 0
        ? input.chips
        : ghData?.detectedChips && ghData.detectedChips.length > 0
          ? ghData.detectedChips
          : ['ESP32', 'ESP32-S3'];

    const existing = hubStore.submissions.find(
      (item) => item.repo.toLowerCase() === canonicalSlug.toLowerCase(),
    );

    const today = new Date().toISOString().slice(0, 10);
    if (existing) {
      existing.name = repoName;
      existing.tagline = finalTagline;
      existing.category = input.category;
      existing.chips = finalChips;
      existing.defaultOffset = input.defaultOffset;
      existing.defaultBaud = input.defaultBaud;
      existing.hasReleaseBin = input.hasReleaseBin ?? ghData?.hasMergedBin ?? existing.hasReleaseBin;
      existing.latestTag = input.latestTag ?? ghData?.latestTag ?? existing.latestTag;
      existing.stars = input.stars ?? ghData?.stars ?? existing.stars;
      existing.license = input.license ?? ghData?.license ?? existing.license;
      if (input.notes) existing.notes = input.notes;
      existing.status = input.status;
      if (input.status === 'approved' && !existing.approvedAt) {
        existing.approvedAt = today;
      }
      saveHubStore(hubStore);
      res.status(200).json({
        action: 'updated',
        repo: {...existing, fwId: slugifyRepoId(existing.repo)},
        analytics: buildAnalyticsSummary(hubStore.analytics, 14),
      });
      return;
    }

    const created: StoredSubmission = {
      id: `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      repo: canonicalSlug,
      repoUrl: `https://github.com/${canonicalSlug}`,
      name: repoName,
      tagline: finalTagline,
      category: input.category,
      chips: finalChips,
      defaultOffset: input.defaultOffset,
      defaultBaud: input.defaultBaud,
      hasReleaseBin: input.hasReleaseBin ?? ghData?.hasMergedBin ?? false,
      latestTag: input.latestTag ?? ghData?.latestTag ?? undefined,
      stars: input.stars ?? ghData?.stars ?? undefined,
      license: input.license ?? ghData?.license ?? undefined,
      submitterHandle: input.submitterHandle,
      notes: input.notes,
      votes: 1,
      status: input.status,
      createdAt: today,
      approvedAt: input.status === 'approved' ? today : undefined,
    };

    hubStore.submissions.unshift(created);
    saveHubStore(hubStore);
    res.status(201).json({
      action: 'created',
      repo: {...created, fwId: slugifyRepoId(created.repo)},
      analytics: buildAnalyticsSummary(hubStore.analytics, 14),
    });
  });

  const handleUpdateRepo = (req: Request, res: Response) => {
    const rawTarget = req.params.idOrSlug;
    const sub = findSubmissionByIdOrSlug(rawTarget);
    if (!sub) {
      res.status(404).json({error: `Community repository "${rawTarget}" not found.`});
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      sub.name = body.name.trim().slice(0, 64);
    }
    if (typeof body.tagline === 'string' && body.tagline.trim().length >= 8) {
      sub.tagline = body.tagline.trim().slice(0, 180);
    }
    if (typeof body.category === 'string' && VALID_CATEGORIES.has(body.category as never)) {
      sub.category = body.category;
    }
    if (Array.isArray(body.chips)) {
      const nextChips = body.chips
        .map((c) => String(c).trim().toUpperCase())
        .filter((c) => VALID_CHIPS.has(c as never));
      if (nextChips.length > 0) sub.chips = Array.from(new Set(nextChips));
    }
    if (typeof body.defaultOffset === 'string' && /^0x[0-9a-f]+$/i.test(body.defaultOffset.trim())) {
      sub.defaultOffset = body.defaultOffset.trim();
    }
    if (ALLOWED_BAUDS.has(Number(body.defaultBaud))) {
      sub.defaultBaud = Number(body.defaultBaud);
    }
    if (typeof body.hasReleaseBin === 'boolean') {
      sub.hasReleaseBin = body.hasReleaseBin;
    }
    if (typeof body.latestTag === 'string') {
      sub.latestTag = body.latestTag.trim().slice(0, 32) || undefined;
    }
    if (Number.isFinite(Number(body.stars)) && Number(body.stars) >= 0) {
      sub.stars = Math.round(Number(body.stars));
    }
    if (typeof body.license === 'string') {
      sub.license = body.license.trim().slice(0, 24) || undefined;
    }
    if (typeof body.notes === 'string') {
      sub.notes = body.notes.trim().slice(0, 320);
    }
    if (body.status === 'approved' || body.status === 'pending') {
      sub.status = body.status;
      if (body.status === 'approved' && !sub.approvedAt) {
        sub.approvedAt = new Date().toISOString().slice(0, 10);
      }
    }

    saveHubStore(hubStore);
    res.json({
      action: 'updated',
      repo: {...sub, fwId: slugifyRepoId(sub.repo)},
      analytics: buildAnalyticsSummary(hubStore.analytics, 14),
    });
  };

  app.patch('/api/v1/repos/:idOrSlug', requireApiKey, handleUpdateRepo);
  app.put('/api/v1/repos/:idOrSlug', requireApiKey, handleUpdateRepo);

  app.delete('/api/v1/repos/:idOrSlug', requireApiKey, (req, res) => {
    const rawTarget = req.params.idOrSlug;
    const sub = findSubmissionByIdOrSlug(rawTarget);
    if (!sub) {
      res.status(404).json({error: `Community repository "${rawTarget}" not found.`});
      return;
    }
    hubStore.submissions = hubStore.submissions.filter((item) => item.id !== sub.id);
    saveHubStore(hubStore);
    res.json({
      action: 'deleted',
      id: sub.id,
      repo: sub.repo,
      analytics: buildAnalyticsSummary(hubStore.analytics, 14),
    });
  });

  app.get('/api/hub/inspect', async (req, res) => {
    const rawRepo = typeof req.query.repo === 'string' ? req.query.repo : '';
    const slug = parseRepoSlug(rawRepo);
    if (!slug) {
      res.status(400).json({error: 'Enter a valid GitHub repository URL or owner/repo slug.'});
      return;
    }

    try {
      const inspected = await inspectGitHubRepo(slug);
      if (!inspected.ok) {
        res.status(inspected.status === 404 ? 404 : 502).json({
          error:
            inspected.status === 404
              ? `Repository "${slug}" was not found on GitHub.`
              : `GitHub returned ${inspected.status} while inspecting ${slug}. You can still fill the details manually.`,
        });
        return;
      }
      res.json(inspected.data);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `Could not reach GitHub (${err.message}). You can still fill details manually.`
            : 'Unable to reach GitHub API.',
      });
    }
  });

  app.post('/api/hub/repos/:id/vote', (req, res) => {
    const id = req.params.id;
    if (!id || id.length > 100 || !/^[a-z0-9-]+$/.test(id)) {
      res.status(400).json({error: 'Invalid repo id'});
      return;
    }
    const delta = req.body?.delta === -1 ? -1 : 1;
    const current = hubStore.repoStats[id] ?? {installs: 0, votes: 0};
    const nextVotes = Math.max(0, current.votes + delta);
    hubStore.repoStats[id] = {installs: current.installs, votes: nextVotes};
    saveHubStore(hubStore);
    res.json({id, stats: hubStore.repoStats[id]});
  });

  app.post('/api/hub/repos/:id/install', (req, res) => {
    const id = req.params.id;
    if (!id || id.length > 100 || !/^[a-z0-9-]+$/.test(id)) {
      res.status(400).json({error: 'Invalid repo id'});
      return;
    }
    const current = hubStore.repoStats[id] ?? {installs: 0, votes: 0};
    hubStore.repoStats[id] = {installs: current.installs + 1, votes: current.votes};
    saveHubStore(hubStore);
    res.json({id, stats: hubStore.repoStats[id]});
  });

  app.post('/api/hub/requests', (req, res) => {
    const body = (req.body ?? {}) as Partial<StoredSubmission> & {
      repoInput?: string;
      approveImmediately?: boolean;
    };
    const slug = parseRepoSlug(String(body.repo || body.repoInput || ''));
    if (!slug) {
      res.status(400).json({error: 'Provide a valid GitHub repository URL or owner/repo.'});
      return;
    }

    const name = String(body.name ?? '').trim().slice(0, 64);
    const tagline = String(body.tagline ?? '').trim().slice(0, 180);
    if (name.length < 2 || tagline.length < 8) {
      res.status(400).json({error: 'Name and a short tagline are required.'});
      return;
    }

    const existing = hubStore.submissions.find(
      (item) => item.repo.toLowerCase() === slug.toLowerCase(),
    );
    const builtInMatch = Object.values(REPO_ALLOWLIST).find(
      (repo) => repo.toLowerCase() === slug.toLowerCase(),
    );
    if (existing || builtInMatch) {
      res.status(409).json({
        error: builtInMatch
          ? `${slug} is already in the ESPHub Hub directory.`
          : `${slug} has already been submitted to the queue.`,
      });
      return;
    }

    const rawCategory = String(body.category ?? 'utilities');
    const category = VALID_CATEGORIES.has(rawCategory as never) ? rawCategory : 'utilities';
    const rawChips = Array.isArray(body.chips) ? body.chips.map(String) : [];
    const chips = rawChips.filter((c) => VALID_CHIPS.has(c as never));
    const offset = /^0x[0-9a-f]+$/i.test(String(body.defaultOffset ?? '').trim())
      ? String(body.defaultOffset).trim()
      : '0x0';
    const baudNum = Number(body.defaultBaud);
    const defaultBaud = ALLOWED_BAUDS.has(baudNum) ? baudNum : 921600;
    const today = new Date().toISOString().slice(0, 10);
    const wantsImmediatePublish = Boolean(body.approveImmediately);
    if (wantsImmediatePublish && !requestHasValidApiKey(req)) {
      res.status(401).json({
        error:
          'Only the hub owner can publish a submission immediately. Provide a valid API key, or submit it to the pending queue for review.',
      });
      return;
    }
    const approveImmediately = wantsImmediatePublish;
    const dossier = sanitizeCustomDossier(body.dossier);

    const created: StoredSubmission = {
      id: `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      repo: slug,
      repoUrl: `https://github.com/${slug}`,
      name,
      tagline,
      category,
      chips: chips.length > 0 ? chips : ['ESP32'],
      defaultOffset: offset,
      defaultBaud,
      hasReleaseBin: Boolean(body.hasReleaseBin),
      latestTag: body.latestTag ? String(body.latestTag).slice(0, 32) : undefined,
      stars: Number.isFinite(Number(body.stars)) ? Math.max(0, Number(body.stars)) : undefined,
      license: body.license ? String(body.license).slice(0, 24) : undefined,
      submitterHandle: String(body.submitterHandle ?? '@community').trim().slice(0, 40) || '@community',
      notes: String(body.notes ?? '').trim().slice(0, 320),
      votes: 1,
      status: approveImmediately ? 'approved' : 'pending',
      createdAt: today,
      approvedAt: approveImmediately ? today : undefined,
      dossier,
    };

    hubStore.submissions.unshift(created);
    saveHubStore(hubStore);
    res.status(201).json(created);
  });

  app.patch('/api/hub/requests/:id/guide', (req, res) => {
    const sub = findSubmissionByIdOrSlug(req.params.id);
    if (!sub) {
      res.status(404).json({error: 'Project not found'});
      return;
    }
    const sanitized = sanitizeCustomDossier(req.body?.dossier ?? req.body);
    if (!sanitized) {
      res.status(400).json({error: 'Add at least one explanation field to save.'});
      return;
    }
    sub.dossier = {...(sub.dossier ?? {}), ...sanitized};
    saveHubStore(hubStore);
    res.json(sub);
  });

  app.post('/api/hub/requests/:id/vote', (req, res) => {
    const sub = hubStore.submissions.find((item) => item.id === req.params.id);
    if (!sub) {
      res.status(404).json({error: 'Submission not found'});
      return;
    }
    const delta = req.body?.delta === -1 ? -1 : 1;
    sub.votes = Math.max(0, sub.votes + delta);
    saveHubStore(hubStore);
    res.json(sub);
  });

  app.post('/api/hub/requests/:id/approve', requireApiKey, (req, res) => {
    const sub = hubStore.submissions.find((item) => item.id === req.params.id);
    if (!sub) {
      res.status(404).json({error: 'Submission not found'});
      return;
    }
    sub.status = 'approved';
    sub.approvedAt = new Date().toISOString().slice(0, 10);
    saveHubStore(hubStore);
    res.json(sub);
  });

  app.get('/api/firmware/:id/latest', async (req, res) => {
    const id = req.params.id;
    const repo = resolveAllowedRepo(id);
    if (!repo) {
      res.status(404).json({error: 'Unknown firmware project id'});
      return;
    }

    const cached = releaseCache.get(id);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const result = await fetchGitHubRelease(repo, id);
      if (!result.ok) {
        res.status(result.status).json(result.body);
        return;
      }
      releaseCache.set(id, {expiresAt: Date.now() + CACHE_TTL_MS, payload: result.payload});
      res.json(result.payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach GitHub releases',
        repo,
        releasesUrl: `https://github.com/${repo}/releases`,
      });
    }
  });

  app.get('/api/firmware/download', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const parsed = isAllowedDownloadUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({error: 'Only HTTPS GitHub release URLs are permitted'});
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        headers: {'User-Agent': 'ESPHub-WebSerial-Flasher'},
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({error: `Download failed (${upstream.status})`});
        return;
      }

      const finalHost = new URL(upstream.url).hostname;
      if (!ALLOWED_DOWNLOAD_HOSTS.has(finalHost)) {
        res.status(403).json({error: 'Unexpected redirect host'});
        return;
      }

      const contentLength = upstream.headers.get('content-length');
      if (contentLength && Number(contentLength) > 32 * 1024 * 1024) {
        res.status(413).json({error: 'Firmware binary exceeds 32 MB safety limit'});
        return;
      }

      res.setHeader('Content-Type', 'application/octet-stream');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.send(buffer);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to proxy firmware binary',
      });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ESPHub server running on http://localhost:${port}`);
  });
}

createApp();
