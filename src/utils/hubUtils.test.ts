import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEspDeckManifest,
  buildReadmeBadgeMarkdown,
  detectChipsFromText,
  filterAndSortRepos,
  formatCompactCount,
  parseGitHubRepoInput,
  repoSubmissionToFirmwareProject,
  validateRepoRequest,
} from './hubUtils';
import type {FirmwareProject, RepoSubmission} from '../types/firmware';

const SAMPLE_REPOS: FirmwareProject[] = [
  {
    id: 'alpha',
    name: 'Alpha Mesh',
    shortName: 'Alpha',
    role: 'LoRa Mesh',
    tagline: 'Encrypted off-grid LoRa radio node.',
    description: 'Mesh firmware.',
    repo: 'example/alpha',
    repoUrl: 'https://github.com/example/alpha',
    homepageUrl: null,
    imageUrl: null,
    scene: 'mesh',
    theme: {
      accent: '#22c55e',
      accentSoft: '#86efac',
      accentGlow: 'rgba(34,197,94,0.2)',
      bgBase: '#050d09',
      surfaceTint: '#09160f',
      terminalText: '#bbf7d0',
      pcbLed: '#22c55e',
    },
    terminalPrompt: 'alpha@esp',
    defaultBaud: 921600,
    supportsErase: true,
    chips: ['ESP32', 'ESP32-S3'],
    capabilities: ['LoRa'],
    bootNote: '0x0',
    boards: [
      {
        id: 'alpha-s3',
        label: 'S3',
        chip: 'ESP32-S3',
        formFactor: 'devkit-s3',
        flashSize: '8MB',
        psramSize: '8MB',
        cpuSpec: 'LX7',
        wifiSpec: 'Wi-Fi 4',
        bluetoothSpec: 'BLE 5',
        builder: 'Example',
        defaultOffset: '0x0',
        usbMode: 'Both',
        programmingMethod: 'boot-en',
        programmingTitle: 'BOOT + EN',
        programmingSummary: 'Hold BOOT',
        programmingSteps: ['Plug in'],
        assetHint: /s3/i,
        notes: '',
      },
    ],
    sampleReleaseTag: 'v1.0.0',
    sampleBinaryName: 'alpha.bin',
    sampleBinarySizeMB: 1.2,
    category: 'radio-mesh',
    baselineStars: 4000,
    baselineInstalls: 120,
    baselineVotes: 45,
    lastUpdated: '2026-10-01',
    hasMergedBin: true,
  },
  {
    id: 'beta',
    name: 'Beta SDR',
    shortName: 'Beta',
    role: 'Orbital SDR',
    tagline: 'Compact C6 satellite signal listener.',
    description: 'SDR firmware.',
    repo: 'example/beta',
    repoUrl: 'https://github.com/example/beta',
    homepageUrl: null,
    imageUrl: null,
    scene: 'space',
    theme: {
      accent: '#60a5fa',
      accentSoft: '#93c5fd',
      accentGlow: 'rgba(96,165,250,0.2)',
      bgBase: '#040812',
      surfaceTint: '#081020',
      terminalText: '#bfdbfe',
      pcbLed: '#60a5fa',
    },
    terminalPrompt: 'beta@esp',
    defaultBaud: 921600,
    supportsErase: true,
    chips: ['ESP32-C6'],
    capabilities: ['SDR'],
    bootNote: '0x0',
    boards: [],
    sampleReleaseTag: 'v2.0.0',
    sampleBinaryName: 'beta.bin',
    sampleBinarySizeMB: 1.4,
    category: 'sensors-sdr',
    baselineStars: 900,
    baselineInstalls: 500,
    baselineVotes: 12,
    lastUpdated: '2026-12-20',
    hasMergedBin: true,
  },
];

test('parseGitHubRepoInput accepts owner/repo and GitHub URLs while rejecting invalid inputs', () => {
  assert.equal(parseGitHubRepoInput('pr3y/Bruce'), 'pr3y/Bruce');
  assert.equal(parseGitHubRepoInput('https://github.com/Aircoookie/WLED'), 'Aircoookie/WLED');
  assert.equal(parseGitHubRepoInput('https://github.com/meshtastic/firmware.git'), 'meshtastic/firmware');
  assert.equal(parseGitHubRepoInput('github.com/78/xiaozhi-esp32/releases'), '78/xiaozhi-esp32');
  assert.equal(parseGitHubRepoInput('https://gitlab.com/user/repo'), null);
  assert.equal(parseGitHubRepoInput('not-a-repo'), null);
  assert.equal(parseGitHubRepoInput(''), null);
});

test('filterAndSortRepos filters by query, chip, category and sorts accurately', () => {
  const byChip = filterAndSortRepos(SAMPLE_REPOS, {
    query: '',
    chip: 'ESP32-C6',
    category: 'all',
    readyOnly: false,
    sort: 'installs',
  });
  assert.deepEqual(byChip.map((r) => r.id), ['beta']);

  const byQuery = filterAndSortRepos(SAMPLE_REPOS, {
    query: 'lora',
    chip: 'all',
    category: 'all',
    readyOnly: false,
    sort: 'installs',
  });
  assert.deepEqual(byQuery.map((r) => r.id), ['alpha']);

  const byStars = filterAndSortRepos(SAMPLE_REPOS, {
    query: '',
    chip: 'all',
    category: 'all',
    readyOnly: false,
    sort: 'stars',
  });
  assert.deepEqual(byStars.map((r) => r.id), ['alpha', 'beta']);

  const byInstallsWithOverride = filterAndSortRepos(
    SAMPLE_REPOS,
    {query: '', chip: 'all', category: 'all', readyOnly: false, sort: 'installs'},
    {alpha: {installs: 900}},
  );
  assert.deepEqual(byInstallsWithOverride.map((r) => r.id), ['alpha', 'beta']);
});

test('validateRepoRequest reports missing and malformed fields clearly', () => {
  const bad = validateRepoRequest({
    repoInput: 'invalid',
    name: 'A',
    tagline: 'short',
    category: 'utilities',
    chips: [],
    defaultOffset: '1234',
    defaultBaud: 921600,
    submitterHandle: '',
    notes: '',
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.repoInput);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.tagline);
  assert.ok(bad.errors.chips);
  assert.ok(bad.errors.defaultOffset);

  const good = validateRepoRequest({
    repoInput: 'https://github.com/Aircoookie/WLED',
    name: 'WLED',
    tagline: 'Control WS2812B LEDs over Wi-Fi from ESP32.',
    category: 'smart-home',
    chips: ['ESP32', 'ESP32-S3'],
    defaultOffset: '0x0',
    defaultBaud: 921600,
    submitterHandle: 'maker',
    notes: 'Great LED hub',
  });
  assert.equal(good.ok, true);
  assert.equal(good.repoSlug, 'Aircoookie/WLED');
});

test('formatCompactCount and detectChipsFromText format and parse accurately', () => {
  assert.equal(formatCompactCount(420), '420');
  assert.equal(formatCompactCount(1500), '1.5k');
  assert.equal(formatCompactCount(14200), '14k');
  assert.deepEqual(detectChipsFromText('Built for ESP32-S3 and ESP32-C6 boards'), ['ESP32-S3', 'ESP32-C6']);
});

test('buildEspDeckManifest, badge markdown, and submission conversion produce valid outputs', () => {
  const manifest = JSON.parse(buildEspDeckManifest(SAMPLE_REPOS[0]));
  assert.equal(manifest.schema, 'espdeck/v1');
  assert.equal(manifest.repo, 'example/alpha');

  const badge = buildReadmeBadgeMarkdown(SAMPLE_REPOS[0], 'https://espdeck.example');
  assert.match(badge, /Flash%20on-ESPDeck/);
  assert.match(badge, /fw=alpha/);

  const sub: RepoSubmission = {
    id: 'req-wled',
    repo: 'Aircoookie/WLED',
    repoUrl: 'https://github.com/Aircoookie/WLED',
    name: 'WLED',
    tagline: 'Fast, feature-rich LED strip controller for ESP32.',
    category: 'smart-home',
    chips: ['ESP32', 'ESP32-S3', 'ESP32-C3'],
    defaultOffset: '0x0',
    defaultBaud: 921600,
    hasReleaseBin: true,
    latestTag: 'v0.15.0',
    stars: 15200,
    license: 'MIT',
    submitterHandle: 'led-builder',
    notes: 'Includes presets and DDP sync.',
    votes: 18,
    status: 'approved',
    createdAt: '2026-12-20',
  };
  const fw = repoSubmissionToFirmwareProject(sub);
  assert.equal(fw.repo, 'Aircoookie/WLED');
  assert.equal(fw.boards.length, 3);
  assert.equal(fw.isCommunity, true);
  assert.equal(fw.hasMergedBin, true);
});
