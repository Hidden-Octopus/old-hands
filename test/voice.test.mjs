import test from 'node:test';
import assert from 'node:assert/strict';
import { hear, newWords } from '../src/voice.mjs';
import { Hands } from '../src/hands.mjs';
import { toolList, instructions } from '../src/tools.mjs';
import { FakeHelper } from '../src/helper.mjs';

const say = r => r.content.map(c => c.text || '').join(' ');
const clicks = h => h.done.filter(d => d.cmd === 'click').length;

async function waitingCard(more = {}) {
  const helper = new FakeHelper({ mode: 'ask' });
  helper.elements = [{ x: 100, y: 100, w: 80, h: 30, role: 'AXButton', title: 'Delete' }];
  helper.confirmAnswer = 'later';
  const hands = new Hands({ helper, log: false, config: { mode: 'ask', voiceYes: true, voiceWaitMs: 20, maxShotWidth: 1440, maxActionsPerMinute: 40, confirmSeconds: 5, blockedApps: [], ...more } });
  await hands.call('look');
  const first = await hands.call('click', { x: 125, y: 110, what: 'Delete' });
  return { helper, hands, first, words: /Say: "Yes, (.+)"/.exec(helper.cards[0].detail)?.[1] };
}

test('only the words on the card are a yes', () => {
  assert.equal(hear('Yes, blue tiger.', 'blue tiger'), 'yes');
  assert.equal(hear('um yeah Blue Tiger please', 'blue tiger'), 'yes');
  for (const s of ['yes', 'do it', 'yes, blue', 'tiger blue', 'blue tigers', '', undefined]) assert.equal(hear(s, 'blue tiger'), 'unclear', s);
  for (const s of ['no', 'No, not the blue tiger', 'don\u2019t', 'wait, blue tiger']) assert.equal(hear(s, 'blue tiger'), 'no', s);
  assert.match(newWords(), /^[a-z]+ [a-z]+$/);
});

test('the call comes back while the card waits, and never gives the words away', async () => {
  const { helper, first, words, hands } = await waitingCard();
  assert.match(say(first), /Nothing is done yet/);
  assert.ok(words);
  const r = [first, await hands.call('status'), await hands.call('look'), await hands.call('answer', { heard: 'yes' })];
  assert.ok(!JSON.stringify(r).includes(words));
  assert.equal(clicks(helper), 0);
});

test('the right words do it once', async () => {
  const { helper, hands, words } = await waitingCard();
  const r = await hands.call('answer', { heard: `Yes, ${words}!` });
  assert.match(say(r), /Done: click/);
  assert.ok(r.content.some(c => c.type === 'image'));
  assert.equal(clicks(helper), 1);
  assert.match(say(await hands.call('answer', { heard: words })), /No card is waiting/);
  assert.equal(clicks(helper), 1);
});

test('a no, or two wrong tries, closes the card', async () => {
  let t = await waitingCard();
  assert.match(say(await t.hands.call('answer', { heard: 'no, leave it' })), /did not OK/);
  assert.equal(clicks(t.helper), 0);
  t = await waitingCard();
  assert.match(say(await t.hands.call('answer', { heard: 'yes' })), /One more try/);
  assert.match(say(await t.hands.call('answer', { heard: 'go ahead' })), /card is closed/);
  assert.match(say(await t.hands.call('answer', { heard: t.words })), /No card is waiting/);
  assert.equal(clicks(t.helper), 0);
});

test('nothing else runs while a card waits, and a late press is reported before anything new', async () => {
  const { helper, hands } = await waitingCard();
  assert.match(say(await hands.call('type', { text: 'x', what: 'y' })), /waiting for the person/);
  helper.answerCard({ yes: true, how: 'click' });
  await new Promise(r => setTimeout(r, 10));
  assert.match(say(await hands.call('click', { x: 125, y: 110, what: 'Delete' })), /About the card: Done: click.*was not done/);
  assert.equal(clicks(helper), 1);
});

test('spoken words do not count once the screen has changed, or after a stop', async () => {
  let t = await waitingCard();
  t.helper.elements[0].title = 'Delete everything';
  assert.match(say(await t.hands.call('answer', { heard: t.words })), /screen changed/);
  assert.equal(clicks(t.helper), 0);
  t = await waitingCard();
  t.helper.answerCard({ yes: false, how: 'stopped' }); // Esc twice
  assert.match(say(await t.hands.call('answer', { heard: t.words })), /did not OK/);
  assert.equal(clicks(t.helper), 0);
});

test('it is off unless the person turned it on', async () => {
  const helper = new FakeHelper({ mode: 'ask' });
  const hands = new Hands({ helper, log: false, config: { mode: 'ask', maxActionsPerMinute: 40, confirmSeconds: 5 } });
  assert.match(say(await hands.call('answer', { heard: 'yes' })), /turned off/);
  assert.ok(!toolList({}).some(t => t.name === 'answer'));
  assert.ok(toolList({ voiceYes: true }).some(t => t.name === 'answer' && !('voiceOnly' in t)));
  assert.match(instructions({}), /does not replace that card/);
  assert.match(instructions({ voiceYes: true }), /two words on the card/);
});
