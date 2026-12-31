import type {EspChipFamily, RepoCategory, RepoDossier, ReleaseAsset} from '../types/firmware';
import {
  sanitizeHardwareSpec,
  type AnyHardwareSpec,
  type BoardSpec,
  type ModuleSpec,
} from './hardwareCatalog';

export type CoverMotif =
  | 'rf'
  | 'mesh'
  | 'voice'
  | 'sensor'
  | 'display'
  | 'led'
  | 'power'
  | 'utilities';

export interface AiCoverSpec {
  motif?: CoverMotif;
  accentHex?: string;
  secondaryHex?: string;
  subtitle?: string;
  badgeText?: string;
  hardwareLabels?: string[];
}

export interface CoverSvgInput {
  name: string;
  repo: string;
  tagline: string;
  category: RepoCategory;
  chips: EspChipFamily[];
  latestTag?: string | null;
  motif?: CoverMotif;
  accentHex?: string;
  secondaryHex?: string;
  badgeText?: string;
  hardwareLabels?: string[];
}

export interface AiInspectResult {
  repo: string;
  repoUrl: string;
  name: string;
  tagline: string;
  description: string;
  category: RepoCategory;
  chips: EspChipFamily[];
  defaultOffset: string;
  defaultBaud: number;
  notes: string;
  stars: number;
  forks: number;
  license: string | null;
  topics: string[];
  updatedAt: string;
  homepageUrl: string | null;
  latestTag: string | null;
  binAssets: ReleaseAsset[];
  hasMergedBin: boolean;
  detectedChips: EspChipFamily[];
  dossier: Partial<RepoDossier>;
  imageUrl: string | null;
  coverSource: 'readme' | 'generated' | 'none';
  readmeImageUrl: string | null;
  createdBoards: BoardSpec[];
  createdModules: ModuleSpec[];
  matchedExistingHardware: string[];
  aiModel: string;
  summaryNote: string;
}

const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_COVER_PATH_RE = /^\/api\/hub\/covers\/[a-z0-9][a-z0-9-]{0,80}\.svg$/;
const SAFE_LOCAL_IMAGE_RE = /^\/images\/[a-zA-Z0-9._-]+\.(webp|png|jpg|jpeg|svg)$/;

const CATEGORY_COLORS: Record<RepoCategory, {accent: string; secondary: string; motif: CoverMotif}> = {
  'rf-security': {accent: '#f43f5e', secondary: '#fb7185', motif: 'rf'},
  'radio-mesh': {accent: '#4ade80', secondary: '#28e5f5', motif: 'mesh'},
  'ai-voice': {accent: '#22d3ee', secondary: '#a78bfa', motif: 'voice'},
  'sensors-sdr': {accent: '#60a5fa', secondary: '#38bdf8', motif: 'sensor'},
  'smart-home': {accent: '#fbbf24', secondary: '#4ade80', motif: 'led'},
  utilities: {accent: '#28e5f5', secondary: '#7dd3fc', motif: 'utilities'},
};

const VALID_MOTIFS = new Set<CoverMotif>([
  'rf',
  'mesh',
  'voice',
  'sensor',
  'display',
  'led',
  'power',
  'utilities',
]);

/**
 * Validates image URLs allowed for project covers.
 * Permits generated local SVG cover routes, local /images/ assets, and HTTPS URLs.
 */
export function sanitizeImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return undefined;
  if (SAFE_COVER_PATH_RE.test(trimmed) || SAFE_LOCAL_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    if (/[\s<>'"]/.test(trimmed)) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && SAFE_HEX_RE.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}

export function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapTextLines(text: string, maxChars: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && clean.length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : `${last}…`;
  }
  return lines;
}

const BADGE_URL_RE =
  /(shields\.io|badgen\.net|badge\.fury\.io|travis-ci\.|circleci\.com|codecov\.io|coveralls\.io|github\.com\/[^/]+\/[^/]+\/(actions|workflows)|buymeacoffee\.com|ko-fi\.com|opencollective\.com|patreon\.com|api\.star-history\.com|contrib\.rocks|visitor-badge|hits\.seeyoufarm|img\.youtube\.com\/vi\/.*\/default\.jpg|stargazers|sponsors|license)/i;

const NON_COVER_ALT_RE =
  /(badge|build status|license|coverage|stars|forks|downloads|donate|sponsor|discord|twitter|telegram|patreon|coffee|ci\b)/i;

/**
 * Resolves a markdown/HTML image reference from a GitHub README into a safe HTTPS URL
 * and filters out badges, icons, and non-cover images.
 */
export function extractCoverImageFromReadme(
  markdown: string,
  repoSlug: string,
  branch = 'main',
): string | null {
  if (!markdown || !repoSlug) return null;
  const safeBranch = /^[a-zA-Z0-9._/-]+$/.test(branch) ? branch : 'main';
  const candidates: Array<{url: string; alt: string; score: number}> = [];

  const pushCandidate = (rawSrc: string, alt: string) => {
    const src = rawSrc.trim().replace(/^<|>$/g, '').split(/\s+/)[0] ?? '';
    if (!src || src.startsWith('data:') || src.startsWith('javascript:') || src.startsWith('#')) {
      return;
    }
    if (NON_COVER_ALT_RE.test(alt)) return;
    if (BADGE_URL_RE.test(src)) return;

    let resolved = src;
    if (/^https?:\/\//i.test(src)) {
      if (!/^https:\/\//i.test(src)) return;
      // Convert github.com/owner/repo/blob/branch/path -> raw.githubusercontent.com
      const blobMatch = src.match(
        /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([^?#]+)$/i,
      );
      if (blobMatch) {
        resolved = `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}`;
      }
    } else if (src.startsWith('//')) {
      resolved = `https:${src}`;
    } else {
      const cleanedPath = src
        .replace(/^\.\//, '')
        .replace(/^\/+/, '');
      if (!cleanedPath || cleanedPath.includes('..')) return;
      resolved = `https://raw.githubusercontent.com/${repoSlug}/${safeBranch}/${cleanedPath}`;
    }

    const safe = sanitizeImageUrl(resolved);
    if (!safe) return;

    const lower = safe.toLowerCase();
    // Skip tiny SVG badges unless explicitly banner/logo/cover/preview
    const isSvg = /\.svg(\?|$)/i.test(lower);
    if (isSvg && !/(banner|cover|header|hero|preview|logo|demo|screenshot)/i.test(`${alt} ${lower}`)) {
      return;
    }
    if (/\.(gif)(\?|$)/i.test(lower) && !/(demo|preview|banner|cover)/i.test(`${alt} ${lower}`)) {
      return;
    }

    let score = 0;
    if (/(banner|cover|hero|header|preview|screenshot|board|device|hardware|photo)/i.test(`${alt} ${lower}`)) {
      score += 5;
    }
    if (/\.(png|jpg|jpeg|webp)(\?|$)/i.test(lower)) score += 3;
    if (/raw\.githubusercontent\.com|user-images\.githubusercontent\.com|repository-images\.githubusercontent\.com/i.test(lower)) {
      score += 2;
    }
    if (/(logo|icon)/i.test(`${alt} ${lower}`)) score -= 2;

    candidates.push({url: safe, alt, score});
  };

  // Markdown images: ![alt](url)
  const mdRe = /!\[([^\]]*)\]\(([^)\s]+(?:\s+"[^"]*")?)\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdRe.exec(markdown)) !== null) {
    pushCandidate(match[2], match[1]);
  }

  // HTML <img> tags: <img src="..." alt="...">
  const imgTagRe = /<img\b[^>]*>/gi;
  while ((match = imgTagRe.exec(markdown)) !== null) {
    const tag = match[0];
    const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (!srcMatch) continue;
    const altMatch = tag.match(/\balt\s*=\s*["']([^"']*)["']/i);
    pushCandidate(srcMatch[1], altMatch?.[1] ?? '');
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].url;
}

function renderMotifArtwork(motif: CoverMotif, accent: string, secondary: string): string {
  switch (motif) {
    case 'rf':
      return `
        <g transform="translate(915 355)" fill="none" stroke-linecap="round">
          <circle r="170" stroke="${accent}" stroke-opacity="0.14" stroke-width="1.5" stroke-dasharray="6 10"/>
          <circle r="126" stroke="${accent}" stroke-opacity="0.28" stroke-width="2"/>
          <circle r="84" stroke="${secondary}" stroke-opacity="0.45" stroke-width="2"/>
          <path d="M-125,0 Q-60,-75 0,0 T125,0" stroke="${accent}" stroke-width="3" stroke-opacity="0.9"/>
          <path d="M-125,18 Q-60,-42 0,18 T125,18" stroke="${secondary}" stroke-width="1.8" stroke-opacity="0.6"/>
          <line x1="0" y1="-18" x2="0" y2="-115" stroke="${accent}" stroke-width="5"/>
          <circle cx="0" cy="-120" r="9" fill="${accent}"/>
          <rect x="-46" y="-26" width="92" height="58" rx="8" fill="#061d24" stroke="${accent}" stroke-width="2"/>
          <rect x="-26" y="-8" width="52" height="22" rx="3" fill="${accent}" fill-opacity="0.18" stroke="${secondary}" stroke-width="1"/>
        </g>`;
    case 'mesh':
      return `
        <g transform="translate(920 355)" fill="none">
          <line x1="-130" y1="-85" x2="0" y2="-20" stroke="${accent}" stroke-width="2" stroke-opacity="0.65"/>
          <line x1="125" y1="-95" x2="0" y2="-20" stroke="${secondary}" stroke-width="2" stroke-opacity="0.65"/>
          <line x1="-130" y1="-85" x2="-90" y2="95" stroke="${secondary}" stroke-width="1.6" stroke-opacity="0.45"/>
          <line x1="0" y1="-20" x2="-90" y2="95" stroke="${accent}" stroke-width="2" stroke-opacity="0.7"/>
          <line x1="0" y1="-20" x2="115" y2="85" stroke="${accent}" stroke-width="2" stroke-opacity="0.7"/>
          <line x1="-90" y1="95" x2="115" y2="85" stroke="${secondary}" stroke-width="1.6" stroke-opacity="0.45"/>
          <line x1="125" y1="-95" x2="115" y2="85" stroke="${secondary}" stroke-width="1.6" stroke-opacity="0.4"/>
          <circle cx="-130" cy="-85" r="22" fill="#061f24" stroke="${accent}" stroke-width="2.5"/>
          <circle cx="125" cy="-95" r="22" fill="#061f24" stroke="${secondary}" stroke-width="2.5"/>
          <circle cx="-90" cy="95" r="22" fill="#061f24" stroke="${secondary}" stroke-width="2.5"/>
          <circle cx="115" cy="85" r="22" fill="#061f24" stroke="${accent}" stroke-width="2.5"/>
          <circle cx="0" cy="-20" r="34" fill="#07282f" stroke="${accent}" stroke-width="3"/>
          <circle cx="0" cy="-20" r="10" fill="${accent}"/>
          <circle cx="-130" cy="-85" r="6" fill="${accent}"/>
          <circle cx="125" cy="-95" r="6" fill="${secondary}"/>
          <circle cx="-90" cy="95" r="6" fill="${secondary}"/>
          <circle cx="115" cy="85" r="6" fill="${accent}"/>
        </g>`;
    case 'voice':
      return `
        <g transform="translate(920 355)" fill="none">
          <circle r="155" stroke="${accent}" stroke-opacity="0.16" stroke-width="1.5"/>
          <circle r="115" stroke="${secondary}" stroke-opacity="0.25" stroke-width="1.5" stroke-dasharray="8 8"/>
          <rect x="-132" y="-18" width="14" height="36" rx="7" fill="${accent}" fill-opacity="0.5"/>
          <rect x="-104" y="-44" width="14" height="88" rx="7" fill="${accent}" fill-opacity="0.7"/>
          <rect x="-76" y="-82" width="14" height="164" rx="7" fill="${secondary}"/>
          <rect x="-48" y="-56" width="14" height="112" rx="7" fill="${accent}"/>
          <rect x="-20" y="-108" width="14" height="216" rx="7" fill="${accent}"/>
          <rect x="8" y="-72" width="14" height="144" rx="7" fill="${secondary}"/>
          <rect x="36" y="-96" width="14" height="192" rx="7" fill="${accent}"/>
          <rect x="64" y="-50" width="14" height="100" rx="7" fill="${accent}" fill-opacity="0.8"/>
          <rect x="92" y="-32" width="14" height="64" rx="7" fill="${secondary}" fill-opacity="0.75"/>
          <rect x="120" y="-14" width="14" height="28" rx="7" fill="${accent}" fill-opacity="0.45"/>
        </g>`;
    case 'sensor':
      return `
        <g transform="translate(920 355)" fill="none">
          <rect x="-155" y="-120" width="310" height="240" rx="16" fill="#061922" stroke="${accent}" stroke-opacity="0.55" stroke-width="2"/>
          <line x1="-130" y1="-60" x2="130" y2="-60" stroke="${accent}" stroke-opacity="0.16" stroke-width="1"/>
          <line x1="-130" y1="0" x2="130" y2="0" stroke="${accent}" stroke-opacity="0.16" stroke-width="1"/>
          <line x1="-130" y1="60" x2="130" y2="60" stroke="${accent}" stroke-opacity="0.16" stroke-width="1"/>
          <polyline points="-130,52 -88,34 -52,-12 -14,18 28,-54 68,-28 102,-78 130,-42" stroke="${accent}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
          <polyline points="-130,78 -80,66 -32,48 16,60 66,18 130,32" stroke="${secondary}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" stroke-opacity="0.8"/>
          <circle cx="28" cy="-54" r="6" fill="${accent}"/>
          <circle cx="102" cy="-78" r="6" fill="${secondary}"/>
        </g>`;
    case 'led':
      return `
        <g transform="translate(920 355)" fill="none">
          <rect x="-140" y="-140" width="280" height="280" rx="22" fill="#07181d" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
          <circle cx="-68" cy="-68" r="26" fill="${accent}" fill-opacity="0.9"/>
          <circle cx="0" cy="-68" r="26" fill="${secondary}" fill-opacity="0.75"/>
          <circle cx="68" cy="-68" r="26" fill="${accent}" fill-opacity="0.5"/>
          <circle cx="-68" cy="0" r="26" fill="${secondary}" fill-opacity="0.55"/>
          <circle cx="0" cy="0" r="26" fill="#e8fcff" fill-opacity="0.92"/>
          <circle cx="68" cy="0" r="26" fill="${accent}" fill-opacity="0.88"/>
          <circle cx="-68" cy="68" r="26" fill="${accent}" fill-opacity="0.65"/>
          <circle cx="0" cy="68" r="26" fill="${secondary}" fill-opacity="0.85"/>
          <circle cx="68" cy="68" r="26" fill="${accent}" fill-opacity="0.4"/>
        </g>`;
    case 'display':
    case 'power':
    case 'utilities':
    default:
      return `
        <g transform="translate(920 355)" fill="none">
          <rect x="-126" y="-156" width="252" height="312" rx="18" fill="#051a20" stroke="${accent}" stroke-width="2.5"/>
          <rect x="-94" y="-118" width="188" height="148" rx="8" fill="#0a2b34" stroke="${secondary}" stroke-width="2"/>
          <rect x="-72" y="-92" width="144" height="96" rx="4" fill="#041318" stroke="${accent}" stroke-opacity="0.4" stroke-width="1"/>
          <text x="0" y="-36" text-anchor="middle" fill="${accent}" font-family="monospace" font-size="22" font-weight="700">ESP32</text>
          <text x="0" y="-10" text-anchor="middle" fill="${secondary}" font-family="monospace" font-size="11" letter-spacing="2">SYSTEM READY</text>
          ${Array.from({length: 6})
            .map((_, idx) => {
              const y = -112 + idx * 44;
              return `<rect x="-152" y="${y}" width="26" height="14" rx="2" fill="${accent}" fill-opacity="0.75"/>
                      <rect x="126" y="${y}" width="26" height="14" rx="2" fill="${secondary}" fill-opacity="0.75"/>`;
            })
            .join('')}
          <circle cx="0" cy="86" r="14" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-width="2"/>
          <rect x="-34" y="136" width="68" height="22" rx="5" fill="#0d2f38" stroke="${secondary}" stroke-width="1.5"/>
        </g>`;
  }
}

/**
 * Generates a deterministic, XSS-safe, CRT-industrial schematic cover SVG (1280x720)
 * tailored to the repository metadata and AI-selected cover motif.
 */
export function generateBlueprintCoverSvg(input: CoverSvgInput): string {
  const palette = CATEGORY_COLORS[input.category] ?? CATEGORY_COLORS.utilities;
  const accent = sanitizeHexColor(input.accentHex, palette.accent);
  const secondary = sanitizeHexColor(input.secondaryHex, palette.secondary);
  const motif: CoverMotif = input.motif && VALID_MOTIFS.has(input.motif) ? input.motif : palette.motif;

  const nameLines = wrapTextLines(input.name || input.repo, 18, 2);
  const taglineLines = wrapTextLines(input.tagline || 'ESP32 firmware project', 46, 2);
  const chips = (input.chips.length > 0 ? input.chips : ['ESP32']).slice(0, 4);
  const hwLabels = (input.hardwareLabels ?? []).filter(Boolean).slice(0, 4);
  const badge = (input.badgeText || input.latestTag || input.category.toUpperCase()).slice(0, 24).toUpperCase();

  const safeRepo = escapeXml(input.repo.slice(0, 52));
  const safeBadge = escapeXml(badge);

  const chipBadgesSvg = chips
    .map((chip, idx) => {
      const x = 84 + idx * 144;
      return `<g transform="translate(${x} 530)">
        <rect width="132" height="36" rx="3" fill="#07222a" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.4"/>
        <text x="66" y="23" text-anchor="middle" fill="#dcfbff" font-family="monospace" font-size="13" font-weight="600">${escapeXml(chip)}</text>
      </g>`;
    })
    .join('\n');

  const hwBadgesSvg = hwLabels
    .map((label, idx) => {
      const x = 84 + idx * 150;
      const clipped = label.length > 16 ? `${label.slice(0, 15)}…` : label;
      return `<g transform="translate(${x} 590)">
        <rect width="138" height="28" rx="2" fill="#05171d" stroke="${secondary}" stroke-opacity="0.45" stroke-width="1"/>
        <text x="69" y="18" text-anchor="middle" fill="${secondary}" font-family="monospace" font-size="11">${escapeXml(clipped)}</text>
      </g>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720" role="img" aria-label="${escapeXml(input.name)}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#030c10"/>
      <stop offset="55%" stop-color="#05171e"/>
      <stop offset="100%" stop-color="#02090d"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="49%" r="42%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.28"/>
      <stop offset="55%" stop-color="${secondary}" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#030c10" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="${accent}" stroke-opacity="0.07" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <rect width="1280" height="720" fill="url(#grid)"/>
  <rect width="1280" height="720" fill="url(#glow)"/>
  <rect x="28" y="28" width="1224" height="664" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
  <path d="M28 76 L28 28 L76 28 M1204 28 L1252 28 L1252 76 M28 644 L28 692 L76 692 M1204 692 L1252 692 L1252 644" fill="none" stroke="${accent}" stroke-width="4"/>
  <!-- PCB trace accents -->
  <path d="M84 656 H420 L460 616 H700" fill="none" stroke="${secondary}" stroke-opacity="0.32" stroke-width="2"/>
  <circle cx="700" cy="616" r="5" fill="${secondary}" fill-opacity="0.6"/>
  <path d="M740 120 H1120 L1160 160" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-width="2"/>
  <!-- Top badge -->
  <g transform="translate(84 88)">
    <rect width="260" height="34" rx="2" fill="#07222b" stroke="${accent}" stroke-opacity="0.8" stroke-width="1.5"/>
    <text x="16" y="22" fill="${accent}" font-family="monospace" font-size="13" font-weight="700" letter-spacing="1.8">${safeBadge}</text>
  </g>
  <text x="84" y="160" fill="#7bd8e4" font-family="monospace" font-size="18">${safeRepo}</text>
  <!-- Title -->
  ${nameLines
    .map(
      (line, idx) =>
        `<text x="84" y="${262 + idx * 82}" fill="#eefdff" font-family="sans-serif" font-size="72" font-weight="800" letter-spacing="-1">${escapeXml(line)}</text>`,
    )
    .join('\n  ')}
  <!-- Tagline -->
  ${taglineLines
    .map(
      (line, idx) =>
        `<text x="84" y="${392 + nameLines.length * 42 + idx * 32}" fill="#9fd9e3" font-family="sans-serif" font-size="22">${escapeXml(line)}</text>`,
    )
    .join('\n  ')}
  <!-- Chip tags -->
  ${chipBadgesSvg}
  <!-- Detected hardware labels -->
  ${hwBadgesSvg}
  <!-- Right schematic motif -->
  ${renderMotifArtwork(motif, accent, secondary)}
  <text x="1220" y="668" text-anchor="end" fill="#5da9b5" font-family="monospace" font-size="12" letter-spacing="2">ESPHUB // GENERATED SCHEMATIC COVER</text>
</svg>`;
}

/**
 * Normalizes a hardware name/ID to a compact alphanumeric token for deduplication.
 */
export function normalizeHardwareKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const KNOWN_HARDWARE_ALIASES: Record<string, string[]> = {
  bme280: ['bme280', 'gybme280'],
  bmp280: ['bmp280'],
  dht22: ['dht22', 'am2302'],
  ds18b20: ['ds18b20'],
  mpu6050: ['mpu6050', 'gy521'],
  cc1101: ['cc1101', 'smartrccc1101'],
  rc522: ['rc522', 'mfrc522'],
  pn532: ['pn532'],
  'ssd1306-oled': ['ssd1306', 'oled128x64', '096oled'],
  'hc-sr04': ['hcsr04', 'ultrasonic'],
  ws2812b: ['ws2812', 'ws2812b', 'neopixel'],
  'relay-1ch': ['relay1ch', 'srd05vdc', '1channelrelay'],
  'microsd-spi': ['microsd', 'sdcard'],
  'esp32-c3-supermini': ['esp32c3supermini', 'c3supermini'],
  'esp32-c3-devkitm-1': ['esp32c3devkitm1', 'c3devkitm1'],
  'esp32-s3-devkitc-1': ['esp32s3devkitc1', 's3devkitc1'],
  'esp32-devkitc-v4': ['esp32devkitcv4', 'esp32wroom32', 'wroom32devkit'],
  'esp32-c6-devkitc-1': ['esp32c6devkitc1', 'c6devkitc1'],
};

/**
 * Checks whether a candidate board/module already exists in the catalog by ID, name, or alias.
 */
export function findExistingHardwareMatch(
  candidate: {id?: string; name?: string; shortName?: string; chipset?: string},
  existing: Array<{id: string; name: string; shortName?: string; chipset?: string}>,
): {id: string; name: string} | null {
  const candidateKeys = new Set(
    [candidate.id, candidate.name, candidate.shortName, candidate.chipset]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map(normalizeHardwareKey)
      .filter((k) => k.length >= 3),
  );
  if (candidateKeys.size === 0) return null;

  for (const item of existing) {
    const existingKeys = new Set(
      [item.id, item.name, item.shortName, item.chipset]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map(normalizeHardwareKey)
        .filter((k) => k.length >= 3),
    );
    const aliases = KNOWN_HARDWARE_ALIASES[item.id] ?? [];
    for (const a of aliases) existingKeys.add(normalizeHardwareKey(a));

    for (const ck of candidateKeys) {
      if (existingKeys.has(ck)) return {id: item.id, name: item.name};
    }
  }
  return null;
}

/**
 * Validates AI-generated board/module candidates and keeps only genuinely missing items.
 */
export function selectMissingHardwareSpecs(
  rawBoards: unknown,
  rawModules: unknown,
  existingBoards: BoardSpec[],
  existingModules: ModuleSpec[],
): {
  boards: BoardSpec[];
  modules: ModuleSpec[];
  matchedExisting: string[];
} {
  const boards: BoardSpec[] = [];
  const modules: ModuleSpec[] = [];
  const matchedSet = new Set<string>();
  const seenBoardIds = new Set(existingBoards.map((b) => b.id));
  const seenModuleIds = new Set(existingModules.map((m) => m.id));

  if (Array.isArray(rawBoards)) {
    for (const entry of rawBoards.slice(0, 4)) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const match = findExistingHardwareMatch(
        {
          id: typeof obj.id === 'string' ? obj.id : undefined,
          name: typeof obj.name === 'string' ? obj.name : undefined,
          shortName: typeof obj.shortName === 'string' ? obj.shortName : undefined,
        },
        [...existingBoards, ...boards],
      );
      if (match) {
        matchedSet.add(match.name);
        continue;
      }
      const sanitized = sanitizeHardwareSpec({...obj, kind: 'board', source: 'parsed'});
      if (sanitized && sanitized.kind === 'board' && !seenBoardIds.has(sanitized.id)) {
        seenBoardIds.add(sanitized.id);
        boards.push(sanitized);
      }
    }
  }

  if (Array.isArray(rawModules)) {
    for (const entry of rawModules.slice(0, 6)) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const kind = obj.kind === 'board' ? 'sensor' : obj.kind;
      const match = findExistingHardwareMatch(
        {
          id: typeof obj.id === 'string' ? obj.id : undefined,
          name: typeof obj.name === 'string' ? obj.name : undefined,
          shortName: typeof obj.shortName === 'string' ? obj.shortName : undefined,
          chipset: typeof obj.chipset === 'string' ? obj.chipset : undefined,
        },
        [...existingModules, ...modules],
      );
      if (match) {
        matchedSet.add(match.name);
        continue;
      }
      const sanitized = sanitizeHardwareSpec({...obj, kind, source: 'parsed'});
      if (sanitized && sanitized.kind !== 'board' && !seenModuleIds.has(sanitized.id)) {
        seenModuleIds.add(sanitized.id);
        modules.push(sanitized);
      }
    }
  }

  return {
    boards,
    modules,
    matchedExisting: Array.from(matchedSet),
  };
}

/**
 * Formats a safe cover SVG filename from a repo slug or id.
 */
export function buildCoverFilename(repoSlug: string): string {
  const safe = repoSlug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  return `${safe || 'repo-cover'}.svg`;
}

/**
 * Strict JSON schema for Gemini (`gemini-helium`) structured repository analysis.
 */
export function buildAiRepoJsonSchema(): Record<string, unknown> {
  const pinSchema = {
    type: 'object',
    properties: {
      num: {type: 'integer'},
      name: {type: 'string'},
      gpio: {type: 'integer'},
      roles: {
        type: 'array',
        items: {type: 'string'},
      },
      voltage: {type: 'string'},
      notes: {type: 'string'},
    },
    required: ['num', 'name', 'roles', 'voltage'],
  };

  return {
    type: 'object',
    properties: {
      name: {type: 'string', description: 'Clean display name of the project.'},
      tagline: {type: 'string', description: 'Crisp one-line summary (20-140 chars).'},
      category: {
        type: 'string',
        enum: ['rf-security', 'radio-mesh', 'ai-voice', 'sensors-sdr', 'smart-home', 'utilities'],
      },
      chips: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['ESP32', 'ESP32-S2', 'ESP32-S3', 'ESP32-C3', 'ESP32-C5', 'ESP32-C6', 'ESP32-H2', 'ESP32-P4'],
        },
      },
      defaultOffset: {type: 'string', description: 'Hex flash offset like 0x0, 0x1000, or 0x10000.'},
      defaultBaud: {type: 'integer', enum: [115200, 230400, 460800, 921600, 1500000]},
      notes: {type: 'string', description: 'Brief flashing notes, binary hints, or wiring quirks.'},
      dossier: {
        type: 'object',
        properties: {
          plainSummary: {type: 'string'},
          oneLineNot: {type: 'string'},
          isList: {type: 'array', items: {type: 'string'}},
          isNotList: {type: 'array', items: {type: 'string'}},
          needsExtraHardware: {type: 'string'},
          howItWorks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: {type: 'string'},
                detail: {type: 'string'},
              },
              required: ['title', 'detail'],
            },
          },
          bestFor: {type: 'array', items: {type: 'string'}},
          skipIf: {type: 'array', items: {type: 'string'}},
          legalOrSafetyNote: {type: 'string'},
        },
        required: ['plainSummary', 'oneLineNot', 'isList', 'isNotList'],
      },
      cover: {
        type: 'object',
        properties: {
          motif: {
            type: 'string',
            enum: ['rf', 'mesh', 'voice', 'sensor', 'display', 'led', 'power', 'utilities'],
          },
          accentHex: {type: 'string'},
          secondaryHex: {type: 'string'},
          badgeText: {type: 'string'},
          hardwareLabels: {type: 'array', items: {type: 'string'}},
        },
      },
      referencedExistingHardware: {
        type: 'array',
        items: {type: 'string'},
        description: 'Names or IDs of boards/modules already in ESPHub catalog that this repo uses.',
      },
      missingBoards: {
        type: 'array',
        description: 'New ESP32 board definitions referenced by the repo that are NOT already in ESPHub.',
        items: {
          type: 'object',
          properties: {
            id: {type: 'string'},
            name: {type: 'string'},
            shortName: {type: 'string'},
            chip: {
              type: 'string',
              enum: ['esp32', 'esp32s2', 'esp32s3', 'esp32c3', 'esp32c5', 'esp32c6', 'esp32h2', 'esp32p4'],
            },
            mcuArch: {type: 'string'},
            clockMhz: {type: 'integer'},
            flashMb: {type: 'integer'},
            supplyVoltage: {type: 'string'},
            usbConnector: {type: 'string', enum: ['USB-C', 'Micro-USB']},
            description: {type: 'string'},
            warnings: {type: 'array', items: {type: 'string'}},
            defaultSpi: {
              type: 'object',
              properties: {
                sck: {type: 'integer'},
                mosi: {type: 'integer'},
                miso: {type: 'integer'},
                cs: {type: 'integer'},
              },
            },
            defaultI2c: {
              type: 'object',
              properties: {
                sda: {type: 'integer'},
                scl: {type: 'integer'},
              },
            },
            defaultUart: {
              type: 'object',
              properties: {
                tx: {type: 'integer'},
                rx: {type: 'integer'},
              },
            },
            leftPins: {type: 'array', items: pinSchema},
            rightPins: {type: 'array', items: pinSchema},
          },
          required: ['id', 'name', 'chip', 'leftPins', 'rightPins'],
        },
      },
      missingModules: {
        type: 'array',
        description: 'New sensors/displays/RF/RFID/relay/actuator modules referenced by the repo that are NOT already in ESPHub.',
        items: {
          type: 'object',
          properties: {
            kind: {
              type: 'string',
              enum: ['rf', 'rfid', 'sensor', 'display', 'relay', 'actuator', 'storage', 'other'],
            },
            id: {type: 'string'},
            name: {type: 'string'},
            shortName: {type: 'string'},
            chipset: {type: 'string'},
            operatingVoltage: {type: 'string'},
            logicVoltage: {type: 'string'},
            fiveVoltTolerant: {type: 'boolean'},
            bus: {
              type: 'string',
              enum: ['SPI', 'I2C', 'UART', '1-Wire', 'GPIO', 'PWM', 'ADC', 'Mixed'],
            },
            i2cAddresses: {type: 'array', items: {type: 'string'}},
            description: {type: 'string'},
            warnings: {type: 'array', items: {type: 'string'}},
            libraryHint: {type: 'string'},
            pins: {type: 'array', items: pinSchema},
            dataOutputs: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  key: {type: 'string'},
                  label: {type: 'string'},
                  unit: {type: 'string'},
                  dataType: {type: 'string', enum: ['float', 'int', 'hex', 'string', 'bool', 'bytes']},
                  sampleValue: {type: 'string'},
                  direction: {type: 'string', enum: ['module-to-board', 'board-to-module', 'bidirectional']},
                  pinName: {type: 'string'},
                },
                required: ['key', 'label', 'dataType', 'sampleValue', 'direction'],
              },
            },
          },
          required: ['kind', 'id', 'name', 'chipset', 'bus', 'pins'],
        },
      },
    },
    required: ['name', 'tagline', 'category', 'chips', 'defaultOffset', 'defaultBaud', 'dossier'],
  };
}

export function isValidAnyHardwareSpec(spec: unknown): spec is AnyHardwareSpec {
  return sanitizeHardwareSpec(spec) !== null;
}
