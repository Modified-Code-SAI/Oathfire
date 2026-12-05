// A game controller. Each frame `poll` reads the one in use: the left stick walks, the right stick looks, and
// its buttons do what keys.ts puts them to (PAD_KEYS). Whichever was used last, the controller or the keyboard
// and mouse, is the one the hints name: `onUse` tells of a change.
//
// Only one controller plays at a time: the last one touched. One unplugged in play is told by `onLost`, so the
// game can stop for it.

import { PAD_BUTTONS, type PadButton, type PadKind } from './keys';

/** The standard mapping's number for each button (https://w3c.github.io/gamepad/#remapping). */
const INDEX: Readonly<Record<PadButton, number>> = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15,
};

/** How far a stick must lean before it counts, and from where it counts as leaning all the way. */
export const DEAD = 0.16;
export const FULL = 0.94;
/** How far a trigger must be squeezed to press it, and let back to let it go: between, it stays as it was. */
const SQUEEZE = 0.35;
const LET_GO = 0.25;
/** Mouse travel in a frame, in pixels, that takes the hints back from the controller: less is a nudge of the desk. */
const MOUSE_MOVED = 6;

export interface Lean {
  /** Right is 1, left -1. */
  x: number;
  /** Ahead (the stick pushed away) or up is 1. */
  y: number;
}

/**
 * A stick's lean with the wobble of a stick at rest taken out: nothing inside `dead`, all the way from `full`,
 * evenly between, and the same in every direction, so a stick pushed straight ahead does not drift sideways.
 */
export const leanOf = (x: number, y: number, dead = DEAD, full = FULL): Lean => {
  const far = Math.hypot(x, y);
  // A reading that is not a number, or has no end, is a stick at rest too.
  if (!(far > dead) || far === Infinity) return { x: 0, y: 0 };
  const k = Math.min(1, (far - dead) / (full - dead)) / far;
  return { x: x * k, y: y * k };
};

/** Whose controller it is, from the name the browser gives it, for naming its buttons as they are printed on it. */
export const kindOf = (id: string): PadKind => {
  if (/xbox|045e|xinput/i.test(id)) return 'xbox';
  // A PlayStation 4 controller calls itself just "Wireless Controller".
  if (/054c|playstation|dualsense|dualshock|wireless controller/i.test(id)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/i.test(id)) return 'nintendo';
  return 'xbox';
};

/** The controllers the browser knows of. */
export type PadSource = () => ReadonlyArray<Gamepad | null>;

const browserPads: PadSource = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []);

/**
 * True for a controller the browser knows the layout of. Only those are read. On any other (a flight stick, a
 * wheel and pedals, a pad the browser has never heard of) the sticks and buttons are not where this code looks
 * for them, and an axis that rests hard over, as a throttle, a pedal or a trigger read as an axis does, would be
 * taken for the right stick held to one side: the view would turn for ever, with the mouse or without.
 */
const laidOut = (pad: Gamepad): boolean => pad.mapping === 'standard';

/** True if a controller has a button down or a stick well over: it is being used, not just plugged in. */
const touched = (pad: Gamepad): boolean =>
  pad.buttons.some((b, i) => (i === INDEX.lt || i === INDEX.rt ? b?.value > SQUEEZE : b?.pressed)) || pad.axes.some((a) => Math.abs(a) > 0.5);

export class Pad {
  /** The kind of the controller in use, or of the last one used; null until one is. */
  kind: PadKind | null = null;
  /** The buttons held down now. */
  readonly held = new Set<PadButton>();
  /** The buttons that went down, and came up, since the poll before. */
  readonly pressed = new Set<PadButton>();
  readonly released = new Set<PadButton>();
  /** The left stick, which walks. */
  move: Lean = { x: 0, y: 0 };
  /** The right stick, which looks. */
  look: Lean = { x: 0, y: 0 };
  /** True while the controller, not the keyboard and mouse, was the last thing used. */
  inUse = false;
  /** The controller became the thing in use, or the keyboard and mouse took over again. */
  onUse: (inUse: boolean) => void = () => {};
  /** The controller in use was unplugged, or its batteries gave out. */
  onLost: () => void = () => {};
  /** A button was pressed on a controller the browser does not know the layout of, which is not read. Told once. */
  onStrange: () => void = () => {};
  private strangeTold = false;
  /** The browser's number for the controller in use, or -1. */
  private index = -1;

  constructor(private readonly source: PadSource = browserPads, events: EventTarget | null = typeof window !== 'undefined' ? window : null) {
    if (!events) return;
    // The keyboard or the mouse used again takes the hints back.
    const back = (): void => this.use(false);
    events.addEventListener('keydown', back, { capture: true, passive: true });
    events.addEventListener('mousedown', back, { capture: true, passive: true });
    events.addEventListener('wheel', back, { capture: true, passive: true });
    events.addEventListener('mousemove', (event) => {
      const e = event as MouseEvent;
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > MOUSE_MOVED) back();
    }, { capture: true, passive: true });
    events.addEventListener('gamepaddisconnected', (event) => {
      if ((event as GamepadEvent).gamepad.index !== this.index) return;
      this.index = -1;
      this.letGo();
      this.use(false);
      this.onLost();
    });
  }

  /** True if a controller is plugged in and has been used since the page opened. */
  get present(): boolean {
    return this.index >= 0;
  }

  /** Reads the controller in use: its buttons, what changed since the last poll, and its sticks. Once a frame. */
  poll(): void {
    this.pressed.clear();
    this.released.clear();
    const pads = this.source();
    let pad = this.index >= 0 ? (pads[this.index] ?? null) : null;
    if (pad && (!pad.connected || !laidOut(pad))) pad = null;
    // Another controller picked up and used takes over.
    for (const other of pads) {
      if (!other || !other.connected || other === pad) continue;
      if (!laidOut(other)) {
        if (!this.strangeTold && other.buttons.some((b) => b?.pressed)) {
          this.strangeTold = true;
          this.onStrange();
        }
        continue;
      }
      if (!touched(other)) continue;
      pad = other;
      this.letGo();
      break;
    }
    if (!pad) {
      // Gone: the hints go back to the keys.
      if (this.index >= 0) {
        this.index = -1;
        this.letGo();
        this.use(false);
      }
      return;
    }
    if (pad.index !== this.index) {
      this.index = pad.index;
      this.kind = kindOf(pad.id);
    }
    for (const button of PAD_BUTTONS) {
      const state = pad.buttons[INDEX[button]];
      if (!state) continue;
      const was = this.held.has(button);
      const trigger = button === 'lt' || button === 'rt';
      const down = trigger ? state.value > (was ? LET_GO : SQUEEZE) : state.pressed;
      if (down === was) continue;
      if (down) {
        this.held.add(button);
        this.pressed.add(button);
      } else {
        this.held.delete(button);
        this.released.add(button);
      }
    }
    // The browser gives a stick's y as down the stick; here up and ahead are 1.
    this.move = leanOf(pad.axes[0] ?? 0, -(pad.axes[1] ?? 0));
    this.look = leanOf(pad.axes[2] ?? 0, -(pad.axes[3] ?? 0));
    if (this.pressed.size || this.move.x || this.move.y || this.look.x || this.look.y) this.use(true);
  }

  /**
   * Shakes the controller in use, if it can: `strong` the heavy motor, `weak` the light one, 0 to 1, for `ms`.
   * A new shake takes the place of one still going.
   */
  rumble(strong: number, weak: number, ms: number): void {
    if (!this.inUse || this.index < 0) return;
    const pad = this.source()[this.index];
    const motor = pad?.vibrationActuator as (GamepadHapticActuator & { playEffect?: (type: string, params: object) => Promise<unknown> }) | null | undefined;
    if (!motor?.playEffect) return;
    const share = (v: number): number => Math.max(0, Math.min(1, v));
    motor.playEffect('dual-rumble', { startDelay: 0, duration: Math.round(ms), strongMagnitude: share(strong), weakMagnitude: share(weak) }).catch(() => {});
  }

  /** Every button let go and the sticks back in the middle, as when the controller is put down. */
  private letGo(): void {
    for (const button of this.held) this.released.add(button);
    this.held.clear();
    this.move = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
  }

  private use(on: boolean): void {
    if (on === this.inUse) return;
    this.inUse = on;
    this.onUse(on);
  }
}

/** Repeats a held direction in the menus as a key held down repeats: once, then after a wait, then steadily. */
export class Repeat {
  private held: string | null = null;
  private wait = 0;

  constructor(private readonly first = 0.38, private readonly then = 0.11) {}

  /** The direction held this frame, or null; gives back the direction to move in now, if any. */
  step<T extends string>(dir: T | null, dt: number): T | null {
    if (dir !== this.held) {
      this.held = dir;
      this.wait = this.first;
      return dir;
    }
    if (!dir) return null;
    this.wait -= dt;
    if (this.wait > 0) return null;
    this.wait += this.then;
    return dir;
  }
}
