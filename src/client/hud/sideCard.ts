// A card on the left of the screen during play: the guided first match's list of things to try, a trial's tasks.
// What every such card does the same way lives here: it is on screen only during play and while it has something
// to show, it keeps to the middle of a very wide screen at the display's size, and it goes a while after it is
// finished.

import { type HudSize, type HudWidth, hudInset, hudScale } from './cues';

export abstract class SideCard {
  readonly el: HTMLDivElement;
  private shown = false;
  /** Seconds left before a finished card goes, or -1 while it is not finished. */
  protected leaving = -1;
  private fitFor = '';

  /** `name` is the card's class, and `html` what it holds. It starts hidden. */
  constructor(root: HTMLElement, name: string, html: string) {
    this.el = document.createElement('div');
    this.el.className = `${name} hidden`;
    this.el.innerHTML = html;
    root.appendChild(this.el);
  }

  /** True while the card has something to show. */
  abstract get on(): boolean;

  /** Takes the card away. */
  abstract stop(): void;

  /** Shows the card during play, or hides it while the menu is up. */
  setShown(on: boolean): void {
    this.shown = on;
    this.show();
  }

  /**
   * Keeps the card within the middle of a very wide screen, and draws it at the display's size, as the rest of the
   * display is kept (hud.ts fit). Cheap each frame.
   */
  fit(width: number, height: number, hudWidth: HudWidth, hudSize: HudSize): void {
    const key = `${width}x${height}:${hudWidth}:${hudSize}`;
    if (key === this.fitFor) return;
    this.fitFor = key;
    const { size } = hudScale(width, height, hudSize, hudWidth);
    this.el.style.zoom = `${size}`;
    this.el.style.setProperty('--inset', `${(hudInset(width, height, hudWidth) / size).toFixed(2)}px`);
  }

  /** Counts down a finished card. True on the frame it has gone, for whoever put it up to put it away. */
  update(dt: number): boolean {
    if (this.leaving < 0 || !this.shown) return false;
    this.leaving -= dt;
    if (this.leaving > 0) return false;
    this.stop();
    return true;
  }

  protected show(): void {
    this.el.classList.toggle('hidden', !(this.on && this.shown));
  }
}
