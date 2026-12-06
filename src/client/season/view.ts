// How the season looks: its track at the top of the Season page, and the line in a match's summary that says what
// the match did toward it.

import './season.css';
import {
  SEASON,
  type SeasonChange,
  type SeasonReward,
  type SeasonSave,
  CREST_TIERS,
  crestOf,
  seasonAt,
  seasonEnds,
  seasonName,
  seasonNow,
  stepAt,
  themeOf,
  trackOf,
} from '../../sim/season';
import { THEME_MARKS, crestHtml } from './crest';

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n: number): string => Math.round(n).toLocaleString('en-US');

/** A title's mark on the track: a small banner. */
const BANNER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v15l-6-3.4L6 18z" fill="var(--theme)" opacity="0.9"/><path d="M8.5 7h7M8.5 10h5" stroke="#1a120c" stroke-width="1.4" stroke-linecap="round"/></svg>';

/** A reward as the player reads it: "the title Emberheart", "the Ashfall backdrop". */
export const rewardWords = (r: SeasonReward): string => {
  switch (r.kind) {
    case 'title':
      return `the title \u201c${r.name}\u201d`;
    case 'backdrop':
      return `the ${r.name} backdrop`;
    case 'crest':
      return `the ${r.name}`;
    case 'mastery':
      return `${r.points} mastery`;
  }
};

/** Mastery's mark on the track: a four-pointed star. */
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c.9 5 3.6 7.7 8.6 8.6v1.8c-5 .9-7.7 3.6-8.6 8.6h-1.8c-.9-5-3.6-7.7-8.6-8.6v-1.8c5-.9 7.7-3.6 8.6-8.6z" transform="translate(.9 0)" fill="#ffd98a"/></svg>';

/** A reward's mark: a banner for a title, the backdrop itself, the crest, a star for mastery. */
const rewardIcon = (r: SeasonReward): string => {
  switch (r.kind) {
    case 'title':
      return `<span class="sn-icon">${BANNER}</span>`;
    case 'backdrop':
      return `<span class="sn-swatch bd-${r.id}"><i class="pc-back"></i></span>`;
    case 'crest':
      return `<span class="sn-icon">${crestHtml(r.crest, 2)}</span>`;
    case 'mastery':
      return `<span class="sn-icon">${STAR}</span>`;
  }
};

/** Whether the words on how points are earned are open: kept while the game is open, closed at first. */
let howOpen = false;

/**
 * Makes the Season page answer the pointer: over a step of the track, the line under it names that step's reward in
 * full (long names are cut short on the tiles), and the button beside that line opens how points are earned.
 */
export const bindSeason = (page: HTMLElement): void => {
  const show = (at: EventTarget | null): void => {
    const line = page.querySelector<HTMLElement>('.sn-next');
    if (!line) return;
    line.dataset.home ??= line.innerHTML;
    const tile = at instanceof Element ? at.closest<HTMLElement>('.sn-tile') : null;
    const html = tile ? `<b>Step ${esc(tile.dataset.step ?? '')}</b>: ${esc(tile.dataset.words ?? '')}` : line.dataset.home;
    if (line.innerHTML !== html) line.innerHTML = html;
  };
  page.addEventListener('pointerover', (e) => show(e.target));
  page.addEventListener('pointerleave', () => show(null));
  page.addEventListener('click', (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('.sn-howto');
    if (!button) return;
    howOpen = !howOpen;
    page.querySelector<HTMLElement>('.sn-how')?.toggleAttribute('hidden', !howOpen);
    button.setAttribute('aria-expanded', String(howOpen));
    button.textContent = howOpen ? 'Hide how' : 'How to earn points';
  });
};

/** A reward's tile on the track: its step, its mark, what it is and its name. */
const tile = (r: SeasonReward, step: number, reached: number, owned: readonly string[]): string => {
  const got = step <= reached;
  const next = step === reached + 1;
  // A title or backdrop earned in an earlier season of the same theme gives mastery instead, and says so.
  const had = !got && (r.kind === 'title' || r.kind === 'backdrop') && owned.includes(r.id);
  const icon = rewardIcon(r);
  let kind: string, name: string;
  switch (r.kind) {
    case 'title':
      kind = 'Title';
      name = r.name;
      break;
    case 'backdrop':
      kind = 'Backdrop';
      name = r.name;
      break;
    case 'crest':
      kind = 'Crest';
      name = CREST_TIERS[crestOf(r.crest).tier]?.name ?? '';
      break;
    case 'mastery':
      kind = 'Mastery';
      name = `+${r.points}`;
      break;
  }
  const words = `${rewardWords(r)}${got ? ', yours' : had ? ` (already yours: ${SEASON.again} mastery instead)` : ''}`;
  const big = r.kind !== 'mastery';
  return `<div class="sn-tile${got ? ' got' : ''}${next ? ' next' : ''}${big ? ' big' : ''}" data-step="${step}" data-words="${esc(words)}"><b>${step}</b>${icon}<span class="sn-what"><small>${had ? 'Yours already' : kind}</small><span class="sn-name">${esc(name)}</span></span></div>`;
};

/** Days, or hours on the last day, until a time. */
const timeTo = (ms: number): { n: string; unit: string } => {
  const hours = Math.max(0, ms) / 3_600_000;
  if (hours < 24) return { n: String(Math.max(1, Math.ceil(hours))), unit: Math.ceil(hours) === 1 ? 'hour left' : 'hours left' };
  const days = Math.ceil(hours / 24);
  return { n: String(days), unit: days === 1 ? 'day left' : 'days left' };
};

/** The bar to the next step: how far into it, out of how much. Full at the end of the track. */
const stepBar = (points: number): { step: number; into: number; need: number } => {
  const step = stepAt(points);
  if (step >= SEASON.steps) return { step, into: SEASON.stepPoints, need: SEASON.stepPoints };
  return { step, into: points - step * SEASON.stepPoints, need: SEASON.stepPoints };
};

/** The season's part of the Season page: its name, time left, the step reached, and the whole track. */
export const seasonSection = (save: SeasonSave | null, now: Date): string => {
  const season = seasonAt(now);
  const theme = themeOf(season);
  const s = seasonNow(save ?? { season, points: 0, owned: [], crests: {} }, season);
  const { step, into, need } = stepBar(s.points);
  const left = timeTo(seasonEnds(season).getTime() - now.getTime());
  const track = trackOf(season);
  const coming = track[step];
  const next = coming
    ? `<p class="sn-next">Next: <b>Step ${step + 1}</b>, ${esc(rewardWords(coming))}, in ${num(need - into)} points.</p>`
    : `<p class="sn-next"><b>The whole track is yours.</b> A new season starts when this one ends.</p>`;
  return `
    <h2 class="m-h">Season</h2>
    <section class="sn-page" style="--theme:${theme.colour}">
      <div class="sn-head">
        <span class="sn-mark"><svg viewBox="0 0 24 24" aria-hidden="true">${THEME_MARKS[theme.id]}</svg></span>
        <h3><small>Season ${season}</small>${esc(seasonName(season))}</h3>
        <span class="sn-left"><b>${left.n}</b>${left.unit}</span>
      </div>
      <div class="sn-progress">
        <span class="sn-step">Step ${step} <small>of ${SEASON.steps}</small></span>
        <span class="sn-bar"><i style="transform:scaleX(${(into / need).toFixed(3)})"></i></span>
        <span>${step >= SEASON.steps ? 'Complete' : `${num(into)} / ${num(need)}`}</span>
      </div>
      <div class="sn-track">${track.map((r, i) => tile(r, i + 1, step, s.owned)).join('')}</div>
      <div class="sn-nextrow">${next}<button type="button" class="sn-howto" aria-expanded="${howOpen}">${howOpen ? 'Hide how' : 'How to earn points'}</button></div>
      <p class="sn-how"${howOpen ? '' : ' hidden'}>Every match you play to its end gives season points: ${SEASON.perMinute} a minute played and ${SEASON.win} for a win (${SEASON.boutWin} for a bout of the Gauntlet). Each daily challenge gives ${SEASON.daily} and the weekly ${num(SEASON.weekly)}. Every ${num(SEASON.stepPoints)} points is a step. Titles, backdrops and the crest go on your player card in Career.</p>
    </section>`;
};

/** The summary's line: the points a match gave, the bar it moved, and the rewards it reached. */
export const seasonNews = (change: SeasonChange): string => {
  if (change.gained <= 0) return '';
  const season = change.after.season;
  const theme = themeOf(season);
  const from = stepBar(change.before.points), to = stepBar(change.after.points);
  // Past a new step, the bar starts again from empty.
  const was = to.step > from.step ? 0 : from.into / from.need;
  const news = change.given.map((g) => `<span>${g.again ? `<span class="sn-icon">${STAR}</span>` : rewardIcon(g.reward)}<span>Step ${g.step}: <em>${esc(g.again ? `${SEASON.again} mastery (${g.reward.name} was already yours)` : rewardWords(g.reward))}</em></span></span>`);
  return `
    <div class="r-season" style="--theme:${theme.colour}">
      <div class="sn-progress">
        <span class="sn-step">${esc(seasonName(season))} &middot; Step ${to.step}</span>
        <span class="sn-bar"><u style="transform:scaleX(${was.toFixed(3)})"></u><i style="transform:scaleX(${(to.into / to.need).toFixed(3)})"></i></span>
        <span class="sn-gained">+${num(change.gained)} points</span>
      </div>
      ${news.length ? `<div class="sn-new">${news.join('')}</div>` : ''}
    </div>`;
};

/** The dock's word on the season: "Step 7". */
export const seasonDock = (save: SeasonSave | null, now: Date): string => {
  const season = seasonAt(now);
  const s = seasonNow(save ?? { season, points: 0, owned: [], crests: {} }, season);
  return `Step ${stepAt(s.points)}`;
};
