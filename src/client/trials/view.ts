// The Trials page in the menu, and the card that says how a trial went. The page lists every hero's trial with
// the medal earned and the best time, and shows the one picked in full: its four tasks, the times for the medals
// and a button to take it. The best times are kept in the builds (src/client/builds/store.ts).

import { type Body, HERO_DATA, HERO_IDS, type HeroId, ROLE_NAMES, heroName } from '../../sim/data';
import type { Builds } from '../builds/store';
import { HERO_COLORS, facePicture } from '../hud/icons';
import type { Keys } from '../keys';
import { keyOf, medalHtml } from './marks';
import { TRIALS } from './heroTrials';
import './trials.css';
import { MEDAL_NAMES, type Medal, type Trial, medalFor, showTime } from './trials';

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A gap between two times: "4.2 s". */
const gap = (seconds: number): string => `${Math.max(0, Math.round(seconds * 10) / 10).toFixed(1)} s`;

/** A hero's first name: "Sorcha". */
const firstName = (hero: HeroId, body: Body): string => heroName(hero, body).split(' ')[0]!;

/** The medal a best time has earned, or null before the trial is finished. */
export const medalOf = (trial: Trial, best: number | undefined): Medal | null => (best === undefined ? null : medalFor(trial, best));

/** The Trials page, with the trial of `picked`, the hero chosen, shown in full. */
export const trialsPage = (builds: Builds, body: Body, picked: HeroId, keys: Keys): string => {
  const cards = HERO_IDS.map((hero) => {
    const best = builds.trialBest(hero);
    const medal = medalOf(TRIALS[hero], best);
    return `<button type="button" class="tl-hero${hero === picked ? ' on' : ''}" data-trial-pick="${hero}" style="--hero:${HERO_COLORS[hero][0]}">
      <img alt="" draggable="false" src="${facePicture(hero, body)}"><b>${esc(firstName(hero, body))}</b><span>${best === undefined ? 'Not yet tried' : showTime(best)}</span>${medalHtml(medal)}</button>`;
  }).join('');
  const trial = TRIALS[picked];
  const best = builds.trialBest(picked);
  const medal = medalOf(trial, best);
  const steps = trial.steps
    .map((s) => `<li><span>${esc(s.label)}${s.ult ? '<em class="tl-ult">Ultimate</em>' : ''}</span>${keyOf(keys, s.slot)}</li>`)
    .join('');
  const time = (m: Medal | 'best', label: string, value: string): string =>
    `<div class="tl-time${m === 'best' ? ' best' : ''}">${medalHtml(m === 'best' ? medal : m)}<span>${label}</span><b>${value}</b></div>`;
  const name = firstName(picked, body);
  return `
    <h2 class="m-h">Hero trials</h2>
    <p class="tl-intro">Four tasks for each hero in the practice yard, made to show what their abilities are for. The clock runs from your first move until the last task is done. Finish for bronze, and be quick for silver and gold.</p>
    <div class="tl-heroes">${cards}</div>
    <div class="tl-chosen" style="--hero:${HERO_COLORS[picked][0]}">
      <div class="tl-head">
        <div><p class="tl-who">${esc(heroName(picked, body))} &middot; ${ROLE_NAMES[HERO_DATA[picked].role]}</p><h3>${esc(trial.name)}</h3><p class="tl-line">${esc(trial.line)}</p></div>
        ${medalHtml(medal)}
      </div>
      <ol class="tl-steps">${steps}</ol>
      <div class="tl-times">
        ${time('gold', 'Gold', showTime(trial.gold))}
        ${time('silver', 'Silver', showTime(trial.silver))}
        ${time('bronze', 'Bronze', 'Finish')}
        ${time('best', 'Your best', best === undefined ? '&ndash;' : showTime(best))}
      </div>
      <p class="tl-note">Played with ${esc(name)}’s standard abilities, whatever forms you carry into matches.</p>
      <button type="button" class="play tl-go" data-trial-go="${picked}">Take the trial</button>
    </div>`;
};

/** How a trial went, for its card. */
export interface TrialResult {
  hero: HeroId;
  body: Body;
  seconds: number;
  /** The time each task was done at. */
  splits: readonly number[];
  /** The best before this one, if there was one. */
  before: number | undefined;
  /** True if this was the best yet. */
  best: boolean;
}

/** The card that says how a trial went, in place of a match's summary. */
export const trialResultHtml = (r: TrialResult): string => {
  const trial = TRIALS[r.hero];
  const medal = medalFor(trial, r.seconds);
  const splits = trial.steps
    .map((s, i) => {
      const at = r.splits[i] ?? r.seconds;
      const took = at - (i > 0 ? (r.splits[i - 1] ?? 0) : 0);
      return `<div class="tr-split"><span>${esc(s.label)}</span><em>+${showTime(took)}</em><b>${showTime(at)}</b></div>`;
    })
    .join('');
  const bestLine = r.best
    ? `<span class="new">${r.before === undefined ? 'Your first finish' : `A new best, ${gap(r.before - r.seconds)} faster`}</span>`
    : `<span>Your best ${showTime(r.before ?? r.seconds)}</span>`;
  // What the next medal up asks for.
  const next = medal === 'gold'
    ? `The best a trial gives. Beat <b>${showTime(Math.min(r.seconds, r.before ?? r.seconds))}</b> for a new best.`
    : medal === 'silver'
      ? `Gold within <b>${showTime(trial.gold)}</b>: ${gap(r.seconds - trial.gold)} to find.`
      : `Silver within <b>${showTime(trial.silver)}</b>, gold within <b>${showTime(trial.gold)}</b>.`;
  return `
    <div class="r-card tr-result ${medal}" style="--hero:${HERO_COLORS[r.hero][0]}">
      <div class="r-banner"><p class="r-what">${esc(trial.name)} &middot; ${esc(firstName(r.hero, r.body))}</p>${medalHtml(medal)}<h2>${MEDAL_NAMES[medal]}</h2></div>
      <div class="tr-time-big"><b>${showTime(r.seconds)}</b>${bestLine}</div>
      <div class="tr-splits">${splits}</div>
      <p class="tr-next">${next}</p>
      <div class="r-buttons">
        <button type="button" class="play r-again" data-trial-do="again">Try again</button>
        <button type="button" class="r-menu" data-trial-do="stay">Keep practising</button>
        <button type="button" class="r-menu" data-trial-do="list">All trials</button>
      </div>
    </div>`;
};
