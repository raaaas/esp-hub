import {useEffect, useState} from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  Star,
  X,
} from 'lucide-react';
import type {FirmwareProject, RepoHubMetrics} from '../types/firmware';
import {getMethodShortLabel} from '../utils/flashUtils';
import {
  buildEspDeckManifest,
  buildReadmeBadgeMarkdown,
  formatCompactCount,
  formatRelativeDate,
  REPO_CATEGORY_LABELS,
} from '../utils/hubUtils';
import {FirmwareCardArt, FirmwareEmblem} from './FirmwareEmblem';

interface RepoDetailModalProps {
  firmware: FirmwareProject | null;
  metrics: RepoHubMetrics | null;
  isUpvoted: boolean;
  onClose: () => void;
  onInstall: (firmwareId: string, boardId?: string) => void;
  onToggleVote: (firmwareId: string) => void;
}

export function RepoDetailModal({
  firmware,
  metrics,
  isUpvoted,
  onClose,
  onInstall,
  onToggleVote,
}: RepoDetailModalProps) {
  const [selectedBoardId, setSelectedBoardId] = useState<string>('');
  const [copiedKind, setCopiedKind] = useState<'badge' | 'manifest' | null>(null);

  useEffect(() => {
    if (firmware) {
      setSelectedBoardId(firmware.boards[0]?.id ?? '');
      setCopiedKind(null);
    }
  }, [firmware]);

  useEffect(() => {
    if (!firmware) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [firmware, onClose]);

  if (!firmware || !metrics) return null;

  const copyText = async (kind: 'badge' | 'manifest', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => setCopiedKind(null), 1800);
    } catch {
      // clipboard unavailable in restricted iframe
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://espdeck.app';
  const badgeMd = buildReadmeBadgeMarkdown(firmware, origin);
  const manifestJson = buildEspDeckManifest(firmware);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#010608]/80 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="repo-detail-title"
      onClick={onClose}
    >
      <div
        className="chamfer-lg animate-panel-enter flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden border border-[#28e5f5]/70 bg-[#041419] shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header banner */}
        <div className="relative h-44 w-full shrink-0 overflow-hidden border-b border-[#28e5f5]/35 bg-[#020a0d] sm:h-52">
          {firmware.imageUrl ? (
            <img
              src={firmware.imageUrl}
              alt={`${firmware.name} banner`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover opacity-75"
            />
          ) : (
            <FirmwareCardArt scene={firmware.scene} accent={firmware.theme.accent} />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, rgba(4,20,25,0.98) 0%, rgba(4,20,25,0.45) 55%, rgba(4,20,25,0.2) 100%)',
            }}
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close repository details"
            className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center border border-[#28e5f5]/45 bg-[#030d10]/85 text-[#c8f5fb] transition-colors hover:border-[#28e5f5] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="absolute bottom-4 left-4 right-4 flex items-end gap-3.5 sm:left-6 sm:right-6">
            <FirmwareEmblem scene={firmware.scene} accent={firmware.theme.accent} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#8bc9d1]">
                <span>{REPO_CATEGORY_LABELS[firmware.category ?? 'utilities']}</span>
                <span aria-hidden="true">·</span>
                <span>{firmware.isCommunity ? 'Community' : 'Curated'}</span>
                {metrics.license && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{metrics.license}</span>
                  </>
                )}
              </div>
              <h2
                id="repo-detail-title"
                className="truncate font-display text-2xl font-bold tracking-tight text-[#e8fcff] sm:text-3xl"
              >
                {firmware.name}
              </h2>
            </div>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="custom-scroll flex flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-xl">
              <p className="text-sm leading-relaxed text-[#d8f8fc]">{firmware.description}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[#7adbe6]">
                {firmware.repo ? <span>{firmware.repo}</span> : <span>Local .bin loader</span>}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Release {firmware.sampleReleaseTag}</span>
                <span aria-hidden="true">·</span>
                <span>Updated {formatRelativeDate(metrics.updatedAt)}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-4 border border-[#28e5f5]/25 bg-[#031015] px-4 py-2.5 font-mono text-xs tabular-nums">
              <div className="text-center">
                <div className="flex items-center justify-center gap-1 text-[#e8fcff]">
                  <Star className="h-3 w-3 text-[#fbbf24]" aria-hidden="true" />
                  <span>{formatCompactCount(metrics.stars)}</span>
                </div>
                <div className="mt-0.5 text-[10px] text-[#66b2bd]">Stars</div>
              </div>
              <div className="h-7 w-px bg-[#28e5f5]/20" aria-hidden="true" />
              <div className="text-center">
                <div className="text-[#8df4ff]">{formatCompactCount(metrics.installs)}</div>
                <div className="mt-0.5 text-[10px] text-[#66b2bd]">Installs</div>
              </div>
              <div className="h-7 w-px bg-[#28e5f5]/20" aria-hidden="true" />
              <button
                type="button"
                onClick={() => onToggleVote(firmware.id)}
                aria-pressed={isUpvoted}
                aria-label={isUpvoted ? `Remove upvote from ${firmware.name}` : `Upvote ${firmware.name}`}
                className={`flex flex-col items-center transition-colors cursor-pointer ${
                  isUpvoted ? 'text-[#28e5f5]' : 'text-[#c8f5fb] hover:text-[#28e5f5]'
                }`}
              >
                <span className="flex items-center gap-0.5">
                  <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  <span>{formatCompactCount(metrics.votes)}</span>
                </span>
                <span className="mt-0.5 text-[10px] text-[#66b2bd]">
                  {isUpvoted ? 'Voted' : 'Upvote'}
                </span>
              </button>
            </div>
          </div>

          {/* Compatible board picker */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#e0fbff]">
                Select target board profile
              </h3>
              <span className="font-mono text-[11px] text-[#6dbcc6]">
                {firmware.boards.length} profile{firmware.boards.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {firmware.boards.map((board) => {
                const active = board.id === selectedBoardId;
                return (
                  <button
                    key={board.id}
                    type="button"
                    onClick={() => setSelectedBoardId(board.id)}
                    aria-pressed={active}
                    className={`flex flex-col items-start gap-1 border p-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#28e5f5] bg-[#08262e] text-[#e8fcff]'
                        : 'border-[#28e5f5]/25 bg-[#031015] text-[#b4e6ed] hover:border-[#28e5f5]/55'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="truncate font-display text-sm font-semibold">{board.label}</span>
                      <span className="shrink-0 font-mono text-[11px] text-[#8df4ff]">
                        {board.chip}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[#7adbe6]">
                      {board.flashSize} · Offset {board.defaultOffset} · {getMethodShortLabel(board.programmingMethod)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Features & boot hint */}
          <div className="grid grid-cols-1 gap-4 border-t border-[#28e5f5]/20 pt-4 sm:grid-cols-2">
            <div>
              <h3 className="font-display text-xs font-semibold text-[#8df4ff]">Key capabilities</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#a8dce4]">
                {firmware.capabilities.join(' · ')}
              </p>
            </div>
            <div>
              <h3 className="font-display text-xs font-semibold text-[#8df4ff]">Flash note</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#a8dce4]">{firmware.bootNote}</p>
            </div>
          </div>

          {/* Maintainer hub integration */}
          <div className="border-t border-[#28e5f5]/20 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#a8dce4]">
                <FileCode2 className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                <span>Maintainer tools: embed an install badge or manifest in your repo</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText('badge', badgeMd)}
                  className="inline-flex items-center gap-1.5 border border-[#28e5f5]/35 bg-[#031015] px-2.5 py-1.5 font-mono text-[11px] text-[#c8f5fb] transition-colors hover:border-[#28e5f5] cursor-pointer whitespace-nowrap"
                >
                  {copiedKind === 'badge' ? (
                    <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{copiedKind === 'badge' ? 'Copied Badge' : 'Copy README Badge'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyText('manifest', manifestJson)}
                  className="inline-flex items-center gap-1.5 border border-[#28e5f5]/35 bg-[#031015] px-2.5 py-1.5 font-mono text-[11px] text-[#c8f5fb] transition-colors hover:border-[#28e5f5] cursor-pointer whitespace-nowrap"
                >
                  {copiedKind === 'manifest' ? (
                    <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{copiedKind === 'manifest' ? 'Copied JSON' : 'Copy espdeck.json'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#28e5f5]/35 bg-[#030f14] px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            {firmware.repoUrl ? (
              <a
                href={firmware.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8bc9d1] transition-colors hover:text-[#e8fcff]"
              >
                <span>View on GitHub</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#8bc9d1]">
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Supports all ESP32 silicon</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="border border-[#28e5f5]/30 px-4 py-2 text-xs font-medium text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-white cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onInstall(firmware.id, selectedBoardId || undefined);
                onClose();
              }}
              className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-5 py-2 font-display text-xs font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] cursor-pointer whitespace-nowrap"
            >
              <span>Install Firmware</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
