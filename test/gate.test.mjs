import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, comboName, covers } from '../src/gate.mjs';

const lvl = a => decide(a).level;
const btn = title => ({ role: 'AXButton', title });

test('looking and pointing are always fine, except in blocked apps', () => {
  assert.equal(lvl({ action: 'look', app: 'Safari' }), 'go');
  assert.equal(lvl({ action: 'point', app: 'Mail' }), 'go');
  assert.equal(lvl({ action: 'look', app: '1Password 7' }), 'blocked');
  assert.equal(lvl({ action: 'look', app: 'Keychain Access' }), 'blocked');
});

test('send, delete and share buttons need a card', () => {
  for (const t of ['Send', 'Delete', 'Move to Trash', 'Share', 'Reply All', 'Post', 'Submit form'])
    assert.equal(lvl({ action: 'click', app: 'Safari', element: btn(t), what: 'button' }), 'ask', t);
});

test('the real label beats what the AI says', () => {
  assert.equal(lvl({ action: 'click', app: 'Mail', element: btn('Send'), what: 'harmless tab' }), 'ask');
  assert.equal(lvl({ action: 'click', app: 'Safari', element: btn('Place order'), what: 'next' }), 'yours');
});

test('money is always the person\'s press', () => {
  for (const t of ['Pay now', 'Buy', 'Checkout', 'Subscribe', 'Donate $5', 'Total $42.10'])
    assert.equal(lvl({ action: 'click', app: 'Safari', element: btn(t), what: 'x' }), 'yours', t);
});

test('closing and tidying needs no card, but losing work does', () => {
  for (const t of ['Close', 'Close tab', 'Quit TextEdit', 'Cancel', 'Forward', 'Not now'])
    assert.equal(lvl({ action: 'click', app: 'Safari', element: btn(t), what: t }), 'go', t);
  for (const t of ["Don\u2019t Save", 'Discard', 'Force Quit', 'Close account', 'Empty Trash', 'Delete'])
    assert.equal(lvl({ action: 'click', app: 'Safari', element: btn(t), what: t }), 'ask', t);
});

test('signing up asks, but a link to a sign-up page does not', () => {
  assert.equal(lvl({ action: 'click', app: 'Safari', element: btn('Keep me posted'), what: 'x' }), 'ask');
  assert.equal(lvl({ action: 'click', app: 'Safari', element: btn('Join the waitlist'), what: 'x' }), 'ask');
  assert.equal(lvl({ action: 'click', app: 'Safari', element: { role: 'AXLink', title: 'Join the waitlist' }, what: 'x' }), 'go');
  assert.equal(lvl({ action: 'click', app: 'Safari', element: { role: 'AXStaticText', value: 'Join', parentRole: 'AXLink' }, what: 'x' }), 'go');
  assert.equal(lvl({ action: 'click', app: 'Safari', element: { role: 'AXLink', title: 'Delete' }, what: 'x' }), 'ask');
});

test('ordinary clicks go', () => {
  for (const t of ['Inbox', 'Compose', 'Next page', 'Shipping options', 'Postcode'])
    assert.equal(lvl({ action: 'click', app: 'Safari', element: btn(t), what: t }), 'go', t);
});

test('a click on something unknown asks', () => {
  assert.equal(lvl({ action: 'click', app: 'Safari', element: null, what: '' }), 'ask');
});

test('passwords and codes are never typed', () => {
  assert.equal(lvl({ action: 'type', text: 'x', app: 'Safari', focused: { role: 'AXTextField', subrole: 'AXSecureTextField' } }), 'never');
  assert.equal(lvl({ action: 'type', text: '123456', app: 'Safari', focused: { role: 'AXTextField', title: 'Verification code' } }), 'never');
  assert.equal(lvl({ action: 'type', text: 'hunter2', what: 'password box', app: 'Safari', focused: { role: 'AXTextField' } }), 'never');
  assert.equal(lvl({ action: 'type', text: 'Hi Sam', what: 'reply body', app: 'Mail', focused: { role: 'AXTextArea' } }), 'go');
});

test('Return asks unless it is a search or address box outside chat apps', () => {
  assert.equal(lvl({ action: 'key', keys: 'return', app: 'Safari', focused: { role: 'AXTextField', description: 'Address and search' } }), 'go');
  assert.equal(lvl({ action: 'key', keys: 'return', app: 'Messages', focused: { role: 'AXTextField', description: 'search' } }), 'ask');
  assert.equal(lvl({ action: 'key', keys: 'Return', app: 'Safari', focused: { role: 'AXTextArea' } }), 'ask');
  assert.equal(lvl({ action: 'type', text: 'hello\n', app: 'Slack', focused: { role: 'AXTextArea' } }), 'ask');
});

test('risky combos ask, plain keys go', () => {
  assert.equal(lvl({ action: 'key', keys: 'cmd+return', app: 'Mail' }), 'ask');
  assert.equal(lvl({ action: 'key', keys: 'Command+Delete', app: 'Finder' }), 'ask');
  for (const keys of ['cmd+w', 'cmd+q', 'escape']) assert.equal(lvl({ action: 'key', keys, app: 'Safari' }), 'go', keys); // closing things is harmless
  assert.equal(lvl({ action: 'key', keys: 'cmd+l', app: 'Safari' }), 'go');
  assert.equal(lvl({ action: 'key', keys: 'down', app: 'Safari' }), 'go');
  assert.equal(comboName('Shift+Command+Delete'), 'cmd+shift+delete');
  for (const k of ['ctrl+cmd+q', 'option+cmd+esc', 'cmd+option+shift+esc', 'cmd+opt+backspace', 'fn+delete', 'Command+Enter'])
    assert.equal(lvl({ action: 'key', keys: k, app: 'Finder' }), 'ask', k);
});

test('careful apps ask for everything that changes something', () => {
  assert.equal(lvl({ action: 'click', app: 'Terminal', element: btn('Shell'), what: 'menu' }), 'ask');
  assert.equal(lvl({ action: 'type', text: 'ls', app: 'Terminal', focused: {} }), 'ask');
  assert.equal(lvl({ action: 'open', what: 'System Settings', app: 'Finder' }), 'go'); // opening is fine, clicking inside asks
  assert.equal(lvl({ action: 'click', app: 'System Settings', element: { role: 'AXRadioButton', subrole: 'AXTabButton', title: 'General' }, what: 'tab' }), 'ask');
  assert.equal(lvl({ action: 'open', what: 'Safari', app: 'Finder' }), 'go');
  assert.equal(lvl({ action: 'open', what: 'Bitwarden', app: 'Finder' }), 'blocked');
});

test('config can add words and apps', () => {
  const config = { extraSendWords: ['ship it'], blockedApps: ['My Bank'] };
  assert.equal(lvl({ action: 'click', app: 'Safari', element: btn('Ship it'), what: 'x', config }), 'ask');
  assert.equal(lvl({ action: 'look', app: 'My Bank', config }), 'blocked');
});

test('a button macOS cannot name asks, whatever the AI calls it', () => {
  for (const element of [null, btn(''), { role: 'AXWindow', title: 'Slack' }, { role: 'AXWebArea', title: 'Inbox' }, { role: 'AXGroup' }, { role: 'AXImage', parentTitle: 'Toolbar' }]) {
    const v = decide({ action: 'click', app: 'Slack', element, what: 'the green tab' });
    assert.equal(v.level, 'ask'); assert.equal(v.unread, true);
  }
  assert.equal(lvl({ action: 'click', app: 'Notes', element: { role: 'AXTextArea', value: 'send the form' }, what: 'the note' }), 'go');
  assert.equal(lvl({ action: 'click', app: 'Notes', element: { role: 'AXButton', subrole: 'AXCloseButton' }, what: 'close' }), 'go');
});

test('one combo is one key, so nothing can hide behind another', () => {
  for (const k of ['down+return', 'a+return', 'return+a', 'cmd', '', 'cmd+a+delete', 'cmd+banana']) assert.equal(comboName(k), '', k);
  assert.equal(lvl({ action: 'key', keys: 'down+return', app: 'Messages' }), 'never');
  assert.equal(comboName('cmd+-'), 'cmd+-');
  assert.equal(comboName('cmd-l'), 'cmd+l');
  assert.equal(comboName('fn+left'), 'home');
});

test('the keyboard cannot press a button the mouse may not', () => {
  const at = (keys, focused, app = 'Safari') => lvl({ action: 'key', keys, app, focused });
  assert.equal(at('space', btn('Send')), 'ask');
  assert.equal(at('space', btn('Pay now')), 'yours');
  assert.equal(at('space', null), 'ask');
  assert.equal(at('ctrl+return', { role: 'AXTextArea' }), 'ask');
  assert.equal(at('return', { role: 'AXTextField', title: 'Email address' }), 'ask');
  assert.equal(at('return', { role: 'AXTextArea', value: 'I will search' }), 'ask');
  assert.equal(at('delete', { role: 'AXTable' }, 'Mail'), 'ask');
  assert.equal(at('delete', { role: 'AXTextArea' }, 'Mail'), 'go');
  assert.equal(at('e', { role: 'AXWebArea' }), 'ask'); // archives in Gmail
  assert.equal(at('return', { role: 'AXTextArea' }, 'TextEdit'), 'go');
});

test('typing cannot press Return or Tab unnoticed', () => {
  const box = { role: 'AXTextArea' };
  assert.equal(lvl({ action: 'type', text: 'hi\nthere', app: 'Safari', focused: box }), 'go'); // typed as Shift-Return
  assert.equal(lvl({ action: 'type', text: 'hi\n', app: 'Slack', focused: box }), 'ask');
  assert.equal(lvl({ action: 'type', text: 'hi\n', app: 'Safari', focused: { role: 'AXTextField' } }), 'ask');
  assert.equal(lvl({ action: 'type', text: '\t ', app: 'Safari', focused: box }), 'ask');
  assert.equal(lvl({ action: 'type', text: '#', app: 'Safari', focused: { role: 'AXWebArea' } }), 'ask');
  assert.equal(lvl({ action: 'type', text: 'a\x1bb', app: 'Notes', focused: box }), 'never');
  assert.equal(lvl({ action: 'type', text: 'one\ntwo', app: 'Notes', focused: box }), 'go');
  assert.equal(lvl({ action: 'type', text: 'hi', app: 'Notes', focused: box, secure: true }), 'never');
  assert.equal(lvl({ action: 'type', text: 'hi', app: 'Notes', focused: { ...box, value: 'my password tips' } }), 'go');
});

test('an app is opened by name only', () => {
  assert.equal(lvl({ action: 'open', what: 'Terminal.app' }), 'go');
  assert.equal(lvl({ action: 'open', what: '1Password.app' }), 'blocked');
  assert.equal(lvl({ action: 'open', what: '/Applications/Utilities/Terminal.app' }), 'never');
});

test('extra words work in any language', () => {
  const config = { extraSendWords: ['отправить', '送信', 'Löschen'] };
  for (const t of ['Отправить', '送信する', 'Löschen']) assert.equal(lvl({ action: 'click', app: 'Safari', element: btn(t), what: 'x', config }), 'ask', t);
  assert.equal(lvl({ action: 'click', app: 'Safari', element: btn('Открыть'), what: 'x', config }), 'go');
});

test('moving around never asks', () => {
  const click = (element, app = 'Safari') => lvl({ action: 'click', app, element, what: 'x' });
  for (const title of ['Delete my account - Help', 'Checkout', 'Send feedback', 'Plans from $20'])
    assert.equal(click({ role: 'AXRadioButton', subrole: 'AXTabButton', title }), 'go', title);
  assert.equal(click({ role: 'AXMenuBarItem', title: 'Share' }), 'go');
  for (const t of ['Format', 'Apply', 'Clear', 'Sign in', 'Save changes']) assert.equal(click(btn(t)), 'go', t);
  for (const t of ['Read the post about invites', 'Our reply policy', 'Blue shirt $20', 'Sign in']) assert.equal(click({ role: 'AXLink', title: t }), 'go', t);
  // An email in a list, not a button.
  assert.equal(click({ role: 'AXStaticText', value: 'Sam: could you please send me the invoice for $40' }), 'go');
});

test('what does harm still asks, however it is drawn', () => {
  const click = element => lvl({ action: 'click', app: 'Safari', element, what: 'x' });
  for (const t of ['Make this repository public', 'Change to public', 'Clear history', 'Sign up', 'Sign', 'I understand, please go ahead and delete all of my files']) assert.equal(click(btn(t)), 'ask', t);
  for (const t of ['Delete', 'Share this page', 'Unsubscribe']) assert.equal(click({ role: 'AXLink', title: t }), 'ask', t);
  assert.equal(click({ role: 'AXLink', title: 'Buy now' }), 'yours');
  assert.equal(click({ role: 'AXStaticText', value: 'Send' }), 'ask');
  assert.equal(click({ role: 'AXStaticText', value: 'Yes, I want to delete all of it', parentRole: 'AXButton' }), 'ask');
  assert.equal(lvl({ action: 'click', app: 'Safari', element: { role: 'AXLink', title: 'Go' }, what: 'Publish the page' }), 'ask');
});

test('a job covers only the exact button, in that app', () => {
  const does = (line, a) => covers(line, a, decide(a));
  const send = { action: 'click', app: 'Mail', element: btn('Send'), what: 'x' };
  assert.equal(does({ app: 'mail', button: 'send' }, send), true);
  assert.equal(does({ app: 'Safari', button: 'Send' }, send), false);
  assert.equal(does({ app: 'Mail', button: 'Send' }, { ...send, element: btn('Send to everyone') }), false);
  assert.equal(does({ app: 'Mail', button: 'Send' }, { ...send, element: btn(''), what: 'Send' }), false); // macOS gave no name
  assert.equal(does({ app: 'Safari', button: 'Pay now' }, { ...send, app: 'Safari', element: btn('Pay now') }), false);
  assert.equal(does({ app: 'Messages', keys: 'Return' }, { action: 'key', keys: 'return', app: 'Messages', focused: { role: 'AXTextArea' } }), true);
  assert.equal(does({ app: 'Messages', keys: 'return' }, { action: 'key', keys: 'cmd+delete', app: 'Messages' }), false);
});

test('some things can never be part of a job', () => {
  const job = l => lvl({ action: 'job', what: 'x', allow: [l] });
  assert.equal(job({ app: 'Mail', button: 'Send' }), 'ask');
  for (const l of [{ app: 'Terminal', keys: 'return' }, { app: 'Claude', button: 'Allow' }, { app: '1Password', button: 'Share' }, { app: 'Safari', button: 'Buy now' },
    { app: 'Safari', button: 'Pay $5' }, { app: 'Mail' }, { app: 'Mail', button: 'Send', keys: 'return' }, { app: 'Mail', keys: 'down+return' }, { app: 'Mail', button: ' ' }]) assert.equal(job(l), 'never', JSON.stringify(l));
});
