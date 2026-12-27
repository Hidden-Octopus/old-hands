import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, DEFAULTS } from '../src/config.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'old-hands-'));
test.after(() => fs.rmSync(dir, { recursive: true }));
const load = s => { const f = path.join(dir, 'config.json'); fs.writeFileSync(f, s); return loadConfig(f); };

test('no settings file means practice mode', () => {
  assert.deepEqual(loadConfig(path.join(dir, 'missing.json')), DEFAULTS);
});

test('good settings are used', () => {
  const c = load('{ "mode": "ask", "blockedApps": ["My Bank"] }');
  assert.equal(c.mode, 'ask');
  assert.deepEqual(c.blockedApps, ['My Bank']);
  assert.equal(c.problem, undefined);
});

test('a mistake in the file falls back to practice mode and says why', () => {
  for (const bad of ['{ "mode": "ask", }', '[]', '{ "mode": "yolo" }', '{ "mode": "ask", "blockedApps": "My Bank" }', '{ "mode": "ask", "blockedApp": ["My Bank"] }', '{ "mode": "ask", "confirmSeconds": -1 }']) {
    const c = load(bad);
    assert.equal(c.mode, 'practice', bad);
    assert.ok(c.problem, bad);
  }
});
