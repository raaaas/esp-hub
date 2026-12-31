import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createApp} from '../../server';

const ADMIN_KEY = 'test-admin-key-1234567890';

function createGitHubStatsMockFetch() {
  return (async (input: RequestInfo | URL) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(urlStr);
    if (u.hostname === 'raw.githubusercontent.com' && u.pathname.endsWith('/data/github-stats.json')) {
      return new Response(
        JSON.stringify({
          'pr3y/bruce': {stars: 4242, forks: 42, updatedAt: '2026-12-31'},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (u.hostname === 'api.github.com') {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] === 'repos' && parts.length === 3) {
        const slug = `${parts[1]}/${parts[2]}`;
        const stars = slug.toLowerCase() === 'foo/bar' ? 1234 : 500 + (slug.length % 50);
        return new Response(
          JSON.stringify({
            full_name: slug,
            name: parts[2],
            description: `Mocked description for ${slug}`,
            html_url: `https://github.com/${slug}`,
            homepage: null,
            stargazers_count: stars,
            forks_count: 56,
            pushed_at: '2026-12-31T01:02:03Z',
            topics: [],
            license: {spdx_id: 'MIT', name: 'MIT'},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (parts[0] === 'repos' && parts.length === 4 && parts[3] === 'releases') {
        const slug = `${parts[1]}/${parts[2]}`;
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.0',
            html_url: `https://github.com/${slug}/releases/tag/v1.0.0`,
            assets: [
              {
                name: 'firmware.bin',
                size: 1024,
                browser_download_url: `https://github.com/${slug}/releases/download/v1.0.0/firmware.bin`,
              },
            ],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
    }
    return new Response(JSON.stringify({message: `Unmocked URL: ${urlStr}`}), {status: 404});
  }) as typeof fetch;
}

async function startTestApp(options: {dataDir: string}) {
  const app = await createApp({
    dataDir: options.dataDir,
    skipVite: true,
    isProd: false,
    envApiKeyOverride: ADMIN_KEY,
    disableGithubStoreSync: true,
    fetchImpl: createGitHubStatsMockFetch(),
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Unexpected server address');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('POST /api/v1/repos fetches live GitHub stars/forks instead of trusting caller payload', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esphub-stars-onadd-'));
  const srv = await startTestApp({dataDir});
  t.after(async () => {
    await srv.close();
    fs.rmSync(dataDir, {recursive: true, force: true});
  });

  const res = await fetch(`${srv.baseUrl}/api/v1/repos`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-API-Key': ADMIN_KEY},
    body: JSON.stringify({
      repo: 'foo/bar',
      name: 'Foo Bar',
      tagline: 'Mocked firmware project for star-refresh test.',
      category: 'utilities',
      chips: ['ESP32-S3'],
      defaultOffset: '0x0',
      defaultBaud: 921600,
      hasReleaseBin: true,
      latestTag: 'v1.0.0',
      stars: 999,
      license: 'MIT',
      submitterHandle: '@test-bot',
      notes: 'test note',
      status: 'approved',
    }),
  });
  assert.equal(res.status, 201);
  const created = (await res.json()) as {
    action: string;
    repo: {stars: number; forks: number; repo: string};
  };
  assert.equal(created.action, 'created');
  assert.equal(created.repo.stars, 1234);
  assert.equal(created.repo.forks, 56);

  const state = (await (await fetch(`${srv.baseUrl}/api/hub/state`)).json()) as {
    githubStats: Record<string, {stars: number; forks: number; updatedAt?: string}>;
    submissions: Array<{repo: string; stars?: number}>;
  };
  assert.equal(state.githubStats['foo/bar']?.stars, 1234);
  assert.equal(state.githubStats['foo/bar']?.forks, 56);
  assert.equal(state.githubStats['foo/bar']?.updatedAt, '2026-12-31');
  assert.equal(state.submissions.find((s) => s.repo === 'foo/bar')?.stars, 1234);

  const repos = (await (await fetch(`${srv.baseUrl}/api/v1/repos?status=all`)).json()) as {
    repos: Array<{repo: string; source: string; stars?: number | null; forks?: number | null}>;
  };
  const foo = repos.repos.find((r) => r.repo === 'foo/bar');
  assert.equal(foo?.stars, 1234);
  assert.equal(foo?.forks, 56);
  const bruce = repos.repos.find((r) => r.repo === 'pr3y/Bruce');
  assert.equal(typeof bruce?.stars, 'number');
  assert.equal(typeof bruce?.forks, 'number');

  const persisted = JSON.parse(fs.readFileSync(path.join(dataDir, 'hub-store.json'), 'utf-8')) as {
    githubStats: Record<string, {stars: number}>;
    submissions: Array<{repo: string; stars?: number}>;
  };
  assert.equal(persisted.githubStats['foo/bar']?.stars, 1234);
  assert.equal(persisted.submissions.find((s) => s.repo === 'foo/bar')?.stars, 1234);
});

test('server serves stats published by the scheduled GitHub Action workflow', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esphub-stars-action-'));
  const srv = await startTestApp({dataDir});
  t.after(async () => {
    await srv.close();
    fs.rmSync(dataDir, {recursive: true, force: true});
  });

  const state = (await (await fetch(`${srv.baseUrl}/api/hub/state`)).json()) as {
    githubStats: Record<string, {stars: number; forks: number; updatedAt?: string}>;
    submissions: Array<{repo: string; stars?: number}>;
  };
  assert.equal(state.githubStats['pr3y/bruce']?.stars, 4242);
  assert.equal(state.githubStats['pr3y/bruce']?.forks, 42);
  const wled = state.submissions.find((s) => s.repo === 'Aircoookie/WLED');
  assert.equal(typeof wled?.stars, 'number');

  const repos = (await (await fetch(`${srv.baseUrl}/api/v1/repos?status=all`)).json()) as {
    repos: Array<{repo: string; stars?: number | null}>;
  };
  assert.equal(repos.repos.find((r) => r.repo === 'pr3y/Bruce')?.stars, 4242);
});
