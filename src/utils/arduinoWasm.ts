// SPDX-License-Identifier: Apache-2.0
// Step 5: arduino-wasm board pack catalog, mobile size guard, GPL source offer metadata,
// and honest in-browser Arduino C++ sketch check / static pack loader.

export type ArduinoWasmTarget = 'esp32' | 'esp32s3' | 'esp32c3' | 'esp32c6' | 'esp8266';

export interface ArduinoBoardPackInfo {
  target: ArduinoWasmTarget;
  label: string;
  fqbn: string;
  packPath: string;
  estimatedDownloadMb: number;
  toolchainLicense: string;
  sourceOfferUrl: string;
  notes: string;
}

export const ARDUINO_WASM_PACKS: ArduinoBoardPackInfo[] = [
  {
    target: 'esp32c3',
    label: 'ESP32-C3 (RISC-V)',
    fqbn: 'esp32:esp32:esp32c3',
    packPath: '/arduino-wasm/esp32c3',
    estimatedDownloadMb: 42,
    toolchainLicense: 'MIT (arduino-wasm) · GPL-3.0 (riscv32-esp-elf GCC/binutils)',
    sourceOfferUrl: 'https://github.com/espressif/crosstool-NG',
    notes: 'Smallest ESP32 pack for browser testing; check mobile data size before downloading.',
  },
  {
    target: 'esp32',
    label: 'ESP32 (Xtensa)',
    fqbn: 'esp32:esp32:esp32',
    packPath: '/arduino-wasm/esp32',
    estimatedDownloadMb: 48,
    toolchainLicense: 'MIT (arduino-wasm) · GPL-3.0 (xtensa-esp32-elf GCC/binutils)',
    sourceOfferUrl: 'https://github.com/espressif/crosstool-NG',
    notes: 'Classic WROOM/WROVER DevKit pack built with PlatformIO + Docker toolchain.',
  },
  {
    target: 'esp32s3',
    label: 'ESP32-S3 (Xtensa)',
    fqbn: 'esp32:esp32:esp32s3',
    packPath: '/arduino-wasm/esp32s3',
    estimatedDownloadMb: 51,
    toolchainLicense: 'MIT (arduino-wasm) · GPL-3.0 (xtensa-esp32s3-elf GCC/binutils)',
    sourceOfferUrl: 'https://github.com/espressif/crosstool-NG',
    notes: 'Covers DevKitC-1, XIAO S3, and Cardputer/display boards.',
  },
  {
    target: 'esp32c6',
    label: 'ESP32-C6 (RISC-V)',
    fqbn: 'esp32:esp32:esp32c6',
    packPath: '/arduino-wasm/esp32c6',
    estimatedDownloadMb: 44,
    toolchainLicense: 'MIT (arduino-wasm) · GPL-3.0 (riscv32-esp-elf GCC/binutils)',
    sourceOfferUrl: 'https://github.com/espressif/crosstool-NG',
    notes: 'Wi-Fi 6 / Zigbee / Thread RISC-V target.',
  },
  {
    target: 'esp8266',
    label: 'ESP8266 (Xtensa)',
    fqbn: 'esp8266:esp8266:nodemcuv2',
    packPath: '/arduino-wasm/esp8266',
    estimatedDownloadMb: 28,
    toolchainLicense: 'MIT (arduino-wasm) · GPL-3.0 (xtensa-lx106-elf GCC/binutils)',
    sourceOfferUrl: 'https://github.com/earlephilhower/esp-quick-toolchain',
    notes: 'Lightest static board pack.',
  },
];

export const UNSUPPORTED_ARDUINO_WASM_CHIPS = ['esp32s2', 'esp32h2', 'esp32p4'] as const;

export interface SketchCheckResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
  detectedPins: number[];
  hasSetup: boolean;
  hasLoop: boolean;
  packHosted: boolean;
  packStatusMessage: string;
}

/**
 * Checks whether a target chip is covered by arduino-wasm packs.
 */
export function getArduinoPackForChip(chip: string): ArduinoBoardPackInfo | null {
  return ARDUINO_WASM_PACKS.find((p) => p.target === chip.toLowerCase()) ?? null;
}

/**
 * Estimates whether downloading the board pack should warn mobile visitors.
 */
export function shouldWarnPhoneDownload(estimatedMb: number, isNarrowViewport: boolean): boolean {
  return isNarrowViewport && estimatedMb >= 20;
}

/**
 * Validates basic Arduino sketch structure in-browser (setup/loop, braces, pin usage)
 * without claiming to have produced a real GCC binary unless a static pack is hosted.
 */
export function checkArduinoSketch(source: string): SketchCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const hasSetup = /\bvoid\s+setup\s*\(\s*\)/.test(source);
  const hasLoop = /\bvoid\s+loop\s*\(\s*\)/.test(source);

  if (!hasSetup) errors.push('Missing void setup() function.');
  if (!hasLoop) errors.push('Missing void loop() function.');

  let braceBalance = 0;
  for (const ch of source) {
    if (ch === '{') braceBalance += 1;
    else if (ch === '}') braceBalance -= 1;
  }
  if (braceBalance !== 0) {
    errors.push(`Unbalanced curly braces (delta ${braceBalance}).`);
  }

  const pinMatches = Array.from(source.matchAll(/\b(?:pinMode|digitalWrite|digitalRead|tone)\s*\(\s*([A-Za-z_]\w*|\d+)/g));
  const constPins = new Map<string, number>();
  for (const m of source.matchAll(/const\s+int\s+([A-Za-z_]\w*)\s*=\s*(\d+)/g)) {
    constPins.set(m[1], Number(m[2]));
  }
  const detectedPins = Array.from(
    new Set(
      pinMatches
        .map((m) => (constPins.has(m[1]) ? constPins.get(m[1])! : Number(m[1])))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 48),
    ),
  );

  if (/delay\s*\(\s*\d{4,}\s*\)/.test(source)) {
    warnings.push('Long delay() detected — consider millis() timing for responsive button reads.');
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    detectedPins,
    hasSetup,
    hasLoop,
    packHosted: false,
    packStatusMessage:
      'Static arduino-wasm board pack not yet hosted at /arduino-wasm/<target>/manifest.json. Build once with PlatformIO + Docker toolchain and publish each pack’s licenses.json source offer.',
  };
}

/**
 * Probes the local server for a hosted static arduino-wasm board pack and its GPL licenses.json.
 */
export async function probeArduinoWasmPack(target: ArduinoWasmTarget): Promise<{
  available: boolean;
  manifest?: Record<string, unknown>;
  licenses?: Record<string, unknown>;
  error?: string;
}> {
  const pack = getArduinoPackForChip(target);
  if (!pack) {
    return {available: false, error: `${target} is not supported by arduino-wasm.`};
  }
  try {
    const res = await fetch(`${pack.packPath}/manifest.json`, {cache: 'no-store'});
    if (!res.ok) {
      return {
        available: false,
        error: `No static pack at ${pack.packPath}/manifest.json (HTTP ${res.status}).`,
      };
    }
    const manifest = (await res.json()) as Record<string, unknown>;
    let licenses: Record<string, unknown> | undefined;
    try {
      const licRes = await fetch(`${pack.packPath}/licenses.json`, {cache: 'no-store'});
      if (licRes.ok) {
        licenses = (await licRes.json()) as Record<string, unknown>;
      }
    } catch {
      // Optional during probe
    }
    return {available: true, manifest, licenses};
  } catch {
    return {
      available: false,
      error: `Could not reach ${pack.packPath}/manifest.json.`,
    };
  }
}
