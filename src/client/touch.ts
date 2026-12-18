// Tablet & mobile dual-stick touch control overlay.
//
// Left half: floating virtual thumbstick producing normalized moveX/moveZ (-1..1) with an outer sprint ring.
// Right half: drag-look surface producing smoothed frame lookDeltaX/lookDeltaY with gentle touch aim-assist.
// Right thumb arc: ergonomic radial action buttons wired cleanly to `BTN` bits from `src/sim/types.ts`, plus
// compact top-right FPS/OTS camera toggle and Pause button. Zero text clutter (crisp inline SVG glyphs only).

import './touch.css';
import { BTN } from '../sim/types';

export interface TouchSample {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Forward, -1 (back) to 1 (forward). */
  moveZ: number;
  /** Bitmask matching `BTN` bits from `src/sim/types.ts`. */
  buttons: number;
  /** Horizontal drag-look delta accumulated since the previous `sample()`. */
  lookDeltaX: number;
  /** Vertical drag-look delta accumulated since the previous `sample()`. */
  lookDeltaY: number;
}

export interface StickState {
  /** Normalized strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Normalized forward, -1 (back) to 1 (forward). */
  moveZ: number;
  /** Normalized radial deflection, 0..1 after deadzone rescaling. */
  magnitude: number;
  /** True when the thumb enters the outer sprint ring. */
  sprinting: boolean;
  /** Visual knob offset in CSS pixels, clamped within the stick ring. */
  clampedX: number;
  clampedY: number;
}

export interface TouchConfig {
  /** Radius of the virtual thumbstick travel ring in CSS pixels. */
  stickRadius: number;
  /** Radial deadzone as a fraction of `stickRadius` (0..0.9). */
  deadzone: number;
  /** Normalized magnitude (0..1) at which the outer sprint ring engages. */
  sprintThreshold: number;
  /** Base drag-look sensitivity multiplier. */
  lookSensitivity: number;
  /** Gentle aim-assist slow factor (0..1) applied when crosshair rests near a hostile target. */
  aimAssistSlow: number;
  /** Non-linear response exponent (> 1 makes tiny drifts finer and quick flicks brisker). */
  lookResponseExp: number;
  /** Maximum single-event look delta magnitude in pixels to guard against touch jitter spikes. */
  lookMaxDelta: number;
  /** Invert vertical look axis. */
  invertY: boolean;
}

export interface TouchCallbacks {
  onCameraToggle?: () => void;
  onPause?: () => void;
  onActiveChange?: (active: boolean) => void;
  onPress?: (bit: number) => void;
}

export interface TouchHudState {
  /** Ultimate charge 0..100. */
  ultPct?: number;
  /** Explicit ready flag; defaults to `ultPct >= 100`. */
  ultReady?: boolean;
  /** Remaining cooldown seconds per slot (> 0 dims button). */
  cooldowns?: { alt?: number; q?: number; f?: number };
  /** True while in first-person view; false in over-the-shoulder view. */
  isFirstPerson?: boolean;
}

export const TOUCH_DEFAULTS: Readonly<TouchConfig> = Object.freeze({
  stickRadius: 56,
  deadzone: 0.14,
  sprintThreshold: 0.84,
  lookSensitivity: 1.0,
  aimAssistSlow: 0.72,
  lookResponseExp: 1.16,
  lookMaxDelta: 120,
  invertY: false,
});

/** Mouse movement threshold (px) that switches back to desktop controls and hides touch overlay. */
const DESKTOP_MOUSE_THRESHOLD = 6;
const ULT_RING_R = 29;
const ULT_RING_CIRC = 2 * Math.PI * ULT_RING_R;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Pure virtual thumbstick math: converts screen-space pointer offset `(dx, dy)` relative to stick origin
 * into normalized `{ moveX, moveZ }` (`-1..1`), outer sprint ring engagement, and clamped knob coordinates.
 * Screen +X maps to +moveX (right); screen -Y (up) maps to +moveZ (forward).
 */
export const computeStickVector = (
  dx: number,
  dy: number,
  radius = TOUCH_DEFAULTS.stickRadius,
  deadzone = TOUCH_DEFAULTS.deadzone,
  sprintThreshold = TOUCH_DEFAULTS.sprintThreshold,
): StickState => {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(radius) || radius <= 0) {
    return { moveX: 0, moveZ: 0, magnitude: 0, sprinting: false, clampedX: 0, clampedY: 0 };
  }
  const safeDead = clamp(Number.isFinite(deadzone) ? deadzone : TOUCH_DEFAULTS.deadzone, 0, 0.9);
  const safeSprint = clamp(Number.isFinite(sprintThreshold) ? sprintThreshold : TOUCH_DEFAULTS.sprintThreshold, 0.1, 1);
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || !Number.isFinite(dist)) {
    return { moveX: 0, moveZ: 0, magnitude: 0, sprinting: false, clampedX: 0, clampedY: 0 };
  }
  const clampedDist = Math.min(dist, radius);
  const ux = dx / dist;
  const uy = dy / dist;
  const clampedX = ux * clampedDist;
  const clampedY = uy * clampedDist;
  const rawNorm = clampedDist / radius;
  if (rawNorm <= safeDead) {
    return { moveX: 0, moveZ: 0, magnitude: 0, sprinting: false, clampedX, clampedY };
  }
  const magnitude = clamp((rawNorm - safeDead) / (1 - safeDead), 0, 1);
  return {
    moveX: ux * magnitude,
    moveZ: -uy * magnitude,
    magnitude,
    sprinting: magnitude >= safeSprint,
    clampedX,
    clampedY,
  };
};

/**
 * Pure drag-look math: transforms raw pointer pixel deltas `(dx, dy)` into smooth frame look deltas
 * with gentle non-linear curve (fine micro-aim, brisk wide turns) and touch aim-assist multiplier.
 */
export const computeLookDelta = (
  dx: number,
  dy: number,
  sensitivity = TOUCH_DEFAULTS.lookSensitivity,
  aimAssistMultiplier = 1,
  invertY = false,
  responseExp = TOUCH_DEFAULTS.lookResponseExp,
  maxDelta = TOUCH_DEFAULTS.lookMaxDelta,
): { lookDeltaX: number; lookDeltaY: number } => {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { lookDeltaX: 0, lookDeltaY: 0 };
  const sens = Number.isFinite(sensitivity) ? Math.max(0, sensitivity) : TOUCH_DEFAULTS.lookSensitivity;
  const assist = Number.isFinite(aimAssistMultiplier) ? clamp(aimAssistMultiplier, 0.2, 1.5) : 1;
  const exp = Number.isFinite(responseExp) ? clamp(responseExp, 1, 2) : TOUCH_DEFAULTS.lookResponseExp;
  const limit = Number.isFinite(maxDelta) && maxDelta > 0 ? maxDelta : TOUCH_DEFAULTS.lookMaxDelta;

  const cx = clamp(dx, -limit, limit);
  const cy = clamp(dy, -limit, limit);
  const len = Math.hypot(cx, cy);
  if (len === 0) return { lookDeltaX: 0, lookDeltaY: 0 };

  // Smoothly blend linear precision at small movements with gentle acceleration on fast swipes.
  const curved = Math.min(limit * 1.5, Math.pow(len / 12, exp) * 12);
  const scale = (curved / len) * sens * assist;
  const ySign = invertY ? -1 : 1;
  return {
    lookDeltaX: cx * scale,
    lookDeltaY: cy * scale * ySign,
  };
};

export interface CoarsePointerEnv {
  matchMedia?: (query: string) => { matches: boolean };
  ontouchstart?: unknown;
  navigator?: { maxTouchPoints?: number };
}

/** Pure detection of touch / tablet environments so desktop mouse+keyboard stays uncluttered. */
export const isCoarsePointerEnv = (env?: CoarsePointerEnv): boolean => {
  const target: CoarsePointerEnv | undefined =
    env ?? (typeof window !== 'undefined' ? (window as unknown as CoarsePointerEnv) : undefined);
  if (!target) return false;
  try {
    if (target.matchMedia?.('(pointer: coarse)').matches) return true;
    if (target.matchMedia?.('(hover: none) and (any-pointer: coarse)').matches) return true;
  } catch {
    // Ignore unsupported media query environments.
  }
  const touchPoints = target.navigator?.maxTouchPoints ?? 0;
  return touchPoints > 0 && target.matchMedia?.('(pointer: fine)').matches !== true;
};

type TouchActionKey = 'fire' | 'alt' | 'q' | 'f' | 'jump' | 'ult';

const ACTION_BITS: Readonly<Record<TouchActionKey, number>> = {
  fire: BTN.FIRE,
  alt: BTN.ALT,
  q: BTN.Q,
  f: BTN.F,
  jump: BTN.JUMP,
  ult: BTN.ULT,
};

/** Crisp inline SVG glyphs for zero-text-clutter touch buttons. */
export const TOUCH_BUTTON_GLYPHS: Readonly<Record<TouchActionKey | 'cameraFps' | 'cameraOts' | 'pause', string>> = {
  fire:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="9.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M16 3v6M16 23v6M3 16h6M23 16h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="16" r="3" fill="#ffe6a3"/></svg>',
  alt:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4l10 3.5v8.2c0 6.4-4.2 10.6-10 12.8-5.8-2.2-10-6.4-10-12.8V7.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 8.5v15" stroke="#ffcf7a" stroke-width="2" stroke-linecap="round"/></svg>',
  q:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,3 28,16 16,29 4,16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><polygon points="16,9 22,16 16,23 10,16" fill="#ffcf7a"/></svg>',
  f:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10l9 6-9 6M15 8l12 8-12 8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  jump:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 22l9-8 9 8M9 14l7-6 7 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ult:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l3.6 8.4L28 13l-6.4 5.8L23.4 27 16 22.6 8.6 27l1.8-8.2L4 13l8.4-1.6z" fill="#ffe6a3" stroke="#140e0a" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  cameraFps:
    '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 14s4.2-6.5 11-6.5S25 14 25 14s-4.2 6.5-11 6.5S3 14 3 14z" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/><circle cx="14" cy="14" r="3.4" fill="currentColor"/></svg>',
  cameraOts:
    '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="10.5" cy="9.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 22c.7-4 3-6 6-6s5.3 2 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M17.5 11.5l6-3v11l-6-3z" fill="currentColor"/></svg>',
  pause:
    '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="7" y="5.5" width="4.5" height="17" rx="1.2" fill="currentColor"/><rect x="16.5" y="5.5" width="4.5" height="17" rx="1.2" fill="currentColor"/></svg>',
};

const ACTION_ARIA: Readonly<Record<TouchActionKey, string>> = {
  fire: 'Primary Fire',
  alt: 'Secondary Action',
  q: 'Ability Q',
  f: 'Mobility F',
  jump: 'Jump',
  ult: 'Ultimate',
};

const ACTION_ORDER: readonly TouchActionKey[] = ['fire', 'alt', 'q', 'f', 'jump', 'ult'];

/**
 * Interactive tablet/mobile dual-stick overlay mounted inside the game HUD root.
 * Safely no-ops DOM work if instantiated outside a browser environment.
 */
export class TouchControls {
  readonly el: HTMLElement;
  private config: TouchConfig;
  private readonly callbacks: TouchCallbacks;
  private active = false;
  private suspended = false;
  private aimAssistMultiplier = 1;

  // Virtual thumbstick state.
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private stickState: StickState = { moveX: 0, moveZ: 0, magnitude: 0, sprinting: false, clampedX: 0, clampedY: 0 };

  // Right-half drag-look state.
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;

  // Radial action buttons state (pointerId -> action key so multi-touch holds never collide).
  private readonly buttonPointers = new Map<number, TouchActionKey>();
  private readonly heldActions = new Set<TouchActionKey>();
  private tappedBits = 0;

  // DOM references.
  private readonly stickEl: HTMLElement;
  private readonly knobEl: HTMLElement;
  private readonly actionEls = new Map<TouchActionKey, HTMLButtonElement>();
  private readonly ultFillEl: SVGCircleElement | null;
  private readonly cameraBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly cleanups: Array<() => void> = [];
  private isFirstPerson = true;

  constructor(parent: HTMLElement, config: Partial<TouchConfig> = {}, callbacks: TouchCallbacks = {}) {
    this.config = { ...TOUCH_DEFAULTS, ...config };
    this.callbacks = callbacks;

    this.el = document.createElement('div');
    this.el.className = 'touch-ui';
    this.el.setAttribute('aria-label', 'Touch controls');

    const moveZone = document.createElement('div');
    moveZone.className = 'touch-zone touch-zone-move';

    const lookZone = document.createElement('div');
    lookZone.className = 'touch-zone touch-zone-look';

    this.stickEl = document.createElement('div');
    this.stickEl.className = 'touch-stick';
    this.stickEl.innerHTML =
      '<div class="touch-stick-sprint"></div><div class="touch-stick-base"></div><div class="touch-stick-knob"></div>';
    this.knobEl = this.stickEl.querySelector('.touch-stick-knob') as HTMLElement;

    const arc = document.createElement('div');
    arc.className = 'touch-arc';

    let ultFill: SVGCircleElement | null = null;
    for (const key of ACTION_ORDER) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'touch-btn';
      btn.dataset.btn = key;
      btn.setAttribute('aria-label', ACTION_ARIA[key]);
      btn.innerHTML = TOUCH_BUTTON_GLYPHS[key];
      if (key === 'ult') {
        const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        ring.setAttribute('class', 'touch-ult-ring');
        ring.setAttribute('viewBox', '0 0 68 68');
        ring.setAttribute('aria-hidden', 'true');
        ring.innerHTML =
          `<circle class="touch-ult-track" cx="34" cy="34" r="${ULT_RING_R}"/>` +
          `<circle class="touch-ult-fill" cx="34" cy="34" r="${ULT_RING_R}" stroke-dasharray="${ULT_RING_CIRC.toFixed(2)}" stroke-dashoffset="${ULT_RING_CIRC.toFixed(2)}"/>`;
        ultFill = ring.querySelector('.touch-ult-fill') as SVGCircleElement;
        btn.appendChild(ring);
      }
      this.actionEls.set(key, btn);
      arc.appendChild(btn);
    }
    this.ultFillEl = ultFill;

    const util = document.createElement('div');
    util.className = 'touch-util';

    this.cameraBtn = document.createElement('button');
    this.cameraBtn.type = 'button';
    this.cameraBtn.className = 'touch-util-btn';
    this.cameraBtn.setAttribute('aria-label', 'Toggle first-person or over-shoulder camera');
    this.cameraBtn.setAttribute('aria-pressed', 'false');
    this.cameraBtn.innerHTML = TOUCH_BUTTON_GLYPHS.cameraFps;

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.className = 'touch-util-btn';
    this.pauseBtn.setAttribute('aria-label', 'Pause match');
    this.pauseBtn.innerHTML = TOUCH_BUTTON_GLYPHS.pause;

    util.append(this.cameraBtn, this.pauseBtn);
    this.el.append(moveZone, lookZone, this.stickEl, arc, util);
    parent.appendChild(this.el);

    this.bindMoveZone(moveZone);
    this.bindLookZone(lookZone);
    this.bindActionButtons();
    this.bindUtilityButtons();
    this.bindAutoDetect();

    if (isCoarsePointerEnv()) this.setActive(true);
  }

  /** Whether touch controls are currently visible & active. */
  get isActive(): boolean {
    return this.active;
  }

  /** Whether the left thumbstick is currently pushed into the outer sprint ring. */
  get isSprinting(): boolean {
    return this.stickState.sprinting;
  }

  setConfig(partial: Partial<TouchConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  /** Sets touch aim-assist look slow multiplier (e.g. from AimAssist.step().slow). */
  setAimAssistMultiplier(multiplier: number): void {
    this.aimAssistMultiplier = Number.isFinite(multiplier) ? clamp(multiplier, 0.25, 1.5) : 1;
  }

  /** Explicitly activate or hide touch controls (e.g. coarse pointer or user preference). */
  setActive(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    this.el.classList.toggle('active', on);
    if (!on) this.reset();
    this.callbacks.onActiveChange?.(on);
  }

  /** Temporarily hides touch controls during menus/pause without losing auto-detected mode. */
  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.el.classList.toggle('suspended', suspended);
    if (suspended) this.reset();
  }

  /** Updates Ult glow/ring, cooldown dimming, and camera toggle glyph. */
  updateHud(state: TouchHudState): void {
    if (state.ultPct !== undefined || state.ultReady !== undefined) {
      const pct = clamp(state.ultPct ?? (state.ultReady ? 100 : 0), 0, 100);
      const ready = state.ultReady ?? pct >= 100;
      const ultBtn = this.actionEls.get('ult');
      ultBtn?.classList.toggle('ready', ready);
      if (this.ultFillEl) {
        const offset = ULT_RING_CIRC * (1 - pct / 100);
        this.ultFillEl.setAttribute('stroke-dashoffset', offset.toFixed(2));
      }
    }
    if (state.cooldowns) {
      this.actionEls.get('alt')?.classList.toggle('cooling', (state.cooldowns.alt ?? 0) > 0.05);
      this.actionEls.get('q')?.classList.toggle('cooling', (state.cooldowns.q ?? 0) > 0.05);
      this.actionEls.get('f')?.classList.toggle('cooling', (state.cooldowns.f ?? 0) > 0.05);
    }
    if (state.isFirstPerson !== undefined && state.isFirstPerson !== this.isFirstPerson) {
      this.isFirstPerson = state.isFirstPerson;
      this.cameraBtn.setAttribute('aria-pressed', String(!state.isFirstPerson));
      this.cameraBtn.innerHTML = state.isFirstPerson ? TOUCH_BUTTON_GLYPHS.cameraFps : TOUCH_BUTTON_GLYPHS.cameraOts;
    }
  }

  /**
   * Samples current dual-stick movement, BTN bitmask, and accumulated look delta,
   * then clears one-shot taps and frame look deltas.
   */
  sample(): TouchSample {
    if (!this.active || this.suspended) {
      this.pendingLookX = 0;
      this.pendingLookY = 0;
      this.tappedBits = 0;
      return { moveX: 0, moveZ: 0, buttons: 0, lookDeltaX: 0, lookDeltaY: 0 };
    }
    let buttons = this.tappedBits;
    for (const action of this.heldActions) buttons |= ACTION_BITS[action];
    const out: TouchSample = {
      moveX: this.stickState.moveX,
      moveZ: this.stickState.moveZ,
      buttons,
      lookDeltaX: this.pendingLookX,
      lookDeltaY: this.pendingLookY,
    };
    this.tappedBits = 0;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    return out;
  }

  /** Releases all active touch pointers and recenters stick & look deltas. */
  reset(): void {
    this.stickPointerId = null;
    this.lookPointerId = null;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.tappedBits = 0;
    this.buttonPointers.clear();
    this.heldActions.clear();
    this.stickState = { moveX: 0, moveZ: 0, magnitude: 0, sprinting: false, clampedX: 0, clampedY: 0 };
    this.stickEl.classList.remove('engaged', 'sprinting');
    this.stickEl.style.left = '';
    this.stickEl.style.top = '';
    this.knobEl.style.transform = '';
    for (const btn of this.actionEls.values()) btn.classList.remove('pressed');
  }

  dispose(): void {
    this.reset();
    for (const off of this.cleanups) off();
    this.cleanups.length = 0;
    this.el.remove();
  }

  private on<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K | string,
    handler: (e: Event) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  private bindMoveZone(zone: HTMLElement): void {
    this.on(zone, 'pointerdown', (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerType === 'mouse' || this.stickPointerId !== null || this.suspended) return;
      this.setActive(true);
      this.stickPointerId = e.pointerId;
      zone.setPointerCapture?.(e.pointerId);

      const rect = this.el.getBoundingClientRect();
      const pad = this.config.stickRadius + 16;
      const maxX = Math.max(pad, rect.width * 0.5 - pad);
      const maxY = Math.max(pad, rect.height - pad);
      this.stickOriginX = clamp(e.clientX - rect.left, pad, maxX);
      this.stickOriginY = clamp(e.clientY - rect.top, pad, maxY);

      this.stickEl.style.left = `${this.stickOriginX.toFixed(1)}px`;
      this.stickEl.style.top = `${this.stickOriginY.toFixed(1)}px`;
      this.stickEl.classList.add('engaged');
      this.updateStick(e.clientX - rect.left - this.stickOriginX, e.clientY - rect.top - this.stickOriginY);
    });

    this.on(zone, 'pointermove', (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerId !== this.stickPointerId) return;
      const rect = this.el.getBoundingClientRect();
      this.updateStick(e.clientX - rect.left - this.stickOriginX, e.clientY - rect.top - this.stickOriginY);
    });

    const releaseStick = (ev: Event): void => {
      const e = ev as PointerEvent;
      if (e.pointerId !== this.stickPointerId) return;
      this.stickPointerId = null;
      this.stickState = { moveX: 0, moveZ: 0, magnitude: 0, sprinting: false, clampedX: 0, clampedY: 0 };
      this.stickEl.classList.remove('engaged', 'sprinting');
      this.stickEl.style.left = '';
      this.stickEl.style.top = '';
      this.knobEl.style.transform = '';
    };
    this.on(zone, 'pointerup', releaseStick);
    this.on(zone, 'pointercancel', releaseStick);
  }

  private updateStick(dx: number, dy: number): void {
    this.stickState = computeStickVector(dx, dy, this.config.stickRadius, this.config.deadzone, this.config.sprintThreshold);
    this.knobEl.style.transform = `translate3d(${this.stickState.clampedX.toFixed(1)}px, ${this.stickState.clampedY.toFixed(1)}px, 0)`;
    this.stickEl.classList.toggle('sprinting', this.stickState.sprinting);
  }

  private bindLookZone(zone: HTMLElement): void {
    this.on(zone, 'pointerdown', (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerType === 'mouse' || this.lookPointerId !== null || this.suspended) return;
      this.setActive(true);
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      zone.setPointerCapture?.(e.pointerId);
    });

    this.on(zone, 'pointermove', (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerId !== this.lookPointerId) return;
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      const scaled = computeLookDelta(
        dx,
        dy,
        this.config.lookSensitivity,
        this.aimAssistMultiplier,
        this.config.invertY,
        this.config.lookResponseExp,
        this.config.lookMaxDelta,
      );
      this.pendingLookX += scaled.lookDeltaX;
      this.pendingLookY += scaled.lookDeltaY;
    });

    const releaseLook = (ev: Event): void => {
      const e = ev as PointerEvent;
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.on(zone, 'pointerup', releaseLook);
    this.on(zone, 'pointercancel', releaseLook);
  }

  private bindActionButtons(): void {
    for (const [key, btn] of this.actionEls) {
      this.on(btn, 'pointerdown', (ev) => {
        const e = ev as PointerEvent;
        if (this.suspended) return;
        e.stopPropagation();
        if (e.pointerType !== 'mouse') this.setActive(true);
        btn.setPointerCapture?.(e.pointerId);
        this.buttonPointers.set(e.pointerId, key);
        const bit = ACTION_BITS[key];
        this.tappedBits |= bit;
        this.recomputeHeldActions();
        this.callbacks.onPress?.(bit);
      });

      const releaseBtn = (ev: Event): void => {
        const e = ev as PointerEvent;
        if (!this.buttonPointers.has(e.pointerId)) return;
        this.buttonPointers.delete(e.pointerId);
        this.recomputeHeldActions();
      };
      this.on(btn, 'pointerup', releaseBtn);
      this.on(btn, 'pointercancel', releaseBtn);
    }
  }

  private recomputeHeldActions(): void {
    this.heldActions.clear();
    for (const action of this.buttonPointers.values()) this.heldActions.add(action);
    for (const [key, btn] of this.actionEls) btn.classList.toggle('pressed', this.heldActions.has(key));
  }

  private bindUtilityButtons(): void {
    this.on(this.cameraBtn, 'click', (e) => {
      e.stopPropagation();
      this.callbacks.onCameraToggle?.();
    });
    this.on(this.pauseBtn, 'click', (e) => {
      e.stopPropagation();
      this.callbacks.onPause?.();
    });
  }

  private bindAutoDetect(): void {
    if (typeof window === 'undefined') return;
    this.on(window, 'touchstart', () => this.setActive(true), { capture: true, passive: true });
    this.on(
      window,
      'keydown',
      () => {
        if (this.active) this.setActive(false);
      },
      { capture: true, passive: true },
    );
    this.on(
      window,
      'mousemove',
      (ev) => {
        const e = ev as MouseEvent;
        if (this.active && Math.abs(e.movementX) + Math.abs(e.movementY) > DESKTOP_MOUSE_THRESHOLD) {
          this.setActive(false);
        }
      },
      { capture: true, passive: true },
    );
    this.on(
      window,
      'pointerdown',
      (ev) => {
        const e = ev as PointerEvent;
        if (e.pointerType === 'touch') this.setActive(true);
        else if (e.pointerType === 'mouse' && this.active) this.setActive(false);
      },
      { capture: true, passive: true },
    );
    this.on(window, 'blur', () => this.reset());
  }
}
