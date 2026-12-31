# Contributing to ESPHub

Thanks for helping make ESPHub more accurate, safer, and easier to use! You can contribute **hardware definitions**, **firmware repositories**, **Studio projects**, **game levels**, or **application code & tests**.

---

## Table of Contents

- [Quick Setup](#quick-setup)
- [1. Add a Board, Module, Sensor, or Relay](#1-add-a-board-module-sensor-or-relay)
- [2. Submit a Firmware Repository](#2-submit-a-firmware-repository)
- [3. Share a Studio Project Folder](#3-share-a-studio-project-folder)
- [4. Contribute Code, Tests, or Game Levels](#4-contribute-code-tests-or-game-levels)
- [Automated Checks (CI)](#automated-checks-ci)
- [Pull Request Checklist](#pull-request-checklist)

---

## Quick Setup

```bash
git clone https://github.com/raaaas/esp-hub.git
cd esp-hub
npm install
npm test
npm run validate:submissions
```

---

## 1. Add a Board, Module, Sensor, or Relay

Anyone can submit datasheet-accurate hardware via a **Pull Request** (preferred) or the **[Submit Hardware Issue Form](./.github/ISSUE_TEMPLATE/submit-hardware.yml)**.

### Fast path (recommended)
1. Open ESPHub and go to **Studio → Parts & Pinouts → Datasheet Parser**.
2. Paste a pin table or upload a `.txt`, `.md`, `.csv`, or text-based `.pdf` datasheet.
3. Verify the extracted pin numbers, roles, voltages, bus, I2C addresses, and detected **Output Data** fields.
4. Click **Copy GitHub JSON**.
5. Save the file using the path convention below:

| Part Type | File Path | Starter Template |
| --- | --- | --- |
| ESP32 Dev Board | `hardware/boards/<id>.json` | `hardware/templates/board.template.json` |
| RF / RFID / Display / Storage | `hardware/modules/<id>.json` | `hardware/templates/module.template.json` |
| Sensor (I2C / SPI / 1-Wire / Analog) | `hardware/modules/<id>.json` | `hardware/templates/sensor.template.json` |
| Relay / Actuator | `hardware/modules/<id>.json` | `hardware/templates/relay.template.json` |

### Accuracy & Safety Rules (enforced by CI)
- **`id` format**: lowercase alphanumeric with hyphens only (e.g. `cc1101-433`, `esp32-s3-devkitc`). Must match the filename (`<id>.json`) and be unique.
- **Official references**: `datasheetUrl` and `referenceUrl` / `pinoutRefUrl` **must** use `https://` and point to real datasheets or authoritative wiring guides.
- **3.3V-only modules**: Set `"fiveVoltTolerant": false` and include a clear `warnings` entry stating that 5V damages the chip.
- **5V logic outputs**: Mark high-voltage logic pins clearly (e.g. `"voltage": "5V!"`) and add a voltage-divider warning for ESP32 GPIOs.
- **Relay / actuator modules**: Include an explicit mains high-voltage safety warning in `warnings`.
- **Boards**: Keep `leftPins` and `rightPins` in exact top-to-bottom silkscreen order with accurate `strapping` and `inputOnly` flags.
- **Live Data Debugger outputs** *(optional but encouraged)*: Add `dataOutputs` entries so Studio can auto-generate sample code and animate realistic packets on the exact jumper wires.

### Verify locally before opening a PR

```bash
npm run validate:submissions
npm test
```

---

## 2. Submit a Firmware Repository

- Use the **[Submit Firmware Issue Form](./.github/ISSUE_TEMPLATE/submit-firmware.yml)**, *or*
- Open the **Add Project** tab in the running app, *or*
- Propose an entry matching the schema validated in `data/hub-store.json` (unique `id`/`slug`, valid `owner/repo`, supported chips, and an honest summary including what it is **not**).

---

## 3. Share a Studio Project Folder

Community Studio projects follow a portable folder layout:

```text
my-project/
├── esphub.json   # name, chip, parts, wiring, formatVersion, optional remixedFrom
├── main.py       # MicroPython (or sketch.ino for Arduino C++)
├── replay.json   # optional deterministic input/output recording
└── README.md     # wiring summary & usage instructions
```

---

## 4. Contribute Code, Tests, or Game Levels

1. Create a focused feature or fix branch:
   ```bash
   git checkout -b feat/my-improvement
   ```
2. Keep changes minimal and well-typed (TypeScript strict mode, Tailwind CSS utility classes, no inline styles).
3. Add or update unit tests alongside pure utilities in `src/utils/*.test.ts` using Node's built-in `node:test` runner.
4. Run all verification checks locally:
   ```bash
   npm run lint
   npm test
   npm run validate:submissions
   npm run build
   ```
5. Open a Pull Request and complete the checklist in the PR template.

---

## Automated Checks (CI)

Every push to `main` and every Pull Request triggers `.github/workflows/ci.yml`, which runs:

1. `npm run lint` — TypeScript check (`tsc --noEmit`)
2. `npm test` — unit tests + `submissionValidation.test.ts`
3. `npm run validate:submissions` — validates every JSON file in `hardware/templates/`, `hardware/boards/`, `hardware/modules/`, and `data/hub-store.json`
4. `npm run build` — production Vite build

If a check fails, the log prints the exact file and field that needs attention.

---

## Pull Request Checklist

- [ ] Changes stay focused on a single feature, fix, or hardware submission
- [ ] Hardware JSON files include verified `https://` datasheet & reference links
- [ ] Safety warnings are included for 3.3V-only chips, 5V logic outputs, and relays
- [ ] `npm run lint`, `npm test`, `npm run validate:submissions`, and `npm run build` all pass
- [ ] UI changes include before/after screenshots or a short description
- [ ] No secrets, tokens, or personal credentials are committed
