// SPDX-License-Identifier: Apache-2.0
// Plan 3: Interactive ESPHub Games & Signal City dual-emulator lab.
// Levels load from JSON objects so makers can publish/share custom levels just like projects.

import {useEffect, useState} from 'react';
import {CheckCircle2, Play, Radio, RotateCcw, Trophy, XCircle} from 'lucide-react';
import {
  GAME_LEVELS,
  runAndGradeGame,
  runSignalCityPair,
  type GameGradeResult,
  type GameId,
  type GameLevel,
} from '../utils/games';
import {CodeMirrorEditor} from './CodeMirrorEditor';

interface LeaderboardRow {
  id: number;
  handle: string;
  cycles: number;
  ms: number;
  codeHash: string;
  createdAt: string;
}

interface RoomMsg {
  id: number;
  sender: string;
  payload: string;
  channel: number;
  createdAt: string;
}

export interface StudioGamesPanelProps {
  onLoadIntoEditor: (name: string, code: string) => void;
}

export function StudioGamesPanel({onLoadIntoEditor}: StudioGamesPanelProps) {
  const [selectedId, setSelectedId] = useState<GameId>('blink-in-time');
  const level: GameLevel = GAME_LEVELS.find((l) => l.id === selectedId) ?? GAME_LEVELS[0];

  const [code, setCode] = useState(level.starterCode);
  const [peerCode, setPeerCode] = useState(
    GAME_LEVELS.find((l) => l.id === 'signal-city')?.solutionCode ?? '',
  );
  const [grade, setGrade] = useState<GameGradeResult | null>(null);
  const [serialOut, setSerialOut] = useState<string>('');
  const [peerSerialOut, setPeerSerialOut] = useState<string>('');
  const [handle, setHandle] = useState<string>('maker');
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [submitStatus, setSubmitStatus] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string>('city-lobby');
  const [roomMessages, setRoomMessages] = useState<RoomMsg[]>([]);
  const [roomInput, setRoomInput] = useState<string>('PING:C3');

  useEffect(() => {
    setCode(level.starterCode);
    setGrade(null);
    setSerialOut('');
    setPeerSerialOut('');
    setSubmitStatus(null);

    let active = true;
    fetch(`/api/studio/leaderboard/${encodeURIComponent(level.id)}`)
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data?.entries)) setLeaderboard(data.entries);
      })
      .catch(() => {
        if (active) setLeaderboard([]);
      });
    return () => {
      active = false;
    };
  }, [level.id, level.starterCode]);

  useEffect(() => {
    if (level.id !== 'signal-city') return;
    let active = true;
    fetch(`/api/studio/rooms/${encodeURIComponent(roomId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data?.messages)) setRoomMessages(data.messages);
      })
      .catch(() => {
        // ignore offline errors
      });
    return () => {
      active = false;
    };
  }, [level.id, roomId]);

  const handleRunCheck = () => {
    setSubmitStatus(null);
    if (level.id === 'signal-city') {
      const result = runSignalCityPair(code, peerCode);
      setGrade(result.grade);
      setSerialOut(result.boardA.serialText || '(no serial output)');
      setPeerSerialOut(result.boardB.serialText || '(no serial output)');
      return;
    }
    const result = runAndGradeGame(level, code);
    setGrade(result.grade);
    setSerialOut(result.run.serialText || (result.run.error ?? '(no serial output)'));
  };

  const handleSubmitLeaderboard = async () => {
    setSubmitStatus('Re-running replay on server…');
    try {
      const res = await fetch(`/api/studio/leaderboard/${encodeURIComponent(level.id)}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          handle,
          code,
          peerCode: level.id === 'signal-city' ? peerCode : undefined,
        }),
      });
      const data = (await res.json()) as {
        verified?: boolean;
        entries?: LeaderboardRow[];
        error?: string;
      };
      if (!res.ok) {
        setSubmitStatus(data.error || `Verification failed (${res.status}).`);
        return;
      }
      if (Array.isArray(data.entries)) setLeaderboard(data.entries);
      setSubmitStatus('Verified on server and added to SQLite leaderboard.');
    } catch {
      setSubmitStatus('Could not reach server for replay verification.');
    }
  };

  const handleSendRoomMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomInput.trim()) return;
    try {
      const res = await fetch(`/api/studio/rooms/${encodeURIComponent(roomId)}/messages`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({sender: handle || 'board-a', payload: roomInput.trim(), channel: 1}),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {messages?: RoomMsg[]};
      if (Array.isArray(data.messages)) setRoomMessages(data.messages);
      setRoomInput('');
    } catch {
      // ignore offline
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Level selector list (easiest first) */}
      <aside className="flex flex-col gap-2 border border-[#28e5f5]/30 bg-[#020a0d] p-3 lg:col-span-3">
        <div className="border-b border-[#28e5f5]/20 pb-2">
          <h2 className="font-display text-sm font-bold text-[#e8fcff]">Games & Puzzles</h2>
          <p className="text-[11px] text-[#7adbe6]">Easiest first · JSON levels</p>
        </div>
        <div className="flex flex-col gap-1.5">
          {GAME_LEVELS.map((item) => {
            const active = item.id === level.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`flex cursor-pointer flex-col gap-0.5 border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#28e5f5] bg-[#08242d] text-[#e8fcff]'
                    : 'border-[#28e5f5]/20 bg-[#041419] text-[#a6dce4] hover:border-[#28e5f5]/55'
                }`}
              >
                <span className="font-display text-xs font-semibold">
                  {item.order}. {item.title}
                </span>
                <span className="text-[11px] text-[#66b2bd]">
                  {item.difficulty} · {item.needs}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main game workspace */}
      <section className="flex flex-col gap-3 border border-[#28e5f5]/30 bg-[#020a0d] p-4 lg:col-span-9">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#28e5f5]/20 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#e8fcff]">
              {level.order}. {level.title}
            </h2>
            <p className="mt-0.5 text-xs text-[#a6dce4]">{level.goal}</p>
            <p className="mt-1 text-[11px] text-[#66b2bd]">Hint: {level.hints[0]}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCode(level.solutionCode);
                setGrade(null);
              }}
              className="cursor-pointer border border-[#28e5f5]/35 bg-[#041419] px-2.5 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
            >
              Load example solution
            </button>
            <button
              type="button"
              onClick={() => {
                setCode(level.starterCode);
                setGrade(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/35 bg-[#041419] px-2.5 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Reset
            </button>
            <button
              type="button"
              onClick={() => onLoadIntoEditor(level.title, code)}
              className="cursor-pointer border border-[#28e5f5]/35 bg-[#041419] px-2.5 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
            >
              Open in Editor
            </button>
            <button
              type="button"
              onClick={handleRunCheck}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-4 py-1.5 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" /> Run & Grade
            </button>
          </div>
        </div>

        {/* Editor area: single board or Signal City dual boards */}
        {level.id === 'signal-city' ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex flex-col border border-[#28e5f5]/25">
              <div className="border-b border-[#28e5f5]/20 bg-[#061f27] px-3 py-1.5 font-mono text-xs text-[#8df4ff]">
                Board A (Sender)
              </div>
              <div className="h-[220px]">
                <CodeMirrorEditor
                  value={code}
                  language="micropython"
                  onChange={setCode}
                  minHeight="220px"
                  ariaLabel="Signal City Board A code"
                />
              </div>
              <pre className="h-16 overflow-auto border-t border-[#28e5f5]/20 bg-[#030d10] p-2 font-mono text-[11px] text-[#9df3c0]">
                {serialOut || 'Board A serial output'}
              </pre>
            </div>

            <div className="flex flex-col border border-[#28e5f5]/25">
              <div className="border-b border-[#28e5f5]/20 bg-[#061f27] px-3 py-1.5 font-mono text-xs text-[#8df4ff]">
                Board B (Receiver)
              </div>
              <div className="h-[220px]">
                <CodeMirrorEditor
                  value={peerCode}
                  language="micropython"
                  onChange={setPeerCode}
                  minHeight="220px"
                  ariaLabel="Signal City Board B code"
                />
              </div>
              <pre className="h-16 overflow-auto border-t border-[#28e5f5]/20 bg-[#030d10] p-2 font-mono text-[11px] text-[#9df3c0]">
                {peerSerialOut || 'Board B serial output'}
              </pre>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="h-[240px] border border-[#28e5f5]/25 md:col-span-8">
              <CodeMirrorEditor
                value={code}
                language="micropython"
                onChange={setCode}
                minHeight="240px"
                ariaLabel={`${level.title} code editor`}
              />
            </div>
            <pre className="custom-scroll h-[240px] overflow-auto whitespace-pre-wrap border border-[#28e5f5]/25 bg-[#030d10] p-3 font-mono text-[11px] text-[#9df3c0] md:col-span-4">
              {serialOut || 'Run & Grade to see serial output and GPIO checks.'}
            </pre>
          </div>
        )}

        {/* Grade Result */}
        {grade && (
          <div
            data-testid="game-grade-result"
            data-passed={grade.passed ? 'true' : 'false'}
            className={`flex flex-col gap-2 border p-3 ${
              grade.passed
                ? 'border-[#4ade80]/55 bg-[#072216]'
                : 'border-[#ff7a3d]/55 bg-[#24130a]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-[#e8fcff]">
                {grade.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-[#4ade80]" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4 text-[#ff7a3d]" aria-hidden="true" />
                )}
                <span>{grade.passed ? 'Level passed' : 'Not yet'} — {grade.feedback}</span>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#c5f6fc]">
                {grade.scoreMs} ms ({grade.scoreCycles.toLocaleString()} cycles)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {grade.checks.map((c) => (
                <div key={c.label} className="font-mono text-[11px] text-[#d8f8fc]">
                  {c.passed ? 'PASS' : 'FAIL'} · {c.label} — <span className="text-[#8fc8d1]">{c.detail}</span>
                </div>
              ))}
            </div>

            {grade.passed && (
              <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
                <label htmlFor="game-handle-input" className="font-mono text-[11px] text-[#c5f6fc]">
                  Handle:
                </label>
                <input
                  id="game-handle-input"
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-32 border border-[#28e5f5]/40 bg-[#020a0d] px-2 py-1 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSubmitLeaderboard()}
                  className="inline-flex cursor-pointer items-center gap-1.5 border border-[#4ade80] bg-[#4ade80]/20 px-3 py-1 font-mono text-xs text-[#bbf7d0] hover:bg-[#4ade80]/30"
                >
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  Verify & Submit Score
                </button>
                {submitStatus && <span className="font-mono text-[11px] text-[#d8f8fc]">{submitStatus}</span>}
              </div>
            )}
          </div>
        )}

        {/* Signal City SQLite Room Preview */}
        {level.id === 'signal-city' && (
          <div className="flex flex-col gap-2 border border-[#28e5f5]/25 bg-[#041419] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#e8fcff]">
                <Radio className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
                Signal City Room Bus ({roomId})
              </div>
              <input
                type="text"
                aria-label="Room ID"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'city-lobby')}
                className="w-36 border border-[#28e5f5]/30 bg-[#020a0d] px-2 py-1 font-mono text-[11px] text-[#e8fcff]"
              />
            </div>
            <div className="custom-scroll max-h-24 overflow-auto border border-[#28e5f5]/15 bg-[#020a0d] p-2 font-mono text-[11px] text-[#b9e8ef]">
              {roomMessages.length === 0
                ? 'No packets logged in this room yet. Send a test message below.'
                : roomMessages.map((m) => (
                    <div key={m.id}>
                      [{m.sender} ch{m.channel}] {m.payload}
                    </div>
                  ))}
            </div>
            <form onSubmit={handleSendRoomMsg} className="flex items-center gap-2">
              <input
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                aria-label="Room message payload"
                placeholder="PING:C3"
                className="min-w-0 flex-1 border border-[#28e5f5]/30 bg-[#020a0d] px-2.5 py-1 font-mono text-xs text-[#e8fcff]"
              />
              <button
                type="submit"
                className="cursor-pointer border border-[#28e5f5] bg-[#28e5f5]/15 px-3 py-1 font-mono text-xs text-[#8df4ff] hover:bg-[#28e5f5]/25"
              >
                Post packet
              </button>
            </form>
          </div>
        )}

        {/* Server-Verified Leaderboard */}
        <div className="border-t border-[#28e5f5]/20 pt-3">
          <div className="mb-2 flex items-center justify-between text-xs text-[#7adbe6]">
            <span className="font-semibold text-[#e8fcff]">Verified Leaderboard</span>
            <span>Re-run on server before saving to SQLite</span>
          </div>
          {leaderboard.length === 0 ? (
            <p className="font-mono text-[11px] text-[#66b2bd]">
              No verified runs yet. Pass the level and submit your replay.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#28e5f5]/20 text-[11px] text-[#66b2bd]">
                  <tr>
                    <th className="py-1.5 pr-4">Handle</th>
                    <th className="py-1.5 pr-4 text-right">Time</th>
                    <th className="py-1.5 pr-4 text-right">Cycles</th>
                    <th className="py-1.5">Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#28e5f5]/10 text-[#c5f6fc] tabular-nums">
                  {leaderboard.map((row) => (
                    <tr key={row.id}>
                      <td className="py-1.5 pr-4">{row.handle}</td>
                      <td className="py-1.5 pr-4 text-right">{row.ms} ms</td>
                      <td className="py-1.5 pr-4 text-right">{row.cycles.toLocaleString()}</td>
                      <td className="py-1.5 text-[#66b2bd]">{row.codeHash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
