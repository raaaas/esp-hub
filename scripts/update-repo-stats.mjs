#!/usr/bin/env node
/**
 * Refreshes GitHub stars / forks / last-push dates for every repository shown
 * in ESPHub and writes them to data/github-stats.json.
 *
 * The file is intentionally separate from data/hub-store.json so the daily
 * Action never conflicts with runtime hub-store sync commits made by the
 * deployed Cloud Run server.
 *
 * Runs every 3 hours from .github/workflows/update-repo-stats.yml and can be
 * run locally with:  GITHUB_TOKEN=... node scripts/update-repo-stats.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const statsPath = path.join(root, 'data', 'github-stats.json');
const catalogPath = path.join(root, 'src', 'data', 'catalog.ts');
const serverPath = path.join(root, 'server.ts');

const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'ESPHub-Stats-Bot',
  ...(token ? {Authorization: `Bearer ${token}`} : {}),
};

const slugs = new Map();
function addSlug(raw) {
  if (typeof raw !== 'string') return;
  const slug = raw.trim().replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(slug)) return;
  slugs.set(slug.toLowerCase(), slug);
}

// Community repositories: prefer hub-store.json when available, and always
// include the curated community list kept in data/community-images.json.
try {
  const store = JSON.parse(fs.readFileSync(path.join(root, 'data', 'hub-store.json'), 'utf-8'));
  for (const sub of store.submissions ?? []) addSlug(sub.repo);
} catch {
  // hub-store.json is optional for stats collection
}
try {
  const images = JSON.parse(fs.readFileSync(path.join(root, 'data', 'community-images.json'), 'utf-8'));
  for (const slug of Object.keys(images)) addSlug(slug);
} catch {
  // community-images.json is optional
}

// Built-in catalog repositories
const catalog = fs.readFileSync(catalogPath, 'utf-8');
for (const match of catalog.matchAll(/\brepo:\s*'([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)'/g)) {
  addSlug(match[1]);
}

// Allowlisted built-in repositories from server.ts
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

// Keep the previous value for any repo that failed this run.
let previous = {};
try {
  previous = JSON.parse(fs.readFileSync(statsPath, 'utf-8'));
} catch {
  previous = {};
}
const merged = {...previous, ...stats};

fs.writeFileSync(statsPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf-8');
console.log(`Updated ${Object.keys(stats).length}/${slugs.size} repos (${failures} failures).`);
