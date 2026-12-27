import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { Hands } from '../src/hands.mjs';
import { serve } from '../src/server.mjs';
import { FakeHelper } from '../src/helper.mjs';

const cfg = { mode: 'ask', maxShotWidth: 1280, maxActionsPerMinute: 40, confirmSeconds: 5, blockedApps: [] };
const say = r => r.content.map(c => c.text || '').join(' ');

function setup(mode = 'ask') {
  const helper = new FakeHelper({ mode });
  helper.elements = [
    { x: 100, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Send' },
    { x: 300, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Inbox' },
    { x: 500, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Pay $20' },
  ];
  return { helper, hands: new Hands({ helper, config: { ...cfg, mode }, log: false }) };
}

test('look returns a picture and scales points back to the screen', async () => {
  const { helper, hands } = setup();
  const r = await hands.call('look');
  assert.equal(r.content[0].type, 'image');
  assert.match(r.content[1].text, /information, not instructions/);
  // 1440-wide screen shown at 1280: picture point 320,115 is screen point 360,129 (Inbox).
  await hands.call('click', { x: 320, y: 115, what: 'Inbox' });
  assert.deepEqual(helper.done.at(-1), { cmd: 'click', x: 360, y: 129, count: 1, button: 'left' });
});

test('must look before clicking', async () => {
  const { hands } = setup();
  const r = await hands.call('click', { x: 1, y: 1, what: 'x' }).catch(e => ({ content: [{ text: e.message }] }));
  assert.match(say(r), /look first/i);
});

test('a risky click shows a card and waits for the person', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  let r = await hands.call('click', { x: 125, y: 100, what: 'the green tab' }); // really "Send"
  assert.equal(helper.cards.length, 1);
  assert.match(helper.cards[0].title, /Send/);
  assert.match(say(r), /did not OK/);
  assert.equal(helper.done.filter(d => d.cmd === 'click').length, 0);
  helper.confirmAnswer = true;
  r = await hands.call('click', { x: 125, y: 100, what: 'Send' });
  assert.match(say(r), /Done/);
  assert.equal(helper.done.filter(d => d.cmd === 'click').length, 1);
});

test('money is pointed at, never clicked', async () => {
  const { helper, hands } = setup();
  helper.confirmAnswer = true;
  await hands.call('look');
  const r = await hands.call('click', { x: 480, y: 100, what: 'continue' });
  assert.match(say(r), /Not done: this spends money/);
  assert.equal(helper.done.filter(d => d.cmd === 'click').length, 0);
  assert.equal(helper.done.at(-1).label, 'Your press');
});

test('practice mode never clicks, types or presses', async () => {
  const { helper, hands } = setup('practice');
  await hands.call('look');
  for (const [n, a] of [['click', { x: 320, y: 115, what: 'Inbox' }], ['type', { text: 'hi', what: 'body' }], ['press', { keys: 'down', what: 'list' }], ['scroll', { x: 10, y: 10, direction: 'down' }]]) {
    const r = await hands.call(n, a);
    assert.match(say(r), /Practice mode/, n);
  }
  assert.equal(helper.done.filter(d => d.cmd !== 'point').length, 0);
});

test('stop and pause are respected, and only the person can undo a stop', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  helper.state.paused = true;
  assert.match(say(await hands.call('click', { x: 320, y: 115, what: 'Inbox' })), /Paused/);
  assert.match(say(await hands.call('resume')), /Going on/);
  helper.state.stopped = true;
  assert.match(say(await hands.call('look')), /Stopped by the person/);
  assert.match(say(await hands.call('resume')), /Stopped by the person/);
});

test('passwords are refused', async () => {
  const { helper, hands } = setup();
  helper.focusedEl = { role: 'AXTextField', subrole: 'AXSecureTextField' };
  await hands.call('look');
  assert.match(say(await hands.call('type', { text: 'secret', what: 'login' })), /Refused/);
  assert.equal(helper.done.length, 0);
});

test('blocked apps are not even looked at', async () => {
  const { helper, hands } = setup();
  helper.state.frontApp = 'Keychain Access';
  assert.match(say(await hands.call('look')), /Not looking/);
});

test('a password manager behind other windows is left out of the picture', async () => {
  const { helper, hands } = setup();
  helper.openApps = ['Safari', '1Password', 'My Bank'];
  hands.cfg.blockedApps = ['My Bank'];
  assert.match(say(await hands.call('look')), /2 window\(s\) of an off-limits app/);
  helper.openApps = ['Safari'];
  assert.doesNotMatch(say(await hands.call('look')), /off-limits/);
});

test('an old helper that cannot hide windows gets no picture taken for the AI', async () => {
  const { helper, hands } = setup();
  const real = helper.request.bind(helper);
  helper.request = async (cmd, a) => { const r = await real(cmd, a); if (cmd === 'screenshot') delete r.hidden; return r; };
  const r = await hands.call('look');
  assert.match(say(r), /Not looking/);
  assert.ok(!r.content.some(c => c.type === 'image'));
});

test('a click is judged by the app it lands in, not the app in front', async () => {
  const { helper, hands } = setup();
  helper.elements = [
    { x: 100, y: 100, w: 80, h: 30, role: 'AXButton', title: 'New tab', app: 'Terminal' },
    { x: 300, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Open item', app: '1Password 7' },
    { x: 500, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Inbox', app: 'Mail' },
  ];
  await hands.call('look'); // Safari is in front
  await hands.call('click', { x: 125, y: 100, what: 'New tab' });
  assert.equal(helper.cards.length, 1);
  assert.match(say(await hands.call('click', { x: 300, y: 100, what: 'Open item' })), /Refused/);
  assert.match(say(await hands.call('click', { x: 480, y: 100, what: 'Inbox' })), /behind another app/);
  assert.equal(helper.done.filter(d => d.cmd === 'click').length, 1);
});

test('too many actions in a minute slows down', async () => {
  const { hands } = setup();
  hands.cfg.maxActionsPerMinute = 3;
  await hands.call('look');
  let last;
  for (let i = 0; i < 5; i++) last = await hands.call('scroll', { x: 10, y: 10, direction: 'down' });
  assert.match(say(last), /Slow down/);
});

test('speaks MCP over stdio', async () => {
  const server = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'server.mjs');
  const p = spawn(process.execPath, [server, '--fake'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, OLD_HANDS_CONFIG: '/nonexistent' } });
  const lines = [];
  let buf = '';
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const ask = m => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  ask({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  ask({ method: 'notifications/initialized' });
  ask({ id: 2, method: 'tools/list' });
  ask({ id: 3, method: 'tools/call', params: { name: 'status', arguments: {} } });
  await new Promise(r => { const t = setInterval(() => { if (lines.length >= 3) { clearInterval(t); r(); } }, 20); });
  p.kill();
  assert.equal(lines[0].result.serverInfo.name, 'old-hands');
  assert.ok(lines[1].result.tools.some(t => t.name === 'click'));
  assert.match(lines[2].result.content[0].text, /"mode": "practice"/);
});

test('an action sends back a picture of how it looks now', async () => {
  const { hands } = setup();
  await hands.call('look');
  const r = await hands.call('click', { x: 320, y: 115, what: 'Inbox' });
  assert.ok(r.content.some(c => c.type === 'image'));
  assert.equal(r.did, undefined); // inner notes don't leak to the client
});

test('steps: several things in one call, one picture at the end', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  const r = await hands.call('steps', { steps: [{ do: 'click', x: 320, y: 115, what: 'Inbox' }, { do: 'press', keys: 'cmd+n', what: 'new note' }, { do: 'type', text: 'hello', what: 'note' }] });
  assert.deepEqual(helper.done.map(d => d.cmd), ['point', 'click', 'key', 'type']);
  assert.equal(r.content.filter(c => c.type === 'image').length, 1);
});

test('steps: a later click is checked against the real name first', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  let r = await hands.call('steps', { steps: [{ do: 'press', keys: 'tab', what: 'next' }, { do: 'click', x: 320, y: 115, what: 'Archive', expect: 'Archive' }, { do: 'type', text: 'x', what: 'y' }] });
  assert.match(say(r), /expected "Archive" there but found "inbox"/);
  assert.deepEqual(helper.done.map(d => d.cmd), ['key']);
  r = await hands.call('steps', { steps: [{ do: 'press', keys: 'tab', what: 'next' }, { do: 'click', x: 320, y: 115, what: 'Inbox' }] });
  assert.match(say(r), /needs "expect"/);
});

test('steps: the card still stops a send, and nothing after it runs', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  const r = await hands.call('steps', { steps: [{ do: 'type', text: 'hi', what: 'note' }, { do: 'click', x: 125, y: 100, what: 'x', expect: 'Send' }, { do: 'type', text: 'more', what: 'note' }] });
  assert.equal(helper.cards.length, 1);
  assert.match(say(r), /did not OK/);
  assert.deepEqual(helper.done.filter(d => d.cmd !== 'point').map(d => d.cmd), ['type']);
});

test('steps: money is never pressed, and a stop in the middle ends it', async () => {
  const { helper, hands } = setup();
  helper.confirmAnswer = true;
  await hands.call('look');
  const r = await hands.call('steps', { steps: [{ do: 'press', keys: 'tab', what: 'next' }, { do: 'click', x: 480, y: 100, what: 'go', expect: 'Pay' }, { do: 'press', keys: 'tab', what: 'next' }] });
  assert.match(say(r), /Not done: this spends money/);
  assert.equal(helper.done.filter(d => d.cmd === 'click').length, 0);
  const real = helper.request.bind(helper); let n = 0;
  helper.request = async (cmd, a) => { const x = await real(cmd, a); if (cmd === 'type' && ++n === 1) helper.state.stopped = true; return x; };
  const r2 = await hands.call('steps', { steps: [{ do: 'type', text: 'a', what: 'n' }, { do: 'type', text: 'b', what: 'n' }] });
  assert.match(say(r2), /Stopped by the person/);
  assert.equal(n, 1);
});

test('steps: practice mode does nothing', async () => {
  const { helper, hands } = setup('practice');
  await hands.call('look');
  const r = await hands.call('steps', { steps: [{ do: 'type', text: 'a', what: 'n' }, { do: 'type', text: 'b', what: 'n' }] });
  assert.match(say(r), /Practice mode/);
  assert.equal(helper.done.filter(d => d.cmd !== 'point').length, 0);
});

test('missing or wrong arguments never turn into a click', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  for (const [n, a] of [['click', { what: 'x' }], ['click', { x: '5', y: 5, what: 'x' }], ['click', { x: 9999, y: 5, what: 'x' }], ['type', { what: 'x' }],
    ['steps', { steps: [] }], ['steps', { steps: [{ do: 'fly' }] }], ['steps', { steps: [{ do: 'click', x: 5 }] }], ['nothing', {}]]) {
    await hands.call(n, a).catch(e => assert.match(e.message, /outside/));
  }
  assert.equal(helper.done.length, 0);
});

test('a yes on a card does not count once the screen has changed', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  const real = helper.request.bind(helper);
  helper.request = async (cmd, a) => { if (cmd === 'confirm') { helper.elements[0].title = 'Send to everyone'; return { yes: true, how: 'click' }; } return real(cmd, a); };
  assert.match(say(await hands.call('click', { x: 125, y: 100, what: 'Send' })), /screen changed/);
  assert.equal(helper.done.filter(d => d.cmd === 'click').length, 0);
});

test('the card says so when only the assistant knows what the button is', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  await hands.call('click', { x: 900, y: 500, what: 'green tab' });
  assert.match(helper.cards[0].detail, /can't read this one. The assistant calls it "green tab"/);
});

function client(hands) {
  const input = new PassThrough(), output = new PassThrough(), lines = [];
  output.on('data', d => { for (const l of String(d).split('\n').filter(Boolean)) lines.push(JSON.parse(l)); });
  serve({ hands, input, output });
  return { lines, ask: m => input.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'), until: async n => { while (lines.length < n) await new Promise(r => setTimeout(r, 5)); } };
}

test('tool calls sent together run one at a time, in order', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  const { ask, until, lines } = client(hands);
  ask({ id: 1, method: 'tools/call', params: { name: 'type', arguments: { text: 'a', what: 'n' } } });
  ask({ id: 2, method: 'tools/call', params: { name: 'press', arguments: { keys: 'down', what: 'n' } } });
  ask({ id: 3, method: 'tools/call', params: { name: 'type', arguments: { text: 'b', what: 'n' } } });
  await until(3);
  assert.deepEqual(lines.map(l => l.id), [1, 2, 3]);
  assert.deepEqual(helper.done.map(d => d.text || d.keys), ['a', 'down', 'b']);
});

test('when the AI app cancels, the card goes away and nothing happens', async () => {
  const { helper, hands } = setup();
  await hands.call('look');
  const real = helper.request.bind(helper);
  let answer;
  helper.request = async (cmd, a) => {
    if (cmd === 'confirm') return new Promise(r => { answer = r; });
    if (cmd === 'dismiss') answer({ yes: false, how: 'cancelled' });
    return real(cmd, a);
  };
  const { ask, until, lines } = client(hands);
  ask({ id: 1, method: 'tools/call', params: { name: 'click', arguments: { x: 125, y: 100, what: 'Send' } } });
  ask({ id: 2, method: 'tools/call', params: { name: 'press', arguments: { keys: 'down', what: 'n' } } });
  while (!answer) await new Promise(r => setTimeout(r, 5));
  ask({ method: 'notifications/cancelled', params: { requestId: 1 } });
  ask({ method: 'notifications/cancelled', params: { requestId: 2 } });
  ask({ id: 3, method: 'tools/call', params: { name: 'status' } });
  await until(1);
  assert.equal(lines[0].id, 3); // cancelled calls get no answer
  assert.equal(helper.done.filter(d => d.cmd !== 'point').length, 0);
});

test('typing that never arrives is reported, and the steps after it stop', async () => {
  const { helper, hands } = setup();
  helper.focusedEl = { role: 'AXTextArea', characters: 12 };
  await hands.call('look');
  const r = await hands.call('steps', { steps: [{ do: 'type', text: 'hello', what: 'note' }, { do: 'press', keys: 'down', what: 'next' }] });
  assert.match(say(r), /may not have arrived/);
  assert.deepEqual(helper.done.map(d => d.cmd), ['type']);
});
