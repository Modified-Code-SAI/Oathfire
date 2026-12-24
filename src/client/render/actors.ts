// Everyone else in a match: the other nine heroes with their weapons, the druid's
// beast forms, the necromancer's skeletons and the shaman's totems.
//
// The rules say where each unit is and what it just did; this turns that into a body
// that runs, turns, casts, flinches, falls and gets up again. Friends carry a cool light
// on their edges and foes a red one, so the two can be told apart at a glance.

import * as THREE from 'three';
import { CLIMB, HERO_DATA, type HeroId, LIFT, NECROMANCER, SHAMAN, formOf, formsOf } from '../../sim/data';
import { running } from '../../sim/modes/homeRun';
import { EMOTES, type EmoteId } from '../../sim/emotes';
import type { SimEvent, SummonKind, Unit } from '../../sim/types';
import { emoteMove } from '../emotes/emotes';
import type { Seat, Sitting } from '../match/session';
import type { WorldView } from '../world';
import type { CallId } from '../../sim/calls';
import { callMoveOf } from './callMoves';
import { CAST_MOVES, castOf } from './castMoves';
import { type Body, hasPbrMaps, heldItem, loadClips, loadFile, loadHands, sharpenMaps } from './heroModel';
import { ownSurface } from './heroSurface';
import { warmShaders } from './keepShaders';
import { ARMS_WORN } from './heldArms';
import { armsMetalOf } from './heroMetal';
import { type Ground as FootGround, groundUnder } from '../audio/ground';
import { treadOf } from '../feel/gait';
import { type Ground, REACH } from './footIk';
import { ContactShade } from './contactShade';
import { Daze } from './daze';
import { PullUp } from './pullUp';
import { Thrown } from './thrown';
import { Drop } from './drop';
import { BLOW, blowStrength } from './blow';
import { type Shot, recoilOf } from './recoil';
import { heftOf } from '../feel/heft';
import { Dropped, type Under } from './dropped';
import { woundOf } from './idleLife';
import { hipsToward } from './hips';
import { siteFor } from './site';
import { SLOPE, gradeAlong, slopeLean } from './slope';
import { SwingTrail } from './swingTrail';
import { Beast, Biped, type BipedOptions, type Skin, setSkinTime } from './rig';
import { glowSprite } from './viewmodel';
import { HERO_COLORS } from '../hud/icons';
import { eyeInside, turnGap } from '../num';
import { fallFacing, fallTurned } from './fallAway';
import { shieldBlow } from './shieldBlow';
import { TEAM_COLORS } from '../teamColors';
import { orderHero } from './xray';

/** How bright a team mate's outline through walls is, at its edges. */
const FRIEND_OUTLINE = 0.9;

/**
 * The light on the edge of a friend's body and a foe's, at full strength, and the share of it kept on a body
 * near the eye (see `Skin.setRim`): far off a hero is small and the light is what tells friend from foe, but up
 * close the body is plain to see, and the light at full strength would drown its armour in the team's colour.
 */
const FRIEND_RIM = 0.46;
const FOE_RIM = 1.25;
const RIM_KEPT_NEAR = 0.34;
/** Player's own hero in Over-the-Shoulder: crisp heroic accent without washing out close-up back armor PBR. */
const OWN_RIM = 0.38;
const OWN_RIM_NEAR = 0.65;

interface Carry {
  right?: string;
  left?: string;
  holdRight: boolean;
  holdLeft: boolean;
  /** What the body does as its main attack leaves: a thrust of the staff, an overhand hurl, a knife flicked from either hand. */
  primary: 'thrust' | 'hurl' | 'flick';
}

/** A hero's hands with fingers for their body (see `BipedOptions.hands`): closed on whatever they carry. Null where they will not load. */
export const heroHands = async (hero: HeroId, body: Body): Promise<BipedOptions['hands']> => {
  // The same hands as their own view shows: armoured where the body is armoured to the wrist.
  const worn = ARMS_WORN[hero]?.[body] ?? body;
  const file = await loadHands(hero, worn);
  return file ? { file, holds: { r: CARRY[hero].right !== undefined, l: CARRY[hero].left !== undefined }, metal: armsMetalOf(hero, `hands_${worn}`) } : null;
};

/** What each hero carries, and in which hand. */
export const CARRY: Record<HeroId, Carry> = {
  warrior: { right: 'axe', left: 'shield', holdRight: true, holdLeft: true, primary: 'hurl' },
  templar: { right: 'mace', holdRight: true, holdLeft: false, primary: 'hurl' },
  pyromancer: { right: 'staff', holdRight: true, holdLeft: false, primary: 'thrust' },
  necromancer: { right: 'scepter', holdRight: true, holdLeft: false, primary: 'thrust' },
  rogue: { right: 'knife', left: 'knife', holdRight: false, holdLeft: false, primary: 'flick' },
  druid: { right: 'staff', holdRight: true, holdLeft: false, primary: 'thrust' },
  cleric: { right: 'scepter', holdRight: true, holdLeft: false, primary: 'thrust' },
  shaman: { right: 'fork', holdRight: true, holdLeft: false, primary: 'thrust' },
};

const SUMMON_FILES: Record<SummonKind, string> = {
  thrall: 'heroes/necromancer/thrall.glb',
  ossuaryGiant: 'heroes/necromancer/giant.glb',
  wellspringTotem: 'heroes/shaman/totem_water.glb',
  graniteTotem: 'heroes/shaman/totem_stone.glb',
  thunderheadTotem: 'heroes/shaman/totem_storm.glb',
  // The other forms reuse the models there are.
  rusher: 'heroes/necromancer/thrall.glb',
  boneThane: 'heroes/necromancer/thrall.glb',
  tideThrall: 'heroes/necromancer/thrall.glb',
  springTotem: 'heroes/shaman/totem_water.glb',
  mireTotem: 'heroes/shaman/totem_stone.glb',
  shudderstoneTotem: 'heroes/shaman/totem_stone.glb',
  deepwellTotem: 'heroes/shaman/totem_water.glb',
};
/** What each hero can call up. */
const CALLED_BY: Partial<Record<HeroId, SummonKind[]>> = {
  necromancer: ['thrall', 'ossuaryGiant', 'rusher', 'boneThane', 'tideThrall'],
  shaman: ['wellspringTotem', 'graniteTotem', 'thunderheadTotem', 'springTotem', 'mireTotem', 'shudderstoneTotem', 'deepwellTotem'],
};
const TOTEM_GLOW: Partial<Record<SummonKind, [number, number, number]>> = {
  wellspringTotem: [0.25, 0.95, 0.85],
  graniteTotem: [1.0, 0.62, 0.2],
  thunderheadTotem: [0.55, 0.6, 1.4],
  springTotem: [0.25, 0.95, 0.85],
  mireTotem: [0.62, 0.8, 0.28],
  shudderstoneTotem: [0.95, 0.72, 0.42],
  deepwellTotem: [0.3, 1.1, 1.0],
};
/**
 * How the skeletons strike: how fast a blow is played (a skeleton strikes every 0.8 s; the giant smashes more
 * slowly), and how heavy they are, for how much of the body goes into a blow and how far a blow rocks them (heft.ts).
 */
const SKELETON = { swingPace: 1.1, smashPace: 0.8, heft: 1, giantHeft: 1.6 };

/** The skeletons, which walk. Everything else called up is a totem, which stands. */
const WALKERS: ReadonlySet<SummonKind> = new Set(['thrall', 'ossuaryGiant', 'rusher', 'boneThane', 'tideThrall']);
/** How tall each model is as it was made. One that stands in for a taller or shorter thing is drawn to that thing's height. */
const MADE_TALL: Partial<Record<SummonKind, number>> = {
  rusher: NECROMANCER.raiseThralls.height,
  boneThane: NECROMANCER.raiseThralls.height,
  tideThrall: NECROMANCER.raiseThralls.height,
  springTotem: SHAMAN.wellspringTotem.height,
  mireTotem: SHAMAN.graniteTotem.height,
  shudderstoneTotem: SHAMAN.graniteTotem.height,
  deepwellTotem: SHAMAN.wellspringTotem.height,
};

const turnToward = (from: number, to: number, share: number): number => from + turnGap(from, to) * share;

/**
 * How far the upper body may turn from where the feet point before they step round after it, in radians, and how
 * fast they step round, in radians a second.
 */
/** What a hero does, or has done to them, that ends an emote they are making. */
const ENDS_EMOTE: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>([
  'fire', 'cast', 'burst', 'melee', 'ray', 'arc', 'beam', 'frostRing', 'channelStart', 'chargeStart', 'stance', 'teleport',
  'ultTargetStart', 'meteorCall', 'summon', 'jump', 'climb', 'lift', 'knock', 'stun', 'frozen', 'death',
]);
/** Seconds after an ability's move begins in which anything more the same press says does not begin it again. */
const CAST_ECHO = 0.15;

/**
 * Standing, how far (radians) the eyes may turn from where the feet point before the feet step round after them, and
 * how fast they go round: at least `FEET_TURN` radians a second, and faster for a wide turn, `FEET_CATCH` times the
 * gap a second, so that the waist is never twisted round for long. Each step takes footIk.ts `TURN_STEP.time`.
 */
const FEET_LAG = 0.95;
const FEET_TURN = 5.5;
const FEET_CATCH = 3.5;
/**
 * Coming to a stop out of a run: having gone (eased over about `ease`⁻¹ seconds) faster than `from` metres a second,
 * the feet plant and step into the stance one after the other (footIk.ts `Feet.settle`), and the legs go over to
 * standing in about `fade` seconds instead of gliding across the ground into it.
 */
const STOP = { from: 1.5, ease: 8, fade: 0.06 };
/**
 * A beast's body turns to run the way it goes above this speed, metres a second, unless that is more than `BACK_UP`
 * radians from where the druid looks, when it backs up instead; it turns this quickly, a second.
 */
const BEAST_TURNS = 1.2;
const BACK_UP = 1.95;
const BEAST_TURN = 9;
/** Most a body leans into a turn or a start, in radians. */
const LEAN_MOST = 0.13;

/** The light of the streak each hero's weapons leave as they swing: pale, in the hero's own colour. */
const STREAK: Record<HeroId, THREE.Color> = {
  warrior: new THREE.Color(0.8, 0.78, 0.76),
  templar: new THREE.Color(0.95, 0.78, 0.42),
  pyromancer: new THREE.Color(0.95, 0.55, 0.28),
  necromancer: new THREE.Color(0.66, 0.5, 0.9),
  rogue: new THREE.Color(0.78, 0.55, 0.9),
  druid: new THREE.Color(0.6, 0.85, 0.5),
  cleric: new THREE.Color(0.95, 0.9, 0.72),
  shaman: new THREE.Color(0.5, 0.82, 0.95),
};

/** A hatchet in the hand beside the axe, as the two are drawn in flight. */
export const HATCHET_SIZE = 0.63;

/** Puts a weapon's grip into a hand, at `size` times its own size. Returns the weapon's tip, where a bolt should leave it. */
const arm = async (hand: THREE.Object3D | undefined, file: string, size = 1, body?: Body): Promise<THREE.Object3D | null> => {
  if (!hand) return null;
  const weapon = await heldItem(file, size, body);
  await warmShaders(weapon);
  hand.add(weapon);
  return weapon.getObjectByName('tip') ?? weapon;
};

interface Walker {
  root: THREE.Object3D;
  skin: Skin;
}


/** Where the dust kicked up by heroes' feet goes (the match's effects), or nowhere. */
let kickDust: ((at: THREE.Vector3, strength: number, ground: FootGround, landing: boolean) => void) | null = null;
/** Puts the dust that heroes' feet kick up, as they come down in a stride or land hard, into `to`. */
export const dustFromFeet = (to: typeof kickDust): void => {
  kickDust = to;
};
/** Where a body falling into a river throws up its splash (the match's effects), or nowhere. */
let splashInto: ((at: THREE.Vector3, strength: number) => void) | null = null;
/** Puts the splash of a hero's body coming down into a river (Vowbridge's, under the bridge) into `to`. */
export const splashFromFalls = (to: typeof splashInto): void => {
  splashInto = to;
};

/**
 * A body's splash into a river: its strength at the least, and how many metres a second of fall add one more; then
 * how fast it sinks, metres a second, how deep it goes under, and in how many seconds a friend's outline through
 * walls is gone from it.
 */
const SPLASH = { least: 0.35, perStrength: 12, sinks: 1.6, deep: 3, outlineGoes: 0.25 };

/**
 * A body that has just gone below `killY`, on a map whose falls end in its river: how hard it hits the water, from
 * how fast it was falling (`falling`, metres a second downward); null when it has not just gone in.
 */
export const riverSplash = (wasY: number, y: number, killY: number, falling: number): number | null =>
  wasY >= killY && y < killY ? SPLASH.least + Math.max(0, falling) / SPLASH.perStrength : null;

/** The rules keep a standing body this far above the ground it stands on, so its soles are drawn that far up too. */
const SOLE_GAP = 0.03;
const DOWN = { x: 0, y: -1, z: 0 };
/** How far above and below a body's own footing the ground is looked for, metres: a foot's step, and a beast's length of ramp or stair. */
const BEAST_REACH = { up: 0.8, down: 0.9 };
/** The ground under a point, from the map's own solid shapes (what the rules stand a hero on), within `reach` of `near`. */
const groundsWithin = (reach: { up: number; down: number }): ((collision: WorldView['collision']) => Ground) => {
  const grounds = new WeakMap<WorldView['collision'], Ground>();
  return (collision) => {
    let ground = grounds.get(collision);
    if (!ground) {
      ground = (x, z, near, normal) => {
        const top = near + reach.up + 0.05;
        const hit = collision.raycast({ x, y: top, z }, DOWN, reach.up + reach.down + 0.1);
        // A ray that starts inside something solid: the point is against a wall, not over ground.
        if (!hit || hit.distance < 0.005) return null;
        normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        return top - hit.distance + SOLE_GAP;
      };
      grounds.set(collision, ground);
    }
    return ground;
  };
};
/** The ground under a foot. */
const groundOf = groundsWithin(REACH);
/** The ground under a beast's fore and hind paws. */
const beastGroundOf = groundsWithin(BEAST_REACH);
/** The ground under a body, standing or in the air above it: its shade on the ground fades out by `SHADE.fades` up. */
const shadeGroundOf = groundsWithin({ up: 0.5, down: 3 });
/**
 * The shade where a body meets the ground: how dark under a foot or paw on the ground, and under the middle of the body;
 * how high a foot is lifted before its shade is gone, and the body; its patches' half sizes in metres (a hero's foot,
 * a hero's middle), and how far from the eye a body still puts any.
 */
const SHADE = { foot: 0.6, body: 0.42, footLifts: 0.3, fades: 2.2, footLong: 0.16, footWide: 0.085, toe: 0.05, bodyLong: 0.36, bodyWide: 0.3, far: 55 };
const shadeAt = new THREE.Vector3(), shadeUp = new THREE.Vector3(), shadeAhead = new THREE.Vector3();
/**
 * When a hand lets go of what it holds as the hero falls: as the hand comes down within `low` metres of the feet (the
 * body striking the ground), or `most` seconds after the fall at the latest.
 */
const LET_GO = { low: 0.3, most: 1.6 };
/**
 * How it leaves the hand: on with the hand's own motion (at most `fastest` metres a second), knocked out from the body
 * and up a little (metres a second), and tumbling (radians a second, least and most).
 */
const LET_GO_TOSS = { out: 0.6, up: 0.7, fastest: 6, spin: [3, 6] as const };
const tossAt = new THREE.Vector3(), tossOut = new THREE.Vector3(), tossVel = new THREE.Vector3(), tossSpin = new THREE.Vector3();
const handAt = new THREE.Vector3();
/** Something a hand holds that it lets go of as the hero falls, and where it was and how it moved the frame before. */
type Held = { drop: Dropped; side: 'l' | 'r'; was: THREE.Vector3; moving: THREE.Vector3; seen: boolean };
const dropNormal = new THREE.Vector3();
const inHand = (item: THREE.Object3D, side: 'l' | 'r'): Held => ({ drop: new Dropped(item), side, was: new THREE.Vector3(), moving: new THREE.Vector3(), seen: false });
const dropUnders = new WeakMap<WorldView['collision'], Under>();
/** The surface of the ground under a weapon let go of: the map's solid shapes. */
const dropUnder = (collision: WorldView['collision']): Under => {
  let under = dropUnders.get(collision);
  if (!under) {
    const ground = shadeGroundOf(collision);
    under = (x, z, near) => {
      const at = ground(x, z, near, dropNormal);
      return at === null ? null : at - SOLE_GAP;
    };
    dropUnders.set(collision, under);
  }
  return under;
};
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const SKYWARD = new THREE.Vector3(0, 1, 0);

/** A hero other than the player's own. */
export interface SeatIdentity {
  readonly seat: Seat;
  readonly hero: HeroId;
  readonly bodyKind: Body;
  readonly unitId: number;
  readonly primaryForm: string;
}

/**
 * Pure seat-identity check used by `Actors.sync()` so in-place `MatchCore.rehero()` swaps
 * (same `Seat` object reference, new `hero`, `body`, `unit.id`, or primary weapon form)
 * always dispose and rebuild the 3D hero model, weapons, and Druid beast forms.
 */
export const seatMatchesActor = (seat: Seat, actor: SeatIdentity): boolean =>
  actor.seat === seat &&
  actor.hero === seat.hero &&
  actor.bodyKind === seat.body &&
  actor.unitId === seat.unit.id &&
  actor.primaryForm === (seat.unit.hero ? formOf(seat.hero, 'primary', seat.unit.hero.build) : '');

/** Builds a refined procedural Arcane Swift-Steed aura (concentric rune halos + subtle gilded speed-arc around boots). */
const createMountVisual = (friend: boolean): { group: THREE.Group; ring: THREE.Mesh; mats: THREE.Material[]; geos: THREE.BufferGeometry[] } => {
  const group = new THREE.Group();
  const primaryHex = friend ? 0x3ad6c4 : 0xf0564a;
  const trimHex = friend ? 0xe8b84b : 0xff9b7a;
  const bodyMat = new THREE.MeshBasicMaterial({
    color: primaryHex,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshBasicMaterial({
    color: trimHex,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  // Outer gilded arcane speed ring hovering cleanly over the ground beneath the champion's stride.
  const ringGeo = new THREE.RingGeometry(0.58, 0.68, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, trimMat);
  ring.position.set(0, 0.05, 0);

  // Inner subtle arcane teal cadence ring.
  const innerGeo = new THREE.RingGeometry(0.40, 0.47, 28);
  innerGeo.rotateX(-Math.PI / 2);
  const inner = new THREE.Mesh(innerGeo, bodyMat);
  inner.position.set(0, 0.06, 0);

  // Twin slender horizontal slipstream arcs hugging left/right flanks cleanly at ankle height.
  const arcGeo = new THREE.TorusGeometry(0.62, 0.018, 6, 20, Math.PI * 0.55);
  arcGeo.rotateX(Math.PI / 2);
  const arcL = new THREE.Mesh(arcGeo, bodyMat);
  arcL.position.set(0, 0.24, 0);
  arcL.rotation.z = Math.PI * 0.22;
  const arcR = new THREE.Mesh(arcGeo, trimMat);
  arcR.position.set(0, 0.16, 0);
  arcR.rotation.z = -Math.PI * 0.78;

  group.add(ring, inner, arcL, arcR);
  group.visible = false;
  return { group, ring, mats: [bodyMat, trimMat], geos: [ringGeo, innerGeo, arcGeo] };
};

class HeroActor {
  readonly group = new THREE.Group();
  private body: Biped | null = null;
  private readonly beasts = new Map<string, Beast>();
  private tip: THREE.Object3D | null = null;
  /** The place in the right hand a weapon hangs from, how it sits there at rest, and how far (0 to 1) it is turned up to the sky. */
  private rightHand: THREE.Object3D | null = null;
  private readonly handRest = new THREE.Quaternion();
  private lift = 0;
  /** What the right hand carries. An axe thrown to come back is out of the hand until it is caught. */
  private rightItem: THREE.Object3D | null = null;
  private throwsBack = false;
  /** What the left hand carries, and the barrier it has become while it stands planted in the ground. */
  private leftItem: THREE.Object3D | null = null;
  /** The streaks the weapons in hand leave as they swing. */
  private readonly trails: Array<{ trail: SwingTrail; item: THREE.Object3D }> = [];
  private planted = 0;
  /**
   * What the hands hold, let go of as the hero falls: the right hand's first. Seconds since the fall while a hand still
   * holds on, or -1.
   */
  private readonly drops: Held[] = [];
  private fallFor = -1;
  /** How a stun has the body reel. */
  private readonly dazed = new Daze();
  /** How a blow has the body thrown about. */
  private readonly flung = new Thrown();
  /** How the body climbs onto a ledge. */
  private readonly climb = new PullUp();
  private readonly dropping = new Drop();
  /** Where the eyes look, eased toward where the hero aims; and where the hips and feet point, which follows. */
  private yaw: number;
  private feetYaw: number;
  /** True while the feet are stepping round to catch up with the upper body. */
  private stepping = false;
  /** How fast the hero has been going of late, metres a second, and whether they stood still last frame. */
  private going = 0;
  private wasPlanted = true;
  /** The hero's speed along and across the way they face, a frame ago, and how far the body leans now. */
  private lastAhead = 0;
  private lastAcross = 0;
  private lastYaw = 0;
  /** Which way a beast's body faces: the way it runs, not where the druid looks. Whether it is backing up, and how it turned and ran last frame. */
  private beastYaw = 0;
  private backing = false;
  private lastBeastYaw = 0;
  private lastSpeed = 0;
  private leanAhead = 0;
  private leanSide = 0;
  /** How far the body leans into the slope it runs on, toward the way it runs, radians (slope.ts), eased. */
  private slope = 0;
  private readonly slopeNormal = new THREE.Vector3();
  private form = '';
  private airTime = 0;
  private downFor = -1;
  /** Felled, the way the body turns to face the blow that felled it as it goes down (fallAway.ts), and the way it faced. */
  private fallYaw: number | undefined;
  private fallFrom = 0;
  /** Who felled the body, till the next frame looks up where they stand. */
  private fallBy: number | null = null;
  /** How hard the hero came down from a jump or a fall since the body last moved, 0 to 1, for the dust it throws up. */
  private landedHard = 0;
  /** How high the body was drawn last frame, to tell when it comes down through the face of a river. */
  private wasY = NaN;
  /** Seconds since the body went into a river, sinking, or -1. */
  private underwater = -1;
  private readonly splashAt = new THREE.Vector3();
  private flash = 0;
  private flashColor = 0xfff4d4;
  private shieldGlow = 0;
  private flinchWait = 0;
  /** The warrior's tower shield while he holds it up, or 0: blows on it knock him back (shieldBlow.ts). */
  private raised = 0;
  /** Seconds the body is still to be held all but still by a blow of the player's that has just landed on it. */
  private stopped = 0;
  /** Blows and throws so far, so that each comes from the other hand or the other way from the last. */
  private strokes = 0;
  private opacity = 1;
  /**
   * How much of the player's own body is drawn, 0 to 1, over and above `opacity`: less as the eye over their
   * shoulder is brought in close behind their head by a wall, and none with the eye in it.
   */
  seen = 1;
  /** How much of the weapons in the hands is drawn, as `seen`, and the materials made for them so that they can fade alone. */
  private itemsSeen = 1;
  private readonly itemMaterials: Array<{ mat: THREE.Material; opacity: number; transparent: boolean; depthWrite: boolean }> = [];
  /** How far into the ground a sleeping necromancer has sunk, from 0 to 1. */
  private buried = 0;
  private channelling = false;
  private gone = false;
  /** Seconds the emote playing has gone on. */
  private emoteAge = 0;
  /** Seconds since the body last made an ability's move. */
  private castAge = Infinity;
  readonly ready: Promise<void>;
  readonly hero: HeroId;
  readonly bodyKind: Body;
  readonly unitId: number;
  readonly primaryForm: string;
  private mountVis: { group: THREE.Group; ring: THREE.Mesh; mats: THREE.Material[]; geos: THREE.BufferGeometry[] } | null = null;
  private mountBlend = 0;
  private mountPhase = 0;

  constructor(
    readonly seat: Seat,
    private readonly friend: boolean,
    light: boolean,
    /**
     * The player's own hero, seen only from outside: over their shoulder, or while they emote. Lit at the edge in
     * their hero's colour, as on the menu's stage.
     */
    private readonly own = false,
  ) {
    this.hero = seat.hero;
    this.bodyKind = seat.body;
    this.unitId = seat.unit.id;
    this.primaryForm = seat.unit.hero ? formOf(seat.hero, 'primary', seat.unit.hero.build) : '';
    this.yaw = this.feetYaw = seat.unit.yaw;
    this.ready = this.load(light).catch((error: unknown) => console.warn(`Oathfire: ${seat.name} did not load.`, error));
  }

  matchesSeat(seat: Seat): boolean {
    return seatMatchesActor(seat, this);
  }

  private async load(light: boolean): Promise<void> {
    const { hero, body } = this.seat;
    const carry = CARRY[hero];
    const [file, clips, hands] = await Promise.all([loadFile(`heroes/${hero}/${body}.glb`), loadClips(), heroHands(hero, body)]);
    if (this.gone) return;
    const biped = new Biped(file, clips, { light, holdRight: carry.holdRight, holdLeft: carry.holdLeft, hero, hands });
    this.dress(biped);
    await this.warm(biped);
    if (this.gone) {
      biped.dispose();
      return;
    }
    this.group.add(biped.root);
    this.body = biped;
    if (carry.right) {
      const primary = formOf(hero, 'primary', this.seat.unit.hero!.build);
      const hand = biped.node('hand_r_attach');
      this.tip = await arm(hand, `heroes/${hero}/${carry.right}.glb`, primary === 'twinHatchets' ? HATCHET_SIZE : 1, body);
      this.rightItem = hand?.children.at(-1) ?? null;
      this.rightHand = hand ?? null;
      if (this.rightItem) this.drops.push(inHand(this.rightItem, 'r'));
      if (hand) this.handRest.copy(hand.quaternion);
      this.throwsBack = primary === 'returningAxe';
      if (hand && this.tip && this.rightItem) {
        this.trails.push({ trail: new SwingTrail(hand, this.tip, this.group, STREAK[hero], carry.right === 'knife' ? 0.15 : 0.45), item: this.rightItem });
      }
    }
    if (carry.left) {
      const hand = biped.node('hand_l_attach');
      const tip = await arm(hand, `heroes/${hero}/${carry.left}.glb`, 1, body);
      this.leftItem = hand?.children.at(-1) ?? null;
      if (this.leftItem) this.drops.push(inHand(this.leftItem, 'l'));
      if (hand && tip && this.leftItem && carry.left === 'knife') this.trails.push({ trail: new SwingTrail(hand, tip, this.group, STREAK[hero], 0.15), item: this.leftItem });
      if (this.leftItem) this.leftItem.visible = this.planted === 0;
    }
    if (hero === 'druid') {
      for (const form of ['cat', 'bear']) {
        const file = await loadFile(`heroes/druid/${form}.glb`);
        // The seat may have changed hands while this was on its way. A body already let go of is left alone.
        if (this.gone) return;
        const beast = new Beast(file, light);
        this.dress(beast);
        beast.root.visible = false;
        // Built now, though out of sight: otherwise the first change of shape halts the game while it is built.
        await this.warm(beast);
        if (this.gone) {
          beast.dispose();
          return;
        }
        this.group.add(beast.root);
        this.beasts.set(form, beast);
      }
    }
    if (this.gone) return;
    // Hands filled: what they hold is drawn after the outlines too.
    orderHero(this.group);
    if (!this.seat.unit.alive) this.fall();
  }

  /**
   * Builds the shaders of a body before it is first drawn: solid, and see-through as it is drawn while hidden or
   * fading away when defeated, which would otherwise halt the game the first time any body faded.
   */
  private async warm(walker: Walker): Promise<void> {
    await warmShaders(walker.root);
    walker.skin.setOpacity(0.5);
    await warmShaders(walker.root);
    walker.skin.setOpacity(1);
  }

  private ownRimOverride: { color: THREE.ColorRepresentation; strength: number } | null = null;
  private setAuraRing: THREE.Mesh | null = null;
  private setAuraMat: THREE.ShaderMaterial | null = null;

  setRimAccent(color: THREE.ColorRepresentation | null, strength = 0.65): void {
    this.ownRimOverride = color !== null ? { color, strength } : null;
    if (this.body) this.dress(this.body);
    if (!this.own) return;
    if (color === null) {
      if (this.setAuraRing) this.setAuraRing.visible = false;
      return;
    }
    if (!this.setAuraRing) {
      const geo = new THREE.PlaneGeometry(2.1, 2.1).rotateX(-Math.PI / 2);
      this.setAuraMat = new THREE.ShaderMaterial({
        name: 'hero_set_aura_glsl',
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uTime: { value: 0 },
          uAlpha: { value: 0.32 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uTime;
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0 || r < 0.38) discard;
            float ang = atan(p.y, p.x);
            float outer = exp(-pow((r - 0.8) / 0.075, 2.0));
            float inner = exp(-pow((r - 0.62) / 0.045, 2.0)) * 0.55;
            float runes = 0.68 + 0.32 * pow(max(0.0, 0.5 + 0.5 * cos(ang * 8.0 + uTime * 1.6)), 3.0);
            float edge = (1.0 - smoothstep(0.88, 1.0, r)) * smoothstep(0.38, 0.54, r);
            float a = clamp((outer * runes + inner) * edge * uAlpha, 0.0, 0.72);
            if (a < 0.004) discard;
            vec3 col = mix(uColor, vec3(1.0, 0.96, 0.82), outer * 0.38);
            gl_FragColor = vec4(col * a * 1.15, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        toneMapped: false,
      });
      this.setAuraRing = new THREE.Mesh(geo, this.setAuraMat);
      this.setAuraRing.name = 'hero_set_prestige_aura';
      this.setAuraRing.position.y = 0.04;
      this.setAuraRing.renderOrder = 3;
      this.group.add(this.setAuraRing);
    }
    (this.setAuraMat!.uniforms.uColor!.value as THREE.Color).set(color);
    // Subtle 2pc aura (0.28) vs radiant 4pc Sacred Order aura (0.58)
    this.setAuraMat!.uniforms.uAlpha!.value = strength >= 0.8 ? 0.58 : 0.28;
    this.setAuraRing.visible = true;
  }

  tickSetAura(time: number, visible: boolean): void {
    if (!this.setAuraRing || !this.setAuraMat) return;
    this.setAuraRing.visible = visible && this.ownRimOverride !== null;
    if (this.setAuraRing.visible) {
      this.setAuraMat.uniforms.uTime!.value = time;
      this.setAuraRing.rotation.y = time * 0.55;
    }
  }

  private dress(walker: Walker): void {
    if (this.own) {
      if (this.ownRimOverride) {
        walker.skin.setRim(this.ownRimOverride.color, this.ownRimOverride.strength, OWN_RIM_NEAR);
      } else {
        walker.skin.setRim(HERO_COLORS[this.seat.hero][1], OWN_RIM, OWN_RIM_NEAR);
      }
      return;
    }
    walker.skin.setRim(this.friend ? TEAM_COLORS.friend : TEAM_COLORS.foe, this.friend ? FRIEND_RIM : FOE_RIM, RIM_KEPT_NEAR);
    // Team mates are seen through walls as an outline in the team's colour (see xray.ts).
    if (this.friend) walker.skin.showThroughWalls(walker.root, TEAM_COLORS.friend, FRIEND_OUTLINE);
  }

  private get beast(): Beast | null {
    return this.beasts.get(this.form) ?? null;
  }

  /**
   * How much of the body this hero puts into a swing, a throw or an ability's move now: by how heavy they are (or
   * as heavy as `heft`), and less the faster they run.
   */
  private blowStrength(heft = heftOf(this.seat.hero, '')): number {
    const u = this.seat.unit;
    const pace = Math.hypot(u.vel.x, u.vel.z) / Math.max(1, HERO_DATA[this.seat.hero].moveSpeed);
    return blowStrength(heft, pace);
  }

  /**
   * How fast to play a move `length` seconds long for the main attack: never slower than `least` times, and
   * fast enough to be done before the next one comes, however quickly this hero's attack repeats.
   */
  private pace(length: number, least: number): number {
    return Math.max(least, length / Math.max(0.15, (this.primaryShot()?.interval ?? length) * 0.95));
  }

  /** The numbers of this hero's main attack, as their build has it. */
  private primaryShot(): Shot | undefined {
    const hero = this.seat.hero;
    const form = formOf(hero, 'primary', this.seat.unit.hero!.build);
    return (HERO_DATA[hero] as unknown as Record<string, Shot | undefined>)[form];
  }

  private fall(killer: number | null = null): void {
    this.downFor = 0;
    this.fallBy = killer !== this.seat.unit.id && !this.form ? killer : null;
    this.fallYaw = undefined;
    this.body?.fall();
    this.beast?.shot('death');
    this.fallFor = this.form ? -1 : 0;
    for (const held of this.drops) held.seen = false;
  }

  /**
   * Follows the hands down as the body falls, each letting go of what it holds as it strikes the ground (or at the
   * latest a little after). What is not in the hand just then (an axe thrown, a shield planted) stays where it is.
   */
  private watchFall(dt: number): void {
    this.fallFor += dt;
    const feet = this.group.position.y;
    let holding = false;
    for (const held of this.drops) {
      const { drop } = held, hand = drop.item.parent;
      if (drop.loose || !drop.item.visible || !hand) continue;
      drop.item.getWorldPosition(tossAt);
      if (held.seen && dt > 0) held.moving.subVectors(tossAt, held.was).divideScalar(dt);
      else held.moving.set(0, 0, 0);
      held.was.copy(tossAt);
      held.seen = true;
      hand.getWorldPosition(handAt);
      if (handAt.y - feet < LET_GO.low || this.fallFor > LET_GO.most) this.letGo(held);
      else holding = true;
    }
    if (!holding) this.fallFor = -1;
  }

  /** Lets go of what a hand holds: on with the hand's own motion, knocked out from the body and up a little, tumbling. */
  private letGo(held: Held): void {
    const into = this.group.parent;
    if (!into) return;
    const { drop, side } = held, g = this.group.position;
    drop.item.getWorldPosition(tossAt);
    tossOut.set(tossAt.x - g.x, 0, tossAt.z - g.z);
    if (tossOut.lengthSq() < 1e-4) tossOut.set(side === 'r' ? -1 : 1, 0, 0).applyAxisAngle(SKYWARD, this.group.rotation.y);
    tossOut.normalize();
    tossVel.copy(held.moving).clampLength(0, LET_GO_TOSS.fastest).addScaledVector(tossOut, LET_GO_TOSS.out);
    tossVel.y += LET_GO_TOSS.up;
    // Tumbling end over end about a level line across the way it is knocked.
    tossSpin.crossVectors(SKYWARD, tossOut).multiplyScalar(LET_GO_TOSS.spin[0] + Math.random() * (LET_GO_TOSS.spin[1] - LET_GO_TOSS.spin[0]));
    drop.drop(into, tossVel, tossSpin);
    this.body?.emptyHand(side, true);
  }

  /** Puts back in the hands what they let go of. */
  private takeBack(): void {
    for (const { drop, side } of this.drops) {
      if (!drop.loose) continue;
      drop.restore();
      // It was in sight in the hand when let go of.
      drop.item.visible = true;
      this.body?.emptyHand(side, false);
    }
    this.fallFor = -1;
  }

  /**
   * Plays an emote on this hero's body. False if it cannot just now: not yet arrived, down, in a beast's shape or
   * on the move. It stops by itself as the hero moves or acts (`update`, `handle`).
   */
  emote(id: EmoteId): boolean {
    const body = this.body, u = this.seat.unit;
    if (!body || this.form || this.downFor >= 0 || !u.alive || !u.grounded || Math.hypot(u.vel.x, u.vel.z) > 0.6) return false;
    const [name, how] = emoteMove(this.seat.hero, id);
    if (!body.emote(name, how)) return false;
    this.emoteAge = 0;
    // The feet face where the hero looks, so the emote is made to the front.
    this.feetYaw = this.yaw;
    this.stepping = false;
    return true;
  }

  /** Lets go of the emote playing, if any. */
  endEmote(fade = 0.3): void {
    this.body?.endEmote(fade);
  }

  /** True while an emote plays. */
  get emoting(): boolean {
    return this.body?.emoting ?? false;
  }

  handle(ev: SimEvent): void {
    const id = this.seat.unit.id;
    const body = this.body, beast = this.beast;
    // Anything the hero does, or has done to them that moves them, ends an emote.
    if ('unit' in ev && ev.unit === id && ENDS_EMOTE.has(ev.type)) body?.endEmote(0.15);
    // An ability's own move of the body (castMoves.ts), in place of the stock moves below.
    const cast = castOf(ev, id);
    if (cast) this.castMove(cast);
    switch (ev.type) {
      case 'fire': {
        if (ev.unit !== id || !body) break;
        const primary = CARRY[this.seat.hero].primary;
        // A shot kicks the chest back, less for shots that come quickly (recoil.ts).
        if (primary !== 'hurl') body.recoil(recoilOf(this.seat.hero, this.primaryShot()));
        if (primary === 'thrust') body.thrust();
        else if (primary === 'hurl') {
          body.shot('throw_over', true, this.pace(0.64, 1.25));
          body.blow(1, this.blowStrength());
        } else body.shot(this.strokes++ % 2 ? 'flick_l' : 'flick_r', false, this.pace(0.38, 1.05), 0.035);
        break;
      }
      case 'beam':
        if (ev.unit === id) body?.thrust();
        break;
      case 'frostRing':
      case 'burst':
        if (ev.unit === id && !cast) body?.shot('cast_primary', false, 1.2);
        break;
      case 'lift':
        // Hauled up a rope lift, hanging from it by the weapon hand.
        if (ev.unit === id) body?.raise(LIFT.baseTime + ev.rise * LIFT.timePerMetre);
        break;
      case 'strikeCall':
        // The strikes that are called with nothing else to show for it: a hammer or a bolt from the sky, a circle of light.
        if (ev.unit !== id || !body) break;
        // The templar holds his mace up to the sky while the hammer falls, and for a moment after.
        if (ev.kind === 'sunhammer') body.raise(ev.delay + 0.2);
        else if (ev.kind === 'boltFromTheBlue') body.thrust();
        break;
      case 'cast':
        if (ev.unit !== id || cast) break;
        if (formsOf(this.seat.hero, 'ult').includes(ev.ability)) body?.shot('cast_ult', true, 1.2);
        else body?.shot('cast_primary', false, 1.2);
        break;
      case 'melee':
        if (ev.unit !== id) break;
        if (beast) beast.shot('attack');
        else if (body) {
          // Blow after blow, the weapon comes down across the body and sweeps back the other way, the whole body in it.
          const back = this.strokes++ % 2 === 1;
          body.shot(back ? 'swing_back' : 'swing_down', true, this.pace(0.56, 1.15));
          body.blow(back ? -1 : 1, this.blowStrength());
        }
        break;
      case 'channelStart':
        if (ev.unit === id) this.channelling = true;
        break;
      case 'channelEnd':
        if (ev.unit === id) this.channelling = false;
        break;
      case 'damage': {
        if (ev.target !== id) break;
        const u = this.seat.unit;
        const warded = ev.amount > 0 && ev.absorbed >= ev.amount * 0.5;
        const heavy = ev.killed || ev.amount >= Math.max(120, u.maxHp * 0.14);
        this.flashColor = warded ? 0xb8f0ff : heavy ? 0xfff7dc : 0xffe9b8;
        this.flash = Math.max(this.flash, heavy ? 1.25 : 0.95);
        if (ev.killed) break;
        // The chest is knocked away from where the blow landed; a blow at the very middle comes from in front.
        let dx = ev.pos.x - u.pos.x, dz = ev.pos.z - u.pos.z;
        if (Math.hypot(dx, dz) < 0.05) {
          dx = -Math.sin(this.yaw);
          dz = -Math.cos(this.yaw);
        }
        body?.flinch(dx, dz, ev.amount / Math.max(1, u.maxHp * 0.22), heftOf(this.seat.hero, ''));
        if (beast && this.flinchWait <= 0 && ev.amount >= 250) {
          this.flinchWait = 0.7;
          beast.shot('hit');
        }
        break;
      }
      case 'jump':
        if (ev.unit === id) {
          body?.jump(ev.air === true);
          beast?.jump();
        }
        break;
      case 'land':
        // A step down a kerb is nothing; a drop from a roof buckles the knees.
        if (ev.unit === id && ev.speed > 3) {
          body?.land((ev.speed - 3) / 9);
          this.landedHard = Math.min(1, (ev.speed - 3) / 9);
        }
        break;
      // A shield planted in the ground is off the arm for as long as it stands there.
      case 'barrier':
        if (ev.owner === id && ev.kind === 'towerShield') this.raised = ev.barrier;
        if (ev.owner !== id || ev.kind !== 'plantedShield') break;
        this.planted = ev.barrier;
        if (this.leftItem) this.leftItem.visible = false;
        break;
      case 'barrierHit': {
        // A blow on the raised shield drives it and the chest behind it back, away from where it struck.
        if (ev.barrier !== this.raised || this.raised === 0) break;
        this.flashColor = ev.broken ? 0xfff4d4 : 0xb8f0ff;
        this.flash = Math.max(this.flash, ev.broken ? 1.15 : 0.55);
        const u = this.seat.unit;
        let dx = ev.pos.x - u.pos.x, dz = ev.pos.z - u.pos.z;
        if (Math.hypot(dx, dz) < 0.05) {
          dx = -Math.sin(this.yaw);
          dz = -Math.cos(this.yaw);
        }
        body?.flinch(dx, dz, shieldBlow(ev.amount, ev.broken), heftOf(this.seat.hero, ''));
        break;
      }
      case 'barrierEnd':
        if (ev.barrier === this.raised) this.raised = 0;
        if (ev.barrier !== this.planted) break;
        this.planted = 0;
        if (this.leftItem) this.leftItem.visible = true;
        break;
      case 'knock':
        if (ev.unit === id) {
          this.flung.throw();
          this.climb.stop();
        }
        break;
      case 'climb':
        // A pull-up onto a ledge: up in the time the rise takes (sim.ts `takeHold`), then in over the top.
        if (ev.unit === id) this.climb.start(ev.rise, (CLIMB.baseTime + ev.rise * CLIMB.timePerMetre) * CLIMB.upShare);
        break;
      case 'death':
        if (ev.unit === id) this.fall(ev.killer);
        break;
      case 'respawn':
        if (ev.unit !== id) break;
        this.downFor = -1;
        this.fallYaw = undefined;
        this.fallBy = null;
        this.wasY = NaN;
        this.underwater = -1;
        this.channelling = false;
        this.takeBack();
        body?.rise();
        for (const b of this.beasts.values()) b.setAirborne(false, 0);
        this.yaw = this.feetYaw = this.seat.unit.yaw;
        this.stepping = false;
        break;
    }
  }

  /**
   * Plays the move an ability makes. One press often says several things at once (a zone and a cast, say), and
   * a move already begun for it is not begun again.
   */
  private castMove(name: string): void {
    const [move, speed] = CAST_MOVES[name]!;
    if (this.castAge < CAST_ECHO) return;
    this.castAge = 0;
    this.body?.shot(move, true, speed, 0.1);
    this.body?.castLegs(move, this.blowStrength(BLOW.heft));
  }

  /** Makes a call with an arm as well as the voice (callMoves.ts), unless the body is busy with a shot or a move. */
  gesture(call: CallId): void {
    if (!this.seat.unit.alive || this.beast) return;
    const { move, weaponArm } = callMoveOf(this.seat.hero, call);
    this.body?.gesture(move, weaponArm);
  }

  /** Holds the body all but still for so many seconds, as a blow of the player's lands on it: the arms that struck it hold as long. */
  stop(seconds: number): void {
    this.stopped = Math.max(this.stopped, seconds);
  }

  update(sim: WorldView, alpha: number, dt: number, eye?: THREE.Vector3): void {
    const u = this.seat.unit, h = u.hero!;
    const body = this.body;
    this.flinchWait -= dt;
    this.castAge += dt;
    if (!body) return;
    // Its moves go on at a crawl while a blow holds it. Where it is still follows the rules.
    let moveDt = dt;
    if (this.stopped > 0) {
      const held = Math.min(dt, this.stopped);
      this.stopped -= dt;
      moveDt = dt - held + held * 0.06;
    }

    if (this.rightItem && this.throwsBack) {
      const away = sim.projectiles.some((p) => p.kind === 'returningAxe' && p.owner === u.id);
      this.rightItem.visible = !away;
      body?.emptyHand('r', away);
    }

    // A druid in a beast's shape is drawn as the beast.
    const form = h.stance === 'cat' || h.stance === 'bear' ? h.stance : '';
    if (form !== this.form) {
      this.form = form;
      body.root.visible = form === '';
      for (const [name, b] of this.beasts) b.root.visible = name === form;
    }
    const beast = this.beast;

    const x = u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha;
    const y = u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha;
    const z = u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha;
    // Falling off Vowbridge into the river: the rules hold the body where it goes out of the world, just over the
    // water. It throws up a splash there, more the faster it fell, and goes on down under the water.
    const water = sim.map.deadlyFall ? siteFor(sim.map).water : undefined;
    const hard = water ? riverSplash(this.wasY, y, sim.map.killY, -u.vel.y) : null;
    if (water && hard !== null) {
      splashInto?.(this.splashAt.set(x, water.level, z), hard);
      this.underwater = 0;
    }
    this.wasY = y;
    let sink = 0;
    if (this.downFor >= 0) {
      this.downFor += dt;
      if (this.fallBy !== null) {
        // The one fall there is goes onto the back: turned to face the blow, the body falls away from it.
        this.fallYaw = fallFacing(u.pos, sim.unit(this.fallBy)?.pos);
        this.fallFrom = this.yaw;
        this.fallBy = null;
      }
      if (this.fallYaw !== undefined) this.yaw = this.fallFrom + turnGap(this.fallFrom, this.fallYaw) * fallTurned(this.downFor);
      // The fallen lie a moment, then sink out of the way.
      sink = Math.max(0, this.downFor - 2.6) * 0.7;
      if (this.underwater >= 0) {
        this.underwater += dt;
        sink = Math.max(sink, Math.min(SPLASH.deep, this.underwater * SPLASH.sinks));
      }
    } else {
      this.yaw = turnToward(this.yaw, u.yaw, Math.min(1, dt * 16));
    }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // Speed along the way the hero faces, and across it.
    const ahead = -u.vel.x * sin - u.vel.z * cos, across = u.vel.x * cos - u.vel.z * sin;
    const speed = Math.hypot(ahead, across);
    // The feet keep their place while the hero only looks about, and step round once the turn grows too far
    // for the waist. On the move, in the air, in a beast's shape or down, the whole body turns together.
    if (body.emoting) {
      this.emoteAge += dt;
      const held = sim.isStunned(u) || sim.isFrozen(u);
      if (speed > 0.6 || !u.grounded || held || !u.alive || this.form || this.emoteAge > EMOTES.longest) body.endEmote(0.25);
      else this.feetYaw = this.yaw;
    }
    const planted = this.downFor < 0 && u.grounded && speed < 0.6 && !this.beast;
    // Coming to a stop out of a run, the feet plant and step into the stance (STOP).
    const settle = planted && !this.wasPlanted && this.going > STOP.from && u.alive && !body.emoting;
    this.wasPlanted = planted;
    this.going += (speed - this.going) * Math.min(1, dt * STOP.ease);
    if (!planted) {
      // Running at an angle to the aim, the hips turn toward the way the hero runs (hips.ts); the chest turns back.
      const hips = this.downFor < 0 && u.alive && !this.beast && !body.emoting ? hipsToward(ahead, across) : 0;
      this.feetYaw = turnToward(this.feetYaw, this.yaw + hips, Math.min(1, dt * 14));
      this.stepping = false;
    } else {
      const gap = turnGap(this.feetYaw, this.yaw);
      if (Math.abs(gap) > FEET_LAG) this.stepping = true;
      if (this.stepping) {
        const step = Math.min(Math.abs(gap), Math.max(FEET_TURN, Math.abs(gap) * FEET_CATCH) * dt);
        this.feetYaw += Math.sign(gap) * step;
        if (Math.abs(gap) - step < 0.05) this.stepping = false;
      }
    }
    // The run as the legs have it: along and across the way the hips face, which running at an angle is not the aim.
    const hipSin = Math.sin(this.feetYaw), hipCos = Math.cos(this.feetYaw);
    const legsAhead = -u.vel.x * hipSin - u.vel.z * hipCos, legsAcross = u.vel.x * hipCos - u.vel.z * hipSin;
    // Barrow Sleep: he goes down into the ground where he stands, and comes back up out of it.
    this.buried += ((u.alive && h.stance === 'barrow' ? 1 : 0) - this.buried) * Math.min(1, dt * 9);
    // Paladins-style Swift Steed Mount: procedural astral steed appears under the hero when riding out of spawn.
    const mounted = u.alive && this.downFor < 0 && !beast && running(u);
    this.mountBlend += ((mounted ? 1 : 0) - this.mountBlend) * Math.min(1, dt * 12);
    if (this.mountBlend < 0.01) this.mountBlend = 0;
    let mountLift = 0;
    if (this.mountBlend > 0) {
      if (!this.mountVis) {
        this.mountVis = createMountVisual(this.friend);
        this.group.add(this.mountVis.group);
      }
      this.mountPhase += dt * (4.5 + speed * 0.65);
      const bob = Math.sin(this.mountPhase * 2) * 0.06 * Math.min(1, speed / 4);
      mountLift = 0.52 * this.mountBlend + bob * this.mountBlend;
      this.mountVis.group.visible = true;
      this.mountVis.group.scale.setScalar(0.55 + 0.45 * this.mountBlend);
      this.mountVis.group.position.set(0, -mountLift + bob * 0.5, 0);
      this.mountVis.ring.rotation.z = this.mountPhase * 0.6;
      const bodyMat = this.mountVis.mats[0] as THREE.MeshBasicMaterial;
      const trimMat = this.mountVis.mats[1] as THREE.MeshBasicMaterial;
      bodyMat.opacity = 0.42 * this.mountBlend;
      trimMat.opacity = 0.78 * this.mountBlend;
    } else if (this.mountVis) {
      this.mountVis.group.visible = false;
    }
    this.group.position.set(x, y - sink - this.buried * u.height * 0.94 + mountLift, z);
    // A beast runs the way it goes, as an animal does, and turns its head to where the druid looks. Going
    // backward, it backs up facing that way.
    this.backing = false;
    if (beast) {
      let want = this.yaw;
      if (speed > BEAST_TURNS && u.alive && this.downFor < 0) {
        const way = Math.atan2(-u.vel.x, -u.vel.z);
        if (Math.abs(turnGap(this.yaw, way)) <= BACK_UP) want = way;
        else {
          want = way + Math.PI;
          this.backing = true;
        }
      }
      this.beastYaw = turnToward(this.beastYaw, want, Math.min(1, dt * BEAST_TURN));
    } else this.beastYaw = this.feetYaw;
    this.group.rotation.y = this.beastYaw + Math.PI;

    // Hidden heroes: a foe under a shroud cannot be seen at all, a friend is a faint shape.
    const hidden = u.alive && sim.isStealthed(u), ghost = u.alive && sim.isPhased(u);
    // A pyromancer on a Starfall Ride is not there at all: she is in the sky with her meteor.
    const gone = ghost && sim.hasEffect(u, 'phased', 'starfallRide');
    // The eye inside a body, rushing through it as mist or cutting through it on a dash, would see the inside of its
    // skin across the whole view: a body the eye is in is not drawn, and comes back once the eye is out of it.
    const inside = eye !== undefined && eyeInside(eye, x, y, z, u.radius, u.height);
    const want = inside || this.downFor > 3.4 || gone ? 0 : hidden ? (this.friend ? 0.32 : 0) : ghost ? 0.4 : 1;
    this.opacity += (want - this.opacity) * Math.min(1, dt * (want < this.opacity ? 9 : 5));
    if (Math.abs(want - this.opacity) < 0.01 || inside) this.opacity = want;
    const drawn = this.opacity * this.seen;
    this.group.visible = drawn > 0.02;
    this.flash = Math.max(0, this.flash - dt * 8.5);
    const wantShield = u.alive && this.downFor < 0 && u.shield > 0
      ? Math.min(1, 0.38 + 0.62 * Math.min(1, u.shield / Math.max(1, u.maxHp * 0.35)))
      : 0;
    this.shieldGlow += (wantShield - this.shieldGlow) * Math.min(1, dt * (wantShield > this.shieldGlow ? 14 : 9));
    if (this.shieldGlow < 0.005) this.shieldGlow = 0;
    // Gone under the river, a friend is not outlined through the water.
    const outlined = this.underwater < 0 ? 1 : Math.max(0, 1 - this.underwater / SPLASH.outlineGoes);
    body.skin.setOpacity(drawn);
    body.skin.setFlash(this.flash, this.flashColor);
    body.skin.setShield(this.shieldGlow);
    body.skin.keepOutline(outlined);
    for (const beastWalker of this.beasts.values()) {
      beastWalker.skin.setOpacity(drawn);
      beastWalker.skin.setFlash(this.flash, this.flashColor);
      beastWalker.skin.setShield(this.shieldGlow);
      beastWalker.skin.keepOutline(outlined);
    }
    this.fadeItems(this.seen);
    // What the hands let go of as the hero fell: it flies, lands and lies, then sinks away with the body.
    if (this.fallFor >= 0 && this.downFor >= 0) this.watchFall(dt);
    for (const { drop } of this.drops) {
      if (!drop.loose) continue;
      drop.update(dt, dropUnder(sim.collision), this.downFor > 2.6 ? 0.7 : 0);
      drop.item.visible = this.group.visible;
    }
    if (!this.group.visible) {
      // A landing nobody sees throws up no dust later on.
      this.landedHard = 0;
      for (const { trail } of this.trails) trail.update(dt, false);
      return;
    }

    if (this.downFor < 0) {
      this.airTime = u.grounded ? 0 : this.airTime + dt;
      const held = sim.isStunned(u) || sim.isFrozen(u);
      if (beast) {
        if (!u.grounded && (this.airTime > 0.05 || beast.isAirborne)) {
          beast.setAirborne(true);
        } else {
          if (u.grounded) beast.setAirborne(false);
          const pace = Math.min(1.5, Math.max(0.6, speed / beast.runSpeed));
          beast.setLoop(speed > 0.6 ? 'run' : 'idle', speed > 0.6 ? (this.backing ? -pace : pace) : 1);
        }
      } else if (this.airTime > 0.12) {
        body.setLoop('fall');
      } else if (speed < 0.6 || held) {
        // Feet stepping round to follow the eyes take small steps on the spot.
        if (this.stepping && !held) body.setLoop('walk', 2.2, 0.12);
        else body.setLoop(this.channelling || h.targeting ? 'spell_ready' : 'idle', 1, settle ? STOP.fade : undefined);
      } else if (h.dash && h.dash.gravity) {
        body.setLoop('sprint', 1.15);
      } else {
        body.run(legsAhead, legsAcross);
      }
      body.shield(h.stance === 'shield');

      // Lean into the push: forward as the hero sets off, back as they pull up, and to the side the way they are
      // being swung, whether by a turn while running or by a sideways start.
      const step = Math.max(dt, 1 / 240);
      // The push the body feels, in its own frame: its change of speed along and across, and the pull to the inside
      // of a turn (turning left, which raises the heading, pulls to the left).
      const spin = turnGap(this.lastYaw, this.feetYaw) / step;
      const pushAhead = (legsAhead - this.lastAhead) / step + spin * legsAcross, pushSide = (legsAcross - this.lastAcross) / step - spin * legsAhead;
      const grounded = u.grounded && !held;
      const wantAhead = grounded ? Math.max(-LEAN_MOST, Math.min(LEAN_MOST, pushAhead * 0.006)) : 0;
      const wantSide = grounded ? Math.max(-LEAN_MOST, Math.min(LEAN_MOST, pushSide * 0.008)) : 0;
      const ease = Math.min(1, dt * 7);
      this.leanAhead += (wantAhead - this.leanAhead) * ease;
      this.leanSide += (wantSide - this.leanSide) * ease;
      // And into the climb running up a slope or stairs, back a little going down: toward the way it runs.
      let wantSlope = 0;
      if (grounded && !beast && speed > SLOPE.least) {
        const dx = u.vel.x / speed, dz = u.vel.z / speed;
        const grade = gradeAlong(beastGroundOf(sim.collision), x, y, z, dx, dz, this.slopeNormal);
        if (grade !== null) wantSlope = slopeLean(grade);
      }
      this.slope += (wantSlope - this.slope) * Math.min(1, dt * SLOPE.ease);
      const toward = speed > 0.1 ? this.slope / speed : 0;
      body.lean(this.leanAhead + legsAhead * toward, this.leanSide + legsAcross * toward);
    }
    this.lastAhead = legsAhead;
    this.lastAcross = legsAcross;
    this.lastYaw = this.feetYaw;
    // Stunned (and not held in ice), the body reels.
    const reel = this.dazed.step(moveDt, this.downFor < 0 && u.alive && sim.isStunned(u) && !sim.isFrozen(u));
    // Thrown by a blow, it flails the way it flies until it comes down: how it flies, forward and to its right.
    const ry = this.group.rotation.y;
    const flyAhead = u.vel.x * Math.sin(ry) + u.vel.z * Math.cos(ry), flySide = -u.vel.x * Math.cos(ry) + u.vel.z * Math.sin(ry);
    const fly = this.flung.step(moveDt, flyAhead, flySide, u.grounded, this.downFor < 0 && u.alive);
    if (this.downFor >= 0 || !u.alive || this.form) this.climb.stop();
    const climb = this.climb.step(moveDt, u.grounded);
    // Dropping from a height, the legs reach down for the ground and the arms come out to balance.
    const drop = this.dropping.step(moveDt, y, u.grounded, this.downFor < 0 && u.alive && !beast, fly.amount <= 0 && climb.amount <= 0);
    if (beast) {
      // What the beast's head, back, tail and paws make of how it moves (beastLife.ts); down, the clips alone.
      const step = Math.max(dt, 1 / 240);
      const move = this.downFor < 0 && u.alive
        ? { speed, turn: turnGap(this.lastBeastYaw, this.beastYaw) / step, speeding: (speed - this.lastSpeed) / step, look: turnGap(this.beastYaw, this.yaw), pitch: u.pitch, grounded: u.grounded, ground: beastGroundOf(sim.collision), daze: reel, thrown: fly }
        : undefined;
      beast.update(moveDt, move);
      const falls = beast.life?.footfalls;
      if (kickDust && falls?.length) {
        const strength = (0.25 + 0.6 * Math.min(1, speed / 7)) * treadOf(u);
        for (const at of falls) kickDust(at, strength, groundUnder(sim.map, at.x, at.y + 0.2, at.z), false);
      }
    } else {
      // Feet onto steps and slopes while standing or walking on them; in the air, down or sunk into the ground, as the clips have them.
      body.standOn(groundOf(sim.collision), this.downFor < 0 && u.alive && u.grounded && this.airTime < 0.05 && this.buried < 0.01);
      body.daze(reel.amount > 0 ? reel : null);
      body.thrown(fly.amount > 0 ? fly : null);
      body.pullUp(climb.amount > 0 ? climb : null);
      body.drop(drop.amount > 0 ? drop : null);
      // Badly hurt, the hero stands bowed and breathes hard.
      body.wounded(this.downFor < 0 && u.alive ? woundOf(u.hp, u.maxHp) : 0);
      // Turning on the spot, the feet step round, the one on the side of the turn first.
      body.turnOnSpot(this.stepping, turnGap(this.feetYaw, this.yaw) > 0, planted && u.alive && !body.emoting);
      if (settle) body.settleFeet();
      if (body.emoting) body.update(moveDt);
      else body.update(moveDt, this.downFor < 0 ? u.pitch : 0, this.downFor < 0 ? turnGap(this.feetYaw, this.yaw) : 0);
      // Dust where each foot comes down: more at a run, and for a heavy tread.
      const falls = body.feet?.footfalls;
      if (kickDust && falls?.length) {
        const strength = (0.3 + 0.7 * Math.min(1, speed / 6)) * treadOf(u);
        for (const at of falls) kickDust(at, strength, groundUnder(sim.map, at.x, at.y + 0.2, at.z), false);
      }
    }
    // A hard landing throws it out all round, in a beast's shape too.
    if (this.landedHard > 0) {
      const at = this.group.position;
      if (kickDust && u.grounded) kickDust(at, (0.6 + this.landedHard) * treadOf(u), groundUnder(sim.map, at.x, at.y + 0.2, at.z), true);
      this.landedHard = 0;
    }
    this.lastBeastYaw = this.beastYaw;
    this.lastSpeed = speed;
    this.pointUp(dt);
    // Streaks behind the weapons as they swing, while they are in hand and the body is up.
    const armed = !beast && this.downFor < 0 && u.alive;
    for (const { trail, item } of this.trails) {
      if (!trail.mesh.parent) this.group.parent?.add(trail.mesh);
      // A weapon thrown, or put away for a moment, leaves no streak from the empty hand.
      trail.update(dt, armed && item.visible);
    }
  }

  /**
   * Puts soft shade on the ground where this body meets it: under each foot or paw, darkest planted and gone as it
   * lifts, and fainter and broader under its middle, fading as the body rises off the ground. A body seen through, or
   * sinking away when fallen, shades as faintly as it is drawn.
   */
  shadeGround(shade: ContactShade, sim: WorldView, eye?: THREE.Vector3): void {
    const body = this.body;
    if (!body || !this.group.visible) return;
    const g = this.group.position;
    if (eye && eye.distanceToSquared(g) > SHADE.far * SHADE.far) return;
    const fade = this.opacity * this.seen * (this.downFor < 0 ? 1 : Math.max(0, 1 - (this.downFor - 2.4) / 0.6));
    if (fade <= 0.01) return;
    const beast = this.beast;
    const turn = this.group.rotation.y;
    shadeAhead.set(Math.sin(turn), 0, Math.cos(turn));
    // Under the middle of the body: the ground below it, however high it is.
    const ground = shadeGroundOf(sim.collision);
    const life = beast?.life ?? null;
    const mid = life ? (life.fore + life.hind) / 2 : 0;
    const floor = ground(g.x + shadeAhead.x * mid, g.z + shadeAhead.z * mid, g.y, shadeUp);
    if (floor === null) return;
    const surface = floor - SOLE_GAP;
    const high = Math.max(0, g.y - surface);
    const spread = 1 + 0.4 * high;
    const long = life ? (life.fore - life.hind) / 2 + 0.3 : SHADE.bodyLong, wide = life ? life.across + 0.15 : SHADE.bodyWide;
    shadeAt.set(g.x + shadeAhead.x * mid, surface, g.z + shadeAhead.z * mid);
    shade.put(shadeAt, shadeUp, shadeAhead, long * spread, wide * spread, SHADE.body * fade * Math.max(0, 1 - high / SHADE.fades));
    // Under each foot or paw: on the ground just under it, in the shape of a foot laid the way the body faces.
    const soles = life ? life.soles : body.feet?.soles;
    if (!soles || high > SHADE.footLifts + 0.3) return;
    const feet = groundOf(sim.collision);
    const size = life ? Math.min(1, 0.35 * life.across / SHADE.footWide) : 1;
    for (const sole of soles) {
      sole.bone.getWorldPosition(shadeAt);
      const under = feet(shadeAt.x, shadeAt.z, surface + SOLE_GAP, shadeUp);
      if (under === null) continue;
      const lifted = Math.max(0, shadeAt.y - (under - SOLE_GAP) - sole.rest);
      const strength = SHADE.foot * fade * Math.max(0, 1 - lifted / SHADE.footLifts) ** 1.5;
      if (!life) shadeAt.addScaledVector(shadeAhead, SHADE.toe);
      shadeAt.y = under - SOLE_GAP;
      shade.put(shadeAt, shadeUp, shadeAhead, SHADE.footLong * size, SHADE.footWide * size, strength);
    }
  }

  /**
   * While the body holds its weapon arm up to the sky, the weapon itself is turned in the hand to point straight
   * up: the clip only throws the arm up, and leaves whatever the hand holds lying on its side.
   */
  private pointUp(dt: number): void {
    const hand = this.rightHand, tip = this.tip;
    if (!hand || !tip || !this.body) return;
    const want = this.body.raised && !this.beast ? 1 : 0;
    if (want === 0 && this.lift === 0) return;
    this.lift += (want - this.lift) * Math.min(1, dt * 12);
    if (this.lift < 0.01) this.lift = 0;
    hand.quaternion.copy(this.handRest);
    if (this.lift === 0) return;
    hand.updateWorldMatrix(true, true);
    const along = tip.getWorldPosition(v2).sub(hand.getWorldPosition(v1));
    if (along.lengthSq() < 0.01) return;
    // The turn that stands the weapon on end, taken part of the way while it rises and settles.
    q1.setFromUnitVectors(along.normalize(), SKYWARD);
    q2.identity().slerp(q1, this.lift);
    hand.parent!.getWorldQuaternion(q1);
    hand.quaternion.copy(q1).invert().multiply(q2).multiply(q1).multiply(this.handRest);
  }

  /** Where a bolt leaves this hero's weapon. False until the weapon is in hand. */
  muzzle(out: THREE.Vector3): boolean {
    if (!this.tip || this.form !== '' || !this.group.visible) return false;
    this.tip.getWorldPosition(out);
    return true;
  }

  /** Puts the team colour on again: the enemy's colour was changed in the settings. */
  repaint(): void {
    if (this.body) this.dress(this.body);
    for (const beast of this.beasts.values()) this.dress(beast);
  }

  /**
   * The weapons in the player's own hands fade with their body as the eye over their shoulder comes up to them: a
   * staff left whole beside a body half gone would stand across the picture alone. Their materials are shared with
   * every other hero carrying the same weapon, so the first fade gives these their own.
   */
  private fadeItems(share: number): void {
    if (share === this.itemsSeen) return;
    const wasSolid = this.itemsSeen >= 1, solid = share >= 1;
    const first = this.itemMaterials.length === 0;
    this.itemsSeen = share;
    if (first) {
      for (const item of [this.rightItem, this.leftItem]) {
        item?.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) return;
          const own = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((mat) => ownSurface(mat));
          // A blade's glow is see-through to begin with: each is put back as it was once the weapon is whole again.
          for (const mat of own) this.itemMaterials.push({ mat, opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite });
          mesh.material = Array.isArray(mesh.material) ? own : own[0]!;
        });
      }
    }
    for (const kept of this.itemMaterials) {
      const { mat } = kept;
      mat.opacity = kept.opacity * share;
      if (wasSolid === solid && !first) continue;
      const transparent = solid ? kept.transparent : true, depthWrite = solid ? kept.depthWrite : false;
      if (mat.transparent !== transparent || mat.depthWrite !== depthWrite) {
        mat.transparent = transparent;
        mat.depthWrite = depthWrite;
      }
    }
  }

  dispose(): void {
    this.gone = true;
    this.takeBack();
    this.group.removeFromParent();
    this.body?.dispose();
    for (const { mat } of this.itemMaterials) mat.dispose();
    for (const { trail } of this.trails) trail.dispose();
    for (const beast of this.beasts.values()) beast.dispose();
    if (this.setAuraRing) {
      this.setAuraRing.geometry.dispose();
      this.setAuraRing.removeFromParent();
      this.setAuraRing = null;
    }
    this.setAuraMat?.dispose();
    this.setAuraMat = null;
    if (this.mountVis) {
      this.mountVis.group.removeFromParent();
      for (const geo of this.mountVis.geos) geo.dispose();
      for (const mat of this.mountVis.mats) mat.dispose();
      this.mountVis = null;
    }
  }
}

/** A skeleton or a totem. It is made when the rules add the unit and leaves a moment after the unit does. */
class SummonActor {
  readonly group = new THREE.Group();
  private body: Biped | null = null;
  private glow: THREE.Sprite | null = null;
  private age = 0;
  /** Seconds since the unit left the rules, or -1 while it is still there. */
  leftFor = -1;
  private flash = 0;
  private yaw: number;
  private gone = false;
  /** The band round a totem, in its team's colour. */
  private band: THREE.MeshStandardMaterial | null = null;
  /** Blows struck so far, so that each comes back the other way. */
  private strokes = 0;

  constructor(
    /** The unit as the match holds it now. Online the object is swapped for another with the same id, so it is set again each frame. */
    public unit: Unit,
    private readonly friend: boolean,
  ) {
    this.yaw = unit.yaw;
    this.group.position.set(unit.pos.x, unit.pos.y, unit.pos.z);
    this.group.rotation.y = this.yaw + Math.PI;
    this.load().catch((error: unknown) => console.warn('Oathfire: a summoned unit did not load.', error));
  }

  private get walks(): boolean {
    return WALKERS.has(this.unit.summon!.kind);
  }

  private async load(): Promise<void> {
    const kind = this.unit.summon!.kind;
    const file = await loadFile(SUMMON_FILES[kind]);
    const made = MADE_TALL[kind];
    const size = made ? this.unit.height / made : 1;
    if (this.walks) {
      const clips = await loadClips();
      if (this.gone) return;
      const biped = new Biped(file, clips, { light: kind !== 'ossuaryGiant', holdRight: false, holdLeft: false });
      biped.root.scale.multiplyScalar(size);
      this.body = biped;
      this.repaint();
      await warmShaders(biped.root);
      if (this.gone) return;
      this.group.add(biped.root);
      if (kind === 'rusher') {
        // A skeleton that is going to burst carries the light of it in its chest, so it can be told from one that only bites.
        this.glow = glowSprite(new THREE.Color(0.5, 1.5, 0.55), 0.9, true);
        this.glow.position.set(0, this.unit.height * 0.62, 0);
        this.group.add(this.glow);
      }
      return;
    }
    if (this.gone) return;
    const totem = file.scene.clone(true);
    totem.scale.multiplyScalar(size);
    totem.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh.name === 'team_band') {
        // The band round a totem says whose it is.
        this.band ??= new THREE.MeshStandardMaterial({ emissiveIntensity: 1.4, roughness: 0.6 });
        mesh.material = this.band;
        this.repaint();
      } else {
        const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (mat && hasPbrMaps(mat)) sharpenMaps(mat);
      }
    });
    await warmShaders(totem);
    if (this.gone) return;
    this.group.add(totem);
    const crown = totem.getObjectByName('crown');
    const tone = TOTEM_GLOW[kind] ?? [1, 1, 1];
    this.glow = glowSprite(new THREE.Color(...tone), 1.3, true);
    this.glow.position.copy(crown?.position ?? new THREE.Vector3(0, 1.6, 0)).multiplyScalar(size);
    this.group.add(this.glow);
  }

  /** Puts the team colour on again: the enemy's colour was changed in the settings. */
  repaint(): void {
    const color = this.friend ? TEAM_COLORS.friend : TEAM_COLORS.foe;
    this.body?.skin.setRim(color, this.friend ? FRIEND_RIM : FOE_RIM, RIM_KEPT_NEAR);
    this.band?.color.setHex(color);
    this.band?.emissive.setHex(color);
  }

  handle(ev: SimEvent): void {
    const id = this.unit.id, body = this.body;
    if (ev.type === 'melee' && ev.unit === id) {
      // A skeleton's blows come across one way and back the other, the whole body in them, as a hero's do.
      const back = this.strokes++ % 2 === 1;
      body?.shot(back ? 'swing_back' : 'swing_down', true, SKELETON.swingPace);
      body?.blow(back ? -1 : 1, blowStrength(SKELETON.heft, 0));
    } else if (ev.type === 'burst' && ev.unit === id) {
      // The giant brings both fists down on the ground before it; a rusher flings its arms up as it bursts.
      if (this.unit.summon!.kind === 'ossuaryGiant') {
        body?.shot('swing_down', true, SKELETON.smashPace);
        body?.blow(1, blowStrength(SKELETON.giantHeft, 0));
      } else body?.shot('cast_ult', true, 1.7);
    } else if (ev.type === 'damage' && ev.target === id) {
      this.flash = 1;
      // Knocked away from the blow, the hips too, as a hero is (rig.ts `flinch`, stagger.ts).
      const u = this.unit;
      let dx = ev.pos.x - u.pos.x, dz = ev.pos.z - u.pos.z;
      if (Math.hypot(dx, dz) < 0.05) {
        dx = -Math.sin(this.yaw);
        dz = -Math.cos(this.yaw);
      }
      const heft = u.summon!.kind === 'ossuaryGiant' ? SKELETON.giantHeft : SKELETON.heft;
      body?.flinch(dx, dz, ev.amount / Math.max(1, u.maxHp * 0.22), heft);
    } else if (ev.type === 'summonEnd' && ev.unit === id && ev.reason === 'defeated') body?.fall();
  }

  /**
   * Returns false once it has gone from view and can be thrown away. `ground` is what its feet stand on, and `eye`
   * where the player's eye is: a body the eye is in is not drawn.
   */
  update(alpha: number, dt: number, time: number, ground: Ground | null = null, eye?: THREE.Vector3): boolean {
    const u = this.unit;
    this.age += dt;
    if (this.leftFor >= 0) {
      this.group.visible = true;
      this.leftFor += dt;
      this.body?.fall();
      // Skeletons crumble where they stood; a totem sinks back into the ground.
      this.group.position.y -= dt * (this.walks ? (this.leftFor > 1 ? 1.1 : 0) : 3);
      this.body?.update(dt);
      return this.leftFor < (this.walks ? 2.4 : 0.6);
    }
    const x = u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha;
    const y = u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha;
    const z = u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha;
    // Everything called up rises out of the ground.
    const risen = Math.min(1, this.age / 0.35);
    const height = u.height;
    this.group.position.set(x, y - (1 - risen * risen * (3 - 2 * risen)) * height, z);
    this.group.visible = eye === undefined || !eyeInside(eye, x, y, z, u.radius, height);
    this.flash = Math.max(0, this.flash - dt * 7);
    if (this.body) {
      const speed = Math.hypot(u.vel.x, u.vel.z);
      if (speed > 0.3) this.yaw = turnToward(this.yaw, Math.atan2(-u.vel.x, -u.vel.z), Math.min(1, dt * 10));
      else this.yaw = turnToward(this.yaw, u.yaw, Math.min(1, dt * 10));
      this.group.rotation.y = this.yaw + Math.PI;
      this.body.setLoop(speed > 0.4 ? 'run_fwd' : 'idle', speed > 0.4 ? Math.min(1.4, Math.max(0.6, speed / (u.summon!.kind === 'ossuaryGiant' ? 6.5 : 4.2))) : 1);
      this.body.skin.setFlash(this.flash);
      // Once risen out of the ground, its feet stand on what is under them, as a hero's do (footIk.ts).
      this.body.standOn(ground, risen >= 1 && u.alive && u.grounded);
      this.body.update(dt);
    }
    if (this.glow) {
      // A totem's light breathes. The light in a rusher's chest races.
      const beat = 0.75 + Math.sin(time * (this.body ? 17 : 4) + u.id) * 0.2 + this.flash * 0.6;
      this.glow.scale.setScalar(1.25 * beat);
      this.glow.material.opacity = 0.75 * beat;
    }
    return true;
  }

  dispose(): void {
    this.gone = true;
    this.group.removeFromParent();
    this.body?.dispose();
  }
}

export class Actors {
  private readonly heroes = new Map<number, HeroActor>();
  private readonly summons = new Map<number, SummonActor>();
  /** The player's own hero, drawn only while the eye is outside them: over their shoulder, or stood back to watch them emote. */
  private own: HeroActor | null = null;
  private ownShown = false;
  /** Done when every hero's body has arrived, or failed to. */
  ready: Promise<void> = Promise.resolve();
  /** The soft shade where bodies meet the ground. */
  private readonly shade = new ContactShade();

  constructor(
    /** Where the bodies are put: the scene, or a group in it. */
    private readonly scene: THREE.Object3D,
    /** The seats to draw, all but `me`, whose team decides friend and foe. A replay passes seats of its own. */
    private readonly session: Pick<Sitting, 'seats' | 'me'>,
    /** Draw the lighter meshes. */
    private readonly light: boolean,
  ) {
    scene.add(this.shade.mesh);
    this.sync();
  }

  /**
   * Gives every seat but the player's own a body, and takes away the body of any seat that is no
   * longer in the match. Called again when a seat changes hands, which online is whenever
   * someone joins or leaves; the seats that did not change keep the bodies they have.
   */
  sync(): void {
    const { session, scene } = this;
    const mine = session.me;
    const kept = new Set<HeroActor>();
    const made: Promise<void>[] = [];
    if (this.own && !this.own.matchesSeat(mine)) {
      this.own.dispose();
      this.own = null;
    }
    if (!this.own && session.seats.includes(mine)) {
      this.own = new HeroActor(mine, true, this.light, true);
      this.own.group.visible = false;
      scene.add(this.own.group);
      made.push(this.own.ready);
    }
    for (const seat of session.seats) {
      if (seat === mine) continue;
      let actor = [...this.heroes.values()].find((a) => a.matchesSeat(seat));
      if (!actor) {
        actor = new HeroActor(seat, seat.team === mine.team, this.light);
        scene.add(actor.group);
        made.push(actor.ready);
      }
      kept.add(actor);
    }
    for (const actor of this.heroes.values()) if (!kept.has(actor)) actor.dispose();
    this.heroes.clear();
    for (const actor of kept) this.heroes.set(actor.seat.unit.id, actor);
    // What a hero in this match can call up is fetched now, so the first totem or thrall appears when it is called.
    const called = new Set<string>();
    for (const seat of session.seats) for (const kind of CALLED_BY[seat.hero] ?? []) called.add(SUMMON_FILES[kind]);
    const summons = [...called].map((path) => loadFile(path).catch(() => undefined));
    this.ready = Promise.all([this.ready, ...made, ...summons]).then(() => undefined);
  }

  /** Infuses the player's own 3D hero Fresnel rim with their equipped Campaign Relic Set prestige aura. */
  setOwnRimAccent(color: THREE.ColorRepresentation | null, strength = 0.65): void {
    this.own?.setRimAccent(color, strength);
  }

  handle(ev: SimEvent): void {
    for (const actor of this.heroes.values()) actor.handle(ev);
    for (const actor of this.summons.values()) actor.handle(ev);
    this.own?.handle(ev);
  }

  /** A hero makes an emote, the player's own among them. False if their body cannot just now. */
  emote(unit: number, id: EmoteId): boolean {
    return this.actorOf(unit)?.emote(id) ?? false;
  }

  /** Lets go of a hero's emote. */
  endEmote(unit: number): void {
    this.actorOf(unit)?.endEmote();
  }

  /** True while a hero, the player's own among them, is making an emote. */
  emoting(unit: number): boolean {
    return this.actorOf(unit)?.emoting ?? false;
  }

  /**
   * Draws the player's own hero, or stops: the eye goes out over their shoulder or stands back to watch them emote,
   * or comes back. `share` is how much of the body is drawn, 0 to 1: less with the eye close behind their head.
   */
  showOwn(on: boolean, share = 1): void {
    this.ownShown = on;
    if (this.own) this.own.seen = share;
  }

  /** The body of a hero, the player's own among them. */
  private actorOf(unit: number): HeroActor | undefined {
    return this.own?.seat.unit.id === unit ? this.own : this.heroes.get(unit);
  }

  /** Which body (male or female) a hero is wearing, or undefined if not a hero. */
  bodyOf(unit: number): Body | undefined {
    return this.actorOf(unit)?.seat.body;
  }

  /** A hero makes a team call: they gesture with it (callMoves.ts). */
  gesture(unit: number, call: CallId): void {
    this.actorOf(unit)?.gesture(call);
  }

  /** Holds a hero's body all but still for so many seconds: a blow of the player's has just landed on them. */
  stop(unit: number, seconds: number): void {
    this.actorOf(unit)?.stop(seconds);
  }

  /** Holds the player's own 3rd-person body all but still for `seconds` (local visual hitstop in OTS). */
  stopOwn(seconds: number): void {
    if (seconds > 0) this.own?.stop(seconds);
  }

  /** `eye` is where the player's eye is, so that a body it is inside is not drawn. */
  update(sim: WorldView, alpha: number, dt: number, time: number, eye?: THREE.Vector3): void {
    setSkinTime(time);
    for (const actor of this.heroes.values()) actor.update(sim, alpha, dt, eye);
    // The player's own body moves on while it emotes, seen or not, so it is ready the moment the eye stands back.
    const own = this.own;
    if (own && (this.ownShown || own.emoting)) {
      own.update(sim, alpha, dt, eye);
      if (!this.ownShown) own.group.visible = false;
      own.tickSetAura(time, own.group.visible && own.seen > 0.25);
    } else if (own) {
      own.group.visible = false;
      own.tickSetAura(time, false);
    }
    this.shade.begin();
    for (const actor of this.heroes.values()) actor.shadeGround(this.shade, sim, eye);
    if (own?.group.visible) own.shadeGround(this.shade, sim, eye);
    this.shade.end();
    // Summoned units come and go with the rules.
    for (const unit of sim.units) {
      if (!unit.summon || this.summons.has(unit.id)) continue;
      const actor = new SummonActor(unit, unit.team === this.session.me.team);
      this.scene.add(actor.group);
      this.summons.set(unit.id, actor);
    }
    for (const [id, actor] of this.summons) {
      if (actor.leftFor < 0) {
        // Online, the stand-in shown the moment a unit is called up gives way to the server's own unit with the same id.
        const now = sim.unit(id);
        if (now?.summon) actor.unit = now;
        else actor.leftFor = 0;
      }
      if (!actor.update(alpha, dt, time, groundOf(sim.collision), eye)) {
        actor.dispose();
        this.summons.delete(id);
      }
    }
  }

  /** Where a bolt leaves a hero's weapon. False if that hero has no body in the world yet, or it is not drawn. */
  muzzle(unitId: number, out: THREE.Vector3): boolean {
    return this.actorOf(unitId)?.muzzle(out) ?? false;
  }

  /** True if the hero can be seen at all (a foe under a shroud cannot). */
  shown(unitId: number): boolean {
    return this.heroes.get(unitId)?.group.visible ?? true;
  }

  /** Puts the team colours on every body again: the enemy's colour was changed in the settings. */
  repaint(): void {
    for (const actor of this.heroes.values()) actor.repaint();
    for (const actor of this.summons.values()) actor.repaint();
    this.own?.repaint();
  }

  dispose(): void {
    for (const actor of this.heroes.values()) actor.dispose();
    for (const actor of this.summons.values()) actor.dispose();
    this.shade.mesh.removeFromParent();
    this.shade.dispose();
    this.own?.dispose();
    this.own = null;
    this.heroes.clear();
    this.summons.clear();
  }
}
