import test from 'node:test';
import assert from 'node:assert/strict';
import { Hands } from '../src/hands.mjs';
import { FakeHelper } from '../src/helper.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const gone = h => h.done.filter(d => d.cmd === 'tuckAway').length;

async function setUp(more = {}) {
  const helper = new FakeHelper({ mode: 'ask' });
  helper.state.frontApp = 'Mail';
  helper.elements = [{ x: 100, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Send' }, { x: 300, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Next' }];
  const hands = new Hands({ helper, log: false, config: { mode: 'ask', maxShotWidth: 1440, maxActionsPerMinute: 40, confirmSeconds: 5, blockedApps: [], voiceWaitMs: 5, leaveMs: { stopped: 20, worked: 100, showing: 400 }, ...more } });
  await hands.call('look');
  const click = (x, what) => hands.call('click', { x, y: 110, what });
  return { helper, hands, click };
}

test('the pointer leaves a little after the last action, not between actions', async () => {
  const { helper, click } = await setUp();
  for (let i = 0; i < 4; i++) { await click(325, 'Next'); await wait(50); }
  assert.equal(gone(helper), 0);
  await wait(150);
  assert.equal(gone(helper), 1);
});

test('it stays longer when it is showing the person something', async () => {
  const { helper, hands } = await setUp();
  await hands.call('point', { x: 325, y: 110, label: 'Here' });
  await hands.call('look');
  await wait(200);
  assert.equal(gone(helper), 0);
  await wait(350);
  assert.equal(gone(helper), 1);
});

test('it leaves soon after the person stops it', async () => {
  const { helper, click } = await setUp();
  await click(325, 'Next');
  helper.off = true; helper.onStopped();
  await wait(60);
  assert.equal(gone(helper), 1);
});

test('it stays while a card is open and leaves after the answer', async () => {
  const { helper, hands, click } = await setUp({ voiceYes: true });
  helper.confirmAnswer = 'later';
  await click(125, 'Send');
  await wait(200);
  assert.equal(gone(helper), 0);
  await hands.call('answer', { heard: 'no' });
  await wait(200);
  assert.equal(gone(helper), 1);
});
