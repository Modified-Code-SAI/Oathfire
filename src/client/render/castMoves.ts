// A move of the body for every ability a hero uses, so that a foe can be read at a glance: a warrior roaring with
// his arms flung wide, a necromancer lifting the dead from the ground, a shaman driving a totem in, a cleric
// reaching out to the friend she blesses, a rogue drawing the shadows across her face. Before these, every ability
// played one of two stock moves, and some none at all.
//
// The moves are made in code on the shared skeleton (moves.ts), from the waist up: the legs carry on running.
// Directions are in the body's own space: +x to its left, +y up, +z ahead, so the right arm points along -x. A
// warrior's shield arm keeps his shield up whatever a move asks of it. Each move starts and ends at rest.
//
// Which move an ability makes is read from the first thing the rules say it did (`castOf`): a cast, a burst, a
// zone or wall set down, a strike called, something summoned, a step through the air. The main weapon's shots and
// swings, held beams and channels, and the druid's beast shapes keep the moves they had.

import type { SimEvent } from '../../sim/types';
import type { Dir, Move, Pose } from './moves';

/** The same direction on the other side of the body. */
const flip = (d: Dir): Dir => [-d[0], d[1], d[2]];
/** A pose with the arm given for the right side and the same on the left. */
const both = (pose: Pose & { arm: readonly [Dir, Dir] }): Pose => {
  const { arm, ...rest } = pose;
  return { ...rest, armR: arm, armL: [flip(arm[0]), flip(arm[1])] };
};
/** A pose held from `from` to `to` seconds. */
const held = (from: number, to: number, pose: Pose): Move['keys'] => [
  { at: from, ease: 'out', pose },
  { at: to, pose },
];

/** The body moves made for abilities, by name. */
export const CAST_MOVE_KEYS: Readonly<Record<string, Move>> = {
  /** A war cry: drawn in, then the chest thrown up and the arms flung wide and down, the head back. */
  ab_roar: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.1, ease: 'out', pose: both({ bend: 0.3, arm: [[-0.35, -0.6, 0.7], [0.4, -0.3, 0.85]], look: [0, 0.15] }) },
      ...held(0.24, 0.72, both({ bend: -0.32, arm: [[-0.85, -0.25, -0.35], [-0.75, -0.55, -0.2]], look: [0, -0.4] })),
      { at: 1.0, pose: {} },
    ],
  },
  /** A charge: head and shoulder down, the left forearm guarding across the chest, the weapon low at the hip, held through the rush. */
  ab_charge: {
    keys: [
      { at: 0, pose: {} },
      ...held(0.08, 0.5, { bend: 0.55, twist: -0.4, armR: [[-0.3, -0.9, -0.2], [-0.1, -0.55, 0.83]], gripR: [0, 0.35, 0.94], armL: [[0.25, -0.5, 0.83], [-0.65, 0.3, 0.7]], look: [0.3, -0.35] }),
      { at: 0.72, pose: {} },
    ],
  },
  /** Into a leap: the weapon swung up over the head in both hands, the back arched, held while in the air. */
  ab_leap: {
    keys: [
      { at: 0, pose: {} },
      ...held(0.14, 0.95, both({ bend: -0.25, arm: [[-0.35, 0.85, -0.25], [0.15, 0.9, -0.4]], gripR: [0, 0.3, -1], look: [0, -0.25] })),
      { at: 1.15, pose: {} },
    ],
  },
  /** A blow to the ground: the weapon brought up over the head (where a leap has it already), then driven down in front, bent deep at the waist. */
  ab_slam: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.06, ease: 'out', pose: both({ bend: -0.2, arm: [[-0.35, 0.85, -0.25], [0.15, 0.9, -0.4]], gripR: [0, 0.3, -1], look: [0, -0.2] }) },
      { at: 0.15, ease: 'in', pose: both({ bend: 0.65, arm: [[-0.2, -0.3, 0.93], [0.15, -0.85, 0.5]], gripR: [0, -1, 0.2], look: [0, -0.45] }) },
      ...held(0.19, 0.46, both({ bend: 0.7, arm: [[-0.2, -0.35, 0.92], [0.15, -0.9, 0.4]], gripR: [0, -1, 0.15], look: [0, -0.5] })),
      { at: 0.8, pose: {} },
    ],
  },
  /** The dead called up: bent low with both hands down at the earth, then lifted up and out, the head raised. */
  ab_summon: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.14, ease: 'out', pose: both({ bend: 0.5, arm: [[-0.45, -0.75, 0.5], [-0.15, -0.9, 0.4]], gripR: [0, -1, 0.3], look: [0, 0.2] }) },
      ...held(0.42, 0.66, both({ bend: -0.22, arm: [[-0.55, 0.55, 0.62], [-0.3, 0.85, 0.42]], gripR: [0, 1, 0.2], look: [0, -0.35] })),
      { at: 0.95, pose: {} },
    ],
  },
  /** Something driven into the ground before the hero: the weapon lifted high, then thrust down point first. */
  ab_plant: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.1, ease: 'out', pose: { bend: -0.1, armR: [[-0.3, 0.85, 0.42], [0, 0.95, 0.3]], gripR: [0, 1, 0.2], armL: [[0.25, 0.75, 0.6], [-0.2, 0.9, 0.35]], look: [0, -0.1] } },
      { at: 0.22, ease: 'in', pose: { bend: 0.5, armR: [[-0.2, -0.25, 0.95], [0.05, -0.85, 0.52]], gripR: [0, -1, 0.15], armL: [[0.25, -0.2, 0.95], [-0.15, -0.8, 0.55]], look: [0, 0.35] } },
      ...held(0.26, 0.52, { bend: 0.52, armR: [[-0.2, -0.3, 0.93], [0.05, -0.88, 0.48]], gripR: [0, -1, 0.1], armL: [[0.25, -0.25, 0.93], [-0.15, -0.82, 0.52]], look: [0, 0.35] }),
      { at: 0.82, pose: {} },
    ],
  },
  /** A blessing sent to a friend: the weapon held out toward them, the free hand open beside it. */
  ab_bless: {
    keys: [
      { at: 0, pose: {} },
      ...held(0.13, 0.5, { bend: 0.08, twist: 0.15, armR: [[-0.2, 0.25, 0.95], [-0.05, 0.55, 0.85]], gripR: [0, 0.9, 0.45], armL: [[0.35, -0.05, 0.94], [0.1, 0.25, 0.97]], look: [0, -0.05] }),
      { at: 0.8, pose: {} },
    ],
  },
  /** The shadows drawn close: the left arm swept up across the face, the body hunched and turned away. */
  ab_cloak: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.08, ease: 'out', pose: { twist: 0.3, armL: [[0.85, 0.2, -0.3], [0.6, 0.7, -0.3]] } },
      ...held(0.2, 0.55, { bend: 0.35, twist: -0.3, armL: [[0.15, 0.35, 0.92], [-0.95, 0.25, 0.2]], armR: [[-0.45, -0.75, -0.45], [-0.2, -0.6, -0.75]], gripR: [0, -0.4, -1], look: [0, 0.25] }),
      { at: 0.85, pose: {} },
    ],
  },
  /** The sky called down: both arms raised high, the weapon to the heavens, the chest arched and the head back. */
  ab_sky: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.12, ease: 'out', pose: both({ bend: 0.2, arm: [[-0.4, -0.55, 0.73], [-0.1, 0.2, 0.97]], look: [0, 0.1] }) },
      ...held(0.34, 0.9, both({ bend: -0.3, arm: [[-0.32, 0.92, 0.2], [-0.12, 0.98, 0.1]], gripR: [0, 1, 0.1], look: [0, -0.5] })),
      { at: 1.25, pose: {} },
    ],
  },
  /** A curse or a mark laid on a foe: the weapon thrust straight at them, the right shoulder forward, the free hand clawed back. */
  ab_point: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.06, ease: 'out', pose: { twist: -0.2, armR: [[-0.6, 0.35, -0.3], [-0.1, 0.75, -0.6]], gripR: [0, 1, -0.3] } },
      ...held(0.14, 0.45, { twist: 0.32, bend: 0.12, armR: [[-0.12, 0.12, 0.98], [-0.05, 0.08, 1]], gripR: [0, 0.25, 1], armL: [[0.55, -0.4, -0.35], [0.4, 0.2, -0.6]], look: [-0.25, 0] }),
      { at: 0.72, pose: {} },
    ],
  },
  /** A vine or a mark thrown out at a foe and hauled back hand over fist. */
  ab_haul: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.08, ease: 'out', pose: { twist: 0.3, bend: 0.15, armR: [[-0.12, 0.15, 0.98], [-0.05, 0.1, 1]], gripR: [0, 0.25, 1], armL: [[0.15, 0.1, 0.98], [0.05, 0.1, 1]], look: [-0.2, 0] } },
      { at: 0.22, pose: { twist: 0.3, bend: 0.15, armR: [[-0.12, 0.15, 0.98], [-0.05, 0.1, 1]], gripR: [0, 0.25, 1], armL: [[0.15, 0.1, 0.98], [0.05, 0.1, 1]], look: [-0.2, 0] } },
      ...held(0.36, 0.5, { twist: -0.3, bend: -0.2, armR: [[-0.45, -0.5, -0.75], [-0.1, 0.5, -0.85]], gripR: [0, 0.6, -0.8], armL: [[0.3, -0.35, 0.89], [-0.1, 0.4, 0.9]], look: [0, -0.05] }),
      { at: 0.78, pose: {} },
    ],
  },
  /** A sweep that drives foes back: wound across to the left, swept out wide to the right, the free palm thrust out. */
  ab_sweep: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.1, ease: 'out', pose: { twist: 0.55, bend: 0.1, armR: [[0.45, 0.15, 0.88], [0.9, 0.2, 0.4]], gripR: [0.9, 0.4, -0.1], armL: [[0.7, -0.6, -0.3], [0.3, -0.8, 0.2]], look: [-0.3, 0] } },
      { at: 0.22, ease: 'in', pose: { twist: -0.35, bend: 0.2, armR: [[-0.9, 0.12, 0.42], [-1, 0.1, -0.05]], gripR: [-0.9, 0.3, -0.3], armL: [[0.25, 0.05, 0.97], [0.05, 0.2, 0.98]], look: [0.15, 0] } },
      ...held(0.26, 0.42, { twist: -0.4, bend: 0.2, armR: [[-0.92, 0.1, 0.38], [-1, 0.1, -0.1]], gripR: [-0.9, 0.3, -0.35], armL: [[0.25, 0.05, 0.97], [0.05, 0.2, 0.98]], look: [0.2, 0] }),
      { at: 0.72, pose: {} },
    ],
  },
  /** Braced to take it: the arms crossed hard before the chest, hunched, the head down. */
  ab_brace: {
    keys: [
      { at: 0, pose: {} },
      ...held(0.12, 0.5, { bend: 0.32, armR: [[-0.45, -0.3, 0.84], [0.9, 0.3, 0.3]], gripR: [0.3, 1, 0], armL: [[0.45, -0.25, 0.86], [-0.9, 0.35, 0.25]], look: [0, 0.3] }),
      { at: 0.8, pose: {} },
    ],
  },
  /** Braced, then flung out: thorns or knives thrown off every way at once. */
  ab_burst: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.12, ease: 'out', pose: { bend: 0.38, armR: [[-0.45, -0.3, 0.84], [0.9, 0.3, 0.3]], gripR: [0.3, 1, 0], armL: [[0.45, -0.25, 0.86], [-0.9, 0.35, 0.25]], look: [0, 0.3] } },
      { at: 0.24, ease: 'in', pose: both({ bend: -0.2, arm: [[-0.95, 0.25, 0.1], [-0.95, 0.3, -0.1]], gripR: [-0.6, 0.8, 0], look: [0, -0.2] }) },
      ...held(0.28, 0.48, both({ bend: -0.22, arm: [[-0.95, 0.22, 0.05], [-0.95, 0.28, -0.15]], gripR: [-0.6, 0.8, 0], look: [0, -0.2] })),
      { at: 0.78, pose: {} },
    ],
  },
  /** A spring into the air: the arms swung down and back, then thrown up and forward. */
  ab_spring: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.07, ease: 'out', pose: both({ bend: 0.35, arm: [[-0.3, -0.8, -0.5], [-0.1, -0.7, -0.7]], gripR: [0, -0.3, -1] }) },
      ...held(0.2, 0.45, both({ bend: -0.15, arm: [[-0.35, 0.75, 0.55], [-0.15, 0.9, 0.4]], gripR: [0, 1, 0.3], look: [0, -0.2] })),
      { at: 0.75, pose: {} },
    ],
  },
  /** Arriving from a step through the air: low, with the arms out to either side, then rising. */
  ab_arrive: {
    keys: [
      { at: 0, pose: both({ bend: 0.5, arm: [[-0.9, -0.35, 0.25], [-0.85, -0.1, 0.5]], look: [0, -0.35] }) },
      ...held(0.04, 0.2, both({ bend: 0.5, arm: [[-0.9, -0.35, 0.25], [-0.85, -0.1, 0.5]], look: [0, -0.35] })),
      { at: 0.5, pose: {} },
    ],
  },
  /** A wall raised before the hero: both hands low in front, then lifted to the face with the palms turned out, as if pushing it up. */
  ab_wall: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.1, ease: 'out', pose: both({ bend: 0.3, arm: [[-0.3, -0.75, 0.6], [-0.1, -0.45, 0.89]], gripR: [0, 0.2, 1] }) },
      ...held(0.3, 0.55, both({ bend: -0.05, arm: [[-0.3, 0.05, 0.95], [-0.08, 0.6, 0.8]], gripR: [0, 1, 0.1], look: [0, -0.05] })),
      { at: 0.85, pose: {} },
    ],
  },
  /** A ward set about the hero: the weapon raised upright before the face, the free hand on the heart. */
  ab_ward: {
    keys: [
      { at: 0, pose: {} },
      ...held(0.14, 0.55, { bend: -0.05, armR: [[-0.3, -0.35, 0.89], [0.35, 0.9, 0.25]], gripR: [0, 1, 0], armL: [[0.25, -0.85, 0.45], [-0.9, 0.25, 0.35]], look: [0, 0.12] }),
      { at: 0.85, pose: {} },
    ],
  },
};

/** How fast a move plays for an ultimate: a little slower, so the great moment is seen. */
const GREAT = 0.85;

/** The move each ability makes and how fast it plays, by the name `castOf` gives it. */
export const CAST_MOVES: Readonly<Record<string, readonly [move: string, speed: number]>> = {
  // Warrior.
  plantedShield: ['ab_plant', 1.1],
  ironhide: ['ab_brace', 1],
  rallyingRoar: ['ab_roar', 1],
  dreadRoar: ['ab_roar', 1],
  marchingRoar: ['ab_roar', 1],
  bullRush: ['ab_charge', 1],
  breakthrough: ['ab_charge', 0.95],
  vaultingRush: ['ab_spring', 1],
  avalanche: ['ab_leap', 1],
  avalancheLands: ['ab_slam', 1],
  riftcleave: ['ab_slam', GREAT],
  unbroken: ['ab_roar', GREAT],
  // Templar.
  lightwall: ['ab_wall', 1.1],
  daymantle: ['ab_bless', 1],
  rollingDawn: ['ab_wall', 1.1],
  sunward: ['ab_plant', 1.1],
  pilgrimsHalo: ['ab_ward', 1],
  scouringLight: ['ab_plant', 1.1],
  radiantRebuff: ['ab_sweep', 1],
  steadfastLight: ['ab_ward', 1],
  gildedWake: ['ab_charge', 1.3],
  aegis: ['ab_sky', GREAT],
  suncrowned: ['ab_sky', GREAT],
  curtainOfDay: ['ab_wall', GREAT],
  // Pyromancer.
  frostRing: ['ab_sweep', 1.1],
  rimewall: ['ab_wall', 1.1],
  teleport: ['ab_arrive', 1],
  cinderfall: ['ab_sky', GREAT],
  emberRain: ['ab_sky', GREAT],
  starfallRide: ['ab_spring', GREAT],
  // Necromancer.
  ribcage: ['ab_point', 1],
  brittleHex: ['ab_point', 1],
  raiseThralls: ['ab_summon', 1],
  charnelRush: ['ab_summon', 1.1],
  boneThane: ['ab_summon', 1],
  gravewalk: ['ab_cloak', 1],
  barrowSleep: ['ab_cloak', 0.9],
  coldPassage: ['ab_cloak', 1.1],
  ossuaryGiant: ['ab_summon', GREAT],
  bonetide: ['ab_summon', GREAT],
  paleAcre: ['ab_summon', GREAT],
  // Rogue.
  strewnCaltrops: ['ab_plant', 1.3],
  nightshroud: ['ab_cloak', 1],
  slipAway: ['ab_cloak', 1.1],
  bloodUp: ['ab_roar', 1.15],
  runThrough: ['ab_charge', 1.4],
  killingMark: ['ab_point', GREAT],
  hundredKnives: ['ab_burst', GREAT],
  moonlessHour: ['ab_cloak', GREAT],
  // Druid.
  brambleHide: ['ab_brace', 1],
  bristle: ['ab_burst', 1],
  snaringRoots: ['ab_plant', 1.1],
  briarPatch: ['ab_plant', 1.1],
  reelingVine: ['ab_haul', 1],
  // Cleric.
  mendingLight: ['ab_bless', 1],
  passingGrace: ['ab_bless', 1],
  keptFlame: ['ab_bless', 1],
  vigil: ['ab_ward', 1],
  carriedVigil: ['ab_bless', 1],
  arrestingLight: ['ab_point', 1],
  shieldingVow: ['ab_bless', 1],
  wingedVow: ['ab_spring', 1],
  loneWing: ['ab_spring', 1],
  chorusOfDawn: ['ab_sky', GREAT],
  dirgeOfDusk: ['ab_sky', GREAT],
  anoint: ['ab_bless', GREAT],
  // Shaman.
  wellspringTotem: ['ab_plant', 1.1],
  suddenRain: ['ab_sky', 1.2],
  twinSprings: ['ab_plant', 1.1],
  graniteTotem: ['ab_plant', 1.1],
  mireTotem: ['ab_plant', 1.1],
  shudderstoneTotem: ['ab_plant', 1.1],
  galeleap: ['ab_spring', 1],
  squall: ['ab_sweep', 1],
  cloudstride: ['ab_spring', 1.1],
  thunderhead: ['ab_sky', GREAT],
  walkingStorm: ['ab_sky', GREAT],
  deepwellTotem: ['ab_plant', GREAT],
};

/**
 * The name in `CAST_MOVES` of the ability a hero is seen using in this event, or null if the event shows none
 * (or is someone else's). An ability that sends several events at once is found in each; the body plays it once.
 */
export const castOf = (ev: SimEvent, unit: number): string | null => {
  let name: string | null = null;
  switch (ev.type) {
    case 'cast':
      if (ev.unit === unit) name = ev.ability;
      break;
    case 'burst':
      // The warrior's leap ends in its own blow to the ground.
      if (ev.unit === unit) name = ev.ability === 'avalanche' ? 'avalancheLands' : ev.ability;
      break;
    case 'zone':
    case 'barrier':
    case 'summon':
      if (ev.owner === unit) name = ev.kind;
      break;
    case 'strikeCall':
      if (ev.unit === unit) name = ev.kind;
      break;
    case 'frostRing':
      if (ev.unit === unit) name = 'frostRing';
      break;
    case 'meteorCall':
      if (ev.unit === unit) name = 'cinderfall';
      break;
    case 'teleport':
      if (ev.unit === unit) name = 'teleport';
      break;
    default:
      return null;
  }
  return name !== null && name in CAST_MOVES ? name : null;
};
