// How heavy the player's own arms are in the eye: what each hero holds, felt as the view is swung round, as the
// hero runs sideways and as they come down from a jump. The warrior's axe and tower shield and the templar's mace
// drag behind a quick turn and settle with a little swing past where they rest; the rogue's knives follow the eye
// almost at once. The bear's great head and shoulders lumber after it, and the cat is quickest of all. Running
// sideways, the arms trail a little behind and lean into the run.
//
// Picture only: where the arms are drawn, never where the hero aims or what the rules count.

import type { HeroId } from '../../sim/data';

/** How heavy each hero's arms are, by what they hold. 1 is a staff. */
export const HEFT: Record<HeroId, number> = {
  warrior: 1.35,
  templar: 1.3,
  pyromancer: 1,
  necromancer: 0.9,
  rogue: 0.7,
  druid: 0.9,
  cleric: 0.9,
  shaman: 1.1,
};

/** The druid's beasts, seen from behind their heads. */
const BEAST_HEFT: Record<string, number> = { bear: 1.8, cat: 0.65 };

/** How heavy the arms are of a hero, or of the beast they have become. */
export const heftOf = (heroId: HeroId, form: string): number => BEAST_HEFT[form] ?? HEFT[heroId];

export const ARMS = {
  /** Metres the arms lag behind a turn for each pixel the mouse moves in a sixtieth of a second, and the most. */
  lag: 0.00035,
  lagMostX: 0.045,
  lagMostY: 0.04,
  /** The spring that brings them back behind the eye, for arms of ordinary heft. */
  stiffness: 120,
  damping: 16,
  /** The least damping, against the spring's pace, that the heaviest arms come back with: a swing past, never a wobble. */
  swing: 0.5,
  /** A full run: metres a second. */
  run: 6.4,
  /** Metres the arms trail a sideways run, and degrees they lean into it, at a full run for ordinary heft. */
  trail: 0.012,
  lean: 2.4,
  /** How quickly they take up a sideways run, for ordinary heft: a share of the way each second. */
  leanRate: 7,
  /** How hard a landing pushes them down, by the speed of the fall, and the most, for ordinary heft. */
  land: 0.16,
  landMost: 2.2,
} as const;

/** The feel of arms of a heft: how far they lag, how quickly and how firmly they come back, how they trail and land. */
export interface ArmsFeel {
  /** Metres of lag for each pixel of turn, and how much further they may go than ordinary arms. */
  lag: number;
  most: number;
  stiffness: number;
  damping: number;
  trail: number;
  /** Degrees. */
  lean: number;
  leanRate: number;
  /** How hard a landing is felt, against ordinary arms. */
  land: number;
}

/**
 * Heavier arms lag further, come back more slowly and swing a little past on the way; lighter ones are quick and
 * firm. The spring's pace falls as the weight grows, and so does its damping against that pace, down to `swing`;
 * the lightest are held from swinging past at all.
 */
export const armsOf = (weight: number): ArmsFeel => {
  const pace = Math.sqrt(ARMS.stiffness) / weight;
  const hold = Math.min(1, Math.max(ARMS.swing, (ARMS.damping / (2 * Math.sqrt(ARMS.stiffness))) / Math.pow(weight, 0.9)));
  return {
    lag: ARMS.lag * Math.pow(weight, 1.5),
    most: weight,
    stiffness: pace * pace,
    damping: 2 * hold * pace,
    trail: ARMS.trail * weight,
  lean: ARMS.lean * weight,
    leanRate: ARMS.leanRate / Math.sqrt(weight),
    land: Math.pow(weight, 0.8),
  };
};

/**
 * One frame of a value chasing a target on a damped spring: `s.x` is the value, `s.v` how fast it is moving. Gives
 * the new value.
 */
export const chase = (s: { x: number; v: number }, dt: number, target: number, stiffness: number, damping: number): number => {
  // Two half steps keep it stable when a frame runs long.
  const h = dt / 2;
  for (let i = 0; i < 2; i++) {
    s.v += ((target - s.x) * stiffness - s.v * damping) * h;
    s.x += s.v * h;
  }
  return s.x;
};

/** A value that chases a target with a damped spring, whose stiffness may change from one step to the next. */
class Chase {
  x = 0;
  v = 0;
  step(dt: number, target: number, stiffness: number, damping: number): number {
    return chase(this, dt, target, stiffness, damping);
  }
}

const DEG = Math.PI / 180;

export class Heft {
  /** Metres the arms lag to the side and up or down behind the turning eye. */
  swayX = 0;
  swayY = 0;
  /** Metres they trail a sideways run, and radians they lean into it. */
  slide = 0;
  lean = 0;
  private readonly x = new Chase();
  private readonly y = new Chase();
  /** How far into a sideways run the arms are, -1 (left) to 1 (right), eased. */
  private side = 0;
  private feel = armsOf(1);
  private weight = 1;

  /**
   * Steps the arms on by one frame, for a turn of `lookDx` and `lookDy` pixels a sixtieth of a second, a run of
   * `strafe` metres a second to the right (less than nought: to the left), with arms of `weight`.
   */
  step(dt: number, weight: number, lookDx: number, lookDy: number, strafe: number): void {
    if (weight !== this.weight) {
      this.weight = weight;
      this.feel = armsOf(weight);
    }
    const f = this.feel;
    const mostX = ARMS.lagMostX * f.most, mostY = ARMS.lagMostY * f.most;
    this.swayX = this.x.step(dt, Math.min(mostX, Math.max(-mostX, -lookDx * f.lag)), f.stiffness, f.damping);
    this.swayY = this.y.step(dt, Math.min(mostY, Math.max(-mostY, lookDy * f.lag)), f.stiffness, f.damping);
    const side = Math.min(1, Math.max(-1, strafe / ARMS.run));
    this.side += (side - this.side) * Math.min(1, dt * f.leanRate);
    // Running right, the arms are left behind to the left and lean over to the right.
    this.slide = -this.side * f.trail;
    this.lean = -this.side * f.lean * DEG;
  }

  /** How hard a landing at `speed` metres a second pushes the arms down: the push for the landing spring. */
  land(speed: number): number {
    return Math.min(ARMS.landMost * this.feel.land, speed * ARMS.land * this.feel.land);
  }
}
