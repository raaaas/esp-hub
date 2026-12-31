// SPDX-License-Identifier: Apache-2.0
// Plan 3: JSON-defined ESPHub games & deterministic graders.
// Easiest first:
//   1. Blink in time (GPIO log rhythm match)
//   2. Traffic light (order + timing + pedestrian button)
//   3. Vault door (pulse sequence from level JSON)
//   4. Ghost race (solve in fewer emulated cycles than ghost replay)
//   5. Escape room (multi-stage puzzle chain from JSON level file)
//   6. Signal City (two emulators passing a real message in one tab)

import {
  ESP32C3_CYCLES_PER_MS,
  runMicroPythonProgram,
  type ReplayInputEvent,
  type SimulationRunResult,
} from './micropythonSim';

export type GameId =
  | 'blink-in-time'
  | 'traffic-light'
  | 'vault-door'
  | 'ghost-race'
  | 'escape-room'
  | 'signal-city';

export interface GameLevel {
  id: GameId;
  order: number;
  title: string;
  difficulty: 'Starter' | 'Easy' | 'Medium' | 'Challenge' | 'Multi-board';
  summary: string;
  goal: string;
  hints: string[];
  needs: string;
  parts: Array<{id: string; kind: 'led' | 'button' | 'buzzer'; label: string; pin: number; color?: string}>;
  starterCode: string;
  solutionCode: string;
  inputs?: ReplayInputEvent[];
  targetCycles?: number;
  targetSequence?: number[];
  toleranceMs?: number;
  ghostCycles?: number;
  expectedMessage?: string;
}

export interface GameGradeResult {
  passed: boolean;
  scoreCycles: number;
  scoreMs: number;
  feedback: string;
  checks: Array<{label: string; passed: boolean; detail: string}>;
}

export const GAME_LEVELS: GameLevel[] = [
  {
    id: 'blink-in-time',
    order: 1,
    title: 'Blink in time',
    difficulty: 'Starter',
    summary: 'Match a 3-pulse rhythm on the status LED (GPIO8).',
    goal: 'Toggle GPIO8 ON three times, each held between 200ms and 400ms.',
    hints: [
      'Use led = Pin(8, Pin.OUT) and time.sleep_ms(300).',
      'Repeat on -> sleep_ms(300) -> off -> sleep_ms(200) three times.',
    ],
    needs: 'GPIO log',
    parts: [{id: 'led-main', kind: 'led', label: 'Status LED', pin: 8, color: '#28e5f5'}],
    toleranceMs: 120,
    starterCode: `from machine import Pin
import time

led = Pin(8, Pin.OUT)
# Blink 3 times: ON 300ms, OFF 200ms
led.on()
time.sleep_ms(300)
led.off()
time.sleep_ms(200)
`,
    solutionCode: `from machine import Pin
import time

led = Pin(8, Pin.OUT)
for i in range(3):
    led.on()
    time.sleep_ms(300)
    led.off()
    time.sleep_ms(200)
`,
  },
  {
    id: 'traffic-light',
    order: 2,
    title: 'Traffic light',
    difficulty: 'Easy',
    summary: 'Sequence green, yellow, and red LEDs and react to the crosswalk button.',
    goal: 'Turn on Green (GPIO8) -> Yellow (GPIO3) -> Red (GPIO2) in order while reading button (GPIO9).',
    hints: [
      'Turn off the previous LED before turning on the next one.',
      'Check if btn.value() == 0 and print "WALK" when pressed.',
    ],
    needs: 'Parts',
    parts: [
      {id: 'led-red', kind: 'led', label: 'Red', pin: 2, color: '#ff4d4f'},
      {id: 'led-yellow', kind: 'led', label: 'Yellow', pin: 3, color: '#facc15'},
      {id: 'led-green', kind: 'led', label: 'Green', pin: 8, color: '#4ade80'},
      {id: 'btn-walk', kind: 'button', label: 'Walk Button', pin: 9},
    ],
    inputs: [{cycle: 250 * ESP32C3_CYCLES_PER_MS, kind: 'button', pin: 9, value: 0}],
    starterCode: `from machine import Pin
import time

red = Pin(2, Pin.OUT)
yellow = Pin(3, Pin.OUT)
green = Pin(8, Pin.OUT)
btn = Pin(9, Pin.IN, Pin.PULL_UP)

green.on()
time.sleep_ms(400)
if btn.value() == 0:
    print("WALK")
green.off()
`,
    solutionCode: `from machine import Pin
import time

red = Pin(2, Pin.OUT)
yellow = Pin(3, Pin.OUT)
green = Pin(8, Pin.OUT)
btn = Pin(9, Pin.IN, Pin.PULL_UP)

green.on()
time.sleep_ms(400)
if btn.value() == 0:
    print("WALK")
green.off()

yellow.on()
time.sleep_ms(250)
yellow.off()

red.on()
time.sleep_ms(450)
red.off()
`,
  },
  {
    id: 'vault-door',
    order: 3,
    title: 'Vault door',
    difficulty: 'Medium',
    summary: 'Send the exact lock-code pulse widths on GPIO8 to release the latch.',
    goal: 'Send 4 HIGH pulses matching [100ms, 200ms, 100ms, 300ms] (+/- 60ms).',
    hints: [
      'A list loop makes this clean: for ms in [100, 200, 100, 300]:',
      'Separate each pulse with a short OFF gap (100ms).',
    ],
    needs: 'Level file',
    parts: [
      {id: 'led-latch', kind: 'led', label: 'Latch Signal', pin: 8, color: '#28e5f5'},
      {id: 'buz-lock', kind: 'buzzer', label: 'Lock Beep', pin: 4},
    ],
    targetSequence: [100, 200, 100, 300],
    toleranceMs: 60,
    starterCode: `from machine import Pin
import time

latch = Pin(8, Pin.OUT)
for ms in [100, 100]:
    latch.on()
    time.sleep_ms(ms)
    latch.off()
    time.sleep_ms(100)
`,
    solutionCode: `from machine import Pin, PWM
import time

latch = Pin(8, Pin.OUT)
buz = PWM(Pin(4), freq=1200, duty=0)

for ms in [100, 200, 100, 300]:
    latch.on()
    buz.duty(400)
    time.sleep_ms(ms)
    latch.off()
    buz.duty(0)
    time.sleep_ms(100)
print("UNLOCKED")
`,
  },
  {
    id: 'ghost-race',
    order: 4,
    title: 'Ghost race',
    difficulty: 'Medium',
    summary: 'Blink GPIO8 five times and finish in fewer emulated cycles than the ghost replay.',
    goal: 'Produce 5 rising edges on GPIO8 and print "DONE" in under 900ms emulated time.',
    hints: [
      'The ghost took 1,200ms emulated time using 120ms pauses.',
      'Try shorter sleep_ms(60) pulses to beat the ghost.',
    ],
    needs: 'Replays',
    parts: [{id: 'led-race', kind: 'led', label: 'Race LED', pin: 8, color: '#4ade80'}],
    ghostCycles: 1200 * ESP32C3_CYCLES_PER_MS,
    starterCode: `from machine import Pin
import time

led = Pin(8, Pin.OUT)
for i in range(5):
    led.on()
    time.sleep_ms(120)
    led.off()
    time.sleep_ms(120)
print("DONE")
`,
    solutionCode: `from machine import Pin
import time

led = Pin(8, Pin.OUT)
for i in range(5):
    led.on()
    time.sleep_ms(60)
    led.off()
    time.sleep_ms(60)
print("DONE")
`,
  },
  {
    id: 'escape-room',
    order: 5,
    title: 'Escape room',
    difficulty: 'Challenge',
    summary: 'Chain two stages together: arm with button, chirp the buzzer, and signal escape.',
    goal: '1) Detect button press on GPIO9, 2) Chime buzzer on GPIO4 (>500Hz), 3) Blink GPIO8 twice, 4) Print "ESCAPED".',
    hints: [
      'Button is active-low (0 when pressed at 100ms).',
      'Use buzzer = PWM(Pin(4), freq=880, duty=512).',
    ],
    needs: 'User-made levels',
    parts: [
      {id: 'btn-key', kind: 'button', label: 'Key Button', pin: 9},
      {id: 'buz-chime', kind: 'buzzer', label: 'Chime', pin: 4},
      {id: 'led-door', kind: 'led', label: 'Door LED', pin: 8, color: '#28e5f5'},
    ],
    inputs: [{cycle: 100 * ESP32C3_CYCLES_PER_MS, kind: 'button', pin: 9, value: 0}],
    starterCode: `from machine import Pin, PWM
import time

btn = Pin(9, Pin.IN, Pin.PULL_UP)
led = Pin(8, Pin.OUT)
buz = PWM(Pin(4), freq=880, duty=0)

time.sleep_ms(150)
if btn.value() == 0:
    print("KEY OK")
`,
    solutionCode: `from machine import Pin, PWM
import time

btn = Pin(9, Pin.IN, Pin.PULL_UP)
led = Pin(8, Pin.OUT)
buz = PWM(Pin(4), freq=880, duty=0)

time.sleep_ms(150)
if btn.value() == 0:
    buz.freq(880)
    buz.duty(512)
    time.sleep_ms(150)
    buz.duty(0)
    for i in range(2):
        led.on()
        time.sleep_ms(120)
        led.off()
        time.sleep_ms(120)
    print("ESCAPED")
`,
  },
  {
    id: 'signal-city',
    order: 6,
    title: 'Signal City',
    difficulty: 'Multi-board',
    summary: 'Two emulated ESP32-C3 boards in one tab pass a real message over the virtual radio bus.',
    goal: 'Board A sends "PING:C3" via radio.send(); Board B receives it and turns on GPIO8.',
    hints: [
      'Board A calls radio.send("PING:C3").',
      'Board B polls radio.recv() and sets led.on() when it gets a packet.',
    ],
    needs: 'Networking',
    parts: [{id: 'led-rx', kind: 'led', label: 'Packet LED', pin: 8, color: '#28e5f5'}],
    expectedMessage: 'PING:C3',
    starterCode: `# Board A (Sender)
import radio
import time

radio.send("PING:C3")
print("TX: PING:C3")
time.sleep_ms(100)
`,
    solutionCode: `# Board B (Receiver)
from machine import Pin
import radio
import time

led = Pin(8, Pin.OUT)
msg = None
for i in range(6):
    msg = radio.recv()
    if msg:
        break
    time.sleep_ms(80)

if msg == "PING:C3":
    led.on()
    print("RX OK:", msg)
`,
  },
];

function extractHighPulsesMs(run: SimulationRunResult, pin: number): number[] {
  const pulses: number[] = [];
  let riseCycle: number | null = null;
  for (const ev of run.gpioLog) {
    if (ev.pin !== pin) continue;
    if (ev.value === 1 && riseCycle === null) {
      riseCycle = ev.cycle;
    } else if (ev.value === 0 && riseCycle !== null) {
      pulses.push(Math.round((ev.cycle - riseCycle) / ESP32C3_CYCLES_PER_MS));
      riseCycle = null;
    }
  }
  return pulses;
}

/**
 * Pure deterministic game grader. Safe to run in both browser and server
 * (server re-runs replay inputs before recording leaderboard scores).
 */
export function gradeGameLevel(
  level: GameLevel,
  run: SimulationRunResult,
  peerRun?: SimulationRunResult,
): GameGradeResult {
  const checks: Array<{label: string; passed: boolean; detail: string}> = [];

  switch (level.id) {
    case 'blink-in-time': {
      const pulses = extractHighPulsesMs(run, 8);
      const countOk = pulses.length >= 3;
      const timingOk =
        countOk && pulses.slice(0, 3).every((ms) => ms >= 180 && ms <= 420);
      checks.push({
        label: '3 LED pulses on GPIO8',
        passed: countOk,
        detail: `Detected ${pulses.length} pulse(s)`,
      });
      checks.push({
        label: 'Pulse width 200ms–400ms',
        passed: timingOk,
        detail: pulses.length > 0 ? `Widths: ${pulses.join('ms, ')}ms` : 'No pulses recorded',
      });
      return {
        passed: countOk && timingOk,
        scoreCycles: run.totalCycles,
        scoreMs: run.totalMs,
        feedback: countOk && timingOk ? 'Rhythm matched cleanly.' : 'Keep adjusting pulse count or timing.',
        checks,
      };
    }

    case 'traffic-light': {
      const firstOn: Record<number, number> = {};
      for (const ev of run.gpioLog) {
        if (ev.value === 1 && firstOn[ev.pin] === undefined) {
          firstOn[ev.pin] = ev.cycle;
        }
      }
      const hasAll = firstOn[8] !== undefined && firstOn[3] !== undefined && firstOn[2] !== undefined;
      const orderOk = hasAll && firstOn[8] < firstOn[3] && firstOn[3] < firstOn[2];
      const walkOk = run.serialText.includes('WALK');
      checks.push({label: 'Green -> Yellow -> Red order', passed: orderOk, detail: hasAll ? 'All 3 lights activated' : 'Missing one or more LEDs'});
      checks.push({label: 'Button triggers WALK print', passed: walkOk, detail: walkOk ? 'Serial printed WALK' : 'Check btn.value() == 0'});
      return {
        passed: orderOk && walkOk,
        scoreCycles: run.totalCycles,
        scoreMs: run.totalMs,
        feedback: orderOk && walkOk ? 'Intersection sequence passed.' : 'Check LED order and button read.',
        checks,
      };
    }

    case 'vault-door': {
      const target = level.targetSequence ?? [100, 200, 100, 300];
      const tol = level.toleranceMs ?? 60;
      const pulses = extractHighPulsesMs(run, 8);
      const countOk = pulses.length === target.length;
      const matchOk =
        countOk && pulses.every((ms, i) => Math.abs(ms - target[i]) <= tol);
      checks.push({
        label: `Exact ${target.length}-pulse code`,
        passed: countOk,
        detail: `Got ${pulses.length} pulse(s) (${pulses.join(', ')}ms)`,
      });
      checks.push({
        label: `Pulse widths within +/-${tol}ms`,
        passed: matchOk,
        detail: `Target: ${target.join(', ')}ms`,
      });
      return {
        passed: matchOk,
        scoreCycles: run.totalCycles,
        scoreMs: run.totalMs,
        feedback: matchOk ? 'Vault latch opened.' : 'Pulse sequence did not match the lock file.',
        checks,
      };
    }

    case 'ghost-race': {
      const pulses = extractHighPulsesMs(run, 8);
      const targetGhost = level.ghostCycles ?? 1200 * ESP32C3_CYCLES_PER_MS;
      const pulsesOk = pulses.length >= 5;
      const doneOk = run.serialText.includes('DONE');
      const beatGhost = run.totalCycles < targetGhost;
      checks.push({label: '5 blinks on GPIO8', passed: pulsesOk, detail: `Got ${pulses.length}/5`});
      checks.push({label: 'Prints DONE', passed: doneOk, detail: doneOk ? 'Found DONE' : 'Missing DONE output'});
      checks.push({
        label: 'Faster than ghost replay',
        passed: beatGhost,
        detail: `${run.totalMs}ms vs ghost ${Math.round(targetGhost / ESP32C3_CYCLES_PER_MS)}ms`,
      });
      return {
        passed: pulsesOk && doneOk && beatGhost,
        scoreCycles: run.totalCycles,
        scoreMs: run.totalMs,
        feedback: pulsesOk && doneOk && beatGhost ? 'Ghost beaten!' : 'Try shorter blink sleeps to beat the ghost.',
        checks,
      };
    }

    case 'escape-room': {
      const chimeOk = run.buzzerLog.some((b) => b.freq > 500 && b.duty > 0);
      const blinkOk = extractHighPulsesMs(run, 8).length >= 2;
      const escapedOk = run.serialText.includes('ESCAPED');
      checks.push({label: 'Chime buzzer > 500Hz', passed: chimeOk, detail: chimeOk ? 'Tone detected' : 'No buzzer tone logged'});
      checks.push({label: 'Blink GPIO8 twice', passed: blinkOk, detail: `${extractHighPulsesMs(run, 8).length} pulse(s)`});
      checks.push({label: 'Print ESCAPED', passed: escapedOk, detail: escapedOk ? 'Escaped' : 'Check btn.value() == 0 branch'});
      return {
        passed: chimeOk && blinkOk && escapedOk,
        scoreCycles: run.totalCycles,
        scoreMs: run.totalMs,
        feedback: chimeOk && blinkOk && escapedOk ? 'Room cleared.' : 'Complete every stage in the puzzle chain.',
        checks,
      };
    }

    case 'signal-city': {
      const expected = level.expectedMessage ?? 'PING:C3';
      const txOk = run.radioLog.some((m) => m.direction === 'tx' && m.payload === expected);
      const rxOk = Boolean(peerRun?.radioLog.some((m) => m.direction === 'rx' && m.payload === expected));
      const ledOk = Boolean(peerRun?.gpioLog.some((g) => g.pin === 8 && g.value === 1));
      checks.push({label: `Board A sent "${expected}"`, passed: txOk, detail: txOk ? 'Transmitted' : 'Missing radio.send()'});
      checks.push({label: 'Board B received packet', passed: rxOk, detail: rxOk ? 'Delivered' : 'Check radio.recv()'});
      checks.push({label: 'Board B lit GPIO8 LED', passed: ledOk, detail: ledOk ? 'LED HIGH' : 'Call led.on() after receive'});
      return {
        passed: txOk && rxOk && ledOk,
        scoreCycles: (peerRun?.totalCycles ?? run.totalCycles),
        scoreMs: (peerRun?.totalMs ?? run.totalMs),
        feedback: txOk && rxOk && ledOk ? 'Two boards linked across the virtual bus.' : 'Ensure both boards send and acknowledge the packet.',
        checks,
      };
    }
  }
}

/**
 * Helper used by both browser preview and server verification route to run + grade a level.
 */
export function runAndGradeGame(level: GameLevel, code: string, extraInputs: ReplayInputEvent[] = []) {
  const inputs = [...(level.inputs ?? []), ...extraInputs];
  const run = runMicroPythonProgram(code, {inputs, maxMs: 6000});
  return {run, grade: gradeGameLevel(level, run)};
}

/**
 * Runs Signal City: two emulated ESP32-C3 boards in the same tab passing a real radio packet.
 */
export function runSignalCityPair(codeA: string, codeB: string) {
  const boardA = runMicroPythonProgram(codeA, {maxMs: 4000});
  const incomingRadio = boardA.radioLog
    .filter((m) => m.direction === 'tx')
    .map((m) => ({
      cycle: m.cycle + 20 * ESP32C3_CYCLES_PER_MS,
      channel: m.channel,
      payload: m.payload,
    }));
  const boardB = runMicroPythonProgram(codeB, {maxMs: 4000, incomingRadio});
  const level = GAME_LEVELS.find((l) => l.id === 'signal-city')!;
  const grade = gradeGameLevel(level, boardA, boardB);
  return {boardA, boardB, grade};
}
