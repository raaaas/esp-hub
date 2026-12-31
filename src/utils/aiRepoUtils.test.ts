import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoverFilename,
  extractCoverImageFromReadme,
  findExistingHardwareMatch,
  generateBlueprintCoverSvg,
  sanitizeHexColor,
  sanitizeImageUrl,
  selectMissingHardwareSpecs,
} from './aiRepoUtils';
import {BUILTIN_BOARDS, BUILTIN_MODULES} from './hardwareCatalog';

test('sanitizeImageUrl allows safe cover routes, local images, and https URLs only', () => {
  assert.equal(sanitizeImageUrl('/api/hub/covers/maker-esp-project.svg'), '/api/hub/covers/maker-esp-project.svg');
  assert.equal(sanitizeImageUrl('/images/bruce-640.webp'), '/images/bruce-640.webp');
  assert.equal(sanitizeImageUrl('https://raw.githubusercontent.com/a/b/main/cover.png'), 'https://raw.githubusercontent.com/a/b/main/cover.png');
  assert.equal(sanitizeImageUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeImageUrl('data:image/svg+xml,<svg/>'), undefined);
  assert.equal(sanitizeImageUrl('http://insecure.example/a.png'), undefined);
  assert.equal(sanitizeImageUrl('/api/hub/covers/../../etc/passwd.svg'), undefined);
});

test('extractCoverImageFromReadme skips badges and resolves relative GitHub paths', () => {
  const readme = `
# Cool Sensor Node
![Build Status](https://img.shields.io/github/actions/workflow/status/acme/cool-node/ci.yml)
![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Hardware Banner](./docs/device-banner.png)
![Other](https://raw.githubusercontent.com/acme/cool-node/main/docs/small.jpg)
`;
  const found = extractCoverImageFromReadme(readme, 'acme/cool-node', 'main');
  assert.equal(found, 'https://raw.githubusercontent.com/acme/cool-node/main/docs/device-banner.png');
});

test('extractCoverImageFromReadme returns null when README only has badges', () => {
  const readme = `
![Stars](https://img.shields.io/github/stars/acme/bare)
![License](https://img.shields.io/badge/license-MIT-green)
`;
  assert.equal(extractCoverImageFromReadme(readme, 'acme/bare', 'main'), null);
});

test('extractCoverImageFromReadme resolves HTML img tags and converts blob URLs', () => {
  const readme = `<p align="center"><img src="https://github.com/acme/demo/blob/main/assets/hero.webp" alt="Hero preview" /></p>`;
  assert.equal(
    extractCoverImageFromReadme(readme, 'acme/demo', 'main'),
    'https://raw.githubusercontent.com/acme/demo/main/assets/hero.webp',
  );
});

test('generateBlueprintCoverSvg escapes XML and sanitizes hex colors', () => {
  const svg = generateBlueprintCoverSvg({
    name: '<script>alert("xss")</script>',
    repo: 'evil/<owner>/repo',
    tagline: 'Tests & checks <tags> safely',
    category: 'sensors-sdr',
    chips: ['ESP32-S3', 'ESP32-C6'],
    latestTag: 'v1.2.3',
    motif: 'sensor',
    accentHex: 'red;url(evil)',
    secondaryHex: '#4ade80',
    hardwareLabels: ['BME280', 'SGP41 <VOC>'],
  });
  assert.ok(svg.startsWith('<?xml version="1.0"'));
  assert.ok(svg.includes('<svg'));
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(svg.includes('#60a5fa')); // fallback category accent
  assert.ok(svg.includes('#4ade80'));
  assert.equal(sanitizeHexColor('#12abEF', '#000000'), '#12abEF');
  assert.equal(sanitizeHexColor('not-a-color', '#28e5f5'), '#28e5f5');
});

test('selectMissingHardwareSpecs deduplicates built-in boards/modules and keeps new ones', () => {
  const match = findExistingHardwareMatch(
    {id: 'bosch-bme-280', name: 'BME280', chipset: 'BME280'},
    BUILTIN_MODULES,
  );
  assert.equal(match?.id, 'bme280');

  const res = selectMissingHardwareSpecs(
    [
      {
        id: 'esp32-c3-supermini',
        name: 'ESP32-C3 SuperMini',
        chip: 'esp32c3',
        leftPins: [{num: 1, name: 'GPIO5', gpio: 5, roles: ['gpio'], voltage: '3.3V'}],
        rightPins: [{num: 2, name: 'GND', roles: ['ground'], voltage: '0V'}],
      },
      {
        id: 'lilygo-t-display-s3',
        name: 'LilyGO T-Display S3',
        shortName: 'T-Display S3',
        chip: 'esp32s3',
        leftPins: [{num: 1, name: 'GPIO1', gpio: 1, roles: ['gpio', 'adc'], voltage: '3.3V'}],
        rightPins: [{num: 2, name: 'GND', roles: ['ground'], voltage: '0V'}],
      },
    ],
    [
      {
        kind: 'sensor',
        id: 'bme280',
        name: 'BME280 Sensor',
        chipset: 'BME280',
        bus: 'I2C',
        pins: [{num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'}],
      },
      {
        kind: 'sensor',
        id: 'sgp41-voc-nox',
        name: 'SGP41 VOC/NOx Gas Sensor',
        shortName: 'SGP41 Gas',
        chipset: 'Sensirion SGP41',
        bus: 'I2C',
        i2cAddresses: ['0x59'],
        pins: [
          {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
          {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
          {num: 3, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
          {num: 4, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
        ],
      },
    ],
    BUILTIN_BOARDS,
    BUILTIN_MODULES,
  );

  assert.equal(res.boards.length, 1);
  assert.equal(res.boards[0].id, 'lilygo-t-display-s3');
  assert.equal(res.modules.length, 1);
  assert.equal(res.modules[0].id, 'sgp41-voc-nox');
  assert.ok(res.matchedExisting.some((m) => m.includes('SuperMini')));
  assert.ok(res.matchedExisting.some((m) => m.includes('BME280')));
});

test('buildCoverFilename produces safe lowercase .svg filenames', () => {
  assert.equal(buildCoverFilename('Acme/Cool_ESP32-Node'), 'acme-cool-esp32-node.svg');
});
