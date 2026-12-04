// How the player's own hero walks, in the eye: the dip at each footfall, the lean from one foot onto the other, and
// the weight of coming down from a jump. Each hero by the weight of their tread: the warrior and the templar in
// plate take long, heavy strides and come down hard; the rogue goes light and quick, and lands soft. The bear
// lumbers and the cat patters.
//
// The eye counts the player's own footfalls, and the steps are heard as it does, so that every footfall is heard
// at the bottom of the eye's dip. Picture and sound only: it reads where the hero is going, and moves nothing.

import type { HeroId } from '../../sim/data';
import type { Unit } from '../../sim/types';

/** How heavy each hero's tread is. 1 is ordinary. Heard in their steps, their landings and their fall, and felt in the player's own. */
export const TREAD: Record<HeroId, number> = {
  warrior: 1.25,
  templar: 1.2,
  pyromancer: 1,
  necromancer: 1,
  rogue: 0.8,
  druid: 0.95,
  cleric: 0.95,
  shaman: 1,
};

/** How heavy a walker's tread is: a hero's own, or that of the beast they have become, or a summoned thing's. */
export const treadOf = (u: Unit): number => {
  if (u.summon) return u.summon.kind === 'ossuaryGiant' ? 2.2 : u.summon.kind === 'boneThane' ? 1.4 : 0.8;
  if (!u.hero) return 1;
  if (u.hero.stance === 'bear') return 1.8;
  if (u.hero.stance === 'cat') return 0.6;
  return TREAD[u.hero.heroId];
};

export const GAIT = {
  /** How quickly the eye strides, in radians a second, with a footfall every half turn: at a standstill and for each metre a second. */
  rate: 4.2,
  perSpeed: 1.05,
  /** Metres the eye dips at a footfall for an ordinary tread at a full run. */
  dip: 0.016,
  /** Degrees the view leans onto each foot in turn, for an ordinary tread. Follows the screen shake setting. */
  sway: 0.3,
  /** How the eye is pushed down on landing, by the speed of the fall, and the most it is pushed. */
  land: 0.19,
  landMost: 2.6,
  /** Metres the landing moves the eye for each unit of push. */
  landDepth: 0.11,
  /** A heavy tread coming down hard is felt as a jolt: from this speed of fall, so much for each metre a second, up to the most. */
  thudFrom: 6,
  thud: 0.015,
  thudMost: 0.14,
  /** Below this share of a full run, the hero is standing, and the stride starts afresh next time. */
  still: 0.05,
} as const;

/** The stride of a tread of this weight: how much quicker or slower than an ordinary one. Heavy feet take fewer, longer strides. */
export const paceOf = (weight: number): number => Math.pow(weight, -0.6);
/** How deep the eye dips at each footfall, against an ordinary tread. */
export const depthOf = (weight: number): number => Math.pow(weight, 1.5);
/**
 * How sharply a footfall lands, from 0 to 1. A sharp one turns the eye at the bottom of its dip at once, as a heavy
 * foot planted; a soft one rolls through it, as a light foot does.
 */
export const plantOf = (weight: number): number => Math.min(1, Math.max(0, (weight - 0.7) / 0.6));
/** How far the view leans from foot to foot, against an ordinary tread. */
export const swayOf = (weight: number): number => weight * weight;
/** How hard a landing pushes the eye down, against an ordinary tread. */
export const landingOf = (weight: number): number => Math.pow(weight, 0.8);

/** Where the stride starts from a standstill: two thirds of a step before the first footfall. */
const START = Math.PI * 0.35;

/** A value that chases zero with a damped spring; kicks make it bounce. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(dt: number): number {
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      this.v += (-this.x * this.stiffness - this.v * this.damping) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

export class Gait {
  /** Metres the eye is to be moved up (down, when less than nought) this frame. */
  lift = 0;
  /** Radians the view leans this frame, before the screen shake setting. */
  roll = 0;
  /** Footfalls counted since the start: a foot comes down each time the stride passes a half turn. */
  steps = 0;
  /** How far through the stride, in radians: a footfall at each half turn. */
  private phase = START;
  /** How much of a full run's stride the eye is taking, eased. */
  private amount = 0;
  private readonly landing = new Spring(150, 15);

  /**
   * Steps the stride on by one frame, for a hero going `speed` metres a second out of a full run of `top`, on the
   * ground or not, with a tread of `weight`. True when a foot has come down this frame.
   */
  step(dt: number, speed: number, top: number, grounded: boolean, weight: number): boolean {
    const moving = grounded ? Math.min(1, speed / top) : 0;
    this.amount += (moving - this.amount) * Math.min(1, dt * 8);
    let down = false;
    if (moving > GAIT.still) {
      const before = Math.floor(this.phase / Math.PI);
      this.phase += dt * (GAIT.rate + speed * GAIT.perSpeed) * paceOf(weight);
      down = Math.floor(this.phase / Math.PI) > before;
      if (down) this.steps++;
      // Kept small, so that it never loses its place over a long run.
      if (this.phase > Math.PI * 64) this.phase -= Math.PI * 64;
    } else if (this.amount < 0.02) {
      this.phase = START;
    }
    // At a footfall the eye is at the bottom of its dip; between them, at the top. A heavy foot turns it there at
    // once, a light one rolls through.
    const s = Math.abs(Math.sin(this.phase));
    const plant = plantOf(weight);
    const shape = (1 - s) * plant + (1 - s * s) * (1 - plant);
    const bob = -shape * GAIT.dip * depthOf(weight) * this.amount;
    this.lift = bob + this.landing.step(dt) * GAIT.landDepth;
    // Onto the left foot and then the right: one lean each way to every two footfalls.
    this.roll = Math.cos(this.phase) * GAIT.sway * swayOf(weight) * this.amount * (Math.PI / 180);
    return down;
  }

  /** Down from a jump or a fall at `speed` metres a second. Gives back the jolt a heavy tread comes down with, if any. */
  land(speed: number, weight: number): number {
    const felt = landingOf(weight);
    this.landing.v -= Math.min(GAIT.landMost * felt, speed * GAIT.land * felt);
    const heavy = Math.max(0, weight - 1) * 4;
    return Math.min(GAIT.thudMost, heavy * Math.max(0, speed - GAIT.thudFrom) * GAIT.thud);
  }
}
