// Crucible Raid Mob Archetypes and deterministic 60 Hz AI manager.
//
// Hard-capped at 16 concurrent living mobs so combat remains readable and server tick
// costs stay strictly bounded across 1-5 Co-op and 3v3vBoss PvPvE encounters.

import { DT, ticks } from '../data';
import {
  type V3,
  addScaled,
  clamp,
  clone,
  flatLen,
  levelDir,
  pointSegmentDistance2D,
  v3,
  yawOf,
} from '../vec';
import type {
  MobKind,
  MobState,
  RaidDamageInput,
  RaidDamageResult,
  RaidEvent,
  RaidHeroInput,
  Telegraph,
} from './types';

/** Hard concurrent cap on living Crucible mobs. */
export const MAX_CONCURRENT_MOBS = 16;

/** Half-angle of the Ashguard Bulwark's frontal tower shield (65 degrees each side). */
export const BULWARK_SHIELD_HALF_ANGLE = (65 * Math.PI) / 180;
const BULWARK_SHIELD_COS = Math.cos(BULWARK_SHIELD_HALF_ANGLE);

export interface MobArchetypeSpec {
  kind: MobKind;
  name: string;
  maxHp: number;
  shield: number;
  staggerMax: number;
  speed: number;
  radius: number;
  height: number;
  meleeRange: number;
  meleeDamage: number;
  attackCooldownTicks: number;
}

export const MOB_ARCHETYPES: Record<MobKind, MobArchetypeSpec> = {
  cinderThrall: {
    kind: 'cinderThrall',
    name: 'Cinder Thrall',
    maxHp: 260,
    shield: 0,
    staggerMax: 160,
    speed: 6.4,
    radius: 0.45,
    height: 1.65,
    meleeRange: 2.1,
    meleeDamage: 42,
    attackCooldownTicks: ticks(1.05),
  },
  ashguardBulwark: {
    kind: 'ashguardBulwark',
    name: 'Ashguard Bulwark',
    maxHp: 760,
    shield: 360,
    staggerMax: 340,
    speed: 3.4,
    radius: 0.6,
    height: 2.15,
    meleeRange: 2.6,
    meleeDamage: 75,
    attackCooldownTicks: ticks(1.8),
  },
  pyreWarden: {
    kind: 'pyreWarden',
    name: 'Pyre Warden',
    maxHp: 460,
    shield: 0,
    staggerMax: 240,
    speed: 3.8,
    radius: 0.48,
    height: 1.95,
    meleeRange: 2.2,
    meleeDamage: 45,
    attackCooldownTicks: ticks(3.2),
  },
  oathHound: {
    kind: 'oathHound',
    name: 'Oath Hound',
    maxHp: 380,
    shield: 0,
    staggerMax: 200,
    speed: 7.4,
    radius: 0.5,
    height: 1.15,
    meleeRange: 2.2,
    meleeDamage: 58,
    attackCooldownTicks: ticks(2.8),
  },
};

export const THRALL_POP = {
  radius: 3.0,
  durationTicks: ticks(0.75),
  damage: 95,
  knockback: 5.5,
} as const;

export const WARDEN_MORTAR = {
  minRange: 6.5,
  maxRange: 28,
  preferredRange: 16,
  radius: 3.4,
  durationTicks: ticks(1.35),
  damage: 115,
  knockback: 4.5,
} as const;

export const HOUND_LUNGE = {
  triggerRange: 11.5,
  crouchTicks: ticks(0.65),
  length: 9.5,
  width: 1.5,
  damage: 110,
  knockback: 7.5,
} as const;

const BULWARK_STAGGER_TICKS = ticks(2.0);
const MOB_STAGGER_TICKS = ticks(1.6);

/**
 * Returns true if an Ashguard Bulwark's intact frontal tower shield blocks an incoming attack
 * originating from `incomingFrom` (within ±65 degrees of the Bulwark's facing direction).
 */
export const isBulwarkShieldBlocking = (mob: MobState, incomingFrom: V3): boolean => {
  if (mob.kind !== 'ashguardBulwark' || !mob.alive || mob.shield <= 0 || mob.staggeredTicks > 0) {
    return false;
  }
  const dx = incomingFrom.x - mob.pos.x;
  const dz = incomingFrom.z - mob.pos.z;
  const d = flatLen(dx, dz);
  if (d < 1e-5) return false;
  const forward = levelDir(mob.yaw);
  const cosAngle = (forward.x * dx + forward.z * dz) / d;
  return cosAngle >= BULWARK_SHIELD_COS;
};

interface InternalMob {
  state: MobState;
  staggerMax: number;
  cooldownTicks: number;
  /** Oath Hound crouch-lunge state. */
  lungeTicks: number;
  lungeOrigin: V3;
  lungeYaw: number;
  lungeTelegraphId: number;
}

interface PendingCircleBlast {
  id: number;
  sourceId: number;
  kind: 'thrallPop' | 'wardenMortar';
  mobKind: MobKind;
  pos: V3;
  radius: number;
  damage: number;
  knockback: number;
  elapsedTicks: number;
  durationTicks: number;
}

export interface MobSpawnRequest {
  kind: MobKind;
  pos: V3;
  yaw?: number;
}

export interface MobManagerOptions {
  hpMult?: number;
  damageMult?: number;
  startId?: number;
  startTelegraphId?: number;
}

const turnToward = (current: number, target: number, maxStep: number): number => {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + clamp(diff, -maxStep, maxStep);
};

export class MobManager {
  private readonly mobs: InternalMob[] = [];
  private readonly blasts: PendingCircleBlast[] = [];
  private readonly hpMult: number;
  private readonly damageMult: number;
  private nextMobId: number;
  private nextTelegraphId: number;

  constructor(options: MobManagerOptions = {}) {
    this.hpMult = options.hpMult ?? 1;
    this.damageMult = options.damageMult ?? 1;
    this.nextMobId = options.startId ?? 10_000;
    this.nextTelegraphId = options.startTelegraphId ?? 50_000;
  }

  livingCount(): number {
    let count = 0;
    for (const entry of this.mobs) {
      if (entry.state.alive) count++;
    }
    return count;
  }

  getMobs(): MobState[] {
    const out: MobState[] = [];
    for (const entry of this.mobs) {
      if (entry.state.alive) out.push(entry.state);
    }
    return out;
  }

  getMobById(mobId: number): MobState | undefined {
    return this.mobs.find((m) => m.state.id === mobId)?.state;
  }

  clear(): void {
    this.mobs.length = 0;
    this.blasts.length = 0;
  }

  /**
   * Spawns a Crucible mob if living count is strictly below `MAX_CONCURRENT_MOBS` (16).
   * Returns null when the concurrent cap has been reached.
   */
  spawn(kind: MobKind, pos: V3, yaw = 0, events?: RaidEvent[]): MobState | null {
    if (this.livingCount() >= MAX_CONCURRENT_MOBS) return null;
    const spec = MOB_ARCHETYPES[kind];
    const maxHp = Math.round(spec.maxHp * this.hpMult);
    const shield = Math.round(spec.shield * this.hpMult);
    const id = this.nextMobId++;
    const state: MobState = {
      id,
      kind,
      pos: clone(pos),
      prevPos: clone(pos),
      yaw,
      hp: maxHp,
      maxHp,
      shield,
      stagger: 0,
      staggeredTicks: 0,
      attackTick: 0,
      targetUnitId: null,
      alive: true,
    };
    this.mobs.push({
      state,
      staggerMax: spec.staggerMax,
      cooldownTicks: ticks(0.6),
      lungeTicks: 0,
      lungeOrigin: clone(pos),
      lungeYaw: yaw,
      lungeTelegraphId: 0,
    });
    events?.push({ type: 'mobSpawned', mobId: id, kind, pos: clone(pos) });
    return state;
  }

  spawnWave(specs: readonly MobSpawnRequest[], events?: RaidEvent[]): MobState[] {
    const spawned: MobState[] = [];
    for (const req of specs) {
      const m = this.spawn(req.kind, req.pos, req.yaw ?? 0, events);
      if (m) spawned.push(m);
    }
    return spawned;
  }

  applyDamage(mobId: number, input: RaidDamageInput, events?: RaidEvent[]): RaidDamageResult {
    const entry = this.mobs.find((m) => m.state.id === mobId);
    if (!entry || !entry.state.alive || input.amount <= 0) {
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

    const mob = entry.state;
    const incomingFrom = input.sourcePos ?? input.hitPos;
    const blockedByTowerShield =
      !input.ignoreShield &&
      incomingFrom !== undefined &&
      isBulwarkShieldBlocking(mob, incomingFrom);

    let shieldDamage = 0;
    let shieldBroken = false;
    let damageDealt = 0;
    let staggerAdded = 0;
    let staggered = false;

    if (blockedByTowerShield) {
      const mult = input.isDetonation ? 2.5 : 0.25;
      const rawShieldHit = Math.round(input.amount * mult);
      shieldDamage = Math.min(mob.shield, rawShieldHit);
      mob.shield = Math.max(0, mob.shield - shieldDamage);
      if (mob.shield <= 0) {
        shieldBroken = true;
        mob.staggeredTicks = Math.max(mob.staggeredTicks, BULWARK_STAGGER_TICKS);
        mob.stagger = 0;
        staggered = true;
      }
      return {
        applied: true,
        blocked: !shieldBroken,
        weakpoint: false,
        staggered,
        shieldBroken,
        damageDealt: 0,
        shieldDamage,
        staggerAdded: 0,
        killed: false,
      };
    }

    // Unblocked hit (flanked Bulwark, broken shield, or non-Bulwark archetype).
    const staggerBonus = mob.staggeredTicks > 0 ? 1.35 : 1.0;
    let remaining = Math.round(input.amount * staggerBonus);

    // If a non-frontal shield still exists on a non-bulwark or detonation bypasses, strip it cleanly.
    if (mob.shield > 0 && input.isDetonation) {
      shieldDamage = Math.min(mob.shield, Math.round(remaining * 2.0));
      mob.shield = Math.max(0, mob.shield - shieldDamage);
      if (mob.shield <= 0) {
        shieldBroken = true;
        mob.staggeredTicks = Math.max(mob.staggeredTicks, BULWARK_STAGGER_TICKS);
        staggered = true;
      }
    }

    damageDealt = Math.min(mob.hp, remaining);
    mob.hp = Math.max(0, mob.hp - damageDealt);

    // Stagger accumulation
    const baseStagger = input.stagger ?? Math.round(input.amount * 0.45);
    if (mob.hp > 0 && mob.staggeredTicks <= 0 && baseStagger > 0) {
      staggerAdded = baseStagger;
      mob.stagger = Math.min(entry.staggerMax, mob.stagger + staggerAdded);
      if (mob.stagger >= entry.staggerMax) {
        mob.stagger = 0;
        mob.staggeredTicks = MOB_STAGGER_TICKS;
        entry.lungeTicks = 0;
        staggered = true;
      }
    }

    let killed = false;
    if (mob.hp <= 0) {
      mob.alive = false;
      killed = true;
      entry.lungeTicks = 0;
      events?.push({
        type: 'mobDefeated',
        mobId: mob.id,
        kind: mob.kind,
        pos: clone(mob.pos),
        killerUnitId: input.sourceUnitId ?? null,
      });

      // Cinder Thralls emit a small telegraphed ember pop on death.
      if (mob.kind === 'cinderThrall') {
        this.blasts.push({
          id: this.nextTelegraphId++,
          sourceId: mob.id,
          kind: 'thrallPop',
          mobKind: 'cinderThrall',
          pos: clone(mob.pos),
          radius: THRALL_POP.radius,
          damage: Math.round(THRALL_POP.damage * this.damageMult),
          knockback: THRALL_POP.knockback,
          elapsedTicks: 0,
          durationTicks: THRALL_POP.durationTicks,
        });
      }
    }

    return {
      applied: true,
      blocked: false,
      weakpoint: false,
      staggered,
      shieldBroken,
      damageDealt,
      shieldDamage,
      staggerAdded,
      killed,
    };
  }

  getTelegraphs(): Telegraph[] {
    const out: Telegraph[] = [];
    for (const blast of this.blasts) {
      const remaining = Math.max(0, blast.durationTicks - blast.elapsedTicks);
      out.push({
        id: blast.id,
        sourceId: blast.sourceId,
        kind: blast.kind,
        shape: 'circle',
        pos: clone(blast.pos),
        yaw: 0,
        radius: blast.radius,
        progress: clamp(blast.elapsedTicks / Math.max(1, blast.durationTicks), 0, 1),
        remainingTicks: remaining,
        durationTicks: blast.durationTicks,
        active: false,
        severity: 'medium',
      });
    }
    for (const entry of this.mobs) {
      if (!entry.state.alive || entry.state.kind !== 'oathHound' || entry.lungeTicks <= 0) continue;
      const elapsed = HOUND_LUNGE.crouchTicks - entry.lungeTicks;
      out.push({
        id: entry.lungeTelegraphId,
        sourceId: entry.state.id,
        kind: 'houndLunge',
        shape: 'line',
        pos: clone(entry.lungeOrigin),
        yaw: entry.lungeYaw,
        radius: HOUND_LUNGE.length,
        width: HOUND_LUNGE.width,
        progress: clamp(elapsed / HOUND_LUNGE.crouchTicks, 0, 1),
        remainingTicks: entry.lungeTicks,
        durationTicks: HOUND_LUNGE.crouchTicks,
        active: false,
        severity: 'medium',
      });
    }
    return out;
  }

  step(heroes: readonly RaidHeroInput[], _tick: number): RaidEvent[] {
    const events: RaidEvent[] = [];
    const livingHeroes = heroes.filter((h) => h.alive);

    // 1. Advance pending telegraphed circle blasts (Thrall death pops & Warden mortars).
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const blast = this.blasts[i]!;
      blast.elapsedTicks++;
      if (blast.elapsedTicks >= blast.durationTicks) {
        const hitUnitIds: number[] = [];
        for (const hero of livingHeroes) {
          const dx = hero.pos.x - blast.pos.x;
          const dz = hero.pos.z - blast.pos.z;
          const dy = Math.abs(hero.pos.y - blast.pos.y);
          const dist = flatLen(dx, dz);
          if (dist <= blast.radius && dy <= 3.0) {
            hitUnitIds.push(hero.id);
            const nx = dist > 1e-4 ? dx / dist : 0;
            const nz = dist > 1e-4 ? dz / dist : 1;
            events.push({
              type: 'heroHit',
              unitId: hero.id,
              sourceId: blast.sourceId,
              attack: blast.kind,
              damage: blast.damage,
              knockback: v3(nx * blast.knockback, 2.5, nz * blast.knockback),
            });
          }
        }
        events.push({
          type: 'mobAttackImpact',
          mobId: blast.sourceId,
          kind: blast.mobKind,
          pos: clone(blast.pos),
          radius: blast.radius,
          damage: blast.damage,
          hitUnitIds,
        });
        this.blasts.splice(i, 1);
      }
    }

    // 2. Step each living mob deterministically.
    for (const entry of this.mobs) {
      const mob = entry.state;
      if (!mob.alive) continue;
      mob.prevPos = clone(mob.pos);

      if (mob.staggeredTicks > 0) {
        mob.staggeredTicks--;
        continue;
      }

      if (entry.cooldownTicks > 0) entry.cooldownTicks--;
      if (mob.attackTick > 0) mob.attackTick--;

      // Pick nearest living hero deterministically (tie-break by hero id).
      let target: RaidHeroInput | null = null;
      let bestDist = Infinity;
      for (const h of livingHeroes) {
        const d = flatLen(h.pos.x - mob.pos.x, h.pos.z - mob.pos.z);
        if (d < bestDist - 1e-6 || (Math.abs(d - bestDist) <= 1e-6 && target !== null && h.id < target.id)) {
          bestDist = d;
          target = h;
        }
      }
      mob.targetUnitId = target ? target.id : null;
      if (!target) continue;

      const spec = MOB_ARCHETYPES[mob.kind];
      const dx = target.pos.x - mob.pos.x;
      const dz = target.pos.z - mob.pos.z;
      const desiredYaw = yawOf(dx, dz);

      if (mob.kind === 'oathHound') {
        this.stepHound(entry, target, bestDist, desiredYaw, livingHeroes, events);
      } else if (mob.kind === 'pyreWarden') {
        this.stepWarden(entry, target, bestDist, desiredYaw, spec);
      } else {
        this.stepMeleeMob(entry, target, bestDist, desiredYaw, spec, events);
      }
    }

    // Prune dead mobs from active list so array stays small.
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      if (!this.mobs[i]!.state.alive) this.mobs.splice(i, 1);
    }

    return events;
  }

  private stepMeleeMob(
    entry: InternalMob,
    target: RaidHeroInput,
    dist: number,
    desiredYaw: number,
    spec: MobArchetypeSpec,
    events: RaidEvent[],
  ): void {
    const mob = entry.state;
    // Bulwarks turn more slowly so flanking heroes can get behind their frontal ±65° tower shield.
    const turnRate = mob.kind === 'ashguardBulwark' ? 3.2 * DT : 8.5 * DT;
    mob.yaw = turnToward(mob.yaw, desiredYaw, turnRate);

    if (dist > spec.meleeRange * 0.85) {
      const dir = levelDir(mob.yaw);
      const stepDist = Math.min(spec.speed * DT, Math.max(0, dist - spec.meleeRange * 0.75));
      mob.pos = addScaled(mob.pos, dir, stepDist);
    }

    if (dist <= spec.meleeRange && entry.cooldownTicks <= 0) {
      entry.cooldownTicks = spec.attackCooldownTicks;
      mob.attackTick = ticks(0.35);
      const dmg = Math.round(spec.meleeDamage * this.damageMult);
      const dir = levelDir(mob.yaw);
      events.push({
        type: 'heroHit',
        unitId: target.id,
        sourceId: mob.id,
        attack: mob.kind,
        damage: dmg,
        knockback: v3(dir.x * 3.5, 1.0, dir.z * 3.5),
      });
      events.push({
        type: 'mobAttackImpact',
        mobId: mob.id,
        kind: mob.kind,
        pos: clone(target.pos),
        radius: spec.meleeRange,
        damage: dmg,
        hitUnitIds: [target.id],
      });
    }
  }

  private stepWarden(
    entry: InternalMob,
    target: RaidHeroInput,
    dist: number,
    desiredYaw: number,
    spec: MobArchetypeSpec,
  ): void {
    const mob = entry.state;
    mob.yaw = turnToward(mob.yaw, desiredYaw, 6.0 * DT);

    // Maintain artillery spacing: close in if too far, back off slightly if crowded.
    const dir = levelDir(mob.yaw);
    if (dist > WARDEN_MORTAR.preferredRange + 3) {
      mob.pos = addScaled(mob.pos, dir, spec.speed * DT);
    } else if (dist < WARDEN_MORTAR.minRange) {
      mob.pos = addScaled(mob.pos, dir, -spec.speed * 0.65 * DT);
    }

    if (dist <= WARDEN_MORTAR.maxRange && entry.cooldownTicks <= 0) {
      entry.cooldownTicks = spec.attackCooldownTicks;
      mob.attackTick = ticks(0.5);
      this.blasts.push({
        id: this.nextTelegraphId++,
        sourceId: mob.id,
        kind: 'wardenMortar',
        mobKind: 'pyreWarden',
        pos: clone(target.pos),
        radius: WARDEN_MORTAR.radius,
        damage: Math.round(WARDEN_MORTAR.damage * this.damageMult),
        knockback: WARDEN_MORTAR.knockback,
        elapsedTicks: 0,
        durationTicks: WARDEN_MORTAR.durationTicks,
      });
    }
  }

  private stepHound(
    entry: InternalMob,
    target: RaidHeroInput,
    dist: number,
    desiredYaw: number,
    livingHeroes: readonly RaidHeroInput[],
    events: RaidEvent[],
  ): void {
    const mob = entry.state;
    const spec = MOB_ARCHETYPES.oathHound;

    if (entry.lungeTicks > 0) {
      entry.lungeTicks--;
      mob.yaw = entry.lungeYaw;
      if (entry.lungeTicks === 0) {
        // Execute lunge along the telegraphed line!
        const dir = levelDir(entry.lungeYaw);
        const start = clone(entry.lungeOrigin);
        const end = addScaled(start, dir, HOUND_LUNGE.length);
        mob.pos = clone(end);
        mob.attackTick = ticks(0.35);
        entry.cooldownTicks = spec.attackCooldownTicks;

        const dmg = Math.round(HOUND_LUNGE.damage * this.damageMult);
        const hitHalfWidth = HOUND_LUNGE.width / 2 + 0.45;
        const hitUnitIds: number[] = [];
        for (const h of livingHeroes) {
          if (Math.abs(h.pos.y - start.y) > 2.6) continue;
          const dLine = pointSegmentDistance2D(h.pos.x, h.pos.z, start.x, start.z, end.x, end.z);
          if (dLine <= hitHalfWidth) {
            hitUnitIds.push(h.id);
            events.push({
              type: 'heroHit',
              unitId: h.id,
              sourceId: mob.id,
              attack: 'houndLunge',
              damage: dmg,
              knockback: v3(dir.x * HOUND_LUNGE.knockback, 2.0, dir.z * HOUND_LUNGE.knockback),
            });
          }
        }
        events.push({
          type: 'mobAttackImpact',
          mobId: mob.id,
          kind: 'oathHound',
          pos: clone(end),
          radius: HOUND_LUNGE.width,
          damage: dmg,
          hitUnitIds,
        });
      }
      return;
    }

    mob.yaw = turnToward(mob.yaw, desiredYaw, 10.0 * DT);

    // Begin 0.65s crouch-lunge line telegraph when in strike range.
    if (dist <= HOUND_LUNGE.triggerRange && entry.cooldownTicks <= 0) {
      entry.lungeTicks = HOUND_LUNGE.crouchTicks;
      entry.lungeOrigin = clone(mob.pos);
      entry.lungeYaw = desiredYaw;
      entry.lungeTelegraphId = this.nextTelegraphId++;
      mob.yaw = desiredYaw;
      return;
    }

    // Fast flanking sprint toward target.
    if (dist > spec.meleeRange * 0.8) {
      const dir = levelDir(mob.yaw);
      mob.pos = addScaled(mob.pos, dir, spec.speed * DT);
    }
  }
}
