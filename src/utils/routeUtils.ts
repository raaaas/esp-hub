import type {AppView} from '../types/firmware';

export interface ParsedRoute {
  view: AppView;
  fwId?: string;
  /** Set when the route came from a clean /repo/<id> path. */
  repoPathId?: string;
  canonicalPath: string;
}

export const REPO_PATH_PREFIX = '/repo/';

export function buildRepoPath(repoId: string): string {
  return `${REPO_PATH_PREFIX}${encodeURIComponent(repoId)}`;
}

/**
 * Single source of truth for URL -> app view parsing (shared by SSR and client).
 * Supports clean /repo/<id> links and the legacy ?view=repo&fw=<id> query form.
 */
export function parseAppRoute(pathname: string, search: string): ParsedRoute {
  const repoMatch = pathname.match(/^\/repo\/([^/]+)\/?$/);
  if (repoMatch) {
    let id = repoMatch[1];
    try {
      id = decodeURIComponent(repoMatch[1]);
    } catch {
      // keep raw segment if malformed
    }
    return {
      view: 'repo',
      fwId: id,
      repoPathId: id,
      canonicalPath: buildRepoPath(id),
    };
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    params = new URLSearchParams();
  }
  const view = params.get('view');
  const fw = params.get('fw') || undefined;
  if (view === 'studio') return {view: 'studio', fwId: fw, canonicalPath: '/'};
  if (view === 'workbench' || params.get('autostart') === '1') {
    return {view: 'workbench', fwId: fw, canonicalPath: '/'};
  }
  if (view === 'emulator') return {view: 'emulator', fwId: fw, canonicalPath: '/'};
  if (view === 'repo') {
    return {
      view: 'repo',
      fwId: fw,
      canonicalPath: fw ? buildRepoPath(fw) : '/',
    };
  }
  if (view === 'submit') return {view: 'submit', fwId: fw, canonicalPath: '/'};
  if (view === 'api') return {view: 'api', fwId: fw, canonicalPath: '/'};
  if (view === 'history') return {view: 'history', fwId: fw, canonicalPath: '/'};
  return {view: 'select', fwId: fw, canonicalPath: '/'};
}
