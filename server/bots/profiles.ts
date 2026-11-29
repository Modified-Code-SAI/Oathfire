// What a bot needs to know about a hero to fight with it sensibly.
//
// A profile says how far the hero likes to stand from an enemy, and for each
// ability button, when it is worth pressing and what to point at first. The
// bot's brain does the rest, the same way for every hero. A hero with no entry
// here gets the default, which suits a ranged caster who only uses left mouse.
//
// When a hero joins the roster or its kit changes, this is the only bot file
// that needs touching. Every distance is read from the hero's own numbers, so
// a balance change carries over by itself.

import { CLERIC, DRUID, NECROMANCER, PYROMANCER, ROGUE, SHAMAN, TEMPLAR, WARRIOR } from '../../src/sim/data';

export type BotSlot = 'alt' | 'q' | 'f' | 'ult';

/** The moment an ability is for. */
export type When =
  /** An enemy is in view, between `near` and `far` metres away. */
  | 'enemy'
  /** The bot has just been hit, and an enemy is in view between `near` and `far`. */
  | 'underFire'
  /** The bot's own health is below `below` and there has been fighting lately. */
  | 'hurt'
  /** A teammate in view within `far` metres has health below `below`. */
  | 'allyHurt';

/** What to point at before pressing. `none` presses at once, wherever the bot is looking. */
export type Aim = 'enemy' | 'enemyFeet' | 'ownFeet' | 'ally' | 'allyFeet' | 'none';

export interface AbilityUse {
  when: When;
  near?: number;
  far?: number;
  /** A share of full health, 0 to 1. */
  below?: number;
  aim: Aim;
  /** Seconds to keep the button down. Left out, it is tapped. */
  hold?: number;
  /** Keep holding a little longer until the aim is on the enemy, then let go. For a shot that fires on release. */
  releaseOnTarget?: boolean;
  /** Chance each tick of using it once the moment is right. Left out, it is used at once. */
  chance?: number;
  /** Seconds before the button is considered again: shortest and longest. */
  rest?: readonly [number, number];
}

export interface BotProfile {
  /** Furthest the main attack is worth using from, in metres. */
  range: number;
  /** The distance the bot tries to hold from its target. */
  keepAt: number;
  /** Speed of the main attack, for aiming ahead of a moving target. Infinity for an instant hit. */
  shotSpeed: number;
  /** How hard the main attack is pulled down in flight, and how far above the crosshair it leaves, for aiming a lobbed shot. */
  shotGravity?: number;
  shotLoftDegrees?: number;
  /** The main attack is a swing: get right up close and do not bother with fine aim. */
  melee?: boolean;
  /** For each button, the moments it is used, most important first. */
  uses: Partial<Record<BotSlot, readonly AbilityUse[]>>;
  /** Changes while the hero is in a named stance (a druid's cat form, say). */
  stances?: Record<string, Partial<BotProfile>>;
}

const DEFAULT: BotProfile = { range: 45, keepAt: 13, shotSpeed: 60, uses: {} };

/** How far a projectile gets before it fades. */
const reach = (shot: { speed: number; lifetime: number }): number => shot.speed * shot.lifetime;

const PROFILES: Record<string, BotProfile> = {
  // A wall with an axe: walks in behind the shield, roars and charges up close.
  [WARRIOR.id]: {
    range: 30,
    keepAt: 7,
    shotSpeed: WARRIOR.hurledAxe.speed,
    shotGravity: WARRIOR.hurledAxe.gravity,
    shotLoftDegrees: WARRIOR.hurledAxe.loftDegrees,
    uses: {
      alt: [{ when: 'underFire', near: 9, far: 60, aim: 'enemy', hold: 1.4, rest: [1.5, 3] }],
      q: [{ when: 'enemy', far: WARRIOR.rallyingRoar.radius - 1.5, aim: 'none' }],
      f: [{ when: 'enemy', near: 4, far: WARRIOR.bullRush.speed * WARRIOR.bullRush.duration - 1, aim: 'enemy', chance: 0.08 }],
      ult: [{ when: 'enemy', near: 5, far: WARRIOR.avalanche.range - 2, aim: 'enemyFeet', chance: 0.05 }],
    },
  },

  // Holds the middle: a wall of light when shot at, blessed ground when crowded or hurt.
  [TEMPLAR.id]: {
    range: Math.min(60, reach(TEMPLAR.sunhammer)),
    keepAt: 11,
    shotSpeed: TEMPLAR.sunhammer.speed,
    uses: {
      alt: [{ when: 'underFire', near: TEMPLAR.lightwall.placeDistance * 2, far: 60, aim: 'enemy', rest: [2, 4] }],
      q: [
        { when: 'enemy', far: TEMPLAR.sunward.radius - 1, aim: 'none' },
        { when: 'hurt', below: 0.6, aim: 'none' },
      ],
      f: [{ when: 'hurt', below: 0.35, aim: 'none', chance: 0.1 }],
      ult: [{ when: 'hurt', below: 0.4, aim: 'none' }],
    },
  },

  // Fights from range: bolts, a charged lance, a ring of frost for anyone who gets close.
  [PYROMANCER.id]: {
    range: 55,
    keepAt: 14,
    shotSpeed: PYROMANCER.cinderBolt.speed,
    uses: {
      alt: [
        {
          when: 'enemy',
          near: 7,
          far: PYROMANCER.flameLance.range * 0.8,
          aim: 'enemy',
          hold: PYROMANCER.flameLance.chargeTime * 0.8,
          releaseOnTarget: true,
          rest: [1, 4],
        },
      ],
      q: [{ when: 'enemy', far: PYROMANCER.frostRing.radius - 1, aim: 'none' }],
      f: [{ when: 'enemy', near: 22, far: 70, aim: 'enemy', chance: 0.03 }],
      // This one asks for a spot first. The brain steadies on the ground and confirms.
      ult: [{ when: 'enemy', far: PYROMANCER.cinderfall.range - 6, aim: 'none', chance: 0.05 }],
    },
  },

  // Sends the dead in first, drains whoever comes close, turns to mist when it goes wrong.
  [NECROMANCER.id]: {
    range: Math.min(60, reach(NECROMANCER.marrowLance)),
    keepAt: 10,
    shotSpeed: NECROMANCER.marrowLance.speed,
    uses: {
      alt: [
        {
          when: 'enemy',
          far: NECROMANCER.witheringGrasp.range - 1.5,
          aim: 'enemy',
          hold: NECROMANCER.witheringGrasp.maxDuration * 0.85,
          rest: [0.5, 1.5],
        },
      ],
      q: [{ when: 'enemy', far: NECROMANCER.raiseThralls.sightRange - 4, aim: 'enemy' }],
      f: [{ when: 'hurt', below: 0.35, aim: 'none' }],
      ult: [{ when: 'enemy', near: 3, far: 16, aim: 'enemy', chance: 0.05 }],
    },
  },

  // Gets close and stays moving: knives, a fan of blades at arm's length, a mark for the kill.
  [ROGUE.id]: {
    range: ROGUE.throwingKnives.farRange - 2,
    keepAt: 8,
    shotSpeed: ROGUE.throwingKnives.speed,
    uses: {
      alt: [{ when: 'enemy', far: 9, aim: 'enemy', rest: [0.5, 1.5] }],
      q: [
        { when: 'hurt', below: 0.4, aim: 'none' },
        { when: 'enemy', near: 14, far: 60, aim: 'none', chance: 0.02 },
      ],
      f: [{ when: 'enemy', near: 12, far: ROGUE.duskstep.range + 9, aim: 'enemy', chance: 0.03 }],
      ult: [{ when: 'enemy', far: ROGUE.killingMark.range - 15, aim: 'enemy', chance: 0.05 }],
    },
  },

  // Darts from a distance, then in on four legs: the cat to close, the bear to brawl.
  [DRUID.id]: {
    range: 45,
    keepAt: 9,
    shotSpeed: DRUID.thornVolley.speed,
    uses: {
      alt: [{ when: 'hurt', below: 0.75, aim: 'none' }],
      q: [{ when: 'enemy', near: 2, far: DRUID.snaringRoots.length - 3, aim: 'enemy', chance: 0.2 }],
      f: [{ when: 'enemy', near: 5, far: 14, aim: 'enemy', chance: 0.04 }],
      ult: [{ when: 'enemy', far: 9, aim: 'none', chance: 0.05 }],
    },
    stances: {
      // F again would end the form early, so the cat never presses it.
      cat: {
        range: DRUID.direCat.clawReach - 0.3,
        keepAt: 1.4,
        shotSpeed: Infinity,
        melee: true,
        uses: {
          alt: [{ when: 'hurt', below: 0.75, aim: 'none' }],
          ult: [{ when: 'enemy', far: 6, aim: 'none', chance: 0.05 }],
        },
      },
      bear: {
        range: DRUID.elderbear.swipeReach - 0.3,
        keepAt: 1.8,
        shotSpeed: Infinity,
        melee: true,
        uses: { alt: [{ when: 'hurt', below: 0.75, aim: 'none' }] },
      },
    },
  },

  // Keeps the team standing: heals whoever is hurt before going back to throwing light.
  [CLERIC.id]: {
    range: 55,
    keepAt: 15,
    shotSpeed: CLERIC.rebuke.speed,
    uses: {
      alt: [{ when: 'allyHurt', below: 0.8, far: CLERIC.mendingLight.range - 2, aim: 'ally', rest: [0.1, 0.3] }],
      q: [
        { when: 'allyHurt', below: 0.6, far: CLERIC.vigil.range - 2, aim: 'allyFeet' },
        { when: 'hurt', below: 0.6, aim: 'ownFeet' },
      ],
      f: [
        { when: 'allyHurt', below: 0.45, near: 8, far: CLERIC.wingedVow.range - 2, aim: 'ally' },
        { when: 'hurt', below: 0.3, aim: 'none' },
      ],
      ult: [
        { when: 'allyHurt', below: 0.4, far: CLERIC.chorusOfDawn.range - 5, aim: 'none' },
        { when: 'hurt', below: 0.4, aim: 'none' },
      ],
    },
  },

  // Plants totems where the fight is: healing when someone is hurt, stone when shot at, storm on the enemy.
  [SHAMAN.id]: {
    range: Math.min(60, reach(SHAMAN.skyfork)),
    keepAt: 13,
    shotSpeed: SHAMAN.skyfork.speed,
    uses: {
      alt: [
        { when: 'hurt', below: 0.75, aim: 'ownFeet' },
        { when: 'allyHurt', below: 0.7, far: SHAMAN.wellspringTotem.range - 1, aim: 'allyFeet' },
      ],
      q: [{ when: 'underFire', far: 60, aim: 'ownFeet' }],
      f: [{ when: 'hurt', below: 0.35, aim: 'none', chance: 0.1 }],
      ult: [{ when: 'enemy', far: SHAMAN.thunderhead.range - 2, aim: 'enemyFeet', chance: 0.05 }],
    },
  },
};

/** The profile for a hero, as it stands in `stance` (its usual one if left out). */
export const profileFor = (heroId: string, stance = ''): BotProfile => {
  const base = PROFILES[heroId] ?? DEFAULT;
  const change = stance ? base.stances?.[stance] : undefined;
  return change ? { ...base, ...change } : base;
};

/** True if a hero has a profile of its own rather than the default. */
export const hasProfile = (heroId: string): boolean => heroId in PROFILES;
