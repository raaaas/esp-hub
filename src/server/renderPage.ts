import React from 'react';
import {renderToString} from 'react-dom/server';
import App from '../App';
import {FIRMWARE_CATALOG} from '../data/catalog';
import type {FirmwareProject, RepoSubmission} from '../types/firmware';
import {repoSubmissionToFirmwareProject} from '../utils/hubUtils';
import {getRepoDossier} from '../utils/repoDocs';
import {parseAppRoute} from '../utils/routeUtils';
import type {AppInitialState, HubStatePayload} from '../utils/initialState';
import {
  SITE_NAME,
  SITE_URL,
  absoluteImageUrl,
  getHomeMeta,
  getMetaForView,
  getRepoMeta,
  type PageMeta,
} from '../seo/pageMeta';

export interface RenderPageOptions {
  pathname: string;
  search: string;
  hubState: HubStatePayload;
  cssText: string;
  /** Built module script / preload tags extracted from dist/index.html */
  scriptTags: string;
  /** Repository ids that have a generated /og/<id>.jpg card */
  ogIds: Set<string>;
}

export interface RenderPageResult {
  status: number;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildServerCatalog(hubState: HubStatePayload): FirmwareProject[] {
  const builtInRepos = new Set(
    FIRMWARE_CATALOG.map((fw) => fw.repo?.toLowerCase()).filter(Boolean),
  );
  const approved = hubState.submissions
    .filter((s: RepoSubmission) => s.status === 'approved' && !builtInRepos.has(s.repo.toLowerCase()))
    .map(repoSubmissionToFirmwareProject);
  return [...FIRMWARE_CATALOG, ...approved];
}

function buildHead(meta: PageMeta, options: {
  cssText: string;
  extraHead: string;
}): string {
  const ogImage = absoluteImageUrl(meta.ogImagePath);
  const jsonLd = meta.jsonLd.length > 0 ? safeJsonForScript(meta.jsonLd) : '';
  return [
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="robots" content="${escapeHtml(meta.robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.canonicalUrl)}" />`,
    '<meta name="theme-color" content="#030d10" />',
    '<meta name="color-scheme" content="dark" />',
    `<meta name="application-name" content="${SITE_NAME}" />`,
    '<link rel="icon" href="/favicon.ico" sizes="any" />',
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/manifest.webmanifest" />',
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    '<meta property="og:locale" content="en_US" />',
    `<meta property="og:type" content="${escapeHtml(meta.ogType)}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.ogDescription)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${escapeHtml(meta.ogImageAlt)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(meta.ogTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.ogDescription)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(meta.ogImageAlt)}" />`,
    jsonLd ? `<script type="application/ld+json" id="esphub-jsonld">${jsonLd}</script>` : '',
    options.extraHead,
    `<style>${options.cssText}</style>`,
  ]
    .filter(Boolean)
    .join('\n    ');
}

function buildNotFoundHtml(): string {
  return `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Firmware guide not found | ${SITE_NAME}</title>
    <meta name="robots" content="noindex, follow" />
    <meta name="theme-color" content="#030d10" />
    <style>
      html,body{margin:0;height:100%;background:#030d10;color:#d8f8fc;font-family:system-ui,-apple-system,sans-serif}
      main{max-width:640px;margin:0 auto;padding:12vh 24px;text-align:center}
      h1{font-size:2rem;letter-spacing:.02em;margin:0 0 12px;color:#8df4ff}
      p{color:#a8dce4;line-height:1.6;margin:0 0 24px}
      a{display:inline-block;padding:10px 18px;border:1px solid #28e5f5;color:#021217;background:#28e5f5;text-decoration:none;font-weight:700}
      .brand{color:#28e5f5;letter-spacing:.18em;font-weight:700;margin-bottom:32px}
    </style>
  </head>
  <body>
    <main>
      <div class="brand">${SITE_NAME}</div>
      <h1>404 — Firmware guide not found</h1>
      <p>That repository is not in the current ESPHub catalog. Browse all built-in and community firmware guides from the home page.</p>
      <a href="/">Browse all ESP32 firmware</a>
    </main>
  </body>
</html>`;
}

export function renderPageHtml(options: RenderPageOptions): RenderPageResult {
  const {pathname, search, hubState, cssText, scriptTags, ogIds} = options;
  if (pathname !== '/' && !/^\/repo\/[^/]+\/?$/.test(pathname)) {
    return {status: 404, html: buildNotFoundHtml()};
  }

  const route = parseAppRoute(pathname, search);
  const catalog = buildServerCatalog(hubState);
  const routeMatch = route.fwId ? catalog.find((fw) => fw.id === route.fwId) : undefined;
  if (route.repoPathId && !routeMatch) {
    return {status: 404, html: buildNotFoundHtml()};
  }

  const initialFwId = routeMatch?.id ?? 'space-observatory';
  const firmware = catalog.find((fw) => fw.id === initialFwId) ?? FIRMWARE_CATALOG[0];
  const dossier = getRepoDossier(firmware);

  let meta: PageMeta;
  if (route.view === 'select') {
    meta = getHomeMeta();
  } else if (route.view === 'repo') {
    meta = getRepoMeta(firmware, dossier, firmware.sampleReleaseTag);
  } else {
    // Other views (workbench/emulator/submit/api/history) are client tools — keep them
    // out of the index but still render full SSR markup for fast hydration.
    meta = getMetaForView(route.view, firmware, dossier, firmware.sampleReleaseTag);
  }

  if (meta.ogImagePath !== '/og/home.jpg') {
    const idMatch = meta.ogImagePath.match(/^\/og\/(.+)\.jpg$/);
    const key = idMatch ? decodeURIComponent(idMatch[1]) : '';
    if (!ogIds.has(key)) meta.ogImagePath = '/og/home.jpg';
  }

  const extraHead = '';
  const head = buildHead(meta, {cssText, extraHead});

  const initial: AppInitialState = {
    view: route.view,
    fwId: initialFwId,
    hubState,
    restoreLastFw: route.view === 'select' && !route.fwId,
  };

  let appHtml = '';
  // Only content pages (home + /repo/<id> guides) are server-rendered. Tool views
  // (workbench/emulator/submit/api/history) are lazy-loaded on the client so they
  // mount without a Suspense hydration mismatch.
  if (route.view === 'select' || route.view === 'repo') {
    try {
      const AppComponent = App as unknown as React.ComponentType<{initial?: AppInitialState}>;
      appHtml = renderToString(React.createElement(AppComponent, {initial}));
    } catch (error) {
      console.error('[ssr] App render failed, falling back to client-only render:', error);
      appHtml = '';
    }
  }

  const rootStyle = [
    `--fw-accent:${firmware.theme.accent}`,
    `--fw-accent-soft:${firmware.theme.accentSoft}`,
    `--fw-accent-glow:${firmware.theme.accentGlow}`,
    `--fw-bg:${firmware.theme.bgBase}`,
  ].join(';');

  const html = `<!doctype html>
<html lang="en" class="dark" style="${escapeHtml(rootStyle)}">
  <head>
    ${head}
  </head>
  <body class="bg-[#07090e] text-[#eef2f7] antialiased selection:bg-white/20 selection:text-white">
    <div id="root">${appHtml}</div>
    <script>window.__ESPHUB_INITIAL__=${safeJsonForScript(initial)};</script>
    ${scriptTags}
  </body>
</html>`;

  return {status: 200, html};
}
