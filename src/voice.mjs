// Saying yes out loud. The card shows two random words that are left out of every picture the
// assistant gets, so it can only learn them from the person. A plain "yes" proves nothing.

import { randomInt } from 'node:crypto';

// Common words that sound different from each other.
const FIRST = ['red', 'blue', 'green', 'yellow', 'orange', 'purple', 'silver', 'golden', 'tiny', 'happy', 'sleepy', 'noisy',
  'frozen', 'sunny', 'dusty', 'fancy'];
const SECOND = ['tiger', 'pickle', 'rocket', 'banana', 'castle', 'dragon', 'guitar', 'hammer', 'island', 'jacket', 'kitten',
  'lemon', 'monkey', 'needle', 'octopus', 'pencil', 'rabbit', 'spider', 'tomato', 'umbrella', 'violin', 'walnut', 'zebra',
  'button', 'camel', 'dolphin', 'feather', 'garden', 'helmet', 'penguin', 'pumpkin', 'waffle'];

const NO = /\b(no|nope|not|don't|dont|stop|cancel|wait|never|hold on)\b/;

export const newWords = () => `${FIRST[randomInt(FIRST.length)]} ${SECOND[randomInt(SECOND.length)]}`;

/** What the person's words mean for an open card: 'yes', 'no' or 'unclear'. */
export function hear(said, words) {
  const s = String(said ?? '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
  if (NO.test(s)) return 'no'; // "no, not the blue tiger" is a no
  return ` ${s} `.includes(` ${words} `) ? 'yes' : 'unclear';
}
