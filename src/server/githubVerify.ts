import {
  contentHasDotfileChallenge,
  contentHasReadmeChallenge,
  isValidBranchName,
  parseCanonicalRepoParts,
  VERIFY_FILE_PATH,
} from '../utils/ownershipUtils';
import {readStreamWithSizeLimit} from '../utils/integrityUtils';

const MAX_DOTFILE_BYTES = 16 * 1024; // 16 KB
const MAX_README_BYTES = 512 * 1024; // 512 KB

export interface GitHubVerifyResult {
  verified: boolean;
  canonicalRepo?: string;
  defaultBranch?: string;
  verifiedVia?: 'dotfile' | 'readme';
  reason: string;
}

export type FetchLike = typeof fetch;

function buildGitHubHeaders(accept: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'ESPHub-Repo-Verifier',
  };
  const token = (process.env.GITHUB_TOKEN ?? process.env.GITHUB_STORE_TOKEN ?? '').trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function safeGitHubApiFetch(
  url: string,
  accept: string,
  maxBytes: number,
  fetchImpl: FetchLike,
): Promise<{ok: true; text: string} | {ok: false; status: number; error: string}> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {ok: false, status: 0, error: 'Invalid GitHub API URL.'};
  }
  // Strictly allow only api.github.com over HTTPS and block all redirects (SSRF defense).
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.github.com') {
    return {ok: false, status: 0, error: 'Blocked non-GitHub verification target.'};
  }

  let res: Response;
  try {
    res = await fetchImpl(parsed.toString(), {
      headers: buildGitHubHeaders(accept),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? `GitHub request failed: ${err.message}` : 'GitHub request failed.',
    };
  }

  if (!res.ok) {
    return {ok: false, status: res.status, error: `GitHub API returned HTTP ${res.status}.`};
  }

  const declaredLen = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return {ok: false, status: 413, error: 'Verification file exceeds size limit.'};
  }

  if (res.body) {
    const streamRes = await readStreamWithSizeLimit(res.body, maxBytes);
    if (!streamRes.ok) {
      return {ok: false, status: streamRes.code === 'too_large' ? 413 : 502, error: streamRes.error};
    }
    return {ok: true, text: new TextDecoder().decode(streamRes.bytes)};
  }

  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    return {ok: false, status: 413, error: 'Verification file exceeds size limit.'};
  }
  return {ok: true, text};
}

/**
 * Verifies ownership of a public GitHub repository by checking:
 * 1. Canonical repo metadata (public, owner/name, validated default branch)
 * 2. `.esphub-verify` containing `ESPHUB-VERIFY=<challenge>`
 * 3. Fallback: `README.md` containing `<!-- ESPHUB-VERIFY=<challenge> -->`
 *
 * Uses strict `api.github.com` endpoints with `redirect: 'error'` to prevent SSRF.
 */
export async function verifyGitHubRepositoryOwnership(options: {
  canonicalRepo: string;
  challenge: string;
  fetchImpl?: FetchLike;
}): Promise<GitHubVerifyResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const parts = parseCanonicalRepoParts(options.canonicalRepo);
  if (!parts) {
    return {verified: false, reason: 'Invalid canonical GitHub repository slug.'};
  }

  const repoMetaUrl = `https://api.github.com/repos/${encodeURIComponent(parts.owner)}/${encodeURIComponent(parts.name)}`;
  const metaRes = await safeGitHubApiFetch(
    repoMetaUrl,
    'application/vnd.github+json',
    MAX_README_BYTES,
    fetchImpl,
  );
  if (!metaRes.ok) {
    return {
      verified: false,
      reason:
        metaRes.status === 404
          ? `Public GitHub repository "${parts.slug}" was not found.`
          : `Could not fetch repository metadata from GitHub (${metaRes.error}).`,
    };
  }

  let repoInfo: {full_name?: string; private?: boolean; default_branch?: string};
  try {
    repoInfo = JSON.parse(metaRes.text) as {
      full_name?: string;
      private?: boolean;
      default_branch?: string;
    };
  } catch {
    return {verified: false, reason: 'Invalid metadata response received from GitHub.'};
  }

  if (repoInfo.private) {
    return {
      verified: false,
      reason: 'Only public GitHub repositories can be verified.',
    };
  }

  const resolvedFullName = typeof repoInfo.full_name === 'string' ? repoInfo.full_name : '';
  const resolvedParts = parseCanonicalRepoParts(resolvedFullName);
  if (!resolvedParts || resolvedParts.slug.toLowerCase() !== parts.slug.toLowerCase()) {
    return {
      verified: false,
      reason: `Repository canonical name mismatch (expected ${parts.slug}, got ${resolvedFullName || 'unknown'}).`,
    };
  }

  const defaultBranch = typeof repoInfo.default_branch === 'string' ? repoInfo.default_branch.trim() : '';
  if (!isValidBranchName(defaultBranch)) {
    return {
      verified: false,
      reason: 'Repository default branch name failed validation.',
    };
  }

  const refQuery = `ref=${encodeURIComponent(defaultBranch)}`;

  // 1. Check `.esphub-verify` file on the default branch
  const dotfileUrl = `https://api.github.com/repos/${encodeURIComponent(resolvedParts.owner)}/${encodeURIComponent(resolvedParts.name)}/contents/${VERIFY_FILE_PATH}?${refQuery}`;
  const dotfileRes = await safeGitHubApiFetch(
    dotfileUrl,
    'application/vnd.github.raw+json',
    MAX_DOTFILE_BYTES,
    fetchImpl,
  );
  if (dotfileRes.ok && contentHasDotfileChallenge(dotfileRes.text, options.challenge)) {
    return {
      verified: true,
      canonicalRepo: resolvedParts.slug,
      defaultBranch,
      verifiedVia: 'dotfile',
      reason: `Verified via ${VERIFY_FILE_PATH} on branch ${defaultBranch}.`,
    };
  }

  // 2. Fallback: Check HTML comment in README.md on the default branch
  const readmeUrl = `https://api.github.com/repos/${encodeURIComponent(resolvedParts.owner)}/${encodeURIComponent(resolvedParts.name)}/contents/README.md?${refQuery}`;
  const readmeRes = await safeGitHubApiFetch(
    readmeUrl,
    'application/vnd.github.raw+json',
    MAX_README_BYTES,
    fetchImpl,
  );
  if (readmeRes.ok && contentHasReadmeChallenge(readmeRes.text, options.challenge)) {
    return {
      verified: true,
      canonicalRepo: resolvedParts.slug,
      defaultBranch,
      verifiedVia: 'readme',
      reason: `Verified via HTML comment in README.md on branch ${defaultBranch}.`,
    };
  }

  return {
    verified: false,
    canonicalRepo: resolvedParts.slug,
    defaultBranch,
    reason: `Verification challenge not found in ${VERIFY_FILE_PATH} or README.md HTML comment on branch "${defaultBranch}". Badges and logos are not accepted as proof of ownership.`,
  };
}
