import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CTRL_A,
  CTRL_B,
  CTRL_C,
  CTRL_D,
  buildRawReplSequence,
  parseRawReplResponse,
} from './rawRepl';
import {ESP32C3_CYCLES_PER_MS, runMicroPythonProgram} from './micropythonSim';
import {
  DEFAULT_ARDUINO_BLINK,
  DEFAULT_MICROPYTHON_BLINK,
  STARTER_PROJECTS,
  buildProjectFolderFiles,
  decodeProjectFromHash,
  decodeReplayFromHash,
  encodeProjectToHash,
  encodeReplayToHash,
  remixProject,
} from './projectFormat';
import {
  ARDUINO_WASM_PACKS,
  UNSUPPORTED_ARDUINO_WASM_CHIPS,
  checkArduinoSketch,
  getArduinoPackForChip,
  shouldWarnPhoneDownload,
} from './arduinoWasm';
import {buildVerifiedReplay, sampleRunAtCycle} from './replayEngine';
import {GAME_LEVELS, runAndGradeGame, runSignalCityPair} from './games';

test('rawRepl builds valid Ctrl-C/Ctrl-A/code/Ctrl-D/Ctrl-B sequence and parses OK response', () => {
  const frame = buildRawReplSequence('print("hi")\r\nprint(1)');
  assert.equal(frame.interrupt, CTRL_C + CTRL_C);
  assert.equal(frame.enterRaw, CTRL_A);
  assert.equal(frame.execute, CTRL_D);
  assert.equal(frame.exitRaw, CTRL_B);
  assert.equal(frame.code, 'print("hi")\nprint(1)');
  assert.ok(frame.chunks.length >= 1);

  const ok = parseRawReplResponse(`raw REPL; CTRL-B to exit\r\n>OKhello\n${CTRL_D}${CTRL_D}>`);
  assert.equal(ok.ok, true);
  assert.equal(ok.stdout, 'hello\n');
  assert.equal(ok.stderr, '');

  const err = parseRawReplResponse(`OK${CTRL_D}NameError: x${CTRL_D}>`);
  assert.equal(err.ok, false);
  assert.equal(err.stderr, 'NameError: x');
});

test('micropythonSim blinks LED on GPIO8 and reacts to clickable button input on GPIO9', () => {
  const unpressed = runMicroPythonProgram(DEFAULT_MICROPYTHON_BLINK, {inputs: []});
  assert.equal(unpressed.ok, true);
  assert.ok(unpressed.gpioLog.some((e) => e.pin === 8 && e.value === 1));
  assert.ok(unpressed.gpioLog.some((e) => e.pin === 8 && e.value === 0));
  assert.equal(unpressed.buzzerLog.filter((b) => b.duty > 0).length, 0);

  const pressed = runMicroPythonProgram(DEFAULT_MICROPYTHON_BLINK, {
    inputs: [{cycle: 100 * ESP32C3_CYCLES_PER_MS, kind: 'button', pin: 9, value: 0}],
  });
  assert.equal(pressed.ok, true);
  assert.ok(pressed.serialText.includes('Button pressed!'));
  assert.ok(pressed.buzzerLog.some((b) => b.pin === 4 && b.duty > 0));
});

test('projectFormat encodes/decodes #project hash safely and preserves remixedFrom', () => {
  const starter = STARTER_PROJECTS[0];
  const hash = encodeProjectToHash(starter);
  assert.ok(hash.startsWith('#project='));
  const decoded = decodeProjectFromHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.manifest.name, starter.manifest.name);
  assert.equal(decoded.code, starter.code);

  const remixed = remixProject(decoded, 'maker-jane');
  assert.equal(remixed.manifest.remixedFrom, `${starter.manifest.author}/${starter.manifest.id}@${starter.manifest.version}`);
  assert.equal(remixed.manifest.author, 'maker-jane');

  const files = buildProjectFolderFiles(remixed);
  assert.ok(files['esphub.json']);
  assert.ok(files['main.py']);
  assert.ok(files['README.md']);

  assert.equal(decodeProjectFromHash('#project=not-valid'), null);
});

test('arduinoWasm covers documented ESP chips and excludes S2/H2/P4', () => {
  assert.equal(ARDUINO_WASM_PACKS.length, 5);
  assert.ok(getArduinoPackForChip('esp32c3'));
  assert.ok(getArduinoPackForChip('esp8266'));
  for (const chip of UNSUPPORTED_ARDUINO_WASM_CHIPS) {
    assert.equal(getArduinoPackForChip(chip), null);
  }
  assert.equal(shouldWarnPhoneDownload(42, true), true);
  assert.equal(shouldWarnPhoneDownload(42, false), false);

  const check = checkArduinoSketch(DEFAULT_ARDUINO_BLINK);
  assert.equal(check.valid, true);
  assert.equal(check.hasSetup, true);
  assert.equal(check.hasLoop, true);
  assert.ok(check.detectedPins.includes(8));
  assert.ok(check.detectedPins.includes(9));
  assert.equal(check.packHosted, false);
});

test('replayEngine verifies determinism and encodes shareable #replay hash', () => {
  const report = buildVerifiedReplay(
    STARTER_PROJECTS[1].code,
    [],
    {chip: 'esp32c3', title: 'SOS run'},
  );
  assert.equal(report.deterministic, true);
  assert.equal(report.mode, 'inputs-only');
  assert.equal(report.replay.outputs, undefined);

  const mid = sampleRunAtCycle(report.runA, 100 * ESP32C3_CYCLES_PER_MS);
  assert.equal(mid.pins[8], 1);

  const hash = encodeReplayToHash(report.replay);
  const decoded = decodeReplayFromHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.deterministic, true);
  assert.equal(decoded.title, 'SOS run');
});

test('all 6 games pass with their reference solutions and reject incomplete starter code', () => {
  for (const level of GAME_LEVELS) {
    if (level.id === 'signal-city') {
      const failRes = runSignalCityPair(level.starterCode, 'print("idle")');
      assert.equal(failRes.grade.passed, false, 'signal-city should fail without receiver');
      const passRes = runSignalCityPair(level.starterCode, level.solutionCode);
      assert.equal(passRes.grade.passed, true, 'signal-city should pass with sender + receiver');
      continue;
    }
    const failRes = runAndGradeGame(level, level.starterCode);
    assert.equal(failRes.grade.passed, false, `${level.id} starter should fail`);
    const passRes = runAndGradeGame(level, level.solutionCode);
    assert.equal(passRes.grade.passed, true, `${level.id} solution should pass: ${passRes.grade.feedback}`);
  }
});
