// SPDX-License-Identifier: Apache-2.0
// In-browser ESP32 WASM Emulator Workbench for ESPHub.
// Displays real UART output and real HTTP responses from the running .bin,
// paired with a live Three.js 3D board and virtual peripheral input controls.

import {Suspense, lazy, useEffect, useRef, useState} from 'react';
import {
  Box,
  Cpu,
  Globe,
  HardDriveUpload,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  EspEmuBridge,
  type EspChipTarget,
  type RelayState,
  type VirtualHttpResponse,
} from '../utils/espEmuBridge';
const Esp32Board3D = lazy(() =>
  import('./Esp32Board3D').then((mod) => ({default: mod.Esp32Board3D})),
);

export interface EmulatorWorkbenchViewProps {
  initialFirmwareUrl?: string;
  initialFirmwareName?: string;
  initialChip?: EspChipTarget;
}

const CHIP_OPTIONS: Array<{value: EspChipTarget; label: string}> = [
  {value: 'esp32s3', label: 'ESP32-S3'},
  {value: 'esp32', label: 'ESP32'},
  {value: 'esp32c3', label: 'ESP32-C3'},
  {value: 'esp32c6', label: 'ESP32-C6'},
  {value: 'esp32c5', label: 'ESP32-C5'},
  {value: 'esp32s2', label: 'ESP32-S2'},
  {value: 'esp32h2', label: 'ESP32-H2'},
  {value: 'esp32p4', label: 'ESP32-P4'},
];

const PORT_DETECT_REGEX =
  /(?:listening|bound|https?d?|server)[^\n]{0,48}?(?:port\s*[:=]?\s*['"]?|:)\s*['"]?(\d{2,5})/gi;

type FirmwareSource = {
  kind: 'url' | 'file';
  name: string;
  url?: string;
  chip: EspChipTarget;
  bytes: Uint8Array;
};

const STATUS_STYLES: Record<'idle' | 'running' | 'stopped' | 'faulted', string> = {
  idle: 'border-[#28e5f5]/35 text-[#8df4ff]',
  running: 'border-[#4ade80]/50 text-[#86efac]',
  stopped: 'border-[#ff7a3d]/50 text-[#ffb085]',
  faulted: 'border-[#ff6a67]/60 text-[#ff9c9a]',
};

function formatKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function EmulatorWorkbenchView({
  initialFirmwareUrl,
  initialFirmwareName,
  initialChip = 'esp32s3',
}: EmulatorWorkbenchViewProps) {
  const bridgeRef = useRef<EspEmuBridge | null>(null);
  const consolePreRef = useRef<HTMLPreElement | null>(null);
  const sourceRef = useRef<FirmwareSource | null>(null);
  const loadSeqRef = useRef(0);

  const [chip, setChip] = useState<EspChipTarget>(initialChip);
  const [status, setStatus] = useState<'idle' | 'running' | 'stopped' | 'faulted'>('idle');
  const [firmwareLabel, setFirmwareLabel] = useState<string>('No .bin loaded');
  const [uartLog, setUartLog] = useState<string>('');
  const [uartInput, setUartInput] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live telemetry read from the running WASM core
  const [emulatedUs, setEmulatedUs] = useState<number>(0);
  const [gpioOutputs, setGpioOutputs] = useState<Record<number, boolean>>({});
  const [uartPulseTick, setUartPulseTick] = useState<number>(0);
  const [httpPulseTick, setHttpPulseTick] = useState<number>(0);
  const [show3D, setShow3D] = useState<boolean>(true);

  // Real bound port & sandboxed WebUI state
  const [detectedPorts, setDetectedPorts] = useState<number[]>([80]);
  const [activePort, setActivePort] = useState<number>(80);
  const [customPortInput, setCustomPortInput] = useState<string>('8080');
  const [browserPath, setBrowserPath] = useState<string>('/');
  const [httpResponse, setHttpResponse] = useState<VirtualHttpResponse | null>(null);
  const [loadingPage, setLoadingPage] = useState<boolean>(false);

  // Optional esp-emu-relay state
  const [relayUrl, setRelayUrl] = useState<string>('');
  const [relayState, setRelayState] = useState<RelayState | null>(null);

  useEffect(() => {
    const bridge = new EspEmuBridge({
      onUart: (chunk) => {
        setUartLog((prev) => (prev + chunk).slice(-80_000));
        setUartPulseTick((tick) => tick + 1);
        let match: RegExpExecArray | null;
        PORT_DETECT_REGEX.lastIndex = 0;
        while ((match = PORT_DETECT_REGEX.exec(chunk)) !== null) {
          const port = Number(match[1]);
          if (port > 0 && port <= 65535) {
            setDetectedPorts((prev) => (prev.includes(port) ? prev : [...prev, port]));
          }
        }
      },
      onStatus: (nextState, faultReport) => {
        setStatus(nextState);
        if (faultReport) setErrorMsg(faultReport);
      },
      onTelemetry: (us, gpio) => {
        setEmulatedUs(us);
        setGpioOutputs(gpio);
      },
      onRelayState: (state) => setRelayState(state),
      onError: (message) => setErrorMsg(message),
    });

    bridge.init(initialChip, '/wasm/esp_emu.js');
    bridgeRef.current = bridge;

    return () => {
      loadSeqRef.current += 1;
      bridge.dispose();
      if (bridgeRef.current === bridge) bridgeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const pre = consolePreRef.current;
    if (pre) pre.scrollTop = pre.scrollHeight;
  }, [uartLog]);

  const resetViewState = () => {
    setErrorMsg(null);
    setUartLog('');
    setHttpResponse(null);
    setLoadingPage(false);
    setEmulatedUs(0);
    setGpioOutputs({});
    setUartPulseTick(0);
    setHttpPulseTick(0);
  };

  const loadFromUrl = async (url: string, name: string) => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    const seq = ++loadSeqRef.current;
    const targetChip = chip;
    resetViewState();
    setStatus('idle');
    setFirmwareLabel(`${name} (fetching…)`);
    try {
      const bytes = await bridge.fetchHubFirmware(url);
      if (seq !== loadSeqRef.current || bridgeRef.current !== bridge) return;
      sourceRef.current = {kind: 'url', name, url, chip: targetChip, bytes};
      setFirmwareLabel(`${name} (${formatKb(bytes.byteLength)})`);
      bridge.loadAndStart(bytes, targetChip);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setFirmwareLabel(name);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (!initialFirmwareUrl) return;
    const current = sourceRef.current;
    if (current?.kind === 'file') return;
    if (current?.kind === 'url' && current.url === initialFirmwareUrl) return;
    void loadFromUrl(initialFirmwareUrl, initialFirmwareName || 'ESPHub Release');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFirmwareUrl, initialFirmwareName]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const bridge = bridgeRef.current;
    if (!file || !bridge) return;
    const seq = ++loadSeqRef.current;
    const targetChip = chip;
    resetViewState();
    setStatus('idle');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (seq !== loadSeqRef.current || bridgeRef.current !== bridge) return;
      sourceRef.current = {kind: 'file', name: file.name, chip: targetChip, bytes};
      setFirmwareLabel(`${file.name} (${formatKb(bytes.byteLength)})`);
      bridge.loadAndStart(bytes, targetChip);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleChipChange = (nextChip: EspChipTarget) => {
    setChip(nextChip);
    const bridge = bridgeRef.current;
    if (!bridge) return;
    const source = sourceRef.current;
    if (!source) {
      bridge.init(nextChip, '/wasm/esp_emu.js');
      return;
    }
    loadSeqRef.current += 1;
    sourceRef.current = {...source, chip: nextChip};
    resetViewState();
    setStatus('idle');
    setDetectedPorts([80]);
    setActivePort(80);
    setBrowserPath('/');
    setFirmwareLabel(`${source.name} (${formatKb(source.bytes.byteLength)})`);
    bridge.loadAndStart(source.bytes, nextChip);
  };

  const handleSendUart = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uartInput.trim() || !bridgeRef.current) return;
    bridgeRef.current.sendUart(uartInput + '\r\n');
    setUartInput('');
  };

  const handleNavigate = async (port = activePort, path = browserPath) => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    setLoadingPage(true);
    setErrorMsg(null);
    try {
      const res = await bridge.fetchVirtualPort(port, path, 'GET');
      if (bridgeRef.current !== bridge) return;
      setHttpResponse(res);
      setHttpPulseTick((tick) => tick + 1);
    } finally {
      if (bridgeRef.current === bridge) setLoadingPage(false);
    }
  };

  const handleBindCustomPort = (e: React.FormEvent) => {
    e.preventDefault();
    const port = Number(customPortInput);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setErrorMsg('Port must be an integer between 1 and 65535.');
      return;
    }
    setDetectedPorts((prev) => (prev.includes(port) ? prev : [...prev, port]));
    setActivePort(port);
    void handleNavigate(port, '/');
  };

  const isHtml = (httpResponse?.headers['content-type'] || '').includes('text/html');

  return (
    <main className="custom-scroll mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-3.5 overflow-y-auto px-3 py-5 sm:px-6 lg:px-8">
      <div className="chamfer-lg flex flex-col gap-3.5 border border-[#28e5f5]/55 bg-[#041419]/94 p-3 shadow-[0_0_38px_rgba(40,229,245,0.08)] sm:p-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/25 pb-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#28e5f5]/40 bg-[#28e5f5]/15">
              <Cpu className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-wider text-[#e8fcff]">
                ESPHub WASM Emulator
              </div>
              <div className="truncate font-mono text-xs text-[#7adbe6]">{firmwareLabel}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="emu-chip-select" className="sr-only">
              Target chip
            </label>
            <select
              id="emu-chip-select"
              value={chip}
              onChange={(e) => handleChipChange(e.target.value as EspChipTarget)}
              className="rounded-sm border border-[#28e5f5]/40 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
            >
              {CHIP_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#28e5f5]/40 bg-[#031116] px-3 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5] hover:text-[#e8fcff]">
              <HardDriveUpload className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
              Load .bin
              <input
                type="file"
                accept=".bin,.img"
                onChange={handleFileUpload}
                className="hidden"
                aria-label="Load firmware .bin file"
              />
            </label>

            <button
              type="button"
              onClick={() => bridgeRef.current?.start()}
              disabled={status === 'running'}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#28e5f5] bg-[#28e5f5] px-3 py-1.5 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff] disabled:cursor-default disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" /> Run
            </button>
            <button
              type="button"
              onClick={() => bridgeRef.current?.reset()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#28e5f5]/40 bg-[#031116] px-2.5 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5] hover:text-[#e8fcff]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Reset
            </button>
            <button
              type="button"
              onClick={() => bridgeRef.current?.stop()}
              disabled={status !== 'running'}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#ff7a3d]/45 bg-[#2a130f]/70 px-2.5 py-1.5 font-mono text-xs text-[#ffb085] hover:border-[#ff7a3d] disabled:cursor-default disabled:opacity-45"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" /> Halt
            </button>
            <span
              className={`rounded-sm border bg-[#020a0d] px-2 py-1 font-mono text-[11px] uppercase ${STATUS_STYLES[status]}`}
            >
              {status}
            </span>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-sm border border-[#ff6a67]/45 bg-[#2a0f10]/70 px-3.5 py-2 font-mono text-xs text-[#ffb4b2]"
          >
            {errorMsg}
          </div>
        )}

        {/* Main split: real UART0 console + live 3D board & sandboxed WebUI */}
        <div className="grid flex-1 grid-cols-1 gap-3.5 lg:grid-cols-2">
          {/* Left: Real UART0 Serial Console */}
          <div className="flex h-[420px] min-h-0 flex-col overflow-hidden border border-[#28e5f5]/35 bg-[#020a0d] lg:h-[686px]">
            <div className="flex items-center justify-between border-b border-[#28e5f5]/25 bg-[#061f27] px-3.5 py-2.5">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[#8df4ff]">
                <Terminal className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
                Real UART0 Serial Console
              </div>
              <button
                type="button"
                onClick={() => setUartLog('')}
                className="cursor-pointer p-1 text-[#7adbe6] hover:text-[#ff9c9a]"
                title="Clear console"
                aria-label="Clear UART console"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <pre
              ref={consolePreRef}
              className="terminal-scanlines custom-scroll min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words bg-[#02080a] p-3 font-mono text-xs leading-relaxed text-[#9df3c0]"
            >
              {uartLog ||
                'No UART output yet. Load a merged ESP32 .bin and click Run to boot it in WebAssembly.'}
            </pre>

            <form
              onSubmit={handleSendUart}
              className="flex items-center gap-2 border-t border-[#28e5f5]/25 bg-[#061f27] p-2.5"
            >
              <span className="font-mono text-xs text-[#28e5f5]">uart0&gt;</span>
              <input
                type="text"
                value={uartInput}
                onChange={(e) => setUartInput(e.target.value)}
                placeholder="Send bytes to firmware UART0..."
                className="min-w-0 flex-1 bg-transparent font-mono text-xs text-[#e8fcff] placeholder:text-[#4f8a94] focus:outline-none"
                aria-label="UART0 input"
              />
              <button
                type="submit"
                className="cursor-pointer rounded-sm border border-[#28e5f5]/40 bg-[#28e5f5]/15 px-2.5 py-1 font-mono text-xs text-[#8df4ff] hover:border-[#28e5f5]"
              >
                Send
              </button>
            </form>
          </div>

          {/* Right: Live 3D board + real firmware WebUI in strict sandbox */}
          <div className="flex h-[686px] min-h-0 flex-col overflow-hidden border border-[#28e5f5]/35 bg-[#031116]/80">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#28e5f5]/25 bg-[#061f27] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Globe className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
                <span className="mr-1 font-mono text-xs font-semibold text-[#8df4ff]">Ports:</span>
                {detectedPorts.map((port) => (
                  <button
                    key={port}
                    type="button"
                    onClick={() => {
                      setActivePort(port);
                      void handleNavigate(port, '/');
                    }}
                    className={`cursor-pointer rounded-full border px-2 py-0.5 font-mono text-xs transition-colors ${
                      activePort === port
                        ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#8df4ff]'
                        : 'border-[#28e5f5]/25 bg-[#031015] text-[#9ad6de] hover:border-[#28e5f5]/60'
                    }`}
                  >
                    :{port}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShow3D((value) => !value)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-xs ${
                    show3D
                      ? 'border-[#4ade80]/45 bg-[#4ade80]/15 text-[#86efac]'
                      : 'border-[#28e5f5]/25 bg-[#031015] text-[#7adbe6]'
                  }`}
                >
                  <Box className="h-3 w-3" aria-hidden="true" /> 3D Board
                </button>
                <form onSubmit={handleBindCustomPort} className="flex items-center gap-1">
                  <label htmlFor="emu-custom-port" className="sr-only">
                    Custom guest port
                  </label>
                  <input
                    id="emu-custom-port"
                    type="number"
                    min={1}
                    max={65535}
                    value={customPortInput}
                    onChange={(e) => setCustomPortInput(e.target.value)}
                    className="w-16 rounded-sm border border-[#28e5f5]/35 bg-[#020a0d] px-1.5 py-0.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-sm border border-[#28e5f5]/35 bg-[#031116] px-2 py-0.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
                  >
                    + Port
                  </button>
                </form>
              </div>
            </div>

            {show3D && (
              <Suspense
                fallback={
                  <div className="flex h-64 w-full items-center justify-center border border-[#28e5f5]/25 bg-[#02090c] font-mono text-[11px] text-[#66b2bd]">
                    Loading 3D board renderer…
                  </div>
                }
              >
                <Esp32Board3D
                  chip={chip}
                  status={status}
                  gpioOutputs={gpioOutputs}
                  uartPulseTick={uartPulseTick}
                  httpPulseTick={httpPulseTick}
                  activePort={activePort}
                  emulatedUs={emulatedUs}
                  onDriveGpioInput={(pin, high) => bridgeRef.current?.driveGpioInput(pin, high)}
                />
              </Suspense>
            )}

            {/* Virtual URL bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleNavigate(activePort, browserPath);
              }}
              className="flex items-center gap-2 border-b border-[#28e5f5]/25 bg-[#020a0d] px-3 py-2"
            >
              <button
                type="button"
                onClick={() => void handleNavigate(activePort, browserPath)}
                className="cursor-pointer rounded-sm p-1 text-[#7adbe6] hover:text-[#e8fcff]"
                title="Reload from running firmware"
                aria-label="Reload virtual port"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingPage ? 'animate-spin text-[#28e5f5]' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <div className="flex min-w-0 flex-1 items-center rounded-sm border border-[#28e5f5]/35 bg-[#031116] px-2.5 py-1 font-mono text-xs">
                <span className="shrink-0 text-[#4f8a94]">http://esp32.wasm:{activePort}</span>
                <input
                  type="text"
                  value={browserPath}
                  onChange={(e) => setBrowserPath(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-[#e8fcff] focus:outline-none"
                  aria-label="Virtual port path"
                />
              </div>
              {httpResponse && (
                <span className="shrink-0 rounded-sm bg-[#4ade80]/15 px-2 py-0.5 font-mono text-[11px] text-[#86efac]">
                  {httpResponse.status} ({httpResponse.latencyMs}ms)
                </span>
              )}
            </form>

            {/* Real firmware WebUI rendered safely in sandboxed iframe (no allow-same-origin) */}
            <div className="flex min-h-0 flex-1 flex-col bg-[#020a0d]">
              {!httpResponse ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center font-mono text-xs leading-relaxed text-[#7adbe6]">
                  <p>
                    Once the firmware binds a port, click Refresh to fetch its real HTTP response
                    through <code className="text-[#28e5f5]">net_tcp_connect()</code>.
                  </p>
                  <p className="text-[#4f8a94]">
                    No pages are synthesized here — HTTP bytes come straight from the running .bin.
                  </p>
                </div>
              ) : isHtml ? (
                <iframe
                  title="Real ESP32 Firmware WebUI (Sandboxed)"
                  sandbox="allow-scripts allow-forms"
                  srcDoc={httpResponse.body}
                  className="h-full w-full flex-1 border-0 bg-white"
                />
              ) : (
                <pre className="custom-scroll h-full flex-1 overflow-auto whitespace-pre-wrap p-4 font-mono text-xs text-[#8df4ff]">
                  {httpResponse.body}
                </pre>
              )}
            </div>

            {/* Optional esp-emu-relay bar */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#28e5f5]/25 bg-[#061f27] px-3 py-2 font-mono text-xs">
              <Wifi
                className={`h-3.5 w-3.5 ${relayState?.connected ? 'text-[#4ade80]' : 'text-[#4f8a94]'}`}
                aria-hidden="true"
              />
              <input
                type="text"
                value={relayUrl}
                onChange={(e) => setRelayUrl(e.target.value)}
                placeholder="Optional esp-emu-relay URL (ws://127.0.0.1:8787/?token=...)"
                className="min-w-[200px] flex-1 rounded-sm border border-[#28e5f5]/35 bg-[#020a0d] px-2 py-1 font-mono text-[11px] text-[#e8fcff] placeholder:text-[#4f8a94] focus:border-[#28e5f5] focus:outline-none"
                aria-label="Relay URL"
              />
              <button
                type="button"
                onClick={() => bridgeRef.current?.setRelay(relayUrl)}
                className="cursor-pointer rounded-sm border border-[#28e5f5]/40 bg-[#28e5f5]/15 px-2.5 py-1 text-[#8df4ff] hover:border-[#28e5f5]"
              >
                Connect Relay
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
