// What is written over a replay: bands across the top and bottom of the picture, who it is about, and how to skip it.

import { type Body, HERO_DATA, type HeroId } from '../../sim/data';
import type { CardInfo } from '../../sim/card';
import { cardHtml } from '../card/card';
import { formName, paintingFor } from '../hud/cues';
import { HERO_COLORS, facePicture, pictureOf, tallPicture } from '../hud/icons';
import './replay.css';
import { esc } from '../text';
import { HIGHLIGHT_SPLASH } from './theatre';


/** Someone shown in a replay's title. */
export interface Billed {
  name: string;
  hero: HeroId;
  body: Body;
  /** Friend or foe to the player, or the player themselves. */
  side: 'friend' | 'foe' | 'own';
  /** Online, the card of a person (card/card.ts), shown in place of their face and name. */
  card?: CardInfo | null;
}

export interface Billing {
  kind: 'defeat' | 'highlight';
  who: Billed;
  /** For a defeat: the ability of the last blow. For a highlight: a few words on what was done. */
  ability?: string | null;
  words?: string;
  /** The key that skips it, as the player has it. */
  skip: string;
  /** What the key is said to do: Skip, unless skipping goes on to something. */
  skipWord?: string;
}

export class ReplayOverlay {
  private readonly el: HTMLElement;
  private readonly head: HTMLElement;
  private readonly splashEl: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly skipEl: HTMLElement;
  private shown = false;
  private isHighlight = false;

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML('beforeend', `
      <div class="replay-veil" aria-live="polite">
        <div class="rv-vignette" aria-hidden="true"></div>
        <div class="rv-splash" aria-hidden="true"></div>
        <div class="rv-band top"></div>
        <div class="rv-band bottom"></div>
        <div class="rv-head"></div>
        <div class="rv-foot"><div class="rv-track"><i></i></div><span class="rv-skip"></span></div>
      </div>`);
    this.el = root.querySelector<HTMLElement>(':scope > .replay-veil')!;
    this.head = this.el.querySelector<HTMLElement>('.rv-head')!;
    this.splashEl = this.el.querySelector<HTMLElement>('.rv-splash')!;
    this.fill = this.el.querySelector<HTMLElement>('.rv-track i')!;
    this.skipEl = this.el.querySelector<HTMLElement>('.rv-skip')!;
  }

  show(b: Billing): void {
    const who = b.who;
    const [deep, light] = HERO_COLORS[who.hero];
    const archetype = HERO_DATA[who.hero].archetype;
    const face = `<img class="rv-face ${who.side}" alt="" draggable="false" src="${facePicture(who.hero, who.body)}">`;
    const named = `<b class="rv-name ${who.side}">${esc(who.name)}</b><span class="rv-hero">${esc(archetype)}</span>`;
    let line = '';
    if (b.kind === 'defeat') {
      const painting = b.ability ? paintingFor(b.ability) : null;
      line = painting
        ? `<div class="rv-line"><em>with</em><img class="rv-art" alt="" draggable="false" src="${pictureOf(painting)}"><span>${esc(formName(painting))}</span></div>`
        : '';
    } else if (b.words) line = `<div class="rv-line"><span>${esc(b.words)}</span></div>`;
    const title = b.kind === 'defeat' ? (who.side === 'own' ? 'Your fall' : 'Defeated by') : 'Moment of the match';
    const shown = who.card ? cardHtml(who.card, { name: who.name, cls: 'slim' }) : `${face}${named}`;
    this.head.innerHTML = `<span class="rv-kind">${title}</span><div class="rv-who">${shown}</div>${line}`;

    this.isHighlight = b.kind === 'highlight';
    if (this.isHighlight) {
      this.splashEl.innerHTML = `
        <div class="rv-splash-flare"></div>
        <img class="rv-splash-art" alt="" draggable="false" src="${tallPicture(who.hero, who.body)}">
        <div class="rv-splash-copy">
          <span class="rv-splash-kicker">Moment of the Match</span>
          <i class="rv-splash-rule"></i>
          <b class="rv-splash-name ${who.side}">${esc(who.name)}</b>
          <span class="rv-splash-role">${esc(archetype)}</span>
          ${b.words ? `<p class="rv-splash-words">${esc(b.words)}</p>` : ''}
        </div>`;
    } else {
      this.splashEl.innerHTML = '';
    }

    this.el.style.setProperty('--hero-deep', deep);
    this.el.style.setProperty('--hero-light', light);
    this.el.style.setProperty('--slow', '0');
    this.el.classList.toggle('highlight', this.isHighlight);
    this.skipEl.innerHTML = `<kbd>${esc(b.skip)}</kbd> ${esc(b.skipWord ?? 'Skip')}`;
    this.fill.style.transform = 'scaleX(0)';
    this.el.classList.remove('intro', 'splash');
    // Restarts the bands' and the title's way in.
    void this.el.offsetWidth;
    this.el.classList.add('show', this.isHighlight ? 'splash' : 'intro');
    this.shown = true;
  }

  /** How far through the replay is (0..1), seconds shown, and current slow-mo intensity (0..1). Cheap to call every frame. */
  progress(share: number, shownFor: number, slowAmount = 0): void {
    if (!this.shown) return;
    this.fill.style.transform = `scaleX(${share.toFixed(3)})`;
    this.el.style.setProperty('--slow', Math.max(0, Math.min(1, slowAmount)).toFixed(3));
    if (this.isHighlight) {
      if (shownFor >= HIGHLIGHT_SPLASH) this.el.classList.remove('splash');
    } else if (shownFor > 1.8) {
      // Defeat title comes in large, then makes way for the picture.
      this.el.classList.remove('intro');
    }
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.isHighlight = false;
    this.el.classList.remove('show', 'intro', 'splash');
    this.el.style.setProperty('--slow', '0');
  }
}
