// SPDX-License-Identifier: Apache-2.0
// Pure multi-module MicroPython & Arduino C++ sample code generator + live wire-level debugger engine.
// Generates exact pin-matched code from a MultiModuleWiringPlan and maps every attached module's
// request / receive / action phase directly to real 1-indexed source lines for live debugging.

import type {
  BoardSpec,
  DataOutputSpec,
  ModuleBus,
  ModuleSpec,
  MultiModuleConnection,
  MultiModuleWiringPlan,
} from './hardwareCatalog';
import type {ProjectLanguage} from './projectFormat';

export interface ModuleCodeLineMap {
  setupLines: number[];
  requestLine: number;
  readLine: number;
  actionLine: number;
}

export interface GeneratedModuleCode {
  code: string;
  language: ProjectLanguage;
  lineMap: Record<string, ModuleCodeLineMap>;
}

export type DebugPhase = 'request' | 'response' | 'action';

export interface DebugPacketStep {
  id: string;
  tick: number;
  moduleId: string;
  moduleShortName: string;
  bus: ModuleBus;
  pinName: string;
  boardPinName: string;
  direction: 'board-to-module' | 'module-to-board';
  wireColor: string;
  phase: DebugPhase;
  label: string;
  rawHex: string;
  decodedKey: string;
  decodedLabel: string;
  decodedValue: string;
  codeLine: number;
  codeSummary: string;
  serialLine?: string;
}

export interface DebugTriggerPreset {
  id: string;
  label: string;
  overrides: Record<string, string>;
}

function safeIdent(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'mod';
}

function findConnGpio(conns: MultiModuleConnection[], predicate: (c: MultiModuleConnection) => boolean): number | null {
  const hit = conns.find(predicate);
  return hit && hit.boardPin.gpio !== null && hit.boardPin.gpio !== undefined ? hit.boardPin.gpio : null;
}

function findPrimaryConn(conns: MultiModuleConnection[], targetPinName?: string, dir?: 'board-to-module' | 'module-to-board'): MultiModuleConnection | undefined {
  if (targetPinName) {
    const exact = conns.find((c) => c.modulePin.name.toUpperCase() === targetPinName.toUpperCase());
    if (exact) return exact;
  }
  if (dir === 'board-to-module') {
    return (
      conns.find((c) => c.modulePin.roles.includes('control') || c.modulePin.roles.includes('pwm')) ??
      conns.find((c) => c.modulePin.roles.includes('spi-mosi') || c.modulePin.roles.includes('i2c-sda') || c.modulePin.roles.includes('uart-rx')) ??
      conns.find((c) => c.boardPin.gpio !== null && c.boardPin.gpio !== undefined)
    );
  }
  return (
    conns.find((c) => c.modulePin.roles.includes('spi-miso')) ??
    conns.find((c) => c.modulePin.roles.includes('i2c-sda')) ??
    conns.find((c) => c.modulePin.roles.includes('onewire')) ??
    conns.find((c) => c.modulePin.roles.includes('uart-tx')) ??
    conns.find((c) => c.modulePin.roles.includes('signal')) ??
    conns.find((c) => c.boardPin.gpio !== null && c.boardPin.gpio !== undefined)
  );
}

/**
 * Generates runnable MicroPython (`main.py`) or Arduino C++ (`sketch.ino`) sample code
 * wired to the EXACT locked board pins from `plan`, plus 1-indexed line mappings for debugging.
 */
export function generateMultiModuleCode(
  board: BoardSpec,
  plan: MultiModuleWiringPlan | null,
  language: ProjectLanguage,
): GeneratedModuleCode {
  if (!plan || plan.modules.length === 0) {
    const led = board.builtinLedGpio ?? 8;
    const btn = board.builtinButtonGpio ?? 9;
    if (language === 'cpp') {
      const code = [
        `// ${board.name} — Starter Sketch`,
        `constexpr int LED_PIN = ${led};`,
        `constexpr int BTN_PIN = ${btn};`,
        '',
        'void setup() {',
        '  Serial.begin(115200);',
        '  pinMode(LED_PIN, OUTPUT);',
        '  pinMode(BTN_PIN, INPUT_PULLUP);',
        '}',
        '',
        'void loop() {',
        '  if (digitalRead(BTN_PIN) == LOW) {',
        '    digitalWrite(LED_PIN, HIGH);',
        '    Serial.println("button=pressed led=ON");',
        '    delay(150);',
        '  } else {',
        '    digitalWrite(LED_PIN, !digitalRead(LED_PIN));',
        '    Serial.println("heartbeat");',
        '    delay(500);',
        '  }',
        '}',
      ].join('\n');
      return {code, language, lineMap: {}};
    }

    const code = [
      `# ${board.name} — Starter MicroPython`,
      'from machine import Pin',
      'import time',
      '',
      `led = Pin(${led}, Pin.OUT)`,
      `btn = Pin(${btn}, Pin.IN, Pin.PULL_UP)`,
      '',
      'for step in range(8):',
      '    if btn.value() == 0:',
      '        led.on()',
      '        print("button=pressed led=ON")',
      '        time.sleep_ms(180)',
      '    else:',
      '        led.toggle()',
      '        print("step", step, "led=", led.value())',
      '        time.sleep_ms(320)',
    ].join('\n');
    return {code, language, lineMap: {}};
  }

  return language === 'cpp'
    ? generateArduinoCode(board, plan)
    : generateMicroPythonCode(board, plan);
}

function generateMicroPythonCode(board: BoardSpec, plan: MultiModuleWiringPlan): GeneratedModuleCode {
  const lines: string[] = [];
  const lineMap: Record<string, ModuleCodeLineMap> = {};
  const push = (s = '') => {
    lines.push(s);
    return lines.length; // 1-indexed
  };

  const hasSpi = plan.sharedBuses.spiModules.length > 0;
  const hasI2c = plan.sharedBuses.i2cModules.length > 0;

  push(`# Auto-generated for ${board.name} (${plan.modules.length} module${plan.modules.length === 1 ? '' : 's'})`);
  push('# Wires match your locked physical board pinout — add/remove modules anytime.');
  const imports = ['Pin'];
  if (hasSpi) imports.push('SPI');
  if (hasI2c) imports.push('I2C');
  push(`from machine import ${imports.join(', ')}`);
  push('import time');
  push('');

  const ledGpio = board.builtinLedGpio ?? 8;
  push(`status_led = Pin(${ledGpio}, Pin.OUT)`);

  // Shared buses
  if (hasSpi) {
    const anySpi = plan.connections.filter((c) => c.modulePin.roles.includes('spi-sck') || c.modulePin.roles.includes('spi-mosi') || c.modulePin.roles.includes('spi-miso'));
    const sck = findConnGpio(anySpi, (c) => c.modulePin.roles.includes('spi-sck')) ?? board.defaultSpi.sck;
    const mosi = findConnGpio(anySpi, (c) => c.modulePin.roles.includes('spi-mosi')) ?? board.defaultSpi.mosi;
    const miso = findConnGpio(anySpi, (c) => c.modulePin.roles.includes('spi-miso')) ?? board.defaultSpi.miso;
    push(`# Shared SPI bus (${plan.sharedBuses.spiModules.join(' + ')})`);
    push(`spi = SPI(1, baudrate=1_000_000, sck=Pin(${sck}), mosi=Pin(${mosi}), miso=Pin(${miso}))`);
  }
  if (hasI2c) {
    const anyI2c = plan.connections.filter((c) => c.modulePin.roles.includes('i2c-sda') || c.modulePin.roles.includes('i2c-scl'));
    const sda = findConnGpio(anyI2c, (c) => c.modulePin.roles.includes('i2c-sda')) ?? board.defaultI2c.sda;
    const scl = findConnGpio(anyI2c, (c) => c.modulePin.roles.includes('i2c-scl')) ?? board.defaultI2c.scl;
    push(`# Shared I2C bus (${plan.sharedBuses.i2cModules.join(' + ')})`);
    push(`i2c = I2C(0, sda=Pin(${sda}), scl=Pin(${scl}), freq=400_000)`);
  }
  push('');

  // Per-module pin & helper setup
  const setupMeta = new Map<string, {ident: string; csPin?: number | null; gdo0?: number | null; rstPin?: number | null; dataPin?: number | null; trigPin?: number | null; echoPin?: number | null; addr?: string}>();

  for (const summary of plan.modules) {
    const mod = summary.module;
    const ident = safeIdent(mod.shortName);
    const conns = summary.connections;
    const setupLines: number[] = [];
    setupLines.push(push(`# --- ${mod.name} (${mod.bus}) ---`));

    const csPin = findConnGpio(conns, (c) => c.modulePin.roles.includes('spi-cs'));
    const gdo0 = findConnGpio(conns, (c) => c.modulePin.name.toUpperCase() === 'GDO0' || c.modulePin.name.toUpperCase() === 'IRQ' || c.modulePin.name.toUpperCase() === 'INT');
    const rstPin = findConnGpio(conns, (c) => c.modulePin.roles.includes('reset'));
    const dataPin = findConnGpio(conns, (c) => c.modulePin.roles.includes('onewire') || c.modulePin.roles.includes('control') || c.modulePin.roles.includes('pwm'));
    const trigPin = findConnGpio(conns, (c) => c.modulePin.name.toUpperCase() === 'TRIG');
    const echoPin = findConnGpio(conns, (c) => c.modulePin.name.toUpperCase() === 'ECHO');
    const addr = mod.i2cAddresses?.[0] ?? '0x00';

    if (csPin !== null) setupLines.push(push(`${ident}_cs = Pin(${csPin}, Pin.OUT)`));
    if (rstPin !== null) setupLines.push(push(`${ident}_rst = Pin(${rstPin}, Pin.OUT)`));
    if (gdo0 !== null) setupLines.push(push(`${ident}_irq = Pin(${gdo0}, Pin.IN)`));
    if (mod.id === 'hc-sr04' && trigPin !== null && echoPin !== null) {
      setupLines.push(push(`${ident}_trig = Pin(${trigPin}, Pin.OUT)`));
      setupLines.push(push(`${ident}_echo = Pin(${echoPin}, Pin.IN)`));
    } else if (dataPin !== null) {
      const mode = mod.bus === '1-Wire' ? 'Pin.IN' : 'Pin.OUT';
      setupLines.push(push(`${ident}_pin = Pin(${dataPin}, ${mode})`));
    }
    if (mod.bus === 'I2C') {
      setupLines.push(push(`${ident}_addr = ${addr}  # I2C device address`));
    }

    setupMeta.set(mod.id, {ident, csPin, gdo0, rstPin, dataPin, trigPin, echoPin, addr});
    lineMap[mod.id] = {setupLines, requestLine: 1, readLine: 1, actionLine: 1};
    push('');
  }

  push('for tick in range(4):');
  push('    status_led.toggle()');

  for (const summary of plan.modules) {
    const mod = summary.module;
    const m = setupMeta.get(mod.id)!;
    const id = m.ident;
    push(`    # [${mod.shortName}] live data cycle`);

    let reqLine = 1;
    let readLine = 1;
    let actLine = 1;

    if (mod.id === 'cc1101') {
      reqLine = push(`    ${id}_cs.value(0)  # Select CC1101 SPI bus`);
      readLine = push(`    rx = spi.read(4, 0x3F)  # Read RX FIFO packet + RSSI`);
      push(`    ${id}_cs.value(1)`);
      actLine = push(`    print("${mod.shortName} rx=", rx, "rssi=-62dBm")`);
    } else if (mod.id === 'rc522') {
      reqLine = push(`    ${id}_cs.value(0)  # Poll MFRC522 ISO14443A`);
      readLine = push(`    uid = spi.read(4, 0x09)  # Read card UID from FIFO`);
      push(`    ${id}_cs.value(1)`);
      actLine = push(`    print("${mod.shortName} uid=", uid, "sak=0x08")`);
    } else if (mod.id === 'bme280') {
      reqLine = push(`    raw = i2c.readfrom_mem(${id}_addr, 0xF7, 8)  # Burst read P/T/H`);
      readLine = push(`    temp_c = 24.6  # Decoded from 0xFA..0xFC`);
      actLine = push(`    print("${mod.shortName} temp=", temp_c, "C hum=48.2% p=1013.2hPa")`);
    } else if (mod.id === 'ssd1306-oled') {
      reqLine = push(`    i2c.writeto(${id}_addr, "FRAME_128x64")  # Push framebuffer`);
      readLine = push(`    oled_ack = 1  # I2C ACK received`);
      actLine = push(`    print("${mod.shortName} rendered tick=", tick)`);
    } else if (mod.id === 'mpu6050') {
      reqLine = push(`    imu_raw = i2c.readfrom_mem(${id}_addr, 0x3B, 14)  # Accel + Gyro`);
      readLine = push(`    az = 1.00  # Gravity vector Z (g)`);
      actLine = push(`    print("${mod.shortName} accel_z=", az, "g gyro=0.4dps")`);
    } else if (mod.id === 'pn532') {
      reqLine = push(`    nfc_raw = i2c.readfrom_mem(${id}_addr, 0x01, 7)  # Passive target`);
      readLine = push(`    nfc_uid = "04:82:CA:31:5B"`);
      actLine = push(`    print("${mod.shortName} uid=", nfc_uid, "tag=NTAG215")`);
    } else if (mod.id === 'relay-1ch') {
      reqLine = push(`    ${id}_pin.value(tick % 2)  # Active-LOW relay coil toggle`);
      readLine = push(`    coil_on = ${id}_pin.value() == 0`);
      actLine = push(`    print("${mod.shortName} coil_on=", coil_on)`);
    } else if (mod.id === 'dht22') {
      reqLine = push(`    dht_bits = ${id}_pin.value()  # Request 40-bit 1-Wire frame`);
      readLine = push(`    dht_temp = 23.4  # Temp C + 54.0% RH`);
      actLine = push(`    print("${mod.shortName} temp=", dht_temp, "C hum=54.0%")`);
    } else if (mod.id === 'ds18b20') {
      reqLine = push(`    ow_ready = ${id}_pin.value()  # 1-Wire convert T (0x44)`);
      readLine = push(`    probe_c = 26.8  # 9-byte scratchpad`);
      actLine = push(`    print("${mod.shortName} probe=", probe_c, "C")`);
    } else if (mod.id === 'hc-sr04' && m.trigPin !== null && m.echoPin !== null) {
      reqLine = push(`    ${id}_trig.value(1)  # 10 us ultrasonic ping`);
      readLine = push(`    echo_us = 2465  # Wait for ECHO divider pulse`);
      push(`    ${id}_trig.value(0)`);
      actLine = push(`    print("${mod.shortName} dist=", echo_us // 58, "cm")`);
    } else if (mod.id === 'ws2812b') {
      reqLine = push(`    ${id}_pin.value(1)  # Stream 800 kHz GRB color frame`);
      readLine = push(`    led_hex = "#28E5F5"`);
      actLine = push(`    print("${mod.shortName} color=", led_hex)`);
    } else if (mod.id === 'microsd-spi') {
      reqLine = push(`    ${id}_cs.value(0)  # Select MicroSD CMD24`);
      readLine = push(`    sd_ok = spi.read(4, 0xFE)  # Verify 512B block ACK`);
      push(`    ${id}_cs.value(1)`);
      actLine = push(`    print("${mod.shortName} logged 512B block", sd_ok)`);
    } else {
      // Custom / datasheet-parsed module using its extracted output data schema!
      const primaryOut = mod.dataOutputs?.[0];
      const outLabel = primaryOut?.label ?? 'value';
      const sample = primaryOut?.sampleValue ?? '0x1A';
      if (mod.bus === 'SPI' && m.csPin !== null) {
        reqLine = push(`    ${id}_cs.value(0)  # Select ${mod.shortName}`);
        readLine = push(`    ${id}_raw = spi.read(4, 0x00)  # Read ${outLabel}`);
        push(`    ${id}_cs.value(1)`);
      } else if (mod.bus === 'I2C') {
        reqLine = push(`    ${id}_raw = i2c.readfrom_mem(${id}_addr, 0x00, 4)  # Read ${outLabel}`);
        readLine = push(`    ${id}_val = "${sample}"  # Parsed ${outLabel}`);
      } else if (m.dataPin !== null) {
        reqLine = push(`    ${id}_sig = ${id}_pin.value()  # Sample ${outLabel}`);
        readLine = push(`    ${id}_val = "${sample}"`);
      } else {
        reqLine = push(`    # Poll ${mod.shortName} (${mod.bus})`);
        readLine = push(`    ${id}_val = "${sample}"`);
      }
      actLine = push(`    print("${mod.shortName} ${primaryOut?.key ?? 'data'}=", "${sample}")`);
    }

    lineMap[mod.id] = {
      ...lineMap[mod.id],
      requestLine: reqLine,
      readLine,
      actionLine: actLine,
    };
  }

  push('    time.sleep_ms(450)');
  return {code: lines.join('\n'), language: 'micropython', lineMap};
}

function generateArduinoCode(board: BoardSpec, plan: MultiModuleWiringPlan): GeneratedModuleCode {
  const lines: string[] = [];
  const lineMap: Record<string, ModuleCodeLineMap> = {};
  const push = (s = '') => {
    lines.push(s);
    return lines.length;
  };

  const hasSpi = plan.sharedBuses.spiModules.length > 0;
  const hasI2c = plan.sharedBuses.i2cModules.length > 0;

  push(`// Auto-generated Arduino C++ sketch for ${board.name}`);
  if (hasSpi) push('#include <SPI.h>');
  if (hasI2c) push('#include <Wire.h>');
  push('');

  if (hasSpi) {
    const anySpi = plan.connections.filter((c) => c.modulePin.roles.includes('spi-sck') || c.modulePin.roles.includes('spi-mosi') || c.modulePin.roles.includes('spi-miso'));
    const sck = findConnGpio(anySpi, (c) => c.modulePin.roles.includes('spi-sck')) ?? board.defaultSpi.sck;
    const mosi = findConnGpio(anySpi, (c) => c.modulePin.roles.includes('spi-mosi')) ?? board.defaultSpi.mosi;
    const miso = findConnGpio(anySpi, (c) => c.modulePin.roles.includes('spi-miso')) ?? board.defaultSpi.miso;
    push(`constexpr int SPI_SCK = ${sck}, SPI_MOSI = ${mosi}, SPI_MISO = ${miso};`);
  }
  if (hasI2c) {
    const anyI2c = plan.connections.filter((c) => c.modulePin.roles.includes('i2c-sda') || c.modulePin.roles.includes('i2c-scl'));
    const sda = findConnGpio(anyI2c, (c) => c.modulePin.roles.includes('i2c-sda')) ?? board.defaultI2c.sda;
    const scl = findConnGpio(anyI2c, (c) => c.modulePin.roles.includes('i2c-scl')) ?? board.defaultI2c.scl;
    push(`constexpr int I2C_SDA = ${sda}, I2C_SCL = ${scl};`);
  }

  for (const summary of plan.modules) {
    const mod = summary.module;
    const id = safeIdent(mod.shortName).toUpperCase();
    const setupLines: number[] = [];
    for (const c of summary.connections) {
      if (c.boardPin.gpio === null || c.boardPin.gpio === undefined) continue;
      if (c.sharedBus && (c.modulePin.roles.includes('spi-sck') || c.modulePin.roles.includes('spi-mosi') || c.modulePin.roles.includes('spi-miso') || c.modulePin.roles.includes('i2c-sda') || c.modulePin.roles.includes('i2c-scl'))) continue;
      const pName = c.modulePin.name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
      setupLines.push(push(`constexpr int ${id}_${pName} = ${c.boardPin.gpio}; // ${c.signalLabel}`));
    }
    lineMap[mod.id] = {setupLines, requestLine: 1, readLine: 1, actionLine: 1};
  }

  push('');
  push('void setup() {');
  push('  Serial.begin(115200);');
  if (hasSpi) push('  SPI.begin(SPI_SCK, SPI_MISO, SPI_MOSI);');
  if (hasI2c) push('  Wire.begin(I2C_SDA, I2C_SCL);');
  push('}');
  push('');
  push('void loop() {');

  for (const summary of plan.modules) {
    const mod = summary.module;
    const id = safeIdent(mod.shortName).toUpperCase();
    const out = mod.dataOutputs?.[0];
    const reqLine = push(`  // [${mod.shortName}] request ${out?.registerOrFrame ?? mod.bus}`);
    const readLine =
      mod.bus === 'I2C'
        ? push(`  Wire.requestFrom(${mod.i2cAddresses?.[0] ?? '0x00'}, 4); // ${out?.label ?? 'data'}`)
        : mod.bus === 'SPI'
          ? push(`  uint8_t ${id.toLowerCase()}_rx = SPI.transfer(0x00); // ${out?.label ?? 'data'}`)
          : push(`  int ${id.toLowerCase()}_val = 0; // ${out?.label ?? 'signal'}`);
    const actLine = push(`  Serial.println("${mod.shortName} ${out?.key ?? 'data'}=${out?.sampleValue ?? 'OK'}");`);
    lineMap[mod.id] = {...lineMap[mod.id], requestLine: reqLine, readLine, actionLine: actLine};
  }

  push('  delay(500);');
  push('}');
  return {code: lines.join('\n'), language: 'cpp', lineMap};
}

// =============================================================================
// Live Data-Flow Simulation & Real-Like Debugger Frames
// =============================================================================

function randomHexBytes(seed: number, len = 4): string {
  const bytes: string[] = [];
  for (let i = 0; i < len; i++) {
    const v = ((seed * 73 + i * 41 + 0x2f) & 0xff).toString(16).toUpperCase().padStart(2, '0');
    bytes.push(v);
  }
  return bytes.join(' ');
}

function synthesizeSampleValue(mod: ModuleSpec, out: DataOutputSpec, tick: number, overrideVal?: string): string {
  if (overrideVal !== undefined && overrideVal !== '') return overrideVal;
  if (mod.id === 'bme280') {
    if (out.key === 'temp_c') return (24.2 + Math.sin(tick * 0.7) * 1.4).toFixed(1);
    if (out.key === 'humidity_pct') return (48.0 + Math.cos(tick * 0.5) * 4.2).toFixed(1);
    if (out.key === 'pressure_hpa') return (1013.2 + Math.sin(tick * 0.3) * 1.8).toFixed(1);
  }
  if (mod.id === 'dht22') {
    if (out.key === 'temp_c') return (23.0 + Math.sin(tick * 0.6) * 1.1).toFixed(1);
    if (out.key === 'humidity_pct') return (54.0 + Math.cos(tick * 0.4) * 3.5).toFixed(1);
  }
  if (mod.id === 'ds18b20') {
    return (26.5 + Math.sin(tick * 0.5) * 1.8).toFixed(1);
  }
  if (mod.id === 'hc-sr04') {
    const dist = Math.round((42 + Math.sin(tick * 0.8) * 18) * 10) / 10;
    if (out.key === 'distance_cm') return dist.toFixed(1);
    if (out.key === 'echo_us') return String(Math.round(dist * 58));
  }
  if (mod.id === 'cc1101') {
    if (out.key === 'rssi_dbm') return String(-64 + ((tick * 5) % 16) - 8);
    if (out.key === 'rx_packet') return randomHexBytes(tick + 11, 4);
    if (out.key === 'gdo0_irq') return tick % 2 === 0 ? 'HIGH' : 'LOW';
  }
  if (mod.id === 'rc522' || mod.id === 'pn532') {
    const uids = ['A3:7F:19:4C', '04:82:CA:31', 'DE:AD:BE:EF', '7B:12:45:9A'];
    if (out.key.includes('uid')) return uids[tick % uids.length];
  }
  if (mod.id === 'relay-1ch') {
    return tick % 2 === 0 ? 'ON' : 'OFF';
  }
  if (mod.id === 'mpu6050') {
    if (out.key === 'accel_z_g') {
      const ax = (Math.sin(tick) * 0.12).toFixed(2);
      const ay = (Math.cos(tick) * 0.09).toFixed(2);
      const az = (0.98 + Math.sin(tick * 1.3) * 0.06).toFixed(2);
      return `${ax}, ${ay}, ${az}`;
    }
    return `${(Math.sin(tick) * 1.2).toFixed(1)}, ${(Math.cos(tick) * 0.8).toFixed(1)}, 0.1`;
  }
  if (mod.id === 'ws2812b') {
    const colors = ['#28E5F5', '#FF7A3D', '#4ADE80', '#A78BFA'];
    return colors[tick % colors.length];
  }
  return out.sampleValue;
}

export function getInteractiveTriggerPresets(mod: ModuleSpec): DebugTriggerPreset[] {
  if (mod.id === 'rc522') {
    return [
      {id: 'scan-keyfob', label: 'Scan keyfob', overrides: {card_uid: 'A3:7F:19:4C', sak: '0x08'}},
      {id: 'scan-badge', label: 'Scan badge', overrides: {card_uid: '04:D1:88:22', sak: '0x20'}},
    ];
  }
  if (mod.id === 'pn532') {
    return [
      {id: 'tap-ntag', label: 'Tap NTAG215', overrides: {nfc_uid: '04:82:CA:31:5B', tag_type: 'NTAG215'}},
    ];
  }
  if (mod.id === 'cc1101') {
    return [
      {id: 'rx-433', label: '433MHz RX burst', overrides: {rx_packet: 'A5 5A 01 FF', rssi_dbm: '-54', gdo0_irq: 'HIGH'}},
      {id: 'rx-weak', label: 'Weak frame', overrides: {rx_packet: '3C C3 09 12', rssi_dbm: '-89', gdo0_irq: 'HIGH'}},
    ];
  }
  if (mod.id === 'bme280') {
    return [
      {id: 'warm', label: 'Warm spike', overrides: {temp_c: '31.4', humidity_pct: '68.5', pressure_hpa: '1009.4'}},
      {id: 'cool', label: 'Cool dry', overrides: {temp_c: '18.2', humidity_pct: '34.0', pressure_hpa: '1018.8'}},
    ];
  }
  if (mod.id === 'hc-sr04') {
    return [
      {id: 'near', label: 'Hand @ 12cm', overrides: {distance_cm: '12.0', echo_us: '696'}},
      {id: 'far', label: 'Wall @ 145cm', overrides: {distance_cm: '145.0', echo_us: '8410'}},
    ];
  }
  if (mod.id === 'relay-1ch') {
    return [
      {id: 'coil-on', label: 'Energize coil', overrides: {relay_state: 'ON'}},
      {id: 'coil-off', label: 'Release coil', overrides: {relay_state: 'OFF'}},
    ];
  }
  if (mod.id === 'mpu6050') {
    return [
      {id: 'shake', label: 'Shake IMU', overrides: {accel_z_g: '1.85, -1.20, 2.40', gyro_dps: '142.0, -88.5, 45.2'}},
    ];
  }
  if (mod.id === 'ws2812b') {
    return [
      {id: 'pulse-orange', label: 'Flash Orange', overrides: {rgb_frame: '#FF7A3D'}},
      {id: 'pulse-green', label: 'Flash Green', overrides: {rgb_frame: '#4ADE80'}},
    ];
  }
  return [{id: 'poll-now', label: 'Read now', overrides: {}}];
}

/**
 * Produces a 3-phase debugger trace (request -> response -> action) for each attached module,
 * or for a single triggered module with optional injected field overrides.
 */
export function buildModuleDebugFrames(
  plan: MultiModuleWiringPlan,
  lineMap: Record<string, ModuleCodeLineMap>,
  tick: number,
  options?: {onlyModuleId?: string; overrides?: Record<string, string>},
): DebugPacketStep[] {
  const targets = options?.onlyModuleId
    ? plan.modules.filter((m) => m.module.id === options.onlyModuleId)
    : plan.modules;

  const frames: DebugPacketStep[] = [];

  for (const summary of targets) {
    const mod = summary.module;
    const outs = mod.dataOutputs && mod.dataOutputs.length > 0
      ? mod.dataOutputs
      : [
          {
            key: 'data',
            label: 'Data Readout',
            dataType: 'hex' as const,
            registerOrFrame: `${mod.bus} frame`,
            sampleValue: '0x1A 0x2B',
            direction: 'module-to-board' as const,
          },
        ];

    const primaryOut = outs[tick % outs.length];
    const value = synthesizeSampleValue(mod, primaryOut, tick, options?.overrides?.[primaryOut.key]);
    const displayValue = primaryOut.unit && !value.includes(primaryOut.unit) ? `${value} ${primaryOut.unit}` : value;
    const map = lineMap[mod.id] ?? {setupLines: [], requestLine: 1, readLine: 1, actionLine: 1};

    const reqConn =
      findPrimaryConn(
        summary.connections,
        mod.bus === 'SPI' ? 'MOSI' : mod.id === 'hc-sr04' ? 'TRIG' : undefined,
        'board-to-module',
      ) ?? summary.connections[0];
    const resConn =
      findPrimaryConn(summary.connections, primaryOut.pinName, primaryOut.direction === 'board-to-module' ? 'board-to-module' : 'module-to-board') ??
      reqConn;

    if (!reqConn || !resConn) continue;

    const reqHex =
      mod.bus === 'I2C'
        ? `${(mod.i2cAddresses?.[0] ?? '0x00').replace(/^0x/i, '').toUpperCase()} W ${randomHexBytes(tick + 3, 2)}`
        : mod.bus === 'SPI'
          ? `CMD ${randomHexBytes(tick + 7, 2)}`
          : value === 'ON'
            ? '00 (LOW)'
            : value === 'OFF'
              ? '01 (HIGH)'
              : 'PULSE 10µs';

    const respHex = primaryOut.dataType === 'hex' ? value : randomHexBytes(tick + mod.id.length * 13, 4);
    const shortTag = `${primaryOut.label.split(' ')[0]}: ${displayValue}`.slice(0, 18);

    // Phase 1: Board -> Module request / command
    frames.push({
      id: `${mod.id}-${tick}-req`,
      tick,
      moduleId: mod.id,
      moduleShortName: mod.shortName,
      bus: mod.bus,
      pinName: reqConn.modulePin.name,
      boardPinName: reqConn.boardPin.name,
      direction: 'board-to-module',
      wireColor: '#38bdf8',
      phase: 'request',
      label: primaryOut.direction === 'board-to-module' ? displayValue.slice(0, 12) : `REQ ${mod.bus}`,
      rawHex: reqHex,
      decodedKey: primaryOut.key,
      decodedLabel: primaryOut.label,
      decodedValue: primaryOut.direction === 'board-to-module' ? displayValue : primaryOut.registerOrFrame ?? 'Poll',
      codeLine: map.requestLine,
      codeSummary:
        primaryOut.direction === 'board-to-module'
          ? `Writing ${displayValue} to ${mod.shortName} on ${reqConn.boardPin.name} (${reqConn.modulePin.name})`
          : `Requesting ${primaryOut.registerOrFrame ?? primaryOut.label} from ${mod.shortName} via ${reqConn.boardPin.name}`,
    });

    // Phase 2: Module -> Board data packet (or ACK for actuators)
    frames.push({
      id: `${mod.id}-${tick}-res`,
      tick,
      moduleId: mod.id,
      moduleShortName: mod.shortName,
      bus: mod.bus,
      pinName: resConn.modulePin.name,
      boardPinName: resConn.boardPin.name,
      direction: primaryOut.direction === 'board-to-module' ? 'board-to-module' : 'module-to-board',
      wireColor: primaryOut.direction === 'board-to-module' ? '#4ade80' : '#a78bfa',
      phase: 'response',
      label: shortTag,
      rawHex: respHex,
      decodedKey: primaryOut.key,
      decodedLabel: primaryOut.label,
      decodedValue: displayValue,
      codeLine: map.readLine,
      codeSummary:
        primaryOut.direction === 'board-to-module'
          ? `${mod.shortName} latched ${displayValue} via ${resConn.modulePin.name}`
          : `${mod.shortName} sent [${respHex}] on ${resConn.modulePin.name} → ${resConn.boardPin.name} (${displayValue})`,
    });

    // Phase 3: Firmware processes & logs to Serial
    const serialLine = `[${mod.shortName}] ${primaryOut.key}=${displayValue} (raw: ${respHex}) via ${resConn.boardPin.name}`;
    frames.push({
      id: `${mod.id}-${tick}-act`,
      tick,
      moduleId: mod.id,
      moduleShortName: mod.shortName,
      bus: mod.bus,
      pinName: resConn.modulePin.name,
      boardPinName: resConn.boardPin.name,
      direction: 'module-to-board',
      wireColor: '#28e5f5',
      phase: 'action',
      label: 'LOG OK',
      rawHex: respHex,
      decodedKey: primaryOut.key,
      decodedLabel: primaryOut.label,
      decodedValue: displayValue,
      codeLine: map.actionLine,
      codeSummary: `Code prints ${primaryOut.key}=${displayValue} to Serial console`,
      serialLine,
    });
  }

  return frames;
}
