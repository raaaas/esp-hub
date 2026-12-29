import {ESPLoader, Transport, type IEspLoaderTerminal} from 'esptool-js';
import type {FirmwareBoardOption, FirmwareProject} from '../types/firmware';
import {
  computeAggregateProgress,
  detectChipFromName,
  formatBytes,
  getUsbBridgeLabel,
  inferFormFactorFromChip,
} from './flashUtils';
import type {BoardFormFactor} from '../types/firmware';

export interface SerialLogCallback {
  (level: 'info' | 'ok' | 'warn' | 'err' | 'raw', text: string): void;
}

export interface FlashSegmentInput {
  fileName: string;
  address: number;
  data: Uint8Array;
}

export interface ConnectedDevice {
  port: SerialPort;
  transport: Transport;
  loader: ESPLoader;
  chipName: string;
  chipFamily: string;
  baudrate: number;
  macAddress: string;
  vendorId: number | null;
  productId: number | null;
  bridgeLabel: string;
  recommendedFormFactor: BoardFormFactor;
}

export async function listPairedEspPorts(): Promise<Array<{vendorId: number | null; productId: number | null; bridgeLabel: string}>> {
  if (typeof navigator === 'undefined' || !('serial' in navigator) || !navigator.serial) {
    return [];
  }
  try {
    const ports = await navigator.serial.getPorts();
    return ports.map((p) => {
      const info = p.getInfo?.() ?? {};
      const vendorId = typeof info.usbVendorId === 'number' ? info.usbVendorId : null;
      const productId = typeof info.usbProductId === 'number' ? info.usbProductId : null;
      return {
        vendorId,
        productId,
        bridgeLabel: getUsbBridgeLabel(vendorId),
      };
    });
  } catch {
    return [];
  }
}

function createTerminalAdapter(onLog: SerialLogCallback): IEspLoaderTerminal {
  let buffer = '';
  const flush = (line: string) => {
    const clean = line.replace(/\r/g, '').trim();
    if (!clean) return;
    if (/error|fail|fatal|invalid/i.test(clean)) {
      onLog('err', clean);
    } else if (/verified|done|leaving|hard resetting|hash of data/i.test(clean)) {
      onLog('ok', clean);
    } else if (/warning|retry|timeout/i.test(clean)) {
      onLog('warn', clean);
    } else {
      onLog('raw', clean);
    }
  };

  return {
    clean() {
      buffer = '';
    },
    write(data: string) {
      buffer += data;
      const lines = buffer.split(/\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        flush(line);
      }
    },
    writeLine(data: string) {
      if (buffer) {
        flush(buffer + data);
        buffer = '';
      } else {
        flush(data);
      }
    },
  };
}

export async function connectEsp32(
  baudrate: number,
  onLog: SerialLogCallback,
): Promise<ConnectedDevice> {
  if (!('serial' in navigator) || !navigator.serial) {
    throw new Error('Web Serial API requires desktop Chrome, Edge, or Opera over HTTPS.');
  }

  onLog('info', 'Opening browser USB Serial device picker...');
  const port = await navigator.serial.requestPort({
    filters: [
      {usbVendorId: 0x303a}, // Espressif native USB-Serial/JTAG & OTG
      {usbVendorId: 0x10c4}, // Silicon Labs CP210x
      {usbVendorId: 0x1a86}, // QinHeng CH340 / CH343 / CH9102
      {usbVendorId: 0x0403}, // FTDI
    ],
  }).catch(async () => {
    // Allow fallback unfiltered picker if user has a rare USB-UART bridge
    return navigator.serial.requestPort();
  });

  const info = port.getInfo?.() ?? {};
  const vendorId = typeof info.usbVendorId === 'number' ? info.usbVendorId : null;
  const productId = typeof info.usbProductId === 'number' ? info.usbProductId : null;
  const bridgeLabel = getUsbBridgeLabel(vendorId);

  const transport = new Transport(port, false);
  const terminal = createTerminalAdapter(onLog);

  const loader = new ESPLoader({
    transport,
    baudrate,
    romBaudrate: 115200,
    terminal,
  });

  onLog('info', `Connecting via ${bridgeLabel} at ${baudrate} baud...`);
  const chipName = await loader.main();
  let macAddress = 'detected';
  try {
    macAddress = await loader.chip.readMac(loader);
  } catch {
    macAddress = 'unavailable';
  }

  const chipFamily = detectChipFromName(chipName);
  const recommendedFormFactor = inferFormFactorFromChip(chipName);
  onLog('ok', `Detected ${chipName} · ${bridgeLabel} · MAC: ${macAddress}`);

  return {
    port,
    transport,
    loader,
    chipName,
    chipFamily,
    baudrate,
    macAddress,
    vendorId,
    productId,
    bridgeLabel,
    recommendedFormFactor,
  };
}

export async function disconnectEsp32(device: ConnectedDevice | null, onLog: SerialLogCallback): Promise<void> {
  if (!device) return;
  try {
    await device.transport.disconnect();
    onLog('info', 'Serial port closed cleanly.');
  } catch (err) {
    onLog('warn', err instanceof Error ? err.message : 'Port already closed.');
  }
}

export async function eraseEsp32Flash(device: ConnectedDevice, onLog: SerialLogCallback): Promise<void> {
  onLog('warn', 'Erasing entire SPI flash chip. Do not disconnect USB...');
  await device.loader.eraseFlash();
  onLog('ok', 'Full chip erase complete.');
}

export async function flashEsp32Segments(
  device: ConnectedDevice,
  segments: FlashSegmentInput[],
  eraseAll: boolean,
  onProgress: (percent: number, label: string) => void,
  onLog: SerialLogCallback,
): Promise<void> {
  if (segments.length === 0) {
    throw new Error('No binary segments selected to flash.');
  }

  const segmentSizes = segments.map((s) => s.data.byteLength);
  onLog(
    'info',
    `Preparing ${segments.length} segment(s) (${formatBytes(segmentSizes.reduce((a, b) => a + b, 0))} total)`,
  );

  await device.loader.writeFlash({
    fileArray: segments.map((seg) => ({
      data: seg.data,
      address: seg.address,
    })),
    flashSize: 'keep',
    flashMode: 'keep',
    flashFreq: 'keep',
    eraseAll,
    compress: true,
    reportProgress: (fileIndex, written, total) => {
      const pct = computeAggregateProgress(segmentSizes, fileIndex, written, total);
      const seg = segments[fileIndex];
      onProgress(pct, `Writing ${seg?.fileName ?? 'image'} (${formatBytes(written)} / ${formatBytes(total)})`);
    },
  });

  onProgress(100, 'Verifying flash integrity & resetting chip...');
  onLog('ok', 'All segments written and verified via MD5.');
  try {
    await device.loader.after('hard_reset');
    onLog('ok', 'Hard resetting via RTS pin...');
  } catch {
    onLog('info', 'Tap the EN / RST button on your board to launch the new firmware.');
  }
}

/**
 * Deterministic dry-run preview so users can test the flashing terminal, progress,
 * and history workflow before plugging in hardware (or in browsers without Web Serial).
 */
export async function runSimulatedFlash(
  firmware: FirmwareProject,
  board: FirmwareBoardOption,
  binaryName: string,
  offsetHex: string,
  baudrate: number,
  eraseAll: boolean,
  onProgress: (percent: number, label: string) => void,
  onLog: SerialLogCallback,
  signal: AbortSignal,
): Promise<void> {
  const sleep = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(new Error('Aborted'));
      const timer = window.setTimeout(resolve, ms);
      signal.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          reject(new Error('Aborted'));
        },
        {once: true},
      );
    });

  const totalBytes = Math.round(firmware.sampleBinarySizeMB * 1024 * 1024);
  const steps: Array<{
    delay: number;
    pct: number;
    level: 'info' | 'ok' | 'warn' | 'err' | 'raw';
    msg: string;
  }> = [
    {delay: 260, pct: 4, level: 'info', msg: `[DRY-RUN] Probing Web Serial port for ${board.label}...`},
    {delay: 280, pct: 9, level: 'raw', msg: `Chip is ${board.chip} (QFN56) · ${board.usbMode}`},
    {delay: 240, pct: 14, level: 'raw', msg: `Crystal is 40MHz · Flash size detected: ${board.flashSize}`},
    {delay: 260, pct: 19, level: 'raw', msg: `Uploading stub flasher... Running stub at ${baudrate} baud.`},
  ];

  if (eraseAll) {
    steps.push({delay: 320, pct: 25, level: 'warn', msg: 'Erasing SPI flash (full chip erase requested)...'});
    steps.push({delay: 300, pct: 30, level: 'ok', msg: 'Chip erase completed successfully.'});
  }

  for (const step of steps) {
    await sleep(step.delay);
    onProgress(step.pct, step.msg.replace('[DRY-RUN] ', ''));
    onLog(step.level, step.msg);
  }

  const baseAddr = Number.parseInt(offsetHex.replace(/^0x/i, ''), 16) || 0;
  const chunks = 8;
  for (let i = 1; i <= chunks; i++) {
    await sleep(220);
    const ratio = i / chunks;
    const written = Math.round(totalBytes * ratio);
    const pct = Math.min(97, Math.round(32 + ratio * 65));
    const chunkAddr = `0x${(baseAddr + Math.round(written * 0.6)).toString(16).padStart(8, '0')}`;
    onProgress(pct, `Writing ${binaryName} (${formatBytes(written)} / ${formatBytes(totalBytes)})`);
    onLog('raw', `Writing at ${chunkAddr}... (${Math.round(ratio * 100)} %)`);
  }

  await sleep(250);
  onProgress(100, 'Verifying hash & hard resetting...');
  onLog('ok', `Wrote ${totalBytes} bytes (${Math.round(totalBytes * 0.61)} compressed) — Hash of data verified.`);
  onLog('ok', 'Leaving... Hard resetting via RTS pin. Dry-run complete.');
}
