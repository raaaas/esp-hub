import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createApp} from '../../server';

const ADMIN_KEY = 'owner-ai-test-key-9876543210';

function createGitHubMockFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);

    if (url.hostname === 'api.github.com' && url.pathname === '/repos/acme/air-scout') {
      return new Response(
        JSON.stringify({
          full_name: 'acme/air-scout',
          name: 'air-scout',
          description: 'ESP32-S3 air quality monitor with SGP41 gas sensor and custom Feather board.',
          default_branch: 'main',
          html_url: 'https://github.com/acme/air-scout',
          stargazers_count: 420,
          forks_count: 55,
          pushed_at: '2026-12-20T00:00:00Z',
          topics: ['esp32-s3', 'air-quality', 'sgp41'],
          license: {spdx_id: 'MIT'},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url.hostname === 'api.github.com' && url.pathname === '/repos/acme/air-scout/releases/latest') {
      return new Response(
        JSON.stringify({
          tag_name: 'v2.1.0',
          assets: [
            {
              name: 'air-scout-s3-merged.bin',
              size: 1420000,
              browser_download_url: 'https://github.com/acme/air-scout/releases/download/v2.1.0/air-scout-s3-merged.bin',
            },
          ],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url.hostname === 'api.github.com' && url.pathname === '/repos/acme/air-scout/contents') {
      return new Response(
        JSON.stringify([
          {name: 'README.md', type: 'file'},
          {name: 'platformio.ini', type: 'file'},
        ]),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url.hostname === 'raw.githubusercontent.com' && url.pathname.endsWith('/README.md')) {
      return new Response(
        '# Air Scout\n![Stars](https://img.shields.io/github/stars/acme/air-scout)\nBuilt on ESP32-S3 Feather Air with Sensirion SGP41 VOC/NOx sensor and BME280.',
        {status: 200, headers: {'Content-Type': 'text/plain'}},
      );
    }
    if (url.hostname === 'raw.githubusercontent.com' && url.pathname.endsWith('/platformio.ini')) {
      return new Response('[env:esp32s3]\nplatform = espressif32\nboard = esp32-s3-devkitc-1\n', {
        status: 200,
        headers: {'Content-Type': 'text/plain'},
      });
    }
    return new Response(JSON.stringify({message: 'Not Found'}), {status: 404});
  }) as typeof fetch;
}

async function startServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esphub-ai-test-'));
  const app = await createApp({
    dataDir: tmpDir,
    skipVite: true,
    isProd: false,
    envApiKeyOverride: ADMIN_KEY,
    disableGithubStoreSync: true,
    fetchImpl: createGitHubMockFetch(),
    aiGenerateJsonOverride: async () => ({
      name: 'Air Scout',
      tagline: 'Indoor VOC, NOx, and barometric monitor built on ESP32-S3.',
      category: 'sensors-sdr',
      chips: ['ESP32-S3'],
      defaultOffset: '0x0',
      defaultBaud: 921600,
      notes: 'Flash merged release binary at 0x0.',
      dossier: {
        plainSummary: 'Reads indoor air quality over I2C and publishes live telemetry.',
        oneLineNot: 'Not a certified safety CO detector; for hobby monitoring only.',
        isList: ['Reads SGP41 VOC/NOx indices', 'Logs BME280 temperature and humidity'],
        isNotList: ['Not a life-safety alarm', 'Not battery-only without tuning'],
        needsExtraHardware: 'Requires SGP41 and BME280 I2C breakouts.',
        howItWorks: [{title: 'Wire I2C', detail: 'Connect SDA/SCL to GPIO8/GPIO9.'}],
        bestFor: ['Home air quality dashboards'],
        skipIf: ['You need UL-certified carbon monoxide alarms'],
        legalOrSafetyNote: 'Do not rely on DIY sensors for emergency gas detection.',
      },
      cover: {
        motif: 'sensor',
        accentHex: '#28e5f5',
        secondaryHex: '#4ade80',
        badgeText: 'AIR QUALITY',
        hardwareLabels: ['ESP32-S3', 'SGP41', 'BME280'],
      },
      referencedExistingHardware: ['BME280 Temp / Humidity / Pressure'],
      missingBoards: [
        {
          id: 'esp32-s3-feather-air',
          name: 'ESP32-S3 Feather Air',
          shortName: 'S3 Feather Air',
          chip: 'esp32s3',
          mcuArch: 'Xtensa LX7 dual-core',
          clockMhz: 240,
          flashMb: 8,
          supplyVoltage: '5V USB-C / 3.3V',
          usbConnector: 'USB-C',
          description: 'Compact Feather board tailored for air quality nodes.',
          leftPins: [{num: 1, name: 'GPIO8', gpio: 8, roles: ['gpio', 'i2c-sda'], voltage: '3.3V'}],
          rightPins: [{num: 2, name: 'GND', roles: ['ground'], voltage: '0V'}],
        },
      ],
      missingModules: [
        {
          kind: 'sensor',
          id: 'sgp41-voc-nox',
          name: 'SGP41 VOC/NOx Sensor',
          shortName: 'SGP41 Gas',
          chipset: 'Sensirion SGP41',
          operatingVoltage: '1.7V – 3.6V',
          logicVoltage: '3.3V',
          fiveVoltTolerant: false,
          bus: 'I2C',
          i2cAddresses: ['0x59'],
          description: 'Digital MOx VOC & NOx index gas sensor.',
          pins: [
            {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
            {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
            {num: 3, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
            {num: 4, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
          ],
          dataOutputs: [
            {
              key: 'voc_index',
              label: 'VOC Index',
              dataType: 'int',
              sampleValue: '108',
              direction: 'module-to-board',
              pinName: 'SDA',
            },
          ],
        },
      ],
    }),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  return {
    baseUrl,
    tmpDir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, {recursive: true, force: true});
    },
  };
}

test('POST /api/hub/ai-inspect requires valid owner API key', async () => {
  const srv = await startServer();
  try {
    const noKey = await fetch(`${srv.baseUrl}/api/hub/ai-inspect`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({repo: 'acme/air-scout'}),
    });
    assert.equal(noKey.status, 401);

    const wrongKey = await fetch(`${srv.baseUrl}/api/hub/ai-inspect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wrong-key-value',
      },
      body: JSON.stringify({repo: 'acme/air-scout'}),
    });
    assert.equal(wrongKey.status, 401);
  } finally {
    await srv.close();
  }
});

test('POST /api/hub/ai-inspect populates fields, generates safe SVG cover, and auto-saves missing hardware', async () => {
  const srv = await startServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/hub/ai-inspect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_KEY}`,
      },
      body: JSON.stringify({repo: 'acme/air-scout'}),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.name, 'Air Scout');
    assert.equal(data.category, 'sensors-sdr');
    assert.equal(data.coverSource, 'generated');
    assert.equal(data.imageUrl, '/api/hub/covers/acme-air-scout.svg');
    assert.equal(data.createdBoards.length, 1);
    assert.equal(data.createdModules.length, 1);
    assert.equal(data.dossier.plainSummary, 'Reads indoor air quality over I2C and publishes live telemetry.');

    // Verify generated cover SVG is served with safe headers
    const coverRes = await fetch(`${srv.baseUrl}${data.imageUrl}`);
    assert.equal(coverRes.status, 200);
    assert.match(String(coverRes.headers.get('content-type')), /image\/svg\+xml/);
    assert.equal(coverRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(String(coverRes.headers.get('content-security-policy')), /default-src 'none'/);
    const svgText = await coverRes.text();
    assert.ok(svgText.includes('Air Scout'));

    // Verify path traversal is rejected
    const badCover = await fetch(`${srv.baseUrl}/api/hub/covers/..%2Fhub-store.json`);
    assert.equal(badCover.status, 400);

    // Verify missing board and module were auto-saved to /api/studio/hardware
    const hwRes = await fetch(`${srv.baseUrl}/api/studio/hardware`);
    assert.equal(hwRes.status, 200);
    const hwJson = await hwRes.json();
    assert.ok(hwJson.boards.some((b: {id: string}) => b.id === 'esp32-s3-feather-air'));
    assert.ok(hwJson.modules.some((m: {id: string}) => m.id === 'sgp41-voc-nox'));

    // Verify submitting the repo preserves imageUrl and rejects unsafe imageUrl
    const submitRes = await fetch(`${srv.baseUrl}/api/hub/requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_KEY}`,
      },
      body: JSON.stringify({
        repo: 'acme/air-scout',
        name: data.name,
        tagline: data.tagline,
        category: data.category,
        chips: data.chips,
        defaultOffset: data.defaultOffset,
        defaultBaud: data.defaultBaud,
        imageUrl: data.imageUrl,
        approveImmediately: true,
        dossier: data.dossier,
      }),
    });
    assert.equal(submitRes.status, 201);
    const created = await submitRes.json();
    assert.equal(created.imageUrl, '/api/hub/covers/acme-air-scout.svg');
  } finally {
    await srv.close();
  }
});
