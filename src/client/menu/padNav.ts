// Finding the way round the menus with a controller. A ring of firelight marks what the bottom button would
// press; the D-pad or the left stick moves it to the nearest thing that way, as the eye would; the right
// button goes back, the bumpers change page, and the menu button presses the menu's main button. A slider
// moves and a list of choices steps along under left and right.
//
// It finds what can be pressed by looking at the page as drawn, so a new button anywhere in the menu needs nothing
// here. The ring shows only while the controller is in use, and goes as soon as the mouse or keyboard is.

import { type Pad, Repeat } from '../pad';

export type Way = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What can be pressed in the menus. A form's picture on the Heroes page is pressed too, though it is not a button. */
const PRESSABLE = 'button:not(:disabled), a[href], select:not(:disabled), input:not([type="hidden"]):not(:disabled), .b-form';

/** How far a stick must lean to move the ring. */
const STICK = 0.55;

/**
 * The best of `boxes` to go to from `from`, going `way`: the nearest straight that way, as along a row or down a
 * column, however far; or if nothing lies straight that way, the nearest that lies that way at all, with anything
 * off to the side counting three times its distance. -1 if nothing lies that way.
 */
export const nextBox = (from: Box, boxes: readonly Box[], way: Way): number => {
  const across = way === 'left' || way === 'right';
  const sign = way === 'right' || way === 'down' ? 1 : -1;
  const mid = (b: Box): [number, number] => [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
  const [fx, fy] = mid(from);
  let best = -1, bestScore = Infinity, straight = false;
  boxes.forEach((b, i) => {
    const [bx, by] = mid(b);
    const ahead = (across ? bx - fx : by - fy) * sign;
    if (ahead <= 2) return;
    // The gap between the two on the other axis: none if they overlap, as buttons in a row do.
    const gap = across ? Math.max(0, b.top - from.bottom, from.top - b.bottom) : Math.max(0, b.left - from.right, from.left - b.right);
    if (straight && gap > 0) return;
    const score = ahead + gap * 3 + Math.abs(across ? by - fy : bx - fx) * 0.05;
    if ((gap === 0 && !straight) || score < bestScore) {
      straight ||= gap === 0;
      bestScore = score;
      best = i;
    }
  });
  return best;
};

export interface PadNavHost {
  /** The right face button: back out of where the menu is, as Esc does. */
  back(): void;
  /** A bumper: the page before (-1) or after (1). */
  turn(step: -1 | 1): void;
  /** The menu button: the menu's main button. */
  main(): void;
  /** Where the ring starts in what the menu shows now, if anywhere in particular. */
  start(): HTMLElement | null;
  /** The ring moved, or a choice stepped along, for the menu's small sound. */
  moved(): void;
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

export class PadNav {
  private at: HTMLElement | null = null;
  /** Where the ring was last, to find the nearest thing again when what it was on is drawn anew. */
  private atBox: Box | null = null;
  private readonly repeat = new Repeat();

  constructor(
    private readonly root: HTMLElement,
    private readonly host: PadNavHost,
  ) {}

  /** What can be pressed in the menu as it is drawn now. */
  pressables(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>(PRESSABLE)].filter((el) => {
      if (el.getClientRects().length === 0) return false;
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility === 'visible';
    });
  }

  /** The thing the ring is on, if it is showing. */
  get current(): HTMLElement | null {
    return this.at?.classList.contains('pad-at') ? this.at : null;
  }

  /** Once a frame while the menu is up. */
  frame(dt: number, pad: Pad): void {
    if (!pad.inUse) {
      this.hide();
      return;
    }
    const all = this.pressables();
    if (!this.at || !this.at.isConnected || !all.includes(this.at)) this.place(this.settle(all));
    else this.at.classList.add('pad-at');

    for (const button of pad.pressed) {
      if (button === 'b') return this.host.back();
      if (button === 'lb' || button === 'rb') return this.host.turn(button === 'lb' ? -1 : 1);
      if (button === 'menu') return this.host.main();
      if (button === 'a' && this.at) return this.press(this.at);
    }

    const way = this.repeat.step(this.wayHeld(pad), dt);
    if (!way || !this.at) return;
    if ((way === 'left' || way === 'right') && this.slide(this.at, way === 'right' ? 1 : -1)) return;
    const here = boxOf(this.at);
    const others = all.filter((el) => el !== this.at);
    const next = nextBox(here, others.map(boxOf), way);
    if (next < 0) return;
    this.place(others[next]!);
    this.host.moved();
  }

  /** Takes the ring away, as the mouse or keyboard is used. */
  hide(): void {
    this.at?.classList.remove('pad-at');
    this.repeat.step(null, 0);
  }

  /** Forgets where the ring was, so it starts where the menu says next time: the menu opened anew. */
  reset(): void {
    this.hide();
    this.at = null;
    this.atBox = null;
  }

  /** Where the ring goes when it has nowhere: near where it was, else where the menu says, else the first thing. */
  private settle(all: HTMLElement[]): HTMLElement | null {
    if (this.atBox && all.length) {
      const [x, y] = [(this.atBox.left + this.atBox.right) / 2, (this.atBox.top + this.atBox.bottom) / 2];
      let near: HTMLElement | null = null;
      let nearest = 60;
      for (const el of all) {
        const b = boxOf(el);
        const d = Math.hypot((b.left + b.right) / 2 - x, (b.top + b.bottom) / 2 - y);
        if (d < nearest) {
          nearest = d;
          near = el;
        }
      }
      if (near) return near;
    }
    const start = this.host.start();
    return start && all.includes(start) ? start : (all[0] ?? null);
  }

  private place(el: HTMLElement | null): void {
    this.at?.classList.remove('pad-at');
    this.at = el;
    if (!el) return;
    el.classList.add('pad-at');
    this.atBox = boxOf(el);
    // Focused, so what follows the keyboard's focus follows the ring too: a form's clip on the Heroes page.
    if (!el.matches('button, a, select, input') && !el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private wayHeld(pad: Pad): Way | null {
    for (const way of ['up', 'down', 'left', 'right'] as const) if (pad.held.has(way)) return way;
    const { x, y } = pad.move;
    if (Math.max(Math.abs(x), Math.abs(y)) < STICK) return null;
    return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'up' : 'down';
  }

  /** The bottom button on the thing under the ring. */
  private press(el: HTMLElement): void {
    if (el instanceof HTMLSelectElement) {
      this.slide(el, 1, true);
      return;
    }
    if (el instanceof HTMLInputElement && el.type === 'range') return;
    el.click();
  }

  /**
   * Left and right on a slider move it a twentieth of the way, and on a list of choices step to the next.
   * @returns false for anything else, which left and right move off.
   */
  private slide(el: HTMLElement, step: -1 | 1, round = false): boolean {
    if (el instanceof HTMLSelectElement) {
      const count = el.options.length;
      const to = round ? (el.selectedIndex + step + count) % count : el.selectedIndex + step;
      if (to < 0 || to >= count || to === el.selectedIndex) return true;
      el.selectedIndex = to;
    } else if (el instanceof HTMLInputElement && el.type === 'range') {
      const min = Number(el.min || 0), max = Number(el.max || 100);
      const by = Math.max(Number(el.step) || 1, Math.round((max - min) / 20));
      const value = Math.max(min, Math.min(max, Number(el.value) + step * by));
      if (value === Number(el.value)) return true;
      el.value = String(value);
    } else return false;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    this.host.moved();
    return true;
  }
}
