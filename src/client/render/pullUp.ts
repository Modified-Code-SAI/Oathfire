// A hero pulls themselves up onto a ledge.
//
// A pull-up onto a ledge (sim.ts `takeHold`) carried the body up the face of a wall in the pose of a jump: legs
// tucked, arms easy, as if it floated up. Now the body climbs it:
//   - the arms are thrown up over the head to take hold of the top, and come down as the body rises past it,
//     pressing it down by the sides as the body comes over;
//   - the chest leans in over the top;
//   - one knee comes up to the top as the body rises, and the other as it steps in over it.
// A low top takes less of it than a high one. It eases away as the hero stands on top.

/**
 * Seconds to take hold, and to let go once over; the most seconds it lasts after the body is up; how high a top
 * takes the whole of it, metres, and the least share of it for a low one; how far the arms go up (radians from
 * hanging, forward and up), out from the sides, and press back at the end; how far the chest leans in; how far each
 * knee comes up.
 */
export const PULL_UP = { onset: 0.06, recover: 0.16, over: 0.45, full: 1.2, least: 0.45, up: 2.5, out: 0.3, press: 0.35, lean: 0.45, knee: 1.0 };

/** The turns to lay over the body this frame, in radians, signed as the rig's own. */
export interface PullUpTurns {
  /** How much of a pull-up, 0 to 1, eased. */
  amount: number;
  /** Both arms swung forward and up (negative: back). */
  armsUp: number;
  /** Both arms out from the sides. */
  armsOut: number;
  /** The chest leaned forward. */
  chest: number;
  /** Each knee brought up in front, the left and the right. */
  kneeLeft: number;
  kneeRight: number;
}

const smooth = (x: number): number => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
};

export class PullUp {
  private level = 0;
  /** Seconds since it took hold, or -1; seconds the way up takes; how much of the whole a top this high takes. */
  private age = -1;
  private upTime = 0;
  private size = 0;
  /** How far up and over it is: 0 taking hold, 1 at the top, 2 over it. */
  private stage = 0;
  readonly turns: PullUpTurns = { amount: 0, armsUp: 0, armsOut: 0, chest: 0, kneeLeft: 0, kneeRight: 0 };

  /** Whether it is climbing. */
  get climbing(): boolean {
    return this.age >= 0;
  }

  /** Takes hold of a top `rise` metres up, the way up taking `upTime` seconds. */
  start(rise: number, upTime: number): void {
    this.age = 0;
    this.upTime = Math.max(0.05, upTime);
    this.size = Math.max(PULL_UP.least, Math.min(1, rise / PULL_UP.full));
  }

  /** Lets go at once: the body is down, thrown or otherwise taken off the wall. */
  stop(): void {
    this.age = -1;
  }

  /** Moves on by `dt` seconds; `grounded` whether the hero now stands on something. */
  step(dt: number, grounded: boolean): PullUpTurns {
    const t = this.turns;
    if (this.age >= 0) {
      this.age += dt;
      // Up, then over: on the ground on top, or long enough after, it is done.
      const over = this.age - this.upTime;
      if (over > PULL_UP.over || (over > 0.05 && grounded)) this.age = -1;
    }
    const on = this.age >= 0;
    this.level = on ? Math.min(1, this.level + dt / PULL_UP.onset) : Math.max(0, this.level - dt / PULL_UP.recover);
    if (this.level <= 0) {
      t.amount = t.armsUp = t.armsOut = t.chest = t.kneeLeft = t.kneeRight = 0;
      return t;
    }
    // How far up and over it is, held where it was while it lets go.
    if (on) this.stage = this.age < this.upTime ? this.age / this.upTime : 1 + Math.min(1, (this.age - this.upTime) / PULL_UP.over);
    const s = this.stage, a = this.level * this.level * (3 - 2 * this.level) * this.size;
    // The arms: up over the head at first, down past the shoulders as the body rises, pressed back as it comes over.
    const reach = 1 - smooth((s - 0.25) / 0.85);
    t.amount = a;
    t.armsUp = a * (PULL_UP.up * reach - PULL_UP.press * smooth(s - 1));
    t.armsOut = a * PULL_UP.out * reach;
    // In over the top, most as it comes up to it.
    t.chest = a * PULL_UP.lean * (smooth(s / 0.8) - 0.6 * smooth(s - 1));
    // The left knee comes up as the body rises, the right as it steps in.
    t.kneeLeft = a * PULL_UP.knee * Math.sin(Math.PI * Math.max(0, Math.min(1, s / 1.2)));
    t.kneeRight = a * PULL_UP.knee * 0.8 * Math.sin(Math.PI * Math.max(0, Math.min(1, (s - 0.9) / 1.1)));
    return t;
  }
}
