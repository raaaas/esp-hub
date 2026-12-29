import crypto from 'crypto';
import type {EspChipFamily, RepoCategory} from '../types/firmware';

export const GITHUB_SLUG_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

export const VALID_CATEGORIES = new Set<RepoCategory>([
  'rf-security',
  'radio-mesh',
  'ai-voice',
  'sensors-sdr',
  'smart-home',
  'utilities',
]);

export const VALID_CHIPS = new Set<EspChipFamily>([
  'ESP32',
  'ESP32-S2',
  'ESP32-S3',
  'ESP32-C3',
  'ESP32-C5',
  'ESP32-C6',
  'ESP32-H2',
  'ESP32-P4',
]);

export const ALLOWED_BAUDS = new Set([115200, 230400, 460800, 921600, 1500000]);

export interface StoredVisitor {
  hash: string;
  firstSeen: string; // YYYY-MM-DD
  lastSeen: string; // YYYY-MM-DD
}

export interface DailyBucket {
  visits: number;
  newUsers: number;
}

export interface RepoTrafficBucket {
  visits: number;
  uniqueHashes: string[];
}

export interface AnalyticsStore {
  salt: string;
  totalVisits: number;
  uniqueVisitors: number;
  daily: Record<string, DailyBucket>;
  visitors: StoredVisitor[];
  repoTraffic: Record<string, RepoTrafficBucket>;
}

export interface ApiAuthStore {
  salt: string;
  hash: string;
  keyHint: string;
  createdAt: string;
}

export interface DailySeriesPoint {
  date: string;
  visits: number;
  newUsers: number;
}

export interface AnalyticsSummary {
  totalVisits: number;
  uniqueUsers: number;
  newUsersToday: number;
  newUsers7d: number;
  newUsers30d: number;
  visitsToday: number;
  visits7d: number;
  visits30d: number;
  windowDays: number;
  daily: DailySeriesPoint[];
}

export const MAX_STORED_VISITORS = 10000;
export const MAX_REPO_VISITOR_HASHES = 2000;

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function createEmptyAnalyticsStore(): AnalyticsStore {
  return {
    salt: crypto.randomBytes(16).toString('hex'),
    totalVisits: 0,
    uniqueVisitors: 0,
    daily: {},
    visitors: [],
    repoTraffic: {},
  };
}

export function normalizeAnalyticsStore(raw: unknown): AnalyticsStore {
  if (!raw || typeof raw !== 'object') {
    return createEmptyAnalyticsStore();
  }
  const obj = raw as Partial<AnalyticsStore>;
  const salt =
    typeof obj.salt === 'string' && obj.salt.length >= 16
      ? obj.salt
      : crypto.randomBytes(16).toString('hex');
  const visitors = Array.isArray(obj.visitors)
    ? obj.visitors
        .filter(
          (v): v is StoredVisitor =>
            Boolean(v) &&
            typeof v.hash === 'string' &&
            typeof v.firstSeen === 'string' &&
            typeof v.lastSeen === 'string',
        )
        .slice(-MAX_STORED_VISITORS)
    : [];
  const daily: Record<string, DailyBucket> = {};
  if (obj.daily && typeof obj.daily === 'object') {
    for (const [key, val] of Object.entries(obj.daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !val || typeof val !== 'object') continue;
      daily[key] = {
        visits: Math.max(0, Number(val.visits) || 0),
        newUsers: Math.max(0, Number(val.newUsers) || 0),
      };
    }
  }
  const repoTraffic: Record<string, RepoTrafficBucket> = {};
  if (obj.repoTraffic && typeof obj.repoTraffic === 'object') {
    for (const [key, val] of Object.entries(obj.repoTraffic)) {
      if (!val || typeof val !== 'object') continue;
      const hashes = Array.isArray(val.uniqueHashes)
        ? val.uniqueHashes.filter((h): h is string => typeof h === 'string').slice(-MAX_REPO_VISITOR_HASHES)
        : [];
      repoTraffic[key] = {
        visits: Math.max(0, Number(val.visits) || 0),
        uniqueHashes: hashes,
      };
    }
  }
  return {
    salt,
    totalVisits: Math.max(0, Number(obj.totalVisits) || 0),
    uniqueVisitors: Math.max(visitors.length, Number(obj.uniqueVisitors) || 0),
    daily,
    visitors,
    repoTraffic,
  };
}

export function hashVisitorToken(rawToken: string, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${rawToken.trim().slice(0, 128)}`)
    .digest('hex')
    .slice(0, 24);
}

export function recordVisitEvent(
  store: AnalyticsStore,
  options: {
    visitorToken: string;
    repoId?: string | null;
    kind?: 'visit' | 'repo_view';
    now?: Date;
  },
): {isNewUser: boolean; dateKey: string; visitorHash: string} {
  const now = options.now ?? new Date();
  const dateKey = getUtcDateKey(now);
  const visitorHash = hashVisitorToken(options.visitorToken, store.salt);

  const existingVisitor = store.visitors.find((v) => v.hash === visitorHash);
  let isNewUser = false;

  if (!existingVisitor) {
    isNewUser = true;
    store.visitors.push({hash: visitorHash, firstSeen: dateKey, lastSeen: dateKey});
    if (store.visitors.length > MAX_STORED_VISITORS) {
      store.visitors.shift();
    }
    store.uniqueVisitors += 1;
  } else {
    existingVisitor.lastSeen = dateKey;
  }

  if (!store.daily[dateKey]) {
    store.daily[dateKey] = {visits: 0, newUsers: 0};
  }

  if (options.kind !== 'repo_view') {
    store.totalVisits += 1;
    store.daily[dateKey].visits += 1;
  }
  if (isNewUser) {
    store.daily[dateKey].newUsers += 1;
  }

  if (options.repoId && /^[a-z0-9-]+$/.test(options.repoId) && options.repoId.length <= 100) {
    const existingRepo = store.repoTraffic[options.repoId] ?? {visits: 0, uniqueHashes: []};
    existingRepo.visits += 1;
    if (!existingRepo.uniqueHashes.includes(visitorHash)) {
      existingRepo.uniqueHashes.push(visitorHash);
      if (existingRepo.uniqueHashes.length > MAX_REPO_VISITOR_HASHES) {
        existingRepo.uniqueHashes.shift();
      }
    }
    store.repoTraffic[options.repoId] = existingRepo;
  }

  return {isNewUser, dateKey, visitorHash};
}

export function buildAnalyticsSummary(
  store: AnalyticsStore,
  windowDays = 14,
  now = new Date(),
): AnalyticsSummary {
  const clampedDays = Math.min(90, Math.max(1, Math.floor(windowDays) || 14));
  const todayKey = getUtcDateKey(now);
  const todayBucket = store.daily[todayKey] ?? {visits: 0, newUsers: 0};

  const sumTrailing = (days: number): {visits: number; newUsers: number} => {
    let visits = 0;
    let newUsers = 0;
    for (let i = 0; i < days; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const key = getUtcDateKey(d);
      const bucket = store.daily[key];
      if (bucket) {
        visits += bucket.visits;
        newUsers += bucket.newUsers;
      }
    }
    return {visits, newUsers};
  };

  const t7 = sumTrailing(7);
  const t30 = sumTrailing(30);

  const daily: DailySeriesPoint[] = [];
  for (let i = clampedDays - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const date = getUtcDateKey(d);
    const bucket = store.daily[date];
    daily.push({
      date,
      visits: bucket?.visits ?? 0,
      newUsers: bucket?.newUsers ?? 0,
    });
  }

  return {
    totalVisits: store.totalVisits,
    uniqueUsers: store.uniqueVisitors,
    newUsersToday: todayBucket.newUsers,
    newUsers7d: t7.newUsers,
    newUsers30d: t30.newUsers,
    visitsToday: todayBucket.visits,
    visits7d: t7.visits,
    visits30d: t30.visits,
    windowDays: clampedDays,
    daily,
  };
}

export function generateApiKey(): string {
  return `espd_${crypto.randomBytes(20).toString('hex')}`;
}

export function makeApiKeyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 10) return '****';
  return `${trimmed.slice(0, 7)}…${trimmed.slice(-4)}`;
}

export function hashApiKey(apiKey: string, existingSalt?: string): ApiAuthStore {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(apiKey, salt, 32).toString('hex');
  return {
    salt,
    hash: derived,
    keyHint: makeApiKeyHint(apiKey),
    createdAt: new Date().toISOString(),
  };
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function verifyApiKey(
  providedKey: string | null | undefined,
  envKey: string | undefined,
  authStore: ApiAuthStore | null | undefined,
): boolean {
  const candidate = (providedKey ?? '').trim();
  if (!candidate) return false;

  const configuredEnv = (envKey ?? '').trim();
  if (configuredEnv) {
    return timingSafeStringEqual(candidate, configuredEnv);
  }

  if (!authStore || !authStore.salt || !authStore.hash) {
    return false;
  }

  try {
    const derived = crypto.scryptSync(candidate, authStore.salt, 32);
    const stored = Buffer.from(authStore.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function extractApiKeyFromHeaders(
  authorizationHeader: string | undefined,
  apiKeyHeader: string | undefined,
): string | null {
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return apiKeyHeader.trim();
  }
  if (typeof authorizationHeader === 'string') {
    const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }
  return null;
}

export function parseApiRepoSlug(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (GITHUB_SLUG_RE.test(trimmed) && !trimmed.includes('..')) {
    return trimmed.replace(/\.git$/i, '');
  }
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const host = url.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const slug = `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
    if (!GITHUB_SLUG_RE.test(slug) || slug.includes('..')) return null;
    return slug;
  } catch {
    return null;
  }
}

export function normalizeApiRepoPayload(rawBody: unknown): {
  ok: true;
  data: {
    repo: string;
    name?: string;
    tagline?: string;
    category: RepoCategory;
    chips?: EspChipFamily[];
    defaultOffset: string;
    defaultBaud: number;
    hasReleaseBin?: boolean;
    latestTag?: string;
    stars?: number;
    license?: string;
    submitterHandle: string;
    notes: string;
    status: 'approved' | 'pending';
    fetchGithub: boolean;
  };
} | {ok: false; error: string} {
  if (!rawBody || typeof rawBody !== 'object') {
    return {ok: false, error: 'Request body must be a JSON object.'};
  }
  const body = rawBody as Record<string, unknown>;
  const rawRepo = String(body.repo ?? body.repoUrl ?? body.url ?? '').trim();
  const repo = parseApiRepoSlug(rawRepo);
  if (!repo) {
    return {ok: false, error: 'Provide a valid GitHub repo slug (owner/repo) or github.com URL.'};
  }

  const rawCategory = String(body.category ?? 'utilities').trim() as RepoCategory;
  const category: RepoCategory = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'utilities';

  let chips: EspChipFamily[] | undefined;
  if (Array.isArray(body.chips)) {
    const filtered = body.chips
      .map((c) => String(c).trim().toUpperCase() as EspChipFamily)
      .filter((c) => VALID_CHIPS.has(c));
    if (filtered.length > 0) {
      chips = Array.from(new Set(filtered));
    }
  }

  const offsetRaw = String(body.defaultOffset ?? body.offset ?? '0x0').trim();
  const defaultOffset = /^0x[0-9a-f]+$/i.test(offsetRaw) ? offsetRaw : '0x0';

  const baudNum = Number(body.defaultBaud ?? body.baud ?? 921600);
  const defaultBaud = ALLOWED_BAUDS.has(baudNum) ? baudNum : 921600;

  const nameRaw = typeof body.name === 'string' ? body.name.trim().slice(0, 64) : '';
  const taglineRaw = typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 180) : '';

  const statusRaw = String(body.status ?? 'approved').trim().toLowerCase();
  const status: 'approved' | 'pending' = statusRaw === 'pending' ? 'pending' : 'approved';

  const fetchGithub = body.fetchGithub === undefined ? true : Boolean(body.fetchGithub);

  return {
    ok: true,
    data: {
      repo,
      name: nameRaw.length >= 2 ? nameRaw : undefined,
      tagline: taglineRaw.length >= 8 ? taglineRaw : undefined,
      category,
      chips,
      defaultOffset,
      defaultBaud,
      hasReleaseBin: typeof body.hasReleaseBin === 'boolean' ? body.hasReleaseBin : undefined,
      latestTag: typeof body.latestTag === 'string' && body.latestTag.trim()
        ? body.latestTag.trim().slice(0, 32)
        : undefined,
      stars: Number.isFinite(Number(body.stars)) && Number(body.stars) >= 0
        ? Math.round(Number(body.stars))
        : undefined,
      license: typeof body.license === 'string' && body.license.trim()
        ? body.license.trim().slice(0, 24)
        : undefined,
      submitterHandle: String(body.submitterHandle ?? body.author ?? '@api').trim().slice(0, 40) || '@api',
      notes: String(body.notes ?? '').trim().slice(0, 320),
      status,
      fetchGithub,
    },
  };
}
