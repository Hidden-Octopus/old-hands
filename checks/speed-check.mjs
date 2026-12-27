// How long each part of Old Hands takes on this Mac. Looks only; clicks nothing.
// With "job" it also does a small real job in TextEdit and cleans up after itself. It waits until you leave the Mac alone.
import { execSync } from 'node:child_process';
import { Hands } from '../src/hands.mjs';
import { loadConfig } from '../src/config.mjs';
import { MacHelper } from '../src/helper.mjs';
const job = process.argv[2] === 'job', wait = ms => new Promise(r => setTimeout(r, ms));
const config = { ...loadConfig(), mode: job ? 'ask' : 'practice', maxActionsPerMinute: 1000 };
const helper = new MacHelper(config), hands = new Hands({ helper, config, log: false });
const words = r => r.content.filter(c => c.text).map(c => c.text).join('\n').slice(0, 700);
const time = async (name, n, fn) => {
  const t = []; let r;
  for (let i = 0; i < n; i++) { const a = performance.now(); r = await fn(); t.push(performance.now() - a); }
  t.sort((a, b) => a - b); console.log(`${name}: ${Math.round(t[n >> 1])} ms`); return r;
};
if (!job) {
  await time('start the helper', 1, () => helper.request('state'));
  const r = await time('look', 8, () => hands.call('look'));
  console.log('picture:', Math.round((r.content.find(c => c.type === 'image')?.data.length || 0) * 0.75 / 1024), 'KB');
  await time('read a button name', 10, () => helper.request('elementAt', { x: 600, y: 400 }));
} else {
  const idle = () => Number(execSync("/usr/sbin/ioreg -c IOHIDSystem | /usr/bin/awk '/HIDIdleTime/ {print $NF; exit}'").toString()) / 1e9;
  let ok = false; for (let i = 0; i < 600 && !(ok = idle() > 12); i++) await wait(1000);
  if (ok) {
    await hands.call('look');
    console.log(words(await time('open TextEdit, start a note, type a line', 1, () => hands.call('steps', { steps: [{ do: 'open_app', name: 'TextEdit' }, { do: 'press', keys: 'cmd+n', what: 'new note' }, { do: 'type', text: 'Old Hands speed check', what: 'the new note' }] }))));
    console.log(words(await time('empty it and close it', 1, () => hands.call('steps', { steps: [{ do: 'press', keys: 'cmd+z', what: 'undo the typing' }, { do: 'press', keys: 'cmd+z', what: 'undo the typing' }, { do: 'press', keys: 'cmd+w', what: 'close the empty note' }] }))));
  } else console.log('The Mac was in use the whole time, so nothing was done.');
}
helper.close(); process.exit(0);
