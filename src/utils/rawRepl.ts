// SPDX-License-Identifier: Apache-2.0
// MicroPython Raw REPL wire protocol (Ctrl-C / Ctrl-A / code / Ctrl-D / Ctrl-B).
// Shared between the in-browser emulator UART and real ESP32 hardware via WebSerial.

export const CTRL_A = '\x01'; // Enter raw REPL
export const CTRL_B = '\x02'; // Exit raw REPL (friendly REPL)
export const CTRL_C = '\x03'; // KeyboardInterrupt
export const CTRL_D = '\x04'; // Execute buffer / soft reboot (in friendly REPL)

export const RAW_REPL_BANNER = 'raw REPL; CTRL-B to exit\r\n>';
export const RAW_REPL_CHUNK_SIZE = 256;

export interface RawReplFrame {
  interrupt: string;
  enterRaw: string;
  code: string;
  execute: string;
  exitRaw: string;
  chunks: string[];
  wireText: string;
}

export interface RawReplResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  raw: string;
  error?: string;
}

/**
 * Splits MicroPython source into WebSerial-safe chunks for raw REPL streaming.
 * Normalizes CRLF to LF so MicroPython line numbers match the editor.
 */
export function chunkCodeForRepl(code: string, chunkSize = RAW_REPL_CHUNK_SIZE): string[] {
  const normalized = code.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized) return [];
  const safeSize = Math.max(16, Math.floor(chunkSize));
  const chunks: string[] = [];
  for (let i = 0; i < normalized.length; i += safeSize) {
    chunks.push(normalized.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Builds the exact MicroPython raw REPL byte sequence:
 * Ctrl-C (twice to break running loops), Ctrl-A (enter raw REPL),
 * code chunks, Ctrl-D (execute), Ctrl-B (return to friendly REPL).
 */
export function buildRawReplSequence(code: string): RawReplFrame {
  const normalized = code.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const interrupt = CTRL_C + CTRL_C;
  const enterRaw = CTRL_A;
  const execute = CTRL_D;
  const exitRaw = CTRL_B;
  const chunks = chunkCodeForRepl(normalized);
  return {
    interrupt,
    enterRaw,
    code: normalized,
    execute,
    exitRaw,
    chunks,
    wireText: interrupt + enterRaw + normalized + execute + exitRaw,
  };
}

/**
 * Parses a raw REPL execution response of the form:
 * OK<stdout>\x04<stderr>\x04>
 */
export function parseRawReplResponse(raw: string): RawReplResult {
  const okIdx = raw.indexOf('OK');
  if (okIdx === -1) {
    return {
      ok: false,
      stdout: '',
      stderr: '',
      raw,
      error: 'Missing raw REPL "OK" acknowledgment from board.',
    };
  }
  const afterOk = raw.slice(okIdx + 2);
  const firstEot = afterOk.indexOf(CTRL_D);
  if (firstEot === -1) {
    return {
      ok: false,
      stdout: afterOk,
      stderr: '',
      raw,
      error: 'Incomplete raw REPL response (missing stdout terminator).',
    };
  }
  const stdout = afterOk.slice(0, firstEot);
  const afterFirst = afterOk.slice(firstEot + 1);
  const secondEot = afterFirst.indexOf(CTRL_D);
  if (secondEot === -1) {
    return {
      ok: false,
      stdout,
      stderr: afterFirst,
      raw,
      error: 'Incomplete raw REPL response (missing stderr terminator).',
    };
  }
  const stderr = afterFirst.slice(0, secondEot);
  return {
    ok: stderr.trim().length === 0,
    stdout,
    stderr,
    raw,
  };
}

/**
 * Formats a human-readable trace of raw REPL control characters for the serial console.
 */
export function formatReplTrace(label: string, payload: string): string {
  const readable = payload
    .replace(/\x01/g, '<CTRL-A>')
    .replace(/\x02/g, '<CTRL-B>')
    .replace(/\x03/g, '<CTRL-C>')
    .replace(/\x04/g, '<CTRL-D>');
  return `[REPL ${label}] ${readable}`;
}

export interface SerialPortLike {
  open(options: {baudRate: number}): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

export interface WebSerialReplOptions {
  baudRate?: number;
  timeoutMs?: number;
  onLog?: (chunk: string) => void;
}

/**
 * Runs a MicroPython script directly on a real ESP32 board over WebSerial
 * using MicroPython's raw REPL protocol (no reflashing required).
 */
export async function runOverWebSerialRawRepl(
  port: SerialPortLike,
  code: string,
  options: WebSerialReplOptions = {},
): Promise<RawReplResult> {
  const baudRate = options.baudRate ?? 115200;
  const timeoutMs = options.timeoutMs ?? 8000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', {fatal: false});

  let openedHere = false;
  if (!port.readable || !port.writable) {
    await port.open({baudRate});
    openedHere = true;
  }

  const writer = port.writable?.getWriter();
  const reader = port.readable?.getReader();
  if (!writer || !reader) {
    throw new Error('Serial port streams are unavailable.');
  }

  let rxBuffer = '';
  const readUntil = async (marker: string, maxWaitMs: number): Promise<string> => {
    const deadline = Date.now() + maxWaitMs;
    while (!rxBuffer.includes(marker)) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for "${marker.replace(/\x04/g, '<CTRL-D>')}" from board.`);
      }
      const readPromise = reader.read();
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Serial read timeout')), remaining);
      });
      const {value, done} = await Promise.race([readPromise, timeoutPromise]);
      if (done) break;
      if (value) {
        const chunk = decoder.decode(value, {stream: true});
        rxBuffer += chunk;
        options.onLog?.(chunk);
      }
    }
    return rxBuffer;
  };

  try {
    const frame = buildRawReplSequence(code);
    // Interrupt any running main.py loop
    options.onLog?.('[REPL TX] <CTRL-C><CTRL-C>\r\n');
    await writer.write(encoder.encode(frame.interrupt));
    await new Promise((r) => setTimeout(r, 80));

    // Enter raw REPL
    rxBuffer = '';
    options.onLog?.('[REPL TX] <CTRL-A> (enter raw REPL)\r\n');
    await writer.write(encoder.encode(frame.enterRaw));
    await readUntil('raw REPL', Math.min(timeoutMs, 3000));
    await readUntil('>', 1000);

    // Clear buffer before sending code and executing
    rxBuffer = '';
    options.onLog?.(`[REPL TX] streaming ${frame.code.length} bytes in ${frame.chunks.length} chunk(s)...\r\n`);
    for (const chunk of frame.chunks) {
      await writer.write(encoder.encode(chunk));
      await new Promise((r) => setTimeout(r, 8));
    }

    options.onLog?.('[REPL TX] <CTRL-D> (execute)\r\n');
    await writer.write(encoder.encode(frame.execute));

    // Wait for OK<stdout>\x04<stderr>\x04>
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const okIdx = rxBuffer.indexOf('OK');
      if (okIdx !== -1) {
        const afterOk = rxBuffer.slice(okIdx + 2);
        const first = afterOk.indexOf(CTRL_D);
        if (first !== -1 && afterOk.indexOf(CTRL_D, first + 1) !== -1) {
          break;
        }
      }
      const remaining = Math.max(50, deadline - Date.now());
      const readPromise = reader.read();
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Execution read timeout')), remaining);
      });
      const {value, done} = await Promise.race([readPromise, timeoutPromise]);
      if (done) break;
      if (value) {
        const chunk = decoder.decode(value, {stream: true});
        rxBuffer += chunk;
        options.onLog?.(chunk);
      }
    }

    const parsed = parseRawReplResponse(rxBuffer);

    // Exit back to friendly REPL
    options.onLog?.('[REPL TX] <CTRL-B> (exit raw REPL)\r\n');
    await writer.write(encoder.encode(frame.exitRaw));

    return parsed;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    if (openedHere) {
      try {
        await port.close();
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Helper to check if a user's browser exposes the WebSerial API.
 */
export function canUseWebSerialRepl(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator && Boolean(navigator.serial);
}
