// SPDX-License-Identifier: Apache-2.0
// Plan 3: Deterministic replay verification and playback helpers.

import type {EspChipTarget} from './espEmuBridge';
import {
  EMULATOR_VERSION,
  runMicroPythonProgram,
  type ReplayInputEvent,
  type SimulationOptions,
  type SimulationRunResult,
} from './micropythonSim';
import type {ReplayFile} from './projectFormat';

export interface DeterminismReport {
  deterministic: boolean;
  runA: SimulationRunResult;
  runB: SimulationRunResult;
  serialMatches: boolean;
  gpioMatches: boolean;
  buzzerMatches: boolean;
  mode: 'inputs-only' | 'full-recording';
  replay: ReplayFile;
}

/**
 * Runs the same program + inputs twice and compares serial output, GPIO events,
 * and buzzer events cycle-by-cycle.
 * - If they match: stores inputs only (replayed via run_until / simulation).
 * - If they differ: stores outputs too (played back as an animation).
 */
export function buildVerifiedReplay(
  code: string,
  inputs: ReplayInputEvent[],
  meta: {
    projectVersion?: string;
    chip?: EspChipTarget;
    title?: string;
    options?: SimulationOptions;
  } = {},
): DeterminismReport {
  const opts: SimulationOptions = {
    ...(meta.options ?? {}),
    inputs,
  };
  const runA = runMicroPythonProgram(code, opts);
  const runB = runMicroPythonProgram(code, opts);

  const serialMatches = runA.serialText === runB.serialText;
  const gpioMatches = JSON.stringify(runA.gpioLog) === JSON.stringify(runB.gpioLog);
  const buzzerMatches = JSON.stringify(runA.buzzerLog) === JSON.stringify(runB.buzzerLog);
  const deterministic = serialMatches && gpioMatches && buzzerMatches;
  const mode = deterministic ? 'inputs-only' : 'full-recording';

  const replay: ReplayFile = {
    projectVersion: meta.projectVersion ?? '1.0.0',
    chip: meta.chip ?? 'esp32c3',
    emulatorVersion: EMULATOR_VERSION,
    deterministic,
    mode,
    durationMs: runA.totalMs,
    totalCycles: runA.totalCycles,
    inputs: [...inputs].sort((a, b) => a.cycle - b.cycle),
    title: meta.title,
    codeSnapshot: code,
    ...(deterministic
      ? {}
      : {
          outputs: {
            gpioLog: runA.gpioLog,
            buzzerLog: runA.buzzerLog,
            serialLog: runA.serialLog,
          },
        }),
  };

  return {
    deterministic,
    runA,
    runB,
    serialMatches,
    gpioMatches,
    buzzerMatches,
    mode,
    replay,
  };
}

/**
 * Evaluates GPIO/buzzer/serial state at a given emulated cycle for smooth replay scrubbing.
 */
export function sampleRunAtCycle(
  run: SimulationRunResult,
  targetCycle: number,
): {
  pins: Record<number, 0 | 1>;
  buzzer: {freq: number; duty: number} | null;
  serialText: string;
} {
  const pins: Record<number, 0 | 1> = {};
  for (const ev of run.gpioLog) {
    if (ev.cycle > targetCycle) break;
    pins[ev.pin] = ev.value;
  }
  let buzzer: {freq: number; duty: number} | null = null;
  for (const ev of run.buzzerLog) {
    if (ev.cycle > targetCycle) break;
    buzzer = ev.duty > 0 ? {freq: ev.freq, duty: ev.duty} : null;
  }
  let serialText = '';
  for (const ev of run.serialLog) {
    if (ev.cycle > targetCycle) break;
    serialText += ev.text;
  }
  return {pins, buzzer, serialText};
}
