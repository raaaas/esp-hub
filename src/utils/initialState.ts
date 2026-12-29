import type {
  AppView,
  GitHubRepoStats,
  RepoSubmission,
} from '../types/firmware';

export interface HubStatePayload {
  repoStats: Record<string, {installs: number; votes: number}>;
  githubStats: Record<string, GitHubRepoStats>;
  submissions: RepoSubmission[];
}

/**
 * Serialized initial state embedded by the server (into the HTML) and read by
 * the client before hydration so the first client render matches SSR markup.
 */
export interface AppInitialState {
  view: AppView;
  fwId: string;
  hubState?: HubStatePayload;
  /** False when URL already pinned a repo via /repo/<id> or ?fw=. */
  restoreLastFw?: boolean;
}

declare global {
  interface Window {
    __ESPHUB_INITIAL__?: AppInitialState;
  }
}
