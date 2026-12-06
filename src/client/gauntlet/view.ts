// The Gauntlet as the menu shows it (sim/gauntlet.ts): the run on the Play page with the bout to come, what a bout did
// at the end of it, and the longest run on the Career page.

import { HERO_DATA, HERO_DEFAULT_BODY, type HeroId, ROLE_NAMES, heroName } from '../../sim/data';
import { GAUNTLET, type Bout, type Fighter, type GauntletChange, type GauntletLevel, type GauntletSave, boutOf, facing, nextBout } from '../../sim/gauntlet';
import { SEASON } from '../../sim/season';
import { HERO_COLORS, facePicture } from '../hud/icons';
import './gauntlet.css';

/** The bot levels as the menu names them. */
const LEVEL_NAMES: Readonly<Record<GauntletLevel, string>> = { superEasy: 'Super easy', easy: 'Easy', normal: 'Normal', tough: 'Tough', hard: 'Hard', extreme: 'Extreme' };

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const first = (hero: HeroId, body: Bout['body']): string => esc(heroName(hero, body).split(' ')[0]!);

/** Crossed blades, for a bout won. */
const WON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="#fff4d6" stroke-width="2.6" stroke-linecap="round"/></svg>';

/**
 * The run's eight bouts of the round it is in, a face for each foe: those beaten crossed out, the next lit, the rest
 * waiting. `lost`, the bout just lost, is shown fallen.
 */
const track = (save: GauntletSave, lost = 0, me?: Fighter | null): string => {
  const at = lost || save.run.won + 1;
  const start = Math.floor((at - 1) / GAUNTLET.round) * GAUNTLET.round;
  const tiles: string[] = [];
  for (let n = start + 1; n <= start + GAUNTLET.round; n++) {
    const b = facing(boutOf(save.run, n), me);
    const state = n === lost ? 'lost' : n <= save.run.won ? 'won' : n === at ? 'next' : 'later';
    tiles.push(`<div class="gt-tile ${state}" style="--hero:${HERO_COLORS[b.foe][0]}" title="Bout ${n}: ${esc(heroName(b.foe, b.body))}, ${LEVEL_NAMES[b.level]} bots">
      <img alt="" draggable="false" src="${facePicture(b.foe, b.body)}">${state === 'won' ? `<span class="gt-mark">${WON}</span>` : ''}
      <b>${n}</b><small>${LEVEL_NAMES[b.level]}</small>
    </div>`);
  }
  return `<div class="gt-track">${tiles.join('')}</div>`;
};

/** The player's record in the Gauntlet in a line. */
const record = (save: GauntletSave): string => {
  const parts: string[] = [];
  parts.push(save.best > 0 ? `Longest run: <b>${plural(save.best, 'bout')}</b>${save.bestHero ? ` as ${esc(heroName(save.bestHero).split(' ')[0]!)}` : ''}` : 'No bouts won yet');
  if (save.cleared > 0) parts.push(`cleared ${plural(save.cleared, 'time')}`);
  if (save.runs > 0) parts.push(plural(save.runs, 'run'));
  return parts.join(' &middot; ');
};

/** The foe of a bout, large, with their name, role and the bots' level. */
const foeCard = (b: Bout, head: string): string => {
  const role = ROLE_NAMES[HERO_DATA[b.foe].role];
  return `<div class="gt-foe" style="--hero:${HERO_COLORS[b.foe][0]}">
    <img alt="" draggable="false" src="${facePicture(b.foe, b.body)}">
    <div><p class="gt-bout">${head}</p><p class="gt-who"><b>${esc(heroName(b.foe, b.body))}</b></p><p class="gt-lvl">${role} &middot; ${LEVEL_NAMES[b.level]} bots</p></div>
  </div>`;
};

/** The Play page's panel for the Gauntlet: the bout to come, the run so far, and the player's record, for the hero `me` plays. */
export const gauntletPanel = (save: GauntletSave, me?: Fighter | null): string => {
  const next = facing(nextBout(save), me);
  const round = Math.floor((next.bout - 1) / GAUNTLET.round);
  const head = round > 0 ? `Bout ${next.bout} <small>Round ${round + 1}</small>` : `Bout ${next.bout} <small>of ${GAUNTLET.round}</small>`;
  const giveUp = save.run.won > 0 ? `<button type="button" class="gt-restart" data-gauntlet="restart">Start a new run</button>` : '';
  return `<div class="gt-panel">
    ${foeCard(next, head)}
    ${track(save, 0, me)}
    <p class="gt-rec"><span>${record(save)}</span>${giveUp}</p>
    <p class="gt-how">One against one in the Proving Yard, first to ${GAUNTLET.target} defeats. Win and the next foe waits, against tougher bots; lose and the run ends. Beat all ${GAUNTLET.round} heroes to clear the Gauntlet, then fight on at Extreme. Leaving a bout ends the run.</p>
  </div>`;
};

/** A short line for the dock: "Gauntlet · Bout 4". */
export const gauntletWhat = (save: GauntletSave): string => `Gauntlet · Bout ${nextBout(save).bout}`;

/** What the bout under way is, for the scoreboard and the pause: "Gauntlet bout 4 against Iskra". */
export const boutTitle = (b: Pick<Bout, 'bout' | 'foe' | 'body'>): string => `Gauntlet bout ${b.bout} against ${heroName(b.foe, b.body).split(' ')[0]}`;

/** The summary's account of a bout: won and the next foe, lost and the run ended, or level and fought again. */
export const gauntletNews = (change: GauntletChange, me?: Fighter | null): string => {
  const { after, bout } = change;
  const foe = first(bout.foe, bout.body);
  let head: string, line: string;
  if (change.ended) {
    const won = change.before.run.won;
    head = change.left ? `You left bout ${bout.bout}: the run ends` : `${foe} ended your run at bout ${bout.bout}`;
    const told = won === 0 ? 'No bouts won this run' : `${plural(won, 'bout')} won${won === after.best ? ', your longest run' : `. Your longest: ${plural(after.best, 'bout')}`}`;
    line = `${told}. A new run starts against foes in a new order.`;
  } else if (change.outcome === 'draw') {
    head = `Level with ${foe} at the bell`;
    line = `Bout ${bout.bout} is fought again.`;
  } else {
    const next = facing(nextBout(after), me);
    head = change.cleared ? `Every hero beaten! The Gauntlet is cleared` : `Bout ${bout.bout} won against ${foe}`;
    line = `${change.best ? 'Your longest run yet. ' : ''}Next: bout ${next.bout} against <b>${first(next.foe, next.body)}</b>, ${LEVEL_NAMES[next.level]} bots. +${SEASON.boutWin} season points for the win.`;
  }
  const kind = change.ended ? 'ended' : change.outcome === 'draw' ? 'level' : change.cleared ? 'cleared' : 'won';
  // The track of the run as it stood: the bout just lost shows fallen, and a run that ended is shown as it was.
  const shown = change.ended ? change.before : after;
  return `<div class="r-gauntlet ${kind}">
    <p class="rg-head"><b>${head}</b></p>
    ${track(shown, change.ended ? bout.bout : 0, me)}
    <p class="rg-line">${line}</p>
  </div>`;
};

/** The Career page's Gauntlet card, or nothing before the first bout: the longest run with its hero's face, and the record. */
export const gauntletCareer = (save: GauntletSave | null): string => {
  if (!save || (save.best === 0 && save.runs === 0)) return '';
  const who = save.bestHero ? `, as ${esc(heroName(save.bestHero).split(' ')[0]!)}` : '';
  const more: string[] = [];
  if (save.cleared > 0) more.push(`Cleared ${plural(save.cleared, 'time')}`);
  more.push(plural(save.runs + (save.run.won > 0 ? 1 : 0), 'run'));
  if (save.run.won > 0) more.push(`now on bout ${save.run.won + 1}`);
  return `<div class="c-gauntlet"><h3>Gauntlet</h3>
    <div class="cg-best">${save.bestHero ? `<img alt="" draggable="false" src="${facePicture(save.bestHero, HERO_DEFAULT_BODY[save.bestHero])}">` : ''}<div><b>${save.best}</b><span>${save.best === 1 ? 'bout' : 'bouts'} won in your longest run${who}</span></div><p>${more.join(' &middot; ')}</p></div>
  </div>`;
};
