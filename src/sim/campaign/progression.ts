// Oathfire Campaign RPG Progression: Polynomial XP Curve (Lv 1-50),
// 12-Node Oath Talent Constellation (3 Paths x 3 Ranks), Hyperbolic EHP Armor,
// PRD Crit Constants, and Orthogonal 4-Bucket Power Aggregation.
//
// Strictly isolated to PvE Campaign / Co-op Raid / Gauntlet — zero PvP impact.

import type { RelicItem, RelicSetId, RelicSlot } from './relics';
import { RELIC_SETS, relicStatsAtLevel } from './relics';

export const MAX_CAMPAIGN_LEVEL = 50;
export const ASCENSION_XP_STEP = 12_000;
export const MAX_ASCENSION_STAT_RANKS = 40;
export const ARMOR_EHP_K = 100;

/** Polynomial XP required to advance from level `L` to `L + 1` (Lv 2 inside 2-4 min). */
export const xpForLevel = (level: number): number => {
  const l = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(level)));
  return Math.round(120 + 65 * Math.pow(l, 1.75));
};

/** Cumulative XP threshold required to reach `level` (Lv 1 = 0). */
export const totalXpForLevel = (level: number): number => {
  const target = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(level)));
  let sum = 0;
  for (let l = 1; l < target; l++) sum += xpForLevel(l);
  return sum;
};

export interface LevelProgress {
  readonly level: number;
  readonly totalXp: number;
  readonly intoLevel: number;
  readonly neededForNext: number;
  readonly fraction: number;
  readonly maxLevel: boolean;
  /** Infinite Sovereign Ascension Paragon rank earned past Level 50 (every 12,000 overflow XP). */
  readonly ascensionRank: number;
  readonly ascensionIntoRank: number;
  readonly ascensionNeeded: number;
  readonly ascensionFraction: number;
}

export const levelFromXp = (totalXp: number): LevelProgress => {
  const safeXp = Number.isFinite(totalXp) && totalXp > 0 ? Math.floor(totalXp) : 0;
  let level = 1;
  let remaining = safeXp;
  while (level < MAX_CAMPAIGN_LEVEL) {
    const need = xpForLevel(level);
    if (remaining < need) {
      return {
        level,
        totalXp: safeXp,
        intoLevel: remaining,
        neededForNext: need,
        fraction: remaining / need,
        maxLevel: false,
        ascensionRank: 0,
        ascensionIntoRank: 0,
        ascensionNeeded: ASCENSION_XP_STEP,
        ascensionFraction: 0,
      };
    }
    remaining -= need;
    level++;
  }
  const capNeed = xpForLevel(MAX_CAMPAIGN_LEVEL);
  const ascensionRank = Math.floor(remaining / ASCENSION_XP_STEP);
  const ascensionIntoRank = remaining % ASCENSION_XP_STEP;
  return {
    level: MAX_CAMPAIGN_LEVEL,
    totalXp: safeXp,
    intoLevel: capNeed,
    neededForNext: capNeed,
    fraction: 1,
    maxLevel: true,
    ascensionRank,
    ascensionIntoRank,
    ascensionNeeded: ASCENSION_XP_STEP,
    ascensionFraction: ascensionIntoRank / ASCENSION_XP_STEP,
  };
};

export interface XpAwardResult {
  readonly prevLevel: number;
  readonly newLevel: number;
  readonly levelsGained: number;
  readonly talentPointsGained: number;
  readonly ascensionsGained: number;
  readonly newAscensionRank: number;
  readonly xpAdded: number;
  readonly after: LevelProgress;
}

export const awardCampaignXp = (currentXp: number, deltaXp: number): XpAwardResult => {
  const add = Number.isFinite(deltaXp) && deltaXp > 0 ? Math.floor(deltaXp) : 0;
  const before = levelFromXp(currentXp);
  const after = levelFromXp(before.totalXp + add);
  const levelsGained = Math.max(0, after.level - before.level);
  const ascensionsGained = Math.max(0, after.ascensionRank - before.ascensionRank);
  return {
    prevLevel: before.level,
    newLevel: after.level,
    levelsGained,
    talentPointsGained: levelsGained,
    ascensionsGained,
    newAscensionRank: after.ascensionRank,
    xpAdded: add,
    after,
  };
};

/** Hyperbolic EHP mitigation: `armor / (armor + 100)` — linear EHP gain per point, never hits 100%. */
export const armorMitigation = (armor: number): number => {
  const a = Number.isFinite(armor) && armor > 0 ? armor : 0;
  return a / (a + ARMOR_EHP_K);
};

/** Exact verified PRD C-constants keyed by nominal probability percentage (v01-04). */
const PRD_TABLE: ReadonlyArray<readonly [number, number]> = [
  [0.05, 0.003802],
  [0.10, 0.014746],
  [0.15, 0.032221],
  [0.20, 0.055704],
  [0.25, 0.084744],
  [0.30, 0.118949],
  [0.35, 0.157983],
  [0.40, 0.201547],
  [0.50, 0.302103],
];

/** Interpolates the exact PRD C-constant for nominal crit probability `p` in `[0, 0.5]`. */
export const prdConstantFor = (p: number): number => {
  if (!Number.isFinite(p) || p <= 0) return 0;
  const clamped = Math.min(0.5, p);
  if (clamped <= PRD_TABLE[0]![0]) return (clamped / PRD_TABLE[0]![0]) * PRD_TABLE[0]![1];
  for (let i = 1; i < PRD_TABLE.length; i++) {
    const [p1, c1] = PRD_TABLE[i]!;
    const [p0, c0] = PRD_TABLE[i - 1]!;
    if (clamped <= p1) {
      const t = (clamped - p0) / (p1 - p0);
      return c0 + (c1 - c0) * t;
    }
  }
  return PRD_TABLE[PRD_TABLE.length - 1]![1];
};

export interface PrdState {
  attempts: number;
}

/** Deterministic Pseudo-Random Distribution crit check that prevents drought & triple-crit spikes. */
export const stepPrdProc = (state: PrdState, nominalChance: number, rng01: number): boolean => {
  const c = prdConstantFor(nominalChance);
  if (c <= 0) return false;
  state.attempts = Math.max(1, state.attempts + 1);
  const prob = Math.min(1, c * state.attempts);
  if (rng01 < prob) {
    state.attempts = 0;
    return true;
  }
  return false;
};

// ------------------------------------------------------------------ Oath Talent Constellation

export type TalentPath = 'flame' | 'stone' | 'wind';

export const TALENT_IDS = [
  'emberstrike',
  'sunderingEdge',
  'chainIgnition',
  'sovereignSlayer',
  'temperedPlate',
  'hearthMending',
  'steadfastOathstep',
  'unbrokenVow',
  'galeCadence',
  'keenEye',
  'treasureHunter',
  'ultimateAscendancy',
] as const;

export type TalentId = (typeof TALENT_IDS)[number];

export interface TalentDef {
  readonly id: TalentId;
  readonly path: TalentPath;
  readonly tier: 1 | 2 | 3 | 4;
  readonly maxRank: 3;
  readonly requires?: TalentId;
  readonly name: string;
  readonly icon: string;
  readonly summary: string;
  readonly perRankLabel: string;
}

export const TALENTS: Readonly<Record<TalentId, TalentDef>> = Object.freeze({
  emberstrike: {
    id: 'emberstrike',
    path: 'flame',
    tier: 1,
    maxRank: 3,
    name: 'Emberstrike',
    icon: 'flame',
    summary: 'Kindles every weapon strike and spell with rising solar fury.',
    perRankLabel: '+7% Power per rank',
  },
  sunderingEdge: {
    id: 'sunderingEdge',
    path: 'flame',
    tier: 2,
    maxRank: 3,
    requires: 'emberstrike',
    name: 'Sundering Edge',
    icon: 'anvil',
    summary: 'Cracks boss posture and amplifies weakpoint devastation.',
    perRankLabel: '+14% Boss Stagger & +8% Crit Damage per rank',
  },
  chainIgnition: {
    id: 'chainIgnition',
    path: 'flame',
    tier: 3,
    maxRank: 3,
    requires: 'sunderingEdge',
    name: 'Chain Ignition',
    icon: 'burst',
    summary: 'Oath Detonations refund ability heat and ignite wider shockwaves.',
    perRankLabel: '+10% Detonation Refund & +5% Power per rank',
  },
  sovereignSlayer: {
    id: 'sovereignSlayer',
    path: 'flame',
    tier: 4,
    maxRank: 3,
    requires: 'chainIgnition',
    name: 'Sovereign Slayer',
    icon: 'crown',
    summary: 'Devastating execution blows against wounded elites and bosses.',
    perRankLabel: '+12% Execute Damage (<35% HP) & +5% Crit Chance per rank',
  },
  temperedPlate: {
    id: 'temperedPlate',
    path: 'stone',
    tier: 1,
    maxRank: 3,
    name: 'Tempered Plate',
    icon: 'shield',
    summary: 'Forges denser Oath-iron plating for linear effective health scaling.',
    perRankLabel: '+16 Armor & +180 Max HP per rank',
  },
  hearthMending: {
    id: 'hearthMending',
    path: 'stone',
    tier: 2,
    maxRank: 3,
    requires: 'temperedPlate',
    name: 'Hearth-Mending',
    icon: 'heart',
    summary: 'Draws restorative warmth straight from every blow you land.',
    perRankLabel: '+3.5% Lifesteal & +120 Max HP per rank',
  },
  steadfastOathstep: {
    id: 'steadfastOathstep',
    path: 'stone',
    tier: 3,
    maxRank: 3,
    requires: 'hearthMending',
    name: 'Steadfast Oathstep',
    icon: 'ward',
    summary: 'Perfect dodges raise a gleaming barrier of dawnlight.',
    perRankLabel: '+140 Oathstep Barrier & +10 Armor per rank',
  },
  unbrokenVow: {
    id: 'unbrokenVow',
    path: 'stone',
    tier: 4,
    maxRank: 3,
    requires: 'steadfastOathstep',
    name: 'Unbroken Vow',
    icon: 'phoenix',
    summary: 'Refuses defeat: revives you once per mission in a burst of golden fire.',
    perRankLabel: 'Phoenix Spark (+35% HP save; +15% more per rank) & +200 Max HP',
  },
  galeCadence: {
    id: 'galeCadence',
    path: 'wind',
    tier: 1,
    maxRank: 3,
    name: 'Gale Cadence',
    icon: 'wind',
    summary: 'Accelerates footwork and ability recovery across every realm.',
    perRankLabel: '+7% Cooldown Haste & +4% Move Speed per rank',
  },
  keenEye: {
    id: 'keenEye',
    path: 'wind',
    tier: 2,
    maxRank: 3,
    requires: 'galeCadence',
    name: 'Keen Eye',
    icon: 'eye',
    summary: 'Sharpens precision using fair PRD critical strike cadence.',
    perRankLabel: '+6% Crit Chance & +10% Crit Damage per rank',
  },
  treasureHunter: {
    id: 'treasureHunter',
    path: 'wind',
    tier: 3,
    maxRank: 3,
    requires: 'keenEye',
    name: 'Relic Fortune',
    icon: 'chest',
    summary: 'Draws richer Ember Shards and rarer relics from fallen warbands.',
    perRankLabel: '+15% Ember Shards & +8% Chest Rarity Luck per rank',
  },
  ultimateAscendancy: {
    id: 'ultimateAscendancy',
    path: 'wind',
    tier: 4,
    maxRank: 3,
    requires: 'treasureHunter',
    name: 'Ultimate Ascendancy',
    icon: 'star',
    summary: 'Kindles your Ultimate faster and enters battle charged.',
    perRankLabel: '+12% Ultimate Charge Rate & +12% Start-of-Mission Ult per rank',
  },
});

export const TALENT_LIST: readonly TalentDef[] = Object.freeze(TALENT_IDS.map((id) => TALENTS[id]));

export const totalTalentPointsForLevel = (level: number): number => Math.max(0, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(level)) - 1);

export const spentTalentPoints = (ranks: Partial<Record<TalentId, number>>): number => {
  let sum = 0;
  for (const id of TALENT_IDS) {
    const r = ranks[id] ?? 0;
    if (Number.isFinite(r) && r > 0) sum += Math.min(3, Math.floor(r));
  }
  return sum;
};

export const canInvestTalent = (
  level: number,
  ranks: Partial<Record<TalentId, number>>,
  id: TalentId,
): boolean => {
  const def = TALENTS[id];
  const cur = Math.floor(ranks[id] ?? 0);
  if (cur >= def.maxRank) return false;
  if (spentTalentPoints(ranks) >= totalTalentPointsForLevel(level)) return false;
  if (def.requires && Math.floor(ranks[def.requires] ?? 0) < 1) return false;
  return true;
};

export type TalentPresetId = 'pyreSlayer' | 'bastionImmortal' | 'tempestWeaver';

export interface TalentPresetDef {
  readonly id: TalentPresetId;
  readonly name: string;
  readonly accent: string;
  readonly tagline: string;
  readonly priority: readonly TalentId[];
}

/** Curated 1-click Oath Constellation archetype builds that smoothly spend all available Oath Points at any level. */
export const TALENT_PRESETS: readonly TalentPresetDef[] = Object.freeze([
  {
    id: 'pyreSlayer',
    name: 'Pyre Slayer',
    accent: '#ff8c42',
    tagline: 'Flame Burst, Boss Stagger & Execution',
    priority: [
      'emberstrike',
      'sunderingEdge',
      'chainIgnition',
      'sovereignSlayer',
      'galeCadence',
      'keenEye',
      'treasureHunter',
      'ultimateAscendancy',
      'temperedPlate',
      'hearthMending',
      'steadfastOathstep',
      'unbrokenVow',
    ],
  },
  {
    id: 'bastionImmortal',
    name: 'Bastion Immortal',
    accent: '#f2c160',
    tagline: 'Armor EHP, Leech & Phoenix Revive',
    priority: [
      'temperedPlate',
      'hearthMending',
      'steadfastOathstep',
      'unbrokenVow',
      'emberstrike',
      'sunderingEdge',
      'chainIgnition',
      'sovereignSlayer',
      'galeCadence',
      'keenEye',
      'treasureHunter',
      'ultimateAscendancy',
    ],
  },
  {
    id: 'tempestWeaver',
    name: 'Tempest Weaver',
    accent: '#56c2ff',
    tagline: 'Cooldown Haste, PRD Crit & Ult Surge',
    priority: [
      'galeCadence',
      'keenEye',
      'treasureHunter',
      'ultimateAscendancy',
      'emberstrike',
      'sunderingEdge',
      'chainIgnition',
      'sovereignSlayer',
      'temperedPlate',
      'hearthMending',
      'steadfastOathstep',
      'unbrokenVow',
    ],
  },
]);

/**
 * Deterministic 1-click allocator: unlocks the primary Path's Capstone fast (1 rank down the spine)
 * before maxing high-priority stars to Rank 3, always respecting tier prerequisites and total points.
 */
export const buildTalentPresetRanks = (level: number, presetId: TalentPresetId): Partial<Record<TalentId, number>> => {
  const preset = TALENT_PRESETS.find((p) => p.id === presetId);
  if (!preset) return {};
  const ranks: Partial<Record<TalentId, number>> = {};
  const totalPts = totalTalentPointsForLevel(level);
  if (totalPts <= 0) return ranks;

  // Phase 1: Unlock the first 4 primary-path nodes (spine -> Capstone) with 1 rank each as soon as affordable.
  for (const id of preset.priority.slice(0, 4)) {
    if (canInvestTalent(level, ranks, id)) ranks[id] = (ranks[id] ?? 0) + 1;
  }
  // Phase 2: Max every node in priority order (unlocking prerequisite spines along the way).
  for (const id of preset.priority) {
    while (canInvestTalent(level, ranks, id)) {
      ranks[id] = (ranks[id] ?? 0) + 1;
    }
  }
  return ranks;
};

// ------------------------------------------------------------------ Orthogonal 4-Bucket Power Profile

export interface CampaignPowerProfile {
  readonly level: number;
  readonly ascensionRank: number;
  readonly powerScore: number;
  readonly maxHpBonus: number;
  readonly armor: number;
  readonly damageReduction: number;
  /** Bucket A: Additive Power multiplier (1.0+). */
  readonly damageMult: number;
  /** Bucket B: Conditional Stagger & Execute bonuses. */
  readonly staggerMult: number;
  readonly executeBonus: number;
  /** Bucket C: PRD Crit Chance (0..0.5) & Crit Damage multiplier (1.5+). */
  readonly critChance: number;
  readonly critMult: number;
  readonly critPrdC: number;
  /** Bucket D: Tempo & Sustain. */
  readonly cooldownRate: number;
  readonly moveSpeedMult: number;
  readonly lifesteal: number;
  readonly shieldOnOathstep: number;
  readonly detonationRefund: number;
  readonly ultChargeRate: number;
  readonly startingUlt: number;
  readonly shardBonus: number;
  readonly rarityLuck: number;
  readonly cheatDeathHpRatio: number;
  readonly activeSets: ReadonlyArray<{ setId: RelicSetId; count: number; twoPiece: boolean; fourPiece: boolean }>;
}

/** Safety ceilings matching Oathfire physics & balance invariants. */
export const CAMPAIGN_POWER_CAPS = {
  damageMultMax: 3.0,
  staggerMultMax: 3.0,
  cooldownRateMax: 2.1,
  moveSpeedMultMax: 1.45,
  critChanceMax: 0.5,
  critMultMax: 2.6,
  lifestealMax: 0.35,
  detonationRefundMax: 0.65,
} as const;

export const computeCampaignPower = (
  level: number,
  talents: Partial<Record<TalentId, number>>,
  equipped: Partial<Record<RelicSlot, RelicItem | null | undefined>>,
  heroMasteryRank = 1,
  ascensionRank = 0,
): CampaignPowerProfile => {
  const lv = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(level)));
  const masteryRanksAboveOne = Math.max(0, Math.min(9, Math.floor(heroMasteryRank) - 1));
  const ascRank = Number.isFinite(ascensionRank) && ascensionRank > 0 ? Math.floor(ascensionRank) : 0;
  const ascStatRanks = Math.min(MAX_ASCENSION_STAT_RANKS, ascRank);
  const r = (id: TalentId): number => Math.max(0, Math.min(3, Math.floor(talents[id] ?? 0)));

  // Baseline level scaling + Per-Hero Mastery (+2% PWR, +25 HP/rk) + Sovereign Ascension (+1% PWR, +25 HP, +2% Shards/rk)
  let maxHpBonus = (lv - 1) * 32 + masteryRanksAboveOne * 25 + ascStatRanks * 25;
  let armor = (lv - 1) * 2.2;
  let powerBonus = (lv - 1) * 0.022 + masteryRanksAboveOne * 0.02 + ascStatRanks * 0.01;
  let staggerBonus = (lv - 1) * 0.01;
  let executeBonus = 0;
  let critChance = 0.05;
  let critMult = 1.5;
  let cooldownBonus = 0;
  let moveSpeedBonus = 0;
  let lifesteal = 0;
  let shieldOnOathstep = 0;
  let detonationRefund = 0;
  let ultChargeRate = 1.0;
  let startingUlt = 0;
  let shardBonus = ascStatRanks * 0.02;
  let rarityLuck = 0;
  let cheatDeathHpRatio = 0;

  // Oath Talent Constellation contributions
  powerBonus += r('emberstrike') * 0.07 + r('chainIgnition') * 0.05;
  staggerBonus += r('sunderingEdge') * 0.14;
  critMult += r('sunderingEdge') * 0.08 + r('keenEye') * 0.1;
  detonationRefund += r('chainIgnition') * 0.1;
  executeBonus += r('sovereignSlayer') * 0.12;
  critChance += r('sovereignSlayer') * 0.05 + r('keenEye') * 0.06;

  armor += r('temperedPlate') * 16 + r('steadfastOathstep') * 10;
  maxHpBonus += r('temperedPlate') * 180 + r('hearthMending') * 120 + r('unbrokenVow') * 200;
  lifesteal += r('hearthMending') * 0.035;
  shieldOnOathstep += r('steadfastOathstep') * 140;
  if (r('unbrokenVow') > 0) cheatDeathHpRatio = 0.2 + r('unbrokenVow') * 0.15;

  cooldownBonus += r('galeCadence') * 0.07;
  moveSpeedBonus += r('galeCadence') * 0.04;
  shardBonus += r('treasureHunter') * 0.15;
  rarityLuck += r('treasureHunter') * 0.08;
  ultChargeRate += r('ultimateAscendancy') * 0.12;
  startingUlt += r('ultimateAscendancy') * 12;

  // Equipped Relics + Set tracking
  const setCounts = new Map<RelicSetId, number>();
  for (const item of Object.values(equipped)) {
    if (!item) continue;
    const stats = relicStatsAtLevel(item);
    powerBonus += stats.power;
    maxHpBonus += stats.maxHp;
    armor += stats.armor;
    staggerBonus += stats.stagger;
    critChance += stats.critChance;
    critMult += stats.critMult;
    cooldownBonus += stats.cooldownRate;
    moveSpeedBonus += stats.moveSpeed;
    lifesteal += stats.lifesteal;
    shardBonus += stats.shardBonus;
    if (item.setId) setCounts.set(item.setId, (setCounts.get(item.setId) ?? 0) + 1);
  }

  // Named 2-Piece & 4-Piece Set Bonuses
  const activeSets: Array<{ setId: RelicSetId; count: number; twoPiece: boolean; fourPiece: boolean }> = [];
  for (const [setId, count] of setCounts) {
    const def = RELIC_SETS[setId];
    const twoPiece = count >= 2;
    const fourPiece = count >= 4;
    if (twoPiece) {
      activeSets.push({ setId, count, twoPiece, fourPiece });
      powerBonus += def.twoPieceStats.power ?? 0;
      maxHpBonus += def.twoPieceStats.maxHp ?? 0;
      armor += def.twoPieceStats.armor ?? 0;
      cooldownBonus += def.twoPieceStats.cooldownRate ?? 0;
      critChance += def.twoPieceStats.critChance ?? 0;
      lifesteal += def.twoPieceStats.lifesteal ?? 0;
    }
    if (fourPiece) {
      powerBonus += def.fourPieceStats.power ?? 0;
      staggerBonus += def.fourPieceStats.stagger ?? 0;
      critMult += def.fourPieceStats.critMult ?? 0;
      detonationRefund += def.fourPieceStats.detonationRefund ?? 0;
      shieldOnOathstep += def.fourPieceStats.shieldOnOathstep ?? 0;
      ultChargeRate += def.fourPieceStats.ultChargeRate ?? 0;
    }
  }

  const damageMult = Math.min(CAMPAIGN_POWER_CAPS.damageMultMax, 1 + powerBonus);
  const staggerMult = Math.min(CAMPAIGN_POWER_CAPS.staggerMultMax, 1 + staggerBonus);
  const finalCrit = Math.min(CAMPAIGN_POWER_CAPS.critChanceMax, critChance);
  const finalCritMult = Math.min(CAMPAIGN_POWER_CAPS.critMultMax, critMult);
  const cooldownRate = Math.min(CAMPAIGN_POWER_CAPS.cooldownRateMax, 1 + cooldownBonus);
  const moveSpeedMult = Math.min(CAMPAIGN_POWER_CAPS.moveSpeedMultMax, 1 + moveSpeedBonus);
  const finalLifesteal = Math.min(CAMPAIGN_POWER_CAPS.lifestealMax, lifesteal);
  const finalDetRefund = Math.min(CAMPAIGN_POWER_CAPS.detonationRefundMax, detonationRefund);
  const damageReduction = armorMitigation(armor);

  // Intuitive combined Gear/Hero Power Score shown in War Table & Hearth Forge
  const powerScore = Math.round(
    100 *
      damageMult *
      (1 + finalCrit * (finalCritMult - 1)) *
      (0.75 + 0.25 * cooldownRate) *
      (1 + maxHpBonus / 2800) *
      (1 + armor / 180),
  );

  return {
    level: lv,
    ascensionRank: ascRank,
    powerScore,
    maxHpBonus: Math.round(maxHpBonus),
    armor: Math.round(armor),
    damageReduction,
    damageMult,
    staggerMult,
    executeBonus,
    critChance: finalCrit,
    critMult: finalCritMult,
    critPrdC: prdConstantFor(finalCrit),
    cooldownRate,
    moveSpeedMult,
    lifesteal: finalLifesteal,
    shieldOnOathstep: Math.round(shieldOnOathstep),
    detonationRefund: finalDetRefund,
    ultChargeRate,
    startingUlt: Math.min(50, Math.round(startingUlt)),
    shardBonus,
    rarityLuck,
    cheatDeathHpRatio,
    activeSets,
  };
};
