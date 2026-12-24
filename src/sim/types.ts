// Shared shapes for the game rules. Everything here is plain data, so a match
// can be copied, sent over the network or compared between two runs.

import type { BoonId } from './boons';
import type { Body, Build, HeroId } from './data';
import type { ItemLevels } from './itemStore';
import type { DummySpawn, FriendlyDummy, SpawnPoint } from './map';
import type { Mover } from './physics';
import type { DetonationKind, PrimerKind } from './synergy';
import type { V3 } from './vec';

/** Button bits in an input command. */
export const BTN = {
  FIRE: 1,
  ALT: 2,
  JUMP: 4,
  Q: 8,
  F: 16,
  ULT: 32,
} as const;

/** One player's input for one tick. The same shape is sent to the match server. */
export interface InputCmd {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Forward, -1 (back) to 1 (forward). */
  moveZ: number;
  yaw: number;
  pitch: number;
  buttons: number;
}

export const NO_INPUT: InputCmd = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };

export type CooldownSlot = 'alt' | 'q' | 'f';

// ------------------------------------------------------------------ effects

/**
 * Something that changes a unit for a while.
 *
 * - `slow` and `haste`: `value` multiplies movement speed.
 * - `guard`: `value` multiplies damage taken.
 * - `immune`: cannot be hurt, slowed, rooted or stunned.
 * - `phased`: as `immune`, and shots pass straight through.
 * - `stealth`: invisible, and cannot be picked out by an aimed ability. With a `value` of 1 it ends when its wearer hurts someone.
 * - `dot`: `value` damage on every pulse (poison, burning).
 * - `hot`: `value` healing on every pulse.
 * - `mark`: the source's next direct hit deals `value` bonus damage.
 * - `steady`: cannot be slowed, rooted, stunned or thrown. It can still be hurt.
 * - `brittle`: `value`, above 1, multiplies damage taken from everyone.
 */
export type EffectKind = 'slow' | 'haste' | 'guard' | 'immune' | 'phased' | 'stealth' | 'dot' | 'hot' | 'mark' | 'steady' | 'brittle';

export interface Effect {
  kind: EffectKind;
  /** The ability that applied it. A unit holds one effect per kind, ability and source. */
  ability: string;
  /** Unit id of whoever applied it. */
  source: number;
  /** The tick on which it ends. */
  until: number;
  value: number;
  /** Ticks between pulses for `dot` and `hot`, otherwise 0. */
  interval: number;
  nextPulse: number;
}

/** Extra health that soaks damage first and fades when its time is up. */
export interface Shield {
  ability: string;
  source: number;
  amount: number;
  until: number;
}

// -------------------------------------------------------------------- units

/** A movement that overrides walking for a moment: a charge, a dash, a flight. */
export interface Dash {
  ability: string;
  vel: V3;
  ticks: number;
  /** False for flight: the dash ignores gravity and can climb. */
  gravity: boolean;
  /** True if running into something ends the dash. False for a flight that rises over what is in its way. */
  stopsAtWalls: boolean;
}

/** A pull-up onto a ledge, in progress. */
export interface Climb {
  /** Where the feet were when the hero took hold, and where they will stand on top. */
  from: V3;
  to: V3;
  /** Ticks gone, and ticks the whole pull-up takes. */
  t: number;
  ticks: number;
  /** Of those, the ticks spent going up, if not `CLIMB.upShare` of them (`LIFT.upShare` for a rope). */
  up?: number;
  /** Which of the map's rope lifts this is a ride up, if it is one rather than a pull-up onto a ledge. */
  lift?: number;
}

/** Speed a face took from a hero in the air, kept for when they clear its top (`HeroState.lip`). */
interface Lip {
  /** The level velocity they had before they met it. */
  x: number;
  z: number;
  /** The height of their soles when they met it: they must rise above it, or step up onto its top, to have it back. */
  y: number;
  /** The level speed the face left them with. */
  left: number;
  /** Ticks it is kept for. */
  ticks: number;
  /** Ticks gone since it was taken. */
  t: number;
}

export interface HeroState {
  heroId: HeroId;
  /** Which version of the hero is shown. It changes nothing about how they play. */
  body: Body;
  /** Which form of the ability sits on each button. Set when the hero joins and fixed for the match. */
  build: Build;
  lastButtons: number;
  jumpBuffer: number;
  coyote: number;
  /** Jumps made in the air since the hero last stood on the ground. Only a hero whose kit allows one can make any. */
  airJumps: number;
  /** Ticks until each button can be used again. 0 while a button that holds several charges has one in hand. */
  cooldown: Record<CooldownSlot, number>;
  /** Full length of each cooldown in ticks, for the HUD. */
  cooldownMax: Record<CooldownSlot, number>;
  /**
   * For a button that holds more than one use (`chargesMax` above 1): how many are in hand, and the ticks until
   * the next comes back. They come back one at a time, each after the full cooldown. Other buttons keep 1 and 0.
   */
  charges: Record<CooldownSlot, number>;
  chargesMax: Record<CooldownSlot, number>;
  recharge: Record<CooldownSlot, number>;
  /** Ticks for which a pressed ability stays queued. */
  buffer: Record<CooldownSlot, number>;
  /** Ticks until the primary attack can fire again. */
  fireTimer: number;
  charging: boolean;
  /** 0 to 1 while charging. */
  charge: number;
  /** 0 to 100. */
  ult: number;
  /** True while an ultimate is running, so it cannot refill itself. */
  ultLocked: boolean;
  targeting: boolean;
  targetPos: V3 | null;
  /** The hero's current form or pose, for drawing: '' normally, or 'shield', 'mist', 'veiled', 'cat', 'bear'. */
  stance: string;
  /** A 0 to 1 meter each hero uses for its own purpose (shield strength, time left in a form). */
  gauge: number;
  dash: Dash | null;
  /** A pull-up onto a ledge, while one is under way. */
  climb: Climb | null;
  /**
   * The run a ledge's face took from a hero in the air, kept a moment in case they clear its top: then they have it
   * back and go on over at the pace they came at. Null when none is kept.
   */
  lip: Lip | null;
  /** True during a leap: there is no steering until the hero lands. */
  airLock: boolean;
  /** State that belongs to this hero's own kit. Plain data. */
  kit: object;
  mover: Mover;
  spawn: SpawnPoint;
  /** Last tick of an active Oathstep perfect-counter window (0 when inactive). */
  oathstepUntil?: number;
  /** True while an Oathstep counter-stagger window is active. */
  oathstepBuffed?: boolean;
  /** Authoritative Oath heat meter (`0..100`). */
  oathMeter?: number;
  /** True while the hero's Oath is Lit (+12% cooldown haste + active Bounty). */
  oathLit?: boolean;
  /** Active Oath Boons on this hero. */
  boons?: BoonId[];
}

interface DummyState {
  spawn: DummySpawn;
  tough: boolean;
  /** 0 to 1 along the rail. */
  railT: number;
  railDir: 1 | -1;
  /**
   * A way to walk back and forth along in place of the spawn's rail, from `from` to `to` at `speed` metres a
   * second, as the practice yard's controls give its standing dummies. Its place along it is `railT`.
   */
  sway?: { from: V3; to: V3; speed: number } | null;
  lastHurtTick: number;
  /** The kind of friend it is, or null for a target. */
  friendly: FriendlyDummy | null;
  /** When a heal or a shield last reached it. A friendly dummy left alone a while after one loses health again. */
  lastMendTick: number;
}

export type SummonKind =
  | 'thrall'
  | 'ossuaryGiant'
  | 'wellspringTotem'
  | 'graniteTotem'
  | 'thunderheadTotem'
  | 'rusher'
  | 'boneThane'
  | 'tideThrall'
  | 'springTotem'
  | 'mireTotem'
  | 'shudderstoneTotem'
  | 'deepwellTotem';

/** Something a hero called up that stands or fights on its own: a skeleton, a totem. */
interface SummonState {
  kind: SummonKind;
  /** Unit id of the hero it belongs to. */
  owner: number;
  endTick: number;
  /** Present on summons that walk. */
  mover: Mover | null;
  /**
   * True for summons that walk (skeletons). False for those that stand where they were put (totems), which an
   * enemy cannot walk through. Kept apart from `mover`, which is never sent: a player's game knows which is which.
   */
  walks: boolean;
  /** Unit id it is chasing, or 0. */
  target: number;
  /** The tick of its next attack or pulse. */
  nextActTick: number;
}

export interface Unit {
  id: number;
  kind: 'hero' | 'dummy' | 'summon' | 'raid';
  team: number;
  /** Feet position. */
  pos: V3;
  /** Feet position one tick ago, for smooth drawing between ticks. */
  prevPos: V3;
  vel: V3;
  yaw: number;
  pitch: number;
  /** The size shots are tested against. */
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  /** The total of `shields`. */
  shield: number;
  shields: Shield[];
  effects: Effect[];
  alive: boolean;
  /** True once a summon is gone for good. It leaves the unit list at the end of the tick. */
  removed: boolean;
  grounded: boolean;
  /** Tick at which a defeated unit comes back, or -1. */
  respawnTick: number;
  /** Rooted in place until this tick. */
  frozenUntil: number;
  /** The ability behind the current root, for drawing ice or brambles. */
  rootAbility: string;
  /** Stunned until this tick: rooted and unable to act. */
  stunnedUntil: number;
  /** Knocked back until this tick: steering is weak. */
  knockUntil: number;
  lastControlTick: number;
  controlChain: number;
  lastDamagedTick: number;
  /** Last tick this hero dealt damage or fired an offensive ability (drives Out-of-Combat regen). */
  lastCombatTick?: number;
  /** True while Out-of-Combat health regeneration is actively mending this hero. */
  oocRegen?: boolean;
  /** In-match Credits available to spend at the Spawn Item Store. */
  credits?: number;
  /** Purchased tactical items (Tier 1..3 per item id, up to 4 slots). */
  items?: ItemLevels;
  /** Active elemental Primer sitting on this unit for Oath Detonations. */
  primer?: { kind: PrimerKind; source: number; until: number } | null;
  /** Authoritative Oath heat meter (`0..100`). */
  oathMeter?: number;
  /** True while the unit's Oath is Lit (+12% cooldown haste + active Bounty). */
  oathLit?: boolean;
  /** Last tick of an active Oathstep perfect-counter window. */
  oathstepUntil?: number;
  /** True while an Oathstep counter-stagger window is active. */
  oathstepBuffed?: boolean;
  /** Active Oath Boons applied to this unit. */
  boons?: BoonId[];
  /** Current stagger progress toward a Stagger Break. */
  stagger?: number;
  /** Stagger bar capacity (undefined / 0 for normal units without a stagger gauge). */
  staggerMax?: number;
  /** Tick until which this unit is Stagger Broken (takes 1.65x damage). */
  staggeredUntil?: number;
  hero?: HeroState;
  dummy?: DummyState;
  summon?: SummonState;
  /** Lightweight combat proxy bridging Sim attacks/primers directly to a Raid/Campaign Boss or Mob. */
  raidProxy?: { kind: 'boss' | 'mob'; raidId: number };
}

// ----------------------------------------------------- things in the world

export type ProjectileKind =
  | 'cinderBolt'
  | 'hurledAxe'
  | 'returningAxe'
  | 'sparkFan'
  | 'thrownRing'
  | 'lingeringCinder'
  | 'hatchet'
  | 'noonstar'
  | 'marrowLance'
  | 'knucklebone'
  | 'corpseCandle'
  | 'knife'
  | 'venomBlade'
  | 'barbedKnife'
  | 'hemlockFlask'
  | 'giftBlade'
  | 'thorn'
  | 'longthorn'
  | 'rebuke'
  | 'tithe'
  | 'skyfork';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  owner: number;
  team: number;
  pos: V3;
  prevPos: V3;
  dir: V3;
  speed: number;
  radius: number;
  dieTick: number;
  /** Where it was launched from. */
  origin: V3;
  /** Downward pull. 0 flies dead straight. */
  gravity: number;
  /** True if it carries on through the enemies it hits. */
  pierce: boolean;
  /** Units a piercing projectile has already struck. */
  struck: number[];
  /** Its direct damage. A barrier that stops it takes this much. */
  power: number;
  /** Unit id it is flying home to, turning toward them every tick, or 0 for a shot that flies its own path. */
  seek: number;
}

export type StrikeKind =
  | 'cinderfall'
  | 'snaringRoots'
  | 'scorchedExit'
  | 'ember'
  | 'riftcleave'
  | 'starfallRide'
  | 'arrestingLight'
  | 'boltFromTheBlue'
  | 'sunhammer';

/** A delayed area hit, such as a meteor on its way down or roots about to surface. */
export interface Strike {
  id: number;
  kind: StrikeKind;
  owner: number;
  team: number;
  pos: V3;
  /** Radius of a circle, or half the width of a line. */
  radius: number;
  startTick: number;
  impactTick: number;
  /** For a line: its direction and length from `pos`. A circle has length 0. */
  yaw: number;
  length: number;
  /**
   * For a strike sent at one thing and nothing else: the id of the unit or the barrier it falls on,
   * wherever that has got to by then. 0 falls on the bare ground at `pos` and hurts no one.
   */
  target?: number;
  /** The strength it was sent with, for a strike whose strength is settled when it is called. */
  power?: number;
}

export type ZoneKind =
  | 'sunward'
  | 'aegis'
  | 'vigil'
  | 'emberRain'
  | 'cinderPatch'
  | 'emberTrail'
  | 'pilgrimsHalo'
  | 'scouringLight'
  | 'paleAcre'
  | 'hemlockCloud'
  | 'caltrops'
  | 'briarPatch'
  | 'carriedVigil';

/** A healing draught on a match map's side route: drunk by the first hurt hero to reach it, and back a while later. */
export interface Draught {
  id: number;
  /** Where it stands, on the ground. */
  pos: V3;
  /** The tick from which it stands there to be drunk. At or before the match's tick, it is there now. */
  back: number;
}

/** A circle on the ground that does something to those inside it, pulse after pulse. */
export interface Zone {
  id: number;
  kind: ZoneKind;
  owner: number;
  team: number;
  pos: V3;
  radius: number;
  startTick: number;
  endTick: number;
  /** Ticks between pulses. */
  interval: number;
  nextPulse: number;
}

export type BarrierKind =
  | 'towerShield'
  | 'lightwall'
  | 'plantedShield'
  | 'rimewall'
  | 'rollingDawn'
  | 'curtainOfDay';

/**
 * An upright rectangle that stops the other team's shots, beams, blasts and
 * swings. Its own team shoots straight through it, and anyone can walk through.
 */
export interface Barrier {
  id: number;
  kind: BarrierKind;
  owner: number;
  team: number;
  /** Centre of the rectangle. */
  pos: V3;
  /** The way it faces. */
  yaw: number;
  halfWidth: number;
  halfHeight: number;
  hp: number;
  maxHp: number;
  /** Tick on which it fades, or -1 if it stays until removed. */
  endTick: number;
}

// ------------------------------------------------------------------- events

/** Things that happened this tick. The rules emit them; graphics and sound react. */
export type SimEvent =
  // Shots.
  | { type: 'fire'; unit: number; ability: ProjectileKind; origin: V3; dir: V3; projectile: number }
  | { type: 'impact'; kind: ProjectileKind; pos: V3; normal: V3; hitUnit: number | null; projectile: number }
  // Health.
  | {
      type: 'damage';
      target: number;
      source: number;
      /** Everything the hit took off, shield included. */
      amount: number;
      /** The part of `amount` that a shield soaked up. */
      absorbed: number;
      /** Whose shields soaked it up, and how much each. Left out when no shield did. */
      soaked?: { source: number; amount: number }[];
      pos: V3;
      ability: string;
      killed: boolean;
      /** True when a Campaign PRD critical strike triggered on this hit. */
      crit?: boolean;
      /** True when this hit struck a Boss weakpoint core. */
      weakpoint?: boolean;
    }
  | { type: 'heal'; target: number; source: number; amount: number; ability: string }
  | { type: 'shield'; target: number; source: number; amount: number; duration: number; ability: string }
  /** A hit that did nothing because its target cannot be hurt right now. */
  | { type: 'immune'; target: number; source: number; pos: V3; ability: string }
  | { type: 'death'; unit: number; pos: V3; killer: number | null }
  | { type: 'respawn'; unit: number }
  | { type: 'mend'; unit: number }
  // Effects and control.
  | { type: 'effect'; unit: number; kind: EffectKind; ability: string; source: number; duration: number }
  | { type: 'effectEnd'; unit: number; kind: EffectKind; ability: string }
  | { type: 'frozen'; unit: number; duration: number; ability: string }
  | { type: 'stun'; unit: number; duration: number }
  | { type: 'knock'; unit: number }
  | { type: 'cleanse'; unit: number }
  // Abilities in general.
  /** An ability was used. `target` is the unit it was used on, if any. */
  | { type: 'cast'; unit: number; ability: string; pos: V3; dir: V3; target: number | null }
  /** An ability went off in a circle around `pos`. */
  | { type: 'burst'; unit: number; ability: string; pos: V3; radius: number; hits: number }
  /** A swing of claws or a weapon. */
  | { type: 'melee'; unit: number; ability: string; hits: number }
  /**
   * One pulse of a beam that is held on: where it starts, where it stops and how
   * many it burned. Between pulses the beam is drawn from the hero's own eye.
   */
  | { type: 'ray'; unit: number; ability: string; from: V3; to: V3; hits: number }
  /** A thrown weapon came back to its owner's hand. */
  | { type: 'catch'; unit: number; ability: string; projectile: number }
  /** A line of lightning between two points. */
  | { type: 'arc'; unit: number; ability: string; from: V3; to: V3 }
  | { type: 'channelStart'; unit: number; ability: string; target: number }
  | { type: 'channelEnd'; unit: number; ability: string }
  | { type: 'stance'; unit: number; stance: string }
  /** An aimed ability was pressed with nobody to use it on. Nothing was spent. */
  | { type: 'noTarget'; unit: number; ability: string }
  | { type: 'teleport'; unit: number; from: V3; to: V3 }
  | { type: 'ultReady'; unit: number }
  // The pyromancer's own.
  | { type: 'chargeStart'; unit: number }
  /** The charged lance. `bounce` is where it glanced off a wall on its way from `from` to `to`, if it did. */
  | { type: 'beam'; unit: number; from: V3; to: V3; charge: number; hits: number; bounce?: V3 }
  | { type: 'frostRing'; unit: number; pos: V3; radius: number; hits: number }
  | { type: 'ultTargetStart'; unit: number }
  | { type: 'ultTargetCancel'; unit: number }
  | { type: 'meteorCall'; unit: number; strike: number; pos: V3; radius: number; delay: number }
  | { type: 'meteorImpact'; strike: number; pos: V3; radius: number; hits: number }
  // Delayed hits other than the meteor.
  | {
      type: 'strikeCall';
      unit: number;
      strike: number;
      kind: StrikeKind;
      pos: V3;
      radius: number;
      delay: number;
      yaw: number;
      length: number;
      /** The unit a strike sent at one thing follows down, if it was sent at a unit. */
      target?: number;
    }
  | { type: 'strikeLand'; strike: number; kind: StrikeKind; pos: V3; radius: number; yaw: number; length: number; hits: number }
  // Things placed in the world.
  | { type: 'zone'; zone: number; kind: ZoneKind; owner: number; team: number; pos: V3; radius: number; duration: number }
  | { type: 'zoneEnd'; zone: number; kind: ZoneKind }
  | {
      type: 'barrier';
      barrier: number;
      kind: BarrierKind;
      owner: number;
      team: number;
      pos: V3;
      yaw: number;
      halfWidth: number;
      halfHeight: number;
      /** Seconds it lasts, or 0 if it stays until removed. */
      duration: number;
    }
  | { type: 'barrierHit'; barrier: number; source: number; amount: number; pos: V3; ability: string; broken: boolean }
  | { type: 'barrierEnd'; barrier: number; kind: BarrierKind; reason: 'expired' | 'broken' | 'dropped' }
  | { type: 'summon'; unit: number; kind: SummonKind; owner: number; team: number; pos: V3; duration: number }
  | { type: 'summonEnd'; unit: number; kind: SummonKind; reason: 'expired' | 'defeated' }
  // Movement.
  | { type: 'jump'; unit: number; /** True for a second jump made in the air. */ air?: true }
  | { type: 'climb'; unit: number; /** How far up the pull-up goes, in metres. */ rise: number }
  | { type: 'lift'; unit: number; /** Which of the map's rope lifts. */ lift: number; /** How far up the ride goes, in metres. */ rise: number }
  | { type: 'land'; unit: number; speed: number }
  // Oathfire Wave 1-2 combat synergy, Oath rules, hazards, and boons.
  | { type: 'detonation'; kind: DetonationKind; target: number; source: number; pos: V3; radius: number; damage: number }
  | { type: 'oathstep'; unit: number; ability: string; pos: V3 }
  | { type: 'staggerBreak'; unit: number; source: number; pos: V3; duration: number }
  | { type: 'oathLit'; unit: number; lit: boolean }
  | { type: 'oathBounty'; killer: number; victim: number; ultBonus: number }
  | { type: 'hazardPulse'; mapId: string; kind: string; pos: V3; radius: number }
  | { type: 'shrineSurge'; active: boolean; pos: V3; owner: number }
  | { type: 'boonPick'; unit: number; boon: BoonId }
  | { type: 'phoenixVow'; unit: number; pos: V3; restoredHp: number };
