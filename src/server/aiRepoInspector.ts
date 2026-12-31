import {GoogleGenAI} from '@google/genai';
import type {EspChipFamily, ReleaseAsset, RepoCategory} from '../types/firmware';
import {ALLOWED_BAUDS, VALID_CATEGORIES, VALID_CHIPS} from '../utils/apiUtils';
import {sanitizeCustomDossier} from '../utils/repoDocs';
import {
  buildAiRepoJsonSchema,
  buildCoverFilename,
  extractCoverImageFromReadme,
  generateBlueprintCoverSvg,
  selectMissingHardwareSpecs,
  type AiCoverSpec,
  type AiInspectResult,
} from '../utils/aiRepoUtils';
import type {BoardSpec, ModuleSpec} from '../utils/hardwareCatalog';
import type {FetchLike} from './githubVerify';

const AI_MODEL = 'gemini-helium';
const GITHUB_SLUG_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

export interface RepoContextData {
  repo: string;
  repoUrl: string;
  name: string;
  description: string;
  defaultBranch: string;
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
  rootEntries: string[];
  readme: string;
  platformioIni: string;
  esphubJson: string;
  cmakeLists: string;
}

export interface AiInspectOutput {
  result: AiInspectResult;
  generatedCoverSvg?: {filename: string; svg: string};
}

let sharedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!sharedAiClient) {
    sharedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
  }
  return sharedAiClient;
}

function detectChipsFromCombined(text: string): EspChipFamily[] {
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

function githubHeaders(): Record<string, string> {
  const token = (process.env.GITHUB_TOKEN ?? process.env.GITHUB_STORE_TOKEN ?? '').trim();
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ESPHub-AI-Inspector',
    ...(token ? {Authorization: `Bearer ${token}`} : {}),
  };
}

async function fetchRawGitHubText(
  slug: string,
  branch: string,
  filePath: string,
  maxChars: number,
  fetchImpl: FetchLike,
): Promise<string> {
  if (!GITHUB_SLUG_RE.test(slug) || slug.includes('..')) return '';
  if (!/^[a-zA-Z0-9._/-]+$/.test(branch) || branch.includes('..')) return '';
  if (!/^[a-zA-Z0-9._/-]+$/.test(filePath) || filePath.includes('..')) return '';
  try {
    const res = await fetchImpl(
      `https://raw.githubusercontent.com/${slug}/${encodeURIComponent(branch)}/${filePath}`,
      {
        headers: {'User-Agent': 'ESPHub-AI-Inspector'},
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return '';
    const text = await res.text();
    return text.slice(0, maxChars);
  } catch {
    return '';
  }
}

export async function fetchRepoContextForAi(
  slug: string,
  fetchImpl: FetchLike = fetch,
): Promise<{ok: true; context: RepoContextData} | {ok: false; status: number; error: string}> {
  if (!GITHUB_SLUG_RE.test(slug) || slug.includes('..')) {
    return {ok: false, status: 400, error: 'Invalid GitHub repository slug.'};
  }

  const headers = githubHeaders();
  const [repoRes, releaseRes, contentsRes] = await Promise.all([
    fetchImpl(`https://api.github.com/repos/${slug}`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    }),
    fetchImpl(`https://api.github.com/repos/${slug}/releases/latest`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    }).catch(() => null),
    fetchImpl(`https://api.github.com/repos/${slug}/contents`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    }).catch(() => null),
  ]);

  if (!repoRes.ok) {
    return {
      ok: false,
      status: repoRes.status === 404 ? 404 : 502,
      error:
        repoRes.status === 404
          ? `Repository "${slug}" was not found on GitHub.`
          : `GitHub API returned ${repoRes.status} while reading ${slug}.`,
    };
  }

  const repoJson = (await repoRes.json()) as {
    full_name?: string;
    name?: string;
    description?: string | null;
    default_branch?: string;
    html_url?: string;
    homepage?: string | null;
    stargazers_count?: number;
    forks_count?: number;
    pushed_at?: string;
    topics?: string[];
    license?: {spdx_id?: string; name?: string} | null;
  };

  const canonicalSlug = repoJson.full_name || slug;
  const defaultBranch = repoJson.default_branch || 'main';

  let latestTag: string | null = null;
  let binAssets: ReleaseAsset[] = [];
  if (releaseRes && releaseRes.ok) {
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

  let rootEntries: string[] = [];
  let readmeFilename = 'README.md';
  let hasPlatformio = false;
  let hasEsphubJson = false;
  let hasCmake = false;

  if (contentsRes && contentsRes.ok) {
    const list = (await contentsRes.json().catch(() => [])) as Array<{name?: string; type?: string}>;
    if (Array.isArray(list)) {
      rootEntries = list
        .map((entry) => (entry.type === 'dir' ? `${entry.name}/` : String(entry.name || '')))
        .filter(Boolean)
        .slice(0, 60);
      const foundReadme = list.find((e) => /^readme(\.md|\.rst|\.txt)?$/i.test(String(e.name || '')));
      if (foundReadme?.name) readmeFilename = foundReadme.name;
      hasPlatformio = list.some((e) => String(e.name || '').toLowerCase() === 'platformio.ini');
      hasEsphubJson = list.some((e) => String(e.name || '').toLowerCase() === 'esphub.json');
      hasCmake = list.some((e) => String(e.name || '') === 'CMakeLists.txt');
    }
  }

  const [readme, platformioIni, esphubJson, cmakeLists] = await Promise.all([
    fetchRawGitHubText(canonicalSlug, defaultBranch, readmeFilename, 14_000, fetchImpl),
    hasPlatformio
      ? fetchRawGitHubText(canonicalSlug, defaultBranch, 'platformio.ini', 6_000, fetchImpl)
      : Promise.resolve(''),
    hasEsphubJson
      ? fetchRawGitHubText(canonicalSlug, defaultBranch, 'esphub.json', 4_000, fetchImpl)
      : Promise.resolve(''),
    hasCmake
      ? fetchRawGitHubText(canonicalSlug, defaultBranch, 'CMakeLists.txt', 3_000, fetchImpl)
      : Promise.resolve(''),
  ]);

  const combinedText = [
    repoJson.name ?? '',
    repoJson.description ?? '',
    ...(repoJson.topics ?? []),
    ...binAssets.map((a) => a.name),
    platformioIni.slice(0, 2000),
    readme.slice(0, 3000),
  ].join(' ');

  return {
    ok: true,
    context: {
      repo: canonicalSlug,
      repoUrl: repoJson.html_url || `https://github.com/${canonicalSlug}`,
      name: repoJson.name || canonicalSlug.split('/')[1],
      description: repoJson.description || '',
      defaultBranch,
      stars: repoJson.stargazers_count ?? 0,
      forks: repoJson.forks_count ?? 0,
      license: repoJson.license?.spdx_id || repoJson.license?.name || null,
      topics: (repoJson.topics ?? []).slice(0, 10),
      updatedAt: (repoJson.pushed_at ?? new Date().toISOString()).slice(0, 10),
      homepageUrl: repoJson.homepage || null,
      latestTag,
      binAssets,
      hasMergedBin: binAssets.some((a) => a.isBinary),
      detectedChips: detectChipsFromCombined(combinedText),
      rootEntries,
      readme,
      platformioIni,
      esphubJson,
      cmakeLists,
    },
  };
}

function formatCatalogSummary(boards: BoardSpec[], modules: ModuleSpec[]): string {
  const boardLines = boards.map((b) => `- ${b.id} | ${b.name} (${b.chip})`).join('\n');
  const modLines = modules.map((m) => `- ${m.id} | ${m.name} (${m.kind}, ${m.bus}, ${m.chipset})`).join('\n');
  return `EXISTING BOARDS:\n${boardLines}\n\nEXISTING MODULES / SENSORS:\n${modLines}`;
}

export interface RunAiRepoInspectionParams {
  slug: string;
  forceGenerateCover?: boolean;
  existingBoards: BoardSpec[];
  existingModules: ModuleSpec[];
  fetchImpl?: FetchLike;
  generateJsonImpl?: (prompt: string, systemInstruction: string) => Promise<Record<string, unknown>>;
}

export async function runAiRepoInspection(
  params: RunAiRepoInspectionParams,
): Promise<{ok: true; output: AiInspectOutput} | {ok: false; status: number; error: string}> {
  const fetched = await fetchRepoContextForAi(params.slug, params.fetchImpl ?? fetch);
  if (!fetched.ok) {
    return fetched;
  }

  const ctx = fetched.context;
  const systemInstruction = [
    'You are ESPHub AI, an embedded systems specialist who reads GitHub ESP32 repositories and populates accurate catalog entries.',
    'Analyze the repository metadata, README, release assets, platformio.ini, esphub.json, and file list.',
    'Fill every required field accurately based ONLY on the repo context and well-known datasheet facts for named parts.',
    'Write honest, plain-English "What It Is" and "What It Is NOT" explanations (at least 3 concise bullets each).',
    'Never invent release binaries or claim hardware testing. If unsure about flash offset, prefer 0x0 for merged .bin or 0x10000 for app-only.',
    'For referencedExistingHardware, list IDs/names from the provided EXISTING BOARDS/MODULES catalog that this repo uses.',
    'For missingBoards and missingModules: ONLY generate specs for specific ESP32 boards or external sensors/displays/RF/RFID/relay/actuator modules explicitly referenced by the repo that are NOT already in the existing catalog. Provide accurate datasheet pinouts (power, ground, bus pins, voltages). If everything used is already in the catalog or the repo uses only generic ESP32 DevKits, return empty arrays.',
    'For cover, pick a matching motif, crisp neon-on-dark accentHex/secondaryHex (#RRGGBB), a short uppercase badgeText, and up to 4 short hardwareLabels.',
    'Return valid JSON matching the requested schema.',
  ].join(' ');

  const prompt = [
    `REPOSITORY: ${ctx.repo}`,
    `NAME: ${ctx.name}`,
    `DESCRIPTION: ${ctx.description || '(none)'}`,
    `TOPICS: ${ctx.topics.join(', ') || '(none)'}`,
    `LICENSE: ${ctx.license || '(unknown)'}`,
    `LATEST RELEASE: ${ctx.latestTag || '(none)'}`,
    `RELEASE ASSETS: ${ctx.binAssets.map((a) => a.name).join(', ') || '(none)'}`,
    `DETECTED CHIPS HINT: ${ctx.detectedChips.join(', ')}`,
    `ROOT FILES: ${ctx.rootEntries.join(', ') || '(unavailable)'}`,
    '',
    formatCatalogSummary(params.existingBoards, params.existingModules),
    '',
    ctx.esphubJson ? `=== esphub.json ===\n${ctx.esphubJson}\n` : '',
    ctx.platformioIni ? `=== platformio.ini ===\n${ctx.platformioIni}\n` : '',
    ctx.cmakeLists ? `=== CMakeLists.txt ===\n${ctx.cmakeLists}\n` : '',
    ctx.readme ? `=== README ===\n${ctx.readme}` : '=== README ===\n(No README found)',
  ]
    .filter(Boolean)
    .join('\n');

  let parsedAi: Record<string, unknown>;
  try {
    if (params.generateJsonImpl) {
      parsedAi = await params.generateJsonImpl(prompt, systemInstruction);
    } else {
      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: AI_MODEL,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: buildAiRepoJsonSchema(),
        },
      });
      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        return {
          ok: false,
          status: 502,
          error: 'AI returned an empty response while analyzing this repository.',
        };
      }
      parsedAi = JSON.parse(rawJson) as Record<string, unknown>;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI analysis failed.';
    if (/PERMISSION_DENIED|API_KEY_INVALID|403|GEMINI_API_KEY/i.test(message)) {
      return {
        ok: false,
        status: 503,
        error:
          'Server Gemini API key is missing or invalid. Please check GEMINI_API_KEY in Settings > Secrets.',
      };
    }
    if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
      return {
        ok: false,
        status: 429,
        error: 'Gemini API rate limit or quota reached. Wait a moment and try again.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: `AI analysis failed: ${message}`,
    };
  }

  // Validate and normalize top-level repository fields
  const rawName = typeof parsedAi.name === 'string' ? parsedAi.name.trim() : '';
  const name = (rawName || ctx.name).slice(0, 64);

  const rawTagline = typeof parsedAi.tagline === 'string' ? parsedAi.tagline.trim() : '';
  const taglineCandidate = rawTagline || ctx.description || `${name} ESP32 firmware project.`;
  const tagline = taglineCandidate.slice(0, 180);

  const rawCategory = String(parsedAi.category ?? 'utilities');
  const category: RepoCategory = VALID_CATEGORIES.has(rawCategory as RepoCategory)
    ? (rawCategory as RepoCategory)
    : 'utilities';

  const rawChips = Array.isArray(parsedAi.chips) ? parsedAi.chips.map((c) => String(c).trim().toUpperCase()) : [];
  const validAiChips = Array.from(new Set(rawChips.filter((c) => VALID_CHIPS.has(c as EspChipFamily)))) as EspChipFamily[];
  const chips = validAiChips.length > 0 ? validAiChips : ctx.detectedChips;

  const rawOffset = typeof parsedAi.defaultOffset === 'string' ? parsedAi.defaultOffset.trim() : '';
  const defaultOffset = /^0x[0-9a-f]+$/i.test(rawOffset) ? rawOffset : '0x0';

  const baudCandidate = Number(parsedAi.defaultBaud);
  const defaultBaud = ALLOWED_BAUDS.has(baudCandidate) ? baudCandidate : 921600;

  const notes = typeof parsedAi.notes === 'string' ? parsedAi.notes.trim().slice(0, 320) : '';
  const dossier = sanitizeCustomDossier(parsedAi.dossier) ?? {};

  // Deduplicate & validate missing boards and sensor/module specs
  const missing = selectMissingHardwareSpecs(
    parsedAi.missingBoards,
    parsedAi.missingModules,
    params.existingBoards,
    params.existingModules,
  );

  const referencedExisting = Array.isArray(parsedAi.referencedExistingHardware)
    ? parsedAi.referencedExistingHardware
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 48))
    : [];
  const matchedExistingHardware = Array.from(new Set([...referencedExisting, ...missing.matchedExisting])).slice(0, 12);

  // Resolve cover image: prefer real README cover image unless forceGenerateCover is set,
  // otherwise generate a crisp, XSS-safe schematic SVG cover.
  const readmeImageUrl = extractCoverImageFromReadme(ctx.readme, ctx.repo, ctx.defaultBranch);
  const coverSpec = (parsedAi.cover && typeof parsedAi.cover === 'object' ? parsedAi.cover : {}) as AiCoverSpec;

  const hwLabels = [
    ...(Array.isArray(coverSpec.hardwareLabels)
      ? coverSpec.hardwareLabels.filter((x): x is string => typeof x === 'string')
      : []),
    ...missing.boards.map((b) => b.shortName),
    ...missing.modules.map((m) => m.shortName),
  ].slice(0, 4);

  let imageUrl: string | null = readmeImageUrl;
  let coverSource: 'readme' | 'generated' | 'none' = readmeImageUrl ? 'readme' : 'none';
  let generatedCoverSvg: {filename: string; svg: string} | undefined;

  if (!readmeImageUrl || params.forceGenerateCover) {
    const filename = buildCoverFilename(ctx.repo);
    const svg = generateBlueprintCoverSvg({
      name,
      repo: ctx.repo,
      tagline,
      category,
      chips,
      latestTag: ctx.latestTag,
      motif: coverSpec.motif,
      accentHex: coverSpec.accentHex,
      secondaryHex: coverSpec.secondaryHex,
      badgeText: coverSpec.badgeText,
      hardwareLabels: hwLabels,
    });
    generatedCoverSvg = {filename, svg};
    imageUrl = `/api/hub/covers/${filename}`;
    coverSource = 'generated';
  }

  const createdSummaryParts: string[] = [];
  if (coverSource === 'generated') createdSummaryParts.push('generated schematic cover');
  else if (coverSource === 'readme') createdSummaryParts.push('README cover image');
  if (missing.boards.length > 0) {
    createdSummaryParts.push(
      `${missing.boards.length} new board${missing.boards.length === 1 ? '' : 's'}`,
    );
  }
  if (missing.modules.length > 0) {
    createdSummaryParts.push(
      `${missing.modules.length} new module${missing.modules.length === 1 ? '' : 's'}/sensor${missing.modules.length === 1 ? '' : 's'}`,
    );
  }

  return {
    ok: true,
    output: {
      result: {
        repo: ctx.repo,
        repoUrl: ctx.repoUrl,
        name,
        tagline,
        description: ctx.description,
        category,
        chips,
        defaultOffset,
        defaultBaud,
        notes,
        stars: ctx.stars,
        forks: ctx.forks,
        license: ctx.license,
        topics: ctx.topics,
        updatedAt: ctx.updatedAt,
        homepageUrl: ctx.homepageUrl,
        latestTag: ctx.latestTag,
        binAssets: ctx.binAssets,
        hasMergedBin: ctx.hasMergedBin,
        detectedChips: ctx.detectedChips,
        dossier,
        imageUrl,
        coverSource,
        readmeImageUrl,
        createdBoards: missing.boards,
        createdModules: missing.modules,
        matchedExistingHardware,
        aiModel: AI_MODEL,
        summaryNote:
          createdSummaryParts.length > 0
            ? `AI populated repo & guide + ${createdSummaryParts.join(', ')}.`
            : 'AI populated repo metadata and full guide.',
      },
      generatedCoverSvg,
    },
  };
}
