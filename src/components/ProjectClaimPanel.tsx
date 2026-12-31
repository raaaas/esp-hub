import {useState} from 'react';
import {Check, Copy, Loader2, ShieldCheck, X} from 'lucide-react';

interface ClaimChallengeResponse {
  challengeId: string;
  projectId: string;
  repo: string;
  challenge: string;
  filePath: string;
  directive: string;
  readmeSnippet: string;
  expiresAt: string;
}

interface ProjectClaimPanelProps {
  projectId: string;
  projectName: string;
  repo: string;
  isClaimed: boolean;
  onClose: () => void;
  onClaimed: (ownerToken: string) => void;
}

export function ProjectClaimPanel({
  projectId,
  projectName,
  repo,
  isClaimed,
  onClose,
  onClaimed,
}: ProjectClaimPanelProps) {
  const [challenge, setChallenge] = useState<ClaimChallengeResponse | null>(null);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<'challenge' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleGenerateChallenge = async () => {
    setBusy('challenge');
    setError(null);
    setOwnerToken(null);
    try {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(projectId)}/claim/challenge`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({}),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || `Could not create challenge (${res.status}).`);
        return;
      }
      setChallenge(json as ClaimChallengeResponse);
    } catch {
      setError('Unable to reach server to generate a verification challenge.');
    } finally {
      setBusy(null);
    }
  };

  const handleVerifyRepository = async () => {
    if (!challenge) return;
    setBusy('verify');
    setError(null);
    try {
      const res = await fetch(
        `/api/hub/projects/${encodeURIComponent(projectId)}/claim/verify`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({challengeId: challenge.challengeId}),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || `Verification failed (${res.status}).`);
        return;
      }
      if (typeof json.ownerToken === 'string') {
        setOwnerToken(json.ownerToken);
        setChallenge(null);
        onClaimed(json.ownerToken);
      }
    } catch {
      setError('Unable to reach server to verify repository ownership.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-label={`Claim ownership of ${projectName}`}
      className="border border-[#28e5f5]/50 bg-[#03141a]/95 p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#28e5f5]/25 pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-[#e8fcff]">
            Claim Project: {projectName}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close claim panel"
          className="inline-flex items-center gap-1 border border-[#28e5f5]/35 px-2.5 py-1 font-mono text-xs text-[#a8dce4] hover:border-[#28e5f5] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Close</span>
        </button>
      </div>

      {ownerToken ? (
        <div className="flex flex-col gap-3 border border-[#4ade80]/55 bg-[#051a12] p-4">
          <p className="font-mono text-xs text-[#bbf7d0]">
            Repository verified for <strong>{repo}</strong>. Save your project-specific owner
            token now — only its secure hash is stored on the server and it will not be shown
            again. It authorizes updates only for this project (never global administration).
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto border border-[#4ade80]/30 bg-[#020a0d] px-3 py-2 font-mono text-xs text-[#86efac]">
              {ownerToken}
            </code>
            <button
              type="button"
              onClick={() => copyValue('owner-token', ownerToken)}
              className="chamfer-sm inline-flex shrink-0 items-center gap-1 border border-[#4ade80] bg-[#4ade80] px-3 py-2 font-mono text-xs font-bold text-[#031209] cursor-pointer"
            >
              {copiedKey === 'owner-token' ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedKey === 'owner-token' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <p className="font-mono text-[11px] text-[#86efac]">
            Lost credentials require repeating repository verification to issue a new token.
          </p>
        </div>
      ) : !challenge ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-[#b2e1e8]">
            Verify ownership of <code className="font-mono text-[#8df4ff]">{repo}</code> by
            committing a unique, single-use challenge to its default branch.
            {isClaimed
              ? ' Re-verifying rotates the owner token and invalidates any previous token.'
              : ' Badges or logos alone are never accepted as proof.'}
          </p>
          <div>
            <button
              type="button"
              onClick={handleGenerateChallenge}
              disabled={busy !== null}
              className="chamfer-sm inline-flex items-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#021217] hover:bg-[#8df4ff] disabled:opacity-50 cursor-pointer"
            >
              {busy === 'challenge' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isClaimed ? 'Re-verify Repository' : 'Generate Verification Challenge'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 border border-[#28e5f5]/30 bg-[#020a0d] p-3.5">
            <div className="font-mono text-xs text-[#8df4ff]">
              Option 1: Add file <strong>{challenge.filePath}</strong> to the default branch of{' '}
              <strong>{challenge.repo}</strong>
            </div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto border border-[#28e5f5]/20 bg-[#010709] px-2.5 py-2 font-mono text-xs text-[#e8fcff]">
                {challenge.directive}
              </code>
              <button
                type="button"
                onClick={() => copyValue('directive', challenge.directive)}
                className="inline-flex shrink-0 items-center gap-1 border border-[#28e5f5]/40 bg-[#05181e] px-2.5 py-2 font-mono text-[11px] text-[#8df4ff] hover:border-[#28e5f5] cursor-pointer"
              >
                {copiedKey === 'directive' ? (
                  <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedKey === 'directive' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 border border-[#28e5f5]/30 bg-[#020a0d] p-3.5">
            <div className="font-mono text-xs text-[#8df4ff]">
              Option 2: Add this HTML comment to <strong>README.md</strong>
            </div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto border border-[#28e5f5]/20 bg-[#010709] px-2.5 py-2 font-mono text-xs text-[#e8fcff]">
                {challenge.readmeSnippet}
              </code>
              <button
                type="button"
                onClick={() => copyValue('readme', challenge.readmeSnippet)}
                className="inline-flex shrink-0 items-center gap-1 border border-[#28e5f5]/40 bg-[#05181e] px-2.5 py-2 font-mono text-[11px] text-[#8df4ff] hover:border-[#28e5f5] cursor-pointer"
              >
                {copiedKey === 'readme' ? (
                  <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedKey === 'readme' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-[#7adbe6]">
              Single-use challenge · expires {new Date(challenge.expiresAt).toLocaleString()}
            </span>
            <button
              type="button"
              onClick={handleVerifyRepository}
              disabled={busy !== null}
              className="chamfer-sm inline-flex items-center gap-2 border border-[#4ade80] bg-[#4ade80] px-4 py-2 font-display text-xs font-bold tracking-wider text-[#031209] hover:bg-[#86efac] disabled:opacity-50 cursor-pointer"
            >
              {busy === 'verify' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{busy === 'verify' ? 'Verifying…' : 'Verify Repository'}</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 font-mono text-xs text-[#ff7a77]">
          {error}
        </p>
      )}
    </section>
  );
}
