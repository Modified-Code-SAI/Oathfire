// A hero thrown by a blow flails through the air.
//
// A knock threw a hero through the air in the pose of a jump of their own: legs tucked, arms easy, as if they had
// leapt. Now, from the blow until they come down, the body is thrown about the way it flies:
//   - the whole body tips from the feet toward the way it is thrown, its top going first;
//   - the chest arches the same way and the head is snapped after it;
//   - the arms are flung out wide, trail the other way and wave.
// It comes on at once and goes as the hero lands, or after a while in the air. A beast tips the same way.

/**
 * Seconds for it to come on and to go once down; the most seconds it lasts in the air, and the least before a
 * landing can end it; how far the body tips, the chest arches and the head snaps, the arms are flung out and trail,
 * how far and how often they wave, in radians and waves a second.
 */
export const THROWN = { onset: 0.06, recover: 0.28, most: 1.6, least: 0.12, tip: 0.32, arch: 0.3, snap: 0.32, fling: 0.95, trail: 0.6, wave: 0.28, waveHz: 3.1 };

/** The turns to lay over the body this frame, in radians, signed as the rig's own. */
export interface ThrownTurns {
  /** How thrown, 0 to 1, eased. */
  amount: number;
  /** The whole body leaned forward and to its right, from the feet. */
  bodyAhead: number;
  bodySide: number;
  /** The chest leaned forward, and the head bowed. */
  chest: number;
  headPitch: number;
  /** Each arm lifted out from the side, the left and the right. */
  outLeft: number;
  outRight: number;
  /** The arms swung back (negative: forward). */
  armsBack: number;
}

export class Thrown {
  private level = 0;
  /** Seconds since the blow while still in the air from it, or -1. */
  private flying = -1;
  private time = 0;
  /** The way it is thrown, forward and to its right, as shares of the throw along the ground. */
  private ahead = 0;
  private side = 0;
  readonly turns: ThrownTurns = { amount: 0, bodyAhead: 0, bodySide: 0, chest: 0, headPitch: 0, outLeft: 0, outRight: 0, armsBack: 0 };

  /** Whether a blow has it in the air. */
  get thrown(): boolean {
    return this.flying >= 0;
  }

  /** A blow throws the body. */
  throw(): void {
    this.flying = 0;
  }

  /**
   * Moves on by `dt` seconds. `ahead` and `side` are how it flies along the ground just now, forward and to its
   * right, as metres a second; `grounded` whether it is on the ground, `up` whether it is still standing at all.
   */
  step(dt: number, ahead: number, side: number, grounded: boolean, up: boolean): ThrownTurns {
    const t = this.turns;
    if (this.flying >= 0) {
      this.flying += dt;
      if (!up || this.flying > THROWN.most || (grounded && this.flying > THROWN.least)) this.flying = -1;
    }
    const fast = Math.hypot(ahead, side);
    if (fast > 0.8) {
      this.ahead = ahead / fast;
      this.side = side / fast;
    }
    const on = this.flying >= 0;
    this.level = on ? Math.min(1, this.level + dt / THROWN.onset) : Math.max(0, this.level - dt / THROWN.recover);
    if (this.level <= 0) {
      t.amount = t.bodyAhead = t.bodySide = t.chest = t.headPitch = t.outLeft = t.outRight = t.armsBack = 0;
      this.time = 0;
      return t;
    }
    this.time += dt;
    const a = this.level * this.level * (3 - 2 * this.level);
    const wave = Math.sin(this.time * Math.PI * 2 * THROWN.waveHz) * THROWN.wave;
    t.amount = a;
    t.bodyAhead = a * THROWN.tip * this.ahead;
    t.bodySide = a * THROWN.tip * this.side;
    t.chest = a * THROWN.arch * this.ahead;
    // The head is snapped after the chest: thrown back, the chin comes up.
    t.headPitch = a * THROWN.snap * this.ahead;
    t.outLeft = a * (THROWN.fling + wave);
    t.outRight = a * (THROWN.fling - wave);
    // The arms trail: thrown back, they are left out in front.
    t.armsBack = a * THROWN.trail * this.ahead;
    return t;
  }
}
