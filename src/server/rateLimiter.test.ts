import assert from 'node:assert/strict';
import test from 'node:test';
import {createRateLimiter} from './rateLimiter';

test('rateLimiter enforces per-rule request limits, resets after window, and keeps independent buckets', () => {
  const limiter = createRateLimiter({maxBuckets: 100});
  const voteRule = {name: 'vote', maxRequests: 2, windowMs: 10_000};
  const submitRule = {name: 'submit', maxRequests: 1, windowMs: 10_000};
  const t0 = 1_000_000;

  const r1 = limiter.check('client-a', voteRule, t0);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);

  const r2 = limiter.check('client-a', voteRule, t0 + 100);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  const r3 = limiter.check('client-a', voteRule, t0 + 200);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.ok(r3.retryAfterSec >= 1);

  // Separate rule bucket stays available for same client
  const s1 = limiter.check('client-a', submitRule, t0 + 200);
  assert.equal(s1.allowed, true);

  // Different client stays available
  const other = limiter.check('client-b', voteRule, t0 + 200);
  assert.equal(other.allowed, true);

  // Window expiration allows requests again
  const afterWindow = limiter.check('client-a', voteRule, t0 + 10_001);
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, 1);
});

test('rateLimiter bounds memory usage via maxBuckets pruning', () => {
  const limiter = createRateLimiter({maxBuckets: 5});
  const rule = {name: 'track', maxRequests: 5, windowMs: 60_000};
  const now = 5_000_000;

  for (let i = 0; i < 20; i += 1) {
    limiter.check(`client-${i}`, rule, now);
  }
  assert.ok(limiter.size() <= 6);
});
