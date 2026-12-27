// Tries Old Hands for real, in "ask first" mode, but only inside the harmless test window.
// Before every click it checks that the test window is what's under the pointer.
// Run one part at a time: node checks/real-check.mjs plain | card | stop | all
// 'all' waits for the person to press "I'm ready" in the window first.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Hands } from '../src/hands.mjs';
import { loadConfig } from '../src/config.mjs';
import { MacHelper } from '../src/helper.mjs';

const part = process.argv[2] || 'plain';
const build = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const f = n => path.join(build, n);
const wait = ms => new Promise(r => setTimeout(r, ms));
const say = s => fs.writeFileSync(f('test-window-say.txt'), s);
const text = r => r.content.map(c => c.text || '[picture]').join(' ').slice(0, 220);
const log = () => { try { return fs.readFileSync(f('test-window.log'), 'utf8').trim().split('\n'); } catch { return []; } };

for (const n of ['test-window.log', 'test-window-spots.json', 'test-window-say.txt']) fs.rmSync(f(n), { force: true });
const win = spawn(f('TestWindow'), [build], { stdio: 'ignore' });
await wait(2500);

const config = { ...loadConfig(), mode: 'ask', confirmSeconds: 240 };
const helper = new MacHelper({ mode: 'ask', pointerName: config.pointerName });
const hands = new Hands({ helper, config });
const spots = () => JSON.parse(fs.readFileSync(f('test-window-spots.json'), 'utf8'));
const lastLog = () => log().at(-1);

// Seconds since the person last touched the mouse or keyboard.
const idle = () => Number(execSync("/usr/sbin/ioreg -c IOHIDSystem | /usr/bin/awk '/HIDIdleTime/ {print $NF; exit}'").toString()) / 1e9;
async function untilIdle(sec, maxWait = 240) { for (let i = 0; i < maxWait && idle() < sec; i++) await wait(1000); return idle() >= sec; }

async function click(name, what) {
  await wait(1200); // let the window settle after its text changes, or the buttons may still be moving
  await hands.call('look');
  const p = spots()[name];
  const el = (await helper.request('elementAt', p)).element;
  if (el?.app !== 'TestWindow') return `SKIPPED: ${el?.app || 'nothing'} is under the pointer, not the test window`;
  if (part === 'plain') console.log('  under the pointer:', el.role, el.title || '', JSON.stringify(p));
  return text(await hands.call('click', { x: p.x / hands.shot.scale, y: p.y / hands.shot.scale, what }));
}
function done(code = 0) { helper.close(); win.kill(); setTimeout(() => process.exit(code), 500); }

try {
  console.log('state', JSON.stringify(await helper.request('state')));
  const all = part === 'all';
  if (part === 'plain' && !(await untilIdle(12))) throw new Error('The Mac was in use the whole time, so nothing was clicked.');
  if (all) {
    say('Ready to test Old Hands? Press "I\'m ready", then follow what this line says.');
    let ok = false;
    for (let i = 0; i < 1500 && !ok; i++) { ok = log().some(l => l.endsWith(' ready')); if (win.exitCode !== null) throw new Error('window closed'); await wait(1000); }
    if (!ok) throw new Error('Nobody pressed ready.');
    await wait(3000);
  }
  if (part === 'plain') {
    say('Trying a plain click and some typing. You can just watch.');
    console.log('click add:', await click('add', 'Add one button'));
    await wait(800); console.log('  window says:', lastLog());
    console.log('click field:', await click('field', 'practice note box'));
    await wait(500);
    console.log('type:', text(await hands.call('type', { text: 'Hello from Old Hands', what: 'practice note' })));
    await wait(1000); console.log('  window says:', lastLog());
  }
  if (part === 'card' || all) {
    if (all) await helper.request('resume').catch(() => {});
    say('Your turn: a card is about to appear near the top of the screen. Press "Do it".');
    await wait(1500);
    console.log('click send:', await click('send', 'Send pretend message button').catch(e => 'ERROR ' + e.message));
    await wait(1200); console.log('  window says:', lastLog());
  }
  if (part === 'stop' || all) {
    if (all) { await wait(3000); await helper.request('resume').catch(() => {}); }
    say('Your turn: Old Hands is pressing "Add one" over and over. Press Esc twice, quickly, to stop it.');
    let stoppedAt = null;
    for (let i = 0; i < 100; i++) {
      const r = await click('add', 'Add one button').catch(e => 'error: ' + e.message);
      const st = await helper.request('state');
      if (st.stopped) { stoppedAt = i; console.log('STOPPED after', i, 'rounds. Last answer:', r); break; }
      if (st.paused) { console.log('PAUSED at round', i, '-', r); await wait(1500); if (!(await helper.request('state')).stopped) await helper.request('resume').catch(() => {}); }
      await wait(1500);
    }
    if (stoppedAt === null) console.log('never stopped');
    else {
      const before = log().length; await wait(1500);
      console.log('try again:', text(await hands.call('click', { x: 10, y: 10, what: 'anything' })));
      console.log('clicks after stop:', log().length - before);
      say('Stopped. That worked. You can close this window.');
      await wait(2500);
    }
  }
  done();
} catch (e) { console.log('ERROR', e.message); done(1); }
