// The safety gate. Plain rules, no AI. Every action passes through decide()
// before anything happens on the screen.
//
// Levels:
//   go       do it now
//   ask      show the person a card; only their own click, Option-Return or the words on it count
//   yours    money: point at it and let the person press it
//   never    passwords, codes, and anything that can't be judged: refuse
//   blocked  this app is off limits
//
// The word lists are English. On a Mac in another language, add your own words
// with extraSendWords and extraMoneyWords in the settings file.

const SEND = ['send', 'submit', 'post', 'publish', 'public', 'reply', 'reply all', 'tweet', 'share', 'invite',
  'delete', 'remove', 'trash', 'erase', 'discard', "don't save", 'empty trash', 'empty bin', 'move to bin', 'clear all', 'clear history',
  'clear data', 'archive all', 'unsubscribe', 'cancel subscription', 'transfer', 'approve', 'accept', 'agree', 'decline', 'sign', 'merge',
  'deploy', 'install', 'uninstall', 'grant', 'allow', 'revoke', 'reset', 'restore', 'overwrite', 'replace', 'apply now',
  'confirm', 'ok', 'yes', 'block', 'disable', 'turn off', 'log out', 'sign out', 'force quit', 'close account', 'deactivate', 'shut down', 'restart',
  'upload', 'call', 'go live'];

// Buttons that hand over your details. A link with the same words only opens a page.
const JOIN = ['join', 'sign up', 'register', 'rsvp', 'notify me', 'keep me posted', 'get updates'];

const MONEY = ['pay', 'payment', 'buy', 'purchase', 'checkout', 'check out', 'place order', 'order now',
  'complete order', 'donate', 'subscribe', 'upgrade', 'tip', 'add funds', 'top up', 'book now', 'reserve now',
  'add card', 'withdraw', 'send money', 'wire'];

const SECRET = ['password', 'passcode', 'passphrase', 'one-time code', 'one time code', 'verification code',
  'security code', 'authentication code', '2fa', 'otp', 'pin', 'cvv', 'cvc', 'card number', 'api key',
  'secret', 'token', 'recovery code', 'seed phrase', 'social security'];

// Apps no helper should look at or touch.
export const BLOCKED_APPS = ['Keychain Access', '1Password', 'Bitwarden', 'LastPass', 'Dashlane', 'Passwords',
  'Enpass', 'KeePassXC', 'KeePassX', 'MacPass', 'Strongbox', 'NordPass', 'Proton Pass', 'RoboForm',
  'Keeper Password Manager'];

// Apps where every click, key or typed word needs a card: they can run commands or change the Mac.
// AI apps are here so an assistant can't answer its own permission questions.
export const CAREFUL_APPS = ['Terminal', 'iTerm2', 'iTerm', 'Warp', 'Ghostty', 'kitty', 'Alacritty', 'WezTerm', 'Hyper',
  'System Settings', 'System Preferences', 'SecurityAgent', 'Installer', 'Disk Utility', 'Activity Monitor',
  'Script Editor', 'Automator', 'Shortcuts', 'Claude', 'ChatGPT'];

// Apps where Return usually sends a message, even in a search box.
const CHAT_APPS = ['Messages', 'Mail', 'Slack', 'Discord', 'WhatsApp', 'Telegram', 'Signal', 'Microsoft Teams',
  'Teams', 'Zoom', 'Outlook', 'Microsoft Outlook', 'Spark', 'Messenger'];

// Apps where Return only starts a new line.
const WRITING_APPS = ['TextEdit', 'Notes', 'Pages', 'Microsoft Word', 'LibreOffice'];

const norm = s => String(s ?? '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

// Whole-word match, so "pin" does not match "shipping" and "post" does not match "postcode".
// Chinese, Japanese and Korean don't put spaces between words, so those match anywhere.
const clean = s => norm(s).replace(/[^\p{L}\p{M}\p{N}$€£¥' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
function hits(text, words) {
  const t = ` ${clean(text)} `;
  return words.map(clean).filter(w => w && t.includes(NO_SPACES.test(w) ? w : ` ${w} `));
}

// "Sign in" only opens a page. What gets typed there has its own rules.
const HARMLESS_WORDS = /\bsign in\b/g;

const hasPrice = s => /[$€£¥]\s?\d|\d\s?([€£¥]|(usd|eur|gbp|dollars?|euros?|pounds?)\b)/i.test(String(s ?? ''));

const appIn = (app, list) => !!app && list.some(a => norm(app) === norm(a) || norm(app).startsWith(norm(a) + ' '));

// "Terminal.app" and "Terminal" are the same app.
export const appName = s => String(s ?? '').trim().replace(/\.app$/i, '');

// --- Keys ---

// Every key the helper can press. Keep in step with KEYS in mac/OldHands.swift.
const NAMED_KEYS = ['return', 'tab', 'space', 'delete', 'escape', 'forwarddelete', 'home', 'end', 'pageup', 'pagedown',
  'left', 'right', 'down', 'up', ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`)];
const PRINTABLE = /^[a-z0-9=\-\[\]';\\,/.`]$/;
const MODS = ['alt', 'cmd', 'ctrl', 'shift'];
const ALIAS = { command: 'cmd', option: 'alt', opt: 'alt', control: 'ctrl', esc: 'escape', enter: 'return',
  backspace: 'delete', del: 'forwarddelete', spacebar: 'space', arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' };
const WITH_FN = { delete: 'forwarddelete', left: 'home', right: 'end', up: 'pageup', down: 'pagedown' };

/**
 * One way to write a combo: modifiers in a fixed order, then exactly one key.
 * Returns '' for anything else, so the gate never judges one key while the helper presses another.
 */
export function comboName(keys) {
  const s = norm(keys);
  const parts = (s.includes('+') ? s.split('+') : s.split(/\s+|-(?=.)/)).map(p => p.trim()).filter(Boolean).map(p => ALIAS[p] || p);
  const mods = MODS.filter(m => parts.includes(m));
  const fn = parts.includes('fn');
  const rest = parts.filter(p => !MODS.includes(p) && p !== 'fn');
  if (rest.length !== 1) return '';
  const key = (fn && WITH_FN[rest[0]]) || rest[0];
  return NAMED_KEYS.includes(key) || PRINTABLE.test(key) ? [...mods, key].join('+') : '';
}

// Closing a tab, a window or an app is not here: apps ask about unsaved work themselves.
const RISKY_COMBOS = new Set(['ctrl+cmd+q', 'shift+cmd+q', 'alt+cmd+escape', 'alt+shift+cmd+escape', 'cmd+shift+d'].map(comboName));

// --- What macOS says is on the screen ---

// Everything a person could read on or around an element, joined.
export function label(el) {
  if (!el) return '';
  const names = [el.title, el.description, el.value && String(el.value).slice(0, 80), el.help, el.parentTitle];
  return [...new Set(names.filter(Boolean))].join(' · ');
}

const isTextBox = el => /^AX(TextField|TextArea|ComboBox|SearchField)$/.test(el?.role || '');

// Parts of a window that do nothing risky when clicked, so they need no name.
const HARMLESS = /^AX(ScrollArea|ScrollBar|Slider|Splitter|List|Outline|Table|Browser|Close\w*|Minimize\w*|Zoom\w*|FullScreen\w*)$/;
// A click that only finds one of these means macOS couldn't say what is really there. Some apps give no names at all.
const CONTAINER = /^AX(Window|Application|WebArea|Unknown|SplitGroup)$/;

function canRead(el) {
  if (!el || CONTAINER.test(el.role || '')) return false;
  return isTextBox(el) || HARMLESS.test(el.role || '') || HARMLESS.test(el.subrole || '') || !!(el.title || el.description || el.value || el.help);
}

// The name on something. What is already written in a text box is not its name.
const nameOf = el => label(isTextBox(el) ? { ...el, value: '' } : el);

function isSecretField(el) {
  return el?.subrole === 'AXSecureTextField' || (isTextBox(el) && hits(nameOf(el), SECRET).length > 0);
}

const isSearchBox = el => isTextBox(el) && /\b(search|find|filter|url|address bar|web address|address and search)\b|AXSearchField/i.test(`${nameOf(el)} ${el.role} ${el.subrole || ''}`);

// Tabs and the menu bar only show you something, whatever they are called.
const SHOWS = /^AX(TabButton|MenuBarItem)$/;
const PRESSABLE = /^AX(Button|MenuItem|MenuButton|PopUpButton|CheckBox|RadioButton|Switch|DisclosureTriangle)$/;
const SHORT = 5; // words. A button drawn by a web page can look like plain text, but its name is short.

// What the thing itself is called, without what is around it.
const ownName = el => clean(el?.title || el?.description || el?.value || el?.help);

// --- The rules ---

// Pressing a button, with the mouse or with the keyboard.
function judgePress(el, said, app, { send, money, careful }) {
  const inCareful = appIn(app, careful);
  if (!inCareful && (SHOWS.test(el?.role || '') || SHOWS.test(el?.subrole || ''))) return { level: 'go', reason: 'only shows something' };
  const isLink = el?.role === 'AXLink' || el?.parentRole === 'AXLink';
  const isButton = PRESSABLE.test(el?.role || '') || PRESSABLE.test(el?.parentRole || '');
  // A whole email in a list, or a headline, is not a button because it has the word "send" in it.
  const justText = canRead(el) && !isButton && ownName(el).split(' ').length > SHORT;
  const real = justText ? '' : nameOf(el);
  const both = `${real} · ${said}`;
  if ((!isLink && hasPrice(real)) || hits(both, money).length) return { level: 'yours', reason: 'this spends money, so the person presses it' };
  if (inCareful) return { level: 'ask', reason: `${app} can change your Mac` };
  // A link mostly opens a page, so it only counts when it starts with one of the words, like "Delete" or "Share this".
  const starts = s => send.filter(w => clean(w) && `${clean(s).replace(HARMLESS_WORDS, '')} `.startsWith(`${clean(w)} `));
  const words = isLink ? [...(justText ? [] : starts(ownName(el))), ...starts(said)] : hits(clean(both).replace(HARMLESS_WORDS, ''), [...send, ...JOIN]);
  if (words.length) return { level: 'ask', reason: `it says "${words[0]}"` };
  // Never take the assistant's word for a button macOS can't read.
  if (!canRead(el)) return { level: 'ask', unread: true, reason: 'macOS gives no name for what is there' };
  return { level: 'go', reason: 'an ordinary click' };
}

// In a big text box outside chat apps, new lines are typed as Shift-Return. That makes a line and doesn't send.
export const softLines = a => a.focused?.role === 'AXTextArea' && !appIn(a.app, CHAT_APPS);

function judgeTyping(a, said, { careful, writing }) {
  if (a.secure || isSecretField(a.focused) || hits(`${said} ${nameOf(a.focused)}`, SECRET).length) {
    return { level: 'never', reason: 'that looks like a password or code box, so the person types it' };
  }
  const text = String(a.text ?? '');
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return { level: 'never', reason: 'the text has hidden control characters in it' };
  if (appIn(a.app, careful)) return { level: 'ask', reason: `${a.app} can change your Mac` };
  if (appIn(a.app, writing)) return { level: 'go', reason: 'writing' };
  if (/[\r\n]/.test(text) && !softLines(a)) return { level: 'ask', reason: 'a new line can send or submit here' };
  if (/\t/.test(text)) return { level: 'ask', reason: 'a tab can move to another box or button' };
  // Outside a text box, plain letters are often shortcuts: "#" deletes an email in Gmail.
  if (!isTextBox(a.focused)) return { level: 'ask', reason: 'no text box seems to have the keyboard' };
  return { level: 'go', reason: 'typing a draft' };
}

function judgeKey(a, said, lists) {
  const c = comboName(a.keys);
  if (!c) return { level: 'never', reason: `"${a.keys}" is not one key with optional cmd, alt, ctrl or shift` };
  const key = c === '-' || c.endsWith('+-') ? '-' : c.split('+').pop();
  const bare = c === key || c === `shift+${key}`;
  const plain = PRINTABLE.test(key) || key === 'space';
  const writing = appIn(a.app, lists.writing);
  if (appIn(a.app, lists.careful)) return { level: 'ask', reason: `${a.app} can change your Mac` };
  if (bare && plain && (a.secure || isSecretField(a.focused))) return { level: 'never', reason: 'that looks like a password or code box, so the person types it' };
  if (RISKY_COMBOS.has(c)) return { level: 'ask', reason: `${c} can log you out, force an app to quit or throw work away` };
  if (key === 'return') {
    if (bare && writing) return { level: 'go', reason: 'a new line' };
    if (c === 'return' && isSearchBox(a.focused) && !appIn(a.app, CHAT_APPS)) return { level: 'go', reason: 'Return in a search or address box' };
    return { level: 'ask', reason: 'Return can send or submit' };
  }
  if (key === 'delete' || key === 'forwarddelete') {
    if (!c.includes('cmd') && (writing || isTextBox(a.focused))) return { level: 'go', reason: 'deleting typed text' };
    return { level: 'ask', reason: 'this can delete something' };
  }
  if (bare && plain && !writing && !isTextBox(a.focused)) {
    if (key === 'space') return judgePress(a.focused, said, a.app, lists); // Space presses the button that has the keyboard
    return { level: 'ask', reason: 'no text box has the keyboard, so this key may be a shortcut' };
  }
  return { level: 'go', reason: 'a plain key' };
}

// --- One yes for a whole job ---
// The person sees the list of buttons and keys on one card. Each is then good once, by its real name, in that app.

function judgeJob({ allow }, lists) {
  const no = reason => ({ level: 'never', reason });
  for (const { app, button, keys } of allow) {
    if (!!button === !!keys) return no('each line needs either a button or keys');
    if (appIn(appName(app), lists.blocked) || appIn(appName(app), lists.careful)) return no(`${app} always asks for each thing, so it can't be part of a job`);
    if (keys && !comboName(keys)) return no(`"${keys}" is not one key with optional cmd, alt, ctrl or shift`);
    if (button && !clean(button)) return no('a button needs its name');
    if (button && (hasPrice(button) || hits(button, lists.money).length)) return no('money is always the person\'s own press');
  }
  return { level: 'ask', reason: 'one yes covers these' };
}

/** Does this line of an agreed job cover this action? Only an exact, real name counts. */
export function covers({ app, button, keys }, a, verdict) {
  if (verdict.level !== 'ask' || verdict.unread || norm(appName(app)) !== norm(a.app)) return false;
  if (a.action === 'click') return !!button && ownName(a.element) === clean(button);
  if (a.action === 'key') return !!keys && comboName(keys) === comboName(a.keys);
  return false;
}

/**
 * @param {object} a
 *  a.action   'look' | 'point' | 'click' | 'type' | 'key' | 'scroll' | 'open' | 'job'
 *  a.allow    for a job: [{ app, button } or { app, keys }]
 *  a.what     what the AI says it is acting on, e.g. "Send button"
 *  a.text     text to type
 *  a.keys     key combo, e.g. "cmd+return"
 *  a.app      name of the app that gets the action
 *  a.element  the real element under the pointer, from Accessibility (role, subrole, title, ...)
 *  a.focused  the element that has keyboard focus
 *  a.secure   true when macOS says a password box has the keyboard
 *  a.config   { blockedApps, carefulApps, writingApps, extraSendWords, extraMoneyWords }
 * @returns {{ level: string, reason: string, unread?: boolean }}
 */
export function decide(a) {
  const cfg = a.config || {};
  const lists = {
    blocked: [...BLOCKED_APPS, ...(cfg.blockedApps || [])],
    careful: [...CAREFUL_APPS, ...(cfg.carefulApps || [])],
    writing: [...WRITING_APPS, ...(cfg.writingApps || [])],
    send: [...SEND, ...(cfg.extraSendWords || [])],
    money: [...MONEY, ...(cfg.extraMoneyWords || [])],
  };
  if (appIn(a.app, lists.blocked)) return { level: 'blocked', reason: `${a.app} is off limits` };

  // What the screen really says counts, and what the AI says can only make it stricter.
  const said = norm(a.what);
  switch (a.action) {
    case 'look': case 'point': return { level: 'go', reason: 'only looking' };
    case 'scroll': return { level: 'go', reason: 'scrolling' };
    case 'open': {
      const name = appName(a.what);
      if (!name || /^-|\//.test(name)) return { level: 'never', reason: 'an app is opened by its name, not by a path' };
      if (appIn(name, lists.blocked)) return { level: 'blocked', reason: `${name} is off limits` };
      return { level: 'go', reason: 'opening an app' }; // what happens inside a careful app still asks
    }
    case 'job': return judgeJob(a, lists);
    case 'click': return judgePress(a.element, said, a.app, lists);
    case 'type': return judgeTyping(a, said, lists);
    case 'key': return judgeKey(a, said, lists);
    default: return { level: 'never', reason: 'unknown action' };
  }
}

// Short words for the card the person sees. Says so when only the assistant's word is known.
export function cardText(a, verdict) {
  if (a.action === 'job') {
    const lines = a.allow.map(l => `•  ${l.button ? `"${l.button.slice(0, 60)}"` : `the ${comboName(l.keys)} key`} in ${appName(l.app)}`);
    return { title: `${String(a.what).slice(0, 100)}?`, detail: `One yes covers the whole job. It may press these, once each:\n${lines.join('\n')}\n\nAnything else that sends or deletes still asks.` };
  }
  const where = a.app ? ` in ${a.app}` : '';
  const why = `Asking because ${verdict.reason}.`;
  if (a.action === 'click' && verdict.unread) return { title: `Click where the pointer is${where}?`, detail: `Old Hands can't read this one. The assistant calls it "${String(a.what || 'nothing').slice(0, 80)}". Check it before you say yes.` };
  if (a.action === 'click') return { title: `Click "${(label(a.element) || a.what || 'this').slice(0, 60)}"${where}?`, detail: why };
  if (a.action === 'type') {
    const t = String(a.text ?? '');
    return { title: `Type this${where}?`, detail: t.length > 400 ? `${t.slice(0, 400)}… and ${t.length - 400} more characters` : t };
  }
  if (a.action === 'key') return { title: `Press ${comboName(a.keys)}${where}?`, detail: why };
  return { title: `Open ${appName(a.what)}?`, detail: why };
}
