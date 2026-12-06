// Spell effects for every hero's kit, built on the toolkit in `fx.ts`.
//
// The rules say what happened; this draws it. One dominant colour per hero, so a glance tells
// whose work it is: steel and ember for the warrior, gold for the templar, fire and frost for the
// pyromancer, grave-green for the necromancer, violet and venom for the rogue, leaf for the druid,
// dawn-teal for the cleric, storm-blue for the shaman. Anything an enemy has laid on the ground or
// stood up in the air carries a red rim, whatever its own colour.

import * as THREE from 'three';
import { CLERIC, DRUID, NECROMANCER, PYROMANCER, ROGUE, SHAMAN, TEMPLAR, WARRIOR } from '../../sim/data';
import type { WorldView } from '../world';
import type { BarrierKind, Projectile, ProjectileKind, SimEvent, SummonKind, Unit, ZoneKind } from '../../sim/types';
import { type V3, rayCapsule } from '../../sim/vec';
import { glowMap } from './viewmodel';
import { WaysBack, chorusDelay } from '../feel/feel';
import { type Effects, FIRE, FROST, type Ground, GroundSheet, type Palette, type ParticleSpec, type RGB, SMOKE, SMOKE_END, UP, canvasMap, heatMap, holyFireMap, shockMap, sigilMap, tv } from './fx';
import { loadFile } from './heroModel';
import { jetMaterial, keptJetMaterial } from './billow';
import { WallLight, keptWallLight } from './lightwall';
import { beamMaterial, shaftMaterial, shellMaterial, tickLight } from './lightShapes';
import { warmShaders } from './keepShaders';
import { FOE_FX, FOE_GLOW } from '../teamColors';

// ------------------------------------------------------------- palettes

const STEEL: Palette = {
  hot: [1.6, 1.3, 0.9], mid: [1.3, 0.6, 0.2], cool: [0.5, 0.14, 0.04],
  paintHot: [1.0, 0.9, 0.72], paintMid: [0.96, 0.5, 0.18], paintCool: [0.55, 0.2, 0.06],
  light: 0xffb070,
};
const SUN: Palette = {
  hot: [1.7, 1.4, 0.6], mid: [1.4, 0.95, 0.2], cool: [0.8, 0.4, 0.05],
  paintHot: [1.0, 0.96, 0.72], paintMid: [1.0, 0.8, 0.25], paintCool: [0.85, 0.5, 0.08],
  light: 0xffd870,
};
const GRAVE: Palette = {
  hot: [0.9, 1.6, 0.7], mid: [0.35, 1.2, 0.4], cool: [0.25, 0.2, 0.7],
  paintHot: [0.86, 1.0, 0.76], paintMid: [0.4, 0.9, 0.42], paintCool: [0.3, 0.2, 0.6],
  light: 0x7dff8a,
};
const DUSK: Palette = {
  hot: [1.3, 0.8, 1.7], mid: [0.8, 0.3, 1.4], cool: [0.3, 0.08, 0.7],
  paintHot: [0.92, 0.78, 1.0], paintMid: [0.66, 0.36, 0.95], paintCool: [0.3, 0.12, 0.6],
  light: 0xb47dff,
};
/** The rogue's shadow, in smoke: a deep violet that goes grey as it thins. */
const SHADE: RGB = [0.16, 0.1, 0.26];
const SHADE_END: RGB = [0.36, 0.32, 0.44];
const VENOM: Palette = {
  hot: [0.9, 1.6, 0.3], mid: [0.4, 1.2, 0.1], cool: [0.1, 0.5, 0.05],
  paintHot: [0.86, 1.0, 0.46], paintMid: [0.46, 0.86, 0.16], paintCool: [0.15, 0.45, 0.08],
  light: 0x9dff4a,
};
const LEAF: Palette = {
  hot: [1.2, 1.5, 0.4], mid: [0.5, 1.1, 0.2], cool: [0.5, 0.3, 0.05],
  paintHot: [0.92, 1.0, 0.52], paintMid: [0.46, 0.8, 0.22], paintCool: [0.45, 0.3, 0.1],
  light: 0xb8f060,
};
const DAWN: Palette = {
  hot: [1.2, 1.6, 1.4], mid: [0.4, 1.3, 1.1], cool: [0.9, 0.7, 0.2],
  paintHot: [0.96, 1.0, 0.9], paintMid: [0.45, 0.95, 0.85], paintCool: [0.95, 0.8, 0.35],
  light: 0x8fffe0,
};
const STORM: Palette = {
  hot: [1.2, 1.5, 1.9], mid: [0.4, 0.7, 1.7], cool: [0.15, 0.2, 0.9],
  paintHot: [0.9, 0.96, 1.0], paintMid: [0.45, 0.7, 1.0], paintCool: [0.2, 0.3, 0.85],
  light: 0x8fb8ff,
};
const SPRING: Palette = {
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
const EARTH: Palette = {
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
const BLOOD: Palette = {
  hot: [1.7, 0.5, 0.4], mid: [1.3, 0.15, 0.12], cool: [0.6, 0.04, 0.05],
  paintHot: [1.0, 0.6, 0.5], paintMid: [0.92, 0.2, 0.16], paintCool: [0.6, 0.08, 0.08],
  light: 0xff5a4a,
};
/** The end of the day, for the cleric's one unkind song. */
const GLOAM: Palette = {
  hot: [1.7, 0.9, 1.2], mid: [1.3, 0.4, 0.8], cool: [0.5, 0.15, 0.6],
  paintHot: [1.0, 0.8, 0.9], paintMid: [0.95, 0.45, 0.7], paintCool: [0.5, 0.22, 0.6],
  light: 0xff8ac8,
};

/** The rim on anything an enemy has placed, in the enemy's colour (see teamColors.ts). */
const FOE_RIM: RGB = FOE_FX;
const DUST: RGB = [0.62, 0.52, 0.4];
const DUST_END: RGB = [0.8, 0.72, 0.6];
const BONE: RGB = [0.9, 0.86, 0.72];
const WHITE: RGB = [1.5, 1.5, 1.5];

/** The colour of each thing that can hurt, heal or shield, by the name the rules give it. */
const BY_ABILITY: Record<string, Palette> = {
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
const BY_SHOT: Record<ProjectileKind, Palette> = {
  cinderBolt: FIRE, hurledAxe: STEEL, marrowLance: GRAVE, knife: DUSK, venomBlade: VENOM, thorn: LEAF, rebuke: DAWN, skyfork: STORM,
  returningAxe: STEEL, sparkFan: FIRE, thrownRing: FROST, lingeringCinder: FIRE, hatchet: STEEL,
  noonstar: SUN, knucklebone: GRAVE, corpseCandle: GRAVE, barbedKnife: DUSK, hemlockFlask: VENOM, giftBlade: VENOM,
  longthorn: LEAF, tithe: DAWN,
};
const BY_ZONE: Record<ZoneKind, Palette> = {
  sunward: SUN, aegis: SUN, vigil: DAWN, emberRain: FIRE, cinderPatch: FIRE, emberTrail: FIRE,
  pilgrimsHalo: SUN, scouringLight: SUN, paleAcre: GRAVE, hemlockCloud: VENOM, caltrops: DUSK,
  briarPatch: LEAF, carriedVigil: DAWN,
};
const BY_TOTEM: Partial<Record<SummonKind, { palette: Palette; reach: number }>> = {
  wellspringTotem: { palette: SPRING, reach: SHAMAN.wellspringTotem.auraRadius },
  graniteTotem: { palette: GRANITE, reach: SHAMAN.graniteTotem.auraRadius },
  thunderheadTotem: { palette: STORM, reach: SHAMAN.thunderhead.auraRadius },
  springTotem: { palette: SPRING, reach: SHAMAN.twinSprings.auraRadius },
  mireTotem: { palette: MIRE, reach: SHAMAN.mireTotem.auraRadius },
  shudderstoneTotem: { palette: EARTH, reach: SHAMAN.shudderstoneTotem.auraRadius },
  deepwellTotem: { palette: SPRING, reach: SHAMAN.deepwellTotem.auraRadius },
};
/** The shots that leave a thick trail of light behind them. */
const BRIGHT_SHOTS: ReadonlySet<ProjectileKind> = new Set(['rebuke', 'marrowLance', 'lingeringCinder', 'noonstar', 'corpseCandle', 'tithe']);
/** The circles that go where whoever carries them goes. */
const CARRIED: ReadonlySet<ZoneKind> = new Set(['pilgrimsHalo', 'carriedVigil']);
/** The walls of light, which rise from their foot. A shield is simply there. */
const WALLS: ReadonlySet<BarrierKind> = new Set(['lightwall', 'rollingDawn', 'curtainOfDay']);
/** The warrior's shields: iron and wood, not light. */
const SHIELDS: ReadonlySet<BarrierKind> = new Set(['towerShield', 'plantedShield']);
/** Splinters of a shield's wood and chips of its iron. */
const SPLINTER: RGB = [0.45, 0.32, 0.2];
const IRON: RGB = [0.62, 0.63, 0.66];
/** The charges that throw whoever they run into. */
const RAMS: ReadonlySet<string> = new Set(['bullRush', 'breakthrough']);
/** The dead, who leave bones behind them. Everything else called up is a totem. */
const BONES: ReadonlySet<SummonKind> = new Set(['thrall', 'ossuaryGiant', 'rusher', 'boneThane', 'tideThrall']);

// ------------------------------------------------------- drawn pictures

let paneTexture: THREE.Texture | null = null;
/** A pane of force: a bright edge, a soft glow inside it, and a slant of sheen. */
const paneMap = (): THREE.Texture =>
  (paneTexture ??= canvasMap(256, (g) => {
    const edge = g.createLinearGradient(0, 0, 256, 256);
    edge.addColorStop(0, 'rgba(255,255,255,0.1)');
    edge.addColorStop(0.5, 'rgba(255,255,255,0.3)');
    edge.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.9 * Math.pow(1 - i / 26, 2.4)})`;
      g.lineWidth = 2;
      g.strokeRect(1 + i * 2, 1 + i * 2, 254 - i * 4, 254 - i * 4);
    }
  }));

let crackTexture: THREE.Texture | null = null;
/**
 * A wall of light worn near to breaking: bright cracks running out from a few blows, with forks off them. Drawn over
 * the wall in light, so the light is seen to leak through where it is splitting.
 */
const crackMap = (): THREE.Texture =>
  (crackTexture ??= canvasMap(256, (g) => {
    // The same cracks every time: a small fixed roll of the dice.
    let seed = 7;
    const roll = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = 'rgba(255,255,255,0.8)';
    g.shadowBlur = 6;
    const crack = (x: number, y: number, a: number, length: number, width: number, forks: number): void => {
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
      for (let run = 0; run < length; ) {
        // Straight runs that break off at a sharp angle now and then, as glass splits; not the wander of a bolt.
        const step = 8 + roll() * 14;
        if (roll() < 0.45) a += (roll() - 0.5) * 1.3;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        run += step;
        g.lineTo(x, y);
        if (forks > 0 && roll() < 0.12) {
          g.stroke();
          crack(x, y, a + (roll() < 0.5 ? -1 : 1) * (0.5 + roll() * 0.6), length * 0.4, Math.max(1, width * 0.6), forks - 1);
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(x, y);
        }
      }
      g.stroke();
    };
    for (const [x, y] of [[70, 110], [180, 70], [150, 190]] as const) {
      const spokes = 4 + Math.floor(roll() * 3);
      for (let i = 0; i < spokes; i++) crack(x, y, (i / spokes) * Math.PI * 2 + roll() * 0.8, 35 + roll() * 55, 2.4, 2);
    }
  }));

/**
 * How much of the Aegis shows where its shell faces the eye straight on. A dome is seen by its edge, where the eye
 * looks along the shell, and only faintly across its face, so a fight seen through it, or from close beside it, is
 * not washed out in gold.
 */
const DOME_FACE = 0.22;
/** How far out from the Aegis, in metres, the eye must be to see it at its full strength. */
const DOME_NEAR = 5;

/** The Aegis's material: its picture, brightest where its shell is seen edge on. */
const domeMat = (fx: Effects, color: RGB): THREE.MeshBasicMaterial => edgeLit(fx.drawnMat(domeMap(), color, 0.24, true));

/** Makes a see-through shell show most where it is seen edge on, and only `DOME_FACE` of itself where it faces the eye. */
export const edgeLit = (mat: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial => {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDomeNormal;\nvarying vec3 vDomeView;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vDomeNormal = normalize(normalMatrix * normal);\n  vDomeView = -mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDomeNormal;\nvarying vec3 vDomeView;')
      .replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
  float domeFacing = abs(dot(normalize(vDomeNormal), normalize(vDomeView)));
  diffuseColor.a *= mix(${DOME_FACE.toFixed(2)}, 1.0, pow(1.0 - domeFacing, 2.0));`,
      );
  };
  mat.customProgramCacheKey = () => 'aegis-edge';
  return mat;
};

let domeTexture: THREE.Texture | null = null;
/**
 * The Aegis over a hemisphere, from its crown (the top of the picture) to where it meets the ground (the bottom): a
 * bright band at its foot that fades going up, crossed by faint ribs and rings of light, so it reads as a shell.
 */
const domeMap = (): THREE.Texture =>
  (domeTexture ??= canvasMap(256, (g) => {
    const rise = g.createLinearGradient(0, 256, 0, 0);
    rise.addColorStop(0, 'rgba(255,255,255,1)');
    rise.addColorStop(0.08, 'rgba(255,255,255,0.7)');
    rise.addColorStop(0.35, 'rgba(255,255,255,0.32)');
    rise.addColorStop(1, 'rgba(255,255,255,0.22)');
    g.fillStyle = rise;
    g.fillRect(0, 0, 256, 256);
    g.lineWidth = 2;
    // Ribs from the crown down; they meet at the top, so they thin out toward it.
    for (let x = 0; x < 256; x += 16) {
      const rib = g.createLinearGradient(0, 256, 0, 0);
      rib.addColorStop(0, 'rgba(255,255,255,0.55)');
      rib.addColorStop(1, 'rgba(255,255,255,0.05)');
      g.strokeStyle = rib;
      g.beginPath();
      g.moveTo(x + 1, 0);
      g.lineTo(x + 1, 256);
      g.stroke();
    }
    for (const [y, a] of [[64, 0.25], [128, 0.35], [192, 0.45]] as const) {
      g.fillStyle = `rgba(255,255,255,${a})`;
      g.fillRect(0, y, 256, 2);
    }
  }));

let auraTexture: THREE.Texture | null = null;
/** The reach of a totem: a thin bright line at the edge and a breath of light just inside it. */
const auraMap = (): THREE.Texture =>
  (auraTexture ??= canvasMap(512, (g, mid) => {
    const glow = g.createRadialGradient(mid, mid, mid * 0.72, mid, mid, mid * 0.98);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(1, 'rgba(255,255,255,0.3)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(mid, mid, mid * 0.98, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(mid, mid, mid * 0.965, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath();
      g.moveTo(mid + Math.cos(a) * mid * 0.9, mid + Math.sin(a) * mid * 0.9);
      g.lineTo(mid + Math.cos(a) * mid * 0.965, mid + Math.sin(a) * mid * 0.965);
      g.stroke();
    }
  }));

let markTexture: THREE.Texture | null = null;
/** The rogue's mark: a narrowed eye in a diamond. */
const markMap = (): THREE.Texture =>
  (markTexture ??= canvasMap(128, (g, mid) => {
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(mid, 8);
    g.lineTo(120, mid);
    g.lineTo(mid, 120);
    g.lineTo(8, mid);
    g.closePath();
    g.fill();
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(34, mid);
    g.quadraticCurveTo(mid, mid - 26, 94, mid);
    g.quadraticCurveTo(mid, mid + 26, 34, mid);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,1)';
    g.beginPath();
    g.ellipse(mid, mid, 5, 12, 0, 0, Math.PI * 2);
    g.fill();
  }));

// ----------------------------------------------------------------- views

/**
 * A thrown blade that bit into what it hit and stays there a moment: in a body it rides along with it, in the
 * ground or a wall it stays put a little longer. `off` is where it sits from the body's feet, as the body faced
 * (`yaw`) when it went in, and `turn` how it lay then.
 */
interface Lodged {
  group: THREE.Group;
  unit: number | null;
  off: THREE.Vector3;
  yaw: number;
  turn: THREE.Quaternion;
  life: number;
}

/**
 * Thrown blades that bite into what they hit, by how far they go in (metres), how long they stay in a body and how
 * long in the ground (seconds). Things of light and bolts of magic are not here: they burst, they do not stick.
 */
const LODGES: Partial<Record<ProjectileKind, { depth: number; body: number; ground: number }>> = {
  hurledAxe: { depth: 0.1, body: 0.9, ground: 2.4 },
  hatchet: { depth: 0.08, body: 0.7, ground: 2 },
  knife: { depth: 0.15, body: 0.7, ground: 2 },
  barbedKnife: { depth: 0.17, body: 1, ground: 2 },
  venomBlade: { depth: 0.14, body: 0.6, ground: 1.6 },
  giftBlade: { depth: 0.14, body: 0.6, ground: 1.6 },
};
const UP_AXIS = new THREE.Vector3(0, 1, 0);
/** Seconds a body burned by Kilnbreath goes on smouldering after the flame leaves it. Only a look: it does no harm. */
const SMOULDER = 1.1;
/** The smoke off a burned body: darker than a flame's own, the soot of it. */
const SMOULDER_SMOKE: RGB = [0.16, 0.14, 0.13];
/** The most blades that can be lodged at once; the oldest goes first. */
const MOST_LODGED = 24;

interface Shot {
  group: THREE.Group;
  /** The part that tumbles, if any. */
  spin: THREE.Object3D | null;
  /** From the true shot to where it left the weapon. It eases away in the first moments. */
  offset: THREE.Vector3;
  age: number;
  last: THREE.Vector3;
  kind: ProjectileKind;
  /** Thrown by the player, so it starts right in front of their eye. */
  own: boolean;
  /** For a shot that is an arc of lightning: the arc, and who threw it, since it runs back to their weapon. */
  arc?: LiveArc;
  owner?: number;
}

/** A jagged line of lightning that is kept alive and moved from frame to frame. */
interface LiveArc {
  group: THREE.Group;
  inner: THREE.Mesh[];
  outer: THREE.Mesh[];
  core: THREE.MeshBasicMaterial;
  sheath: THREE.MeshBasicMaterial;
  /** How far each joint stands off the straight line, as a share of the arc's wander. It is thrown afresh every few frames. */
  kinks: THREE.Vector3[];
  /** Seconds until the kinks are thrown again. */
  next: number;
}

/** A hammer of light on its way down. */
interface Hammer {
  group: THREE.Group;
  shaft: THREE.Mesh;
  /** The light of the shaft, which grows as the hammer nears. */
  beam: THREE.MeshBasicMaterial;
  mats: THREE.Material[];
  /** The unit it follows down, or 0 when it falls on a spot. */
  target: number;
  to: THREE.Vector3;
  delay: number;
  age: number;
}

/** A gout of flame that pours for as long as it is held. */
interface Flame {
  core: THREE.Mesh;
  age: number;
  /** Flames owed from frames too short to make a whole one. */
  owed: number;
}

interface ZoneView {
  kind: ZoneKind;
  palette: Palette;
  pos: THREE.Vector3;
  radius: number;
  fill: GroundSheet;
  sigil: GroundSheet;
  dome: THREE.Mesh | null;
  /** Solid things that stand in the circle for as long as it lasts: the briars of a Briar Patch. */
  growth: THREE.Mesh[];
  /** Where the circle was last laid over the ground. A carried one is laid again as it goes. */
  laid: THREE.Vector3;
  age: number;
  /** Seconds since it ended, or -1 while it lasts. */
  ending: number;
  /** How brightly a dome flares, 0 to 1: as it comes down, and where a blow glances off it. */
  flare: number;
  /** Seconds since a blow last rippled over a dome. */
  rippled: number;
}

interface BarrierView {
  kind: BarrierKind;
  mesh: THREE.Mesh;
  color: RGB;
  halfWidth: number;
  halfHeight: number;
  age: number;
  struck: number;
  ending: number;
  /** Something solid standing where the barrier is: the warrior's own shield, planted in the ground. */
  prop: THREE.Object3D | null;
  /** That thing's own paint, where it thins when seen from close by. */
  propPaint: THREE.MeshStandardMaterial[];
  /** The cracks of a wall of light worn near to breaking, drawn over it, if it is one. */
  cracks: THREE.Mesh | null;
  /** The light a wall of light is drawn in, if it is one. */
  light: WallLight | null;
}

interface SummonView {
  kind: SummonKind;
  team: number;
  pos: THREE.Vector3;
  aura: GroundSheet | null;
  age: number;
  ending: number;
}

interface Channel {
  target: number;
  beam: THREE.Mesh;
  /** How long the beam is drawn now, in metres, so the pulses along it keep their size. */
  length: { value: number };
  knot: THREE.Sprite;
  palette: Palette;
  /** True when it runs out from the caster into its victim, as a leash of lightning does. A drain runs the other way. */
  outward: boolean;
  /** Where it was last drawn from, at its victim, and to, at the caster's hand. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  age: number;
  /** How swollen it is with a draught just drawn along it, 1 falling to 0. */
  swell: number;
}

/** A beam that burns for as long as it is held. */
interface Sweep {
  /** The beam: pale at its heart, soft at its sides. */
  beam: THREE.Mesh;
  length: { value: number };
  knot: THREE.Sprite;
  age: number;
  palette: Palette;
  range: number;
  radius: number;
  /** True when it ends at the first enemy it meets. */
  stops: boolean;
}

/** A mark on the ground where something is about to come down. */
interface Warning {
  fill: GroundSheet;
  edge: GroundSheet;
  delay: number;
  age: number;
  /** What is falling toward the mark, if anything is. */
  falling: THREE.Object3D | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/** What the effects need to know from the game around them. */
export interface KitFxHost {
  /** Where a shot leaves a unit's weapon. False if that is not known, and the eye should be used. */
  muzzle(unit: number, out: THREE.Vector3): boolean;
  /** The player's own unit. */
  me(): Unit;
}

const FADE = 0.35;

/**
 * One claw mark lying flat: a thin blade bowed a little along its length and drawn to a point at both ends,
 * one unit from point to point. `half` is half its width at the middle.
 */
function rakeShape(half: number): THREE.BufferGeometry {
  const STEPS = 16, BOW = 1.4, spread = Math.asin(0.5 / BOW);
  const at: number[] = [], faces: number[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS, angle = (u - 0.5) * 2 * spread;
    const wide = half * Math.pow(Math.sin(Math.PI * u), 0.6);
    for (const edge of [-1, 1]) at.push(Math.sin(angle) * (BOW + edge * wide), Math.cos(angle) * (BOW + edge * wide) - BOW, 0);
    if (i < STEPS) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  shape.setIndex(faces);
  return shape;
}

/**
 * How thin a line of lightning is drawn at a given distance from the player's own hand. A line that leaves the
 * hand begins an arm's length from the eye, where its true width would fill the middle of the view.
 */
const nearThin = (distance: number): number => Math.min(1, 0.1 + distance / 7);
/** How far above its mark the templar's hammer of light begins its fall, in metres. */
const HAMMER_FALL = 8;
/** How wide the pillar of light it falls down is, in metres, before it lands. */
const HAMMER_SHAFT = 0.14;
/**
 * Holy fire: pale gold at its heart, gold in its body and amber at its tips. It is never the red of the
 * pyromancer's fire, and never white, so that it reads as flame in daylight and as the templar's own.
 */
const HOLY_HEART: RGB = [1.0, 0.78, 0.3];
const HOLY_BODY: RGB = [1.0, 0.52, 0.06];
const HOLY_TIP: RGB = [0.88, 0.28, 0.02];
const HOLY_GLOW: RGB = [1.3, 0.7, 0.12];
/** The pale heart of an ordinary flame. */
const EMBER_HEART: RGB = [1.0, 0.82, 0.3];
const EMBER_BODY: RGB = [1.0, 0.5, 0.07];
const EMBER_TIP: RGB = [0.86, 0.14, 0.01];
const HOLY_EMBER: RGB = [0.7, 0.22, 0.02];
/** Its golds, kept short of white so that the shape is not lost in its own glare. */
const HAMMER_GOLD = [1, 0.8, 0.3] as const;
const HAMMER_BAND = [0.78, 0.46, 0.1] as const;
const HAMMER_DEEP = [0.56, 0.3, 0.06] as const;
/** The longest the shaman's arc of lightning stretches behind its head, in metres. */
const ARC_REACH = 16;

/**
 * Paints a planted shield with a copy of its own paint, so that it can thin when seen from close by, and its
 * shaded back is lifted a little. Returns the copies.
 */
const plantedPaint = (prop: THREE.Object3D): THREE.MeshStandardMaterial[] => {
  const paints: THREE.MeshStandardMaterial[] = [];
  prop.traverse((node) => {
    const part = node as THREE.Mesh;
    if (!part.isMesh) return;
    part.castShadow = true;
    const paint = (part.material as THREE.MeshStandardMaterial).clone();
    paint.transparent = true;
    paint.emissive.set(0xffffff);
    paint.emissiveMap = paint.map;
    paint.emissiveIntensity = 0.18;
    part.material = paint;
    paints.push(paint);
  });
  return paints;
};

export class KitFx {
  private readonly shots = new Map<number, Shot>();
  private readonly lodged: Lodged[] = [];
  /** Bodies a Kilnbreath has burned, and the seconds each smoulders on for. */
  private readonly smoulders = new Map<number, number>();
  /** Who was cleansed, and in which tick: a Chorus of Dawn cleanses every friend it reaches just before it is let go. */
  private readonly cleansed: { unit: number; tick: number }[] = [];
  /** Lances of bone still in the air, by the shot's id: how many bodies each has gone through. */
  private readonly pierced = new Map<number, number>();
  private readonly zones = new Map<number, ZoneView>();
  private readonly barriers = new Map<number, BarrierView>();
  private readonly summons = new Map<number, SummonView>();
  private readonly channels = new Map<number, Channel>();
  private readonly marks = new Map<number, THREE.Sprite>();
  /** Circles shown where a leap will land, by the leaper. */
  private readonly landings = new Map<number, GroundSheet>();
  /** Pyromancers who are in the sky on a Starfall Ride. */
  private readonly riders = new Set<number>();
  /** Shamen riding a Galeleap, and seconds since each leapt: a wake of wind behind them, and the gust they land in. */
  private readonly gales = new Map<number, number>();
  /** The player's own tower shield while it is up, and where and when it was last struck. */
  private myShield = 0;
  private shieldStruck = { tick: -1, x: 0, y: 0, z: 0 };
  /** Units thrown by a charge, and how long they have been in the air. */
  private readonly flung = new Map<number, number>();
  /** Steps through space, to know one that goes back the way it came. */
  private readonly ways = new WaysBack();
  /** The player's own way back along a Duskstep while it is open: the mark where she left. */
  private door: { unit: number; closed: boolean } | null = null;
  /** Rogues hidden in a shroud, to see them come out of it. */
  private readonly veiled = new Set<number>();
  /** The held beam of each cleric burning a Reproach, by caster. */
  private readonly sweeps = new Map<number, Sweep>();
  /** The flame of each pyromancer pouring a Kilnbreath, by caster. */
  private readonly flames = new Map<number, Flame>();
  /** The templar's hammers of light on their way down, by strike. */
  private readonly hammers = new Map<number, Hammer>();
  /** What is shown where a strike is on its way, by strike. */
  private readonly warnings = new Map<number, Warning>();
  /** Druids who are holding themselves Rootfast. */
  private readonly anchored = new Set<number>();
  private readonly models: { axe?: THREE.Object3D; knife?: THREE.Object3D; shield?: THREE.Object3D } = {};
  private drip = 0;

  private readonly segGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  private readonly crescentGeo = new THREE.RingGeometry(0.62, 1, 18, 1, Math.PI / 2 - 0.95, 1.9);
  /** A round shell, smooth at its edge, for a shield of light seen from outside. */
  private readonly shellGeo = new THREE.SphereGeometry(1, 28, 18);
  /** One claw mark, a unit long from point to point, and the wider glow that lies under it. */
  private readonly rakeGeo = rakeShape(0.022);
  private readonly rakeGlowGeo = rakeShape(0.07);
  /** The player's own claws come from one side and then the other. */
  private rakeSide = 1;
  private readonly domeGeo = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  /** A flat sliver of a broken wall of light. */
  private readonly sliverGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.35, 0, 0.55, -0.25, 0, 0.05, 0.6, 0], 3));
  /**
   * The ground for a wide circle to lie on: it follows a slope or a low step, and runs straight through
   * a crate or a wall in place of climbing it. Draped over a stack of crates, a glowing sheet is a tent.
   */
  private readonly level: Ground = (x, z, near) => {
    const height = this.fx.ground(x, z, near);
    return Math.abs(height - near) > 0.7 ? near : height;
  };
  private readonly pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
  /** The head of the templar's hammer of light, lying on its side with the striking faces to left and right, and the haft standing up out of it. */
  private readonly hammerHeadGeo = new THREE.BoxGeometry(1.5, 0.76, 0.76);
  private readonly hammerBandGeo = new THREE.BoxGeometry(0.22, 0.9, 0.9);
  private readonly hammerHaftGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.7, 6).translate(0, 1.23, 0);
  private readonly hammerCapGeo = new THREE.BoxGeometry(0.3, 0.2, 0.3).translate(0, 2.1, 0);
  private readonly rootGeo: THREE.BufferGeometry;
  private readonly rootMat = new THREE.MeshStandardMaterial({ color: 0x5b4127, roughness: 0.95, metalness: 0, flatShading: true });
  /** Broken paving, thrown up by the Riftcleave. It carries a little light of its own, so that no face of it is ever black. */
  private readonly stoneMat = new THREE.MeshStandardMaterial({ color: 0xa8967c, emissive: 0x3a2c1c, roughness: 0.95, metalness: 0, flatShading: true });
  /** Old bone, for the ribs of a Ribcage. Like the stone, it carries a little light of its own. */
  private readonly boneMat = new THREE.MeshStandardMaterial({ color: 0xe6dcb8, emissive: 0x3c3a2a, roughness: 0.8, metalness: 0, flatShading: true });
  /** A briar: darker and greener than a root. */
  private readonly briarMat = new THREE.MeshStandardMaterial({ color: 0x4f5a26, emissive: 0x1c2410, roughness: 0.95, metalness: 0, flatShading: true });

  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  /** For the living arcs alone, so that laying one never disturbs what its caller holds in the three above. */
  private readonly a1 = new THREE.Vector3();
  private readonly a2 = new THREE.Vector3();
  private readonly a3 = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();

  constructor(
    private readonly fx: Effects,
    private readonly host: KitFxHost,
  ) {
    // A root is a bent spike, thick at the ground.
    const root = new THREE.ConeGeometry(0.17, 1, 6, 4).translate(0, 0.5, 0);
    const at = root.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) + at.getY(i) * at.getY(i) * 0.28);
    root.computeVertexNormals();
    this.rootGeo = root;
    this.rootMat.userData.shared = true;
    this.stoneMat.userData.shared = true;
    this.boneMat.userData.shared = true;
    this.briarMat.userData.shared = true;
    for (const [name, file] of [['axe', 'heroes/warrior/axe.glb'], ['knife', 'heroes/rogue/knife.glb'], ['shield', 'heroes/warrior/shield.glb']] as const) {
      loadFile(file)
        .then((gltf) => {
          this.models[name] = gltf.scene;
          // A planted shield wears paint of its own, whose shader is built now rather than when the first is planted.
          if (name === 'shield') {
            const sample = gltf.scene.clone(true);
            const paints = plantedPaint(sample);
            void warmShaders(sample).then(() => paints.forEach((paint) => paint.dispose()));
          }
        })
        .catch(() => {
          // A thrown weapon that cannot be fetched is drawn as a plain bolt, and a planted shield as its pane alone.
        });
    }
  }

  // ------------------------------------------------------------ helpers

  private friendly(team: number): boolean {
    return team === this.host.me().team;
  }

  private rim(palette: Palette, team: number): RGB {
    return this.friendly(team) ? palette.paintHot : FOE_RIM;
  }

  /** Where a unit's weapon is, or failing that its eye. */
  private muzzle(sim: WorldView, unitId: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.host.muzzle(unitId, out)) return out;
    const unit = sim.unit(unitId);
    if (unit) {
      const eye = sim.eye(unit);
      return out.set(eye.x, eye.y, eye.z);
    }
    return out.set(0, -200, 0);
  }

  private sparks(pos: THREE.Vector3, normal: THREE.Vector3 | null, palette: Palette, count: number, speed = 6, size = 0.16, gravity = 11): void {
    const { fx } = this;
    for (let i = 0; i < count; i++) {
      fx.glow.spawn({
        pos,
        vel: fx.randomDir(this.v1, normal ?? undefined, 0.95).multiplyScalar(fx.rand(speed * 0.35, speed)),
        life: fx.rand(0.22, 0.5),
        size: [fx.rand(size * 0.6, size), 0.01],
        color: palette.hot,
        colorEnd: palette.cool,
        gravity,
        drag: 1.8,
      });
    }
  }

  /** Solid scraps that fly and fall: chips of stone, splinters, drops. */
  private scraps(pos: THREE.Vector3, normal: THREE.Vector3 | null, color: RGB, count: number, speed = 5, size = 0.12): void {
    const { fx } = this;
    for (let i = 0; i < count; i++) {
      fx.paint.spawn({
        pos,
        vel: fx.randomDir(this.v1, normal ?? undefined, 0.9).multiplyScalar(fx.rand(speed * 0.3, speed)).setY(Math.abs(this.v1.y) + fx.rand(0.5, 2.5)),
        life: fx.rand(0.45, 0.9),
        size: [fx.rand(size * 0.6, size), size * 0.4],
        color,
        gravity: 15,
        drag: 1,
      });
    }
  }

  /**
   * How much of a soft, see-through thing to draw at a spot: all of it from two metres off, and none of it
   * at the player's own eye. A puff of smoke or a flash of light that fills a foe's chest fills the whole
   * screen when it is the player's own chest it is drawn on.
   */
  private clear(pos: { x: number; y: number; z: number }): number {
    const me = this.host.me();
    const away = Math.hypot(pos.x - me.pos.x, pos.y - (me.pos.y + me.height * 0.9), pos.z - me.pos.z);
    return Math.min(1, Math.max(0, (away - 0.6) / 1.4));
  }

  /** A soft puff: smoke, dust, mist. */
  private fog(spec: ParticleSpec): void {
    const show = this.clear(spec.pos);
    if (show < 0.06) return;
    this.fx.mist.spawn(show < 1 ? { ...spec, alpha: (spec.alpha ?? 1) * show } : spec);
  }

  private puff(pos: THREE.Vector3, color: RGB, colorEnd: RGB, count: number, size: [number, number], alpha = 0.45, spread = 1.2): void {
    const { fx } = this;
    for (let i = 0; i < count; i++) {
      this.fog({
        pos: this.v2.copy(pos).add(fx.randomDir(this.v1).multiplyScalar(size[0] * 0.5)),
        vel: fx.randomDir(this.v1).multiplyScalar(fx.rand(0.2, spread)).setY(fx.rand(0.3, spread)),
        life: fx.rand(0.5, 1),
        size,
        color,
        colorEnd,
        alpha,
        drag: 1.6,
      });
    }
  }

  private flash(pos: THREE.Vector3, color: RGB, size: number, life = 0.2): void {
    const show = this.clear(pos);
    if (show < 0.06) return;
    const s = this.fx.sprite(color, size);
    s.position.copy(pos);
    this.fx.addTransient([s], life, (t) => {
      s.scale.setScalar(size * (1 + t * 0.8));
      s.material.opacity = (1 - t) * show;
    });
  }

  /** A small ring that opens on a surface. */
  private ring(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, color: RGB, life = 0.3, additive = true): void {
    const mat = this.fx.drawnMat(shockMap(), color, 0.95, additive);
    const mesh = new THREE.Mesh(this.fx.planeGeo, mat);
    this.fx.layFlat(mesh, pos, normal, 0.05);
    this.fx.addTransient([mesh], life, (t) => {
      mesh.scale.setScalar(radius * (0.25 + 0.75 * (1 - Math.pow(1 - t, 3))));
      mat.opacity = 0.95 * (1 - t) * (1 - t);
    });
  }

  /**
   * A druid taking a beast's shape, seen at the feet, where the player taking it sees it too: a ring of leaves runs
   * out over the ground, with leaves thrown low along it. A bear comes down with earth in it, a cat lightly.
   */
  private shapeTaken(unit: Unit, bear: boolean): void {
    const { fx } = this;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
    const reach = bear ? 3.4 : 2;
    // Leaf-green for friend and foe alike: it hurts no one, so it is not marked as a foe's ground is.
    this.wave(feet, reach, LEAF.paintHot, bear ? 0.6 : 0.4, 0.9, true);
    if (bear) {
      this.wave(feet, reach * 0.6, EARTH.paintMid, 0.5, 0.55, true);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        this.fog({ pos: this.v2.set(feet.x + Math.cos(a) * 0.8, feet.y + 0.25, feet.z + Math.sin(a) * 0.8), vel: this.v1.set(Math.cos(a) * 6, 0.5, Math.sin(a) * 6), life: fx.rand(0.4, 0.6), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.38, drag: 3 });
      }
      fx.flashLight(this.v2.set(feet.x, feet.y + 1.2, feet.z), LEAF.light, 30, 0.3);
    }
    // Leaves skimming out low over the ground, below the eye of whoever changed.
    const n = bear ? 22 : 14;
    for (let i = 0; i < n; i++) {
      const a = fx.rand(0, Math.PI * 2), speed = fx.rand(bear ? 3 : 2, bear ? 7 : 4.5);
      fx.paint.spawn({
        pos: this.v2.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.15, feet.z + Math.sin(a) * 0.5),
        vel: this.v1.set(Math.cos(a) * speed, fx.rand(0.8, bear ? 2.4 : 1.6), Math.sin(a) * speed),
        life: fx.rand(0.5, 0.9),
        size: [fx.rand(0.07, 0.12), 0.05],
        color: i % 3 === 0 ? LEAF.paintCool : LEAF.paintMid,
        gravity: 9,
        drag: 1.4,
      });
    }
  }

  /** A wide ring that runs out over the ground, following steps and slopes. */
  private wave(pos: THREE.Vector3, radius: number, color: RGB, life = 0.5, opacity = 0.9, additive = false): void {
    const sheet = new GroundSheet(this.fx.drawnMat(shockMap(), color, opacity, additive));
    sheet.drape(pos, radius, this.level, 0.07);
    this.fx.addTransient([sheet.mesh], life, (t) => {
      sheet.picture(0.12 + 0.88 * (1 - Math.pow(1 - t, 3)));
      sheet.material.opacity = opacity * (1 - t) * (1 - t);
    });
  }

  /** A jagged line of lightning between two points. */
  private lightning(from: THREE.Vector3, to: THREE.Vector3, palette: Palette, width = 0.05, life = 0.2, taper = false, jag = 1): void {
    const { fx } = this;
    const length = from.distanceTo(to);
    if (length < 0.05) return;
    const pieces = Math.max(3, Math.min(12, Math.ceil((length * jag) / 1.1)));
    const core = fx.flatMat([1.5, 1.6, 1.8], 1, false);
    const sheath = fx.flatMat(palette.paintMid, 0.7, true);
    const group = new THREE.Group();
    const inner: THREE.Mesh[] = [], outer: THREE.Mesh[] = [];
    for (let i = 0; i < pieces; i++) {
      inner.push(new THREE.Mesh(this.segGeo, core));
      outer.push(new THREE.Mesh(this.segGeo, sheath));
    }
    group.add(...inner, ...outer);
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= pieces; i++) points.push(new THREE.Vector3());
    const strike = (): void => {
      const wander = Math.min(0.55, length * 0.07 * jag);
      for (let i = 0; i <= pieces; i++) {
        points[i]!.lerpVectors(from, to, i / pieces);
        if (i > 0 && i < pieces) points[i]!.add(fx.randomDir(this.v1).multiplyScalar(fx.rand(0.3, 1) * wander));
      }
      for (let i = 0; i < pieces; i++) {
        const a = points[i]!, b = points[i + 1]!, span = a.distanceTo(b);
        const thin = taper ? nearThin(from.distanceTo(a)) : 1;
        for (const [mesh, w] of [[inner[i]!, width * thin], [outer[i]!, width * 3.2 * thin]] as const) {
          mesh.position.copy(a);
          mesh.lookAt(b);
          mesh.scale.set(w, w, span);
        }
      }
    };
    strike();
    let again = false;
    fx.addTransient([group], life, (t) => {
      if (!again && t > 0.4) {
        again = true;
        strike();
      }
      core.opacity = 1 - t * t;
      sheath.opacity = 0.7 * (1 - t);
    });
    this.flash(to, palette.hot, 0.9 + width * 8, life);
    this.sparks(to, null, palette, 5, 7, 0.12, 6);
    fx.flashLight(to, palette.light, 30, life);
  }

  /** A straight ribbon of light between two points that is gone in a moment. */
  /**
   * Keeps the end of a beam out of the player's face. A beam that ends on the player ends at their
   * belt, below what they see, in place of at their eye, where they would be looking down its length.
   */
  private lowered(point: THREE.Vector3): THREE.Vector3 {
    const me = this.host.me();
    const eye = me.pos.y + me.height * 0.9;
    if (Math.hypot(point.x - me.pos.x, point.z - me.pos.z) < 0.9 && Math.abs(point.y - eye) < 1.4) point.y = me.pos.y + me.height * 0.42;
    return point;
  }

  /**
   * Ends a beam at the player when it would pass through their head, so that they never look along
   * the inside of it. A beam of the player's own, which starts at their weapon, is left alone.
   */
  private cut(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
    const me = this.host.me();
    const eye = new THREE.Vector3(me.pos.x, me.pos.y + me.height * 0.9, me.pos.z);
    const along = new THREE.Vector3().copy(to).sub(from);
    const length = along.length();
    if (length < 0.01) return to;
    along.multiplyScalar(1 / length);
    const reach = Math.min(length, Math.max(0, eye.clone().sub(from).dot(along)));
    if (reach < 0.9) return to;
    const nearest = new THREE.Vector3().copy(from).addScaledVector(along, reach);
    if (nearest.distanceTo(eye) > 0.8) return to;
    return to.copy(nearest).setY(me.pos.y + me.height * 0.42);
  }

  /** A vine thrown from one place to another: a thin green stem that shoots out, holds and withers, shedding leaves. */
  private vine(from: THREE.Vector3, to: THREE.Vector3, life = 0.5): void {
    const { fx } = this;
    this.lowered(from);
    this.cut(from, this.lowered(to));
    const mat = fx.flatMat([0.3, 0.46, 0.15], 0.95, false);
    const stem = new THREE.Mesh(this.segGeo, mat);
    stem.position.copy(from);
    stem.lookAt(to);
    const length = from.distanceTo(to);
    fx.addTransient([stem], life, (t) => {
      const w = 0.03 * (1 - Math.max(0, t - 0.6) / 0.4);
      stem.scale.set(w, w, length * Math.min(1, t * 7));
      mat.opacity = 0.95 * (1 - Math.max(0, t - 0.7) / 0.3);
    });
    for (let i = 0; i < 9; i++) {
      fx.paint.spawn({ pos: this.v2.lerpVectors(from, to, fx.rand(0.15, 0.95)), vel: this.v1.set(fx.rand(-0.6, 0.6), fx.rand(0.2, 1.2), fx.rand(-0.6, 0.6)), life: fx.rand(0.4, 0.7), size: [0.09, 0.04], color: LEAF.paintMid, gravity: 5, drag: 2 });
    }
  }

  private link(from: THREE.Vector3, to: THREE.Vector3, palette: Palette, width = 0.07, life = 0.35): void {
    const { fx } = this;
    this.lowered(from);
    this.cut(from, this.lowered(to));
    const mat = fx.flatMat(palette.paintMid, 0.8, true);
    const heart = fx.flatMat(palette.paintHot, 0.9, false);
    const a = new THREE.Mesh(this.segGeo, mat), b = new THREE.Mesh(this.segGeo, heart);
    const length = from.distanceTo(to);
    for (const mesh of [a, b]) {
      mesh.position.copy(from);
      mesh.lookAt(to);
    }
    fx.addTransient([a, b], life, (t) => {
      const w = width * (1 - t * 0.7);
      a.scale.set(w * 1.5, w * 1.5, length);
      b.scale.set(w * 0.6, w * 0.6, length);
      mat.opacity = 0.8 * (1 - t);
      heart.opacity = 0.9 * (1 - t);
    });
    const dir = this.v3.copy(to).sub(from).normalize();
    for (let i = 0; i < 10; i++) {
      fx.glow.spawn({ pos: this.v2.lerpVectors(from, to, fx.rand(0, 0.8)), vel: this.v1.copy(dir).multiplyScalar(length * fx.rand(1.5, 3)), life: fx.rand(0.15, 0.3), size: [0.12, 0.02], color: palette.hot, colorEnd: palette.mid, drag: 1 });
    }
  }

  /** Motes that rise off a body: healing, a blessing, a soul. */
  private motes(unit: Unit, color: RGB, colorEnd: RGB, count: number, size = 0.14): void {
    const { fx } = this;
    // Round the player's own body they rise a stride out, where they are seen as motes and not as a glare in the eye.
    const own = unit === this.host.me();
    const out = own ? [1.5, 2.4] : [unit.radius * 0.6, unit.radius * 1.4];
    if (own) size *= 0.55;
    for (let i = 0; i < count; i++) {
      const a = fx.rand(0, Math.PI * 2), r = fx.rand(out[0]!, out[1]!);
      fx.glow.spawn({
        pos: this.v2.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + fx.rand(0.1, unit.height * 0.8), unit.pos.z + Math.sin(a) * r),
        vel: this.v1.set(0, fx.rand(1, 2.4), 0),
        life: fx.rand(0.5, 0.9),
        size: [size, 0.02],
        color,
        colorEnd,
        gravity: -1.5,
        drag: 1.2,
      });
    }
  }

  /** A soft shell of light around a unit that follows it and fades. */
  private shell(unit: Unit, color: RGB, life = 0.6, strength = 0.34): void {
    // The player is inside their own shell, where it would only tint the whole view.
    const me = this.host.me();
    if (unit === me) return;
    // A friend's at their elbow fills half the view and hides what is behind it: the nearer, the fainter.
    strength *= Math.min(1, Math.max(0.3, (Math.hypot(unit.pos.x - me.pos.x, unit.pos.z - me.pos.z) - 1) / 4));
    // A bubble of light: all but clear where it faces the eye, bright at its edges.
    const mat = shellMaterial(color, strength);
    const mesh = new THREE.Mesh(this.fx.ballGeo, mat);
    mesh.onBeforeRender = tickLight;
    this.fx.addTransient([mesh], life, (t) => {
      const swell = 1 + t * 0.25;
      mesh.position.set(unit.pos.x, unit.pos.y + unit.height * 0.5, unit.pos.z);
      mesh.scale.set(unit.radius * 2 * swell, unit.height * 0.62 * swell, unit.radius * 2 * swell);
      mat.opacity = strength * (1 - t);
    });
  }

  /**
   * A column of light standing on the ground: a soft shaft, brightest down its middle and at its foot, with streaks
   * running up it, or down it where the light `falls`.
   */
  private pillar(pos: THREE.Vector3, radius: number, height: number, color: RGB, life = 0.6, strength = 0.5, falls = false): void {
    const me = this.host.me();
    if (Math.hypot(pos.x - me.pos.x, pos.z - me.pos.z) < radius + 0.4) return;
    const { material: mat, height: tall } = shaftMaterial(color, strength, falls);
    const mesh = new THREE.Mesh(this.pillarGeo, mat);
    mesh.position.copy(pos);
    mesh.onBeforeRender = tickLight;
    this.fx.addTransient([mesh], life, (t) => {
      const w = radius * (1 - t * 0.6);
      tall.value = height * (0.4 + 0.6 * Math.min(1, t * 5));
      mesh.scale.set(w, tall.value, w);
      mat.opacity = strength * (1 - t);
    });
  }

  /**
   * A Chorus of Dawn reaches every friend in the cleric's sight: a note of light runs out from her to each of them,
   * and where it arrives, light falls on them and rings out at their feet. The furthest is reached last.
   */
  private chorusReaches(sim: WorldView, caster: Unit, reached: number[]): void {
    const { fx } = this;
    const me = this.host.me();
    const from = new THREE.Vector3(caster.pos.x, caster.pos.y + caster.height * 0.8, caster.pos.z);
    for (const id of reached) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive) continue;
      const own = unit === me;
      const to = new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height * (own ? 0.4 : 0.6), unit.pos.z);
      const delay = Math.max(0.12, chorusDelay(from.distanceTo(to)));
      const note = fx.sprite(DAWN.hot, 0.55);
      const at = new THREE.Vector3().copy(from);
      note.position.copy(at);
      let landed = false;
      fx.addTransient([note], delay, (t) => {
        // Up in an arc and down onto them, like a thrown thing.
        at.lerpVectors(from, to, t);
        at.y += Math.sin(t * Math.PI) * Math.min(3, from.distanceTo(to) * 0.15);
        note.position.copy(at);
        note.material.opacity = this.clear(at);
        if (t < 1) {
          fx.glow.spawn({ pos: at, vel: fx.randomDir(this.v1).multiplyScalar(0.3), life: fx.rand(0.25, 0.45), size: [0.18, 0.02], color: DAWN.hot, colorEnd: DAWN.cool, drag: 2 });
          return;
        }
        if (landed) return;
        landed = true;
        const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
        this.pillar(feet, 0.4, 7, DAWN.paintHot, 0.55, 0.25);
        this.wave(feet, 1.8, DAWN.paintHot, 0.6, 0.85, true);
        this.motes(unit, DAWN.hot, DAWN.mid, 14, 0.15);
        if (!own) this.flash(this.v2.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z), DAWN.hot, 1.4, 0.3);
      });
    }
  }

  /** A blow that shakes the ground: a blast, a ring, flying earth and a dark mark. */
  private slam(pos: THREE.Vector3, radius: number, palette: Palette, chips: RGB): void {
    const { fx } = this;
    // The blast is kept well inside the circle it strikes: at full size its light would blind everyone it caught.
    fx.burst(pos, UP, Math.min(radius, 7) * 0.4, palette, 3);
    fx.scorch(pos, UP, radius * 0.55, 6);
    this.wave(pos, radius * 1.25, palette.paintHot, 0.7, 0.8);
    for (let i = 0; i < 16; i++) {
      const a = fx.rand(0, Math.PI * 2);
      fx.paint.spawn({ pos: this.v2.copy(pos).setY(pos.y + 0.3), vel: this.v1.set(Math.cos(a) * fx.rand(2, 8), fx.rand(4, 11), Math.sin(a) * fx.rand(2, 8)), life: fx.rand(0.7, 1.3), size: [fx.rand(0.14, 0.3), 0.08], color: chips, gravity: 20 });
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this.fog({ pos: this.v2.set(pos.x + Math.cos(a) * radius * 0.4, pos.y + 0.3, pos.z + Math.sin(a) * radius * 0.4), vel: this.v1.set(Math.cos(a) * radius * 0.9, fx.rand(0.5, 1.5), Math.sin(a) * radius * 0.9), life: fx.rand(0.6, 0.95), size: [0.5, 1.7], color: DUST, colorEnd: DUST_END, alpha: 0.3, drag: 2.2 });
    }
  }

  // -------------------------------------------------------- living arcs

  /** A line of lightning to be kept alive and moved about: see `arcLaid`. */
  private arcBorn(palette: Palette, pieces = 9): LiveArc {
    const core = this.fx.flatMat([1.5, 1.6, 1.8], 1, false);
    const sheath = this.fx.flatMat(palette.paintMid, 0.7, true);
    const group = new THREE.Group();
    const inner: THREE.Mesh[] = [], outer: THREE.Mesh[] = [], kinks: THREE.Vector3[] = [];
    for (let i = 0; i < pieces; i++) {
      inner.push(new THREE.Mesh(this.segGeo, core));
      outer.push(new THREE.Mesh(this.segGeo, sheath));
    }
    for (let i = 0; i <= pieces; i++) kinks.push(new THREE.Vector3());
    group.add(...inner, ...outer);
    return { group, inner, outer, core, sheath, kinks, next: 0 };
  }

  /** Lays a living arc between two points. Its kinks are thrown afresh every few frames, so it writhes as lightning does. */
  private arcLaid(arc: LiveArc, from: THREE.Vector3, to: THREE.Vector3, width: number, dt: number, taper = false): void {
    const length = from.distanceTo(to);
    arc.group.visible = length > 0.05;
    if (!arc.group.visible) return;
    arc.next -= dt;
    if (arc.next <= 0) {
      arc.next = 0.045;
      for (const kink of arc.kinks) this.fx.randomDir(kink).multiplyScalar(this.fx.rand(0.3, 1));
    }
    const pieces = arc.inner.length;
    const wander = Math.min(0.5, length * 0.08);
    const a = this.a1, b = this.a2;
    for (let i = 0; i < pieces; i++) {
      a.lerpVectors(from, to, i / pieces);
      if (i > 0) a.addScaledVector(arc.kinks[i]!, wander);
      b.lerpVectors(from, to, (i + 1) / pieces);
      if (i + 1 < pieces) b.addScaledVector(arc.kinks[i + 1]!, wander);
      const span = a.distanceTo(b);
      const thin = taper ? nearThin(from.distanceTo(a)) : 1;
      for (const [mesh, w] of [[arc.inner[i]!, width * thin], [arc.outer[i]!, width * 3.2 * thin]] as const) {
        mesh.position.copy(a);
        mesh.lookAt(b);
        mesh.scale.set(w, w, span);
      }
    }
  }

  private arcGone(arc: LiveArc): void {
    this.fx.scene.remove(arc.group);
    arc.core.dispose();
    arc.sheath.dispose();
  }

  /**
   * The near end of the shaman's arc: the fork that threw it, or, once its head has flown further than an arc
   * can stretch, a point that far behind the head.
   */
  private arcTail(sim: WorldView, shot: Shot, head: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.muzzle(sim, shot.owner ?? 0, out);
    const gap = out.distanceTo(head);
    if (gap > ARC_REACH) out.lerp(head, 1 - ARC_REACH / gap);
    return out;
  }

  // ------------------------------------------------- the hammer of light

  /** Holy fire to draw a shape with: its body, painted so that it keeps its gold in daylight, or its pale heart, as light. */
  private holyMat(heart: boolean, opacity: number): THREE.MeshBasicMaterial {
    const mat = this.fx.drawnMat(holyFireMap(heart), [1, 1, 1], opacity, heart);
    mat.vertexColors = true;
    // The body is painted over what is behind it, on walls that curve round: far faces first, then near.
    mat.forceSinglePass = heart;
    return mat;
  }

  /** One lick of holy fire let go into the air: it climbs, pales from gold to amber and gutters out. `size` is how tall it stands. */
  private holyLick(at: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, alpha = 0.9): void {
    this.fx.licks.spawn({ pos: at, vel, life, size: [size, size * 0.35], color: this.fx.rand(0, 1) < 0.3 ? HOLY_HEART : HOLY_BODY, colorEnd: HOLY_TIP, gravity: -2.5, drag: 1.4, alpha });
  }

  /**
   * One flame of an ordinary fire, standing on the ground at a spot: painted in the shape of a flame, yellow at
   * the root and red at the tip. It is thinned out close to the player's own eye.
   */
  private flame(x: number, y: number, z: number, size: number, life: number, rise: number): void {
    const { fx } = this;
    const show = this.clear(this.v3.set(x, y + size * 0.6, z));
    if (show < 0.1) return;
    // The picture is drawn round its middle, so a flame of this size stands with its root on the ground.
    fx.licks.spawn({
      pos: this.v3.set(x, y + size * 0.4, z),
      vel: this.v1.set(fx.rand(-0.25, 0.25), rise, fx.rand(-0.25, 0.25)),
      life,
      size: [size, size * 0.4],
      color: fx.rand(0, 1) < 0.3 ? EMBER_HEART : EMBER_BODY,
      colorEnd: EMBER_TIP,
      gravity: -1.5,
      drag: 1.6,
      alpha: 0.92 * show,
    });
  }

  /** A hammer of light is on its way down out of the sky, onto a spot or onto whoever it was sent at. */
  private hammerCalled(ev: Extract<SimEvent, { type: 'strikeCall' }>, sim: WorldView): void {
    this.dropHammer(ev.strike);
    const { fx } = this;
    const group = new THREE.Group();
    // Head down and haft up, the way it will land: a pale head banded in deeper gold, so it reads as a hammer and not as a glare.
    const pale = fx.flatMat(HAMMER_GOLD, 1, false);
    const gold = fx.flatMat(HAMMER_BAND, 1, false);
    const deep = fx.flatMat(HAMMER_DEEP, 1, false);
    const halo = fx.sprite(SUN.cool, 3);
    halo.position.y = 0.3;
    const bands = [-0.52, 0.52].map((x) => {
      const band = new THREE.Mesh(this.hammerBandGeo, gold);
      band.position.x = x;
      return band;
    });
    group.add(new THREE.Mesh(this.hammerHeadGeo, pale), ...bands, new THREE.Mesh(this.hammerHaftGeo, gold), new THREE.Mesh(this.hammerCapGeo, deep), halo);
    // The light it comes down: a thin pillar on the spot from the moment it is called, so the eye knows where to look.
    const { material: beam, height: beamHeight } = shaftMaterial(SUN.paintMid, 0.3);
    const shaft = new THREE.Mesh(this.pillarGeo, beam);
    shaft.scale.set(HAMMER_SHAFT, 60, HAMMER_SHAFT);
    beamHeight.value = 60;
    shaft.onBeforeRender = tickLight;
    const target = ev.target ?? sim.strikes.find((s) => s.id === ev.strike)?.target ?? 0;
    const unit = target ? sim.unit(target) : undefined;
    // On the player themselves it would come down through their own eye: they see the blow, not the hammer.
    const me = this.host.me();
    group.visible = shaft.visible = unit !== me;
    fx.scene.add(group, shaft);
    const hammer: Hammer = { group, shaft, beam, mats: [pale, gold, deep, beam, halo.material], target: unit ? target : 0, to: tv(ev.pos), delay: Math.max(0.05, ev.delay), age: 0 };
    this.hammers.set(ev.strike, hammer);
    this.hammerPlaced(hammer, sim);
    // Broadside to whoever is watching, a little askew.
    group.rotation.set(0, me ? Math.atan2(me.pos.x - hammer.to.x, me.pos.z - hammer.to.z) : 0, fx.rand(-0.2, 0.2));
  }

  /** Puts a falling hammer where it has got to. It follows whoever it was sent at, and ends on the crown of their head. */
  private hammerPlaced(hammer: Hammer, sim: WorldView): void {
    const unit = hammer.target ? sim.unit(hammer.target) : undefined;
    let ground = hammer.to.y;
    if (unit && unit.alive) {
      hammer.to.set(unit.pos.x, unit.pos.y + unit.height, unit.pos.z);
      ground = unit.pos.y;
    } else if (hammer.target) {
      ground = hammer.shaft.position.y;
    }
    const t = Math.min(1, hammer.age / hammer.delay);
    // It starts slowly and comes down hard. The head is half its own height above the mark when it lands.
    hammer.group.position.set(hammer.to.x, hammer.to.y + 0.38 + HAMMER_FALL * (1 - t * t), hammer.to.z);
    hammer.shaft.position.set(hammer.to.x, ground, hammer.to.z);
    hammer.beam.opacity = 0.3 + 0.3 * t;
  }

  private dropHammer(strike: number): void {
    const hammer = this.hammers.get(strike);
    if (!hammer) return;
    this.fx.scene.remove(hammer.group, hammer.shaft);
    for (const mat of hammer.mats) mat.dispose();
    this.hammers.delete(strike);
  }

  /** The hammer lands: on someone, with a blaze of gold, or on the bare ground, with less. */
  private hammerLanded(ev: Extract<SimEvent, { type: 'strikeLand' }>, sim: WorldView): void {
    const { fx } = this;
    const hammer = this.hammers.get(ev.strike);
    const hit = ev.hits > 0;
    const unit = hammer?.target ? sim.unit(hammer.target) : undefined;
    const at = tv(ev.pos);
    const height = hit && unit ? unit.height : 0;
    const mid = at.clone().setY(at.y + (hit ? height * 0.6 : 0.25));
    if (hammer) {
      // It is seen where it struck for a moment, and goes out with the light it came down.
      this.hammers.delete(ev.strike);
      const { group, shaft, mats } = hammer;
      group.position.set(at.x, at.y + height + 0.38, at.z);
      shaft.position.copy(at);
      const full = mats.map((mat) => mat.opacity);
      for (const mat of mats) mat.transparent = true;
      fx.addTransient([group, shaft], 0.3, (t) => {
        mats.forEach((mat, i) => (mat.opacity = full[i]! * (1 - t) * (1 - t)));
        group.scale.setScalar(1 + t * 0.2);
        shaft.scale.x = shaft.scale.z = HAMMER_SHAFT * (1 + t * 4);
      });
    }
    this.flash(mid, SUN.hot, hit ? 2.4 : 1.4, 0.22);
    this.wave(at, hit ? 2 : 1.3, SUN.paintHot, 0.4, 0.9, true);
    this.sparks(mid, UP, SUN, hit ? 16 : 8, 8, 0.16, 7);
    if (!hit) this.puff(at, DUST, DUST_END, 3, [0.3, 0.9], 0.4, 1);
    fx.flashLight(mid, SUN.light, hit ? 34 : 18, 0.22);
  }

  /** Radiant Rebuff: holy fire bursts out in front of the templar, in the arc it reaches, and throws back whoever it meets. */
  private rebuff(ev: Extract<SimEvent, { type: 'cast' }>, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): void {
    const { fx } = this;
    const R = TEMPLAR.radiantRebuff;
    const mine = unit === this.host.me();
    const flat = Math.hypot(ev.dir.x, ev.dir.z) || 1;
    const ax = ev.dir.x / flat, az = ev.dir.z / flat;
    const spread = (R.arcDegrees * Math.PI) / 360;
    // The ground it crosses glows under it: a crescent that runs out ahead of her and fades.
    const ground = fx.flatMat(HOLY_GLOW, 0.6, true);
    const crescent = new THREE.Mesh(this.crescentGeo, ground);
    crescent.rotation.x = -Math.PI / 2;
    const lying = new THREE.Group();
    lying.add(crescent);
    lying.position.set(unit.pos.x, unit.pos.y + 0.12, unit.pos.z);
    lying.rotation.y = unit.yaw;
    const from = Math.atan2(ax, az) - spread;
    // Three walls of flame run out one behind the other, the first the tallest. Each is strongest at its foot and
    // in its middle, and thins to nothing at its top and at both ends, where the licks of the fire show singly.
    const COLS = 24, ROWS = 5;
    const arc = new THREE.CylinderGeometry(1, 1, 1, COLS, ROWS, true, from, spread * 2).translate(0, 0.5, 0);
    arc.userData.own = true;
    const shade = new Float32Array((COLS + 1) * (ROWS + 1) * 4).fill(1);
    const laid = arc.getAttribute('uv');
    for (let row = 0; row <= ROWS; row++) {
      for (let col = 0; col <= COLS; col++) {
        const i = row * (COLS + 1) + col;
        shade[i * 4 + 3] = Math.pow(row / ROWS, 1.2) * Math.pow(Math.sin((Math.PI * col) / COLS), 0.5);
        // The picture of fire, four times along the arc and once up it.
        laid.setXY(i, (col / COLS) * 4, (1 - row / ROWS) * 0.8);
      }
    }
    arc.setAttribute('color', new THREE.BufferAttribute(shade, 4));
    const strength = mine ? 0.75 : 1;
    const rows = [
      { lag: 0, tall: 1.35, flame: this.holyMat(false, 0), full: 0.95 },
      { lag: 0.2, tall: 0.95, flame: this.holyMat(false, 0), full: 0.8 },
      { lag: 0.42, tall: 0.6, flame: this.holyMat(false, 0), full: 0.65 },
      // The pale heart of the first wall.
      { lag: 0.04, tall: 0.95, flame: this.holyMat(true, 0), full: 0.5 },
    ].map((row, k) => {
      row.flame.side = THREE.DoubleSide;
      const wall = new THREE.Mesh(arc, row.flame);
      wall.position.set(unit.pos.x, unit.pos.y, unit.pos.z);
      wall.rotation.y = k * 0.11;
      wall.renderOrder = k === 3 ? 2 : 1;
      return { ...row, wall };
    });
    const LIFE = 0.5;
    fx.addTransient([lying, ...rows.map((row) => row.wall)], LIFE, (t) => {
      const fade = (1 - t) * (1 - t);
      const reach = (lag: number): number => R.reach * (0.2 + 0.8 * (1 - Math.pow(1 - Math.max(0, t - lag * 0.5) / (1 - lag * 0.5), 3))) * (1 - lag * 0.45);
      const out = reach(0);
      lying.scale.set(out, 1, out);
      ground.opacity = 0.6 * fade;
      for (const row of rows) {
        const far = reach(row.lag);
        // The fire stands tallest in the middle of its run, and gutters as it reaches the end of it.
        row.wall.scale.set(far, unit.height * row.tall * (0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.25))), far);
        // It is not there in the first instant, when it would stand against the eye of whoever cast it.
        row.flame.opacity = row.full * strength * Math.pow(1 - t, 1.3) * Math.min(1, t * 8);
      }
    });
    // Licks of the fire thrown forward through the arc, climbing as they go, and embers flung further.
    for (let i = 0; i < 34; i++) {
      const turn = fx.rand(-spread, spread), speed = R.reach / fx.rand(0.3, 0.6);
      const dx = ax * Math.cos(turn) - az * Math.sin(turn), dz = az * Math.cos(turn) + ax * Math.sin(turn);
      const start = fx.rand(1.6, 3.4);
      const at = this.v2.set(chest.x + dx * start, feet.y + fx.rand(0.1, 1.3), chest.z + dz * start);
      this.holyLick(at, this.v1.set(dx * speed, fx.rand(0.5, 2.5), dz * speed), fx.rand(0.8, 1.5), fx.rand(0.3, 0.55), mine ? 0.75 : 0.9);
      if (i % 2 === 0) fx.glow.spawn({ pos: at, vel: this.v1.set(dx * speed * 1.2, fx.rand(0.5, 3.5), dz * speed * 1.2), life: fx.rand(0.5, 0.95), size: [0.08, 0.01], color: SUN.hot, colorEnd: HOLY_EMBER, gravity: -0.6, drag: 1.6 });
    }
    if (!mine) this.flash(chest, HOLY_GLOW, 1.8, 0.22);
    fx.flashLight(this.v3.set(chest.x + ax * 2, chest.y, chest.z + az * 2), SUN.light, 40, 0.3);
  }

  /**
   * The cleric's shield of holy light, worn for as long as it lasts: a shell of light that breathes, and goes
   * out when the shield is spent or broken. The player is inside their own, where a shell would only tint the
   * whole view, so theirs is a ring of light that turns about their feet.
   */
  private holyShield(unit: Unit, duration: number): void {
    const { fx } = this;
    const mine = unit === this.host.me();
    this.motes(unit, DAWN.hot, DAWN.mid, 8);
    // Round a friend, a bubble of light, bright at its edges; under her own feet, a sigil on the ground.
    const mat = mine ? fx.drawnMat(sigilMap(), DAWN.paintHot, 0.8, true) : shellMaterial(DAWN.paintMid, 0.4, DAWN.paintCool);
    const mesh = new THREE.Mesh(mine ? fx.planeGeo : this.shellGeo, mat);
    if (mine) mesh.rotation.x = -Math.PI / 2;
    else mesh.onBeforeRender = tickLight;
    let gone = -1;
    fx.addTransient([mesh], duration + 0.3, (t, dt) => {
      const age = t * (duration + 0.3);
      // Spent, broken or its wearer down: it goes out at once.
      if (gone < 0 && (age >= duration || unit.shield <= 0 || !unit.alive)) gone = 0;
      if (gone >= 0) gone += dt;
      const show = Math.min(1, age / 0.18) * (gone < 0 ? 1 : Math.max(0, 1 - gone / 0.25));
      const breath = 1 + Math.sin(age * 5) * 0.035;
      if (mine) {
        mesh.position.set(unit.pos.x, unit.pos.y + 0.08, unit.pos.z);
        mesh.rotation.z = age * 0.9;
        mesh.scale.setScalar(1.25 * breath);
        mat.opacity = 0.8 * show;
      } else {
        mesh.position.set(unit.pos.x, unit.pos.y + unit.height * 0.5, unit.pos.z);
        mesh.scale.set(unit.radius * 2.3 * breath, unit.height * 0.66 * breath, unit.radius * 2.3 * breath);
        mat.opacity = (0.4 + Math.sin(age * 5) * 0.06) * show;
      }
    });
  }

  // ----------------------------------------------------- the held flame

  /**
   * Whoever Kilnbreath burns catches: tongues of flame lick up the body from where it is struck, and the odd
   * ember lifts off. Round the player's own body they stay a stride out, so they never fill the eye.
   */
  private licks(unit: Unit): void {
    const { fx } = this;
    const own = unit === this.host.me();
    const out = own ? 1.4 : unit.radius * 0.75;
    for (let i = 0; i < (own ? 2 : 4); i++) {
      const a = fx.rand(0, Math.PI * 2), r = out * fx.rand(0.7, 1.1);
      fx.fire.spawn({
        pos: this.v2.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + fx.rand(0.2, unit.height * 0.75), unit.pos.z + Math.sin(a) * r),
        vel: this.v1.set(Math.cos(a) * 0.4, fx.rand(1.6, 3), Math.sin(a) * 0.4),
        life: fx.rand(0.22, 0.4),
        size: [fx.rand(0.18, 0.28), 0.04],
        color: FIRE.paintHot,
        colorEnd: FIRE.paintCool,
        gravity: -3,
        drag: 2,
        alpha: 0.9,
      });
    }
    if (Math.random() < 0.5) {
      fx.glow.spawn({
        pos: this.v2.set(unit.pos.x + fx.rand(-out, out), unit.pos.y + fx.rand(0.6, unit.height), unit.pos.z + fx.rand(-out, out)),
        vel: this.v1.set(fx.rand(-0.5, 0.5), fx.rand(1.5, 3), fx.rand(-0.5, 0.5)),
        life: fx.rand(0.5, 0.9),
        size: [0.09, 0.01],
        color: FIRE.hot,
        colorEnd: FIRE.cool,
        drag: 1,
      });
    }
  }

  /** A Kilnbreath burned dry: the staff coughs out its last, a spit of sparks and a puff of black smoke. */
  private sputter(sim: WorldView, unitId: number): void {
    const mouth = this.muzzle(sim, unitId, new THREE.Vector3());
    const mine = unitId === this.host.me().id;
    const aim = sim.aim(sim.unit(unitId)!);
    this.sparks(mouth, tv(aim), FIRE, mine ? 6 : 10, 4, 0.1, 3);
    this.puff(mouth, SMOKE, SMOKE_END, mine ? 2 : 4, [0.3, 1.1], 0.5, 0.8);
    this.flash(mouth, FIRE.hot, 0.8, 0.12);
  }

  /**
   * A lance of bone that goes through a body bursts out of its back: splinters and grave-light thrown on along its
   * flight. The second body it goes through, and every one after, it breaks open with a flare and a ring of light.
   */
  private runThrough(ev: Extract<SimEvent, { type: 'impact' }>, sim: WorldView, p: THREE.Vector3, n: THREE.Vector3): void {
    const { fx } = this;
    if (this.pierced.size > 24) {
      for (const id of this.pierced.keys()) if (!sim.projectiles.some((q) => q.id === id)) this.pierced.delete(id);
    }
    const bodies = (this.pierced.get(ev.projectile) ?? 0) + 1;
    this.pierced.set(ev.projectile, bodies);
    const unit = ev.hitUnit !== null ? sim.unit(ev.hitUnit) : undefined;
    // Out of the player's own back it goes where they cannot see it.
    if (unit === this.host.me()) return;
    const shot = sim.projectiles.find((q) => q.id === ev.projectile);
    const way = shot ? new THREE.Vector3(shot.dir.x, shot.dir.y, shot.dir.z) : n.clone().negate();
    way.normalize();
    const back = p.clone().addScaledVector(way, (unit?.radius ?? 0.4) * 1.3);
    const skewer = bodies >= 2;
    for (let i = 0, count = skewer ? 14 : 8; i < count; i++) {
      fx.paint.spawn({ pos: back, vel: fx.randomDir(this.v1, way, 0.45).multiplyScalar(fx.rand(4, skewer ? 13 : 10)), life: fx.rand(0.35, 0.6), size: [fx.rand(0.06, 0.11), 0.04], color: BONE, gravity: 12, drag: 1.2 });
    }
    for (let i = 0, count = skewer ? 10 : 5; i < count; i++) {
      fx.glow.spawn({ pos: back, vel: fx.randomDir(this.v1, way, 0.3).multiplyScalar(fx.rand(9, 16)), life: fx.rand(0.1, 0.2), size: [0.13, 0.01], color: GRAVE.hot, colorEnd: GRAVE.cool, drag: 3 });
    }
    this.puff(back, [0.3, 0.6, 0.35], [0.5, 0.7, 0.5], skewer ? 3 : 1, [0.3, 0.9], 0.3, 0.6);
    if (!skewer) return;
    const more = Math.min(3, bodies - 2);
    this.flash(p, GRAVE.hot, 1.2 + 0.2 * more, 0.2);
    this.ring(p, way, 0.7 + 0.25 * more, GRAVE.paintMid, 0.2);
    fx.flashLight(p, GRAVE.light, 18, 0.16);
  }

  /** A drain takes hold: a snap of grave-light on its victim, as if a cold hand had closed on them. */
  private graspTaken(sim: WorldView, target: number): void {
    const unit = sim.unit(target);
    if (!unit || unit === this.host.me() || !this.seen(sim, unit)) return;
    const c = tv(sim.center(unit));
    this.flash(c, GRAVE.hot, 1, 0.16);
    this.sparks(c, null, GRAVE, 8, 4, 0.12, 0);
  }

  /**
   * A draught of life drawn along a drain. Wisps are pulled out of the victim's body into the beam, and a bead of
   * light runs up it to the caster's hand, quicker as it nears, where it flares and the caster glows with it.
   * Drawn dry, the victim gives up all that is left of them at once.
   */
  private gulp(sim: WorldView, caster: number, victim: number, dry: boolean): void {
    const channel = this.channels.get(caster);
    if (!channel || channel.outward) return;
    const { fx } = this;
    const palette = channel.palette;
    channel.swell = 1;
    const me = this.host.me();
    const own = caster === me.id;
    const body = sim.unit(victim);
    if (body && body !== me && this.seen(sim, body)) {
      for (let i = 0, count = dry ? 16 : 5; i < count; i++) {
        const turn = fx.rand(0, Math.PI * 2), r = body.radius * fx.rand(0.9, 1.5);
        const from = this.v2.set(body.pos.x + Math.cos(turn) * r, body.pos.y + fx.rand(0.2, body.height * 0.95), body.pos.z + Math.sin(turn) * r);
        const life = fx.rand(0.14, 0.24);
        fx.glow.spawn({ pos: from, vel: this.v1.copy(channel.a).sub(from).divideScalar(life), life, size: [0.05, dry ? 0.2 : 0.15], color: palette.cool, colorEnd: palette.hot });
      }
      if (dry) {
        this.flash(channel.a, palette.paintHot, 1.6, 0.3);
        this.puff(channel.a, [0.25, 0.45, 0.3], [0.4, 0.55, 0.45], 5, [0.4, 1.2], 0.4, 1.2);
      }
    }
    // The bead is small in the caster's own eye, where it ends at their hand.
    const bead = fx.sprite(palette.hot, own ? 0.14 : dry ? 0.75 : 0.45);
    bead.position.copy(channel.a);
    let home = false;
    fx.addTransient([bead], dry ? 0.26 : 0.2, (t) => {
      const e = t * t;
      bead.position.lerpVectors(channel.a, channel.b, e);
      bead.material.opacity = own ? 0.9 * (1 - e * 0.7) : this.clear(bead.position);
      // It sheds a little of itself as it runs, a tail along the beam.
      if (!own && t < 0.9) {
        for (let i = 0, count = dry ? 3 : 1; i < count; i++) {
          fx.glow.spawn({ pos: bead.position, vel: fx.randomDir(this.v1).multiplyScalar(0.4), life: fx.rand(0.15, 0.3), size: [dry ? 0.22 : 0.14, 0.02], color: palette.mid, colorEnd: palette.cool, drag: 2 });
        }
      }
      if (home || t < 0.92) return;
      home = true;
      const hand = sim.unit(caster);
      if (own || !hand) return;
      this.flash(channel.b, palette.hot, dry ? 1.1 : 0.6, 0.16);
      this.motes(hand, palette.hot, palette.mid, dry ? 10 : 2, 0.12);
      if (dry) fx.flashLight(channel.b, palette.light, 16, 0.2);
    });
  }

  private startFlame(unitId: number): void {
    this.endFlame(unitId);
    const core = new THREE.Mesh(this.fx.beamGeo, jetMaterial(FIRE.hot, FIRE.cool));
    this.fx.scene.add(core);
    this.flames.set(unitId, { core, age: 0, owed: 0 });
  }

  private endFlame(unitId: number): void {
    const flame = this.flames.get(unitId);
    if (!flame) return;
    this.fx.scene.remove(flame.core);
    (flame.core.material as THREE.Material).dispose();
    this.flames.delete(unitId);
  }

  // --------------------------------------------------------------- shots

  private buildShot(kind: ProjectileKind): { group: THREE.Group; spin: THREE.Object3D | null } {
    const { fx } = this;
    const palette = BY_SHOT[kind];
    const group = new THREE.Group();
    const bolt = (wide: number, long: number, glow: number): void => {
      const core = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...palette.paintHot), toneMapped: false }));
      core.scale.set(wide, wide, long);
      const shell = new THREE.Mesh(fx.boltGeo, fx.flatMat(palette.paintMid, 0.75, false));
      shell.scale.set(wide * 1.6, wide * 1.6, long * 1.25);
      group.add(core, shell, fx.sprite(palette.mid, glow));
    };
    const thrown = (source: THREE.Object3D | undefined, size: number, glow: number): THREE.Object3D | null => {
      if (!source) return null;
      const model = source.clone(true);
      const grip = model.getObjectByName('grip'), tip = model.getObjectByName('tip');
      // Balanced about the middle of its length, so it turns about its own centre.
      if (grip && tip) model.position.copy(grip.position).add(tip.position).multiplyScalar(-0.5);
      model.traverse((node) => {
        const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
        if (mat) mat.userData.shared = true;
      });
      const spin = new THREE.Group();
      spin.add(model);
      spin.scale.setScalar(size);
      group.add(spin, fx.sprite(palette.mid, glow));
      return spin;
    };
    let spin: THREE.Object3D | null = null;
    switch (kind) {
      case 'hurledAxe':
        spin = thrown(this.models.axe, 1.15, 0.7);
        if (!spin) bolt(0.3, 0.3, 1);
        break;
      case 'returningAxe':
        // The same axe, with more light on it: it is in the air for a long time and comes back.
        spin = thrown(this.models.axe, 1.15, 1.1);
        if (!spin) bolt(0.3, 0.3, 1.2);
        break;
      case 'sparkFan':
        bolt(0.085, 0.34, 0.7);
        break;
      case 'thrownRing':
        // A ball of cold, round where a bolt is long.
        bolt(0.24, 0.1, 1.5);
        break;
      case 'lingeringCinder':
        // A heavy coal of a bolt: fat, slow, and dripping fire all the way.
        bolt(0.2, 0.3, 1.7);
        break;
      case 'hatchet':
        // The same make of axe, well under its size.
        spin = thrown(this.models.axe, 0.72, 0.6);
        if (!spin) bolt(0.18, 0.2, 0.6);
        break;
      case 'knife':
      case 'barbedKnife':
      case 'venomBlade':
      case 'giftBlade':
        spin = thrown(this.models.knife, kind === 'barbedKnife' ? 1.75 : 1.5, kind === 'knife' ? 0.45 : 0.6);
        // A knife flies point first.
        if (spin) spin.rotation.x = Math.PI / 2;
        else bolt(0.1, 0.28, 0.5);
        spin = null;
        break;
      case 'noonstar':
        // A small sun: round, heavy and slow.
        bolt(0.34, 0.2, 2.4);
        break;
      case 'knucklebone': {
        // A bone, end over end.
        const bone = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...BONE), toneMapped: false }));
        bone.scale.set(0.11, 0.11, 0.15);
        spin = new THREE.Group();
        spin.add(bone);
        group.add(spin, fx.sprite(palette.mid, 0.34));
        break;
      }
      case 'corpseCandle':
        // A pale flame: far more glow than bolt.
        bolt(0.14, 0.17, 1.7);
        break;
      case 'hemlockFlask': {
        // A round flask with a stopper, tumbling as it falls.
        const glass = new THREE.Mesh(fx.ballGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...palette.paintMid), toneMapped: false }));
        glass.scale.setScalar(0.16);
        const stopper = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.78, 0.68, 0.5), toneMapped: false }));
        stopper.scale.set(0.09, 0.09, 0.09);
        stopper.position.z = 0.19;
        spin = new THREE.Group();
        spin.add(glass, stopper);
        group.add(spin, fx.sprite(palette.mid, 0.7));
        break;
      }
      case 'longthorn':
        bolt(0.075, 0.62, 0.6);
        break;
      case 'tithe':
        bolt(0.12, 0.28, 0.9);
        break;
      case 'marrowLance':
        bolt(0.1, 0.5, 0.8);
        break;
      case 'thorn':
        bolt(0.07, 0.3, 0.4);
        break;
      case 'rebuke':
        bolt(0.17, 0.26, 1.1);
        break;
      case 'skyfork':
        // Only the bright head of it. The arc of lightning that runs back to the fork is drawn as it flies.
        group.add(fx.sprite(WHITE, 0.55), fx.sprite(palette.mid, 1.5));
        break;
      case 'cinderBolt':
        break;
    }
    return { group, spin };
  }

  private shotFired(ev: Extract<SimEvent, { type: 'fire' }>, sim: WorldView): void {
    const p = sim.projectiles.find((q) => q.id === ev.projectile);
    if (!p) return;
    const origin = tv(ev.origin);
    const muzzle = this.muzzle(sim, ev.unit, new THREE.Vector3());
    if (ev.ability === 'cinderBolt') {
      this.fx.boltFired(p, muzzle, origin);
      return;
    }
    const { group, spin } = this.buildShot(ev.ability);
    group.position.copy(muzzle);
    group.scale.setScalar(ev.unit === this.host.me().id ? 0.1 : 0.4);
    this.fx.scene.add(group);
    const shot: Shot = { group, spin, offset: muzzle.clone().sub(origin), age: 0, last: muzzle.clone(), kind: ev.ability, own: ev.unit === this.host.me().id };
    this.shots.set(p.id, shot);
    if (ev.ability === 'skyfork') {
      // The shaman's bolt is an arc of lightning that leaps from the fork and runs out to wherever its head has got to.
      shot.arc = this.arcBorn(STORM);
      shot.owner = ev.unit;
      this.fx.scene.add(shot.arc.group);
      this.flash(muzzle, STORM.hot, shot.own ? 0.35 : 0.9, 0.12);
    }
    const palette = BY_SHOT[ev.ability];
    const dir = tv(ev.dir);
    for (let i = 0; i < 4; i++) {
      this.fx.glow.spawn({ pos: muzzle, vel: this.fx.randomDir(this.v1, dir, 0.6).multiplyScalar(this.fx.rand(1, 4)), life: this.fx.rand(0.1, 0.2), size: [0.07, 0.01], color: palette.mid, colorEnd: palette.cool, drag: 4 });
    }
  }

  private dropShot(id: number): void {
    const shot = this.shots.get(id);
    if (!shot) return;
    this.fx.scene.remove(shot.group);
    shot.group.traverse((node) => {
      const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !mat.userData.shared) mat.dispose();
    });
    if (shot.arc) this.arcGone(shot.arc);
    this.shots.delete(id);
  }

  /**
   * A blade that has stopped in something stays there: point first for a knife, and for an axe one bit in, with
   * the haft hanging out and down toward whoever threw it. It is taken from the shots in flight.
   */
  private lodge(ev: Extract<SimEvent, { type: 'impact' }>, sim: WorldView): void {
    const how = LODGES[ev.kind];
    const shot = this.shots.get(ev.projectile);
    // Not in the player's own body: it would stand in front of their eyes.
    if (!how || !shot || ev.hitUnit === this.host.me().id) return;
    const { fx } = this;
    this.shots.delete(ev.projectile);
    const group = shot.group;
    // The way it was going, or straight into the surface if it had not yet moved.
    const way = new THREE.Vector3().copy(group.position).sub(shot.last);
    if (way.lengthSq() < 1e-6) way.set(-ev.normal.x, -ev.normal.y, -ev.normal.z);
    way.normalize();
    // Only the metal stays: its glow goes out.
    for (const child of [...group.children]) {
      if (!(child as THREE.Sprite).isSprite) continue;
      group.remove(child);
      const mat = (child as THREE.Sprite).material;
      if (!mat.userData.shared) mat.dispose();
    }
    group.scale.setScalar(1);
    // Where it bites: on a body, the skin under the point it struck (the rules say where the shot's own width first
    // touched, a hand's breadth out); elsewhere, where it struck.
    const unit = ev.hitUnit === null ? undefined : sim.unit(ev.hitUnit);
    const at = this.v2.set(ev.pos.x, ev.pos.y, ev.pos.z);
    const face = this.v3.set(ev.normal.x, ev.normal.y, ev.normal.z);
    if (unit) {
      const dx = at.x - unit.pos.x, dz = at.z - unit.pos.z, d = Math.hypot(dx, dz);
      if (d > 1e-3) {
        at.x = unit.pos.x + (dx / d) * unit.radius * 0.85;
        at.z = unit.pos.z + (dz / d) * unit.radius * 0.85;
        face.set(dx / d, 0, dz / d);
      }
    }
    if (face.lengthSq() < 1e-6) face.copy(way).negate();
    face.normalize();
    const spin = group.children[0];
    if (shot.spin && spin) {
      // An axe, two-bitted. One bit (its own +X) goes into the target and the other stands out. In a body or a wall
      // the haft (its own +Y, toward the head) hangs from the head and out, its end toward whoever threw it, leaning
      // a little to one side so it never hides edge-on behind the sights. In the ground one bit goes down and the
      // haft rises back toward the thrower.
      const edge = new THREE.Vector3(), haft = new THREE.Vector3();
      if (face.y > 0.6) {
        const ahead = new THREE.Vector3(way.x, 0, way.z);
        if (ahead.lengthSq() < 1e-6) ahead.set(1, 0, 0);
        ahead.normalize().applyAxisAngle(UP_AXIS, fx.rand(-0.35, 0.35));
        const raise = 0.65;
        haft.copy(ahead).multiplyScalar(Math.cos(raise)).addScaledVector(face, -Math.sin(raise));
        edge.copy(face).multiplyScalar(-Math.cos(raise)).addScaledVector(ahead, -Math.sin(raise));
      } else {
        const droop = 0.55;
        edge.copy(face).multiplyScalar(-Math.cos(droop)).addScaledVector(UP_AXIS, -Math.sin(droop));
        haft.copy(UP_AXIS).multiplyScalar(Math.cos(droop)).addScaledVector(face, -Math.sin(droop));
        const lean = fx.rand(0.25, 0.55) * (Math.random() < 0.5 ? -1 : 1);
        edge.applyAxisAngle(face, lean);
        haft.applyAxisAngle(face, lean);
      }
      group.quaternion.identity();
      spin.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(edge, haft, new THREE.Vector3().crossVectors(edge, haft)));
      // The edge of the bit meets the target: it is out along +X from the haft and a little up it from the middle.
      const size = spin.scale.x;
      const bit = new THREE.Vector3(0.18 * size, 0.155 * size, 0).applyQuaternion(spin.quaternion);
      group.position.copy(at).addScaledVector(edge, how.depth).sub(bit);
    } else {
      // A knife flies point first, centred on its middle: the point goes in, the rest stands out. In a body its
      // weight tips the handle down a little, and no two sit quite alike.
      const lie = new THREE.Vector3().copy(way);
      if (unit) lie.y += 0.3;
      lie.add(fx.randomDir(this.v1).multiplyScalar(0.2)).normalize();
      group.position.copy(at);
      group.lookAt(this.v1.copy(at).add(lie));
      const half = spin ? 0.17 * spin.scale.x : 0.15;
      group.position.addScaledVector(lie, how.depth - half);
    }
    const off = new THREE.Vector3().copy(group.position);
    if (unit) off.sub(this.v3.set(unit.pos.x, unit.pos.y, unit.pos.z));
    this.lodged.push({ group, unit: unit ? unit.id : null, off, yaw: unit ? unit.yaw : 0, turn: group.quaternion.clone(), life: unit ? how.body : how.ground });
    if (this.lodged.length > MOST_LODGED) this.dropLodged(0);
  }

  private dropLodged(i: number): void {
    const [gone] = this.lodged.splice(i, 1);
    if (!gone) return;
    this.fx.scene.remove(gone.group);
    gone.group.traverse((node) => {
      const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !mat.userData.shared) mat.dispose();
    });
  }

  /** Lodged blades ride along with the bodies they are in, and shrink away when their time is up. */
  private updateLodged(sim: WorldView, alpha: number, dt: number): void {
    for (let i = this.lodged.length - 1; i >= 0; i--) {
      const l = this.lodged[i]!;
      l.life -= dt;
      const unit = l.unit === null ? undefined : sim.unit(l.unit);
      if (l.life <= 0 || (l.unit !== null && (!unit || !unit.alive))) {
        this.dropLodged(i);
        continue;
      }
      if (unit) {
        // Hidden with a hidden foe, or it would give them away.
        l.group.visible = this.seen(sim, unit);
        const turn = l.yaw - unit.yaw;
        const yawQ = this.q1.setFromAxisAngle(UP_AXIS, -turn);
        l.group.position.copy(l.off).applyQuaternion(yawQ).add(this.v1.set(
          unit.prevPos.x + (unit.pos.x - unit.prevPos.x) * alpha,
          unit.prevPos.y + (unit.pos.y - unit.prevPos.y) * alpha,
          unit.prevPos.z + (unit.pos.z - unit.prevPos.z) * alpha,
        ));
        l.group.quaternion.copy(yawQ).multiply(l.turn);
      }
      l.group.scale.setScalar(Math.min(1, l.life / 0.15));
    }
  }

  /** Bodies the flame has left: smoke and a few embers rise off them, thinning as they cool. */
  private updateSmoulders(sim: WorldView, dt: number): void {
    const { fx } = this;
    const me = this.host.me();
    for (const [id, left] of this.smoulders) {
      const unit = sim.unit(id);
      const now = left - dt;
      if (!unit || !unit.alive || now <= 0) {
        this.smoulders.delete(id);
        continue;
      }
      this.smoulders.set(id, now);
      if (unit === me || !this.seen(sim, unit)) continue;
      const k = now / SMOULDER;
      const r = unit.radius * 0.6;
      // Dark smoke off the shoulders, and embers that cling a moment and lift away.
      if (Math.random() < dt * 20 * k) {
        this.fog({ pos: this.v2.set(unit.pos.x + fx.rand(-r, r), unit.pos.y + fx.rand(unit.height * 0.55, unit.height * 0.95), unit.pos.z + fx.rand(-r, r)), vel: this.v1.set(fx.rand(-0.2, 0.2), fx.rand(0.9, 1.7), fx.rand(-0.2, 0.2)), life: fx.rand(0.7, 1.1), size: [0.4, 1.3], color: SMOULDER_SMOKE, colorEnd: SMOKE_END, alpha: 0.55 * k, drag: 1 });
      }
      for (let i = 0; i < 2; i++) {
        if (Math.random() >= dt * 24 * k) continue;
        fx.glow.spawn({ pos: this.v2.set(unit.pos.x + fx.rand(-r, r), unit.pos.y + fx.rand(0.3, unit.height * 0.9), unit.pos.z + fx.rand(-r, r)), vel: this.v1.set(fx.rand(-0.3, 0.3), fx.rand(0.6, 2), fx.rand(-0.3, 0.3)), life: fx.rand(0.5, 0.9), size: [0.12, 0.02], color: [1.6, 0.8, 0.25], colorEnd: FIRE.cool, drag: 1.4 });
      }
    }
  }

  private shotHit(ev: Extract<SimEvent, { type: 'impact' }>, sim: WorldView): void {
    // A shot stopped by the shield the player holds up bursts an arm's length from their eye: it is drawn as fire or
    // sparks thrown off round the shield, with the blow that struck it, not as a burst that fills the view.
    const held = this.shieldStruck;
    if (ev.hitUnit === null && held.tick === sim.tick && Math.hypot(ev.pos.x - held.x, ev.pos.y - held.y, ev.pos.z - held.z) < 0.6) {
      this.dropShot(ev.projectile);
      return;
    }
    if (ev.kind === 'cinderBolt') {
      this.fx.boltImpact(ev.projectile, ev.pos, ev.normal, PYROMANCER.cinderBolt.burstRadius);
      return;
    }
    const { fx } = this;
    const p = tv(ev.pos), n = tv(ev.normal);
    if (ev.kind === 'skyfork') {
      // The arc lands: one last hard stroke from the fork, or from as far back as the arc reached, to where it struck.
      const shot = this.shots.get(ev.projectile);
      if (shot?.arc) this.lightning(this.arcTail(sim, shot, p, new THREE.Vector3()), p.clone(), STORM, shot.own ? 0.05 : 0.065, 0.32, shot.own);
    }
    // A shot that passes through its target flies on. A blade that stops bites in and stays a moment.
    if (!sim.projectiles.some((q) => q.id === ev.projectile)) {
      this.lodge(ev, sim);
      this.dropShot(ev.projectile);
    }
    const palette = BY_SHOT[ev.kind];
    const solid = ev.hitUnit === null;
    switch (ev.kind) {
      case 'sparkFan':
        this.flash(p, palette.hot, 0.8, 0.14);
        this.ring(p, n, PYROMANCER.sparkFan.burstRadius * 0.7, palette.paintMid, 0.22);
        this.sparks(p, n, palette, 7, 7, 0.13, 6);
        break;
      case 'thrownRing':
        // The ring it bursts into is drawn when it goes off.
        break;
      case 'lingeringCinder':
        // A splash of fire. The burning ground it leaves is drawn as the patch begins.
        this.flash(p, palette.hot, 1.1, 0.18);
        this.ring(p, n, 1.1, palette.paintMid, 0.25);
        this.sparks(p, n, palette, 12, 6, 0.15, 9);
        fx.flashLight(p, palette.light, 18, 0.2);
        break;
      case 'hatchet':
        this.flash(p, palette.hot, 0.6, 0.13);
        this.ring(p, n, 0.55, palette.paintHot, 0.22);
        this.sparks(p, n, palette, 7, 8, 0.13);
        if (solid) this.scraps(p, n, [0.5, 0.45, 0.4], 3, 4, 0.1);
        break;
      case 'returningAxe':
      case 'hurledAxe':
        this.flash(p, palette.hot, 0.9, 0.16);
        this.ring(p, n, 0.9, palette.paintHot, 0.28);
        this.sparks(p, n, palette, 12, 9, 0.16);
        if (solid) {
          this.scraps(p, n, [0.5, 0.45, 0.4], 6, 5, 0.12);
          this.puff(p, DUST, DUST_END, 3, [0.3, 0.9], 0.4, 1);
        }
        fx.flashLight(p, palette.light, 16, 0.18);
        break;
      case 'marrowLance':
        this.flash(p, palette.hot, 0.7, 0.16);
        this.scraps(p, n, BONE, solid ? 7 : 3, 5, 0.1);
        this.sparks(p, n, palette, 6, 5, 0.13, 3);
        this.puff(p, [0.3, 0.6, 0.35], [0.5, 0.7, 0.5], 2, [0.25, 0.8], 0.35, 0.8);
        if (!solid) this.runThrough(ev, sim, p, n);
        break;
      case 'knife':
        this.flash(p, palette.hot, 0.45, 0.12);
        this.sparks(p, n, palette, 5, 6, 0.1);
        break;
      case 'barbedKnife':
        // It goes in and stays in: what flies from a body is blood.
        this.flash(p, palette.hot, 0.5, 0.12);
        this.sparks(p, n, palette, 5, 6, 0.1);
        if (!solid) this.scraps(p, n, BLOOD.paintMid, 6, 3.5, 0.08);
        break;
      case 'noonstar':
        // It bursts as a Cinder Bolt does, in gold, out to as far as it burns.
        fx.burst(p, n, TEMPLAR.noonstar.burstRadius, palette, 1.4);
        break;
      case 'knucklebone':
        this.scraps(p, n, BONE, solid ? 3 : 2, 4, 0.08);
        this.sparks(p, n, palette, 2, 4, 0.1, 3);
        break;
      case 'corpseCandle':
        // It gutters out: sparks that climb, and a breath of pale smoke.
        this.flash(p, palette.hot, 1, 0.2);
        this.sparks(p, n, palette, 10, 4, 0.14, -3);
        this.puff(p, [0.6, 0.8, 0.62], [0.8, 0.9, 0.8], 3, [0.3, 1], 0.35, 0.8);
        break;
      case 'hemlockFlask':
        // Glass, and the first breath of the cloud. The cloud itself is drawn as it begins.
        this.flash(p, palette.hot, 0.9, 0.16);
        this.scraps(p, n, [0.75, 0.9, 0.7], 9, 5, 0.09);
        this.puff(p, [0.4, 0.7, 0.2], [0.6, 0.8, 0.4], 5, [0.5, 1.6], 0.45, 1.2);
        break;
      case 'longthorn':
        this.flash(p, palette.hot, 0.6, 0.13);
        this.scraps(p, n, [0.6, 0.42, 0.2], 6, 5, 0.1);
        this.sparks(p, n, palette, 7, 6, 0.12, 6);
        break;
      case 'tithe':
        this.flash(p, palette.hot, 0.8, 0.18);
        this.ring(p, n, 0.6, palette.paintMid, 0.26);
        this.sparks(p, n, palette, 6, 5, 0.13, 2);
        break;
      case 'giftBlade':
      case 'venomBlade':
        this.flash(p, palette.hot, 0.55, 0.14);
        this.scraps(p, n, palette.paintMid, 7, 4, 0.09);
        this.puff(p, [0.3, 0.6, 0.12], [0.5, 0.75, 0.3], 2, [0.25, 0.9], 0.4, 0.7);
        break;
      case 'thorn':
        this.scraps(p, n, [0.6, 0.42, 0.2], 3, 4, 0.08);
        this.sparks(p, n, palette, 4, 4, 0.1, 6);
        break;
      case 'rebuke':
        this.flash(p, palette.hot, 1, 0.2);
        this.ring(p, n, 0.8, palette.paintMid, 0.3);
        this.sparks(p, n, palette, 8, 6, 0.14, 2);
        fx.flashLight(p, palette.light, 16, 0.2);
        break;
      case 'skyfork':
        if (ev.hitUnit !== null) this.shocked(sim, ev.pos);
        // Where the arc earths itself: a small flash, a ring, and small forks crawling off over whatever it struck.
        // The flash is kept small and short, or its glare hides the arcs that leap on from here.
        this.flash(p, palette.hot, 0.8, 0.1);
        this.ring(p, n, 0.5, palette.paintMid, 0.22);
        for (let i = 0; i < 4; i++) {
          this.lightning(p, this.v2.copy(p).add(fx.randomDir(this.v1, n, 1).multiplyScalar(fx.rand(0.8, 1.7))).clone(), palette, 0.03, 0.2);
        }
        this.sparks(p, n, palette, 12, 10, 0.13, 6);
        fx.flashLight(p, palette.light, 14, 0.14);
        break;
    }
  }

  // ------------------------------------------------------- the big switch

  /** Draws one thing that happened in the rules. */
  handle(ev: SimEvent, sim: WorldView): void {
    const { fx } = this;
    switch (ev.type) {
      case 'fire':
        this.shotFired(ev, sim);
        break;
      case 'impact':
        this.shotHit(ev, sim);
        break;
      case 'damage': {
        const palette = BY_ABILITY[ev.ability] ?? FIRE;
        const p = tv(ev.pos);
        this.sparks(p, null, palette, ev.amount >= 400 ? 9 : 5, 5, 0.15, 4);
        if (ev.ability === 'kilnbreath') {
          const unit = sim.unit(ev.target);
          if (unit && this.seen(sim, unit)) this.licks(unit);
          // It smoulders a moment after the flame leaves it.
          this.smoulders.set(ev.target, SMOULDER);
        }
        if (ev.ability === 'witheringGrasp') this.gulp(sim, ev.source, ev.target, ev.killed);
        if (RAMS.has(ev.ability)) this.rammed(sim, ev);
        if (ev.ability === 'killingMark') {
          this.flash(p, DUSK.hot, 1.6, 0.25);
          this.sparks(p, null, DUSK, 14, 9, 0.18, 2);
        }
        if (ev.ability === 'dirgeOfDusk') this.duskFalls(sim, ev.target);
        else if (ev.ability === 'hundredKnives') this.knivesStrike(sim, ev);
        else if (ev.ability === 'riftcleave') this.riftCaught(sim, ev.target);
        else if (ev.ability === 'paleAcre') this.draught(sim, ev.source, ev.target);
        break;
      }
      case 'heal': {
        const unit = sim.unit(ev.target);
        const palette = BY_ABILITY[ev.ability] ?? DAWN;
        if (unit && this.seen(sim, unit)) this.motes(unit, palette.hot, palette.mid, ev.amount >= 300 ? 6 : 3);
        break;
      }
      case 'shield': {
        const unit = sim.unit(ev.target);
        if (!unit || !this.seen(sim, unit)) break;
        // The cleric's shield of holy light is worn for as long as it lasts. Every other shield is a shell that flares and is gone.
        if (ev.ability === 'shieldingVow') this.holyShield(unit, ev.duration);
        else this.shell(unit, (BY_ABILITY[ev.ability] ?? SUN).paintMid, 0.7);
        break;
      }
      case 'immune': {
        const p = tv(ev.pos);
        this.flash(p, WHITE, 0.5, 0.14);
        this.sparks(p, null, SUN, 4, 4, 0.1, 2);
        this.domeRipple(sim, ev);
        break;
      }
      case 'death': {
        const unit = sim.unit(ev.unit);
        // A rogue who falls in her shroud does not come out of it in a burst when she rises again.
        this.veiled.delete(ev.unit);
        this.marks.get(ev.unit)?.removeFromParent();
        this.marks.delete(ev.unit);
        this.endChannel(ev.unit);
        this.endSweep(ev.unit);
        this.endFlame(ev.unit);
        this.riders.delete(ev.unit);
        this.anchored.delete(ev.unit);
        if (unit?.hero) {
          const tint: RGB = this.friendly(unit.team) ? [0.5, 1.0, 1.6] : [FOE_GLOW[0], FOE_GLOW[1], FOE_GLOW[2]];
          this.motes(unit, tint, [1.2, 1.2, 1.2], 16, 0.18);
          this.flash(this.v3.set(ev.pos.x, ev.pos.y + 1, ev.pos.z), tint, 1.8, 0.3);
        }
        break;
      }
      case 'respawn': {
        const unit = sim.unit(ev.unit);
        if (!unit?.hero) break;
        const at = tv(unit.pos);
        this.pillar(at, 0.7, 4.5, [1.0, 0.92, 0.7], 0.7);
        this.wave(at, 2, [1.0, 0.92, 0.7], 0.5, 0.8, true);
        this.motes(unit, [1.5, 1.3, 0.8], [1.0, 0.7, 0.3], 10);
        break;
      }
      case 'frozen': {
        const unit = sim.unit(ev.unit);
        // A frozen dummy grows its own ice. Anything else that holds one is drawn here, as on a hero.
        if (unit && (!unit.dummy || ev.ability !== 'frostRing')) this.hold(unit, ev.duration, ev.ability);
        break;
      }
      case 'stun': {
        const unit = sim.unit(ev.unit);
        if (unit) this.stars(unit, ev.duration);
        break;
      }
      case 'cleanse': {
        const unit = sim.unit(ev.unit);
        if (this.cleansed.length >= 16) this.cleansed.shift();
        this.cleansed.push({ unit: ev.unit, tick: sim.tick });
        if (unit) {
          this.shell(unit, [1.2, 1.2, 1.0], 0.5, 0.3);
          this.motes(unit, WHITE, DAWN.mid, 8);
        }
        break;
      }
      case 'cast':
        this.cast(ev, sim);
        break;
      case 'jump': {
        // A second jump is kicked off the air itself: a puff where the feet were.
        const unit = ev.air ? sim.unit(ev.unit) : undefined;
        if (unit && this.seen(sim, unit)) this.puff(tv(unit.pos), [0.86, 0.9, 0.78], [0.96, 0.97, 0.92], 5, [0.35, 1.0], 0.4, 1.2);
        break;
      }
      case 'burst':
        this.burst(ev, sim);
        break;
      case 'melee': {
        const unit = sim.unit(ev.unit);
        if (!unit || !this.seen(sim, unit)) break;
        // Their own beast's blows the player sees from behind its head: claw marks torn across what they struck at.
        const mine = unit === this.host.me();
        switch (ev.ability) {
          case 'elderbear':
          case 'denkeeper':
            if (mine) this.rake(sim, unit, LEAF, 4, 1.5, 2.1);
            else this.slash(unit, 3.2, LEAF, 1, 1.5);
            break;
          case 'redmaw':
            if (mine) this.rake(sim, unit, BLOOD, 4, 1.5, 2.1);
            else this.slash(unit, 3.2, BLOOD, 1, 1.5);
            break;
          case 'direCat':
          case 'stalkingCat':
          case 'boundingCat':
            if (mine) this.rake(sim, unit, LEAF, 3, 1, 1.6);
            else this.slash(unit, 2.2, LEAF, 3, 1);
            break;
          case 'tollingMace':
            // The whole arc of the mace, in gold.
            this.slash(unit, TEMPLAR.tollingMace.reach, { ...SUN, paintHot: SUN.paintMid }, 1, 1.25, true);
            break;
          case 'knifework':
            // Short and quick: two thin cuts.
            this.slash(unit, ROGUE.knifework.reach, DUSK, 2, 0.75, true);
            break;
          case 'whipvine':
            this.lash(sim, unit, DRUID.whipvine.reach, DRUID.whipvine.arcDegrees);
            break;
          default:
            this.slash(unit, 1.6, GRAVE, 1, 0.8);
            break;
        }
        break;
      }
      case 'arc':
        if (ev.ability === 'passingGrace') {
          // Light handed on from one friend to the next. There is nothing of the storm in it.
          const to = tv(ev.to);
          this.link(tv(ev.from), to.clone(), DAWN, 0.06, 0.4);
          this.flash(to, DAWN.hot, 0.9, 0.3);
        } else if (ev.ability === 'stormleash') {
          // Each bite of the leash, from the fork that holds it.
          this.lightning(this.muzzle(sim, ev.unit, new THREE.Vector3()), this.lowered(tv(ev.to)), STORM, 0.03, 0.14);
        } else if (ev.ability === 'thunderhead') {
          this.lightning(this.crown(sim, ev.unit, ev.from), tv(ev.to), STORM, 0.07);
        } else if (ev.ability === 'walkingStorm') {
          // From under his own storm, a bolt that starts a hand's width over the eye is a white wall. It starts higher, and thinner.
          const mine = ev.unit === this.host.me().id;
          const from = tv(ev.from);
          if (mine) from.y += 2.4;
          this.lightning(from, tv(ev.to), STORM, mine ? 0.03 : 0.06);
          // And it crawls over whoever it strikes, so that a strike reads on the foe and not only in the sky. Without the
          // glow round them: it strikes so often that they would stand wrapped in it the whole time.
          this.shocked(sim, ev.to, false);
        } else if (ev.ability === 'skyfork') {
          // The chain: the arc leaps on from whoever it struck to the next, thick and bright, and earths there too.
          const from = tv(ev.from), to = tv(ev.to);
          // Thin and crooked, so that it reads as lightning and not as a beam, and it stays a moment after the flash.
          this.lightning(from, to, STORM, 0.036, 0.38, false, 2);
          this.lightning(from.clone(), to.clone(), STORM, 0.016, 0.28, false, 2.4);
          this.ring(to, UP, 0.45, STORM.paintMid, 0.22);
          this.shocked(sim, ev.to);
        } else {
          this.lightning(tv(ev.from), tv(ev.to), STORM, 0.045);
        }
        break;
      case 'channelStart':
        if (ev.ability === 'kilnbreath') this.startFlame(ev.unit);
        else if (ev.ability === 'reproach') this.startSweep(ev.unit, DAWN, CLERIC.reproach.range, CLERIC.reproach.beamRadius * 0.6, true);
        else if (ev.ability === 'rootfast') this.anchor(sim, ev.unit);
        else {
          this.startChannel(ev.unit, ev.target, ev.ability === 'stormleash' ? STORM : GRAVE, ev.ability === 'stormleash');
          if (ev.ability === 'witheringGrasp') this.graspTaken(sim, ev.target);
        }
        break;
      case 'channelEnd':
        this.endChannel(ev.unit);
        this.endSweep(ev.unit);
        if (ev.ability === 'kilnbreath' && this.flames.has(ev.unit) && (sim.unit(ev.unit)?.hero?.cooldown?.alt ?? 0) > 0) this.sputter(sim, ev.unit);
        this.endFlame(ev.unit);
        if (this.anchored.delete(ev.unit)) {
          // The roots let go.
          const unit = sim.unit(ev.unit);
          if (unit) this.scraps(this.v3.set(unit.pos.x, unit.pos.y + 0.3, unit.pos.z), UP, [0.36, 0.27, 0.17], 8, 4, 0.12);
        }
        break;
      case 'ray':
        if (ev.ability === 'kilnbreath') {
          // The flame lights whatever it pours over, steadily: a flash for each pulse made the paving flicker.
          // Where it ends is drawn with the flame itself.
          const lit = this.v3.set((ev.from.x + ev.to.x) / 2, (ev.from.y + ev.to.y) / 2, (ev.from.z + ev.to.z) / 2);
          fx.glowLight(ev.unit + 1, lit, FIRE.light, ev.unit === this.host.me().id ? 6.5 : 10.5, PYROMANCER.kilnbreath.interval);
          break;
        }
        // Where the held beam ends, it spits.
        this.sparks(tv(ev.to), null, BY_ABILITY[ev.ability] ?? FIRE, ev.hits > 0 ? 6 : 3, 5, 0.13, 5);
        break;
      case 'catch': {
        const hand = this.muzzle(sim, ev.unit, new THREE.Vector3());
        this.flash(hand, STEEL.hot, 0.6, 0.12);
        this.sparks(hand, null, STEEL, 4, 3, 0.1, 4);
        break;
      }
      case 'stance': {
        const unit = sim.unit(ev.unit);
        if (unit?.hero?.heroId === 'rogue') {
          if (ev.stance === 'veiled') this.veiled.add(ev.unit);
          else if (this.veiled.delete(ev.unit) && unit.alive) this.unveiled(unit);
        }
        if (unit?.hero?.heroId === 'druid') {
          // Leaves fly as the druid changes shape, either way.
          const at = this.v3.set(unit.pos.x, unit.pos.y + 0.9, unit.pos.z);
          // Seen from inside, a leaf a hand's width from the eye is a green disc across half the view.
          if (unit !== this.host.me()) this.scraps(at, null, LEAF.paintMid, 16, 5, 0.13);
          this.puff(at, [0.4, 0.55, 0.25], [0.6, 0.7, 0.4], 5, [0.5, 1.6], 0.4, 1.4);
          this.flash(at, LEAF.hot, 1.8, 0.25);
          if (ev.stance) this.shapeTaken(unit, ev.stance === 'bear');
        }
        break;
      }
      case 'teleport': {
        const unit = sim.unit(ev.unit);
        // A pyromancer coming down on a Starfall Ride arrives with her meteor, which is show enough.
        if (this.riders.delete(ev.unit)) break;
        const back = this.ways.step(ev.unit, ev.from, ev.to);
        if (unit?.hero?.heroId === 'pyromancer') fx.blink(ev.from, ev.to);
        else if (unit?.hero?.heroId === 'rogue') this.duskstep(unit, ev.from, ev.to, back);
        else this.step(ev.from, ev.to, DUSK);
        break;
      }
      case 'beam':
        {
          const from = this.muzzle(sim, ev.unit, new THREE.Vector3());
          if (ev.bounce) {
            // Two legs, with a splash of fire on the wall where it turned.
            const turn = tv(ev.bounce);
            fx.beam(from, this.cut(from, turn.clone()), ev.charge);
            fx.beam(turn.clone(), this.cut(turn, tv(ev.to)), ev.charge);
            this.flash(turn, FIRE.hot, 1.4 + ev.charge, 0.22);
            this.sparks(turn, null, FIRE, 14, 8, 0.15, 6);
          } else {
            fx.beam(from, this.cut(from, tv(ev.to)), ev.charge);
          }
        }
        break;
      case 'frostRing':
        fx.frostRing(ev.pos, ev.radius);
        break;
      case 'meteorCall':
        fx.meteorCalled(ev.strike, ev.pos, ev.radius, ev.delay);
        break;
      case 'meteorImpact':
        fx.meteorLanded(ev.strike, ev.pos, ev.radius);
        break;
      case 'strikeCall': {
        const team = sim.unit(ev.unit)?.team ?? -1;
        if (ev.kind === 'snaringRoots') this.rootsComing(tv(ev.pos), ev.yaw, ev.length, ev.radius, ev.delay);
        else if (ev.kind === 'riftcleave') this.riftComing(tv(ev.pos), ev.yaw, ev.length, ev.radius, ev.delay, team);
        else if (ev.kind === 'scorchedExit') this.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, null);
        else if (ev.kind === 'ember') this.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, this.ember());
        else if (ev.kind === 'arrestingLight') this.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, null, DAWN);
        else if (ev.kind === 'boltFromTheBlue') this.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, null, STORM);
        else if (ev.kind === 'sunhammer') this.hammerCalled(ev, sim);
        else if (ev.kind === 'starfallRide') {
          // She goes up as a column of fire, and the meteor that carries her is already on its way down.
          const rider = sim.unit(ev.unit);
          const mine = ev.unit === this.host.me().id;
          if (rider && !mine) {
            const feet = tv(rider.pos);
            this.pillar(feet, 0.8, 16, FIRE.paintHot, 0.7);
            this.wave(feet, 2.2, FIRE.paintHot, 0.4, 0.8, true);
            this.sparks(this.v3.set(feet.x, feet.y + 1, feet.z), UP, FIRE, 22, 12, 0.18, -4);
            fx.flashLight(this.v3, FIRE.light, 40, 0.35);
          } else if (rider) {
            // Her own going-up is seen from inside it: only the ring she leaves on the ground.
            this.wave(tv(rider.pos), 2.2, FIRE.paintHot, 0.4, 0.8, true);
          }
          // She is the meteor: it goes up from where she stood and comes down where she chose.
          const from = rider ? { x: rider.pos.x, y: rider.pos.y + rider.height * 0.5, z: rider.pos.z } : ev.pos;
          fx.meteorCalled(ev.strike, ev.pos, ev.radius, ev.delay, { from, unseen: mine });
          this.riders.add(ev.unit);
        }
        break;
      }
      case 'strikeLand':
        if (ev.kind === 'snaringRoots') this.roots(tv(ev.pos), ev.yaw, ev.length, ev.radius);
        else if (ev.kind === 'riftcleave') this.rift(tv(ev.pos), ev.yaw, ev.length, ev.radius);
        else if (ev.kind === 'scorchedExit' || ev.kind === 'ember') this.fireLanded(ev.strike, tv(ev.pos), ev.radius, ev.kind === 'ember');
        else if (ev.kind === 'starfallRide') fx.meteorLanded(ev.strike, ev.pos, ev.radius);
        else if (ev.kind === 'arrestingLight') this.lightLanded(ev.strike, tv(ev.pos), ev.radius);
        else if (ev.kind === 'boltFromTheBlue') this.boltLanded(ev.strike, tv(ev.pos), ev.radius);
        else if (ev.kind === 'sunhammer') this.hammerLanded(ev, sim);
        break;
      case 'zone':
        this.zoneBegan(ev);
        if (ev.kind === 'aegis') {
          // Everyone the dome keeps is lit as it comes down over them.
          for (const unit of sim.units) {
            if (unit.alive && !unit.removed && unit.hero && unit.team === ev.team && Math.hypot(unit.pos.x - ev.pos.x, unit.pos.z - ev.pos.z) < ev.radius) this.shell(unit, SUN.paintMid, 0.7, 0.5);
          }
        }
        break;
      case 'zoneEnd': {
        const zone = this.zones.get(ev.zone);
        if (zone && zone.ending < 0) {
          zone.ending = 0;
          if (zone.dome) this.domeLifts(zone);
        }
        break;
      }
      case 'barrier':
        this.barrierBegan(ev);
        break;
      case 'barrierHit': {
        if (ev.barrier === this.myShield) {
          this.shieldStruck = { tick: sim.tick, x: ev.pos.x, y: ev.pos.y, z: ev.pos.z };
          this.ownShieldStruck(ev);
          break;
        }
        const view = this.barriers.get(ev.barrier);
        const p = tv(ev.pos);
        if (view && SHIELDS.has(view.kind)) {
          // A warrior's shield rings like iron, a heavy blow wider; what is thrown off it is sparks and splinters.
          view.struck = 1;
          const normal = this.v3.set(Math.sin(view.mesh.rotation.y), 0, Math.cos(view.mesh.rotation.y));
          const weight = Math.min(1, ev.amount / 450);
          this.ring(p, normal, 0.5 + 1 * weight, view.color, 0.26);
          this.flash(p, [1.4, 1.25, 1.0], 0.5 + 0.7 * weight, 0.12);
          this.sparks(p, null, STEEL, 5 + Math.round(9 * weight), 7, 0.12, 9);
          if (weight > 0.5) this.scraps(p, null, SPLINTER, 3, 4, 0.08);
        } else if (view) {
          view.struck = 1;
          const normal = this.v3.set(Math.sin(view.mesh.rotation.y), 0, Math.cos(view.mesh.rotation.y));
          if (view.light) {
            // A wall of light shows the weight of every blow: a ring of light runs out over it from where it landed,
            // wider from a heavy one, which throws more light.
            const weight = Math.min(1, ev.amount / 450);
            const mesh = view.mesh;
            const along = (p.x - mesh.position.x) * Math.cos(mesh.rotation.y) - (p.z - mesh.position.z) * Math.sin(mesh.rotation.y);
            view.light.struck(along + view.halfWidth, p.y - (mesh.position.y - mesh.scale.y), weight);
            this.ring(p, normal, 0.3 + 0.4 * weight, [1.5, 1.4, 1.1], 0.16);
            this.sparks(p, null, { ...STEEL, hot: view.color, cool: view.color }, 4 + Math.round(8 * weight), 5, 0.12, 3);
            this.flash(p, view.color, 0.6 + 0.8 * weight, 0.14);
          } else {
            this.sparks(p, null, { ...STEEL, hot: view.color, cool: view.color }, 6, 5, 0.12, 3);
            this.ring(p, normal, 0.7, view.color, 0.25);
          }
        }
        break;
      }
      case 'barrierEnd': {
        if (ev.barrier === this.myShield) {
          // Broken, it was drawn with the blow that broke it.
          this.myShield = 0;
          break;
        }
        const view = this.barriers.get(ev.barrier);
        if (!view || view.ending >= 0) break;
        if (ev.reason === 'broken' && WALLS.has(view.kind)) {
          this.wallShattered(view);
          this.dropBarrier(ev.barrier);
        } else if (ev.reason === 'broken' && SHIELDS.has(view.kind)) {
          this.shieldShattered(view.mesh.position, view.mesh.rotation.y, view.halfWidth, view.halfHeight, view.color);
          this.dropBarrier(ev.barrier);
        } else if (ev.reason === 'broken') {
          // It bursts into pieces of light.
          const mesh = view.mesh;
          const across = this.v3.set(Math.cos(mesh.rotation.y), 0, -Math.sin(mesh.rotation.y));
          for (let i = 0; i < 26; i++) {
            const at = this.v2.copy(mesh.position).addScaledVector(across, fx.rand(-1, 1) * view.halfWidth).setY(mesh.position.y + fx.rand(-1, 1) * view.halfHeight);
            fx.glow.spawn({ pos: at, vel: fx.randomDir(this.v1).multiplyScalar(fx.rand(1, 5)), life: fx.rand(0.3, 0.7), size: [fx.rand(0.12, 0.26), 0.02], color: view.color, colorEnd: view.color, gravity: 6, drag: 1.5 });
          }
          this.flash(mesh.position, view.color, 2.6, 0.3);
          this.dropBarrier(ev.barrier);
        } else {
          view.ending = 0;
        }
        break;
      }
      case 'summon':
        this.summoned(ev);
        if (ev.kind === 'thunderheadTotem') this.stormCalled(tv(ev.pos), ev.team);
        break;
      case 'land':
        if (this.gales.delete(ev.unit) && ev.speed > 5) this.galeLanded(sim, ev.unit);
        break;
      case 'summonEnd': {
        const view = this.summons.get(ev.unit);
        if (!view || view.ending >= 0) break;
        view.ending = 0;
        const at = this.v3.copy(view.pos).setY(view.pos.y + 0.8);
        if (BONES.has(view.kind)) {
          const big = view.kind === 'ossuaryGiant';
          this.scraps(at, null, BONE, big ? 22 : 9, big ? 7 : 4, big ? 0.22 : 0.12);
          this.puff(at, [0.5, 0.55, 0.45], [0.7, 0.72, 0.62], big ? 8 : 3, big ? [1, 3] : [0.4, 1.3], 0.4, 1.2);
        } else {
          const palette = BY_TOTEM[view.kind]?.palette ?? STORM;
          this.puff(at, DUST, DUST_END, 4, [0.4, 1.3], 0.4, 1);
          this.sparks(at, UP, palette, 10, 5, 0.14, 4);
        }
        break;
      }
      case 'effect': {
        if (ev.kind === 'guard' && ev.ability === 'rallyingRoar') {
          // Steeled by a roar: iron light closes over each friend it reached for a moment.
          const unit = sim.unit(ev.unit);
          if (unit && unit.hero && this.seen(sim, unit)) this.shell(unit, STEEL.paintMid, 0.5, 0.26);
          break;
        }
        if (ev.kind !== 'mark') break;
        const unit = sim.unit(ev.unit);
        if (!unit || this.marks.has(ev.unit)) break;
        const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: markMap(), color: new THREE.Color(...DUSK.paintHot), transparent: true, depthWrite: false, toneMapped: false }));
        mark.scale.setScalar(0.62);
        mark.renderOrder = 30;
        fx.scene.add(mark);
        this.marks.set(ev.unit, mark);
        this.flash(this.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z), DUSK.hot, 1.4, 0.3);
        break;
      }
      case 'effectEnd': {
        if (ev.kind !== 'mark') break;
        const mark = this.marks.get(ev.unit);
        if (mark) {
          mark.removeFromParent();
          mark.material.dispose();
          this.marks.delete(ev.unit);
        }
        break;
      }
      default:
        break;
    }
  }

  /** False for an enemy who is hidden: nothing may give away where they are. */
  private seen(sim: WorldView, unit: Unit): boolean {
    return !(sim.isStealthed(unit) && sim.isEnemy(this.host.me(), unit));
  }

  /** The top of a totem, where its lightning leaves it. */
  private crown(sim: WorldView, unitId: number, fallback: V3): THREE.Vector3 {
    const unit = sim.unit(unitId);
    return unit ? new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height, unit.pos.z) : tv(fallback);
  }

  // ----------------------------------------------------------- abilities

  private cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView): void {
    const { fx } = this;
    const unit = sim.unit(ev.unit);
    if (!unit) return;
    const feet = tv(unit.pos);
    const chest = new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
    switch (ev.ability) {
      case 'bullRush':
      case 'breakthrough':
        this.puff(feet, DUST, DUST_END, 6, [0.5, 1.6], 0.5, 1.6);
        this.wave(feet, 1.8, EARTH.paintHot, 0.35, 0.7);
        break;
      case 'riftcleave':
        // The swing itself. The line it opens is drawn as a strike on its way.
        this.puff(feet, DUST, DUST_END, 6, [0.5, 1.6], 0.5, 1.6);
        this.flash(chest, EARTH.hot, 1.6, 0.2);
        break;
      case 'plantedShield': {
        // Driven into the ground: dust at its foot.
        const foot = tv(ev.pos);
        foot.y -= WARRIOR.plantedShield.halfHeight;
        this.puff(foot, DUST, DUST_END, 6, [0.4, 1.3], 0.5, 1.4);
        this.wave(foot, 1.8, EARTH.paintHot, 0.35, 0.7);
        this.scraps(foot, UP, [0.42, 0.36, 0.3], 8, 5, 0.12);
        break;
      }
      case 'vaultingRush':
        // He leaves the ground hard.
        this.puff(feet, DUST, DUST_END, 8, [0.5, 1.8], 0.5, 1.8);
        this.wave(feet, 2, EARTH.paintHot, 0.35, 0.7);
        this.scraps(feet, UP, [0.42, 0.36, 0.3], 6, 5, 0.12);
        break;
      case 'ironhide':
        // Iron closes over him: a hard grey flash and a ring of filings.
        this.shell(unit, [0.78, 0.82, 0.9], 0.5, 0.45);
        this.flash(chest, [1.1, 1.15, 1.3], 1.7, 0.18);
        this.sparks(chest, null, STEEL, 12, 5, 0.13, 3);
        this.wave(feet, 1.6, [0.7, 0.74, 0.82], 0.3, 0.7);
        break;
      case 'unbroken':
        // The shout itself is drawn as it goes off. Here, the light that climbs from where he stands.
        this.pillar(feet, 1, 9, SUN.paintHot, 0.8);
        this.flash(chest, SUN.hot, 2.6, 0.3);
        break;
      case 'rimewall': {
        // Cold runs out along the ground where the wall comes up. The ice itself is drawn with the wall.
        const foot = tv(ev.pos);
        foot.y -= PYROMANCER.rimewall.halfHeight;
        this.wave(foot, PYROMANCER.rimewall.halfWidth, FROST.paintHot, 0.4, 0.8, true);
        this.sparks(foot, UP, FROST, 16, 6, 0.14, 4);
        for (let i = 0; i < 8; i++) {
          this.fog({ pos: this.v2.set(foot.x + fx.rand(-2, 2), foot.y + 0.3, foot.z + fx.rand(-2, 2)), vel: this.v1.set(fx.rand(-0.6, 0.6), fx.rand(0.5, 1.4), fx.rand(-0.6, 0.6)), life: fx.rand(0.7, 1.1), size: [0.5, 1.5], color: [0.8, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.3, drag: 1.5 });
        }
        fx.flashLight(this.v3.set(foot.x, foot.y + 1, foot.z), FROST.light, 40, 0.3);
        break;
      }
      case 'avalanche': {
        // A circle shows where the warrior will come down.
        const at = tv(ev.pos);
        const sheet = new GroundSheet(fx.drawnMat(sigilMap(), this.rim(STEEL, unit.team), 0.85));
        sheet.drape(at, 6.5, this.level, 0.08);
        fx.scene.add(sheet.mesh);
        this.dropLanding(ev.unit);
        this.landings.set(ev.unit, sheet);
        this.puff(feet, DUST, DUST_END, 8, [0.6, 2], 0.5, 2);
        this.wave(feet, 2.4, EARTH.paintHot, 0.4, 0.8);
        break;
      }
      case 'radiantRebuff':
        this.rebuff(ev, unit, feet, chest);
        break;
      case 'mendingLight': {
        // On herself there is no beam to throw: the light rises round her where she stands.
        if (ev.target === ev.unit) {
          this.motes(unit, DAWN.hot, DAWN.mid, 10, 0.16);
          break;
        }
        const from = this.muzzle(sim, ev.unit, new THREE.Vector3());
        const to = tv(ev.pos);
        this.link(from, to, DAWN, 0.07, 0.4);
        this.flash(to, DAWN.hot, 1.1, 0.3);
        break;
      }
      case 'wingedVow':
        this.flash(chest, DAWN.hot, 2, 0.3);
        this.scraps(chest, null, [1.0, 0.98, 0.9], 10, 4, 0.14);
        break;
      case 'direCat':
      case 'elderbear':
        // The change of shape is drawn when the stance changes.
        break;
      case 'brambleHide':
        this.scraps(chest, null, [0.42, 0.3, 0.16], 12, 4, 0.14);
        this.scraps(chest, null, LEAF.paintMid, 8, 4, 0.12);
        break;
      case 'raiseThralls':
        this.flash(chest, GRAVE.hot, 1.4, 0.3);
        break;
      case 'gravewalk':
        this.puff(chest, [0.4, 0.55, 0.45], [0.65, 0.75, 0.68], 10, [0.6, 1.8], 0.5, 1.5);
        this.flash(chest, GRAVE.hot, 1.6, 0.3);
        break;
      case 'nightshroud':
        this.puff(chest, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 12, [0.6, 1.9], 0.6, 1.4);
        this.sparks(chest, null, DUSK, 8, 3, 0.12, -1);
        break;
      case 'killingMark': {
        const from = this.muzzle(sim, ev.unit, new THREE.Vector3());
        if (this.seen(sim, unit)) this.link(from, tv(ev.pos), DUSK, 0.03, 0.25);
        break;
      }
      case 'wellspringTotem':
      case 'graniteTotem':
      case 'thunderhead':
        // The totem's arrival is drawn when it is summoned.
        break;
      case 'galeleap':
        this.gales.set(ev.unit, 0);
        this.wave(feet, 3, STORM.paintHot, 0.45, 0.8, true);
        // A spiral of wind wound up around him as the gust throws him up.
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 4, r = 0.7 + i * 0.03;
          fx.glow.spawn({ pos: this.v2.set(feet.x + Math.cos(a) * r, feet.y + 0.2 + i * 0.12, feet.z + Math.sin(a) * r), vel: this.v1.set(-Math.sin(a) * 3, fx.rand(5, 8), Math.cos(a) * 3), life: fx.rand(0.4, 0.6), size: [0.22, 0.03], color: [1.1, 1.25, 1.5], colorEnd: STORM.cool, drag: 2 });
        }
        for (let i = 0; i < 14; i++) {
          const a = fx.rand(0, Math.PI * 2);
          this.fog({ pos: this.v2.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.2, feet.z + Math.sin(a) * 0.5), vel: this.v1.set(Math.cos(a) * 3, fx.rand(2, 6), Math.sin(a) * 3), life: fx.rand(0.4, 0.7), size: [0.4, 1.4], color: [0.85, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.35, drag: 2.5 });
        }
        break;
      default:
        this.castOther(ev, sim, unit, feet, chest);
        break;
    }
  }

  /** Light, a curse or a vine crossing from a caster's hand to whoever it was cast on. Null when that is the caster. */
  private reach(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, palette: Palette, width = 0.06, life = 0.35): THREE.Vector3 | null {
    const target = ev.target === null ? undefined : sim.unit(ev.target);
    if (!target || target.id === ev.unit) return null;
    const to = tv(sim.center(target));
    this.link(this.muzzle(sim, ev.unit, new THREE.Vector3()), to.clone(), palette, width, life);
    return to;
  }

  /** A ring worn over a head for a while: the crown of the Suncrowned. */
  private crowned(unit: Unit, duration: number, palette: Palette): void {
    // The player cannot see the top of their own head.
    if (unit === this.host.me()) return;
    const shape = new THREE.TorusGeometry(0.3, 0.035, 6, 22).rotateX(Math.PI / 2);
    shape.userData.own = true;
    const mat = this.fx.flatMat(palette.paintHot, 0.95, true);
    const band = new THREE.Mesh(shape, mat);
    const glow = this.fx.sprite(palette.mid, 0.9);
    let fallen = false;
    this.fx.addTransient([band, glow], duration, (t) => {
      fallen = fallen || !unit.alive;
      band.visible = glow.visible = !fallen;
      const y = unit.pos.y + unit.height + 0.28 + Math.sin(t * duration * 2.4) * 0.03;
      band.position.set(unit.pos.x, y, unit.pos.z);
      band.rotation.y = t * duration * 1.6;
      glow.position.copy(band.position);
      const show = Math.min(1, t * duration * 5, (1 - t) * duration * 4);
      mat.opacity = 0.95 * show;
      glow.material.opacity = 0.7 * show;
    });
  }

  /** The other forms of the six heroes who came after the first two. */
  private castOther(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): void {
    const { fx } = this;
    switch (ev.ability) {
      // ---- the templar
      case 'daymantle': {
        // Light crosses to whoever it wraps. The shell itself is drawn as the shield lands.
        const to = this.reach(ev, sim, SUN, 0.07, 0.4);
        if (to) this.flash(to, SUN.hot, 1.2, 0.3);
        break;
      }
      case 'shieldingVow': {
        // Light crosses to the friend it wraps, and rises about the cleric herself. The shields are drawn as they land.
        const to = this.reach(ev, sim, DAWN, 0.09, 0.45);
        if (to) this.flash(to, DAWN.hot, 1.4, 0.3);
        this.wave(feet, 1.8, DAWN.paintHot, 0.45, 0.9, true);
        if (unit !== this.host.me()) this.flash(chest, DAWN.hot, 1.6, 0.3);
        fx.flashLight(chest, DAWN.light, 26, 0.3);
        break;
      }
      case 'steadfastLight':
        // She plants herself in a column of light that nothing gets through.
        this.pillar(feet, 0.85, 4.5, SUN.paintHot, TEMPLAR.steadfastLight.duration);
        this.shell(unit, SUN.paintHot, TEMPLAR.steadfastLight.duration, 0.42);
        this.wave(feet, 2, SUN.paintHot, 0.35, 0.8, true);
        fx.flashLight(chest, SUN.light, 30, 0.3);
        if (unit === this.host.me()) {
          // From inside the column the pillar and the shell are not drawn: a ring of light stays on the ground
          // about her feet for as long as nothing can hurt her, beating softly, and fades as it ends.
          const life = TEMPLAR.steadfastLight.duration;
          // Wide enough to be seen at the foot of the view while she looks ahead.
          const sheet = new GroundSheet(fx.drawnMat(shockMap(), SUN.paintHot, 0.85, true));
          sheet.drape(feet, 2.8, this.level, 0.07);
          fx.addTransient([sheet.mesh], life, (t) => {
            sheet.material.opacity = 0.85 * Math.min(1, ((1 - t) * life) / 0.3) * (0.8 + 0.2 * Math.sin(t * life * 9));
          });
        }
        break;
      case 'gildedWake':
        // The rings that reach her friends are drawn as it goes off.
        this.flash(chest, SUN.hot, 1.6, 0.22);
        this.sparks(chest, null, SUN, 12, 6, 0.14, 0);
        break;
      case 'suncrowned':
        this.pillar(feet, 1, 9, SUN.paintHot, 0.8);
        this.wave(feet, 3, this.rim(SUN, unit.team), 0.5, 0.9, true);
        this.flash(chest, SUN.hot, 2.6, 0.3);
        this.crowned(unit, TEMPLAR.suncrowned.duration, SUN);
        fx.flashLight(chest, SUN.light, 60, 0.45);
        break;
      case 'curtainOfDay': {
        // Light runs out along the ground where the great wall comes up. The wall itself is drawn with the wall.
        const foot = tv(ev.pos);
        foot.y -= TEMPLAR.curtainOfDay.halfHeight;
        this.wave(foot, TEMPLAR.curtainOfDay.halfWidth, SUN.paintHot, 0.5, 0.85, true);
        this.sparks(foot, UP, SUN, 26, 9, 0.16, 2);
        fx.flashLight(this.v3.set(foot.x, foot.y + 2, foot.z), SUN.light, 70, 0.45);
        break;
      }
      // ---- the necromancer
      case 'ribcage': {
        // The ribs that hold them are drawn as the hold begins. Here, the ground breaking under them.
        const target = ev.target === null ? undefined : sim.unit(ev.target);
        this.reach(ev, sim, GRAVE, 0.035, 0.25);
        if (!target) break;
        const under = tv(target.pos);
        this.scraps(this.v3.set(under.x, under.y + 0.2, under.z), UP, BONE, 12, 6, 0.12);
        this.puff(under, [0.35, 0.3, 0.25], [0.55, 0.5, 0.44], 4, [0.4, 1.3], 0.45, 1.2);
        this.wave(under, 1.5, GRAVE.paintMid, 0.35, 0.8, true);
        break;
      }
      case 'brittleHex': {
        // A thin cold line, and a crack of pale light where it lands.
        const to = this.reach(ev, sim, GRAVE, 0.03, 0.3);
        if (!to) break;
        this.flash(to, [1.3, 1.5, 1.3], 1.3, 0.25);
        this.scraps(to, null, [0.92, 0.95, 0.88], 10, 4, 0.08);
        break;
      }
      case 'charnelRush':
      case 'boneThane':
        this.flash(chest, GRAVE.hot, ev.ability === 'boneThane' ? 1.8 : 1.4, 0.3);
        break;
      case 'bonetide':
        // The whole ring of them comes up at once.
        this.pillar(feet, 1, 8, GRAVE.paintMid, 0.8);
        this.wave(feet, NECROMANCER.bonetide.ring + 2, this.rim(GRAVE, unit.team), 0.6, 0.9, true);
        this.flash(chest, GRAVE.hot, 3, 0.35);
        fx.flashLight(chest, GRAVE.light, 60, 0.45);
        break;
      case 'barrowSleep':
        // The earth closes over him.
        this.puff(feet, [0.35, 0.3, 0.25], [0.55, 0.5, 0.44], 8, [0.5, 1.6], 0.5, 1.4);
        this.scraps(this.v3.set(feet.x, feet.y + 0.2, feet.z), UP, [0.36, 0.28, 0.2], 12, 5, 0.13);
        this.wave(feet, 1.7, GRAVE.paintMid, 0.4, 0.85, true);
        break;
      case 'coldPassage':
        this.puff(chest, [0.55, 0.7, 0.66], [0.8, 0.9, 0.88], 10, [0.6, 1.8], 0.45, 1.5);
        this.flash(chest, GRAVE.hot, 1.4, 0.25);
        break;
      case 'paleAcre':
        // The blighted ground is drawn as it begins. Here, the hand that blights it.
        this.flash(chest, GRAVE.hot, 1.8, 0.3);
        break;
      // ---- the rogue
      case 'strewnCaltrops': {
        // A handful of iron, bouncing where it lands.
        const at = tv(ev.pos);
        this.scraps(this.v3.set(at.x, at.y + 0.4, at.z), UP, [0.74, 0.76, 0.84], 16, 5, 0.08);
        this.sparks(this.v3, UP, DUSK, 8, 4, 0.1, 9);
        break;
      }
      case 'slipAway':
        this.puff(chest, [0.3, 0.24, 0.4], [0.5, 0.45, 0.6], 9, [0.5, 1.6], 0.5, 1.3);
        this.sparks(chest, null, DUSK, 6, 3, 0.11, -1);
        break;
      case 'bloodUp':
        // No hiding in this one: she flares red and runs.
        this.flash(chest, BLOOD.hot, 1.7, 0.25);
        this.sparks(chest, null, BLOOD, 12, 5, 0.13, -1);
        this.wave(feet, 1.7, BLOOD.paintMid, 0.3, 0.75, true);
        break;
      case 'runThrough':
        this.flash(chest, DUSK.hot, 1.3, 0.18);
        break;
      case 'partingGift':
        // She kicks off backward. The blades she leaves are drawn as shots.
        this.puff(feet, DUST, DUST_END, 5, [0.4, 1.3], 0.45, 1.3);
        this.sparks(chest, null, VENOM, 6, 4, 0.11, 2);
        break;
      // ---- the druid
      case 'briarPatch': {
        const at = tv(ev.pos);
        this.scraps(this.v3.set(at.x, at.y + 0.3, at.z), UP, LEAF.paintMid, 12, 5, 0.12);
        break;
      }
      case 'reelingVine': {
        // The vine itself: thick, green, and gone as soon as it has them.
        const caught = ev.target === null ? undefined : sim.unit(ev.target);
        if (!caught || caught.id === ev.unit) break;
        const to = tv(sim.center(caught));
        this.vine(this.muzzle(sim, ev.unit, new THREE.Vector3()), to.clone(), 0.55);
        this.scraps(to, null, LEAF.paintMid, 8, 4, 0.11);
        break;
      }
      case 'redmaw':
        // The change of shape is drawn when the stance changes. This bear arrives angry.
        this.flash(chest, BLOOD.hot, 2.2, 0.3);
        break;
      // ---- the cleric
      case 'passingGrace':
      case 'keptFlame':
      case 'carriedVigil': {
        const to = this.reach(ev, sim, DAWN, 0.07, 0.4);
        if (to) this.flash(to, ev.ability === 'keptFlame' ? DAWN.cool : DAWN.hot, 1.1, 0.3);
        break;
      }
      case 'anoint': {
        // A blessing that everyone can see land.
        const target = ev.target === null ? unit : sim.unit(ev.target) ?? unit;
        this.reach(ev, sim, DAWN, 0.09, 0.45);
        const under = tv(target.pos);
        this.pillar(under, 0.9, 10, DAWN.paintHot, 0.9);
        this.wave(under, 2.6, this.rim(DAWN, unit.team), 0.5, 0.9, true);
        this.shell(target, DAWN.paintCool, 0.9, 0.4);
        fx.flashLight(this.v3.set(under.x, under.y + 1.4, under.z), DAWN.light, 50, 0.45);
        break;
      }
      case 'loneWing':
        this.flash(chest, DAWN.hot, 2, 0.3);
        this.scraps(chest, null, [1.0, 0.98, 0.9], 10, 4, 0.14);
        break;
      // ---- the shaman
      case 'squall': {
        // A wall of wind going out in front of him: cloud torn forward, and bright streaks running through it.
        const ahead = this.v3.set(ev.dir.x, 0, ev.dir.z).normalize();
        const reach = SHAMAN.squall.reach, spread = (SHAMAN.squall.arcDegrees * Math.PI) / 360;
        for (let i = 0; i < 46; i++) {
          const turn = fx.rand(-spread, spread), speed = reach / fx.rand(0.28, 0.5);
          const dx = ahead.x * Math.cos(turn) - ahead.z * Math.sin(turn), dz = ahead.z * Math.cos(turn) + ahead.x * Math.sin(turn);
          const from = this.v2.set(chest.x + dx * 1.2, chest.y + fx.rand(-0.8, 0.6), chest.z + dz * 1.2);
          if (i % 2 === 0) this.fog({ pos: from, vel: this.v1.set(dx * speed, fx.rand(0, 1.5), dz * speed), life: fx.rand(0.3, 0.5), size: [0.4, 1.6], color: [0.85, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.34, drag: 1.2 });
          else fx.glow.spawn({ pos: from, vel: this.v1.set(dx * speed * 1.2, fx.rand(-0.5, 1), dz * speed * 1.2), life: fx.rand(0.22, 0.34), size: [0.2, 0.05], color: STORM.hot, colorEnd: STORM.mid, drag: 0.6 });
        }
        this.wave(feet, 2.2, STORM.paintHot, 0.3, 0.7, true);
        break;
      }
      case 'cloudstride':
        // Cloud gathers under his feet.
        this.wave(feet, 1.8, STORM.paintHot, 0.35, 0.75, true);
        this.puff(feet, [0.88, 0.93, 1], [0.97, 0.99, 1], 7, [0.5, 1.5], 0.4, 1.1);
        break;
      case 'walkingStorm': {
        // The storm gathers over his own head.
        const above = this.v3.set(feet.x, feet.y + unit.height + 0.6, feet.z);
        this.flash(above, STORM.hot, 2.6, 0.3);
        this.puff(above, [0.6, 0.66, 0.82], [0.82, 0.86, 0.95], 8, [0.6, 1.8], 0.45, 1);
        this.wave(feet, SHAMAN.walkingStorm.auraRadius, this.rim(STORM, unit.team), 0.6, 0.7, true);
        fx.flashLight(above, STORM.light, 50, 0.4);
        break;
      }
      default:
        break;
    }
  }

  private burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView): void {
    const { fx } = this;
    const p = tv(ev.pos);
    const unit = sim.unit(ev.unit);
    switch (ev.ability) {
      case 'rallyingRoar': {
        // A shout you can see: two rings that roll out over the ground and a rush of dust.
        const tint = unit ? this.rim(STEEL, unit.team) : STEEL.paintHot;
        this.wave(p, ev.radius, tint, 0.55, 0.9);
        this.wave(p, ev.radius * 0.6, STEEL.paintMid, 0.4, 0.4, true);
        const mouth = this.v3.set(p.x, p.y + 1.5, p.z);
        this.flash(mouth, STEEL.hot, 2.2, 0.25);
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          this.fog({ pos: this.v2.set(p.x + Math.cos(a), p.y + 0.3, p.z + Math.sin(a)), vel: this.v1.set(Math.cos(a) * ev.radius * 1.6, 0.6, Math.sin(a) * ev.radius * 1.6), life: fx.rand(0.4, 0.6), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.35, drag: 3 });
        }
        fx.flashLight(mouth, STEEL.light, 30, 0.3);
        break;
      }
      case 'dreadRoar': {
        // A roar with a blow in it: one hard ring, and the dust thrown outward ahead of it.
        const tint = unit ? this.rim(EARTH, unit.team) : EARTH.paintHot;
        this.wave(p, ev.radius, tint, 0.4, 1, true);
        this.wave(p, ev.radius * 0.8, [0.72, 0.1, 0.06], 0.5, 0.85);
        this.wave(p, ev.radius * 0.55, [0.3, 0.22, 0.18], 0.55, 0.6);
        const mouth = this.v3.set(p.x, p.y + 1.5, p.z);
        this.flash(mouth, [1, 0.32, 0.16], 2.6, 0.22);
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2;
          this.fog({ pos: this.v2.set(p.x + Math.cos(a), p.y + 0.3, p.z + Math.sin(a)), vel: this.v1.set(Math.cos(a) * ev.radius * 2.2, 0.8, Math.sin(a) * ev.radius * 2.2), life: fx.rand(0.35, 0.55), size: [0.5, 1.6], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 3 });
        }
        fx.flashLight(mouth, EARTH.light, 34, 0.28);
        break;
      }
      case 'marchingRoar': {
        // A shout that pushes forward: bright rings rolling out, and no dust thrown at anyone.
        const tint = unit ? this.rim(SUN, unit.team) : SUN.paintHot;
        this.wave(p, ev.radius, tint, 0.6, 0.85, true);
        this.wave(p, ev.radius * 0.55, SUN.paintMid, 0.45, 0.5, true);
        const mouth = this.v3.set(p.x, p.y + 1.5, p.z);
        this.flash(mouth, SUN.hot, 2, 0.25);
        fx.flashLight(mouth, SUN.light, 28, 0.3);
        break;
      }
      case 'unbroken': {
        // One great ring of gold over the ground, out to everyone it reaches.
        const tint = unit ? this.rim(SUN, unit.team) : SUN.paintHot;
        this.wave(p, ev.radius, tint, 0.8, 0.95, true);
        this.wave(p, ev.radius * 0.7, SUN.paintMid, 0.6, 0.7, true);
        this.wave(p, ev.radius * 0.4, SUN.paintCool, 0.45, 0.6, true);
        for (let i = 0; i < 26; i++) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 2.5);
          fx.glow.spawn({ pos: this.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(0, 1), p.z + Math.sin(a) * r), vel: this.v1.set(0, fx.rand(3, 8), 0), life: fx.rand(0.6, 1.1), size: [0.2, 0.02], color: SUN.hot, colorEnd: SUN.cool, drag: 1 });
        }
        fx.flashLight(this.v3.set(p.x, p.y + 1.6, p.z), SUN.light, 70, 0.5);
        break;
      }
      case 'vaultingRush':
        // He comes down hard, though not as an Avalanche does.
        // Lit rings, since dust the colour of the ground it lies on cannot be seen.
        this.wave(p, ev.radius, unit ? this.rim(EARTH, unit.team) : EARTH.paintHot, 0.6, 0.9, true);
        this.wave(p, ev.radius * 0.55, EARTH.paintMid, 0.4, 0.5, true);
        this.puff(p, DUST, DUST_END, 9, [0.5, 1.8], 0.45, ev.radius * 0.5);
        this.scraps(this.v3.set(p.x, p.y + 0.2, p.z), UP, [0.42, 0.36, 0.3], 10, 6, 0.13);
        fx.scorch(p, UP, ev.radius * 0.4, 4);
        // Dust rolls out along the ground from under him, so whoever landed sees it too.
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          this.fog({ pos: this.v2.set(p.x + Math.cos(a) * ev.radius * 0.3, p.y + 0.25, p.z + Math.sin(a) * ev.radius * 0.3), vel: this.v1.set(Math.cos(a) * ev.radius * 1.1, fx.rand(0.4, 1.2), Math.sin(a) * ev.radius * 1.1), life: fx.rand(0.5, 0.85), size: [0.4, 1.5], color: [0.86, 0.8, 0.7], colorEnd: [0.95, 0.9, 0.82], alpha: 0.4, drag: 2.2 });
        }
        break;
      case 'avalanche':
        this.dropLanding(ev.unit);
        this.slam(p, ev.radius, EARTH, [0.42, 0.36, 0.3]);
        break;
      case 'ossuaryGiant':
        this.slam(p, ev.radius, GRAVE, BONE);
        break;
      case 'chorusOfDawn': {
        // The whole team is healed at once, so the light climbs high enough for all of them to see. Up close it
        // is drawn softer, or a friend standing near her sees nothing but white.
        const me = this.host.me();
        const near = Math.min(1, Math.max(0, (Math.hypot(p.x - me.pos.x, p.z - me.pos.z) - 3) / 17));
        this.pillar(p, 0.8 + 0.8 * near, 16, DAWN.paintHot, 1.1, 0.16 + 0.34 * near);
        this.wave(p, 12, DAWN.paintHot, 0.9, 0.9, true);
        this.wave(p, 7, DAWN.paintCool, 0.7, 0.8, true);
        this.flash(this.v3.set(p.x, p.y + 1.6, p.z), DAWN.hot, 1.4 + 2.6 * near, 0.5);
        for (let i = 0; i < 30; i++) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 3);
          fx.glow.spawn({ pos: this.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(0, 1), p.z + Math.sin(a) * r), vel: this.v1.set(0, fx.rand(3, 9), 0), life: fx.rand(0.6, 1.2), size: [0.2, 0.02], color: DAWN.hot, colorEnd: DAWN.cool, drag: 1 });
        }
        fx.flashLight(this.v3, DAWN.light, 90, 0.6);
        const reached = this.cleansed.filter((c) => c.tick === sim.tick && c.unit !== ev.unit).map((c) => c.unit);
        this.cleansed.length = 0;
        if (unit) this.chorusReaches(sim, unit, reached);
        break;
      }
      case 'thunderhead': {
        if (ev.hits === 0) break;
        const top = this.crown(sim, ev.unit, ev.pos);
        this.flash(top, STORM.hot, 2.2, 0.2);
        this.wave(p, ev.radius, unit ? this.rim(STORM, unit.team) : STORM.paintHot, 0.4, 0.5, true);
        break;
      }
      case 'walkingStorm': {
        if (ev.hits === 0) break;
        // The storm is over his head, and that is where it flashes.
        const top = unit ? this.v3.set(unit.pos.x, unit.pos.y + unit.height + 0.6, unit.pos.z) : p;
        this.flash(top, STORM.hot, 2, 0.2);
        this.wave(p, ev.radius, unit ? this.rim(STORM, unit.team) : STORM.paintHot, 0.4, 0.45, true);
        break;
      }
      case 'gildedWake': {
        // Gold rolls out to the friends it quickens.
        this.wave(p, ev.radius, unit ? this.rim(SUN, unit.team) : SUN.paintHot, 0.55, 0.8, true);
        this.wave(p, ev.radius * 0.5, SUN.paintMid, 0.4, 0.5, true);
        break;
      }
      case 'charnelRush': {
        // A skeleton going off: bone in every direction.
        const middle = this.v3.set(p.x, p.y + 0.8, p.z);
        this.flash(middle, GRAVE.hot, 2.2, 0.22);
        this.scraps(middle, null, BONE, 16, 8, 0.14);
        this.sparks(middle, null, GRAVE, 12, 8, 0.15, 5);
        this.wave(p, ev.radius, unit ? this.rim(GRAVE, unit.team) : GRAVE.paintHot, 0.4, 0.9, true);
        this.puff(middle, [0.5, 0.55, 0.45], [0.7, 0.72, 0.62], 4, [0.5, 1.6], 0.4, 1.4);
        fx.flashLight(middle, GRAVE.light, 26, 0.25);
        break;
      }
      case 'hundredKnives': {
        // Steel in every direction at once, out to as far as it reaches. From her own eyes the knives leave her a
        // stride out and small: thrown from her eye they were great white blots across the view.
        const own = unit === this.host.me();
        const middle = this.v3.set(p.x, p.y + 1.1, p.z).clone();
        this.wave(p, ev.radius, unit ? this.rim(DUSK, unit.team) : DUSK.paintHot, 0.3, 0.95, true);
        this.wave(p, ev.radius * 0.6, DUSK.paintMid, 0.22, own ? 0.35 : 0.6, true);
        this.flash(middle, DUSK.hot, 2.4, 0.2);
        const out = own ? 1.5 : 0;
        for (let i = 0; i < 44; i++) {
          const a = (i / 44) * Math.PI * 2 + fx.rand(-0.05, 0.05), speed = ev.radius / 0.24;
          const from = this.v2.set(middle.x + Math.cos(a) * out, middle.y - (own ? 0.25 : 0), middle.z + Math.sin(a) * out);
          fx.glow.spawn({ pos: from, vel: this.v1.set(Math.cos(a) * speed, fx.rand(-1.5, 2.5), Math.sin(a) * speed), life: fx.rand(0.2, 0.26) * (1 - out / ev.radius), size: own ? [0.09, 0.03] : [0.16, 0.04], color: [1.3, 1.3, 1.5], colorEnd: DUSK.mid, drag: 0.2 });
        }
        fx.flashLight(middle, DUSK.light, 50, 0.3);
        break;
      }
      case 'moonlessHour': {
        // Dusk rolls out over everyone it hides.
        this.wave(p, ev.radius, unit ? this.rim(DUSK, unit.team) : DUSK.paintHot, 0.7, 0.85, true);
        this.wave(p, ev.radius * 0.6, DUSK.paintCool, 0.55, 0.6, true);
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          this.fog({ pos: this.v2.set(p.x + Math.cos(a), p.y + 0.6, p.z + Math.sin(a)), vel: this.v1.set(Math.cos(a) * ev.radius * 1.3, fx.rand(0.3, 1.2), Math.sin(a) * ev.radius * 1.3), life: fx.rand(0.6, 0.9), size: [0.7, 2.2], color: [0.34, 0.26, 0.48], colorEnd: [0.55, 0.5, 0.66], alpha: 0.42, drag: 2.2 });
        }
        this.flash(this.v3.set(p.x, p.y + 1.2, p.z), DUSK.hot, 2.6, 0.35);
        break;
      }
      case 'bristle': {
        // Thorns leave his hide in every direction.
        const middle = this.v3.set(p.x, p.y + 1, p.z).clone();
        this.wave(p, ev.radius, unit ? this.rim(LEAF, unit.team) : LEAF.paintHot, 0.35, 0.9, true);
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * Math.PI * 2 + fx.rand(-0.1, 0.1), speed = ev.radius / 0.22;
          fx.paint.spawn({ pos: middle, vel: this.v1.set(Math.cos(a) * speed, fx.rand(-0.5, 2), Math.sin(a) * speed), life: fx.rand(0.2, 0.26), size: [0.13, 0.07], color: [0.5, 0.36, 0.18], drag: 0.3 });
        }
        this.sparks(middle, null, LEAF, 10, 6, 0.13, 3);
        break;
      }
      case 'boundingCat':
        // The cat comes down with its claws out.
        this.wave(p, ev.radius, unit ? this.rim(LEAF, unit.team) : LEAF.paintHot, 0.4, 0.9, true);
        this.puff(p, DUST, DUST_END, 6, [0.5, 1.6], 0.45, ev.radius * 0.4);
        this.scraps(this.v3.set(p.x, p.y + 0.3, p.z), UP, LEAF.paintMid, 12, 5, 0.12);
        break;
      case 'dirgeOfDusk': {
        // The mirror of the Chorus: the same tall light, the colour of the day's end, and it falls in place of rising.
        this.pillar(p, 0.45, 16, GLOAM.paintMid, 1.1, 0.5, true);
        // The shafts that fall round her are not drawn in her own eyes: a stride off, each stood as a white bar
        // through the middle of her view for a second. She sees the dusk fall on those it strikes instead.
        for (let i = 0; i < 8 && unit !== this.host.me(); i++) {
          const a = (i / 8) * Math.PI * 2 + fx.rand(-0.3, 0.3), r = fx.rand(1.3, 3.4);
          this.pillar(this.v2.set(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r), fx.rand(0.08, 0.18), fx.rand(9, 15), GLOAM.paintHot, fx.rand(0.8, 1.2), 0.5, true);
        }
        this.wave(p, 12, GLOAM.paintHot, 0.9, 0.9, true);
        this.wave(p, 7, GLOAM.paintCool, 0.7, 0.8, true);
        this.flash(this.v3.set(p.x, p.y + 1.6, p.z), GLOAM.hot, 4, 0.5);
        for (let i = 0; i < 30; i++) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 3);
          fx.glow.spawn({ pos: this.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(5, 9), p.z + Math.sin(a) * r), vel: this.v1.set(0, -fx.rand(3, 8), 0), life: fx.rand(0.6, 1.1), size: [0.2, 0.02], color: GLOAM.hot, colorEnd: GLOAM.cool, drag: 1 });
        }
        fx.flashLight(this.v3, GLOAM.light, 90, 0.6);
        break;
      }
      case 'suddenRain': {
        // Rain, all at once, on everyone inside the ring.
        this.wave(p, ev.radius, unit ? this.rim(SPRING, unit.team) : SPRING.paintHot, 0.6, 0.85, true);
        this.wave(p, ev.radius * 0.55, SPRING.paintMid, 0.45, 0.5, true);
        for (let i = 0; i < 120; i++) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * ev.radius;
          fx.glow.spawn({ pos: this.v2.set(p.x + Math.cos(a) * r, p.y + fx.rand(2.5, 9), p.z + Math.sin(a) * r), vel: this.v1.set(0.6, -fx.rand(10, 15), 0.3), life: fx.rand(0.35, 0.7), size: [0.17, 0.1], color: SPRING.hot, colorEnd: SPRING.mid, drag: 0 });
        }
        // Where it lands, it splashes.
        for (let i = 0; i < 26; i++) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * ev.radius;
          const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
          fx.paint.spawn({ pos: this.v2.set(x, fx.ground(x, z, p.y) + 0.1, z), vel: this.v1.set(fx.rand(-1, 1), fx.rand(1.5, 3.5), fx.rand(-1, 1)), life: fx.rand(0.3, 0.5), size: [0.09, 0.03], color: SPRING.paintHot, gravity: 12 });
        }
        fx.flashLight(this.v3.set(p.x, p.y + 2, p.z), SPRING.light, 40, 0.4);
        break;
      }
      case 'shudderstoneTotem': {
        // The ground jumps around the totem, hit or no hit, so its beat can be read and stepped between.
        this.wave(p, ev.radius, unit ? this.rim(EARTH, unit.team) : EARTH.paintHot, 0.4, 0.95, true);
        this.wave(p, ev.radius * 0.55, EARTH.paintMid, 0.3, 0.5, true);
        this.scraps(this.v3.set(p.x, p.y + 0.2, p.z), UP, [0.42, 0.36, 0.3], 10, 6, 0.13);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          this.fog({ pos: this.v2.set(p.x + Math.cos(a) * ev.radius * 0.3, p.y + 0.25, p.z + Math.sin(a) * ev.radius * 0.3), vel: this.v1.set(Math.cos(a) * ev.radius * 1.1, fx.rand(0.4, 1.2), Math.sin(a) * ev.radius * 1.1), life: fx.rand(0.45, 0.75), size: [0.4, 1.4], color: DUST, colorEnd: DUST_END, alpha: 0.35, drag: 2.2 });
        }
        break;
      }
      default:
        this.wave(p, ev.radius, (BY_ABILITY[ev.ability] ?? FIRE).paintHot, 0.4, 0.8);
        break;
    }
  }

  /**
   * Claws or a blade sweeping across in front of a unit. `soft` thins it in the eyes of whoever swung:
   * a swing that comes several times a second must not put a band of light across their own view each time.
   */
  private slash(unit: Unit, reach: number, palette: Palette, claws: number, wide: number, soft = false): void {
    const strength = soft && unit === this.host.me() ? 0.3 : 0.9;
    const group = new THREE.Group();
    group.position.set(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
    group.rotation.y = unit.yaw;
    const mats: THREE.MeshBasicMaterial[] = [];
    const tilt = this.fx.rand(-0.5, 0.5);
    for (let i = 0; i < claws; i++) {
      const mat = this.fx.flatMat(i === 0 ? palette.paintHot : palette.paintMid, strength, true);
      const lean = new THREE.Group();
      lean.rotation.z = tilt;
      lean.position.y = (i - (claws - 1) / 2) * 0.24 * wide;
      const mesh = new THREE.Mesh(this.crescentGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      lean.add(mesh);
      group.add(lean);
      mats.push(mat);
    }
    this.fx.addTransient([group], 0.2, (t) => {
      const out = reach * (0.55 + 0.45 * (1 - Math.pow(1 - t, 3)));
      group.scale.set(out * wide * 0.8, out, out);
      for (const mat of mats) mat.opacity = strength * (1 - t) * (1 - t);
    });
  }

  /**
   * The player's own claws, seen from behind their beast's head: `claws` marks, each about `long` metres, torn
   * across the air `away` metres ahead, where the blow lands. Each is drawn from the side the paw comes from to
   * the other and is gone, and the next blow comes from the other side. They ride with the eye while they last,
   * and show over whatever was struck, however close it stands.
   */
  private rake(sim: WorldView, unit: Unit, palette: Palette, claws: number, long: number, away: number): void {
    const { fx } = this;
    const side = (this.rakeSide = -this.rakeSide);
    const roll = side * fx.rand(0.4, 0.7);
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const marks: { sweep: THREE.Group; core: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }[] = [];
    for (let i = 0; i < claws; i++) {
      const k = i - (claws - 1) / 2;
      // The middle claws reach furthest. Each mark grows from its own end, the end the paw comes from.
      const size = long * (1 - Math.abs(k) * 0.16) * fx.rand(0.92, 1.05);
      const sweep = new THREE.Group();
      sweep.position.set(-side * size * 0.5 + fx.rand(-0.05, 0.05) * long, k * long * 0.17, 0);
      const core = fx.flatMat(palette.paintHot, 0.95, false), glow = fx.flatMat(palette.paintMid, 0.4);
      const hold = new THREE.Group();
      hold.scale.set(side * size, size, size);
      for (const [shape, mat] of [[this.rakeGlowGeo, glow], [this.rakeGeo, core]] as const) {
        mat.depthTest = false;
        const mesh = new THREE.Mesh(shape, mat);
        mesh.position.x = 0.5;
        mesh.renderOrder = 20;
        hold.add(mesh);
      }
      sweep.add(hold);
      group.add(sweep);
      marks.push({ sweep, core, glow });
    }
    const DRAWN = 0.3;
    let shed = false;
    fx.addTransient([group], 0.3, (t) => {
      const eye = sim.eye(unit), dir = sim.aim(unit);
      group.position.set(eye.x + dir.x * away, eye.y + dir.y * away, eye.z + dir.z * away);
      group.rotation.set(unit.pitch, unit.yaw, roll);
      const out = 1 - Math.pow(1 - Math.min(1, t / DRAWN), 3);
      const fade = t < DRAWN ? 1 : 1 - (t - DRAWN) / (1 - DRAWN);
      for (const mark of marks) {
        mark.sweep.scale.x = 0.06 + 0.94 * out;
        mark.core.opacity = 0.95 * fade * fade;
        mark.glow.opacity = 0.4 * fade;
      }
      if (shed) return;
      shed = true;
      // Scraps torn loose, thrown the way the claws went.
      const across = this.v3.set(side, 0, 0).applyEuler(group.rotation), scatter = new THREE.Vector3();
      for (let i = 0; i < claws * 3; i++) {
        const along = fx.rand(-0.3, 0.5) * long;
        this.v2.copy(group.position).addScaledVector(across, along);
        this.v2.y += fx.rand(-0.25, 0.25) * long;
        fx.paint.spawn({ pos: this.v2, vel: this.v1.copy(across).multiplyScalar(fx.rand(2, 6)).add(scatter.set(fx.rand(-1, 1), fx.rand(0, 2), fx.rand(-1, 1))), life: fx.rand(0.25, 0.45), size: [fx.rand(0.04, 0.08), 0.02], color: palette.paintMid, gravity: 7, drag: 2 });
      }
    });
  }

  /** A vine cracked like a whip: one thin green line that sweeps across its arc and is gone, shedding leaves from its tip. */
  private lash(sim: WorldView, unit: Unit, reach: number, arcDegrees: number): void {
    const { fx } = this;
    const group = new THREE.Group();
    const vine = new THREE.Mesh(this.segGeo, fx.flatMat([0.32, 0.5, 0.16], 0.95, false));
    const glow = new THREE.Mesh(this.segGeo, fx.flatMat(LEAF.paintMid, 0.25, true));
    // The line lies along the way the unit faces.
    vine.rotation.y = glow.rotation.y = Math.PI;
    vine.scale.set(0.026, 0.026, reach);
    glow.scale.set(0.055, 0.055, reach);
    group.add(vine, glow);
    const half = (arcDegrees * Math.PI) / 360;
    const from = fx.rand(0, 1) < 0.5 ? -1 : 1;
    // The player's own whip leaves their hand and goes the way they look. Anyone else's swings level from the chest.
    const mine = unit === this.host.me();
    group.rotation.order = 'YXZ';
    let shed = 0;
    fx.addTransient([group], 0.18, (t, dt) => {
      const turn = unit.yaw + from * half * (1 - 2 * (1 - Math.pow(1 - t, 2)));
      if (mine) this.muzzle(sim, unit.id, group.position);
      else group.position.set(unit.pos.x, unit.pos.y + unit.height * 0.62, unit.pos.z);
      const tilt = mine ? unit.pitch : 0;
      group.rotation.set(tilt, turn, 0);
      (vine.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - t * t);
      (glow.material as THREE.MeshBasicMaterial).opacity = 0.25 * (1 - t);
      shed += dt;
      if (shed < 0.03) return;
      shed = 0;
      const flat = Math.cos(tilt) * reach;
      const tip = this.v3.set(group.position.x - Math.sin(turn) * flat, group.position.y + Math.sin(tilt) * reach, group.position.z - Math.cos(turn) * flat);
      fx.paint.spawn({ pos: tip, vel: this.v1.set(fx.rand(-1, 1), fx.rand(0.5, 2), fx.rand(-1, 1)), life: 0.5, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 6, drag: 2 });
      fx.glow.spawn({ pos: tip, vel: this.v1.set(0, 0.5, 0), life: 0.25, size: [0.14, 0.02], color: LEAF.hot, colorEnd: LEAF.cool });
    });
  }

  /**
   * The rogue's Duskstep. Stepping out, her shadow is torn loose where she stood and pulled along after her, and she
   * lands in a ring of dusk; while she can still go back, she alone sees the spot she left, marked on the ground.
   * Going back, the mark is gone and the dusk rushes in on her from all round.
   */
  private duskstep(unit: Unit, from: V3, to: V3, back: boolean): void {
    const { fx } = this;
    const own = unit === this.host.me();
    const a = tv(from).setY(from.y + 0.95), b = tv(to).setY(to.y + 0.95);
    const length = a.distanceTo(b);
    // Her shadow, in wisps, dragged from where she was to where she is.
    if (length > 0.5) {
      const way = new THREE.Vector3().subVectors(b, a).normalize();
      const at = new THREE.Vector3(), vel = new THREE.Vector3();
      for (let i = 0; i < 24; i++) {
        at.lerpVectors(a, b, fx.rand(0, 0.8)).add(fx.randomDir(this.v1).multiplyScalar(fx.rand(0, 0.35)));
        at.y += fx.rand(-0.7, 0.6);
        vel.copy(way).multiplyScalar(length * fx.rand(1.4, 2.6));
        this.fog({ pos: at, vel, life: fx.rand(0.22, 0.42), size: [0.55, 0.15], color: SHADE, colorEnd: SHADE_END, alpha: 0.55, drag: 3.5 });
      }
    }
    this.puff(a, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
    this.sparks(a, null, DUSK, 14, 3, 0.16, -2);
    // A streak of dusk along the way, for those watching. Her own eye is at one end of it, where it would be a
    // wedge across the view: she sees the wisps instead.
    if (!own) {
      const streak = new THREE.Mesh(fx.beamGeo, fx.flatMat(DUSK.paintMid, 0.55, false));
      streak.position.copy(a);
      streak.lookAt(b);
      fx.addTransient([streak], 0.22, (t) => {
        streak.scale.set(0.3 * (1 - t), 0.55 * (1 - t), length);
        (streak.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
      });
    }
    const feet = tv(to);
    if (back) {
      if (this.door?.unit === unit.id) this.door.closed = true;
      // Dusk rushing in on her from all round, onto her middle, and a ring on the ground closing on her feet.
      const heart = own ? new THREE.Vector3(to.x, to.y + 0.6, to.z) : b;
      for (let i = 0; i < 22; i++) {
        const dir = fx.randomDir(this.v1);
        dir.y = Math.abs(dir.y) * 0.6;
        const reach = fx.rand(1.6, 2.4);
        const life = fx.rand(0.18, 0.26);
        fx.glow.spawn({ pos: this.v2.copy(heart).addScaledVector(dir, reach), vel: this.v3.copy(dir).multiplyScalar(-reach / life), life, size: [0.16, 0.05], color: DUSK.hot, colorEnd: DUSK.mid, drag: 0 });
      }
      this.closing(feet, 2.6, DUSK.paintMid, 0.28);
      this.flash(b, DUSK.hot, 1.8, 0.22);
      if (!own) this.puff(b, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 5, [0.5, 1.3], 0.5, 0.8);
    } else {
      this.wave(feet, 2.3, DUSK.paintMid, 0.45, 0.8, true);
      // Dust and dusk thrown low off her landing, below her own eye.
      for (let i = 0; i < 12; i++) {
        const angle = fx.rand(0, Math.PI * 2), speed = fx.rand(2.5, 5);
        this.fog({ pos: this.v2.set(feet.x + Math.cos(angle) * 0.5, feet.y + 0.2, feet.z + Math.sin(angle) * 0.5), vel: this.v1.set(Math.cos(angle) * speed, fx.rand(0.2, 0.8), Math.sin(angle) * speed), life: fx.rand(0.35, 0.55), size: [0.4, 1.1], color: SHADE, colorEnd: SHADE_END, alpha: 0.4, drag: 3 });
      }
      if (!own) {
        this.puff(b, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
        this.sparks(b, null, DUSK, 12, 3, 0.16, -2);
      }
      if (own) this.doorway(unit, tv(from));
    }
  }

  /** A ring that closes in over the ground on a point, following steps and slopes. */
  private closing(pos: THREE.Vector3, radius: number, color: RGB, life = 0.3): void {
    const sheet = new GroundSheet(this.fx.drawnMat(shockMap(), color, 0.9, true));
    sheet.drape(pos, radius, this.level, 0.07);
    this.fx.addTransient([sheet.mesh], life, (t) => {
      sheet.picture(1 - 0.88 * t * t);
      sheet.material.opacity = 0.9 * Math.min(1, t * 5) * (1 - 0.6 * t);
    });
  }

  /**
   * The spot the player's rogue stepped out of, while a second press can still take her back there: a ring of dusk
   * on the ground with a faint column over it and motes rising, seen by her alone. It thins as the time runs out.
   */
  private doorway(unit: Unit, feet: THREE.Vector3): void {
    const { fx } = this;
    if (this.door) this.door.closed = true;
    const door = { unit: unit.id, closed: false };
    this.door = door;
    const life = ROGUE.duskstep.returnWindow;
    const ringMat = fx.drawnMat(shockMap(), DUSK.paintMid, 0.75, true);
    const sheet = new GroundSheet(ringMat);
    sheet.drape(feet, 0.95, this.level, 0.05);
    const { material: columnMat, height: columnHeight } = shaftMaterial(DUSK.paintMid, 0.22);
    const column = new THREE.Mesh(this.pillarGeo, columnMat);
    column.position.copy(feet);
    column.scale.set(0.34, 1.9, 0.34);
    columnHeight.value = 1.9;
    column.onBeforeRender = tickLight;
    let age = 0, drift = 0;
    fx.addTransient([sheet.mesh, column], life, (t, dt) => {
      age += dt;
      if (!door.closed && !unit.alive) door.closed = true;
      if (door.closed) {
        sheet.mesh.visible = column.visible = false;
        return;
      }
      // It opens at once, breathes while it waits, and thins away over its last second.
      const open = Math.min(1, age / 0.25) * Math.min(1, (1 - t) * life);
      const breath = 0.85 + 0.15 * Math.sin(age * 5.5);
      sheet.picture(0.8 + 0.08 * Math.sin(age * 3), age * 0.6);
      ringMat.opacity = 0.75 * open * breath;
      columnMat.opacity = 0.22 * open * breath;
      drift += dt * 16 * open;
      while (drift >= 1) {
        drift -= 1;
        const angle = fx.rand(0, Math.PI * 2), r = fx.rand(0.3, 0.85);
        fx.glow.spawn({ pos: this.v2.set(feet.x + Math.cos(angle) * r, feet.y + 0.1, feet.z + Math.sin(angle) * r), vel: this.v1.set(0, fx.rand(0.8, 1.8), 0), life: fx.rand(0.6, 1), size: [0.12, 0.02], color: DUSK.hot, colorEnd: DUSK.cool, drag: 0.6 });
      }
    });
  }

  /**
   * A rogue coming out of her shroud, seen by everyone else: the dusk she was hidden in thrown off her all at
   * once, with a crack of sparks. Her own eyes are told at the edges of sight.
   */
  private unveiled(unit: Unit): void {
    if (unit === this.host.me()) return;
    const { fx } = this;
    const chest = new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
    for (let i = 0; i < 14; i++) {
      const dir = fx.randomDir(this.v1);
      dir.y *= 0.5;
      this.fog({ pos: this.v2.copy(chest).addScaledVector(dir, 0.3), vel: this.v3.copy(dir).multiplyScalar(fx.rand(2.5, 4.5)), life: fx.rand(0.3, 0.55), size: [0.5, 1.2], color: SHADE, colorEnd: SHADE_END, alpha: 0.5, drag: 3.5 });
    }
    this.sparks(chest, null, DUSK, 10, 5, 0.14, 2);
    this.flash(chest, DUSK.hot, 1.2, 0.16);
  }

  /** A vanishing step from one place to another, in the stepper's own colour. */
  private step(from: V3, to: V3, palette: Palette): void {
    const { fx } = this;
    const a = tv(from).setY(from.y + 0.95), b = tv(to).setY(to.y + 0.95);
    for (const at of [a, b]) {
      this.puff(at, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
      this.sparks(at, null, palette, 14, 3, 0.16, -2);
    }
    const streak = new THREE.Mesh(fx.beamGeo, fx.flatMat(palette.paintMid, 0.55, false));
    streak.position.copy(a);
    streak.lookAt(b);
    const length = a.distanceTo(b);
    fx.addTransient([streak], 0.22, (t) => {
      streak.scale.set(0.3 * (1 - t), 0.55 * (1 - t), length);
      (streak.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
    });
  }

  // --------------------------------------------------- roots, ice, stars

  private along(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, each: (x: number, y: number, z: number, share: number) => void, count: number): void {
    const { fx } = this;
    const fx_ = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let i = 0; i < count; i++) {
      const d = ((i + fx.rand(0.1, 0.9)) / count) * length;
      const s = fx.rand(-1, 1) * halfWidth * 0.8;
      const x = pos.x + fx_ * d - fz * s, z = pos.z + fz * d + fx_ * s;
      each(x, fx.ground(x, z, pos.y), z, d / length);
    }
  }

  /** The ground stirs along the line where roots are about to break through. */
  private rootsComing(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, delay: number): void {
    const { fx } = this;
    this.along(pos, yaw, length, halfWidth, (x, y, z) => {
      this.fog({ pos: this.v2.set(x, y + 0.1, z), vel: this.v1.set(0, fx.rand(0.4, 1.2), 0), life: delay + fx.rand(0.1, 0.3), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1 });
      fx.glow.spawn({ pos: this.v2.set(x, y + 0.08, z), vel: this.v1.set(0, fx.rand(0.2, 0.8), 0), life: delay + 0.1, size: [0.22, 0.05], color: LEAF.mid, colorEnd: LEAF.cool });
    }, Math.round(length * 1.6));
  }

  /** Roots break out of the ground along a line, stand a moment, and sink back. */
  private roots(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number): void {
    const { fx } = this;
    const spikes: THREE.Mesh[] = [];
    this.along(pos, yaw, length, halfWidth, (x, y, z) => {
      const spike = new THREE.Mesh(this.rootGeo, this.rootMat);
      spike.position.set(x, y - 0.06, z);
      spike.rotation.set(fx.rand(-0.35, 0.35), fx.rand(0, Math.PI * 2), fx.rand(-0.35, 0.35));
      spike.userData.h = fx.rand(0.8, 1.9);
      spike.userData.w = fx.rand(0.7, 1.3);
      spike.castShadow = true;
      spikes.push(spike);
      fx.paint.spawn({ pos: this.v2.set(x, y + 0.3, z), vel: this.v1.set(fx.rand(-2, 2), fx.rand(3, 7), fx.rand(-2, 2)), life: fx.rand(0.6, 1), size: [fx.rand(0.1, 0.18), 0.06], color: Math.random() < 0.5 ? [0.36, 0.27, 0.17] : LEAF.paintMid, gravity: 16 });
      if (spikes.length % 3 === 0) this.fog({ pos: this.v2.set(x, y + 0.2, z), vel: this.v1.set(0, 1.2, 0), life: 0.8, size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1.5 });
    }, Math.max(6, Math.round(length * 1.5)));
    fx.addTransient(spikes, 1.5, (t) => {
      const rise = Math.min(1, t / 0.07);
      const sink = Math.min(1, Math.max(0, (t - 0.7) / 0.3));
      const up = (1 - Math.pow(1 - rise, 3)) * (1 - sink * sink);
      for (const s of spikes) s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * up), s.userData.w);
    });
  }

  // ------------------------------------------------------ the other forms

  /** The ground glows along the line a moment before it breaks, with both edges of the danger marked. */
  private riftComing(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, delay: number, team: number): void {
    const { fx } = this;
    const tint = this.rim(EARTH, team);
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    this.along(pos, yaw, length, halfWidth * 0.3, (x, y, z) => {
      fx.glow.spawn({ pos: this.v2.set(x, y + 0.08, z), vel: this.v1.set(0, fx.rand(0.3, 1), 0), life: delay + 0.1, size: [0.34, 0.08], color: tint, colorEnd: tint });
      this.fog({ pos: this.v2.set(x, y + 0.1, z), vel: this.v1.set(0, fx.rand(0.4, 1.2), 0), life: delay + fx.rand(0.1, 0.3), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1 });
    }, Math.round(length * 2));
    const marks = Math.max(4, Math.round(length * 1.2));
    for (let i = 0; i <= marks; i++) {
      const d = (i / marks) * length;
      for (const side of [-1, 1]) {
        const x = pos.x + fwdX * d - fwdZ * side * halfWidth, z = pos.z + fwdZ * d + fwdX * side * halfWidth;
        fx.glow.spawn({ pos: this.v2.set(x, fx.ground(x, z, pos.y) + 0.1, z), vel: this.v1.set(0, 0.25, 0), life: delay + 0.15, size: [0.2, 0.1], color: tint, colorEnd: tint });
      }
    }
  }

  /** Stone breaks up out of the ground along a line, stands a moment, and sinks back. */
  private rift(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number): void {
    const { fx } = this;
    const shards: THREE.Mesh[] = [];
    this.along(pos, yaw, length, halfWidth, (x, y, z, share) => {
      // Nothing breaks through right under the one who swung, and the stones near them are low:
      // seen from behind the axe, tall ones there would be a wall across the view.
      const along = share * length;
      if (along < 1.8) return;
      const grown = 0.45 + 0.55 * Math.min(1, (along - 1.8) / 5);
      const shard = new THREE.Mesh(this.rootGeo, this.stoneMat);
      shard.position.set(x, y - 0.06, z);
      shard.rotation.set(fx.rand(-0.5, 0.5), fx.rand(0, Math.PI * 2), fx.rand(-0.5, 0.5));
      shard.userData.h = fx.rand(0.9, 2.3) * grown;
      shard.userData.w = fx.rand(1.7, 3) * (0.6 + 0.4 * grown);
      shard.castShadow = true;
      shards.push(shard);
      fx.paint.spawn({ pos: this.v2.set(x, y + 0.3, z), vel: this.v1.set(fx.rand(-3, 3), fx.rand(4, 9), fx.rand(-3, 3)), life: fx.rand(0.7, 1.2), size: [fx.rand(0.12, 0.26), 0.07], color: [0.42, 0.36, 0.3], gravity: 20 });
      if (shards.length % 2 === 0) this.fog({ pos: this.v2.set(x, y + 0.2, z), vel: this.v1.set(fx.rand(-1, 1), 1.4, fx.rand(-1, 1)), life: 0.9, size: [0.6, 1.9], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 1.5 });
    }, Math.max(8, Math.round(length * 1.8)));
    fx.addTransient(shards, 1.3, (t) => {
      const rise = Math.min(1, t / 0.06);
      const sink = Math.min(1, Math.max(0, (t - 0.65) / 0.35));
      const up = (1 - Math.pow(1 - rise, 3)) * (1 - sink * sink);
      for (const s of shards) s.scale.set(s.userData.w, Math.max(0.001, s.userData.h * up), s.userData.w);
    });
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const me = this.host.me();
    for (const share of [0.2, 0.7]) {
      const at = this.v3.set(pos.x + fwdX * length * share, pos.y + 0.8, pos.z + fwdZ * length * share);
      // A few strides off, a full flash hides whoever the line has caught: close to the eye it is drawn smaller.
      const near = Math.min(1, Math.hypot(at.x - me.pos.x, at.z - me.pos.z) / 10);
      this.flash(at, EARTH.hot, 1.1 + 1.3 * near, 0.22);
      fx.flashLight(at, EARTH.light, 30, 0.3);
    }
  }

  /** A small meteor for the rain: a coal with a glow about it. */
  private ember(): THREE.Object3D {
    const { fx } = this;
    const group = new THREE.Group();
    const coal = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...FIRE.paintHot), toneMapped: false }));
    coal.scale.setScalar(0.5);
    group.add(coal, fx.sprite(FIRE.mid, 3));
    return group;
  }

  /** A circle on the ground that fills as the moment comes, with whatever is falling on it. */
  private warn(strike: number, at: THREE.Vector3, radius: number, delay: number, team: number, falling: THREE.Object3D | null, palette: Palette = FIRE): void {
    this.dropWarning(strike);
    const { fx } = this;
    const fill = new GroundSheet(fx.drawnMat(heatMap(), palette.paintMid, 0.5, false));
    const edge = new GroundSheet(fx.drawnMat(sigilMap(), this.rim(palette, team), 0.9));
    fill.drape(at, radius, this.level, 0.07);
    edge.like(fill);
    fill.picture(0);
    edge.mesh.renderOrder = 1;
    fx.scene.add(fill.mesh, edge.mesh);
    // It comes in on a slant, the way the great meteor does.
    const from = at.clone();
    if (falling) {
      from.add(this.v1.set(-4.5, 17, 5.5));
      falling.position.copy(from);
      fx.scene.add(falling);
    }
    this.warnings.set(strike, { fill, edge, delay, age: 0, falling, from, to: at.clone() });
  }

  private dropWarning(strike: number): void {
    const warning = this.warnings.get(strike);
    if (!warning) return;
    this.fx.scene.remove(warning.fill.mesh, warning.edge.mesh);
    warning.fill.dispose();
    warning.edge.dispose();
    if (warning.falling) {
      this.fx.scene.remove(warning.falling);
      warning.falling.traverse((node) => ((node as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
    }
    this.warnings.delete(strike);
  }

  /** Fire bursts on a marked spot: the place a pyromancer just left, or one meteor of the rain. */
  private fireLanded(strike: number, at: THREE.Vector3, radius: number, small: boolean): void {
    const { fx } = this;
    this.dropWarning(strike);
    fx.burst(at, UP, radius * (small ? 0.75 : 0.6), FIRE, small ? 2.1 : 2.6);
    fx.scorch(at, UP, radius * 0.55, small ? 4 : 6);
    if (!small) {
      this.wave(at, radius, FIRE.paintHot, 0.45, 0.8, true);
      return;
    }
    // One coal of a rain lands hard enough to throw fire and earth up, and lights the ground round it.
    const up = this.v3.set(at.x, at.y + 0.3, at.z);
    this.sparks(up, UP, FIRE, 12, 8, 0.16, 9);
    this.scraps(up, UP, [0.3, 0.22, 0.16], 6, 6, 0.12);
    fx.flashLight(this.v3.set(at.x, at.y + 1, at.z), FIRE.light, 24, 0.25);
  }

  /** Light comes down on a marked circle and stands there a moment: whoever it caught is held. */
  private lightLanded(strike: number, at: THREE.Vector3, radius: number): void {
    const { fx } = this;
    this.dropWarning(strike);
    // Shafts of light all over the circle. One column as wide as the circle would white out whatever stood behind it.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + fx.rand(-0.3, 0.3), r = i === 0 ? 0 : radius * fx.rand(0.35, 0.85);
      const x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      this.pillar(this.v2.set(x, fx.ground(x, z, at.y), z), i === 0 ? 0.4 : 0.16, fx.rand(5, 8), DAWN.paintMid, fx.rand(0.5, 0.8));
    }
    this.wave(at, radius, DAWN.paintHot, 0.45, 0.9, true);
    this.wave(at, radius * 0.6, DAWN.paintCool, 0.35, 0.6, true);
    const above = this.v3.set(at.x, at.y + 1.2, at.z);
    this.flash(above, DAWN.hot, 2.4, 0.3);
    for (let i = 0; i < 22; i++) {
      const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * radius;
      fx.glow.spawn({ pos: this.v2.set(at.x + Math.cos(a) * r, at.y + fx.rand(0, 0.6), at.z + Math.sin(a) * r), vel: this.v1.set(0, fx.rand(2, 7), 0), life: fx.rand(0.5, 0.9), size: [0.18, 0.02], color: DAWN.hot, colorEnd: DAWN.cool, drag: 1 });
    }
    fx.flashLight(above, DAWN.light, 50, 0.4);
  }

  /** Lightning out of a clear sky, onto the circle that warned of it. */
  private boltLanded(strike: number, at: THREE.Vector3, radius: number): void {
    const { fx } = this;
    this.dropWarning(strike);
    const sky = new THREE.Vector3(at.x + fx.rand(-2, 2), at.y + 26, at.z + fx.rand(-2, 2));
    this.lightning(sky, at.clone(), STORM, 0.13, 0.3);
    this.lightning(sky.clone().add(this.v1.set(fx.rand(-1, 1), 0, fx.rand(-1, 1))), at.clone(), STORM, 0.05, 0.22);
    const above = this.v3.set(at.x, at.y + 0.8, at.z);
    this.flash(above, WHITE, 3.2, 0.2);
    this.wave(at, radius, STORM.paintHot, 0.45, 0.95, true);
    this.wave(at, radius * 0.55, STORM.paintMid, 0.3, 0.6, true);
    this.sparks(above, UP, STORM, 18, 11, 0.15, 8);
    fx.scorch(at, UP, radius * 0.5, 4);
    fx.flashLight(above, STORM.light, 70, 0.3);
  }

  private startSweep(unitId: number, palette: Palette, range: number, radius: number, stops: boolean): void {
    this.endSweep(unitId);
    const { fx } = this;
    const { material, length } = beamMaterial(palette.paintMid, palette.paintHot, 1);
    const beam = new THREE.Mesh(fx.beamGeo, material);
    beam.onBeforeRender = tickLight;
    const knot = fx.sprite(palette.hot, stops ? 0.9 : 1.2);
    fx.scene.add(beam, knot);
    this.sweeps.set(unitId, { beam, length, knot, age: 0, palette, range, radius, stops });
  }

  private endSweep(unitId: number): void {
    const sweep = this.sweeps.get(unitId);
    if (!sweep) return;
    this.fx.scene.remove(sweep.beam, sweep.knot);
    (sweep.beam.material as THREE.Material).dispose();
    sweep.knot.material.dispose();
    this.sweeps.delete(unitId);
  }

  /**
   * What holds a rooted unit in place: ice about its feet, brambles, a cage of ribs, or bars of light.
   * `held` says whether it is still held, for a hold that can end before its time.
   */
  private hold(unit: Unit, duration: number, ability: string, held?: () => boolean): void {
    const { fx } = this;
    const icy = ability === 'frostRing', ribs = ability === 'ribcage', bars = ability === 'arrestingLight';
    const light = bars ? fx.flatMat(DAWN.paintMid, 0.8, true) : null;
    const pieces: THREE.Mesh[] = [];
    const count = bars ? 9 : ribs ? 8 : 7;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (bars ? 0 : fx.rand(-0.2, 0.2));
      const piece = new THREE.Mesh(icy ? fx.shardGeo : bars ? this.pillarGeo : this.rootGeo, icy ? fx.iceMat : light ?? (ribs ? this.boneMat : this.rootMat));
      piece.userData.a = a;
      // Ribs stand as tall as the chest they close on, and bars of light taller than the head.
      piece.userData.h = bars ? unit.height * 1.15 : ribs ? unit.height * fx.rand(0.72, 0.86) : fx.rand(0.5, 0.95) * (icy ? 1 : 1.25);
      piece.userData.w = bars ? 0.04 : ribs ? fx.rand(0.55, 0.75) : fx.rand(0.7, 1.1);
      // Each piece leans in over the feet it holds.
      if (icy) piece.rotation.set(-Math.sin(a) * 0.45, fx.rand(0, 6), Math.cos(a) * 0.45);
      else if (!bars) piece.rotation.set(0, -a + Math.PI, 0);
      piece.castShadow = !bars;
      pieces.push(piece);
    }
    const life = Math.max(0.3, duration);
    let over = false;
    fx.addTransient(pieces, life, (t) => {
      over = over || !unit.alive || (held !== undefined && !held());
      const rise = Math.min(1, (t * life) / 0.12);
      const sink = Math.min(1, Math.max(0, (t * life - (life - 0.2)) / 0.2));
      const up = rise * (1 - sink * sink);
      const out = unit.radius + (bars ? 0.3 : 0.22);
      for (const p of pieces) {
        p.position.set(unit.pos.x + Math.cos(p.userData.a) * out, unit.pos.y - 0.04, unit.pos.z + Math.sin(p.userData.a) * out);
        p.scale.set(p.userData.w, Math.max(0.001, p.userData.h * up), p.userData.w);
        p.visible = !over;
      }
      if (light) light.opacity = 0.8 * (0.8 + Math.sin(t * life * 22) * 0.2);
    });
  }

  /** Rootfast: his own roots take hold of his own feet, for as long as he keeps them there. */
  private anchor(sim: WorldView, unitId: number): void {
    const unit = sim.unit(unitId);
    if (!unit) return;
    this.anchored.add(unitId);
    this.hold(unit, DRUID.rootfast.maxDuration, 'rootfast', () => this.anchored.has(unitId));
    const feet = this.v3.set(unit.pos.x, unit.pos.y, unit.pos.z);
    this.wave(feet, 1.6, LEAF.paintHot, 0.35, 0.8, true);
    this.puff(feet, DUST, DUST_END, 4, [0.4, 1.2], 0.4, 1);
  }

  /** Stars that circle a stunned head. */
  private stars(unit: Unit, duration: number): void {
    const stars = [0, 1, 2].map(() => this.fx.sprite([1.7, 1.45, 0.5], 0.26));
    const life = Math.max(0.2, duration);
    this.fx.addTransient(stars, life, (t) => {
      for (let i = 0; i < stars.length; i++) {
        const a = t * life * 6 + (i / stars.length) * Math.PI * 2;
        stars[i]!.position.set(unit.pos.x + Math.cos(a) * 0.38, unit.pos.y + unit.height + 0.25 + Math.sin(a * 2) * 0.04, unit.pos.z + Math.sin(a) * 0.38);
        stars[i]!.visible = unit.alive;
        stars[i]!.material.opacity = Math.min(1, (1 - t) * 6);
      }
    });
  }

  // ------------------------------------------------ things that stay put

  private zoneBegan(ev: Extract<SimEvent, { type: 'zone' }>): void {
    const { fx } = this;
    const palette = BY_ZONE[ev.kind];
    const pos = tv(ev.pos);
    // A trail of fire is a row of small fires that run into each other: a soft pool of heat under each, and no rim.
    const fill = new GroundSheet(fx.drawnMat(ev.kind === 'emberTrail' ? glowMap() : heatMap(), palette.paintMid, 0.34, true));
    const sigil = new GroundSheet(fx.drawnMat(sigilMap(), this.rim(palette, ev.team), 0.9));
    fill.drape(pos, ev.radius, this.level, 0.06);
    sigil.like(fill);
    sigil.mesh.renderOrder = 1;
    let dome: THREE.Mesh | null = null;
    if (ev.kind === 'aegis') {
      dome = new THREE.Mesh(this.domeGeo, domeMat(fx, palette.paintMid));
      dome.position.copy(pos);
      dome.scale.setScalar(ev.radius);
      dome.renderOrder = 2;
      fx.scene.add(dome);
    }
    fx.scene.add(fill.mesh, sigil.mesh);
    const growth = ev.kind === 'briarPatch' ? this.briars(pos, ev.radius) : [];
    this.zones.set(ev.zone, { kind: ev.kind, palette, pos, radius: ev.radius, fill, sigil, dome, growth, laid: pos.clone(), age: 0, ending: -1, flare: dome ? 1 : 0, rippled: 9 });
    if (ev.kind === 'hemlockCloud') {
      // The flask's own splash announced it. The cloud is the thing to see, and it is drawn as it hangs there.
      return;
    }
    if (ev.kind === 'cinderPatch') {
      // Burning ground comes with no ceremony: the bolt's own splash announced it.
      fx.scorch(pos, UP, ev.radius * 0.8, PYROMANCER.lingeringCinder.patchDuration + 3);
      return;
    }
    if (ev.kind === 'emberTrail') {
      // The trail of an Emberstep is a row of small fires, not a row of circles: no rim, and the ground left black.
      sigil.mesh.visible = false;
      fx.scorch(pos, UP, ev.radius * 0.9, ev.duration + 3);
      // It catches all at once: a few tall flames leap from each fire as it is lit.
      for (let i = 0; i < 4; i++) this.flame(pos.x + fx.rand(-0.6, 0.6), pos.y, pos.z + fx.rand(-0.6, 0.6), fx.rand(0.9, 1.3), fx.rand(0.3, 0.5), fx.rand(2.5, 4.5));
      return;
    }
    if (ev.kind === 'aegis') {
      this.domeRaised(pos, ev.radius, palette);
      return;
    }
    this.wave(pos, ev.radius, palette.paintHot, 0.4, 0.45, true);
    fx.flashLight(this.v3.set(pos.x, pos.y + 1.2, pos.z), palette.light, 40, 0.35);
  }

  /**
   * The Aegis comes down over everyone near the templar: a column of light up from her, a ring of it running out
   * over the ground to where the dome meets it, and light leaping up all round its edge. The dome itself flares
   * bright as it closes and settles (in the update).
   */
  private domeRaised(pos: THREE.Vector3, radius: number, palette: Palette): void {
    const { fx } = this;
    this.pillar(pos, 1.1, 12, palette.paintHot, 0.7, 0.7);
    this.wave(pos, radius, palette.paintHot, 0.5, 0.8, true);
    this.wave(pos, radius * 0.55, [1.4, 1.3, 1.0], 0.35, 0.5, true);
    const n = 36;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + fx.rand(-0.05, 0.05);
      const x = pos.x + Math.cos(a) * radius, z = pos.z + Math.sin(a) * radius;
      fx.glow.spawn({ pos: this.v2.set(x, fx.ground(x, z, pos.y) + 0.1, z), vel: this.v1.set(Math.cos(a) * 0.6, fx.rand(3.5, 7), Math.sin(a) * 0.6), life: fx.rand(0.45, 0.8), size: [0.22, 0.02], color: palette.hot, colorEnd: palette.cool, gravity: 3, drag: 1 });
    }
    fx.flashLight(this.v3.set(pos.x, pos.y + 2.5, pos.z), palette.light, 70, 0.5);
  }

  /**
   * A blow turned aside by a dome, seen where it would have come through: a ripple of light over the dome on the
   * line from whoever it saved toward whoever struck. A blow struck from inside the dome makes none.
   */
  private domeRipple(sim: WorldView, ev: Extract<SimEvent, { type: 'immune' }>): void {
    const target = sim.unit(ev.target), source = sim.unit(ev.source);
    if (!target || !source) return;
    for (const zone of this.zones.values()) {
      if (!zone.dome || zone.ending >= 0 || Math.hypot(target.pos.x - zone.pos.x, target.pos.z - zone.pos.z) > zone.radius) continue;
      const o = this.a1.set(ev.pos.x, ev.pos.y, ev.pos.z);
      const toward = this.a2.set(source.pos.x, source.pos.y + source.height * 0.8, source.pos.z).sub(o);
      if (this.a3.set(source.pos.x, source.pos.y, source.pos.z).distanceTo(zone.pos) < zone.radius) return;
      toward.normalize();
      // Where the line out from the one saved meets the dome.
      const off = this.a3.copy(o).sub(zone.pos);
      const b = toward.dot(off), c = off.lengthSq() - zone.radius * zone.radius;
      const along = -b + Math.sqrt(Math.max(0, b * b - c));
      const at = o.addScaledVector(toward, along);
      if (at.y < zone.pos.y + 0.2) at.y = zone.pos.y + 0.2;
      zone.flare = Math.max(zone.flare, 0.45);
      if (zone.rippled < 0.06) return;
      zone.rippled = 0;
      const normal = this.a3.copy(at).sub(zone.pos).normalize();
      this.ring(at, normal, 1.3, zone.palette.paintHot, 0.35);
      this.ring(at, normal, 0.6, [1.5, 1.4, 1.1], 0.2);
      this.sparks(at, normal, SUN, 5, 4, 0.12, 4);
      return;
    }
  }

  /**
   * A wall of light driven into the ground: dust and light thrown out all along its foot, a seam of light opening
   * along the ground from its middle to its ends, and the wall flaring as it rises (in the update).
   */
  private wallPlanted(center: THREE.Vector3, yaw: number, halfWidth: number, halfHeight: number, great: boolean): void {
    const { fx } = this;
    const across = this.a1.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const facing = this.a2.set(Math.sin(yaw), 0, Math.cos(yaw));
    const footY = center.y - halfHeight;
    const n = Math.round(halfWidth * 2.4);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      const x = center.x + across.x * t * halfWidth, z = center.z + across.z * t * halfWidth;
      const y = fx.ground(x, z, footY);
      // Dust thrown low out of both faces.
      for (const side of [1, -1]) {
        const out = fx.rand(2.5, 4.5) * side;
        this.fog({ pos: this.v2.set(x, y + 0.25, z), vel: this.v1.set(facing.x * out, fx.rand(0.3, 0.9), facing.z * out), life: fx.rand(0.5, 0.8), size: [0.5, 1.4], color: DUST, colorEnd: DUST_END, alpha: 0.24, drag: 2.8 });
      }
      // Light leaping up the face.
      for (let k = 0; k < (great ? 2 : 3); k++) {
        fx.glow.spawn({ pos: this.v2.set(x + across.x * fx.rand(-0.4, 0.4), y + 0.05, z + across.z * fx.rand(-0.4, 0.4)), vel: this.v1.set(fx.rand(-0.3, 0.3), fx.rand(3, 8), fx.rand(-0.3, 0.3)), life: fx.rand(0.3, 0.6), size: [0.2, 0.02], color: SUN.hot, colorEnd: SUN.cool, gravity: 5, drag: 1 });
      }
    }
    const seamMat = fx.drawnMat(glowMap(), SUN.paintHot, 1, true);
    const seam = new THREE.Mesh(fx.planeGeo, seamMat);
    seam.position.set(center.x, fx.ground(center.x, center.z, footY) + 0.06, center.z);
    seam.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
    seam.renderOrder = 2;
    fx.addTransient([seam], 0.55, (t) => {
      seam.scale.set(halfWidth * 1.3 * (1 - Math.pow(1 - Math.min(1, t * 4), 3)), 0.35 * (1 - t * 0.5), 1);
      seamMat.opacity = (1 - t) * (1 - t);
    });
    fx.flashLight(this.v3.set(center.x, footY + 1, center.z), SUN.light, great ? 70 : 45, 0.35);
  }

  /** Low thorned stems all over a circle of ground. They stand for as long as the patch lasts. */
  private briars(pos: THREE.Vector3, radius: number): THREE.Mesh[] {
    const { fx } = this;
    const stems: THREE.Mesh[] = [];
    const count = Math.round(radius * radius * 1.5);
    for (let i = 0; i < count; i++) {
      const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0.02, 1)) * radius * 0.94;
      const x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
      const y = fx.ground(x, z, pos.y);
      // Nothing grows in mid-air where the ground drops away, or up the side of a crate.
      if (Math.abs(y - pos.y) > 1.3) continue;
      const stem = new THREE.Mesh(this.rootGeo, this.briarMat);
      stem.position.set(x, y - 0.05, z);
      stem.rotation.set(fx.rand(-0.7, 0.7), fx.rand(0, Math.PI * 2), fx.rand(-0.7, 0.7));
      stem.userData.h = fx.rand(0.35, 0.8);
      stem.userData.w = fx.rand(0.5, 0.9);
      stem.scale.set(stem.userData.w, 0.001, stem.userData.w);
      stem.castShadow = true;
      stems.push(stem);
      fx.scene.add(stem);
    }
    return stems;
  }

  private dropZone(id: number): void {
    const zone = this.zones.get(id);
    if (!zone) return;
    // The briars' shape and paint are shared, so only the stems themselves go.
    for (const stem of zone.growth) this.fx.scene.remove(stem);
    this.fx.scene.remove(zone.fill.mesh, zone.sigil.mesh);
    zone.fill.dispose();
    zone.sigil.dispose();
    if (zone.dome) {
      this.fx.scene.remove(zone.dome);
      (zone.dome.material as THREE.Material).dispose();
    }
    this.zones.delete(id);
  }

  private barrierBegan(ev: Extract<SimEvent, { type: 'barrier' }>): void {
    // The player's own shield is on their arm, in front of their eyes. A pane over it would only blind them.
    if (ev.kind === 'towerShield' && ev.owner === this.host.me().id) {
      this.myShield = ev.barrier;
      return;
    }
    const { fx } = this;
    const friend = this.friendly(ev.team);
    const wall = WALLS.has(ev.kind);
    const color: RGB = friend ? (wall ? SUN.paintMid : [0.62, 0.8, 1.0]) : wall ? [1.0, 0.42, 0.16] : FOE_RIM;
    const light = wall ? new WallLight(color) : null;
    const mesh = new THREE.Mesh(fx.planeGeo, light ? light.material : fx.drawnMat(paneMap(), color, 0, true));
    mesh.position.set(ev.pos.x, ev.pos.y, ev.pos.z);
    mesh.rotation.y = ev.yaw;
    mesh.scale.set(ev.halfWidth, ev.halfHeight, 1);
    mesh.renderOrder = 3;
    fx.scene.add(mesh);
    // A planted shield is the shield itself, stood in the ground, with the pane showing how far its cover reaches.
    let prop: THREE.Object3D | null = null;
    const propPaint: THREE.MeshStandardMaterial[] = [];
    if (ev.kind === 'plantedShield' && this.models.shield) {
      prop = this.models.shield.clone(true);
      // The model stands on its lower edge, about a man's chest high. Planted, it is the height of the cover it gives.
      prop.scale.setScalar((ev.halfHeight * 2 * 0.86) / 1.35);
      prop.rotation.y = ev.yaw + Math.PI;
      propPaint.push(...plantedPaint(prop));
      fx.scene.add(prop);
    }
    if (ev.kind === 'rimewall') prop = this.iceWall(ev.halfWidth, ev.halfHeight, ev.yaw);
    let cracks: THREE.Mesh | null = null;
    if (wall) {
      // The cracks are there from the start, unseen until the wall is worn.
      cracks = new THREE.Mesh(fx.planeGeo, fx.drawnMat(crackMap(), friend ? [1.3, 1.05, 0.6] : [1.4, 0.7, 0.35], 0, true));
      cracks.renderOrder = 4;
      cracks.userData.flip = Math.random() < 0.5 ? -1 : 1;
      fx.scene.add(cracks);
    }
    // A wall of light flares as it rises.
    this.barriers.set(ev.barrier, { kind: ev.kind, mesh, color, halfWidth: ev.halfWidth, halfHeight: ev.halfHeight, age: 0, struck: wall ? 1 : 0, ending: -1, prop, propPaint, cracks, light });
    if (wall) this.wallPlanted(mesh.position, ev.yaw, ev.halfWidth, ev.halfHeight, ev.kind === 'curtainOfDay');
  }

  /**
   * A wall of light broken: it bursts in a flash of white that swells as it goes, and flies apart in shards of
   * light that tumble to the ground, with dust thrown up along its foot.
   */
  private wallShattered(view: BarrierView): void {
    const { fx } = this;
    const mesh = view.mesh;
    const across = this.a1.set(Math.cos(mesh.rotation.y), 0, -Math.sin(mesh.rotation.y));
    const facing = this.a2.set(Math.sin(mesh.rotation.y), 0, Math.cos(mesh.rotation.y));
    // The last of it, a ghost in white swelling out as it goes.
    const ghostLight = new WallLight([1.6, 1.45, 1.1]);
    const ghost = new THREE.Mesh(fx.planeGeo, ghostLight.material);
    ghost.position.copy(mesh.position);
    ghost.rotation.y = mesh.rotation.y;
    ghost.renderOrder = 3;
    const eye = this.host.me().pos;
    const seen = 0.35 + 0.65 * Math.min(1, Math.max(0, (Math.hypot(mesh.position.x - eye.x, mesh.position.z - eye.z) - 2.5) / 9));
    fx.addTransient([ghost], 0.22, (t) => {
      ghost.scale.set(view.halfWidth * (1 + t * 0.1), view.halfHeight * (1 + t * 0.12), 1);
      ghostLight.frame(ghost.scale.x * 2, ghost.scale.y * 2, 0.9 * (1 - t) * (1 - t) * seen, t);
    });
    // Slivers of the wall itself, flung out both ways, tumbling as they fall and fade.
    const shardMat = fx.flatMat([view.color[0] * 1.3, view.color[1] * 1.3, view.color[2] * 1.3], 0.85, true);
    const slivers: { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3 }[] = [];
    const count = Math.round(Math.min(30, 8 + view.halfWidth * view.halfHeight * 1.5));
    for (let i = 0; i < count; i++) {
      const sliver = new THREE.Mesh(this.sliverGeo, shardMat);
      sliver.position.copy(mesh.position).addScaledVector(across, fx.rand(-0.95, 0.95) * view.halfWidth).setY(mesh.position.y + fx.rand(-0.9, 0.9) * view.halfHeight);
      sliver.rotation.set(fx.rand(-0.4, 0.4), mesh.rotation.y + fx.rand(-0.4, 0.4), fx.rand(0, Math.PI * 2));
      sliver.scale.setScalar(fx.rand(0.25, 0.6) * Math.min(1.6, Math.sqrt(view.halfHeight / 2)));
      const out = (i % 2 === 0 ? 1 : -1) * fx.rand(1, 4.5);
      slivers.push({
        mesh: sliver,
        vel: new THREE.Vector3(facing.x * out + across.x * fx.rand(-1.5, 1.5), fx.rand(0.5, 3.5), facing.z * out + across.z * fx.rand(-1.5, 1.5)),
        spin: new THREE.Vector3(fx.rand(-9, 9), fx.rand(-9, 9), fx.rand(-9, 9)),
      });
    }
    fx.addTransient(slivers.map((b) => b.mesh), 0.85, (t, dt) => {
      for (const b of slivers) {
        b.vel.y -= 9 * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.rotation.x += b.spin.x * dt;
        b.mesh.rotation.y += b.spin.y * dt;
        b.mesh.rotation.z += b.spin.z * dt;
      }
      shardMat.opacity = 0.85 * Math.pow(1 - t, 1.5);
    });
    const big = view.halfWidth * view.halfHeight;
    const n = Math.round(Math.min(60, 10 + big * 3.2));
    for (let i = 0; i < n; i++) {
      const at = this.v2.copy(mesh.position).addScaledVector(across, fx.rand(-1, 1) * view.halfWidth).setY(mesh.position.y + fx.rand(-1, 1) * view.halfHeight);
      const out = (i % 2 === 0 ? 1 : -1) * fx.rand(1, 5);
      // Shards: solid flakes of gold that tumble down. Sparks: light that flies and is gone.
      if (i % 3 === 0) {
        fx.paint.spawn({ pos: at, vel: this.v1.set(facing.x * out + fx.rand(-1.5, 1.5), fx.rand(0.5, 4), facing.z * out + fx.rand(-1.5, 1.5)), life: fx.rand(0.6, 1.1), size: [fx.rand(0.08, 0.16), 0.06], color: [1.0, 0.82, 0.42], gravity: 12, drag: 1 });
      } else {
        fx.glow.spawn({ pos: at, vel: this.v1.set(facing.x * out + fx.rand(-2, 2), fx.rand(-1, 4), facing.z * out + fx.rand(-2, 2)), life: fx.rand(0.35, 0.8), size: [fx.rand(0.14, 0.28), 0.02], color: view.color, colorEnd: view.color, gravity: 7, drag: 1.4 });
      }
    }
    for (let i = 0; i < 6; i++) {
      const at = this.v2.copy(mesh.position).addScaledVector(across, (((i + 0.5) / 6) * 2 - 1) * view.halfWidth * 0.9).setY(mesh.position.y - view.halfHeight + 0.3);
      this.puff(at, DUST, DUST_END, 2, [0.6, 1.6], 0.32, 1.6);
    }
    this.flash(mesh.position, view.color, 3.4, 0.35);
    fx.flashLight(mesh.position, SUN.light, 70, 0.4);
  }

  /**
   * Whoever the Skyfork strikes, the bolt or a fork of it, is lit up by it for a moment: a shell of blue-white light
   * and small arcs crawling over the body from head to foot. A Walking Storm, which strikes again and again, brings
   * only the arcs (`glow` false).
   */
  private shocked(sim: WorldView, at: V3, glow = true): void {
    let struck: Unit | undefined, best = 1.6;
    for (const u of sim.units) {
      if (!u.alive || u.removed) continue;
      const d = Math.hypot(u.pos.x - at.x, u.pos.y + u.height * 0.5 - at.y, u.pos.z - at.z);
      if (d < best) [struck, best] = [u, d];
    }
    // On the player's own body the arcs would cross the whole view: being struck is told to them in other ways.
    if (!struck || struck === this.host.me() || !this.seen(sim, struck)) return;
    if (glow) this.shell(struck, STORM.paintMid, 0.3, 0.55);
    const { fx } = this;
    const u = struck;
    for (let i = 0; i < 3; i++) {
      const a = fx.rand(0, Math.PI * 2), b = a + fx.rand(-1.2, 1.2);
      const top = new THREE.Vector3(u.pos.x + Math.cos(a) * u.radius, u.pos.y + u.height * fx.rand(0.65, 1), u.pos.z + Math.sin(a) * u.radius);
      const low = new THREE.Vector3(u.pos.x + Math.cos(b) * u.radius, u.pos.y + u.height * fx.rand(0.05, 0.4), u.pos.z + Math.sin(b) * u.radius);
      this.lightning(top, low, STORM, 0.018, 0.16, false, 1.6);
    }
  }

  /**
   * A Galeleap comes down: the gust he rode slams into the ground with him and blows out all round, throwing up
   * dust and a ring of wind.
   */
  private galeLanded(sim: WorldView, id: number): void {
    const unit = sim.unit(id);
    if (!unit) return;
    const { fx } = this;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y, unit.pos.z);
    this.wave(feet, 3.6, STORM.paintMid, 0.4, 0.7, true);
    this.wave(feet, 2.2, [0.9, 0.95, 1], 0.3, 0.45, true);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.fog({ pos: this.v2.set(feet.x + Math.cos(a) * 0.6, feet.y + 0.2, feet.z + Math.sin(a) * 0.6), vel: this.v1.set(Math.cos(a) * 6, fx.rand(0.3, 0.9), Math.sin(a) * 6), life: fx.rand(0.4, 0.65), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.32, drag: 3 });
    }
  }

  /**
   * A Thunderhead is brought down out of the sky: a great bolt strikes where it lands, light floods the ground as
   * far as it reaches, and a column of storm-light stands over it for a moment.
   */
  /**
   * A blow on the shield the player holds up. It lands an arm's length from the eye, so nothing is drawn there that
   * would fill the view: what it throws off streams out past the shield's rim, and its light falls on the shield and
   * the arm. Broken, the shield bursts outward into splinters and chips of iron, away from the eye.
   */
  private ownShieldStruck(ev: Extract<SimEvent, { type: 'barrierHit' }>): void {
    const { fx } = this;
    const me = this.host.me();
    const p = tv(ev.pos);
    // Out from the eye through the shield, along the ground.
    const out = this.v3.set(ev.pos.x - me.pos.x, 0, ev.pos.z - me.pos.z);
    if (out.lengthSq() < 1e-6) out.set(-Math.sin(me.yaw), 0, -Math.cos(me.yaw));
    out.normalize();
    const side = new THREE.Vector3(-out.z, 0, out.x);
    const palette = BY_SHOT[ev.ability as ProjectileKind] ?? BY_ABILITY[ev.ability] ?? STEEL;
    const weight = Math.min(1, 0.35 + ev.amount / 500);
    const count = ev.broken ? 26 : 8 + Math.round(10 * weight);
    for (let i = 0; i < count; i++) {
      // Round the rim: across the face of the shield, and a little on past it.
      const a = fx.rand(0, Math.PI * 2);
      const across = this.v1.copy(side).multiplyScalar(Math.cos(a)).setY(Math.sin(a) * 0.8);
      const from = this.v2.copy(p).addScaledVector(out, 0.15).addScaledVector(across, fx.rand(0.25, 0.45));
      fx.glow.spawn({ pos: from, vel: across.multiplyScalar(fx.rand(4, 8)).addScaledVector(out, fx.rand(1, 4)), life: fx.rand(0.18, 0.35), size: [fx.rand(0.035, 0.07), 0.01], color: palette.hot, colorEnd: palette.cool, gravity: 6, drag: 2.5 });
    }
    fx.flashLight(this.v2.copy(p).addScaledVector(out, -0.3), palette.light, 10 + 14 * weight, 0.16);
    if (!ev.broken) return;
    // Splinters and iron flung out ahead, and dust where it was.
    const ahead = this.v2.copy(p).addScaledVector(out, 0.5);
    for (let i = 0; i < 22; i++) {
      fx.paint.spawn({ pos: ahead, vel: this.v1.copy(out).multiplyScalar(fx.rand(3, 8)).add(new THREE.Vector3(side.x * fx.rand(-4, 4), fx.rand(0.5, 4), side.z * fx.rand(-4, 4))), life: fx.rand(0.5, 0.9), size: [fx.rand(0.05, 0.1), 0.04], color: i % 3 === 0 ? IRON : SPLINTER, gravity: 15, drag: 1 });
    }
    this.puff(this.v2.copy(p).addScaledVector(out, 1.6), DUST, DUST_END, 5, [0.4, 1.2], 0.35, 0.8);
    fx.flashLight(ahead, STEEL.light, 30, 0.25);
  }

  /** A warrior's shield seen broken: it bursts into splinters and chips of iron, both ways, with dust at its foot. */
  private shieldShattered(pos: THREE.Vector3, yaw: number, halfWidth: number, halfHeight: number, color: RGB): void {
    const { fx } = this;
    const across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    for (let i = 0; i < 30; i++) {
      const at = this.v2.copy(pos).addScaledVector(across, fx.rand(-1, 1) * halfWidth).setY(pos.y + fx.rand(-1, 1) * halfHeight);
      const way = fx.rand(0, 1) < 0.5 ? -1 : 1;
      fx.paint.spawn({ pos: at, vel: this.v1.copy(facing).multiplyScalar(way * fx.rand(2, 6)).addScaledVector(across, fx.rand(-2, 2)).setY(fx.rand(1, 4)), life: fx.rand(0.6, 1.1), size: [fx.rand(0.08, 0.18), 0.06], color: i % 3 === 0 ? IRON : SPLINTER, gravity: 14, drag: 0.8 });
    }
    this.sparks(pos, null, STEEL, 18, 8, 0.16, 9);
    this.flash(pos, color, 2.2, 0.25);
    const foot = this.v3.copy(pos).setY(pos.y - halfHeight + 0.2);
    this.puff(foot, DUST, DUST_END, 6, [0.5, 1.5], 0.4, halfWidth);
    fx.flashLight(pos, STEEL.light, 36, 0.3);
  }

  /**
   * A charge runs into someone: a hard ring of dust and a burst of grit where it struck, and they are thrown, dust
   * torn off them as they fly. Struck themselves, the player sees only the dust.
   */
  private rammed(sim: WorldView, ev: Extract<SimEvent, { type: 'damage' }>): void {
    const { fx } = this;
    const target = sim.unit(ev.target);
    if (!target) return;
    this.flung.set(ev.target, 0);
    const source = sim.unit(ev.source);
    const p = tv(ev.pos);
    const into = this.v3.set(target.pos.x - (source?.pos.x ?? p.x), 0, target.pos.z - (source?.pos.z ?? p.z));
    if (into.lengthSq() < 1e-6) into.set(0, 0, 1);
    into.normalize();
    const feet = new THREE.Vector3(target.pos.x, target.pos.y + 0.15, target.pos.z);
    this.wave(feet, 2.6, EARTH.paintHot, 0.4, 0.8, true);
    this.puff(feet, DUST, DUST_END, 8, [0.5, 1.6], 0.45, 1.2);
    const me = this.host.me();
    if (target === me) return;
    // The player's own charge strikes an arm's length from their eye: grit and sparks thrown on ahead, no light to fill the view.
    const own = source === me;
    if (!own) {
      this.ring(p, into, 1.1, EARTH.paintHot, 0.24);
      this.flash(p, EARTH.hot, 1.5, 0.16);
    }
    this.sparks(p, into, STEEL, 12, own ? 6 : 8, own ? 0.08 : 0.14, 9);
    this.scraps(p, into, [0.42, 0.36, 0.3], 8, 6, 0.1);
    fx.flashLight(p, EARTH.light, 26, 0.22);
  }

  /**
   * A Dirge of Dusk falls on every foe it strikes, wherever they stand: a narrow shaft of the day's-end light comes
   * down on them with motes falling through it, and rings out at their feet. Struck themselves, the player sees only
   * the ring at their feet; the dusk at the edges of their sight is the feel's.
   */
  private duskFalls(sim: WorldView, target: number): void {
    const unit = sim.unit(target);
    if (!unit || !this.seen(sim, unit)) return;
    const { fx } = this;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y + 0.1, unit.pos.z);
    this.wave(feet, 1.9, GLOAM.paintHot, 0.6, 0.85, true);
    if (unit === this.host.me()) return;
    this.pillar(feet, 0.5, 12, GLOAM.paintMid, 0.9, 0.45);
    for (let i = 0; i < 14; i++) {
      const a = fx.rand(0, Math.PI * 2), r = fx.rand(0, 0.6);
      fx.glow.spawn({ pos: this.v2.set(feet.x + Math.cos(a) * r, feet.y + fx.rand(3, 7), feet.z + Math.sin(a) * r), vel: this.v1.set(0, -fx.rand(5, 9), 0), life: fx.rand(0.45, 0.8), size: [0.16, 0.02], color: GLOAM.hot, colorEnd: GLOAM.cool, drag: 0.6 });
    }
    const chest = this.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.6, unit.pos.z);
    this.flash(chest, GLOAM.hot, 1.6, 0.3);
    fx.flashLight(chest, GLOAM.light, 24, 0.35);
  }

  /** Hundred Knives reaches a foe: steel strikes them from her side, high and low, in sprays of sparks. */
  private knivesStrike(sim: WorldView, ev: Extract<SimEvent, { type: 'damage' }>): void {
    const target = sim.unit(ev.target);
    if (!target || target === this.host.me() || !this.seen(sim, target)) return;
    const source = sim.unit(ev.source);
    const into = new THREE.Vector3(target.pos.x - (source?.pos.x ?? target.pos.x), 0, target.pos.z - (source?.pos.z ?? target.pos.z + 1));
    if (into.lengthSq() < 1e-6) into.set(0, 0, 1);
    into.normalize();
    // Struck on the side that faces her.
    const face = new THREE.Vector3(target.pos.x - into.x * target.radius, 0, target.pos.z - into.z * target.radius);
    for (const up of [0.35, 0.55, 0.75]) {
      const at = this.v3.set(face.x + this.fx.rand(-0.15, 0.15), target.pos.y + target.height * up, face.z + this.fx.rand(-0.15, 0.15));
      this.sparks(at, into, STEEL, 5, 7, 0.11, 9);
    }
    const chest = this.v3.set(face.x, target.pos.y + target.height * 0.55, face.z);
    this.flash(chest, DUSK.hot, 0.9, 0.14);
    this.fx.flashLight(chest, DUSK.light, 18, 0.2);
  }

  /** A Riftcleave catches someone on its line: the ground breaks up under them in a burst of dust and stone. */
  private riftCaught(sim: WorldView, target: number): void {
    const unit = sim.unit(target);
    if (!unit || !this.seen(sim, unit)) return;
    const feet = new THREE.Vector3(unit.pos.x, unit.pos.y + 0.15, unit.pos.z);
    this.wave(feet, 2.2, EARTH.paintHot, 0.4, 0.8, true);
    this.puff(feet, DUST, DUST_END, 8, [0.6, 1.8], 0.45, 1.4);
    if (unit === this.host.me()) return;
    this.scraps(feet, UP, [0.42, 0.36, 0.3], 12, 7, 0.16);
    this.sparks(this.v3.set(unit.pos.x, unit.pos.y + unit.height * 0.5, unit.pos.z), UP, EARTH, 10, 6, 0.14, 6);
    this.shell(unit, EARTH.mid, 0.45, 0.2);
  }

  /**
   * Pale Acre draws life up out of whoever stands on it and back to the necromancer: motes lift off them, and a
   * draught of green runs from them to him. Into his own eye it ends low, at his hands.
   */
  private draught(sim: WorldView, owner: number, victim: number): void {
    const body = sim.unit(victim), hand = sim.unit(owner);
    const me = this.host.me();
    if (!body || body === me || !this.seen(sim, body)) return;
    const { fx } = this;
    this.motes(body, GRAVE.hot, GRAVE.mid, 5, 0.18);
    if (!hand) return;
    const own = hand === me;
    const to = new THREE.Vector3(hand.pos.x, hand.pos.y + hand.height * (own ? 0.45 : 0.6), hand.pos.z);
    for (let i = 0; i < 4; i++) {
      const from = this.v2.set(body.pos.x + fx.rand(-0.3, 0.3), body.pos.y + fx.rand(0.6, body.height * 0.9), body.pos.z + fx.rand(-0.3, 0.3));
      const life = fx.rand(0.6, 0.85);
      fx.glow.spawn({ pos: from, vel: this.v1.copy(to).sub(from).divideScalar(life), life, size: [own ? 0.17 : 0.24, 0.06], color: GRAVE.hot, colorEnd: GRAVE.mid });
    }
  }

  private stormCalled(pos: THREE.Vector3, team: number): void {
    const { fx } = this;
    const top = new THREE.Vector3(pos.x, pos.y + SHAMAN.thunderhead.height, pos.z);
    const sky = new THREE.Vector3(pos.x + fx.rand(-3, 3), pos.y + 34, pos.z + fx.rand(-3, 3));
    this.lightning(sky, top.clone(), STORM, 0.16, 0.45, false, 1.3);
    this.lightning(sky.clone(), top.clone(), STORM, 0.06, 0.35, false, 1.8);
    // Up close the light is drawn thinner and softer, or whoever stands by the totem sees nothing but white.
    const me = this.host.me();
    const far = Math.min(1, Math.max(0, (Math.hypot(pos.x - me.pos.x, pos.z - me.pos.z) - 4) / 16));
    this.flash(top, STORM.hot, 1.4 + 3 * far, 0.3);
    this.pillar(pos, 0.3 + 0.9 * far, 16, STORM.paintHot, 0.5, 0.16 + 0.4 * far);
    this.wave(pos, SHAMAN.thunderhead.auraRadius, this.rim(STORM, team), 0.6, 0.8, true);
    this.wave(pos, 4, [1.2, 1.3, 1.5], 0.35, 0.6, true);
    this.scraps(this.v3.set(pos.x, pos.y + 0.2, pos.z), UP, [0.36, 0.3, 0.24], 14, 7, 0.16);
    fx.flashLight(this.v3.set(pos.x, pos.y + 4, pos.z), STORM.light, 120, 0.5);
  }

  /** A dome whose time is up lets go of its light: motes lift off all over it. */
  private domeLifts(zone: ZoneView): void {
    const { fx } = this;
    for (let i = 0; i < 40; i++) {
      const a = fx.rand(0, Math.PI * 2), up = Math.acos(fx.rand(0.05, 1));
      const r = zone.radius;
      fx.glow.spawn({ pos: this.v2.set(zone.pos.x + Math.cos(a) * Math.sin(up) * r, zone.pos.y + Math.cos(up) * r, zone.pos.z + Math.sin(a) * Math.sin(up) * r), vel: this.v1.set(0, fx.rand(0.8, 2), 0), life: fx.rand(0.6, 1.1), size: [0.16, 0.02], color: zone.palette.hot, colorEnd: zone.palette.cool, drag: 0.6 });
    }
  }

  /** A row of tall crystals, as wide and as high as the wall they are. All the ice in the game is one material. */
  private iceWall(halfWidth: number, halfHeight: number, yaw: number): THREE.Object3D {
    const { fx } = this;
    const wall = new THREE.Group();
    wall.rotation.y = yaw;
    const crystal = (x: number, z: number, tall: number, wide: number, lean: number): void => {
      const shard = new THREE.Mesh(fx.shardGeo, fx.iceMat);
      shard.position.set(x, -0.05, z);
      shard.rotation.set(fx.rand(-0.08, 0.08), fx.rand(0, 6), lean);
      shard.scale.set(wide, tall, wide);
      shard.castShadow = true;
      wall.add(shard);
    };
    const count = Math.max(5, Math.round(halfWidth * 2 / 0.55));
    for (let i = 0; i < count; i++) {
      const x = -halfWidth + ((i + 0.5) / count) * halfWidth * 2 + fx.rand(-0.08, 0.08);
      // Tallest in the middle, lower toward the ends, with lesser ones grown against each foot.
      const crown = 1 - 0.3 * Math.pow(Math.abs(x) / halfWidth, 2);
      crystal(x, fx.rand(-0.06, 0.06), halfHeight * 2 * crown * fx.rand(0.86, 1.04), fx.rand(1.7, 2.3), fx.rand(-0.1, 0.1));
      crystal(x + fx.rand(-0.2, 0.2), fx.rand(0.18, 0.3), halfHeight * fx.rand(0.5, 0.9), fx.rand(1, 1.4), fx.rand(-0.25, 0.25));
      crystal(x + fx.rand(-0.2, 0.2), -fx.rand(0.18, 0.3), halfHeight * fx.rand(0.4, 0.8), fx.rand(0.9, 1.3), fx.rand(-0.25, 0.25));
    }
    fx.scene.add(wall);
    return wall;
  }

  private dropBarrier(id: number): void {
    const view = this.barriers.get(id);
    if (!view) return;
    this.fx.scene.remove(view.mesh);
    (view.mesh.material as THREE.Material).dispose();
    // The shield's shape and pictures belong to the model it was copied from, so only the copy and its own paint go.
    if (view.prop) this.fx.scene.remove(view.prop);
    for (const paint of view.propPaint) paint.dispose();
    if (view.cracks) {
      this.fx.scene.remove(view.cracks);
      (view.cracks.material as THREE.Material).dispose();
    }
    this.barriers.delete(id);
  }

  private summoned(ev: Extract<SimEvent, { type: 'summon' }>): void {
    const { fx } = this;
    const pos = tv(ev.pos);
    const totem = BY_TOTEM[ev.kind];
    let aura: GroundSheet | null = null;
    if (totem) {
      aura = new GroundSheet(fx.drawnMat(auraMap(), this.rim(totem.palette, ev.team), 0.75, true));
      aura.drape(pos, totem.reach, this.level, 0.06);
      fx.scene.add(aura.mesh);
      // It is driven into the ground.
      const great = ev.kind === 'deepwellTotem';
      this.wave(pos, great ? 4.5 : 2.2, totem.palette.paintHot, great ? 0.55 : 0.4, 0.9, true);
      if (great) this.pillar(pos, 0.9, 9, totem.palette.paintHot, 0.8);
      this.puff(pos, DUST, DUST_END, 5, [0.4, 1.3], 0.45, 1.2);
      this.sparks(this.v3.set(pos.x, pos.y + 0.3, pos.z), UP, totem.palette, 12, 6, 0.15, 6);
      fx.flashLight(this.v3.set(pos.x, pos.y + 1, pos.z), totem.palette.light, 30, 0.3);
    } else {
      // The dead claw their way up.
      const big = ev.kind === 'ossuaryGiant';
      this.puff(pos, [0.35, 0.3, 0.25], [0.55, 0.5, 0.44], big ? 10 : 4, big ? [0.9, 2.8] : [0.4, 1.3], 0.5, 1.4);
      this.scraps(this.v3.set(pos.x, pos.y + 0.2, pos.z), UP, [0.36, 0.28, 0.2], big ? 16 : 6, big ? 7 : 4, big ? 0.2 : 0.12);
      this.wave(pos, big ? 3.5 : 1.3, GRAVE.paintMid, 0.5, 0.8, true);
      this.flash(this.v3.set(pos.x, pos.y + 0.5, pos.z), GRAVE.hot, big ? 3.5 : 1.4, 0.3);
      if (big) fx.flashLight(this.v3, GRAVE.light, 60, 0.4);
    }
    this.summons.set(ev.unit, { kind: ev.kind, team: ev.team, pos, aura, age: 0, ending: -1 });
  }

  private dropSummon(id: number): void {
    const view = this.summons.get(id);
    if (!view) return;
    if (view.aura) {
      this.fx.scene.remove(view.aura.mesh);
      view.aura.dispose();
    }
    this.summons.delete(id);
  }

  private dropLanding(unitId: number): void {
    const sheet = this.landings.get(unitId);
    if (!sheet) return;
    this.fx.scene.remove(sheet.mesh);
    sheet.dispose();
    this.landings.delete(unitId);
  }

  private startChannel(unitId: number, target: number, palette: Palette, outward: boolean): void {
    this.endChannel(unitId);
    const { fx } = this;
    const { material, length } = beamMaterial(palette.paintMid, palette.paintHot, 0.6);
    const beam = new THREE.Mesh(fx.beamGeo, material);
    beam.onBeforeRender = tickLight;
    const knot = fx.sprite(palette.hot, 0.9);
    fx.scene.add(beam, knot);
    this.channels.set(unitId, { target, beam, length, knot, palette, outward, a: new THREE.Vector3(), b: new THREE.Vector3(), age: 0, swell: 0 });
  }

  private endChannel(unitId: number): void {
    const channel = this.channels.get(unitId);
    if (!channel) return;
    this.fx.scene.remove(channel.beam, channel.knot);
    (channel.beam.material as THREE.Material).dispose();
    channel.knot.material.dispose();
    this.channels.delete(unitId);
  }

  // -------------------------------------------------------------- frames

  /** Takes everything out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.shots.keys()]) this.dropShot(id);
    while (this.lodged.length > 0) this.dropLodged(0);
    this.smoulders.clear();
    this.pierced.clear();
    this.cleansed.length = 0;
    for (const id of [...this.zones.keys()]) this.dropZone(id);
    for (const id of [...this.barriers.keys()]) this.dropBarrier(id);
    for (const id of [...this.summons.keys()]) this.dropSummon(id);
    for (const id of [...this.channels.keys()]) this.endChannel(id);
    for (const id of [...this.landings.keys()]) this.dropLanding(id);
    for (const id of [...this.sweeps.keys()]) this.endSweep(id);
    for (const id of [...this.flames.keys()]) this.endFlame(id);
    for (const id of [...this.hammers.keys()]) this.dropHammer(id);
    for (const id of [...this.warnings.keys()]) this.dropWarning(id);
    this.riders.clear();
    this.gales.clear();
    this.flung.clear();
    this.myShield = 0;
    this.ways.clear();
    if (this.door) this.door.closed = true;
    this.door = null;
    this.veiled.clear();
    this.anchored.clear();
    for (const mark of this.marks.values()) {
      mark.removeFromParent();
      mark.material.dispose();
    }
    this.marks.clear();
  }

  /** Builds the shaders of the solid things made here ahead of their first use. */
  prewarm(): void {
    this.fx.warm(() => {
      this.roots(new THREE.Vector3(0, -200, 0), 0, 2, 0.5);
      this.lightning(new THREE.Vector3(0, -200, 0), new THREE.Vector3(0, -200, 2), STORM);
      // The bone of a Ribcage and the stems of a Briar Patch.
      const samples: THREE.Mesh[] = [this.boneMat, this.briarMat].map((mat) => new THREE.Mesh(this.rootGeo, mat));
      // The wall of light of a Radiant Rebuff, whose brightness is written into its own corners.
      const lit = new THREE.PlaneGeometry(1, 1);
      lit.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
      lit.userData.own = true;
      const light = this.fx.flatMat(SUN.paintMid, 0, true);
      light.vertexColors = true;
      samples.push(new THREE.Mesh(lit, light));
      // Holy fire, body and heart: a picture, with its strength written into its own corners.
      const burning = new THREE.PlaneGeometry(1, 1);
      burning.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
      burning.userData.own = true;
      for (const heart of [false, true]) {
        const flame = this.holyMat(heart, 0);
        flame.side = THREE.DoubleSide;
        samples.push(new THREE.Mesh(burning, flame));
      }
      // The Aegis, brightest at its edge.
      samples.push(new THREE.Mesh(this.domeGeo, domeMat(this.fx, SUN.paintMid)));
      // The glow inside a Kilnbreath.
      // Both are kept for good once drawn, so their code is never let go between one cast and the next.
      samples.push(new THREE.Mesh(this.fx.beamGeo, keptJetMaterial()));
      // A wall of light.
      samples.push(new THREE.Mesh(this.fx.planeGeo, keptWallLight()));
      // A shaft, a shell and a beam of light: three's own material with lines added, so built once for every cast after.
      samples.push(new THREE.Mesh(this.pillarGeo, shaftMaterial(SUN.paintMid, 0).material), new THREE.Mesh(this.fx.ballGeo, shellMaterial(SUN.paintMid, 0)));
      samples.push(new THREE.Mesh(this.fx.beamGeo, beamMaterial(SUN.paintMid, SUN.paintHot, 0).material));
      for (const sample of samples) sample.position.set(0, -200, 0);
      this.fx.addTransient(samples, 0.1, () => undefined);
    });
  }

  update(sim: WorldView, alpha: number, dt: number, time: number): void {
    const { fx } = this;
    const me = this.host.me();
    fx.eye.set(me.pos.x, me.alive ? me.pos.y + me.height * 0.9 : -999, me.pos.z);
    // Holy fire climbs: its picture slides up whatever carries it, the pale heart of it faster than the body.
    holyFireMap().offset.y = -((time * 1.5) % 1);
    holyFireMap(true).offset.y = -((time * 2.3) % 1);

    if (this.lodged.length > 0) this.updateLodged(sim, alpha, dt);
    if (this.smoulders.size > 0) this.updateSmoulders(sim, dt);
    // Shots in flight.
    if (this.shots.size > 0) {
      const live = new Map<number, Projectile>();
      for (const p of sim.projectiles) live.set(p.id, p);
      for (const [id, shot] of this.shots) {
        const p = live.get(id);
        if (!p) {
          this.dropShot(id);
          continue;
        }
        shot.age += dt;
        const settle = Math.max(0, 1 - shot.age / 0.12);
        const at = shot.group.position.set(
          p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha,
          p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha,
          p.prevPos.z + (p.pos.z - p.prevPos.z) * alpha,
        ).addScaledVector(shot.offset, settle * settle);
        const way = this.v1.set(p.pos.x - p.prevPos.x, p.pos.y - p.prevPos.y, p.pos.z - p.prevPos.z);
        if (way.lengthSq() < 1e-8) way.set(p.dir.x, p.dir.y, p.dir.z);
        shot.group.lookAt(this.v2.copy(at).add(way));
        shot.group.scale.setScalar(shot.own ? 0.1 + 0.9 * Math.min(1, shot.age / 0.18) : 0.4 + 0.6 * Math.min(1, shot.age / 0.1));
        if (shot.spin) shot.spin.rotation.x += dt * 17;
        const palette = BY_SHOT[shot.kind];
        const bright = BRIGHT_SHOTS.has(shot.kind);
        // A hatchet is small and very fast, so it is followed by the line of sparks it leaves. So is a long thorn.
        const quick = shot.kind === 'hatchet' || shot.kind === 'longthorn';
        const steps = shot.age > 0.03 ? (bright ? 3 : quick ? 4 : 1) : 0;
        for (let i = 0; i < steps; i++) {
          this.v2.copy(shot.last).lerp(at, (i + 1) / steps);
          fx.glow.spawn({ pos: this.v2, vel: fx.randomDir(this.v3).multiplyScalar(shot.kind === 'skyfork' ? 2.2 : quick ? 0.25 : 0.6), life: fx.rand(0.12, bright ? 0.3 : 0.2), size: [bright ? 0.16 : quick ? 0.1 : 0.08, 0.02], color: quick ? palette.hot : palette.mid, colorEnd: palette.cool, drag: 2 });
        }
        if (shot.kind === 'lingeringCinder' && Math.random() < dt * 40) {
          fx.glow.spawn({ pos: at, vel: this.v3.set(fx.rand(-0.4, 0.4), -1.2, fx.rand(-0.4, 0.4)), life: fx.rand(0.3, 0.5), size: [0.13, 0.02], color: FIRE.hot, colorEnd: FIRE.cool, gravity: 7 });
        }
        if (shot.kind === 'corpseCandle' && Math.random() < dt * 40) {
          // A flame, so what it sheds climbs.
          fx.glow.spawn({ pos: at, vel: this.v3.set(fx.rand(-0.3, 0.3), 1.1, fx.rand(-0.3, 0.3)), life: fx.rand(0.3, 0.5), size: [0.15, 0.02], color: GRAVE.hot, colorEnd: GRAVE.cool, gravity: -3 });
        }
        if ((shot.kind === 'venomBlade' || shot.kind === 'giftBlade' || shot.kind === 'hemlockFlask') && Math.random() < dt * 30) {
          fx.paint.spawn({ pos: at, vel: this.v3.set(0, -0.5, 0), life: 0.5, size: [0.07, 0.03], color: VENOM.paintMid, gravity: 9 });
        }
        if (shot.arc) this.arcLaid(shot.arc, this.arcTail(sim, shot, at, this.a3), at, shot.own ? 0.045 : 0.06, dt, shot.own);
        shot.last.copy(at);
      }
    }

    // A Galeleap's wake: wind streaming off him as he rides the gust, until he lands or it is long gone.
    for (const [id, age] of this.gales) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive || age > 2.5) {
        this.gales.delete(id);
        continue;
      }
      this.gales.set(id, age + dt);
      if (unit.grounded || age > 1.4 || unit === me || Math.random() > dt * 40) continue;
      this.fog({ pos: this.v2.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.v1.set(-unit.vel.x * 0.15, -unit.vel.y * 0.1, -unit.vel.z * 0.15), life: fx.rand(0.4, 0.7), size: [0.4, 1.2], color: [0.88, 0.94, 1], colorEnd: [0.96, 0.98, 1], alpha: 0.3, drag: 2 });
      if (Math.random() < 0.5) fx.glow.spawn({ pos: this.v2, vel: this.v1.set(-unit.vel.x * 0.3, 0, -unit.vel.z * 0.3), life: 0.35, size: [0.18, 0.02], color: [1.1, 1.25, 1.5], colorEnd: STORM.cool, drag: 2 });
    }

    // Thrown by a charge: dust torn off them while they fly.
    for (const [id, age] of this.flung) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive || age > 1.2 || (age > 0.15 && unit.grounded)) {
        this.flung.delete(id);
        continue;
      }
      this.flung.set(id, age + dt);
      if (unit === me || Math.random() > dt * 30) continue;
      this.fog({ pos: this.v2.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.1, unit.height * 0.8), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.v1.set(-unit.vel.x * 0.12, 0.3, -unit.vel.z * 0.12), life: fx.rand(0.4, 0.7), size: [0.4, 1.2], color: DUST, colorEnd: DUST_END, alpha: 0.4, drag: 2 });
    }

    // Circles on the ground.
    for (const [id, zone] of this.zones) {
      zone.age += dt;
      let fade = 1;
      if (zone.ending >= 0) {
        zone.ending += dt;
        fade = 1 - zone.ending / FADE;
        if (fade <= 0) {
          this.dropZone(id);
          continue;
        }
      }
      if (CARRIED.has(zone.kind) && zone.ending < 0) {
        // A circle that is carried goes where its bearer goes. It slides with them, and is laid over the
        // ground afresh each time they have gone a stride, so it still follows steps and slopes.
        const live = sim.zones.find((z) => z.id === id);
        if (live) {
          zone.pos.set(live.pos.x, live.pos.y, live.pos.z);
          if (zone.pos.distanceToSquared(zone.laid) > 1) {
            zone.fill.drape(zone.pos, zone.radius, this.level, 0.06);
            zone.sigil.like(zone.fill);
            zone.laid.copy(zone.pos);
          } else {
            zone.fill.mesh.position.copy(zone.pos);
            zone.sigil.mesh.position.copy(zone.pos);
          }
        }
      }
      const grow = Math.min(1, zone.age / 0.25);
      const beat = 0.85 + Math.sin(time * 5 + id) * 0.15;
      if (zone.growth.length > 0) {
        // Briars come up fast and go back down as the patch ends.
        const up = (1 - Math.pow(1 - Math.min(1, zone.age / 0.3), 3)) * fade;
        for (const stem of zone.growth) stem.scale.set(stem.userData.w, Math.max(0.001, stem.userData.h * up), stem.userData.w);
      }
      zone.sigil.picture(1 - Math.pow(1 - grow, 3), zone.age * 0.35);
      zone.fill.picture(1 - Math.pow(1 - grow, 3));
      // Whoever stands inside a circle sees it by its edge and its sign, not as a glow over everything.
      const away = Math.hypot(me.pos.x - zone.pos.x, me.pos.z - zone.pos.z);
      const inside = away < zone.radius + 0.5 ? 0.4 : 1;
      zone.sigil.material.opacity = 0.9 * fade * beat;
      zone.fill.material.opacity = 0.34 * fade * inside;
      if (zone.dome) {
        // The Aegis comes down fast from above her and settles, flaring as it closes; a blow glancing off flares it again.
        zone.rippled += dt;
        zone.flare = Math.max(0, zone.flare - dt * 2.6);
        const close = Math.min(1, zone.age / 0.3);
        const settle = 1 + Math.sin(close * Math.PI) * 0.06 * (1 - close);
        zone.dome.scale.setScalar(zone.radius * (0.2 + 0.8 * (1 - Math.pow(1 - close, 3))) * settle);
        // Close beside the dome, its shell fills the view, all of it seen near edge on: it is drawn fainter the
        // nearer the eye is to it, so whoever stands at its edge, friend or foe, still sees the fight through it.
        const near = inside < 1 ? inside : 0.45 + 0.55 * Math.min(1, (away - zone.radius) / DOME_NEAR);
        (zone.dome.material as THREE.MeshBasicMaterial).opacity = (0.24 * (0.8 + beat * 0.3) * grow + zone.flare * 0.36) * fade * near;
      }
    }

    // Shields and walls.
    for (const [id, view] of this.barriers) {
      view.age += dt;
      view.struck = Math.max(0, view.struck - dt * 5);
      let fade = 1;
      if (view.ending >= 0) {
        view.ending += dt;
        // A wall of light takes a moment longer to go, as it breaks up into light from its crest down.
        fade = 1 - view.ending / (view.light ? 0.45 : 0.25);
        if (fade <= 0) {
          this.dropBarrier(id);
          continue;
        }
      }
      view.light?.age(dt);
      const barrier = sim.barriers.find((b) => b.id === id);
      const health = barrier ? barrier.hp / barrier.maxHp : 1;
      const wall = WALLS.has(view.kind);
      // A wall rises from its foot; a shield is simply there.
      const up = wall ? 1 - Math.pow(1 - Math.min(1, view.age / 0.22), 3) : 1;
      if (barrier) {
        view.mesh.position.set(barrier.pos.x, barrier.pos.y - view.halfHeight * (1 - up), barrier.pos.z);
        view.mesh.rotation.y = barrier.yaw;
      }
      view.mesh.scale.set(view.halfWidth, view.halfHeight * Math.max(0.01, up), 1);
      if (view.kind === 'rollingDawn' && barrier && view.ending < 0 && Math.random() < dt * 22) {
        // A wall on the move throws light off its foot as it goes.
        const across = fx.rand(-1, 1) * view.halfWidth;
        fx.glow.spawn({ pos: this.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y - view.halfHeight + 0.1, barrier.pos.z - Math.sin(barrier.yaw) * across), vel: this.v1.set(fx.rand(-0.5, 0.5), fx.rand(1, 3), fx.rand(-0.5, 0.5)), life: fx.rand(0.3, 0.6), size: [0.16, 0.02], color: SUN.hot, colorEnd: SUN.cool, drag: 1 });
      }
      if (view.kind === 'lightwall' && barrier && view.ending < 0 && Math.random() < dt * 10) {
        // Motes of its light drift up off its foot, so it is plainly alive.
        const across = fx.rand(-0.9, 0.9) * view.halfWidth;
        fx.glow.spawn({ pos: this.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y - view.halfHeight + 0.1, barrier.pos.z - Math.sin(barrier.yaw) * across), vel: this.v1.set(fx.rand(-0.15, 0.15), fx.rand(0.6, 1.4), fx.rand(-0.15, 0.15)), life: fx.rand(0.8, 1.4), size: [0.1, 0.02], color: view.color, colorEnd: view.color, drag: 0.3 });
      }
      if (view.kind === 'curtainOfDay' && barrier && view.ending < 0 && Math.random() < dt * 30) {
        // Light climbs off the foot of the Curtain all along it, so its line is plain even from right behind it.
        const across = fx.rand(-1, 1) * view.halfWidth;
        fx.glow.spawn({ pos: this.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y - view.halfHeight + 0.05, barrier.pos.z - Math.sin(barrier.yaw) * across), vel: this.v1.set(0, fx.rand(1.2, 2.6), 0), life: fx.rand(0.7, 1.3), size: [0.16, 0.02], color: SUN.hot, colorEnd: SUN.cool, drag: 0.4 });
      }
      if (view.prop && view.kind === 'rimewall') {
        // Ice grows up out of the ground, and melts back into it at the end.
        const rise = 1 - Math.pow(1 - Math.min(1, view.age / 0.3), 3);
        view.prop.position.set(view.mesh.position.x, view.mesh.position.y - view.halfHeight, view.mesh.position.z);
        view.prop.scale.set(1, Math.max(0.001, rise * fade), 1);
        if (Math.random() < dt * 6) {
          const across = fx.rand(-1, 1) * view.halfWidth;
          this.fog({ pos: this.v2.set(view.mesh.position.x + Math.cos(view.mesh.rotation.y) * across, view.mesh.position.y - view.halfHeight + 0.3, view.mesh.position.z - Math.sin(view.mesh.rotation.y) * across), vel: this.v1.set(0, fx.rand(0.2, 0.6), 0), life: fx.rand(0.8, 1.3), size: [0.4, 1.1], color: [0.8, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.22, drag: 1.5 });
        }
      } else if (view.prop) {
        // It comes down hard into the ground, and when its time is up it sinks out of sight.
        const drop = Math.pow(1 - Math.min(1, view.age / 0.12), 2) * 0.9;
        const sink = view.ending >= 0 ? (1 - fade) * view.halfHeight * 2 : 0;
        view.prop.position.set(view.mesh.position.x, view.mesh.position.y - view.halfHeight - 0.2 + drop - sink, view.mesh.position.z);
        // Struck, it shudders.
        view.prop.rotation.x = Math.sin(time * 70) * view.struck * 0.03;
      }
      // Seen from close by, a wall or a shield thins, so whoever shelters behind it can still see to fight.
      const eye = this.host.me().pos;
      const away = Math.hypot(view.mesh.position.x - eye.x, view.mesh.position.z - eye.z);
      // The Curtain of Day is so wide that from behind it, it is the whole view: it thins further, and from further off.
      const near = view.kind === 'curtainOfDay' ? 0.26 + 0.74 * Math.min(1, Math.max(0, (away - 3) / 12)) : 0.3 + 0.7 * Math.min(1, Math.max(0, (away - 2.5) / 9));
      // The planted shield itself is solid from across the yard, and half seen through from right behind it.
      // Light is mixed before it is made ready for the eye, so a dark thing must stay mostly there to look half there.
      for (const paint of view.propPaint) paint.opacity = 0.84 + 0.16 * Math.min(1, Math.max(0, (away - 2.5) / 4));
      const base = (wall ? 0.5 : view.kind === 'rimewall' ? 0.2 : view.prop ? 0.26 : 0.4) * near;
      // A wall of light worn past half shows it: cracks of light spread over it, it stutters, and it sheds its light.
      const worn = wall ? Math.min(1, Math.max(0, (0.6 - health) / 0.5)) : 0;
      const stutter = 1 - worn * 0.3 * Math.max(0, Math.sin(time * 29 + id * 3) * Math.sin(time * 17.3 + id));
      const flicker = stutter * (0.92 + Math.sin(time * 6 + id) * 0.08);
      if (view.light) {
        // Its blows show as rings running over it, so the whole of it only brightens a little with each.
        view.light.frame(view.halfWidth * 2, view.mesh.scale.y * 2, Math.min(1, (base * (0.45 + 0.55 * health) + view.struck * 0.25) * flicker), time + id * 7, fade, 1 - Math.min(1, Math.max(0, (away - 3) / 4)));
      } else {
        (view.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (base * (0.45 + 0.55 * health) + view.struck * 0.5) * fade * flicker);
      }
      if (view.cracks) {
        view.cracks.position.copy(view.mesh.position);
        view.cracks.rotation.y = view.mesh.rotation.y;
        view.cracks.scale.set(view.halfWidth * view.cracks.userData.flip, view.mesh.scale.y, 1);
        // From right behind her own wall they are only a hint, so she can still see to fight through it.
        const seen = Math.min(1, Math.max(0.12, (away - 3) / 6));
        (view.cracks.material as THREE.MeshBasicMaterial).opacity = Math.min(1, worn * seen * (0.85 * stutter + view.struck * 0.3) * fade);
        if (worn > 0 && barrier && view.ending < 0 && Math.random() < dt * (4 + 26 * worn)) {
          const across = fx.rand(-1, 1) * view.halfWidth;
          const at = this.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y + fx.rand(-0.6, 1) * view.halfHeight, barrier.pos.z - Math.sin(barrier.yaw) * across);
          fx.glow.spawn({ pos: at, vel: this.v1.set(fx.rand(-0.3, 0.3), fx.rand(-0.5, 0.3), fx.rand(-0.3, 0.3)), life: fx.rand(0.5, 0.9), size: [0.12, 0.02], color: SUN.hot, colorEnd: SUN.cool, gravity: 5, drag: 0.6 });
        }
      }
    }

    // Totems' circles, and where the dead last stood.
    for (const [id, view] of this.summons) {
      view.age += dt;
      const unit = sim.unit(id);
      if (unit && view.ending < 0) view.pos.set(unit.pos.x, unit.pos.y, unit.pos.z);
      if (view.ending >= 0 || !unit) {
        view.ending = Math.max(0, view.ending) + dt;
        if (view.ending >= FADE) {
          this.dropSummon(id);
          continue;
        }
      }
      if (view.aura) {
        const grow = 1 - Math.pow(1 - Math.min(1, view.age / 0.3), 3);
        view.aura.picture(grow, view.age * 0.12);
        view.aura.material.opacity = 0.75 * (view.ending >= 0 ? 1 - view.ending / FADE : 1) * (0.8 + Math.sin(time * 3 + id) * 0.2);
      }
    }

    // A drain runs from its victim back to the necromancer's hand.
    for (const [caster, channel] of this.channels) {
      const from = sim.unit(channel.target), to = sim.unit(caster);
      if (!from || !to || !from.alive || !to.alive) {
        this.endChannel(caster);
        continue;
      }
      const b = this.muzzle(sim, caster, channel.b);
      const a = this.cut(b, this.lowered(channel.a.copy(tv(sim.center(from)))));
      channel.age += dt;
      channel.swell = Math.max(0, channel.swell - dt * 6);
      // A drain lunges out of the hand to take hold, in less than a tenth of a second.
      const reach = channel.outward ? 1 : Math.min(1, channel.age / 0.09);
      const near = channel.outward ? a : this.v2.lerpVectors(b, a, reach);
      const length = near.distanceTo(b);
      // A drain is drawn thin at its victim and thick at the hand it feeds. A leash is the other way about.
      channel.beam.position.copy(channel.outward ? b : near);
      channel.beam.lookAt(channel.outward ? a : b);
      // A leash of lightning is a thin steady line: its bites are drawn as they land. A drain swells with each draught,
      // a little at the caster's own hand, where it is near the eye.
      const throb = (channel.outward ? 0.05 : 0.09) * (1 + Math.sin(time * 26) * 0.25) * (1 + channel.swell * (to === me ? 0.35 : 1.3));
      channel.beam.scale.set(throb, throb, Math.max(0.01, length));
      channel.length.value = length;
      channel.knot.position.copy(near);
      channel.knot.scale.setScalar(0.8 + Math.sin(time * 19) * 0.15);
      channel.knot.material.opacity = this.clear(a);
      const dir = this.v1.copy(b).sub(a).normalize();
      if (channel.outward) dir.negate();
      for (let i = 0; i < 2; i++) {
        fx.glow.spawn({ pos: this.v2.lerpVectors(a, b, channel.outward ? fx.rand(0.3, 1) : fx.rand(0, 0.7)).add(fx.randomDir(this.v3).multiplyScalar(0.12)), vel: this.v3.copy(dir).multiplyScalar(fx.rand(6, 12)), life: fx.rand(0.15, 0.3), size: [0.13, 0.02], color: channel.palette.hot, colorEnd: channel.palette.cool });
      }
    }

    // A Kilnbreath pours from the staff along the pyromancer's aim for as long as it is held: a jet that widens
    // as it goes, made of flames that grow as they fly.
    for (const [caster, flame] of this.flames) {
      const unit = sim.unit(caster);
      if (!unit || !unit.alive) {
        this.endFlame(caster);
        continue;
      }
      flame.age += dt;
      const K = PYROMANCER.kilnbreath;
      const mine = unit === me;
      const eye = sim.eye(unit), dir = sim.aim(unit);
      const reach = sim.shotReach(unit.team, eye, dir, K.range).distance;
      const from = this.muzzle(sim, caster, new THREE.Vector3());
      const to = this.cut(from, new THREE.Vector3(eye.x + dir.x * reach, eye.y + dir.y * reach, eye.z + dir.z * reach));
      const way = new THREE.Vector3().copy(to).sub(from);
      const length = Math.max(0.01, way.length());
      way.divideScalar(length);
      const open = Math.min(1, flame.age / 0.14);
      const wide = (K.startRadius + length * K.spread) * 0.5;
      flame.core.position.copy(from);
      flame.core.lookAt(to);
      flame.core.scale.set(wide * open, wide * open, length * open);
      const sheath = (flame.core.material as THREE.ShaderMaterial).uniforms;
      sheath.jetTime!.value = time;
      sheath.jetStrength!.value = ((mine ? 0.1 : 0.2) + Math.sin(time * 37) * 0.04) * 2.4;
      // Flames, at an even rate however long the frame was. They are painted, not only lit, so that the jet
      // keeps its shape and its colour against a bright day: pale at the mouth, orange in the body, dark red
      // where it gives out. They leave fast and slow as they go, so the stream bends when the hand turns.
      flame.owed += dt * 250;
      const DRAG = 0.5;
      while (flame.owed >= 1) {
        flame.owed -= 1;
        const speed = fx.rand(19, 25);
        // How long one takes to cover the whole length while it slows.
        const whole = -Math.log(Math.max(0.05, 1 - (length * DRAG) / speed)) / DRAG;
        const off = fx.randomDir(this.v3).multiplyScalar(K.spread * fx.rand(0, 1) * speed);
        const end = (0.3 + length * 0.1) * fx.rand(0.75, 1.2) * (mine ? 0.85 : 1);
        fx.fire.spawn({
          pos: this.v2.copy(from).addScaledVector(fx.randomDir(this.v1), K.startRadius * 0.2),
          vel: this.v1.copy(way).multiplyScalar(speed).add(off),
          life: whole * open * fx.rand(0.8, 1.08),
          size: [0.1, end],
          color: FIRE.paintHot,
          colorEnd: FIRE.paintCool,
          gravity: -2.5,
          drag: DRAG,
          alpha: mine ? 0.8 : 0.9,
        });
        // The white heart of it, close to the mouth.
        if (Math.random() < 0.4) {
          fx.glow.spawn({
            pos: this.v2.copy(from),
            vel: this.v1.copy(way).multiplyScalar(speed).addScaledVector(off, 0.5),
            life: whole * open * fx.rand(0.2, 0.34),
            size: [0.1, 0.3 + length * 0.03],
            color: [1.5, 0.95, 0.3],
            colorEnd: FIRE.mid,
            drag: DRAG,
          });
        }
      }
      // Smoke where it gives out.
      if (open >= 1 && Math.random() < dt * 14) {
        fx.mist.spawn({ pos: this.v2.copy(to).addScaledVector(way, -0.6), vel: fx.randomDir(this.v1).multiplyScalar(1.2).setY(fx.rand(1.5, 3)), life: fx.rand(0.6, 1), size: [0.6, 1.8], color: SMOKE, colorEnd: SMOKE_END, alpha: 0.3, drag: 1 });
      }
      // Where it meets something solid it splashes and curls back.
      if (reach < K.range - 0.3 && Math.random() < dt * 60) {
        fx.fire.spawn({ pos: to, vel: fx.randomDir(this.v1).multiplyScalar(fx.rand(2, 6)).setY(fx.rand(1, 5)), life: fx.rand(0.25, 0.5), size: [0.5, 0.08], color: FIRE.paintMid, colorEnd: FIRE.paintCool, gravity: -2, drag: 1.5, alpha: 0.9 });
      }
    }

    // The templar's hammers of light, falling.
    for (const [id, hammer] of this.hammers) {
      hammer.age += dt;
      this.hammerPlaced(hammer, sim);
      // One that never lands, because whoever called it has left the match, is cleared soon after it was due.
      if (hammer.age > hammer.delay + 0.5) this.dropHammer(id);
    }

    // A Reproach burns from the scepter along the cleric's aim for as long as it is held.
    for (const [caster, sweep] of this.sweeps) {
      const unit = sim.unit(caster);
      if (!unit || !unit.alive) {
        this.endSweep(caster);
        continue;
      }
      sweep.age += dt;
      const eye = sim.eye(unit), dir = sim.aim(unit);
      let reach = sim.shotReach(unit.team, eye, dir, sweep.range).distance;
      if (sweep.stops) {
        // It ends on the first enemy in its way, as the rules have it.
        for (const t of sim.units) {
          if (!t.alive || t.removed || sim.isPhased(t) || !sim.isEnemy(unit, t)) continue;
          const d = rayCapsule(eye, dir, { x: t.pos.x, y: t.pos.y + t.radius, z: t.pos.z }, { x: t.pos.x, y: t.pos.y + t.height - t.radius, z: t.pos.z }, t.radius + CLERIC.reproach.beamRadius);
          if (d >= 0 && d < reach) reach = d;
        }
      }
      const from = this.muzzle(sim, caster, new THREE.Vector3());
      const to = this.cut(from, new THREE.Vector3(eye.x + dir.x * reach, eye.y + dir.y * reach, eye.z + dir.z * reach));
      const length = from.distanceTo(to);
      const open = Math.min(1, sweep.age / 0.08) * (1 + Math.sin(time * 34) * 0.12);
      sweep.beam.position.copy(from);
      sweep.beam.lookAt(to);
      sweep.beam.scale.set(sweep.radius * open, sweep.radius * open, Math.max(0.01, length));
      sweep.length.value = length;
      sweep.knot.position.copy(to);
      sweep.knot.scale.setScalar(1.1 + Math.sin(time * 23) * 0.2);
      sweep.knot.material.opacity = this.clear(to);
      const way = this.v1.copy(to).sub(from).normalize();
      for (let i = 0; i < 3; i++) {
        const share = fx.rand(0.15, 1);
        fx.glow.spawn({ pos: this.v2.lerpVectors(from, to, share).add(fx.randomDir(this.v3).multiplyScalar(sweep.radius * 0.65 * share)), vel: this.v3.copy(way).multiplyScalar(fx.rand(3, 9)).setY(way.y * 6 + fx.rand(0.5, 2)), life: fx.rand(0.15, 0.35), size: [0.18, 0.02], color: sweep.palette.hot, colorEnd: sweep.palette.cool, drag: 2 });
      }
    }

    // Marks where something is about to strike, and whatever is falling on them.
    for (const [id, warning] of this.warnings) {
      warning.age += dt;
      const t = Math.min(1, warning.age / warning.delay);
      warning.fill.picture(t);
      warning.edge.picture(1, time * 0.8);
      warning.edge.material.opacity = 0.75 + Math.sin(time * 14) * 0.2;
      if (warning.falling) {
        warning.falling.position.lerpVectors(warning.from, warning.to, t * t);
        warning.falling.lookAt(warning.to);
        // A tail of fire behind it, and smoke torn off it.
        for (let n = Math.floor(dt * 70 + Math.random()); n > 0; n--) fx.glow.spawn({ pos: warning.falling.position, vel: fx.randomDir(this.v1).multiplyScalar(0.8), life: fx.rand(0.25, 0.45), size: [0.34, 0.03], color: FIRE.hot, colorEnd: FIRE.cool, drag: 2 });
        if (Math.random() < dt * 14) this.fog({ pos: warning.falling.position, vel: fx.randomDir(this.v1).multiplyScalar(0.4), life: fx.rand(0.5, 0.8), size: [0.4, 1.1], color: [0.22, 0.18, 0.16], colorEnd: [0.4, 0.36, 0.33], alpha: 0.35, drag: 1.5 });
      }
      // A strike that never lands, because whoever called it has left the match, is cleared soon after it was due.
      if (warning.age > warning.delay + 0.5) this.dropWarning(id);
    }

    // The rogue's mark hangs over its victim's head.
    for (const [id, mark] of this.marks) {
      const unit = sim.unit(id);
      mark.visible = unit !== undefined && unit.alive && this.seen(sim, unit);
      if (unit) mark.position.set(unit.pos.x, unit.pos.y + unit.height + 0.75 + Math.sin(time * 3) * 0.05, unit.pos.z);
      mark.material.opacity = 0.8 + Math.sin(time * 7) * 0.2;
    }

    // A landing circle turns while the warrior is in the air, and is cleared if the leap never lands.
    for (const [id, sheet] of this.landings) {
      const unit = sim.unit(id);
      if (!unit || !unit.alive || (unit.grounded && !unit.hero?.airLock)) {
        this.dropLanding(id);
        continue;
      }
      sheet.picture(1, time * 1.5);
      sheet.material.opacity = 0.7 + Math.sin(time * 10) * 0.15;
    }

    // The pyromancer's lance gathering at the staff.
    for (const unit of sim.units) {
      const h = unit.hero;
      if (h && unit.alive && h.heroId === 'pyromancer' && h.charging) fx.chargeTick(this.muzzle(sim, unit.id, this.v3), h.charge, dt);
    }

    // What trails from bodies in motion and from lingering spells, a few times a second.
    this.drip += dt;
    if (this.drip < 0.045) return;
    this.drip = 0;
    for (const unit of sim.units) {
      if (!unit.alive) continue;
      const h = unit.hero;
      if (sim.isStealthed(unit)) {
        // Friends can see a hidden rogue by a few motes of dusk. Enemies see nothing at all.
        if (!sim.isEnemy(me, unit) && unit !== me) this.motes(unit, DUSK.mid, DUSK.cool, 1, 0.1);
        continue;
      }
      const feet = this.v2.set(unit.pos.x, unit.pos.y + 0.15, unit.pos.z);
      if (h?.dash) {
        const body = this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z);
        switch (h.dash.ability) {
          case 'bullRush':
          case 'breakthrough':
            this.fog({ pos: feet, vel: this.v1.set(fx.rand(-1, 1), fx.rand(0.5, 1.5), fx.rand(-1, 1)), life: fx.rand(0.5, 0.8), size: [0.5, 1.5], color: DUST, colorEnd: DUST_END, alpha: 0.45, drag: 2 });
            // The glints off him are drawn round his body, which for the player is round their own eye.
            if (unit !== me) fx.glow.spawn({ pos: body, vel: this.v1.set(-unit.vel.x * 0.2, 0.5, -unit.vel.z * 0.2), life: 0.3, size: [0.16, 0.02], color: STEEL.mid, colorEnd: STEEL.cool });
            break;
          case 'gildedWake':
            for (let i = 0; i < 3; i++) fx.glow.spawn({ pos: this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.v1.set(0, 0.6, 0), life: fx.rand(0.25, 0.45), size: [0.3, 0.03], color: SUN.hot, colorEnd: SUN.cool });
            break;
          case 'coldPassage':
            // He is mist for the length of it.
            for (let i = 0; i < 2; i++) this.fog({ pos: this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.v1.set(fx.rand(-0.4, 0.4), fx.rand(0.1, 0.7), fx.rand(-0.4, 0.4)), life: fx.rand(0.5, 0.9), size: [0.5, 1.4], color: [0.55, 0.7, 0.66], colorEnd: [0.8, 0.9, 0.88], alpha: 0.4, drag: 1.5 });
            fx.glow.spawn({ pos: body, vel: this.v1.set(0, 0.8, 0), life: 0.5, size: [0.16, 0.02], color: GRAVE.mid, colorEnd: GRAVE.cool });
            break;
          case 'runThrough':
            // A streak of dusk where she went through.
            for (let i = 0; i < 3; i++) fx.glow.spawn({ pos: this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z), vel: this.v1.set(-unit.vel.x * 0.1, fx.rand(-0.2, 0.4), -unit.vel.z * 0.1), life: fx.rand(0.25, 0.45), size: [0.26, 0.03], color: DUSK.hot, colorEnd: DUSK.cool });
            break;
          case 'loneWing':
          case 'wingedVow':
            for (let i = 0; i < 2; i++) fx.glow.spawn({ pos: this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z), vel: this.v1.set(fx.rand(-0.6, 0.6), fx.rand(-0.2, 0.6), fx.rand(-0.6, 0.6)), life: fx.rand(0.35, 0.6), size: [0.26, 0.03], color: DAWN.hot, colorEnd: DAWN.cool });
            fx.paint.spawn({ pos: body, vel: this.v1.set(fx.rand(-1, 1), fx.rand(-0.5, 0.5), fx.rand(-1, 1)), life: 0.8, size: [0.12, 0.05], color: [1.0, 0.98, 0.9], gravity: 2, drag: 2 });
            break;
          default:
            break;
        }
      } else if (h?.airLock) {
        if (h.heroId === 'shaman') this.fog({ pos: feet, vel: this.v1.set(fx.rand(-0.5, 0.5), -1, fx.rand(-0.5, 0.5)), life: 0.45, size: [0.35, 1.1], color: [0.85, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.3, drag: 2 });
        else if (h.heroId === 'warrior') this.fog({ pos: feet, vel: this.v1.set(0, -0.5, 0), life: 0.5, size: [0.4, 1.2], color: DUST, colorEnd: DUST_END, alpha: 0.35, drag: 2 });
        else if (h.heroId === 'druid') fx.paint.spawn({ pos: feet, vel: this.v1.set(fx.rand(-1, 1), fx.rand(0, 1), fx.rand(-1, 1)), life: 0.6, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 5, drag: 2 });
      }
      if (h?.stance === 'mist' && unit !== me) {
        for (let i = 0; i < 2; i++) this.fog({ pos: this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.v1.set(fx.rand(-0.4, 0.4), fx.rand(0.1, 0.7), fx.rand(-0.4, 0.4)), life: fx.rand(0.5, 0.9), size: [0.5, 1.3], color: [0.4, 0.58, 0.46], colorEnd: [0.66, 0.78, 0.7], alpha: 0.42, drag: 1.5 });
        fx.glow.spawn({ pos: this.v3.set(unit.pos.x, unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z), vel: this.v1.set(0, 0.8, 0), life: 0.5, size: [0.14, 0.02], color: GRAVE.mid, colorEnd: GRAVE.cool });
      }
      if (h?.stance === 'barrow') {
        // Where he sleeps: a low mound that breathes grave-light.
        const a = fx.rand(0, Math.PI * 2), r = fx.rand(0, 0.7);
        fx.glow.spawn({ pos: this.v3.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + 0.1, unit.pos.z + Math.sin(a) * r), vel: this.v1.set(0, fx.rand(0.5, 1.3), 0), life: fx.rand(0.5, 0.8), size: [0.16, 0.02], color: GRAVE.hot, colorEnd: GRAVE.cool });
        if (Math.random() < 0.5) this.fog({ pos: this.v3.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + 0.2, unit.pos.z + Math.sin(a) * r), vel: this.v1.set(0, fx.rand(0.2, 0.5), 0), life: fx.rand(0.6, 1), size: [0.5, 1.2], color: [0.45, 0.4, 0.33], colorEnd: [0.66, 0.62, 0.55], alpha: 0.3, drag: 1.5 });
      }
      if (h?.ultLocked && h.heroId === 'shaman') {
        // The storm he carries: cloud turning over his head, with light in it.
        const a = fx.rand(0, Math.PI * 2), r = fx.rand(0.2, 1.1);
        const top = unit.pos.y + unit.height + 0.75;
        this.fog({ pos: this.v3.set(unit.pos.x + Math.cos(a) * r, top + fx.rand(-0.1, 0.25), unit.pos.z + Math.sin(a) * r), vel: this.v1.set(-Math.sin(a) * 1.4, fx.rand(-0.1, 0.2), Math.cos(a) * 1.4), life: fx.rand(0.5, 0.8), size: [0.7, 1.3], color: [0.5, 0.56, 0.74], colorEnd: [0.74, 0.79, 0.92], alpha: 0.4, drag: 1 });
        if (Math.random() < 0.3) fx.glow.spawn({ pos: this.v3.set(unit.pos.x + Math.cos(a) * r, top, unit.pos.z + Math.sin(a) * r), vel: this.v1.set(0, -1, 0), life: 0.2, size: [0.3, 0.05], color: STORM.hot, colorEnd: STORM.mid });
      }
      for (const effect of unit.effects) {
        if (effect.kind === 'dot' && effect.ability === 'bleed') {
          // Bleeding: red drops that fall.
          if (Math.random() < 0.6) fx.paint.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.25, 0.25), unit.pos.y + fx.rand(0.6, unit.height * 0.8), unit.pos.z + fx.rand(-0.25, 0.25)), vel: this.v1.set(fx.rand(-0.4, 0.4), -0.4, fx.rand(-0.4, 0.4)), life: 0.5, size: [0.08, 0.04], color: BLOOD.paintMid, gravity: 10 });
        } else if (effect.kind === 'brittle') {
          // Brittle: pale chips keep flaking off them.
          for (let i = 0; i < 2; i++) fx.paint.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.35, 0.35), unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z + fx.rand(-0.35, 0.35)), vel: this.v1.set(fx.rand(-0.5, 0.5), 0.2, fx.rand(-0.5, 0.5)), life: 0.6, size: [0.11, 0.04], color: [0.92, 0.95, 0.88], gravity: 6 });
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.35, 0.35), unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z + fx.rand(-0.35, 0.35)), vel: this.v1.set(0, -0.6, 0), life: 0.45, size: [0.2, 0.03], color: [1.3, 1.5, 1.3], colorEnd: GRAVE.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'gildedWake' && Math.hypot(unit.vel.x, unit.vel.z) > 2 && unit.grounded) {
          // Gilded Wake: gold comes off quick heels.
          fx.glow.spawn({ pos: feet, vel: this.v1.set(-unit.vel.x * 0.12, fx.rand(0.6, 1.5), -unit.vel.z * 0.12), life: fx.rand(0.3, 0.5), size: [0.16, 0.02], color: SUN.hot, colorEnd: SUN.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'bloodUp' && unit !== me) {
          // Blood Up: she burns red for as long as it lasts.
          for (let i = 0; i < 2; i++) fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.35, 0.35), unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z + fx.rand(-0.35, 0.35)), vel: this.v1.set(-unit.vel.x * 0.1, fx.rand(0.5, 1.3), -unit.vel.z * 0.1), life: 0.45, size: [0.22, 0.03], color: BLOOD.hot, colorEnd: BLOOD.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'cloudstride') {
          // Cloudstride: he runs on a little cloud of his own.
          this.fog({ pos: feet, vel: this.v1.set(-unit.vel.x * 0.1 + fx.rand(-0.3, 0.3), fx.rand(-0.1, 0.4), -unit.vel.z * 0.1 + fx.rand(-0.3, 0.3)), life: fx.rand(0.35, 0.6), size: [0.4, 1], color: [0.88, 0.93, 1], colorEnd: [0.97, 0.99, 1], alpha: 0.32, drag: 2 });
        } else if (effect.kind === 'guard' && effect.ability === 'anoint' && unit !== me) {
          // Anointed: dawn-light climbs off them the whole time.
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.4, 0.4), unit.pos.y + fx.rand(0.1, unit.height), unit.pos.z + fx.rand(-0.4, 0.4)), vel: this.v1.set(0, fx.rand(0.9, 1.8), 0), life: 0.55, size: [0.15, 0.02], color: DAWN.hot, colorEnd: DAWN.cool });
        } else if (effect.kind === 'guard' && effect.ability === 'denkeeper' && unit !== me && Math.random() < 0.4) {
          // Under the Denkeeper's guard: a leaf or two turning about them.
          fx.paint.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.5, 0.5), unit.pos.y + fx.rand(0.4, unit.height), unit.pos.z + fx.rand(-0.5, 0.5)), vel: this.v1.set(fx.rand(-0.8, 0.8), fx.rand(0.2, 0.8), fx.rand(-0.8, 0.8)), life: 0.7, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 2, drag: 2 });
        } else if (effect.kind === 'hot' && effect.ability === 'keptFlame' && unit !== me) {
          // A Kept Flame: one small flame riding over their head.
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.05, 0.05), unit.pos.y + unit.height + 0.3, unit.pos.z + fx.rand(-0.05, 0.05)), vel: this.v1.set(0, fx.rand(0.5, 0.9), 0), life: 0.3, size: [0.22, 0.03], color: DAWN.cool, colorEnd: DAWN.mid });
        } else if (effect.kind === 'dot' && effect.ability === 'lingeringCinder') {
          // Burning: flames climb off whoever stands in the fire.
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.1, unit.height * 0.7), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.v1.set(0, fx.rand(1.2, 2.4), 0), life: 0.45, size: [0.2, 0.03], color: FIRE.hot, colorEnd: FIRE.cool });
        } else if (effect.kind === 'dot' && Math.random() < 0.4) {
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.3, 0.3), unit.pos.y + fx.rand(0.5, unit.height), unit.pos.z + fx.rand(-0.3, 0.3)), vel: this.v1.set(0, fx.rand(0.5, 1.2), 0), life: 0.6, size: [0.13, 0.03], color: VENOM.mid, colorEnd: VENOM.cool });
        } else if (effect.kind === 'steady' && unit !== me) {
          // Unbroken, Suncrowned: a slow climb of gold about them for as long as nothing can hold them. Rootfast: of green.
          const tint = effect.ability === 'rootfast' ? LEAF : SUN;
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.4, 0.4), unit.pos.y + fx.rand(0.1, unit.height), unit.pos.z + fx.rand(-0.4, 0.4)), vel: this.v1.set(0, fx.rand(0.8, 1.6), 0), life: 0.55, size: [0.14, 0.02], color: tint.hot, colorEnd: tint.cool });
        } else if (effect.kind === 'guard' && effect.ability === 'ironhide' && unit !== me && Math.random() < 0.6) {
          // Ironhide: grey glints off the iron.
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.45, 0.45), unit.pos.y + fx.rand(0.3, unit.height), unit.pos.z + fx.rand(-0.45, 0.45)), vel: this.v1.set(0, fx.rand(0.1, 0.5), 0), life: 0.3, size: [0.1, 0.02], color: [1.1, 1.15, 1.3], colorEnd: STEEL.cool });
        } else if (effect.kind === 'haste' && effect.ability === 'marchingRoar' && Math.hypot(unit.vel.x, unit.vel.z) > 2 && unit.grounded) {
          // Marching Roar: dust kicked up behind quick feet.
          this.fog({ pos: feet, vel: this.v1.set(-unit.vel.x * 0.15, fx.rand(0.3, 0.8), -unit.vel.z * 0.15), life: fx.rand(0.35, 0.55), size: [0.3, 0.9], color: DUST, colorEnd: DUST_END, alpha: 0.3, drag: 2 });
        } else if (effect.kind === 'immune' && Math.random() < 0.5) {
          fx.glow.spawn({ pos: this.v3.set(unit.pos.x + fx.rand(-0.4, 0.4), unit.pos.y + fx.rand(0.2, unit.height), unit.pos.z + fx.rand(-0.4, 0.4)), vel: this.v1.set(0, fx.rand(0.6, 1.4), 0), life: 0.5, size: [0.12, 0.02], color: SUN.hot, colorEnd: SUN.cool });
        }
      }
    }
    // Rising light inside a blessed circle.
    for (const zone of this.zones.values()) {
      if (zone.ending >= 0) continue;
      if (zone.kind === 'cinderPatch' || zone.kind === 'emberTrail') {
        // A trail is many small fires side by side: each is drawn as flames, painted in the shape of flames so that
        // the row reads as fire from across the yard, with a few sparks. A wide patch of burning ground glows instead.
        const trail = zone.kind === 'emberTrail';
        if (trail) {
          // They die down over the last half second, so the fire is seen to be going out before it stops burning.
          const left = PYROMANCER.emberstep.trailDuration - zone.age;
          const strength = Math.min(1, Math.max(0.25, left / 0.5));
          for (let i = 0; i < 2; i++) {
            if (Math.random() > 0.62 * strength) continue;
            const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.85;
            const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
            this.flame(x, fx.ground(x, z, zone.pos.y), z, fx.rand(0.55, 1.05) * (0.6 + 0.4 * strength), fx.rand(0.32, 0.55), fx.rand(1.2, 2.6));
          }
        }
        for (let i = 0, flames = trail ? 1 : 5; i < flames; i++) {
          if (trail && Math.random() < 0.5) continue;
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.92;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          fx.glow.spawn({ pos: this.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.08, z), vel: this.v1.set(fx.rand(-0.3, 0.3), fx.rand(1.4, 3.2), fx.rand(-0.3, 0.3)), life: fx.rand(0.3, 0.55), size: trail ? [fx.rand(0.08, 0.14), 0.02] : [fx.rand(0.22, 0.4), 0.03], color: FIRE.hot, colorEnd: FIRE.cool, drag: 1 });
        }
        if (Math.random() < (trail ? 0.08 : 0.35)) {
          const a = fx.rand(0, Math.PI * 2), r = fx.rand(0, zone.radius * 0.7);
          this.fog({ pos: this.v3.set(zone.pos.x + Math.cos(a) * r, zone.pos.y + 0.6, zone.pos.z + Math.sin(a) * r), vel: this.v1.set(0, fx.rand(0.8, 1.6), 0), life: fx.rand(0.7, 1.1), size: [0.4, 1.2], color: [0.3, 0.26, 0.24], colorEnd: [0.5, 0.46, 0.42], alpha: 0.22, drag: 1 });
        }
        continue;
      }
      if (zone.kind === 'hemlockCloud' || zone.kind === 'paleAcre') {
        // A cloud that hangs at chest height, or a pale mist that creeps along the ground.
        const cloud = zone.kind === 'hemlockCloud';
        {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius * 0.9;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          // Thin enough that whoever stands in it can still be seen and fought.
          this.fog({
            pos: this.v3.set(x, fx.ground(x, z, zone.pos.y) + (cloud ? fx.rand(0.2, 1.2) : 0.25), z),
            vel: this.v1.set(fx.rand(-0.4, 0.4), cloud ? fx.rand(0, 0.3) : 0.05, fx.rand(-0.4, 0.4)),
            life: fx.rand(0.8, 1.3),
            size: cloud ? [0.8, 1.7] : [0.8, 1.6],
            color: cloud ? [0.42, 0.68, 0.2] : [0.62, 0.74, 0.62],
            colorEnd: cloud ? [0.62, 0.8, 0.42] : [0.82, 0.88, 0.8],
            alpha: cloud ? 0.24 : 0.2,
            drag: 1,
          });
        }
        if (cloud) continue;
      }
      if (zone.kind === 'caltrops') {
        // Iron on the ground: it only glints.
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
        fx.glow.spawn({ pos: this.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.08, z), vel: this.v1.set(0, 0.05, 0), life: fx.rand(0.25, 0.45), size: [0.13, 0.04], color: [1.3, 1.3, 1.5], colorEnd: DUSK.mid });
        continue;
      }
      if (zone.kind === 'briarPatch') {
        // The briars are there to be seen. Now and then a leaf comes loose.
        if (Math.random() < 0.35) {
          const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
          const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
          fx.paint.spawn({ pos: this.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.5, z), vel: this.v1.set(fx.rand(-0.6, 0.6), fx.rand(0.4, 1), fx.rand(-0.6, 0.6)), life: 0.8, size: [0.1, 0.05], color: LEAF.paintMid, gravity: 3, drag: 2 });
        }
        continue;
      }
      // Scouring Light is the one circle of the templar's that only hurts, so it burns faster and whiter.
      const scouring = zone.kind === 'scouringLight';
      for (let i = 0; i < (scouring ? 4 : 2); i++) {
        const a = fx.rand(0, Math.PI * 2), r = Math.sqrt(fx.rand(0, 1)) * zone.radius;
        const x = zone.pos.x + Math.cos(a) * r, z = zone.pos.z + Math.sin(a) * r;
        fx.glow.spawn({ pos: this.v3.set(x, fx.ground(x, z, zone.pos.y) + 0.1, z), vel: this.v1.set(0, scouring ? fx.rand(2, 4.5) : fx.rand(0.8, 2), 0), life: scouring ? fx.rand(0.3, 0.55) : fx.rand(0.6, 1.1), size: [0.14, 0.02], color: scouring ? WHITE : zone.palette.hot, colorEnd: zone.palette.cool });
      }
    }
  }
}
