// The ranked ladder as the menu shows it (ladder.ts): the player's rank on the Play page with the match to come, what a
// ranked match did to it at the end of the match, and the rank on the Career page.

import { emblem } from './emblem';
import { LADDER, type Ladder, type LadderChange, TIERS, TIER_NAMES, nextMatch, rankName, rankOf } from './ladder';
import './ladder.css';
import { hintAttrs } from '../menu/hints';

/** The bot levels as the ladder names them. */
const BOTS: Readonly<Record<string, string>> = { superEasy: 'Super easy', easy: 'Easy', normal: 'Normal', tough: 'Tough', hard: 'Hard', extreme: 'Extreme' };

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** How far into a step a rating is, 0 to 1, and what the step leads to. Champion fills as its points count on. */
const stepOf = (rating: number): { share: number; to: string; points: string } => {
  const rank = rankOf(rating);
  if (rank.tier === 'champion') return { share: 1, to: '', points: `${rank.points} Champion points` };
  const up = rank.step < LADDER.steps - 1 ? rankName({ ...rank, step: rank.step + 1, points: 0 }) : rankName(rankOf((rank.index + 1) * LADDER.step * LADDER.steps));
  return { share: rank.points / LADDER.step, to: up, points: `${rank.points} / ${LADDER.step} to ${up}` };
};

/** The player's record on the ladder in a line. */
const record = (ladder: Ladder): string => {
  if (ladder.played === 0) return 'No ranked matches yet';
  const parts = [plural(ladder.wins, 'win'), plural(ladder.losses, 'loss', 'losses')];
  if (ladder.draws > 0) parts.push(plural(ladder.draws, 'draw'));
  const best = rankName(rankOf(ladder.peak));
  if (best !== rankName(rankOf(ladder.rating))) parts.push(`best ${best}`);
  if (ladder.run >= 2) parts.push(`${ladder.run} wins in a row`);
  return parts.join(' · ');
};

/** The rank with its emblem, name, bar and record. */
const standing = (ladder: Ladder, size: number): string => {
  const rank = rankOf(ladder.rating);
  const step = stepOf(ladder.rating);
  return `<div class="lad ${rank.tier}">
    <div class="lad-emblem">${emblem(rank, size)}</div>
    <div class="lad-main">
      <p class="lad-rank">${rankName(rank)}</p>
      <span class="lad-bar"><i style="transform:scaleX(${step.share.toFixed(3)})"></i></span>
      <p class="lad-pts">${step.points}</p>
      <p class="lad-rec">${record(ladder)}</p>
    </div>
  </div>`;
};

/**
 * The Play page's panel for the ranked ladder: where the player stands, and the match to come. `names` gives an
 * objective's name and a map's, as the menu has them.
 */
export const ladderPanel = (ladder: Ladder, names: { game: (id: string) => string; map: (id: string) => string }): string => {
  const next = nextMatch(ladder);
  const hold = ladder.hold > 0 ? ` Your new rank holds for ${plural(ladder.hold, 'more match', 'more matches')}.` : '';
  return `${standing(ladder, 84)}
    <p class="lad-next">Next: <b>${names.game(next.game)}</b> on <b>${names.map(next.map)}</b>, against <b>${BOTS[next.difficulty]}</b> bots</p>
    <p class="lad-how">Win for ${LADDER.win} points, ${LADDER.win + LADDER.run} from your third win in a row on. A loss costs ${LADDER.loss}. Each rank brings tougher bots, and a new rank holds for ${LADDER.hold} matches.${hold} Leaving a ranked match counts as a loss.</p>`;
};

/** A short line for the dock: "Ranked · Gold II". */
export const ladderWhat = (ladder: Ladder): string => `Ranked · ${rankName(rankOf(ladder.rating))}`;

/** The summary's account of what a ranked match did: points won or lost, the bar moving, and a new rank called out. */
export const ladderNews = (change: LadderChange): string => {
  const was = rankOf(change.before.rating), now = rankOf(change.after.rating);
  const from = stepOf(change.before.rating).share, to = stepOf(change.after.rating).share;
  // Across a step the bar is filled to the end first, then starts again from empty for the new one.
  const crossed = now.index !== was.index || now.step !== was.step;
  const up = change.moved === 'rankUp' || change.moved === 'stepUp';
  const headline = change.moved === 'rankUp' ? `Rank up! You reached ${rankName(now)}`
    : change.moved === 'stepUp' ? `Up to ${rankName(now)}`
    : change.moved === 'rankDown' ? `Down to ${rankName(now)}`
    : change.moved === 'stepDown' ? `Down to ${rankName(now)}`
    : rankName(now);
  const notes: string[] = [];
  if (change.left) notes.push('Left before the end, so it counts as a loss');
  if (change.run > 0) notes.push(`+${change.run} for ${change.after.run} wins in a row`);
  if (change.held) notes.push(`Your new ${TIER_NAMES[now.tier]} rank held`);
  const sign = change.points > 0 ? '+' : change.points < 0 ? '−' : '±';
  return `<div class="r-ladder ${now.tier}${up ? ' up' : ''}${change.moved === 'rankUp' ? ' rank-up' : ''}${crossed ? ' crossed' : ''}" style="--from:${(crossed ? (up ? from : 1) : from).toFixed(3)};--to:${(crossed ? (up ? 1 : to) : to).toFixed(3)};--then:${to.toFixed(3)}">
    <div class="rl-emblem">${emblem(now, 64)}</div>
    <div class="rl-main">
      <p class="rl-head"><b>${headline}</b><em class="${change.points >= 0 ? 'gain' : 'loss'}">${sign}${Math.abs(change.points)}</em></p>
      <span class="lad-bar"><i></i></span>
      <p class="rl-pts">${stepOf(change.after.rating).points}${notes.length ? ` · ${notes.join(' · ')}` : ''}</p>
    </div>
  </div>`;
};

/** The Career page's rank card, or nothing before the first ranked match. */
export const ladderCareer = (ladder: Ladder): string => {
  if (ladder.played === 0) return '';
  const tiers = TIERS.map((t, i) => `<i class="${t}${rankOf(ladder.peak).index >= i ? ' reached' : ''}" role="img"${hintAttrs(TIER_NAMES[t])}></i>`).join('');
  return `<div class="c-ladder"><h3>Ranked ladder</h3>${standing(ladder, 72)}<div class="c-tiers">${tiers}</div></div>`;
};
