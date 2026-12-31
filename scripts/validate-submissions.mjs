#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const VALID_KINDS = new Set([
  'board',
  'rf',
  'rfid',
  'sensor',
  'display',
  'relay',
  'storage',
  'actuator',
  'other',
]);
const VALID_BUSES = new Set(['SPI', 'I2C', 'UART', '1-Wire', 'GPIO', 'PWM', 'ADC', 'Mixed']);
const VALID_DIRECTIONS = new Set(['module-to-board', 'board-to-module', 'bidirectional']);
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function isHttpsUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function listJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, {withFileTypes: true})
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

function validatePinList(pins, label, relPath, errors, warnings) {
  if (!Array.isArray(pins) || pins.length === 0) {
    errors.push(`${relPath}: "${label}" must be a non-empty array.`);
    return;
  }
  const seenNums = new Set();
  for (const [idx, pin] of pins.entries()) {
    const pLabel = `${relPath}: ${label}[${idx}]`;
    if (!pin || typeof pin !== 'object') {
      errors.push(`${pLabel} must be an object.`);
      continue;
    }
    if (typeof pin.name !== 'string' || !pin.name.trim()) {
      errors.push(`${pLabel}.name must be a non-empty string.`);
    }
    if (typeof pin.num === 'number') {
      if (seenNums.has(pin.num)) {
        warnings.push(`${pLabel} duplicates pin num ${pin.num}.`);
      }
      seenNums.add(pin.num);
    }
    if (!Array.isArray(pin.roles) || pin.roles.length === 0) {
      errors.push(`${pLabel}.roles must be a non-empty array.`);
    }
    if (typeof pin.voltage === 'string' && pin.voltage.includes('5V!')) {
      warnings.push(`${pLabel} (${pin.name}) marks 5V! logic — ensure a divider warning is present.`);
    }
  }
}

function validateHardwareFile(filePath, {isTemplate, seenIds, errors, warnings}) {
  const relPath = path.relative(ROOT, filePath);
  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`${relPath}: invalid JSON (${err.message}).`);
    return;
  }

  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    errors.push(`${relPath}: root value must be a JSON object.`);
    return;
  }

  if (spec.formatVersion !== 1) {
    errors.push(`${relPath}: formatVersion must be 1.`);
  }
  if (!VALID_KINDS.has(spec.kind)) {
    errors.push(`${relPath}: invalid kind "${spec.kind}".`);
  }
  if (typeof spec.id !== 'string' || !ID_RE.test(spec.id)) {
    errors.push(`${relPath}: id "${spec.id}" must be lowercase kebab-case.`);
  } else {
    if (!isTemplate) {
      const expectedName = `${spec.id}.json`;
      if (path.basename(filePath) !== expectedName) {
        errors.push(`${relPath}: filename must match id ("${expectedName}").`);
      }
      if (seenIds.has(spec.id)) {
        errors.push(`${relPath}: duplicate hardware id "${spec.id}" (already in ${seenIds.get(spec.id)}).`);
      } else {
        seenIds.set(spec.id, relPath);
      }
    }
  }

  if (typeof spec.name !== 'string' || !spec.name.trim()) {
    errors.push(`${relPath}: name must be a non-empty string.`);
  }
  if (typeof spec.shortName !== 'string' || !spec.shortName.trim()) {
    errors.push(`${relPath}: shortName must be a non-empty string.`);
  }
  if (typeof spec.description !== 'string' || !spec.description.trim()) {
    errors.push(`${relPath}: description must be a non-empty string.`);
  }
  if (!isHttpsUrl(spec.datasheetUrl)) {
    errors.push(`${relPath}: datasheetUrl must be a valid https:// URL.`);
  }

  if (spec.kind === 'board') {
    if (!isHttpsUrl(spec.pinoutRefUrl)) {
      errors.push(`${relPath}: board pinoutRefUrl must be a valid https:// URL.`);
    }
    if (typeof spec.chip !== 'string' || !spec.chip.trim()) {
      errors.push(`${relPath}: board chip must be a non-empty string.`);
    }
    validatePinList(spec.leftPins, 'leftPins', relPath, errors, warnings);
    validatePinList(spec.rightPins, 'rightPins', relPath, errors, warnings);
  } else {
    if (!isHttpsUrl(spec.referenceUrl)) {
      errors.push(`${relPath}: module referenceUrl must be a valid https:// URL.`);
    }
    if (!VALID_BUSES.has(spec.bus)) {
      errors.push(`${relPath}: invalid bus "${spec.bus}".`);
    }
    validatePinList(spec.pins, 'pins', relPath, errors, warnings);

    const warnList = Array.isArray(spec.warnings) ? spec.warnings : [];
    const warnText = warnList.join(' ').toLowerCase();

    if (spec.fiveVoltTolerant === false) {
      if (warnList.length === 0) {
        errors.push(`${relPath}: 3.3V-only module (fiveVoltTolerant: false) must include at least one warning.`);
      } else if (!warnText.includes('3.3v') && !warnText.includes('5v')) {
        warnings.push(`${relPath}: consider mentioning "3.3V only / not 5V tolerant" explicitly in warnings.`);
      }
    }

    if (spec.kind === 'relay' && !/(mains|high-voltage|ac\b|isolate)/.test(warnText)) {
      errors.push(`${relPath}: relay modules must include an AC mains isolation/safety warning.`);
    }

    if (spec.dataOutputs !== undefined) {
      if (!Array.isArray(spec.dataOutputs)) {
        errors.push(`${relPath}: dataOutputs must be an array when provided.`);
      } else {
        for (const [idx, out] of spec.dataOutputs.entries()) {
          if (!out || typeof out !== 'object') {
            errors.push(`${relPath}: dataOutputs[${idx}] must be an object.`);
            continue;
          }
          if (typeof out.key !== 'string' || !out.key.trim()) {
            errors.push(`${relPath}: dataOutputs[${idx}].key must be a non-empty string.`);
          }
          if (typeof out.label !== 'string' || !out.label.trim()) {
            errors.push(`${relPath}: dataOutputs[${idx}].label must be a non-empty string.`);
          }
          if (out.direction && !VALID_DIRECTIONS.has(out.direction)) {
            errors.push(`${relPath}: dataOutputs[${idx}].direction "${out.direction}" is invalid.`);
          }
        }
      }
    }
  }
}

function validateHubStore(filePath, errors) {
  if (!fs.existsSync(filePath)) return 0;
  const relPath = path.relative(ROOT, filePath);
  let store;
  try {
    store = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`${relPath}: invalid JSON (${err.message}).`);
    return 0;
  }
  if (!store || typeof store !== 'object') {
    errors.push(`${relPath}: root value must be an object.`);
    return 0;
  }
  const submissions = Array.isArray(store.submissions) ? store.submissions : [];
  const seenIds = new Set();
  for (const [idx, item] of submissions.entries()) {
    const label = `${relPath}: submissions[${idx}]`;
    if (!item || typeof item !== 'object') {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (typeof item.id !== 'string' || !item.id.trim()) {
      errors.push(`${label}.id must be a non-empty string.`);
    } else if (seenIds.has(item.id)) {
      errors.push(`${label}: duplicate submission id "${item.id}".`);
    } else {
      seenIds.add(item.id);
    }
    if (typeof item.repo !== 'string' || !REPO_RE.test(item.repo)) {
      errors.push(`${label}.repo "${item.repo}" must match owner/repo.`);
    }
    if (!isHttpsUrl(item.repoUrl)) {
      errors.push(`${label}.repoUrl must be a valid https:// URL.`);
    }
    if (typeof item.name !== 'string' || !item.name.trim()) {
      errors.push(`${label}.name must be a non-empty string.`);
    }
    if (!Array.isArray(item.chips) || item.chips.length === 0) {
      errors.push(`${label}.chips must be a non-empty array.`);
    }
  }
  return submissions.length;
}

const errors = [];
const warnings = [];
const seenIds = new Map();

const templateFiles = listJsonFiles(path.join(ROOT, 'hardware', 'templates'));
const boardFiles = listJsonFiles(path.join(ROOT, 'hardware', 'boards'));
const moduleFiles = listJsonFiles(path.join(ROOT, 'hardware', 'modules'));

for (const file of templateFiles) {
  validateHardwareFile(file, {isTemplate: true, seenIds, errors, warnings});
}
for (const file of boardFiles) {
  validateHardwareFile(file, {isTemplate: false, seenIds, errors, warnings});
}
for (const file of moduleFiles) {
  validateHardwareFile(file, {isTemplate: false, seenIds, errors, warnings});
}

const submissionCount = validateHubStore(path.join(ROOT, 'data', 'hub-store.json'), errors);

for (const msg of warnings) {
  console.warn(`[warn] ${msg}`);
}

if (errors.length > 0) {
  console.error(`\nSubmission validation failed with ${errors.length} error(s):`);
  for (const msg of errors) {
    console.error(`  - ${msg}`);
  }
  process.exit(1);
}

console.log(
  `Submission validation passed: ${templateFiles.length} template(s), ${boardFiles.length} board(s), ${moduleFiles.length} module(s), ${submissionCount} hub submission(s).`,
);
