<div align="center">

# ESPHub

**Write ESP32 code, wire real modules, watch data flow, flash over USB, share & remix — all in your browser.**

[![CI](https://img.shields.io/github/actions/workflow/status/raaaas/esp-hub/ci.yml?branch=main&label=CI&style=flat-square&color=28e5f5)](../../actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-4ade80?style=flat-square)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square)](./tsconfig.json)
[![Web Serial](https://img.shields.io/badge/Web_Serial-esptool--js-ff7a3d?style=flat-square)](#features)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-8df4ff?style=flat-square)](./CONTRIBUTING.md)

<br />

<img src="./docs/images/esphub-studio.png" alt="ESPHub Studio showing auto-synced MicroPython code, multi-module ESP32-C3 wiring with CC1101, RC522, and BME280, and the Live Data Debugger" width="100%" />

<p><em>ESPHub Studio — auto-synced MicroPython code, shared SPI/I2C wiring with locked board pins, animated packet beads, and the Live Data Debugger.</em></p>

</div>

---

## Features

### 1. ESPHub Studio — Code, Wire, Debug & Flash
- **CodeMirror 6 Editor**: Phone-friendly editor with MicroPython (`main.py`) and Arduino C++ (`sketch.ino`) syntax highlighting plus active debug-line gutter arrows (`▶`).
- **Live MicroPython Raw REPL**: Execute code over the built-in emulator or a real board over Web Serial using MicroPython's raw REPL (`Ctrl-A`, code, `Ctrl-D`) — edit and re-run with no reflashing.
- **Interactive On-Board Parts**: Clickable **LED**, **User Button**, and **Piezo Buzzer** with optional Web Audio tone output.
- **Multi-Module Datasheet-Accurate Wiring**: Attach multiple modules (e.g., `CC1101` + `RC522` + `BME280`) to a board while keeping board pins fixed and existing assignments locked. Shared SPI buses get unique CS pins automatically, I2C shares SDA/SCL with address-collision checks, and 3.3V vs 5V hazards are flagged immediately.
- **Free Zero-Key Datasheet Parser**: Paste a pin table or upload `.txt`, `.md`, `.csv`, or text-based `.pdf` datasheets to extract pin roles, voltages, buses, I2C addresses, and output data specs directly into reusable JSON.
- **Live Data Debugger**: Auto-syncs runnable sample code for every attached module, steps through the exact code line as packets travel along the exact SVG jumper wire, and provides interactive trigger buttons (e.g., *433MHz RX burst*, *Scan keyfob*, *Warm spike*).
- **Arduino C++ (`arduino-wasm`) Readiness**: Supports ESP32, S3, C3, C6, and ESP8266 board pack checks with mobile download warnings and GPL source-offer notices.

### 2. Firmware Network Hub & Web Serial Flasher
- Browse curated ESP32 firmware repositories with dossiers, chip filters, live GitHub star/fork stats, and clear **"What it is NOT"** scope callouts.
- Flash official releases straight from Chrome/Edge/Opera using **Web Serial** (`esptool-js`) with real-time progress and a live serial terminal.

<div align="center">
  <img src="./docs/images/esphub-network.png" alt="ESPHub Firmware Network Hub displaying Space Observatory dossier and Web Serial flasher" width="100%" />
</div>

### 3. GitHub as CMS — Share, Save, Publish & Remix
- **Zero-login sharing**: Compress project state directly into the URL fragment (`#project=...`). Nothing is stored on a server.
- **GitHub App Save & Publish**: Save project folders (`esphub.json`, `main.py`, optional `replay.json`, `README.md`) to your chosen repo and publish to the public data repository.
- **Remix Lineage**: Copy any project with `remixedFrom` attribution intact.
- **Hybrid Storage**: Public projects live in GitHub; votes, installs, and live metadata stay in SQLite on the server; unsaved drafts stay in your browser.

### 4. Replays & Hardware Games
- **Deterministic Replay Engine**: Records emulated cycle inputs (`#replay=...`), verifies identical serial + GPIO outputs on re-run, and gracefully falls back to recorded animation frames if runs diverge.
- **6 Built-in Hardware Challenges**:
  1. **Blink in time** — match a rhythm on GPIO
  2. **Traffic light** — sequence LEDs and button input with exact timing
  3. **Vault door** — send the right pulse pattern from a JSON level file
  4. **Ghost race** — beat a friend's replay in fewer emulated cycles
  5. **Escape room** — chain multi-stage hardware puzzles
  6. **Signal City** — pass messages between boards

---

## Quick Start

### Prerequisites
- **Node.js 22+**
- **Chromium-based browser** (Chrome, Edge, or Opera) for Web Serial hardware flashing

### Run locally

```bash
git clone https://github.com/raaaas/esp-hub.git
cd esp-hub
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000` (or `http://localhost:3000/?view=studio` to jump straight into Studio).

### Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Express + Vite dev server on port 3000 |
| `npm run build` | Build the production client bundle into `dist/` |
| `npm run start` | Run the production server (`tsx server.ts`) |
| `npm run lint` | Type-check the codebase (`tsc --noEmit`) |
| `npm test` | Run all unit & submission schema tests (`node:test`) |
| `npm run validate:submissions` | Validate all hardware JSON specs, templates, and `data/hub-store.json` |

### Environment variables

Copy `.env.example` to `.env` and configure only what you need (none are required to run Studio, the emulator, the Datasheet Parser, or tests locally):

| Variable | Purpose |
| --- | --- |
| `ESPDECK_API_KEY` | Optional API key for mutating `/api/v1/repos` |
| `GITHUB_TOKEN` | Optional token for higher GitHub API rate limits (5,000 req/hr vs 60/hr) |
| `GITHUB_DATA_REPO` | Target `owner/repo` for published community projects |
| `GITHUB_APP_ID` | Optional GitHub App ID for Studio Save & Publish |
| `GITHUB_CLIENT_ID` | Optional GitHub App OAuth Client ID |
| `GITHUB_CLIENT_SECRET` | Optional GitHub App OAuth Client Secret |
| `GEMINI_API_KEY` | Optional server-side key (not required for the free Datasheet Parser) |
| `APP_URL` | Hosted application URL for OAuth callbacks and metadata |

---

## Repository Layout

```text
.
├── .github/
│   ├── ISSUE_TEMPLATE/          # Structured forms for hardware, firmware, and bugs
│   ├── PULL_REQUEST_TEMPLATE.md # Review & safety checklist for PRs
│   └── workflows/
│       ├── ci.yml               # Typecheck, tests, submission validation & build
│       └── update-repo-stats.yml# Daily GitHub stars/forks refresh
├── data/                        # Hub catalog & cached GitHub stats
├── docs/images/                 # README screenshots
├── hardware/
│   ├── README.md                # Hardware library rules & safety requirements
│   └── templates/               # Canonical JSON templates (board, module, sensor, relay)
├── scripts/
│   ├── update-repo-stats.mjs    # Refresh GitHub repository metrics
│   └── validate-submissions.mjs # Automated PR validator for hardware & catalog JSON
├── src/
│   ├── components/              # Workbench, Board SVG, CodeMirror, Flasher, Games UI
│   ├── data/                    # Firmware catalog & authored dossiers
│   ├── server/                  # SQLite store, datasheet fetcher, SSR meta renderer
│   └── utils/                   # Codegen, wiring, parser, raw REPL, replay, & tests
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
└── LICENSE
```

---

## Contributing & Automated Submissions

We love community contributions — whether you're adding a verified board pinout, an RF/sensor/relay module, a firmware repository, or a new feature!

- **Add a board, sensor, module, or relay**:
  - Open **[Submit Hardware Issue Form](../../issues/new?template=submit-hardware.yml)**, *or*
  - Use **Studio → Parts & Pinouts → Datasheet Parser**, click **Copy GitHub JSON**, save it under `hardware/boards/<id>.json` or `hardware/modules/<id>.json`, and open a Pull Request.
- **Submit a firmware repository**:
  - Open **[Submit Firmware Issue Form](../../issues/new?template=submit-firmware.yml)**, or submit directly via the **Add Project** tab in the app.
- **Report a bug**:
  - Open **[Bug Report Issue Form](../../issues/new?template=bug-report.yml)**.

Every Pull Request is automatically checked by GitHub Actions (`.github/workflows/ci.yml`):
1. `npm run lint` (TypeScript strict check)
2. `npm test` (unit tests + schema tests against every JSON file in `hardware/`)
3. `npm run validate:submissions` (checks ID uniqueness, safe HTTPS links, 3.3V/5V & mains warnings, and pin tables)
4. `npm run build` (clean Vite production build)

Read the full walkthrough in **[CONTRIBUTING.md](./CONTRIBUTING.md)** and hardware rules in **[hardware/README.md](./hardware/README.md)**.

---

## Safety & Licensing

- **Untrusted code**: Shared `#project=` and `#replay=` links are treated as untrusted plain text — never executed as HTML. Always review code before clicking **Make it real**.
- **Hardware voltage safety**: 3.3V-only modules (e.g., CC1101, RC522, BME280) must never be powered from 5V. 5V sensors with 5V logic outputs (e.g., HC-SR04 `ECHO`) require a voltage divider.
- **Mains safety**: Relay modules controlling AC mains must be isolated inside an insulated enclosure.
- **Toolchain licenses**: `arduino-wasm` host code is MIT; GCC/binutils board packs are GPL — publish the source offer listed in each pack's `licenses.json`.
- **License**: ESPHub is released under the **[MIT License](./LICENSE)**.

---

## Security

Found a security vulnerability? Please review **[SECURITY.md](./SECURITY.md)** before opening a public issue.
