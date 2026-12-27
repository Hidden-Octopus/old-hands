import test from 'node:test';
import assert from 'node:assert/strict';
import { Hands } from '../src/hands.mjs';
import { FakeHelper } from '../src/helper.mjs';

const say = r => r.content.map(c => c.text || '').join(' ');
const clicks = h => h.done.filter(d => d.cmd === 'click').length;

async function setUp({ yes = true, mode = 'ask' } = {}) {
  const helper = new FakeHelper({ mode });
  helper.state.frontApp = 'Mail';
  helper.elements = [{ x: 100, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Send' }, { x: 300, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Delete' }];
  helper.confirmAnswer = yes;
  const hands = new Hands({ helper, log: false, config: { mode, maxShotWidth: 1440, maxActionsPerMinute: 40, confirmSeconds: 5, blockedApps: [] } });
  await hands.call('look');
  return { helper, hands, send: () => hands.call('click', { x: 125, y: 110, what: 'Send' }), del: () => hands.call('click', { x: 325, y: 110, what: 'Delete' }) };
}
const JOB = { plan: 'Send the reply to Sam', allow: [{ app: 'Mail', button: 'Send' }] };

test('one yes covers the job, once, and nothing else', async () => {
  const { helper, hands, send, del } = await setUp();
  assert.match(say(await hands.call('start_job', JOB)), /Done: start the job/);
  assert.equal(helper.cards.length, 1);
  assert.match(helper.cards[0].detail, /"Send" in Mail/);
  helper.confirmAnswer = false;
  assert.match(say(await del()), /did not OK/); // not in the job
  assert.equal(helper.cards.length, 2);
  await send();
  assert.equal(clicks(helper), 1);
  assert.equal(helper.cards.length, 2); // no card
  assert.match(say(await send()), /did not OK/); // used up
  assert.equal(clicks(helper), 1);
});

test('a no starts nothing', async () => {
  const { helper, hands, send } = await setUp({ yes: false });
  assert.match(say(await hands.call('start_job', JOB)), /did not OK/);
  await send();
  assert.equal(clicks(helper), 0);
});

test('a job ends after a while, when stopped, and when a new one starts', async () => {
  const t = await setUp();
  await t.hands.call('start_job', JOB);
  t.helper.confirmAnswer = false;
  t.hands.job.until = Date.now() - 1;
  await t.send();
  assert.equal(clicks(t.helper), 0);

  t.helper.confirmAnswer = true;
  await t.hands.call('start_job', JOB);
  t.helper.confirmAnswer = false;
  t.helper.state.stopped = true;
  await t.send();
  t.helper.state.stopped = false;
  await t.send();
  assert.equal(clicks(t.helper), 0);

  t.helper.confirmAnswer = true;
  await t.hands.call('start_job', JOB);
  t.helper.confirmAnswer = false;
  await t.hands.call('start_job', { ...JOB, plan: 'Another' });
  await t.send();
  assert.equal(clicks(t.helper), 0);
});

test('practice mode never starts a job', async () => {
  const { helper, hands, send } = await setUp({ mode: 'practice' });
  assert.match(say(await hands.call('start_job', JOB)), /Practice mode/);
  await send();
  assert.equal(helper.cards.length + clicks(helper), 0);
});

test('money or a careful app is refused before any card', async () => {
  const { helper, hands } = await setUp();
  assert.match(say(await hands.call('start_job', { plan: 'x', allow: [{ app: 'Safari', button: 'Buy now' }] })), /Refused/);
  assert.match(say(await hands.call('start_job', { plan: 'x', allow: [{ app: 'Terminal', keys: 'return' }] })), /Refused/);
  assert.equal(helper.cards.length, 0);
});
