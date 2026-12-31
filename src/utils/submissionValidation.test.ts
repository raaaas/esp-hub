import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildHardwareGitHubPath,
  isSafeHttpUrl,
  sanitizeHardwareSpec,
} from './hardwareCatalog';

const ROOT = process.cwd();

function readJsonDir(relDir: string): Array<{file: string; data: unknown}> {
  const dir = path.join(ROOT, relDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, {withFileTypes: true})
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => ({
      file: path.join(relDir, entry.name),
      data: JSON.parse(fs.readFileSync(path.join(dir, entry.name), 'utf8')) as unknown,
    }));
}

test('all hardware templates sanitize cleanly and map to valid GitHub paths', () => {
  const templates = readJsonDir('hardware/templates');
  assert.ok(templates.length >= 4, 'expected board, module, sensor, and relay templates');

  for (const {file, data} of templates) {
    const spec = sanitizeHardwareSpec(data);
    assert.ok(spec, `template ${file} should pass sanitizeHardwareSpec`);
    assert.ok(isSafeHttpUrl(spec.datasheetUrl), `${file} needs a safe datasheetUrl`);
    const refUrl = spec.kind === 'board' ? spec.pinoutRefUrl : spec.referenceUrl;
    assert.ok(isSafeHttpUrl(refUrl), `${file} needs a safe reference URL`);
    assert.match(buildHardwareGitHubPath(spec), /^hardware\/(boards|modules)\/[a-z0-9-]+\.json$/);
  }
});

test('all community hardware JSON files in hardware/boards and hardware/modules pass schema and uniqueness checks', () => {
  const boards = readJsonDir('hardware/boards');
  const modules = readJsonDir('hardware/modules');
  const seen = new Map<string, string>();

  for (const {file, data} of [...boards, ...modules]) {
    const spec = sanitizeHardwareSpec(data);
    assert.ok(spec, `${file} must pass sanitizeHardwareSpec`);
    assert.equal(path.basename(file), `${spec.id}.json`, `${file} filename must match id`);
    assert.ok(!seen.has(spec.id), `duplicate hardware id "${spec.id}" in ${file} and ${seen.get(spec.id)}`);
    seen.set(spec.id, file);
  }
});

test('sanitizeHardwareSpec strips unsafe URLs and rejects malformed specs', () => {
  const base = readJsonDir('hardware/templates').find((t) => t.file.endsWith('sensor.template.json'));
  assert.ok(base);
  const badUrl = {...(base.data as Record<string, unknown>), datasheetUrl: 'javascript:alert(1)'};
  const sanitized = sanitizeHardwareSpec(badUrl);
  assert.ok(sanitized);
  assert.equal(sanitized.datasheetUrl, '');

  const missingPins = {...(base.data as Record<string, unknown>), pins: []};
  assert.equal(sanitizeHardwareSpec(missingPins), null);

  assert.equal(sanitizeHardwareSpec({kind: 'unknown'}), null);
  assert.equal(sanitizeHardwareSpec(null), null);
});

test('scripts/validate-submissions.mjs exits cleanly against the repository', () => {
  const output = execFileSync(process.execPath, ['scripts/validate-submissions.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(output, /Submission validation passed:/);
});
