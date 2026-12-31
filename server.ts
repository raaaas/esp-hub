import express, {type Request, type Response, type NextFunction} from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import {buildServerCatalog, renderPageHtml} from './src/server/renderPage';
import {SITE_URL} from './src/seo/pageMeta';
import type {HubStatePayload} from './src/utils/initialState';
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
import {openStudioDb} from './src/server/studioDb';
import {STARTER_PROJECTS, buildProjectFolderFiles} from './src/utils/projectFormat';
import {GAME_LEVELS, runAndGradeGame, runSignalCityPair} from './src/utils/games';
import {
  BUILTIN_BOARDS,
  BUILTIN_MODULES,
  HARDWARE_TEMPLATES,
  buildHardwareGitHubPath,
  sanitizeHardwareSpec,
  type AnyHardwareSpec,
  type BoardSpec,
  type HardwareKind,
  type ModuleSpec,
} from './src/utils/hardwareCatalog';
import {parseDatasheetText} from './src/utils/datasheetParser';
import {fetchAndExtractDatasheetText} from './src/server/datasheetFetch';
import {
  createChallengeRecord,
  formatReadmeComment,
  formatVerifyDirective,
  generateProjectOwnerToken,
  hashProjectOwnerToken,
  sanitizeSubmissionForPublic,
  toPublicOwnership,
  validateChallengeBinding,
  verifyProjectOwnerToken,
  VERIFY_FILE_PATH,
  type ClaimChallengeRecord,
  type ProjectOwnerAuthStore,
} from './src/utils/ownershipUtils';
import {verifyGitHubRepositoryOwnership, type FetchLike} from './src/server/githubVerify';
import {
  computeSha256Hex,
  MAX_CHECKSUM_FILE_BYTES,
  MAX_FIRMWARE_BYTES,
  normalizeSha256,
  parseChecksumsFile,
  parseSingleAssetChecksum,
  readStreamWithSizeLimit,
} from './src/utils/integrityUtils';
import {createRateLimiter, RATE_LIMIT_RULES, type RateLimitRule} from './src/server/rateLimiter';
import {securityHeadersMiddleware} from './src/server/securityHeaders';
import {sanitizeImageUrl} from './src/utils/aiRepoUtils';
import {
  runAiRepoInspection,
  type RunAiRepoInspectionParams,
} from './src/server/aiRepoInspector';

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
  projectOwnership: Record<string, ProjectOwnerAuthStore>;
  claimChallenges: Record<string, ClaimChallengeRecord>;
}

export interface CreateAppOptions {
  dataDir?: string;
  skipVite?: boolean;
  isProd?: boolean;
  fetchImpl?: FetchLike;
  envApiKeyOverride?: string;
  rateLimits?: Partial<Record<keyof typeof RATE_LIMIT_RULES, RateLimitRule>>;
  cspMode?: 'report-only' | 'enforce';
  hstsIncludeSubdomains?: boolean;
  frameAncestors?: string;
  disableGithubStoreSync?: boolean;
  aiGenerateJsonOverride?: RunAiRepoInspectionParams['generateJsonImpl'];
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

// Shared GitHub REST headers. Reuses GITHUB_TOKEN when configured so star/stat
// refreshes do not hit the 60 req/h anonymous rate limit.
function getGithubApiHeaders(userAgent: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': userAgent,
  };
  if (GITHUB_STORE_TOKEN) headers.Authorization = `Bearer ${GITHUB_STORE_TOKEN}`;
  return headers;
}

// GitHub Action (update-repo-stats.yml) keeps data/github-stats.json fresh on
// the repo; the server reads that published file so live stats update without
// needing a redeploy.
const GITHUB_STATS_FILE_URL = `https://raw.githubusercontent.com/${GITHUB_STORE_REPO}/${GITHUB_STORE_BRANCH}/data/github-stats.json`;
const GITHUB_STATS_REMOTE_TTL_MS = 60_000;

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
  const projectOwnership: Record<string, ProjectOwnerAuthStore> = {};
  if (raw.projectOwnership && typeof raw.projectOwnership === 'object') {
    for (const [key, val] of Object.entries(raw.projectOwnership)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof val.salt === 'string' &&
        typeof val.hash === 'string' &&
        typeof val.verifiedRepo === 'string'
      ) {
        projectOwnership[key] = {
          salt: val.salt,
          hash: val.hash,
          tokenHint: typeof val.tokenHint === 'string' ? val.tokenHint : '****',
          claimedAt: typeof val.claimedAt === 'string' ? val.claimedAt : new Date().toISOString(),
          verifiedRepo: val.verifiedRepo,
          verifiedVia: val.verifiedVia === 'readme' ? 'readme' : 'dotfile',
        };
      }
    }
  }
  const claimChallenges: Record<string, ClaimChallengeRecord> = {};
  const nowMs = Date.now();
  if (raw.claimChallenges && typeof raw.claimChallenges === 'object') {
    for (const [key, val] of Object.entries(raw.claimChallenges)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof val.id === 'string' &&
        typeof val.projectId === 'string' &&
        typeof val.repo === 'string' &&
        typeof val.challenge === 'string' &&
        typeof val.expiresAt === 'string' &&
        !val.usedAt &&
        Date.parse(val.expiresAt) > nowMs
      ) {
        claimChallenges[key] = {
          id: val.id,
          projectId: val.projectId,
          repo: val.repo,
          challenge: val.challenge,
          createdAt: typeof val.createdAt === 'string' ? val.createdAt : new Date().toISOString(),
          expiresAt: val.expiresAt,
        };
      }
    }
  }
  return {
    repoStats: raw.repoStats && typeof raw.repoStats === 'object' ? raw.repoStats : {},
    submissions: Array.isArray(raw.submissions) ? raw.submissions : [...DEFAULT_SUBMISSIONS],
    githubStats,
    analytics: normalizeAnalyticsStore(raw.analytics),
    apiAuth,
    projectOwnership,
    claimChallenges,
  };
}

function loadHubStore(storePath = STORE_PATH): HubStore {
  try {
    if (fs.existsSync(storePath)) {
      const raw = JSON.parse(fs.readFileSync(storePath, 'utf-8')) as Partial<HubStore>;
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
    projectOwnership: {},
    claimChallenges: {},
  };
}

function writeLocalHubStore(store: HubStore, dataDir = DATA_DIR, storePath = STORE_PATH): void {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, {recursive: true});
    }
    const tmpPath = `${storePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, storePath);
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
    // Never mirror pending plaintext ownership verification challenges to a remote GitHub repo.
    const {claimChallenges: _omitChallenges, ...syncPayload} = store;
    const content = Buffer.from(JSON.stringify(syncPayload, null, 2), 'utf-8').toString('base64');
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
        lastSyncedSnapshot = JSON.stringify({...store, claimChallenges: {}});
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
  if (JSON.stringify({...store, claimChallenges: {}}) === lastSyncedSnapshot) return;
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

async function fetchGitHubRelease(repo: string, id: string, fetchImpl: FetchLike = fetch) {
  const apiRes = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ESPHub-WebSerial-Flasher',
    },
    redirect: 'error',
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
      digest?: string | null;
    }>;
  };

  const allAssets = data.assets ?? [];

  // Best-effort lookup of release checksum files (SHA256SUMS / *.sha256)
  const checksumMap: Record<string, string> = {};
  const checksumCandidates = allAssets
    .filter(
      (a) =>
        a.size > 0 &&
        a.size <= MAX_CHECKSUM_FILE_BYTES &&
        (/^(sha256sums|checksums)(\.txt)?$/i.test(a.name) || /\.sha256(sum)?$/i.test(a.name)),
    )
    .slice(0, 6);

  for (const csAsset of checksumCandidates) {
    const parsedUrl = isAllowedDownloadUrl(csAsset.browser_download_url);
    if (!parsedUrl) continue;
    try {
      const csRes = await fetchSafeGitHubDownload(parsedUrl, MAX_CHECKSUM_FILE_BYTES, fetchImpl);
      if (!csRes.ok) continue;
      const text = new TextDecoder().decode(csRes.bytes);
      const parsed = parseChecksumsFile(text);
      for (const [k, v] of Object.entries(parsed)) {
        checksumMap[k] = v;
      }
      if (/\.sha256(sum)?$/i.test(csAsset.name) && Object.keys(parsed).length === 0) {
        const baseName = csAsset.name.replace(/\.sha256(sum)?$/i, '').toLowerCase();
        const single = parseSingleAssetChecksum(text, baseName);
        if (single && baseName) checksumMap[baseName] = single;
      }
    } catch {
      // Ignore unreachable checksum asset; asset stays explicitly marked unverified
    }
  }

  const signedManifestAsset = allAssets.find((a) =>
    /^esphub-manifest\.sig\.json$/i.test(a.name),
  );

  const binAssets = allAssets
    .filter((asset) => /\.(bin|zip)$/i.test(asset.name))
    .slice(0, 60)
    .map((asset) => {
      const githubDigest = normalizeSha256(asset.digest);
      const fileDigest = checksumMap[asset.name.toLowerCase()] ?? null;
      const sha256 = githubDigest ?? fileDigest;
      const checksumSource: 'github-digest' | 'checksum-file' | 'none' = githubDigest
        ? 'github-digest'
        : fileDigest
          ? 'checksum-file'
          : 'none';
      return {
        name: asset.name,
        size: asset.size,
        downloadUrl: asset.browser_download_url,
        isBinary: /\.bin$/i.test(asset.name),
        sha256,
        checksumSource,
      };
    });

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
    signedManifestUrl: signedManifestAsset?.browser_download_url ?? null,
    integrityNote:
      'SHA-256 verifies downloaded byte integrity against release metadata; it does not cryptographically authenticate the publisher unless a signed manifest is also verified.',
  };

  return {ok: true as const, payload};
}

/**
 * Fetches an allowlisted HTTPS GitHub download URL with manual hop-by-hop redirect
 * host validation (SSRF defense) and streaming byte limit enforcement.
 */
async function fetchSafeGitHubDownload(
  initialUrl: URL,
  maxBytes: number,
  fetchImpl: FetchLike = fetch,
): Promise<
  | {ok: true; bytes: Uint8Array; finalUrl: string; contentLength: number | null}
  | {ok: false; status: number; error: string}
> {
  let currentUrl = initialUrl;
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (currentUrl.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(currentUrl.hostname)) {
      return {ok: false, status: 403, error: 'Disallowed download host.'};
    }

    const res = await fetchImpl(currentUrl.toString(), {
      headers: {'User-Agent': 'ESPHub-WebSerial-Flasher'},
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });

    if (res.status >= 300 && res.status < 400) {
      if (hop === maxRedirects) {
        return {ok: false, status: 502, error: 'Too many redirects while downloading firmware.'};
      }
      const location = res.headers.get('location');
      if (!location) {
        return {ok: false, status: 502, error: 'Redirect missing location header.'};
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, currentUrl);
      } catch {
        return {ok: false, status: 403, error: 'Invalid redirect URL.'};
      }
      if (nextUrl.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(nextUrl.hostname)) {
        return {ok: false, status: 403, error: 'Unexpected redirect host.'};
      }
      currentUrl = nextUrl;
      continue;
    }

    if (!res.ok) {
      return {ok: false, status: res.status, error: `Download failed (${res.status})`};
    }

    const declaredRaw = res.headers.get('content-length');
    const declaredLen = declaredRaw !== null ? Number(declaredRaw) : null;
    if (declaredLen !== null && Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Firmware binary exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit`,
      };
    }

    const expectedLen =
      declaredLen !== null && Number.isFinite(declaredLen) && declaredLen > 0
        ? declaredLen
        : null;

    if (res.body) {
      const streamRes = await readStreamWithSizeLimit(res.body, maxBytes, expectedLen);
      if (!streamRes.ok) {
        return {
          ok: false,
          status: streamRes.code === 'too_large' ? 413 : 502,
          error: streamRes.error,
        };
      }
      return {
        ok: true,
        bytes: streamRes.bytes,
        finalUrl: currentUrl.toString(),
        contentLength: streamRes.bytes.byteLength,
      };
    }

    // Fallback when a mock Response provides arrayBuffer() without a ReadableStream body
    const rawBuf = new Uint8Array(await res.arrayBuffer());
    if (rawBuf.byteLength === 0) {
      return {ok: false, status: 502, error: 'Downloaded firmware file is empty.'};
    }
    if (rawBuf.byteLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Firmware binary exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit`,
      };
    }
    if (expectedLen !== null && rawBuf.byteLength !== expectedLen) {
      return {
        ok: false,
        status: 502,
        error: `Incomplete download: received ${rawBuf.byteLength} bytes, expected ${expectedLen} bytes.`,
      };
    }
    return {
      ok: true,
      bytes: rawBuf,
      finalUrl: currentUrl.toString(),
      contentLength: rawBuf.byteLength,
    };
  }

  return {ok: false, status: 502, error: 'Download redirect limit reached.'};
}

function compressionMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const accept = String(req.headers['accept-encoding'] || '');
    const supportsBr = /\bbr\b/.test(accept);
    const supportsGzip = /\bgzip\b/.test(accept);
    if (!supportsBr && !supportsGzip) {
      next();
      return;
    }

    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    let chunks: Buffer[] = [];
    let totalLength = 0;

    const toBuffer = (chunk: unknown, encoding?: unknown): Buffer => {
      if (Buffer.isBuffer(chunk)) return chunk;
      const enc = typeof encoding === 'string' ? (encoding as BufferEncoding) : undefined;
      return Buffer.from(typeof chunk === 'string' ? chunk : String(chunk), enc);
    };

    const isCompressibleType = (): boolean => {
      if (res.getHeader('content-encoding')) return false;
      const type = String(res.getHeader('content-type') || '').toLowerCase();
      return /^(text\/|application\/(javascript|json|xml|manifest\+json|rss\+xml)|image\/svg\+xml)/.test(type);
    };

    (res as unknown as {write: (...args: unknown[]) => boolean}).write = function (
      chunk: unknown,
      encoding?: unknown,
      callback?: unknown,
    ): boolean {
      if (chunk === undefined || chunk === null) return true;
      chunks.push(toBuffer(chunk, encoding));
      totalLength += chunks[chunks.length - 1].length;
      const cb = typeof encoding === 'function' ? encoding : callback;
      if (typeof cb === 'function') (cb as () => void)();
      return true;
    };

    (res as unknown as {end: (...args: unknown[]) => Response}).end = function (
      chunk?: unknown,
      encoding?: unknown,
      callback?: unknown,
    ): Response {
      if (typeof chunk === 'function') {
        callback = chunk;
        chunk = undefined;
      }
      if (typeof encoding === 'function') {
        callback = encoding;
        encoding = undefined;
      }
      if (chunk !== undefined && chunk !== null) {
        const buf = toBuffer(chunk, encoding);
        chunks.push(buf);
        totalLength += buf.length;
      }
      const status = res.statusCode;
      const noBody = status === 204 || status === 304 || req.method === 'HEAD';
      if (noBody || !isCompressibleType() || totalLength < 1024) {
        if (!noBody && !res.getHeader('content-length')) {
          res.setHeader('Content-Length', String(totalLength));
        }
        if (chunks.length > 0) originalWrite(Buffer.concat(chunks));
        return originalEnd(callback as never);
      }
      const raw = Buffer.concat(chunks);
      let out: Buffer;
      let encodingName: string;
      if (supportsBr) {
        out = zlib.brotliCompressSync(raw, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
          },
        });
        encodingName = 'br';
      } else {
        out = zlib.gzipSync(raw, {level: 6});
        encodingName = 'gzip';
      }
      const vary = res.getHeader('Vary');
      if (!vary) res.setHeader('Vary', 'Accept-Encoding');
      else if (!String(vary).toLowerCase().includes('accept-encoding')) {
        res.setHeader('Vary', `${vary}, Accept-Encoding`);
      }
      res.setHeader('Content-Encoding', encodingName);
      res.setHeader('Content-Length', String(out.length));
      originalWrite(out);
      return originalEnd(callback as never);
    };

    next();
  };
}

export async function createApp(options: CreateAppOptions = {}) {
  const dataDir = options.dataDir ?? DATA_DIR;
  const storePath = path.join(dataDir, 'hub-store.json');
  const fetchImpl: FetchLike = options.fetchImpl ?? fetch;
  const isProd = options.isProd ?? process.env.NODE_ENV === 'production';
  const limits = {...RATE_LIMIT_RULES, ...(options.rateLimits ?? {})};
  const rateLimiter = createRateLimiter();
  const githubSyncEnabled = !options.disableGithubStoreSync && GITHUB_STORE_ENABLED;

  const getLocalEnvApiKey = (): string =>
    options.envApiKeyOverride !== undefined
      ? options.envApiKeyOverride.trim()
      : getEnvApiKey();

  const persistStore = (store: HubStore): void => {
    writeLocalHubStore(store, dataDir, storePath);
    if (!options.disableGithubStoreSync) {
      scheduleRemoteHubStoreSync(store);
    }
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(compressionMiddleware());
  app.use(
    securityHeadersMiddleware({
      isProd,
      cspMode: options.cspMode,
      hstsIncludeSubdomains: options.hstsIncludeSubdomains,
      frameAncestors: options.frameAncestors,
    }),
  );
  app.use(express.json({limit: '128kb'}));

  let hubStore = loadHubStore(storePath);
  if (githubSyncEnabled) {
    const remoteStore = await fetchRemoteHubStore();
    if (remoteStore) {
      hubStore = remoteStore;
      writeLocalHubStore(hubStore, dataDir, storePath);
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

  function getEnrichedSubmissions() {
    const images = loadCommunityImages();
    const ghStats = getGithubStats();
    return hubStore.submissions.map((item) => {
      const gh = ghStats[item.repo.toLowerCase()];
      const withImage = item.imageUrl
        ? item
        : images[item.repo.toLowerCase()]
          ? {...item, imageUrl: images[item.repo.toLowerCase()]}
          : item;
      const enriched = gh
        ? {...withImage, stars: gh.stars, forks: gh.forks}
        : withImage;
      const ownerRecord =
        hubStore.projectOwnership[enriched.id] ??
        hubStore.projectOwnership[slugifyRepoId(enriched.repo)] ??
        null;
      return sanitizeSubmissionForPublic(
        enriched as unknown as Record<string, unknown>,
        ownerRecord,
      ) as unknown as StoredSubmission;
    });
  }

  let remoteGithubStats: Record<string, GitHubRepoStats> = {};
  let remoteGithubStatsFetchedAt = 0;
  let remoteGithubStatsInFlight: Promise<void> | null = null;

  async function refreshRemoteGithubStats(force = false): Promise<void> {
    if (
      !force &&
      remoteGithubStatsFetchedAt > 0 &&
      Date.now() - remoteGithubStatsFetchedAt < GITHUB_STATS_REMOTE_TTL_MS
    ) {
      return;
    }
    if (remoteGithubStatsInFlight) return remoteGithubStatsInFlight;
    remoteGithubStatsInFlight = (async () => {
      try {
        const res = await fetchImpl(GITHUB_STATS_FILE_URL, {
          headers: {'User-Agent': 'ESPHub-Stats-Sync'},
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const raw = (await res.json()) as unknown;
          remoteGithubStats = normalizeGithubStatsMap(raw);
        }
      } catch {
        // Keep the previous stats if the stats file is unreachable.
      } finally {
        remoteGithubStatsFetchedAt = Date.now();
        remoteGithubStatsInFlight = null;
      }
    })();
    return remoteGithubStatsInFlight;
  }

  function getGithubStats(): Record<string, GitHubRepoStats> {
    // Precedence: bundled github-stats.json (deploy-time snapshot) < add-time
    // runtime stats in hub-store.json < published stats file updated by the
    // scheduled GitHub Action.
    return {...loadGithubStatsFile(), ...hubStore.githubStats, ...remoteGithubStats};
  }

  await refreshRemoteGithubStats(true).catch(() => {});

  function applyGithubRepoStats(slug: string, stats: GitHubRepoStats): boolean {
    const key = slug.toLowerCase();
    let changed = false;
    const prev = hubStore.githubStats[key];
    if (
      !prev ||
      prev.stars !== stats.stars ||
      prev.forks !== stats.forks ||
      prev.updatedAt !== stats.updatedAt
    ) {
      hubStore.githubStats[key] = stats;
      changed = true;
    }
    for (const sub of hubStore.submissions) {
      if (sub.repo.toLowerCase() === key) {
        if (sub.stars !== stats.stars) {
          sub.stars = stats.stars;
          changed = true;
        }
        if (sub.forks !== stats.forks) {
          sub.forks = stats.forks;
          changed = true;
        }
      }
    }
    return changed;
  }

  async function fetchGithubRepoStats(slug: string): Promise<GitHubRepoStats | null> {
    try {
      const res = await fetchImpl(`https://api.github.com/repos/${slug}`, {
        headers: getGithubApiHeaders('ESPHub-Stats-Refresher'),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        stargazers_count?: number;
        forks_count?: number;
        pushed_at?: string;
      };
      if (typeof data.stargazers_count !== 'number') return null;
      return {
        stars: Math.max(0, Number(data.stargazers_count) || 0),
        forks: Math.max(0, Number(data.forks_count) || 0),
        updatedAt: typeof data.pushed_at === 'string' ? data.pushed_at.slice(0, 10) : undefined,
      };
    } catch {
      return null;
    }
  }

  function resolveAllowedRepo(id: string): string | null {
    if (REPO_ALLOWLIST[id]) return REPO_ALLOWLIST[id];
    const approved = hubStore.submissions.find(
      (item) => item.status === 'approved' && slugifyRepoId(item.repo) === id,
    );
    return approved ? approved.repo : null;
  }

  function resolveProjectForClaim(idOrSlug: string): {
    projectId: string;
    repo: string;
    submission?: StoredSubmission;
  } | null {
    const trimmed = idOrSlug.trim();
    const low = trimmed.toLowerCase();
    if (REPO_ALLOWLIST[low]) {
      return {projectId: low, repo: REPO_ALLOWLIST[low]};
    }
    const sub = hubStore.submissions.find(
      (item) =>
        item.id.toLowerCase() === low ||
        slugifyRepoId(item.repo) === low ||
        item.repo.toLowerCase() === low,
    );
    if (sub) {
      return {projectId: sub.id, repo: sub.repo, submission: sub};
    }
    return null;
  }

  function getProjectOwnershipRecord(projectId: string, repo?: string): ProjectOwnerAuthStore | null {
    if (hubStore.projectOwnership[projectId]) return hubStore.projectOwnership[projectId];
    if (repo) {
      const slugId = slugifyRepoId(repo);
      if (hubStore.projectOwnership[slugId]) return hubStore.projectOwnership[slugId];
    }
    return null;
  }

  function requestHasValidProjectOwnerToken(
    req: Request,
    projectId: string,
    repo?: string,
  ): boolean {
    const candidate = extractApiKeyFromHeaders(
      req.header('authorization'),
      req.header('x-api-key'),
    );
    if (!candidate) return false;
    const stored = getProjectOwnershipRecord(projectId, repo);
    return verifyProjectOwnerToken(candidate, stored);
  }

  function getAuthSource(): {configured: boolean; source: 'env' | 'claimed' | 'none'; keyHint: string | null} {
    const envKey = getLocalEnvApiKey();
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
    return verifyApiKey(candidate, getLocalEnvApiKey(), hubStore.apiAuth);
  }

  function requireApiKey(req: Request, res: Response, next: NextFunction): void {
    const authStatus = getAuthSource();
    if (!authStatus.configured) {
      res.status(503).json({
        error: 'Global admin key is not configured. Set ESPHUB_API_KEY in server environment secrets.',
      });
      return;
    }
    if (!requestHasValidApiKey(req)) {
      res.status(401).json({
        error: 'Global admin API key required. Project-owner tokens cannot access global admin endpoints.',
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
      fetchImpl(`https://api.github.com/repos/${slug}`, {
        headers: getGithubApiHeaders('ESPHub-WebSerial-Flasher'),
        signal: AbortSignal.timeout(7000),
      }),
      fetchImpl(`https://api.github.com/repos/${slug}/releases/latest`, {
        headers: getGithubApiHeaders('ESPHub-WebSerial-Flasher'),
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

  function currentHubStatePayload(): HubStatePayload {
    return {
      repoStats: getMergedRepoStats(),
      githubStats: getGithubStats(),
      submissions: getEnrichedSubmissions(),
    } as unknown as HubStatePayload;
  }

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        '',
        `Sitemap: ${SITE_URL}/sitemap.xml`,
        '',
      ].join('\n'),
    );
  });

  app.get('/sitemap.xml', (_req, res) => {
    const catalog = buildServerCatalog(currentHubStatePayload());
    const xmlEscape = (value: string) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const urlEntry = (loc: string, lastmod: string | undefined, priority: string) =>
      [
        '  <url>',
        `    <loc>${xmlEscape(loc)}</loc>`,
        ...(lastmod ? [`    <lastmod>${xmlEscape(lastmod)}</lastmod>`] : []),
        '    <changefreq>weekly</changefreq>',
        `    <priority>${priority}</priority>`,
        '  </url>',
      ].join('\n');
    const urls = [
      urlEntry(`${SITE_URL}/`, undefined, '1.0'),
      ...catalog.map((fw) =>
        urlEntry(
          `${SITE_URL}/repo/${encodeURIComponent(fw.id)}`,
          fw.lastUpdated && /^\d{4}-\d{2}-\d{2}/.test(fw.lastUpdated)
            ? fw.lastUpdated.slice(0, 10)
            : undefined,
          '0.8',
        ),
      ),
    ];
    res
      .type('application/xml')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join(
          '\n',
        )}\n</urlset>\n`,
      );
  });

  app.get('/manifest.webmanifest', (_req, res) => {
    const manifest = {
      name: 'ESPHub — ESP32 Web Serial Flasher & Emulator',
      short_name: 'ESPHub',
      description:
        'Flash, emulate and compare ESP32 firmware from your browser with Web Serial, guided installs and a live catalog of community projects.',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#030d10',
      theme_color: '#030d10',
      categories: ['developer', 'utilities'],
      icons: [
        {src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
        {src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any'},
        {src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
      ],
      screenshots: [
        {
          src: '/screenshots/home-desktop.jpg',
          sizes: '1280x800',
          type: 'image/jpeg',
          form_factor: 'wide',
          label: 'ESPHub firmware catalog and selected repo dossier',
        },
        {
          src: '/screenshots/guide-desktop.jpg',
          sizes: '1280x800',
          type: 'image/jpeg',
          form_factor: 'wide',
          label: 'Step-by-step ESP32 firmware guide with hardware requirements',
        },
        {
          src: '/screenshots/home-mobile.jpg',
          sizes: '390x844',
          type: 'image/jpeg',
          form_factor: 'narrow',
          label: 'ESPHub mobile firmware selector',
        },
      ],
    };
    res.type('application/manifest+json').send(JSON.stringify(manifest, null, 2));
  });

  app.get('/api/hub/state', async (_req, res) => {
    await refreshRemoteGithubStats();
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

  // Insecure anonymous global admin claiming is permanently disabled.
  // Global admin credentials must be configured server-side via ESPHUB_API_KEY.
  // Individual project owners verify ownership via GitHub repository challenges.
  app.post('/api/v1/auth/claim', (_req, res) => {
    res.status(403).json({
      error:
        'Anonymous claiming of global admin access has been disabled. Configure ESPHUB_API_KEY on the server for global administration, or claim your individual project via GitHub verification (/api/hub/projects/:id/claim/challenge).',
    });
  });

  app.post('/api/v1/auth/rotate', requireApiKey, (req, res) => {
    const envKey = getLocalEnvApiKey();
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
    persistStore(hubStore);
    res.json({
      apiKey: plainKey,
      keyHint: hubStore.apiAuth.keyHint,
      source: 'claimed',
      message: 'API key rotated. Update your clients with this new key.',
    });
  });

  // ---- Project Ownership Verification (GitHub Repository Proof) ----
  app.get('/api/hub/projects/:id/ownership', (req, res) => {
    const target = resolveProjectForClaim(req.params.id);
    if (!target) {
      res.status(404).json({error: 'Project not found.'});
      return;
    }
    const ownerRecord = getProjectOwnershipRecord(target.projectId, target.repo);
    res.json({
      projectId: target.projectId,
      repo: target.repo,
      ...toPublicOwnership(ownerRecord),
    });
  });

  app.post(
    '/api/hub/projects/:id/claim/challenge',
    rateLimiter.middleware(limits.claimChallenge),
    (req, res) => {
      const target = resolveProjectForClaim(req.params.id);
      if (!target) {
        res.status(404).json({error: 'Project not found.'});
        return;
      }

      // Reject attempts to bind a challenge to an arbitrary or mismatched repo.
      const requestedRepo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
      if (requestedRepo && requestedRepo.toLowerCase() !== target.repo.toLowerCase()) {
        res.status(400).json({
          error: `Challenge must be bound to this project's canonical GitHub repository (${target.repo}).`,
        });
        return;
      }

      // Prune expired or used challenges opportunistically.
      const nowMs = Date.now();
      for (const [k, rec] of Object.entries(hubStore.claimChallenges)) {
        if (rec.usedAt || Date.parse(rec.expiresAt) <= nowMs) {
          delete hubStore.claimChallenges[k];
        }
      }

      const challenge = createChallengeRecord(target.projectId, target.repo, nowMs);
      hubStore.claimChallenges[challenge.id] = challenge;
      persistStore(hubStore);

      res.status(201).json({
        challengeId: challenge.id,
        projectId: target.projectId,
        repo: target.repo,
        challenge: challenge.challenge,
        filePath: VERIFY_FILE_PATH,
        directive: formatVerifyDirective(challenge.challenge),
        readmeSnippet: formatReadmeComment(challenge.challenge),
        expiresAt: challenge.expiresAt,
        instructions: [
          `Option 1: Add a file named "${VERIFY_FILE_PATH}" to the default branch of ${target.repo} containing: ${formatVerifyDirective(challenge.challenge)}`,
          `Option 2: Add this HTML comment to README.md on the default branch of ${target.repo}: ${formatReadmeComment(challenge.challenge)}`,
          'Commit and push the change, then click Verify Repository within 24 hours.',
        ],
      });
    },
  );

  app.post(
    '/api/hub/projects/:id/claim/verify',
    rateLimiter.middleware(limits.claimVerify),
    async (req, res) => {
      const target = resolveProjectForClaim(req.params.id);
      if (!target) {
        res.status(404).json({error: 'Project not found.'});
        return;
      }

      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
      if (!challengeId) {
        res.status(400).json({error: 'challengeId is required.'});
        return;
      }

      const record = hubStore.claimChallenges[challengeId];
      const binding = validateChallengeBinding(record, target.projectId, target.repo);
      if (!binding.ok) {
        const status =
          binding.code === 'not_found'
            ? 404
            : binding.code === 'expired'
              ? 410
              : binding.code === 'already_used'
                ? 409
                : 400;
        res.status(status).json({error: binding.error});
        return;
      }

      const check = await verifyGitHubRepositoryOwnership({
        canonicalRepo: target.repo,
        challenge: record.challenge,
        fetchImpl,
      });

      if (!check.verified) {
        res.status(403).json({
          claimed: false,
          error: check.reason,
        });
        return;
      }

      // Re-check single-use state after the async GitHub fetch to prevent replay races.
      const latestRecord = hubStore.claimChallenges[challengeId];
      if (!latestRecord || latestRecord.usedAt) {
        res.status(409).json({
          error: 'This verification challenge has already been used.',
        });
        return;
      }

      // Atomically consume the challenge and invalidate any other open challenges for this project.
      const nowIso = new Date().toISOString();
      latestRecord.usedAt = nowIso;
      for (const [k, rec] of Object.entries(hubStore.claimChallenges)) {
        if (rec.projectId.toLowerCase() === target.projectId.toLowerCase() && k !== challengeId) {
          delete hubStore.claimChallenges[k];
        }
      }

      // Issue a fresh project-specific owner token (displayed once; only scrypt hash stored).
      const ownerToken = generateProjectOwnerToken();
      const authRecord = hashProjectOwnerToken(ownerToken, {
        verifiedRepo: check.canonicalRepo ?? target.repo,
        verifiedVia: check.verifiedVia ?? 'dotfile',
        claimedAt: nowIso,
      });
      hubStore.projectOwnership[target.projectId] = authRecord;
      persistStore(hubStore);

      res.status(200).json({
        claimed: true,
        projectId: target.projectId,
        repo: authRecord.verifiedRepo,
        verifiedVia: authRecord.verifiedVia,
        claimedAt: authRecord.claimedAt,
        ownerToken,
        tokenHint: authRecord.tokenHint,
        message:
          'Repository verified. Save this project owner token now — only its hash is stored on the server. It grants access only to this project, not global administration. If lost, re-verify your repository.',
      });
    },
  );

  // ---- API v1 Visit & New-User Tracking (ephemeral HMAC rate limiting; no raw IP stored) ----
  app.post('/api/v1/track', rateLimiter.middleware(limits.track), (req, res) => {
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
    persistStore(hubStore);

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
  app.get('/api/v1/repos', async (req, res) => {
    await refreshRemoteGithubStats();
    const statusFilter = String(req.query.status ?? 'all').toLowerCase();
    const mergedRepoStats = getMergedRepoStats();
    const ghStats = getGithubStats();
    const builtIn = Object.entries(REPO_ALLOWLIST).map(([id, repo]) => {
      const gh = ghStats[repo.toLowerCase()];
      return {
        id,
        repo,
        repoUrl: `https://github.com/${repo}`,
        source: 'built-in' as const,
        status: 'approved' as const,
        stars: gh?.stars ?? null,
        forks: gh?.forks ?? null,
        stats: {
          visits: hubStore.analytics.repoTraffic[id]?.visits ?? 0,
          uniqueUsers: hubStore.analytics.repoTraffic[id]?.uniqueHashes.length ?? 0,
          installs: mergedRepoStats[id]?.installs ?? 0,
          votes: mergedRepoStats[id]?.votes ?? 0,
        },
      };
    });

    const community = getEnrichedSubmissions()
      .filter((item) => statusFilter === 'all' || item.status === statusFilter)
      .map((item) => {
        const fwId = slugifyRepoId(item.repo);
        const gh = ghStats[item.repo.toLowerCase()];
        return {
          ...item,
          fwId,
          source: 'community' as const,
          stars: gh?.stars ?? item.stars ?? null,
          forks: gh?.forks ?? null,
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
          forks: number;
          updatedAt: string;
          license: string | null;
          latestTag: string | null;
          hasMergedBin: boolean;
          detectedChips: string[];
        }
      | null = null;

    // Always query GitHub on create/update (unless explicitly disabled) so the
    // live star/fork count is fetched instead of trusting caller-provided numbers.
    if (input.fetchGithub) {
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
    if (ghData) {
      applyGithubRepoStats(canonicalSlug, {
        stars: ghData.stars,
        forks: ghData.forks ?? 0,
        updatedAt: ghData.updatedAt ? ghData.updatedAt.slice(0, 10) : today,
      });
    }
    if (existing) {
      existing.name = repoName;
      existing.tagline = finalTagline;
      existing.category = input.category;
      existing.chips = finalChips;
      existing.defaultOffset = input.defaultOffset;
      existing.defaultBaud = input.defaultBaud;
      existing.hasReleaseBin = input.hasReleaseBin ?? ghData?.hasMergedBin ?? existing.hasReleaseBin;
      existing.latestTag = input.latestTag ?? ghData?.latestTag ?? existing.latestTag;
      existing.stars = ghData?.stars ?? input.stars ?? existing.stars;
      existing.forks = ghData?.forks ?? existing.forks;
      existing.license = input.license ?? ghData?.license ?? existing.license;
      if (input.notes) existing.notes = input.notes;
      existing.status = input.status;
      if (input.status === 'approved' && !existing.approvedAt) {
        existing.approvedAt = today;
      }
      persistStore(hubStore);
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
      stars: ghData?.stars ?? input.stars ?? undefined,
      forks: ghData?.forks ?? undefined,
      license: input.license ?? ghData?.license ?? undefined,
      submitterHandle: input.submitterHandle,
      notes: input.notes,
      votes: 1,
      status: input.status,
      createdAt: today,
      approvedAt: input.status === 'approved' ? today : undefined,
    };

    hubStore.submissions.unshift(created);
    persistStore(hubStore);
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
    if (typeof body.imageUrl === 'string') {
      const safeImage = sanitizeImageUrl(body.imageUrl);
      if (safeImage) sub.imageUrl = safeImage;
    }
    if (body.status === 'approved' || body.status === 'pending') {
      sub.status = body.status;
      if (body.status === 'approved' && !sub.approvedAt) {
        sub.approvedAt = new Date().toISOString().slice(0, 10);
      }
    }

    persistStore(hubStore);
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
    persistStore(hubStore);
    res.json({
      action: 'deleted',
      id: sub.id,
      repo: sub.repo,
      analytics: buildAnalyticsSummary(hubStore.analytics, 14),
    });
  });

  app.get('/api/hub/inspect', rateLimiter.middleware(limits.inspect), async (req, res) => {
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

  // Safe generated SVG cover route (strict filename allowlist + path confinement + script-free CSP)
  const generatedCoversDir = path.resolve(dataDir, 'generated-covers');
  app.get('/api/hub/covers/:filename', (req, res) => {
    const filename = String(req.params.filename ?? '').trim();
    if (!/^[a-z0-9][a-z0-9-]{0,80}\.svg$/.test(filename)) {
      res.status(400).json({error: 'Invalid cover filename.'});
      return;
    }
    const resolved = path.resolve(generatedCoversDir, filename);
    if (!resolved.startsWith(generatedCoversDir + path.sep)) {
      res.status(403).json({error: 'Access denied.'});
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({error: 'Cover image not found.'});
      return;
    }
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(fs.readFileSync(resolved, 'utf-8'));
  });

  // Owner-only AI repository analyzer: reads repo, populates metadata/guide, generates cover SVG if needed,
  // and auto-creates missing ESP32 boards & sensors/modules in the Studio hardware catalog.
  app.post(
    '/api/hub/ai-inspect',
    rateLimiter.middleware(limits.aiInspect),
    requireApiKey,
    async (req, res) => {
      const rawRepo = typeof req.body?.repo === 'string' ? req.body.repo : '';
      const slug = parseRepoSlug(rawRepo);
      if (!slug) {
        res.status(400).json({error: 'Enter a valid GitHub repository URL or owner/repo slug.'});
        return;
      }
      const forceGenerateCover = Boolean(req.body?.forceGenerateCover);

      const customRows = studioDb.listCustomHardware();
      const customBoards: BoardSpec[] = [];
      const customModules: ModuleSpec[] = [];
      for (const row of customRows) {
        try {
          const parsed = sanitizeHardwareSpec(JSON.parse(row.payloadJson));
          if (!parsed) continue;
          if (parsed.kind === 'board') customBoards.push(parsed);
          else customModules.push(parsed);
        } catch {
          // ignore malformed custom hardware row
        }
      }

      const aiRes = await runAiRepoInspection({
        slug,
        forceGenerateCover,
        existingBoards: [...BUILTIN_BOARDS, ...customBoards],
        existingModules: [...BUILTIN_MODULES, ...customModules],
        fetchImpl,
        generateJsonImpl: options.aiGenerateJsonOverride,
      });

      if (!aiRes.ok) {
        res.status(aiRes.status).json({error: aiRes.error});
        return;
      }

      const {result, generatedCoverSvg} = aiRes.output;

      if (generatedCoverSvg && /^[a-z0-9][a-z0-9-]{0,80}\.svg$/.test(generatedCoverSvg.filename)) {
        try {
          if (!fs.existsSync(generatedCoversDir)) {
            fs.mkdirSync(generatedCoversDir, {recursive: true});
          }
          const targetPath = path.resolve(generatedCoversDir, generatedCoverSvg.filename);
          if (targetPath.startsWith(generatedCoversDir + path.sep)) {
            fs.writeFileSync(targetPath, generatedCoverSvg.svg, 'utf-8');
          }
        } catch (err) {
          console.warn('Could not persist generated cover SVG:', err);
          result.imageUrl = null;
          result.coverSource = 'none';
        }
      }

      for (const board of result.createdBoards) {
        try {
          studioDb.upsertCustomHardware({
            id: board.id,
            kind: board.kind,
            name: board.name,
            payloadJson: JSON.stringify(board, null, 2),
          });
        } catch (err) {
          console.warn(`Could not save generated board ${board.id}:`, err);
        }
      }

      for (const mod of result.createdModules) {
        try {
          studioDb.upsertCustomHardware({
            id: mod.id,
            kind: mod.kind,
            name: mod.name,
            payloadJson: JSON.stringify(mod, null, 2),
          });
        } catch (err) {
          console.warn(`Could not save generated module ${mod.id}:`, err);
        }
      }

      res.json(result);
    },
  );

  app.post('/api/hub/repos/:id/vote', rateLimiter.middleware(limits.vote), (req, res) => {
    const id = req.params.id;
    if (!id || id.length > 100 || !/^[a-z0-9-]+$/.test(id)) {
      res.status(400).json({error: 'Invalid repo id'});
      return;
    }
    const rawDelta = req.body?.delta;
    if (rawDelta !== undefined && rawDelta !== 1 && rawDelta !== -1) {
      res.status(400).json({error: 'delta must be 1 or -1.'});
      return;
    }
    const delta = rawDelta === -1 ? -1 : 1;
    const current = hubStore.repoStats[id] ?? {installs: 0, votes: 0};
    const nextVotes = Math.max(0, current.votes + delta);
    hubStore.repoStats[id] = {installs: current.installs, votes: nextVotes};
    persistStore(hubStore);
    res.json({id, stats: hubStore.repoStats[id]});
  });

  app.post('/api/hub/repos/:id/install', rateLimiter.middleware(limits.install), (req, res) => {
    const id = req.params.id;
    if (!id || id.length > 100 || !/^[a-z0-9-]+$/.test(id)) {
      res.status(400).json({error: 'Invalid repo id'});
      return;
    }
    const current = hubStore.repoStats[id] ?? {installs: 0, votes: 0};
    hubStore.repoStats[id] = {installs: current.installs + 1, votes: current.votes};
    persistStore(hubStore);
    res.json({id, stats: hubStore.repoStats[id]});
  });

  app.post('/api/hub/requests', rateLimiter.middleware(limits.submit), (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({error: 'Request body must be a JSON object.'});
      return;
    }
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
          'Only global admin credentials can publish a submission immediately. Provide ESPHUB_API_KEY, or submit to the pending queue for review.',
      });
      return;
    }
    const approveImmediately = wantsImmediatePublish;
    const dossier = sanitizeCustomDossier(body.dossier);
    const safeImageUrl = sanitizeImageUrl(body.imageUrl);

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
      imageUrl: safeImageUrl,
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
    persistStore(hubStore);
    res.status(201).json(
      sanitizeSubmissionForPublic(created as unknown as Record<string, unknown>, null),
    );
  });

  app.patch('/api/hub/requests/:id/guide', (req, res) => {
    const sub = findSubmissionByIdOrSlug(req.params.id);
    if (!sub) {
      res.status(404).json({error: 'Project not found'});
      return;
    }

    const isGlobalAdmin = requestHasValidApiKey(req);
    const isProjectOwner = requestHasValidProjectOwnerToken(req, sub.id, sub.repo);
    if (!isGlobalAdmin && !isProjectOwner) {
      const providedToken = extractApiKeyFromHeaders(
        req.header('authorization'),
        req.header('x-api-key'),
      );
      if (!providedToken) {
        res.status(401).json({
          error:
            'Project owner authorization required. Claim this project via GitHub repository verification and pass Authorization: Bearer <ownerToken>.',
        });
        return;
      }
      res.status(403).json({
        error:
          'This token is not authorized to modify this project. Pass the owner token for this specific project or the global admin key.',
      });
      return;
    }

    const sanitized = sanitizeCustomDossier(req.body?.dossier ?? req.body);
    if (!sanitized) {
      res.status(400).json({error: 'Add at least one explanation field to save.'});
      return;
    }
    sub.dossier = {...(sub.dossier ?? {}), ...sanitized};
    persistStore(hubStore);
    res.json(
      sanitizeSubmissionForPublic(
        sub as unknown as Record<string, unknown>,
        getProjectOwnershipRecord(sub.id, sub.repo),
      ),
    );
  });

  app.post('/api/hub/requests/:id/vote', rateLimiter.middleware(limits.vote), (req, res) => {
    const sub = hubStore.submissions.find((item) => item.id === req.params.id);
    if (!sub) {
      res.status(404).json({error: 'Submission not found'});
      return;
    }
    const rawDelta = req.body?.delta;
    if (rawDelta !== undefined && rawDelta !== 1 && rawDelta !== -1) {
      res.status(400).json({error: 'delta must be 1 or -1.'});
      return;
    }
    const delta = rawDelta === -1 ? -1 : 1;
    sub.votes = Math.max(0, sub.votes + delta);
    persistStore(hubStore);
    res.json(
      sanitizeSubmissionForPublic(
        sub as unknown as Record<string, unknown>,
        getProjectOwnershipRecord(sub.id, sub.repo),
      ),
    );
  });

  app.post('/api/hub/requests/:id/approve', requireApiKey, async (req, res) => {
    const sub = hubStore.submissions.find((item) => item.id === req.params.id);
    if (!sub) {
      res.status(404).json({error: 'Submission not found'});
      return;
    }
    sub.status = 'approved';
    sub.approvedAt = new Date().toISOString().slice(0, 10);
    const stats = await fetchGithubRepoStats(sub.repo);
    if (stats) applyGithubRepoStats(sub.repo, stats);
    persistStore(hubStore);
    res.json(
      sanitizeSubmissionForPublic(
        sub as unknown as Record<string, unknown>,
        getProjectOwnershipRecord(sub.id, sub.repo),
      ),
    );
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
      const result = await fetchGitHubRelease(repo, id, fetchImpl);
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

  app.get('/api/firmware/download', rateLimiter.middleware(limits.firmwareDownload), async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const parsed = isAllowedDownloadUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({error: 'Only HTTPS GitHub release URLs are permitted'});
      return;
    }

    const rawExpectedSha =
      typeof req.query.expectedSha256 === 'string' ? req.query.expectedSha256.trim() : '';
    const expectedSha = rawExpectedSha ? normalizeSha256(rawExpectedSha) : null;
    if (rawExpectedSha && !expectedSha) {
      res.status(400).json({error: 'Invalid expectedSha256 checksum format (expected 64 hex chars).'});
      return;
    }

    try {
      const downloaded = await fetchSafeGitHubDownload(parsed, MAX_FIRMWARE_BYTES, fetchImpl);
      if (!downloaded.ok) {
        res.status(downloaded.status).json({error: downloaded.error});
        return;
      }

      const actualSha256 = await computeSha256Hex(downloaded.bytes);
      if (expectedSha && actualSha256 !== expectedSha) {
        res.status(422).json({
          error: `Firmware SHA-256 checksum mismatch (expected ${expectedSha.slice(0, 12)}…, got ${actualSha256.slice(0, 12)}…).`,
          expectedSha256: expectedSha,
          actualSha256,
        });
        return;
      }

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(downloaded.bytes.byteLength));
      res.setHeader('X-Content-SHA256', actualSha256);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(downloaded.bytes));
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to proxy firmware binary',
      });
    }
  });

  // ---- Studio (Plan 2/3): SQLite dynamic state, GitHub CMS index, verified leaderboards & Signal City rooms ----
  const studioDb = openStudioDb(path.join(dataDir, 'esphub-studio.sqlite'));
  const checkStudioWriteLimit = (req: Request): boolean => {
    const decision = rateLimiter.check(
      req.ip || req.socket?.remoteAddress || 'unknown',
      limits.studioWrite,
    );
    return decision.allowed;
  };
  const safeIdRe = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
  const GITHUB_DATA_REPO = (process.env.GITHUB_DATA_REPO ?? '').trim();
  const GITHUB_APP_CONFIGURED = Boolean(
    process.env.GITHUB_APP_ID?.trim() &&
      process.env.GITHUB_CLIENT_ID?.trim() &&
      process.env.GITHUB_CLIENT_SECRET?.trim(),
  );

  app.get('/api/studio/projects', (_req, res) => {
    const counts = studioDb.getAllProjectCounts();
    const projects = STARTER_PROJECTS.map((bundle) => ({
      id: bundle.manifest.id,
      manifest: bundle.manifest,
      readme: bundle.readme,
      code: bundle.code,
      votes: counts[bundle.manifest.id]?.votes ?? 0,
      installs: counts[bundle.manifest.id]?.installs ?? 0,
    }));
    res.json({
      source: GITHUB_DATA_REPO ? `github:${GITHUB_DATA_REPO}` : 'local-cache',
      projects,
    });
  });

  app.get('/api/studio/projects/:id/bundle', (req, res) => {
    const id = req.params.id;
    const found = STARTER_PROJECTS.find((p) => p.manifest.id === id);
    if (!found) {
      res.status(404).json({error: 'Project not found'});
      return;
    }
    res.json({
      id: found.manifest.id,
      files: buildProjectFolderFiles(found),
    });
  });

  app.post('/api/studio/projects/:id/vote', (req, res) => {
    const id = req.params.id;
    if (!safeIdRe.test(id)) {
      res.status(400).json({error: 'Invalid project id'});
      return;
    }
    if (!checkStudioWriteLimit(req)) {
      res.status(429).json({error: 'Rate limit exceeded — please wait a moment.'});
      return;
    }
    const delta: 1 | -1 = req.body?.delta === -1 ? -1 : 1;
    res.json(studioDb.incrementProjectVote(id, delta));
  });

  app.post('/api/studio/projects/:id/install', rateLimiter.middleware(limits.install), (req, res) => {
    const id = req.params.id;
    if (!safeIdRe.test(id)) {
      res.status(400).json({error: 'Invalid project id'});
      return;
    }
    res.json(studioDb.incrementProjectInstall(id));
  });

  app.get('/api/studio/github/status', async (req, res) => {
    const verify = req.query.verify === '1' || req.query.verify === 'true';
    if (verify) {
      const decision = rateLimiter.check(
        req.ip || req.socket?.remoteAddress || 'unknown',
        limits.studioGithubVerify,
      );
      if (!decision.allowed) {
        res.setHeader('Retry-After', String(decision.retryAfterSec));
        res.status(429).json({error: 'Too many GitHub verification requests. Please wait.'});
        return;
      }
    }
    const base = {
      githubAppConfigured: GITHUB_APP_CONFIGURED,
      dataRepoConfigured: Boolean(GITHUB_DATA_REPO),
      dataRepo: GITHUB_DATA_REPO || null,
      tokenConfigured: GITHUB_STORE_ENABLED,
      storeRepo: GITHUB_STORE_REPO,
      rateLimitHint: '60 req/hr unauthenticated · 5,000 req/hr authenticated · save on button press only',
    };
    if (!verify) {
      res.json(base);
      return;
    }
    if (!GITHUB_STORE_TOKEN) {
      res.json({...base, verification: {tokenValid: false, error: 'No GITHUB_TOKEN or GITHUB_STORE_TOKEN set.'}});
      return;
    }
    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${GITHUB_STORE_TOKEN}`,
      'User-Agent': 'ESPHub-Status-Check',
    };
    try {
      const userRes = await fetch('https://api.github.com/user', {
        headers: ghHeaders,
        signal: AbortSignal.timeout(7000),
      });
      const scopes = userRes.headers.get('x-oauth-scopes') ?? null;
      const rateRemaining = Number(userRes.headers.get('x-ratelimit-remaining') ?? '0');
      const rateLimit = Number(userRes.headers.get('x-ratelimit-limit') ?? '0');
      if (!userRes.ok) {
        const errBody = await userRes.json().catch(() => ({})) as {message?: string};
        res.json({
          ...base,
          verification: {
            tokenValid: false,
            httpStatus: userRes.status,
            error: errBody.message ?? `GitHub returned HTTP ${userRes.status}`,
            rateRemaining,
            rateLimit,
          },
        });
        return;
      }
      const user = (await userRes.json()) as {login?: string};
      const reposToCheck = Array.from(new Set([GITHUB_DATA_REPO, GITHUB_STORE_REPO].filter((r) => Boolean(r) && GITHUB_SLUG_RE.test(r))));
      const repoChecks: Record<string, {ok: boolean; status: number; private?: boolean; push?: boolean; pull?: boolean; error?: string}> = {};
      for (const repo of reposToCheck) {
        const rRes = await fetch(`https://api.github.com/repos/${repo}`, {
          headers: ghHeaders,
          signal: AbortSignal.timeout(7000),
        });
        if (rRes.ok) {
          const info = (await rRes.json()) as {private?: boolean; permissions?: {push?: boolean; pull?: boolean}};
          repoChecks[repo] = {
            ok: true,
            status: rRes.status,
            private: Boolean(info.private),
            pull: Boolean(info.permissions?.pull),
            push: Boolean(info.permissions?.push),
          };
        } else {
          const errBody = (await rRes.json().catch(() => ({}))) as {message?: string};
          repoChecks[repo] = {
            ok: false,
            status: rRes.status,
            error: errBody.message ?? `HTTP ${rRes.status}`,
          };
        }
      }

      // Check App ID / Client ID / Client Secret format safely (no secret values returned!)
      const appId = (process.env.GITHUB_APP_ID ?? '').trim();
      const clientId = (process.env.GITHUB_CLIENT_ID ?? '').trim();
      const clientSecret = (process.env.GITHUB_CLIENT_SECRET ?? '').trim();
      res.json({
        ...base,
        verification: {
          tokenValid: true,
          tokenType: GITHUB_STORE_TOKEN.startsWith('github_pat_')
            ? 'fine-grained-pat'
            : GITHUB_STORE_TOKEN.startsWith('ghp_')
              ? 'classic-pat'
              : GITHUB_STORE_TOKEN.startsWith('gho_')
                ? 'oauth-token'
                : GITHUB_STORE_TOKEN.startsWith('ghs_')
                  ? 'app-installation-token'
                  : 'unknown',
          login: user.login ?? null,
          scopes,
          rateRemaining,
          rateLimit,
          repos: repoChecks,
          appChecks: {
            appIdLooksNumeric: /^\d+$/.test(appId),
            clientIdLooksValid: /^(Iv1\.|Iv2\.|Iv23li|Ov23li)[A-Za-z0-9]+$/.test(clientId),
            clientSecretLength: clientSecret.length,
          },
        },
      });
    } catch (err) {
      res.json({
        ...base,
        verification: {
          tokenValid: false,
          error: err instanceof Error ? err.message : 'GitHub verification request failed.',
        },
      });
    }
  });

  app.post('/api/studio/publish', async (req, res) => {
    if (!checkStudioWriteLimit(req)) {
      res.status(429).json({error: 'Rate limit exceeded — save on button press only.'});
      return;
    }
    const body = (req.body ?? {}) as {manifest?: {id?: unknown; name?: unknown; chip?: unknown}; code?: unknown; readme?: unknown};
    const rawId = typeof body.manifest?.id === 'string' ? body.manifest.id.trim().toLowerCase() : '';
    const projectId = rawId.replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
    if (!projectId || typeof body.code !== 'string' || body.code.length > 80_000) {
      res.status(400).json({error: 'Provide a valid project manifest id and source code (<= 80 KB).'});
      return;
    }
    const targetPath = `projects/${projectId}.json`;
    const record = {
      id: projectId,
      name: typeof body.manifest?.name === 'string' ? body.manifest.name.slice(0, 64) : projectId,
      chip: typeof body.manifest?.chip === 'string' ? body.manifest.chip.slice(0, 16) : 'esp32c3',
      code: body.code,
      readme: typeof body.readme === 'string' ? body.readme.slice(0, 4000) : '',
      submittedAt: new Date().toISOString(),
    };
    const ghToken = (process.env.GITHUB_TOKEN ?? process.env.GITHUB_STORE_TOKEN ?? '').trim();
    if (GITHUB_DATA_REPO && ghToken && GITHUB_SLUG_RE.test(GITHUB_DATA_REPO)) {
      try {
        const content = Buffer.from(JSON.stringify(record, null, 2), 'utf-8').toString('base64');
        const putRes = await fetch(
          `https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${targetPath}`,
          {
            method: 'PUT',
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${ghToken}`,
              'Content-Type': 'application/json',
              'User-Agent': 'ESPHub-Studio-CMS',
            },
            body: JSON.stringify({
              message: `feat(project): publish ${projectId}`,
              content,
            }),
            signal: AbortSignal.timeout(8000),
          },
        );
        if (putRes.ok) {
          res.status(201).json({
            published: true,
            mode: 'github-data-repo',
            path: targetPath,
            repo: GITHUB_DATA_REPO,
          });
          return;
        }
      } catch {
        // Fall through to returning the prepared file manifest
      }
    }
    res.status(200).json({
      published: false,
      mode: 'prepared-pr-file',
      path: targetPath,
      message: 'Configure GITHUB_DATA_REPO and GITHUB_TOKEN to commit directly; copy this file into projects/ in your data repo.',
      fileContent: JSON.stringify(record, null, 2),
    });
  });

  app.get('/api/studio/leaderboard/:levelId', (req, res) => {
    const levelId = req.params.levelId;
    if (!GAME_LEVELS.some((l) => l.id === levelId)) {
      res.status(404).json({error: 'Unknown game level'});
      return;
    }
    res.json({levelId, entries: studioDb.getLeaderboard(levelId, 20)});
  });

  app.post('/api/studio/leaderboard/:levelId', (req, res) => {
    const levelId = req.params.levelId;
    const level = GAME_LEVELS.find((l) => l.id === levelId);
    if (!level) {
      res.status(404).json({error: 'Unknown game level'});
      return;
    }
    if (!checkStudioWriteLimit(req)) {
      res.status(429).json({error: 'Too many submissions — try again in a minute.'});
      return;
    }
    const handle = String(req.body?.handle ?? 'maker').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'maker';
    const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 40_000) : '';
    const peerCode = typeof req.body?.peerCode === 'string' ? req.body.peerCode.slice(0, 40_000) : '';
    if (!code) {
      res.status(400).json({error: 'Code is required for server-side replay verification.'});
      return;
    }
    // Re-run replay deterministically on the server so browser grading cannot be cheated.
    const grade =
      level.id === 'signal-city'
        ? runSignalCityPair(code, peerCode || level.solutionCode).grade
        : runAndGradeGame(level, code).grade;

    if (!grade.passed) {
      res.status(422).json({
        verified: false,
        error: 'Server replay check failed — entry not added to leaderboard.',
        grade,
      });
      return;
    }
    const codeHash = crypto.createHash('sha256').update(code).digest('hex').slice(0, 12);
    const entry = studioDb.addLeaderboardEntry({
      levelId: level.id,
      handle,
      cycles: grade.scoreCycles,
      ms: grade.scoreMs,
      codeHash,
    });
    res.status(201).json({
      verified: true,
      entry,
      entries: studioDb.getLeaderboard(level.id, 20),
    });
  });

  app.get('/api/studio/rooms/:roomId', (req, res) => {
    const roomId = req.params.roomId;
    if (!safeIdRe.test(roomId)) {
      res.status(400).json({error: 'Invalid room id'});
      return;
    }
    res.json({roomId, messages: studioDb.getRoomMessages(roomId, 40)});
  });

  app.post('/api/studio/rooms/:roomId/messages', (req, res) => {
    const roomId = req.params.roomId;
    if (!safeIdRe.test(roomId)) {
      res.status(400).json({error: 'Invalid room id'});
      return;
    }
    if (!checkStudioWriteLimit(req)) {
      res.status(429).json({error: 'Rate limit exceeded'});
      return;
    }
    const sender = String(req.body?.sender ?? 'board-a').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'board-a';
    const payload = String(req.body?.payload ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 160);
    const channel = Number(req.body?.channel ?? 1) || 1;
    if (!payload) {
      res.status(400).json({error: 'Message payload is required'});
      return;
    }
    const created = studioDb.addRoomMessage({roomId, sender, payload, channel});
    res.status(201).json({created, messages: studioDb.getRoomMessages(roomId, 40)});
  });

  // ---- Hardware Catalog (datasheet-accurate boards, modules, sensors, relays) & Free Datasheet Parser ----
  app.get('/api/studio/hardware', (_req, res) => {
    const customRows = studioDb.listCustomHardware();
    const customBoards: BoardSpec[] = [];
    const customModules: ModuleSpec[] = [];
    for (const row of customRows) {
      try {
        const parsed = sanitizeHardwareSpec(JSON.parse(row.payloadJson));
        if (!parsed) continue;
        if (parsed.kind === 'board') customBoards.push(parsed);
        else customModules.push(parsed);
      } catch {
        // skip corrupted rows cleanly
      }
    }
    res.json({
      boards: [...BUILTIN_BOARDS, ...customBoards],
      modules: [...BUILTIN_MODULES, ...customModules],
      customIds: customRows.map((r) => r.id),
      templates: HARDWARE_TEMPLATES,
    });
  });

  app.post('/api/studio/hardware', async (req, res) => {
    if (!checkStudioWriteLimit(req)) {
      res.status(429).json({error: 'Rate limit exceeded — please wait a moment.'});
      return;
    }
    const spec = sanitizeHardwareSpec(req.body?.spec ?? req.body);
    if (!spec) {
      res.status(400).json({error: 'Invalid hardware specification. Include valid pins and kind.'});
      return;
    }
    const serialized = JSON.stringify(spec, null, 2);
    if (serialized.length > 48_000) {
      res.status(400).json({error: 'Hardware JSON exceeds 48 KB limit.'});
      return;
    }
    const saved = studioDb.upsertCustomHardware({
      id: spec.id,
      kind: spec.kind,
      name: spec.name,
      payloadJson: serialized,
    });
    const githubPath = buildHardwareGitHubPath(spec);

    // Optional: if requested and GitHub data repo env vars are configured, commit the hardware JSON file directly.
    const commitToGithub = Boolean(req.body?.commitToGithub);
    const ghToken = (process.env.GITHUB_TOKEN ?? process.env.GITHUB_STORE_TOKEN ?? '').trim();
    if (commitToGithub && GITHUB_DATA_REPO && ghToken && GITHUB_SLUG_RE.test(GITHUB_DATA_REPO)) {
      try {
        const content = Buffer.from(serialized, 'utf-8').toString('base64');
        const putRes = await fetch(
          `https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${githubPath}`,
          {
            method: 'PUT',
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${ghToken}`,
              'Content-Type': 'application/json',
              'User-Agent': 'ESPHub-Hardware-CMS',
            },
            body: JSON.stringify({
              message: `feat(hardware): add ${spec.kind} ${spec.id}`,
              content,
            }),
            signal: AbortSignal.timeout(8000),
          },
        );
        if (putRes.ok) {
          res.status(201).json({
            saved: true,
            spec,
            githubPath,
            githubCommitted: true,
            repo: GITHUB_DATA_REPO,
            recordId: saved.id,
          });
          return;
        }
      } catch {
        // fall back cleanly to SQLite + PR-ready JSON
      }
    }

    res.status(201).json({
      saved: true,
      spec,
      githubPath,
      githubCommitted: false,
      fileContent: serialized,
      recordId: saved.id,
    });
  });

  app.delete('/api/studio/hardware/:id', requireApiKey, (req, res) => {
    const id = req.params.id;
    if (!safeIdRe.test(id)) {
      res.status(400).json({error: 'Invalid hardware id'});
      return;
    }
    const deleted = studioDb.deleteCustomHardware(id);
    if (!deleted) {
      res.status(404).json({error: 'Custom hardware item not found (built-ins cannot be deleted).'});
      return;
    }
    res.json({deleted: true, id});
  });

  app.post('/api/studio/hardware/parse-datasheet', async (req, res) => {
    if (!checkStudioWriteLimit(req)) {
      res.status(429).json({error: 'Rate limit exceeded — please wait a moment.'});
      return;
    }
    const body = (req.body ?? {}) as {
      text?: unknown;
      url?: unknown;
      nameHint?: unknown;
      kindHint?: unknown;
    };
    const nameHint = typeof body.nameHint === 'string' ? body.nameHint.trim().slice(0, 64) : undefined;
    const kindHint = typeof body.kindHint === 'string' && body.kindHint !== 'auto'
      ? (body.kindHint as HardwareKind)
      : undefined;

    let rawText = typeof body.text === 'string' ? body.text.slice(0, 200_000) : '';
    let sourceUrl: string | undefined;
    let fetchMeta: {contentType?: string; bytes?: number} | undefined;

    if (!rawText.trim() && typeof body.url === 'string' && body.url.trim()) {
      const fetched = await fetchAndExtractDatasheetText(body.url.trim());
      if (!fetched.ok) {
        res.status(400).json({error: fetched.error});
        return;
      }
      rawText = fetched.text;
      sourceUrl = body.url.trim();
      fetchMeta = {contentType: fetched.contentType, bytes: fetched.bytes};
    } else if (typeof body.url === 'string' && body.url.trim()) {
      sourceUrl = body.url.trim();
    }

    if (!rawText.trim()) {
      res.status(400).json({error: 'Paste datasheet text/pinout table or provide a public HTTPS datasheet URL.'});
      return;
    }

    const result = parseDatasheetText(rawText, {nameHint, kindHint, sourceUrl});
    res.json({
      ...result,
      githubPath: buildHardwareGitHubPath(result.spec as AnyHardwareSpec),
      fetchMeta,
    });
  });

  // Handle oversized / malformed JSON payloads cleanly
  app.use((err: {type?: string; status?: number; statusCode?: number}, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413) {
      res.status(413).json({error: 'Request payload is too large (128 KB limit).'});
      return;
    }
    if (err?.type === 'entity.parse.failed' || err?.status === 400) {
      res.status(400).json({error: 'Invalid JSON request body.'});
      return;
    }
    next(err);
  });

  if (options.skipVite) {
    return app;
  }

  if (!isProd) {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      // Extract built CSS + module script tags once so SSR responses are self-contained.
      const indexHtmlPath = path.join(distPath, 'index.html');
      const templateHtml = fs.existsSync(indexHtmlPath)
        ? fs.readFileSync(indexHtmlPath, 'utf8')
        : '';
      let inlinedCss = '';
      const cssMatch = templateHtml.match(
        /<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/,
      );
      if (cssMatch) {
        const cssFile = path.join(distPath, cssMatch[1].replace(/^\//, ''));
        if (fs.existsSync(cssFile)) inlinedCss = fs.readFileSync(cssFile, 'utf8');
      }
      const scriptTags = [
        ...Array.from(templateHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]*>/g)).map(
          (m) => m[0],
        ),
        ...Array.from(templateHtml.matchAll(/<script[^>]+src="[^"]+"[^>]*><\/script>/g)).map(
          (m) => m[0],
        ),
      ].join('\n    ');
      const ogDir = path.join(distPath, 'og');
      const ogIds = new Set<string>(
        fs.existsSync(ogDir)
          ? fs.readdirSync(ogDir).filter((f) => f.endsWith('.jpg')).map((f) => f.replace(/\.jpg$/, ''))
          : [],
      );

      app.use(
        express.static(distPath, {
          index: false,
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (
              filePath.includes(`${path.sep}images${path.sep}`) ||
              filePath.includes(`${path.sep}fonts${path.sep}`) ||
              filePath.includes(`${path.sep}og${path.sep}`) ||
              filePath.includes(`${path.sep}screenshots${path.sep}`)
            ) {
              res.setHeader('Cache-Control', 'public, max-age=2592000');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            }
          },
        }),
      );

      const serveSsr = async (req: Request, res: Response) => {
        await refreshRemoteGithubStats();
        const url = new URL(req.originalUrl, 'http://localhost');
        const result = renderPageHtml({
          pathname: url.pathname,
          search: url.search,
          hubState: currentHubStatePayload(),
          cssText: inlinedCss,
          scriptTags,
          ogIds,
        });
        res.status(result.status);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader(
          'Cache-Control',
          result.status === 200 ? 'public, max-age=0, must-revalidate' : 'no-store',
        );
        res.send(result.html);
      };

      app.get('/', serveSsr);
      app.get('/index.html', serveSsr);
      app.get('/repo/:id', serveSsr);
      app.get('*', async (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({error: 'Not found'});
          return;
        }
        await refreshRemoteGithubStats();
        const result = renderPageHtml({
          pathname: req.path,
          search: '',
          hubState: currentHubStatePayload(),
          cssText: inlinedCss,
          scriptTags,
          ogIds,
        });
        res.status(result.status);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(result.html);
      });
    }
  }

  return app;
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  createApp().then((app) => {
    const port = Number(process.env.PORT) || 3000;
    app.listen(port, '0.0.0.0', () => {
      console.log(`ESPHub server running on http://localhost:${port}`);
    });
  });
}
