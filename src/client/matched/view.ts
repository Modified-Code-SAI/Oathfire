// How bots that match the player (match/matched.ts) are shown: what the Play page says about them, the button that
// chooses them, and what the summary says a match did to them.

import { BOT_LEVELS, type BotLevelId } from '../../sim/net/arena';
import { MATCHED, type MatchedChange, nearestSetting, onLine } from '../match/matched';
import './matched.css';

const NAMES: Readonly<Record<BotLevelId, string>> = { superEasy: 'Super easy', easy: 'Easy', normal: 'Normal', tough: 'Tough', hard: 'Hard', extreme: 'Extreme' };

/** How far off a setting the bots must be to be told as a touch easier or sharper than it. */
const TOUCH = 0.13;

/** A level on the line in words: "Tough", or "Tough, a touch sharper" when it lies a little above Tough. */
export const levelWords = (level: number): string => {
  const at = onLine(level);
  const name = NAMES[nearestSetting(at)];
  const off = at - Math.round(at);
  return off >= TOUCH ? `${name}, a touch sharper` : off <= -TOUCH ? `${name}, a touch easier` : name;
};

/** What the Play page says under the bot settings while bots that match the player are chosen. */
export const matchedLine = (start: number, first: boolean): string =>
  `${first ? 'The bots start at the setting you had' : 'The bots start where your last matches left them'}: ${levelWords(start)}. ` +
  'They ease off when the match runs away from you and sharpen when you run away with it, so it stays close.';

/** What the big button plays, in a few words, with bots that match the player: the setting they start nearest. */
export const matchedWhat = (start: number): string => `Matched bots (${NAMES[nearestSetting(start)]})`;

/** Where a level stands along the line of settings, as a share of its length. */
const along = (level: number): string => `${((onLine(level) / MATCHED.top) * 100).toFixed(1)}%`;

/**
 * The line of the six settings, easiest at the left, with marks: a hollow one where the bots started the match, a
 * full one where they ended it, and an arrow to where the next starts.
 */
const bar = (change: MatchedChange): string => `<div class="mt-bar" role="img" aria-label="Bots from Super easy to Extreme: ended at ${levelWords(change.ended)}">
    <div class="mt-steps">${BOT_LEVELS.map((id, i) => `<span class="${id === nearestSetting(change.ended) ? 'at' : ''}" style="left:${along(i)}">${NAMES[id]}</span>`).join('')}</div>
    <div class="mt-line"><i class="mt-start" style="left:${along(change.start)}"></i><i class="mt-next" style="left:${along(change.next)}"></i><i class="mt-end" style="left:${along(change.ended)}"></i></div>
  </div>`;

/** What a match did to the bots that match the player, on its summary. */
export const matchedNews = (change: MatchedChange): string => {
  const moved = change.ended - change.start;
  const during = Math.abs(moved) < 0.01
    ? `They played at ${levelWords(change.ended)} all match.`
    : `They ${moved > 0 ? 'sharpened' : 'eased off'} during the match, from ${levelWords(change.start)} to ${levelWords(change.ended)}.`;
  const step = change.next - change.ended;
  const next = Math.abs(step) < 0.01
    ? `Your next match starts them there.`
    : `Your next match starts them ${step > 0 ? 'a little sharper' : 'a little easier'}, at ${levelWords(change.next)}.`;
  return `<div class="r-matched">
    <p class="mt-head"><b>Bots matched to you</b></p>
    ${bar(change)}
    <p class="mt-text">${during} ${next}</p>
  </div>`;
};
