// SPDX-License-Identifier: Apache-2.0
// Free, zero-API-key datasheet parser: extracts pinouts, voltage limits, bus interfaces,
// I2C addresses, and safety warnings from pasted datasheet text, Markdown/CSV/aligned tables,
// or extracted PDF text streams.

import type {
  AnyHardwareSpec,
  BoardSpec,
  DataOutputSpec,
  HardwareKind,
  ModuleBus,
  ModuleSpec,
  PinRole,
  PinSpec,
} from './hardwareCatalog';
import {isSafeHttpUrl} from './hardwareCatalog';

export interface DatasheetParseResult {
  spec: AnyHardwareSpec;
  confidence: 'high' | 'medium' | 'low';
  extractedPinCount: number;
  notes: string[];
}

export interface ParseDatasheetOptions {
  kindHint?: HardwareKind;
  nameHint?: string;
  sourceUrl?: string;
}

const PIN_NAME_TOKEN_RE = /^(?:VCC|VDD|VBUS|VIN|3V3|3\.3V|5V|GND|VSS|SCK|SCLK|CLK|MOSI|SI|SDI|MISO|SO|SDO|CSN|CS|SS|NSS|SDA|SCL|TXD?|RXD?|RST|RESET|EN|CE|IRQ|INT|GDO[0-2]|DIO[0-5]|DATA|DQ|TRIG|ECHO|DIN|DOUT|IN[1-8]?|OUT[1-8]?|AD0|ADC\d?|A\d|D\d+|GPIO\d+|GP\d+|IO\d+|P\d+|NC|SPICLK|PWM\d?|VP|VN|TX|RX)$/i;

export function inferPinRoles(name: string, description = ''): PinRole[] {
  const n = name.toUpperCase();
  const d = description.toUpperCase();
  const roles = new Set<PinRole>();

  if (/^(GND|VSS|COM|AGND|DGND)$/.test(n) || /\bGROUND\b/.test(d)) roles.add('ground');
  else if (/^(VCC|VDD|VBUS|VIN|3V3|3\.3V|5V|VBAT|JD-VCC)$/.test(n) || /\b(POWER|SUPPLY VOLTAGE)\b/.test(d)) roles.add('power');
  else if (/^(NC|N\.C\.|DNC)$/.test(n) || /NO CONNECTION|NOT CONNECTED/.test(d)) roles.add('nc');

  if (/^(SCK|SCLK|CLK|SPICLK)$/.test(n) || /SPI\s*CLOCK/.test(d)) roles.add('spi-sck');
  if (/^(MOSI|SI|SDI)$/.test(n) || /MASTER\s*OUT|SLAVE\s*IN/.test(d)) roles.add('spi-mosi');
  if (/^(MISO|SO|SDO)$/.test(n) || /MASTER\s*IN|SLAVE\s*OUT/.test(d)) roles.add('spi-miso');
  if (/^(CSN|CS|SS|NSS)$/.test(n) || /CHIP\s*SELECT|SLAVE\s*SELECT/.test(d)) roles.add('spi-cs');
  if (/^SDA$/.test(n) && (d.includes('CHIP SELECT') || d.includes('SPI') || d.includes('SS'))) {
    roles.add('spi-cs');
  } else if (/^SDA$/.test(n) || /I2C\s*DATA/.test(d)) {
    roles.add('i2c-sda');
  }
  if (/^SCL$/.test(n) || /I2C\s*CLOCK/.test(d)) roles.add('i2c-scl');
  if (/^(TX|TXD|U\dTXD)$/.test(n)) roles.add('uart-tx');
  if (/^(RX|RXD|U\dRXD)$/.test(n)) roles.add('uart-rx');
  if (/^(DQ|DATA)$/.test(n) || /1-WIRE|ONE-WIRE/.test(d)) roles.add('onewire');
  if (/^(RST|RESET|EN)$/.test(n)) roles.add('reset');
  if (/^(BOOT)$/.test(n) || /BOOT/.test(d)) roles.add('boot');
  if (/^(IN\d?|TRIG|CE)$/.test(n) || /RELAY\s*INPUT|TRIGGER/.test(d)) roles.add('control');
  if (/^(IRQ|INT|GDO[0-2]|ECHO|DIO[0-5])$/.test(n) || /INTERRUPT/.test(d)) roles.add('signal');
  if (/^(DIN|PWM\d?)$/.test(n)) roles.add('pwm');
  if (/^ADC\d?$/.test(n) || /ADC\d?_CH\d+/.test(d)) roles.add('adc');
  if (/^(GPIO|IO|GP)\d+$/.test(n)) roles.add('gpio');

  if (roles.size === 0) roles.add('gpio');
  return Array.from(roles);
}

function inferPinVoltage(name: string, description: string, defaultLogic: string): string {
  const combined = `${name} ${description}`.toUpperCase();
  if (/^(GND|VSS)$/.test(name.toUpperCase())) return '0V';
  if (/5V/.test(name.toUpperCase()) && !/3\.3/.test(name)) return '5V';
  if (/3V3|3\.3V/.test(name.toUpperCase())) return '3.3V';
  if (combined.includes('5V') && combined.includes('ECHO')) return '5V!';
  if (combined.includes('5V SUPPLY') || combined.includes('5V COIL')) return '5V';
  if (combined.includes('3.3V') || combined.includes('3V3')) return '3.3V';
  return defaultLogic;
}

function extractGpioNumber(name: string, description: string): number | null {
  const m = name.match(/^(?:GPIO|IO|GP)(\d{1,2})$/i);
  if (m) return Number(m[1]);
  const dm = description.match(/\bGPIO\s*(\d{1,2})\b/i);
  if (dm) return Number(dm[1]);
  return null;
}

function extractPinRows(text: string, defaultLogic: string): PinSpec[] {
  const lines = text.split(/\r?\n/);
  const found: PinSpec[] = [];
  const seenKey = new Set<string>();

  const pushPin = (num: number, rawName: string, rawDesc: string) => {
    const cleanName = rawName.replace(/[^a-zA-Z0-9._/-]/g, '').trim().slice(0, 20);
    if (!cleanName || cleanName.length < 2) return;
    if (/^(PIN|NO|NAME|SIGNAL|TYPE|DESC|DESCRIPTION|FUNCTION|SYMBOL|VOLTAGE)$/i.test(cleanName)) return;
    const key = `${num}-${cleanName.toUpperCase()}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);

    const desc = rawDesc.replace(/\s+/g, ' ').trim().slice(0, 140);
    const roles = inferPinRoles(cleanName, desc);
    const adcMatch = desc.match(/\b(ADC\d?_CH\d+)\b/i);

    found.push({
      num: Number.isFinite(num) && num > 0 && num <= 128 ? num : found.length + 1,
      name: cleanName,
      gpio: extractGpioNumber(cleanName, desc),
      roles,
      voltage: inferPinVoltage(cleanName, desc, defaultLogic),
      strapping: /STRAPPING/i.test(desc),
      inputOnly: /INPUT[\s-]?ONLY/i.test(desc),
      activeLow: /ACTIVE[\s-]?LOW/i.test(desc),
      adc: adcMatch ? adcMatch[1].toUpperCase() : undefined,
      notes: desc || undefined,
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length < 3 || /^[\s|:-]+$/.test(line)) continue;

    // 1. Markdown table row: | 1 | VCC | Power | 3.3V supply |
    if (line.includes('|')) {
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length >= 2) {
        if (/^\d{1,3}$/.test(cells[0]) && cells[1].length <= 20) {
          pushPin(Number(cells[0]), cells[1], cells.slice(2).join(' · '));
          continue;
        }
        if (PIN_NAME_TOKEN_RE.test(cells[0])) {
          pushPin(found.length + 1, cells[0], cells.slice(1).join(' · '));
          continue;
        }
      }
    }

    // 2. CSV / TSV row: 1,CSN,SPI Chip Select or CSN\t3.3V\tChip select
    const csvMatch = line.match(/^(\d{1,3})\s*[,\t]\s*([A-Za-z0-9._/-]{2,20})\s*[,\t]\s*(.*)$/);
    if (csvMatch) {
      pushPin(Number(csvMatch[1]), csvMatch[2], csvMatch[3]);
      continue;
    }

    // 3. Explicit "Pin 1: VCC - 3.3V supply" or "1. GND - ground"
    const bulletMatch = line.match(/^(?:[-*•]\s*)?(?:pin\s*)?(\d{1,3})[.):]\s*([A-Za-z0-9._/-]{2,20})(?:\s*[-—:=]\s*|\s{2,})(.*)$/i);
    if (bulletMatch) {
      pushPin(Number(bulletMatch[1]), bulletMatch[2], bulletMatch[3]);
      continue;
    }

    // 4. Space-aligned datasheet line: "4  CSN  I  SPI chip select"
    const alignedMatch = line.match(/^(\d{1,3})\s+([A-Za-z0-9._/-]{2,18})\s{2,}(.+)$/);
    if (alignedMatch) {
      pushPin(Number(alignedMatch[1]), alignedMatch[2], alignedMatch[3]);
      continue;
    }

    // 5. Simple token line: "VCC - 3.3V supply" or "SCK: SPI clock"
    const simpleMatch = line.match(/^(?:[-*•]\s*)?([A-Za-z0-9._/-]{2,14})\s*[-—:]\s*(.+)$/);
    if (simpleMatch && PIN_NAME_TOKEN_RE.test(simpleMatch[1])) {
      pushPin(found.length + 1, simpleMatch[1], simpleMatch[2]);
      continue;
    }

    // 6. Two-column single-space datasheet line: "1 VCC 3.3V power"
    const compactMatch = line.match(/^(\d{1,3})\s+([A-Za-z0-9._/-]{2,14})\s+(.+)$/);
    if (compactMatch && PIN_NAME_TOKEN_RE.test(compactMatch[2])) {
      pushPin(Number(compactMatch[1]), compactMatch[2], compactMatch[3]);
    }
  }

  return found.slice(0, 48);
}

function guessKind(text: string, hint?: HardwareKind): HardwareKind {
  if (hint) return hint;
  const u = text.toUpperCase();
  if (/RFID|NFC|MFRC522|RC522|PN532|13\.56\s*MHZ/.test(u)) return 'rfid';
  if (/CC1101|NRF24|SX127|LORA|SUB-?GHZ|TRANSCEIVER|433\s*MHZ|868\s*MHZ|915\s*MHZ|RF\s+MODULE/.test(u)) return 'rf';
  if (/RELAY|SRD-05|OPTOCOUPL/.test(u)) return 'relay';
  if (/OLED|SSD1306|ST7789|ILI9341|TFT|DISPLAY|LCD|E-PAPER/.test(u)) return 'display';
  if (/MICROSD|\bSD\s*CARD\b|TF\s*CARD/.test(u)) return 'storage';
  if (/WS2812|NEOPIXEL|SERVO|MOTOR|BUZZER|ACTUATOR/.test(u)) return 'actuator';
  if (/ESP32[-\s]?(C3|C6|S3|S2|H2|P4)?\s*(DEVKIT|SUPERMINI|WROOM|MINI|BOARD)/.test(u)) return 'board';
  if (/SENSOR|BME280|BMP280|DHT|DS18B20|MPU6050|BH1750|HC-SR04|TEMPERATURE|HUMIDITY|PRESSURE|ULTRASONIC|GYRO|ACCELEROMETER/.test(u)) return 'sensor';
  return 'other';
}

function guessBus(pins: PinSpec[], text: string): ModuleBus {
  const roles = new Set(pins.flatMap((p) => p.roles));
  const hasSpi = roles.has('spi-sck') || roles.has('spi-mosi') || roles.has('spi-miso') || roles.has('spi-cs');
  const hasI2c = roles.has('i2c-sda') && roles.has('i2c-scl');
  const hasUart = roles.has('uart-tx') || roles.has('uart-rx');
  const hasOneWire = roles.has('onewire');
  if (hasSpi) return 'SPI';
  if (hasI2c) return 'I2C';
  if (hasUart) return 'UART';
  if (hasOneWire) return '1-Wire';
  if (roles.has('pwm')) return 'PWM';
  if (roles.has('adc')) return 'ADC';
  const u = text.toUpperCase();
  if (/\bSPI\b/.test(u)) return 'SPI';
  if (/\bI2C\b|\bI²C\b|\bTWI\b/.test(u)) return 'I2C';
  if (/\bUART\b|\bRS232\b/.test(u)) return 'UART';
  if (/1-WIRE|ONE-WIRE/.test(u)) return '1-Wire';
  return 'GPIO';
}

function guessName(text: string, hint?: string): string {
  if (hint && hint.trim().length >= 2) return hint.trim().slice(0, 64);
  const firstMeaningful = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .find((l) => l.length >= 3 && l.length <= 72 && !/^\d+$/.test(l) && !l.startsWith('|'));
  return (firstMeaningful || 'Parsed Hardware Part').slice(0, 64);
}

function pickPrimaryDataPin(pins: PinSpec[], bus: ModuleBus, direction: DataOutputSpec['direction']): string | undefined {
  if (direction === 'board-to-module') {
    return (
      pins.find((p) => p.roles.includes('control') || p.roles.includes('pwm') || p.roles.includes('spi-mosi') || p.roles.includes('i2c-sda') || p.roles.includes('uart-rx'))?.name
    );
  }
  if (bus === 'SPI') return pins.find((p) => p.roles.includes('spi-miso'))?.name ?? pins.find((p) => p.roles.includes('signal'))?.name;
  if (bus === 'I2C') return pins.find((p) => p.roles.includes('i2c-sda'))?.name;
  if (bus === 'UART') return pins.find((p) => p.roles.includes('uart-tx'))?.name;
  if (bus === '1-Wire') return pins.find((p) => p.roles.includes('onewire'))?.name;
  return pins.find((p) => p.roles.includes('signal') || p.roles.includes('adc') || p.roles.includes('gpio'))?.name;
}

/**
 * Extracts structured output/control data fields (units, registers, frames, directions)
 * directly from datasheet text with zero API keys.
 */
export function extractDataOutputs(
  text: string,
  kind: HardwareKind,
  bus: ModuleBus,
  pins: PinSpec[],
): DataOutputSpec[] {
  const outputs: DataOutputSpec[] = [];
  const seen = new Set<string>();
  const add = (spec: Omit<DataOutputSpec, 'pinName'> & {pinName?: string}) => {
    if (seen.has(spec.key) || outputs.length >= 8) return;
    seen.add(spec.key);
    outputs.push({
      ...spec,
      pinName: spec.pinName ?? pickPrimaryDataPin(pins, bus, spec.direction),
    });
  };

  const u = text.toUpperCase();
  const findRegNear = (kw: RegExp): string | undefined => {
    for (const line of text.split(/\r?\n/)) {
      if (kw.test(line)) {
        const m = line.match(/\b(0x[0-9a-f]{2})\b/i);
        if (m) return `Reg 0x${m[1].slice(2).toUpperCase()}`;
      }
    }
    return undefined;
  };

  if (/TEMPERATURE|TEMP\b|°C|\bDEG\s*C\b/.test(u)) {
    const r = text.match(/(-?\d{1,3})\s*(?:°C)?\s*(?:to|–|-|\.\.)\s*\+?(\d{1,3})\s*°?C/i);
    add({key: 'temp_c', label: 'Temperature', unit: '°C', dataType: 'float', registerOrFrame: findRegNear(/temp/i) ?? `${bus} data`, sampleValue: '24.6', range: r ? `${r[1]}..+${r[2]} °C` : '-40..+85 °C', direction: 'module-to-board'});
  }
  if (/HUMIDITY|%RH|\bRH\b/.test(u)) {
    add({key: 'humidity_pct', label: 'Humidity', unit: '%', dataType: 'float', registerOrFrame: findRegNear(/humid/i) ?? `${bus} data`, sampleValue: '49.5', range: '0..100 %RH', direction: 'module-to-board'});
  }
  if (/PRESSURE|\bHPA\b|\bBAROMETRIC\b/.test(u)) {
    add({key: 'pressure_hpa', label: 'Pressure', unit: 'hPa', dataType: 'float', registerOrFrame: findRegNear(/press/i) ?? `${bus} data`, sampleValue: '1013.2', range: '300..1100 hPa', direction: 'module-to-board'});
  }
  if (/DISTANCE|ULTRASONIC|SONAR|\bHC-SR04\b/.test(u)) {
    add({key: 'distance_cm', label: 'Distance', unit: 'cm', dataType: 'float', registerOrFrame: 'Echo pulse µs / 58', sampleValue: '42.5', range: '2..400 cm', direction: 'module-to-board', pinName: pins.find((p) => /ECHO/i.test(p.name))?.name});
  }
  if (/\bLUX\b|ILLUMINANCE|AMBIENT\s+LIGHT|BH1750/.test(u)) {
    add({key: 'lux', label: 'Illuminance', unit: 'lx', dataType: 'float', registerOrFrame: findRegNear(/lux|meas|light/i) ?? '2-byte H-Res', sampleValue: '312.0', range: '1..65535 lx', direction: 'module-to-board'});
  }
  if (/\bCO2\b|CARBON\s+DIOXIDE|\bPPM\b|\bTVOC\b/.test(u)) {
    add({key: 'gas_ppm', label: 'Gas / CO2', unit: 'ppm', dataType: 'int', registerOrFrame: findRegNear(/co2|ppm|gas/i) ?? `${bus} frame`, sampleValue: '418', range: '400..5000 ppm', direction: 'module-to-board'});
  }
  if (/PM2\.5|PARTICULATE|UG\/M3|µG\/M³/.test(u)) {
    add({key: 'pm25', label: 'PM2.5', unit: 'µg/m³', dataType: 'float', registerOrFrame: `${bus} frame`, sampleValue: '12.4', range: '0..500 µg/m³', direction: 'module-to-board'});
  }
  if (/ACCEL|ACCELEROMETER/.test(u)) {
    add({key: 'accel_g', label: 'Accel X/Y/Z', unit: 'g', dataType: 'float', registerOrFrame: findRegNear(/accel/i) ?? '6-byte XYZ', sampleValue: '0.02, -0.04, 1.00', range: '±2..±16 g', direction: 'module-to-board'});
  }
  if (/GYRO|GYROSCOPE|DPS|°\/S/.test(u)) {
    add({key: 'gyro_dps', label: 'Gyro X/Y/Z', unit: '°/s', dataType: 'float', registerOrFrame: findRegNear(/gyro/i) ?? '6-byte XYZ', sampleValue: '0.3, -0.2, 0.1', range: '±250..2000 °/s', direction: 'module-to-board'});
  }
  if (/\bUID\b|ISO[\s/-]?14443|MIFARE|RFID|NFC/.test(u)) {
    add({key: 'card_uid', label: 'Card / Tag UID', dataType: 'hex', registerOrFrame: findRegNear(/fifo|uid/i) ?? 'ISO14443A UID', sampleValue: 'A3:7F:19:4C', range: '4–7 bytes', direction: 'module-to-board'});
  }
  if (/RSSI|\bDBM\b|SUB-?1?\s*GHZ|TRANSCEIVER|LORA|PACKET|FIFO/.test(u) || kind === 'rf') {
    add({key: 'rx_packet', label: 'RX Packet', unit: 'bytes', dataType: 'hex', registerOrFrame: findRegNear(/fifo|rx/i) ?? 'RX FIFO burst', sampleValue: 'A5 5A 04 7E', range: '1–64 bytes', direction: 'module-to-board'});
    if (/RSSI|\bDBM\b|LORA|CC1101|NRF24|SX127/.test(u)) {
      add({key: 'rssi_dbm', label: 'Signal RSSI', unit: 'dBm', dataType: 'int', registerOrFrame: findRegNear(/rssi/i) ?? 'RSSI status reg', sampleValue: '-62', range: '-110..-20 dBm', direction: 'module-to-board'});
    }
  }
  if (/RELAY|SOLENOID/.test(u) || kind === 'relay') {
    add({key: 'relay_state', label: 'Relay Coil', dataType: 'bool', registerOrFrame: /ACTIVE[\s-]?LOW/i.test(text) ? 'Active-LOW GPIO' : 'Digital GPIO', sampleValue: 'OFF', direction: 'board-to-module'});
  }
  if (kind === 'display' || /OLED|LCD|TFT|128X64|FRAMEBUFFER/.test(u)) {
    add({key: 'display_frame', label: 'Pixel Stream', unit: 'bytes', dataType: 'bytes', registerOrFrame: `${bus} command/data`, sampleValue: 'Frame OK', direction: 'board-to-module'});
  }
  if (kind === 'actuator' || /WS2812|NEOPIXEL|RGB\s*LED/.test(u)) {
    add({key: 'rgb_frame', label: 'Color Data', dataType: 'hex', registerOrFrame: 'GRB / PWM stream', sampleValue: '#28E5F5', direction: 'board-to-module'});
  }
  if (kind === 'storage' || /MICROSD|\bSD\s*CARD\b/.test(u)) {
    add({key: 'sector_bytes', label: 'Sector I/O', unit: 'bytes', dataType: 'bytes', registerOrFrame: '512B block', sampleValue: '512 B OK', direction: 'bidirectional'});
  }
  if (/VOLTAGE\s*SENSOR|INA219|SHUNT|CURRENT\s*SENSOR|\bMV\b/.test(u) && outputs.length === 0) {
    add({key: 'voltage_v', label: 'Bus Voltage', unit: 'V', dataType: 'float', registerOrFrame: findRegNear(/volt|bus/i) ?? `${bus} data`, sampleValue: '3.31', range: '0..26 V', direction: 'module-to-board'});
    add({key: 'current_ma', label: 'Current', unit: 'mA', dataType: 'float', registerOrFrame: findRegNear(/curr|shunt/i) ?? `${bus} data`, sampleValue: '124.5', direction: 'module-to-board'});
  }

  // Fallback so every parsed part can immediately animate in the live debugger
  if (outputs.length === 0) {
    const firstIrq = pins.find((p) => p.roles.includes('signal'));
    add({
      key: firstIrq ? 'irq_state' : 'raw_data',
      label: firstIrq ? `${firstIrq.name} Event` : 'Data Readout',
      dataType: firstIrq ? 'bool' : 'hex',
      registerOrFrame: `${bus} frame`,
      sampleValue: firstIrq ? 'HIGH' : '0x1A 0x2B',
      direction: bus === 'PWM' ? 'board-to-module' : 'module-to-board',
      pinName: firstIrq?.name,
    });
  }

  return outputs;
}

/**
 * Parses arbitrary datasheet text, Markdown tables, CSV/TSV lists, or aligned pin descriptions
 * into a structured ESPHub BoardSpec or ModuleSpec — completely free with no API key required.
 */
export function parseDatasheetText(rawText: string, options: ParseDatasheetOptions = {}): DatasheetParseResult {
  const text = (rawText || '').slice(0, 200_000);
  const kind = guessKind(text, options.kindHint);
  const name = guessName(text, options.nameHint);
  const shortName = name.length > 22 ? name.split(/\s+/).slice(0, 2).join(' ').slice(0, 22) : name;
  const id =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'parsed-part';

  const voltageMatch = text.match(/(\d(?:\.\d)?\s*V?\s*(?:to|–|-)\s*\d(?:\.\d)?\s*V|\b(?:1\.8|2\.5|3\.0|3\.3|5(?:\.0)?)\s*V\b)/i);
  const operatingVoltage = voltageMatch ? voltageMatch[1].replace(/\s+/g, ' ').trim() : '3.3V';
  const is5vOnly = /\b5(?:\.0)?\s*V\b/i.test(operatingVoltage) && !/3\.3|3\.6|1\.8/.test(operatingVoltage);
  const isStrict3v3 =
    /3\.3\s*V\s*ONLY|NOT\s+5\s*V\s+TOLERANT|MAX(?:IMUM)?\s*(?:VDD|VCC|VOLTAGE)?\s*[:=]?\s*3\.[36]\s*V|1\.8\s*[-–to]+\s*3\.6\s*V/i.test(text);
  const fiveVoltTolerant = !isStrict3v3 && /5\s*V\s*TOLERANT|3\.3\s*V?\s*[-–to]+\s*5\.?5?\s*V/i.test(text);
  const logicVoltage = is5vOnly && !fiveVoltTolerant ? '5V (check divider!)' : '3.3V';

  const pins = extractPinRows(text, logicVoltage.includes('3.3V') ? '3.3V' : '5V');
  const bus = guessBus(pins, text);
  const i2cAddresses = Array.from(
    new Set(
      Array.from(text.matchAll(/\b(0x[0-7][0-9a-f])\b/gi)).map((m) => `0x${m[1].slice(2).toUpperCase()}`),
    ),
  ).slice(0, 6);
  const currentMatch = text.match(/(\d+(?:\.\d+)?\s*(?:–|-|to)?\s*\d*(?:\.\d+)?\s*(?:mA|µA|uA))/i);

  const warnings: string[] = [];
  if (isStrict3v3) warnings.push('3.3V ONLY — do NOT feed 5V to VCC or logic pins.');
  if (pins.some((p) => p.voltage.includes('5V!'))) {
    warnings.push('5V output detected (e.g. ECHO) — use a resistor voltage divider before connecting to ESP32 GPIO.');
  }
  if (/PULL[\s-]?UP/i.test(text)) {
    warnings.push('Datasheet mentions a pull-up resistor (e.g., 4.7kΩ–10kΩ on data/I2C line).');
  }
  if (/STRAPPING/i.test(text)) {
    warnings.push('Contains strapping pin(s) — verify boot-time level before wiring external loads.');
  }
  if (/INPUT[\s-]?ONLY/i.test(text)) {
    warnings.push('Contains input-only pin(s) with no internal pull-up/pull-down.');
  }
  if (kind === 'relay' || /MAINS|HIGH[\s-]?VOLTAGE|250VAC|120VAC|240VAC/i.test(text)) {
    warnings.push('MAINS SAFETY: High-voltage AC switching requires proper isolation and enclosure.');
  }

  const safeUrl = options.sourceUrl && isSafeHttpUrl(options.sourceUrl) ? options.sourceUrl : '';
  const finalPins: PinSpec[] =
    pins.length > 0
      ? pins
      : [
          {num: 1, name: 'VCC', roles: ['power'], voltage: is5vOnly ? '5V' : '3.3V'},
          {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
          {num: 3, name: 'SIG', roles: ['gpio'], voltage: '3.3V'},
        ];
  const dataOutputs = kind === 'board' ? [] : extractDataOutputs(text, kind, bus, finalPins);

  const notes: string[] = [];
  if (pins.length === 0) {
    notes.push('No structured pin table detected — added starter VCC/GND/SIG pins so you can edit them manually.');
  } else {
    notes.push(`Extracted ${pins.length} pin(s), bus=${bus}, supply=${operatingVoltage}.`);
  }
  if (i2cAddresses.length > 0) notes.push(`Detected I2C address(es): ${i2cAddresses.join(', ')}.`);
  if (dataOutputs.length > 0) {
    notes.push(`Detected ${dataOutputs.length} output/data field(s): ${dataOutputs.map((d) => d.label).join(', ')}.`);
  }
  if (isStrict3v3) notes.push('Flagged as strict 3.3V-only based on datasheet limits.');

  const confidence: DatasheetParseResult['confidence'] =
    pins.length >= 4 ? 'high' : pins.length >= 2 ? 'medium' : 'low';

  if (kind === 'board') {
    const half = Math.ceil(finalPins.length / 2);
    const chipGuess = /S3/i.test(name)
      ? 'esp32s3'
      : /C6/i.test(name)
        ? 'esp32c6'
        : /C3/i.test(name)
          ? 'esp32c3'
          : 'esp32';
    const board: BoardSpec = {
      formatVersion: 1,
      kind: 'board',
      id,
      name,
      shortName,
      chip: chipGuess,
      mcuArch: chipGuess === 'esp32c3' || chipGuess === 'esp32c6' ? 'RISC-V' : 'Xtensa',
      clockMhz: chipGuess === 'esp32c3' || chipGuess === 'esp32c6' ? 160 : 240,
      flashMb: 4,
      supplyVoltage: operatingVoltage,
      logicVoltage: '3.3V',
      usbConnector: /MICRO[\s-]?USB/i.test(text) ? 'Micro-USB' : 'USB-C',
      builtinLedGpio: finalPins.find((p) => /LED/i.test(p.notes || ''))?.gpio ?? null,
      builtinButtonGpio: finalPins.find((p) => p.roles.includes('boot'))?.gpio ?? null,
      defaultSpi: {
        sck: finalPins.find((p) => p.roles.includes('spi-sck'))?.gpio ?? 4,
        mosi: finalPins.find((p) => p.roles.includes('spi-mosi'))?.gpio ?? 6,
        miso: finalPins.find((p) => p.roles.includes('spi-miso'))?.gpio ?? 5,
        cs: finalPins.find((p) => p.roles.includes('spi-cs'))?.gpio ?? 7,
      },
      defaultI2c: {
        sda: finalPins.find((p) => p.roles.includes('i2c-sda'))?.gpio ?? 8,
        scl: finalPins.find((p) => p.roles.includes('i2c-scl'))?.gpio ?? 9,
      },
      defaultUart: {
        tx: finalPins.find((p) => p.roles.includes('uart-tx'))?.gpio ?? 21,
        rx: finalPins.find((p) => p.roles.includes('uart-rx'))?.gpio ?? 20,
      },
      datasheetUrl: safeUrl || 'https://www.espressif.com/en/support/documents/technical-documents',
      pinoutRefUrl: safeUrl || 'https://docs.espressif.com/',
      description: `Parsed board datasheet (${finalPins.length} pin(s) detected). Review pins before contributing to GitHub.`,
      warnings,
      leftPins: finalPins.slice(0, half),
      rightPins: finalPins.slice(half),
      source: 'parsed',
    };
    return {spec: board, confidence, extractedPinCount: pins.length, notes};
  }

  const mod: ModuleSpec = {
    formatVersion: 1,
    kind,
    id,
    name,
    shortName,
    chipset: shortName.toUpperCase(),
    operatingVoltage,
    logicVoltage,
    requiresFiveVoltSupply: is5vOnly,
    fiveVoltTolerant,
    bus,
    i2cAddresses: i2cAddresses.length > 0 ? i2cAddresses : undefined,
    currentMa: currentMatch ? currentMatch[1] : undefined,
    datasheetUrl: safeUrl,
    referenceUrl: safeUrl,
    description: `Parsed ${kind} datasheet (${finalPins.length} pin(s), ${bus}). Review pins and voltages before wiring or publishing.`,
    warnings,
    pins: finalPins,
    dataOutputs,
    source: 'parsed',
  };

  return {spec: mod, confidence, extractedPinCount: pins.length, notes};
}

/**
 * Extracts plain text from an HTML snippet cleanly without executing scripts.
 */
export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(tr|p|div|li|h[1-6]|br)\s*>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x?[0-9a-f]+;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}
