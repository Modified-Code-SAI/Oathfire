// How the player's own blows feel: what the eye does when a weapon leaves the hand, the short hold of the arms
// when a blow lands, the moment a foe falls, and the moment an ultimate is let loose.
//
// None of it touches the rules or where a shot goes: it moves only the picture (the camera's tip, roll and field
// of view, and how fast the arms play), so it is the same online and off. Every number is in this file, so a
// hero that feels too light or too heavy is tuned here.

import { HERO_DATA, type HeroId, PYROMANCER, ticks } from '../../sim/data';
import type { SimEvent } from '../../sim/types';

/**
 * A value that springs back to rest without overshooting. `punch(peak)` sends it out so that it reaches `peak`
 * after `1 / rate` seconds and then settles home. Stepped exactly, so a long frame cannot make it ring.
 */
export class Punch {
  x = 0;
  v = 0;
  constructor(private readonly rate: number) {}
  punch(peak: number): void {
    this.v += peak * this.rate * Math.E;
  }
  step(dt: number): number {
    const w = this.rate, decay = Math.exp(-w * dt);
    const b = this.v + w * this.x;
    this.x = (this.x + b * dt) * decay;
    this.v = (this.v - w * b * dt) * decay;
    if (Math.abs(this.x) < 1e-6 && Math.abs(this.v) < 1e-5) this.x = this.v = 0;
    return this.x;
  }
}

const DEG = Math.PI / 180;

/** What letting go of one shot does to the eye: tip up (degrees), roll (degrees), and a little shake. */
interface Throw {
  lift: number;
  roll: number;
  shake: number;
}

/**
 * The weight of every shot a hero throws, by what is thrown. Heavy, slow throws kick hard and settle slowly in
 * the player's mind; quick light ones barely stir the eye, so a stream of them never blurs the aim.
 */
export const THROWS: Record<string, Throw> = {
  // Warrior.
  hurledAxe: { lift: 1.5, roll: 0.7, shake: 0.06 },
  returningAxe: { lift: 1.3, roll: 0.6, shake: 0.05 },
  hatchet: { lift: 0.75, roll: 0.45, shake: 0.02 },
  // Pyromancer.
  cinderBolt: { lift: 0.85, roll: 0.3, shake: 0.03 },
  sparkFan: { lift: 0.7, roll: 0.25, shake: 0.02 },
  lingeringCinder: { lift: 0.8, roll: 0.3, shake: 0.03 },
  thrownRing: { lift: 0.6, roll: 0.5, shake: 0.02 },
  // Templar.
  noonstar: { lift: 0.75, roll: 0.35, shake: 0.02 },
  // Necromancer.
  marrowLance: { lift: 1.05, roll: 0.2, shake: 0.04 },
  knucklebone: { lift: 0.55, roll: 0.3, shake: 0.01 },
  corpseCandle: { lift: 0.6, roll: 0.25, shake: 0.02 },
  // Rogue: light and quick, each hand in turn.
  knife: { lift: 0.3, roll: 0.35, shake: 0 },
  barbedKnife: { lift: 0.38, roll: 0.35, shake: 0 },
  venomBlade: { lift: 0.5, roll: 0.4, shake: 0.01 },
  hemlockFlask: { lift: 0.45, roll: 0.3, shake: 0 },
  giftBlade: { lift: 0.4, roll: 0.3, shake: 0 },
  // Druid.
  thorn: { lift: 0.45, roll: 0.2, shake: 0 },
  longthorn: { lift: 0.95, roll: 0.25, shake: 0.03 },
  // Cleric.
  rebuke: { lift: 0.6, roll: 0.25, shake: 0.01 },
  tithe: { lift: 0.5, roll: 0.25, shake: 0.01 },
  // Shaman: the fork bucks in the hand.
  skyfork: { lift: 0.75, roll: 0.4, shake: 0.035 },
};

/**
 * Beams, flames and leashes held on: each pulse jostles the eye a little, one side then the other, so a held
 * flame rumbles in the hands. Small enough never to spoil the aim. A flame or a beam pulses as a ray, a leash of
 * lightning as an arc. The leash holds on to its foe wherever the shaman looks, so each crack can buck harder.
 */
const POURS: Record<string, { lift: number; roll: number }> = {
  kilnbreath: { lift: 0.1, roll: 0.14 },
  stormleash: { lift: 0.22, roll: 0.4 },
  reproach: { lift: 0.12, roll: 0.18 },
  passingGrace: { lift: 0.03, roll: 0.05 },
};

/** The colour of the heat a held flame throws back at the edges of sight, and how strongly at the full. */
export const HEAT = 0xff7a2e;
const HEAT_FULL = 0.3;

/** Flames lit with a held button: the moment the flame catches, a push of heat in the face. */
const IGNITIONS: Record<string, { lift: number; lens: number; shake: number }> = {
  kilnbreath: { lift: -0.45, lens: -1.3, shake: 0.06 },
};

/** Drains held on a foe: the eye leans in as the grasp takes hold. */
const GRASPS: Record<string, { lift: number; lens: number; shake: number }> = {
  witheringGrasp: { lift: -0.35, lens: -1.1, shake: 0.03 },
};
/** The colour the necromancer's own drain throws at the edges of his sight, and how strongly while it holds. */
export const DRAIN = 0x8dffa0;
const DRAIN_HELD = 0.2;
/** How much each draught of life that reaches his hand swells it, and how much a foe drained dry does. */
const DRAIN_GULP = 0.12;
const DRAIN_DRY = 0.35;
/** The colour the edges of sight darken to, and how far, each time the player's own life is drawn out of them. */
export const DRAINED = 0x14281e;
const DRAINED_PULL = 0.4;

/**
 * Ultimates that reach every friend in sight: how fast the reach runs out across the field, in metres a second,
 * so that the light, the sound and the feel arrive together, the furthest friend last.
 */
export const CHORUSES = new Set(['chorusOfDawn']);
const CHORUS_SPEED = 60;
/** A friend's Chorus of Dawn reaching the player: a breath of relief, and warm light at the edges of sight. */
export const DAWN_RUSH = 0xffe2a0;
const RELIEF = { wide: 2.6, lift: 0.6, glow: 0.5 };

/**
 * Shots that go on through whoever they hit. Going through a second body, and each after it, is felt: the view
 * snatches in, harder for each one.
 */
const PIERCING = new Set(['marrowLance']);
const SKEWER = { lens: 0.9, more: 0.4, dip: 0.3, shake: 0.06 };

/** A shot that lands this hard or harder is felt as a catch of breath of its own; below it, as a light one. */
const HEAVY_LANDS = 350;
/**
 * The main weapons whose every hit is light: knives, thorns, bones, sparks, bolts, beams and leashes. Each one of
 * them that lands on a foe draws the view in by a flicker, a little more for a harder hit, so a stream of them is
 * felt landing and not only heard. At most one in `gap` ticks, and never a nudge of the aim. Blows struck in the
 * hand, and the Skyfork's jumps on from the one it hit, are felt landing in their own way.
 */
const LIGHT_LANDS = new Set([
  'twinHatchets', 'sparkFan', 'lingeringCinder', 'knucklebones', 'throwingKnives', 'barbedKnives', 'thornVolley', 'rebuke', 'reproach',
  'tithingLight', 'skyfork', 'stormleash',
  // The rogue's poisoned throws of right mouse land the same way; their poison after is not a landing.
  'venomFan', 'hemlockFlask',
]);
const LIGHT_LAND = { lens: 0.2, per: 1 / 800, gap: 5 };
/** The burning ground a Lingering Cinder leaves is not its bolt landing. */
const CINDER_BURN = PYROMANCER.lingeringCinder.burnDamage * 1.5;

/**
 * A blow of claws or a weapon that lands: when it meets the target, how long the arms hold still on it, and what
 * it does to the eye. The rules count the hit the moment the button is pressed, but the swing on screen takes a
 * few hundredths of a second to arrive, so `at` is the time from the start of the swing to the moment of contact.
 */
export interface Blow {
  at: number;
  hold: number;
  roll: number;
  dip: number;
  shake: number;
}

/** Every blow struck at arm's length, by the ability that struck it. Anything not named here is `BLOW`. */
const BLOWS: Record<string, Blow> = {
  // The druid's cat: quick rakes that barely stop.
  direCat: { at: 0.09, hold: 0.045, roll: 0.8, dip: 0.3, shake: 0.03 },
  stalkingCat: { at: 0.09, hold: 0.06, roll: 0.9, dip: 0.35, shake: 0.05 },
  boundingCat: { at: 0.09, hold: 0.045, roll: 0.8, dip: 0.3, shake: 0.03 },
  // The bear: slow, heavy swipes that stop dead in what they hit.
  elderbear: { at: 0.12, hold: 0.09, roll: 1.5, dip: 0.9, shake: 0.12 },
  denkeeper: { at: 0.12, hold: 0.09, roll: 1.5, dip: 0.9, shake: 0.12 },
  redmaw: { at: 0.12, hold: 0.09, roll: 1.5, dip: 0.9, shake: 0.12 },
  whipvine: { at: 0.08, hold: 0.04, roll: 0.9, dip: 0.2, shake: 0.03 },
  // A mace rung on a skull.
  tollingMace: { at: 0.07, hold: 0.08, roll: 1, dip: 0.8, shake: 0.1 },
  knifework: { at: 0.06, hold: 0.04, roll: 0.7, dip: 0.25, shake: 0.02 },
};
const BLOW: Blow = { at: 0.07, hold: 0.06, roll: 0.9, dip: 0.5, shake: 0.06 };
/** How a blow of this ability lands: when it reaches its target on screen, and how long it holds there. */
export const blowOf = (ability: string): Blow => BLOWS[ability] ?? BLOW;

/** Charges and pushes that land on someone: the stop, felt in the whole body. */
const RAMS: Record<string, Blow> = {
  bullRush: { at: 0, hold: 0.08, roll: 0.6, dip: 0.6, shake: 0.28 },
  breakthrough: { at: 0, hold: 0.06, roll: 0.5, dip: 0.4, shake: 0.18 },
  radiantRebuff: { at: 0, hold: 0.06, roll: 0, dip: 0.5, shake: 0.14 },
  // Cut on the way through, passed through as mist, thrown back by a gust.
  runThrough: { at: 0, hold: 0.05, roll: 0.9, dip: 0.3, shake: 0.08 },
  coldPassage: { at: 0, hold: 0.03, roll: 0, dip: 0.25, shake: 0.06 },
  squall: { at: 0, hold: 0.04, roll: 0, dip: 0.3, shake: 0.1 },
};

/**
 * The payoff of an ultimate that sets up one great hit: the moment it lands. A hold, a hard jolt, the view
 * snatched in, and the edges of sight lit in the ultimate's colour.
 */
interface Finisher extends Blow {
  lens: number;
  color: number;
  glow: number;
}
const FINISHERS: Record<string, Finisher> = {
  // The rogue's Killing Mark: the marked foe's next wound opens wide.
  killingMark: { at: 0, hold: 0.08, roll: 1.6, dip: 0.7, shake: 0.32, lens: -3.4, color: 0x9a6cff, glow: 0.55 },
};

/**
 * Taking a beast's shape, by the form taken. A cat springs, bounds or slips away. A bear's own weight comes once its
 * head has risen into view (`BEAR_LANDS`), after the ultimate's moment has opened the view wide.
 */
interface Shape {
  lift: number;
  roll: number;
  wide: number;
  lens: number;
  shake: number;
  /** A colour at the edges of sight, and how strongly. */
  glow?: [number, number];
}
/** The bear comes down: `at` is from its head starting up into the picture to its being all but there. */
const BEAR_LANDS: Blow = { at: 0.16, hold: 0, roll: 0.7, dip: 2.6, shake: 0.34 };
const SHAPES: Record<string, Shape> = {
  // A long low pounce: the eye leans into it and the view opens with the speed.
  direCat: { lift: -0.9, roll: 0.9, wide: 4.5, lens: 0, shake: 0.05 },
  // A spring up and away.
  boundingCat: { lift: 1.1, roll: 0.6, wide: 3.5, lens: 0, shake: 0.04 },
  // Gone from sight: the view draws in, quietly.
  stalkingCat: { lift: -0.4, roll: 0.3, wide: 0, lens: -2.2, shake: 0 },
  elderbear: { lift: 0, roll: 0, wide: 0, lens: 0, shake: 0.04 },
  denkeeper: { lift: 0, roll: 0, wide: 0, lens: 0, shake: 0.04 },
  redmaw: { lift: 0, roll: 0, wide: 0, lens: 0, shake: 0.04 },
  // The alternate forms of the F button. Leaps and flights throw the eye up and open the view with the speed.
  vaultingRush: { lift: 1.4, roll: 0.3, wide: 3.5, lens: 0, shake: 0.05 },
  wingedVow: { lift: 1.0, roll: 0.3, wide: 4, lens: 0, shake: 0.03, glow: [0xffe2a0, 0.24] },
  loneWing: { lift: 0.9, roll: 0.3, wide: 3.5, lens: 0, shake: 0.03, glow: [0xffe2a0, 0.2] },
  cloudstride: { lift: 1.0, roll: 0, wide: 3, lens: 0, shake: 0.03, glow: [0xbfd8ff, 0.24] },
  // Dashes lean the eye into them.
  gildedWake: { lift: -0.5, roll: 0.4, wide: 4, lens: 0, shake: 0.03, glow: [0xffd27a, 0.22] },
  coldPassage: { lift: -0.4, roll: 0.3, wide: 4.5, lens: 0, shake: 0.03, glow: [0x8fe0b4, 0.3] },
  runThrough: { lift: -0.7, roll: 0.6, wide: 5, lens: 0, shake: 0.05 },
  // A leap straight back: the eye is thrown up and the view drawn out after it.
  partingGift: { lift: 0.9, roll: 0.5, wide: 0, lens: 1.6, shake: 0.03 },
  // A gust thrown from the hand: the eye braces into it.
  squall: { lift: -0.3, roll: 0, wide: 0, lens: -1.4, shake: 0.07, glow: [0xbfd8ff, 0.16] },
  // Standing fast in the light, and sinking into the earth: the view draws in.
  steadfastLight: { lift: -0.5, roll: 0, wide: 0, lens: -1.6, shake: 0.08, glow: [0xffd27a, 0.36] },
  barrowSleep: { lift: -2.0, roll: 0, wide: 0, lens: -1.2, shake: 0.08, glow: [0xc9a56a, 0.3] },
  // The forms of the Q button. The dead pulled up out of the ground: the eye comes up with them and the view draws in,
  // most of all for the one great Bone Thane.
  raiseThralls: { lift: 0.5, roll: 0, wide: 0, lens: -1.2, shake: 0.06, glow: [0x8dffa0, 0.22] },
  charnelRush: { lift: 0.4, roll: 0.3, wide: 1.5, lens: -0.8, shake: 0.06, glow: [0x8dffa0, 0.2] },
  boneThane: { lift: 0.8, roll: 0, wide: 0, lens: -1.8, shake: 0.11, glow: [0x8dffa0, 0.28] },
  // Into the shroud, the view drawn in; slipping away, drawn out after her; the blood up, a rush.
  nightshroud: { lift: -0.5, roll: 0, wide: 0, lens: -1.8, shake: 0, glow: [0x9a6cff, 0.26] },
  slipAway: { lift: -0.4, roll: 0.3, wide: 0, lens: 1.4, shake: 0, glow: [0x9a6cff, 0.22] },
  bloodUp: { lift: 0.3, roll: 0, wide: 2.5, lens: -1.0, shake: 0.08, glow: [0xff5a4a, 0.3] },
  // A vine thrown and hauled on: the eye leans into the pull.
  reelingVine: { lift: -0.3, roll: 0.5, wide: 0, lens: -2.0, shake: 0.1, glow: [0xb8f060, 0.2] },
  // The forms of right mouse. Braced as iron: the eye set down hard and the view drawn in.
  ironhide: { lift: -0.6, roll: 0, wide: 0, lens: -1.4, shake: 0.12, glow: [0xd6e4ff, 0.3] },
  // Light given to a friend, or to herself.
  daymantle: { lift: 0.3, roll: 0, wide: 0, lens: -0.6, shake: 0.02, glow: [0xffd36b, 0.18] },
  // Ribs torn up out of the ground around a foe, and a hex laid on one: the hand clenches and the view draws in.
  ribcage: { lift: -0.3, roll: 0.3, wide: 0, lens: -1.6, shake: 0.08, glow: [0x8dffa0, 0.2] },
  brittleHex: { lift: 0, roll: 0.2, wide: 0, lens: -0.9, shake: 0.03, glow: [0xe8f0dc, 0.16] },
  // Thorns thrust outward: a shove felt in the chest.
  bristle: { lift: 0.4, roll: 0, wide: 1.5, lens: 0, shake: 0.12, glow: [0xb8f060, 0.22] },
  // Bark closing over him: braced, the view drawn in, green at the edges.
  brambleHide: { lift: -0.45, roll: 0, wide: 0, lens: -1.1, shake: 0.06, glow: [0x9bd86a, 0.24] },
  // Flame left on a friend, rain all about him, two springs set down.
  keptFlame: { lift: 0.2, roll: 0, wide: 0, lens: -0.5, shake: 0.02, glow: [0x8fffe0, 0.14] },
  suddenRain: { lift: 0.4, roll: 0, wide: 1.2, lens: 0, shake: 0.04, glow: [0x9fe6ff, 0.26] },
  twinSprings: { lift: -0.5, roll: 0, wide: 0, lens: -0.6, shake: 0.07, glow: [0x9fe6ff, 0.2] },
};
/** Rooted fast as a tree: the eye settles down into the ground, and comes up as he lets go. */
const ROOTFAST = { dip: 0.8, lens: -1.0, shake: 0.1, glow: 0.24 };
const UPROOTED = { lift: 0.5, wide: 0.8 };
/** Caught in a foe's ribs, or hexed by them: a jolt and a cold glint. */
const CAGED = { lens: -1.8, shake: 0.14, glow: 0.24 };
const HEXED = { lens: -0.8, glow: 0.2 };
/** Thorns thrown back at foes: each one caught snatches the view in a little more. */
const BRISTLE_HITS = { lens: -0.5, most: 3 };
/** A Bolt from the Blue called down: the hand goes up, and the bolt is felt landing, more for each it strikes. */
const BOLT_CALLED = { lift: 0.25 };
const BOLT_LANDS = { lens: -0.4, more: 0.3, shake: 0.04, glow: 0.14 };
/** A friend's light, flame or rain given to the player: a glint of it at the edges of sight. */
const GIVEN = { lift: 0.25, glow: 0.2 };
/**
 * Health given back to the player: a breath of the healer's colour at the edges of sight, by how much came back.
 * A steady mending (a circle stood in, a totem nearby, a draught taken over time) comes in small pulses and is
 * told as a soft glow at most every `gap` seconds; a great heal at once (a friend's Mending Light) glows clearly
 * and lifts the eye a little. Below `floor` it waits for more. The pool of health not yet told fades away.
 * Each glow comes up over `rise` seconds and goes over `fade`, and `longer` more for each unit of brightness, so
 * that a great heal lingers and a pulse is a breath.
 */
export const MEND = {
  gap: 0.45,
  floor: 50,
  glow: 0.12,
  per: 1 / 2600,
  most: 0.35,
  big: 400,
  lift: 0.3,
  fades: 1.5,
  rise: 0.1,
  fade: 0.35,
  longer: 1.2,
};
/** The colour of health from no hero's hand: a healing draught. */
export const MENDLIGHT = 0x8dff7a;
/**
 * Health given back that is told some other way: drawn from a foe or the ground by the player's own hand, a
 * friend's rain or chorus (each with a glint of its own), and the player's own mending of themselves, which the
 * cast that started it already told.
 */
const UNTOLD_MENDS = new Set(['witheringGrasp', 'paleAcre', 'suddenRain', 'chorusOfDawn']);
const SELF_MENDS = new Set(['brambleHide', 'slipAway', 'barrowSleep', 'rootfast']);
/** A charged lance that finds someone: the view snatched in a little more for each. */
const LANCE_HITS = { lens: -0.5, glow: 0.16 };
/** The colour of growing things at the edges of sight. */
export const LEAFLIGHT = 0xb8f060;
/** The druid's Snaring Roots: his hand to the ground as they are sent out, and their grip felt by how many they hold. */
const ROOTS_SENT = { dip: 0.5, shake: 0.04 };
const ROOTS_HOLD = { lens: -0.8, more: 0.35, shake: 0.06, glow: 0.24 };
/** Hauled through the air by a foe's Reeling Vine: snatched off one's feet. */
const REELED = { lift: 1.0, lens: -2.4, roll: 0.8, shake: 0.18 };
/** Coming down from a Vaulting Rush, heavier for each foe it lands among. */
const VAULT_LANDS = { dip: 1.2, lens: -0.8, more: 0.3, shake: 0.1, glow: 0.22 };
/** Rising out of a Barrow Sleep: the eye comes up out of the earth, and the view opens. */
const BARROW_RISES = { lift: 1.3, wide: 2.5, shake: 0.04 };
/** Landing from a Winged Vow or a Lone Wing, with the shield it brings. */
const WINGS_LAND = { dip: 0.6, glow: 0.24 };
const WINGS = new Set(['wingedVow', 'loneWing']);
/** A Gilded Wake set off beside a friend, felt by them: the speed of it, and a glint of gold. */
const GILDED_FRIEND = { wide: 1.6, lift: 0.3, glow: 0.2 };
/** Each landing while a Cloudstride lasts is felt by how hard it comes down, up to a limit. */
const CLOUD_LANDING = { dip: 0.12, most: 1.4 };
/** The fire a Scorched Exit leaves where the pyromancer stood, felt by anyone near it, by distance. */
const EXIT_FELT = 16;
const EXIT_BURSTS = { shake: 0.12, lens: -0.7 };
/** The shapes a beast's stance can be, so that leaving one (and only one of these) is felt. */
const BEASTS = new Set(['cat', 'bear']);

/**
 * The shaman's Skyfork leaping on from the one it struck to the next: each jump snatches the view in a little more,
 * a crackle felt in the hands.
 */
const CHAIN = { lens: 0.6, more: 0.35, shake: 0.03 };
/**
 * Riding a Galeleap: the eye is thrown up and the view opens with the gust; coming down from it, the weight of the
 * landing. A landing within `GALE_AIR` seconds of the leap is the leap's.
 */
const GALE = { lift: 1.3, wide: 3, shake: 0.04 };
const GALE_LAND = { dip: 1.1, shake: 0.09, lens: -0.8 };
const GALE_AIR = 2.5;
/** A Thunderhead brought down from the sky: felt by everyone near where it lands, most of all close by. */
const THUNDERHEAD_FELT = 40;
/** The colour of a storm's lightning at the edges of sight. */
export const STORMLIGHT = 0xbfd8ff;

/** The shaman's storms: each bolt that comes down is felt, and lights the sky, for anyone near where it strikes. */
const STORMS = new Set(['thunderhead', 'walkingStorm']);
/** How far off a storm's bolt can strike and still be felt, in metres. */
const BOLT_FELT = 26;

/**
 * The rogue's Duskstep: stepping out, the eye leans after her; pressed again, reeled back to where she left, it is
 * snatched in and turned a little, as if pulled by the collar.
 */
const STEP_OUT = { lift: -0.5, shake: 0.03 };
const STEP_BACK = { lens: -3.2, roll: 1.4, lift: 0.35, shake: 0.06, glow: 0.6 };
/** The colour of the rogue's shroud at the edges of her sight, and of her steps. */
export const VEIL = 0x9a6cff;
/** Striking out of the shroud: the veil torn away at the edges of sight, and the eye snatched in on the blow. */
const AMBUSH = { lens: -1.8, lift: -0.35, glow: 0.55 };
/** The shroud running out of its own accord: only the veil thinning away. */
const VEIL_LIFTS = 0.22;

/**
 * Steps through space that go back to where they came from: the rogue's Duskstep pressed again. A step is known
 * for one by where it lands alone, which is exactly where the same hero's last step left from, so it reads the
 * same online and off, and for anyone watching.
 */
export class WaysBack {
  private readonly left = new Map<number, { x: number; y: number; z: number }>();
  /** Hears a step through space. Returns true if it went back to the spot the same unit's last step left. */
  step(unit: number, from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): boolean {
    const was = this.left.get(unit);
    if (was && Math.hypot(to.x - was.x, to.y - was.y, to.z - was.z) < 0.05) {
      this.left.delete(unit);
      return true;
    }
    this.left.set(unit, { x: from.x, y: from.y, z: from.z });
    return false;
  }
  clear(): void {
    this.left.clear();
  }
}

/**
 * The templar's walls of light. Planting one, the eye dips with the blow of it going into the ground, and the edges
 * of sight catch its light; a great wall, harder. Her own wall broken in front of her is a jolt, the view snatched in.
 */
const PLANTS: Record<string, { dip: number; shake: number; glow: number; color?: number }> = {
  lightwall: { dip: 0.75, shake: 0.08, glow: 0.2 },
  rollingDawn: { dip: 0.6, shake: 0.06, glow: 0.16 },
  curtainOfDay: { dip: 1.2, shake: 0.18, glow: 0.3 },
  // The pyromancer's wall of ice, raised with a crack of frost.
  rimewall: { dip: 0.6, shake: 0.08, glow: 0.22, color: 0xbfe8ff },
  // The warrior's shield driven into the ground in front of him.
  plantedShield: { dip: 0.8, shake: 0.1, glow: 0.18, color: 0xd6e4ff },
};

/** The colour of frost at the edges of sight. */
export const FROSTLIGHT = 0xbfe8ff;
/** The cleric's morning light, as her circles and her Arresting Light are drawn, at the edges of sight. */
export const MORNLIGHT = 0x8fffe0;
/**
 * The Q button's circles, laid down by the player: the press of setting it down, harder for one that burns, and the
 * circle's light at the edges of sight.
 */
const CIRCLES: Record<string, { dip: number; lens: number; shake: number; color: number; glow: number }> = {
  sunward: { dip: 0.5, lens: -0.8, shake: 0.04, color: 0xffd36b, glow: 0.2 },
  pilgrimsHalo: { dip: 0.4, lens: -0.6, shake: 0.03, color: 0xffd36b, glow: 0.18 },
  scouringLight: { dip: 0.7, lens: -1.2, shake: 0.08, color: 0xffe9b0, glow: 0.26 },
  vigil: { dip: 0.4, lens: -0.7, shake: 0.03, color: MORNLIGHT, glow: 0.2 },
  carriedVigil: { dip: 0.3, lens: -0.5, shake: 0.02, color: MORNLIGHT, glow: 0.16 },
  briarPatch: { dip: 0.5, lens: -0.8, shake: 0.05, color: 0xb8f060, glow: 0.2 },
  caltrops: { dip: 0.3, lens: -0.4, shake: 0.03, color: 0xb47dff, glow: 0.16 },
};
/** A ring of frost going off: the player's own, harder for each foe it freezes; anyone else's, by distance. */
const FROST = { lens: -1.2, more: 0.3, shake: 0.07, glow: 0.28 };
const FROST_FELT = 14;
/** The cleric's Arresting Light coming down on its circle, harder for each foe it holds. */
const ARREST = { lens: -1.0, more: 0.35, shake: 0.06, glow: 0.26 };
/** The shaman's totems driven into the ground, and a Shudderstone's shudder felt by anyone near it. */
const TOTEMS: Record<string, { dip: number; shake: number; color: number; glow: number }> = {
  wellspringTotem: { dip: 0.5, shake: 0.06, color: 0x9fe6ff, glow: 0.18 },
  graniteTotem: { dip: 0.7, shake: 0.09, color: 0xffb46a, glow: 0.2 },
  mireTotem: { dip: 0.6, shake: 0.07, color: 0xc8d860, glow: 0.2 },
  shudderstoneTotem: { dip: 0.7, shake: 0.09, color: 0xffc890, glow: 0.2 },
};
const SHUDDER = { shake: 0.1, lens: -0.6 };
const SHUDDER_FELT = 14;
const SHATTER = { shake: 0.15, lens: -1.5, roll: 1, glow: 0.42 };
/** The colour of holy light at the edges of sight. */
export const HALLOW = 0xffd36b;
/** A blow that could not hurt the player: a glint of light at the edges of sight. */
const WARDED = 0.18;

/**
 * The warrior's tower shield. Every blow it stops is taken in the arm and the eye dips with it, a heavy one more;
 * broken, it is a jolt, the view snatched in and turned, and a flash of splintered iron at the edges of sight.
 */
const BRACE = { dip: 0.55, roll: 0.35, shake: 0.06 };
/** A blow this big is felt in full. */
const BRACE_FULL = 500;
const SHIELD_BROKEN = { lens: -2, roll: 1.4, dip: 0.8, shake: 0.22, glow: 0.3 };
/** Breaking an enemy's barrier or ward: a crisp shatter surge felt in both first-person and over-the-shoulder. */
export const BARRIER_SHATTER_LIGHT = 0xffe49c;
const ENEMY_BARRIER_BROKEN = { lens: -1.6, wide: 2.8, back: -0.22, roll: 1.2, hold: 0.045, shake: 0.16, glow: 0.36, shock: 0.5 };
/** Raising it: the eye settles a little behind it and the view draws in. */
const RAISED = { dip: 0.3, lens: -0.6 };
/** The colour of struck iron at the edges of sight. */
export const IRONLIGHT = 0xffc58a;
/**
 * The warrior's Avalanche: the eye is thrown up as he leaves the ground, and coming down on his foes it drops hard
 * and is snatched in, the edges of sight lit with dust and fire.
 */
const AVALANCHE_UP = { lift: 1.6, wide: 4, shake: 0.06 };
const AVALANCHE_DOWN = { dip: 1.9, lens: -2.6, roll: 1.1, glow: 0.32 };
/**
 * A roar: the warrior's own is a shout felt in the chest, the view drawn in and the edges of sight lit like steel.
 * A friend's roar that steels the player is a glint of the same.
 */
const ROARS = new Set(['rallyingRoar', 'dreadRoar', 'marchingRoar']);
const ROAR = { lens: -1.4, lift: 0.4, shake: 0.12, glow: 0.24 };
const STEELED = 0.2;
export const STEELLIGHT = 0xd6e4ff;
/** Run into by a charge: the view snatched in and thrown aside. The knock that follows shakes it on its own. */
const RAMMED = { lens: -1.8, roll: 1.6, dip: 0.6 };

/** How far off a hammer of light can come down and still be felt, in metres. */
const HAMMER_FELT = 34;

/**
 * The alternate ultimates that strike. Riftcleave: the eye rises with the axe going up, and goes down with it into
 * the ground as the ground breaks; the breaking is felt along the line by everyone near it, and lights the edges of
 * sight of the one who swung when it catches someone. Ember Rain: each coal felt where it lands, by distance.
 */
const RIFT_RAISED = 0.7;
const RIFT_FELT = 28;
const RIFT_BREAKS = { dip: 1.7, roll: 0.9, shake: 0.26, lens: -1.8, glow: 0.3 };
/** The colour of broken earth at the edges of sight. */
export const EARTHLIGHT = 0xffb46a;
const EMBER_FELT = 18;
const EMBER_FALLS = { shake: 0.09, lens: -0.55 };
/**
 * Hundred Knives: the eye whips round with the throw, and is snatched in by each foe it strikes. Dirge of Dusk: a
 * toll, heavier for each foe it strikes; struck by one, dusk falls at the edges of sight.
 */
const KNIVES = { roll: 2.6, lens: -1.2, more: 0.45, shake: 0.12, glow: 0.3 };
const DIRGE = { lens: -1.4, more: 0.4, dip: 0.8, shake: 0.16, glow: 0.34 };
/** The colour of the day's end at the edges of sight. */
export const DUSKFALL = 0xff8ac8;
const DIRGED = { lens: -1.2, dip: 0.45, glow: 0.34 };
/**
 * Bonetide: the ground heaves as the six come up round him. Pale Acre: the blighting hand dips, then each draught of
 * life the ground draws back to him swells the green at the edges of his sight, as a drain's does; standing on a
 * foe's, the player's own edges darken.
 */
const BONETIDE = { dip: 1.0, lens: -1.3, shake: 0.2, glow: 0.3 };
const BLIGHT = { dip: 0.6, shake: 0.08, glow: 0.18 };
const ACRE_GULP = 0.12;
const ACRE_FULL = 0.45;
/** How fast the glow of the ground's draughts fades: slower than a drain's swallow, so each one is seen. */
const ACRE_FADES = 3;
const ACRE_DRAINED = 0.42;

/**
 * The alternate ultimates that guard and heal. Unbroken: a shout felt in the chest, gold at the edges of sight, and a
 * glint of it for each friend it reaches. Suncrowned: the crown lifts her and opens the view. Moonless Hour: the view
 * draws in as dusk takes her, a glint of it for each friend it hides, and leaving it early with a blow is an ambush.
 * Anoint: the cleric's hand lifts with the blessing, and whoever it lands on is lifted by it. Walking Storm: the
 * storm takes hold of him, and each crack of it that finds a foe is felt. Deepwell Totem: driven into the ground, with spring water at the edges of sight.
 */
const UNBROKEN = { lens: -1.8, lift: 0.6, shake: 0.16, glow: 0.3 };
const UNBROKEN_FRIEND = 0.24;
const SUNCROWNED = { lift: 0.9, wide: 3.5, shake: 0.08, glow: 0.4 };
const MOONLESS = { lens: -2.4, lift: -0.3, glow: 0.42 };
const MOONLESS_FRIEND = 0.28;
const ANOINTING = { lift: 0.5, glow: 0.24 };
const WALKING_STORM = { lift: 0.7, wide: 3, shake: 0.12, glow: 0.36 };
const STORM_CRACK = { lens: -0.35, more: 0.2, shake: 0.05 };
const DEEPWELL = { dip: 0.8, shake: 0.1, glow: 0.26 };
/** The colour of spring water at the edges of sight. */
export const SPRINGLIGHT = 0x9fe6ff;

/**
 * Struck by a foe's great blow: the view snatched in (`lens`), the eye knocked down by it (`dip`, or thrown up when
 * below zero) and turned aside (`roll`), and the blow's own colour at the edges of sight. The shake and the red at
 * the edges are the game's, by the size of the wound, so none is added here. A blow mostly taken on a shield is
 * felt the less for it.
 */
interface Struck {
  lens: number;
  dip: number;
  roll: number;
  color: number;
  glow: number;
}
export const STRUCK: Record<string, Struck> = {
  // Fire: the meteors press the eye down into the blast; a lance runs into the chest.
  cinderfall: { lens: -1.6, dip: 1.2, roll: 0.8, color: HEAT, glow: 0.4 },
  starfallRide: { lens: -1.3, dip: 1.0, roll: 0.6, color: HEAT, glow: 0.34 },
  emberRain: { lens: -0.5, dip: 0.3, roll: 0.3, color: HEAT, glow: 0.18 },
  scorchedExit: { lens: -0.6, dip: 0.3, roll: 0.3, color: HEAT, glow: 0.2 },
  flameLance: { lens: -1.0, dip: 0.2, roll: 0.5, color: HEAT, glow: 0.22 },
  ricochetLance: { lens: -1.0, dip: 0.2, roll: 0.5, color: HEAT, glow: 0.22 },
  // The warrior comes down on top of the player; the ground breaks under their feet and throws the eye up.
  avalanche: { lens: -1.4, dip: 1.4, roll: 0.9, color: IRONLIGHT, glow: 0.3 },
  riftcleave: { lens: -0.8, dip: -1.2, roll: 1.0, color: EARTHLIGHT, glow: 0.3 },
  // A hammer of light from above.
  sunhammer: { lens: -1.0, dip: 1.0, roll: 0, color: HALLOW, glow: 0.28 },
  // The rogue: a marked wound opening wide, and her knives all about.
  killingMark: { lens: -2.0, dip: 0.6, roll: 1.4, color: VEIL, glow: 0.4 },
  hundredKnives: { lens: -0.8, dip: 0.2, roll: 1.0, color: VEIL, glow: 0.24 },
  // The dead: the giant's smash from above, the tide's claws, a lance of bone run through.
  ossuaryGiant: { lens: -1.6, dip: 1.5, roll: 0.6, color: DRAIN, glow: 0.32 },
  bonetide: { lens: -0.5, dip: 0.3, roll: 0.6, color: DRAIN, glow: 0.18 },
  marrowLance: { lens: -1.0, dip: 0.3, roll: 0.4, color: DRAIN, glow: 0.2 },
  // A bear's swipe rakes the eye across.
  elderbear: { lens: -0.9, dip: 0.5, roll: 1.4, color: 0, glow: 0 },
  denkeeper: { lens: -0.9, dip: 0.5, roll: 1.4, color: 0, glow: 0 },
  redmaw: { lens: -0.9, dip: 0.5, roll: 1.4, color: 0, glow: 0 },
  // Lightning jolts the eye upright. A storm's bolt is lit where it lands already, so only the jolt is added.
  boltFromTheBlue: { lens: -1.0, dip: -0.8, roll: 0.4, color: STORMLIGHT, glow: 0.3 },
  thunderhead: { lens: 0, dip: -0.5, roll: 0.5, color: 0, glow: 0 },
  walkingStorm: { lens: 0, dip: -0.5, roll: 0.5, color: 0, glow: 0 },
};
/** Ticks within which a second blow of the same kind is felt as the first, so that a rain of them is one. */
const STRUCK_GAP = 12;

/**
 * Held fast by a foe: the cold snapping shut, the roots dragging the eye down, the light pinning it in place, each
 * with its own colour at the edges of sight. A foe's ribs torn up round the player are felt as they are cast.
 */
const HELD: Record<string, { lens: number; dip: number; color: number; glow: number }> = {
  frostRing: { lens: -1.4, dip: 0.2, color: FROSTLIGHT, glow: 0.42 },
  snaringRoots: { lens: -1.0, dip: 0.8, color: LEAFLIGHT, glow: 0.34 },
  arrestingLight: { lens: -1.2, dip: 0.5, color: MORNLIGHT, glow: 0.36 },
};

/**
 * Stunned: the view draws in and the eye sags, then it sways slowly from side to side, in degrees and radians a
 * second, for as long as the stun holds. It comes in over `rise` seconds and dies away over the last `fade`.
 */
const DAZE = { lens: -1.2, dip: 0.4, roll: 1.6, sag: 0.5, rate: 5, rise: 0.15, fade: 0.5 };

/**
 * Each hero's own colour, as the menu and the display draw them: a foe felled by the player lights the edges of
 * their sight with it, and so does their ultimate coming ready.
 */
export const HERO_LIGHT: Record<HeroId, number> = {
  warrior: 0xe0662a,
  templar: 0xf2b632,
  pyromancer: 0xff7a2a,
  necromancer: 0x58c66a,
  rogue: 0x9a5ce6,
  druid: 0x6fb53a,
  cleric: 0x3fcdb8,
  shaman: 0x4f8df0,
};
/** Which hero each ability belongs to, from the book of numbers, so the feel knows whose blows are the player's. */
const ABILITY_HERO = new Map<string, HeroId>();
for (const [hero, data] of Object.entries(HERO_DATA) as Array<[HeroId, Record<string, unknown>]>) {
  for (const [key, value] of Object.entries(data)) if (value && typeof value === 'object' && !Array.isArray(value)) ABILITY_HERO.set(key, hero);
  for (const names of Object.values((data.forms ?? {}) as Record<string, readonly string[]>)) for (const name of names) ABILITY_HERO.set(name, hero);
}
for (const key of ['names', 'slots', 'forms']) ABILITY_HERO.delete(key);
export const heroOfAbility = (ability: string): HeroId | undefined => ABILITY_HERO.get(ability);
/**
 * A foe felled by the player: the arms stop dead on it for a moment, the view is snatched in, and the edges of
 * sight light up in the hero's own colour. Each defeat in a run is heavier than the one before, up to the fourth.
 */
const FELLED = { lens: -1.5, more: 0.4, hold: 0.07, holdMore: 0.015, glow: 0.42, glowMore: 0.06, most: 3, shake: 0.05 };
/** The player's ultimate comes ready: a breath in, the view opening a little, and their colour at the edges. */
const ULT_READY = { lift: 0.35, wide: 1.4, glow: 0.4 };

/** How long a chorus takes to reach a friend this many metres away. */
export const chorusDelay = (metres: number): number => Math.min(0.4, metres / CHORUS_SPEED);

/** Seconds after one defeat within which the next counts toward a run of them. */
export const STREAK_GAP = 4.5;

/** What the feel asks of the rest of the game. */
export interface FeelHooks {
  /** Adds to the shake of the whole view, 0 to 1. */
  shake(amount: number): void;
  /** Lights the edges of the player's sight in a colour, for a moment. */
  flash?(color: number, amount: number): void;
  /** Local visual hitstop (seconds) for the player's own 3rd-person body and crosshair punch (zero sim stall). */
  hitstop?(seconds: number): void;
  /** Radial impact/shock pulse strength (0..1), consumed by post-FX when available. */
  shock?(strength: number): void;
}

/** What the game knows when an event comes in. */
export interface FeelContext {
  /** The player's own unit. */
  me: number;
  /** The rules' tick now. Several shots let go in one tick are one throw. */
  tick: number;
  /** Where the player stands. */
  at: { x: number; y: number; z: number };
  /** True if this unit's work is the player's: the player, or something of theirs. */
  mine(unit: number | null): boolean;
  /** True if this unit counts for a run of defeats: a hero or a dummy, not a summoned thing. */
  counts(unit: number): boolean;
}

export class Feel {
  /** Extra tip of the eye, in radians, up positive. */
  pitch = 0;
  /** Extra roll of the eye, in radians. */
  roll = 0;
  /** Extra field of view, in degrees. */
  fov = 0;
  /** 3rd-person over-the-shoulder recoil/pull distance in metres (+ pulls back, - punches in). */
  shoulderBack = 0;
  /** 3rd-person over-the-shoulder lateral kick in metres. */
  shoulderSide = 0;
  /** 3rd-person over-the-shoulder vertical kick in metres. */
  shoulderUp = 0;
  /** 3rd-person over-the-shoulder roll accent in radians. */
  shoulderRoll = 0;
  /** Heroic ultimate camera pull-back driver (0..1+). */
  ultZoom = 0;
  /** How many foes the player has put down in a row, each within `STREAK_GAP` of the last. */
  streak = 0;

  private readonly lift = new Punch(22);
  private readonly tilt = new Punch(16);
  private readonly lens = new Punch(13);
  private readonly wide = new Punch(6.5);
  private readonly sBack = new Punch(11);
  private readonly sSide = new Punch(12);
  private readonly sUp = new Punch(12);
  private readonly sRoll = new Punch(15);
  private readonly sUlt = new Punch(4.5);
  /** Seconds the arms are held still for, on a blow that has just landed. */
  private hold = 0;
  /** A blow struck whose swing has yet to reach its target on screen, and in how many seconds it will. */
  private coming: { blow: Blow; side: number; in: number } | null = null;
  private side = 1;
  private lastThrow = -1;
  private lastRam = -1;
  /** The tick a light shot of the player's last landed in. */
  private lastLight = -100;
  private clock = 0;
  private lastKill = -100;
  /** The beast's shape the player wears, if any. */
  private shape = '';
  /** True while the player's own flame pours. */
  private pouring = false;
  /** How warm the edges of sight are from the player's own flame, 0 to `HEAT_FULL`, flickering a little. */
  heat = 0;
  private warmth = 0;
  /** True while the player's own drain holds a foe. */
  private drinking = false;
  private thirst = 0;
  private swell = 0;
  /** The glow of the player's own blighted ground's draughts, coming back to them. */
  private bloom = 0;
  /** How strongly the player's own drain lights the edges of their sight, 0 to about 0.6. */
  drink = 0;
  /** How dark the edges of sight are from the player's own life being drawn out of them. */
  drained = 0;
  /** The tick the player was last cleansed in: a chorus cleanses everyone it reaches, just before it is let go. */
  private cleansedTick = -1;
  /** Seconds until a friend's chorus reaches the player, or below zero for none on its way. */
  private relief = -1;
  /** The player's own piercing shots still in the air: how many bodies each has gone through, and when it left. */
  private readonly through = new Map<number, { bodies: number; tick: number }>();
  /** The player's own steps through space, to know one that goes back. */
  private readonly ways = new WaysBack();
  /** True if the player's last step through space took them back to where the one before it left from. */
  steppedBack = false;
  /** True while the player is hidden in a shroud, and the tick they last threw or struck in. */
  private veiled = false;
  private lastStrike = -1;
  /** The player's own walls of light still standing. */
  private readonly walls = new Map<number, number>();
  /** The tick a blow last glanced off the player, so that a spray of them is one glint. */
  private lastWard = -1;
  /** Health given back to the player not yet told, the colour of whoever gave most of it, and when the last was told. */
  private mendPool = 0;
  private mendColor = MENDLIGHT;
  private mendAt = -100;
  /** The glow of the last health told: how bright at its height, and how long since it began to come up. */
  private mendGlow = 0;
  private mendFor = 0;
  /** The player's own Skyfork's jumps this tick, so that each jump on is felt a little more. */
  private forkTick = -1;
  private forks = 0;
  /** The clock time the player last rode a Galeleap, so that its landing is felt as its own. */
  private leaptAt = -100;
  /** The player's own tower shield while it is up, or 0. */
  private shield = 0;
  /** The player's own Riftcleaves on their way, by strike. */
  private readonly rifts = new Set<number>();
  /** The tick a friend's Moonless Hour would leave the player of itself, so that leaving it sooner is known as a blow. */
  private hiddenUntil = -1;
  /** The tick the player's Cloudstride ends, while their landings are felt. */
  private cloudUntil = -1;
  /** The player's own Scorched Exits still to burst, by strike. */
  private readonly exits = new Set<number>();
  /** The player's own Arresting Lights still to come down, by strike. */
  private readonly arrests = new Set<number>();
  /** The player's own Snaring Roots still to come up, by strike. */
  private readonly roots = new Set<number>();
  /** The player's own Bolts from the Blue still to land, by strike. */
  private readonly bolts = new Set<number>();
  /** The tick the player was last struck by each of a foe's great blows, so that a rain of one kind is felt once. */
  private readonly struckAt = new Map<string, number>();
  /** Seconds the player stays stunned, and how long they have been, for the sway of it. */
  private dazed = 0;
  private dazedFor = 0;
  /** The hero the player is, as their own blows and casts tell it. */
  private hero: HeroId | undefined;

  constructor(private readonly hooks: FeelHooks) {}

  reset(): void {
    for (const p of [this.lift, this.tilt, this.lens, this.wide, this.sBack, this.sSide, this.sUp, this.sRoll, this.sUlt]) p.x = p.v = 0;
    this.pitch = this.roll = this.fov = 0;
    this.shoulderBack = this.shoulderSide = this.shoulderUp = this.shoulderRoll = this.ultZoom = 0;
    this.hold = 0;
    this.coming = null;
    this.streak = 0;
    this.lastKill = -100;
    this.lastThrow = this.lastRam = -1;
    this.shape = '';
    this.pouring = false;
    this.heat = this.warmth = 0;
    this.drinking = false;
    this.thirst = this.swell = this.bloom = this.drink = this.drained = 0;
    this.through.clear();
    this.cleansedTick = -1;
    this.relief = -1;
    this.ways.clear();
    this.steppedBack = false;
    this.veiled = false;
    this.lastStrike = -1;
    this.walls.clear();
    this.lastWard = -1;
    this.mendPool = 0;
    this.mendAt = -100;
    this.mendGlow = this.mendFor = 0;
    this.forkTick = -1;
    this.forks = 0;
    this.leaptAt = -100;
    this.shield = 0;
    this.rifts.clear();
    this.hiddenUntil = -1;
    this.cloudUntil = -1;
    this.exits.clear();
    this.arrests.clear();
    this.roots.clear();
    this.bolts.clear();
    this.struckAt.clear();
    this.dazed = this.dazedFor = 0;
    this.hero = undefined;
  }

  /** The time the arms are to move on by this frame: nearly none while a landed blow holds them. */
  armsDt(dt: number): number {
    if (this.hold <= 0) return dt;
    const held = Math.min(dt, this.hold);
    this.hold -= dt;
    return dt - held + held * 0.06;
  }

  /** True while a landed blow holds the arms. */
  get holding(): boolean {
    return this.hold > 0;
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.clock += dt;
    if (this.relief >= 0) {
      this.relief -= dt;
      if (this.relief < 0) {
        this.wide.punch(RELIEF.wide);
        this.lift.punch(RELIEF.lift);
        this.hooks.flash?.(DAWN_RUSH, RELIEF.glow);
      }
    }
    if (this.coming) {
      this.coming.in -= dt;
      if (this.coming.in <= 0) {
        this.land(this.coming.blow, this.coming.side);
        this.coming = null;
      }
    }
    // The flame's heat comes up over a quarter of a second and goes as quickly, with a flicker in it.
    this.warmth = Math.min(1, Math.max(0, this.warmth + (this.pouring ? dt : -dt) / 0.25));
    this.heat = this.warmth * HEAT_FULL * (0.85 + 0.15 * Math.sin(this.clock * 23));
    // A drain's glow comes up as the grasp takes and swells with each draught; drawn on, the player's own edges darken.
    this.thirst = Math.min(1, Math.max(0, this.thirst + (this.drinking ? dt : -dt) / 0.2));
    this.swell *= Math.exp(-6 * dt);
    this.bloom *= Math.exp(-ACRE_FADES * dt);
    this.drink = this.thirst * DRAIN_HELD + this.swell + this.bloom;
    this.drained *= Math.exp(-3.5 * dt);
    // Health given back and not yet told: told when the last glow has had its time, or let fade.
    if (this.mendPool > 0) {
      if (this.mendPool < MEND.floor) this.mendPool *= Math.exp(-MEND.fades * dt);
      else if (this.clock - this.mendAt >= MEND.gap) this.mend();
    }
    if (this.mendGlow > 0) {
      this.mendFor += dt;
      const level = this.mendLevel();
      if (level > 0) this.hooks.flash?.(this.mendColor, level);
      else this.mendGlow = 0;
    }
    if (this.drained < 1e-3) this.drained = 0;
    // Stunned, the eye hangs and sways from side to side until the stun lets go.
    let sway = 0, sag = 0;
    if (this.dazed > 0) {
      this.dazed = Math.max(0, this.dazed - dt);
      this.dazedFor += dt;
      const held = Math.min(1, this.dazedFor / DAZE.rise, this.dazed / DAZE.fade);
      sway = DAZE.roll * held * Math.sin(this.dazedFor * DAZE.rate);
      sag = DAZE.sag * held;
    }
    this.pitch = (this.lift.step(dt) - sag) * DEG;
    this.roll = (this.tilt.step(dt) + sway) * DEG;
    this.fov = this.lens.step(dt) + this.wide.step(dt);
    this.shoulderBack = this.sBack.step(dt);
    this.shoulderSide = this.sSide.step(dt);
    this.shoulderUp = this.sUp.step(dt);
    this.shoulderRoll = this.sRoll.step(dt) * DEG;
    this.ultZoom = this.sUlt.step(dt);
  }

  /** Local visual hitstop: holds FPS arms and notifies OTS body + crosshair without stalling the sim. */
  private freeze(seconds: number): void {
    if (seconds <= 0) return;
    this.hold = Math.max(this.hold, seconds);
    this.hooks.hitstop?.(seconds);
  }

  /** The player let their ultimate go. */
  ultimate(): void {
    this.wide.punch(7.5);
    this.lift.punch(-0.8);
    this.sUlt.punch(1);
    this.sBack.punch(0.25);
    this.hooks.shake(0.24);
    this.hooks.shock?.(0.65);
  }

  /** The player's held flame gives out: let go, it eases off; burned dry, the staff coughs and kicks up. */
  flameOut(dry: boolean): void {
    this.pouring = false;
    if (!dry) {
      this.lift.punch(0.2);
      return;
    }
    this.side = -this.side;
    this.lift.punch(0.8);
    this.tilt.punch(0.6 * this.side);
    this.hooks.shake(0.05);
  }

  /** The beast whose shape the player has taken starts up into the picture. A bear comes down with all its weight. */
  beastUp(form: string): void {
    if (form !== 'bear') return;
    this.side = -this.side;
    this.coming = { blow: BEAR_LANDS, side: this.side, in: BEAR_LANDS.at };
  }

  /** Tells the health given back since the last glow: the healer's colour at the edges, and a lift for a great one. */
  private mend(): void {
    const glow = Math.min(MEND.most, MEND.glow + this.mendPool * MEND.per);
    // A glow on one still going comes up from where that one is, never darker.
    const now = this.mendLevel();
    this.mendGlow = Math.max(glow, now);
    this.mendFor = MEND.rise * Math.asin(Math.min(1, now / this.mendGlow)) * (2 / Math.PI);
    if (this.mendPool >= MEND.big) this.lift.punch(MEND.lift);
    this.mendPool = 0;
    this.mendAt = this.clock;
  }

  /** How bright the glow of health given back is now: up as a quarter wave, down as a half one. */
  private mendLevel(): number {
    if (this.mendGlow <= 0) return 0;
    const t = this.mendFor;
    if (t < MEND.rise) return this.mendGlow * Math.sin((t / MEND.rise) * (Math.PI / 2));
    const x = (t - MEND.rise) / (MEND.fade + this.mendGlow * MEND.longer);
    return x >= 1 ? 0 : this.mendGlow * (0.5 + 0.5 * Math.cos(x * Math.PI));
  }

  /** Out of hiding: torn away by a blow struck from it (`ambush`), or thinning away as it runs out. */
  private unveiled(ambush: boolean): void {
    if (ambush) {
      this.lens.punch(AMBUSH.lens);
      this.lift.punch(AMBUSH.lift);
      this.hooks.flash?.(VEIL, AMBUSH.glow);
    } else {
      this.hooks.flash?.(VEIL, VEIL_LIFTS);
    }
  }

  /** One pulse of something the player holds on: the eye jostled a little, one side then the other. */
  private pulse(pour: { lift: number; roll: number }): void {
    this.side = -this.side;
    this.lift.punch(pour.lift);
    this.tilt.punch(pour.roll * this.side);
  }

  /** Hears one thing that happened in the rules. Returns true if it was a defeat that adds to the player's run. */
  handle(ev: SimEvent, c: FeelContext): boolean {
    if ('ability' in ev && 'unit' in ev && ev.unit === c.me && ev.type !== 'effect' && ev.type !== 'effectEnd') this.hero = heroOfAbility(ev.ability) ?? this.hero;
    switch (ev.type) {
      case 'fire': {
        if (ev.unit !== c.me) break;
        this.lastStrike = c.tick;
        if (PIERCING.has(ev.ability)) {
          for (const [id, shot] of this.through) if (c.tick - shot.tick > 120) this.through.delete(id);
          this.through.set(ev.projectile, { bodies: 0, tick: c.tick });
        }
        if (c.tick === this.lastThrow) break;
        this.lastThrow = c.tick;
        const t = THROWS[ev.ability];
        if (!t) break;
        this.side = -this.side;
        this.lift.punch(t.lift);
        this.tilt.punch(t.roll * this.side);
        const w = Math.min(1, t.lift / 1.5);
        this.sBack.punch(0.04 + 0.14 * w);
        this.sSide.punch(0.025 * w * this.side);
        this.sRoll.punch(t.roll * 0.55 * this.side);
        if (t.shake > 0) this.hooks.shake(t.shake);
        break;
      }
      case 'ray': {
        const pour = ev.unit === c.me ? POURS[ev.ability] : undefined;
        if (pour) this.pulse(pour);
        break;
      }
      case 'impact': {
        // A shot of the player's that goes through one body and on into the next.
        const shot = ev.hitUnit !== null ? this.through.get(ev.projectile) : undefined;
        if (!shot) break;
        shot.bodies++;
        if (shot.bodies < 2) break;
        this.lens.punch(-(SKEWER.lens + SKEWER.more * Math.min(3, shot.bodies - 2)));
        this.lift.punch(-SKEWER.dip);
        this.hooks.shake(SKEWER.shake);
        break;
      }
      case 'channelEnd':
        if (ev.unit === c.me && GRASPS[ev.ability]) this.drinking = false;
        if (ev.unit === c.me && ev.ability === 'rootfast') {
          this.lift.punch(UPROOTED.lift);
          this.wide.punch(UPROOTED.wide);
        }
        break;
      case 'channelStart': {
        if (ev.unit === c.me && ev.ability === 'rootfast') {
          this.lift.punch(-ROOTFAST.dip);
          this.lens.punch(ROOTFAST.lens);
          this.hooks.shake(ROOTFAST.shake);
          this.hooks.flash?.(LEAFLIGHT, ROOTFAST.glow);
          break;
        }
        const grasp = ev.unit === c.me ? GRASPS[ev.ability] : undefined;
        if (grasp) {
          this.drinking = true;
          this.lift.punch(grasp.lift);
          this.lens.punch(grasp.lens);
          this.hooks.shake(grasp.shake);
          break;
        }
        const lit = ev.unit === c.me ? IGNITIONS[ev.ability] : undefined;
        if (!lit) break;
        this.pouring = true;
        this.lift.punch(lit.lift);
        this.lens.punch(lit.lens);
        this.hooks.shake(lit.shake);
        break;
      }
      case 'arc': {
        // Each crack of the player's own leash of lightning bucks in the hand like a pulse of a held beam.
        const pour = ev.unit === c.me ? POURS[ev.ability] : undefined;
        if (pour) {
          this.pulse(pour);
          break;
        }
        if (ev.ability === 'skyfork' && ev.unit === c.me) {
          this.forks = c.tick === this.forkTick ? this.forks + 1 : 1;
          this.forkTick = c.tick;
          this.lens.punch(-(CHAIN.lens + CHAIN.more * (this.forks - 1)));
          this.hooks.shake(CHAIN.shake);
          break;
        }
        // A bolt of a storm: a crack felt by distance, and a flash of white-blue at the edges of sight close by.
        if (!STORMS.has(ev.ability)) break;
        const d = Math.hypot(ev.to.x - c.at.x, ev.to.y - c.at.y, ev.to.z - c.at.z);
        const near = Math.max(0, 1 - d / BOLT_FELT);
        if (near <= 0) break;
        this.hooks.shake(0.16 * near);
        if (near > 0.35) this.hooks.flash?.(STORMLIGHT, 0.22 * near);
        this.lens.punch(-0.6 * near);
        break;
      }
      case 'beam':
        // The charged lance: the fuller it was, the harder it bucks.
        if (ev.unit !== c.me) break;
        this.lift.punch(0.6 + ev.charge * 1.6);
        this.lens.punch(-(0.5 + ev.charge * 1.5));
        this.sBack.punch(0.14 + ev.charge * 0.28);
        this.sUp.punch(0.03 + ev.charge * 0.05);
        // Through whoever it finds, and lit with its heat when it finds someone.
        if (ev.hits > 0) {
          this.lens.punch(LANCE_HITS.lens * Math.min(ev.hits, 3));
          this.hooks.flash?.(HEAT, LANCE_HITS.glow);
          if (ev.charge >= 0.4) this.freeze(0.035 + ev.charge * 0.015);
          this.hooks.shock?.(0.25 + ev.charge * 0.25);
        }
        break;
      case 'melee': {
        if (ev.unit !== c.me) break;
        this.lastStrike = c.tick;
        const b = blowOf(ev.ability);
        this.side = -this.side;
        if (ev.hits <= 0) {
          // A swing through the air only sways the eye.
          this.tilt.punch(b.roll * 0.4 * this.side);
          break;
        }
        // It lands when the swing on screen reaches the target.
        this.coming = { blow: b, side: this.side, in: b.at };
        break;
      }
      case 'strikeCall':
        // The mace goes up to call the hammer down: the eye lifts with the arm.
        if (ev.unit === c.me && ev.kind === 'sunhammer') this.lift.punch(0.5);
        if (ev.unit === c.me && ev.kind === 'riftcleave') this.rifts.add(ev.strike);
        if (ev.unit === c.me && ev.kind === 'scorchedExit') this.exits.add(ev.strike);
        if (ev.unit === c.me && ev.kind === 'arrestingLight') this.arrests.add(ev.strike);
        if (ev.unit === c.me && ev.kind === 'boltFromTheBlue') {
          this.bolts.add(ev.strike);
          this.lift.punch(BOLT_CALLED.lift);
        }
        if (ev.unit === c.me && ev.kind === 'snaringRoots') {
          this.roots.add(ev.strike);
          this.lift.punch(-ROOTS_SENT.dip);
          this.hooks.shake(ROOTS_SENT.shake);
        }
        break;
      case 'strikeLand': {
        if (ev.kind === 'boltFromTheBlue') {
          // His own bolt landing, more for each it strikes; anyone else's, a crack felt by distance.
          if (this.bolts.delete(ev.strike)) {
            this.lens.punch(BOLT_LANDS.lens - BOLT_LANDS.more * Math.min(ev.hits, 3));
            this.hooks.shake(BOLT_LANDS.shake);
            if (ev.hits > 0) this.hooks.flash?.(STORMLIGHT, BOLT_LANDS.glow);
            break;
          }
          const near = Math.max(0, 1 - Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z) / BOLT_FELT);
          if (near > 0) this.hooks.shake(0.08 * near);
          break;
        }
        if (ev.kind === 'snaringRoots') {
          // The roots coming up under them: a grip felt by how many they hold.
          if (!this.roots.delete(ev.strike) || ev.hits === 0) break;
          this.lens.punch(ROOTS_HOLD.lens - ROOTS_HOLD.more * Math.min(ev.hits, 3));
          this.hooks.shake(ROOTS_HOLD.shake);
          this.hooks.flash?.(LEAFLIGHT, ROOTS_HOLD.glow);
          break;
        }
        if (ev.kind === 'arrestingLight') {
          // The light comes down on the player's circle: harder for each foe it holds there.
          if (!this.arrests.delete(ev.strike)) break;
          this.lens.punch(ARREST.lens - ARREST.more * Math.min(ev.hits, 3));
          this.hooks.shake(ARREST.shake);
          if (ev.hits > 0) this.hooks.flash?.(MORNLIGHT, ARREST.glow);
          break;
        }
        if (ev.kind === 'scorchedExit') {
          // The fire left on the spot she stepped from: felt by distance, and lit for her if it caught anyone.
          const mine = this.exits.delete(ev.strike);
          const near = Math.max(0, 1 - Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z) / EXIT_FELT);
          if (near > 0) {
            this.hooks.shake(EXIT_BURSTS.shake * near);
            if (ev.hits > 0 || !mine) this.lens.punch(EXIT_BURSTS.lens * near);
          }
          if (mine && ev.hits > 0) this.hooks.flash?.(HEAT, 0.2);
          break;
        }
        if (ev.kind === 'riftcleave') {
          // The ground breaks along the line: felt by the nearest point of it.
          const mine = this.rifts.delete(ev.strike);
          const fx = -Math.sin(ev.yaw), fz = -Math.cos(ev.yaw);
          const along = Math.max(0, Math.min(ev.length, (c.at.x - ev.pos.x) * fx + (c.at.z - ev.pos.z) * fz));
          const d = Math.hypot(ev.pos.x + fx * along - c.at.x, ev.pos.z + fz * along - c.at.z);
          const near = mine ? 1 : Math.max(0, 1 - d / RIFT_FELT);
          if (near <= 0) break;
          this.hooks.shake(RIFT_BREAKS.shake * near * (ev.hits > 0 ? 1 : 0.6));
          if (!mine) {
            this.lens.punch(RIFT_BREAKS.lens * 0.4 * near);
            break;
          }
          // The axe goes into the ground, and the eye goes down with it.
          this.side = -this.side;
          this.lift.punch(-RIFT_BREAKS.dip);
          this.tilt.punch(RIFT_BREAKS.roll * this.side);
          this.sBack.punch(-0.2);
          this.sUp.punch(-0.08);
          this.sRoll.punch(0.9 * this.side);
          if (ev.hits <= 0) break;
          this.lens.punch(RIFT_BREAKS.lens);
          this.hooks.flash?.(EARTHLIGHT, RIFT_BREAKS.glow);
          this.freeze(0.05);
          this.hooks.shock?.(0.55);
          break;
        }
        if (ev.kind === 'ember') {
          // One coal of a rain, felt where it lands.
          const d = Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z);
          const near = Math.max(0, 1 - d / EMBER_FELT);
          if (near <= 0) break;
          this.hooks.shake(EMBER_FALLS.shake * near);
          if (ev.hits > 0) this.lens.punch(EMBER_FALLS.lens * near);
          break;
        }
        // A hammer of light felt where it lands, by whoever stands near, most of all the one who called it.
        if (ev.kind !== 'sunhammer') break;
        const d = Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z);
        const near = Math.max(0, 1 - d / HAMMER_FELT);
        if (near <= 0) break;
        this.hooks.shake((ev.hits > 0 ? 0.16 : 0.1) * near);
        if (ev.hits > 0 && near > 0.3) this.lens.punch(-0.8 * near);
        break;
      }
      case 'cast': {
        if (ev.ability === 'ribcage' && ev.target === c.me && ev.unit !== c.me) {
          // Ribs torn up around the player by a foe.
          this.lens.punch(CAGED.lens);
          this.hooks.shake(CAGED.shake);
          this.hooks.flash?.(DRAIN, CAGED.glow);
          break;
        }
        if (ev.ability === 'brittleHex' && ev.target === c.me && ev.unit !== c.me) {
          this.lens.punch(HEXED.lens);
          this.hooks.flash?.(0xe8f0dc, HEXED.glow);
          break;
        }
        if (ev.ability === 'reelingVine' && ev.target === c.me && ev.unit !== c.me) {
          // Caught by a foe's vine and hauled off one's feet.
          this.side = -this.side;
          this.lift.punch(REELED.lift);
          this.lens.punch(REELED.lens);
          this.tilt.punch(REELED.roll * this.side);
          this.hooks.shake(REELED.shake);
          this.hooks.flash?.(LEAFLIGHT, 0.2);
          break;
        }
        if (ev.unit !== c.me) break;
        // A dash or a storm of knives brings the rogue out of her shroud as a thrown knife does.
        this.lastStrike = c.tick;
        if (ev.ability === 'radiantRebuff') {
          // A shove of holy fire: the eye leans into it.
          this.lift.punch(-0.7);
          this.lens.punch(-1.6);
          break;
        }
        if (ev.ability === 'avalanche') {
          this.lift.punch(AVALANCHE_UP.lift);
          this.wide.punch(AVALANCHE_UP.wide);
          this.sBack.punch(0.38);
          this.sUp.punch(-0.08);
          this.hooks.shake(AVALANCHE_UP.shake);
          break;
        }
        if (ev.ability === 'riftcleave') {
          // The axe goes up: the eye rises with it.
          this.lift.punch(RIFT_RAISED);
          break;
        }
        if (ev.ability === 'suncrowned') {
          this.lift.punch(SUNCROWNED.lift);
          this.wide.punch(SUNCROWNED.wide);
          this.sUlt.punch(0.7);
          this.hooks.shake(SUNCROWNED.shake);
          this.hooks.flash?.(HALLOW, SUNCROWNED.glow);
          break;
        }
        if (ev.ability === 'anoint') {
          this.lift.punch(ANOINTING.lift);
          this.hooks.flash?.(DAWN_RUSH, ANOINTING.glow);
          break;
        }
        if (ev.ability === 'walkingStorm') {
          this.lift.punch(WALKING_STORM.lift);
          this.wide.punch(WALKING_STORM.wide);
          this.sUlt.punch(0.7);
          this.hooks.shake(WALKING_STORM.shake);
          this.hooks.flash?.(STORMLIGHT, WALKING_STORM.glow);
          break;
        }
        if (ev.ability === 'bonetide') {
          this.lift.punch(-BONETIDE.dip);
          this.lens.punch(BONETIDE.lens);
          this.sUlt.punch(0.7);
          this.hooks.shake(BONETIDE.shake);
          this.hooks.flash?.(DRAIN, BONETIDE.glow);
          break;
        }
        if (ev.ability === 'paleAcre') {
          this.lift.punch(-BLIGHT.dip);
          this.hooks.shake(BLIGHT.shake);
          this.hooks.flash?.(DRAIN, BLIGHT.glow);
          break;
        }
        if (ev.ability === 'galeleap') {
          this.leaptAt = this.clock;
          this.lift.punch(GALE.lift);
          this.wide.punch(GALE.wide);
          this.sBack.punch(0.32);
          this.sUp.punch(-0.06);
          this.hooks.shake(GALE.shake);
          break;
        }
        const shape = SHAPES[ev.ability];
        if (!shape) break;
        this.side = -this.side;
        this.lift.punch(shape.lift);
        this.tilt.punch(shape.roll * this.side);
        this.wide.punch(shape.wide);
        this.lens.punch(shape.lens);
        if (shape.wide >= 3) {
          this.sBack.punch(0.32);
          this.sRoll.punch(shape.roll * 0.6 * this.side);
        } else if (shape.lens <= -1.2) {
          this.sBack.punch(-0.14);
        }
        if (shape.shake > 0) this.hooks.shake(shape.shake);
        if (shape.glow) this.hooks.flash?.(shape.glow[0], shape.glow[1]);
        break;
      }
      case 'cleanse':
        if (ev.unit === c.me) this.cleansedTick = c.tick;
        break;
      case 'burst': {
        if (ev.ability === 'shudderstoneTotem') {
          // The totem shudders: felt in the ground by anyone near it.
          const near = Math.max(0, 1 - Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z) / SHUDDER_FELT);
          if (near <= 0) break;
          this.hooks.shake(SHUDDER.shake * near);
          if (ev.hits > 0) this.lens.punch(SHUDDER.lens * near);
          break;
        }
        if (ev.unit === c.me && ev.ability === 'bristle') {
          if (ev.hits > 0) this.lens.punch(BRISTLE_HITS.lens * Math.min(ev.hits, BRISTLE_HITS.most));
          break;
        }
        if (ev.unit === c.me && ev.ability === 'vaultingRush') {
          // Down from the vault, among them.
          this.lift.punch(-VAULT_LANDS.dip);
          this.lens.punch(VAULT_LANDS.lens - VAULT_LANDS.more * Math.min(ev.hits, 3));
          this.hooks.shake(VAULT_LANDS.shake + 0.03 * Math.min(ev.hits, 3));
          if (ev.hits > 0) {
            this.hooks.flash?.(EARTHLIGHT, VAULT_LANDS.glow);
            this.freeze(0.04);
            this.sBack.punch(-0.16);
            this.hooks.shock?.(0.4);
          }
          break;
        }
        if (ev.unit === c.me && ev.ability === 'avalanche') {
          // Down on them: the shake of it is the game's, felt by everyone near.
          this.side = -this.side;
          this.lift.punch(-AVALANCHE_DOWN.dip);
          this.lens.punch(AVALANCHE_DOWN.lens);
          this.tilt.punch(AVALANCHE_DOWN.roll * this.side);
          this.sBack.punch(-0.24);
          this.sUp.punch(-0.08);
          this.sRoll.punch(1.1 * this.side);
          this.hooks.flash?.(IRONLIGHT, AVALANCHE_DOWN.glow);
          this.hooks.shock?.(0.6);
          if (ev.hits > 0) this.freeze(0.05);
          break;
        }
        if (ev.unit === c.me && ev.ability === 'unbroken') {
          this.lens.punch(UNBROKEN.lens);
          this.lift.punch(UNBROKEN.lift);
          this.hooks.shake(UNBROKEN.shake);
          this.hooks.flash?.(HALLOW, UNBROKEN.glow);
          break;
        }
        if (ev.unit === c.me && ev.ability === 'walkingStorm') {
          // Each crack of the storm on him that finds a foe, a little sharper for each it finds.
          if (ev.hits > 0) {
            this.lens.punch(STORM_CRACK.lens - STORM_CRACK.more * Math.min(ev.hits, 3));
            this.hooks.shake(STORM_CRACK.shake);
          }
          break;
        }
        if (ev.unit === c.me && ev.ability === 'moonlessHour') {
          this.lens.punch(MOONLESS.lens);
          this.lift.punch(MOONLESS.lift);
          this.hooks.flash?.(VEIL, MOONLESS.glow);
          break;
        }
        if (ev.unit === c.me && ev.ability === 'hundredKnives') {
          // The eye whips round with the throw, and is snatched in by every foe it strikes.
          this.side = -this.side;
          this.tilt.punch(KNIVES.roll * this.side);
          this.hooks.shake(KNIVES.shake);
          if (ev.hits <= 0) break;
          this.lens.punch(KNIVES.lens - KNIVES.more * Math.min(4, ev.hits - 1));
          this.hooks.flash?.(VEIL, KNIVES.glow);
          this.freeze(0.04);
          this.sRoll.punch(1.2 * this.side);
          this.hooks.shock?.(0.38);
          break;
        }
        if (ev.unit === c.me && ev.ability === 'dirgeOfDusk') {
          // A toll, heavier for every foe it reaches.
          this.lens.punch(DIRGE.lens - DIRGE.more * Math.min(4, ev.hits));
          this.lift.punch(-DIRGE.dip);
          this.sBack.punch(-0.18);
          this.hooks.shake(DIRGE.shake);
          this.hooks.flash?.(DUSKFALL, DIRGE.glow);
          if (ev.hits > 0) {
            this.freeze(0.045);
            this.hooks.shock?.(0.45);
          }
          break;
        }
        if (ev.unit === c.me && ROARS.has(ev.ability)) {
          this.lens.punch(ROAR.lens);
          this.lift.punch(ROAR.lift);
          this.hooks.shake(ROAR.shake);
          this.hooks.flash?.(STEELLIGHT, ROAR.glow);
          break;
        }
        // A friend's chorus that reached the player: it arrives when its light does.
        if (!CHORUSES.has(ev.ability) || ev.unit === c.me || this.cleansedTick !== c.tick) break;
        const d = Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z);
        this.relief = chorusDelay(d);
        break;
      }
      case 'teleport': {
        if (ev.unit !== c.me) break;
        this.steppedBack = this.ways.step(ev.unit, ev.from, ev.to);
        if (this.steppedBack) {
          this.side = -this.side;
          this.lens.punch(STEP_BACK.lens);
          this.tilt.punch(STEP_BACK.roll * this.side);
          this.lift.punch(STEP_BACK.lift);
          this.sBack.punch(-0.28);
          this.sRoll.punch(1.4 * this.side);
          this.hooks.shake(STEP_BACK.shake);
          this.hooks.flash?.(VEIL, STEP_BACK.glow);
          this.hooks.shock?.(0.3);
        } else {
          this.lift.punch(STEP_OUT.lift);
          this.sBack.punch(0.42);
          this.sUp.punch(-0.04);
          this.hooks.shake(STEP_OUT.shake);
          this.hooks.shock?.(0.35);
        }
        break;
      }
      case 'stance':
        if (ev.unit !== c.me) break;
        // Out of the shroud: torn away by a blow struck from it, or thinning away as it runs out.
        if (this.veiled && ev.stance !== 'veiled') {
          this.unveiled(c.tick === this.lastStrike);
        }
        this.veiled = ev.stance === 'veiled';
        // Back on two feet: the eye rises, lighter again.
        if (!ev.stance && this.shape) {
          this.lift.punch(0.7);
          this.lens.punch(1.4);
        }
        this.shape = BEASTS.has(ev.stance) ? ev.stance : '';
        break;
      case 'land':
        if (ev.unit !== c.me) break;
        // Down from one of a Cloudstride's great jumps: felt by how hard it comes down.
        if (c.tick < this.cloudUntil && this.clock - this.leaptAt > GALE_AIR) {
          this.lift.punch(-Math.min(CLOUD_LANDING.most, ev.speed * CLOUD_LANDING.dip));
          break;
        }
        // Down from a Galeleap: the gust's ride ends with the weight of the landing.
        if (this.clock - this.leaptAt > GALE_AIR) break;
        this.leaptAt = -100;
        this.lift.punch(-GALE_LAND.dip);
        this.lens.punch(GALE_LAND.lens);
        this.hooks.shake(GALE_LAND.shake);
        break;
      case 'zone': {
        // A circle of the Q button laid down by the player.
        const circle = ev.owner === c.me ? CIRCLES[ev.kind] : undefined;
        if (!circle) break;
        this.lift.punch(-circle.dip);
        this.lens.punch(circle.lens);
        this.hooks.shake(circle.shake);
        this.hooks.flash?.(circle.color, circle.glow);
        break;
      }
      case 'frostRing': {
        const mine = ev.unit === c.me;
        const near = mine ? 1 : Math.max(0, 1 - Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z) / FROST_FELT);
        if (near <= 0) break;
        this.lens.punch((FROST.lens - (mine ? FROST.more * Math.min(ev.hits, 3) : 0)) * near);
        this.hooks.shake(FROST.shake * near);
        if (mine) this.hooks.flash?.(FROSTLIGHT, FROST.glow);
        break;
      }
      case 'summon': {
        const totem = ev.owner === c.me ? TOTEMS[ev.kind] : undefined;
        if (totem) {
          this.lift.punch(-totem.dip);
          this.hooks.shake(totem.shake);
          this.hooks.flash?.(totem.color, totem.glow);
          break;
        }
        if (ev.kind === 'deepwellTotem' && ev.owner === c.me) {
          this.lift.punch(-DEEPWELL.dip);
          this.hooks.shake(DEEPWELL.shake);
          this.hooks.flash?.(SPRINGLIGHT, DEEPWELL.glow);
          break;
        }
        // A Thunderhead comes down out of the sky: a crack of thunder felt by distance, and its lightning at the edges of sight.
        if (ev.kind !== 'thunderheadTotem') break;
        const d = Math.hypot(ev.pos.x - c.at.x, ev.pos.y - c.at.y, ev.pos.z - c.at.z);
        const near = Math.max(0, 1 - d / THUNDERHEAD_FELT);
        if (near <= 0) break;
        this.hooks.shake(0.3 * near);
        this.lens.punch(-1.4 * near);
        this.hooks.flash?.(STORMLIGHT, 0.45 * near);
        break;
      }
      case 'barrier': {
        if (ev.owner === c.me && ev.kind === 'towerShield') {
          this.shield = ev.barrier;
          this.lift.punch(-RAISED.dip);
          this.lens.punch(RAISED.lens);
        }
        const plant = ev.owner === c.me ? PLANTS[ev.kind] : undefined;
        if (!plant) break;
        this.walls.set(ev.barrier, plant.color ?? HALLOW);
        this.lift.punch(-plant.dip);
        this.hooks.shake(plant.shake);
        this.hooks.flash?.(plant.color ?? HALLOW, plant.glow);
        break;
      }
      case 'barrierHit': {
        // Shattering an enemy's barrier or ward: crisp surge with brief local hitstop.
        if (ev.broken && c.mine(ev.source) && ev.barrier !== this.shield && !this.walls.has(ev.barrier)) {
          this.side = -this.side;
          this.lens.punch(ENEMY_BARRIER_BROKEN.lens);
          this.wide.punch(ENEMY_BARRIER_BROKEN.wide);
          this.sBack.punch(ENEMY_BARRIER_BROKEN.back);
          this.sRoll.punch(ENEMY_BARRIER_BROKEN.roll * this.side);
          this.freeze(ENEMY_BARRIER_BROKEN.hold);
          this.hooks.shake(ENEMY_BARRIER_BROKEN.shake);
          this.hooks.flash?.(BARRIER_SHATTER_LIGHT, ENEMY_BARRIER_BROKEN.glow);
          this.hooks.shock?.(ENEMY_BARRIER_BROKEN.shock);
          break;
        }
        // A blow taken on the player's own shield.
        if (ev.barrier !== this.shield || ev.broken) break;
        const weight = Math.min(1, 0.35 + ev.amount / BRACE_FULL);
        this.side = -this.side;
        this.lift.punch(-BRACE.dip * weight);
        this.tilt.punch(BRACE.roll * weight * this.side);
        this.sBack.punch(0.08 + 0.14 * weight);
        this.sRoll.punch(BRACE.roll * 0.8 * weight * this.side);
        this.hooks.shake(BRACE.shake * weight);
        break;
      }
      case 'barrierEnd':
        if (ev.barrier === this.shield) {
          this.shield = 0;
          if (ev.reason !== 'broken') break;
          this.side = -this.side;
          this.lens.punch(SHIELD_BROKEN.lens);
          this.tilt.punch(SHIELD_BROKEN.roll * this.side);
          this.lift.punch(-SHIELD_BROKEN.dip);
          this.sBack.punch(0.3);
          this.sRoll.punch(1.4 * this.side);
          this.hooks.shake(SHIELD_BROKEN.shake);
          this.hooks.flash?.(IRONLIGHT, SHIELD_BROKEN.glow);
          this.hooks.shock?.(0.45);
          break;
        }
        const wall = this.walls.get(ev.barrier);
        this.walls.delete(ev.barrier);
        if (wall === undefined || ev.reason !== 'broken') break;
        this.side = -this.side;
        this.lens.punch(SHATTER.lens);
        this.tilt.punch(SHATTER.roll * this.side);
        this.sBack.punch(0.3);
        this.sRoll.punch(1.4 * this.side);
        this.hooks.shake(SHATTER.shake);
        this.hooks.flash?.(wall, SHATTER.glow);
        this.hooks.shock?.(0.45);
        break;
      case 'heal':
        // Health given back: a breath of the healer's colour.
        if (ev.target === c.me && ev.amount > 0 && !UNTOLD_MENDS.has(ev.ability) && !(ev.source === c.me && SELF_MENDS.has(ev.ability))) {
          if (ev.amount >= this.mendPool) {
            const hero = heroOfAbility(ev.ability);
            this.mendColor = hero ? HERO_LIGHT[hero] : MENDLIGHT;
          }
          this.mendPool += ev.amount;
          if (this.clock - this.mendAt >= MEND.gap && this.mendPool >= MEND.floor) this.mend();
        }
        // Caught in a friend's Sudden Rain.
        if (ev.target === c.me && ev.ability === 'suddenRain' && !c.mine(ev.source)) {
          this.lift.punch(GIVEN.lift);
          this.hooks.flash?.(SPRINGLIGHT, GIVEN.glow);
        }
        break;
      case 'shield':
        // Down from a Winged Vow or a Lone Wing, under the shield it brings.
        if (ev.target === c.me && WINGS.has(ev.ability) && ev.source === c.me) {
          this.lift.punch(-WINGS_LAND.dip);
          this.hooks.flash?.(DAWN_RUSH, WINGS_LAND.glow);
        }
        // Mantled in light by a friend.
        if (ev.target === c.me && ev.ability === 'daymantle' && ev.source !== c.me) {
          this.lift.punch(GIVEN.lift);
          this.hooks.flash?.(HALLOW, GIVEN.glow);
        }
        break;
      case 'immune':
        if (ev.target !== c.me || c.tick - this.lastWard < 6) break;
        this.lastWard = c.tick;
        this.hooks.flash?.(HALLOW, WARDED);
        break;
      case 'effect': {
        if (ev.unit !== c.me) break;
        const friend = ev.source !== c.me;
        // Steeled by a friend's roar, or by their Unbroken.
        if (ev.kind === 'guard' && ROARS.has(ev.ability) && friend) this.hooks.flash?.(STEELLIGHT, STEELED);
        if (ev.kind === 'steady' && ev.ability === 'unbroken' && friend) {
          this.lift.punch(0.3);
          this.hooks.flash?.(HALLOW, UNBROKEN_FRIEND);
        }
        // Hidden by a friend's Moonless Hour. (Her own dusk is her shroud, and is felt as the shroud is.)
        if (ev.kind === 'stealth' && ev.ability === 'moonlessHour' && friend) {
          this.hiddenUntil = c.tick + ticks(ev.duration);
          this.lens.punch(MOONLESS.lens * 0.5);
          this.hooks.flash?.(VEIL, MOONLESS_FRIEND);
        }
        // Sped on by a friend's Gilded Wake.
        if (ev.kind === 'haste' && ev.ability === 'gildedWake' && friend) {
          this.wide.punch(GILDED_FRIEND.wide);
          this.lift.punch(GILDED_FRIEND.lift);
          this.hooks.flash?.(HALLOW, GILDED_FRIEND.glow);
        }
        if (ev.kind === 'haste' && ev.ability === 'cloudstride' && !friend) this.cloudUntil = c.tick + ticks(ev.duration);
        // A friend's flame kept on the player.
        if (ev.kind === 'hot' && ev.ability === 'keptFlame' && friend) {
          this.lift.punch(GIVEN.lift);
          this.hooks.flash?.(MORNLIGHT, GIVEN.glow);
        }
        // Anointed, by a friend or by her own hand: lifted by it.
        if (ev.kind === 'hot' && ev.ability === 'anoint') {
          this.wide.punch(RELIEF.wide);
          this.lift.punch(RELIEF.lift);
          this.hooks.flash?.(DAWN_RUSH, RELIEF.glow);
        }
        break;
      }
      case 'effectEnd':
        if (ev.unit === c.me && ev.kind === 'phased' && ev.ability === 'barrowSleep') {
          this.lift.punch(BARROW_RISES.lift);
          this.wide.punch(BARROW_RISES.wide);
          this.hooks.shake(BARROW_RISES.shake);
          break;
        }
        // Out of a friend's Moonless Hour: torn away by a blow struck from it, or thinning away as it runs out.
        if (ev.unit !== c.me || ev.kind !== 'stealth' || ev.ability !== 'moonlessHour' || this.hiddenUntil < 0) break;
        this.unveiled(c.tick < this.hiddenUntil - 2);
        this.hiddenUntil = -1;
        break;
      case 'damage': {
        // The player's own life drawn out of them by a foe's drain, or by the blighted ground they stand on.
        if (ev.target === c.me && GRASPS[ev.ability]) this.drained = Math.max(this.drained, DRAINED_PULL);
        if (ev.target === c.me && ev.ability === 'paleAcre' && !c.mine(ev.source)) this.drained = Math.max(this.drained, ACRE_DRAINED);
        // Struck by a foe's Dirge of Dusk: dusk falls at the edges of sight.
        if (ev.target === c.me && ev.ability === 'dirgeOfDusk' && !c.mine(ev.source)) {
          this.lens.punch(DIRGED.lens);
          this.lift.punch(-DIRGED.dip);
          this.hooks.flash?.(DUSKFALL, DIRGED.glow);
        }
        // Run into by a foe's charge.
        if (ev.target === c.me && RAMS[ev.ability] && !c.mine(ev.source)) {
          this.side = -this.side;
          this.lens.punch(RAMMED.lens);
          this.tilt.punch(RAMMED.roll * this.side);
          this.lift.punch(-RAMMED.dip);
        }
        // Struck by one of a foe's great blows: felt as that blow, once for a rain of them, less through a shield.
        const struck = ev.target === c.me && ev.amount > 0 && !c.mine(ev.source) ? STRUCK[ev.ability] : undefined;
        if (struck && c.tick - (this.struckAt.get(ev.ability) ?? -STRUCK_GAP) >= STRUCK_GAP) {
          this.struckAt.set(ev.ability, c.tick);
          const felt = 1 - 0.75 * Math.min(1, ev.absorbed / ev.amount);
          this.side = -this.side;
          this.lens.punch(struck.lens * felt);
          this.lift.punch(-struck.dip * felt);
          this.tilt.punch(struck.roll * felt * this.side);
          if (struck.glow > 0) this.hooks.flash?.(struck.color, struck.glow * felt);
        }
        if (!c.mine(ev.source) || ev.target === c.me) break;
        const ram = RAMS[ev.ability];
        const finisher = FINISHERS[ev.ability];
        if (ev.ability === 'paleAcre') {
          // A draught of life drawn up out of the blighted ground, on its way back to him.
          this.bloom = Math.min(ACRE_FULL, this.bloom + ACRE_GULP);
        } else if (GRASPS[ev.ability]) {
          // A draught of a foe's life reaches the hand: a swallow, and the glow swells. Drawn dry, a great one.
          this.swell = Math.min(0.4, this.swell + (ev.killed ? DRAIN_DRY : DRAIN_GULP));
          this.lift.punch(ev.killed ? -0.6 : 0.12);
        } else if (finisher) {
          this.side = -this.side;
          this.land(finisher, this.side);
          this.lens.punch(finisher.lens);
          this.hooks.flash?.(finisher.color, finisher.glow);
        } else if (ram && c.tick !== this.lastRam) {
          this.lastRam = c.tick;
          this.land(ram, 0);
          this.lens.punch(-2.2);
        } else if (!ev.killed && ev.amount >= HEAVY_LANDS) {
          // A heavy shot landing far off is felt as a small catch of breath, not a shake.
          this.lens.punch(-Math.min(1.1, 0.35 + ev.amount / 900));
          this.sBack.punch(-0.08);
        } else if (!ev.killed && LIGHT_LANDS.has(ev.ability) && c.tick - this.lastLight >= LIGHT_LAND.gap) {
          // A light one, a flicker.
          if (ev.ability !== 'lingeringCinder' || ev.amount > CINDER_BURN) {
            this.lastLight = c.tick;
            this.lens.punch(-(LIGHT_LAND.lens + ev.amount * LIGHT_LAND.per));
          }
        }
        if (ev.killed && c.counts(ev.target)) {
          this.streak = this.clock - this.lastKill <= STREAK_GAP ? this.streak + 1 : 1;
          this.lastKill = this.clock;
          const more = Math.min(this.streak - 1, FELLED.most);
          this.freeze(FELLED.hold + FELLED.holdMore * more);
          this.lens.punch(FELLED.lens - FELLED.more * more);
          this.side = -this.side;
          this.sBack.punch(-0.18 - 0.05 * more);
          this.sUp.punch(0.03);
          this.sRoll.punch((0.7 + 0.25 * more) * this.side);
          this.hooks.shake(FELLED.shake);
          this.hooks.shock?.(0.38 + 0.12 * more);
          const hero = heroOfAbility(ev.ability) ?? this.hero;
          if (hero) this.hooks.flash?.(HERO_LIGHT[hero], FELLED.glow + FELLED.glowMore * more);
          return true;
        }
        break;
      }
      case 'ultReady':
        if (ev.unit !== c.me) break;
        this.lift.punch(ULT_READY.lift);
        this.wide.punch(ULT_READY.wide);
        if (this.hero) this.hooks.flash?.(HERO_LIGHT[this.hero], ULT_READY.glow);
        break;
      case 'frozen': {
        // Held fast by a foe: the cold, the roots or the light take hold.
        const held = ev.unit === c.me ? HELD[ev.ability] : undefined;
        if (!held) break;
        this.lens.punch(held.lens);
        this.lift.punch(-held.dip);
        this.hooks.flash?.(held.color, held.glow);
        break;
      }
      case 'stun':
        // Stunned: the view draws in and the eye drops, then sways until it lets go. The jolt of it is the game's.
        if (ev.unit !== c.me) break;
        this.lens.punch(DAZE.lens);
        this.lift.punch(-DAZE.dip);
        if (this.dazed <= 0) this.dazedFor = 0;
        this.dazed = Math.max(this.dazed, ev.duration);
        break;
      case 'death':
        if (ev.unit === c.me) {
          this.streak = 0;
          this.pouring = false;
          this.drinking = false;
          this.veiled = false;
          this.dazed = 0;
        }
        break;
      default:
        break;
    }
    return false;
  }

  /** A blow that lands: the arms stop in it for a moment and the eye takes the jolt. */
  private land(b: Blow, side: number): void {
    this.freeze(b.hold);
    this.tilt.punch(b.roll * (side || 1));
    this.lift.punch(-b.dip);
    this.sBack.punch(-Math.min(0.24, 0.08 + b.dip * 0.14));
    this.sSide.punch(0.04 * (side || 1));
    this.sUp.punch(-Math.min(0.08, b.dip * 0.05));
    this.sRoll.punch(b.roll * 0.75 * (side || 1));
    if (b.shake > 0) this.hooks.shake(b.shake);
    if (b.shake >= 0.18) this.hooks.shock?.(Math.min(0.6, b.shake * 1.6));
  }
}
