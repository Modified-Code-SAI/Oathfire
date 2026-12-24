// Malrik, The Ashen Sovereign — 3-Phase Raid Boss deterministic 60 Hz FSM.
//
// Phase 1 (100%-65% HP): Armored Sentinel — 140 deg Greatsword Cleave, Leaping Crater Slam,
//   and Cinder Lance Barrage.
// Phase 2 (65%-30% HP): Shattered Crucible — invulnerable leap to Sanctum center, 2 mob waves,
//   360 deg Sweeping Solar Beam (countered by Sanctum pillars or Thermal Updraft height), and
//   Oath Aegis shield vulnerable to Oath Detonations.
// Phase 3 (30%-0% HP): Ember Eclipse — chains Cleave -> Crater Slam -> 4.5 s Cataclysm Nova
//   (interruptible by filling Stagger Bar to 100%, triggering a 4.0 s Staggered Break state
//   taking 1.65x damage).

import { DT, ticks } from '../data';
import { CRUCIBLE_LAYOUT, type CruciblePillarCover } from '../maps/crucible';
import {
  type V3,
  clamp,
  clone,
  dist,
  flatLen,
  lerp,
  levelDir,
  pointSegmentDistance2D,
  v3,
  yawOf,
} from '../vec';
import type {
  BossAttackKind,
  BossPhase,
  BossState,
  RaidDamageInput,
  RaidDamageResult,
  RaidEvent,
  RaidHeroInput,
  RaidVariant,
  Telegraph,
} from './types';

export const BOSS_UNIT_ID = 9000;

export const BOSS_TUNING = {
  baseHp: 14_000,
  baseStaggerMax: 1_000,
  phase2Ratio: 0.65,
  phase3Ratio: 0.30,
  phase2Wave2Ratio: 0.48,
  moveSpeed: 4.6,
  turnSpeed: 3.4,
  weakpointRadius: 0.95,
  weakpointHeightStanding: 2.75,
  weakpointHeightStaggered: 1.75,
  weakpointForwardOffset: 0.45,
  weakpointDamageMult: 1.5,
  weakpointStaggerMult: 1.8,
  staggerBreakTicks: ticks(4.0),
  staggerBreakDamageMult: 1.65,
  aegisShieldRatio: 0.14,
  aegisDetonationMult: 3.0,
  aegisNormalMult: 0.5,
  phase2InvulnTicks: ticks(2.0),
  phase3InvulnTicks: ticks(1.2),
  idlePauseP1Ticks: ticks(0.9),
  idlePauseP2Ticks: ticks(0.7),
  idlePauseP3Ticks: ticks(0.45),
} as const;

export const BOSS_ATTACKS = {
  cleave: {
    angleRad: (140 * Math.PI) / 180,
    radius: 7.5,
    windupTicks: ticks(1.1),
    totalTicks: ticks(1.45),
    damage: 220,
    knockback: 8.0,
  },
  craterSlam: {
    innerRadius: 2.0,
    radius: 9.5,
    windupTicks: ticks(1.25),
    totalTicks: ticks(1.65),
    damage: 260,
    knockback: 13.0,
    leapArcHeight: 4.8,
  },
  cinderBarrage: {
    volleyCount: 3,
    staggerTicks: ticks(0.35),
    volleyWindupTicks: ticks(0.9),
    radius: 3.4,
    totalTicks: ticks(1.95),
    damage: 160,
    knockback: 5.0,
  },
  aegisShield: {
    castTicks: ticks(0.9),
  },
  solarBeam: {
    windupTicks: ticks(1.1),
    sweepTicks: ticks(3.6),
    totalTicks: ticks(4.7),
    length: 18.0,
    width: 1.6,
    safeHeightAboveBoss: 3.0,
    pulseIntervalTicks: 10,
    pulseDamage: 28,
  },
  cataclysmNova: {
    channelTicks: ticks(4.5),
    radius: 22.0,
    damage: 520,
    knockback: 15.0,
  },
} as const;

export interface BossScaling {
  hpMult: number;
  damageMult: number;
  staggerMult: number;
  maxHp: number;
  staggerMax: number;
}

const COOP_HP_SCALE: readonly number[] = [1.0, 1.45, 1.95, 2.45, 3.0];
const COOP_DMG_SCALE: readonly number[] = [1.0, 1.08, 1.16, 1.24, 1.32];
const COOP_STAGGER_SCALE: readonly number[] = [1.0, 1.25, 1.5, 1.75, 2.0];

/**
 * Dynamic Boss HP, Damage, and Stagger scaling for Co-op (1-5 humans) and PvPvE (3v3).
 */
export const bossScalingFor = (variant: RaidVariant, humanCount: number): BossScaling => {
  if (variant === 'pvpve') {
    const hpMult = 2.8;
    const damageMult = 1.2;
    const staggerMult = 1.8;
    return {
      hpMult,
      damageMult,
      staggerMult,
      maxHp: Math.round(BOSS_TUNING.baseHp * hpMult),
      staggerMax: Math.round(BOSS_TUNING.baseStaggerMax * staggerMult),
    };
  }
  const idx = clamp(Math.round(humanCount), 1, 5) - 1;
  const hpMult = COOP_HP_SCALE[idx]!;
  const damageMult = COOP_DMG_SCALE[idx]!;
  const staggerMult = COOP_STAGGER_SCALE[idx]!;
  return {
    hpMult,
    damageMult,
    staggerMult,
    maxHp: Math.round(BOSS_TUNING.baseHp * hpMult),
    staggerMax: Math.round(BOSS_TUNING.baseStaggerMax * staggerMult),
  };
};

/** Computes Malrik's glowing Crown/Chest Core world position. */
export const computeWeakpointPos = (pos: V3, yaw: number, staggered: boolean): V3 => {
  const dir = levelDir(yaw);
  const h = staggered ? BOSS_TUNING.weakpointHeightStaggered : BOSS_TUNING.weakpointHeightStanding;
  return v3(
    pos.x + dir.x * BOSS_TUNING.weakpointForwardOffset,
    pos.y + h,
    pos.z + dir.z * BOSS_TUNING.weakpointForwardOffset,
  );
};

/** Pure weakpoint hit test against Malrik's glowing Crown/Chest Core. */
export const isWeakpointHit = (boss: BossState, hitPos: V3): boolean =>
  dist(hitPos, boss.weakpointPos) <= BOSS_TUNING.weakpointRadius;

/**
 * 2D segment-vs-AABB intersection in XZ used to check whether a Sanctum pillar shields a hero
 * from Malrik's sweeping Solar Beam.
 */
export const isBlockedByPillar = (
  origin: V3,
  target: V3,
  pillars: readonly CruciblePillarCover[],
): boolean => {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  for (const p of pillars) {
    if (target.y >= p.topY) continue;
    const minX = p.x - p.halfX;
    const maxX = p.x + p.halfX;
    const minZ = p.z - p.halfZ;
    const maxZ = p.z + p.halfZ;

    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-8) {
      if (origin.x < minX || origin.x > maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - origin.x) * inv;
      let t2 = (maxX - origin.x) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (Math.abs(dz) < 1e-8) {
      if (origin.z < minZ || origin.z > maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - origin.z) * inv;
      let t2 = (maxZ - origin.z) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (tMax >= 0 && tMin <= 1) return true;
  }
  return false;
};

interface BarrageVolley {
  id: number;
  pos: V3;
  fireAtTick: number;
  impactTick: number;
  impacted: boolean;
}

export interface BossControllerOptions {
  variant: RaidVariant;
  humanCount: number;
  thronePos?: V3;
  throneRadius?: number;
  sanctumPillars?: readonly CruciblePillarCover[];
  /** Optional Campaign chapter & difficulty multipliers layered over base boss scaling. */
  bossScale?: { hpMult?: number; damageMult?: number; staggerMult?: number };
}

const turnToward = (current: number, target: number, maxStep: number): number => {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + clamp(diff, -maxStep, maxStep);
};

const angleDiff = (a: number, b: number): number => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
};

export class BossController {
  readonly state: BossState;
  readonly scaling: BossScaling;
  private readonly thronePos: V3;
  private readonly throneRadius: number;
  private readonly pillars: readonly CruciblePillarCover[];

  private idleCooldown = ticks(0.6);
  private rotationIndex = 0;
  private attackTelegraphId = 1000;
  private nextTelegraphId = 1001;

  // Leap / transition geometry
  private leapStart: V3;
  private leapTarget: V3;
  private transitionTotalTicks = 0;

  // Attack-specific state
  private attackYaw = 0;
  private attackImpacted = false;
  private beamStartYaw = 0;
  private beamCurrentYaw = 0;
  private barrageVolleys: BarrageVolley[] = [];

  // Phase 2/3 mob wave signals for RaidMode
  private pendingMobWaves = 0;
  private phase2Wave2Triggered = false;
  private phase2Ticks = 0;

  constructor(options: BossControllerOptions) {
    const base = bossScalingFor(options.variant, options.humanCount);
    const hpS = options.bossScale?.hpMult ?? 1;
    const dmgS = options.bossScale?.damageMult ?? 1;
    const stagS = options.bossScale?.staggerMult ?? 1;
    this.scaling = {
      hpMult: base.hpMult * hpS,
      damageMult: base.damageMult * dmgS,
      staggerMult: base.staggerMult * stagS,
      maxHp: Math.max(1500, Math.round(base.maxHp * hpS)),
      staggerMax: Math.max(400, Math.round(base.staggerMax * stagS)),
    };
    this.thronePos = clone(options.thronePos ?? CRUCIBLE_LAYOUT.bossThrone);
    this.throneRadius = options.throneRadius ?? CRUCIBLE_LAYOUT.throneRadius;
    this.pillars = options.sanctumPillars ?? CRUCIBLE_LAYOUT.sanctumPillars;

    const startPos = clone(this.thronePos);
    const startYaw = Math.PI; // Faces south (+Z) toward the Sunsworn approach.
    this.leapStart = clone(startPos);
    this.leapTarget = clone(startPos);

    this.state = {
      id: BOSS_UNIT_ID,
      pos: startPos,
      prevPos: clone(startPos),
      yaw: startYaw,
      hp: this.scaling.maxHp,
      maxHp: this.scaling.maxHp,
      shield: 0,
      stagger: 0,
      staggerMax: this.scaling.staggerMax,
      staggeredTicks: 0,
      phase: 1,
      attack: 'idle',
      attackTick: 0,
      attackDuration: 0,
      weakpointPos: computeWeakpointPos(startPos, startYaw, false),
      targetUnitId: null,
      alive: true,
      invulnTicks: 0,
    };
  }

  /** Consumes any newly requested mob reinforcement waves (used by RaidMode). */
  consumePendingMobWaves(): number {
    const n = this.pendingMobWaves;
    this.pendingMobWaves = 0;
    return n;
  }

  /** Forces an immediate attack (handy for deterministic testing and scripted encounters). */
  forceAttack(attack: BossAttackKind, targetPos?: V3, events?: RaidEvent[]): void {
    const s = this.state;
    if (!s.alive) return;
    s.staggeredTicks = 0;
    s.invulnTicks = 0;
    this.startAttack(attack, targetPos ?? addScaled(s.pos, levelDir(s.yaw), 5), events);
  }

  applyDamage(input: RaidDamageInput, events?: RaidEvent[]): RaidDamageResult {
    const s = this.state;
    if (!s.alive || input.amount <= 0) {
      return {
        applied: false,
        blocked: false,
        weakpoint: false,
        staggered: false,
        shieldBroken: false,
        damageDealt: 0,
        shieldDamage: 0,
        staggerAdded: 0,
        killed: false,
      };
    }

    if (s.invulnTicks > 0) {
      return {
        applied: false,
        blocked: true,
        weakpoint: false,
        staggered: false,
        shieldBroken: false,
        damageDealt: 0,
        shieldDamage: 0,
        staggerAdded: 0,
        killed: false,
      };
    }

    const weakpoint = input.hitPos !== undefined && isWeakpointHit(s, input.hitPos);
    const wpDmgMult = weakpoint ? BOSS_TUNING.weakpointDamageMult : 1.0;
    const staggerMult = s.staggeredTicks > 0 ? BOSS_TUNING.staggerBreakDamageMult : 1.0;
    let rawDamage = Math.round(input.amount * wpDmgMult * staggerMult);

    let shieldDamage = 0;
    let shieldBroken = false;
    let damageDealt = 0;

    // Oath Aegis shield absorbs damage first and is highly vulnerable to Oath Detonations.
    if (s.shield > 0) {
      const aegisMult = input.isDetonation ? BOSS_TUNING.aegisDetonationMult : BOSS_TUNING.aegisNormalMult;
      const effectiveShieldHit = Math.round(rawDamage * aegisMult);
      shieldDamage = Math.min(s.shield, effectiveShieldHit);
      s.shield = Math.max(0, s.shield - shieldDamage);
      if (s.shield <= 0) {
        shieldBroken = true;
        events?.push({ type: 'bossAegisBroken', byUnitId: input.sourceUnitId ?? null });
        // Overflow remaining damage past the shattered Aegis.
        const leftover = Math.max(0, effectiveShieldHit - shieldDamage);
        rawDamage = Math.round(leftover / aegisMult);
      } else {
        rawDamage = 0;
      }
    }

    if (rawDamage > 0) {
      damageDealt = Math.min(s.hp, rawDamage);
      s.hp = Math.max(0, s.hp - damageDealt);
    }

    // Stagger accumulation (1.8x bonus on weakpoint hits; Detonations add extra stagger).
    const baseStagger = input.stagger ?? Math.round(input.amount * 0.45);
    const wpStaggerMult = weakpoint ? BOSS_TUNING.weakpointStaggerMult : 1.0;
    const detStaggerMult = input.isDetonation ? 1.35 : 1.0;
    let staggerAdded = 0;
    let staggered = false;

    if (s.hp > 0 && s.staggeredTicks <= 0 && baseStagger > 0) {
      staggerAdded = Math.round(baseStagger * wpStaggerMult * detStaggerMult);
      s.stagger = Math.min(s.staggerMax, s.stagger + staggerAdded);
      if (s.stagger >= s.staggerMax) {
        const interruptedAttack = s.attack;
        s.stagger = 0;
        s.staggeredTicks = BOSS_TUNING.staggerBreakTicks;
        s.attack = 'idle';
        s.attackTick = 0;
        s.attackDuration = 0;
        this.barrageVolleys = [];
        staggered = true;
        s.weakpointPos = computeWeakpointPos(s.pos, s.yaw, true);
        events?.push({
          type: 'bossStaggerBreak',
          durationTicks: BOSS_TUNING.staggerBreakTicks,
          interruptedAttack,
        });
      }
    }

    // Phase transitions & defeat checks.
    let killed = false;
    if (s.hp <= 0) {
      s.alive = false;
      s.attack = 'idle';
      s.attackTick = 0;
      s.attackDuration = 0;
      this.barrageVolleys = [];
      killed = true;
      events?.push({
        type: 'bossDefeated',
        killerTeam: input.sourceTeam ?? 0,
        killerUnitId: input.sourceUnitId ?? null,
      });
    } else {
      this.checkPhaseTransitions(events);
    }

    return {
      applied: true,
      blocked: false,
      weakpoint,
      staggered,
      shieldBroken,
      damageDealt,
      shieldDamage,
      staggerAdded,
      killed,
    };
  }

  private checkPhaseTransitions(events?: RaidEvent[]): void {
    const s = this.state;
    const ratio = s.hp / s.maxHp;

    if (s.phase === 1 && ratio <= BOSS_TUNING.phase2Ratio) {
      this.enterPhase(2, events);
    }
    if (s.phase === 2 && !this.phase2Wave2Triggered && ratio <= BOSS_TUNING.phase2Wave2Ratio) {
      this.phase2Wave2Triggered = true;
      this.pendingMobWaves++;
    }
    if (s.phase < 3 && ratio <= BOSS_TUNING.phase3Ratio) {
      this.enterPhase(3, events);
    }
  }

  private enterPhase(next: BossPhase, events?: RaidEvent[]): void {
    const s = this.state;
    s.phase = next;
    s.attack = 'idle';
    s.attackTick = 0;
    s.attackDuration = 0;
    s.staggeredTicks = 0;
    this.barrageVolleys = [];
    this.rotationIndex = 0;
    this.leapStart = clone(s.pos);
    this.leapTarget = clone(this.thronePos);

    if (next === 2) {
      s.invulnTicks = BOSS_TUNING.phase2InvulnTicks;
      this.transitionTotalTicks = BOSS_TUNING.phase2InvulnTicks;
      this.phase2Ticks = 0;
      this.phase2Wave2Triggered = false;
      this.pendingMobWaves++; // Wave 1 of 2 immediately on Phase 2 shift
    } else if (next === 3) {
      s.invulnTicks = BOSS_TUNING.phase3InvulnTicks;
      this.transitionTotalTicks = BOSS_TUNING.phase3InvulnTicks;
      this.pendingMobWaves++; // Final Eclipse wave
    }

    events?.push({ type: 'bossPhaseChange', phase: next });
  }

  getTelegraphs(): Telegraph[] {
    const s = this.state;
    if (!s.alive || s.staggeredTicks > 0 || s.invulnTicks > 0) return [];

    const out: Telegraph[] = [];
    if (s.attack === 'cleave' && s.attackTick < BOSS_ATTACKS.cleave.windupTicks) {
      const dur = BOSS_ATTACKS.cleave.windupTicks;
      out.push({
        id: this.attackTelegraphId,
        sourceId: s.id,
        kind: 'cleave',
        shape: 'cone',
        pos: clone(s.pos),
        yaw: this.attackYaw,
        radius: BOSS_ATTACKS.cleave.radius,
        angle: BOSS_ATTACKS.cleave.angleRad,
        progress: clamp(s.attackTick / dur, 0, 1),
        remainingTicks: Math.max(0, dur - s.attackTick),
        durationTicks: dur,
        active: false,
        severity: 'high',
      });
    } else if (s.attack === 'craterSlam' && s.attackTick < BOSS_ATTACKS.craterSlam.windupTicks) {
      const dur = BOSS_ATTACKS.craterSlam.windupTicks;
      out.push({
        id: this.attackTelegraphId,
        sourceId: s.id,
        kind: 'craterSlam',
        shape: 'ring',
        pos: clone(this.leapTarget),
        yaw: this.attackYaw,
        radius: BOSS_ATTACKS.craterSlam.radius,
        innerRadius: BOSS_ATTACKS.craterSlam.innerRadius,
        progress: clamp(s.attackTick / dur, 0, 1),
        remainingTicks: Math.max(0, dur - s.attackTick),
        durationTicks: dur,
        active: false,
        severity: 'high',
      });
    } else if (s.attack === 'cinderBarrage') {
      for (const v of this.barrageVolleys) {
        if (v.impacted || s.attackTick < v.fireAtTick) continue;
        const dur = v.impactTick - v.fireAtTick;
        const elapsed = s.attackTick - v.fireAtTick;
        out.push({
          id: v.id,
          sourceId: s.id,
          kind: 'cinderBarrage',
          shape: 'circle',
          pos: clone(v.pos),
          yaw: 0,
          radius: BOSS_ATTACKS.cinderBarrage.radius,
          progress: clamp(elapsed / Math.max(1, dur), 0, 1),
          remainingTicks: Math.max(0, v.impactTick - s.attackTick),
          durationTicks: dur,
          active: false,
          severity: 'medium',
        });
      }
    } else if (s.attack === 'solarBeam') {
      const windup = BOSS_ATTACKS.solarBeam.windupTicks;
      const active = s.attackTick >= windup;
      const dur = active ? BOSS_ATTACKS.solarBeam.sweepTicks : windup;
      const elapsed = active ? s.attackTick - windup : s.attackTick;
      out.push({
        id: this.attackTelegraphId,
        sourceId: s.id,
        kind: 'solarBeam',
        shape: 'line',
        pos: clone(s.pos),
        yaw: this.beamCurrentYaw,
        radius: BOSS_ATTACKS.solarBeam.length,
        width: BOSS_ATTACKS.solarBeam.width,
        progress: clamp(elapsed / Math.max(1, dur), 0, 1),
        remainingTicks: Math.max(0, BOSS_ATTACKS.solarBeam.totalTicks - s.attackTick),
        durationTicks: BOSS_ATTACKS.solarBeam.totalTicks,
        active,
        severity: 'high',
      });
    } else if (s.attack === 'cataclysmNova') {
      const dur = BOSS_ATTACKS.cataclysmNova.channelTicks;
      out.push({
        id: this.attackTelegraphId,
        sourceId: s.id,
        kind: 'cataclysmNova',
        shape: 'circle',
        pos: clone(s.pos),
        yaw: 0,
        radius: BOSS_ATTACKS.cataclysmNova.radius,
        progress: clamp(s.attackTick / dur, 0, 1),
        remainingTicks: Math.max(0, dur - s.attackTick),
        durationTicks: dur,
        active: false,
        severity: 'high',
      });
    }
    return out;
  }

  step(heroes: readonly RaidHeroInput[], _tick: number): RaidEvent[] {
    const events: RaidEvent[] = [];
    const s = this.state;
    if (!s.alive) return events;

    s.prevPos = clone(s.pos);

    // 1. Invulnerable phase-transition leap back to Sanctum Throne center.
    if (s.invulnTicks > 0) {
      s.invulnTicks--;
      const elapsed = this.transitionTotalTicks - s.invulnTicks;
      const leapDur = Math.max(1, Math.min(ticks(1.0), this.transitionTotalTicks));
      const t = clamp(elapsed / leapDur, 0, 1);
      const base = lerp(this.leapStart, this.leapTarget, t);
      base.y += Math.sin(t * Math.PI) * 5.0;
      s.pos = base;
      s.weakpointPos = computeWeakpointPos(s.pos, s.yaw, false);
      return events;
    }

    // 2. Staggered Break state (4.0 s kneel taking 1.65x damage).
    if (s.staggeredTicks > 0) {
      s.staggeredTicks--;
      s.pos.y = this.thronePos.y;
      s.weakpointPos = computeWeakpointPos(s.pos, s.yaw, s.staggeredTicks > 0);
      return events;
    }

    // Phase 2 timed fallback for second mob wave if DPS is slow.
    if (s.phase === 2 && !this.phase2Wave2Triggered) {
      this.phase2Ticks++;
      if (this.phase2Ticks >= ticks(22)) {
        this.phase2Wave2Triggered = true;
        this.pendingMobWaves++;
      }
    }

    // 3. Pick nearest living hero deterministically.
    const livingHeroes = heroes.filter((h) => h.alive);
    let target: RaidHeroInput | null = null;
    let targetDist = Infinity;
    for (const h of livingHeroes) {
      const d = flatLen(h.pos.x - s.pos.x, h.pos.z - s.pos.z);
      if (d < targetDist - 1e-6 || (Math.abs(d - targetDist) <= 1e-6 && target !== null && h.id < target.id)) {
        targetDist = d;
        target = h;
      }
    }
    s.targetUnitId = target ? target.id : null;

    // 4. Execute active attack or choose next attack in phase rotation.
    if (s.attack !== 'idle') {
      this.stepActiveAttack(livingHeroes, target, events);
    } else {
      // Stalk target within the Sanctum Throne radius.
      if (target) {
        const dx = target.pos.x - s.pos.x;
        const dz = target.pos.z - s.pos.z;
        s.yaw = turnToward(s.yaw, yawOf(dx, dz), BOSS_TUNING.turnSpeed * DT);
        if (targetDist > 4.2) {
          const dir = levelDir(s.yaw);
          const candidate = v3(
            s.pos.x + dir.x * BOSS_TUNING.moveSpeed * DT,
            this.thronePos.y,
            s.pos.z + dir.z * BOSS_TUNING.moveSpeed * DT,
          );
          s.pos = this.clampToThrone(candidate);
        }
      }

      if (this.idleCooldown > 0) {
        this.idleCooldown--;
      } else if (target) {
        const nextAttack = this.pickNextAttack();
        this.startAttack(nextAttack, target.pos, events);
      }
    }

    s.weakpointPos = computeWeakpointPos(s.pos, s.yaw, false);
    return events;
  }

  private clampToThrone(pos: V3): V3 {
    const ox = pos.x - this.thronePos.x;
    const oz = pos.z - this.thronePos.z;
    const d = flatLen(ox, oz);
    const maxR = Math.max(1, this.throneRadius - 1.5);
    if (d <= maxR) return v3(pos.x, this.thronePos.y, pos.z);
    return v3(
      this.thronePos.x + (ox / d) * maxR,
      this.thronePos.y,
      this.thronePos.z + (oz / d) * maxR,
    );
  }

  private pickNextAttack(): BossAttackKind {
    const s = this.state;
    if (s.phase === 1) {
      const cycle: readonly BossAttackKind[] = ['cleave', 'craterSlam', 'cinderBarrage'];
      const chosen = cycle[this.rotationIndex % cycle.length]!;
      this.rotationIndex++;
      return chosen;
    }
    if (s.phase === 2) {
      const cycle: readonly BossAttackKind[] = ['aegisShield', 'solarBeam', 'cleave', 'craterSlam'];
      let chosen = cycle[this.rotationIndex % cycle.length]!;
      this.rotationIndex++;
      if (chosen === 'aegisShield' && s.shield > 0) {
        chosen = cycle[this.rotationIndex % cycle.length]!;
        this.rotationIndex++;
      }
      return chosen;
    }
    // Phase 3 (Ember Eclipse): chains Cleave -> Crater Slam -> Cataclysm Nova.
    const cycle: readonly BossAttackKind[] = ['cleave', 'craterSlam', 'cataclysmNova'];
    const chosen = cycle[this.rotationIndex % cycle.length]!;
    this.rotationIndex++;
    return chosen;
  }

  private startAttack(attack: BossAttackKind, targetPos: V3, events?: RaidEvent[]): void {
    const s = this.state;
    s.attack = attack;
    s.attackTick = 0;
    this.attackImpacted = false;
    this.attackTelegraphId = this.nextTelegraphId++;
    this.barrageVolleys = [];

    const dx = targetPos.x - s.pos.x;
    const dz = targetPos.z - s.pos.z;
    this.attackYaw = flatLen(dx, dz) > 1e-4 ? yawOf(dx, dz) : s.yaw;
    s.yaw = this.attackYaw;

    if (attack === 'cleave') {
      s.attackDuration = BOSS_ATTACKS.cleave.totalTicks;
    } else if (attack === 'craterSlam') {
      s.attackDuration = BOSS_ATTACKS.craterSlam.totalTicks;
      this.leapStart = clone(s.pos);
      this.leapTarget = this.clampToThrone(targetPos);
    } else if (attack === 'cinderBarrage') {
      s.attackDuration = BOSS_ATTACKS.cinderBarrage.totalTicks;
      const forward = levelDir(this.attackYaw);
      const right = v3(-forward.z, 0, forward.x);
      for (let i = 0; i < BOSS_ATTACKS.cinderBarrage.volleyCount; i++) {
        const fireAt = i * BOSS_ATTACKS.cinderBarrage.staggerTicks;
        const spread = (i - 1) * 2.6;
        const pos = this.clampToThrone(v3(targetPos.x + right.x * spread, this.thronePos.y, targetPos.z + right.z * spread));
        this.barrageVolleys.push({
          id: this.nextTelegraphId++,
          pos,
          fireAtTick: fireAt,
          impactTick: fireAt + BOSS_ATTACKS.cinderBarrage.volleyWindupTicks,
          impacted: false,
        });
      }
    } else if (attack === 'aegisShield') {
      s.attackDuration = BOSS_ATTACKS.aegisShield.castTicks;
    } else if (attack === 'solarBeam') {
      s.attackDuration = BOSS_ATTACKS.solarBeam.totalTicks;
      this.beamStartYaw = this.attackYaw;
      this.beamCurrentYaw = this.attackYaw;
    } else if (attack === 'cataclysmNova') {
      s.attackDuration = BOSS_ATTACKS.cataclysmNova.channelTicks;
    } else {
      s.attackDuration = 0;
    }

    events?.push({
      type: 'bossAttackStart',
      attack,
      pos: clone(s.pos),
      yaw: this.attackYaw,
    });
  }

  private stepActiveAttack(
    livingHeroes: readonly RaidHeroInput[],
    target: RaidHeroInput | null,
    events: RaidEvent[],
  ): void {
    const s = this.state;
    s.attackTick++;

    if (s.attack === 'cleave') {
      if (!this.attackImpacted && s.attackTick >= BOSS_ATTACKS.cleave.windupTicks) {
        this.attackImpacted = true;
        const dmg = Math.round(BOSS_ATTACKS.cleave.damage * this.scaling.damageMult);
        const halfAngle = BOSS_ATTACKS.cleave.angleRad / 2;
        const hitUnitIds: number[] = [];
        for (const h of livingHeroes) {
          const dx = h.pos.x - s.pos.x;
          const dz = h.pos.z - s.pos.z;
          const d = flatLen(dx, dz);
          if (d > BOSS_ATTACKS.cleave.radius || Math.abs(h.pos.y - s.pos.y) > 3.5) continue;
          const toHeroYaw = d > 1e-4 ? yawOf(dx, dz) : this.attackYaw;
          if (angleDiff(this.attackYaw, toHeroYaw) <= halfAngle) {
            hitUnitIds.push(h.id);
            const nx = d > 1e-4 ? dx / d : -Math.sin(this.attackYaw);
            const nz = d > 1e-4 ? dz / d : -Math.cos(this.attackYaw);
            events.push({
              type: 'heroHit',
              unitId: h.id,
              sourceId: s.id,
              attack: 'cleave',
              damage: dmg,
              knockback: v3(nx * BOSS_ATTACKS.cleave.knockback, 2.2, nz * BOSS_ATTACKS.cleave.knockback),
            });
          }
        }
        events.push({
          type: 'bossAttackImpact',
          attack: 'cleave',
          pos: clone(s.pos),
          radius: BOSS_ATTACKS.cleave.radius,
          damage: dmg,
          knockback: BOSS_ATTACKS.cleave.knockback,
          hitUnitIds,
        });
      }
    } else if (s.attack === 'craterSlam') {
      const windup = BOSS_ATTACKS.craterSlam.windupTicks;
      if (s.attackTick <= windup) {
        const t = clamp(s.attackTick / windup, 0, 1);
        const pos = lerp(this.leapStart, this.leapTarget, t);
        pos.y += Math.sin(t * Math.PI) * BOSS_ATTACKS.craterSlam.leapArcHeight;
        s.pos = pos;
      }
      if (!this.attackImpacted && s.attackTick >= windup) {
        this.attackImpacted = true;
        s.pos = clone(this.leapTarget);
        const dmg = Math.round(BOSS_ATTACKS.craterSlam.damage * this.scaling.damageMult);
        const hitUnitIds: number[] = [];
        for (const h of livingHeroes) {
          const dx = h.pos.x - s.pos.x;
          const dz = h.pos.z - s.pos.z;
          const d = flatLen(dx, dz);
          if (
            d >= BOSS_ATTACKS.craterSlam.innerRadius &&
            d <= BOSS_ATTACKS.craterSlam.radius &&
            Math.abs(h.pos.y - s.pos.y) <= 3.5
          ) {
            hitUnitIds.push(h.id);
            const nx = d > 1e-4 ? dx / d : 0;
            const nz = d > 1e-4 ? dz / d : 1;
            events.push({
              type: 'heroHit',
              unitId: h.id,
              sourceId: s.id,
              attack: 'craterSlam',
              damage: dmg,
              knockback: v3(
                nx * BOSS_ATTACKS.craterSlam.knockback,
                4.5,
                nz * BOSS_ATTACKS.craterSlam.knockback,
              ),
            });
          }
        }
        events.push({
          type: 'bossAttackImpact',
          attack: 'craterSlam',
          pos: clone(s.pos),
          radius: BOSS_ATTACKS.craterSlam.radius,
          damage: dmg,
          knockback: BOSS_ATTACKS.craterSlam.knockback,
          hitUnitIds,
        });
      }
    } else if (s.attack === 'cinderBarrage') {
      const dmg = Math.round(BOSS_ATTACKS.cinderBarrage.damage * this.scaling.damageMult);
      for (const v of this.barrageVolleys) {
        if (!v.impacted && s.attackTick === v.fireAtTick && target) {
          // Track latest target position at each volley lock-in while preserving deterministic spread.
          const offset = (v.fireAtTick / Math.max(1, BOSS_ATTACKS.cinderBarrage.staggerTicks) - 1) * 1.8;
          const right = v3(Math.cos(this.attackYaw), 0, -Math.sin(this.attackYaw));
          v.pos = this.clampToThrone(v3(target.pos.x + right.x * offset, this.thronePos.y, target.pos.z + right.z * offset));
        }
        if (!v.impacted && s.attackTick >= v.impactTick) {
          v.impacted = true;
          const hitUnitIds: number[] = [];
          for (const h of livingHeroes) {
            const dx = h.pos.x - v.pos.x;
            const dz = h.pos.z - v.pos.z;
            const d = flatLen(dx, dz);
            if (d <= BOSS_ATTACKS.cinderBarrage.radius && Math.abs(h.pos.y - v.pos.y) <= 3.5) {
              hitUnitIds.push(h.id);
              const nx = d > 1e-4 ? dx / d : 0;
              const nz = d > 1e-4 ? dz / d : 1;
              events.push({
                type: 'heroHit',
                unitId: h.id,
                sourceId: s.id,
                attack: 'cinderBarrage',
                damage: dmg,
                knockback: v3(
                  nx * BOSS_ATTACKS.cinderBarrage.knockback,
                  2.0,
                  nz * BOSS_ATTACKS.cinderBarrage.knockback,
                ),
              });
            }
          }
          events.push({
            type: 'bossAttackImpact',
            attack: 'cinderBarrage',
            pos: clone(v.pos),
            radius: BOSS_ATTACKS.cinderBarrage.radius,
            damage: dmg,
            knockback: BOSS_ATTACKS.cinderBarrage.knockback,
            hitUnitIds,
          });
        }
      }
    } else if (s.attack === 'aegisShield') {
      if (!this.attackImpacted && s.attackTick >= BOSS_ATTACKS.aegisShield.castTicks) {
        this.attackImpacted = true;
        s.shield = Math.round(s.maxHp * BOSS_TUNING.aegisShieldRatio);
      }
    } else if (s.attack === 'solarBeam') {
      const windup = BOSS_ATTACKS.solarBeam.windupTicks;
      if (s.attackTick >= windup) {
        const sweepElapsed = s.attackTick - windup;
        const frac = clamp(sweepElapsed / BOSS_ATTACKS.solarBeam.sweepTicks, 0, 1);
        this.beamCurrentYaw = this.beamStartYaw + frac * Math.PI * 2;
        s.yaw = this.beamCurrentYaw;

        if (sweepElapsed % BOSS_ATTACKS.solarBeam.pulseIntervalTicks === 0) {
          const dir = levelDir(this.beamCurrentYaw);
          const beamEnd = v3(
            s.pos.x + dir.x * BOSS_ATTACKS.solarBeam.length,
            s.pos.y,
            s.pos.z + dir.z * BOSS_ATTACKS.solarBeam.length,
          );
          const dmg = Math.round(BOSS_ATTACKS.solarBeam.pulseDamage * this.scaling.damageMult);
          const halfW = BOSS_ATTACKS.solarBeam.width / 2 + 0.4;
          const hitUnitIds: number[] = [];

          for (const h of livingHeroes) {
            // Updraft / Upper Gallery height clears the sweeping beam safely!
            if (h.pos.y >= s.pos.y + BOSS_ATTACKS.solarBeam.safeHeightAboveBoss) continue;
            const dLine = pointSegmentDistance2D(h.pos.x, h.pos.z, s.pos.x, s.pos.z, beamEnd.x, beamEnd.z);
            if (dLine > halfW) continue;
            // Sanctum pillars block the beam line of sight!
            if (isBlockedByPillar(s.pos, h.pos, this.pillars)) continue;

            hitUnitIds.push(h.id);
            events.push({
              type: 'heroHit',
              unitId: h.id,
              sourceId: s.id,
              attack: 'solarBeam',
              damage: dmg,
              knockback: v3(dir.x * 3.0, 1.0, dir.z * 3.0),
            });
          }

          if (hitUnitIds.length > 0) {
            events.push({
              type: 'bossAttackImpact',
              attack: 'solarBeam',
              pos: clone(s.pos),
              radius: BOSS_ATTACKS.solarBeam.length,
              damage: dmg,
              knockback: 3.0,
              hitUnitIds,
            });
          }
        }
      }
    } else if (s.attack === 'cataclysmNova') {
      if (!this.attackImpacted && s.attackTick >= BOSS_ATTACKS.cataclysmNova.channelTicks) {
        this.attackImpacted = true;
        const dmg = Math.round(BOSS_ATTACKS.cataclysmNova.damage * this.scaling.damageMult);
        const hitUnitIds: number[] = [];
        for (const h of livingHeroes) {
          const dx = h.pos.x - s.pos.x;
          const dz = h.pos.z - s.pos.z;
          const d = flatLen(dx, dz);
          if (d <= BOSS_ATTACKS.cataclysmNova.radius) {
            hitUnitIds.push(h.id);
            const nx = d > 1e-4 ? dx / d : 0;
            const nz = d > 1e-4 ? dz / d : 1;
            events.push({
              type: 'heroHit',
              unitId: h.id,
              sourceId: s.id,
              attack: 'cataclysmNova',
              damage: dmg,
              knockback: v3(
                nx * BOSS_ATTACKS.cataclysmNova.knockback,
                5.5,
                nz * BOSS_ATTACKS.cataclysmNova.knockback,
              ),
            });
          }
        }
        events.push({
          type: 'bossAttackImpact',
          attack: 'cataclysmNova',
          pos: clone(s.pos),
          radius: BOSS_ATTACKS.cataclysmNova.radius,
          damage: dmg,
          knockback: BOSS_ATTACKS.cataclysmNova.knockback,
          hitUnitIds,
        });
      }
    }

    if (s.attackTick >= s.attackDuration) {
      s.attack = 'idle';
      s.attackTick = 0;
      s.attackDuration = 0;
      this.barrageVolleys = [];
      this.idleCooldown =
        s.phase === 1
          ? BOSS_TUNING.idlePauseP1Ticks
          : s.phase === 2
            ? BOSS_TUNING.idlePauseP2Ticks
            : BOSS_TUNING.idlePauseP3Ticks;
    }
  }
}

const addScaled = (a: V3, dir: V3, scale: number): V3 =>
  v3(a.x + dir.x * scale, a.y + dir.y * scale, a.z + dir.z * scale);
