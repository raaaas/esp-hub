// SPDX-License-Identifier: Apache-2.0
// Plan 2: GitHub-as-CMS project browser, folder inspector, Remix, and Save/Publish panel.
// Untrusted project content is always rendered as plain text (never HTML).

import {useEffect, useState} from 'react';
import {Copy, Check, Download, GitFork, ThumbsUp, UploadCloud} from 'lucide-react';
import {buildProjectFolderFiles, type ProjectBundle} from '../utils/projectFormat';

export interface StudioProjectListItem {
  id: string;
  manifest: ProjectBundle['manifest'];
  readme: string;
  code: string;
  votes: number;
  installs: number;
}

export interface StudioProjectsPanelProps {
  currentBundle: ProjectBundle;
  onLoadProject: (bundle: ProjectBundle) => void;
  onRemixProject: (bundle: ProjectBundle) => void;
}

interface GithubCmsStatus {
  githubAppConfigured: boolean;
  dataRepoConfigured: boolean;
  dataRepo: string | null;
  rateLimitHint: string;
}

export function StudioProjectsPanel({
  currentBundle,
  onLoadProject,
  onRemixProject,
}: StudioProjectsPanelProps) {
  const [projects, setProjects] = useState<StudioProjectListItem[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>('local-cache');
  const [loading, setLoading] = useState(true);
  const [ghStatus, setGhStatus] = useState<GithubCmsStatus | null>(null);
  const [votedIds, setVotedIds] = useState<Record<string, boolean>>({});
  const [publishResult, setPublishResult] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/studio/projects').then((r) => r.json()),
      fetch('/api/studio/github/status').then((r) => r.json()),
    ])
      .then(([projData, statusData]) => {
        if (!active) return;
        if (Array.isArray(projData?.projects)) setProjects(projData.projects);
        if (typeof projData?.source === 'string') setSourceLabel(projData.source);
        if (statusData && typeof statusData === 'object') setGhStatus(statusData as GithubCmsStatus);
      })
      .catch(() => {
        // Keep panel usable offline
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleVote = async (projectId: string) => {
    const already = Boolean(votedIds[projectId]);
    const delta = already ? -1 : 1;
    setVotedIds((prev) => ({...prev, [projectId]: !already}));
    try {
      const res = await fetch(`/api/studio/projects/${encodeURIComponent(projectId)}/vote`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({delta}),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {projectId: string; votes: number; installs: number};
      setProjects((prev) =>
        prev.map((p) => (p.id === data.projectId ? {...p, votes: data.votes, installs: data.installs} : p)),
      );
    } catch {
      // ignore offline error
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    setPublishResult(null);
    try {
      const res = await fetch('/api/studio/publish', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          manifest: currentBundle.manifest,
          code: currentBundle.code,
          readme: currentBundle.readme,
        }),
      });
      const data = (await res.json()) as {
        published?: boolean;
        path?: string;
        repo?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setPublishResult(data.error || `Publish failed (${res.status}).`);
      } else if (data.published) {
        setPublishResult(`Published to ${data.repo}/${data.path}`);
      } else {
        setPublishResult(`Prepared ${data.path}. ${data.message || ''}`);
      }
    } catch {
      setPublishResult('Could not reach server to prepare project file.');
    } finally {
      setPublishing(false);
    }
  };

  const folderFiles = buildProjectFolderFiles(currentBundle);

  const handleCopyFile = async (fileName: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedFile(fileName);
      setTimeout(() => setCopiedFile(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadFile = (fileName: string, content: string) => {
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Public Project List (cached index + SQLite votes/installs) */}
      <section className="flex flex-col gap-3 border border-[#28e5f5]/30 bg-[#020a0d] p-4 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#28e5f5]/20 pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#e8fcff]">Public Projects</h2>
            <p className="text-xs text-[#7adbe6]">
              Source: {sourceLabel} · Votes and installs saved in SQLite
            </p>
          </div>
          <span className="font-mono text-xs text-[#66b2bd] tabular-nums">
            {projects.length} listed
          </span>
        </div>

        {loading ? (
          <div className="py-8 text-center font-mono text-xs text-[#66b2bd]">Loading project index…</div>
        ) : (
          <div className="flex flex-col divide-y divide-[#28e5f5]/15">
            {projects.map((item) => (
              <article key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#e8fcff]">
                      {item.manifest.name}
                    </h3>
                    <span className="text-xs text-[#7adbe6]">
                      {item.manifest.chip.toUpperCase()} · {item.manifest.language === 'cpp' ? 'C++' : 'MicroPython'} · v{item.manifest.version}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#a6dce4]">{item.manifest.description}</p>
                  {item.manifest.remixedFrom && (
                    <p className="mt-0.5 font-mono text-[11px] text-[#66b2bd]">
                      Remixed from {item.manifest.remixedFrom}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleVote(item.id)}
                    aria-pressed={Boolean(votedIds[item.id])}
                    aria-label={`Vote for ${item.manifest.name}`}
                    className={`inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                      votedIds[item.id]
                        ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#8df4ff]'
                        : 'border-[#28e5f5]/30 bg-[#041419] text-[#c5f6fc] hover:border-[#28e5f5]'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.votes}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onLoadProject({
                        manifest: item.manifest,
                        code: item.code,
                        readme: item.readme,
                      })
                    }
                    className="cursor-pointer border border-[#28e5f5]/40 bg-[#041419] px-3 py-1.5 font-mono text-xs text-[#e8fcff] hover:border-[#28e5f5]"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRemixProject({
                        manifest: item.manifest,
                        code: item.code,
                        readme: item.readme,
                      })
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5]/15 px-3 py-1.5 font-mono text-xs text-[#8df4ff] hover:bg-[#28e5f5]/25"
                  >
                    <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
                    Remix
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Right: Current Project Folder & Publish */}
      <section className="flex flex-col gap-3 border border-[#28e5f5]/30 bg-[#020a0d] p-4 lg:col-span-5">
        <div className="border-b border-[#28e5f5]/20 pb-3">
          <h2 className="font-display text-base font-bold text-[#e8fcff]">Project Folder</h2>
          <p className="text-xs text-[#7adbe6]">
            Plain-text preview · Saved on button press, never on each keystroke
          </p>
        </div>

        <div className="flex flex-col gap-2">
          {Object.entries(folderFiles).map(([fileName, content]) => (
            <div key={fileName} className="border border-[#28e5f5]/20 bg-[#041419]">
              <div className="flex items-center justify-between border-b border-[#28e5f5]/15 px-3 py-1.5 font-mono text-xs text-[#8df4ff]">
                <span>{fileName}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyFile(fileName, content ?? '')}
                    aria-label={`Copy ${fileName}`}
                    className="cursor-pointer text-[#7adbe6] hover:text-[#e8fcff]"
                  >
                    {copiedFile === fileName ? (
                      <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(fileName, content ?? '')}
                    aria-label={`Download ${fileName}`}
                    className="cursor-pointer text-[#7adbe6] hover:text-[#e8fcff]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <pre className="custom-scroll max-h-28 overflow-auto whitespace-pre-wrap p-2.5 font-mono text-[11px] leading-relaxed text-[#b9e8ef]">
                {content}
              </pre>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-[#28e5f5]/20 pt-3 text-xs text-[#8dc7d0]">
          <div className="font-mono text-[11px] text-[#66b2bd]">
            {ghStatus?.dataRepoConfigured
              ? `Data repo: ${ghStatus.dataRepo}`
              : 'Data repo not linked yet — generates a PR-ready projects/<id>.json file.'}
          </div>
          {ghStatus && <div className="text-[11px] text-[#66b2bd]">{ghStatus.rateLimitHint}</div>}
          <button
            type="button"
            disabled={publishing}
            onClick={() => void handlePublish()}
            className="inline-flex cursor-pointer items-center justify-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff] disabled:opacity-50"
          >
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            {publishing ? 'Preparing…' : 'Publish to Project Index'}
          </button>
          {publishResult && (
            <div role="status" className="border border-[#28e5f5]/35 bg-[#041419] p-2.5 font-mono text-[11px] text-[#c5f6fc]">
              {publishResult}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
