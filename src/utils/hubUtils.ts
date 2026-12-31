import type {
  EspChipFamily,
  FirmwareBoardOption,
  FirmwareProject,
  HubSortOption,
  RepoCategory,
  RepoHubMetrics,
  RepoSubmission,
} from '../types/firmware';

export const REPO_CATEGORY_LABELS: Record<RepoCategory, string> = {
  'rf-security': 'RF & Security',
  'radio-mesh': 'Radio & Mesh',
  'ai-voice': 'AI & Voice',
  'sensors-sdr': 'Sensors & SDR',
  'smart-home': 'Smart Home',
  utilities: 'Utilities',
};

export const ALL_ESP_CHIPS: EspChipFamily[] = [
  'ESP32',
  'ESP32-S3',
  'ESP32-C6',
  'ESP32-C5',
  'ESP32-C3',
  'ESP32-S2',
  'ESP32-H2',
  'ESP32-P4',
];

const GITHUB_SLUG_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

/**
 * Parses a GitHub repository input such as "pr3y/Bruce" or
 * "https://github.com/pr3y/Bruce.git" into a normalized "owner/repo" slug.
 */
export function parseGitHubRepoInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (GITHUB_SLUG_RE.test(trimmed)) {
    const clean = trimmed.replace(/\.git$/i, '');
    if (clean.includes('..')) return null;
    return clean;
  }

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    if (url.hostname.toLowerCase() !== 'github.com' && url.hostname.toLowerCase() !== 'www.github.com') {
      return null;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    const slug = `${owner}/${repo}`;
    if (!GITHUB_SLUG_RE.test(slug) || slug.includes('..')) return null;
    return slug;
  } catch {
    return null;
  }
}

export function formatCompactCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count < 1000) return String(Math.round(count));
  if (count < 10000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (count < 1000000) return `${Math.round(count / 1000)}k`;
  return `${(count / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function formatRelativeDate(isoDate: string | undefined | null): string {
  if (!isoDate) return '—';
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return isoDate;
  const diffDays = Math.floor((Date.now() - parsed) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return '1d ago';
  if (diffDays < 30) return `${diffDays}d ago`;
  const months = Math.floor(diffDays / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

export interface HubFilterState {
  query: string;
  chip: EspChipFamily | 'all';
  category: RepoCategory | 'all';
  readyOnly: boolean;
  sort: HubSortOption;
}

export function resolveRepoMetrics(
  fw: FirmwareProject,
  overrides: Record<string, Partial<RepoHubMetrics>> = {},
): RepoHubMetrics {
  const ov = overrides[fw.id];
  return {
    stars: ov?.stars ?? fw.baselineStars ?? 0,
    forks: ov?.forks ?? 0,
    installs: ov?.installs ?? fw.baselineInstalls ?? 0,
    votes: ov?.votes ?? fw.baselineVotes ?? 0,
    updatedAt: ov?.updatedAt ?? fw.lastUpdated ?? '2026-01-01',
    hasMergedBin: ov?.hasMergedBin ?? fw.hasMergedBin ?? Boolean(fw.repo),
    verified: ov?.verified ?? fw.verified ?? !fw.isCommunity,
    license: ov?.license ?? fw.license,
  };
}

export function filterAndSortRepos(
  repos: FirmwareProject[],
  filters: HubFilterState,
  overrides: Record<string, Partial<RepoHubMetrics>> = {},
): FirmwareProject[] {
  const q = filters.query.trim().toLowerCase();

  const filtered = repos.filter((fw) => {
    if (filters.chip !== 'all' && !fw.chips.includes(filters.chip)) {
      return false;
    }
    if (filters.category !== 'all' && (fw.category ?? 'utilities') !== filters.category) {
      return false;
    }
    if (filters.readyOnly) {
      const m = resolveRepoMetrics(fw, overrides);
      if (!m.hasMergedBin || !fw.repo) return false;
    }
    if (!q) return true;
    const haystack = [
      fw.name,
      fw.shortName,
      fw.role,
      fw.tagline,
      fw.repo ?? '',
      fw.chips.join(' '),
      fw.capabilities.join(' '),
      REPO_CATEGORY_LABELS[fw.category ?? 'utilities'],
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...filtered].sort((a, b) => {
    const ma = resolveRepoMetrics(a, overrides);
    const mb = resolveRepoMetrics(b, overrides);
    switch (filters.sort) {
      case 'stars':
        return mb.stars - ma.stars;
      case 'votes':
        return mb.votes - ma.votes;
      case 'updated':
        return Date.parse(mb.updatedAt || '0') - Date.parse(ma.updatedAt || '0');
      case 'name':
        return a.name.localeCompare(b.name);
      case 'installs':
      default:
        return mb.installs - ma.installs;
    }
  });
}

export interface RepoRequestDraft {
  repoInput: string;
  name: string;
  tagline: string;
  category: RepoCategory;
  chips: EspChipFamily[];
  defaultOffset: string;
  defaultBaud: number;
  submitterHandle: string;
  notes: string;
}

export interface RepoRequestValidation {
  ok: boolean;
  repoSlug: string | null;
  errors: Partial<Record<'repoInput' | 'name' | 'tagline' | 'chips' | 'defaultOffset', string>>;
}

export function validateRepoRequest(draft: RepoRequestDraft): RepoRequestValidation {
  const errors: RepoRequestValidation['errors'] = {};
  const repoSlug = parseGitHubRepoInput(draft.repoInput);
  if (!repoSlug) {
    errors.repoInput = 'Enter a valid GitHub repo (e.g. owner/repo or https://github.com/owner/repo).';
  }
  if (!draft.name.trim() || draft.name.trim().length < 2) {
    errors.name = 'Provide a project name (at least 2 characters).';
  }
  if (!draft.tagline.trim() || draft.tagline.trim().length < 8) {
    errors.tagline = 'Add a short 1-line summary (at least 8 characters).';
  }
  if (!draft.chips || draft.chips.length === 0) {
    errors.chips = 'Select at least one compatible ESP32 chip.';
  }
  const offsetTrim = draft.defaultOffset.trim();
  if (!/^0x[0-9a-f]+$/i.test(offsetTrim)) {
    errors.defaultOffset = 'Use a hex offset like 0x0, 0x1000, or 0x10000.';
  }
  return {
    ok: Object.keys(errors).length === 0,
    repoSlug,
    errors,
  };
}

export function detectChipsFromText(text: string): EspChipFamily[] {
  const upper = text.toUpperCase();
  const found: EspChipFamily[] = [];
  const checks: Array<[EspChipFamily, RegExp]> = [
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

export function buildEspHubManifest(fw: FirmwareProject): string {
  const manifest = {
    schema: 'esphub/v1',
    name: fw.name,
    repo: fw.repo ?? 'owner/repo',
    category: fw.category ?? 'utilities',
    tagline: fw.tagline,
    chips: fw.chips,
    defaultBaud: fw.defaultBaud,
    boards: fw.boards.map((board) => ({
      id: board.id,
      label: board.label,
      chip: board.chip,
      offset: board.defaultOffset,
      flashSize: board.flashSize,
      assetPattern: board.assetHint.source,
    })),
  };
  return JSON.stringify(manifest, null, 2);
}

export function buildReadmeBadgeMarkdown(fw: FirmwareProject, origin = 'https://esphub.devs.dev'): string {
  const targetUrl = `${origin}/?view=workbench&fw=${encodeURIComponent(fw.id)}`;
  const badgeUrl = `https://img.shields.io/badge/Flash%20on-ESPHub-28e5f5?style=flat-square&logo=espressif&logoColor=030d10`;
  return `[![Flash on ESPHub](${badgeUrl})](${targetUrl})`;
}

const CATEGORY_ACCENTS: Record<
  RepoCategory,
  {accent: string; soft: string; glow: string; bg: string; scene: FirmwareProject['scene']}
> = {
  'rf-security': {accent: '#f43f5e', soft: '#fb7185', glow: 'rgba(244,63,94,0.28)', bg: '#0c0508', scene: 'marauder'},
  'radio-mesh': {accent: '#4ade80', soft: '#86efac', glow: 'rgba(74,222,128,0.28)', bg: '#040d08', scene: 'mesh'},
  'ai-voice': {accent: '#22d3ee', soft: '#67e8f9', glow: 'rgba(34,211,238,0.28)', bg: '#040c11', scene: 'voice'},
  'sensors-sdr': {accent: '#60a5fa', soft: '#93c5fd', glow: 'rgba(96,165,250,0.28)', bg: '#040812', scene: 'space'},
  'smart-home': {accent: '#fbbf24', soft: '#fcd34d', glow: 'rgba(251,191,36,0.28)', bg: '#0c0903', scene: 'radio'},
  utilities: {accent: '#38bdf8', soft: '#7dd3fc', glow: 'rgba(56,189,248,0.28)', bg: '#040a12', scene: 'silicon'},
};

function makeBoardForChip(
  submissionId: string,
  chip: EspChipFamily,
  offset: string,
): FirmwareBoardOption {
  const isRiscV = chip === 'ESP32-C3' || chip === 'ESP32-C5' || chip === 'ESP32-C6' || chip === 'ESP32-H2';
  const isS = chip === 'ESP32-S3' || chip === 'ESP32-S2' || chip === 'ESP32-P4';
  const chipToken = chip.toLowerCase().replace('esp32-', '').replace('esp32', 'wroom|esp32');
  return {
    id: `${submissionId}-${chip.toLowerCase()}`,
    label: `${chip} Standard Board`,
    chip,
    formFactor: isRiscV ? 'xiao-c6' : isS ? 'devkit-s3' : 'classic-wroom',
    flashSize: isS ? '8MB' : '4MB',
    psramSize: isS ? '8 MB PSRAM' : '512 KB SRAM',
    cpuSpec: isRiscV ? 'RISC-V Single-Core' : isS ? 'Xtensa LX7' : 'Xtensa LX6 Dual-Core',
    wifiSpec: chip === 'ESP32-C5' ? 'Wi-Fi 6 Dual-Band' : chip === 'ESP32-C6' ? 'Wi-Fi 6 (2.4 GHz)' : 'Wi-Fi 4 (2.4 GHz)',
    bluetoothSpec: isRiscV ? 'BLE 5.x' : chip === 'ESP32-S2' ? 'None' : 'BLE / BT',
    builder: 'Community Profile',
    defaultOffset: offset || '0x0',
    usbMode: isRiscV ? 'Native USB-JTAG' : 'USB-UART',
    programmingMethod: isRiscV ? 'native-usb-auto' : 'boot-en',
    programmingTitle: isRiscV ? 'Native USB Auto-Sync' : 'Hold BOOT + Tap EN/RST',
    programmingSummary: isRiscV
      ? `Connect ${chip} via a USB-C data cable. Hold BOOT only if sync stalls.`
      : `Connect ${chip} over USB. Hold BOOT (IO0) and tap EN/RST if auto-reset misses.`,
    programmingSteps: [
      `Connect your ${chip} board with a data-capable USB cable.`,
      'Select a release binary or load a local .bin file.',
      'Start flash and wait until verification hits 100%.',
    ],
    assetHint: new RegExp(chipToken, 'i'),
    notes: 'Generated automatically from community submission metadata.',
  };
}

export function slugifyRepoId(repoSlug: string): string {
  return `gh-${repoSlug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

export function repoSubmissionToFirmwareProject(sub: RepoSubmission): FirmwareProject {
  const palette = CATEGORY_ACCENTS[sub.category] ?? CATEGORY_ACCENTS.utilities;
  const chips: EspChipFamily[] = sub.chips.length > 0 ? sub.chips : ['ESP32'];
  const id = slugifyRepoId(sub.repo);
  return {
    id,
    name: sub.name,
    shortName: sub.name.length > 14 ? `${sub.name.slice(0, 12)}…` : sub.name,
    role: REPO_CATEGORY_LABELS[sub.category],
    tagline: sub.tagline,
    description: sub.notes
      ? `${sub.tagline} ${sub.notes}`
      : `${sub.tagline} Community-submitted ESP32 repository loaded straight from ${sub.repo}.`,
    repo: sub.repo,
    repoUrl: sub.repoUrl || `https://github.com/${sub.repo}`,
    homepageUrl: sub.repoUrl || `https://github.com/${sub.repo}`,
    imageUrl: sub.imageUrl ?? null,
    scene: palette.scene,
    theme: {
      accent: palette.accent,
      accentSoft: palette.soft,
      accentGlow: palette.glow,
      bgBase: palette.bg,
      surfaceTint: 'rgba(6, 20, 26, 0.88)',
      terminalText: '#c8f5fb',
      pcbLed: palette.accent,
    },
    terminalPrompt: `${sub.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'esp32'}@hub`,
    defaultBaud: sub.defaultBaud || 921600,
    supportsErase: true,
    chips,
    capabilities: [REPO_CATEGORY_LABELS[sub.category], ...chips.slice(0, 3)],
    bootNote: `Default flash offset is ${sub.defaultOffset || '0x0'}. Double-check release assets before writing.`,
    boards: chips.map((chip) => makeBoardForChip(sub.id, chip, sub.defaultOffset || '0x0')),
    sampleReleaseTag: sub.latestTag || 'latest',
    sampleBinaryName: `${sub.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-firmware.bin`,
    sampleBinarySizeMB: 1.5,
    category: sub.category,
    license: sub.license || 'Open Source',
    baselineStars: sub.stars ?? 0,
    baselineInstalls: 0,
    baselineVotes: sub.votes,
    lastUpdated: sub.approvedAt || sub.createdAt,
    isCommunity: true,
    verified: false,
    hasMergedBin: sub.hasReleaseBin,
    submissionId: sub.id,
    customDossier: sub.dossier,
    ownership: sub.ownership,
  };
}
