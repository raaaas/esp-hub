import type {AppView, FirmwareProject, RepoDossier} from '../types/firmware';
import {buildRepoPath} from '../utils/routeUtils';

export const SITE_URL = 'https://esphub.devs.dev';
export const SITE_NAME = 'ESPHub';

export interface PageMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: 'website' | 'article';
  ogTitle: string;
  ogDescription: string;
  ogImagePath: string;
  ogImageAlt: string;
  jsonLd: Array<Record<string, unknown>>;
}

const HOME_TITLE = 'ESPHub — Flash ESP32 Firmware in Your Browser | Web Serial & Emulator';
const HOME_DESCRIPTION =
  'Flash ESP32 firmware from your browser over Web Serial. Compare Bruce, Meshtastic, SignalSweep, Space Observatory and 20+ projects with step-by-step guides, board profiles and an in-browser emulator.';

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function truncateMeta(value: string, max = 158): string {
  const clean = cleanText(value);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:\s]+$/, '')}…`;
}

export function getHomeMeta(): PageMeta {
  const title = HOME_TITLE;
  const description = truncateMeta(HOME_DESCRIPTION, 160);
  return {
    title,
    description,
    canonicalUrl: `${SITE_URL}/`,
    robots: 'index, follow, max-image-preview:large',
    ogType: 'website',
    ogTitle: 'ESPHub — Flash & Emulate ESP32 Firmware in Your Browser',
    ogDescription: description,
    ogImagePath: '/og/home.jpg',
    ogImageAlt: 'ESPHub — browser-based ESP32 firmware flasher, catalog and guides',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        alternateName: 'ESP-Hub',
        url: `${SITE_URL}/`,
        description,
        inLanguage: 'en',
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Chrome, Edge, Opera (desktop)',
        browserRequirements: 'Requires the Web Serial API (HTTPS, Chromium desktop) for USB flashing.',
        description,
        offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'},
      },
    ],
  };
}

export function getRepoMeta(
  firmware: FirmwareProject,
  dossier: RepoDossier,
  latestTag?: string | null,
): PageMeta {
  const path = buildRepoPath(firmware.id);
  const canonicalUrl = `${SITE_URL}${path}`;
  const version = latestTag || firmware.sampleReleaseTag;
  const title = `${firmware.name} on ESP32 — ${firmware.role}, Wiring & Flash Guide | ESPHub`;
  const description = truncateMeta(
    `${firmware.tagline} ${dossier.plainSummary}`,
    158,
  );
  const ogTitle = `${firmware.name} — ${firmware.role} for ESP32 | ESPHub`;
  const ogDescription = truncateMeta(dossier.oneLineNot || firmware.tagline, 200);
  const howToSteps = dossier.howItWorks.slice(0, 8).map((step, index) => ({
    '@type': 'HowToStep',
    position: index + 1,
    name: cleanText(step.title),
    text: cleanText(step.detail),
  }));
  const jsonLd: Array<Record<string, unknown>> = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {'@type': 'ListItem', position: 1, name: 'ESPHub', item: `${SITE_URL}/`},
        {'@type': 'ListItem', position: 2, name: firmware.name, item: canonicalUrl},
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: firmware.name,
      description: cleanText(dossier.plainSummary),
      applicationCategory: 'DeveloperApplication',
      operatingSystem: firmware.chips.length > 0 ? firmware.chips.join(', ') : 'ESP32',
      url: canonicalUrl,
      softwareVersion: version,
      ...(firmware.repoUrl ? {sameAs: firmware.repoUrl} : {}),
      ...(firmware.license ? {license: firmware.license} : {}),
      offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'},
    },
  ];
  if (howToSteps.length > 0) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: `How to install ${firmware.name} on an ESP32`,
      description: truncateMeta(dossier.plainSummary, 200),
      totalTime: 'PT10M',
      tool: ['ESP32 board', 'USB data cable', 'Chrome or Edge browser'],
      step: howToSteps,
    });
  }
  return {
    title,
    description,
    canonicalUrl,
    robots: 'index, follow, max-image-preview:large',
    ogType: 'article',
    ogTitle,
    ogDescription,
    ogImagePath: `/og/${encodeURIComponent(firmware.id)}.jpg`,
    ogImageAlt: `${firmware.name} — ${firmware.tagline}`,
    jsonLd,
  };
}

export function getMetaForView(
  view: AppView,
  firmware: FirmwareProject,
  dossier: RepoDossier,
  latestTag?: string | null,
): PageMeta {
  if (view === 'repo') return getRepoMeta(firmware, dossier, latestTag);
  if (view === 'select') return getHomeMeta();
  const map: Record<Exclude<AppView, 'select' | 'repo'>, {title: string; description: string}> = {
    studio: {
      title: 'Studio — MicroPython Editor, Replays & Games | ESPHub',
      description:
        'Write MicroPython or Arduino C++ for ESP32-C3, click virtual parts, run via raw REPL, share compressed links, verify replays, and play Signal City.',
    },
    workbench: {
      title: 'Flash Workbench — Web Serial ESP32 Flasher | ESPHub',
      description:
        'Detect your ESP32 board, pick a firmware release, and flash it over Web Serial directly from your browser with live serial logs.',
    },
    emulator: {
      title: 'ESP32 Emulator — Run Firmware in Your Browser (WASM) | ESPHub',
      description:
        'Boot ESP32 firmware in a browser-based WebAssembly emulator with UART console, GPIO telemetry and a virtual HTTP preview.',
    },
    submit: {
      title: 'Add a Project — Submit ESP32 Firmware | ESPHub',
      description:
        'Submit an open-source ESP32 firmware project to the ESPHub catalog with its GitHub releases and installation notes.',
    },
    api: {
      title: 'API Portal — ESPHub Firmware Catalog API',
      description: 'Query and manage ESPHub community firmware entries through the public JSON API.',
    },
    history: {
      title: 'Flash History & Logs | ESPHub',
      description: 'Review past ESP32 flashing sessions recorded locally in your browser.',
    },
  };
  const entry = map[view];
  const description = truncateMeta(entry.description, 158);
  return {
    title: entry.title,
    description,
    canonicalUrl: `${SITE_URL}/`,
    robots: 'noindex, follow',
    ogType: 'website',
    ogTitle: entry.title,
    ogDescription: description,
    ogImagePath: '/og/home.jpg',
    ogImageAlt: 'ESPHub — browser-based ESP32 firmware flasher',
    jsonLd: [],
  };
}

export function absoluteImageUrl(imagePath: string): string {
  if (/^https?:\/\//i.test(imagePath)) return imagePath;
  return `${SITE_URL}${imagePath.startsWith('/') ? '' : '/'}${imagePath}`;
}

/**
 * Keeps document head metadata in sync during client-side SPA navigation.
 * (Initial page loads are rendered with the same values server-side.)
 */
export function applyDocumentMeta(meta: PageMeta): void {
  if (typeof document === 'undefined') return;
  document.title = meta.title;
  const setNamed = (tag: 'meta', attr: 'name' | 'property', key: string, content: string) => {
    let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  };
  setNamed('meta', 'name', 'description', meta.description);
  setNamed('meta', 'name', 'robots', meta.robots);
  setNamed('meta', 'property', 'og:title', meta.ogTitle);
  setNamed('meta', 'property', 'og:description', meta.ogDescription);
  setNamed('meta', 'property', 'og:type', meta.ogType);
  setNamed('meta', 'property', 'og:url', meta.canonicalUrl);
  setNamed('meta', 'property', 'og:image', absoluteImageUrl(meta.ogImagePath));
  setNamed('meta', 'property', 'og:image:alt', meta.ogImageAlt);
  setNamed('meta', 'name', 'twitter:title', meta.ogTitle);
  setNamed('meta', 'name', 'twitter:description', meta.ogDescription);
  setNamed('meta', 'name', 'twitter:image', absoluteImageUrl(meta.ogImagePath));
  setNamed('meta', 'name', 'twitter:image:alt', meta.ogImageAlt);
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = meta.canonicalUrl;
  const ld = document.getElementById('esphub-jsonld');
  if (ld) {
    ld.textContent = JSON.stringify(meta.jsonLd);
  }
}
