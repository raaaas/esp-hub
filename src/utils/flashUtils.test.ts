import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAggregateProgress,
  computeInstallStage,
  formatBytes,
  formatDuration,
  getChipHardwareProfile,
  getMethodShortLabel,
  getUsbBridgeLabel,
  inferFormFactorFromChip,
  matchReleaseAsset,
  parseFlashOffset,
  validateFlashOffset,
} from './flashUtils';
import {FIRMWARE_CATALOG} from '../data/catalog';

test('parseFlashOffset parses hex strings with and without 0x prefix', () => {
  assert.equal(parseFlashOffset('0x0'), 0);
  assert.equal(parseFlashOffset('0x10000'), 65536);
  assert.equal(parseFlashOffset('8000'), 32768);
  assert.equal(parseFlashOffset('   0x1000  '), 4096);
  assert.equal(parseFlashOffset('xyz'), null);
  assert.equal(parseFlashOffset(''), null);
});

test('validateFlashOffset enforces 4KB sector alignment', () => {
  const valid = validateFlashOffset('0x10000');
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.address, 0x10000);

  const unaligned = validateFlashOffset('0x10050');
  assert.equal(unaligned.ok, false);

  const garbage = validateFlashOffset('not-hex');
  assert.equal(garbage.ok, false);
});

test('formatBytes and formatDuration render readable units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2.5 * 1024 * 1024), '2.50 MB');
  assert.equal(formatDuration(14.32), '14.3s');
  assert.equal(formatDuration(75), '1m 15s');
});

test('matchReleaseAsset selects board-specific binary or merged fallback', () => {
  const bruce = FIRMWARE_CATALOG.find((item) => item.id === 'bruce')!;
  const cardputer = bruce.boards.find((b) => b.id === 'bruce-cardputer')!;
  const assets = [
    {name: 'Bruce-cyd.bin', size: 1000, downloadUrl: 'https://github.com/a.bin', isBinary: true},
    {name: 'Bruce-m5stack-cardputer.bin', size: 2000, downloadUrl: 'https://github.com/b.bin', isBinary: true},
    {name: 'source.zip', size: 5000, downloadUrl: 'https://github.com/c.zip', isBinary: false},
  ];
  assert.equal(matchReleaseAsset(assets, cardputer)?.name, 'Bruce-m5stack-cardputer.bin');

  const fallbackAssets = [
    {name: 'readme.zip', size: 500, downloadUrl: 'https://github.com/r.zip', isBinary: false},
    {name: 'generic-merged.bin', size: 1500, downloadUrl: 'https://github.com/g.bin', isBinary: true},
  ];
  assert.equal(matchReleaseAsset(fallbackAssets, cardputer)?.name, 'generic-merged.bin');

  const sweep = FIRMWARE_CATALOG.find((item) => item.id === 'signalsweep')!;
  const c5 = sweep.boards.find((b) => b.id === 'xiao-c5-sweep')!;
  const multiBins = [
    {name: 'c5-bootloader.bin', size: 20200, downloadUrl: 'https://github.com/bl.bin', isBinary: true},
    {name: 'c5-partitions.bin', size: 3072, downloadUrl: 'https://github.com/pt.bin', isBinary: true},
    {name: 'c5-signalsweep.bin', size: 1600000, downloadUrl: 'https://github.com/app.bin', isBinary: true},
  ];
  assert.equal(matchReleaseAsset(multiBins, c5)?.name, 'c5-signalsweep.bin');
});

test('computeAggregateProgress combines multi-segment flash writes accurately', () => {
  assert.equal(computeAggregateProgress([100, 300], 0, 50, 100), 13);
  assert.equal(computeAggregateProgress([100, 300], 1, 150, 300), 63);
  assert.equal(computeAggregateProgress([100, 300], 1, 300, 300), 100);
});

test('getUsbBridgeLabel and inferFormFactorFromChip identify ESP32 hardware accurately', () => {
  assert.equal(getUsbBridgeLabel(0x303a), 'Espressif Native USB-JTAG');
  assert.equal(getUsbBridgeLabel(0x10c4), 'Silicon Labs CP210x UART');
  assert.equal(getUsbBridgeLabel(0x1a86), 'WCH CH340 / CH343 / CH9102');
  assert.equal(inferFormFactorFromChip('ESP32-C6'), 'xiao-c6');
  assert.equal(inferFormFactorFromChip('ESP32-C5'), 'xiao-c6');
  assert.equal(inferFormFactorFromChip('ESP32-S3'), 'devkit-s3');
  assert.equal(inferFormFactorFromChip('ESP32-D0WD-V3'), 'classic-wroom');
});

test('getChipHardwareProfile returns Wi-Fi, CPU, storage, builder, and programming method', () => {
  const c6 = getChipHardwareProfile('ESP32-C6');
  assert.match(c6.wifiSpec, /Wi-Fi 6/);
  assert.equal(c6.defaultMethod, 'native-usb-auto');

  const cam = getChipHardwareProfile('ESP32-CAM v1');
  assert.equal(cam.builder, 'AI-Thinker');
  assert.equal(cam.defaultMethod, 'ftdi-cam-jumper');
  assert.match(cam.typicalPsram, /4 MB/);
});

test('computeInstallStage maps progress percent to the 5 install stages', () => {
  assert.equal(computeInstallStage(0, false, false), 0);
  assert.equal(computeInstallStage(15, true, false), 1);
  assert.equal(computeInstallStage(25, true, false), 2);
  assert.equal(computeInstallStage(64, true, false), 3);
  assert.equal(computeInstallStage(100, false, true), 4);
  assert.equal(getMethodShortLabel('ftdi-cam-jumper'), 'FTDI + IO0 Jumper');
  assert.equal(getMethodShortLabel('hold-g0-plug'), 'Hold G0 + USB');
});
