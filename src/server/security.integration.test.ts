import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createApp, type CreateAppOptions} from '../../server';
import {
  computeSha256Hex,
  verifyFirmwareIntegrity,
} from '../utils/integrityUtils';
import {
  CHALLENGE_TTL_MS,
  formatReadmeComment,
  formatVerifyDirective,
} from '../utils/ownershipUtils';

const ADMIN_KEY = 'admin-test-secret-key-1234567890';

interface MockState {
  repoMeta: Record<string, {full_name: string; private?: boolean; default_branch: string}>;
  files: Record<string, string>; // key: `${owner/repo}:${filePath}:${branch}`
  firmwareBytes: Uint8Array;
  firmwareContentLengthOverride?: number;
  redirectTo?: string;
}

function createMockFetch(state: MockState): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);

    // GitHub API: repo metadata
    const metaMatch = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)$/);
    if (url.hostname === 'api.github.com' && metaMatch) {
      const key = metaMatch[1].toLowerCase();
      const meta = state.repoMeta[key];
      if (!meta) return new Response(JSON.stringify({message: 'Not Found'}), {status: 404});
      return new Response(JSON.stringify(meta), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }

    // GitHub API: contents endpoint (.esphub-verify or README.md)
    const contentMatch = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/);
    if (url.hostname === 'api.github.com' && contentMatch) {
      const repoKey = contentMatch[1].toLowerCase();
      const filePath = decodeURIComponent(contentMatch[2]);
      const branch = url.searchParams.get('ref') || 'main';
      const content = state.files[`${repoKey}:${filePath}:${branch}`];
      if (content === undefined) {
        return new Response(JSON.stringify({message: 'Not Found'}), {status: 404});
      }
      return new Response(content, {
        status: 200,
        headers: {'Content-Type': 'text/plain; charset=utf-8'},
      });
    }

    // Simulated GitHub release download
    if (url.hostname === 'github.com' && url.pathname.endsWith('/firmware.bin')) {
      if (state.redirectTo) {
        if (init?.redirect === 'manual') {
          return new Response(null, {status: 302, headers: {Location: state.redirectTo}});
        }
      }
      const len = state.firmwareContentLengthOverride ?? state.firmwareBytes.byteLength;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(state.firmwareBytes);
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(len),
        },
      });
    }

    // Blocked non-GitHub redirect target
    if (url.hostname === 'evil.example') {
      throw new Error('SSRF guard failed: should never fetch evil.example');
    }

    return new Response(JSON.stringify({message: `Unmocked URL: ${urlStr}`}), {status: 404});
  }) as typeof fetch;
}

async function startTestServer(options?: {
  rateLimits?: CreateAppOptions['rateLimits'];
  mockState?: MockState;
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esphub-sec-test-'));
  const mockState: MockState = options?.mockState ?? {
    repoMeta: {
      'owner-a/repo-a': {full_name: 'owner-a/repo-a', private: false, default_branch: 'main'},
      'owner-b/repo-b': {full_name: 'owner-b/repo-b', private: false, default_branch: 'main'},
    },
    files: {},
    firmwareBytes: new TextEncoder().encode('ESP32-TEST-FIRMWARE-IMAGE-V1'),
  };

  const app = await createApp({
    dataDir: tmpDir,
    skipVite: true,
    isProd: true,
    envApiKeyOverride: ADMIN_KEY,
    disableGithubStoreSync: true,
    fetchImpl: createMockFetch(mockState),
    rateLimits: options?.rateLimits,
    cspMode: 'report-only',
    frameAncestors: "'self'",
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Unexpected server address');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    tmpDir,
    mockState,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, {recursive: true, force: true});
    },
  };
}

test('ESPHub security integration: all 12 core requirements and abuse protections', async (t) => {
  const ctx = await startTestServer({
    rateLimits: {
      vote: {name: 'vote', maxRequests: 3, windowMs: 60_000},
      submit: {name: 'submit', maxRequests: 3, windowMs: 60_000},
      claimChallenge: {name: 'claim-challenge', maxRequests: 5, windowMs: 60_000},
      claimVerify: {name: 'claim-verify', maxRequests: 5, windowMs: 60_000},
      install: {name: 'install', maxRequests: 3, windowMs: 60_000},
      firmwareDownload: {name: 'firmware-download', maxRequests: 5, windowMs: 60_000},
    },
  });
  t.after(() => ctx.close());

  const {baseUrl, mockState, tmpDir} = ctx;

  // 12. Security headers do not break ESP32 flashing
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(healthRes.headers.get('permissions-policy') ?? '', /serial=\(self\)/);
  assert.match(healthRes.headers.get('permissions-policy') ?? '', /usb=\(self\)/);
  assert.equal(healthRes.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal(healthRes.headers.get('content-security-policy'), "frame-ancestors 'self'");
  const cspReportOnly = healthRes.headers.get('content-security-policy-report-only') ?? '';
  assert.match(cspReportOnly, /'wasm-unsafe-eval'/);
  assert.match(cspReportOnly, /worker-src 'self' blob:/);

  // Anonymous global admin claim endpoint is disabled
  const claimAdminRes = await fetch(`${baseUrl}/api/v1/auth/claim`, {method: 'POST'});
  assert.equal(claimAdminRes.status, 403);

  // 1. Anonymous visitors can browse projects
  const stateRes = await fetch(`${baseUrl}/api/hub/state`);
  assert.equal(stateRes.status, 200);
  const stateJson = (await stateRes.json()) as {submissions: Array<Record<string, unknown>>};
  assert.ok(Array.isArray(stateJson.submissions) && stateJson.submissions.length > 0);
  const reposRes = await fetch(`${baseUrl}/api/v1/repos`);
  assert.equal(reposRes.status, 200);

  // 2. Anonymous visitors can vote (and invalid delta is rejected)
  const badVoteRes = await fetch(`${baseUrl}/api/hub/repos/bruce/vote`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({delta: 999}),
  });
  assert.equal(badVoteRes.status, 400);

  const vote1 = await fetch(`${baseUrl}/api/hub/repos/bruce/vote`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({delta: 1}),
  });
  assert.equal(vote1.status, 200);

  // 3. Anonymous visitors can submit projects (rate-limited at 2/min in this test)
  const submitA = await fetch(`${baseUrl}/api/hub/requests`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      repo: 'owner-a/repo-a',
      name: 'Repo A Firmware',
      tagline: 'Anonymous community submission for Repo A.',
      category: 'utilities',
      chips: ['ESP32'],
    }),
  });
  assert.equal(submitA.status, 201);
  const projectA = (await submitA.json()) as {id: string; repo: string};

  // Anonymous visitors cannot bypass review via approveImmediately
  const submitBypass = await fetch(`${baseUrl}/api/hub/requests`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      repo: 'owner-b/repo-b',
      name: 'Repo B Firmware',
      tagline: 'Attempted immediate publish without admin key.',
      approveImmediately: true,
    }),
  });
  assert.equal(submitBypass.status, 401);

  // Valid second anonymous submission succeeds
  const submitB = await fetch(`${baseUrl}/api/hub/requests`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      repo: 'owner-b/repo-b',
      name: 'Repo B Firmware',
      tagline: 'Anonymous community submission for Repo B.',
      category: 'utilities',
      chips: ['ESP32-S3'],
    }),
  });
  assert.equal(submitB.status, 201);
  const projectB = (await submitB.json()) as {id: string; repo: string};

  // 11. Rate limits work without requiring login (3rd submit & 4th vote hit 429)
  const submitRateLimited = await fetch(`${baseUrl}/api/hub/requests`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      repo: 'owner-c/repo-c',
      name: 'Repo C',
      tagline: 'Should be rate limited without login.',
    }),
  });
  assert.equal(submitRateLimited.status, 429);
  assert.ok(Number(submitRateLimited.headers.get('retry-after')) >= 1);

  // Oversized JSON request rejected cleanly with 413
  const oversized = await fetch(`${baseUrl}/api/hub/repos/bruce/vote`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({padding: 'x'.repeat(140_000)}),
  });
  assert.equal(oversized.status, 413);

  // Vote limit: vote1 + badVote(counted at middleware) = 2; 3rd allowed; 4th -> 429
  const vote3 = await fetch(`${baseUrl}/api/hub/repos/bruce/vote`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({delta: 1}),
  });
  assert.equal(vote3.status, 200);
  const vote4 = await fetch(`${baseUrl}/api/hub/repos/bruce/vote`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({delta: 1}),
  });
  assert.equal(vote4.status, 429);

  // 4. Anonymous visitors cannot modify protected project settings
  const anonGuide = await fetch(`${baseUrl}/api/hub/requests/${projectA.id}/guide`, {
    method: 'PATCH',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({dossier: {plainSummary: 'Unauthorized edit'}}),
  });
  assert.equal(anonGuide.status, 401);

  const anonHardwareDelete = await fetch(`${baseUrl}/api/studio/hardware/custom-item`, {
    method: 'DELETE',
  });
  assert.equal(anonHardwareDelete.status, 401);

  // Reject challenge bound to an arbitrary mismatched repo
  const badChallengeReq = await fetch(`${baseUrl}/api/hub/projects/${projectA.id}/claim/challenge`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({repo: 'evil-org/fake-repo'}),
  });
  assert.equal(badChallengeReq.status, 400);

  // Generate legitimate challenge for Repo A
  const chARes = await fetch(`${baseUrl}/api/hub/projects/${projectA.id}/claim/challenge`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({}),
  });
  assert.equal(chARes.status, 201);
  const chA = (await chARes.json()) as {
    challengeId: string;
    challenge: string;
    repo: string;
    directive: string;
    readmeSnippet: string;
  };
  assert.match(chA.challenge, /^[a-f0-9]{64}$/);
  assert.equal(chA.repo, 'owner-a/repo-a');

  // 5. An unverified repository (or badge-only README) cannot claim a project
  mockState.files['owner-a/repo-a:README.md:main'] =
    '# Repo A\n![ESPHub](https://esphub.dev/badge.svg)\n';
  const unverifiedRes = await fetch(`${baseUrl}/api/hub/projects/${projectA.id}/claim/verify`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({challengeId: chA.challengeId}),
  });
  assert.equal(unverifiedRes.status, 403);

  // 7. A challenge for repository A cannot claim repository B (even if B hosts A's challenge)
  mockState.files['owner-b/repo-b:.esphub-verify:main'] = formatVerifyDirective(chA.challenge);
  const crossClaimRes = await fetch(`${baseUrl}/api/hub/projects/${projectB.id}/claim/verify`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({challengeId: chA.challengeId}),
  });
  assert.equal(crossClaimRes.status, 400);

  // 8. A valid repository challenge successfully claims its project (.esphub-verify)
  mockState.files['owner-a/repo-a:.esphub-verify:main'] = `${formatVerifyDirective(chA.challenge)}\n`;
  const verifiedRes = await fetch(`${baseUrl}/api/hub/projects/${projectA.id}/claim/verify`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({challengeId: chA.challengeId}),
  });
  assert.equal(verifiedRes.status, 200);
  const verified = (await verifiedRes.json()) as {
    claimed: boolean;
    ownerToken: string;
    verifiedVia: string;
  };
  assert.equal(verified.claimed, true);
  assert.equal(verified.verifiedVia, 'dotfile');
  assert.ok(verified.ownerToken.startsWith('esphub_own_'));

  // Challenge is single-use: replaying it must fail with 409
  const replayRes = await fetch(`${baseUrl}/api/hub/projects/${projectA.id}/claim/verify`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({challengeId: chA.challengeId}),
  });
  assert.equal(replayRes.status, 409);

  // Project A owner token CAN modify Project A's guide
  const ownerGuideOk = await fetch(`${baseUrl}/api/hub/requests/${projectA.id}/guide`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${verified.ownerToken}`,
    },
    body: JSON.stringify({dossier: {plainSummary: 'Owner-authored setup guide for Repo A.'}}),
  });
  assert.equal(ownerGuideOk.status, 200);

  // Project A owner token CANNOT modify Project B's guide
  const ownerWrongProject = await fetch(`${baseUrl}/api/hub/requests/${projectB.id}/guide`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${verified.ownerToken}`,
    },
    body: JSON.stringify({dossier: {plainSummary: 'Should be forbidden.'}}),
  });
  assert.equal(ownerWrongProject.status, 403);

  // 9. Project-owner credentials cannot access global admin functionality
  const ownerApproveAdmin = await fetch(`${baseUrl}/api/hub/requests/${projectA.id}/approve`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${verified.ownerToken}`},
  });
  assert.equal(ownerApproveAdmin.status, 401);

  const ownerCreateRepoAdmin = await fetch(`${baseUrl}/api/v1/repos`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${verified.ownerToken}`,
    },
    body: JSON.stringify({repo: 'evil/unauthorized'}),
  });
  assert.equal(ownerCreateRepoAdmin.status, 401);

  // Global admin key still works on admin endpoints
  const adminApprove = await fetch(`${baseUrl}/api/hub/requests/${projectA.id}/approve`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${ADMIN_KEY}`},
  });
  assert.equal(adminApprove.status, 200);

  // Public project & ownership data must never leak token hashes, salts, or plaintext token
  const publicAfterClaim = await fetch(`${baseUrl}/api/hub/state`);
  const publicText = await publicAfterClaim.text();
  assert.equal(publicText.includes(verified.ownerToken), false);
  assert.equal(publicText.includes('"hash"'), false);
  assert.equal(publicText.includes('"salt"'), false);
  assert.equal(publicText.includes('ownerAuth'), false);

  // README.md HTML comment verification succeeds for Project B
  const chBRes = await fetch(`${baseUrl}/api/hub/projects/${projectB.id}/claim/challenge`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({}),
  });
  assert.equal(chBRes.status, 201);
  const chB = (await chBRes.json()) as {challengeId: string; challenge: string};
  mockState.files['owner-b/repo-b:.esphub-verify:main'] = 'wrong-file-content';
  mockState.files['owner-b/repo-b:README.md:main'] = `# Repo B\n\n${formatReadmeComment(chB.challenge)}\n`;
  const verifyBRes = await fetch(`${baseUrl}/api/hub/projects/${projectB.id}/claim/verify`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({challengeId: chB.challengeId}),
  });
  assert.equal(verifyBRes.status, 200);
  const verifiedB = (await verifyBRes.json()) as {verifiedVia: string};
  assert.equal(verifiedB.verifiedVia, 'readme');

  // 10. Invalid firmware checksum blocks flashing (both proxy 422 and client verifier)
  const expectedGoodSha = await computeSha256Hex(mockState.firmwareBytes);
  const wrongSha = '0'.repeat(64);
  const fwUrl = encodeURIComponent('https://github.com/owner-a/repo-a/releases/download/v1/firmware.bin');

  const dlGood = await fetch(`${baseUrl}/api/firmware/download?url=${fwUrl}&expectedSha256=${expectedGoodSha}`);
  assert.equal(dlGood.status, 200);
  assert.equal(dlGood.headers.get('x-content-sha256'), expectedGoodSha);
  const gotBytes = new Uint8Array(await dlGood.arrayBuffer());
  const clientOk = await verifyFirmwareIntegrity({bytes: gotBytes, expectedSha256: expectedGoodSha});
  assert.equal(clientOk.ok, true);
  assert.equal(clientOk.verified, true);

  const dlBad = await fetch(`${baseUrl}/api/firmware/download?url=${fwUrl}&expectedSha256=${wrongSha}`);
  assert.equal(dlBad.status, 422);
  const clientBad = await verifyFirmwareIntegrity({bytes: gotBytes, expectedSha256: wrongSha});
  assert.equal(clientBad.ok, false);
  assert.equal(clientBad.status, 'mismatch');

  // Redirect to disallowed non-GitHub host is blocked (SSRF defense)
  mockState.redirectTo = 'http://evil.example/payload.bin';
  const dlRedirect = await fetch(`${baseUrl}/api/firmware/download?url=${fwUrl}`);
  assert.equal(dlRedirect.status, 403);
  mockState.redirectTo = undefined;

  // 6. An expired challenge cannot be used (test in a fresh app instance with pre-expired record)
  const expiredCtx = await startTestServer({
    rateLimits: {
      claimChallenge: {name: 'claim-challenge', maxRequests: 5, windowMs: 60_000},
      claimVerify: {name: 'claim-verify', maxRequests: 5, windowMs: 60_000},
    },
  });
  t.after(() => expiredCtx.close());

  const exChRes = await fetch(`${expiredCtx.baseUrl}/api/hub/projects/bruce/claim/challenge`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({}),
  });
  assert.equal(exChRes.status, 201);
  const exCh = (await exChRes.json()) as {challengeId: string; challenge: string};

  // Backdate the persisted challenge past 24 hours and restart a fresh server pointing at same dataDir
  const storeFile = path.join(expiredCtx.tmpDir, 'hub-store.json');
  const rawStore = JSON.parse(fs.readFileSync(storeFile, 'utf-8')) as {
    claimChallenges: Record<string, {expiresAt: string}>;
  };
  rawStore.claimChallenges[exCh.challengeId].expiresAt = new Date(
    Date.now() - CHALLENGE_TTL_MS - 1000,
  ).toISOString();
  fs.writeFileSync(storeFile, JSON.stringify(rawStore, null, 2), 'utf-8');

  const restartedApp = await createApp({
    dataDir: expiredCtx.tmpDir,
    skipVite: true,
    isProd: true,
    envApiKeyOverride: ADMIN_KEY,
    disableGithubStoreSync: true,
    fetchImpl: createMockFetch({
      repoMeta: {'pr3y/bruce': {full_name: 'pr3y/Bruce', private: false, default_branch: 'main'}},
      files: {'pr3y/bruce:.esphub-verify:main': formatVerifyDirective(exCh.challenge)},
      firmwareBytes: new Uint8Array([1, 2, 3]),
    }),
  });
  const restartedServer = http.createServer(restartedApp);
  await new Promise<void>((resolve) => restartedServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => restartedServer.close(() => resolve())));
  const rAddr = restartedServer.address();
  if (!rAddr || typeof rAddr === 'string') throw new Error('Unexpected address');

  const expiredVerifyRes = await fetch(
    `http://127.0.0.1:${rAddr.port}/api/hub/projects/bruce/claim/verify`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({challengeId: exCh.challengeId}),
    },
  );
  assert.ok(expiredVerifyRes.status === 404 || expiredVerifyRes.status === 410);
  // Ensure test dir isn't unused
  assert.ok(fs.existsSync(tmpDir));
});
