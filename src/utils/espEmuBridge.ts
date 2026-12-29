// SPDX-License-Identifier: Apache-2.0
// Main-thread TypeScript bridge for ESPHub's in-browser WebAssembly ESP32 emulator.

import type {
  EspChipTarget,
  RelayState,
  WorkerRequest,
  WorkerResponse,
} from '../workers/espEmu.worker';

export type {EspChipTarget, RelayState};

export interface VirtualHttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  latencyMs: number;
}

export interface EspEmuCallbacks {
  onUart?: (chunk: string) => void;
  onStatus?: (state: 'idle' | 'running' | 'stopped' | 'faulted', faultReport?: string) => void;
  onTelemetry?: (emulatedUs: number, gpioOutputs: Record<number, boolean>) => void;
  onRelayState?: (state: RelayState | null) => void;
  onError?: (message: string) => void;
}

export class EspEmuBridge {
  private worker: Worker;
  private callbacks: EspEmuCallbacks;
  private pendingHttp = new Map<string, (res: VirtualHttpResponse) => void>();
  private wasmModuleUrl = '/wasm/esp_emu.js';

  constructor(callbacks: EspEmuCallbacks = {}) {
    this.callbacks = callbacks;
    this.worker = new Worker(new URL('../workers/espEmu.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'ready':
          break;
        case 'uart':
          this.callbacks.onUart?.(msg.chunk);
          break;
        case 'status':
          this.callbacks.onStatus?.(msg.state, msg.faultReport);
          break;
        case 'telemetry':
          this.callbacks.onTelemetry?.(msg.emulatedUs, msg.gpioOutputs);
          break;
        case 'relay_state':
          this.callbacks.onRelayState?.(msg.state);
          break;
        case 'http_response': {
          const resolver = this.pendingHttp.get(msg.requestId);
          if (resolver) {
            this.pendingHttp.delete(msg.requestId);
            resolver({
              status: msg.status,
              statusText: msg.statusText,
              headers: msg.headers,
              body: msg.body,
              latencyMs: msg.latencyMs,
            });
          }
          break;
        }
        case 'error':
          this.callbacks.onError?.(msg.message);
          break;
      }
    };

    this.worker.onerror = (event) => {
      this.callbacks.onError?.(event.message || 'Emulator worker crashed');
    };
  }

  private send(req: WorkerRequest, transfer?: Transferable[]) {
    if (transfer) this.worker.postMessage(req, transfer);
    else this.worker.postMessage(req);
  }

  init(
    chip: EspChipTarget,
    wasmModuleUrl = '/wasm/esp_emu.js',
    wifiSsid = 'myssid',
    wifiPass = 'mypassword',
  ) {
    this.wasmModuleUrl = wasmModuleUrl;
    this.send({type: 'init', wasmModuleUrl, chip, wifiSsid, wifiPass});
  }

  /** Fetch a release asset through ESPHub's GitHub binary proxy. */
  async fetchHubFirmware(assetUrl: string): Promise<Uint8Array> {
    const proxyUrl = `/api/firmware/download?url=${encodeURIComponent(assetUrl)}`;
    const res = await fetch(proxyUrl);
    if (!res.ok) {
      let detail = '';
      try {
        const info = (await res.json()) as {error?: unknown};
        if (typeof info?.error === 'string') detail = ` (${info.error})`;
      } catch {
        // non-JSON error body
      }
      throw new Error(`ESPHub firmware proxy returned HTTP ${res.status}${detail}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  async loadFromHubProxy(
    assetUrl: string,
    chip: EspChipTarget,
    wifiSsid = 'myssid',
    wifiPass = 'mypassword',
  ): Promise<number> {
    const bytes = await this.fetchHubFirmware(assetUrl);
    this.loadAndStart(bytes, chip, wifiSsid, wifiPass);
    return bytes.byteLength;
  }

  private sendLoad(
    bytes: Uint8Array,
    chip: EspChipTarget,
    wifiSsid: string,
    wifiPass: string,
    autoStart: boolean,
  ) {
    // Copy so the caller keeps its Uint8Array after the transfer to the worker.
    const copy = new Uint8Array(bytes);
    this.send(
      {
        type: 'load_firmware',
        firmware: copy,
        chip,
        wifiSsid,
        wifiPass,
        wasmModuleUrl: this.wasmModuleUrl,
        autoStart,
      },
      [copy.buffer],
    );
  }

  loadBinary(
    bytes: Uint8Array,
    chip: EspChipTarget,
    wifiSsid = 'myssid',
    wifiPass = 'mypassword',
  ) {
    this.sendLoad(bytes, chip, wifiSsid, wifiPass, false);
  }

  loadAndStart(
    bytes: Uint8Array,
    chip: EspChipTarget,
    wifiSsid = 'myssid',
    wifiPass = 'mypassword',
  ) {
    this.sendLoad(bytes, chip, wifiSsid, wifiPass, true);
  }

  start() {
    this.send({type: 'start'});
  }

  stop() {
    this.send({type: 'stop'});
  }

  reset() {
    this.send({type: 'reset'});
  }

  sendUart(text: string) {
    this.send({type: 'uart_tx', text});
  }

  driveGpioInput(pin: number, high: boolean) {
    this.send({type: 'gpio_input', pin, high});
  }

  setRelay(url: string) {
    this.send({type: 'set_relay', url});
  }

  fetchVirtualPort(
    guestPort: number,
    path = '/',
    method = 'GET',
    body?: string,
    timeoutMs = 6000,
    headers?: Record<string, string>,
  ): Promise<VirtualHttpResponse> {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingHttp.delete(requestId)) {
          this.send({type: 'http_cancel', requestId});
          resolve({
            status: 504,
            statusText: 'Virtual NAT Timeout',
            headers: {'content-type': 'text/plain'},
            body: `Timed out waiting for ESP32 guest port :${guestPort} to respond to ${method} ${path}.`,
            latencyMs: timeoutMs,
          });
        }
      }, timeoutMs);

      this.pendingHttp.set(requestId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });

      this.send({
        type: 'http_request',
        requestId,
        guestPort,
        method,
        path: path.startsWith('/') ? path : `/${path}`,
        headers,
        body,
      });
    });
  }

  dispose() {
    this.worker.terminate();
    this.pendingHttp.clear();
  }
}
