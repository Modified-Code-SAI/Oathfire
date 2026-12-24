// The Career page: what every match played adds up to, the most done in any one, each hero's share, and the last
// matches played. Everything on it comes from the career each hero keeps (src/sim/career.ts) in the builds.

import './career.css';
import { BEST_STATS, type BestStat, type Career, type CareerStat, emptyCareer } from '../../sim/career';
import { type Body, HERO_DATA, HERO_IDS, type HeroId, heroName, given } from '../../sim/data';
import { levelBadge } from '../builds/mastery';
import type { Builds } from '../builds/store';
import { facePicture } from '../hud/icons';
import { whole } from '../text';


/** Time played, as the player reads it: "2h 14m", "38m". */
export const playTime = (seconds: number): string => {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

/** How long ago something was: "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago". */
export const ago = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
};

/** A share as a whole percentage, or a dash with nothing to share. */
const percent = (part: number, whole: number): string => (whole > 0 ? `${Math.round((100 * part) / whole)}%` : '–');

const BEST_NAMES: Record<BestStat, string> = { defeats: 'Defeats', assists: 'Assists', damage: 'Damage', healing: 'Healing', shielded: 'Shielded' };
const STAT_SHORT: Record<CareerStat, string> = { defeats: 'D', assists: 'A', falls: 'F', damage: 'damage', healing: 'healing', shielded: 'shielded' };

/** Every hero's careers added together. */
const overall = (careers: ReadonlyArray<readonly [HeroId, Career]>): Career => {
  const sum = emptyCareer();
  for (const [, c] of careers) {
    sum.matches += c.matches;
    sum.wins += c.wins;
    sum.seconds += c.seconds;
    for (const k of Object.keys(sum.totals) as CareerStat[]) sum.totals[k] += c.totals[k];
  }
  return sum;
};

const tile = (value: string, label: string, extra = ''): string => `<div class="cr-tile"><b>${value}</b><span>${label}</span>${extra}</div>`;
/** A hero's first name: "Sorcha". */
const firstName = (hero: HeroId, body: Body): string => given(heroName(hero, body));
const face = (hero: HeroId, body: Body): string => `<img class="cr-face" alt="" draggable="false" src="${facePicture(hero, body)}">`;

/**
 * The Career page. `where` names what a match was played for and where ("Ember Run on Vowbridge"); `body` is
 * the version of each hero whose face is shown; `top` is shown first under the heading: the player's rank on the
 * ranked ladder, once they have one.
 */
export const careerPage = (builds: Builds, body: Body, where: (game: string, map: string) => string, now = Date.now(), top = ''): string => {
  const careers = HERO_IDS.flatMap((hero) => {
    const c = builds.career(hero);
    return c && c.matches > 0 ? [[hero, c] as const] : [];
  });
  if (!careers.length) {
    if (top) {
      return `<h2 class="m-h">Career</h2>${top}<div class="cr-empty"><b>Arena &amp; Skirmish Record</b><span>Play a PvP or bot skirmish match to track arena totals, hero win rates, and single-match records alongside your Chronicles Campaign.</span></div>`;
    }
    return `<h2 class="m-h">Career</h2><div class="cr-empty"><b>Your career starts with your first match.</b><span>Play a match to the end, against bots or online, and what you do in it is kept here: every match added up, your best ever, and how each hero has gone.</span></div>`;
  }
  const all = overall(careers);
  const mended = all.totals.healing + all.totals.shielded;
  const totals = [
    tile(whole(all.matches), 'Matches'),
    tile(whole(all.wins), 'Wins', `<i>${percent(all.wins, all.matches)} won</i>`),
    tile(playTime(all.seconds), 'Time played'),
    tile(whole(all.totals.defeats), 'Defeats'),
    tile(whole(all.totals.assists), 'Assists'),
    tile(whole(mended), 'Healing and shielding'),
  ].join('');

  // The most ever done in one match, and as whom.
  const bests = BEST_STATS.flatMap((stat) => {
    let top: { hero: HeroId; n: number } | null = null;
    for (const [hero, c] of careers) if (c.best[stat] > (top?.n ?? 0)) top = { hero, n: c.best[stat] };
    return top ? [`<div class="cr-tile cr-best">${face(top.hero, body)}<b>${whole(top.n)}</b><span>${BEST_NAMES[stat]}</span><i>as ${firstName(top.hero, body)}</i></div>`] : [];
  }).join('');

  const heroes = [...careers]
    .sort(([, a], [, b]) => b.matches - a.matches || b.seconds - a.seconds)
    .map(([hero, c]) => `
      <div class="cr-hero">
        <span class="cr-who">${face(hero, body)}${levelBadge(builds.level(hero).level)}<span class="cr-name"><b>${heroName(hero, body)}</b><i>${HERO_DATA[hero].archetype}</i></span></span>
        <span>${whole(c.matches)}</span>
        <span>${percent(c.wins, c.matches)}</span>
        <span>${(c.totals.defeats / c.matches).toFixed(1)}</span>
        <span>${playTime(c.seconds)}</span>
      </div>`)
    .join('');

  const recent = builds.allRecent(12).map((m) => {
    const s = m.stats;
    const outcome = m.outcome === 'won' ? 'Victory' : m.outcome === 'lost' ? 'Defeat' : 'Draw';
    // Damage, and whichever of healing and shielding the match had more of.
    const help = s.healing >= s.shielded ? ['healing', s.healing] as const : ['shielded', s.shielded] as const;
    return `
      <div class="cr-match ${m.outcome}">
        ${face(m.hero, body)}
        <span class="cr-out"><b>${outcome}</b><i>${where(m.game, m.map)}${m.online ? ' &middot; online' : ''}</i></span>
        <span class="cr-dafs"><b>${s.defeats}</b> ${STAT_SHORT.defeats} <b>${s.assists}</b> ${STAT_SHORT.assists} <b>${s.falls}</b> ${STAT_SHORT.falls}</span>
        <span class="cr-big">${whole(s.damage)} damage${help[1] > 0 ? `<br>${whole(help[1])} ${help[0]}` : ''}</span>
        <span class="cr-when">${ago(now - m.at)}</span>
      </div>`;
  }).join('');

  return `
    <h2 class="m-h">Career</h2>${top}
    <div class="cr-tiles">${totals}</div>
    <h3 class="cr-h">Personal bests <em>in one match</em></h3>
    <div class="cr-tiles cr-bests">${bests}</div>
    <h3 class="cr-h">Heroes</h3>
    <div class="cr-table">
      <div class="cr-hero cr-head"><span class="cr-who">Hero</span><span>Matches</span><span>Won</span><span>Defeats a match</span><span>Played</span></div>
      ${heroes}
    </div>
    <h3 class="cr-h">Recent matches</h3>
    <div class="cr-matches">${recent}</div>`;
};
