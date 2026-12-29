import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsSummary,
  createEmptyAnalyticsStore,
  extractApiKeyFromHeaders,
  generateApiKey,
  hashApiKey,
  normalizeAnalyticsStore,
  normalizeApiRepoPayload,
  recordVisitEvent,
  verifyApiKey,
} from './apiUtils';

test('recordVisitEvent counts total visits and deduplicates unique/new users across days', () => {
  const store = createEmptyAnalyticsStore();
  const day1 = new Date('2026-12-27T10:00:00Z');
  const day2 = new Date('2026-12-28T10:00:00Z');
  const day3 = new Date('2026-12-29T10:00:00Z');

  // User A first visit on day 1
  const r1 = recordVisitEvent(store, {visitorToken: 'user-a', repoId: 'bruce', now: day1});
  assert.equal(r1.isNewUser, true);
  assert.equal(store.totalVisits, 1);
  assert.equal(store.uniqueVisitors, 1);

  // User A returns on day 2 (not a new user, increments visits)
  const r2 = recordVisitEvent(store, {visitorToken: 'user-a', repoId: 'bruce', now: day2});
  assert.equal(r2.isNewUser, false);
  assert.equal(store.totalVisits, 2);
  assert.equal(store.uniqueVisitors, 1);
  assert.equal(store.repoTraffic.bruce.visits, 2);
  assert.equal(store.repoTraffic.bruce.uniqueHashes.length, 1);

  // User B first visit on day 3
  const r3 = recordVisitEvent(store, {visitorToken: 'user-b', repoId: 'meshtastic', now: day3});
  assert.equal(r3.isNewUser, true);

  // Repo view only should not bump site-wide totalVisits
  const r4 = recordVisitEvent(store, {
    visitorToken: 'user-b',
    repoId: 'bruce',
    kind: 'repo_view',
    now: day3,
  });
  assert.equal(r4.isNewUser, false);
  assert.equal(store.totalVisits, 3);
  assert.equal(store.repoTraffic.bruce.visits, 3);
  assert.equal(store.repoTraffic.bruce.uniqueHashes.length, 2);

  const summary = buildAnalyticsSummary(store, 7, day3);
  assert.equal(summary.totalVisits, 3);
  assert.equal(summary.uniqueUsers, 2);
  assert.equal(summary.newUsersToday, 1);
  assert.equal(summary.visitsToday, 1);
  assert.equal(summary.newUsers7d, 2);
  assert.equal(summary.visits7d, 3);
  assert.equal(summary.daily.length, 7);
});

test('normalizeAnalyticsStore handles missing or malformed persisted payloads safely', () => {
  const empty = normalizeAnalyticsStore(null);
  assert.equal(empty.totalVisits, 0);
  assert.equal(empty.uniqueVisitors, 0);
  assert.ok(empty.salt.length >= 16);

  const restored = normalizeAnalyticsStore({
    salt: '0123456789abcdef0123456789abcdef',
    totalVisits: 12,
    uniqueVisitors: 5,
    daily: {'2026-12-29': {visits: 4, newUsers: 2}, badKey: {visits: 99, newUsers: 99}},
    visitors: [{hash: 'abc', firstSeen: '2026-12-29', lastSeen: '2026-12-29'}],
  });
  assert.equal(restored.totalVisits, 12);
  assert.equal(restored.uniqueVisitors, 5);
  assert.equal(restored.daily['2026-12-29'].visits, 4);
  assert.equal(restored.daily.badKey, undefined);
});

test('API key hashing, verification, and env override behave securely', () => {
  const generated = generateApiKey();
  assert.match(generated, /^espd_[a-f0-9]{40}$/);

  const authStore = hashApiKey(generated);
  assert.equal(verifyApiKey(generated, undefined, authStore), true);
  assert.equal(verifyApiKey('espd_wrong', undefined, authStore), false);
  assert.equal(verifyApiKey('', undefined, authStore), false);

  // Environment variable always overrides stored hash
  assert.equal(verifyApiKey(generated, 'env-override-key', authStore), false);
  assert.equal(verifyApiKey('env-override-key', 'env-override-key', authStore), true);

  assert.equal(extractApiKeyFromHeaders('Bearer my-token', undefined), 'my-token');
  assert.equal(extractApiKeyFromHeaders(undefined, 'header-key'), 'header-key');
  assert.equal(extractApiKeyFromHeaders('Basic abc', undefined), null);
});

test('normalizeApiRepoPayload validates slugs and sanitizes optional fields', () => {
  const bad = normalizeApiRepoPayload({repo: 'https://evil.example.com/a/b'});
  assert.equal(bad.ok, false);

  const good = normalizeApiRepoPayload({
    repo: 'https://github.com/Aircoookie/WLED.git',
    name: 'WLED',
    tagline: 'Addressable LED controller over Wi-Fi.',
    category: 'smart-home',
    chips: ['esp32', 'ESP32-S3', 'INVALID-CHIP'],
    defaultOffset: '0x1000',
    defaultBaud: 460800,
    status: 'approved',
  });
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.data.repo, 'Aircoookie/WLED');
    assert.deepEqual(good.data.chips, ['ESP32', 'ESP32-S3']);
    assert.equal(good.data.defaultOffset, '0x1000');
    assert.equal(good.data.defaultBaud, 460800);
    assert.equal(good.data.status, 'approved');
  }
});
