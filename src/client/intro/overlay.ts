// What is written over the opening of a match (intro.ts): bands across the top and bottom of the picture, as a
// replay has; the mode, the map and what the match is for while the camera sweeps over it; and then both teams
// side by side along the bottom, each hero's portrait with their name, the player's own in the middle of theirs
// with their title, and the player's own card high on the left. The key to skip it sits in the bottom band throughout.

import { type Body, HERO_DATA, type HeroId, ROLE_NAMES } from '../../sim/data';
import { type HudWidth, hudInset } from '../hud/cues';
import { cardHtml } from '../card/card';
import type { CardView } from '../card/choice';
import { HERO_COLORS, tallPicture } from '../hud/icons';
import './intro.css';

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A hero in the match, as the opening shows them. */
export interface IntroHero {
  hero: HeroId;
  body: Body;
  /** The hero's own name. */
  name: string;
  /** The title the player wears, for the player's own hero. */
  title?: string;
  /** True for the player's own hero. */
  you: boolean;
}

/** What the opening says about the match. */
export interface IntroInfo {
  /** The mode: "Ember Run". */
  kind: string;
  /** The map: "Harrowmill". */
  map: string;
  /** What the match is for, in a line. */
  line: string;
  /** The player's team, the player among them, and the other team. */
  ours: readonly IntroHero[];
  theirs: readonly IntroHero[];
  /** The player's card (card/card.ts), shown beside the line-up. */
  card?: CardView | null;
}

/**
 * The player's team in the order their portraits stand: the player in the middle and the rest either side, so
 * that the player's own portrait is the one in front.
 */
export const middleFirst = <T extends { you: boolean }>(team: readonly T[]): T[] => {
  const me = team.find((h) => h.you);
  const rest = team.filter((h) => h !== me);
  if (!me) return [...team];
  const half = Math.floor(rest.length / 2);
  return [...rest.slice(0, half), me, ...rest.slice(half)];
};

const card = (h: IntroHero, side: 'friend' | 'foe', i: number, count: number): string => {
  // Each portrait leans in toward the middle of its side's group, and the middle one stands in front.
  const middle = (count - 1) / 2;
  const depth = Math.round(10 - Math.abs(i - middle) * 2) + (h.you ? 5 : 0);
  const sub = h.you ? (h.title ? `You &middot; ${esc(h.title)}` : 'You') : ROLE_NAMES[HERO_DATA[h.hero].role];
  return `<div class="iv-card ${side}${h.you ? ' you' : ''}${i > middle ? ' after' : ''}" style="--hero:${HERO_COLORS[h.hero][0]};--hero-light:${HERO_COLORS[h.hero][1]};--i:${i};z-index:${depth}">
    <img alt="" draggable="false" src="${tallPicture(h.hero, h.body)}">
    <div class="iv-plate"><b>${esc(h.name.split(' ')[0]!)}</b><span>${sub}</span></div>
  </div>`;
};

export class IntroOverlay {
  readonly el: HTMLDivElement;
  private readonly title: HTMLElement;
  private readonly versus: HTMLElement;
  private readonly mine: HTMLElement;
  private fitFor = '';

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'intro-veil';
    this.el.innerHTML = `
      <i class="iv-band top"></i><i class="iv-band bottom"></i>
      <div class="iv-title"></div>
      <div class="iv-versus"></div>
      <div class="iv-mine"></div>
      <p class="iv-skip"><kbd>Any key</kbd>Skip</p>`;
    root.appendChild(this.el);
    this.title = this.el.querySelector('.iv-title')!;
    this.versus = this.el.querySelector('.iv-versus')!;
    this.mine = this.el.querySelector('.iv-mine')!;
  }

  /** Fills the overlay for a match, hidden until `show`. */
  fill(info: IntroInfo): void {
    this.title.innerHTML = `<p class="iv-kind">${esc(info.kind)}</p><h2 class="iv-map">${esc(info.map)}</h2><p class="iv-line">${esc(info.line)}</p>`;
    const ours = middleFirst(info.ours);
    const side = (list: readonly IntroHero[], who: 'friend' | 'foe', label: string): string =>
      `<div class="iv-side ${who === 'friend' ? 'ours' : 'theirs'}"><p class="iv-team">${label}</p><div class="iv-cards">${list.map((h, i) => card(h, who, i, list.length)).join('')}</div></div>`;
    this.versus.innerHTML = `${side(ours, 'friend', 'Your team')}<b class="iv-vs">vs</b>${side(info.theirs, 'foe', 'Enemy team')}`;
    this.mine.innerHTML = info.card ? cardHtml(info.card, { name: info.card.name, over: 'You' }) : '';
    this.el.className = 'intro-veil';
  }

  /** Puts up one stage of the opening: the bands, the title, both teams, or all of it on its way out. */
  stage(name: 'show' | 'titled' | 'versus' | 'leaving', on: boolean): void {
    this.el.classList.toggle(name, on);
  }

  /** Takes it all down at once. */
  hide(): void {
    this.el.className = 'intro-veil';
  }

  /** Keeps the writing within the middle of a very wide screen, as the rest of the display is kept. */
  fit(width: number, height: number, hudWidth: HudWidth): void {
    const key = `${width}x${height}:${hudWidth}`;
    if (key === this.fitFor) return;
    this.fitFor = key;
    this.el.style.setProperty('--inset', `${hudInset(width, height, hudWidth)}px`);
  }
}
