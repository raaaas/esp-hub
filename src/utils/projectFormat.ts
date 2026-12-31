// SPDX-License-Identifier: Apache-2.0
// ESPHub project folder format, stateless # hash sharing, and starter templates.
// Format: esphub.json, main.py, replay.json (optional), README.md.

import LZString from 'lz-string';
import type {EspChipTarget} from './espEmuBridge';
import type {ReplayInputEvent, GpioEvent, SerialEvent, BuzzerEvent} from './micropythonSim';

export const PROJECT_FORMAT_VERSION = 1;
export const MAX_SHARE_HASH_CHARS = 32_000;

export type ProjectLanguage = 'micropython' | 'cpp';

export interface ProjectPart {
  id: string;
  kind: 'led' | 'button' | 'buzzer' | 'rgb-led';
  label: string;
  pin: number;
  color?: string;
}

export interface ProjectWiring {
  from: string;
  to: string;
}

export interface ReplayFile {
  projectVersion: string;
  chip: EspChipTarget;
  emulatorVersion: string;
  deterministic: boolean;
  mode: 'inputs-only' | 'full-recording';
  durationMs: number;
  totalCycles: number;
  inputs: ReplayInputEvent[];
  outputs?: {
    gpioLog: GpioEvent[];
    buzzerLog: BuzzerEvent[];
    serialLog: SerialEvent[];
  };
  title?: string;
  codeSnapshot?: string;
}

export interface EsphubManifest {
  formatVersion: number;
  id: string;
  name: string;
  version: string;
  chip: EspChipTarget;
  language: ProjectLanguage;
  description: string;
  author: string;
  parts: ProjectPart[];
  wiring: ProjectWiring[];
  remixedFrom?: string;
  license: string;
}

export interface ProjectBundle {
  manifest: EsphubManifest;
  code: string;
  readme: string;
  replay?: ReplayFile | null;
}

export interface ProjectFolderFiles {
  'esphub.json': string;
  'main.py'?: string;
  'sketch.ino'?: string;
  'replay.json'?: string;
  'README.md': string;
}

export const DEFAULT_PARTS: ProjectPart[] = [
  {id: 'led-main', kind: 'led', label: 'Status LED', pin: 8, color: '#28e5f5'},
  {id: 'btn-user', kind: 'button', label: 'User Button', pin: 9},
  {id: 'buz-main', kind: 'buzzer', label: 'Piezo Buzzer', pin: 4},
];

export const DEFAULT_MICROPYTHON_BLINK = `# ESP32-C3 MicroPython Blink + Button + Buzzer
from machine import Pin, PWM
import time

led = Pin(8, Pin.OUT)
btn = Pin(9, Pin.IN, Pin.PULL_UP)
buzzer = PWM(Pin(4), freq=880, duty=0)

print("Booted ESP32-C3 MicroPython sketch")

for i in range(8):
    pressed = btn.value() == 0
    if pressed:
        led.on()
        buzzer.freq(1040)
        buzzer.duty(512)
        print(f"[{time.ticks_ms()}ms] Button pressed! LED ON + tone")
        time.sleep_ms(220)
        buzzer.duty(0)
    else:
        led.value(i % 2 == 0)
        print(f"[{time.ticks_ms()}ms] tick {i} -> LED {led.value()}")
        time.sleep_ms(300)

led.off()
buzzer.duty(0)
print("Done — edit code and press Run (no reflash needed)")
`;

export const DEFAULT_ARDUINO_BLINK = `// ESP32-C3 Arduino Blink (Step 5: arduino-wasm target)
const int LED_PIN = 8;
const int BTN_PIN = 9;
const int BUZ_PIN = 4;

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BTN_PIN, INPUT_PULLUP);
  pinMode(BUZ_PIN, OUTPUT);
  Serial.println("ESP32-C3 Arduino sketch ready");
}

void loop() {
  bool pressed = digitalRead(BTN_PIN) == LOW;
  digitalWrite(LED_PIN, pressed ? HIGH : (millis() / 300) % 2);
  if (pressed) {
    tone(BUZ_PIN, 880, 120);
  }
  delay(150);
}
`;

export const STARTER_PROJECTS: ProjectBundle[] = [
  {
    manifest: {
      formatVersion: PROJECT_FORMAT_VERSION,
      id: 'c3-blink-button',
      name: 'C3 Blink & Button',
      version: '1.0.0',
      chip: 'esp32c3',
      language: 'micropython',
      description: 'Blink GPIO8, read the clickable button on GPIO9, and chirp the buzzer on GPIO4.',
      author: 'esphub',
      parts: DEFAULT_PARTS,
      wiring: [
        {from: 'GPIO8', to: 'led-main'},
        {from: 'GPIO9', to: 'btn-user'},
        {from: 'GPIO4', to: 'buz-main'},
      ],
      license: 'MIT',
    },
    code: DEFAULT_MICROPYTHON_BLINK,
    readme:
      'Blink starter for ESP32-C3. Click the User Button while running or inside a replay to switch the LED on and chirp the buzzer.',
  },
  {
    manifest: {
      formatVersion: PROJECT_FORMAT_VERSION,
      id: 'c3-sos-beacon',
      name: 'SOS Morse Beacon',
      version: '1.0.0',
      chip: 'esp32c3',
      language: 'micropython',
      description: 'Sends S-O-S pulses across GPIO8 LED and GPIO4 piezo buzzer.',
      author: 'esphub',
      parts: DEFAULT_PARTS,
      wiring: [
        {from: 'GPIO8', to: 'led-main'},
        {from: 'GPIO4', to: 'buz-main'},
      ],
      license: 'MIT',
    },
    code: `from machine import Pin, PWM
import time

led = Pin(8, Pin.OUT)
buzzer = PWM(Pin(4), freq=980, duty=0)

def pulse(ms):
    led.on()
    buzzer.duty(480)
    time.sleep_ms(ms)
    led.off()
    buzzer.duty(0)
    time.sleep_ms(120)

print("Sending SOS...")
for d in [140, 140, 140, 360, 360, 360, 140, 140, 140]:
    pulse(d)
print("SOS complete")
`,
    readme: 'Outputs a deterministic Morse code SOS pattern on GPIO8 and GPIO4.',
  },
  {
    manifest: {
      formatVersion: PROJECT_FORMAT_VERSION,
      id: 'c3-traffic-demo',
      name: 'Crosswalk Traffic Light',
      version: '1.0.0',
      chip: 'esp32c3',
      language: 'micropython',
      description: 'Sequences green, yellow, and red LEDs with a pedestrian button override.',
      author: 'esphub',
      parts: [
        {id: 'led-red', kind: 'led', label: 'Red LED', pin: 2, color: '#ff4d4f'},
        {id: 'led-yellow', kind: 'led', label: 'Yellow LED', pin: 3, color: '#facc15'},
        {id: 'led-green', kind: 'led', label: 'Green LED', pin: 8, color: '#4ade80'},
        {id: 'btn-walk', kind: 'button', label: 'Walk Button', pin: 9},
        {id: 'buz-main', kind: 'buzzer', label: 'Chirp Buzzer', pin: 4},
      ],
      wiring: [
        {from: 'GPIO2', to: 'led-red'},
        {from: 'GPIO3', to: 'led-yellow'},
        {from: 'GPIO8', to: 'led-green'},
        {from: 'GPIO9', to: 'btn-walk'},
      ],
      license: 'MIT',
    },
    code: `from machine import Pin
import time

red = Pin(2, Pin.OUT)
yellow = Pin(3, Pin.OUT)
green = Pin(8, Pin.OUT)
btn = Pin(9, Pin.IN, Pin.PULL_UP)

green.on()
print("GREEN")
time.sleep_ms(600)

if btn.value() == 0:
    print("Pedestrian button detected")

green.off()
yellow.on()
print("YELLOW")
time.sleep_ms(300)

yellow.off()
red.on()
print("RED")
time.sleep_ms(700)
red.off()
`,
    readme: 'Three-LED traffic light controller with pedestrian button support.',
  },
];

function sanitizeText(input: unknown, fallback: string, maxLen: number): string {
  if (typeof input !== 'string') return fallback;
  return input.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, maxLen) || fallback;
}

/**
 * Serializes a project into the canonical 4-file ESPHub GitHub CMS folder layout.
 */
export function buildProjectFolderFiles(bundle: ProjectBundle): ProjectFolderFiles {
  const mainFileName = bundle.manifest.language === 'cpp' ? 'sketch.ino' : 'main.py';
  const files: ProjectFolderFiles = {
    'esphub.json': JSON.stringify(bundle.manifest, null, 2),
    'README.md': bundle.readme,
  };
  files[mainFileName] = bundle.code;
  if (bundle.replay) {
    files['replay.json'] = JSON.stringify(bundle.replay, null, 2);
  }
  return files;
}

/**
 * Creates a remix clone carrying forward remixedFrom attribution.
 */
export function remixProject(source: ProjectBundle, newAuthor = 'community'): ProjectBundle {
  const baseSlug = source.manifest.id.replace(/[^a-z0-9-]/gi, '-').toLowerCase().slice(0, 32) || 'sketch';
  const suffix = Math.random().toString(36).slice(2, 6);
  return {
    manifest: {
      ...source.manifest,
      id: `${baseSlug}-remix-${suffix}`,
      name: `${source.manifest.name} (Remix)`,
      version: '0.1.0',
      author: sanitizeText(newAuthor, 'community', 40),
      remixedFrom: source.manifest.remixedFrom
        ? source.manifest.remixedFrom
        : `${source.manifest.author}/${source.manifest.id}@${source.manifest.version}`,
    },
    code: source.code,
    readme: `${source.readme}\n\nRemixed from ${source.manifest.author}/${source.manifest.id}.`,
    replay: source.replay ?? null,
  };
}

/**
 * Compresses a project into a stateless #project=... URL hash fragment.
 * Nothing is stored on any server.
 */
export function encodeProjectToHash(bundle: ProjectBundle): string {
  const payload = JSON.stringify(bundle);
  const compressed = LZString.compressToEncodedURIComponent(payload);
  return `#project=${compressed}`;
}

/**
 * Safely decodes and validates an untrusted #project=... URL hash fragment.
 * Treats all fields as plain text and rejects oversized payloads.
 */
export function decodeProjectFromHash(hash: string): ProjectBundle | null {
  if (!hash || !hash.startsWith('#project=')) return null;
  const encoded = hash.slice('#project='.length);
  if (!encoded || encoded.length > MAX_SHARE_HASH_CHARS) return null;
  try {
    const raw = LZString.decompressFromEncodedURIComponent(encoded);
    if (!raw || raw.length > 160_000) return null;
    const parsed = JSON.parse(raw) as Partial<ProjectBundle>;
    if (!parsed || typeof parsed !== 'object' || !parsed.manifest || typeof parsed.code !== 'string') {
      return null;
    }
    const m = parsed.manifest;
    const validChips = new Set([
      'esp32',
      'esp32s2',
      'esp32s3',
      'esp32c3',
      'esp32c5',
      'esp32c6',
      'esp32h2',
      'esp32p4',
    ]);
    const chip = validChips.has(m.chip) ? m.chip : 'esp32c3';
    const language: ProjectLanguage = m.language === 'cpp' ? 'cpp' : 'micropython';
    const parts: ProjectPart[] = Array.isArray(m.parts)
      ? m.parts.slice(0, 12).map((p, idx) => ({
          id: sanitizeText(p?.id, `part-${idx}`, 32),
          kind:
            p?.kind === 'button' || p?.kind === 'buzzer' || p?.kind === 'rgb-led'
              ? p.kind
              : 'led',
          label: sanitizeText(p?.label, `Part ${idx + 1}`, 40),
          pin: Number.isInteger(p?.pin) ? Math.max(0, Math.min(48, p.pin)) : 8,
          color: typeof p?.color === 'string' && /^#[0-9a-f]{3,6}$/i.test(p.color) ? p.color : undefined,
        }))
      : DEFAULT_PARTS;

    return {
      manifest: {
        formatVersion: PROJECT_FORMAT_VERSION,
        id: sanitizeText(m.id, 'shared-project', 64),
        name: sanitizeText(m.name, 'Shared Sketch', 64),
        version: sanitizeText(m.version, '1.0.0', 24),
        chip,
        language,
        description: sanitizeText(m.description, 'Shared ESPHub project.', 240),
        author: sanitizeText(m.author, 'shared', 40),
        parts,
        wiring: Array.isArray(m.wiring)
          ? m.wiring.slice(0, 24).map((w) => ({
              from: sanitizeText(w?.from, 'GPIO8', 24),
              to: sanitizeText(w?.to, 'part-0', 32),
            }))
          : [],
        remixedFrom:
          typeof m.remixedFrom === 'string' ? sanitizeText(m.remixedFrom, '', 120) || undefined : undefined,
        license: sanitizeText(m.license, 'MIT', 24),
      },
      code: parsed.code.slice(0, 80_000),
      readme: sanitizeText(parsed.readme, '', 8_000),
      replay: parsed.replay ?? null,
    };
  } catch {
    return null;
  }
}

export function encodeReplayToHash(replay: ReplayFile): string {
  return `#replay=${LZString.compressToEncodedURIComponent(JSON.stringify(replay))}`;
}

export function decodeReplayFromHash(hash: string): ReplayFile | null {
  if (!hash || !hash.startsWith('#replay=')) return null;
  const encoded = hash.slice('#replay='.length);
  if (!encoded || encoded.length > MAX_SHARE_HASH_CHARS) return null;
  try {
    const raw = LZString.decompressFromEncodedURIComponent(encoded);
    if (!raw || raw.length > 160_000) return null;
    const parsed = JSON.parse(raw) as Partial<ReplayFile>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.inputs)) return null;
    return {
      projectVersion: sanitizeText(parsed.projectVersion, '1.0.0', 24),
      chip: (parsed.chip ?? 'esp32c3') as EspChipTarget,
      emulatorVersion: sanitizeText(parsed.emulatorVersion, 'esphub-sim-1.0.0', 40),
      deterministic: Boolean(parsed.deterministic),
      mode: parsed.mode === 'full-recording' ? 'full-recording' : 'inputs-only',
      durationMs: Math.max(0, Number(parsed.durationMs) || 0),
      totalCycles: Math.max(0, Number(parsed.totalCycles) || 0),
      inputs: parsed.inputs.slice(0, 200),
      outputs: parsed.outputs,
      title: typeof parsed.title === 'string' ? sanitizeText(parsed.title, 'Replay', 64) : undefined,
      codeSnapshot: typeof parsed.codeSnapshot === 'string' ? parsed.codeSnapshot.slice(0, 80_000) : undefined,
    };
  } catch {
    return null;
  }
}
