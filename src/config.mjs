// The optional settings file: ~/.config/old-hands/config.json

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_PATH = process.env.OLD_HANDS_CONFIG || path.join(os.homedir(), '.config', 'old-hands', 'config.json');

export const DEFAULTS = {
  mode: 'practice', // or 'ask': real clicks, with a card before risky ones
  pointerName: 'Old Hands',
  pointerImage: '',
  maxShotWidth: 1280,
  maxActionsPerMinute: 60,
  confirmSeconds: 60,
  voiceYes: false, // true: the person can also say yes by reading out two words on the card
  pictureAfter: true, // send a picture back after every action
  blockedApps: [], carefulApps: [], writingApps: [], extraSendWords: [], extraMoneyWords: [],
};

/** Reads the settings. If anything in the file is wrong, stays in practice mode and says why in `problem`. */
export function loadConfig(file = CONFIG_PATH) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    return e.code === 'ENOENT' ? { ...DEFAULTS } : { ...DEFAULTS, problem: `Could not read ${file}: ${e.message}` };
  }
  const problem = why => ({ ...DEFAULTS, problem: `The settings file ${file} was not used, so this is practice mode: ${why}` });
  let mine;
  try { mine = JSON.parse(raw); } catch (e) { return problem(e.message); }
  if (!mine || typeof mine !== 'object' || Array.isArray(mine)) return problem('it must hold one { } object.');
  for (const [k, v] of Object.entries(mine)) {
    if (!Object.hasOwn(DEFAULTS, k)) return problem(`there is no setting called "${k}".`);
    const want = DEFAULTS[k];
    const ok = Array.isArray(want) ? Array.isArray(v) && v.every(s => typeof s === 'string') : typeof v === typeof want;
    if (!ok) return problem(`"${k}" should be ${Array.isArray(want) ? 'a list of words' : `a ${typeof want}`}.`);
    if (typeof v === 'number' && !(v > 0)) return problem(`"${k}" should be more than 0.`);
  }
  if (mine.mode && !['practice', 'ask'].includes(mine.mode)) return problem('"mode" should be "practice" or "ask".');
  return { ...DEFAULTS, ...mine };
}
