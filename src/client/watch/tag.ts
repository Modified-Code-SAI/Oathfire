// What is written while a fallen player watches a team mate: who it is, their health and their ultimate, how
// long until the player is back, and the keys that change whom they watch. And, once the player has gone back to
// their own view, the key that takes them out to a team mate again.

import { type Body, HERO_DATA, type HeroId } from '../../sim/data';
import { HERO_COLORS, facePicture } from '../hud/icons';
import './watch.css';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The team mate watched, as the tag shows them. */
export interface Watched {
  name: string;
  hero: HeroId;
  body: Body;
  /** Health and shield, each a share of most health. */
  hp: number;
  shield: number;
  /** Ultimate charge, 0 to 100. */
  ult: number;
  alive: boolean;
}

/** The keys as the player has them: `{ prev, next, own }` in key caps. */
export interface WatchKeys {
  prev: string;
  next: string;
  own: string;
}

export class WatchTag {
  private readonly el: HTMLElement;
  private readonly who: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly ward: HTMLElement;
  private readonly ultEl: HTMLElement;
  private readonly back: HTMLElement;
  private readonly keysEl: HTMLElement;
  private readonly offer: HTMLElement;
  private readonly hud: HTMLElement;
  private shownWho = '';
  private shownKeys = '';
  private shownBack = -1;
  private shownUlt = -1;
  private shownHp = -1;
  private shownWard = -1;
  private mode: 'off' | 'watching' | 'offer' = 'off';

  constructor(hud: HTMLElement) {
    this.hud = hud;
    hud.insertAdjacentHTML('beforeend', `
      <div class="watch-tag" aria-live="polite">
        <div class="wt-top"><span class="wt-kind">Watching</span><span class="wt-back"></span></div>
        <div class="wt-who"></div>
        <div class="wt-row"><div class="wt-bar"><i class="wt-fill"></i><i class="wt-ward"></i></div><span class="wt-ult"></span></div>
        <div class="wt-keys"></div>
      </div>
      <div class="watch-offer"></div>`);
    this.el = hud.querySelector<HTMLElement>(':scope > .watch-tag')!;
    this.who = this.el.querySelector<HTMLElement>('.wt-who')!;
    this.fill = this.el.querySelector<HTMLElement>('.wt-fill')!;
    this.ward = this.el.querySelector<HTMLElement>('.wt-ward')!;
    this.ultEl = this.el.querySelector<HTMLElement>('.wt-ult')!;
    this.back = this.el.querySelector<HTMLElement>('.wt-back')!;
    this.keysEl = this.el.querySelector<HTMLElement>('.wt-keys')!;
    this.offer = hud.querySelector<HTMLElement>(':scope > .watch-offer')!;
  }

  /**
   * Shows the team mate watched, with `backIn` seconds until the player is back; or, with `who` null, the key that
   * goes out to a team mate (when `offered`), or nothing. Cheap to call every frame: only what changed is written.
   */
  show(who: Watched | null, backIn: number, keys: WatchKeys, offered: boolean): void {
    const mode = who ? 'watching' : offered ? 'offer' : 'off';
    if (mode !== this.mode) {
      this.mode = mode;
      this.el.classList.toggle('show', mode === 'watching');
      this.offer.classList.toggle('show', mode === 'offer');
      this.hud.classList.toggle('watching', mode === 'watching');
    }
    const keyLine = `${keys.prev}|${keys.next}|${keys.own}|${mode}`;
    if (keyLine !== this.shownKeys) {
      this.shownKeys = keyLine;
      this.keysEl.innerHTML = `<span><kbd>${esc(keys.next)}</kbd>Next</span><span><kbd>${esc(keys.prev)}</kbd>Previous</span><span><kbd>${esc(keys.own)}</kbd>Your view</span>`;
      this.offer.innerHTML = `<kbd>${esc(keys.own)}</kbd> Watch a team mate`;
    }
    if (!who) return;
    const id = `${who.name}|${who.hero}|${who.body}|${who.alive}`;
    if (id !== this.shownWho) {
      this.shownWho = id;
      const [deep, light] = HERO_COLORS[who.hero];
      this.el.style.setProperty('--hero-deep', deep);
      this.el.style.setProperty('--hero-light', light);
      this.el.classList.toggle('down', !who.alive);
      this.who.innerHTML =
        `<img class="wt-face" alt="" draggable="false" src="${facePicture(who.hero, who.body)}">` +
        `<b class="wt-name">${esc(who.name)}</b><span class="wt-hero">${esc(HERO_DATA[who.hero].archetype)}</span>` +
        (who.alive ? '' : '<span class="wt-fell">Fallen</span>');
      // A new face: the bar goes straight to their health rather than sliding from the last one's.
      this.el.classList.add('fresh');
      this.shownHp = this.shownWard = -1;
    } else this.el.classList.remove('fresh');
    const hp = who.alive ? Math.round(Math.max(0, Math.min(1, who.hp)) * 200) / 200 : 0;
    if (hp !== this.shownHp) {
      this.shownHp = hp;
      this.fill.style.transform = `scaleX(${hp})`;
      this.el.classList.toggle('low', hp < 0.35);
    }
    const ward = who.alive ? Math.round(Math.max(0, Math.min(1, who.shield)) * 200) / 200 : 0;
    if (ward !== this.shownWard) {
      this.shownWard = ward;
      this.ward.style.transform = `scaleX(${ward})`;
    }
    const ult = Math.floor(Math.max(0, Math.min(100, who.ult)));
    if (ult !== this.shownUlt) {
      this.shownUlt = ult;
      this.ultEl.textContent = ult >= 100 ? 'Ultimate ready' : `Ultimate ${ult}%`;
      this.ultEl.classList.toggle('ready', ult >= 100);
    }
    // Less than nothing is out until the round is over (Elimination).
    const whole = backIn < 0 ? -2 : Math.ceil(backIn);
    if (whole !== this.shownBack) {
      this.shownBack = whole;
      this.back.textContent = whole < 0 ? 'Out this round' : whole > 0 ? `Back in ${whole}` : 'Returning';
    }
  }
}
