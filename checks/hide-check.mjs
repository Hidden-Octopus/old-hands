// Real pictures from the helper, with and without the test window on the off-limits list.
// The pictures stay in a private temp folder and are deleted at the end.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MacHelper } from '../src/helper.mjs';
const here = dirname(fileURLToPath(import.meta.url)), build = join(here, '..', 'build');
const dir = mkdtempSync(join(tmpdir(), 'oldhands-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const win = spawn(join(build, 'TestWindow'), [build], { stdio: 'ignore' });
const h = new MacHelper({ mode: 'practice' });
try {
  await wait(1800);
  const shot = async (name, hide) => {
    const s = await h.request('screenshot', { maxWidth: 1680, hide });
    writeFileSync(join(dir, name), Buffer.from(s.image, 'base64'), { mode: 0o600 });
    return s;
  };
  const a = await shot('with.jpg', []);
  const b = await shot('without.jpg', ['TestWindow']);
  const c = await shot('again.jpg', ['TestWindow']);
  console.log(`picture ${a.width}x${a.height}; windows left out: ${a.hidden} then ${b.hidden}`);
  console.log(execFileSync('swift', [join(here, 'compare-pictures.swift'), dir, String(win.pid)], { encoding: 'utf8' }).trim());
} catch (e) { console.log('Error: ' + e.message); process.exitCode = 1; }
finally { h.close(); win.kill(); rmSync(dir, { recursive: true, force: true }); }
process.exit();
