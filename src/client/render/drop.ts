// A hero dropping from a height reaches for the ground.
//
// A hero who stepped off a roof or a wall top fell the whole way down in the pose of a jump: legs tucked up under
// them, arms easy, as if they had sprung up and hung there. Now, once a fall has taken them well below the highest
// point of it:
//   - the legs straighten and reach down for the ground, the feet under the hips (footIk.ts `Feet.reachDown`);
//   - the arms come up and out from the sides to balance, and wave a little;
//   - the chest leans back a touch.
// A jump on level ground (its top 1.3 m up) falls too short a way to show it. It goes at once as they land, where
// the landing's give takes over; a hero thrown by a blow or pulling up onto a ledge does neither.

/**
 * Metres fallen below the highest point before it starts to show, and by when it shows fully; how quickly (a second)
 * it comes on and goes; how far the arms come up (radians from hanging, forward and up) and out from the sides, how
 * far and how often they wave; how far the chest leans back. How the legs reach is footIk.ts `REACH_DOWN`.
 */
export const DROP = { from: 1.4, full: 2.4, onset: 14, recover: 16, up: 0.25, out: 0.6, wave: 0.12, waveHz: 1.7, lean: 0.14 };

/** The turns to lay over the body this frame, in radians, signed as the rig's own. */
export interface DropTurns {
  /** How much of a drop, 0 to 1, eased. */
  amount: number;
  /** How far the legs reach down for the ground, 0 (as the clips have them) to 1. */
  reach: number;
  /** Both arms swung forward and up. */
  armsUp: number;
  /** Each arm out from the side, the left and the right. */
  outLeft: number;
  outRight: number;
  /** The chest leaned forward (negative: back). */
  chest: number;
}

const smooth = (x: number): number => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
};

export class Drop {
  private level = 0;
  /** The highest the body has been since it left the ground, or NaN on the ground. */
  private top = Number.NaN;
  private time = 0;
  private y = 0;
  readonly turns: DropTurns = { amount: 0, reach: 0, armsUp: 0, outLeft: 0, outRight: 0, chest: 0 };

  /** Metres the body has fallen from the highest point since it left the ground. */
  get fallen(): number {
    return Number.isNaN(this.top) ? 0 : this.top - this.y;
  }

  /**
   * Moves on by `dt` seconds with the body at height `y`: `grounded` whether it stands on something, `up` whether
   * it is still standing at all (alive, not down), and `free` whether nothing else poses it in the air (a blow
   * throwing it, a pull-up).
   */
  step(dt: number, y: number, grounded: boolean, up: boolean, free: boolean): DropTurns {
    this.y = y;
    if (grounded || !up) this.top = Number.NaN;
    else this.top = Number.isNaN(this.top) ? y : Math.max(this.top, y);
    const want = up && free && !grounded ? smooth((this.fallen - DROP.from) / (DROP.full - DROP.from)) : 0;
    this.level += (want - this.level) * Math.min(1, dt * (want > this.level ? DROP.onset : DROP.recover));
    if (this.level < 1e-3 && want === 0) this.level = 0;
    this.time = this.level > 0 ? this.time + dt : 0;

    const t = this.turns, k = this.level;
    const wave = Math.PI * 2 * DROP.waveHz * this.time;
    t.amount = k;
    t.reach = k;
    t.armsUp = k * (DROP.up + DROP.wave * Math.sin(wave));
    t.outLeft = k * (DROP.out + DROP.wave * Math.sin(wave + 1.9));
    t.outRight = k * (DROP.out + DROP.wave * Math.sin(wave + 4.1));
    t.chest = -k * DROP.lean;
    return t;
  }
}
