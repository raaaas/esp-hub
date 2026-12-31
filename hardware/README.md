# ESPHub Hardware Library — GitHub Contribution Guide

Anyone can add a datasheet-accurate **ESP32 board**, **RF/RFID module**, **sensor**, **display**, or **relay** by opening a Pull Request with one JSON file.

## Where files live

| Part type | Folder path | Template |
| --- | --- | --- |
| ESP32 Dev Board | `hardware/boards/<id>.json` | `hardware/templates/board.template.json` |
| RF / RFID / Display / Storage | `hardware/modules/<id>.json` | `hardware/templates/module.template.json` |
| Sensor (I2C / SPI / 1-Wire / Analog) | `hardware/modules/<id>.json` | `hardware/templates/sensor.template.json` |
| Relay / Actuator | `hardware/modules/<id>.json` | `hardware/templates/relay.template.json` |

## Rules for accurate, safe wiring

1. Always link an **official HTTPS datasheet** (`datasheetUrl`) and a **wiring reference** (`referenceUrl` / `pinoutRefUrl`).
2. Mark `fiveVoltTolerant: false` and include a clear warning for any **3.3V-only** chip (e.g., CC1101, RC522, BME280).
3. For 5V modules that output 5V logic (e.g., HC-SR04 `ECHO`), mark the pin voltage as `"5V!"` and warn users to add a resistor voltage divider.
4. For boards, list `leftPins` and `rightPins` in exact top-to-bottom silkscreen order with `strapping: true` and `inputOnly: true` flags matching the Espressif datasheet.
5. For relays, always include a mains high-voltage safety warning.

## Quick start

Open **Studio → Parts & Pinouts → Datasheet Parser**, paste a datasheet pin table (or upload a `.txt`, `.md`, `.csv`, or text-based `.pdf`), review the extracted JSON, and click **Copy GitHub JSON**.
