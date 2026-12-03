// Mouse and keyboard. Looking around is applied the instant the mouse moves;
// everything else is sampled once per rules tick.

import { BTN, type InputCmd } from '../sim/types';
import { type Settings, radiansPerCount } from './settings';

const MAX_PITCH = 1.55;

export class Input {
  yaw = 0;
  pitch = 0;
  locked = false;
  /** Mouse travel since the last frame, for weapon sway. Cleared by the reader. */
  lookDeltaX = 0;
  lookDeltaY = 0;
  private readonly keys = new Set<string>();
  private mouseButtons = 0;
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
      const bit = e.button === 0 ? BTN.FIRE : e.button === 2 ? BTN.ALT : 0;
      this.mouseButtons |= bit;
      this.tapped |= bit;
      if (bit) this.onPress(bit);
    });
    document.addEventListener('mouseup', (e) => {
      const bit = e.button === 0 ? BTN.FIRE : e.button === 2 ? BTN.ALT : 0;
      this.mouseButtons &= ~bit;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) {
        const bit = keyBit(e.code);
        this.tapped |= bit;
        if (bit) this.onPress(bit);
      }
      this.keys.add(e.code);
    });
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));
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

  /** True while a key is held down in play, by its code, such as 'Tab'. */
  held(code: string): boolean {
    return this.keys.has(code);
  }

  setView(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  private releaseAll(): void {
    this.keys.clear();
    this.mouseButtons = 0;
    this.tapped = 0;
  }

  /** Builds this tick's input command. */
  sample(): InputCmd {
    const k = this.keys;
    let buttons = this.mouseButtons | this.tapped;
    for (const code of k) buttons |= keyBit(code);
    this.tapped = 0;
    return {
      moveX: (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0),
      moveZ: (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0),
      yaw: this.yaw,
      pitch: this.pitch,
      buttons,
    };
  }
}

const keyBit = (code: string): number => {
  switch (code) {
    case 'Space':
      return BTN.JUMP;
    case 'KeyQ':
      return BTN.Q;
    case 'KeyF':
    case 'ShiftLeft':
      return BTN.F;
    case 'KeyE':
      return BTN.ULT;
    default:
      return 0;
  }
};
