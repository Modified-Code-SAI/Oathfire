// With the eye over the hero's shoulder, the crosshair can rest on something the hero's own eyes cannot see: the eye
// looks round a corner, or over a wall, that stands in front of the hero. A shot then strikes that corner or wall.
// This marks the place where it will, with a small barred ring, so that the player is not left wondering why nothing
// arrived where they pointed (shoulderView.ts shotStop finds it).

import './stopMark.css';

/** The ring is not shown this near the crosshair, in pixels: there it only says what the crosshair says. */
const TOO_NEAR = 16;
/** The shot must have stopped short this long before the mark shows, in seconds, and the mark comes and goes this fast (per second). */
const WAIT = 0.08;
const QUICK = 12;

/** How much of the mark shows after `dt` more seconds: toward 1 once the shot has stopped short for a moment, else toward 0. */
export const markShown = (shown: number, stoppedFor: number, dt: number): number => {
  const want = stoppedFor >= WAIT ? 1 : 0;
  const next = shown + (want - shown) * Math.min(1, dt * QUICK);
  return Math.abs(want - next) < 0.02 ? want : next;
};

export class StopMark {
  private readonly el: HTMLDivElement;
  private shown = 0;
  private stoppedFor = 0;
  private drawn = '';

  constructor(hud: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'shot-stop';
    // A ring with a bar across it.
    const marks = 'M13 5.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15M7.9 18.1L18.1 7.9';
    this.el.innerHTML = `<svg viewBox="0 0 26 26"><path class="back" d="${marks}"/><path class="mark" d="${marks}"/></svg>`;
    hud.appendChild(this.el);
  }

  /**
   * Each frame: where on the screen the shot stops short, in pixels of a screen `width` by `height`, or null when
   * nothing is in its way (or the place is out of the picture).
   */
  place(dt: number, at: { x: number; y: number } | null, width: number, height: number): void {
    const far = at ? Math.hypot(at.x - width / 2, at.y - height / 2) : 0;
    const on = at !== null && far > TOO_NEAR && at.x > 0 && at.x < width && at.y > 0 && at.y < height;
    this.stoppedFor = on ? this.stoppedFor + dt : 0;
    this.shown = markShown(this.shown, this.stoppedFor, dt);
    const style = this.el.style;
    if (on && at) style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    const opacity = this.shown.toFixed(2);
    if (opacity !== this.drawn) {
      this.drawn = opacity;
      style.opacity = opacity;
    }
  }
}
