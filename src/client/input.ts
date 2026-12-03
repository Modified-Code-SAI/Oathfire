// Mouse and keyboard. Looking around is applied the instant the mouse moves;
// everything else is sampled once per rules tick. Which key does what is the player's choice (keys.ts):
// keys and mouse buttons are both held here by their codes, `KeyW` or `Mouse0`, and read through the settings.

import type { InputCmd } from '../sim/types';
import { ACTION_BUTTON, type Action, actionOf, heldButtons, heldMove, isHeld } from './keys';
import { type Settings, radiansPerCount } from './settings';

const MAX_PITCH = 1.55;

export class Input {
  yaw = 0;
  pitch = 0;
  locked = false;
  /** Mouse travel since the last frame, for weapon sway. Cleared by the reader. */
  lookDeltaX = 0;
  lookDeltaY = 0;
  /** The keys and mouse buttons held down, by their codes. */
  private readonly down = new Set<string>();
  /** Buttons pressed since the last sample, so a quick tap between ticks is never lost. */
  private tapped = 0;
  onLockChange: (locked: boolean) => void = () => {};
  /** A button of play went down (one of the BTN bits), told the moment it happens. */
  onPress: (bit: number) => void = () => {};

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly settings: Settings,
  ) {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.releaseAll();
      this.onLockChange(this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const k = radiansPerCount(this.settings.sensitivity);
      this.yaw -= e.movementX * k;
      this.pitch -= e.movementY * k * (this.settings.invertY ? -1 : 1);
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
      this.lookDeltaX += e.movementX;
      this.lookDeltaY += e.movementY;
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      this.press(`Mouse${e.button}`, false);
    });
    document.addEventListener('mouseup', (e) => {
      // The side buttons would take the browser back a page.
      if (this.locked && (e.button === 3 || e.button === 4)) e.preventDefault();
      this.down.delete(`Mouse${e.button}`);
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      // A key put to play does only that: Space does not scroll, Tab does not move about, F5 does not reload.
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || actionOf(this.settings.keys, e.code)) e.preventDefault();
      this.press(e.code, e.repeat);
    });
    document.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
  }

  /** Asks the browser to capture the mouse. Must be called from a click. */
  lock(): void {
    // Raw input skips the operating system's mouse acceleration where the browser allows it.
    const request = this.canvas.requestPointerLock as (options?: { unadjustedMovement?: boolean }) => Promise<void> | void;
    try {
      const result = request.call(this.canvas, { unadjustedMovement: true });
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          const retry = request.call(this.canvas);
          if (retry && typeof retry.catch === 'function') retry.catch(() => {});
        });
      }
    } catch {
      this.canvas.requestPointerLock();
    }
  }

  /** True while any key put to `action` is held down in play. */
  active(action: Action): boolean {
    return isHeld(this.settings.keys, action, this.down);
  }

  /** A key or button went down: held, and told at once if it is a button of play. A key held long enough to repeat is not pressed again. */
  private press(code: string, repeat: boolean): void {
    this.down.add(code);
    if (repeat) return;
    const bit = this.bitOf(code);
    this.tapped |= bit;
    if (bit) this.onPress(bit);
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

  private releaseAll(): void {
    this.down.clear();
    this.tapped = 0;
  }

  /** Builds this tick's input command. */
  sample(): InputCmd {
    const buttons = this.tapped | heldButtons(this.settings.keys, this.down);
    this.tapped = 0;
    const move = heldMove(this.settings.keys, this.down);
    return {
      moveX: move.x,
      moveZ: move.z,
      yaw: this.yaw,
      pitch: this.pitch,
      buttons,
    };
  }
}
