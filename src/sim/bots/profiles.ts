// What a bot needs to know about a hero to fight with it sensibly.
//
// A profile says how far the hero likes to stand from an enemy, and for each
// ability button, when it is worth pressing and what to point at first. The
// bot's brain does the rest, the same way for every hero. A hero with no entry
// here gets the default, which suits a ranged caster who only uses left mouse.
//
// A hero's buttons can carry other forms, chosen in a build. A form that plays
// differently from the standard one has an entry in FORMS, which says what
// changes for the bot when that form is on the button.
//
// When a hero joins the roster or its kit changes, this is the only bot file
// that needs touching. Every distance is read from the hero's own numbers, so
// a balance change carries over by itself.

import {
  ABILITY_SLOTS,
  type Build,
  CLERIC,
  DRUID,
  HERO_DATA,
  type HeroId,
  NECROMANCER,
  PYROMANCER,
  ROGUE,
  SHAMAN,
  STANDARD_BUILD,
  TEMPLAR,
  WARRIOR,
  formOf,
  formsOf,
} from '../data';

export type BotSlot = 'alt' | 'q' | 'f' | 'ult';

/** The moment an ability is for. */
type When =
  /** An enemy is in view, between `near` and `far` metres away. */
  | 'enemy'
  /** The bot has just been hit, and an enemy is in view between `near` and `far`. */
  | 'underFire'
  /** The bot's own health is below `below` and there has been fighting lately. */
  | 'hurt'
  /** A teammate in view within `far` metres has health below `below`. */
  | 'allyHurt';

/** What to point at before pressing. `none` presses at once, wherever the bot is looking. */
type Aim = 'enemy' | 'enemyFeet' | 'ownFeet' | 'ally' | 'allyFeet' | 'none';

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
  /**
   * For an ultimate that catches everyone in an area: kept back until at least `count` enemy heroes stand
   * within `radius` metres of the enemy it is aimed at (or of the bot itself, `around: 'self'`). A bot that
   * has waited a good while uses it on whoever comes.
   */
  crowd?: { readonly count: number; readonly radius: number; readonly around?: 'self' };
  /**
   * For an ultimate used when teammates are hurt: kept back until this many are hurt below `below` (the bot
   * itself counting). A bot that has waited a good while uses it for one.
   */
  allies?: number;
  /**
   * For a form that takes the bot into claws' reach of the other team: used only with its own health and shields at
   * `fresh` or more, on an enemy below `prey`, or one with no friend of theirs within `alone` metres. A bot below
   * the brain's `CAT.minSkill` goes in whenever.
   */
  dive?: { readonly fresh: number; readonly prey: number; readonly alone: number };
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
  /** The main attack comes down on the ground a moment after it is called: point at the target's feet, a little ahead of them. */
  groundShot?: boolean;
  /** The main attack goes off once for each click, not while held: seconds between the bot's clicks. */
  clickEvery?: number;
  /** For each button, the moments it is used, most important first. */
  uses: Partial<Record<BotSlot, readonly AbilityUse[]>>;
  /** Changes while the hero is in a named stance (a druid's cat form, say). */
  stances?: Record<string, Partial<BotProfile>>;
}

const DEFAULT: BotProfile = { range: 45, keepAt: 13, shotSpeed: 60, uses: {} };

/** How far a projectile gets before it fades. */
const reach = (shot: { speed: number; lifetime: number }): number => shot.speed * shot.lifetime;

/** When a druid goes in as the cat: fresh, at someone nearly beaten or standing apart (`AbilityUse.dive`). */
const CAT_DIVE = { fresh: 0.75, prey: 0.6, alone: 10 } as const;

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
      ult: [{ when: 'enemy', near: 5, far: WARRIOR.avalanche.range - 2, aim: 'enemyFeet', chance: 0.05, crowd: { count: 2, radius: WARRIOR.avalanche.radius - 1 } }],
    },
  },

  // Holds the middle: a wall of light when shot at, blessed ground when crowded or hurt, and a burst of light
  // for whoever gets too close. Her hammer comes down on whoever she is looking at, so there is no aiming ahead.
  [TEMPLAR.id]: {
    range: Math.min(60, TEMPLAR.sunhammer.range),
    keepAt: 11,
    shotSpeed: Infinity,
    // A hammer a click, at about the pace a player keeps up in a fight.
    clickEvery: 0.2,
    uses: {
      alt: [{ when: 'underFire', near: TEMPLAR.lightwall.placeDistance * 2, far: 60, aim: 'enemy', rest: [2, 4] }],
      q: [
        { when: 'enemy', far: TEMPLAR.sunward.radius - 1, aim: 'none' },
        { when: 'hurt', below: 0.6, aim: 'none' },
      ],
      f: [{ when: 'enemy', far: TEMPLAR.radiantRebuff.reach - 2, aim: 'enemy' }],
      // A dome for the team: kept for when several are hurt around her, or she is in trouble herself.
      ult: [
        { when: 'allyHurt', below: 0.5, far: TEMPLAR.aegis.radius - 1.5, aim: 'none', allies: 2 },
        { when: 'hurt', below: 0.4, aim: 'none' },
      ],
    },
  },

  // Fights from range: bolts, and for anyone who gets close a gout of flame and a ring of frost.
  [PYROMANCER.id]: {
    range: 55,
    keepAt: 14,
    shotSpeed: PYROMANCER.cinderBolt.speed,
    uses: {
      // Held on the enemy for most of its fuel, then left to fill again.
      alt: [{ when: 'enemy', far: PYROMANCER.kilnbreath.range - 2, aim: 'enemy', hold: PYROMANCER.kilnbreath.maxDuration * 0.8, rest: [2, 4] }],
      q: [{ when: 'enemy', far: PYROMANCER.frostRing.radius - 1, aim: 'none' }],
      f: [{ when: 'enemy', near: 22, far: 70, aim: 'enemy', chance: 0.03 }],
      // This one asks for a spot first. The brain steadies on the ground and confirms.
      ult: [{ when: 'enemy', far: PYROMANCER.cinderfall.range - 6, aim: 'none', chance: 0.05, crowd: { count: 2, radius: PYROMANCER.cinderfall.radius - 0.5 } }],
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
      ult: [{ when: 'enemy', near: 3, far: 16, aim: 'enemy', chance: 0.05, crowd: { count: 2, radius: 8 } }],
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
      f: [{ when: 'enemy', near: 5, far: 14, aim: 'enemy', chance: 0.04, dive: CAT_DIVE }],
      ult: [{ when: 'enemy', far: 9, aim: 'none', chance: 0.05, crowd: { count: 2, radius: 9, around: 'self' } }],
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
        { when: 'allyHurt', below: 0.5, far: CLERIC.shieldingVow.range - 2, aim: 'ally' },
        { when: 'hurt', below: 0.4, aim: 'none' },
      ],
      // Every friend in sight is healed: kept for when several are in trouble at once.
      ult: [
        { when: 'allyHurt', below: 0.5, far: CLERIC.chorusOfDawn.range - 5, aim: 'none', allies: 2 },
        { when: 'hurt', below: 0.3, aim: 'none' },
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
      ult: [{ when: 'enemy', far: SHAMAN.thunderhead.range - 2, aim: 'enemyFeet', chance: 0.05, crowd: { count: 2, radius: SHAMAN.thunderhead.auraRadius - 2 } }],
    },
  },
};

/** What changes for the bot when a button carries one of its other forms. */
interface FormChange {
  /** For a left-mouse form: how the main attack reaches and where to stand for it. */
  attack?: Pick<BotProfile, 'range' | 'keepAt' | 'shotSpeed' | 'shotGravity' | 'shotLoftDegrees' | 'melee' | 'groundShot' | 'clickEvery'>;
  /** For any other button: the moments this form is used, in place of the standard ones. */
  uses?: readonly AbilityUse[];
  /** For an ultimate that rides on the hero for a while: how the bot fights while it does. */
  riding?: Partial<BotProfile>;
}

/** The stance a bot plays in while an ultimate rides on its hero (`FormChange.riding`). */
export const RIDING = 'riding';

const FORMS: Record<string, Record<string, FormChange>> = {
  [WARRIOR.id]: {
    // Flies flat and not far: fight inside its reach.
    returningAxe: {
      attack: { range: WARRIOR.returningAxe.reach - 1.5, keepAt: 7, shotSpeed: WARRIOR.returningAxe.speed, shotGravity: 0, shotLoftDegrees: 0 },
    },
    // One press, then back to throwing axes from beside it.
    plantedShield: { uses: [{ when: 'underFire', near: 6, far: 60, aim: 'enemy', rest: [1, 2] }] },
    dreadRoar: { uses: [{ when: 'enemy', far: WARRIOR.dreadRoar.radius - 2, aim: 'none' }] },
    breakthrough: {
      uses: [{ when: 'enemy', near: 3, far: WARRIOR.breakthrough.speed * WARRIOR.breakthrough.duration - 1, aim: 'enemy', chance: 0.08 }],
    },
    // Made from where he stands, down the line to the enemy.
    riftcleave: { uses: [{ when: 'enemy', near: 2, far: WARRIOR.riftcleave.length - 3, aim: 'enemy', chance: 0.06 }] },
    // Quick and flat, and gone before the far end of a long lane.
    twinHatchets: {
      attack: {
        range: reach(WARRIOR.twinHatchets) * 0.65,
        keepAt: 8,
        shotSpeed: WARRIOR.twinHatchets.speed,
        shotGravity: WARRIOR.twinHatchets.gravity,
        shotLoftDegrees: WARRIOR.twinHatchets.loftDegrees,
      },
    },
    // One press when the blows start landing, and the axes keep flying.
    ironhide: { uses: [{ when: 'underFire', far: 60, aim: 'none', rest: [1, 2] }] },
    // For closing the ground between the team and an enemy who is still a way off.
    marchingRoar: { uses: [{ when: 'enemy', near: 11, far: 40, aim: 'none', chance: 0.05 }] },
    // Comes down about eleven metres ahead: worth it when someone is standing there.
    vaultingRush: { uses: [{ when: 'enemy', near: 8, far: 14, aim: 'enemy', chance: 0.08 }] },
    // Kept for when the fight turns against him or someone beside him.
    unbroken: {
      uses: [
        { when: 'hurt', below: 0.5, aim: 'none' },
        { when: 'allyHurt', below: 0.4, far: WARRIOR.unbroken.radius - 2, aim: 'none' },
      ],
    },
  },

  [PYROMANCER.id]: {
    // Only worth it close: walk in to where all three bolts land.
    sparkFan: { attack: { range: reach(PYROMANCER.sparkFan) * 0.45, keepAt: 10, shotSpeed: PYROMANCER.sparkFan.speed } },
    // Charged from a way off and let go on the enemy.
    flameLance: {
      uses: [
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
    },
    // Lobbed at an enemy's feet from a safe way off.
    thrownRing: { uses: [{ when: 'enemy', near: 5, far: 14, aim: 'enemyFeet', chance: 0.08 }] },
    // For when someone is on top of her: gone, and the spot she stood on burns.
    scorchedExit: { uses: [{ when: 'enemy', far: PYROMANCER.scorchedExit.radius - 0.5, aim: 'none', chance: 0.15 }] },
    // Asks for a spot first, as the meteor does.
    emberRain: { uses: [{ when: 'enemy', far: PYROMANCER.emberRain.range - 6, aim: 'none', chance: 0.05, crowd: { count: 2, radius: PYROMANCER.emberRain.radius - 1.5 } }] },
    // Slower in the air, so it is thrown from a little nearer.
    lingeringCinder: { attack: { range: 45, keepAt: 13, shotSpeed: PYROMANCER.lingeringCinder.speed } },
    // Charged and let go on the enemy, as the Scorchlance is. The glancing is left to luck.
    ricochetLance: {
      uses: [
        {
          when: 'enemy',
          near: 7,
          far: PYROMANCER.ricochetLance.range * 0.6,
          aim: 'enemy',
          hold: PYROMANCER.ricochetLance.chargeTime * 0.8,
          releaseOnTarget: true,
          rest: [1, 4],
        },
      ],
    },
    // Raised between her and whoever is shooting at her.
    rimewall: { uses: [{ when: 'underFire', near: PYROMANCER.rimewall.placeDistance * 2, far: 60, aim: 'enemy', rest: [2, 4] }] },
    // Toward a far enemy, as the standard step. The second step is taken if the moment still asks for it.
    doubleStep: { uses: [{ when: 'enemy', near: 18, far: 70, aim: 'enemy', chance: 0.03, rest: [0.2, 0.5] }] },
    // Asks for a spot first. Not from point blank, where she would only land where she stands.
    starfallRide: {
      uses: [{ when: 'enemy', near: 6, far: PYROMANCER.starfallRide.range - 4, aim: 'none', chance: 0.05, crowd: { count: 2, radius: PYROMANCER.starfallRide.radius - 0.5 } }],
    },
  },

  [TEMPLAR.id]: {
    // A slow star: thrown from nearer, where it still finds someone.
    noonstar: { attack: { range: 40, keepAt: 11, shotSpeed: TEMPLAR.noonstar.speed, clickEvery: undefined } },
    // No hammer thrown: she walks in and swings.
    tollingMace: { attack: { range: TEMPLAR.tollingMace.reach - 0.3, keepAt: 1.8, shotSpeed: Infinity, melee: true, clickEvery: undefined } },
    // On a hurt friend she can see, else on herself when the blows start landing.
    daymantle: {
      uses: [
        { when: 'allyHurt', below: 0.6, far: TEMPLAR.daymantle.range - 2, aim: 'ally' },
        { when: 'underFire', far: 60, aim: 'none', rest: [2, 4] },
      ],
    },
    // Set rolling toward whoever is shooting at her.
    rollingDawn: { uses: [{ when: 'underFire', near: TEMPLAR.rollingDawn.placeDistance * 2, far: 60, aim: 'enemy', rest: [2, 4] }] },
    // It goes where she goes, so it is worth starting a step before the enemy is inside it.
    pilgrimsHalo: {
      uses: [
        { when: 'enemy', far: TEMPLAR.pilgrimsHalo.radius + 2, aim: 'none' },
        { when: 'hurt', below: 0.6, aim: 'none' },
      ],
    },
    // No mending in this one: only for enemies who are in it.
    scouringLight: { uses: [{ when: 'enemy', far: TEMPLAR.scouringLight.radius - 1.5, aim: 'none' }] },
    steadfastLight: { uses: [{ when: 'hurt', below: 0.4, aim: 'none', chance: 0.1 }] },
    // A dash the way she is walking: for closing on an enemy who is still a way off.
    gildedWake: { uses: [{ when: 'enemy', near: 15, far: 45, aim: 'none', chance: 0.03 }] },
    // For the thick of it, or when it is going badly.
    suncrowned: {
      uses: [
        { when: 'hurt', below: 0.5, aim: 'none' },
        { when: 'enemy', far: 14, aim: 'none', chance: 0.03 },
      ],
    },
    curtainOfDay: {
      uses: [
        { when: 'underFire', near: TEMPLAR.curtainOfDay.placeDistance * 2, far: 60, aim: 'enemy' },
        { when: 'hurt', below: 0.4, aim: 'none' },
      ],
    },
  },

  [NECROMANCER.id]: {
    // A spray that is gone in a few steps: fight inside it.
    knucklebones: { attack: { range: reach(NECROMANCER.knucklebones) * 0.6, keepAt: 7, shotSpeed: NECROMANCER.knucklebones.speed } },
    // It finds its own way, so no aiming ahead: point at the quarry and let it go.
    corpseCandle: { attack: { range: NECROMANCER.corpseCandle.range - 5, keepAt: 12, shotSpeed: Infinity } },
    ribcage: { uses: [{ when: 'enemy', far: NECROMANCER.ribcage.range - 1.5, aim: 'enemy', rest: [0.5, 1.5] }] },
    brittleHex: { uses: [{ when: 'enemy', far: NECROMANCER.brittleHex.range - 2, aim: 'enemy', rest: [0.5, 1.5] }] },
    // They run a long way, but not for ever.
    charnelRush: { uses: [{ when: 'enemy', far: NECROMANCER.charnelRush.sightRange - 8, aim: 'enemy' }] },
    // A guard for when someone is coming.
    boneThane: { uses: [{ when: 'enemy', far: 25, aim: 'none' }] },
    barrowSleep: { uses: [{ when: 'hurt', below: 0.35, aim: 'none' }] },
    // A rush the way he is walking, out from under whoever is hurting him.
    coldPassage: { uses: [{ when: 'hurt', below: 0.4, aim: 'none' }] },
    bonetide: { uses: [{ when: 'enemy', near: 3, far: 16, aim: 'enemy', chance: 0.05, crowd: { count: 2, radius: 14, around: 'self' } }] },
    // Laid under the enemy from a way off.
    paleAcre: {
      uses: [{ when: 'enemy', near: 4, far: NECROMANCER.paleAcre.range - 4, aim: 'enemyFeet', chance: 0.05, crowd: { count: 2, radius: NECROMANCER.paleAcre.radius - 1 } }],
    },
  },

  [ROGUE.id]: {
    // No knives thrown: she gets behind her blade.
    knifework: { attack: { range: ROGUE.knifework.reach - 0.3, keepAt: 1.4, shotSpeed: Infinity, melee: true } },
    barbedKnives: { attack: { range: ROGUE.throwingKnives.farRange - 2, keepAt: 9, shotSpeed: ROGUE.barbedKnives.speed } },
    // Lobbed from a little way off.
    hemlockFlask: { uses: [{ when: 'enemy', near: 4, far: 13, aim: 'enemy', chance: 0.1 }] },
    strewnCaltrops: { uses: [{ when: 'enemy', far: ROGUE.strewnCaltrops.range - 1, aim: 'enemyFeet', rest: [0.5, 1.5] }] },
    slipAway: { uses: [{ when: 'hurt', below: 0.5, aim: 'none' }] },
    // For the fight, not for getting out of it.
    bloodUp: { uses: [{ when: 'enemy', far: 18, aim: 'none' }] },
    runThrough: { uses: [{ when: 'enemy', near: 2.5, far: ROGUE.runThrough.speed * ROGUE.runThrough.duration - 1, aim: 'enemy', chance: 0.08 }] },
    // Off the enemy who has got too close, with knives on the way out.
    partingGift: { uses: [{ when: 'enemy', far: 6, aim: 'enemy', chance: 0.1 }] },
    hundredKnives: {
      uses: [{ when: 'enemy', far: ROGUE.hundredKnives.radius - 2, aim: 'none', chance: 0.1, crowd: { count: 2, radius: ROGUE.hundredKnives.radius - 2, around: 'self' } }],
    },
    // When she or someone beside her is in trouble.
    moonlessHour: {
      uses: [
        { when: 'hurt', below: 0.5, aim: 'none' },
        { when: 'allyHurt', below: 0.4, far: ROGUE.moonlessHour.radius - 2, aim: 'none' },
      ],
    },
  },

  [DRUID.id]: {
    // A lash a few steps long: fight inside it.
    whipvine: { attack: { range: DRUID.whipvine.reach - 0.6, keepAt: 4, shotSpeed: Infinity } },
    longthorn: { attack: { range: 55, keepAt: 14, shotSpeed: DRUID.longthorn.speed } },
    // For throwing off whoever is on top of him.
    bristle: { uses: [{ when: 'enemy', far: DRUID.bristle.radius - 0.5, aim: 'none' }] },
    // Held for most of its time, then back to the fight.
    rootfast: { uses: [{ when: 'hurt', below: 0.6, aim: 'none', hold: DRUID.rootfast.maxDuration * 0.85, rest: [1, 2] }] },
    briarPatch: { uses: [{ when: 'enemy', near: 2, far: DRUID.briarPatch.range - 1, aim: 'enemyFeet', chance: 0.2 }] },
    // Not worth it on someone already close.
    reelingVine: { uses: [{ when: 'enemy', near: 6, far: DRUID.reelingVine.range - 1, aim: 'enemy', chance: 0.2 }] },
    stalkingCat: { uses: [{ when: 'enemy', near: 5, far: 20, aim: 'enemy', chance: 0.04, dive: CAT_DIVE }] },
    // The leap lands where he is looking: at the enemy's feet.
    boundingCat: { uses: [{ when: 'enemy', near: 6, far: DRUID.boundingCat.range - 1, aim: 'enemyFeet', chance: 0.06, dive: CAT_DIVE }] },
    denkeeper: { uses: [{ when: 'enemy', far: 9, aim: 'none', chance: 0.05, crowd: { count: 2, radius: 9, around: 'self' } }] },
    redmaw: { uses: [{ when: 'enemy', far: 9, aim: 'none', chance: 0.05, crowd: { count: 2, radius: 9, around: 'self' } }] },
  },

  [CLERIC.id]: {
    // A beam that only reaches so far: she fights from inside it.
    reproach: { attack: { range: CLERIC.reproach.range - 2, keepAt: 13, shotSpeed: Infinity } },
    tithingLight: { attack: { range: 55, keepAt: 15, shotSpeed: CLERIC.tithingLight.speed } },
    passingGrace: { uses: [{ when: 'allyHurt', below: 0.8, far: CLERIC.passingGrace.range - 2, aim: 'ally', rest: [0.1, 0.3] }] },
    // It works over time, so it goes on a little earlier.
    keptFlame: { uses: [{ when: 'allyHurt', below: 0.85, far: CLERIC.keptFlame.range - 2, aim: 'ally', rest: [0.1, 0.3] }] },
    carriedVigil: {
      uses: [
        { when: 'allyHurt', below: 0.6, far: CLERIC.carriedVigil.range - 2, aim: 'ally' },
        { when: 'hurt', below: 0.6, aim: 'none' },
      ],
    },
    // No healing in this one: it goes under the enemy.
    arrestingLight: { uses: [{ when: 'enemy', near: 3, far: CLERIC.arrestingLight.range - 2, aim: 'enemyFeet', chance: 0.1 }] },
    // A flight to a hurt friend's side, or a short dash when she herself is in trouble.
    wingedVow: {
      uses: [
        { when: 'allyHurt', below: 0.45, near: 8, far: CLERIC.wingedVow.range - 2, aim: 'ally' },
        { when: 'hurt', below: 0.3, aim: 'none' },
      ],
    },
    // It flies the way she looks, so it is used to reach a hurt friend, and never while she faces the enemy.
    loneWing: { uses: [{ when: 'allyHurt', below: 0.45, near: 8, far: 22, aim: 'ally' }] },
    dirgeOfDusk: {
      uses: [{ when: 'enemy', far: CLERIC.dirgeOfDusk.range - 10, aim: 'none', chance: 0.05, crowd: { count: 2, radius: CLERIC.dirgeOfDusk.range - 10, around: 'self' } }],
    },
    anoint: {
      uses: [
        { when: 'allyHurt', below: 0.5, far: CLERIC.anoint.range - 2, aim: 'ally' },
        { when: 'hurt', below: 0.4, aim: 'none' },
      ],
    },
  },

  [SHAMAN.id]: {
    // It only takes hold close by: he fights from inside its reach.
    stormleash: { attack: { range: SHAMAN.stormleash.range - 1, keepAt: 8, shotSpeed: Infinity } },
    // Called down on the ground under the enemy.
    boltFromTheBlue: { attack: { range: SHAMAN.boltFromTheBlue.range - 2, keepAt: 13, shotSpeed: Infinity, groundShot: true } },
    suddenRain: {
      uses: [
        { when: 'hurt', below: 0.65, aim: 'none' },
        { when: 'allyHurt', below: 0.6, far: SHAMAN.suddenRain.radius - 1, aim: 'none' },
      ],
    },
    twinSprings: {
      uses: [
        { when: 'hurt', below: 0.75, aim: 'ownFeet' },
        { when: 'allyHurt', below: 0.7, far: SHAMAN.twinSprings.range - 1, aim: 'allyFeet' },
      ],
    },
    mireTotem: { uses: [{ when: 'enemy', near: 3, far: SHAMAN.mireTotem.range - 1, aim: 'enemyFeet', chance: 0.15 }] },
    // Planted at his own feet when someone gets close, to throw them off him.
    shudderstoneTotem: { uses: [{ when: 'enemy', far: SHAMAN.shudderstoneTotem.auraRadius + 1, aim: 'ownFeet' }] },
    squall: { uses: [{ when: 'enemy', far: SHAMAN.squall.reach - 2, aim: 'enemy' }] },
    // For getting away, and for covering ground to a fight that is far off.
    cloudstride: {
      uses: [
        { when: 'hurt', below: 0.4, aim: 'none', chance: 0.1 },
        { when: 'enemy', near: 25, far: 70, aim: 'none', chance: 0.02 },
      ],
    },
    // It rides on him: called up with the enemy a short run off, best on several together, and carried in
    // among them while it lasts. Kept for when they were already near, he fought from too far to ever use it.
    walkingStorm: {
      uses: [{ when: 'enemy', far: SHAMAN.walkingStorm.auraRadius + 6, aim: 'none', chance: 0.1, crowd: { count: 2, radius: SHAMAN.walkingStorm.auraRadius - 1 } }],
      riding: { keepAt: SHAMAN.walkingStorm.auraRadius - 6 },
    },
    deepwellTotem: {
      uses: [
        { when: 'allyHurt', below: 0.5, far: SHAMAN.deepwellTotem.range - 2, aim: 'allyFeet' },
        { when: 'hurt', below: 0.5, aim: 'ownFeet' },
      ],
    },
  },
};

/** True if the bots know how to play this form. The standard form of every button is covered by the hero's profile. */
export const knowsForm = (heroId: string, form: string): boolean => form in (FORMS[heroId] ?? {});

const BUILT = new Map<string, BotProfile>();

/** A hero's profile with its build's forms worked in. */
const built = (heroId: string, base: BotProfile, build: Readonly<Build>): BotProfile => {
  const changes = FORMS[heroId];
  if (!changes || !(heroId in HERO_DATA)) return base;
  const key = `${heroId}:${ABILITY_SLOTS.map((slot) => build[slot] ?? 0).join('')}`;
  let profile = BUILT.get(key);
  if (profile) return profile;
  profile = base;
  for (const slot of ABILITY_SLOTS) {
    if (!build[slot]) continue;
    const change = changes[formOf(heroId as HeroId, slot, build)];
    if (!change) continue;
    if (slot === 'primary') profile = { ...profile, ...change.attack };
    else if (change.uses) profile = { ...profile, uses: { ...profile.uses, [slot]: change.uses } };
    if (change.riding) profile = { ...profile, stances: { ...profile.stances, [RIDING]: change.riding } };
  }
  BUILT.set(key, profile);
  return profile;
};

/**
 * The profile for a hero, as it stands in `stance` (its usual one if left out)
 * and with the forms its `build` puts on its buttons (the standard ones if left out).
 */
export const profileFor = (heroId: string, stance = '', build?: Readonly<Build> | null): BotProfile => {
  let base = PROFILES[heroId] ?? DEFAULT;
  if (build) base = built(heroId, base, build);
  const change = stance ? base.stances?.[stance] : undefined;
  return change ? { ...base, ...change } : base;
};

/**
 * How a hero's F gets them out from under a strike marked on the ground, for the forms that can: a step or
 * charge the way they look (`look`), a leap or dash the way they walk (`move`), a leap backward (`back`), or a
 * moment nothing can hurt them, used just before it lands (`still`).
 */
export type Escape = 'look' | 'move' | 'back' | 'still';
const ESCAPES: Record<string, Escape> = {
  bullRush: 'look',
  breakthrough: 'look',
  vaultingRush: 'look',
  steadfastLight: 'still',
  gildedWake: 'move',
  emberstep: 'look',
  scorchedExit: 'look',
  doubleStep: 'look',
  gravewalk: 'still',
  barrowSleep: 'still',
  coldPassage: 'look',
  duskstep: 'look',
  runThrough: 'look',
  partingGift: 'back',
  loneWing: 'look',
  galeleap: 'move',
  // The druid's cats: a pounce or a leap the way the druid looks, or unseen on fast legs.
  direCat: 'look',
  boundingCat: 'look',
  stalkingCat: 'move',
};

/** How the F on this hero's build gets them out from under a marked strike, or undefined if it cannot. */
export const escapeFor = (heroId: string, build?: Readonly<Build> | null): Escape | undefined =>
  heroId in HERO_DATA ? ESCAPES[formOf(heroId as HeroId, 'f', build ?? STANDARD_BUILD)] : undefined;

/**
 * Forms the bots can play but play badly: with these in hand they run straight at their enemy and fall on the
 * way. In mirrored matches a bot carrying one cost its team seven to eleven defeats in three minutes.
 */
const CLUMSY: ReadonlySet<string> = new Set(['tollingMace', 'knifework']);
/** How likely a bot is to pick a form it plays badly, beside one it plays well. */
const CLUMSY_SHARE = 0.25;

/**
 * A build for a bot: for each button, any of the forms the bots know how to
 * play, the standard one included, each as likely as the next. The few it plays
 * badly come up a quarter as often, so they are still met and seldom drag a team down.
 * In a duel there is no team to carry it, and a bot with one lost nearly every
 * time, so there it never picks them.
 */
export const botBuild = (heroId: HeroId, rng: () => number, duel = false): Build => {
  const build: Build = { ...STANDARD_BUILD };
  for (const slot of ABILITY_SLOTS) {
    const forms = formsOf(heroId, slot);
    const known = forms
      .map((form, i) => (i === 0 || (knowsForm(heroId, form) && !(duel && CLUMSY.has(form))) ? i : -1))
      .filter((i) => i >= 0);
    const weights = known.map((i) => (CLUMSY.has(forms[i]!) ? CLUMSY_SHARE : 1));
    // One roll for each button, whether or not it has a choice, so the rest of a seeded match does not shift when forms are added.
    let left = rng() * weights.reduce((sum, w) => sum + w, 0);
    let pick = known[known.length - 1] ?? 0;
    for (let k = 0; k < known.length; k++) {
      left -= weights[k]!;
      if (left < 0) {
        pick = known[k]!;
        break;
      }
    }
    build[slot] = pick;
  }
  return build;
};

/** True if a hero has a profile of its own rather than the default. */
export const hasProfile = (heroId: string): boolean => heroId in PROFILES;
