import crypto from 'crypto';

export const CHALLENGE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const OWNER_TOKEN_PREFIX = 'esphub_own_';
export const VERIFY_FILE_PATH = '.esphub-verify';
export const VERIFY_DIRECTIVE_PREFIX = 'ESPHUB-VERIFY=';

const GITHUB_OWNER_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;
const GITHUB_REPO_NAME_RE = /^[a-zA-Z0-9._-]{1,100}$/;

export interface ProjectOwnerAuthStore {
  salt: string;
  hash: string;
  tokenHint: string;
  claimedAt: string;
  verifiedRepo: string;
  verifiedVia: 'dotfile' | 'readme';
}

export interface ClaimChallengeRecord {
  id: string;
  projectId: string;
  repo: string; // canonical owner/repo
  challenge: string; // 256-bit random hex
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
}

export interface PublicProjectOwnership {
  claimed: boolean;
  claimedAt?: string;
  verifiedRepo?: string;
  verifiedVia?: 'dotfile' | 'readme';
}

/**
 * Generates a cryptographically secure 256-bit verification challenge.
 */
export function generateVerificationChallenge(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Generates a cryptographically secure challenge ID.
 */
export function generateChallengeId(): string {
  return `chl_${crypto.randomBytes(16).toString('hex')}`;
}

/**
 * Generates a project-specific owner API token with 256 bits of entropy.
 */
export function generateProjectOwnerToken(): string {
  return `${OWNER_TOKEN_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
}

export function makeOwnerTokenHint(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 16) return '****';
  return `${trimmed.slice(0, 14)}…${trimmed.slice(-4)}`;
}

/**
 * Hashes a project-specific owner token using scrypt with a random salt.
 */
export function hashProjectOwnerToken(
  token: string,
  meta: {verifiedRepo: string; verifiedVia: 'dotfile' | 'readme'; claimedAt?: string},
  existingSalt?: string,
): ProjectOwnerAuthStore {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(token, salt, 32).toString('hex');
  return {
    salt,
    hash: derived,
    tokenHint: makeOwnerTokenHint(token),
    claimedAt: meta.claimedAt ?? new Date().toISOString(),
    verifiedRepo: meta.verifiedRepo,
    verifiedVia: meta.verifiedVia,
  };
}

/**
 * Constant-time verification of a project owner token against its stored scrypt hash.
 */
export function verifyProjectOwnerToken(
  candidate: string | null | undefined,
  stored: ProjectOwnerAuthStore | null | undefined,
): boolean {
  const token = (candidate ?? '').trim();
  if (!token || !stored || !stored.salt || !stored.hash) {
    return false;
  }
  try {
    const derived = crypto.scryptSync(token, stored.salt, 32);
    const expected = Buffer.from(stored.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Validates and parses a canonical GitHub "owner/repo" slug.
 * Rejects arbitrary URLs, traversal sequences, and invalid characters.
 */
export function parseCanonicalRepoParts(rawSlug: string): {
  owner: string;
  name: string;
  slug: string;
} | null {
  const trimmed = rawSlug.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('..')) return null;
  if (/^[a-z]+:\/\//i.test(trimmed)) return null;
  const parts = trimmed.split('/');
  if (parts.length !== 2) return null;
  const [owner, rawName] = parts;
  const name = rawName.replace(/\.git$/i, '');
  if (!owner || !name || name === '.' || name === '..') return null;
  if (!GITHUB_OWNER_RE.test(owner)) return null;
  if (!GITHUB_REPO_NAME_RE.test(name)) return null;
  return {owner, name, slug: `${owner}/${name}`};
}

/**
 * Validates a GitHub branch name so it cannot inject path traversal, query params, or control chars.
 */
export function isValidBranchName(branch: string): boolean {
  const trimmed = branch.trim();
  if (!trimmed || trimmed.length > 255) return false;
  if (trimmed.startsWith('-') || trimmed.startsWith('/') || trimmed.endsWith('/')) return false;
  if (trimmed.includes('..') || trimmed.includes('//') || trimmed.includes('@{')) return false;
  if (/[\x00-\x20\x7f~^:?*[\\#%@]/.test(trimmed)) return false;
  return true;
}

export function formatVerifyDirective(challenge: string): string {
  return `${VERIFY_DIRECTIVE_PREFIX}${challenge}`;
}

export function formatReadmeComment(challenge: string): string {
  return `<!-- ${VERIFY_DIRECTIVE_PREFIX}${challenge} -->`;
}

/**
 * Checks whether a challenge string matches the exact directive in `.esphub-verify`.
 * Rejects partial matches, badges, or logos.
 */
export function contentHasDotfileChallenge(content: string, expectedChallenge: string): boolean {
  if (!expectedChallenge || expectedChallenge.length < 32) return false;
  const expectedLine = formatVerifyDirective(expectedChallenge);
  const lines = content.split(/\r?\n/);
  return lines.some((line) => line.trim() === expectedLine);
}

/**
 * Checks whether a challenge string appears inside an HTML comment in `README.md`.
 * Explicitly ignores badges, images, and non-comment markdown text.
 */
export function contentHasReadmeChallenge(content: string, expectedChallenge: string): boolean {
  if (!expectedChallenge || expectedChallenge.length < 32) return false;
  const expectedDirective = formatVerifyDirective(expectedChallenge);
  const commentRe = /<!--([\s\S]*?)-->/g;
  let match: RegExpExecArray | null;
  while ((match = commentRe.exec(content)) !== null) {
    const inner = match[1].trim();
    if (inner === expectedDirective) return true;
    // Also allow multi-line HTML comments containing a standalone directive line
    if (inner.split(/\r?\n/).some((line) => line.trim() === expectedDirective)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that a claim challenge is unused, unexpired, and bound to the exact project and repo.
 */
export function validateChallengeBinding(
  record: ClaimChallengeRecord | null | undefined,
  projectId: string,
  canonicalRepo: string,
  nowMs = Date.now(),
): {ok: true} | {ok: false; code: 'not_found' | 'already_used' | 'expired' | 'mismatch'; error: string} {
  if (!record) {
    return {
      ok: false,
      code: 'not_found',
      error: 'Verification challenge not found. Generate a new challenge first.',
    };
  }
  if (record.usedAt) {
    return {
      ok: false,
      code: 'already_used',
      error: 'This verification challenge has already been used. Generate a new challenge to re-verify.',
    };
  }
  const expiresMs = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {
      ok: false,
      code: 'expired',
      error: 'This verification challenge has expired (24-hour limit). Generate a new challenge.',
    };
  }
  if (record.projectId.toLowerCase() !== projectId.toLowerCase()) {
    return {
      ok: false,
      code: 'mismatch',
      error: 'This verification challenge does not belong to this project.',
    };
  }
  if (record.repo.toLowerCase() !== canonicalRepo.toLowerCase()) {
    return {
      ok: false,
      code: 'mismatch',
      error: 'This verification challenge is bound to a different GitHub repository.',
    };
  }
  return {ok: true};
}

export function createChallengeRecord(
  projectId: string,
  canonicalRepo: string,
  nowMs = Date.now(),
): ClaimChallengeRecord {
  const challenge = generateVerificationChallenge();
  return {
    id: generateChallengeId(),
    projectId,
    repo: canonicalRepo,
    challenge,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + CHALLENGE_TTL_MS).toISOString(),
  };
}

export function toPublicOwnership(
  stored: ProjectOwnerAuthStore | null | undefined,
): PublicProjectOwnership {
  if (!stored || !stored.hash) {
    return {claimed: false};
  }
  return {
    claimed: true,
    claimedAt: stored.claimedAt,
    verifiedRepo: stored.verifiedRepo,
    verifiedVia: stored.verifiedVia,
  };
}

/**
 * Strips any internal server-only credential fields before returning submission records publicly.
 */
export function sanitizeSubmissionForPublic<T extends Record<string, unknown>>(
  sub: T,
  ownership?: ProjectOwnerAuthStore | null,
): Omit<T, 'ownerAuth' | 'ownerTokenHash' | 'ownerTokenSalt'> & {ownership: PublicProjectOwnership} {
  const {
    ownerAuth: _ownerAuth,
    ownerTokenHash: _ownerTokenHash,
    ownerTokenSalt: _ownerTokenSalt,
    ...rest
  } = sub as T & {
    ownerAuth?: unknown;
    ownerTokenHash?: unknown;
    ownerTokenSalt?: unknown;
  };
  return {
    ...rest,
    ownership: toPublicOwnership(ownership ?? (sub.ownerAuth as ProjectOwnerAuthStore | undefined)),
  };
}
