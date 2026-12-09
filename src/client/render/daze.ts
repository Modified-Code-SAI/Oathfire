// A stunned hero reels, dazed.
//
// A stun held a hero stock-still in their stance, stars turning over a head as alert as ever: nothing in the body
// said that they could not act. Now, while stunned, the body reels:
//   - the head hangs and lolls round in a slow, uneven circle;
//   - the chest slumps forward and the shoulders drop;
//   - the forearm that holds the weapon sags, tipping it down;
//   - the whole body sways from the feet, a beat behind the head.
// It comes over the body at once and wears off over a moment as the stun ends. A beast (the druid's cat and bear)
// hangs its head and sways the same way.

/**
 * Seconds for it to come over the body and to wear off; circles of the head a second, and how much that pace wanders;
 * how far the head is bowed and lolls round, the chest slumps, the shoulders drop, the forearm sags and the body
 * sways, in radians; and how far behind the head the body sways, radians of the circle.
 */
export const DAZE = { onset: 0.12, recover: 0.45, rate: 0.75, wander: 0.3, bow: 0.28, loll: 0.24, slump: 0.16, droop: 0.1, sag: 0.4, sway: 0.065, lag: 1.1 };

/** The turns to lay over the body this frame, in radians, signed as the rig's own (see idleLife.ts `Turns`). */
export interface DazeTurns {
  /** How dazed, 0 to 1, eased. */
  amount: number;
  /** The head bowed, tilted to its right, turned to its left. */
  headPitch: number;
  headTilt: number;
  headYaw: number;
  /** The chest leaned forward. */
  chest: number;
  /** Shoulders up (negative: dropped). */
  shrug: number;
  /** The weapon forearm tipped down. */
  sag: number;
  /** The whole body leaned forward and to its right, from the feet. */
  bodyAhead: number;
  bodySide: number;
}

const TAU = Math.PI * 2;

export class Daze {
  /** How dazed, 0 to 1, before easing. */
  private level = 0;
  private phase: number;
  private wandering: number;
  readonly turns: DazeTurns = { amount: 0, headPitch: 0, headTilt: 0, headYaw: 0, chest: 0, shrug: 0, sag: 0, bodyAhead: 0, bodySide: 0 };

  constructor(random: () => number = Math.random) {
    this.phase = random() * TAU;
    this.wandering = random() * TAU;
  }

  /** Moves on by `dt` seconds, `stunned` or not, and gives the turns for this frame. */
  step(dt: number, stunned: boolean): DazeTurns {
    const t = this.turns;
    this.level = stunned ? Math.min(1, this.level + dt / DAZE.onset) : Math.max(0, this.level - dt / DAZE.recover);
    if (this.level <= 0) {
      t.amount = t.headPitch = t.headTilt = t.headYaw = t.chest = t.shrug = t.sag = t.bodyAhead = t.bodySide = 0;
      return t;
    }
    // An uneven circle: quicker, then slower.
    this.wandering += dt * 0.7;
    this.phase += dt * TAU * DAZE.rate * (1 + DAZE.wander * Math.sin(this.wandering));
    const a = this.level * this.level * (3 - 2 * this.level);
    const p = this.phase, b = p - DAZE.lag;
    t.amount = a;
    t.headPitch = a * (DAZE.bow + DAZE.loll * 0.45 * Math.cos(p));
    t.headTilt = a * DAZE.loll * Math.sin(p);
    t.headYaw = a * DAZE.loll * 0.35 * Math.sin(p * 0.5 + 0.6);
    t.chest = a * (DAZE.slump + 0.03 * Math.cos(b));
    t.shrug = -a * DAZE.droop;
    t.sag = a * DAZE.sag;
    t.bodyAhead = a * DAZE.sway * 0.6 * Math.cos(b);
    t.bodySide = a * DAZE.sway * Math.sin(b);
    return t;
  }
}
