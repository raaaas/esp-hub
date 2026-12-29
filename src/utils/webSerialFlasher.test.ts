import test from 'node:test';
import assert from 'node:assert/strict';
import {
  disconnectEsp32,
  eraseEsp32Flash,
  flashEsp32Segments,
  listPairedEspPorts,
  runSimulatedFlash,
  type ConnectedDevice,
} from './webSerialFlasher';
import {FIRMWARE_CATALOG} from '../data/catalog';

function makeFakeDevice() {
  const calls: string[] = [];
  const loader = {
    eraseFlash: async () => {
      calls.push('eraseFlash');
    },
    writeFlash: async (options: {
      fileArray: Array<{address: number; data: Uint8Array}>;
      eraseAll: boolean;
      compress: boolean;
      reportProgress: (fileIndex: number, written: number, total: number) => void;
    }) => {
      calls.push(`writeFlash:${options.fileArray.length}:${options.eraseAll}:${options.compress}`);
      options.fileArray.forEach((_, index) => {
        assert.equal(options.fileArray[index].address >= 0, true);
        options.reportProgress(index, 50, 100);
        options.reportProgress(index, 100, 100);
      });
    },
    after: async (mode: string) => {
      calls.push(`after:${mode}`);
    },
  };
  const transport = {
    disconnect: async () => {
      calls.push('disconnect');
    },
  };
  const device = {loader, transport} as unknown as ConnectedDevice;
  return {device, calls};
}

test('flashEsp32Segments writes all segments, reports aggregate progress and hard-resets', async () => {
  const {device, calls} = makeFakeDevice();
  const progress: number[] = [];
  const logs: string[] = [];

  await flashEsp32Segments(
    device,
    [
      {fileName: 'bootloader.bin', address: 0x1000, data: new Uint8Array(1000)},
      {fileName: 'app.bin', address: 0x10000, data: new Uint8Array(3000)},
    ],
    true,
    (pct) => progress.push(pct),
    (level, text) => logs.push(`${level}:${text}`),
  );

  assert.deepEqual(calls, ['writeFlash:2:true:true', 'after:hard_reset']);
  assert.deepEqual(progress, [13, 25, 63, 100, 100]);
  assert.ok(logs.some((line) => line.startsWith('info:Preparing 2 segment(s)')));
  assert.ok(logs.some((line) => line.startsWith('ok:All segments written and verified via MD5.')));
  assert.ok(logs.some((line) => line.startsWith('ok:Hard resetting via RTS pin...')));
});

test('flashEsp32Segments rejects an empty flash segment list', async () => {
  const {device} = makeFakeDevice();
  await assert.rejects(
    flashEsp32Segments(
      device,
      [],
      false,
      () => undefined,
      () => undefined,
    ),
    /No binary segments selected to flash/,
  );
});

test('flashEsp32Segments tolerates a missing hard-reset handler', async () => {
  const {device, calls} = makeFakeDevice();
  (device.loader as unknown as {after: () => Promise<void>}).after = async () => {
    calls.push('after:throws');
    throw new Error('reset unsupported');
  };
  const logs: string[] = [];
  await flashEsp32Segments(
    device,
    [{fileName: 'app.bin', address: 0x0, data: new Uint8Array(64)}],
    false,
    () => undefined,
    (level, text) => logs.push(`${level}:${text}`),
  );
  assert.ok(calls.includes('after:throws'));
  assert.ok(logs.some((line) => line.includes('Tap the EN / RST button')));
});

test('eraseEsp32Flash and disconnectEsp32 call the underlying transport', async () => {
  const {device, calls} = makeFakeDevice();
  const logs: string[] = [];
  await eraseEsp32Flash(device, (level, text) => logs.push(`${level}:${text}`));
  await disconnectEsp32(device, (level, text) => logs.push(`${level}:${text}`));
  assert.deepEqual(calls, ['eraseFlash', 'disconnect']);
  assert.ok(logs.some((line) => line.includes('Full chip erase complete.')));
  assert.ok(logs.some((line) => line.includes('Serial port closed cleanly.')));

  // Null device disconnect is a no-op.
  await disconnectEsp32(null, () => undefined);
});

test('listPairedEspPorts returns an empty list when Web Serial is unavailable', async () => {
  const ports = await listPairedEspPorts();
  assert.deepEqual(ports, []);
});

test('runSimulatedFlash completes deterministically with progress and logs, and supports abort', async () => {
  if (typeof window === 'undefined') {
    (globalThis as unknown as {window: typeof globalThis}).window = globalThis;
  }
  const firmware = FIRMWARE_CATALOG[0];
  const board = firmware.boards[0];
  const progress: number[] = [];
  const logs: string[] = [];

  await runSimulatedFlash(
    firmware,
    board,
    'sim-test-merged.bin',
    '0x0',
    921600,
    true,
    (pct) => progress.push(pct),
    (level, text) => logs.push(`${level}:${text}`),
    new AbortController().signal,
  );

  assert.ok(progress.length > 5);
  assert.equal(progress[progress.length - 1], 100);
  for (let i = 1; i < progress.length; i += 1) {
    assert.ok(progress[i] >= progress[i - 1], 'progress must be monotonic');
  }
  assert.ok(logs.some((line) => line.includes('[DRY-RUN]')));
  assert.ok(logs.some((line) => line.includes('Chip erase completed successfully.')));
  assert.ok(logs.some((line) => line.includes('Dry-run complete.')));

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    runSimulatedFlash(
      firmware,
      board,
      'sim-abort.bin',
      '0x0',
      921600,
      false,
      () => undefined,
      () => undefined,
      controller.signal,
    ),
    /Aborted/,
  );
});
