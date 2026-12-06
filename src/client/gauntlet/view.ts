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

/** A bout's heading: "Bout 3 of 8" in the first round, "Bout 11 Round 2" after it. */
const boutHead = (n: number): string => {
  const round = Math.floor((n - 1) / GAUNTLET.round);
  return round > 0 ? `Bout ${n} <small>Round ${round + 1}</small>` : `Bout ${n} <small>of ${GAUNTLET.round}</small>`;
};

/** A bout in words: "Bout 5: Iskra Dawnward, Tough bots". */
const boutWords = (b: Bout): string => `Bout ${b.bout}: ${heroName(b.foe, b.body)}, ${LEVEL_NAMES[b.level]} bots`;

/**
 * The run's eight bouts of the round it is in, a face for each foe: those beaten crossed out, the next lit, the rest
 * waiting. `lost`, the bout just lost, is shown fallen. On the Play page (`pick`) each is a button, so the controller's
 * ring can reach it too: pointed at, the foe card above shows that bout (`bindGauntlet`). In the summary, its line does.
 */
const track = (save: GauntletSave, lost = 0, me?: Fighter | null, pick = false): string => {
  const at = lost || save.run.won + 1;
  const start = Math.floor((at - 1) / GAUNTLET.round) * GAUNTLET.round;
  const tiles: string[] = [];
  for (let n = start + 1; n <= start + GAUNTLET.round; n++) {
    const b = facing(boutOf(save.run, n), me);
    const state = n === lost ? 'lost' : n <= save.run.won ? 'won' : n === at ? 'next' : 'later';
    const tag = pick ? 'button' : 'div';
    tiles.push(`<${tag}${pick ? ' type="button"' : ''} class="gt-tile ${state}" style="--hero:${HERO_COLORS[b.foe][0]}" data-gt-bout="${n}" data-gt-foe="${b.foe}" data-gt-body="${b.body}" data-gt-level="${b.level}" aria-label="${esc(boutWords(b))}">
      <img alt="" draggable="false" src="${facePicture(b.foe, b.body)}">${state === 'won' ? `<span class="gt-mark">${WON}</span>` : ''}
      <b>${n}</b><small>${LEVEL_NAMES[b.level]}</small>
    </${tag}>`);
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
  const giveUp = save.run.won > 0 ? `<button type="button" class="gt-restart" data-gauntlet="restart">Start a new run</button>` : '';
  return `<div class="gt-panel">
    ${foeCard(next, boutHead(next.bout))}
    ${track(save, 0, me, true)}
    <p class="gt-rec"><span>${record(save)}</span>${giveUp}</p>
    <p class="gt-how">One against one in the Proving Yard, first to ${GAUNTLET.target} defeats. Win and the next foe waits, against tougher bots; lose and the run ends. Beat all ${GAUNTLET.round} heroes to clear the Gauntlet, then fight on at Extreme. Leaving a bout ends the run.</p>
  </div>`;
};

/** The bout a tile of the track stands for, from what it carries. */
const tileBout = (tile: HTMLElement): Bout | null => {
  const { gtBout: bout, gtFoe: foe, gtBody: body, gtLevel: level } = tile.dataset;
  if (!bout || !foe || !body || !level || !(foe in HERO_DATA) || !(level in LEVEL_NAMES)) return null;
  return { bout: Number(bout), foe: foe as HeroId, body: body as Bout['body'], level: level as GauntletLevel };
};

/**
 * Makes a track of the run answer the pointer and the controller's ring, in place of a slow browser tooltip: on the
 * Play page the foe card shows the bout pointed at, its foe's face, name and role and the bots' level; in the summary
 * its line names it. Both go back as the pointer or ring leaves the track. `root` holds the panel or summary, drawn
 * again as it changes, so what was shown is read afresh each time.
 */
export const bindGauntlet = (root: HTMLElement): void => {
  /** The part changed and what it held, to put back. */
  let home: { box: HTMLElement; part: string; html: string } | null = null;
  const put = (box: HTMLElement, part: string, html: string): void => {
    const now = box.querySelector<HTMLElement>(part);
    if (!now || now.outerHTML === html) return;
    const made = document.createElement('div');
    made.innerHTML = html;
    now.replaceWith(made.firstElementChild!);
  };
  const back = (): void => {
    if (home?.box.isConnected) put(home.box, home.part, home.html);
    home = null;
  };
  const show = (target: EventTarget | null): void => {
    const tile = target instanceof Element ? target.closest<HTMLElement>('.gt-tile') : null;
    const b = tile ? tileBout(tile) : null;
    const box = tile?.closest<HTMLElement>('.gt-panel, .r-gauntlet');
    if (!b || !box) return back();
    const panel = box.classList.contains('gt-panel');
    const part = panel ? '.gt-foe' : '.rg-line';
    if (home && home.box !== box) back();
    if (!home) {
      const was = box.querySelector<HTMLElement>(part);
      if (!was) return;
      home = { box, part, html: was.outerHTML };
    }
    put(box, part, panel ? foeCard(b, boutHead(b.bout)) : `<p class="rg-line">${esc(boutWords(b))}</p>`);
  };
  root.addEventListener('pointerover', (e) => show(e.target));
  root.addEventListener('focusin', (e) => show(e.target));
  root.addEventListener('pointerleave', back);
  root.addEventListener('focusout', (e) => {
    if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('.gt-tile'))) back();
  });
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
