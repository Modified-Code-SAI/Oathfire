// The game rules. A fixed 60-per-second step with no graphics, sound or clock
// access, so the same code runs in the browser, in tests and on the match server.

import { type BoonId, type BoonMods, DEFAULT_BOON_MODS, aggregateBoonMods, isBoonId } from './boons';
import {
  DEFAULT_ITEM_MODS,
  ITEM_STORE,
  type ItemId,
  type ItemMods,
  type PurchaseResult,
  applyItemPurchase,
  computeItemMods,
} from './itemStore';
import { dismountHero } from './modes/homeRun';
import { OOC_PULSE_INTERVAL, isOutOfCombat, oocPulseHeal } from './oocRegen';
import {
  CAMPAIGN_POWER_CAPS,
  type CampaignPowerProfile,
  type PrdState,
  stepPrdProc,
} from './campaign/progression';
import { MOB_ARCHETYPES } from './raid/mobs';
import type { RaidSnapshot } from './raid/types';
import {
  BODIES,
  BODY,
  CLIMB,
  COMBAT,
  CONTROL,
  DRAUGHT,
  DRAUGHT_ABILITY,
  DT,
  DUEL_TUNING,
  DUMMY,
  FALLEN,
  FRIEND_DUMMY,
  GATE_WARD,
  HERO_DEFAULT_BODY,
  LIFT,
  LIP,
  MATCH,
  MOVE,
  TICK_RATE,
  type Body,
  type Build,
  type HeroId,
  cleanBuild,
  duelShare,
  formOf,
  ticks,
} from './data';
import {
  type HazardLayoutOverride,
  type HazardSnapshot,
  HazardSim,
  WATER_SPEED_MULT,
  WATER_STORM_DAMAGE_MULT,
} from './hazards';
import { type HeroLogic, HEROES } from './heroes';
import { liftAt } from './lifts';
import { CRUCIBLE_LAYOUT } from './maps/crucible';
import { OATH_LIT_COOLDOWN_HASTE, type OathPackedSnapshot, OathTracker } from './oathRules';
import { wardAt } from './wards';
import type { FriendlyDummy, MapDef, SpawnPoint, Ward } from './map';
import {
  type MapCollision,
  type Mover,
  type Platform,
  type Pose,
  type RayHit,
  type SolidPart,
  applyKnockbackMomentum,
  applyUpdraftLift,
  applyWaterDrag,
  into,
  outOf,
} from './physics';
import {
  type DetonationResult,
  type OathstepWindow,
  type SynergyState,
  activePrimer,
  applyOathstepStagger,
  checkOathstep,
  consumeOathstepWindow,
  createSynergyState,
  isOathstepAbility,
  openOathstepWindow,
  primerOfAbility,
  pruneSynergyState,
  refundCooldownTicks,
  resolveSynergyHit,
} from './synergy';
import {
  BTN,
  type Barrier,
  type BarrierKind,
  type Climb,
  type CooldownSlot,
  type Draught,
  type Effect,
  type EffectKind,
  type HeroState,
  type InputCmd,
  NO_INPUT,
  type Projectile,
  type ProjectileKind,
  type SimEvent,
  type Strike,
  type StrikeKind,
  type SummonKind,
  type Unit,
  type Zone,
  type ZoneKind,
} from './types';
import {
  type V3,
  addScaled,
  aimDir,
  clamp,
  clone,
  dot,
  flatLen,
  len,
  lerp,
  levelDir,
  normalize,
  pointSegmentDistance,
  rayCapsule,
  rayUprightRect,
  sub,
  v3,
} from './vec';

export interface SimOptions {
  /** Practice range rules: the ultimate fills several times faster. */
  practice: boolean;
  /** A duel, one against one or two against two: DUEL_TUNING's shares are laid over the heroes' numbers. */
  duel?: boolean;
  /** A duel two against two: DUEL_TUNING's pair shares are laid over the duel's too. */
  pairs?: boolean;
  /** Enables dynamic arena hazards, thermal/gale updrafts, shallow-water drag, and Ember Surge Shrines. */
  hazards?: boolean;
  /** Deterministic seed for hazard waves and Ember Surge Boon selection. */
  hazardSeed?: number;
}

export interface HeroOptions {
  /** Which version of the hero to show. It changes nothing about how they play. */
  body?: Body;
  /** Which form of the ability sits on each button. Anything left out, or not a form the hero has, is the standard one. */
  build?: Partial<Build> | null;
}

/** What a projectile needs to fly. */
export interface ProjectileSpec {
  speed: number;
  radius: number;
  lifetime: number;
  gravity?: number;
  pierce?: boolean;
  /** Unit id to fly home to. Left out, the shot flies its own path. */
  seek?: number;
}

/** What a summoned unit needs to exist. */
export interface SummonSpec {
  hp: number;
  radius: number;
  height: number;
  /** Seconds it lasts. */
  duration: number;
  /** Set for summons that walk: the shape that moves around the map. */
  walk?: { radius: number; height: number };
}

const PRACTICE_ULT_MULTIPLIER = 4;
/** Practice dummies are on a team of their own, so both sides can hit them. */
const TEAM_TARGETS = 2;
/** The yard's friendly dummies are on the team a hero practising in the yard is on, so they can heal them and not hurt them. */
export const TEAM_FRIENDS = 0;
const LONG_AGO = -100000;
const DOWN = v3(0, -1, 0);
/**
 * How an arc through the air onto a spot clears the edge of something higher it comes down on: from
 * `climbFrom` metres up, it stays in the air long enough to pass `edgeClearance` above the edge when
 * `edgeRoom` metres short of the spot.
 */
export interface ArcSpec {
  climbFrom: number;
  edgeRoom: number;
  edgeClearance: number;
}
/** An aimed leap's numbers, from the book of numbers (`WARRIOR.avalanche`, `DRUID.boundingCat`). */
export interface LeapSpec extends ArcSpec {
  range: number;
  leapTimeMin: number;
  leapTimeMax: number;
}
/**
 * A hero thrown onto a spot below them (Reeling Vine from a rooftop) first rises at least this fast, metres a
 * second. Thrown straight down they stayed on the ground, ran off its edge at the speed of the throw and came
 * down metres beyond the spot.
 */
const ARC_LIFT_OFF = 1;
/**
 * The time in the air an aimed leap is tried at in turn, as a share of its plain time, to clear what is in its
 * way: higher arcs over a wall or a parapet, then flatter ones under an arch that a higher one would meet.
 */
const LEAP_RAISES = [1, 1.2, 1.4, 1.6, 1.8, 2, 0.85, 0.7];
/** The first ticks of an arc are checked from this far above the feet, so that the check does not start against the floor. */
const LEAP_LIFT = 0.005;
const LEAP_LIFTED_TICKS = 2;
/**
 * After those, the arc is checked this far below where the feet pass. An arc that skimmed a wall top by a few
 * centimetres put the hero down on the wall, metres short of where the leap was aimed.
 */
const LEAP_MARGIN = 0.15;
/** An arc that meets the map this near the spot it is aimed at, across the ground, has come down there. */
const LEAP_LANDING = 0.5;
/** The longest an arc is followed when checking it, in ticks. */
const LEAP_MAX_TICKS = 180;
/** A blink sets out this far off the floor, so that its sweep does not begin in contact with it, and stops this far short of whatever is in its way. */
const BLINK_LIFT = 0.12;
const BLINK_GAP = 0.1;
/** The length of each step of a blink taken over the ground, short enough for it to rise and fall with the ground as running does. */
const BLINK_STRIDE = 0.5;
/** A wall that turns a blink's step aside so that less than this share of it goes the way the blink was going stops the blink. A wall met at a slant of less than 60 degrees is slid along. */
const BLINK_SLANT = 0.25;
/** A hero in the air who sinks less than this in a tick while something holds them up is propped where they are. */
const PROPPED = 1e-4;
/** Metres a second over what the keys could have brought a hero back up to, before their speed is called someone else's doing. */
const LIP_SLACK = 0.25;
/** The least a walk must rise in a tick, in metres, to be a step up over an edge rather than along the level. */
const UP_AND_ON_RISE = 0.004;
/** How nearly a walk must keep to its heading, going up over an edge, for the rise to be what took its speed: about 18 degrees. */
const UP_AND_ON_SQUARE = 0.95;

/**
 * True when a step taken on the ground went up and on, the way it was headed, and fell short only by the rise: up
 * over a kerb's edge or onto the foot of a slope. A step turned aside went along a wall, and the wall has its say.
 */
const upAndOn = (moved: V3, delta: V3): boolean => {
  if (moved.y < UP_AND_ON_RISE) return false;
  const went = Math.hypot(moved.x, moved.z), meant = Math.hypot(delta.x, delta.z);
  if (went < 1e-6 || meant < 1e-6) return false;
  return (moved.x * delta.x + moved.z * delta.z) / (went * meant) >= UP_AND_ON_SQUARE;
};
/**
 * How far the cart tries putting someone it has rolled into out of its way, in metres, nearest first: in fine
 * steps at first, since most are only brushed by it, then in coarser ones out to beyond its length.
 */
const PUT_OUT_STEPS = [0.02, 0.04, 0.07, 0.1, 0.14, 0.2, 0.3, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4];
/** The ways out tried at each of those steps, in the platform's own space (x across it, z along it): off its sides, off its ends and off its corners. */
const PUT_OUT_WAYS: readonly { x: number; z: number }[] = [
  { x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 },
  { x: Math.SQRT1_2, z: Math.SQRT1_2 }, { x: Math.SQRT1_2, z: -Math.SQRT1_2 }, { x: -Math.SQRT1_2, z: Math.SQRT1_2 }, { x: -Math.SQRT1_2, z: -Math.SQRT1_2 },
];
const SLOTS: readonly CooldownSlot[] = ['alt', 'q', 'f'];
/** Effects that count as harm: a cleanse removes them, and immunity keeps them off. */
const HARMFUL: ReadonlySet<EffectKind> = new Set<EffectKind>(['slow', 'dot', 'mark', 'brittle']);

/**
 * An effect at a duel's share of its strength (DUEL_TUNING.effect): a slow takes off, and a guard spares, that share of
 * what it did; a haste adds, and a curse adds to a blow, that share of what it did; a vanish lasts that share of its
 * time. Nothing slows or spares more than nine tenths. Other effects stay as they are.
 */
const duelEffect = (kind: EffectKind, seconds: number, value: number, share: number): [number, number] => {
  if (share === 1) return [seconds, value];
  if (kind === 'slow' || kind === 'guard') return [seconds, Math.min(1, Math.max(0.1, 1 - (1 - value) * share))];
  if (kind === 'haste' || kind === 'brittle') return [seconds, Math.max(1, 1 + (value - 1) * share)];
  if (kind === 'stealth') return [seconds * share, value];
  return [seconds, value];
};
/** The health a friendly dummy starts with, and sinks back to when left alone. */
export const friendRest = (u: Unit, kind: FriendlyDummy): number => Math.round(u.maxHp * FRIEND_DUMMY[kind].rest);

export class Sim {
  tick = 0;
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  readonly strikes: Strike[] = [];
  readonly zones: Zone[] = [];
  readonly barriers: Barrier[] = [];
  /** The healing draughts on the map's side routes, if it has any (`MapDef.draughts`). */
  readonly draughts: Draught[] = [];
  /** Each team's gatehouse as home ground, if the map has them (`MapDef.wards`, `GATE_WARD`). */
  readonly wards: Ward[] = [];
  /** For each of the other team's heroes standing in a team's gatehouse, the tick they were first found there. */
  private readonly wardSince = new Map<number, number>();
  /** Filled during a step. The caller reads it, then clears it. */
  events: SimEvent[] = [];
  private nextId = 1;
  private readonly unitsById = new Map<number, Unit>();
  /** Who last hurt each unit, and when: a fall to the death is theirs if it follows soon after. */
  private readonly hurtBy = new Map<number, { by: number; tick: number }>();
  private anyRemoved = false;
  /** Who stands on a platform, or left it for the air and has not come down yet, by unit: it carries them along. */
  private readonly riders = new Map<number, Platform>();
  /** Everything solid that moves about the map. */
  private readonly platforms: Platform[] = [];
  /** Each team's forward camp, while it has one (`setCamp`). */
  private readonly camps: Array<readonly SpawnPoint[] | null> = [null, null];
  /** Authoritative elemental Primer & Oath Detonation state. */
  readonly synergy: SynergyState = createSynergyState();
  /** Authoritative server/sim Oath heat, Lit Oath haste, and Bounty tracker. */
  readonly oath = new OathTracker();
  /** Deterministic arena hazard & Ember Surge Shrine controller. */
  readonly hazards: HazardSim;
  /** True while dynamic map hazards, updrafts, and shallow-water modifiers are active. */
  hazardsEnabled: boolean;
  private matchPoint = false;
  private inDetonation = false;
  private readonly unitBoons = new Map<number, BoonId[]>();
  private readonly unitBoonMods = new Map<number, BoonMods>();
  private readonly unitItemMods = new Map<number, ItemMods>();
  private readonly unitCampaignPower = new Map<number, CampaignPowerProfile>();
  private readonly prdCritState = new Map<number, PrdState>();
  private readonly phoenixUsed = new Set<number>();
  private raidDamageBridge:
    | ((
        proxy: { kind: 'boss' | 'mob'; raidId: number },
        amount: number,
        stagger: number,
        attacker: Unit,
        at: V3,
        isDetonation: boolean,
      ) => { applied: boolean; blocked: boolean; weakpoint: boolean; damageDealt: number; shieldDamage: number; killed: boolean })
    | null = null;
  private readonly raidProxyUnits = new Map<number, Unit>();
  private readonly teamTempBoons = new Map<number, BoonId>();
  private readonly cdCarry = new Map<number, number>();
  private readonly oathstepWindows = new Map<number, OathstepWindow>();
  private readonly oathstepCounterUntil = new Map<number, number>();

  constructor(
    readonly collision: MapCollision,
    readonly map: MapDef,
    readonly options: SimOptions = { practice: false },
  ) {
    const layoutOverride: HazardLayoutOverride | undefined =
      map.id === 'crucible'
        ? {
            shrinePos: CRUCIBLE_LAYOUT.boonDais,
            updrafts: CRUCIBLE_LAYOUT.updrafts.map((pos, i) => ({
              id: `crucible_updraft_${i}`,
              pos: clone(pos),
              radius: CRUCIBLE_LAYOUT.updraftRadius,
              height: CRUCIBLE_LAYOUT.updraftHeight,
              liftVel: 15.5,
              active: true,
            })),
            ventPositions: CRUCIBLE_LAYOUT.lavaVents,
          }
        : undefined;
    this.hazards = new HazardSim(map.id, {
      seed: options.hazardSeed,
      periodicWaves: true,
      layoutOverride,
    });
    this.hazardsEnabled = options.hazards ?? map.id === 'crucible';

    (map.draughts ?? []).forEach((pos, i) => this.draughts.push({ id: i + 1, pos: clone(pos), back: 0 }));
    this.wards.push(...(map.wards ?? []));
    for (const spawn of map.dummies) {
      const tough = spawn.tough === true;
      const friendly = spawn.friendly ?? null;
      const unit = this.addUnit(
        this.newUnit({
          kind: 'dummy',
          team: friendly ? TEAM_FRIENDS : TEAM_TARGETS,
          pos: clone(spawn.pos),
          yaw: spawn.yaw,
          radius: tough ? DUMMY.radius * 1.25 : DUMMY.radius,
          height: tough ? DUMMY.height * 1.2 : DUMMY.height,
          maxHp: friendly ? FRIEND_DUMMY.maxHp : tough ? DUMMY.toughHp : DUMMY.standardHp,
          grounded: true,
          dummy: { spawn, tough, railT: 0, railDir: 1, lastHurtTick: LONG_AGO, friendly, lastMendTick: LONG_AGO },
        }),
      );
      // A friend starts hurt, so that there is something to heal from the first moment.
      if (friendly) unit.hp = friendRest(unit, friendly);
    }
  }

  // ------------------------------------------------ synergy, oath, boons & hazards

  /** Enables or disables dynamic arena hazard stepping, updrafts, and shallow-water drag. */
  setHazardsEnabled(enabled: boolean): void {
    this.hazardsEnabled = enabled;
  }

  /** Marks whether either team is at match point so Ember Surge Shrine escalation can open. */
  setMatchPoint(matchPoint: boolean): void {
    this.matchPoint = matchPoint;
  }

  /** Applies an Oath Boon to `unitId`, updating aggregated modifiers and maxHp cleanly. */
  applyBoon(unitId: number, boonId: BoonId): boolean {
    if (!isBoonId(boonId)) return false;
    const u = this.unit(unitId);
    if (!u || u.removed) return false;
    const list = this.unitBoons.get(unitId) ?? [];
    list.push(boonId);
    this.unitBoons.set(unitId, list);
    this.refreshUnitBoons(u);
    this.events.push({ type: 'boonPick', unit: unitId, boon: boonId });
    return true;
  }

  /** Returns the active Oath Boons on `unitId` (including any active team Ember Surge Boon). */
  getBoons(unitId: number): readonly BoonId[] {
    const u = this.unit(unitId);
    const own = this.unitBoons.get(unitId) ?? [];
    const teamBoon = u ? this.teamTempBoons.get(u.team) : undefined;
    return teamBoon ? [...own, teamBoon] : [...own];
  }

  /** Returns the aggregated boon + campaign RPG modifiers currently active on `unitId`. */
  getBoonMods(unitId: number): Readonly<BoonMods> {
    return this.unitBoonMods.get(unitId) ?? DEFAULT_BOON_MODS;
  }

  /** Applies persistent Campaign RPG power (Level + Oath Talents + Equipped Relics + Sets) to `unitId`. */
  setCampaignPower(unitId: number, power: CampaignPowerProfile | null): void {
    const u = this.unit(unitId);
    if (!u || u.removed) return;
    if (power) {
      this.unitCampaignPower.set(unitId, power);
      if (u.hero && power.startingUlt > 0 && u.hero.ult < power.startingUlt) {
        u.hero.ult = Math.min(100, power.startingUlt);
      }
    } else {
      this.unitCampaignPower.delete(unitId);
    }
    this.refreshUnitBoons(u);
  }

  /** Registers the MatchCore bridge forwarding Sim attacks on `raidProxy` units to `RaidMode`. */
  setRaidDamageBridge(
    bridge:
      | ((
          proxy: { kind: 'boss' | 'mob'; raidId: number },
          amount: number,
          stagger: number,
          attacker: Unit,
          at: V3,
          isDetonation: boolean,
        ) => { applied: boolean; blocked: boolean; weakpoint: boolean; damageDealt: number; shieldDamage: number; killed: boolean })
      | null,
  ): void {
    this.raidDamageBridge = bridge;
  }

  /** Removes all lightweight `raidProxy` combat units from `sim.units`. */
  clearRaidProxies(): void {
    for (const u of this.raidProxyUnits.values()) {
      u.alive = false;
      u.removed = true;
    }
    this.raidProxyUnits.clear();
  }

  /**
   * Synchronizes live Raid Boss & Mob entities into `sim.units` as `kind: 'raid', team: 2` combat proxies
   * so all 8 heroes' weapons, projectiles, melee swings, AOEs, primers, and allied bots fight them natively.
   */
  syncRaidProxies(snap: RaidSnapshot): void {
    const seen = new Set<number>();
    const upsert = (
      raidId: number,
      kind: 'boss' | 'mob',
      pos: V3,
      prevPos: V3,
      yaw: number,
      radius: number,
      height: number,
      hp: number,
      maxHp: number,
      shield: number,
      alive: boolean,
    ): void => {
      if (!alive) return;
      seen.add(raidId);
      let u = this.raidProxyUnits.get(raidId);
      if (!u || u.removed) {
        u = {
          id: this.nextId++,
          kind: 'raid',
          team: 2,
          pos: clone(pos),
          prevPos: clone(prevPos),
          vel: v3(),
          yaw,
          pitch: 0,
          radius,
          height,
          hp,
          maxHp,
          shield,
          shields: [],
          effects: [],
          alive: true,
          removed: false,
          grounded: true,
          respawnTick: -1,
          frozenUntil: 0,
          rootAbility: '',
          stunnedUntil: 0,
          knockUntil: 0,
          lastControlTick: -9999,
          controlChain: 0,
          lastDamagedTick: -9999,
          raidProxy: { kind, raidId },
        };
        this.units.push(u);
        this.raidProxyUnits.set(raidId, u);
      } else {
        u.prevPos.x = prevPos.x;
        u.prevPos.y = prevPos.y;
        u.prevPos.z = prevPos.z;
        u.pos.x = pos.x;
        u.pos.y = pos.y;
        u.pos.z = pos.z;
        u.yaw = yaw;
        u.hp = hp;
        u.maxHp = maxHp;
        u.shield = shield;
        u.alive = true;
      }
    };

    if (snap.stage === 'boss' && snap.boss.alive) {
      upsert(
        snap.boss.id,
        'boss',
        snap.boss.pos,
        snap.boss.prevPos,
        snap.boss.yaw,
        1.65,
        4.4,
        snap.boss.hp,
        snap.boss.maxHp,
        snap.boss.shield,
        true,
      );
    }

    for (const mob of snap.mobs) {
      if (!mob.alive) continue;
      const spec = MOB_ARCHETYPES[mob.kind];
      upsert(
        mob.id,
        'mob',
        mob.pos,
        mob.prevPos,
        mob.yaw,
        Math.max(0.55, spec.radius * 1.15),
        spec.height,
        mob.hp,
        mob.maxHp,
        mob.shield,
        true,
      );
    }

    for (const [raidId, u] of this.raidProxyUnits) {
      if (!seen.has(raidId)) {
        u.alive = false;
        u.removed = true;
        this.raidProxyUnits.delete(raidId);
      }
    }
  }

  /** Returns a serializable snapshot of current arena hazards, telegraphs, and Ember Surge Shrine. */
  getHazardSnapshot(): HazardSnapshot {
    return this.hazards.snapshot();
  }

  /** Returns a compact wire-friendly snapshot of every hero's authoritative Oath state. */
  getOathSnapshot(): OathPackedSnapshot {
    return this.oath.packSnapshot();
  }

  /** Opens an Ember Surge Shrine immediately at the current tick (enabling arena hazards). */
  triggerShrineSurge(): boolean {
    this.hazardsEnabled = true;
    const opened = this.hazards.triggerMatchPointShrine(this.tick);
    if (opened) {
      const shrine = this.hazards.getShrine();
      this.events.push({ type: 'shrineSurge', active: true, pos: clone(shrine.pos), owner: -1 });
    }
    return opened;
  }

  /** Opens a 0.22s Perfect-Dodge / Guard Oathstep counter window on `unitId`. */
  triggerOathstep(unitId: number, ability: string): boolean {
    const u = this.unit(unitId);
    if (!u?.hero || !u.alive || u.removed) return false;
    const win = openOathstepWindow(this.tick, ability);
    this.oathstepWindows.set(unitId, win);
    u.oathstepUntil = win.untilTick;
    u.hero.oathstepUntil = win.untilTick;
    return true;
  }

  /**
   * Adds stagger to a unit with a stagger gauge (`staggerMax > 0`), applying the
   * attacker's boon stagger multiplier and active Oathstep counter bonus.
   */
  addStagger(target: Unit, amount: number, source: Unit): boolean {
    if (!target.alive || target.removed || amount <= 0) return false;
    if (!target.staggerMax || target.staggerMax <= 0) return false;
    if (target.staggeredUntil !== undefined && this.tick < target.staggeredUntil) return false;
    const attacker = source.summon ? (this.unit(source.summon.owner) ?? source) : source;
    const mods = this.getBoonMods(attacker.id);
    const counterUntil = this.oathstepCounterUntil.get(attacker.id) ?? 0;
    const scaled = applyOathstepStagger(amount * mods.staggerMult, this.tick, counterUntil);
    target.stagger = Math.min(target.staggerMax, (target.stagger ?? 0) + scaled);
    if (target.stagger >= target.staggerMax) {
      target.stagger = 0;
      const duration = 4.0;
      target.staggeredUntil = this.tick + ticks(duration);
      this.events.push({ type: 'staggerBreak', unit: target.id, source: attacker.id, pos: clone(target.pos), duration });
      return true;
    }
    return false;
  }

  /** Applies heavy boss or map-hazard knockback momentum to a living hero. */
  applyBossKnockback(target: Unit, impulse: V3): void {
    if (!target.hero || target.removed) return;
    const vel = applyKnockbackMomentum(target.vel, impulse);
    this.knock(target, vel);
  }

  /**
   * Applies damage from a non-Unit source (Raid Boss, Crucible Mob, or arena hazard),
   * respecting Oathstep counter windows, immunity/phasing, shield absorption, and defeat credit.
   */
  applyExternalDamage(target: Unit, amount: number, ability: string, at: V3, knockback?: V3): number {
    if (!target.alive || target.removed || target.hp <= 0) return 0;
    if (this.isPhased(target)) return 0;
    if (this.isImmune(target)) {
      this.events.push({ type: 'immune', target: target.id, source: target.id, pos: clone(at), ability });
      return 0;
    }

    if (target.hero) {
      const win = this.oathstepWindows.get(target.id) ?? null;
      const stepRes = checkOathstep(win, this.tick);
      if (stepRes.triggered && win) {
        this.oathstepWindows.set(target.id, consumeOathstepWindow(win));
        this.oathstepCounterUntil.set(target.id, stepRes.counterUntilTick);
        target.oathstepUntil = 0;
        target.hero.oathstepUntil = 0;
        target.oathstepBuffed = true;
        target.hero.oathstepBuffed = true;
        this.refundHeroCooldowns(target, stepRes.cooldownRefund);
        const stepShield = this.getBoonMods(target.id).shieldOnOathstep;
        if (stepShield > 0) this.addShield(target, stepShield, 3, target, 'oathstep');
        this.events.push({ type: 'oathstep', unit: target.id, ability: win.ability, pos: clone(target.pos) });
      }
    }

    if (knockback && (knockback.x !== 0 || knockback.y !== 0 || knockback.z !== 0)) {
      this.applyBossKnockback(target, knockback);
    }

    const targetPower = this.unitCampaignPower.get(target.id);
    const armorFactor = targetPower ? Math.max(0.15, 1 - targetPower.damageReduction) : 1;
    let left = Math.round(amount * this.damageTakenFactor(target) * armorFactor);
    if (left <= 0) return 0;
    let absorbed = 0;
    let soaked: { source: number; amount: number }[] | undefined;
    if (target.shields.length > 0) {
      while (left > 0 && target.shields.length > 0) {
        const s = target.shields[0]!;
        const take = Math.min(left, s.amount);
        s.amount -= take;
        left -= take;
        absorbed += take;
        if (take > 0) {
          soaked ??= [];
          const same = soaked.find((x) => x.source === s.source);
          if (same) same.amount += take;
          else soaked.push({ source: s.source, amount: take });
        }
        if (s.amount <= 0) target.shields.shift();
      }
      this.sumShields(target);
    }

    const lost = Math.min(left, target.hp);
    target.hp -= lost;
    const total = absorbed + lost;
    target.lastDamagedTick = this.tick;
    const killed = target.hp <= 0;
    this.events.push({
      type: 'damage',
      target: target.id,
      source: target.id,
      amount: total,
      absorbed,
      ...(soaked ? { soaked } : {}),
      pos: clone(at),
      ability,
      killed,
    });
    if (soaked) {
      for (const s of soaked) {
        const provider = this.unit(s.source);
        if (provider?.hero) this.oath.recordShield(provider.id, s.amount);
      }
    }
    if (killed && target.alive) {
      if (this.tryPhoenixVow(target, at)) return total;
      this.defeat(target, this.pusherOf(target));
    }
    return total;
  }

  private tryPhoenixVow(target: Unit, at: V3): boolean {
    const power = this.unitCampaignPower.get(target.id);
    if (!power || power.cheatDeathHpRatio <= 0 || this.phoenixUsed.has(target.id)) return false;
    this.phoenixUsed.add(target.id);
    const restored = Math.max(1, Math.round(target.maxHp * power.cheatDeathHpRatio));
    target.hp = restored;
    target.alive = true;
    this.addEffect(target, 'immune', target, 'unbrokenVow', 1.5, 1);
    this.addShield(target, Math.round(target.maxHp * 0.2), 3.0, target, 'unbrokenVow');
    this.events.push({ type: 'phoenixVow', unit: target.id, pos: clone(at), restoredHp: restored });
    return true;
  }

  private refreshUnitBoons(u: Unit): void {
    const prevBonus = this.unitBoonMods.get(u.id)?.maxHpBonus ?? 0;
    const all = this.getBoons(u.id);
    const base = all.length > 0 ? aggregateBoonMods(all) : { ...DEFAULT_BOON_MODS };
    const cp = this.unitCampaignPower.get(u.id);
    const mods: BoonMods = cp
      ? {
          damageMult: Math.min(CAMPAIGN_POWER_CAPS.damageMultMax, base.damageMult * cp.damageMult),
          staggerMult: Math.min(CAMPAIGN_POWER_CAPS.staggerMultMax, base.staggerMult * cp.staggerMult),
          cooldownRate: Math.min(CAMPAIGN_POWER_CAPS.cooldownRateMax, base.cooldownRate * cp.cooldownRate),
          moveSpeedMult: Math.min(CAMPAIGN_POWER_CAPS.moveSpeedMultMax, base.moveSpeedMult * cp.moveSpeedMult),
          shieldOnOathstep: base.shieldOnOathstep + cp.shieldOnOathstep,
          detonationRefund: Math.min(CAMPAIGN_POWER_CAPS.detonationRefundMax, base.detonationRefund + cp.detonationRefund),
          lifesteal: Math.min(CAMPAIGN_POWER_CAPS.lifestealMax, base.lifesteal + cp.lifesteal),
          maxHpBonus: base.maxHpBonus + cp.maxHpBonus,
        }
      : base;

    if (all.length > 0 || cp) this.unitBoonMods.set(u.id, mods);
    else this.unitBoonMods.delete(u.id);

    const hpDelta = mods.maxHpBonus - prevBonus;
    if (hpDelta !== 0) {
      u.maxHp = Math.max(1, u.maxHp + hpDelta);
      if (u.alive) u.hp = clamp(u.hp + (hpDelta > 0 ? hpDelta : 0), 1, u.maxHp);
    }

    const copy = [...all];
    u.boons = copy.length > 0 ? copy : undefined;
    if (u.hero) u.hero.boons = copy.length > 0 ? copy : undefined;
  }

  private refundHeroCooldowns(u: Unit, share: number): void {
    const h = u.hero;
    if (!h || share <= 0) return;
    for (const slot of SLOTS) {
      if (h.chargesMax[slot] > 1) {
        if (h.recharge[slot] > 0) {
          h.recharge[slot] = refundCooldownTicks(h.recharge[slot], share);
          if (h.recharge[slot] === 0 && h.charges[slot] < h.chargesMax[slot]) {
            h.charges[slot]++;
            if (h.charges[slot] < h.chargesMax[slot]) h.recharge[slot] = h.cooldownMax[slot];
          }
          h.cooldown[slot] = h.charges[slot] > 0 ? 0 : h.recharge[slot];
        }
      } else if (h.cooldown[slot] > 0) {
        h.cooldown[slot] = refundCooldownTicks(h.cooldown[slot], share);
      }
    }
  }

  // ---------------------------------------------------------------- set-up

  /**
   * Adds a hero to a team. Heroes are teams 0 and 1. `spawnIndex` picks among
   * that team's spawn points.
   */
  addHero(heroId: HeroId, team: number, spawnIndex = 0, options: HeroOptions = {}): Unit {
    const logic = this.logicFor(heroId);
    const spawn = this.spawnFor(team, spawnIndex);
    const build = cleanBuild(heroId, options.build);
    const waits = logic.cooldownsFor?.(build) ?? logic.cooldowns;
    const wait = (slot: 'alt' | 'q' | 'f'): number => ticks(waits[slot] * this.duelShare(DUEL_TUNING.cooldown, formOf(heroId, slot, build)));
    const cooldownMax = { alt: wait('alt'), q: wait('q'), f: wait('f') };
    const chargesMax = { alt: 1, q: 1, f: 1, ...logic.chargesFor?.(build) };
    const hero: HeroState = {
      heroId,
      body: options.body ?? HERO_DEFAULT_BODY[heroId],
      build,
      lastButtons: 0,
      jumpBuffer: 0,
      coyote: 0,
      airJumps: 0,
      cooldown: { alt: 0, q: 0, f: 0 },
      cooldownMax,
      charges: { ...chargesMax },
      chargesMax,
      recharge: { alt: 0, q: 0, f: 0 },
      buffer: { alt: 0, q: 0, f: 0 },
      fireTimer: 0,
      charging: false,
      charge: 0,
      ult: 0,
      ultLocked: false,
      targeting: false,
      targetPos: null,
      stance: '',
      gauge: 0,
      dash: null,
      climb: null,
      lip: null,
      airLock: false,
      kit: logic.createKit ? logic.createKit() : {},
      mover: this.collision.createMover(BODY.radius, BODY.height),
      spawn,
    };
    return this.addUnit(
      this.newUnit({
        kind: 'hero',
        team,
        pos: clone(spawn.pos),
        yaw: spawn.yaw,
        radius: BODY.radius,
        height: BODY.height,
        maxHp: Math.round(logic.numbers.maxHp * (this.options.duel ? DUEL_TUNING.health[heroId] * (this.options.pairs ? (DUEL_TUNING.pairHealth[heroId] ?? 1) : 1) : 1)),
        credits: this.options.practice ? 9999 : ITEM_STORE.startingCredits,
        items: {},
        lastCombatTick: this.tick,
        oocRegen: false,
        hero,
      }),
    );
  }

  private spawnFor(team: number, index: number): SpawnPoint {
    const gates = this.gatesOf(team);
    const i = index % gates.length;
    return this.camps[team]?.[i] ?? gates[i]!;
  }

  /** A team's own starting places, at its gate. */
  private gatesOf(team: number): readonly SpawnPoint[] {
    const own = this.map.spawns.filter((s) => s.team === undefined || s.team === team);
    return own.length > 0 ? own : this.map.spawns;
  }

  /**
   * Gives a team a forward camp, where its fallen come back instead of at their gate, or with `spots` null takes
   * it away again. `spots` holds one place for each of the team's starting places, in the same order: each hero
   * comes back at the one that stands for their own. Heroes added to the team while it is open start there too.
   * It changes only where they come back, so it is told to each hero's own game with their starting place.
   */
  setCamp(team: number, spots: readonly SpawnPoint[] | null): void {
    const before = this.camps[team] ?? null;
    if (before === spots) return;
    const gates = this.gatesOf(team);
    this.camps[team] = spots;
    const indexIn = (list: readonly SpawnPoint[] | null, at: V3): number =>
      list ? list.findIndex((s) => Math.abs(s.pos.x - at.x) < 1e-6 && Math.abs(s.pos.y - at.y) < 1e-6 && Math.abs(s.pos.z - at.z) < 1e-6) : -1;
    for (const u of this.units) {
      if (!u.hero || u.team !== team) continue;
      let i = indexIn(before, u.hero.spawn.pos);
      if (i < 0) i = indexIn(gates, u.hero.spawn.pos);
      if (i < 0) continue;
      u.hero.spawn = spots?.[i % spots.length] ?? gates[i % gates.length]!;
    }
  }

  private newUnit(
    init: Pick<Unit, 'kind' | 'team' | 'pos' | 'yaw' | 'radius' | 'height' | 'maxHp'> & Partial<Unit>,
  ): Unit {
    return {
      id: this.nextId++,
      prevPos: clone(init.pos),
      vel: v3(),
      pitch: 0,
      hp: init.maxHp,
      shield: 0,
      shields: [],
      effects: [],
      alive: true,
      removed: false,
      grounded: false,
      respawnTick: -1,
      frozenUntil: 0,
      rootAbility: '',
      stunnedUntil: 0,
      knockUntil: 0,
      lastControlTick: LONG_AGO,
      controlChain: 0,
      lastDamagedTick: LONG_AGO,
      ...init,
    };
  }

  private addUnit(unit: Unit): Unit {
    this.units.push(unit);
    this.unitsById.set(unit.id, unit);
    return unit;
  }

  unit(id: number): Unit | undefined {
    return this.unitsById.get(id);
  }

  logicFor(heroId: string): HeroLogic {
    const logic = (HEROES as Record<string, HeroLogic>)[heroId];
    if (!logic) throw new Error(`Unknown hero: ${heroId}`);
    return logic;
  }

  /**
   * The rules of the hero behind a unit: the hero itself, or the owner of a summon. Found by `unit`, so that a
   * player's own game finds the stand-ins it keeps for everyone else.
   */
  private logicForUnit(id: number): HeroLogic | null {
    const u = this.unit(id);
    return u?.hero ? this.logicFor(u.hero.heroId) : null;
  }

  // ------------------------------------------------------------------ step

  /** Advances the game by one tick. `inputs` maps a hero's unit id to its input. */
  step(inputs: ReadonlyMap<number, InputCmd>): void {
    this.tick++;
    for (const u of this.units) {
      u.prevPos.x = u.pos.x;
      u.prevPos.y = u.pos.y;
      u.prevPos.z = u.pos.z;
    }
    // By index: a hero may add summons while the list is being walked.
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i]!;
      if (u.removed) continue;
      if (!u.alive) {
        if (u.hero) {
          this.tickHeroTimers(u.hero, u.id);
          this.stepFallen(u);
        }
        if (u.respawnTick >= 0 && this.tick >= u.respawnTick) this.respawn(u);
        continue;
      }
      this.stepEffects(u);
      if (!u.alive) continue; // Poison finished them.
      if (u.hero) this.stepHero(u, inputs.get(u.id) ?? NO_INPUT);
      else if (u.dummy) this.stepDummy(u);
      else if (u.summon) this.stepSummon(u);
    }
    this.clearPlatforms();
    this.stepDraughts();
    this.stepWards();
    this.stepOocRegen();
    this.stepBarriers();
    this.stepZones();
    this.stepProjectiles();
    this.stepStrikes();
    this.stepOathAndHazards();
    this.sweepRemoved();
  }

  /** Steps authoritative Oath heat/cooling, prunes expired primers, and advances dynamic map hazards when enabled. */
  private stepOathAndHazards(): void {
    const oathEvents = this.oath.stepTick(DT);
    for (const ev of oathEvents) {
      if (ev.type === 'lit') {
        this.events.push({ type: 'oathLit', unit: ev.unitId, lit: true });
      } else if (ev.type === 'out') {
        this.events.push({ type: 'oathLit', unit: ev.unitId, lit: false });
      }
    }

    if (this.tick % TICK_RATE === 0) pruneSynergyState(this.synergy, this.tick);

    for (const u of this.units) {
      if (u.removed) continue;
      if (u.primer && this.tick > u.primer.until) {
        u.primer = null;
      }
      if (u.hero) {
        const st = this.oath.stateOf(u.id);
        if (st.meter > 0 || st.lit || u.oathMeter !== undefined || u.oathLit !== undefined) {
          u.oathMeter = st.meter;
          u.oathLit = st.lit;
          u.hero.oathMeter = st.meter;
          u.hero.oathLit = st.lit;
        }
        const win = this.oathstepWindows.get(u.id);
        const until = win && !win.consumed && this.tick <= win.untilTick ? win.untilTick : 0;
        const buffed = (this.oathstepCounterUntil.get(u.id) ?? 0) >= this.tick;
        if (until > 0 || u.oathstepUntil !== undefined) {
          u.oathstepUntil = until;
          u.hero.oathstepUntil = until;
        }
        if (buffed || u.oathstepBuffed !== undefined) {
          u.oathstepBuffed = buffed;
          u.hero.oathstepBuffed = buffed;
        }
      }
    }

    if (!this.hazardsEnabled) return;

    const heroViews = this.units.filter((u) => u.hero && !u.removed);
    const stepRes = this.hazards.step(this.tick, heroViews, { matchPoint: this.matchPoint });
    for (const ev of stepRes.events) {
      if (ev.type === 'shrineSpawn') {
        this.events.push({ type: 'shrineSurge', active: true, pos: clone(ev.pos), owner: -1 });
      } else if (ev.type === 'shrineCapture') {
        this.teamTempBoons.set(ev.team, ev.boonId);
        for (const u of this.units) {
          if (u.hero && !u.removed && u.team === ev.team) {
            this.refreshUnitBoons(u);
            this.events.push({ type: 'boonPick', unit: u.id, boon: ev.boonId });
          }
        }
        this.events.push({ type: 'shrineSurge', active: false, pos: clone(stepRes.shrine.pos), owner: ev.team });
      } else if (ev.type === 'shrineExpire') {
        this.events.push({ type: 'shrineSurge', active: false, pos: clone(stepRes.shrine.pos), owner: -1 });
      } else if (ev.type === 'emberBoonEnd') {
        if (this.teamTempBoons.get(ev.team) === ev.boonId) {
          this.teamTempBoons.delete(ev.team);
          for (const u of this.units) {
            if (u.hero && !u.removed && u.team === ev.team) this.refreshUnitBoons(u);
          }
        }
      } else if (ev.type === 'hazardImpact') {
        this.events.push({
          type: 'hazardPulse',
          mapId: this.map.id,
          kind: ev.kind,
          pos: clone(ev.pos),
          radius: ev.radius,
        });
      }
    }

    for (const eff of stepRes.effects) {
      const target = this.unit(eff.unitId);
      if (!target || !target.alive || target.removed) continue;
      if (eff.impulse.x !== 0 || eff.impulse.y !== 0 || eff.impulse.z !== 0) {
        this.applyBossKnockback(target, eff.impulse);
      }
      if (eff.damage > 0 && !this.isImmune(target) && !this.isPhased(target)) {
        const lost = Math.min(Math.round(eff.damage * this.damageTakenFactor(target)), target.hp);
        target.hp -= lost;
        target.lastDamagedTick = this.tick;
        this.events.push({
          type: 'damage',
          target: target.id,
          source: target.id,
          amount: lost,
          absorbed: 0,
          pos: clone(this.center(target)),
          ability: eff.sourceHazard,
          killed: target.hp <= 0,
        });
        if (target.hp <= 0 && target.alive) this.defeat(target, this.pusherOf(target));
      }
      if (eff.burn && target.alive) {
        this.addEffect(target, 'dot', target, eff.sourceHazard, 3.0, 15, 0.5);
      }
    }
  }

  /**
   * Each draught standing on the map is drunk by the nearest hurt hero within reach of it, of either team. It
   * gives back its share of their health in full, under fire or not, and another stands there a while later.
   */
  private stepDraughts(): void {
    for (const d of this.draughts) {
      if (d.back > this.tick) continue;
      let drinker: Unit | null = null;
      let nearest: number = DRAUGHT.reach;
      for (const u of this.units) {
        if (!u.hero || !u.alive || u.removed || u.hp >= u.maxHp || Math.abs(u.pos.y - d.pos.y) > DRAUGHT.rise) continue;
        const far = Math.hypot(u.pos.x - d.pos.x, u.pos.z - d.pos.z);
        if (far < nearest) {
          drinker = u;
          nearest = far;
        }
      }
      if (!drinker) continue;
      const healed = Math.min(Math.round(drinker.maxHp * DRAUGHT.heal), drinker.maxHp - drinker.hp);
      drinker.hp += healed;
      d.back = this.tick + ticks(DRAUGHT.back);
      this.events.push({ type: 'heal', target: drinker.id, source: drinker.id, amount: healed, ability: DRAUGHT_ABILITY });
    }
  }

  /**
   * A few times a second, each hero standing in a team's gatehouse (`wards`) is mended if it is their own team's,
   * or burned if it is the other team's, once they have been in it a moment (`GATE_WARD.grace`): nobody can stay
   * in the other team's gatehouse to wait for heroes to come back. A hero who cannot be hurt just now is not burned. Done quietly, with no heal or harm for the screen to
   * show or the scoreboard to count; the screen sees where a hero stands. A burn that fells a hero is a defeat for
   * whoever hurt them last, as a deadly fall is.
   */
  private stepWards(): void {
    if (this.wards.length === 0 || this.tick % Math.round(TICK_RATE / GATE_WARD.pulses) !== 0) return;
    for (const u of this.units) {
      const w = u.hero && u.alive && !u.removed ? wardAt(this.wards, u.pos) : null;
      if (!w || w.team === u.team) this.wardSince.delete(u.id);
      if (!w) continue;
      if (w.team === u.team) {
        if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + Math.round((u.maxHp * GATE_WARD.mend) / GATE_WARD.pulses));
        continue;
      }
      const since = this.wardSince.get(u.id);
      if (since === undefined) this.wardSince.set(u.id, this.tick);
      if (since === undefined || this.tick - since < ticks(GATE_WARD.grace) || this.isImmune(u)) continue;
      u.hp = Math.max(0, u.hp - Math.round((u.maxHp * GATE_WARD.burn) / GATE_WARD.pulses));
      if (u.hp <= 0) this.defeat(u, this.pusherOf(u));
    }
  }

  /** Returns cached tactical Item Store combat modifiers for `u`. */
  getItemMods(u: Unit | undefined): ItemMods {
    if (!u || !u.hero) return DEFAULT_ITEM_MODS;
    let cached = this.unitItemMods.get(u.id);
    if (!cached) {
      cached = computeItemMods(u.items);
      if (cached !== DEFAULT_ITEM_MODS) this.unitItemMods.set(u.id, cached);
    }
    return cached;
  }

  /** Recomputes cached item modifiers after an item purchase or unit hero swap. */
  refreshUnitItems(u: Unit): void {
    const mods = computeItemMods(u.items);
    if (mods === DEFAULT_ITEM_MODS) this.unitItemMods.delete(u.id);
    else this.unitItemMods.set(u.id, mods);
  }

  /** Awards in-match Credits to a hero unit. */
  awardCredits(u: Unit, amount: number): void {
    if (!u.hero || amount <= 0) return;
    u.credits = (u.credits ?? 0) + Math.round(amount);
  }

  /** Purchases or upgrades an item from the Spawn Item Store for hero `u`. */
  buyItem(u: Unit, id: ItemId): PurchaseResult {
    if (!u.hero) return { ok: false, reason: 'insufficient_credits', cost: 0, newTier: 0 };
    const levels = (u.items ??= {});
    const { result, remainingCredits } = applyItemPurchase(id, u.credits ?? 0, levels);
    if (result.ok) {
      u.credits = remainingCredits;
      this.refreshUnitItems(u);
    }
    return result;
  }

  /** Cleans auxiliary per-unit caches when a hero is retired/swapped. */
  clearUnitCaches(unitId: number): void {
    this.unitItemMods.delete(unitId);
    this.unitBoons.delete(unitId);
    this.unitBoonMods.delete(unitId);
    this.unitCampaignPower.delete(unitId);
    this.cdCarry.delete(unitId);
  }

  /** Out-of-Combat Health Regeneration: rapidly mends heroes who avoid combat for 5s. */
  private stepOocRegen(): void {
    const pulse = this.tick % OOC_PULSE_INTERVAL === 0;
    for (const u of this.units) {
      if (!u.hero || !u.alive || u.removed) continue;
      const ooc = isOutOfCombat(this.tick, u.lastCombatTick ?? LONG_AGO, u.lastDamagedTick);
      const active = ooc && u.hp < u.maxHp;
      if (u.oocRegen !== active) u.oocRegen = active;
      if (!pulse || !active) continue;
      const gained = Math.min(oocPulseHeal(u.maxHp), u.maxHp - u.hp);
      if (gained <= 0) continue;
      // Passive out-of-combat regen updates hp directly (like GATE_WARD spawn mend) so it drives the HUD REGEN
      // shimmer cleanly without spamming combat heal events or crosshair mend flares.
      u.hp += gained;
    }
  }

  private tickHeroTimers(h: HeroState, unitId?: number): void {
    const unit = unitId !== undefined ? this.unit(unitId) : this.units.find((u) => u.hero === h);
    const id = unit?.id;
    const isLit = unit ? (unit.oathLit ?? this.oath.isLit(unit.id)) : false;
    const oathRate = isLit ? OATH_LIT_COOLDOWN_HASTE : 1;
    const itemCdRate = this.getItemMods(unit).cooldownRate;
    const rate = id !== undefined ? oathRate * this.getBoonMods(id).cooldownRate * itemCdRate : 1;
    let steps = 1;
    if (id !== undefined && rate > 1) {
      const total = (this.cdCarry.get(id) ?? 0) + rate;
      steps = Math.floor(total);
      this.cdCarry.set(id, total - steps);
    } else if (id !== undefined) {
      this.cdCarry.delete(id);
    }
    for (let step = 0; step < steps; step++) {
      for (const slot of SLOTS) {
        if (h.chargesMax[slot] > 1) {
          // Charges come back one at a time, each after the full wait. The button is ready while any is in hand.
          if (h.recharge[slot] > 0 && --h.recharge[slot] === 0) {
            h.charges[slot]++;
            if (h.charges[slot] < h.chargesMax[slot]) h.recharge[slot] = h.cooldownMax[slot];
          }
          h.cooldown[slot] = h.charges[slot] > 0 ? 0 : h.recharge[slot];
        } else if (h.cooldown[slot] > 0) {
          h.cooldown[slot]--;
        }
      }
    }
    for (const slot of SLOTS) {
      if (h.buffer[slot] > 0) h.buffer[slot]--;
    }
    if (h.fireTimer > 0) h.fireTimer--;
  }

  private stepHero(u: Unit, raw: InputCmd): void {
    const h = u.hero!;
    const logic = this.logicFor(h.heroId);
    u.yaw = raw.yaw;
    u.pitch = clamp(raw.pitch, -1.55, 1.55);
    // A stunned hero can still look around, and nothing else.
    const stunned = this.isStunned(u);
    const cmd: InputCmd = stunned ? { moveX: 0, moveZ: 0, yaw: raw.yaw, pitch: raw.pitch, buttons: 0 } : raw;

    // Abilities first, so a teleport or a slow applies to this tick's movement.
    this.tickHeroTimers(h, u.id);
    // Paladins Mount & Out-of-Combat rule: pressing any weapon/ability button dismounts & resets OOC timer.
    const combatButtons = BTN.FIRE | BTN.ALT | BTN.Q | BTN.F | BTN.ULT;
    if (!stunned && (cmd.buttons & combatButtons) !== 0) {
      dismountHero(this, u);
      u.lastCombatTick = this.tick;
    }
    const prevButtons = h.lastButtons;
    const fReady = h.cooldown.f === 0 && h.charges.f > 0;
    const altReady = h.cooldown.alt === 0 && h.charges.alt > 0;
    // A leap that starts this tick is not yet a place to jump from: only a hero already in the air can jump again.
    const wasInAir = !u.grounded;
    logic.tick(this, u, cmd);
    if (!stunned) {
      if (fReady && (cmd.buttons & BTN.F) !== 0 && (prevButtons & BTN.F) === 0) {
        const fAbility = formOf(h.heroId, 'f', h.build);
        if (isOathstepAbility(fAbility)) this.triggerOathstep(u.id, fAbility);
      } else if (altReady && (cmd.buttons & BTN.ALT) !== 0 && (prevButtons & BTN.ALT) === 0) {
        const altAbility = formOf(h.heroId, 'alt', h.build);
        if (isOathstepAbility(altAbility)) this.triggerOathstep(u.id, altAbility);
      }
    }
    this.gainUltPassive(u, logic);

    const pinned = this.isFrozen(u) || stunned;
    // A press of the jump key is held in hand a moment, so one made just before the feet touch down still jumps.
    // The moment passes during a pull-up as at any other time: a press made in the air just before taking hold of
    // a ledge used to be kept through the whole pull-up and spent on top, a hop nobody asked for, while one made
    // just before standing up on top was lost.
    const jumpPressed = (cmd.buttons & BTN.JUMP) !== 0 && (h.lastButtons & BTN.JUMP) === 0;
    if (jumpPressed) h.jumpBuffer = ticks(MOVE.jumpBufferTime);
    else if (h.jumpBuffer > 0) h.jumpBuffer--;
    h.lastButtons = cmd.buttons;
    // A jump by a lift's rope takes hold of it instead of jumping.
    if (jumpPressed && !h.climb && !pinned && u.grounded && this.tick >= u.knockUntil && this.takeLift(u, h)) h.jumpBuffer = 0;
    if (h.climb) {
      if (pinned || this.tick < u.knockUntil) h.climb = null; // Pulled off the wall.
      else {
        h.lip = null; // A pull-up has its own pace on over the top.
        this.climbOn(u, h, logic);
        return;
      }
    }
    let wishX = pinned ? 0 : clamp(cmd.moveX, -1, 1);
    let wishZ = pinned ? 0 : clamp(cmd.moveZ, -1, 1);
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }
    const inWater = this.hazardsEnabled && this.hazards.isInWater(u.pos);
    const speed = applyWaterDrag(
      logic.numbers.moveSpeed * logic.moveSpeedFactor(u) * this.speedFactor(u),
      inWater,
      WATER_SPEED_MULT,
    );
    const sinYaw = Math.sin(u.yaw), cosYaw = Math.cos(u.yaw);
    const targetX = (wishX * cosYaw - wishZ * sinYaw) * speed;
    const targetZ = (-wishX * sinYaw - wishZ * cosYaw) * speed;

    if (h.dash) {
      u.vel.x = h.dash.vel.x;
      u.vel.z = h.dash.vel.z;
      if (!h.dash.gravity) u.vel.y = h.dash.vel.y;
    } else {
      const hasInput = wishLen > 0.001;
      const knocked = this.tick < u.knockUntil;
      let accel: number;
      if (u.grounded && !knocked) accel = hasInput ? MOVE.groundAccel : MOVE.groundDecel;
      else if (u.grounded) accel = MOVE.airAccel; // Knocked along the ground: a slide, not a stop.
      else if (h.airLock) accel = 0;
      else accel = hasInput ? MOVE.airAccel : 0;
      const going = Math.hypot(u.vel.x, u.vel.z);
      const want = Math.hypot(targetX, targetZ);
      if (!u.grounded && accel > 0 && want > 1e-6 && going > want) {
        // Thrown through the air faster than they could run. The keys steer and brake, but pressing the way the
        // throw goes, or across it, takes nothing off it: only pushing back against it does. A hero who held any
        // key at all used to be slowed to a run, so a knock threw them a third less far than one who held none.
        const wx = targetX / want, wz = targetZ / want;
        const add = clamp(want - (u.vel.x * wx + u.vel.z * wz), 0, accel * DT);
        u.vel.x += wx * add;
        u.vel.z += wz * add;
        const now = Math.hypot(u.vel.x, u.vel.z);
        if (now > going) {
          u.vel.x *= going / now;
          u.vel.z *= going / now;
        }
      } else {
        let dvx = targetX - u.vel.x, dvz = targetZ - u.vel.z;
        const dv = Math.hypot(dvx, dvz);
        const maxDv = accel * DT;
        if (dv > maxDv && dv > 0) {
          dvx *= maxDv / dv;
          dvz *= maxDv / dv;
        }
        u.vel.x += dvx;
        u.vel.z += dvz;
      }
    }

    // Jumping, with a little forgiveness on both sides of the landing.
    if (u.grounded) {
      h.coyote = ticks(MOVE.coyoteTime);
      h.airJumps = 0;
    } else if (h.coyote > 0) {
      h.coyote--;
    }
    let jumped = false;
    if (h.jumpBuffer > 0 && h.coyote > 0 && !pinned && !h.dash) {
      u.vel.y = MOVE.jumpSpeed * (logic.jumpFactor ? logic.jumpFactor(u) : 1);
      h.jumpBuffer = 0;
      h.coyote = 0;
      jumped = true;
      this.events.push({ type: 'jump', unit: u.id });
    } else if (jumpPressed && wasInAir && h.coyote === 0 && !pinned && !h.dash && h.airJumps < (logic.airJumps?.(u) ?? 0)) {
      // A second jump, for a hero who has one: a fresh press of the key while already in the air. It is as strong
      // as the first, whatever speed the hero was rising or falling at.
      u.vel.y = MOVE.jumpSpeed * (logic.jumpFactor ? logic.jumpFactor(u) : 1);
      h.jumpBuffer = 0;
      h.airJumps++;
      this.events.push({ type: 'jump', unit: u.id, air: true });
    }

    let lifted = false;
    if (this.hazardsEnabled && !h.dash && !pinned) {
      const updraft = this.hazards.queryUpdraft(u.pos);
      if (updraft && applyUpdraftLift(u.vel, updraft.liftVel, DT)) {
        lifted = true;
        h.coyote = 0;
        u.grounded = false;
      }
    }

    if (!lifted && (!h.dash || h.dash.gravity)) u.vel.y = Math.max(u.vel.y - MOVE.gravity * DT, -MOVE.terminalFallSpeed);

    const wasGrounded = u.grounded;
    const fallSpeed = -u.vel.y;
    const delta = v3(u.vel.x * DT, u.vel.y * DT, u.vel.z * DT);
    // Other heroes' bodies are in the way, unless a dash or a flight carries this one through them.
    if (!h.dash) this.keepClear(u, delta);
    // Where the keys point, while they steer: a hero pushing at a ledge they have all but cleared is put up on it.
    const steering = !h.dash && wishLen > 0.001 ? v3(targetX, 0, targetZ) : undefined;
    const result = this.collision.move(h.mover, u.pos, delta, wasGrounded && !jumped && !lifted && u.vel.y <= 0, steering);
    const moved = sub(result.pos, u.pos);
    u.pos = result.pos;
    u.grounded = result.grounded && u.vel.y <= 0;
    // One who leaves a platform for the air, by a jump, a throw or a step off its edge, goes on along with it until
    // they come down, as a stone thrown from a cart keeps the cart's speed. A jump on the rolling fire cart used to
    // leave the hero hanging while it rolled on beneath them, to come down a metre behind, off its tail.
    this.rides(u, u.grounded ? result.platform : this.riders.get(u.id));

    // Walls take away the speed that pushed into them. A step up onto a ledge is a change of place and
    // not of speed: the hero keeps the speed they came with.
    // Going up a slope, less of the step is level by design: only what falls short of the plan is a wall's.
    // Walking up over a kerb's edge, or onto the foot of a slope, the step goes partly up instead of on, and
    // that is not a wall's either: the hero keeps their pace and is over it in a stride, where they used to
    // drop to half a run for a tenth of a second and pick up again from there, a catch in the stride at every
    // kerb and at the foot of every slope.
    const ran = { x: u.vel.x, z: u.vel.z };
    if (!result.stepped && !result.nudged && !(wasGrounded && u.grounded && !result.planned && upAndOn(moved, delta))) {
      const before = Math.hypot(u.vel.x, u.vel.z);
      const goal = result.planned ?? delta;
      // Up a slope the step was planned shorter on the level than the run, by the slope: what the walker made of it
      // is the run's speed only once scaled back up by as much. Taken as it was, a hair off the plan, as on the first
      // step after coming down on a steep ramp, dropped a hero to the level part of their run, 70% of it at 45 degrees.
      const plan = Math.hypot(goal.x, goal.z);
      const scale = result.planned && plan > 1e-9 ? Math.hypot(delta.x, delta.z) / plan : 1;
      if (Math.abs(moved.x - goal.x) > 1e-5) u.vel.x = (moved.x * scale) / DT;
      if (Math.abs(moved.z - goal.z) > 1e-5) u.vel.z = (moved.z * scale) / DT;
      // They turn a hero aside, and never give speed: one nudged off the corner of a crate is not flung from it.
      const after = Math.hypot(u.vel.x, u.vel.z);
      if (after > before + 1e-6) {
        u.vel.x *= before / after;
        u.vel.z *= before / after;
      }
    }
    // A face met in the air keeps the run it took, for when the hero clears its top.
    const free = !pinned && !h.dash && !h.airLock && this.tick >= u.knockUntil;
    this.keepLip(u, h, ran, result.stepped === true, free, targetX, targetZ);
    if (u.grounded) {
      if (!wasGrounded && fallSpeed > 2) this.events.push({ type: 'land', unit: u.id, speed: fallSpeed });
      u.vel.y = 0;
    } else if (u.vel.y > 0 && moved.y < delta.y * 0.5) {
      // Bumped a ceiling: most of the rise was lost. A wall met on the way up takes a hair off the rise
      // too, now and then, and that must not end the jump: it used to, about one jump in ten at a crate.
      u.vel.y = 0;
    } else if (u.vel.y < 0 && moved.y > delta.y + 1e-4) {
      // Held up by something too steep to stand on, the rim of a wall say: the fall goes no faster than
      // the slide down it, so that no speed is stored up for the moment it lets go.
      u.vel.y = Math.min(0, moved.y / DT);
      // Held up and not sinking at all: wedged on the edge of a hay bale against the barn wall beside it,
      // say, where the gap between is no wider than a body. That is footing enough to jump from; a hero
      // there used to hang in the air, unable to jump, until they found the way out along the gap.
      if (moved.y > -PROPPED && !h.dash) h.coyote = ticks(MOVE.coyoteTime);
    }

    if (h.dash) {
      const dash = h.dash;
      dash.ticks--;
      const wanted = dash.gravity ? Math.hypot(delta.x, delta.z) : len(delta);
      const got = dash.gravity ? Math.hypot(moved.x, moved.z) : len(moved);
      const blocked = dash.stopsAtWalls && wanted > 1e-6 && got < wanted * 0.4;
      if (dash.ticks <= 0 || blocked) this.endDash(u, blocked ? 'blocked' : 'done');
    }
    if (u.grounded && !wasGrounded) {
      h.airLock = false;
      logic.onLand?.(this, u, fallSpeed);
    }
    // In the air and still pushing at a wall near the top of a jump: take hold of its top, if in reach.
    if (!u.grounded && !h.dash && !h.airLock && !pinned && u.vel.y < CLIMB.maxRise && wishLen > 0.5 && this.tick >= u.knockUntil) {
      this.takeHold(u, h, targetX, targetZ, speed);
    }

    if (u.pos.y < this.map.killY) {
      if (this.map.deadlyFall) this.defeat(u, this.pusherOf(u));
      else this.placeAtSpawn(u);
    }
  }

  /**
   * The run a face takes from a hero in the air, kept a moment and handed back as they clear its top (`LIP`).
   * `ran` is the level velocity they had before walls had their say this tick, `stepped` is true when they were
   * just stepped up onto a ledge, `free` that nothing else has hold of how they move (a throw, a dash, a leap,
   * a stun), and (`wishX`, `wishZ`) is where the keys steer them.
   */
  private keepLip(u: Unit, h: HeroState, ran: { x: number; z: number }, stepped: boolean, free: boolean, wishX: number, wishZ: number): void {
    const wish = Math.hypot(wishX, wishZ);
    const lip = h.lip;
    if (lip) {
      lip.t++;
      const run = Math.hypot(lip.x, lip.z);
      const speed = Math.hypot(u.vel.x, u.vel.z);
      const square = wish > 1e-6 ? (wishX * lip.x + wishZ * lip.z) / (wish * run) : -1;
      // More speed than the keys could have brought back since: something else set them going, so it is not theirs to have.
      const others = speed > lip.left + MOVE.airAccel * DT * lip.t + LIP_SLACK;
      if (!free || others || lip.t > lip.ticks || square < LIP.square || (u.grounded && !stepped)) {
        h.lip = null;
      } else if (stepped || (u.pos.y >= lip.y + LIP.rise && this.collision.sweep(h.mover, u.pos, v3(lip.x / run, 0, lip.z / run), LIP.room) >= LIP.room - 1e-3)) {
        // Up over the top, or stepped up onto it: on at the pace they came at.
        if (run > speed) {
          u.vel.x = lip.x;
          u.vel.z = lip.z;
        }
        h.lip = null;
        return;
      }
    }
    if (u.grounded || stepped || !free || wish < 1e-6) return;
    const had = Math.hypot(ran.x, ran.z);
    const left = Math.hypot(u.vel.x, u.vel.z);
    if (had < LIP.least || left > had * (1 - LIP.loss)) return;
    if ((wishX * ran.x + wishZ * ran.z) / (wish * had) < LIP.square) return;
    // Met over two ticks, the first taking a little and the next the rest: the run kept is the one they came with.
    if (h.lip) {
      if (Math.hypot(h.lip.x, h.lip.z) < had) {
        h.lip.x = ran.x;
        h.lip.z = ran.z;
      }
      h.lip.left = Math.min(h.lip.left, left);
      return;
    }
    h.lip = { x: ran.x, z: ran.z, y: u.pos.y, left, ticks: ticks(LIP.keep), t: 0 };
  }

  /**
   * Starts a pull-up onto the wall a hero is pushing at, along (`wishX`, `wishZ`), if its top is in reach. `run` is
   * the speed they run at: the step in over the top takes long enough to go no quicker than that.
   */
  private takeHold(u: Unit, h: HeroState, wishX: number, wishZ: number, run: number): void {
    const wish = Math.hypot(wishX, wishZ);
    if (wish < 1e-6) return; // Held where they are: pushing at nothing.
    const to = this.collision.climbSpot(h.mover, u.pos, wishX / wish, wishZ / wish, MOVE.stepHeight, CLIMB.reach, CLIMB.square);
    if (!to || this.bodyIn(u, to)) return; // An enemy standing at the top holds it.
    const rise = to.y - u.pos.y;
    // Up in the time the rise takes; in over the top in the rest, or longer, at a run, where it is further than a
    // run covers in that time. Over a low top it used to go in at nearly half as fast again as a run.
    const time = ticks(CLIMB.baseTime + rise * CLIMB.timePerMetre);
    const up = time * CLIMB.upShare;
    const across = run > 1e-6 ? Math.hypot(to.x - u.pos.x, to.z - u.pos.z) / (run * DT) : 0;
    h.climb = { from: clone(u.pos), to, t: 0, ticks: Math.max(2, time, Math.ceil(up + across - 1e-6)), up };
    u.vel = v3();
    this.rides(u, undefined);
    this.events.push({ type: 'climb', unit: u.id, rise });
  }

  /**
   * Takes hold of the rope of a lift the hero stands by, and starts up it. True if it did. An enemy standing
   * where the ride ends holds the rope fast, as one standing on a ledge's top stops a pull-up.
   */
  private takeLift(u: Unit, h: HeroState): boolean {
    const i = liftAt(this.map, u.pos);
    if (i < 0) return false;
    const { head } = this.map.lifts![i]!;
    // Someone standing where the ride ends holds the rope fast.
    if (this.bodyIn(u, head)) return false;
    const rise = head.y - u.pos.y;
    h.climb = { from: clone(u.pos), to: clone(head), t: 0, ticks: Math.max(2, ticks(LIFT.baseTime + rise * LIFT.timePerMetre)), lift: i };
    u.vel = v3();
    this.rides(u, undefined);
    this.events.push({ type: 'lift', unit: u.id, lift: i, rise });
    return true;
  }

  /**
   * One tick of a pull-up: straight up the wall, then in over its top, and standing at the end of it. A ride up a
   * lift's rope goes the same way, drawn in under the rope as it starts up, and stepping off from there.
   */
  private climbOn(u: Unit, h: HeroState, logic: HeroLogic): void {
    const c = h.climb!;
    c.t++;
    const rope = c.lift === undefined ? undefined : this.map.lifts?.[c.lift]?.foot;
    const up = this.climbUp(c);
    // Where the climb goes straight up from: where they took hold, or for a rope, the rope itself.
    const startX = rope?.x ?? c.from.x, startZ = rope?.z ?? c.from.z;
    let x = startX, y = c.to.y, z = startZ;
    if (c.t < up) {
      // Quick at first, slowing as the top comes level with the hips.
      const s = c.t / up;
      y = c.from.y + (c.to.y - c.from.y) * (1 - (1 - s) * (1 - s));
      if (rope) {
        const pull = Math.min(1, s / LIFT.drawIn);
        x = c.from.x + (startX - c.from.x) * pull;
        z = c.from.z + (startZ - c.from.z) * pull;
      }
    } else {
      const s = Math.min(1, (c.t - up) / (c.ticks - up));
      x = startX + (c.to.x - startX) * s;
      z = startZ + (c.to.z - startZ) * s;
    }
    u.vel = v3((x - u.pos.x) / DT, (y - u.pos.y) / DT, (z - u.pos.z) / DT);
    u.pos = v3(x, y, z);
    u.grounded = false;
    if (c.t < c.ticks) return;
    // Up: standing on top, and walking on in over it.
    h.climb = null;
    u.grounded = true;
    h.coyote = ticks(MOVE.coyoteTime);
    h.airJumps = 0;
    // On at the pace they stepped in at, or at a run if that was quicker (a rope's swing off onto the top). They
    // used to walk on at half a run: holding the key on, every pull-up ended in a catch, the hero all but halted
    // on the top for a tenth of a second before picking up again, as a kerb used to catch the stride.
    const inX = c.to.x - startX, inZ = c.to.z - startZ, inLen = Math.hypot(inX, inZ);
    const pace = inLen / ((c.ticks - up) * DT);
    const run = logic.numbers.moveSpeed * logic.moveSpeedFactor(u) * this.speedFactor(u);
    const carry = inLen > 1e-6 ? Math.min(pace, run) / inLen : 0;
    u.vel = v3(inX * carry, 0, inZ * carry);
    logic.onLand?.(this, u, 0);
  }

  /** The ticks of a pull-up or a rope ride spent going up, before the step in over the top. */
  private climbUp(c: Climb): number {
    return c.up ?? c.ticks * (c.lift === undefined ? CLIMB.upShare : LIFT.upShare);
  }

  /**
   * One tick of a defeated hero's body. It is not left hanging where they fell: it goes on with the speed it
   * had, drops, slides to a stop on the ground and lies there. Nothing steers it, and the living pass through it.
   */
  private stepFallen(u: Unit): void {
    const h = u.hero!;
    // At rest, and on nothing that moves: nothing to do until something throws it.
    if (u.grounded && u.vel.x === 0 && u.vel.y === 0 && u.vel.z === 0 && !this.riders.has(u.id)) return;
    const wasGrounded = u.grounded;
    // Lying on the very rim of something, with nothing under its middle, it slides on off it.
    if (wasGrounded && this.footed(u.pos)) {
      const flat = Math.hypot(u.vel.x, u.vel.z), slow = FALLEN.friction * DT;
      const keep = flat > slow ? (flat - slow) / flat : 0;
      u.vel.x *= keep;
      u.vel.z *= keep;
    }
    u.vel.y = Math.max(u.vel.y - MOVE.gravity * DT, -MOVE.terminalFallSpeed);
    const fallSpeed = -u.vel.y;
    const delta = v3(u.vel.x * DT, u.vel.y * DT, u.vel.z * DT);
    const result = this.collision.move(h.mover, u.pos, delta, wasGrounded && u.vel.y <= 0);
    const moved = sub(result.pos, u.pos);
    u.pos = result.pos;
    u.grounded = result.grounded && u.vel.y <= 0;
    this.rides(u, u.grounded ? result.platform : undefined);
    // Walls take the speed that pushed into them, as they do from the living.
    if (!result.stepped) {
      const goal = result.planned ?? delta;
      if (Math.abs(moved.x - goal.x) > 1e-5) u.vel.x = moved.x / DT;
      if (Math.abs(moved.z - goal.z) > 1e-5) u.vel.z = moved.z / DT;
    }
    if (u.grounded) {
      const footed = this.footed(u.pos);
      if (!wasGrounded) {
        if (fallSpeed > 2) this.events.push({ type: 'land', unit: u.id, speed: fallSpeed });
        // Coming down takes much of the speed out of it, unless it comes down on a rim to slide off.
        if (footed) {
          u.vel.x *= FALLEN.landKeep;
          u.vel.z *= FALLEN.landKeep;
        }
      }
      u.vel.y = 0;
      if (footed && Math.hypot(u.vel.x, u.vel.z) < 0.05) u.vel.x = u.vel.z = 0;
    } else if (u.vel.y > 0 && moved.y < delta.y * 0.5) {
      u.vel.y = 0; // Thrown up against a ceiling.
    } else if (u.vel.y < 0 && moved.y > delta.y + 1e-4) {
      u.vel.y = Math.min(0, moved.y / DT); // Caught on a rim: it slides off no faster than it slides.
    }
    if (u.pos.y < this.map.killY) {
      // Out of the world: it falls no further.
      u.vel = v3();
      u.grounded = true;
    }
  }

  /** True when there is ground under the middle of a body lying at `feet`, and not only under its edge. */
  private footed(feet: V3): boolean {
    return this.collision.raycast(v3(feet.x, feet.y + 0.05, feet.z), DOWN, 0.4) !== null;
  }

  /** Whoever hurt a unit in the last few seconds, if they are an enemy still in the match. */
  private pusherOf(u: Unit): Unit | null {
    const last = this.hurtBy.get(u.id);
    if (!last || this.tick - last.tick > ticks(MATCH.fallCredit)) return null;
    const by = this.unitsById.get(last.by);
    return by && !by.removed && by.team !== u.team ? by : null;
  }

  private stepDummy(u: Unit): void {
    const d = u.dummy!;
    if (d.friendly) this.sinkFriend(u, d.friendly);
    else if (u.hp < u.maxHp && this.tick - d.lastHurtTick >= ticks(DUMMY.mendDelay)) {
      u.hp = u.maxHp;
      this.events.push({ type: 'mend', unit: u.id });
    }
    const rail = d.sway ?? (d.spawn.rail ? { from: d.spawn.pos, ...d.spawn.rail } : null);
    if (!rail || this.isFrozen(u) || this.isStunned(u)) {
      u.vel = v3();
      return;
    }
    const length = Math.max(1e-6, Math.hypot(rail.to.x - rail.from.x, rail.to.y - rail.from.y, rail.to.z - rail.from.z));
    d.railT += (d.railDir * rail.speed * this.speedFactor(u) * DT) / length;
    if (d.railT >= 1) {
      d.railT = 1;
      d.railDir = -1;
    } else if (d.railT <= 0) {
      d.railT = 0;
      d.railDir = 1;
    }
    const next = lerp(rail.from, rail.to, d.railT);
    u.vel = v3((next.x - u.pos.x) / DT, (next.y - u.pos.y) / DT, (next.z - u.pos.z) / DT);
    u.pos = next;
  }

  /**
   * A friendly dummy loses health again, so that a heal always has room to land: a wounded one once it has been
   * left alone a while, sinking back to where it started; one under fire all the time, its shields first.
   */
  private sinkFriend(u: Unit, kind: FriendlyDummy): void {
    const F = FRIEND_DUMMY[kind];
    if (this.tick % ticks(FRIEND_DUMMY.step) !== 0 || this.tick - u.dummy!.lastMendTick < ticks(F.pause)) return;
    let loss = Math.round(F.sink * FRIEND_DUMMY.step);
    if (F.shieldsFirst && u.shields.length > 0) {
      // Shields are kept in the order they run out, so the oldest is spent first, as in `damage`.
      while (loss > 0 && u.shields.length > 0) {
        const s = u.shields[0]!;
        const take = Math.min(loss, s.amount);
        s.amount -= take;
        loss -= take;
        if (s.amount <= 0) u.shields.shift();
      }
      this.sumShields(u);
    }
    const rest = friendRest(u, kind);
    if (u.hp > rest) u.hp = Math.max(rest, u.hp - loss);
  }

  private stepSummon(u: Unit): void {
    const s = u.summon!;
    if (this.tick >= s.endTick) {
      this.removeSummon(u, 'expired');
      return;
    }
    this.logicForUnit(s.owner)?.tickSummon?.(this, u);
  }

  private stepEffects(u: Unit): void {
    if (u.shields.length > 0) {
      const before = u.shields.length;
      for (let i = u.shields.length - 1; i >= 0; i--) {
        if (this.tick >= u.shields[i]!.until) u.shields.splice(i, 1);
      }
      if (u.shields.length !== before) this.sumShields(u);
    }
    if (u.effects.length === 0) return;
    // Gather the pulses first: applying one can change the list being walked.
    const pulses: Effect[] = [];
    for (let i = 0; i < u.effects.length; i++) {
      const e = u.effects[i]!;
      if (e.interval > 0 && this.tick >= e.nextPulse) {
        e.nextPulse += e.interval;
        pulses.push(e);
      }
    }
    for (let i = u.effects.length - 1; i >= 0; i--) {
      const e = u.effects[i]!;
      if (this.tick < e.until) continue;
      u.effects.splice(i, 1);
      this.events.push({ type: 'effectEnd', unit: u.id, kind: e.kind, ability: e.ability });
    }
    for (const e of pulses) {
      if (!u.alive) return;
      const source = this.unitsById.get(e.source);
      if (e.kind === 'dot' && source) this.damage(u, e.value, source, e.ability, this.center(u));
      else if (e.kind === 'hot') this.heal(u, e.value, source ?? u, e.ability);
    }
  }

  private stepBarriers(): void {
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i]!;
      if (b.endTick >= 0 && this.tick >= b.endTick) this.removeBarrier(b, 'expired');
    }
  }

  private stepZones(): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i]!;
      if (this.tick >= z.endTick) {
        this.zones.splice(i, 1);
        this.events.push({ type: 'zoneEnd', zone: z.id, kind: z.kind });
        continue;
      }
      if (this.tick >= z.nextPulse) {
        z.nextPulse += z.interval;
        this.logicForUnit(z.owner)?.onZonePulse?.(this, z);
      }
    }
  }

  private stepProjectiles(): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]!;
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;
      p.prevPos.z = p.pos.z;
      if (p.gravity > 0) {
        // Bend the path downward.
        const vx = p.dir.x * p.speed, vy = p.dir.y * p.speed - p.gravity * DT, vz = p.dir.z * p.speed;
        p.speed = Math.hypot(vx, vy, vz);
        p.dir = v3(vx / p.speed, vy / p.speed, vz / p.speed);
      }
      const travel = p.speed * DT;
      const logic = this.logicForUnit(p.owner);
      if (p.seek) {
        // Flying home: turn toward whoever it belongs to, and end in their hand.
        const home = this.unitsById.get(p.seek);
        const to = home?.alive ? sub(this.center(home), p.pos) : null;
        const gap = to ? len(to) : 0;
        if (!home || !to || gap <= travel + home.radius) {
          this.projectiles.splice(i, 1);
          logic?.onProjectileEnd?.(this, p, to ? 'caught' : 'lost');
          continue;
        }
        p.dir = v3(to.x / gap, to.y / gap, to.z / gap);
      }
      const back = v3(-p.dir.x, -p.dir.y, -p.dir.z);

      // What stops it for good: the map, or an enemy barrier in front of the map.
      const wall = this.collision.raycast(p.pos, p.dir, travel);
      let stopAt = wall ? wall.distance : travel + 1;
      const guard = this.barrierOnRay(p.pos, p.dir, Math.min(travel, stopAt), p.team);
      if (guard) stopAt = guard.distance;

      // Enemies in its path this tick, nearest first.
      let hits: { unit: Unit; t: number }[] | null = null;
      for (const u of this.units) {
        if (!this.canBeHit(u) || u.team === p.team) continue;
        if (p.pierce && p.struck.includes(u.id)) continue;
        const t = this.rayUnit(p.pos, p.dir, u, p.radius);
        if (t >= 0 && t <= travel && t < stopAt) (hits ??= []).push({ unit: u, t });
      }
      let spent = false;
      if (hits) {
        if (hits.length > 1) hits.sort((a, b) => a.t - b.t || a.unit.id - b.unit.id);
        for (const hit of hits) {
          const at = addScaled(p.pos, p.dir, hit.t);
          if (p.pierce) {
            p.struck.push(hit.unit.id);
            logic?.onProjectileHit(this, p, at, back, hit.unit, null);
          } else {
            this.projectiles.splice(i, 1);
            logic?.onProjectileHit(this, p, at, back, hit.unit, null);
            spent = true;
            break;
          }
        }
      }
      if (spent) continue;

      if (stopAt <= travel) {
        const at = addScaled(p.pos, p.dir, stopAt);
        this.projectiles.splice(i, 1);
        const owner = this.unitsById.get(p.owner);
        if (guard && owner) this.damageBarrier(guard.barrier, p.power, owner, p.kind, at);
        logic?.onProjectileHit(this, p, at, guard || !wall ? back : wall.normal, null, guard?.barrier ?? null);
        continue;
      }
      p.pos = addScaled(p.pos, p.dir, travel);
      if (this.tick >= p.dieTick) {
        this.projectiles.splice(i, 1);
        logic?.onProjectileEnd?.(this, p, 'expired');
      }
    }
  }

  private stepStrikes(): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i]!;
      if (this.tick < s.impactTick) continue;
      this.strikes.splice(i, 1);
      this.logicForUnit(s.owner)?.onStrikeLand(this, s);
    }
  }

  private sweepRemoved(): void {
    if (!this.anyRemoved) return;
    this.anyRemoved = false;
    for (let i = this.units.length - 1; i >= 0; i--) {
      if (this.units[i]!.removed) this.units.splice(i, 1);
    }
  }

  // ------------------------------------------------------- reading the world

  eye(u: Unit): V3 {
    return v3(u.pos.x, u.pos.y + BODY.eyeHeight, u.pos.z);
  }

  aim(u: Unit): V3 {
    return aimDir(u.yaw, u.pitch);
  }

  center(u: Unit): V3 {
    return v3(u.pos.x, u.pos.y + u.height / 2, u.pos.z);
  }

  private headOf(u: Unit): V3 {
    return v3(u.pos.x, u.pos.y + u.height * 0.9, u.pos.z);
  }

  isFrozen(u: Unit): boolean {
    return u.frozenUntil > this.tick;
  }

  isStunned(u: Unit): boolean {
    return u.stunnedUntil > this.tick;
  }

  isEnemy(a: Unit, b: Unit): boolean {
    return a.team !== b.team;
  }

  /** Heroes on the same team, the hero itself included, and the yard's friendly dummies, which stand in for one. */
  isAllyHero(a: Unit, b: Unit): boolean {
    return (b.hero !== undefined || !!b.dummy?.friendly) && a.team === b.team;
  }

  hasEffect(u: Unit, kind: EffectKind, ability?: string): boolean {
    for (const e of u.effects) {
      if (e.kind === kind && e.until > this.tick && (ability === undefined || e.ability === ability)) return true;
    }
    return false;
  }

  isImmune(u: Unit): boolean {
    return this.hasEffect(u, 'immune');
  }

  isPhased(u: Unit): boolean {
    return this.hasEffect(u, 'phased');
  }

  isStealthed(u: Unit): boolean {
    return this.hasEffect(u, 'stealth');
  }

  /** True if a shot, a blast or a swing can land on this unit at all. */
  canBeHit(u: Unit): boolean {
    return u.alive && !u.removed && !this.isPhased(u);
  }

  /** True if an aimed ability can pick this unit out: it can be hit and is not hidden. */
  canBeTargeted(u: Unit): boolean {
    return this.canBeHit(u) && !this.isStealthed(u);
  }

  /** True while nothing an enemy does can touch this unit. */
  shrugsOff(u: Unit): boolean {
    return this.isImmune(u) || this.isPhased(u);
  }

  /** True while this unit cannot be slowed, rooted, stunned or thrown. It can still be hurt. */
  isSteady(u: Unit): boolean {
    return this.hasEffect(u, 'steady');
  }

  /** True while a root, a stun or a throw would do nothing to this unit. */
  private holdsFirm(u: Unit): boolean {
    return this.shrugsOff(u) || this.isSteady(u);
  }

  /** Movement speed multiplier from effects. The strongest slow and the strongest boost apply. */
  speedFactor(u: Unit): number {
    let slow = 1, haste = 1;
    for (const e of u.effects) {
      if (e.until <= this.tick) continue;
      if (e.kind === 'slow') slow = Math.min(slow, e.value);
      else if (e.kind === 'haste') haste = Math.max(haste, e.value);
    }
    return slow * haste * this.getBoonMods(u.id).moveSpeedMult * this.getItemMods(u).moveSpeedMult;
  }

  /** One of DUEL_TUNING's shares in a duel, and 1 in any other match. */
  duelShare(table: Readonly<Record<string, number>>, key: string): number {
    return this.options.duel ? duelShare(table, key) : 1;
  }

  /** In a duel, the share of its damage that `source`'s hero (or the hero whose summon it is) deals `target`'s hero. */
  private matchupShare(target: Unit, source: Unit): number {
    if (!this.options.duel || !target.hero) return 1;
    const by = source.hero ?? (source.summon ? this.unit(source.summon.owner)?.hero : undefined);
    return by ? (DUEL_TUNING.matchups[by.heroId]?.[target.hero.heroId] ?? 1) : 1;
  }

  /** In a duel two against two, the share of a hero's own number that DUEL_TUNING's pair table gives it; 1 elsewhere. */
  private pairShare(table: Partial<Record<HeroId, number>>, unit: Unit): number {
    return this.options.duel && this.options.pairs && unit.hero ? (table[unit.hero.heroId] ?? 1) : 1;
  }

  /** Damage-taken multiplier from effects. Only the strongest protection applies, and only the worst curse. */
  damageTakenFactor(u: Unit): number {
    let guard = 1, brittle = 1;
    for (const e of u.effects) {
      if (e.until <= this.tick) continue;
      if (e.kind === 'guard') guard = Math.min(guard, e.value);
      else if (e.kind === 'brittle') brittle = Math.max(brittle, e.value);
    }
    const staggerMult = u.staggeredUntil !== undefined && this.tick < u.staggeredUntil ? 1.65 : 1;
    return guard * brittle * staggerMult * this.getItemMods(u).damageTakenMult;
  }

  /** Distance along a ray to a unit's body, widened by `pad`, or -1. */
  rayUnit(origin: V3, dir: V3, u: Unit, pad: number): number {
    const a = v3(u.pos.x, u.pos.y + u.radius, u.pos.z);
    const b = v3(u.pos.x, u.pos.y + u.height - u.radius, u.pos.z);
    return rayCapsule(origin, dir, a, b, u.radius + pad);
  }

  /** Gap between a point and the surface of a unit's body. 0 when touching or inside. */
  distanceToUnit(point: V3, u: Unit): number {
    const a = v3(u.pos.x, u.pos.y + u.radius, u.pos.z);
    const b = v3(u.pos.x, u.pos.y + u.height - u.radius, u.pos.z);
    return Math.max(0, pointSegmentDistance(point, a, b) - u.radius);
  }

  /** True if the map does not block the view from a point to a unit's body or head. */
  canSee(from: V3, u: Unit): boolean {
    return this.collision.lineOfSight(from, this.center(u)) || this.collision.lineOfSight(from, this.headOf(u));
  }

  /** True if nothing stops a shot by `team` from a point to a unit: no map, no enemy barrier. */
  clearShot(from: V3, u: Unit, team: number): boolean {
    return this.canSee(from, u) && this.barrierBetween(from, this.center(u), team) === null;
  }

  /**
   * The unit closest to the crosshair that passes `accept`, within `range` and
   * within `coneDegrees` of where the hero is aiming. Aimed abilities use this,
   * so they forgive a crosshair that is a little off.
   */
  pickInCone(u: Unit, range: number, coneDegrees: number, accept: (t: Unit) => boolean): Unit | null {
    const eye = this.eye(u);
    const dir = this.aim(u);
    const cone = (coneDegrees * Math.PI) / 180;
    let best: Unit | null = null;
    let bestAngle = cone, bestDistance = Infinity;
    for (const t of this.units) {
      if (t === u || !t.alive || t.removed || !accept(t)) continue;
      const to = sub(this.center(t), eye);
      const d = len(to);
      if (d - t.radius > range) continue;
      let angle = d < 1e-4 ? 0 : Math.acos(clamp(dot(to, dir) / d, -1, 1));
      // A body is wider than a point: aiming anywhere on it counts as dead on.
      angle = Math.max(0, angle - Math.atan2(t.radius + 0.25, d));
      if (angle > bestAngle || (angle === bestAngle && d >= bestDistance)) continue;
      if (!this.canSee(eye, t)) continue;
      best = t;
      bestAngle = angle;
      bestDistance = d;
    }
    return best;
  }

  /** As `pickInCone`, for an enemy that can be picked out and shot at. */
  pickEnemy(u: Unit, range: number, coneDegrees: number, accept?: (t: Unit) => boolean): Unit | null {
    const eye = this.eye(u);
    return this.pickInCone(
      u,
      range,
      coneDegrees,
      (t) =>
        this.isEnemy(u, t) &&
        this.canBeTargeted(t) &&
        (accept === undefined || accept(t)) &&
        this.barrierBetween(eye, this.center(t), u.team) === null,
    );
  }

  /** As `pickInCone`, for another living hero on the same team. */
  pickAlly(u: Unit, range: number, coneDegrees: number): Unit | null {
    return this.pickInCone(u, range, coneDegrees, (t) => this.isAllyHero(u, t));
  }

  /** True if a unit stands in a circle on the ground, give or take a little height. */
  inCircle(center: V3, radius: number, u: Unit): boolean {
    if (Math.hypot(u.pos.x - center.x, u.pos.z - center.z) > radius + u.radius) return false;
    return u.pos.y > center.y - 2.5 && u.pos.y < center.y + 3.5;
  }

  /**
   * The spot on the ground a hero is pointing at, up to `range` away. Aiming at
   * a wall or the sky picks the ground beneath that point. Null if there is none.
   */
  aimGroundPoint(u: Unit, range: number): V3 | null {
    const eye = this.eye(u);
    const dir = this.aim(u);
    const hit = this.collision.raycast(eye, dir, range);
    if (hit && hit.normal.y >= 0.6) return addScaled(eye, dir, hit.distance);
    let start = addScaled(eye, dir, hit ? hit.distance : range);
    if (hit) start = addScaled(start, hit.normal, 0.35);
    const down = this.collision.raycast(start, v3(0, -1, 0), 80);
    return down ? v3(start.x, start.y - down.distance, start.z) : null;
  }

  /**
   * Where a leap aimed by a hero comes down. As `aimGroundPoint`, except that
   * pointing at the side of a ledge picks its top, a step in from the edge, if
   * the top is no more than `climb` above the point aimed at.
   */
  aimLandingPoint(u: Unit, range: number, climb: number, inset: number): V3 | null {
    const eye = this.eye(u);
    const dir = this.aim(u);
    const hit = this.collision.raycast(eye, dir, range);
    if (hit && hit.normal.y < 0.6) {
      const flat = Math.hypot(hit.normal.x, hit.normal.z);
      if (flat > 1e-3) {
        const at = addScaled(eye, dir, hit.distance);
        const above = v3(at.x - (hit.normal.x / flat) * inset, at.y + climb, at.z - (hit.normal.z / flat) * inset);
        const top = this.collision.raycast(above, v3(0, -1, 0), climb + 0.5);
        // A probe that starts inside something solid reports no distance at all.
        if (top && top.distance > 0.05 && top.normal.y >= 0.6) return v3(above.x, above.y - top.distance, above.z);
      }
    }
    return this.aimGroundPoint(u, range);
  }

  /**
   * How far a shot by `team` travels along a ray before the map or an enemy
   * barrier stops it. `dir` must be unit length.
   */
  shotReach(
    team: number,
    origin: V3,
    dir: V3,
    range: number,
  ): { distance: number; wall: RayHit | null; barrier: Barrier | null } {
    const wall = this.collision.raycast(origin, dir, range);
    const distance = wall ? wall.distance : range;
    const guard = this.barrierOnRay(origin, dir, distance, team);
    return guard
      ? { distance: guard.distance, wall: null, barrier: guard.barrier }
      : { distance, wall, barrier: null };
  }

  // ------------------------------------------------------ making things happen

  spawnProjectile(
    owner: Unit,
    kind: ProjectileKind,
    origin: V3,
    dir: V3,
    spec: ProjectileSpec,
    power: number,
  ): Projectile {
    const p: Projectile = {
      id: this.nextId++,
      kind,
      owner: owner.id,
      team: owner.team,
      pos: clone(origin),
      prevPos: clone(origin),
      dir: normalize(dir),
      speed: spec.speed,
      radius: spec.radius,
      dieTick: this.tick + ticks(spec.lifetime),
      origin: clone(origin),
      gravity: spec.gravity ?? 0,
      pierce: spec.pierce ?? false,
      struck: [],
      power,
      seek: spec.seek ?? 0,
    };
    this.projectiles.push(p);
    return p;
  }

  /** Books an area hit for `delay` seconds from now. A `length` above 0 makes it a line along `yaw`. */
  scheduleStrike(owner: Unit, kind: StrikeKind, pos: V3, radius: number, delay: number, yaw = 0, length = 0): Strike {
    const s: Strike = {
      id: this.nextId++,
      kind,
      owner: owner.id,
      team: owner.team,
      pos: clone(pos),
      radius,
      startTick: this.tick,
      impactTick: this.tick + ticks(delay),
      yaw,
      length,
    };
    this.strikes.push(s);
    return s;
  }

  /** Lays a circle on the ground that pulses every `interval` seconds, starting at once. */
  addZone(owner: Unit, kind: ZoneKind, pos: V3, radius: number, duration: number, interval: number): Zone {
    const z: Zone = {
      id: this.nextId++,
      kind,
      owner: owner.id,
      team: owner.team,
      pos: clone(pos),
      radius,
      startTick: this.tick,
      endTick: this.tick + ticks(duration),
      interval: Math.max(1, ticks(interval)),
      nextPulse: this.tick,
    };
    this.zones.push(z);
    this.events.push({ type: 'zone', zone: z.id, kind, owner: owner.id, team: owner.team, pos: clone(pos), radius, duration });
    return z;
  }

  /**
   * Damages every enemy of `source` within `radius` of `center` that the blast
   * can see. `amountAt` receives 0 at the centre and 1 at the edge. An enemy
   * barrier in the way takes the hit instead. `skip` is a unit and `spent` a
   * barrier that the same attack has already hurt directly: neither is hurt
   * again, and the barrier still shelters whoever is behind it. Returns how
   * many units were hit.
   */
  radialDamage(
    source: Unit,
    center: V3,
    radius: number,
    amountAt: (edgeShare: number) => number,
    ability: string,
    skip: Unit | null = null,
    onHit?: (target: Unit) => void,
    spent: Barrier | null = null,
  ): number {
    let hits = 0;
    let soaked: Barrier[] | null = spent ? [spent] : null;
    for (const u of this.units) {
      if (!this.canBeHit(u) || u === skip || u.team === source.team) continue;
      const gap = this.distanceToUnit(center, u);
      if (gap > radius) continue;
      const mid = this.center(u);
      if (!this.collision.lineOfSight(center, mid) && !this.collision.lineOfSight(center, this.headOf(u))) continue;
      const amount = amountAt(gap / radius);
      const guard = this.barrierBetween(center, mid, source.team);
      if (guard) {
        // One blast hurts a barrier once, however many it shelters.
        if (!soaked?.includes(guard)) {
          (soaked ??= []).push(guard);
          this.damageBarrier(guard, amount, source, ability, mid);
        }
        continue;
      }
      this.damage(u, amount, source, ability, mid);
      onHit?.(u);
      hits++;
    }
    return hits;
  }

  /**
   * A swing. Hurts every enemy whose body is within `reach` of the attacker's
   * chest and inside the arc in front of them. Returns how many were hit.
   */
  meleeArc(
    u: Unit,
    reach: number,
    arcDegrees: number,
    amount: number,
    ability: string,
    onHit?: (target: Unit) => void,
  ): number {
    const hits = this.sweepArc(u, reach, arcDegrees, amount, ability, onHit);
    this.events.push({ type: 'melee', unit: u.id, ability, hits });
    return hits;
  }

  /**
   * Hurts every enemy whose body is within `reach` of `u`'s chest and inside the arc in front of them: what a
   * swing does (`meleeArc`), and a gust or a burst of light let loose close in front. A wall of light in the way
   * takes it once, and shelters whoever is behind it. `onHit` is called for each enemy hurt, once it has been.
   * Returns how many were hit.
   */
  sweepArc(
    u: Unit,
    reach: number,
    arcDegrees: number,
    amount: number,
    ability: string,
    onHit?: (target: Unit) => void,
  ): number {
    const chest = v3(u.pos.x, u.pos.y + u.height * 0.6, u.pos.z);
    const facing = levelDir(u.yaw);
    const halfArc = (arcDegrees * Math.PI) / 360;
    let hits = 0;
    let soaked: Barrier[] | null = null;
    for (const t of this.units) {
      if (!this.canBeHit(t) || t.team === u.team) continue;
      if (this.distanceToUnit(chest, t) > reach) continue;
      const dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z;
      const flat = Math.hypot(dx, dz);
      if (flat > 0.3 && Math.acos(clamp((dx * facing.x + dz * facing.z) / flat, -1, 1)) > halfArc) continue;
      if (!this.canSee(chest, t)) continue;
      const guard = this.barrierBetween(chest, this.center(t), u.team);
      if (guard) {
        if (!soaked?.includes(guard)) {
          (soaked ??= []).push(guard);
          this.damageBarrier(guard, amount, u, ability, this.center(t));
        }
        continue;
      }
      this.damage(t, amount, u, ability, this.center(t));
      onHit?.(t);
      hits++;
    }
    return hits;
  }

  // ------------------------------------------------------------------ health

  /**
   * Hurts a unit. Shields soak damage first. Nothing happens to allies, to the
   * source itself, or to anyone who cannot be hurt right now. Returns the
   * amount taken off, shield included.
   */
  damage(target: Unit, amount: number, source: Unit, ability: string, at: V3): number {
    if (!target.alive || target.removed || target.hp <= 0 || amount <= 0) return 0;
    if (source.team === target.team) return 0;
    if (this.isPhased(target)) return 0;
    if (this.isImmune(target)) {
      this.events.push({ type: 'immune', target: target.id, source: source.id, pos: clone(at), ability });
      return 0;
    }

    const attacker = source.summon ? (this.unit(source.summon.owner) ?? source) : source;

    // Oathstep perfect-counter check (0.22s window on guard/dodge abilities).
    if (!this.inDetonation && target.hero) {
      const win = this.oathstepWindows.get(target.id) ?? null;
      const stepRes = checkOathstep(win, this.tick);
      if (stepRes.triggered && win) {
        this.oathstepWindows.set(target.id, consumeOathstepWindow(win));
        this.oathstepCounterUntil.set(target.id, stepRes.counterUntilTick);
        target.oathstepUntil = 0;
        target.hero.oathstepUntil = 0;
        target.oathstepBuffed = true;
        target.hero.oathstepBuffed = true;
        this.refundHeroCooldowns(target, stepRes.cooldownRefund);
        const stepShield = this.getBoonMods(target.id).shieldOnOathstep;
        if (stepShield > 0) this.addShield(target, stepShield, 3, target, 'oathstep');
        this.events.push({ type: 'oathstep', unit: target.id, ability: win.ability, pos: clone(target.pos) });
      }
    }

    const inWater = this.hazardsEnabled && this.hazards.isInWater(target.pos);
    const stormWaterMult = inWater && primerOfAbility(ability) === 'storm' ? WATER_STORM_DAMAGE_MULT : 1;
    const attackerMods = this.getBoonMods(attacker.id);
    const attackerPower = this.unitCampaignPower.get(attacker.id);
    const targetPower = this.unitCampaignPower.get(target.id);
    const boonDamageMult = this.inDetonation ? 1 : attackerMods.damageMult;

    // Campaign PRD Critical Strike + Sovereign Slayer Execute bonus (<35% target HP).
    let critHit = false;
    let critScale = 1;
    let execScale = 1;
    if (!this.inDetonation && attackerPower) {
      if (attackerPower.critChance > 0) {
        let st = this.prdCritState.get(attacker.id);
        if (!st) {
          st = { attempts: 0 };
          this.prdCritState.set(attacker.id, st);
        }
        const mix = (((this.tick * 1103515245 + attacker.id * 2654435761 + target.id * 40503) >>> 0) % 10000) / 10000;
        if (stepPrdProc(st, attackerPower.critChance, mix)) {
          critHit = true;
          critScale = attackerPower.critMult;
        }
      }
      if (attackerPower.executeBonus > 0 && target.maxHp > 0 && target.hp / target.maxHp <= 0.35) {
        execScale = 1 + attackerPower.executeBonus;
      }
    }
    const armorFactor = targetPower ? Math.max(0.15, 1 - targetPower.damageReduction) : 1;

    let left = Math.round(
      amount *
        boonDamageMult *
        critScale *
        execScale *
        armorFactor *
        stormWaterMult *
        this.duelShare(DUEL_TUNING.damage, ability) *
        this.matchupShare(target, source) *
        this.damageTakenFactor(target),
    );
    if (left <= 0) return 0;

    // Raid Boss / Mob combat proxy forwarding: routes real hero attacks directly into RaidMode.
    if (target.raidProxy && this.raidDamageBridge) {
      const staggerBase = Math.round(left * 0.42 * attackerMods.staggerMult);
      const res = this.raidDamageBridge(target.raidProxy, left, staggerBase, attacker, at, this.inDetonation);
      if (!res.applied) {
        if (res.blocked) this.events.push({ type: 'immune', target: target.id, source: source.id, pos: clone(at), ability });
        return 0;
      }
      const dealt = res.damageDealt + res.shieldDamage;
      target.hp = Math.max(0, target.hp - res.damageDealt);
      target.shield = Math.max(0, target.shield - res.shieldDamage);
      target.lastDamagedTick = this.tick;
      this.breakCover(source);
      this.events.push({
        type: 'damage',
        target: target.id,
        source: source.id,
        amount: dealt,
        absorbed: res.shieldDamage,
        pos: clone(at),
        ability,
        killed: res.killed,
        ...(critHit ? { crit: true } : {}),
        ...(res.weakpoint ? { weakpoint: true } : {}),
      });
      if (attacker.hero) {
        this.oath.recordDamage(attacker.id, dealt);
        const st = this.oath.stateOf(attacker.id);
        attacker.oathMeter = st.meter;
        attacker.oathLit = st.lit;
        attacker.hero.oathMeter = st.meter;
        attacker.hero.oathLit = st.lit;
        if (!this.inDetonation && attacker.alive && attackerMods.lifesteal > 0) {
          const leech = Math.round(dealt * attackerMods.lifesteal);
          if (leech > 0) this.heal(attacker, leech, attacker, 'vowLeech');
        }
      }
      if (source.hero) this.logicFor(source.hero.heroId).onDamageDealt(this, source, dealt, ability, target);
      if (!this.inDetonation && !res.killed && target.alive) {
        const syn = resolveSynergyHit(this.synergy, {
          targetId: target.id,
          targetTeam: target.team,
          sourceId: attacker.id,
          sourceTeam: source.team,
          ability,
          tick: this.tick,
          inWater,
        });
        const currentPrimer = activePrimer(this.synergy, target.id, this.tick);
        target.primer = currentPrimer ? { kind: currentPrimer.kind, source: currentPrimer.source, until: currentPrimer.untilTick } : null;
        if (syn.detonation) this.applyDetonation(syn.detonation, target, attacker, at);
      }
      if (res.killed) {
        target.alive = false;
        target.removed = true;
        this.events.push({ type: 'death', unit: target.id, pos: clone(target.pos), killer: source.id });
      }
      return dealt;
    }
    let absorbed = 0;
    /** Whose shields soaked the hit, and how much each, for the scoreboard. */
    let soaked: { source: number; amount: number }[] | undefined;
    if (target.shields.length > 0) {
      // Siegebreaker bonus damage applies to shield soak without inflating overflow HP damage.
      const shieldMult = this.getItemMods(attacker).shieldDamageMult;
      // Shields are kept in the order they run out, so the oldest is spent first.
      while (left > 0 && target.shields.length > 0) {
        const s = target.shields[0]!;
        const boosted = Math.round(left * shieldMult);
        const take = Math.min(boosted, s.amount);
        s.amount -= take;
        left = Math.max(0, left - Math.ceil(take / shieldMult));
        absorbed += take;
        if (take > 0) {
          soaked ??= [];
          const same = soaked.find((x) => x.source === s.source);
          if (same) same.amount += take;
          else soaked.push({ source: s.source, amount: take });
        }
        if (s.amount <= 0) target.shields.shift();
      }
      this.sumShields(target);
    }
    const lost = Math.min(left, target.hp);
    target.hp -= lost;
    const total = absorbed + lost;
    target.lastDamagedTick = this.tick;
    if (source !== target) this.hurtBy.set(target.id, { by: source.id, tick: this.tick });
    if (target.dummy) target.dummy.lastHurtTick = this.tick;
    this.breakCover(source);
    const killed = target.hp <= 0;
    this.events.push({
      type: 'damage',
      target: target.id,
      source: source.id,
      amount: total,
      absorbed,
      ...(soaked ? { soaked } : {}),
      pos: clone(at),
      ability,
      killed,
    });

    // Authoritative Oath heat for hero combat and shield soak.
    if (attacker.hero && target.hero) {
      this.oath.recordDamage(attacker.id, total);
      const st = this.oath.stateOf(attacker.id);
      attacker.oathMeter = st.meter;
      attacker.oathLit = st.lit;
      attacker.hero.oathMeter = st.meter;
      attacker.hero.oathLit = st.lit;
    }
    if (soaked) {
      for (const s of soaked) {
        const provider = this.unit(s.source);
        if (provider?.hero) this.oath.recordShield(provider.id, s.amount);
      }
    }

    // Boon & Siphon Item Store lifesteal recovery on direct hits.
    const totalLifesteal = attackerMods.lifesteal + this.getItemMods(attacker).lifesteal;
    if (!this.inDetonation && attacker.hero && attacker.alive && totalLifesteal > 0) {
      const leech = Math.round(total * totalLifesteal);
      if (leech > 0) this.heal(attacker, leech, attacker, 'vowLeech');
    }
    if (attacker.hero) attacker.lastCombatTick = this.tick;

    if (source.hero) this.logicFor(source.hero.heroId).onDamageDealt(this, source, total, ability, target);

    // Elemental Primer & Oath Detonation resolution.
    if (!this.inDetonation && !killed && target.alive) {
      const syn = resolveSynergyHit(this.synergy, {
        targetId: target.id,
        targetTeam: target.team,
        sourceId: attacker.id,
        sourceTeam: source.team,
        ability,
        tick: this.tick,
        inWater,
      });
      const currentPrimer = activePrimer(this.synergy, target.id, this.tick);
      target.primer = currentPrimer ? { kind: currentPrimer.kind, source: currentPrimer.source, until: currentPrimer.untilTick } : null;
      if (syn.detonation) {
        this.applyDetonation(syn.detonation, target, attacker, at);
      }
    }

    // The hooks above can land a follow-up blow, so look again before calling it a defeat.
    if ((killed || target.hp <= 0) && target.alive) {
      if (!this.tryPhoenixVow(target, at)) this.defeat(target, source);
    }
    return total;
  }

  private applyDetonation(det: DetonationResult, target: Unit, attacker: Unit, at: V3): void {
    this.inDetonation = true;
    try {
      const spec = det.spec;
      const mods = this.getBoonMods(attacker.id);
      let radius = 0;
      let damage = 0;

      if (spec.kind === 'solarOverload') {
        radius = spec.radius;
        damage = spec.damage;
        const blastCenter = v3(at.x, Math.max(at.y, target.pos.y + target.height * 0.5), at.z);
        this.events.push({ type: 'detonation', kind: det.kind, target: target.id, source: attacker.id, pos: clone(blastCenter), radius, damage });
        this.radialDamage(attacker, blastCenter, spec.radius, () => spec.damage, 'solarOverload', null, (hit) => {
          this.addStagger(hit, Math.round(spec.damage * spec.staggerMult), attacker);
        });
      } else if (spec.kind === 'shatterWard') {
        radius = 2.5;
        let stripLeft = spec.shieldStrip;
        let stripped = 0;
        while (stripLeft > 0 && target.shields.length > 0) {
          const s = target.shields[0]!;
          const take = Math.min(stripLeft, s.amount);
          s.amount -= take;
          stripLeft -= take;
          stripped += take;
          if (s.amount <= 0) target.shields.shift();
        }
        if (stripped > 0) this.sumShields(target);
        damage = stripped;
        this.addEffect(target, 'brittle', attacker, 'shatterWard', spec.brittleDuration, spec.brittleMult);
        this.events.push({ type: 'detonation', kind: det.kind, target: target.id, source: attacker.id, pos: clone(at), radius, damage });
      } else if (spec.kind === 'soulRend') {
        radius = spec.healRadius;
        damage = spec.damage;
        this.events.push({ type: 'detonation', kind: det.kind, target: target.id, source: attacker.id, pos: clone(at), radius, damage });
        this.damage(target, spec.damage, attacker, 'soulRend', at);
        this.refundHeroCooldowns(attacker, spec.cooldownRefund);
        for (const ally of this.units) {
          if (!ally.hero || !ally.alive || ally.removed || ally.team !== attacker.team) continue;
          if (Math.hypot(ally.pos.x - attacker.pos.x, ally.pos.z - attacker.pos.z) <= spec.healRadius) {
            this.heal(ally, spec.healPulse, attacker, 'soulRend');
          }
        }
      } else if (spec.kind === 'cinderBloom') {
        radius = spec.radius;
        damage = spec.dotTotalDamage;
        this.events.push({ type: 'detonation', kind: det.kind, target: target.id, source: attacker.id, pos: clone(at), radius, damage });
        for (const enemy of this.units) {
          if (!enemy.alive || enemy.removed || enemy.team === attacker.team) continue;
          if (this.distanceToUnit(at, enemy) <= spec.radius) {
            this.addEffect(enemy, 'dot', attacker, 'cinderBloom', spec.dotDuration, spec.dotPulseDamage, spec.dotInterval);
          }
        }
      }

      if (mods.detonationRefund > 0) {
        this.refundHeroCooldowns(attacker, mods.detonationRefund);
      }
    } finally {
      this.inDetonation = false;
    }
  }

  /**
   * Heals a unit, up to full health. Healing is weaker on a hero who was hurt
   * a moment ago. Returns the health actually restored.
   */
  heal(target: Unit, amount: number, source: Unit, ability: string): number {
    if (!target.alive || target.removed || amount <= 0) return 0;
    let scaled = amount * this.duelShare(DUEL_TUNING.heal, ability) * this.pairShare(DUEL_TUNING.pairMending, source);
    if (target.hero && this.tick - target.lastDamagedTick < ticks(COMBAT.underFireWindow)) {
      scaled *= COMBAT.underFireHealing;
    }
    const healed = Math.min(Math.round(scaled), target.maxHp - target.hp);
    if (healed <= 0) return 0;
    target.hp += healed;
    if (target.dummy) target.dummy.lastMendTick = this.tick;
    this.events.push({ type: 'heal', target: target.id, source: source.id, amount: healed, ability });
    if (source.hero && target.hero && target !== source) {
      this.oath.recordHeal(source.id, healed);
    }
    if (source.hero) this.logicFor(source.hero.heroId).onHealDone?.(this, source, healed, ability, target);
    return healed;
  }

  /**
   * Gives a unit extra health that soaks damage first and fades after
   * `seconds`. The same ability from the same source replaces its old shield
   * rather than stacking.
   */
  addShield(target: Unit, given: number, seconds: number, source: Unit, ability: string): void {
    const amount = given * this.duelShare(DUEL_TUNING.shield, ability) * this.pairShare(DUEL_TUNING.pairMending, source);
    if (!target.alive || target.removed || amount <= 0) return;
    const old = target.shields.findIndex((s) => s.ability === ability && s.source === source.id);
    if (old >= 0) target.shields.splice(old, 1);
    target.shields.push({ ability, source: source.id, amount: Math.round(amount), until: this.tick + ticks(seconds) });
    target.shields.sort((a, b) => a.until - b.until);
    this.sumShields(target);
    if (target.dummy) target.dummy.lastMendTick = this.tick;
    this.events.push({
      type: 'shield',
      target: target.id,
      source: source.id,
      amount: Math.round(amount),
      duration: seconds,
      ability,
    });
  }

  removeShield(target: Unit, ability: string): void {
    const before = target.shields.length;
    for (let i = target.shields.length - 1; i >= 0; i--) {
      if (target.shields[i]!.ability === ability) target.shields.splice(i, 1);
    }
    if (target.shields.length !== before) this.sumShields(target);
  }

  private sumShields(u: Unit): void {
    let total = 0;
    for (const s of u.shields) total += s.amount;
    u.shield = total;
  }

  private defeat(target: Unit, killer: Unit | null): void {
    target.alive = false;
    target.hp = 0;
    target.frozenUntil = 0;
    target.stunnedUntil = 0;
    target.knockUntil = 0;
    target.effects.length = 0;
    target.shields.length = 0;
    target.shield = 0;
    target.primer = null;
    this.synergy.primers.delete(target.id);
    this.events.push({ type: 'death', unit: target.id, pos: clone(target.pos), killer: killer ? killer.id : null });
    if (target.hero) {
      const killerHero = killer?.summon ? this.unit(killer.summon.owner) : killer?.hero ? killer : undefined;
      const bounty = this.oath.recordFall(target.id, killerHero && killerHero !== target ? killerHero.id : null);
      if (bounty && killerHero?.hero) {
        this.addUlt(killerHero, bounty.ultCharge);
        this.events.push({ type: 'oathBounty', killer: bounty.killerId, victim: bounty.victimId, ultBonus: bounty.ultCharge });
      }
      if (killerHero?.hero && killerHero !== target && killerHero.team !== target.team) {
        this.oath.recordDefeat(killerHero.id);
        const killHeal = this.getItemMods(killerHero).killHeal;
        if (killHeal > 0 && killerHero.alive) this.heal(killerHero, killHeal, killerHero, 'vanguardSurge');
      }
      const st = this.oath.stateOf(target.id);
      target.oathMeter = st.meter;
      target.oathLit = st.lit;
      target.hero.oathMeter = st.meter;
      target.hero.oathLit = st.lit;

      // The felling blow throws the body back from whoever dealt it, on top of the speed it had.
      const dx = target.pos.x - (killer?.pos.x ?? target.pos.x), dz = target.pos.z - (killer?.pos.z ?? target.pos.z);
      const flat = Math.hypot(dx, dz);
      if (killer && killer !== target && flat > 0.05) {
        target.vel.x += (dx / flat) * FALLEN.push;
        target.vel.z += (dz / flat) * FALLEN.push;
      }
      const logic = this.logicFor(target.hero.heroId);
      logic.onInterrupt?.(this, target);
      target.hero.dash = null;
      target.hero.climb = null;
      target.hero.airLock = false;
      logic.onDeath?.(this, target);
      target.respawnTick = this.tick + ticks(MATCH.respawnTime);
    } else if (target.dummy) {
      target.respawnTick = this.tick + ticks(DUMMY.respawnTime);
    } else if (target.summon) {
      this.removeSummon(target, 'defeated');
    }
    if (killer?.hero && killer !== target) this.logicFor(killer.hero.heroId).onKill?.(this, killer, target);
  }

  // ----------------------------------------------------------------- effects

  /**
   * Puts an effect on a unit for `seconds`. Applying the same effect again (same
   * kind, ability and source) refreshes it rather than stacking. For effects
   * over time, `interval` is the seconds between pulses.
   */
  addEffect(
    target: Unit,
    kind: EffectKind,
    source: Unit,
    ability: string,
    seconds: number,
    value = 0,
    interval = 0,
  ): boolean {
    if (!target.alive || target.removed) return false;
    if (HARMFUL.has(kind) && source.team !== target.team && this.shrugsOff(target)) return false;
    // A duel can make a form's lasting effect stronger or weaker (DUEL_TUNING.effect).
    if (this.options.duel) [seconds, value] = duelEffect(kind, seconds, value, duelShare(DUEL_TUNING.effect, ability));
    if (kind === 'slow' && source.team !== target.team) {
      if (this.isSteady(target)) return false;
      seconds *= this.getItemMods(target).ccDurationMult;
    }
    const until = this.tick + ticks(seconds);
    const existing = target.effects.find((e) => e.kind === kind && e.ability === ability && e.source === source.id);
    if (existing) {
      const lapsed = existing.until <= this.tick;
      existing.until = Math.max(existing.until, until);
      existing.value = value;
      if (lapsed && existing.interval > 0) existing.nextPulse = this.tick + existing.interval;
      return true;
    }
    const every = interval > 0 ? Math.max(1, ticks(interval)) : 0;
    target.effects.push({ kind, ability, source: source.id, until, value, interval: every, nextPulse: this.tick + every });
    this.events.push({ type: 'effect', unit: target.id, kind, ability, source: source.id, duration: seconds });
    return true;
  }

  /** Ends the kind of hiding that lasts only until its wearer hurts someone. */
  private breakCover(u: Unit): void {
    for (let i = u.effects.length - 1; i >= 0; i--) {
      const e = u.effects[i]!;
      if (e.kind !== 'stealth' || e.value !== 1) continue;
      u.effects.splice(i, 1);
      this.events.push({ type: 'effectEnd', unit: u.id, kind: e.kind, ability: e.ability });
    }
  }

  /** Ends every effect on a unit that came from one ability. */
  removeEffects(target: Unit, ability: string, kind?: EffectKind): void {
    for (let i = target.effects.length - 1; i >= 0; i--) {
      const e = target.effects[i]!;
      if (e.ability !== ability || (kind !== undefined && e.kind !== kind)) continue;
      target.effects.splice(i, 1);
      this.events.push({ type: 'effectEnd', unit: target.id, kind: e.kind, ability: e.ability });
    }
  }

  /** Frees a unit from slows, poison, marks, roots and stuns. */
  cleanse(target: Unit): void {
    for (let i = target.effects.length - 1; i >= 0; i--) {
      const e = target.effects[i]!;
      if (!HARMFUL.has(e.kind)) continue;
      target.effects.splice(i, 1);
      this.events.push({ type: 'effectEnd', unit: target.id, kind: e.kind, ability: e.ability });
    }
    target.frozenUntil = 0;
    target.stunnedUntil = 0;
    this.events.push({ type: 'cleanse', unit: target.id });
  }

  /** Frees a unit from slows and roots, and from nothing else. */
  freeFeet(target: Unit): void {
    for (let i = target.effects.length - 1; i >= 0; i--) {
      const e = target.effects[i]!;
      if (e.kind !== 'slow') continue;
      target.effects.splice(i, 1);
      this.events.push({ type: 'effectEnd', unit: target.id, kind: e.kind, ability: e.ability });
    }
    target.frozenUntil = 0;
  }

  /** Roots and stuns that follow each other closely get shorter. Returns the shortened length. */
  private diminish(target: Unit, seconds: number): number {
    const window = ticks(CONTROL.diminishWindow);
    target.controlChain = this.tick - target.lastControlTick < window ? target.controlChain + 1 : 0;
    target.lastControlTick = this.tick;
    return seconds * Math.pow(CONTROL.diminishFactor, target.controlChain);
  }

  /** Roots a unit in place: it can still look, shoot and cast. */
  applyRoot(target: Unit, seconds: number, ability = ''): void {
    if (!target.alive || target.removed || this.holdsFirm(target)) return;
    const ccMult = this.getItemMods(target).ccDurationMult;
    const duration = this.diminish(target, seconds * ccMult * this.duelShare(DUEL_TUNING.effect, ability));
    target.frozenUntil = Math.max(target.frozenUntil, this.tick + ticks(duration));
    target.rootAbility = ability;
    target.vel = v3();
    if (target.hero?.dash) this.endDash(target, 'blocked');
    this.events.push({ type: 'frozen', unit: target.id, duration, ability });
  }

  /** Stuns a unit: it cannot move or act, and whatever it was doing is cut short. */
  applyStun(target: Unit, seconds: number): void {
    if (!target.alive || target.removed || this.holdsFirm(target)) return;
    const ccMult = this.getItemMods(target).ccDurationMult;
    const duration = this.diminish(target, seconds * ccMult);
    target.stunnedUntil = Math.max(target.stunnedUntil, this.tick + ticks(duration));
    target.vel = v3();
    if (target.hero) {
      if (target.hero.dash) this.endDash(target, 'blocked');
      this.logicFor(target.hero.heroId).onInterrupt?.(this, target);
    }
    this.events.push({ type: 'stun', unit: target.id, duration });
  }

  /** Throws a hero with the given velocity. Only heroes can be thrown. */
  knock(target: Unit, vel: V3): void {
    if (!target.hero || target.removed) return;
    if (!target.alive) {
      // A blow that fells a hero throws the body.
      target.vel = clone(vel);
      if (vel.y > 0) target.grounded = false;
      return;
    }
    if (this.holdsFirm(target)) return;
    if (target.hero.dash) this.endDash(target, 'blocked');
    target.hero.climb = null;
    target.vel = clone(vel);
    if (vel.y > 0) target.grounded = false;
    target.knockUntil = this.tick + ticks(COMBAT.knockControlLoss);
    this.events.push({ type: 'knock', unit: target.id });
  }

  // ---------------------------------------------------------------- barriers

  /** Stands up a barrier. A `duration` of 0 keeps it until it is removed or broken. */
  addBarrier(
    owner: Unit,
    kind: BarrierKind,
    pos: V3,
    yaw: number,
    halfWidth: number,
    halfHeight: number,
    hp: number,
    duration: number,
  ): Barrier {
    const b: Barrier = {
      id: this.nextId++,
      kind,
      owner: owner.id,
      team: owner.team,
      pos: clone(pos),
      yaw,
      halfWidth,
      halfHeight,
      hp,
      maxHp: hp,
      endTick: duration > 0 ? this.tick + ticks(duration) : -1,
    };
    this.barriers.push(b);
    this.events.push({
      type: 'barrier',
      barrier: b.id,
      kind,
      owner: owner.id,
      team: owner.team,
      pos: clone(pos),
      yaw,
      halfWidth,
      halfHeight,
      duration,
    });
    return b;
  }

  barrier(id: number): Barrier | undefined {
    return this.barriers.find((b) => b.id === id);
  }

  removeBarrier(b: Barrier, reason: 'expired' | 'broken' | 'dropped'): void {
    const i = this.barriers.indexOf(b);
    if (i < 0) return;
    this.barriers.splice(i, 1);
    this.events.push({ type: 'barrierEnd', barrier: b.id, kind: b.kind, reason });
    this.logicForUnit(b.owner)?.onBarrierEnd?.(this, b, reason);
  }

  /** The first barrier that stops a shot by `team` along a ray, or null. */
  barrierOnRay(origin: V3, dir: V3, maxDistance: number, team: number): { barrier: Barrier; distance: number } | null {
    let best: Barrier | null = null;
    let bestT = maxDistance;
    for (const b of this.barriers) {
      if (b.team === team) continue;
      const t = rayUprightRect(origin, dir, b.pos, b.yaw, b.halfWidth, b.halfHeight);
      if (t >= 0 && t <= bestT) {
        best = b;
        bestT = t;
      }
    }
    return best ? { barrier: best, distance: bestT } : null;
  }

  /** The first barrier between two points that stops a shot by `team`, or null. */
  barrierBetween(from: V3, to: V3, team: number): Barrier | null {
    if (this.barriers.length === 0) return null;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-4) return null;
    return this.barrierOnRay(from, v3(dx / d, dy / d, dz / d), d, team)?.barrier ?? null;
  }

  damageBarrier(b: Barrier, amount: number, source: Unit, ability: string, at: V3): void {
    if (amount <= 0 || !this.barriers.includes(b)) return;
    // In a duel a barrier's share of its health is had by its taking blows as much harder: the warrior's shield is
    // put up again and again from what is left of it, so its health is never scaled itself.
    const attacker = source.summon ? (this.unit(source.summon.owner) ?? source) : source;
    const shieldMult = this.getItemMods(attacker).shieldDamageMult;
    const hit = (amount * shieldMult * this.duelShare(DUEL_TUNING.damage, ability)) / this.duelShare(DUEL_TUNING.standing, b.kind);
    const dealt = Math.min(Math.round(hit), Math.ceil(b.hp));
    b.hp -= dealt;
    const broken = b.hp <= 0;
    this.events.push({ type: 'barrierHit', barrier: b.id, source: source.id, amount: dealt, pos: clone(at), ability, broken });
    if (broken) this.removeBarrier(b, 'broken');
  }

  // ----------------------------------------------------------------- summons

  /** Calls up a unit that belongs to `owner` and fights for their team. */
  addSummon(owner: Unit, kind: SummonKind, pos: V3, yaw: number, spec: SummonSpec): Unit {
    const unit = this.addUnit(
      this.newUnit({
        kind: 'summon',
        team: owner.team,
        pos: clone(pos),
        yaw,
        radius: spec.radius,
        height: spec.height,
        maxHp: Math.round(spec.hp * this.duelShare(DUEL_TUNING.standing, kind)),
        summon: {
          kind,
          owner: owner.id,
          endTick: this.tick + ticks(spec.duration),
          mover: spec.walk ? this.collision.createMover(spec.walk.radius, spec.walk.height) : null,
          walks: !!spec.walk,
          target: 0,
          nextActTick: this.tick,
        },
      }),
    );
    this.events.push({
      type: 'summon',
      unit: unit.id,
      kind,
      owner: owner.id,
      team: owner.team,
      pos: clone(pos),
      duration: spec.duration,
    });
    return unit;
  }

  removeSummon(u: Unit, reason: 'expired' | 'defeated'): void {
    const s = u.summon;
    if (!s || u.removed) return;
    u.alive = false;
    u.removed = true;
    this.anyRemoved = true;
    this.unitsById.delete(u.id);
    if (s.mover) {
      this.collision.removeMover(s.mover);
      s.mover = null;
    }
    this.events.push({ type: 'summonEnd', unit: u.id, kind: s.kind, reason });
  }

  /** Walks a summon at the given level velocity for one tick, with gravity and map collision. */
  moveSummon(u: Unit, vx: number, vz: number): void {
    const mover = u.summon?.mover;
    if (!mover) return;
    const pinned = this.isFrozen(u) || this.isStunned(u);
    const factor = pinned ? 0 : this.speedFactor(u);
    u.vel.x = vx * factor;
    u.vel.z = vz * factor;
    u.vel.y = Math.max(u.vel.y - MOVE.gravity * DT, -MOVE.terminalFallSpeed);
    const delta = v3(u.vel.x * DT, u.vel.y * DT, u.vel.z * DT);
    const result = this.collision.move(mover, u.pos, delta, u.grounded);
    u.pos = result.pos;
    u.grounded = result.grounded;
    this.rides(u, result.platform);
    if (u.grounded) u.vel.y = 0;
    if (u.pos.y < this.map.killY) this.removeSummon(u, 'expired');
  }

  // ---------------------------------------------------------------- ultimate

  addUlt(u: Unit, percent: number): void {
    const h = u.hero;
    if (!h || h.ult >= 100 || h.ultLocked) return;
    // A duel can make an ultimate fill slower or faster by its form, as it does a button's wait.
    const wait = this.duelShare(DUEL_TUNING.cooldown, formOf(h.heroId, 'ult', h.build));
    const ultBoost = (this.unitCampaignPower.get(u.id)?.ultChargeRate ?? 1) * this.getItemMods(u).ultChargeMult;
    h.ult = Math.min(100, h.ult + (percent / wait) * ultBoost * (this.options.practice ? PRACTICE_ULT_MULTIPLIER : 1));
    if (h.ult >= 100) this.events.push({ type: 'ultReady', unit: u.id });
  }

  private gainUltPassive(u: Unit, logic: HeroLogic): void {
    this.addUlt(u, 100 / (logic.numbers.ultPassiveFillTime * TICK_RATE));
  }

  // ---------------------------------------------------------------- movement

  /**
   * Where `other` stands as far as `mover` can bump into it. Here, where it stands. The match server
   * answers with where the mover's player saw it, so that a player is stopped by the body on their screen
   * and their own game, which only knows that picture, agrees. False if there is nothing there to meet.
   */
  protected bodyAt(_mover: Unit, other: Unit, out: V3): boolean {
    out.x = other.pos.x;
    out.y = other.pos.y;
    out.z = other.pos.z;
    return true;
  }

  /**
   * Where `other` stands as `viewer`'s player sees it, put in `out`: the same picture `viewer` bumps into, so
   * where it stands here, and on the match server where that player's screen showed it. False if it is not there.
   */
  seenBy(viewer: Unit, other: Unit, out: V3): boolean {
    return this.bodyAt(viewer, other, out);
  }

  /**
   * True when hero `u` can meet `o`'s body at all: anyone standing and not phased, but nothing summoned except an
   * enemy's totem, which stands in the way like a post. Skeletons, and a team mate's totems, are walked through.
   */
  private meets(u: Unit, o: Unit): boolean {
    if (o === u || !o.alive || o.removed) return false;
    if (o.summon) return BODIES.enemyTotems && !o.summon.walks && o.team !== u.team;
    return !(o.hero && this.isPhased(o));
  }

  /** True when the body of someone who blocks this hero stands where they would stand at `feet`. */
  private bodyIn(u: Unit, feet: V3): boolean {
    if (this.isPhased(u)) return false;
    for (const o of this.units) {
      if (!this.meets(u, o)) continue;
      if (o.team === u.team && o.kind === 'hero' && !BODIES.friendsBlock) continue;
      const at = this.bodyProbe;
      if (!this.bodyAt(u, o, at)) continue;
      const shared = Math.min(feet.y + u.height, at.y + o.height) - Math.max(feet.y, at.y);
      if (shared >= BODIES.minShared && Math.hypot(feet.x - at.x, feet.z - at.z) < u.radius + o.radius) return true;
    }
    return false;
  }

  /**
   * Keeps a hero's move for this tick out of other bodies: `delta` is changed in place. An enemy (or an
   * enemy's totem, or a practice dummy) stops the hero at its edge, so a hero who walks into one slides
   * round it rather than through it; one found already inside is eased out a little each tick. Team mates
   * only drift apart. The velocity that pushed into a body is taken away, the way a wall takes it.
   */
  private keepClear(u: Unit, delta: V3): void {
    if (this.isPhased(u)) return;
    const footY = u.pos.y + delta.y;
    // The hero's own move, as it was before any body put it out. A drift away from one team mate changes `delta`,
    // so the next one's must be measured against this, not against `delta` as it then is.
    const moveX = delta.x, moveZ = delta.z;
    const step = flatLen(moveX, moveZ);
    const near = this.near;
    let count = 0;
    for (const o of this.units) {
      if (!this.meets(u, o)) continue;
      const at = this.bodyProbe;
      if (!this.bodyAt(u, o, at)) continue;
      const shared = Math.min(footY + u.height, at.y + o.height) - Math.max(footY, at.y);
      if (shared < BODIES.minShared) continue;
      const reach = u.radius + o.radius;
      const d0 = flatLen(u.pos.x - at.x, u.pos.z - at.z);
      if (d0 >= reach + step) continue; // Out of reach of this move.
      const b = near[count] ?? (near[count] = { x: 0, z: 0, reach: 0, d0: 0, friend: false });
      count++;
      b.x = at.x;
      b.z = at.z;
      b.reach = reach;
      b.d0 = d0;
      b.friend = o.team === u.team && o.kind === 'hero' && !BODIES.friendsBlock;
    }
    if (count === 0) return;

    // Team mates first: no obstacle, only a drift apart. Only its sideways part is felt by one walking
    // through, so that they are neither held back on the way in nor hurried on the way out.
    for (let i = 0; i < count; i++) {
      const b = near[i]!;
      if (!b.friend) continue;
      const out = this.awayFrom(u, delta, b);
      if (!out) continue;
      const amount = Math.min(b.reach - out.d, BODIES.friendDrift * DT);
      let px = out.nx * amount, pz = out.nz * amount;
      if (step > 1e-6) {
        // Measured against `delta` as the drifts before this one left it, a hero almost at a stop among two team
        // mates was thrown metres in one tick: the second drift was taken off a way many times longer than `step`.
        const along = (px * moveX + pz * moveZ) / step;
        px -= (moveX / step) * along;
        pz -= (moveZ / step) * along;
      }
      delta.x += px;
      delta.z += pz;
    }

    // Then enemies: the end of the move is put out of each in turn, a few times over so that one put out
    // of one is not left inside another.
    for (let pass = 0; pass < 3; pass++) {
      let pushed = false;
      for (let i = 0; i < count; i++) {
        const b = near[i]!;
        if (b.friend) continue;
        const out = this.awayFrom(u, delta, b);
        if (!out) continue;
        const want = b.d0 >= b.reach ? b.reach : Math.min(b.reach, Math.max(out.d, b.d0 + BODIES.easeOut * DT));
        if (out.d >= want - 1e-6) continue;
        delta.x += out.nx * (want - out.d);
        delta.z += out.nz * (want - out.d);
        const into = u.vel.x * out.nx + u.vel.z * out.nz;
        if (into < 0) {
          u.vel.x -= out.nx * into;
          u.vel.z -= out.nz * into;
        }
        pushed = true;
      }
      if (!pushed) return;
    }
    // Wedged between bodies with no way through: stay where they are.
    for (let i = 0; i < count; i++) {
      const b = near[i]!;
      if (b.friend) continue;
      const d = Math.hypot(u.pos.x + delta.x - b.x, u.pos.z + delta.z - b.z);
      if (d < Math.min(b.d0, b.reach) - 1e-3) {
        delta.x = delta.z = 0;
        u.vel.x = u.vel.z = 0;
        return;
      }
    }
  }

  /**
   * How far the end of a move is from a body's middle, and the way out of it: away from the middle. Null
   * when it is clear of the body. Standing right on the middle, a way picked from the unit's id, the same
   * in every copy of the game.
   */
  private awayFrom(u: Unit, delta: V3, b: { x: number; z: number; reach: number }): { d: number; nx: number; nz: number } | null {
    const toX = u.pos.x + delta.x - b.x, toZ = u.pos.z + delta.z - b.z;
    const d = Math.hypot(toX, toZ);
    if (d >= b.reach) return null;
    const out = this.way;
    if (d > 1e-4) {
      out.nx = toX / d;
      out.nz = toZ / d;
      out.d = d;
      return out;
    }
    const fromX = u.pos.x - b.x, fromZ = u.pos.z - b.z;
    const d0 = Math.hypot(fromX, fromZ);
    if (d0 > 1e-4) {
      out.nx = fromX / d0;
      out.nz = fromZ / d0;
    } else {
      const angle = u.id * 2.399963;
      out.nx = Math.cos(angle);
      out.nz = Math.sin(angle);
    }
    out.d = 0;
    return out;
  }
  private readonly bodyProbe = v3();
  private readonly near: { x: number; z: number; reach: number; d0: number; friend: boolean }[] = [];
  private readonly way = { d: 0, nx: 0, nz: 0 };

  private rides(u: Unit, platform: Platform | undefined): void {
    if (platform) this.riders.set(u.id, platform);
    else this.riders.delete(u.id);
  }

  /** Makes something solid that moves about the map, out of its parts: the fire cart. It is put away until it is placed. */
  addPlatform(parts: readonly SolidPart[]): Platform {
    const platform = this.collision.addPlatform(parts);
    this.platforms.push(platform);
    return platform;
  }

  /**
   * Stands a platform somewhere, or puts it away with null. Whoever stands on it goes with it. Whoever is in
   * its way is pushed along by it, or aside where there is no room ahead, so that nobody is ever left inside it.
   */
  placePlatform(platform: Platform, pose: Pose | null): void {
    const from = platform.pose;
    this.collision.placePlatform(platform, pose);
    if (!pose) return;
    for (const u of this.units) {
      const mover = u.hero?.mover ?? u.summon?.mover;
      // A fallen hero's body is carried and pushed aside too, so that it is never left inside the cart.
      if (!mover || (!u.alive && !u.hero) || u.removed) continue;
      if (from && this.riders.get(u.id) === platform) {
        // Carried: the feet keep their place on it, wherever it has gone and however it has turned.
        u.pos = this.collision.shift(mover, u.pos, sub(outOf(pose, into(from, u.pos)), u.pos));
        continue;
      }
      if (this.collision.touches(mover, u.pos, platform)) this.putOut(u, mover, platform, pose, from ? sub(pose.pos, from.pos) : null);
    }
  }

  /**
   * Nobody is left inside something that moves, whatever put them there: a thrall raised where the cart
   * stands, or a hero who teleports back to a spot it has since rolled onto. Those who ride it are let be.
   */
  private clearPlatforms(): void {
    for (const platform of this.platforms) {
      const pose = platform.pose;
      if (!pose) continue;
      for (const u of this.units) {
        const mover = u.hero?.mover ?? u.summon?.mover;
        if (!mover || (!u.alive && !u.hero) || u.removed || this.riders.get(u.id) === platform) continue;
        if (this.collision.touches(mover, u.pos, platform, true)) this.putOut(u, mover, platform, pose, null);
      }
    }
  }

  /**
   * Puts someone out of a platform they are in among: pushed along by `push`, the way it rolled, and if that
   * does not free them, out by as little as frees them, off its side, its end or a corner, whichever is nearest;
   * else, walled in all round, up to come down on top of it. As little as frees them: one brushed by the cart's
   * end as it turns is moved a few centimetres, not jolted a whole step aside.
   */
  private putOut(u: Unit, mover: Mover, platform: Platform, pose: Pose, push: V3 | null): void {
    const from = push ? this.collision.shift(mover, u.pos, push) : u.pos;
    if (push && !this.collision.touches(mover, from, platform)) {
      u.pos = from;
      return;
    }
    const sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw);
    // Where they are in the platform's own space: the ways that lead away from its middle are tried first.
    const ox = (from.x - pose.pos.x) * cy - (from.z - pose.pos.z) * sy;
    const oz = (from.x - pose.pos.x) * sy + (from.z - pose.pos.z) * cy;
    const ways = [...PUT_OUT_WAYS].sort((a, b) => b.x * ox + b.z * oz - (a.x * ox + a.z * oz));
    for (const step of PUT_OUT_STEPS) {
      for (const way of ways) {
        const dx = (way.x * cy + way.z * sy) * step, dz = (-way.x * sy + way.z * cy) * step;
        const to = this.collision.shift(mover, from, v3(dx, 0, dz));
        if (!this.collision.touches(mover, to, platform)) {
          u.pos = to;
          return;
        }
      }
    }
    u.pos = v3(u.pos.x, pose.pos.y + platform.height + 0.05, u.pos.z);
    u.grounded = false;
    u.vel.y = 0;
  }

  /**
   * Throws a hero into the air with the given velocity: a leap or a pounce.
   * With `locked`, there is no steering until they land.
   */
  launch(u: Unit, vel: V3, locked: boolean): void {
    const h = u.hero!;
    if (h.dash) this.endDash(u, 'done');
    h.climb = null;
    u.vel = clone(vel);
    u.grounded = false;
    h.airLock = locked;
    // The leap replaces a jump, so a jump pressed at the same moment must not add to it.
    h.coyote = 0;
    h.jumpBuffer = 0;
  }

  /**
   * The launch for an aimed leap (Avalanche, Bounding Cat) from where `u` stands to `target`, on the arc that
   * lands there as the rules step it. Its time in the air grows with the distance, from `leapTimeMin` to
   * `leapTimeMax`, and is longer onto something higher, to clear the edge. That arc is low, and where it would
   * clip a parapet, a low wall, a prop or an arch on the way, the leap came down short of where it was aimed,
   * sometimes metres short. Then it is raised, higher and longer, until the body clears everything on the way,
   * or flattened under an arch. If none clears (the hero stands against a wall, or saw the spot through a
   * window), the arc that comes down nearest to it is used.
   */
  leapLaunch(u: Unit, target: V3, spec: LeapSpec): V3 {
    const flat = Math.hypot(target.x - u.pos.x, target.z - u.pos.z);
    return this.arcLaunch(u, target, spec.leapTimeMin + (spec.leapTimeMax - spec.leapTimeMin) * clamp(flat / spec.range, 0, 1), spec);
  }

  /**
   * As `leapLaunch`, for a hero thrown onto `target` in about `time` seconds (Reeling Vine hauling an enemy in):
   * the arc that lands there clear of what is in the way. With `liftOff`, the arc first rises, so that a hero
   * thrown from a rooftop to the ground below is lifted off it rather than run off its edge.
   */
  arcLaunch(u: Unit, target: V3, time: number, spec: ArcSpec, liftOff = false): V3 {
    const dx = target.x - u.pos.x, dy = target.y - u.pos.y, dz = target.z - u.pos.z;
    const flat = Math.hypot(dx, dz);
    if (dy > spec.climbFrom) {
      // Landing on something higher: stay in the air long enough to clear its edge.
      const s = clamp(1 - spec.edgeRoom / Math.max(flat, 0.01), 0.25, 0.9);
      time = Math.max(time, Math.sqrt((2 * (dy * (1 - s) + spec.edgeClearance)) / (MOVE.gravity * s * (1 - s))));
    }
    const arc = (t: number): V3 => v3(dx / t, (dy + 0.5 * MOVE.gravity * t * (t + DT)) / t, dz / t);
    if (liftOff && arc(time).y < ARC_LIFT_OFF) {
      // The longer time at which the arc below sets out rising at ARC_LIFT_OFF: g/2 t^2 + (g DT/2 - lift) t + dy = 0.
      const b = 0.5 * MOVE.gravity * DT - ARC_LIFT_OFF;
      const room = b * b - 2 * MOVE.gravity * dy;
      if (room > 0) time = (-b + Math.sqrt(room)) / MOVE.gravity;
    }
    const arcs = LEAP_RAISES.map((raise) => arc(time * raise));
    // In a player's own game everyone else is a stand-in with no body of its own to try the way with, and only
    // the server throws them: the plain arc does until its word comes. (Trying an arc for one broke the game of
    // a druid whose Reeling Vine caught someone online.)
    if (!(u.hero as { mover?: Mover } | undefined)?.mover) return arcs[0]!;
    let best = arcs[0]!;
    let nearest = Infinity;
    for (const vel of arcs) {
      const miss = this.leapMiss(u, vel, target, LEAP_MARGIN);
      if (miss < LEAP_LANDING) return vel;
      // Short of clearing, a higher or flatter arc only if it comes down nearer: snagged on a post at the start,
      // every arc meets it alike, and the low one is kept.
      if (miss < nearest - 0.01) {
        nearest = miss;
        best = vel;
      }
    }
    // None clears with room to spare: one that clears at all is still better than one that surely meets a wall.
    for (const vel of arcs) if (this.leapMiss(u, vel, target, 0) < LEAP_LANDING) return vel;
    return best;
  }

  /**
   * How far across the ground from `target` hero `u`, launched at `vel`, first meets the map: about nothing if it
   * flies clear and comes down there. Infinite if it meets nothing, or meets the map well below the spot. After
   * the first ticks, the path is checked `margin` metres below where the feet pass.
   */
  private leapMiss(u: Unit, vel: V3, target: V3, margin: number): number {
    const mover = u.hero!.mover;
    const feet = clone(u.pos);
    const from = v3();
    const step = clone(vel);
    const dir = v3();
    for (let i = 0; i < LEAP_MAX_TICKS; i++) {
      step.y = Math.max(step.y - MOVE.gravity * DT, -MOVE.terminalFallSpeed);
      const length = len(step) * DT;
      if (length < 1e-6) continue;
      dir.x = (step.x * DT) / length;
      dir.y = (step.y * DT) / length;
      dir.z = (step.z * DT) / length;
      from.x = feet.x;
      from.y = feet.y + (i < LEAP_LIFTED_TICKS ? LEAP_LIFT : -margin);
      from.z = feet.z;
      const free = this.collision.sweep(mover, from, dir, length);
      if (free < length - 1e-4) {
        // Met something: the ground it was meant to come down on, or something in the way.
        const hit = addScaled(from, dir, free);
        return hit.y > target.y - 0.5 - margin ? Math.hypot(hit.x - target.x, hit.z - target.z) : Infinity;
      }
      feet.x += step.x * DT;
      feet.y += step.y * DT;
      feet.z += step.z * DT;
      // Fallen past the spot without meeting it.
      if (step.y < 0 && feet.y < target.y - 1) return Infinity;
    }
    return Infinity;
  }

  /** Starts a dash: for `seconds`, the hero moves at `vel` whatever the keys say. */
  startDash(u: Unit, ability: string, vel: V3, seconds: number, gravity = true, stopsAtWalls = true): void {
    const h = u.hero!;
    if (h.dash) this.endDash(u, 'done');
    h.climb = null;
    h.dash = { ability, vel: clone(vel), ticks: Math.max(1, ticks(seconds)), gravity, stopsAtWalls };
    if (!gravity || vel.y > 0) u.grounded = false;
  }

  /** Ends a dash now. The hero keeps no more than walking speed. */
  endDash(u: Unit, reason: 'done' | 'blocked'): void {
    const h = u.hero!;
    const dash = h.dash;
    if (!dash) return;
    h.dash = null;
    const logic = this.logicFor(h.heroId);
    const keep = logic.numbers.moveSpeed;
    const flat = Math.hypot(u.vel.x, u.vel.z);
    if (flat > keep) {
      u.vel.x *= keep / flat;
      u.vel.z *= keep / flat;
    }
    if (!dash.gravity) u.vel.y = 0;
    logic.onDashEnd?.(this, u, dash, reason);
  }

  /**
   * Moves a hero up to `distance` along `dir` in one instant, stopping short of
   * anything solid. Returns where they ended up.
   */
  /**
   * Moves a hero up to `distance` along `dir` in an instant, short of whatever is in the way. Stopped by a stair,
   * a kerb or a slope that could be walked up, the rest of the way is taken over the ground, up it and on, as far
   * across the map as the straight line would have gone; a wall met at a slant is slid along. `path`, if given, is
   * filled with the spots the hero passed through, from where they set out to where they ended.
   */
  blink(u: Unit, dir: V3, distance: number, path?: V3[]): V3 {
    const h = u.hero!;
    const from = clone(u.pos);
    // Lift a touch so the sweep does not start in contact with the floor.
    const start = v3(u.pos.x, u.pos.y + BLINK_LIFT, u.pos.z);
    const free = this.collision.sweep(h.mover, start, dir, distance);
    const travel = Math.max(0, free - BLINK_GAP);
    const way = [from, addScaled(start, dir, travel)];
    let end: { pos: V3; grounded: boolean; platform?: Platform } = { pos: way[1]!, grounded: false };
    const level = Math.hypot(dir.x, dir.z);
    if (free < distance && level > 0.3) {
      const heading = v3(dir.x / level, 0, dir.z / level);
      const over: V3[] = [];
      const on = this.blinkOver(h.mover, way[1]!, heading, (distance - travel) * level, over);
      // Taken only where it gets on a good step further the way the hero was going than the straight line did.
      if (on && (on.pos.x - way[1]!.x) * heading.x + (on.pos.z - way[1]!.z) * heading.z > BLINK_STRIDE) {
        end = on;
        way.push(...over);
      }
    }
    u.pos = clone(end.pos);
    u.prevPos = clone(u.pos); // No smearing across the gap when drawn.
    u.vel.y = 0;
    u.grounded = end.grounded;
    this.rides(u, end.grounded ? end.platform : undefined);
    if (path) path.push(...way.map(clone));
    this.events.push({ type: 'teleport', unit: u.id, from, to: clone(u.pos) });
    return u.pos;
  }

  /**
   * The rest of a blink that something stopped at `at`, taken over the ground for `level` metres across the map
   * along `heading`: up stairs, kerbs and slopes as a step goes, along a wall met at a slant, and off an edge
   * straight on through the air. Null when there is no ground close under `at` to take it over. The spots passed
   * through go into `way`.
   */
  private blinkOver(mover: Mover, at: V3, heading: V3, level: number, way: V3[]): { pos: V3; grounded: boolean; platform?: Platform } | null {
    const reach = MOVE.stepHeight + BLINK_LIFT;
    const drop = this.collision.sweep(mover, at, DOWN, reach);
    if (drop >= reach) return null;
    let pos = v3(at.x, at.y - drop, at.z);
    let platform: Platform | undefined;
    let left = level;
    for (let i = 0, most = 4 * Math.ceil(level / BLINK_STRIDE) + 4; left > 0.01 && i < most; i++) {
      const stride = Math.min(BLINK_STRIDE, left);
      const r = this.collision.move(mover, pos, v3(heading.x * stride, 0, heading.z * stride), true);
      const along = (r.pos.x - pos.x) * heading.x + (r.pos.z - pos.z) * heading.z;
      // A wall met head on, or near enough, is the end of it: the hero does not creep along it to the next way round.
      if (along < BLINK_SLANT * stride) break;
      // Up a slope or a stair, a step covers less of the map than it was asked to, and the rest is still owed. A
      // wall turns a step aside along it and takes the part that pushed into it.
      left -= r.planned ? Math.hypot(r.planned.x, r.planned.z) : r.pos.y > pos.y + 0.02 ? along : stride;
      pos = r.pos;
      platform = r.platform;
      way.push(clone(pos));
      if (!r.grounded) {
        // Off an edge: the rest of the way straight on through the air.
        const rest = Math.max(0, left);
        const free = this.collision.sweep(mover, pos, heading, rest);
        pos = addScaled(pos, heading, free < rest ? Math.max(0, free - BLINK_GAP) : rest);
        way.push(clone(pos));
        return { pos, grounded: false };
      }
    }
    return { pos, grounded: true, platform };
  }

  /**
   * The nearest spot to `at` on the ground where a hero has room to stand: a
   * spot hard against a wall is moved out from it by the width of the hero.
   */
  roomToStand(u: Unit, at: V3): V3 {
    const need = u.radius + 0.2;
    const spot = clone(at);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const dir = v3(Math.cos(angle), 0, Math.sin(angle));
        for (const up of [0.5, u.height - 0.3]) {
          const wall = this.collision.raycast(v3(spot.x, spot.y + up, spot.z), dir, need);
          if (!wall) continue;
          const short = need - wall.distance;
          spot.x -= dir.x * short;
          spot.z -= dir.z * short;
        }
      }
    }
    return spot;
  }

  /** Puts a hero at a spot they are known to fit in, in one instant. */
  teleport(u: Unit, to: V3): void {
    const from = clone(u.pos);
    u.pos = clone(to);
    u.prevPos = clone(to);
    u.vel = v3();
    u.grounded = false;
    if (u.hero) {
      u.hero.climb = null;
      u.hero.lip = null;
    }
    this.rides(u, undefined);
    this.events.push({ type: 'teleport', unit: u.id, from, to: clone(to) });
  }

  // -------------------------------------------------------------- lifecycle

  private respawn(u: Unit): void {
    u.alive = true;
    u.hp = u.dummy?.friendly ? friendRest(u, u.dummy.friendly) : u.maxHp;
    u.respawnTick = -1;
    u.frozenUntil = 0;
    u.stunnedUntil = 0;
    u.controlChain = 0;
    if (u.hero) {
      this.placeAtSpawn(u);
      u.yaw = u.hero.spawn.yaw;
      this.logicFor(u.hero.heroId).onRespawn?.(this, u);
      if (MATCH.spawnProtection > 0) this.addEffect(u, 'immune', u, 'spawnGuard', MATCH.spawnProtection);
    }
    this.events.push({ type: 'respawn', unit: u.id });
  }

  /**
   * Puts every hero back where they start, whole, as at the start of a round. The fallen come back at once.
   * Each is told as a respawn, so the screen treats it as one.
   */
  sendHeroesHome(): void {
    for (const u of this.units) {
      if (!u.hero || u.removed) continue;
      if (!u.alive) {
        this.respawn(u);
        continue;
      }
      const logic = this.logicFor(u.hero.heroId);
      logic.onInterrupt?.(this, u);
      this.placeAtSpawn(u);
      u.yaw = u.hero.spawn.yaw;
      u.hp = u.maxHp;
      u.frozenUntil = 0;
      u.stunnedUntil = 0;
      u.knockUntil = 0;
      if (MATCH.spawnProtection > 0) this.addEffect(u, 'immune', u, 'spawnGuard', MATCH.spawnProtection);
      this.events.push({ type: 'respawn', unit: u.id });
    }
  }

  private placeAtSpawn(u: Unit): void {
    const h = u.hero!;
    u.pos = clone(h.spawn.pos);
    u.prevPos = clone(u.pos);
    u.vel = v3();
    u.grounded = false;
    h.dash = null;
    h.climb = null;
    h.lip = null;
    h.airLock = false;
    this.rides(u, undefined);
  }
}

