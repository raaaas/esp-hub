// SPDX-License-Identifier: Apache-2.0
// Unit tests for datasheet-accurate boards, module library, wiring resolver, and free datasheet parser.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_BOARDS,
  BUILTIN_MODULES,
  HARDWARE_TEMPLATES,
  buildHardwareGitHubPath,
  computeModuleWiring,
  getBoardForChip,
  sanitizeHardwareSpec,
} from './hardwareCatalog';
import {parseDatasheetText, stripHtmlToPlainText} from './datasheetParser';

test('built-in boards and modules have valid pinouts and HTTPS reference URLs', () => {
  assert.ok(BUILTIN_BOARDS.length >= 5);
  assert.ok(BUILTIN_MODULES.length >= 10);

  for (const board of BUILTIN_BOARDS) {
    assert.ok(board.leftPins.length > 0 && board.rightPins.length > 0);
    assert.match(board.datasheetUrl, /^https:\/\//);
    assert.match(board.pinoutRefUrl, /^https:\/\//);
  }

  for (const mod of BUILTIN_MODULES) {
    assert.ok(mod.pins.length >= 3);
    assert.match(mod.datasheetUrl, /^https:\/\//);
    assert.match(mod.referenceUrl, /^https:\/\//);
  }
});

test('CC1101 and RC522 wire strictly to 3V3 (never 5V) using board SPI bus', () => {
  const c3 = getBoardForChip('esp32c3');
  const cc1101 = BUILTIN_MODULES.find((m) => m.id === 'cc1101')!;
  const rc522 = BUILTIN_MODULES.find((m) => m.id === 'rc522')!;

  const ccPlan = computeModuleWiring(c3, cc1101);
  const ccPower = ccPlan.connections.find((c) => c.modulePin.roles.includes('power'));
  assert.equal(ccPower?.boardPin.name, '3V3');
  assert.equal(ccPlan.connections.find((c) => c.modulePin.name === 'SCK')?.boardPin.gpio, c3.defaultSpi.sck);
  assert.equal(ccPlan.connections.find((c) => c.modulePin.name === 'MOSI')?.boardPin.gpio, c3.defaultSpi.mosi);
  assert.equal(ccPlan.connections.find((c) => c.modulePin.name === 'MISO')?.boardPin.gpio, c3.defaultSpi.miso);
  assert.equal(ccPlan.connections.find((c) => c.modulePin.name === 'CSN')?.boardPin.gpio, c3.defaultSpi.cs);

  const rcPlan = computeModuleWiring(c3, rc522);
  const rcPower = rcPlan.connections.find((c) => c.modulePin.roles.includes('power'));
  assert.equal(rcPower?.boardPin.name, '3V3');
  const rcSdaPin = rcPlan.connections.find((c) => c.modulePin.name === 'SDA');
  assert.equal(rcSdaPin?.signalLabel, 'SPI CS');
});

test('BME280 wires to I2C bus and HC-SR04 flags 5V ECHO voltage divider warning', () => {
  const wroom = BUILTIN_BOARDS.find((b) => b.id === 'esp32-devkitc-v4')!;
  const bme = BUILTIN_MODULES.find((m) => m.id === 'bme280')!;
  const hcsr = BUILTIN_MODULES.find((m) => m.id === 'hc-sr04')!;

  const bmePlan = computeModuleWiring(wroom, bme);
  assert.equal(bmePlan.connections.find((c) => c.modulePin.name === 'SDA')?.boardPin.gpio, 21);
  assert.equal(bmePlan.connections.find((c) => c.modulePin.name === 'SCL')?.boardPin.gpio, 22);

  const srPlan = computeModuleWiring(wroom, hcsr);
  assert.equal(srPlan.connections.find((c) => c.modulePin.name === 'VCC')?.boardPin.name, '5V');
  assert.ok(srPlan.warnings.some((w) => w.toLowerCase().includes('voltage divider')));
});

test('parseDatasheetText extracts Markdown table CC1101-style RF transceiver accurately', () => {
  const sample = `# CC1101 Sub-GHz RF Transceiver
Operating Voltage: 1.8V to 3.6V (3.3V only, not 5V tolerant)
Current: 29 mA TX
| 1 | GND | Ground |
| 2 | VCC | 3.3V supply only |
| 3 | GDO0 | Digital interrupt output |
| 4 | CSN | SPI chip select active-low |
| 5 | SCK | SPI clock input |
| 6 | MOSI | SPI data in |
| 7 | MISO | SPI data out |`;

  const res = parseDatasheetText(sample);
  assert.equal(res.spec.kind, 'rf');
  assert.equal(res.confidence, 'high');
  assert.equal(res.extractedPinCount, 7);
  const rfMod = res.spec as Extract<typeof res.spec, {bus: string}>;
  assert.equal(rfMod.bus, 'SPI');
  assert.equal(rfMod.fiveVoltTolerant, false);
  assert.ok(rfMod.warnings.some((w) => w.includes('3.3V ONLY')));
});

test('parseDatasheetText extracts CSV sensor and I2C address', () => {
  const csv = `SHT31 Humidity Sensor
Supply: 3.3V, I2C address 0x44, pull-up resistor recommended
1,VCC,3.3V power supply
2,GND,Ground
3,SCL,I2C clock
4,SDA,I2C data`;

  const res = parseDatasheetText(csv);
  assert.equal(res.spec.kind, 'sensor');
  assert.equal(res.extractedPinCount, 4);
  const sensorMod = res.spec as Extract<typeof res.spec, {bus: string}>;
  assert.equal(sensorMod.bus, 'I2C');
  assert.deepEqual(sensorMod.i2cAddresses, ['0x44']);
});

test('stripHtmlToPlainText and sanitizeHardwareSpec reject javascript URLs and preserve paths', () => {
  const plain = stripHtmlToPlainText('<html><script>alert(1)</script><tr><td>1</td><td>VCC</td><td>3.3V</td></tr></html>');
  assert.ok(!plain.includes('alert(1)'));
  assert.ok(plain.includes('VCC'));

  const sanitized = sanitizeHardwareSpec({
    ...HARDWARE_TEMPLATES.module,
    datasheetUrl: 'javascript:alert(1)',
  });
  assert.ok(sanitized);
  assert.equal(sanitized?.datasheetUrl, '');
  assert.equal(buildHardwareGitHubPath(HARDWARE_TEMPLATES.board), 'hardware/boards/my-esp32-board.json');
  assert.equal(buildHardwareGitHubPath(HARDWARE_TEMPLATES.relay), 'hardware/modules/relay-2ch-5v.json');
});

test('multi-module wiring shares SPI bus, assigns unique CS pins, and locks existing module pins', async () => {
  const {computeMultiModuleWiring} = await import('./hardwareCatalog');
  const c3 = getBoardForChip('esp32c3');
  const origLeft = c3.leftPins.map((p) => p.name);
  const origRight = c3.rightPins.map((p) => p.name);
  const cc1101 = BUILTIN_MODULES.find((m) => m.id === 'cc1101')!;
  const rc522 = BUILTIN_MODULES.find((m) => m.id === 'rc522')!;
  const relay = BUILTIN_MODULES.find((m) => m.id === 'relay-1ch')!;

  // Step 1: wire CC1101 alone — CSN must claim exact board default SPI CS (GPIO7)
  const step1 = computeMultiModuleWiring(c3, [cc1101]);
  const ccPinsStep1 = Object.fromEntries(
    step1.connections.map((c) => [c.modulePin.name, c.boardPin.name]),
  );
  assert.equal(ccPinsStep1.CSN, `GPIO${c3.defaultSpi.cs}`);

  // Step 2: add RC522 RFID + 5V Relay while passing locked assignmentMap
  const step2 = computeMultiModuleWiring(c3, [cc1101, rc522, relay], step1.assignmentMap);

  // Fixed physical board pins MUST NEVER change
  assert.deepEqual(c3.leftPins.map((p) => p.name), origLeft);
  assert.deepEqual(c3.rightPins.map((p) => p.name), origRight);

  // CC1101 keeps its exact previous pins
  const ccConnsStep2 = step2.connections.filter((c) => c.moduleId === 'cc1101');
  for (const c of ccConnsStep2) {
    assert.equal(c.boardPin.name, ccPinsStep1[c.modulePin.name], `CC1101 ${c.modulePin.name} shifted!`);
  }

  // CC1101 and RC522 share SCK/MOSI/MISO/3V3/GND accurately
  const rcConns = step2.connections.filter((c) => c.moduleId === 'rc522');
  assert.equal(rcConns.find((c) => c.modulePin.name === 'SCK')?.boardPin.name, ccPinsStep1.SCK);
  assert.equal(rcConns.find((c) => c.modulePin.name === 'MOSI')?.boardPin.name, ccPinsStep1.MOSI);
  assert.equal(rcConns.find((c) => c.modulePin.name === 'MISO')?.boardPin.name, ccPinsStep1.MISO);
  assert.equal(rcConns.find((c) => c.modulePin.name === '3.3V')?.boardPin.name, '3V3');

  // CS pins MUST be distinct!
  assert.notEqual(
    rcConns.find((c) => c.modulePin.name === 'SDA')?.boardPin.name,
    ccPinsStep1.CSN,
  );

  // Relay uses 5V supply and gets its own non-conflicting IN GPIO
  const relayPower = step2.connections.find((c) => c.moduleId === 'relay-1ch' && c.modulePin.name === 'VCC');
  assert.equal(relayPower?.boardPin.name, '5V');
  assert.equal(step2.conflicts.length, 0);

  // Removing RC522 keeps CC1101 & Relay pins untouched
  const step3 = computeMultiModuleWiring(c3, [cc1101, relay], step2.assignmentMap);
  const relayInStep2 = step2.connections.find((c) => c.moduleId === 'relay-1ch' && c.modulePin.name === 'IN')?.boardPin.name;
  const relayInStep3 = step3.connections.find((c) => c.moduleId === 'relay-1ch' && c.modulePin.name === 'IN')?.boardPin.name;
  assert.equal(relayInStep3, relayInStep2);
});

test('multi-module I2C shares SDA/SCL and flags duplicate I2C address collisions', async () => {
  const {computeMultiModuleWiring} = await import('./hardwareCatalog');
  const wroom = BUILTIN_BOARDS.find((b) => b.id === 'esp32-devkitc-v4')!;
  const bme = BUILTIN_MODULES.find((m) => m.id === 'bme280')!;
  const oled = BUILTIN_MODULES.find((m) => m.id === 'ssd1306-oled')!;

  const clean = computeMultiModuleWiring(wroom, [bme, oled]);
  assert.equal(clean.conflicts.length, 0);
  const bmeSda = clean.connections.find((c) => c.moduleId === 'bme280' && c.modulePin.name === 'SDA')?.boardPin.name;
  const oledSda = clean.connections.find((c) => c.moduleId === 'ssd1306-oled' && c.modulePin.name === 'SDA')?.boardPin.name;
  assert.equal(bmeSda, 'GPIO21');
  assert.equal(oledSda, 'GPIO21');

  // Two BME280s at default 0x76 collide
  const dupe = computeMultiModuleWiring(wroom, [bme, {...bme, id: 'bme280-b', shortName: 'BME280 #2'}]);
  assert.ok(dupe.conflicts.some((c) => c.includes('0x76')));
});

test('datasheetParser extracts output data specs from sensors, RF, and relays', () => {
  const bmeText = `BME280 Environmental Sensor
Supply: 3.3V, I2C address 0x76
Temperature -40 to +85 °C (reg 0xFA), Humidity %RH, Barometric Pressure hPa (reg 0xF7)
| 1 | VCC | 3.3V |
| 2 | GND | Ground |
| 3 | SCL | I2C clock |
| 4 | SDA | I2C data |`;
  const parsed = parseDatasheetText(bmeText);
  const mod = parsed.spec as Extract<typeof parsed.spec, {dataOutputs?: unknown[]}>;
  assert.ok(Array.isArray(mod.dataOutputs) && mod.dataOutputs.length >= 3);
  assert.ok(mod.dataOutputs?.some((d) => (d as {key: string}).key === 'temp_c'));
  assert.ok(mod.dataOutputs?.some((d) => (d as {key: string}).key === 'humidity_pct'));
  assert.ok(mod.dataOutputs?.some((d) => (d as {key: string}).key === 'pressure_hpa'));
});

test('multi-module codegen produces runnable MicroPython and valid live debugger line mappings', async () => {
  const {computeMultiModuleWiring} = await import('./hardwareCatalog');
  const {generateMultiModuleCode, buildModuleDebugFrames} = await import('./moduleCodeGen');
  const {runMicroPythonProgram} = await import('./micropythonSim');

  const c3 = getBoardForChip('esp32c3');
  const cc1101 = BUILTIN_MODULES.find((m) => m.id === 'cc1101')!;
  const rc522 = BUILTIN_MODULES.find((m) => m.id === 'rc522')!;
  const bme280 = BUILTIN_MODULES.find((m) => m.id === 'bme280')!;

  const plan = computeMultiModuleWiring(c3, [cc1101, rc522, bme280]);
  const py = generateMultiModuleCode(c3, plan, 'micropython');
  const cpp = generateMultiModuleCode(c3, plan, 'cpp');

  // Verify exact locked pins appear inside generated code
  const ccCsGpio = plan.connections.find((c) => c.moduleId === 'cc1101' && c.modulePin.name === 'CSN')!.boardPin.gpio;
  assert.ok(py.code.includes(`Pin(${ccCsGpio}, Pin.OUT)`));
  assert.ok(cpp.code.includes(`= ${ccCsGpio};`));

  // Generated MicroPython must actually execute cleanly in the simulator!
  const sim = runMicroPythonProgram(py.code, {maxMs: 4000});
  assert.equal(sim.ok, true, `Simulator failed on generated code: ${sim.error}`);
  assert.ok(sim.serialText.includes('CC1101 RF'));
  assert.ok(sim.serialText.includes('RC522 RFID'));
  assert.ok(sim.serialText.includes('BME280 Sensor'));

  // Debugger frames must map to valid 1-indexed lines and honor injected overrides
  const totalLines = py.code.split('\n').length;
  const frames = buildModuleDebugFrames(plan, py.lineMap, 1, {
    onlyModuleId: 'bme280',
    overrides: {humidity_pct: '72.4', temp_c: '31.4', pressure_hpa: '1009.4'},
  });
  assert.equal(frames.length, 3);
  assert.deepEqual(
    frames.map((f) => f.phase),
    ['request', 'response', 'action'],
  );
  for (const f of frames) {
    assert.ok(f.codeLine >= 1 && f.codeLine <= totalLines, `Invalid codeLine ${f.codeLine} / ${totalLines}`);
  }
  assert.ok(frames[2].serialLine?.includes('BME280 Sensor'));
});

