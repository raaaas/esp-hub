// SPDX-License-Identifier: Apache-2.0
// Deterministic cycle-accurate MicroPython-subset runtime for ESPHub Studio.
// Runs directly inside the browser (and on the server to verify replay submissions).
// Supports machine.Pin, machine.PWM, time.sleep / sleep_ms / ticks_ms, radio.send / recv,
// variables, loops, conditionals, functions, lists, and raw REPL protocol framing.

import {CTRL_A, CTRL_B, CTRL_C, CTRL_D, RAW_REPL_BANNER} from './rawRepl';

export const ESP32C3_CYCLES_PER_MS = 160_000; // 160 MHz RISC-V core
export const EMULATOR_VERSION = 'esphub-sim-1.0.0';

export interface GpioEvent {
  cycle: number;
  pin: number;
  value: 0 | 1;
}

export interface BuzzerEvent {
  cycle: number;
  pin: number;
  freq: number;
  duty: number;
}

export interface SerialEvent {
  cycle: number;
  text: string;
}

export interface RadioMessageEvent {
  cycle: number;
  channel: number;
  payload: string;
  direction: 'tx' | 'rx';
}

export type ReplayInputKind = 'button' | 'gpio' | 'radio';

export interface ReplayInputEvent {
  cycle: number;
  kind: ReplayInputKind;
  pin?: number;
  value: number | string;
}

export interface SimulationRunResult {
  ok: boolean;
  error?: string;
  totalCycles: number;
  totalMs: number;
  finalPins: Record<number, 0 | 1>;
  finalPwm: Record<number, {freq: number; duty: number}>;
  gpioLog: GpioEvent[];
  buzzerLog: BuzzerEvent[];
  serialLog: SerialEvent[];
  serialText: string;
  radioLog: RadioMessageEvent[];
  replResponse: string;
}

export interface SimulationOptions {
  maxMs?: number;
  maxSteps?: number;
  cyclesPerMs?: number;
  inputs?: ReplayInputEvent[];
  initialPinInputs?: Record<number, 0 | 1>;
  incomingRadio?: Array<{cycle: number; channel?: number; payload: string}>;
  pullUpDefault?: boolean;
}

interface PinObject {
  __kind: 'pin';
  pin: number;
  mode: 'IN' | 'OUT';
  pull: 'PULL_UP' | 'PULL_DOWN' | 'NONE';
}

interface PwmObject {
  __kind: 'pwm';
  pin: number;
  freq: number;
  duty: number;
}

interface ParsedLine {
  lineNo: number;
  indent: number;
  text: string;
}

type AstNode =
  | {type: 'assign'; target: string; expr: string; lineNo: number}
  | {type: 'aug_assign'; target: string; op: '+' | '-' | '*' | '//'; expr: string; lineNo: number}
  | {type: 'expr'; expr: string; lineNo: number}
  | {type: 'import'; text: string; lineNo: number}
  | {type: 'pass'; lineNo: number}
  | {type: 'break'; lineNo: number}
  | {type: 'continue'; lineNo: number}
  | {type: 'return'; expr: string; lineNo: number}
  | {type: 'if'; branches: Array<{cond: string | null; body: AstNode[]}>; lineNo: number}
  | {type: 'while'; cond: string; body: AstNode[]; lineNo: number}
  | {type: 'for'; varName: string; iterExpr: string; body: AstNode[]; lineNo: number}
  | {type: 'def'; name: string; params: string[]; body: AstNode[]; lineNo: number};

class BreakSignal {}
class ContinueSignal {}
class ReturnSignal {
  constructor(public value: unknown) {}
}

function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && (inSingle || inDouble)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble) return line.slice(0, i);
  }
  return line;
}

function preprocessLines(source: string): ParsedLine[] {
  const rawLines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: ParsedLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const expanded = rawLines[i].replace(/\t/g, '    ');
    const stripped = stripInlineComment(expanded);
    if (!stripped.trim()) continue;
    const indent = stripped.length - stripped.trimStart().length;
    out.push({lineNo: i + 1, indent, text: stripped.trim()});
  }
  return out;
}

function parseBlock(lines: ParsedLine[], startIdx: number, baseIndent: number): [AstNode[], number] {
  const nodes: AstNode[] = [];
  let idx = startIdx;

  while (idx < lines.length) {
    const line = lines[idx];
    if (line.indent < baseIndent) break;
    if (line.indent > baseIndent) {
      throw new Error(`IndentationError on line ${line.lineNo}: unexpected indent`);
    }

    const txt = line.text;

    if (txt === 'pass') {
      nodes.push({type: 'pass', lineNo: line.lineNo});
      idx += 1;
    } else if (txt === 'break') {
      nodes.push({type: 'break', lineNo: line.lineNo});
      idx += 1;
    } else if (txt === 'continue') {
      nodes.push({type: 'continue', lineNo: line.lineNo});
      idx += 1;
    } else if (txt === 'return' || txt.startsWith('return ')) {
      nodes.push({type: 'return', expr: txt.slice(6).trim(), lineNo: line.lineNo});
      idx += 1;
    } else if (txt.startsWith('import ') || txt.startsWith('from ')) {
      nodes.push({type: 'import', text: txt, lineNo: line.lineNo});
      idx += 1;
    } else if (txt.startsWith('def ') && txt.endsWith(':')) {
      const m = txt.match(/^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:$/);
      if (!m) throw new Error(`SyntaxError on line ${line.lineNo}: invalid function definition`);
      const params = m[2]
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const next = lines[idx + 1];
      if (!next || next.indent <= baseIndent) {
        throw new Error(`IndentationError on line ${line.lineNo}: expected indented block`);
      }
      const [body, nextIdx] = parseBlock(lines, idx + 1, next.indent);
      nodes.push({type: 'def', name: m[1], params, body, lineNo: line.lineNo});
      idx = nextIdx;
    } else if (txt.startsWith('while ') && txt.endsWith(':')) {
      const cond = txt.slice(6, -1).trim();
      const next = lines[idx + 1];
      if (!next || next.indent <= baseIndent) {
        throw new Error(`IndentationError on line ${line.lineNo}: expected indented block`);
      }
      const [body, nextIdx] = parseBlock(lines, idx + 1, next.indent);
      nodes.push({type: 'while', cond, body, lineNo: line.lineNo});
      idx = nextIdx;
    } else if (txt.startsWith('for ') && txt.endsWith(':')) {
      const m = txt.match(/^for\s+([A-Za-z_]\w*)\s+in\s+(.+):$/);
      if (!m) throw new Error(`SyntaxError on line ${line.lineNo}: invalid for loop`);
      const next = lines[idx + 1];
      if (!next || next.indent <= baseIndent) {
        throw new Error(`IndentationError on line ${line.lineNo}: expected indented block`);
      }
      const [body, nextIdx] = parseBlock(lines, idx + 1, next.indent);
      nodes.push({type: 'for', varName: m[1], iterExpr: m[2].trim(), body, lineNo: line.lineNo});
      idx = nextIdx;
    } else if (txt.startsWith('if ') && txt.endsWith(':')) {
      const branches: Array<{cond: string | null; body: AstNode[]}> = [];
      let curCond: string | null = txt.slice(3, -1).trim();
      let curIdx = idx;
      while (true) {
        const next = lines[curIdx + 1];
        if (!next || next.indent <= baseIndent) {
          throw new Error(`IndentationError on line ${lines[curIdx].lineNo}: expected indented block`);
        }
        const [body, nextIdx] = parseBlock(lines, curIdx + 1, next.indent);
        branches.push({cond: curCond, body});
        curIdx = nextIdx;
        const follow = lines[curIdx];
        if (follow && follow.indent === baseIndent && follow.text.startsWith('elif ') && follow.text.endsWith(':')) {
          curCond = follow.text.slice(5, -1).trim();
          continue;
        }
        if (follow && follow.indent === baseIndent && follow.text === 'else:') {
          const elseNext = lines[curIdx + 1];
          if (!elseNext || elseNext.indent <= baseIndent) {
            throw new Error(`IndentationError on line ${follow.lineNo}: expected indented block`);
          }
          const [elseBody, afterElse] = parseBlock(lines, curIdx + 1, elseNext.indent);
          branches.push({cond: null, body: elseBody});
          curIdx = afterElse;
        }
        break;
      }
      nodes.push({type: 'if', branches, lineNo: line.lineNo});
      idx = curIdx;
    } else {
      const augMatch = txt.match(/^([A-Za-z_]\w*)\s*(\+|-|\*|\/\/)=\s*(.+)$/);
      if (augMatch) {
        nodes.push({
          type: 'aug_assign',
          target: augMatch[1],
          op: augMatch[2] as '+' | '-' | '*' | '//',
          expr: augMatch[3].trim(),
          lineNo: line.lineNo,
        });
        idx += 1;
        continue;
      }
      const assignMatch = txt.match(/^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/);
      if (assignMatch) {
        nodes.push({
          type: 'assign',
          target: assignMatch[1],
          expr: assignMatch[2].trim(),
          lineNo: line.lineNo,
        });
        idx += 1;
        continue;
      }
      nodes.push({type: 'expr', expr: txt, lineNo: line.lineNo});
      idx += 1;
    }
  }

  return [nodes, idx];
}

function splitTopLevel(input: string, sep = ','): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\' && (inSingle || inDouble)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(' || ch === '[' || ch === '{') depth += 1;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === sep && depth === 0) {
        parts.push(input.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function findTopLevelOperator(input: string, ops: string[]): {index: number; op: string} | null {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = input.length - 1; i >= 0; i--) {
    const ch = input[i];
    if (ch === "'" && !inDouble && input[i - 1] !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && input[i - 1] !== '\\') inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === ')' || ch === ']' || ch === '}') depth += 1;
      else if (ch === '(' || ch === '[' || ch === '{') depth = Math.max(0, depth - 1);
      else if (depth === 0) {
        for (const op of ops) {
          const start = i - op.length + 1;
          if (start < 0) continue;
          if (input.slice(start, i + 1) === op) {
            if (/^[a-z]+$/.test(op)) {
              const before = start === 0 ? ' ' : input[start - 1];
              const after = i + 1 >= input.length ? ' ' : input[i + 1];
              if (!/\s|\(/.test(before) || !/\s|\(/.test(after)) continue;
            }
            if ((op === '+' || op === '-') && start === 0) continue;
            if ((op === '+' || op === '-') && /[+\-*/%(,=<>!]/.test(input.slice(0, start).trimEnd().slice(-1))) continue;
            if ((op === '>' || op === '<') && (input[start - 1] === '=' || input[i + 1] === '=')) continue;
            if (op === '*' && (input[start - 1] === '*' || input[i + 1] === '*')) continue;
            if (op === '/' && (input[start - 1] === '/' || input[i + 1] === '/')) continue;
            return {index: start, op};
          }
        }
      }
    }
  }
  return null;
}

function unquotePythonString(raw: string): string {
  const quote = raw[0];
  const inner = raw.slice(1, -1);
  if (quote !== "'" && quote !== '"') return inner;
  return inner
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function isTruthy(val: unknown): boolean {
  if (val === null || val === undefined || val === false || val === 0 || val === '') return false;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function formatPythonValue(val: unknown): string {
  if (val === null || val === undefined) return 'None';
  if (val === true) return 'True';
  if (val === false) return 'False';
  if (Array.isArray(val)) return `[${val.map(formatPythonValue).join(', ')}]`;
  return String(val);
}

/**
 * Executes a MicroPython-subset program deterministically with cycle tracking.
 */
export function runMicroPythonProgram(
  code: string,
  options: SimulationOptions = {},
): SimulationRunResult {
  const cyclesPerMs = options.cyclesPerMs ?? ESP32C3_CYCLES_PER_MS;
  const maxMs = Math.max(100, options.maxMs ?? 12_000);
  const maxCycles = maxMs * cyclesPerMs;
  const maxSteps = Math.max(100, options.maxSteps ?? 10_000);
  const pullUpDefault = options.pullUpDefault ?? true;

  let cycle = 0;
  let steps = 0;
  let stopped = false;

  const pinModes: Record<number, 'IN' | 'OUT'> = {};
  const pinPulls: Record<number, 'PULL_UP' | 'PULL_DOWN' | 'NONE'> = {};
  const pinOutputs: Record<number, 0 | 1> = {};
  const pinInputs: Record<number, 0 | 1> = {...(options.initialPinInputs ?? {})};
  const pwmState: Record<number, {freq: number; duty: number}> = {};

  const gpioLog: GpioEvent[] = [];
  const buzzerLog: BuzzerEvent[] = [];
  const serialLog: SerialEvent[] = [];
  const radioLog: RadioMessageEvent[] = [];
  const rxQueue: Array<{cycle: number; channel: number; payload: string}> = (
    options.incomingRadio ?? []
  )
    .map((m) => ({cycle: m.cycle, channel: m.channel ?? 1, payload: String(m.payload)}))
    .sort((a, b) => a.cycle - b.cycle);

  const sortedInputs = [...(options.inputs ?? [])].sort((a, b) => a.cycle - b.cycle);
  let inputCursor = 0;
  let rxCursor = 0;
  const deliveredRadio: string[] = [];

  const applyPendingInputs = (upToCycle: number) => {
    while (inputCursor < sortedInputs.length && sortedInputs[inputCursor].cycle <= upToCycle) {
      const ev = sortedInputs[inputCursor++];
      if ((ev.kind === 'button' || ev.kind === 'gpio') && typeof ev.pin === 'number') {
        pinInputs[ev.pin] = Number(ev.value) ? 1 : 0;
      } else if (ev.kind === 'radio') {
        deliveredRadio.push(String(ev.value));
        radioLog.push({
          cycle: ev.cycle,
          channel: 1,
          payload: String(ev.value),
          direction: 'rx',
        });
      }
    }
    while (rxCursor < rxQueue.length && rxQueue[rxCursor].cycle <= upToCycle) {
      const msg = rxQueue[rxCursor++];
      deliveredRadio.push(msg.payload);
      radioLog.push({
        cycle: msg.cycle,
        channel: msg.channel,
        payload: msg.payload,
        direction: 'rx',
      });
    }
  };

  const advanceCycles = (delta: number) => {
    const target = Math.min(maxCycles, cycle + Math.max(0, Math.round(delta)));
    // Step through any input events occurring inside this sleep window so timing stays exact
    while (
      inputCursor < sortedInputs.length &&
      sortedInputs[inputCursor].cycle <= target
    ) {
      cycle = sortedInputs[inputCursor].cycle;
      applyPendingInputs(cycle);
    }
    cycle = target;
    applyPendingInputs(cycle);
    if (cycle >= maxCycles) {
      stopped = true;
    }
  };

  const setPinOutput = (pin: number, value: 0 | 1) => {
    const prev = pinOutputs[pin];
    pinOutputs[pin] = value;
    if (prev !== value) {
      gpioLog.push({cycle, pin, value});
    }
  };

  const readPinValue = (pin: number): 0 | 1 => {
    applyPendingInputs(cycle);
    if (pinModes[pin] === 'OUT') {
      return pinOutputs[pin] ?? 0;
    }
    if (pinInputs[pin] !== undefined) return pinInputs[pin];
    const pull = pinPulls[pin] ?? (pullUpDefault ? 'PULL_UP' : 'NONE');
    return pull === 'PULL_UP' ? 1 : 0;
  };

  const emitSerial = (text: string) => {
    serialLog.push({cycle, text});
  };

  const functions = new Map<string, {params: string[]; body: AstNode[]}>();
  const globals: Record<string, unknown> = {
    True: true,
    False: false,
    None: null,
  };

  const makePinCtor = (pinArg: unknown, modeArg?: unknown, pullArg?: unknown): PinObject => {
    const pin = Number(pinArg);
    const mode = modeArg === 'IN' ? 'IN' : 'OUT';
    const pull: 'PULL_UP' | 'PULL_DOWN' | 'NONE' =
      pullArg === 'PULL_UP' ? 'PULL_UP' : pullArg === 'PULL_DOWN' ? 'PULL_DOWN' : 'NONE';
    pinModes[pin] = mode;
    pinPulls[pin] = pull;
    if (mode === 'OUT' && pinOutputs[pin] === undefined) {
      pinOutputs[pin] = 0;
    }
    return {__kind: 'pin', pin, mode, pull};
  };

  const makePwmCtor = (pinArg: unknown, opts?: Record<string, unknown>): PwmObject => {
    const pin =
      typeof pinArg === 'object' && pinArg && (pinArg as PinObject).__kind === 'pin'
        ? (pinArg as PinObject).pin
        : Number(pinArg);
    const freq = Number(opts?.freq ?? 1000);
    const duty = Number(opts?.duty ?? opts?.duty_u16 ?? 0);
    pwmState[pin] = {freq, duty};
    buzzerLog.push({cycle, pin, freq, duty});
    return {__kind: 'pwm', pin, freq, duty};
  };

  const makeSpiCtor = (id?: unknown, opts?: Record<string, unknown>) => ({
    __kind: 'spi',
    id: Number(id ?? 1),
    baudrate: Number(opts?.baudrate ?? 1_000_000),
    read: (n: unknown, writeVal?: unknown) => {
      const len = Math.max(1, Math.min(8, Number(n) || 4));
      const base = Number(writeVal ?? 0x3f) & 0xff;
      const bytes: string[] = [];
      for (let i = 0; i < len; i++) {
        bytes.push(((base + i * 29 + Math.floor(cycle / cyclesPerMs)) & 0xff).toString(16).toUpperCase().padStart(2, '0'));
      }
      return `0x${bytes.join('')}`;
    },
    write: () => null,
    write_readinto: () => null,
  });

  const makeI2cCtor = (id?: unknown, opts?: Record<string, unknown>) => ({
    __kind: 'i2c',
    id: Number(id ?? 0),
    freq: Number(opts?.freq ?? 400_000),
    scan: () => [0x76, 0x3c, 0x68],
    readfrom_mem: (addr: unknown, reg: unknown, n: unknown) => {
      const len = Math.max(1, Math.min(16, Number(n) || 4));
      const r = Number(reg) || 0;
      const a = Number(addr) || 0;
      return `[${Array.from({length: Math.min(4, len)}, (_, i) => `0x${((a + r + i * 17) & 0xff).toString(16).toUpperCase().padStart(2, '0')}`).join(', ')}]`;
    },
    writeto: () => null,
  });

  const machineMod = {
    Pin: Object.assign(makePinCtor, {
      OUT: 'OUT',
      IN: 'IN',
      PULL_UP: 'PULL_UP',
      PULL_DOWN: 'PULL_DOWN',
    }),
    PWM: makePwmCtor,
    SPI: makeSpiCtor,
    I2C: makeI2cCtor,
    freq: () => 160_000_000,
  };

  const timeMod = {
    sleep: (sec: number) => advanceCycles(Math.max(0, Number(sec) || 0) * 1000 * cyclesPerMs),
    sleep_ms: (ms: number) => advanceCycles(Math.max(0, Number(ms) || 0) * cyclesPerMs),
    sleep_us: (us: number) => advanceCycles(Math.max(0, Number(us) || 0) * (cyclesPerMs / 1000)),
    ticks_ms: () => Math.floor(cycle / cyclesPerMs),
    ticks_us: () => Math.floor((cycle * 1000) / cyclesPerMs),
    ticks_diff: (a: number, b: number) => Number(a) - Number(b),
  };

  const radioMod = {
    send: (payload: unknown, channel = 1) => {
      const text = String(payload);
      radioLog.push({cycle, channel: Number(channel) || 1, payload: text, direction: 'tx'});
      return true;
    },
    recv: () => {
      applyPendingInputs(cycle);
      return deliveredRadio.length > 0 ? deliveredRadio.shift()! : null;
    },
    available: () => {
      applyPendingInputs(cycle);
      return deliveredRadio.length;
    },
  };

  const getVar = (name: string, env: Record<string, unknown>): unknown => {
    if (name in env) return env[name];
    if (name in globals) return globals[name];
    if (name === 'machine') return machineMod;
    if (name === 'time' || name === 'utime') return timeMod;
    if (name === 'radio') return radioMod;
    if (name === 'Pin') return machineMod.Pin;
    if (name === 'PWM') return machineMod.PWM;
    if (name === 'SPI') return machineMod.SPI;
    if (name === 'I2C') return machineMod.I2C;
    throw new Error(`NameError: name '${name}' is not defined`);
  };

  const evalExpr = (raw: string, env: Record<string, unknown>): unknown => {
    let expr = raw.trim();
    if (!expr) return null;

    // Strip outer matching parentheses
    while (expr.startsWith('(') && expr.endsWith(')')) {
      let depth = 0;
      let wrapsAll = true;
      let inS = false;
      let inD = false;
      for (let i = 0; i < expr.length; i++) {
        const ch = expr[i];
        if (ch === "'" && !inD && expr[i - 1] !== '\\') inS = !inS;
        else if (ch === '"' && !inS && expr[i - 1] !== '\\') inD = !inD;
        else if (!inS && !inD) {
          if (ch === '(') depth += 1;
          else if (ch === ')') depth -= 1;
          if (depth === 0 && i < expr.length - 1) {
            wrapsAll = false;
            break;
          }
        }
      }
      if (wrapsAll) expr = expr.slice(1, -1).trim();
      else break;
    }

    // f-string basic support: f"..." or f'...'
    if ((expr.startsWith('f"') && expr.endsWith('"')) || (expr.startsWith("f'") && expr.endsWith("'"))) {
      const inner = expr.slice(2, -1);
      return inner.replace(/\{([^}]+)\}/g, (_, codePart: string) =>
        formatPythonValue(evalExpr(codePart, env)),
      );
    }

    // String literal
    if (
      (expr.startsWith('"') && expr.endsWith('"') && splitTopLevel(expr, '+').length === 1) ||
      (expr.startsWith("'") && expr.endsWith("'") && splitTopLevel(expr, '+').length === 1)
    ) {
      let closesAtEnd = true;
      const q = expr[0];
      for (let i = 1; i < expr.length - 1; i++) {
        if (expr[i] === '\\') {
          i += 1;
          continue;
        }
        if (expr[i] === q) {
          closesAtEnd = false;
          break;
        }
      }
      if (closesAtEnd) return unquotePythonString(expr);
    }

    // List literal
    if (expr.startsWith('[') && expr.endsWith(']')) {
      const inner = expr.slice(1, -1).trim();
      if (!inner) return [];
      return splitTopLevel(inner, ',').map((p) => evalExpr(p, env));
    }

    // Tuple literal (simple)
    if (expr.startsWith('(') && expr.endsWith(')')) {
      const items = splitTopLevel(expr.slice(1, -1), ',');
      if (items.length > 1) return items.map((p) => evalExpr(p, env));
    }

    // Numeric literal (decimal, float, hex 0x.., underscore separators like 1_000_000)
    if (/^-?(?:0x[0-9a-fA-F]+|\d[\d_]*(?:\.\d[\d_]*)?)$/.test(expr)) {
      return Number(expr.replace(/_/g, ''));
    }

    // Boolean operators
    const orOp = findTopLevelOperator(expr, ['or']);
    if (orOp) {
      const l = evalExpr(expr.slice(0, orOp.index), env);
      return isTruthy(l) ? l : evalExpr(expr.slice(orOp.index + orOp.op.length), env);
    }
    const andOp = findTopLevelOperator(expr, ['and']);
    if (andOp) {
      const l = evalExpr(expr.slice(0, andOp.index), env);
      return isTruthy(l) ? evalExpr(expr.slice(andOp.index + andOp.op.length), env) : l;
    }
    if (expr.startsWith('not ')) {
      return !isTruthy(evalExpr(expr.slice(4), env));
    }

    // Comparisons
    const cmpOp = findTopLevelOperator(expr, ['==', '!=', '<=', '>=', '<', '>']);
    if (cmpOp) {
      const l = evalExpr(expr.slice(0, cmpOp.index), env);
      const r = evalExpr(expr.slice(cmpOp.index + cmpOp.op.length), env);
      switch (cmpOp.op) {
        case '==':
          return l === r;
        case '!=':
          return l !== r;
        case '<=':
          return Number(l) <= Number(r);
        case '>=':
          return Number(l) >= Number(r);
        case '<':
          return Number(l) < Number(r);
        case '>':
          return Number(l) > Number(r);
      }
    }

    // Arithmetic
    const addOp = findTopLevelOperator(expr, ['+', '-']);
    if (addOp) {
      const l = evalExpr(expr.slice(0, addOp.index), env);
      const r = evalExpr(expr.slice(addOp.index + 1), env);
      if (addOp.op === '+') {
        if (typeof l === 'string' || typeof r === 'string') return String(l) + String(r);
        return Number(l) + Number(r);
      }
      return Number(l) - Number(r);
    }
    const mulOp = findTopLevelOperator(expr, ['//', '*', '/', '%']);
    if (mulOp) {
      const l = Number(evalExpr(expr.slice(0, mulOp.index), env));
      const r = Number(evalExpr(expr.slice(mulOp.index + mulOp.op.length), env));
      if (mulOp.op === '*') return l * r;
      if (mulOp.op === '/') return r === 0 ? 0 : l / r;
      if (mulOp.op === '//') return r === 0 ? 0 : Math.floor(l / r);
      return r === 0 ? 0 : l % r;
    }

    // Indexing e.g. arr[0]
    const idxMatch = expr.match(/^([A-Za-z_]\w*)\[(.+)\]$/);
    if (idxMatch) {
      const arr = getVar(idxMatch[1], env);
      const i = Number(evalExpr(idxMatch[2], env));
      if (Array.isArray(arr)) return arr[i < 0 ? arr.length + i : i];
      if (typeof arr === 'string') return arr[i < 0 ? arr.length + i : i];
      return null;
    }

    // Function or method call
    const callMatch = expr.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\(([\s\S]*)\)$/);
    if (callMatch) {
      const targetName = callMatch[1];
      const argsRaw = callMatch[2].trim();
      const posArgs: unknown[] = [];
      const kwArgs: Record<string, unknown> = {};
      if (argsRaw) {
        for (const arg of splitTopLevel(argsRaw, ',')) {
          const kw = arg.match(/^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/);
          if (kw) kwArgs[kw[1]] = evalExpr(kw[2], env);
          else posArgs.push(evalExpr(arg, env));
        }
      }

      if (targetName === 'print') {
        emitSerial(posArgs.map(formatPythonValue).join(' ') + '\n');
        return null;
      }
      if (targetName === 'range') {
        const start = posArgs.length >= 2 ? Number(posArgs[0]) : 0;
        const stop = posArgs.length >= 2 ? Number(posArgs[1]) : Number(posArgs[0] ?? 0);
        const step = posArgs.length >= 3 ? Number(posArgs[2]) : 1;
        const out: number[] = [];
        if (step > 0) for (let i = start; i < stop; i += step) out.push(i);
        else if (step < 0) for (let i = start; i > stop; i += step) out.push(i);
        return out;
      }
      if (targetName === 'len') {
        const v = posArgs[0];
        if (Array.isArray(v) || typeof v === 'string') return v.length;
        return 0;
      }
      if (targetName === 'int') return Math.trunc(Number(posArgs[0]) || 0);
      if (targetName === 'str') return formatPythonValue(posArgs[0]);
      if (targetName === 'abs') return Math.abs(Number(posArgs[0]) || 0);
      if (targetName === 'Pin' || targetName === 'machine.Pin') {
        return makePinCtor(posArgs[0], posArgs[1], posArgs[2]);
      }
      if (targetName === 'PWM' || targetName === 'machine.PWM') {
        return makePwmCtor(posArgs[0], kwArgs);
      }
      if (targetName === 'SPI' || targetName === 'machine.SPI') {
        return makeSpiCtor(posArgs[0], kwArgs);
      }
      if (targetName === 'I2C' || targetName === 'machine.I2C') {
        return makeI2cCtor(posArgs[0], kwArgs);
      }
      if (targetName === 'hex') {
        return `0x${(Math.trunc(Number(posArgs[0]) || 0) >>> 0).toString(16)}`;
      }

      // User-defined function
      if (functions.has(targetName)) {
        const fn = functions.get(targetName)!;
        const local: Record<string, unknown> = {...env};
        fn.params.forEach((p, idx) => {
          local[p] = idx < posArgs.length ? posArgs[idx] : kwArgs[p] ?? null;
        });
        try {
          execBlock(fn.body, local);
        } catch (sig) {
          if (sig instanceof ReturnSignal) return sig.value;
          throw sig;
        }
        return null;
      }

      // Method calls (obj.method(...))
      const dotParts = targetName.split('.');
      if (dotParts.length === 2) {
        const [objName, method] = dotParts;
        const obj = getVar(objName, env);
        if (obj && typeof obj === 'object' && (obj as PinObject).__kind === 'pin') {
          const p = obj as PinObject;
          if (method === 'on') {
            setPinOutput(p.pin, 1);
            return null;
          }
          if (method === 'off') {
            setPinOutput(p.pin, 0);
            return null;
          }
          if (method === 'value') {
            if (posArgs.length === 0) return readPinValue(p.pin);
            const nextVal: 0 | 1 = isTruthy(posArgs[0]) ? 1 : 0;
            setPinOutput(p.pin, nextVal);
            return null;
          }
          if (method === 'toggle') {
            setPinOutput(p.pin, (pinOutputs[p.pin] ?? 0) === 1 ? 0 : 1);
            return null;
          }
        }
        if (obj && typeof obj === 'object' && (obj as PwmObject).__kind === 'pwm') {
          const pwm = obj as PwmObject;
          if (method === 'freq') {
            if (posArgs.length === 0) return pwm.freq;
            pwm.freq = Math.max(0, Number(posArgs[0]) || 0);
            pwmState[pwm.pin] = {freq: pwm.freq, duty: pwm.duty};
            buzzerLog.push({cycle, pin: pwm.pin, freq: pwm.freq, duty: pwm.duty});
            return null;
          }
          if (method === 'duty' || method === 'duty_u16') {
            if (posArgs.length === 0) return pwm.duty;
            pwm.duty = Math.max(0, Number(posArgs[0]) || 0);
            pwmState[pwm.pin] = {freq: pwm.freq, duty: pwm.duty};
            buzzerLog.push({cycle, pin: pwm.pin, freq: pwm.freq, duty: pwm.duty});
            return null;
          }
          if (method === 'deinit') {
            pwm.duty = 0;
            pwmState[pwm.pin] = {freq: pwm.freq, duty: 0};
            buzzerLog.push({cycle, pin: pwm.pin, freq: pwm.freq, duty: 0});
            return null;
          }
        }
        if (obj && typeof obj === 'object' && typeof (obj as Record<string, unknown>)[method] === 'function') {
          return ((obj as Record<string, (...a: unknown[]) => unknown>)[method])(...posArgs);
        }
        if (typeof obj === 'string') {
          if (method === 'upper') return obj.toUpperCase();
          if (method === 'lower') return obj.toLowerCase();
          if (method === 'strip') return obj.trim();
        }
      }

      throw new Error(`NameError: callable '${targetName}' is not supported`);
    }

    // Attribute lookup e.g. Pin.OUT
    const attrParts = expr.split('.');
    if (attrParts.length === 2 && /^[A-Za-z_]\w*$/.test(attrParts[0]) && /^[A-Za-z_]\w*$/.test(attrParts[1])) {
      const obj = getVar(attrParts[0], env);
      if (obj && (typeof obj === 'object' || typeof obj === 'function')) {
        return (obj as Record<string, unknown>)[attrParts[1]];
      }
    }

    // Plain variable
    if (/^[A-Za-z_]\w*$/.test(expr)) return getVar(expr, env);

    throw new Error(`SyntaxError: unsupported expression "${expr}"`);
  };

  const execBlock = (nodes: AstNode[], env: Record<string, unknown>) => {
    for (const node of nodes) {
      if (stopped) return;
      steps += 1;
      if (steps > maxSteps) {
        stopped = true;
        return;
      }
      applyPendingInputs(cycle);

      switch (node.type) {
        case 'pass':
        case 'import':
          break;
        case 'break':
          throw new BreakSignal();
        case 'continue':
          throw new ContinueSignal();
        case 'return':
          throw new ReturnSignal(node.expr ? evalExpr(node.expr, env) : null);
        case 'def':
          functions.set(node.name, {params: node.params, body: node.body});
          break;
        case 'assign': {
          const val = evalExpr(node.expr, env);
          env[node.target] = val;
          break;
        }
        case 'aug_assign': {
          const cur = Number(getVar(node.target, env));
          const rhs = Number(evalExpr(node.expr, env));
          env[node.target] =
            node.op === '+'
              ? cur + rhs
              : node.op === '-'
                ? cur - rhs
                : node.op === '*'
                  ? cur * rhs
                  : rhs === 0
                    ? 0
                    : Math.floor(cur / rhs);
          break;
        }
        case 'expr':
          evalExpr(node.expr, env);
          break;
        case 'if': {
          for (const branch of node.branches) {
            if (branch.cond === null || isTruthy(evalExpr(branch.cond, env))) {
              execBlock(branch.body, env);
              break;
            }
          }
          break;
        }
        case 'while': {
          let guard = 0;
          while (!stopped && isTruthy(evalExpr(node.cond, env))) {
            guard += 1;
            if (guard > maxSteps) {
              stopped = true;
              break;
            }
            const beforeCycle = cycle;
            try {
              execBlock(node.body, env);
            } catch (sig) {
              if (sig instanceof BreakSignal) break;
              if (sig instanceof ContinueSignal) continue;
              throw sig;
            }
            // Prevent zero-delay busy loop from stalling forever
            if (cycle === beforeCycle) {
              advanceCycles(10 * cyclesPerMs);
            }
          }
          break;
        }
        case 'for': {
          const iterable = evalExpr(node.iterExpr, env);
          if (!Array.isArray(iterable)) {
            throw new Error(`TypeError on line ${node.lineNo}: object is not iterable`);
          }
          for (const item of iterable) {
            if (stopped) break;
            env[node.varName] = item;
            try {
              execBlock(node.body, env);
            } catch (sig) {
              if (sig instanceof BreakSignal) break;
              if (sig instanceof ContinueSignal) continue;
              throw sig;
            }
          }
          break;
        }
      }
    }
  };

  let error: string | undefined;
  try {
    const lines = preprocessLines(code);
    const [ast] = parseBlock(lines, 0, lines[0]?.indent ?? 0);
    execBlock(ast, globals);
    // Keep advancing briefly if there were radio inputs after main exited? No, exact program end.
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const serialText = serialLog.map((s) => s.text).join('');
  const replResponse =
    RAW_REPL_BANNER +
    `OK${serialText}${CTRL_D}${error ? error + '\n' : ''}${CTRL_D}>`;

  return {
    ok: !error,
    error,
    totalCycles: cycle,
    totalMs: Math.round(cycle / cyclesPerMs),
    finalPins: {...pinOutputs},
    finalPwm: {...pwmState},
    gpioLog,
    buzzerLog,
    serialLog,
    serialText,
    radioLog,
    replResponse,
  };
}

/**
 * Formats a raw REPL session banner for console output when executing locally.
 */
export function formatLocalRawReplHeader(byteLength: number): string {
  return [
    `>>> ${CTRL_C.replace('\x03', '<CTRL-C>')}${CTRL_C.replace('\x03', '<CTRL-C>')}`,
    `${CTRL_A.replace('\x01', '<CTRL-A>')} raw REPL; CTRL-B to exit`,
    `> [${byteLength} bytes streamed · ${CTRL_D.replace('\x04', '<CTRL-D>')} execute · ${CTRL_B.replace('\x02', '<CTRL-B>')} exit]`,
    '',
  ].join('\n');
}
