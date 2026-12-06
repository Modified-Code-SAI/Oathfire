// Last Stand as the menu shows it (sim/laststand.ts): what the Play page says about it, what a run did on its
// summary, and the best run on the Career page.

import { type Body, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, heroName } from '../../sim/data';
import { LAST_STAND, type LastStandSave, waveOf } from '../../sim/laststand';
import { facePicture } from '../hud/icons';
import { levelWords } from '../matched/view';
import './laststand.css';

/** What a run of Last Stand did, for its summary. */
export interface StandRun {
  /** Waves held in the run. */
  held: number;
  /** The most waves held before it. */
  before: number;
  /** The record after it. */
  after: LastStandSave;
  /** True if it held more waves than any run before. */
  best: boolean;
  /** True if the player left it before it was over. */
  left: boolean;
}

/** Who a best run was held as, as the record keeps it: "templar:female". */
export const standHeroText = (hero: HeroId, body: Body): string => `${hero}:${body}`;

/** Who a best run was held as, from the record, or null for nobody yet. */
export const standHero = (text: string): { hero: HeroId; body: Body } | null => {
  const [hero, body] = text.split(':');
  if (!HERO_IDS.includes(hero as HeroId)) return null;
  const id = hero as HeroId;
  return { hero: id, body: body === 'male' || body === 'female' ? body : HERO_DEFAULT_BODY[id] };
};

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** ", as Iskra" for whoever held the best run, or nothing. */
const asWho = (save: LastStandSave): string => {
  const who = standHero(save.hero);
  return who ? `, as ${esc(heroName(who.hero, who.body).split(' ')[0]!)}` : '';
};

/** A wave in words: "5 foes at Normal". */
export const waveWords = (n: number): string => {
  const wave = waveOf(n);
  return `${wave.foes} foes at ${levelWords(wave.level)}`;
};

/** What the Play page adds to Last Stand's line: the best run, or nothing before the first. */
export const standBest = (save: LastStandSave | null): string =>
  save && save.runs > 0 ? ` Your best: ${plural(save.best, 'wave')}${asWho(save)}.` : '';

/** What the big button plays, in a few words. */
export const standWhat = (save: LastStandSave | null): string =>
  save && save.runs > 0 ? `Last Stand · Best ${plural(save.best, 'wave')}` : 'Last Stand · Your first run';

/**
 * The waves of the run as a row of marks: each held one lit, the one that broke through red, and the rest up to the
 * best run outlined, with the best marked.
 */
const waves = (run: StandRun): string => {
  const shown = Math.min(30, Math.max(run.held + 1, run.after.best));
  const marks: string[] = [];
  for (let n = 1; n <= shown; n++) {
    const kind = n <= run.held ? 'held' : n === run.held + 1 && !run.left ? 'broke' : 'ahead';
    const best = n === run.after.best && run.after.best > 0 ? ' best' : '';
    marks.push(`<i class="${kind}${best}" title="Wave ${n}: ${waveWords(n)}">${n}</i>`);
  }
  return `<div class="ls-waves" role="img" aria-label="${plural(run.held, 'wave')} held">${marks.join('')}</div>`;
};

/** What a run of Last Stand did, on its summary. */
export const standNews = (run: StandRun): string => {
  const { held, after } = run;
  const newBest = run.best && held > 0;
  // The banner above already says how many waves were held: this says how the run stands against the best.
  const head = newBest
    ? (run.before > 0 ? `Your best run yet, up from ${plural(run.before, 'wave')}` : 'Your best run yet')
    : after.best > 0 ? `Your best: ${plural(after.best, 'wave')}${asWho(after)}` : 'Overrun in the first wave';
  const lines: string[] = [];
  lines.push(run.left ? `You left the run in wave ${held + 1}.` : `Wave ${held + 1} broke through: ${waveWords(held + 1)}.`);
  if (held >= LAST_STAND.win) lines.push(`${LAST_STAND.win} waves or more counts as a win.`);
  else lines.push(`Hold ${LAST_STAND.win} waves for a win.`);
  return `<div class="r-stand${newBest ? ' best' : ''}">
    <p class="ls-head"><b>${head}</b></p>
    ${waves(run)}
    <p class="ls-line">${lines.join(' ')}</p>
  </div>`;
};

/** The Career page's Last Stand card, or nothing before the first run: the best run with its hero's face, and how many runs. */
export const standCareer = (save: LastStandSave | null): string => {
  if (!save || save.runs === 0) return '';
  const who = standHero(save.hero);
  return `<div class="c-stand"><h3>Last Stand</h3>
    <div class="cs-best">${who ? `<img alt="" draggable="false" src="${facePicture(who.hero, who.body)}">` : ''}<div><b>${save.best}</b><span>${save.best === 1 ? 'wave' : 'waves'} held in your best run${asWho(save)}</span></div><p>${plural(save.runs, 'run')}</p></div>
  </div>`;
};
