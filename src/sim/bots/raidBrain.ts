// Pure deterministic bot intelligence helpers for Raid encounters (Co-op and PvPvE).
//
// Evaluates ground telegraph danger across circle/cone/ring/line shapes, computes
// shape-aware evasion vectors, and prioritizes active Seals, Cataclysm Nova stagger
// interrupts, Stagger Break burn windows, Primed Detonator targets, and Extraction.

import { CRUCIBLE_LAYOUT } from '../maps/crucible';
import type { MobKind, RaidSnapshot, Telegraph } from '../raid/types';
import { type V3, clamp, clone, flatLen, levelDir, v3, yawOf } from '../vec';

export type RaidTargetKind =
  | 'seal'
  | 'boonDais'
  | 'boss'
  | 'bossStagger'
  | 'bossWeakpoint'
  | 'mob'
  | 'extraction';

export interface RaidBotDecision {
  kind: RaidTargetKind;
  /** Target boss or mob unit ID, or null for positional objectives (seal/boonDais/extraction). */
  targetId: number | null;
  /** World-space position to move toward or aim at. */
  pos: V3;
  /** Priority weight (higher = more urgent). */
  priority: number;
  /** True when the bot should fire a Detonator ability (Primed target, Boss Aegis, or Cataclysm break). */
  preferDetonator: boolean;
  /** Unit horizontal escape vector if currently standing inside a telegraph, otherwise null. */
  evadeDir: V3 | null;
}

const angleDiff = (a: number, b: number): number => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
};

const normalizeFlat = (x: number, z: number): V3 => {
  const l = flatLen(x, z);
  return l > 1e-6 ? v3(x / l, 0, z / l) : v3(1, 0, 0);
};

/** Evaluates danger contribution (0 if outside, > 0 inside) from a single telegraph at `pos`. */
const singleTelegraphDanger = (pos: V3, t: Telegraph, margin = 0): number => {
  const dy = Math.abs(pos.y - t.pos.y);
  const maxVertical = t.shape === 'line' ? 3.0 : 3.5;
  if (dy > maxVertical) return 0;

  const dx = pos.x - t.pos.x;
  const dz = pos.z - t.pos.z;
  const dist = flatLen(dx, dz);

  let depth = 0; // 0..1 proximity depth inside hazard (higher = deeper inside)

  if (t.shape === 'circle') {
    const r = t.radius + margin;
    if (dist > r) return 0;
    depth = 1 - dist / Math.max(0.1, r);
  } else if (t.shape === 'ring') {
    const inner = Math.max(0, (t.innerRadius ?? 0) - margin);
    const outer = t.radius + margin;
    if (dist < inner || dist > outer) return 0;
    const mid = (inner + outer) * 0.5;
    const halfBand = Math.max(0.1, (outer - inner) * 0.5);
    depth = 1 - Math.abs(dist - mid) / halfBand;
  } else if (t.shape === 'cone') {
    const r = t.radius + margin;
    if (dist > r) return 0;
    const halfAngle = (t.angle ?? Math.PI / 2) * 0.5 + (margin > 0 ? 0.08 : 0);
    if (dist > 1e-4) {
      const toYaw = yawOf(dx, dz);
      const aDiff = angleDiff(t.yaw, toYaw);
      if (aDiff > halfAngle) return 0;
      const radialDepth = 1 - dist / Math.max(0.1, r);
      const angularDepth = 1 - aDiff / Math.max(0.05, halfAngle);
      depth = 0.5 * radialDepth + 0.5 * angularDepth;
    } else {
      depth = 1;
    }
  } else if (t.shape === 'line') {
    const fwd = levelDir(t.yaw);
    const rightX = -fwd.z;
    const rightZ = fwd.x;
    const along = dx * fwd.x + dz * fwd.z;
    const across = Math.abs(dx * rightX + dz * rightZ);
    const halfW = (t.width ?? 1.5) * 0.5 + margin;
    if (along < -margin || along > t.radius + margin || across > halfW) return 0;
    depth = 1 - across / Math.max(0.1, halfW);
  }

  const severityWeight = t.severity === 'high' ? 2.0 : 1.0;
  const urgency = 0.5 + 0.5 * clamp(t.progress, 0, 1);
  const activeBoost = t.active ? 1.5 : 1.0;
  const depthWeight = 0.6 + 0.6 * clamp(depth, 0, 1);
  return severityWeight * urgency * activeBoost * depthWeight;
};

/**
 * Returns total telegraph threat score at `pos` (0 when safely outside all telegraphs).
 */
export const telegraphDangerAt = (pos: V3, telegraphs: readonly Telegraph[]): number => {
  let total = 0;
  for (const t of telegraphs) {
    total += singleTelegraphDanger(pos, t, 0);
  }
  return total;
};

/**
 * Computes a horizontal unit escape vector (`y = 0`) pointing out of active telegraphs,
 * or `null` if `pos` is currently safe.
 */
export const evadeTelegraphDir = (pos: V3, telegraphs: readonly Telegraph[]): V3 | null => {
  const currentDanger = telegraphDangerAt(pos, telegraphs);
  if (currentDanger <= 0) return null;

  const candidates: V3[] = [];

  // 1. Add shape-aware shortest escape directions for each threatening telegraph.
  for (const t of telegraphs) {
    if (singleTelegraphDanger(pos, t, 0) <= 0) continue;
    const dx = pos.x - t.pos.x;
    const dz = pos.z - t.pos.z;
    const dist = flatLen(dx, dz);

    if (t.shape === 'circle') {
      candidates.push(dist > 1e-4 ? normalizeFlat(dx, dz) : v3(1, 0, 0));
    } else if (t.shape === 'ring') {
      const radialOut = dist > 1e-4 ? normalizeFlat(dx, dz) : v3(1, 0, 0);
      candidates.push(radialOut);
      if ((t.innerRadius ?? 0) >= 1.2) {
        candidates.push(v3(-radialOut.x, 0, -radialOut.z));
      }
    } else if (t.shape === 'cone') {
      const fwd = levelDir(t.yaw);
      const right = v3(-fwd.z, 0, fwd.x);
      const side = dx * right.x + dz * right.z >= 0 ? 1 : -1;
      // Lateral sidestep out of the cone edge is usually shorter than backing out of full cleave reach.
      candidates.push(normalizeFlat(right.x * side, right.z * side));
      candidates.push(normalizeFlat(-fwd.x, -fwd.z));
      if (dist > 1e-4) candidates.push(normalizeFlat(dx, dz));
    } else if (t.shape === 'line') {
      const fwd = levelDir(t.yaw);
      const right = v3(-fwd.z, 0, fwd.x);
      const side = dx * right.x + dz * right.z >= 0 ? 1 : -1;
      candidates.push(normalizeFlat(right.x * side, right.z * side));
      candidates.push(normalizeFlat(-right.x * side, -right.z * side));
    }
  }

  // 2. Add 8 evenly spaced compass directions so overlapping telegraphs always find a safe corridor.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    candidates.push(v3(Math.cos(a), 0, Math.sin(a)));
  }

  // Score every candidate direction by checking danger at short (2.2 m), mid (4.2 m), and far (7.0 m) steps.
  const evalDanger = (dir: V3, step: number): number => {
    const sample = v3(pos.x + dir.x * step, pos.y, pos.z + dir.z * step);
    let sum = 0;
    for (const t of telegraphs) sum += singleTelegraphDanger(sample, t, 0.35);
    return sum;
  };

  let bestDir = candidates[0] ?? v3(1, 0, 0);
  let bestScore = Infinity;

  for (const dir of candidates) {
    const score = evalDanger(dir, 2.2) * 0.5 + evalDanger(dir, 4.2) * 1.0 + evalDanger(dir, 7.0) * 0.35;
    if (score < bestScore - 1e-6) {
      bestScore = score;
      bestDir = dir;
    }
  }

  return normalizeFlat(bestDir.x, bestDir.z);
};

const MOB_THREAT_WEIGHT: Record<MobKind, number> = {
  pyreWarden: 1.35,
  oathHound: 1.25,
  cinderThrall: 1.05,
  ashguardBulwark: 0.9,
};

const toIdSet = (primedUnitIds?: ReadonlySet<number> | readonly number[]): ReadonlySet<number> => {
  if (!primedUnitIds) return new Set<number>();
  return primedUnitIds instanceof Set ? primedUnitIds : new Set<number>(primedUnitIds);
};

/**
 * Pure Raid tactical decision helper for ally/PvPvE bots:
 * - Evades active telegraphs
 * - Focuses active Oath Seals during the Seals stage
 * - Interrupts Malrik's Cataclysm Nova by hammering the Stagger Bar
 * - Exploits Staggered Break weakpoints
 * - Prioritizes Detonators on Primed targets and Boss Oath Aegis shields
 * - Contests the Extraction Beacon in PvPvE Crownfall
 */
export const chooseRaidTarget = (
  botPos: V3,
  botTeam: number,
  raidView: RaidSnapshot,
  primedUnitIds?: ReadonlySet<number> | readonly number[],
): RaidBotDecision | null => {
  if (raidView.stage === 'victory' || raidView.stage === 'defeat') return null;

  const primed = toIdSet(primedUnitIds);
  const evadeDir = evadeTelegraphDir(botPos, raidView.telegraphs);
  const livingMobs = raidView.mobs.filter((m) => m.alive);
  const boss = raidView.boss;

  // Helper: find best Primed living mob (closest within optional maxRange).
  const findBestPrimedMob = (maxRange: number) => {
    let best: (typeof livingMobs)[number] | null = null;
    let bestScore = -Infinity;
    for (const m of livingMobs) {
      if (!primed.has(m.id)) continue;
      const d = flatLen(m.pos.x - botPos.x, m.pos.z - botPos.z);
      if (d > maxRange) continue;
      const score = MOB_THREAT_WEIGHT[m.kind] * 30 - d;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  };

  // ------------------------------------------------------------------ Stage 1: Oath Seals
  if (raidView.stage === 'seals') {
    const primedNear = findBestPrimedMob(14);
    if (primedNear) {
      return {
        kind: 'mob',
        targetId: primedNear.id,
        pos: clone(primedNear.pos),
        priority: 92,
        preferDetonator: true,
        evadeDir,
      };
    }

    const activeSeals = raidView.seals.filter((s) => !s.completed);
    if (activeSeals.length > 0) {
      let bestSeal = activeSeals[0]!;
      let bestScore = -Infinity;
      for (const s of activeSeals) {
        const d = flatLen(s.pos.x - botPos.x, s.pos.z - botPos.z);
        const contestBoost = s.contested ? 18 : 0;
        const progressBoost = s.leader === botTeam ? s.progress * 14 : s.leader >= 0 ? 12 : 0;
        const score = 100 + contestBoost + progressBoost - d;
        if (score > bestScore) {
          bestScore = score;
          bestSeal = s;
        }
      }
      return {
        kind: 'seal',
        targetId: null,
        pos: clone(bestSeal.pos),
        priority: 90,
        preferDetonator: false,
        evadeDir,
      };
    }
  }

  // ------------------------------------------------------------------ Stage 2: Boon Draft
  if (raidView.stage === 'boonDraft') {
    return {
      kind: 'boonDais',
      targetId: null,
      pos: clone(CRUCIBLE_LAYOUT.boonDais),
      priority: 80,
      preferDetonator: false,
      evadeDir,
    };
  }

  // ------------------------------------------------------------------ Stage 4: Extraction (PvPvE)
  if (raidView.stage === 'extraction') {
    const primedNearBeacon = findBestPrimedMob(12);
    if (primedNearBeacon && raidView.extraction.holder === botTeam && !raidView.extraction.contested) {
      return {
        kind: 'mob',
        targetId: primedNearBeacon.id,
        pos: clone(primedNearBeacon.pos),
        priority: 92,
        preferDetonator: true,
        evadeDir,
      };
    }
    return {
      kind: 'extraction',
      targetId: null,
      pos: clone(raidView.extraction.pos),
      priority: 96,
      preferDetonator: false,
      evadeDir,
    };
  }

  // ------------------------------------------------------------------ Stage 3: Boss Encounter
  const bossVulnerable = boss.alive && boss.invulnTicks <= 0;

  // 1. Emergency: Break Malrik's 4.5 s Cataclysm Nova Stagger bar!
  if (bossVulnerable && boss.attack === 'cataclysmNova') {
    return {
      kind: 'bossStagger',
      targetId: boss.id,
      pos: clone(boss.weakpointPos),
      priority: 100,
      preferDetonator: true,
      evadeDir,
    };
  }

  // 2. Burn window: Boss is in 4.0 s Staggered Break (1.65x damage + lowered weakpoint).
  if (bossVulnerable && boss.staggeredTicks > 0) {
    return {
      kind: 'bossWeakpoint',
      targetId: boss.id,
      pos: clone(boss.weakpointPos),
      priority: 94,
      preferDetonator: primed.has(boss.id),
      evadeDir,
    };
  }

  // 3. Primed Detonator priority: detonate any Primed boss or mob for burst + Stagger!
  if (bossVulnerable && primed.has(boss.id)) {
    return {
      kind: 'boss',
      targetId: boss.id,
      pos: clone(boss.weakpointPos),
      priority: 91,
      preferDetonator: true,
      evadeDir,
    };
  }
  const primedMob = findBestPrimedMob(32);
  if (primedMob) {
    return {
      kind: 'mob',
      targetId: primedMob.id,
      pos: clone(primedMob.pos),
      priority: 90,
      preferDetonator: true,
      evadeDir,
    };
  }

  // 4. Shatter Malrik's Phase 2 Oath Aegis shield with Detonators.
  if (bossVulnerable && boss.shield > 0) {
    return {
      kind: 'boss',
      targetId: boss.id,
      pos: clone(boss.weakpointPos),
      priority: 85,
      preferDetonator: true,
      evadeDir,
    };
  }

  // 5. Clear threatening adds (or all adds while boss is invulnerable mid-transition).
  if (livingMobs.length > 0) {
    let bestMob: (typeof livingMobs)[number] | null = null;
    let bestScore = -Infinity;
    for (const m of livingMobs) {
      const d = flatLen(m.pos.x - botPos.x, m.pos.z - botPos.z);
      const isUrgentAdd =
        !bossVulnerable ||
        ((m.kind === 'pyreWarden' || m.kind === 'oathHound') && d <= 22) ||
        d <= 10;
      if (!isUrgentAdd) continue;
      const score = MOB_THREAT_WEIGHT[m.kind] * 25 - d;
      if (score > bestScore) {
        bestScore = score;
        bestMob = m;
      }
    }
    if (bestMob) {
      return {
        kind: 'mob',
        targetId: bestMob.id,
        pos: clone(bestMob.pos),
        priority: bossVulnerable ? 78 : 88,
        preferDetonator: bestMob.shield > 0,
        evadeDir,
      };
    }
  }

  // 6. Default: focus Malrik, The Ashen Sovereign.
  if (boss.alive) {
    return {
      kind: 'boss',
      targetId: boss.id,
      pos: clone(boss.weakpointPos),
      priority: 72,
      preferDetonator: false,
      evadeDir,
    };
  }

  return null;
};
