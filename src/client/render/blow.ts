// Swings and throws carry the whole body.
//
// A hero's swing or throw moved only the arms and the chest: the hips and legs went on with whatever they were doing,
// so a templar's mace came down, or a warrior's hatchet left the hand, from a body standing as still as a post. Now
// each one is thrown from the ground up:
//   - winding up, the weight rocks back a little and the hips turn away from the blow;
//   - as it lands, the hips drop and the weight goes forward over the front foot, the hips turn into the blow and the
//     chest bends over it;
//   - then it all comes back, by the end of the move.
// The feet stay where they stand (footIk.ts `Feet.lunge`), so the knees bend and the back leg stretches. A heavy hero
// puts more of the body into it than a light one; one running puts less, and one in the air none.

/**
 * When it winds up and when the blow lands, as shares of the move's length (moves.ts: a swing or a throw is wound
 * at 0.08 s and lands from 0.16 to 0.27 s of 0.56 s). How far the hips drop and the weight goes forward as it lands,
 * in metres, and back as it winds up, as a share of that; how far the hips turn into the blow, and away from it
 * winding up as a share of that; how far the chest bends over it, and back winding up. A hero of `heft` 1.3 (heft.ts)
 * puts all of it in, others by their heft from `least` to `most` of it; one running at full pace keeps `running` of it.
 * A move quicker than `slow` seconds puts less in, and one of `quick` or less none (`blowPace`).
 */
export const BLOW = {
  wound: 0.15,
  lands: 0.44,
  down: 0.075,
  ahead: 0.12,
  back: 0.3,
  hips: 0.3,
  away: 0.5,
  chest: 0.16,
  heft: 1.3,
  least: 0.5,
  most: 1.1,
  running: 0.55,
  quick: 0.2,
  slow: 0.42,
};

/**
 * How much of a blow shows for a move `length` seconds long: all of it for a move of `BLOW.slow` or longer, none for
 * one of `BLOW.quick` or shorter. A templar flinging hammers six times a second would bob up and down with every one;
 * blows that quick are thrown from the arm.
 */
export const blowPace = (length: number): number => {
  const c = Math.max(0, Math.min(1, (length - BLOW.quick) / (BLOW.slow - BLOW.quick)));
  return c * c * (3 - 2 * c);
};

/** What to lay over the body this frame: metres, and radians signed as the rig's own. */
export interface BlowTurns {
  /** How far the hips are lowered, and the body moved forward (negative: back). */
  down: number;
  ahead: number;
  /** The hips turned to the left (negative: right). */
  hips: number;
  /** The chest bent forward (negative: back). */
  chest: number;
}

/** How much of the body a hero of `heft` puts into a blow, running at `pace` (0 standing, 1 full pace). */
export const blowStrength = (heft: number, pace: number): number => {
  const own = Math.max(BLOW.least, Math.min(BLOW.most, heft / BLOW.heft));
  return own * (1 - (1 - BLOW.running) * Math.max(0, Math.min(1, pace)));
};

const smooth = (x: number): number => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
};

/** A moment of a body's move: how far through it (0 to 1), and the turns it reaches there; any left out are none. */
export type BlowKey = { at: number } & Partial<BlowTurns>;

const NONE: BlowTurns = { down: 0, ahead: 0, hips: 0, chest: 0 };

/** The moments of a swing or a throw struck across to the left (`side` 1) or the right (-1), at full strength. */
export const swingKeys = (side: 1 | -1): BlowKey[] => [
  { at: BLOW.wound, ahead: -BLOW.ahead * BLOW.back, hips: -side * BLOW.hips * BLOW.away, chest: -BLOW.chest * BLOW.back },
  { at: BLOW.lands, down: BLOW.down, ahead: BLOW.ahead, hips: side * BLOW.hips, chest: BLOW.chest },
  { at: 1 },
];

export class Blow {
  readonly turns: BlowTurns = { ...NONE };
  /** Where the last one stood as this one began, so that a move straight after another carries on from it. */
  private readonly from: BlowTurns = { ...NONE };
  private t = 0;
  private length = 0;
  private keys: readonly BlowKey[] = [];
  private strength = 0;

  /** Whether a move is under way. */
  get active(): boolean {
    return this.length > 0;
  }

  /**
   * A blow begins, its move `length` seconds long, struck across to the left (`side` 1: the hips turn left into it)
   * or to the right (-1), with `strength` of the body in it (`blowStrength`).
   */
  start(length: number, side: 1 | -1, strength: number): void {
    this.play(length, swingKeys(side), strength);
  }

  /**
   * Any move of the hips and legs `length` seconds long, through `keys` (in order, the last at 1) at `strength`
   * of their size. Before its first moment it eases from wherever the last move left the body.
   */
  play(length: number, keys: readonly BlowKey[], strength: number): void {
    Object.assign(this.from, this.turns);
    this.t = 0;
    this.length = Math.max(0.05, length);
    this.keys = keys;
    this.strength = Math.max(0, strength);
  }

  /** Lets go of the move under way at once (the body falls, is thrown, leaves the ground). */
  stop(): void {
    this.length = 0;
    this.t = 0;
    Object.assign(this.turns, NONE);
    Object.assign(this.from, NONE);
  }

  /** Moves on by `dt` seconds. */
  step(dt: number): BlowTurns {
    const out = this.turns;
    if (this.length <= 0) return out;
    this.t += dt;
    const s = this.t / this.length;
    if (s >= 1) {
      this.stop();
      return out;
    }
    // Between the moment last passed (or where it began) and the next, eased.
    const keys = this.keys, k = this.strength;
    let i = 0;
    while (i < keys.length && keys[i]!.at <= s) i++;
    const next = keys[i] ?? { at: 1 };
    const last = i > 0 ? keys[i - 1]! : null;
    const at0 = last ? last.at : 0;
    const span = next.at - at0;
    const w = span > 1e-6 ? smooth((s - at0) / span) : 1;
    for (const name of ['down', 'ahead', 'hips', 'chest'] as const) {
      const a = last ? (last[name] ?? 0) * k : this.from[name];
      const b = (next[name] ?? 0) * k;
      out[name] = a + (b - a) * w;
    }
    return out;
  }
}
