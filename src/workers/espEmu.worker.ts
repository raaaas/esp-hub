// SPDX-License-Identifier: Apache-2.0
// Web Worker running espressif/esp-emulator (WASM) for the ESPHub in-browser emulator.
// - Real UART output from the running firmware (WasmEmulator.run_batch)
// - Real HTTP-over-TCP to firmware listeners via the Browser NAT API
//   (net_tcp_connect / net_tcp_send / net_event_drain)
// - Optional esp-emu-relay for outbound internet access and host port forwards

export type EspChipTarget =
  | 'esp32'
  | 'esp32s2'
  | 'esp32s3'
  | 'esp32c3'
  | 'esp32c5'
  | 'esp32c6'
  | 'esp32h2'
  | 'esp32p4';

export type WorkerRequest =
  | {type: 'init'; wasmModuleUrl: string; chip: EspChipTarget; wifiSsid?: string; wifiPass?: string}
  | {
      type: 'load_firmware';
      firmware: Uint8Array;
      chip: EspChipTarget;
      wifiSsid?: string;
      wifiPass?: string;
      wasmModuleUrl?: string;
      autoStart?: boolean;
    }
  | {type: 'start'}
  | {type: 'stop'}
  | {type: 'reset'}
  | {type: 'uart_tx'; text: string}
  | {type: 'gpio_input'; pin: number; high: boolean}
  | {type: 'set_relay'; url: string}
  | {
      type: 'http_request';
      requestId: string;
      guestPort: number;
      method: string;
      path: string;
      headers?: Record<string, string>;
      body?: string;
    }
  | {type: 'http_cancel'; requestId: string};

export type WorkerResponse =
  | {type: 'ready'; chip: EspChipTarget}
  | {
      type: 'status';
      state: 'idle' | 'running' | 'stopped' | 'faulted';
      faultReport?: string;
      emulatedUs?: number;
    }
  | {type: 'telemetry'; emulatedUs: number; gpioOutputs: Record<number, boolean>}
  | {type: 'uart'; chunk: string}
  | {type: 'relay_state'; state: RelayState | null}
  | {
      type: 'http_response';
      requestId: string;
      status: number;
      statusText: string;
      headers: Record<string, string>;
      body: string;
      latencyMs: number;
    }
  | {type: 'error'; message: string};

export interface RelayState {
  connected: boolean;
  unreachable: boolean;
  flows: number;
  refused: Array<{host: string; port: number; udp: boolean; status: number; reason: string}>;
  forwards: Array<{host_port: number; guest_port: number}>;
}

interface PendingHttpFlow {
  requestId: string;
  startedAt: number;
  chunks: Uint8Array[];
}

// Subset of the WasmEmulator API exposed by esp-emu 1.7.x (www/pkg/esp_emu.js).
interface EspEmuInstance {
  load_default_rom?(): void;
  load_firmware(data: Uint8Array): void;
  set_console?(mode: 'auto' | 'uart0' | 'usb-jtag' | 'usb-cdc'): void;
  set_wifi_config?(ssid: string, password: string): void;
  set_boot_from_rom?(on: boolean): void;
  has_default_rom?(): boolean;
  uart_input?(data: Uint8Array): void;
  gpio_set_input?(pin: number, high: boolean): void;
  gpio_state?(): Uint32Array;
  run_batch(count: number): string;
  restart(): void;
  needs_restart?(): boolean;
  faulted?(): boolean;
  fault_report?(): string;
  emulated_us?(): number;
  throttle_delay_ms?(nowMs: number): number;
  net_enable?(on: boolean): void;
  net_event_drain?(): Uint8Array;
  net_tcp_connect?(guestPort: number): number;
  net_tcp_opened?(flowId: number, ok: boolean): void;
  net_tcp_send?(flowId: number, data: Uint8Array): void;
  net_tcp_close?(flowId: number, abort: boolean): void;
  net_set_relay?(url: string): void;
  net_relay_state?(): RelayState | null;
  free?(): void;
}

interface EspWasmModule {
  default?: () => Promise<unknown> | unknown;
  WasmEmulator?: new (chip: string) => EspEmuInstance;
}

const DEFAULT_WASM_URL = '/wasm/esp_emu.js';
const BATCH_SIZE = 50_000;
const TELEMETRY_INTERVAL_MS = 120;
const RELAY_POLL_INTERVAL_MS = 150;
const SLICE_BUDGET_MS = 12;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', {fatal: false});

let wasmModule: EspWasmModule | null = null;
let wasmModulePromise: Promise<EspWasmModule> | null = null;
let wasmModuleUrl = DEFAULT_WASM_URL;
let emu: EspEmuInstance | null = null;

let running = false;
let loopGeneration = 0;
let tickTimer: ReturnType<typeof setTimeout> | null = null;
let pendingUart = '';
let relayUrl = '';
let lastRelayJson = '';
let lastTelemetryAt = 0;
let lastRelayPollAt = 0;

const pendingFlows = new Map<number, PendingHttpFlow>();
const flowByRequestId = new Map<string, number>();

// A nested setTimeout(0) is clamped to ~4ms by browsers, so yield slices
// through a MessageChannel like esp-emu's own browser worker does.
const nextSlice = new MessageChannel();
nextSlice.port1.onmessage = (event: MessageEvent) => {
  tick(Number(event.data));
};

function post(msg: WorkerResponse) {
  (self as unknown as Worker).postMessage(msg);
}

// Native dynamic import, hidden from Vite's dev import-analysis. Vite rewrites
// `import(variable)` to add `?import`, which its public-dir middleware rejects
// for files under public/wasm in dev mode. The URL is a fixed internal asset.
const nativeImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<EspWasmModule>;

async function loadWasmModule(url: string): Promise<EspWasmModule> {
  if (wasmModule) return wasmModule;
  if (!wasmModulePromise || wasmModuleUrl !== url) {
    wasmModuleUrl = url;
    wasmModulePromise = (async () => {
      const mod = await nativeImport(url);
      if (typeof mod.default === 'function') {
        await mod.default();
      }
      if (typeof mod.WasmEmulator !== 'function') {
        throw new Error(`WASM bundle at ${url} does not export WasmEmulator`);
      }
      return mod;
    })().catch((err) => {
      wasmModulePromise = null;
      throw err;
    });
  }
  wasmModule = await wasmModulePromise;
  return wasmModule;
}

function postStatus(
  state: 'idle' | 'running' | 'stopped' | 'faulted',
  faultReport?: string,
) {
  post({
    type: 'status',
    state,
    faultReport,
    emulatedUs: emu?.emulated_us?.() ?? 0,
  });
}

function flushUart() {
  if (!pendingUart) return;
  const chunk = pendingUart;
  pendingUart = '';
  post({type: 'uart', chunk});
}

function postHttpError(requestId: string, status: number, statusText: string, body: string, latencyMs = 0) {
  post({
    type: 'http_response',
    requestId,
    status,
    statusText,
    headers: {'content-type': 'text/plain'},
    body,
    latencyMs,
  });
}

function failAllPending(
  statusText = 'Emulator Restarted',
  body = 'The emulated firmware was restarted before replying.',
) {
  for (const pending of pendingFlows.values()) {
    const latencyMs = Math.max(1, Math.round(performance.now() - pending.startedAt));
    postHttpError(pending.requestId, 502, statusText, body, latencyMs);
  }
  pendingFlows.clear();
  flowByRequestId.clear();
}

function stopLoop() {
  running = false;
  loopGeneration += 1;
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
}

function indexOfCrlf(bytes: Uint8Array, from: number): number {
  for (let i = from; i + 1 < bytes.length; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10) return i;
  }
  return -1;
}

function indexOfHeaderEnd(bytes: Uint8Array): number {
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10) {
      return i;
    }
  }
  return -1;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function decodeChunkedBody(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let pos = 0;
  while (pos < data.length) {
    const lineEnd = indexOfCrlf(data, pos);
    if (lineEnd === -1) break;
    const line = textDecoder.decode(data.subarray(pos, lineEnd)).split(';')[0].trim();
    const size = parseInt(line, 16);
    if (!Number.isFinite(size) || size <= 0) break;
    pos = lineEnd + 2;
    if (pos + size > data.length) {
      parts.push(data.subarray(pos));
      break;
    }
    parts.push(data.subarray(pos, pos + size));
    pos += size;
    if (pos + 1 < data.length && data[pos] === 13 && data[pos + 1] === 10) pos += 2;
  }
  return concatBytes(parts);
}

function parseHttpResponseBytes(chunks: Uint8Array[]) {
  const merged = concatBytes(chunks);
  const splitIdx = indexOfHeaderEnd(merged);
  if (splitIdx === -1) {
    return {
      status: 200,
      statusText: 'OK',
      headers: {'content-type': 'text/plain'},
      body: textDecoder.decode(merged),
    };
  }

  const head = textDecoder.decode(merged.subarray(0, splitIdx));
  let bodyBytes = merged.subarray(splitIdx + 4);
  const lines = head.split('\r\n');
  const statusMatch = lines[0]?.match(/^HTTP\/\d\.\d\s+(\d+)\s*(.*)$/i);
  const status = statusMatch ? Number(statusMatch[1]) : 200;
  const statusText = statusMatch ? statusMatch[2] || 'OK' : 'OK';
  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length; i++) {
    const colon = lines[i].indexOf(':');
    if (colon > 0) {
      headers[lines[i].slice(0, colon).trim().toLowerCase()] = lines[i].slice(colon + 1).trim();
    }
  }

  const transferEncoding = headers['transfer-encoding']?.toLowerCase() ?? '';
  if (transferEncoding.includes('chunked')) {
    bodyBytes = decodeChunkedBody(bodyBytes);
  }

  return {status, statusText, headers, body: textDecoder.decode(bodyBytes)};
}

function drainNatEvents() {
  if (!emu?.net_event_drain) return;
  const raw = emu.net_event_drain();
  if (!raw || raw.length === 0) return;

  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let offset = 0;
  while (offset + 5 <= raw.length) {
    const len = view.getUint32(offset, true);
    offset += 4;
    if (len === 0 || offset + len > raw.length) break;

    const eventType = raw[offset];
    const bodyStart = offset + 1;
    const bodyEnd = offset + len;

    if (eventType === 1 && bodyEnd - bodyStart >= 6) {
      // TCP_OPEN: firmware-initiated outbound connection while no relay is set.
      // The browser NAT has no host TCP socket, so refuse it immediately.
      const flowId = view.getUint32(bodyStart, true);
      try {
        emu.net_tcp_close?.(flowId, true);
      } catch {
        // flow already gone
      }
    } else if (eventType === 2 && bodyEnd - bodyStart >= 4) {
      // TCP_DATA: bytes from the firmware for a flow.
      const flowId = view.getUint32(bodyStart, true);
      const pending = pendingFlows.get(flowId);
      if (pending) pending.chunks.push(raw.slice(bodyStart + 4, bodyEnd));
    } else if (eventType === 3 && bodyEnd - bodyStart >= 5) {
      // TCP_CLOSE: firmware FIN (abort=0) or reset (abort=1).
      const flowId = view.getUint32(bodyStart, true);
      const abort = raw[bodyStart + 4];
      const pending = pendingFlows.get(flowId);
      if (pending) {
        pendingFlows.delete(flowId);
        if (flowByRequestId.get(pending.requestId) === flowId) {
          flowByRequestId.delete(pending.requestId);
        }
        const latencyMs = Math.max(1, Math.round(performance.now() - pending.startedAt));
        if (abort === 1 && pending.chunks.length === 0) {
          postHttpError(
            pending.requestId,
            502,
            'Connection Refused / Reset',
            'No listener accepted the TCP connection on this guest port, or the firmware closed it.',
            latencyMs,
          );
        } else {
          post({
            type: 'http_response',
            requestId: pending.requestId,
            ...parseHttpResponseBytes(pending.chunks),
            latencyMs,
          });
        }
      }
    }
    offset = bodyEnd;
  }
}

function readGpioSnapshot(): Record<number, boolean> {
  const out: Record<number, boolean> = {};
  if (!emu?.gpio_state) return out;
  try {
    // [out_lo, out_hi, enable_lo, enable_hi]: output and output-enable registers
    // for GPIO 0-31 and 32-63.
    const state = emu.gpio_state();
    const outLo = (state[0] ?? 0) >>> 0;
    const outHi = (state[1] ?? 0) >>> 0;
    const enableLo = (state[2] ?? 0) >>> 0;
    const enableHi = (state[3] ?? 0) >>> 0;
    for (let pin = 0; pin < 32; pin++) {
      if ((enableLo & (1 << pin)) !== 0) out[pin] = (outLo & (1 << pin)) !== 0;
    }
    for (let pin = 32; pin < 48; pin++) {
      const bit = 1 << (pin - 32);
      if ((enableHi & bit) !== 0) out[pin] = (outHi & bit) !== 0;
    }
  } catch {
    // telemetry is best-effort
  }
  return out;
}

function emitTelemetry(force = false) {
  if (!emu) return;
  const now = performance.now();
  if (!force && now - lastTelemetryAt < TELEMETRY_INTERVAL_MS) return;
  lastTelemetryAt = now;
  post({
    type: 'telemetry',
    emulatedUs: emu.emulated_us?.() ?? 0,
    gpioOutputs: readGpioSnapshot(),
  });
}

function pollRelayState(force = false) {
  if (!emu?.net_relay_state) return;
  const now = performance.now();
  if (!force && now - lastRelayPollAt < RELAY_POLL_INTERVAL_MS) return;
  lastRelayPollAt = now;
  let state: RelayState | null = null;
  try {
    state = emu.net_relay_state() ?? null;
  } catch {
    return;
  }
  const key = JSON.stringify(state);
  if (!force && key === lastRelayJson) return;
  lastRelayJson = key;
  post({type: 'relay_state', state});
}

function tick(gen: number) {
  tickTimer = null;
  if (!running || gen !== loopGeneration || !emu) return;
  const startedAt = performance.now();
  let nextDelay = 0;

  try {
    while (running && gen === loopGeneration && emu) {
      const output = emu.run_batch(BATCH_SIZE);
      if (output) pendingUart += output;
      drainNatEvents();

      if (emu.needs_restart?.()) {
        flushUart();
        failAllPending('Firmware Restarted', 'The firmware restarted before replying.');
        emu.restart();
        pendingUart += '\r\n';
      }

      if (emu.faulted?.()) {
        flushUart();
        const report = emu.fault_report?.() || 'CPU fault detected';
        failAllPending('Firmware Faulted', report);
        running = false;
        postStatus('faulted', report);
        emitTelemetry(true);
        return;
      }

      const throttle = emu.throttle_delay_ms
        ? Math.max(0, emu.throttle_delay_ms(performance.now()))
        : 0;
      if (throttle > 0) {
        nextDelay = relayUrl ? Math.min(throttle, 5) : throttle;
        break;
      }
      if (performance.now() - startedAt > SLICE_BUDGET_MS) break;
    }

    flushUart();
    emitTelemetry();
    pollRelayState();
  } catch (err) {
    flushUart();
    running = false;
    const message = err instanceof Error ? err.message : String(err);
    failAllPending('Emulator Error', message);
    postStatus('faulted', message);
    post({type: 'error', message});
    return;
  }

  if (running && gen === loopGeneration) {
    if (nextDelay > 0) {
      tickTimer = setTimeout(() => tick(gen), Math.max(1, Math.ceil(nextDelay)));
    } else {
      nextSlice.port2.postMessage(gen);
    }
  }
}

function resetEngine() {
  stopLoop();
  failAllPending();
  pendingUart = '';
  lastRelayJson = '';
  lastTelemetryAt = 0;
  lastRelayPollAt = 0;
}

function handleHttpRequest(msg: Extract<WorkerRequest, {type: 'http_request'}>) {
  if (!emu) {
    postHttpError(msg.requestId, 503, 'Emulator Not Loaded', 'Load a firmware .bin before opening a virtual port.');
    return;
  }
  if (!running) {
    postHttpError(msg.requestId, 503, 'Emulator Not Running', 'Click Run, then open the virtual port again.');
    return;
  }
  if (!emu.net_tcp_connect || !emu.net_tcp_send) {
    postHttpError(
      msg.requestId,
      501,
      'NAT API Unavailable',
      'This WASM build does not expose net_tcp_connect.',
    );
    return;
  }

  try {
    const flowId = emu.net_tcp_connect(msg.guestPort);
    const pending: PendingHttpFlow = {
      requestId: msg.requestId,
      startedAt: performance.now(),
      chunks: [],
    };
    pendingFlows.set(flowId, pending);
    flowByRequestId.set(msg.requestId, flowId);
    // The browser NAT holds the firmware's bytes until the host confirms the
    // incoming flow is open (same handshake as relay-hosted connections).
    emu.net_tcp_opened?.(flowId, true);

    const bodyStr = msg.body ?? '';
    const encodedBody = bodyStr ? textEncoder.encode(bodyStr) : null;
    const headers: Record<string, string> = {
      Host: `esp32.local:${msg.guestPort}`,
      Connection: 'close',
      ...(encodedBody ? {'Content-Length': String(encodedBody.byteLength)} : {}),
      ...(msg.headers ?? {}),
    };
    const head =
      `${msg.method.toUpperCase()} ${msg.path} HTTP/1.1\r\n` +
      Object.entries(headers)
        .map(([key, value]) => `${key}: ${value}`)
        .join('\r\n') +
      '\r\n\r\n';

    const bodyOffset = encodedBody?.byteLength ?? 0;
    const headBytes = textEncoder.encode(head);
    const requestBytes = new Uint8Array(headBytes.byteLength + bodyOffset);
    requestBytes.set(headBytes, 0);
    if (encodedBody) requestBytes.set(encodedBody, headBytes.byteLength);

    emu.net_tcp_send(flowId, requestBytes);
  } catch (err) {
    const flowId = flowByRequestId.get(msg.requestId);
    if (flowId !== undefined) {
      pendingFlows.delete(flowId);
      flowByRequestId.delete(msg.requestId);
    }
    postHttpError(
      msg.requestId,
      502,
      'Virtual NAT Error',
      err instanceof Error ? err.message : String(err),
    );
  }
}

function handleHttpCancel(msg: Extract<WorkerRequest, {type: 'http_cancel'}>) {
  const flowId = flowByRequestId.get(msg.requestId);
  if (flowId === undefined) return;
  flowByRequestId.delete(msg.requestId);
  pendingFlows.delete(flowId);
  try {
    emu?.net_tcp_close?.(flowId, true);
  } catch {
    // flow already gone
  }
}

async function handleLoadFirmware(msg: Extract<WorkerRequest, {type: 'load_firmware'}>) {
  resetEngine();
  const mod = await loadWasmModule(msg.wasmModuleUrl || wasmModuleUrl || DEFAULT_WASM_URL);

  if (emu) {
    try {
      emu.free?.();
    } catch {
      // ignore free errors on old instance
    }
    emu = null;
  }

  const EmulatorCtor = mod.WasmEmulator;
  if (typeof EmulatorCtor !== 'function') {
    throw new Error('WasmEmulator constructor missing from esp_emu.js');
  }

  try {
    const next = new EmulatorCtor(msg.chip);
    emu = next;
    next.set_console?.('auto');
    next.set_wifi_config?.(msg.wifiSsid || 'myssid', msg.wifiPass ?? 'mypassword');
    if (next.has_default_rom && !next.has_default_rom()) {
      throw new Error(`No embedded ROM available for chip ${msg.chip}`);
    }
    next.load_default_rom?.();
    next.set_boot_from_rom?.(true);
    next.load_firmware(msg.firmware);

    lastRelayJson = '';
    if (relayUrl) {
      try {
        next.net_set_relay?.(relayUrl);
      } catch (err) {
        post({type: 'error', message: err instanceof Error ? err.message : String(err)});
      }
    } else {
      next.net_enable?.(true);
    }

    postStatus('idle');
    emitTelemetry(true);
    pollRelayState(true);

    if (msg.autoStart) {
      running = true;
      const gen = ++loopGeneration;
      postStatus('running');
      tick(gen);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      emu?.free?.();
    } catch {
      // ignore free errors
    }
    emu = null;
    running = false;
    postStatus('faulted', message);
    post({type: 'error', message});
  }
}

async function handleMessage(msg: WorkerRequest) {
  switch (msg.type) {
    case 'init': {
      await loadWasmModule(msg.wasmModuleUrl || DEFAULT_WASM_URL);
      post({type: 'ready', chip: msg.chip});
      return;
    }

    case 'load_firmware': {
      await handleLoadFirmware(msg);
      return;
    }

    case 'start': {
      if (!emu) throw new Error('Load a firmware .bin before starting.');
      if (!running) {
        running = true;
        const gen = ++loopGeneration;
        postStatus('running');
        tick(gen);
      }
      return;
    }

    case 'stop': {
      stopLoop();
      flushUart();
      postStatus('stopped');
      return;
    }

    case 'reset': {
      if (!emu) return;
      failAllPending('Emulator Reset', 'The emulated firmware was reset before replying.');
      try {
        emu.restart();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        running = false;
        postStatus('faulted', message);
        post({type: 'error', message});
        return;
      }
      pendingUart = '';
      lastRelayJson = '';
      postStatus(running ? 'running' : 'idle');
      emitTelemetry(true);
      pollRelayState(true);
      return;
    }

    case 'uart_tx': {
      if (!emu) return;
      emu.uart_input?.(textEncoder.encode(msg.text));
      return;
    }

    case 'gpio_input': {
      if (!emu) return;
      emu.gpio_set_input?.(msg.pin, msg.high);
      emitTelemetry(true);
      return;
    }

    case 'set_relay': {
      const nextUrl = msg.url.trim();
      if (!emu?.net_set_relay) {
        relayUrl = nextUrl;
        post({type: 'relay_state', state: null});
        return;
      }
      try {
        emu.net_set_relay(nextUrl);
        relayUrl = nextUrl;
        lastRelayJson = '';
        lastRelayPollAt = 0;
        pollRelayState(true);
      } catch (err) {
        relayUrl = '';
        post({type: 'relay_state', state: null});
        post({type: 'error', message: err instanceof Error ? err.message : String(err)});
      }
      return;
    }

    case 'http_request': {
      handleHttpRequest(msg);
      return;
    }

    case 'http_cancel': {
      handleHttpCancel(msg);
      return;
    }
  }
}

// Serialize worker operations: init/load_firmware are async (dynamic import),
// while later messages (e.g. start posted right after load_firmware) must wait
// until the WASM module and firmware are ready.
let opChain: Promise<void> = Promise.resolve();
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  opChain = opChain
    .then(() => handleMessage(msg))
    .catch((err) => {
      post({type: 'error', message: err instanceof Error ? err.message : String(err)});
    });
};
