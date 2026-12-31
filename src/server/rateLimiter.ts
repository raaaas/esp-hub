import crypto from 'crypto';
import type {Request, Response, NextFunction} from 'express';

export interface RateLimitRule {
  name: string;
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
  resetAt: number;
}

export interface RateLimiter {
  check(key: string, rule: RateLimitRule, nowMs?: number): RateLimitDecision;
  middleware(
    rule: RateLimitRule,
    keySuffix?: (req: Request) => string,
  ): (req: Request, res: Response, next: NextFunction) => void;
  size(): number;
  clear(): void;
}

const DEFAULT_MAX_BUCKETS = 10_000;

/**
 * Privacy-preserving in-memory rate limiter.
 * Derives ephemeral bucket keys using a per-process random HMAC secret so raw IP
 * addresses are never stored, logged, or persisted to disk or analytics.
 */
export function createRateLimiter(options?: {maxBuckets?: number}): RateLimiter {
  const maxBuckets = options?.maxBuckets ?? DEFAULT_MAX_BUCKETS;
  const ephemeralSecret = crypto.randomBytes(32);
  const buckets = new Map<string, {count: number; resetAt: number}>();

  function hashBucketKey(rawKey: string, ruleName: string): string {
    return crypto
      .createHmac('sha256', ephemeralSecret)
      .update(`${ruleName}:${rawKey}`)
      .digest('hex')
      .slice(0, 24);
  }

  function pruneExpired(nowMs: number): void {
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= nowMs) {
        buckets.delete(k);
      }
    }
    if (buckets.size > maxBuckets) {
      const overflow = buckets.size - maxBuckets;
      let removed = 0;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  function check(rawKey: string, rule: RateLimitRule, nowMs = Date.now()): RateLimitDecision {
    const key = hashBucketKey(rawKey, rule.name);
    const existing = buckets.get(key);

    if (existing && existing.resetAt > nowMs) {
      if (existing.count >= rule.maxRequests) {
        return {
          allowed: false,
          limit: rule.maxRequests,
          remaining: 0,
          retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
          resetAt: existing.resetAt,
        };
      }
      existing.count += 1;
      return {
        allowed: true,
        limit: rule.maxRequests,
        remaining: Math.max(0, rule.maxRequests - existing.count),
        retryAfterSec: 0,
        resetAt: existing.resetAt,
      };
    }

    if (buckets.size >= maxBuckets) {
      pruneExpired(nowMs);
    }

    const resetAt = nowMs + rule.windowMs;
    buckets.set(key, {count: 1, resetAt});
    return {
      allowed: true,
      limit: rule.maxRequests,
      remaining: Math.max(0, rule.maxRequests - 1),
      retryAfterSec: 0,
      resetAt,
    };
  }

  function getClientKey(req: Request): string {
    // Only used in memory with an ephemeral HMAC secret; never stored raw or logged.
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  function middleware(rule: RateLimitRule, keySuffix?: (req: Request) => string) {
    return (req: Request, res: Response, next: NextFunction): void => {
      const suffix = keySuffix ? `:${keySuffix(req)}` : '';
      const decision = check(`${getClientKey(req)}${suffix}`, rule);
      res.setHeader('X-RateLimit-Limit', String(decision.limit));
      res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
      if (!decision.allowed) {
        res.setHeader('Retry-After', String(decision.retryAfterSec));
        res.status(429).json({
          error: 'Too many requests. Please wait before trying again.',
          retryAfterSec: decision.retryAfterSec,
        });
        return;
      }
      next();
    };
  }

  return {
    check,
    middleware,
    size: () => buckets.size,
    clear: () => buckets.clear(),
  };
}

export const RATE_LIMIT_RULES = {
  vote: {name: 'vote', maxRequests: 30, windowMs: 60_000},
  install: {name: 'install', maxRequests: 20, windowMs: 60_000},
  submit: {name: 'submit', maxRequests: 5, windowMs: 15 * 60_000},
  claimChallenge: {name: 'claim-challenge', maxRequests: 10, windowMs: 60 * 60_000},
  claimVerify: {name: 'claim-verify', maxRequests: 15, windowMs: 15 * 60_000},
  inspect: {name: 'inspect', maxRequests: 20, windowMs: 60_000},
  aiInspect: {name: 'ai-inspect', maxRequests: 10, windowMs: 60_000},
  track: {name: 'track', maxRequests: 120, windowMs: 60_000},
  firmwareDownload: {name: 'firmware-download', maxRequests: 20, windowMs: 60_000},
  studioWrite: {name: 'studio-write', maxRequests: 40, windowMs: 60_000},
  studioGithubVerify: {name: 'studio-github-verify', maxRequests: 10, windowMs: 15 * 60_000},
} as const satisfies Record<string, RateLimitRule>;
