import type {FirmwareBoardOption, ReleaseAsset} from '../types/firmware';

/**
 * Parses a hex flash offset string such as "0x0", "0x10000", or "1000".
 * Returns a non-negative integer byte address or null if invalid or unaligned.
 */
export function parseFlashOffset(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().startsWith('0x') ? trimmed.slice(2) : trimmed;
  if (!/^[0-9a-f]+$/i.test(normalized)) return null;
  const value = Number.parseInt(normalized, 16);
  if (!Number.isSafeInteger(value) || value < 0 || value > 0x10000000) return null;
  return value;
}

export function formatHexOffset(value: number): string {
  return `0x${value.toString(16)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0.0s';
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

/**
 * Validates that a flash offset sits on a 4096-byte flash sector boundary,
 * which is required by Espressif ROM/stub flash routines.
 */
export function validateFlashOffset(raw: string): {ok: true; address: number} | {ok: false; message: string} {
  const parsed = parseFlashOffset(raw);
  if (parsed === null) {
    return {ok: false, message: 'Enter a valid hexadecimal address like 0x0 or 0x10000.'};
  }
  if (parsed % 0x1000 !== 0) {
    return {ok: false, message: 'Flash offset must be 4KB sector-aligned (multiple of 0x1000).'};
  }
  return {ok: true, address: parsed};
}

/**
 * Picks the best-matching binary asset from a GitHub release list for a given board.
 */
export function matchReleaseAsset(
  assets: ReleaseAsset[],
  board: FirmwareBoardOption,
): ReleaseAsset | null {
  const bins = assets.filter((asset) => asset.isBinary);
  if (bins.length === 0) return null;

  const isHelperBin = (name: string) =>
    /(?:^|[-_])(bootloader|partitions?|boot_app0|otadata)(?:[-_.]|$)/i.test(name);

  const primaryBins = bins.filter((asset) => !isHelperBin(asset.name));
  const pool = primaryBins.length > 0 ? primaryBins : bins;

  const exactMerged = pool.find(
    (asset) => board.assetHint.test(asset.name) && /merged|factory|full/i.test(asset.name),
  );
  if (exactMerged) return exactMerged;

  const exact = pool.find((asset) => board.assetHint.test(asset.name));
  if (exact) return exact;

  const merged = pool.find((asset) => /merged|factory|full/i.test(asset.name));
  if (merged) return merged;

  // Fallback to largest primary binary
  return [...pool].sort((a, b) => b.size - a.size)[0];
}

/**
 * Computes aggregate progress (0-100) across multiple binary segments.
 */
export function computeAggregateProgress(
  segmentSizes: number[],
  activeIndex: number,
  activeWritten: number,
  activeTotal: number,
): number {
  const totalSum = segmentSizes.reduce((acc, s) => acc + Math.max(0, s), 0);
  if (totalSum <= 0) {
    return activeTotal > 0 ? Math.min(100, Math.round((activeWritten / activeTotal) * 100)) : 0;
  }
  let completed = 0;
  for (let i = 0; i < Math.min(activeIndex, segmentSizes.length); i++) {
    completed += Math.max(0, segmentSizes[i]);
  }
  const currentRatio = activeTotal > 0 ? Math.min(1, activeWritten / activeTotal) : 0;
  const activeWeight = segmentSizes[activeIndex] ?? activeTotal;
  const raw = ((completed + currentRatio * activeWeight) / totalSum) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function makeTimestamp(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function detectChipFromName(rawName: string): string {
  const upper = rawName.toUpperCase();
  const candidates = ['ESP32-S3', 'ESP32-C6', 'ESP32-C5', 'ESP32-C3', 'ESP32-S2', 'ESP32-H2', 'ESP32-P4', 'ESP32'];
  return candidates.find((c) => upper.includes(c)) ?? rawName;
}

export function getUsbBridgeLabel(vendorId: number | undefined | null): string {
  switch (vendorId) {
    case 0x303a:
      return 'Espressif Native USB-JTAG';
    case 0x10c4:
      return 'Silicon Labs CP210x UART';
    case 0x1a86:
      return 'WCH CH340 / CH343 / CH9102';
    case 0x0403:
      return 'FTDI USB-UART';
    default:
      return vendorId ? `USB Serial (0x${vendorId.toString(16).toUpperCase()})` : 'Unknown USB Serial';
  }
}

export function inferFormFactorFromChip(chipName: string): 'devkit-s3' | 'xiao-c6' | 'classic-wroom' {
  const upper = chipName.toUpperCase();
  if (upper.includes('C6') || upper.includes('C5') || upper.includes('C3') || upper.includes('H2')) {
    return 'xiao-c6';
  }
  if (upper.includes('S3') || upper.includes('S2') || upper.includes('P4')) {
    return 'devkit-s3';
  }
  return 'classic-wroom';
}

export interface ChipHardwareProfile {
  wifiSpec: string;
  bluetoothSpec: string;
  cpuSpec: string;
  typicalFlash: string;
  typicalPsram: string;
  builder: string;
  defaultMethod: 'boot-en' | 'native-usb-auto' | 'ftdi-cam-jumper';
}

export function getChipHardwareProfile(chipName: string): ChipHardwareProfile {
  const upper = chipName.toUpperCase();
  if (upper.includes('C6')) {
    return {
      wifiSpec: 'Wi-Fi 6 (802.11ax, 2.4 GHz) + Thread/Zigbee',
      bluetoothSpec: 'BLE 5.3 LE Mesh',
      cpuSpec: 'RISC-V 32-bit Single-Core @ 160 MHz',
      typicalFlash: '4 MB SPI Flash',
      typicalPsram: 'None (512 KB HP SRAM)',
      builder: 'Espressif Systems',
      defaultMethod: 'native-usb-auto',
    };
  }
  if (upper.includes('C5')) {
    return {
      wifiSpec: 'Wi-Fi 6 Dual-Band (2.4 GHz & 5 GHz)',
      bluetoothSpec: 'BLE 5.0 + Zigbee/Thread',
      cpuSpec: 'RISC-V 32-bit Single-Core @ 240 MHz',
      typicalFlash: '4 MB SPI Flash',
      typicalPsram: '4 MB PSRAM (optional)',
      builder: 'Espressif Systems',
      defaultMethod: 'native-usb-auto',
    };
  }
  if (upper.includes('C3')) {
    return {
      wifiSpec: 'Wi-Fi 4 (802.11 b/g/n, 2.4 GHz)',
      bluetoothSpec: 'BLE 5.0 LE',
      cpuSpec: 'RISC-V 32-bit Single-Core @ 160 MHz',
      typicalFlash: '4 MB SPI Flash',
      typicalPsram: 'None (400 KB SRAM)',
      builder: 'Espressif Systems',
      defaultMethod: 'native-usb-auto',
    };
  }
  if (upper.includes('S3')) {
    return {
      wifiSpec: 'Wi-Fi 4 (802.11 b/g/n, 2.4 GHz)',
      bluetoothSpec: 'BLE 5.0 LE + Mesh',
      cpuSpec: 'Xtensa LX7 Dual-Core @ 240 MHz',
      typicalFlash: '8 MB – 16 MB SPI Flash',
      typicalPsram: '2 MB – 8 MB Octal PSRAM',
      builder: 'Espressif Systems',
      defaultMethod: 'boot-en',
    };
  }
  if (upper.includes('S2')) {
    return {
      wifiSpec: 'Wi-Fi 4 (802.11 b/g/n, 2.4 GHz)',
      bluetoothSpec: 'None (Wi-Fi only)',
      cpuSpec: 'Xtensa LX7 Single-Core @ 240 MHz',
      typicalFlash: '4 MB SPI Flash',
      typicalPsram: '2 MB PSRAM',
      builder: 'Espressif Systems',
      defaultMethod: 'boot-en',
    };
  }
  if (upper.includes('CAM')) {
    return {
      wifiSpec: 'Wi-Fi 4 (802.11 b/g/n, 2.4 GHz)',
      bluetoothSpec: 'BT 4.2 BR/EDR + BLE',
      cpuSpec: 'Xtensa LX6 Dual-Core @ 240 MHz',
      typicalFlash: '4 MB SPI Flash',
      typicalPsram: '4 MB External PSRAM',
      builder: 'AI-Thinker',
      defaultMethod: 'ftdi-cam-jumper',
    };
  }
  if (upper.includes('P4')) {
    return {
      wifiSpec: 'External C6 Co-Processor',
      bluetoothSpec: 'External C6 Co-Processor',
      cpuSpec: 'RISC-V Dual-Core @ 400 MHz',
      typicalFlash: '16 MB SPI Flash',
      typicalPsram: '32 MB PSRAM',
      builder: 'Espressif Systems',
      defaultMethod: 'boot-en',
    };
  }
  return {
    wifiSpec: 'Wi-Fi 4 (802.11 b/g/n, 2.4 GHz)',
    bluetoothSpec: 'BT 4.2 Classic + BLE',
    cpuSpec: 'Xtensa LX6 Dual-Core @ 240 MHz',
    typicalFlash: '4 MB SPI Flash',
    typicalPsram: 'None (520 KB SRAM)',
    builder: 'Espressif Systems',
    defaultMethod: 'boot-en',
  };
}

export type InstallStageIndex = 0 | 1 | 2 | 3 | 4;

export interface InstallStageMeta {
  index: InstallStageIndex;
  label: string;
  code: string;
  detail: string;
}

export const INSTALL_STAGES: InstallStageMeta[] = [
  {index: 0, label: 'USB Link', code: 'SYNC', detail: 'Handshake with USB serial bridge'},
  {index: 1, label: 'Boot Mode', code: 'IO0', detail: 'Enter ROM download mode'},
  {index: 2, label: 'Stub & Erase', code: 'STUB', detail: 'Upload flasher stub & prepare sectors'},
  {index: 3, label: 'Write Flash', code: 'WRITE', detail: 'Stream compressed firmware blocks'},
  {index: 4, label: 'Verify & Reboot', code: 'BOOT', detail: 'Check MD5 hash & reset chip'},
];

export function computeInstallStage(
  progress: number,
  isFlashing: boolean,
  hasCompleted: boolean,
): InstallStageIndex {
  if (hasCompleted || progress >= 100) return 4;
  if (!isFlashing && progress === 0) return 0;
  if (progress < 12) return 0;
  if (progress < 22) return 1;
  if (progress < 32) return 2;
  if (progress < 98) return 3;
  return 4;
}

export function getMethodShortLabel(
  method: 'boot-en' | 'hold-g0-plug' | 'encoder-rst' | 'trackpad-rst' | 'jumper-g0-gnd' | 'ftdi-cam-jumper' | 'native-usb-auto',
): string {
  switch (method) {
    case 'ftdi-cam-jumper':
      return 'FTDI + IO0 Jumper';
    case 'jumper-g0-gnd':
      return 'GND↔G0 Jumper';
    case 'hold-g0-plug':
      return 'Hold G0 + USB';
    case 'encoder-rst':
      return 'Encoder + RST';
    case 'trackpad-rst':
      return 'Trackpad + RST';
    case 'native-usb-auto':
      return 'Native USB Auto';
    case 'boot-en':
    default:
      return 'BOOT + EN Buttons';
  }
}
