// Mouse and keyboard, and a game controller. Looking around with the mouse is applied the instant it moves, and
// with the right stick once a frame (`padFrame`); everything else is sampled once per rules tick. Which key does
// what is the player's choice (keys.ts): keys and mouse buttons are both held here by their codes, `KeyW` or
// `Mouse0`, and read through the settings. A controller's buttons do what PAD_KEYS puts them to.
//
// While the team call key is held, the mouse (or the right stick) points at a call on the wheel instead of
// turning the view, and letting the key go (or pressing the main attack) makes that call. The emote key opens a
// wheel of emotes the same way. While the eye stands back to watch the player's own hero emote, looking about
// turns the eye round the hero (`orbit`) and leaves the hero facing as they were.
//
// The mouse wheel moves the view out from the hero's own eyes to over their shoulder and back in, a view for each
// step of it (view/shoulderView.ts), and the view key or a press of the right stick goes straight from one to the other.

import type { InputCmd } from '../sim/types';
import { type AimHelp, NO_HELP } from './aim';
import { ACTION_BUTTON, type Action, PAD_KEYS, type PadButton, actionOf, heldButtons, heldMove, isHeld } from './keys';
import type { Pad } from './pad';
import { type Settings, radiansPerCount } from './settings';

const MAX_PITCH = 1.55;
/** How far the pointer on the call wheel can go from the middle, in mouse counts. */
export const WHEEL_REACH = 120;
/**
 * How far the mouse wheel is turned for one step of the view, as the browser counts it (a notch of most wheels is
 * 100 or more), and the least time between two steps, in seconds: a wheel that turns freely, or a touch pad, sends a
 * long run of small turns, which would otherwise go through every view at once.
 */
export const VIEW_NOTCH = 60;
const VIEW_WAIT = 0.09;
/** A turn of the wheel in the browser's finest count, whichever it was told in: dots, lines or pages. */
export const wheelTurn = (delta: number, mode: number): number => delta * (mode === 1 ? 34 : mode === 2 ? 300 : 1);

/**
 * Counts turns of the mouse wheel into steps of the view: 1 a step out, -1 a step in, 0 none yet. A turn the other
 * way starts the count again, and so does a wheel left alone for a moment.
 */
export class WheelSteps {
  private turned = 0;
  private lastAt = -1e9;
  private steppedAt = -1e9;

  /** `turn` as `wheelTurn` gives it (away from the player is less than 0), at `now` seconds. */
  take(turn: number, now: number): number {
    if (turn === 0) return 0;
    if (now - this.lastAt > 0.3 || Math.sign(turn) !== Math.sign(this.turned)) this.turned = 0;
    this.lastAt = now;
    this.turned += turn;
    if (Math.abs(this.turned) < VIEW_NOTCH || now - this.steppedAt < VIEW_WAIT) return 0;
    const step = Math.sign(this.turned);
    this.turned = 0;
    this.steppedAt = now;
    return step;
  }
}

/** Degrees a second the view turns at a full lean of the right stick, for a look speed of 1 to 100. */
export const padTurnRate = (speed: number): number => 70 * Math.pow(480 / 70, (Math.max(1, Math.min(100, speed)) - 1) / 99);
/** Looking up and down is slower than round, as the view has less far to go that way. */
const PAD_UPRIGHT = 0.6;
/** Held all the way to one side, the stick turns faster after a moment, up to this much more, for turning round. */
const PAD_BOOST = 0.8;
const PAD_BOOST_TIME = 0.4;

/**
 * How fast the right stick turns the view, in radians a second, round and up. The turn grows with the square of
 * the lean, so a small lean aims finely; `boost` (0 to 1) is how far into a held full turn it is.
 */
export const stickTurn = (look: { x: number; y: number }, speed: number, boost: number): { yaw: number; pitch: number } => {
  const lean = Math.hypot(look.x, look.y);
  const rate = (padTurnRate(speed) * Math.PI) / 180;
  return { yaw: -look.x * lean * rate * (1 + PAD_BOOST * boost * boost), pitch: look.y * lean * rate * PAD_UPRIGHT };
};

/** Normalized dual-stick & radial-button sample from `TouchControls.sample()`. */
export interface TouchInputSample {
  moveX: number;
  moveZ: number;
  buttons: number;
  lookDeltaX: number;
  lookDeltaY: number;
}

/**
 * True when Pointer Lock should gracefully yield to non-blocking drag-look fallback:
 * either `?agent=1` is present in the URL or the environment lacks Pointer Lock.
 */
export const shouldUseDragLookFallback = (
  search = typeof location !== 'undefined' ? location.search : '',
  hasPointerLock = typeof HTMLElement !== 'undefined' && 'requestPointerLock' in HTMLElement.prototype,
): boolean => {
  if (!hasPointerLock) return true;
  if (!search) return false;
  try {
    return new URLSearchParams(search).get('agent') === '1';
  } catch {
    return /(?:^\?|&)agent=1(?:&|$)/.test(search);
  }
};

/** Pure camera look update from mouse/drag/touch pixel counts, clamped to `[-MAX_PITCH, MAX_PITCH]`. */
export const applyLookCounts = (
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
  sensitivity: number,
  invertY: boolean,
): { yaw: number; pitch: number } => {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { yaw, pitch };
  const k = radiansPerCount(sensitivity);
  return {
    yaw: yaw - dx * k,
    pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch - dy * k * (invertY ? -1 : 1))),
  };
};

/** Radians/sec turned by arrow keys when operating in drag-look fallback mode. */
const FALLBACK_ARROW_YAW_RATE = 2.1;
const FALLBACK_ARROW_PITCH_RATE = 1.35;

export class Input {
  yaw = 0;
  pitch = 0;
  locked = false;
  /** True when operating in graceful non-blocking drag-look fallback (e.g. Pointer Lock declined or `?agent=1`). */
  usingDragFallback = false;
  /** Mouse travel since the last frame, for weapon sway. Cleared by the reader. */
  lookDeltaX = 0;
  lookDeltaY = 0;
  /** The keys and mouse buttons held down, by their codes. */
  private readonly down = new Set<string>();
  /** Buttons pressed since the last sample, so a quick tap between ticks is never lost. */
  private tapped = 0;
  onLockChange: (locked: boolean) => void = () => {};
  /** Called whenever drag-look fallback turns on or off. */
  onFallbackChange: (usingFallback: boolean) => void = () => {};
  /** Active mouse drag-look pointer tracking in fallback mode. */
  private dragPointerId: number | null = null;
  private dragLastX = 0;
  private dragLastY = 0;
  /** Latest dual-stick & radial-button state supplied by `applyTouch()`. */
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchButtons = 0;
  private lastTouchButtons = 0;
  /** Held arrow keys used to turn camera smoothly during drag-look fallback. */
  private readonly fallbackArrows = new Set<string>();
  /** A button of play went down (one of the BTN bits), told the moment it happens. */
  onPress: (bit: number) => void = () => {};
  /** While the call wheel is held open: where its pointer is, from the middle, in mouse counts. Null while shut. */
  wheel: { x: number; y: number } | null = null;
  /** The call wheel opened, or shut. Shut by choosing, it says where its pointer was; shut any other way, null. */
  onWheel: (open: boolean, at: { x: number; y: number } | null) => void = () => {};
  /** The ping key went down. */
  onPing: () => void = () => {};
  /** Asked as the call key goes down: false where there is no team to call to, and the key does nothing. */
  canWheel: () => boolean = () => true;
  /** Which wheel is open: the team calls or the emotes. */
  wheelKind: 'calls' | 'emotes' = 'calls';
  /** The emote wheel opened, or shut; as `onWheel` for the calls. */
  onEmoteWheel: (open: boolean, at: { x: number; y: number } | null) => void = () => {};
  /** Asked as the emote key goes down: false where the hero cannot emote, and the key does nothing. */
  canEmote: () => boolean = () => true;
  /**
   * While the eye stands back to watch the player's hero emote: how far round the hero it has been turned, and up
   * or down, in radians. Looking about turns these instead of the view. Null the rest of the time.
   */
  orbit: { yaw: number; pitch: number } | null = null;
  /** The chat key was pressed in play (keys.ts). */
  onChat: () => void = () => {};
  /**
   * The view was asked to change: 1 for a step of the mouse wheel out from the hero, -1 for a step back in, and 0
   * for the view key or the press of the right stick, which goes from the hero's eyes to over their shoulder or back.
   */
  onView: (by: number) => void = () => {};
  private readonly wheelSteps = new WheelSteps();
  /**
   * True while the player types a line of chat: keys go to the line, not to the hero, and none is held. The box
   * typed in keeps its keys to itself, so this only stops the key that is let go of the box from counting.
   */
  typing = false;
  /** The controller's menu button was pressed in play. */
  onPadMenu: () => void = () => {};
  /** Buttons already held as play began, which do nothing until let go: the press that started play is not a jump. */
  private readonly padSpent = new Set<PadButton>();
  /** How far into a held full turn of the right stick, 0 to 1. */
  private boost = 0;
  /** True while the call wheel was opened from the controller, so its pointer follows the right stick. */
  private padWheel = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly settings: Settings,
    private readonly pad: Pad | null = null,
  ) {
    const hasLock = typeof this.canvas?.requestPointerLock === 'function';
    if (shouldUseDragLookFallback(typeof location !== 'undefined' ? location.search : '', hasLock)) {
      this.usingDragFallback = true;
    }

    if (typeof document === 'undefined') return;

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) {
        this.dragPointerId = null;
      } else if (!this.usingDragFallback) {
        this.releaseAll();
      }
      this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => {
      if (!this.locked) this.enableDragLookFallback(true);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.turnByCounts(e.movementX, e.movementY);
    });
    // Graceful drag-look fallback on the canvas when Pointer Lock is declined/unavailable or ?agent=1 is active.
    this.canvas.addEventListener?.('pointerdown', (e) => {
      if (this.locked || !this.usingDragFallback || e.pointerType !== 'mouse') return;
      if (e.button !== 0 && e.button !== 2) return;
      this.dragPointerId = e.pointerId;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.canvas.setPointerCapture?.(e.pointerId);
    });
    this.canvas.addEventListener?.('pointermove', (e) => {
      if (this.locked || !this.usingDragFallback || e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.turnByCounts(dx, dy);
    });
    const endDrag = (e: PointerEvent): void => {
      if (e.pointerId === this.dragPointerId) this.dragPointerId = null;
    };
    this.canvas.addEventListener?.('pointerup', endDrag);
    this.canvas.addEventListener?.('pointercancel', endDrag);

    document.addEventListener('mousedown', (e) => {
      if (!this.locked && !(this.usingDragFallback && e.target === this.canvas)) return;
      // The middle button would start the browser scrolling.
      if (e.button === 1) e.preventDefault();
      // In drag-look fallback, right-mouse drag orbits/looks without also triggering Alt fire.
      if (!this.locked && this.usingDragFallback && e.button === 2) return;
      this.press(`Mouse${e.button}`, false);
    });
    document.addEventListener('mouseup', (e) => {
      // The side buttons would take the browser back a page.
      if (this.capturing && (e.button === 3 || e.button === 4)) e.preventDefault();
      this.release(`Mouse${e.button}`);
    });
    // The mouse wheel, in play: toward the player moves the view out behind the hero, away from them back in.
    document.addEventListener(
      'wheel',
      (e) => {
        if (!this.capturing) return;
        // In play the wheel is the game's: the page does not scroll or zoom with it.
        e.preventDefault();
        if (this.typing || this.wheel) return;
        const step = this.wheelSteps.take(wheelTurn(e.deltaY, e.deltaMode), performance.now() / 1000);
        if (step !== 0) this.onView(step);
      },
      { passive: false },
    );
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
      if (!this.capturing || this.typing) return;
      // A key put to play does only that: Space does not scroll, Tab does not move about, F5 does not reload.
      const bound = actionOf(this.settings.keys, e.code);
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || bound) e.preventDefault();
      if (this.usingDragFallback && !this.locked && !bound && e.code.startsWith('Arrow')) {
        this.fallbackArrows.add(e.code);
        return;
      }
      this.press(e.code, e.repeat);
    });
    document.addEventListener('keyup', (e) => {
      this.fallbackArrows.delete(e.code);
      this.release(e.code);
    });
    if (typeof window !== 'undefined') window.addEventListener('blur', () => this.releaseAll());
  }

  /** True while keyboard/mouse play input is active via Pointer Lock OR non-blocking drag-look fallback. */
  private get capturing(): boolean {
    return this.locked || this.usingDragFallback;
  }

  /** Enables or disables graceful non-blocking drag-look fallback without trapping the user in a pause loop. */
  enableDragLookFallback(on: boolean): void {
    const next = Boolean(on);
    if (this.usingDragFallback === next) return;
    this.usingDragFallback = next;
    if (!next) {
      this.dragPointerId = null;
      this.fallbackArrows.clear();
    }
    this.onFallbackChange(next);
  }

  /** Turns camera (or open wheel / emote orbit) from raw pixel counts `(dx, dy)`. */
  private turnByCounts(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return;
    if (this.wheel) {
      const x = this.wheel.x + dx;
      const y = this.wheel.y + dy;
      const far = Math.hypot(x, y);
      const k = far > WHEEL_REACH ? WHEEL_REACH / far : 1;
      this.wheel.x = x * k;
      this.wheel.y = y * k;
      return;
    }
    const k = radiansPerCount(this.settings.sensitivity);
    if (this.orbit) {
      this.orbit.yaw -= dx * k;
      this.orbit.pitch = Math.max(-0.5, Math.min(1.0, this.orbit.pitch + dy * k * (this.settings.invertY ? -1 : 1)));
      return;
    }
    const next = applyLookCounts(this.yaw, this.pitch, dx, dy, this.settings.sensitivity, this.settings.invertY);
    this.yaw = next.yaw;
    this.pitch = next.pitch;
    this.lookDeltaX += dx;
    this.lookDeltaY += dy;
  }

  /** Applies smooth arrow-key look rotation while operating in drag-look fallback mode. */
  stepFallbackLook(dt: number): void {
    if (!this.usingDragFallback || this.locked || this.fallbackArrows.size === 0 || dt <= 0) return;
    const yawDir = (this.fallbackArrows.has('ArrowLeft') ? 1 : 0) - (this.fallbackArrows.has('ArrowRight') ? 1 : 0);
    const pitchDir = (this.fallbackArrows.has('ArrowUp') ? 1 : 0) - (this.fallbackArrows.has('ArrowDown') ? 1 : 0);
    if (yawDir === 0 && pitchDir === 0) return;
    const dyaw = yawDir * FALLBACK_ARROW_YAW_RATE * dt;
    const dpitch = pitchDir * FALLBACK_ARROW_PITCH_RATE * (this.settings.invertY ? -1 : 1) * dt;
    this.yaw += dyaw;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dpitch));
  }

  /**
   * Asks the browser to capture the mouse. Must be called from a click.
   * Gracefully falls back to non-blocking drag-look if Pointer Lock is unavailable, declined, or `?agent=1` is set.
   */
  lock(): void {
    const request = this.canvas?.requestPointerLock as ((options?: { unadjustedMovement?: boolean }) => Promise<void> | void) | undefined;
    if (this.usingDragFallback || typeof request !== 'function') {
      this.enableDragLookFallback(true);
      return;
    }
    // Raw input skips the operating system's mouse acceleration where the browser allows it.
    try {
      const result = request.call(this.canvas, { unadjustedMovement: true });
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          try {
            const retry = request.call(this.canvas);
            if (retry && typeof retry.catch === 'function') {
              retry.catch(() => this.enableDragLookFallback(true));
            }
          } catch {
            this.enableDragLookFallback(true);
          }
        });
      }
    } catch {
      try {
        const retry = request.call(this.canvas);
        if (retry && typeof retry.catch === 'function') {
          retry.catch(() => this.enableDragLookFallback(true));
        }
      } catch {
        this.enableDragLookFallback(true);
      }
    }
  }

  /** True while any key put to `action`, or its controller button, is held down in play. */
  active(action: Action): boolean {
    return isHeld(this.settings.keys, action, this.down) || this.padHeld(action);
  }

  /** True while the controller button `action` is on is held, and was not already held as play began. */
  private padHeld(action: Action): boolean {
    const button = PAD_KEYS[action];
    return !!button && !!this.pad?.held.has(button) && !this.padSpent.has(button);
  }

  /** Play begins: the controller's buttons held now are left alone until they are let go. */
  padFresh(): void {
    this.padSpent.clear();
    if (this.pad) for (const button of this.pad.held) this.padSpent.add(button);
    this.boost = 0;
  }

  /**
   * The controller in play, once a frame: its presses, and the right stick turning the view, slowed and helped by
   * the aim assist (aim.ts), or pointing on the call wheel while it is open.
   */
  padFrame(dt: number, help: AimHelp = NO_HELP): void {
    const pad = this.pad;
    if (!pad) return;
    for (const button of pad.released) this.padSpent.delete(button);
    for (const button of pad.pressed) {
      if (this.padSpent.has(button)) continue;
      if (button === 'menu') {
        this.onPadMenu();
        return;
      }
      const action = (Object.keys(PAD_KEYS) as Action[]).find((a) => PAD_KEYS[a] === button);
      if (!action) continue;
      if (this.wheel && action === 'fire') {
        // The pull that makes the call does not attack as well once the wheel is shut.
        this.padSpent.add(button);
        this.shutWheel(true);
        continue;
      }
      if (action === 'calls' || action === 'emotes') {
        if (!this.wheel) this.openWheel(action, true);
      } else if (action === 'ping') this.onPing();
      else if (action === 'camera') this.onView(0);
      const bit = ACTION_BUTTON[action] ?? 0;
      this.tapped |= bit;
      if (bit) this.onPress(bit);
    }
    if (this.padWheel && pad.released.has(PAD_KEYS[this.wheelKind]!)) {
      this.padWheel = false;
      this.shutWheel(true);
    }
    const look = pad.look;
    if (this.wheel) {
      // A stick let back to the middle leaves the pointer where it was, so the call is made as the button is let go.
      if (this.padWheel && Math.hypot(look.x, look.y) > 0.5) {
        this.wheel.x = look.x * WHEEL_REACH;
        this.wheel.y = -look.y * WHEEL_REACH;
      }
      return;
    }
    this.boost = Math.abs(look.x) > 0.9 ? Math.min(1, this.boost + dt / PAD_BOOST_TIME) : 0;
    const turn = stickTurn(look, this.settings.padLook, this.boost);
    if (this.orbit) {
      this.orbit.yaw += turn.yaw * dt;
      this.orbit.pitch = Math.max(-0.5, Math.min(1.0, this.orbit.pitch - turn.pitch * (this.settings.invertY ? -1 : 1) * dt));
      return;
    }
    const yaw = (turn.yaw * help.slow + help.yaw) * dt;
    const pitch = (turn.pitch * help.slow * (this.settings.invertY ? -1 : 1) + help.pitch) * dt;
    if (yaw === 0 && pitch === 0) return;
    this.yaw += yaw;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + pitch));
    // Told as mouse travel would be, for the sway of the hands: a mouse count is about this much turn.
    const perCount = radiansPerCount(this.settings.sensitivity);
    this.lookDeltaX -= yaw / perCount;
    this.lookDeltaY -= pitch / perCount;
  }

  /** A key or button went down: held, and told at once if it is a button of play. A key held long enough to repeat is not pressed again. */
  private press(code: string, repeat: boolean): void {
    const action = actionOf(this.settings.keys, code);
    // With the wheel open, the main attack makes the call pointed at rather than attacking.
    if (this.wheel && action === 'fire') {
      if (!repeat) this.shutWheel(true);
      return;
    }
    this.down.add(code);
    if (repeat) return;
    if (action === 'calls' || action === 'emotes') {
      if (!this.wheel) this.openWheel(action, false);
    } else if (action === 'ping') this.onPing();
    else if (action === 'chat') this.onChat();
    else if (action === 'camera') this.onView(0);
    const bit = this.bitOf(code);
    this.tapped |= bit;
    if (bit) this.onPress(bit);
  }

  /** A key or button came up. Letting go of the call key makes the call pointed at; of the emote key, the emote. */
  private release(code: string): void {
    this.down.delete(code);
    if (this.wheel && actionOf(this.settings.keys, code) === this.wheelKind) this.shutWheel(true);
  }

  /** Opens the call wheel or the emote wheel, if it may open just now. */
  private openWheel(kind: 'calls' | 'emotes', pad: boolean): void {
    if (!(kind === 'calls' ? this.canWheel() : this.canEmote())) return;
    this.wheel = { x: 0, y: 0 };
    this.wheelKind = kind;
    this.padWheel = pad;
    if (kind === 'calls') this.onWheel(true, null);
    else this.onEmoteWheel(true, null);
  }

  private shutWheel(choose: boolean): void {
    const at = this.wheel;
    if (!at) return;
    this.wheel = null;
    if (this.wheelKind === 'calls') this.onWheel(false, choose ? at : null);
    else this.onEmoteWheel(false, choose ? at : null);
  }

  /**
   * Feeds one frame's dual-stick movement, BTN bitmask, and drag-look delta from `TouchControls.sample()`
   * directly into `Input`, working cleanly alongside keyboard/mouse and gamepad inputs.
   */
  applyTouch(sample: TouchInputSample): void {
    this.touchMoveX = Number.isFinite(sample.moveX) ? Math.max(-1, Math.min(1, sample.moveX)) : 0;
    this.touchMoveZ = Number.isFinite(sample.moveZ) ? Math.max(-1, Math.min(1, sample.moveZ)) : 0;
    const nextButtons = Number.isFinite(sample.buttons) ? sample.buttons | 0 : 0;
    const rising = nextButtons & ~this.lastTouchButtons;
    this.touchButtons = nextButtons;
    this.lastTouchButtons = nextButtons;
    if (rising !== 0) {
      this.tapped |= rising;
      for (let bit = 1; bit <= 32; bit <<= 1) {
        if ((rising & bit) !== 0) this.onPress(bit);
      }
    }
    if (sample.lookDeltaX !== 0 || sample.lookDeltaY !== 0) {
      this.turnByCounts(sample.lookDeltaX, sample.lookDeltaY);
    }
  }

  /** True while the player walks: a key held to move, the left stick leant over, or the virtual touch stick deflected. */
  moving(): boolean {
    const move = heldMove(this.settings.keys, this.down);
    const stick = this.pad?.move ?? { x: 0, y: 0 };
    return (
      move.x !== 0 ||
      move.z !== 0 ||
      Math.hypot(stick.x, stick.y) > 0.2 ||
      Math.hypot(this.touchMoveX, this.touchMoveZ) > 0.15
    );
  }

  /** The button of play a key presses in the rules, as the player has the keys, or 0. */
  private bitOf(code: string): number {
    const action = actionOf(this.settings.keys, code);
    return (action && ACTION_BUTTON[action]) || 0;
  }

  setView(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  /** Lets go of every key and button held, as though each came up: before the player starts typing a line of chat. */
  letGo(): void {
    this.releaseAll();
  }

  private releaseAll(): void {
    this.down.clear();
    this.fallbackArrows.clear();
    this.tapped = 0;
    this.padWheel = false;
    this.dragPointerId = null;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchButtons = 0;
    this.lastTouchButtons = 0;
    this.shutWheel(false);
  }

  /** The buttons of play held on the controller, as BTN bits. With the call wheel open, the main attack makes the call instead. */
  private padButtons(): number {
    let bits = 0;
    for (const [action, bit] of Object.entries(ACTION_BUTTON) as Array<[Action, number]>) {
      if (this.wheel && action === 'fire') continue;
      if (this.padHeld(action)) bits |= bit;
    }
    return bits;
  }

  /** Builds this tick's input command. */
  sample(): InputCmd {
    const buttons = this.tapped | heldButtons(this.settings.keys, this.down) | this.padButtons() | this.touchButtons;
    this.tapped = 0;
    const move = heldMove(this.settings.keys, this.down);
    // The left stick and virtual touch stick walk as far as they lean, on top of any keys held.
    const stick = this.pad?.move ?? { x: 0, y: 0 };
    return {
      moveX: Math.max(-1, Math.min(1, move.x + stick.x + this.touchMoveX)),
      moveZ: Math.max(-1, Math.min(1, move.z + stick.y + this.touchMoveZ)),
      yaw: this.yaw,
      pitch: this.pitch,
      buttons,
    };
  }
}
