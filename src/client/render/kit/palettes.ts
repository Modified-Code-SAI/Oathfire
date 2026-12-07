// Each hero's colours, and whose colours every ability, shot, circle, wall and totem is drawn in.

import { SHAMAN } from '../../../sim/data';
import type { BarrierKind, ProjectileKind, SummonKind, ZoneKind } from '../../../sim/types';
import { FIRE, FROST, type Palette, type RGB } from '../fx';
import { FOE_FX } from '../../teamColors';

export const STEEL: Palette = {
  hot: [1.6, 1.3, 0.9], mid: [1.3, 0.6, 0.2], cool: [0.5, 0.14, 0.04],
  paintHot: [1.0, 0.9, 0.72], paintMid: [0.96, 0.5, 0.18], paintCool: [0.55, 0.2, 0.06],
  light: 0xffb070,
};

export const SUN: Palette = {
  hot: [1.7, 1.4, 0.6], mid: [1.4, 0.95, 0.2], cool: [0.8, 0.4, 0.05],
  paintHot: [1.0, 0.96, 0.72], paintMid: [1.0, 0.8, 0.25], paintCool: [0.85, 0.5, 0.08],
  light: 0xffd870,
};

export const GRAVE: Palette = {
  hot: [0.9, 1.6, 0.7], mid: [0.35, 1.2, 0.4], cool: [0.25, 0.2, 0.7],
  paintHot: [0.86, 1.0, 0.76], paintMid: [0.4, 0.9, 0.42], paintCool: [0.3, 0.2, 0.6],
  light: 0x7dff8a,
};

export const DUSK: Palette = {
  hot: [1.3, 0.8, 1.7], mid: [0.8, 0.3, 1.4], cool: [0.3, 0.08, 0.7],
  paintHot: [0.92, 0.78, 1.0], paintMid: [0.66, 0.36, 0.95], paintCool: [0.3, 0.12, 0.6],
  light: 0xb47dff,
};

/** The rogue's shadow, in smoke: a deep violet that goes grey as it thins. */
export const SHADE: RGB = [0.16, 0.1, 0.26];

export const SHADE_END: RGB = [0.36, 0.32, 0.44];

export const VENOM: Palette = {
  hot: [0.9, 1.6, 0.3], mid: [0.4, 1.2, 0.1], cool: [0.1, 0.5, 0.05],
  paintHot: [0.86, 1.0, 0.46], paintMid: [0.46, 0.86, 0.16], paintCool: [0.15, 0.45, 0.08],
  light: 0x9dff4a,
};

export const LEAF: Palette = {
  hot: [1.2, 1.5, 0.4], mid: [0.5, 1.1, 0.2], cool: [0.5, 0.3, 0.05],
  paintHot: [0.92, 1.0, 0.52], paintMid: [0.46, 0.8, 0.22], paintCool: [0.45, 0.3, 0.1],
  light: 0xb8f060,
};

export const DAWN: Palette = {
  hot: [1.2, 1.6, 1.4], mid: [0.4, 1.3, 1.1], cool: [0.9, 0.7, 0.2],
  paintHot: [0.96, 1.0, 0.9], paintMid: [0.45, 0.95, 0.85], paintCool: [0.95, 0.8, 0.35],
  light: 0x8fffe0,
};

export const STORM: Palette = {
  hot: [1.2, 1.5, 1.9], mid: [0.4, 0.7, 1.7], cool: [0.15, 0.2, 0.9],
  paintHot: [0.9, 0.96, 1.0], paintMid: [0.45, 0.7, 1.0], paintCool: [0.2, 0.3, 0.85],
  light: 0x8fb8ff,
};

export const SPRING: Palette = {
  hot: [0.6, 1.6, 1.4], mid: [0.2, 1.2, 1.0], cool: [0.05, 0.5, 0.6],
  paintHot: [0.8, 1.0, 0.95], paintMid: [0.3, 0.92, 0.82], paintCool: [0.1, 0.5, 0.55],
  light: 0x6fffe0,
};

const GRANITE: Palette = {
  hot: [1.6, 1.1, 0.5], mid: [1.2, 0.7, 0.2], cool: [0.6, 0.3, 0.08],
  paintHot: [1.0, 0.86, 0.6], paintMid: [1.0, 0.64, 0.22], paintCool: [0.6, 0.36, 0.14],
  light: 0xffb060,
};

/** Dry earth, for slams and charges. */
export const EARTH: Palette = {
  hot: [1.3, 1.0, 0.6], mid: [0.9, 0.6, 0.3], cool: [0.4, 0.25, 0.12],
  paintHot: [0.95, 0.85, 0.65], paintMid: [0.78, 0.6, 0.4], paintCool: [0.5, 0.38, 0.26],
  light: 0xffc890,
};

/** Marsh water, for the totem that slows. */
const MIRE: Palette = {
  hot: [1.1, 1.3, 0.5], mid: [0.6, 0.8, 0.25], cool: [0.3, 0.3, 0.1],
  paintHot: [0.86, 0.92, 0.5], paintMid: [0.58, 0.68, 0.28], paintCool: [0.36, 0.34, 0.16],
  light: 0xc8d860,
};

/** Blood, for wounds that keep bleeding, a rogue with her blood up, and the red bear. */
export const BLOOD: Palette = {
  hot: [1.7, 0.5, 0.4], mid: [1.3, 0.15, 0.12], cool: [0.6, 0.04, 0.05],
  paintHot: [1.0, 0.6, 0.5], paintMid: [0.92, 0.2, 0.16], paintCool: [0.6, 0.08, 0.08],
  light: 0xff5a4a,
};

/** The end of the day, for the cleric's one unkind song. */
export const GLOAM: Palette = {
  hot: [1.7, 0.9, 1.2], mid: [1.3, 0.4, 0.8], cool: [0.5, 0.15, 0.6],
  paintHot: [1.0, 0.8, 0.9], paintMid: [0.95, 0.45, 0.7], paintCool: [0.5, 0.22, 0.6],
  light: 0xff8ac8,
};

/** The rim on anything an enemy has placed, in the enemy's colour (see teamColors.ts). */
export const FOE_RIM: RGB = FOE_FX;

export const DUST: RGB = [0.62, 0.52, 0.4];

export const DUST_END: RGB = [0.8, 0.72, 0.6];

export const BONE: RGB = [0.9, 0.86, 0.72];

export const WHITE: RGB = [1.5, 1.5, 1.5];

/** The colour of each thing that can hurt, heal or shield, by the name the rules give it. */
export const BY_ABILITY: Record<string, Palette> = {
  hurledAxe: STEEL, raiseShield: STEEL, rallyingRoar: STEEL, bullRush: STEEL, avalanche: STEEL,
  sunhammer: SUN, lightwall: SUN, sunward: SUN, radiantRebuff: SUN, aegis: SUN,
  cinderBolt: FIRE, cinderBurst: FIRE, kilnbreath: FIRE, emberstep: FIRE, cinderfall: FIRE, frostRing: FROST,
  marrowLance: GRAVE, witheringGrasp: GRAVE, raiseThralls: GRAVE, thrall: GRAVE, gravewalk: GRAVE, ossuaryGiant: GRAVE,
  throwingKnives: DUSK, nightshroud: DUSK, duskstep: DUSK, killingMark: DUSK, venomFan: VENOM, venom: VENOM,
  thornVolley: LEAF, brambleHide: LEAF, snaringRoots: LEAF, direCat: LEAF, elderbear: LEAF,
  rebuke: DAWN, mendingLight: DAWN, vigil: DAWN, shieldingVow: DAWN, chorusOfDawn: DAWN,
  skyfork: STORM, skyforkArc: STORM, thunderhead: STORM, galeleap: STORM, wellspringTotem: SPRING, graniteTotem: GRANITE,
  // The other forms.
  returningAxe: STEEL, plantedShield: STEEL, dreadRoar: EARTH, breakthrough: STEEL, riftcleave: EARTH,
  sparkFan: FIRE, sparkBurst: FIRE, flameLance: FIRE, thrownRing: FROST, scorchedExit: FIRE, emberRain: FIRE,
  twinHatchets: STEEL, ironhide: STEEL, marchingRoar: SUN, vaultingRush: EARTH, unbroken: SUN,
  lingeringCinder: FIRE, ricochetLance: FIRE, rimewall: FROST, doubleStep: FIRE, starfallRide: FIRE,
  // The other forms of the other six heroes.
  tollingMace: SUN, noonstar: SUN, noonstarBurst: SUN, daymantle: SUN, pilgrimsHalo: SUN, scouringLight: SUN, steadfastLight: SUN, gildedWake: SUN, suncrowned: SUN,
  knucklebones: GRAVE, corpseCandle: GRAVE, ribcage: GRAVE, charnelRush: GRAVE, boneThane: GRAVE, barrowSleep: GRAVE, coldPassage: GRAVE, bonetide: GRAVE, paleAcre: GRAVE,
  knifework: DUSK, barbedKnives: DUSK, bleed: BLOOD, hemlockFlask: VENOM, hemlock: VENOM, strewnCaltrops: DUSK, slipAway: DUSK, runThrough: DUSK, partingGift: VENOM, hundredKnives: DUSK,
  whipvine: LEAF, longthorn: LEAF, bristle: LEAF, rootfast: LEAF, briarPatch: LEAF, reelingVine: LEAF, stalkingCat: LEAF, boundingCat: LEAF, denkeeper: LEAF, redmaw: BLOOD,
  reproach: DAWN, tithingLight: DAWN, passingGrace: DAWN, keptFlame: DAWN, carriedVigil: DAWN, arrestingLight: DAWN, wingedVow: DAWN, loneWing: DAWN, dirgeOfDusk: GLOAM, anoint: DAWN,
  stormleash: STORM, boltFromTheBlue: STORM, squall: STORM, walkingStorm: STORM, suddenRain: SPRING, twinSprings: SPRING, deepwellTotem: SPRING, shudderstoneTotem: EARTH,
};

export const BY_SHOT: Record<ProjectileKind, Palette> = {
  cinderBolt: FIRE, hurledAxe: STEEL, marrowLance: GRAVE, knife: DUSK, venomBlade: VENOM, thorn: LEAF, rebuke: DAWN, skyfork: STORM,
  returningAxe: STEEL, sparkFan: FIRE, thrownRing: FROST, lingeringCinder: FIRE, hatchet: STEEL,
  noonstar: SUN, knucklebone: GRAVE, corpseCandle: GRAVE, barbedKnife: DUSK, hemlockFlask: VENOM, giftBlade: VENOM,
  longthorn: LEAF, tithe: DAWN,
};

export const BY_ZONE: Record<ZoneKind, Palette> = {
  sunward: SUN, aegis: SUN, vigil: DAWN, emberRain: FIRE, cinderPatch: FIRE, emberTrail: FIRE,
  pilgrimsHalo: SUN, scouringLight: SUN, paleAcre: GRAVE, hemlockCloud: VENOM, caltrops: DUSK,
  briarPatch: LEAF, carriedVigil: DAWN,
};

export const BY_TOTEM: Partial<Record<SummonKind, { palette: Palette; reach: number }>> = {
  wellspringTotem: { palette: SPRING, reach: SHAMAN.wellspringTotem.auraRadius },
  graniteTotem: { palette: GRANITE, reach: SHAMAN.graniteTotem.auraRadius },
  thunderheadTotem: { palette: STORM, reach: SHAMAN.thunderhead.auraRadius },
  springTotem: { palette: SPRING, reach: SHAMAN.twinSprings.auraRadius },
  mireTotem: { palette: MIRE, reach: SHAMAN.mireTotem.auraRadius },
  shudderstoneTotem: { palette: EARTH, reach: SHAMAN.shudderstoneTotem.auraRadius },
  deepwellTotem: { palette: SPRING, reach: SHAMAN.deepwellTotem.auraRadius },
};

/** The shots that leave a thick trail of light behind them. */
export const BRIGHT_SHOTS: ReadonlySet<ProjectileKind> = new Set(['rebuke', 'marrowLance', 'lingeringCinder', 'noonstar', 'corpseCandle', 'tithe']);

/** The circles that go where whoever carries them goes. */
export const CARRIED: ReadonlySet<ZoneKind> = new Set(['pilgrimsHalo', 'carriedVigil']);

/** The walls of light, which rise from their foot. A shield is simply there. */
export const WALLS: ReadonlySet<BarrierKind> = new Set(['lightwall', 'rollingDawn', 'curtainOfDay']);

/** The warrior's shields: iron and wood, not light. */
export const SHIELDS: ReadonlySet<BarrierKind> = new Set(['towerShield', 'plantedShield']);

/** Splinters of a shield's wood and chips of its iron. */
export const SPLINTER: RGB = [0.45, 0.32, 0.2];

export const IRON: RGB = [0.62, 0.63, 0.66];

/** The charges that throw whoever they run into. */
export const RAMS: ReadonlySet<string> = new Set(['bullRush', 'breakthrough']);

/** The dead, who leave bones behind them. Everything else called up is a totem. */
export const BONES: ReadonlySet<SummonKind> = new Set(['thrall', 'ossuaryGiant', 'rusher', 'boneThane', 'tideThrall']);
