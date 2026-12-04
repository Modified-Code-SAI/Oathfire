// Aim assist for a controller, which a thumbstick needs to keep up with a mouse. It is gentle and it never aims
// for the player: with the crosshair over an enemy, or close to one, the view turns more slowly, so the aim
// stays on; and while the player is moving or turning, the view follows some of that enemy's movement across
// the screen. It helps only with enemies in plain sight, and never with the mouse.
//
// Angles here are as the camera's: yaw turns left as it grows, from looking toward -z; pitch is up.

/** How much the assist does: the share of turning taken off over an enemy, and the share of its drift followed. */
export const ASSIST = {
  off: { slow: 0, follow: 0 },
  gentle: { slow: 0.35, follow: 0.4 },
  strong: { slow: 0.5, follow: 0.65 },
} as const;
export type AssistLevel = keyof typeof ASSIST;
export const ASSIST_LEVELS = Object.keys(ASSIST) as AssistLevel[];

/** How far round a body the assist reaches, in metres, and the angles it is kept between, in radians. */
const MARGIN = 0.75;
const NARROWEST = (1.2 * Math.PI) / 180;
const WIDEST = (8 * Math.PI) / 180;
/** Enemies further than this are not helped with, in metres. */
const REACH = 45;
/** The fastest drift across the screen that is followed, in radians a second: more is a teleport or a respawn. */
const DRIFT = 3;

/** An enemy as the assist sees it: an upright body from `low` to `high`, `radius` round. */
export interface AimTarget {
  id: number;
  x: number;
  z: number;
  low: number;
  high: number;
  radius: number;
}

export interface Eye {
  x: number;
  y: number;
  z: number;
}

/** What the assist does this frame: the player's turning is multiplied by `slow`, and `yaw` and `pitch` are added, in radians a second. */
export interface AimHelp {
  slow: number;
  yaw: number;
  pitch: number;
  /** The enemy helped with, or -1. */
  target: number;
}

export const NO_HELP: Readonly<AimHelp> = { slow: 1, yaw: 0, pitch: 0, target: -1 };

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Where a target is from the eye, as the yaw and pitch that would look at the point of it nearest the aim, and how far. */
export const bearingOf = (eye: Eye, pitch: number, t: AimTarget): { yaw: number; pitch: number; far: number } => {
  const dx = t.x - eye.x, dz = t.z - eye.z;
  const level = Math.max(0.01, Math.hypot(dx, dz));
  // The height on the body the crosshair is level with, kept within the body.
  const y = Math.max(t.low, Math.min(t.high, eye.y + Math.tan(pitch) * level));
  const dy = y - eye.y;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, level), far: Math.hypot(level, dy) };
};

/**
 * How close the crosshair is to a target, 1 over its body and falling to 0 at the edge of the reach round it.
 * `off` is the angle between the aim and the target, `far` how far away it is.
 */
export const closeness = (off: number, far: number, radius: number): number => {
  const body = Math.atan2(radius, far);
  const reach = Math.max(NARROWEST, Math.min(WIDEST, Math.atan2(radius + MARGIN, far)));
  if (off <= body) return 1;
  if (off >= reach || reach <= body) return 0;
  return 1 - (off - body) / (reach - body);
};

export class AimAssist {
  /** The target helped with last frame, and where it was then. */
  private last = { id: -1, yaw: 0, pitch: 0 };

  /**
   * The help for this frame. `steering` is true while the player moves or turns: only then is an enemy's drift
   * followed. `clear` says whether a target is in plain sight from the eye; it is asked only of the best one.
   */
  step(dt: number, eye: Eye, yaw: number, pitch: number, targets: readonly AimTarget[], level: AssistLevel, steering: boolean, clear: (t: AimTarget) => boolean): AimHelp {
    const power = ASSIST[level];
    if (power.slow === 0 || dt <= 0) return this.none();
    // The nearest to the crosshair of the enemies close to it, in plain sight.
    const near: Array<{ t: AimTarget; yaw: number; pitch: number; weight: number; off: number }> = [];
    for (const t of targets) {
      const b = bearingOf(eye, pitch, t);
      if (b.far > REACH) continue;
      const off = Math.hypot(wrap(b.yaw - yaw) * Math.cos(pitch), b.pitch - pitch);
      const weight = closeness(off, b.far, t.radius);
      if (weight > 0) near.push({ t, yaw: b.yaw, pitch: b.pitch, weight, off });
    }
    near.sort((a, b) => b.weight - a.weight || a.off - b.off);
    const best = near.find((n) => clear(n.t));
    if (!best) return this.none();
    // Its drift is measured at the middle of its body, which stays put however the player looks up or down.
    const t = best.t;
    const mid = bearingOf(eye, 0, { ...t, low: (t.low + t.high) / 2, high: (t.low + t.high) / 2 });
    let followYaw = 0, followPitch = 0;
    if (t.id === this.last.id && steering) {
      const k = power.follow * best.weight;
      followYaw = k * Math.max(-DRIFT, Math.min(DRIFT, wrap(mid.yaw - this.last.yaw) / dt));
      followPitch = k * Math.max(-DRIFT, Math.min(DRIFT, (mid.pitch - this.last.pitch) / dt));
    }
    this.last = { id: t.id, yaw: mid.yaw, pitch: mid.pitch };
    return { slow: 1 - power.slow * best.weight, yaw: followYaw, pitch: followPitch, target: best.t.id };
  }

  /** No help this frame: the next frame's drift is measured afresh. */
  forget(): void {
    this.last.id = -1;
  }

  private none(): AimHelp {
    this.forget();
    return NO_HELP;
  }
}
