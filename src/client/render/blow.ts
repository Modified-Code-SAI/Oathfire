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

export class Blow {
  readonly turns: BlowTurns = { down: 0, ahead: 0, hips: 0, chest: 0 };
  /** Where the last one stood as this one began, so that a blow straight after another carries on from it. */
  private readonly from: BlowTurns = { down: 0, ahead: 0, hips: 0, chest: 0 };
  private t = 0;
  private length = 0;
  private side = 1;
  private strength = 0;

  /** Whether a blow is under way. */
  get active(): boolean {
    return this.length > 0;
  }

  /**
   * A blow begins, its move `length` seconds long, struck across to the left (`side` 1: the hips turn left into it)
   * or to the right (-1), with `strength` of the body in it (`blowStrength`).
   */
  start(length: number, side: 1 | -1, strength: number): void {
    Object.assign(this.from, this.turns);
    this.t = 0;
    this.length = Math.max(0.05, length);
    this.side = side;
    this.strength = Math.max(0, strength);
  }

  /** Lets go of the blow under way at once (the body falls, is thrown, leaves the ground). */
  stop(): void {
    this.length = 0;
    this.t = 0;
    Object.assign(this.turns, { down: 0, ahead: 0, hips: 0, chest: 0 });
    Object.assign(this.from, this.turns);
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
    const k = this.strength, side = this.side, from = this.from;
    // Wound up, landing and back: each of the three eased from the last.
    const wound = { down: 0, ahead: -BLOW.ahead * BLOW.back * k, hips: -side * BLOW.hips * BLOW.away * k, chest: -BLOW.chest * BLOW.back * k };
    const lands = { down: BLOW.down * k, ahead: BLOW.ahead * k, hips: side * BLOW.hips * k, chest: BLOW.chest * k };
    let a: BlowTurns, b: BlowTurns, w: number;
    if (s < BLOW.wound) {
      a = from;
      b = wound;
      w = smooth(s / BLOW.wound);
    } else if (s < BLOW.lands) {
      a = wound;
      b = lands;
      w = smooth((s - BLOW.wound) / (BLOW.lands - BLOW.wound));
    } else {
      a = lands;
      b = { down: 0, ahead: 0, hips: 0, chest: 0 };
      w = smooth((s - BLOW.lands) / (1 - BLOW.lands));
    }
    out.down = a.down + (b.down - a.down) * w;
    out.ahead = a.ahead + (b.ahead - a.ahead) * w;
    out.hips = a.hips + (b.hips - a.hips) * w;
    out.chest = a.chest + (b.chest - a.chest) * w;
    return out;
  }
}
