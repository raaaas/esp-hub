import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHALLENGE_TTL_MS,
  OWNER_TOKEN_PREFIX,
  contentHasDotfileChallenge,
  contentHasReadmeChallenge,
  createChallengeRecord,
  formatReadmeComment,
  formatVerifyDirective,
  generateProjectOwnerToken,
  generateVerificationChallenge,
  hashProjectOwnerToken,
  isValidBranchName,
  parseCanonicalRepoParts,
  sanitizeSubmissionForPublic,
  toPublicOwnership,
  validateChallengeBinding,
  verifyProjectOwnerToken,
} from './ownershipUtils';

test('generateVerificationChallenge yields at least 256 bits of CSPRNG hex entropy', () => {
  const a = generateVerificationChallenge();
  const b = generateVerificationChallenge();
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.match(b, /^[a-f0-9]{64}$/);
  assert.notEqual(a, b);
});

test('project owner tokens use prefix, 256-bit randomness, and scrypt hash verification', () => {
  const token = generateProjectOwnerToken();
  assert.ok(token.startsWith(OWNER_TOKEN_PREFIX));
  assert.ok(token.length >= OWNER_TOKEN_PREFIX.length + 64);

  const stored = hashProjectOwnerToken(token, {
    verifiedRepo: 'acme/esp-sensor',
    verifiedVia: 'dotfile',
  });
  assert.notEqual(stored.hash, token);
  assert.ok(stored.salt.length >= 32);
  assert.equal(verifyProjectOwnerToken(token, stored), true);
  assert.equal(verifyProjectOwnerToken(`${token}x`, stored), false);
  assert.equal(verifyProjectOwnerToken('', stored), false);
  assert.equal(verifyProjectOwnerToken(token, null), false);

  const pub = toPublicOwnership(stored);
  assert.equal(pub.claimed, true);
  assert.equal(pub.verifiedRepo, 'acme/esp-sensor');
  assert.equal(pub.verifiedVia, 'dotfile');
  assert.equal('hash' in pub, false);
  assert.equal('salt' in pub, false);
  assert.equal('tokenHint' in pub, false);
});

test('parseCanonicalRepoParts accepts valid owner/repo slugs and rejects arbitrary URLs or traversal', () => {
  assert.deepEqual(parseCanonicalRepoParts('acme/esp32-node'), {
    owner: 'acme',
    name: 'esp32-node',
    slug: 'acme/esp32-node',
  });
  assert.deepEqual(parseCanonicalRepoParts('acme/esp32-node.git'), {
    owner: 'acme',
    name: 'esp32-node',
    slug: 'acme/esp32-node',
  });
  assert.equal(parseCanonicalRepoParts('https://github.com/acme/esp32-node'), null);
  assert.equal(parseCanonicalRepoParts('http://evil.example/acme/repo'), null);
  assert.equal(parseCanonicalRepoParts('acme/../other'), null);
  assert.equal(parseCanonicalRepoParts('acme\\repo'), null);
  assert.equal(parseCanonicalRepoParts('only-owner'), null);
  assert.equal(parseCanonicalRepoParts('a/b/c'), null);
});

test('isValidBranchName rejects traversal, query injection, and control characters', () => {
  assert.equal(isValidBranchName('main'), true);
  assert.equal(isValidBranchName('release/v2.0'), true);
  assert.equal(isValidBranchName('main?foo=bar'), false);
  assert.equal(isValidBranchName('main#frag'), false);
  assert.equal(isValidBranchName('../secret'), false);
  assert.equal(isValidBranchName('-flag'), false);
  assert.equal(isValidBranchName('bad branch'), false);
  assert.equal(isValidBranchName(''), false);
});

test('challenge matchers accept exact .esphub-verify and README HTML comments and reject badges/logos', () => {
  const challenge = generateVerificationChallenge();
  assert.equal(contentHasDotfileChallenge(`${formatVerifyDirective(challenge)}\n`, challenge), true);
  assert.equal(contentHasDotfileChallenge(`  ${formatVerifyDirective(challenge)}  `, challenge), true);
  assert.equal(contentHasDotfileChallenge(`${formatVerifyDirective(challenge)}extra`, challenge), false);
  assert.equal(
    contentHasDotfileChallenge('![ESPHub](https://esphub.dev/badge.svg)', challenge),
    false,
  );

  const readmeWithComment = `# My ESP32 Firmware\n\n${formatReadmeComment(challenge)}\n\n![Badge](https://esphub.dev/badge.svg)`;
  assert.equal(contentHasReadmeChallenge(readmeWithComment, challenge), true);

  const readmeMultilineComment = `# Project\n<!--\n${formatVerifyDirective(challenge)}\n-->\n`;
  assert.equal(contentHasReadmeChallenge(readmeMultilineComment, challenge), true);

  const readmeWithoutComment = `# Project\n${formatVerifyDirective(challenge)}\n![Verified on ESPHub](https://esphub.dev/logo.png)`;
  assert.equal(contentHasReadmeChallenge(readmeWithoutComment, challenge), false);
});

test('validateChallengeBinding enforces existence, 24h expiry, single-use, and project/repo binding', () => {
  const now = Date.UTC(2026, 0, 1, 0, 0, 0);
  const record = createChallengeRecord('req-alpha', 'ownerA/repoA', now);

  assert.deepEqual(validateChallengeBinding(record, 'req-alpha', 'ownerA/repoA', now + 1000), {
    ok: true,
  });

  // Missing
  const missing = validateChallengeBinding(null, 'req-alpha', 'ownerA/repoA', now);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, 'not_found');

  // Expired after 24h
  const expired = validateChallengeBinding(
    record,
    'req-alpha',
    'ownerA/repoA',
    now + CHALLENGE_TTL_MS,
  );
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, 'expired');

  // Already used
  const used = validateChallengeBinding(
    {...record, usedAt: new Date(now + 1000).toISOString()},
    'req-alpha',
    'ownerA/repoA',
    now + 2000,
  );
  assert.equal(used.ok, false);
  if (!used.ok) assert.equal(used.code, 'already_used');

  // Project mismatch
  const wrongProject = validateChallengeBinding(record, 'req-beta', 'ownerA/repoA', now + 1000);
  assert.equal(wrongProject.ok, false);
  if (!wrongProject.ok) assert.equal(wrongProject.code, 'mismatch');

  // Repo mismatch (challenge for A cannot claim B)
  const wrongRepo = validateChallengeBinding(record, 'req-alpha', 'ownerB/repoB', now + 1000);
  assert.equal(wrongRepo.ok, false);
  if (!wrongRepo.ok) assert.equal(wrongRepo.code, 'mismatch');
});

test('sanitizeSubmissionForPublic strips server credential fields and exposes safe ownership status', () => {
  const storedAuth = hashProjectOwnerToken(generateProjectOwnerToken(), {
    verifiedRepo: 'acme/sensor',
    verifiedVia: 'readme',
  });
  const sanitized = sanitizeSubmissionForPublic(
    {
      id: 'req-1',
      repo: 'acme/sensor',
      name: 'Sensor',
      ownerAuth: storedAuth,
      ownerTokenHash: 'secret-hash',
      ownerTokenSalt: 'secret-salt',
    },
    storedAuth,
  );
  assert.equal('ownerAuth' in sanitized, false);
  assert.equal('ownerTokenHash' in sanitized, false);
  assert.equal('ownerTokenSalt' in sanitized, false);
  assert.deepEqual(sanitized.ownership, {
    claimed: true,
    claimedAt: storedAuth.claimedAt,
    verifiedRepo: 'acme/sensor',
    verifiedVia: 'readme',
  });
});
