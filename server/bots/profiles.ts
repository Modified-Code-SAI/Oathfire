// What a bot needs to know about a hero to fight with it sensibly.
//
// A hero with no entry here gets the default, which suits a ranged caster.
// When a new hero joins the roster, give it a line: above all a melee hero
// needs a short `range` and `keepAt` so its bot closes in instead of hanging back.

import { PYROMANCER } from '../../src/sim/data';

export interface BotProfile {
  /** Furthest the main attack is worth using from, in metres. */
  range: number;
  /** The distance the bot tries to hold from its target. */
  keepAt: number;
  /** Speed of the main attack, for aiming ahead of a moving target. Infinity for an instant hit. */
  shotSpeed: number;
  /** Seconds the second attack is held before release. 0 for a tap. */
  altHold: number;
  /** Shortest and longest distance the second attack is used from. */
  altRange: readonly [number, number];
  /** The Q ability is used when an enemy is within this many metres. 0 for never. */
  qWithin: number;
  /** The F ability is used to close in when the target is further than this. 0 for never. */
  fBeyond: number;
  /** Furthest the ultimate is used from. */
  ultRange: number;
}

const DEFAULT: BotProfile = {
  range: 45,
  keepAt: 13,
  shotSpeed: 60,
  altHold: 0.5,
  altRange: [6, 45],
  qWithin: 5,
  fBeyond: 22,
  ultRange: 35,
};

const PROFILES: Record<string, BotProfile> = {
  [PYROMANCER.id]: {
    range: 55,
    keepAt: 14,
    shotSpeed: PYROMANCER.cinderBolt.speed,
    altHold: PYROMANCER.flameLance.chargeTime * 0.8,
    altRange: [7, PYROMANCER.flameLance.range * 0.8],
    qWithin: PYROMANCER.frostRing.radius - 1,
    fBeyond: 22,
    ultRange: PYROMANCER.cinderfall.range - 6,
  },
};

export const profileFor = (heroId: string): BotProfile => PROFILES[heroId] ?? DEFAULT;
