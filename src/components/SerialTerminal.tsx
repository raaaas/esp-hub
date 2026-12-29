import {useEffect, useRef, useState} from 'react';
import {Check, Copy, Trash2} from 'lucide-react';
import type {FirmwareProject, TerminalEntry} from '../types/firmware';

interface SerialTerminalProps {
  firmware: FirmwareProject;
  logs: TerminalEntry[];
  onClear: () => void;
  progress: number;
  statusLabel: string;
  isFlashing: boolean;
}

export function SerialTerminal({
  firmware,
  logs,
  onClear,
  progress,
  statusLabel,
  isFlashing,
}: SerialTerminalProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs.length]);

  const handleCopy = async () => {
    const text = logs.map((l) => `[${l.time}] ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="chamfer-md flex h-full min-h-[340px] flex-col overflow-hidden border border-[#28e5f5]/55 bg-[#020a0d]/96">
      {/* Terminal header */}
      <div className="flex items-center justify-between gap-4 border-b border-[#28e5f5]/30 bg-[#061c23] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-xs font-semibold truncate text-[#28e5f5]">
            {firmware.terminalPrompt}:~
          </span>
          <span aria-hidden="true" className="text-[#1f6a74]">
            /
          </span>
          <span className="text-xs text-[#8bc9d1] truncate">Web Serial Console</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1 px-2 py-1 font-mono text-xs text-[#8bc9d1] transition-colors hover:bg-[#28e5f5]/15 hover:text-[#e8fcff] disabled:opacity-40 cursor-pointer"
            aria-label="Copy terminal logs"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#4ade80]" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={logs.length === 0 || isFlashing}
            className="inline-flex items-center gap-1 px-2 py-1 font-mono text-xs text-[#8bc9d1] transition-colors hover:bg-[#ff3e3a]/15 hover:text-[#ff9c6e] disabled:opacity-40 cursor-pointer"
            aria-label="Clear terminal logs"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </div>

      {/* Log output body */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        className="terminal-scanlines custom-scroll flex-1 overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed"
      >
        {logs.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-start justify-center gap-1 text-[#5f9fa8]">
            <span>Awaiting serial stream. Press Start Installation or Run Dry-Run.</span>
            <span>All writes stream locally between your browser and ESP32 ROM.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {logs.map((entry) => {
              const colorClass =
                entry.level === 'ok'
                  ? 'text-[#4ade80]'
                  : entry.level === 'err'
                    ? 'text-[#ff6a67]'
                    : entry.level === 'warn'
                      ? 'text-[#ff9c6e]'
                      : entry.level === 'info'
                        ? 'text-[#d8f8fc]'
                        : 'text-[#66e6f2]';
              return (
                <div key={entry.id} className="flex items-start gap-2.5 break-all">
                  <span className="shrink-0 tabular-nums text-[#3f7a82]">{entry.time}</span>
                  <span className={colorClass}>{entry.text}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Progress footer */}
      <div className="flex flex-col gap-2 border-t border-[#28e5f5]/30 bg-[#05181e] px-4 py-3">
        <div className="flex items-center justify-between gap-4 font-mono text-xs">
          <span className="truncate text-[#a8e2ea]">{statusLabel}</span>
          <span className="shrink-0 font-bold tabular-nums text-[#8df4ff]">{progress}%</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden border border-[#28e5f5]/35 bg-[#020a0d]">
          <div
            className="h-full transition-all duration-200"
            style={{
              width: `${progress}%`,
              backgroundColor: progress === 100 ? '#4ade80' : '#28e5f5',
            }}
          />
        </div>
      </div>
    </div>
  );
}
