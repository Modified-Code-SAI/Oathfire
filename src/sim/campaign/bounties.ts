// Oathfire Campaign Daily/Rotating Oath Bounties & Endless Mythic+ Escalation (+1 .. +20).
// Pure deterministic math & state transitions — zero DOM/renderer dependencies.

import type { ChestTier } from './chapters';

export type BountyMetric =
  | 'sealsBroken'
  | 'bossesSlain'
  | 'cachesOpened'
  | 'sRankCombos'
  | 'relicsTempered'
  | 'mobsSlain';

export interface OathBountyTemplate {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly metric: BountyMetric;
  readonly target: number;
  readonly shards: number;
  readonly ore: number;
  readonly xp: number;
  readonly seals: number;
  readonly chestTier?: ChestTier;
}

export interface ActiveBounty {
  readonly templateId: string;
  progress: number;
  claimed: boolean;
}

export const BOUNTY_TEMPLATES: readonly OathBountyTemplate[] = Object.freeze([
  {
    id: 'bty_seals_4',
    title: 'Sealbreaker’s Vow',
    description: 'Shatter 4 Cinderbound Oath Seals across any Campaign chapters.',
    metric: 'sealsBroken',
    target: 4,
    shards: 220,
    ore: 30,
    xp: 180,
    seals: 1,
  },
  {
    id: 'bty_combo_s',
    title: 'Unbroken Style',
    description: 'Reach Style Rank S, SS, or OATHBOUND twice during Campaign battles.',
    metric: 'sRankCombos',
    target: 2,
    shards: 260,
    ore: 35,
    xp: 220,
    seals: 1,
    chestTier: 'iron',
  },
  {
    id: 'bty_caches_2',
    title: 'Relic Seeker',
    description: 'Discover and unseal 2 Hidden Golden Oath Caches mid-mission.',
    metric: 'cachesOpened',
    target: 2,
    shards: 240,
    ore: 40,
    xp: 200,
    seals: 1,
  },
  {
    id: 'bty_boss_2',
    title: 'Crownbreaker’s Toll',
    description: 'Topple 2 Story Bosses on any difficulty.',
    metric: 'bossesSlain',
    target: 2,
    shards: 380,
    ore: 55,
    xp: 320,
    seals: 2,
    chestTier: 'gilded',
  },
  {
    id: 'bty_forge_1',
    title: 'Master of the Anvil',
    description: 'Temper any equipped Oath Relic at the Hearth Forge.',
    metric: 'relicsTempered',
    target: 1,
    shards: 180,
    ore: 35,
    xp: 140,
    seals: 0,
  },
  {
    id: 'bty_mobs_25',
    title: 'Purge the Vanguard',
    description: 'Defeat 25 Cinderbound vanguard foes in Campaign encounters.',
    metric: 'mobsSlain',
    target: 25,
    shards: 290,
    ore: 45,
    xp: 250,
    seals: 1,
    chestTier: 'iron',
  },
]);

export const BOUNTY_BY_ID: Readonly<Record<string, OathBountyTemplate>> = Object.freeze(
  Object.fromEntries(BOUNTY_TEMPLATES.map((b) => [b.id, b])),
);

export const ACTIVE_BOUNTY_COUNT = 3;

export const defaultActiveBounties = (): ActiveBounty[] =>
  BOUNTY_TEMPLATES.slice(0, ACTIVE_BOUNTY_COUNT).map((b) => ({
    templateId: b.id,
    progress: 0,
    claimed: false,
  }));

/** Picks the next un-held bounty template deterministically when a claimed bounty rotates out. */
export const nextReplacementBounty = (current: readonly ActiveBounty[], seed: number): ActiveBounty => {
  const held = new Set(current.map((b) => b.templateId));
  const pool = BOUNTY_TEMPLATES.filter((t) => !held.has(t.id));
  const pick = pool.length > 0 ? pool[Math.abs(seed) % pool.length]! : BOUNTY_TEMPLATES[Math.abs(seed) % BOUNTY_TEMPLATES.length]!;
  return { templateId: pick.id, progress: 0, claimed: false };
};

// ------------------------------------------- Mythic+ Escalation Ladder (+1 .. +20)

export const MAX_MYTHIC_KEY = 20;

export type MythicAffixId = 'volcanicFury' | 'ironcladVanguard' | 'bloodlustCrown' | 'goldenHoard';

export interface MythicAffixSpec {
  readonly id: MythicAffixId;
  readonly name: string;
  readonly tagline: string;
  readonly accent: string;
  readonly enemyHpBonus: number;
  readonly enemyDmgBonus: number;
  readonly rewardBonus: number;
}

export const MYTHIC_AFFIXES: readonly MythicAffixSpec[] = Object.freeze([
  {
    id: 'volcanicFury',
    name: 'Volcanic Fury',
    tagline: '+12% enemy ferocity · +20% Shards & Ore drops',
    accent: '#ff7028',
    enemyHpBonus: 0.08,
    enemyDmgBonus: 0.12,
    rewardBonus: 0.2,
  },
  {
    id: 'ironcladVanguard',
    name: 'Ironclad Vanguard',
    tagline: '+18% armored vanguard fortitude · +25% Boss Stagger rewards',
    accent: '#8cb8ff',
    enemyHpBonus: 0.18,
    enemyDmgBonus: 0.05,
    rewardBonus: 0.25,
  },
  {
    id: 'bloodlustCrown',
    name: 'Bloodlust of the Crown',
    tagline: 'Relentless Sovereign aggression · +35% XP & Crown Seals',
    accent: '#ff4866',
    enemyHpBonus: 0.14,
    enemyDmgBonus: 0.16,
    rewardBonus: 0.35,
  },
  {
    id: 'goldenHoard',
    name: 'Golden Hoard',
    tagline: 'Gilded warbands overflow with relics · +50% Loot & Pity luck',
    accent: '#ffd254',
    enemyHpBonus: 0.1,
    enemyDmgBonus: 0.08,
    rewardBonus: 0.5,
  },
]);

export interface MythicEscalationModifiers {
  readonly keyLevel: number;
  readonly hpMult: number;
  readonly dmgMult: number;
  readonly rewardMult: number;
  readonly affixes: readonly MythicAffixSpec[];
}

/**
 * Computes Mythic+ Escalation scaling for key level `0` (standard) through `+20`.
 * Smooth geometric curve (+9% HP & +6% Damage per key, +14% rewards per key) plus 1–2 rotating Sovereign Affixes.
 */
export const mythicEscalationFor = (keyLevel: number, chapterIndex = 1): MythicEscalationModifiers => {
  const k = Math.max(0, Math.min(MAX_MYTHIC_KEY, Math.floor(keyLevel)));
  if (k <= 0) {
    return { keyLevel: 0, hpMult: 1, dmgMult: 1, rewardMult: 1, affixes: [] };
  }
  const affixes: MythicAffixSpec[] = [MYTHIC_AFFIXES[(k + chapterIndex - 1) % MYTHIC_AFFIXES.length]!];
  if (k >= 5) {
    const second = MYTHIC_AFFIXES[(k * 2 + chapterIndex) % MYTHIC_AFFIXES.length]!;
    if (second.id !== affixes[0]!.id) affixes.push(second);
  }
  const affixHp = affixes.reduce((acc, a) => acc + a.enemyHpBonus, 0);
  const affixDmg = affixes.reduce((acc, a) => acc + a.enemyDmgBonus, 0);
  const affixRew = affixes.reduce((acc, a) => acc + a.rewardBonus, 0);

  return {
    keyLevel: k,
    hpMult: Number(((1 + k * 0.09) * (1 + affixHp)).toFixed(3)),
    dmgMult: Number(((1 + k * 0.06) * (1 + affixDmg)).toFixed(3)),
    rewardMult: Number(((1 + k * 0.14) * (1 + affixRew)).toFixed(3)),
    affixes,
  };
};

// ------------------------------------------- Daily Rotating Sovereign Pact Contract

export interface DailyPactContract {
  readonly dayIndex: number;
  readonly chapterIndex: number;
  readonly xpBonusMult: number;
  readonly shardBonusMult: number;
  readonly bonusChestTier: ChestTier;
}

/**
 * Pure deterministic Daily Sovereign Pact Contract rotating across the player's unlocked Chapters (1..12).
 * Grants +40% XP, +50% Ember Shards, and a bonus Gilded/Sovereign Reliquary on the first clear of the day.
 */
export const dailyPactContractForDay = (dayIndex: number, unlockedChapters = 12): DailyPactContract => {
  const safeDay = Number.isFinite(dayIndex) && dayIndex > 0 ? Math.floor(dayIndex) : 1;
  const pool = Math.max(1, Math.min(12, Math.floor(unlockedChapters)));
  // Golden-ratio stride avoids consecutive identical chapters while remaining 100% deterministic.
  const idx = ((safeDay * 7 + 3) % pool) + 1;
  return {
    dayIndex: safeDay,
    chapterIndex: idx,
    xpBonusMult: 1.4,
    shardBonusMult: 1.5,
    bonusChestTier: idx >= 7 ? 'sovereign' : 'gilded',
  };
};
