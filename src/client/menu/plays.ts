// The top plays of a match: after it ends, and before its summary, a card for each hero who stood out, for the most
// defeats, damage, healing, shielding or assists in the match. A hero is on one card at most, and a card is given
// only for a count worth praising, so a match where nobody did much has fewer cards, or none. They are drawn from
// the scoreboard's own counts (sim/tally.ts), which an online match sends to every player, so they read the same
// for everyone in the room, and from either team.

import { type Body, type HeroId, heroName } from '../../sim/data';
import type { ResultRow } from '../hud/hud';
import { HERO_COLORS, tallPicture } from '../hud/icons';

/** What a top play is for. Falls are never praised. */
export type PlayKind = 'defeats' | 'damage' | 'healing' | 'shielded' | 'assists';

/** One top play: the kind, the line of the scoreboard it is given to, and its count. */
export interface TopPlay {
  kind: PlayKind;
  row: ResultRow;
  value: number;
}

export const PLAYS = {
  /** The order the cards stand in, left to right; and, for two plays as strong as each other, which comes first. */
  order: ['defeats', 'damage', 'healing', 'shielded', 'assists'] as const satisfies readonly PlayKind[],
  /** The least of each count worth a card: below it, nobody gets one for it. */
  least: { defeats: 3, damage: 2500, healing: 2000, shielded: 1200, assists: 4 } as Record<PlayKind, number>,
  /** The most cards shown. */
  most: 4,
  /** Seconds the cards are up before the summary follows, if no key or click moves on sooner. */
  seconds: 7,
  /** Seconds between one card coming in and the next. */
  stagger: 0.32,
  /** Seconds before a click or a key may move on, so one still going from the fight does not. */
  guard: 0.9,
} as const;

/** What each card says over its picture, and after its count. */
export const PLAY_WORDS: Record<PlayKind, { title: string; unit: string }> = {
  defeats: { title: 'Most defeats', unit: 'defeats' },
  damage: { title: 'Most damage', unit: 'damage' },
  healing: { title: 'Most healing', unit: 'healing' },
  shielded: { title: 'Most shielding', unit: 'damage shielded' },
  assists: { title: 'Most assists', unit: 'assists' },
};

/**
 * The match's top plays, left to right. For each kind, the hero who did the most of it, if that is worth praising;
 * then, while there is room, the plays that stand out most from the rest of the match, each hero once. A hero who
 * leads two kinds is given the one they lead by more. Ties go to fewer falls, then to more done in all.
 */
export const topPlays = (rows: readonly ResultRow[]): TopPlay[] => {
  const done = (r: ResultRow): number => r.damage + r.healing + r.shielded;
  const candidates: Array<TopPlay & { share: number }> = [];
  const shown = rows.filter((r) => r.hero);
  for (const kind of PLAYS.order) {
    const total = rows.reduce((sum, r) => sum + r[kind], 0);
    if (total <= 0) continue;
    const best = [...shown].sort((a, b) => b[kind] - a[kind] || a.falls - b.falls || done(b) - done(a))[0];
    if (!best || best[kind] < PLAYS.least[kind]) continue;
    candidates.push({ kind, row: best, value: best[kind], share: best[kind] / total });
  }
  const chosen: TopPlay[] = [];
  for (const c of [...candidates].sort((a, b) => b.share - a.share || PLAYS.order.indexOf(a.kind) - PLAYS.order.indexOf(b.kind))) {
    if (chosen.length >= PLAYS.most) break;
    if (chosen.some((p) => p.row === c.row)) continue;
    chosen.push({ kind: c.kind, row: c.row, value: c.value });
  }
  return chosen.sort((a, b) => PLAYS.order.indexOf(a.kind) - PLAYS.order.indexOf(b.kind));
};

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const whole = (n: number): string => Math.round(n).toLocaleString('en-US');

/** Which side a card is from, as the player sees it. */
const sideOf = (row: ResultRow): 'you' | 'friend' | 'foe' => (row.you ? 'you' : row.friend ? 'friend' : 'foe');
const SIDE_WORDS = { you: 'You', friend: 'Your team', foe: 'Enemy' } as const;

/** One card, coming in after `delay` seconds. */
const card = (play: TopPlay, delay: number): string => {
  const { row } = play;
  const hero = row.hero as HeroId, body = (row.body ?? 'male') as Body;
  const side = sideOf(row);
  const words = PLAY_WORDS[play.kind];
  const who = row.name || heroName(hero, body);
  return `<div class="tp-card ${side}" style="--hero:${HERO_COLORS[hero][0]};--d:${delay.toFixed(2)}s">
      <p class="tp-what">${words.title}</p>
      <img class="tp-pic" alt="" draggable="false" src="${tallPicture(hero, body)}">
      <div class="tp-foot">
        <p class="tp-n"><b>${whole(play.value)}</b><span>${words.unit}</span></p>
        <p class="tp-who"><b>${esc(who)}</b>${row.title ? `<em>${esc(row.title)}</em>` : ''}</p>
        <p class="tp-side">${SIDE_WORDS[side]}</p>
      </div>
    </div>`;
};

/** The top plays as the screen shows them between the end of a match and its summary, or '' for none. */
export const playsHtml = (plays: readonly TopPlay[]): string => {
  if (plays.length === 0) return '';
  return `<h2 class="tp-head">Top plays</h2>
    <div class="tp-cards" data-n="${plays.length}">${plays.map((p, i) => card(p, 0.25 + i * PLAYS.stagger)).join('')}</div>
    <p class="tp-on">Click or press any key to go on</p>`;
};

/** The top plays again, small, under their own tab in the summary. */
export const playsList = (plays: readonly TopPlay[]): string =>
  plays.length === 0
    ? '<p class="tp-none">Nobody stood out far enough in this match for a top play.</p>'
    : plays
        .map((p) => {
          const hero = p.row.hero as HeroId, body = (p.row.body ?? 'male') as Body;
          return `<div class="tp-line ${sideOf(p.row)}" style="--hero:${HERO_COLORS[hero][0]}"><img alt="" draggable="false" src="${tallPicture(hero, body)}"><div><span>${PLAY_WORDS[p.kind].title}</span><b>${esc(p.row.name || heroName(hero, body))}</b></div><p><b>${whole(p.value)}</b><span>${PLAY_WORDS[p.kind].unit}</span></p></div>`;
        })
        .join('');
