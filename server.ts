import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';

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
const VALID_CATEGORIES = new Set([
  'rf-security',
  'radio-mesh',
  'ai-voice',
  'sensors-sdr',
  'smart-home',
  'utilities',
]);
const VALID_CHIPS = new Set([
  'ESP32',
  'ESP32-S2',
  'ESP32-S3',
  'ESP32-C3',
  'ESP32-C5',
  'ESP32-C6',
  'ESP32-H2',
  'ESP32-P4',
]);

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
  license?: string;
  submitterHandle: string;
  notes: string;
  votes: number;
  status: 'pending' | 'approved';
  createdAt: string;
  approvedAt?: string;
}

interface HubStore {
  repoStats: Record<string, {installs: number; votes: number}>;
  submissions: StoredSubmission[];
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

function loadHubStore(): HubStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<HubStore>;
      return {
        repoStats: raw.repoStats && typeof raw.repoStats === 'object' ? raw.repoStats : {},
        submissions: Array.isArray(raw.submissions) ? raw.submissions : [...DEFAULT_SUBMISSIONS],
      };
    }
  } catch (err) {
    console.warn('Could not read hub store, using defaults:', err);
  }
  return {
    repoStats: {},
    submissions: [...DEFAULT_SUBMISSIONS],
  };
}

function saveHubStore(store: HubStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist hub store:', err);
  }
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
      'User-Agent': 'ESPDeck-WebSerial-Flasher',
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
  const hubStore = loadHubStore();

  function resolveAllowedRepo(id: string): string | null {
    if (REPO_ALLOWLIST[id]) return REPO_ALLOWLIST[id];
    const approved = hubStore.submissions.find(
      (item) => item.status === 'approved' && slugifyRepoId(item.repo) === id,
    );
    return approved ? approved.repo : null;
  }

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.get('/api/hub/state', (_req, res) => {
    res.json({
      repoStats: hubStore.repoStats,
      submissions: hubStore.submissions,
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
      const [repoRes, releaseRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${slug}`, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'ESPDeck-WebSerial-Flasher',
          },
          signal: AbortSignal.timeout(7000),
        }),
        fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'ESPDeck-WebSerial-Flasher',
          },
          signal: AbortSignal.timeout(7000),
        }),
      ]);

      if (!repoRes.ok) {
        res.status(repoRes.status === 404 ? 404 : 502).json({
          error:
            repoRes.status === 404
              ? `Repository "${slug}" was not found on GitHub.`
              : `GitHub returned ${repoRes.status} while inspecting ${slug}. You can still fill the details manually.`,
        });
        return;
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

      res.json({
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
      });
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
    const body = (req.body ?? {}) as Partial<StoredSubmission> & {repoInput?: string};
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
          ? `${slug} is already in the ESPDeck Hub directory.`
          : `${slug} has already been submitted to the queue.`,
      });
      return;
    }

    const rawCategory = String(body.category ?? 'utilities');
    const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'utilities';
    const rawChips = Array.isArray(body.chips) ? body.chips.map(String) : [];
    const chips = rawChips.filter((c) => VALID_CHIPS.has(c));
    const offset = /^0x[0-9a-f]+$/i.test(String(body.defaultOffset ?? '').trim())
      ? String(body.defaultOffset).trim()
      : '0x0';
    const allowedBauds = new Set([115200, 230400, 460800, 921600, 1500000]);
    const baudNum = Number(body.defaultBaud);
    const defaultBaud = allowedBauds.has(baudNum) ? baudNum : 921600;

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
      status: 'pending',
      createdAt: new Date().toISOString().slice(0, 10),
    };

    hubStore.submissions.unshift(created);
    saveHubStore(hubStore);
    res.status(201).json(created);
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

  app.post('/api/hub/requests/:id/approve', (req, res) => {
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
        headers: {'User-Agent': 'ESPDeck-WebSerial-Flasher'},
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
    console.log(`ESPDeck server running on http://localhost:${port}`);
  });
}

createApp();
