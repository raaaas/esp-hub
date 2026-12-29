#!/usr/bin/env node
/**
 * Refreshes GitHub stars / forks / last-push dates for every repository shown
 * in ESPHub and writes them into data/hub-store.json:
 *   - store.githubStats[lowercase "owner/repo"] = { stars, forks, updatedAt }
 *   - each submission's `stars` and `forks` are updated as well
 *
 * Runs daily from .github/workflows/update-repo-stats.yml and can be run
 * locally with:  GITHUB_TOKEN=... node scripts/update-repo-stats.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const storePath = path.join(root, 'data', 'hub-store.json');
const catalogPath = path.join(root, 'src', 'data', 'catalog.ts');
const serverPath = path.join(root, 'server.ts');

const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'ESPHub-Stats-Bot',
  ...(token ? {Authorization: `Bearer ${token}`} : {}),
};

const store = JSON.parse(fs.readFileSync(storePath, 'utf-8'));

const slugs = new Map();
function addSlug(raw) {
  if (typeof raw !== 'string') return;
  const slug = raw.trim().replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(slug)) return;
  slugs.set(slug.toLowerCase(), slug);
}

for (const sub of store.submissions ?? []) addSlug(sub.repo);

const catalog = fs.readFileSync(catalogPath, 'utf-8');
for (const match of catalog.matchAll(/\brepo:\s*'([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)'/g)) {
  addSlug(match[1]);
}

const server = fs.readFileSync(serverPath, 'utf-8');
const allowlistMatch = server.match(/const REPO_ALLOWLIST[^=]*=\s*\{([\s\S]*?)\};/);
if (allowlistMatch) {
  for (const match of allowlistMatch[1].matchAll(/:\s*'([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)'/g)) {
    addSlug(match[1]);
  }
}

let failures = 0;
const stats = {};
for (const [key, slug] of [...slugs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  try {
    const res = await fetch(`https://api.github.com/repos/${slug}`, {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn(`skip ${slug}: GitHub returned ${res.status}`);
      failures += 1;
      continue;
    }
    const data = await res.json();
    stats[key] = {
      stars: Number(data.stargazers_count) || 0,
      forks: Number(data.forks_count) || 0,
      updatedAt: typeof data.pushed_at === 'string' ? data.pushed_at.slice(0, 10) : undefined,
    };
    console.log(`${slug}: ${stats[key].stars} stars, ${stats[key].forks} forks`);
  } catch (err) {
    console.warn(`skip ${slug}: ${err instanceof Error ? err.message : err}`);
    failures += 1;
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
}

store.githubStats = stats;
for (const sub of store.submissions ?? []) {
  const key = String(sub.repo ?? '').toLowerCase();
  if (stats[key]) {
    sub.stars = stats[key].stars;
    sub.forks = stats[key].forks;
  }
}

fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf-8');
console.log(`Updated ${Object.keys(stats).length} repos (${failures} failures).`);
