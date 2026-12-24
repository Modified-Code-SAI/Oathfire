// Oathfire Campaign Persistent Save Schema, Sanitization, Merge, Star Milestones & Clear Settlement.
// Pure deterministic state transitions — zero browser/DOM imports.

import { isObject, wholeUpTo } from '../checks';
import {
  ACTIVE_BOUNTY_COUNT,
  type ActiveBounty,
  BOUNTY_BY_ID,
  type BountyMetric,
  MAX_MYTHIC_KEY,
  dailyPactContractForDay,
  defaultActiveBounties,
  mythicEscalationFor,
  nextReplacementBounty,
} from './bounties';
import { OATH_DEED_BY_ID } from './deeds';
import {
  CAMPAIGN_CHAPTERS,
  CAMPAIGN_DIFFICULTIES,
  type CampaignDifficulty,
  type ChestTier,
  chapterById,
  nextChapterAfter,
} from './chapters';
import { type ComboRank, COMBO_RANKS, comboRankIndex, evaluateMissionStars } from './combo';
import {
  TALENT_IDS,
  type TalentId,
  type TalentPresetId,
  awardCampaignXp,
  buildTalentPresetRanks,
  canInvestTalent,
  computeCampaignPower,
  levelFromXp,
  spentTalentPoints,
  totalTalentPointsForLevel,
} from './progression';
import {
  CRAFT_CHEST_COSTS,
  type ChestOpenResult,
  INSCRIBE_RELIC_COST,
  type PityState,
  RELIC_INSCRIPTION_IDS,
  RELIC_RARITIES,
  RELIC_SET_IDS,
  RELIC_SETS,
  RELIC_SLOTS,
  RELIC_TEMPLATE_BY_ID,
  type RelicInscriptionId,
  type RelicItem,
  type RelicRarity,
  type RelicSetId,
  type RelicSlot,
  ascendRelicCost,
  forgeUpgradeCost,
  instantiateRelic,
  nextRelicRarity,
  openReliquaryChest,
  rarityIndex,
  relicStatsAtLevel,
  salvageYield,
} from './relics';

export const CAMPAIGN_SAVE_VERSION = 1;
export const MAX_INVENTORY_ITEMS = 120;
export const MAX_BUILD_LOADOUTS = 3;

export interface BuildLoadout {
  readonly name: string;
  readonly equipped: Partial<Record<RelicSlot, string>>;
  readonly talents: Partial<Record<TalentId, number>>;
  readonly savedPower: number;
}

export interface ChapterRecord {
  unlocked: boolean;
  bestStars: 0 | 1 | 2 | 3;
  clearedDifficulties: CampaignDifficulty[];
  bestComboRank: ComboRank;
  bestTimeSec: number | null;
  bestBossRushSec: number | null;
  bestMythicKey: number;
  clears: number;
}

export interface PendingChest {
  readonly id: string;
  readonly tier: ChestTier;
  readonly label: string;
  readonly seed: number;
  readonly guaranteedTemplateId?: string;
}

export interface HeroMasteryRecord {
  xp: number;
  clears: number;
}

export interface HeroMasteryView {
  readonly rank: number;
  readonly title: string;
  readonly xp: number;
  readonly clears: number;
  readonly intoRank: number;
  readonly neededForNext: number;
  readonly fraction: number;
  readonly maxRank: boolean;
  readonly powerBonusPct: number;
  readonly hpBonus: number;
}

export interface CampaignSave {
  version: number;
  xp: number;
  shards: number;
  ore: number;
  seals: number;
  talents: Partial<Record<TalentId, number>>;
  inventory: RelicItem[];
  equipped: Partial<Record<RelicSlot, string>>;
  chapters: Record<string, ChapterRecord>;
  unopenedChests: PendingChest[];
  pity: PityState;
  claimedMilestones: string[];
  claimedDeeds: string[];
  claimedMasteryMilestones: string[];
  bounties: ActiveBounty[];
  bountiesCompleted: number;
  lastContractDay: number;
  contractStreak: number;
  vaultWeek: number;
  weeklyVaultRuns: number;
  weeklyVaultBestKey: number;
  claimedVaultSeals: number[];
  mythicKeyUnlocked: number;
  selectedMythicKey: number;
  heroMastery: Record<string, HeroMasteryRecord>;
  loadouts: Array<BuildLoadout | null>;
  activeLoadout: number | null;
  totalKills: number;
  bossesSlain: number;
  highestCombo: number;
  nextUid: number;
  lastChapterId: string;
  lastDifficulty: CampaignDifficulty;
}

export interface StarMilestone {
  readonly id: string;
  readonly starsRequired: number;
  readonly title: string;
  readonly shards: number;
  readonly ore: number;
  readonly seals: number;
  readonly chestTier: ChestTier;
}

export const STAR_MILESTONES: readonly StarMilestone[] = Object.freeze([
  { id: 'ms_03', starsRequired: 3, title: 'Lantern Bearer', shards: 250, ore: 30, seals: 1, chestTier: 'iron' },
  { id: 'ms_06', starsRequired: 6, title: 'Span Defender', shards: 400, ore: 55, seals: 2, chestTier: 'gilded' },
  { id: 'ms_12', starsRequired: 12, title: 'Abbey Liberator', shards: 650, ore: 90, seals: 3, chestTier: 'gilded' },
  { id: 'ms_18', starsRequired: 18, title: 'Harvest Champion', shards: 900, ore: 130, seals: 4, chestTier: 'sovereign' },
  { id: 'ms_24', starsRequired: 24, title: 'Root Warden', shards: 1200, ore: 180, seals: 6, chestTier: 'sovereign' },
  { id: 'ms_30', starsRequired: 30, title: 'Quarry Breaker', shards: 1600, ore: 240, seals: 8, chestTier: 'mythic' },
  { id: 'ms_36', starsRequired: 36, title: 'Oathbound Sovereign', shards: 2500, ore: 400, seals: 15, chestTier: 'mythic' },
]);

export interface HeroMasteryMilestone {
  readonly rankRequired: 5 | 10;
  readonly title: string;
  readonly shards: number;
  readonly ore: number;
  readonly seals: number;
  readonly chestTier: ChestTier;
}

export const HERO_MASTERY_MILESTONES: readonly HeroMasteryMilestone[] = Object.freeze([
  { rankRequired: 5, title: 'Veteran Sworn', shards: 350, ore: 45, seals: 2, chestTier: 'gilded' },
  { rankRequired: 10, title: 'Oathbound Legend', shards: 900, ore: 120, seals: 5, chestTier: 'mythic' },
]);

export const heroMasteryMilestoneKey = (heroId: string, rankRequired: 5 | 10): string =>
  `${heroId}:${rankRequired}`;

export interface WeeklyVaultSealDef {
  readonly index: 0 | 1 | 2;
  readonly numeral: 'I' | 'II' | 'III';
  readonly runsRequired: number;
  readonly title: string;
  readonly baseTier: ChestTier;
  readonly upgradeKeyAt: number | null;
  readonly upgradedTier: ChestTier | null;
  readonly shards: number;
  readonly ore: number;
  readonly seals: number;
}

export const WEEKLY_VAULT_SEALS: readonly WeeklyVaultSealDef[] = Object.freeze([
  { index: 0, numeral: 'I', runsRequired: 3, title: 'First Reckoning', baseTier: 'gilded', upgradeKeyAt: 5, upgradedTier: 'sovereign', shards: 400, ore: 45, seals: 2 },
  { index: 1, numeral: 'II', runsRequired: 6, title: 'Oathbound Tithe', baseTier: 'sovereign', upgradeKeyAt: 10, upgradedTier: 'mythic', shards: 750, ore: 90, seals: 4 },
  { index: 2, numeral: 'III', runsRequired: 10, title: 'Sovereign Vault', baseTier: 'mythic', upgradeKeyAt: null, upgradedTier: null, shards: 1400, ore: 180, seals: 8 },
]);

/** Deterministic Monday-aligned UTC week index from dayIndex (or current timestamp). */
export const vaultWeekForDay = (dayIndex: number): number => Math.floor((Math.max(0, Math.floor(dayIndex)) + 3) / 7);
export const vaultWeekForMs = (nowMs = Date.now()): number => vaultWeekForDay(Math.floor(nowMs / 86_400_000));

export interface WeeklyVaultSealStatus {
  readonly def: WeeklyVaultSealDef;
  readonly unlocked: boolean;
  readonly claimed: boolean;
  readonly ready: boolean;
  readonly effectiveTier: ChestTier;
  readonly upgraded: boolean;
  readonly shards: number;
  readonly ore: number;
  readonly seals: number;
}

export interface WeeklyVaultView {
  readonly week: number;
  readonly runs: number;
  readonly bestKey: number;
  readonly keyBonusPct: number;
  readonly seals: readonly WeeklyVaultSealStatus[];
  readonly readyCount: number;
}

export const defaultCampaignSave = (): CampaignSave => {
  const chapters: Record<string, ChapterRecord> = {};
  for (let i = 0; i < CAMPAIGN_CHAPTERS.length; i++) {
    const ch = CAMPAIGN_CHAPTERS[i]!;
    chapters[ch.id] = {
      unlocked: i === 0,
      bestStars: 0,
      clearedDifficulties: [],
      bestComboRank: 'D',
      bestTimeSec: null,
      bestBossRushSec: null,
      bestMythicKey: 0,
      clears: 0,
    };
  }
  const starterCrest = instantiateRelic(RELIC_TEMPLATE_BY_ID['crest_sun_edge']!, 'common', 'rel_1', 0.5);
  return {
    version: CAMPAIGN_SAVE_VERSION,
    xp: 0,
    shards: 180,
    ore: 20,
    seals: 0,
    talents: {},
    inventory: [starterCrest],
    equipped: { weapon: starterCrest.uid },
    chapters,
    unopenedChests: [
      { id: 'chest_welcome', tier: 'iron', label: 'Keeper Supply Reliquary', seed: 104729 },
    ],
    pity: { legendaryMisses: 0, mythicMisses: 0 },
    claimedMilestones: [],
    claimedDeeds: [],
    claimedMasteryMilestones: [],
    bounties: defaultActiveBounties(),
    bountiesCompleted: 0,
    lastContractDay: 0,
    contractStreak: 0,
    vaultWeek: 0,
    weeklyVaultRuns: 0,
    weeklyVaultBestKey: 0,
    claimedVaultSeals: [],
    mythicKeyUnlocked: 1,
    selectedMythicKey: 0,
    heroMastery: {},
    loadouts: [null, null, null],
    activeLoadout: null,
    totalKills: 0,
    bossesSlain: 0,
    highestCombo: 0,
    nextUid: 10,
    lastChapterId: CAMPAIGN_CHAPTERS[0]!.id,
    lastDifficulty: 'story',
  };
};

export const totalCampaignStars = (save: CampaignSave): number => {
  let sum = 0;
  for (const ch of CAMPAIGN_CHAPTERS) sum += save.chapters[ch.id]?.bestStars ?? 0;
  return sum;
};

export const equippedRelicMap = (save: CampaignSave): Partial<Record<RelicSlot, RelicItem | null>> => {
  const byUid = new Map(save.inventory.map((i) => [i.uid, i]));
  const out: Partial<Record<RelicSlot, RelicItem | null>> = {};
  for (const slot of RELIC_SLOTS) {
    const uid = save.equipped[slot];
    out[slot] = uid ? (byUid.get(uid) ?? null) : null;
  }
  return out;
};

export const powerProfileOf = (save: CampaignSave, heroId?: string) => {
  const prog = levelFromXp(save.xp);
  const masteryRank = heroId ? heroMasteryOf(save, heroId).rank : 1;
  return computeCampaignPower(prog.level, save.talents, equippedRelicMap(save), masteryRank, prog.ascensionRank);
};

export interface ChapterClearOutcome {
  readonly chapterId: string;
  readonly difficulty: CampaignDifficulty;
  readonly stars: 1 | 2 | 3;
  readonly starReasons: readonly string[];
  readonly firstClear: boolean;
  readonly unlockedNextChapterId: string | null;
  readonly newChapterMythicRecord: number | null;
  readonly newBossRushPb: boolean;
  readonly dailyContractCompleted: boolean;
  readonly contractStreakAfter: number;
  readonly weeklyVaultSealReady: boolean;
  readonly xpAward: ReturnType<typeof awardCampaignXp>;
  readonly shardsGained: number;
  readonly oreGained: number;
  readonly sealsGained: number;
  readonly chestAwarded: PendingChest;
}

/** Settles a victorious Campaign Chapter run into `save` (mutating a cloned copy and returning both). */
export const settleChapterVictory = (
  save: CampaignSave,
  opts: {
    chapterId: string;
    difficulty: CampaignDifficulty;
    elapsedSec: number;
    falls: number;
    kills: number;
    peakComboRank: ComboRank;
    peakComboCount: number;
    seed: number;
    heroId?: string;
    dayIndex?: number;
    bossRush?: boolean;
  },
): { save: CampaignSave; outcome: ChapterClearOutcome } => {
  const next = cleanCampaignSave(save);
  const ch = chapterById(opts.chapterId);
  const diff = CAMPAIGN_DIFFICULTIES[opts.difficulty];
  const power = powerProfileOf(next);
  const unlockedBefore = CAMPAIGN_CHAPTERS.filter((c) => next.chapters[c.id]?.unlocked).length;
  const contract = opts.dayIndex ? dailyPactContractForDay(opts.dayIndex, unlockedBefore) : null;
  const dailyContractCompleted = Boolean(
    contract && opts.dayIndex && opts.dayIndex > next.lastContractDay && contract.chapterIndex === ch.index,
  );
  const effectiveParSec = opts.bossRush ? Math.max(45, Math.round(ch.starParSec * 0.35)) : ch.starParSec;
  const starEval = evaluateMissionStars({
    elapsedSec: opts.elapsedSec,
    parSec: effectiveParSec,
    falls: opts.falls,
    peakRank: opts.peakComboRank,
  });

  const rec = next.chapters[ch.id]!;
  const firstClear = rec.clears === 0;
  rec.unlocked = true;
  rec.clears += 1;
  if (starEval.stars > rec.bestStars) rec.bestStars = starEval.stars;
  if (!rec.clearedDifficulties.includes(opts.difficulty)) rec.clearedDifficulties.push(opts.difficulty);
  if (comboRankIndex(opts.peakComboRank) > comboRankIndex(rec.bestComboRank)) rec.bestComboRank = opts.peakComboRank;
  const roundedSec = Math.max(1, Math.round(opts.elapsedSec));
  let newBossRushPb = false;
  if (opts.bossRush) {
    if (rec.bestBossRushSec === null || roundedSec < rec.bestBossRushSec) {
      rec.bestBossRushSec = roundedSec;
      newBossRushPb = true;
    }
  } else if (rec.bestTimeSec === null || roundedSec < rec.bestTimeSec) {
    rec.bestTimeSec = roundedSec;
  }

  let unlockedNextChapterId: string | null = null;
  const following = nextChapterAfter(ch.id);
  if (following && !next.chapters[following.id]!.unlocked) {
    next.chapters[following.id]!.unlocked = true;
    unlockedNextChapterId = following.id;
  }

  const comboBonus = 1 + comboRankIndex(opts.peakComboRank) * 0.1;
  const starBonus = 1 + (starEval.stars - 1) * 0.15;
  const firstBonus = firstClear ? 1.35 : 1.0;
  const mythicKey = opts.difficulty === 'mythic' ? Math.max(0, next.selectedMythicKey) : 0;
  const mythicEsc = mythicEscalationFor(mythicKey, ch.index);
  let newChapterMythicRecord: number | null = null;
  if (opts.difficulty === 'mythic' && mythicKey > rec.bestMythicKey) {
    rec.bestMythicKey = mythicKey;
    newChapterMythicRecord = mythicKey;
  }

  const xpMultContract = dailyContractCompleted && contract ? contract.xpBonusMult : 1;
  const nextStreak = dailyContractCompleted && opts.dayIndex
    ? next.lastContractDay > 0 && opts.dayIndex === next.lastContractDay + 1
      ? Math.min(999, next.contractStreak + 1)
      : 1
    : next.contractStreak;
  const streakBonusMult = dailyContractCompleted ? 1 + Math.min(6, Math.max(0, nextStreak - 1)) * 0.1 : 1;
  const shardMultContract = dailyContractCompleted && contract ? contract.shardBonusMult * streakBonusMult : 1;
  const xpGained = Math.round(ch.rewards.xp * diff.xpMult * mythicEsc.rewardMult * comboBonus * starBonus * firstBonus * xpMultContract);
  const shardsGained = Math.round(
    ch.rewards.shards * diff.shardMult * mythicEsc.rewardMult * comboBonus * (1 + power.shardBonus) * shardMultContract,
  );
  const oreGained = Math.round(ch.rewards.ore * diff.oreMult * mythicEsc.rewardMult * starBonus * streakBonusMult);
  const sealsGained =
    (firstClear ? ch.rewards.seals : Math.max(1, Math.floor(ch.rewards.seals / 2))) +
    diff.sealBonus +
    Math.floor(mythicKey / 3);

  if (opts.difficulty === 'mythic' && mythicKey >= next.mythicKeyUnlocked && next.mythicKeyUnlocked < MAX_MYTHIC_KEY) {
    next.mythicKeyUnlocked = Math.min(MAX_MYTHIC_KEY, mythicKey + 1);
  }

  const xpAward = awardCampaignXp(next.xp, xpGained);
  next.xp = xpAward.after.totalXp;
  next.shards += shardsGained;
  next.ore += oreGained;
  next.seals += sealsGained;
  next.totalKills += Math.max(0, Math.floor(opts.kills));
  next.bossesSlain += 1;
  if (opts.heroId && opts.heroId.length > 0 && opts.heroId.length < 32) {
    const prev = next.heroMastery[opts.heroId] ?? { xp: 0, clears: 0 };
    next.heroMastery[opts.heroId] = {
      xp: Math.min(1e8, prev.xp + xpGained),
      clears: Math.min(1e6, prev.clears + 1),
    };
  }
  if (opts.peakComboCount > next.highestCombo) next.highestCombo = opts.peakComboCount;
  next.lastChapterId = unlockedNextChapterId ?? ch.id;
  next.lastDifficulty = opts.difficulty;

  const upgradedTier: ChestTier =
    opts.difficulty === 'mythic'
      ? 'mythic'
      : opts.difficulty === 'heroic' && ch.rewards.chestTier === 'iron'
        ? 'gilded'
        : ch.rewards.chestTier;

  const chestAwarded: PendingChest = {
    id: `chest_${++next.nextUid}`,
    tier: upgradedTier,
    label: `${ch.boss.name} Reliquary`,
    seed: (opts.seed ^ (next.nextUid * 2654435761)) >>> 0,
    ...(firstClear || opts.difficulty === 'mythic' ? { guaranteedTemplateId: ch.boss.trophyRelicTemplateId } : {}),
  };
  next.unopenedChests.push(chestAwarded);
  if (dailyContractCompleted && contract && opts.dayIndex) {
    next.lastContractDay = opts.dayIndex;
    next.contractStreak = nextStreak;
    const bonusTier: ChestTier = nextStreak >= 3 ? 'mythic' : contract.bonusChestTier;
    next.unopenedChests.push({
      id: `chest_${++next.nextUid}`,
      tier: bonusTier,
      label: `Daily Pact ${bonusTier[0]!.toUpperCase()}${bonusTier.slice(1)} Reliquary${nextStreak >= 3 ? ` (Streak ${nextStreak})` : ''}`,
      seed: ((opts.seed ^ (opts.dayIndex * 2246822519)) >>> 0) || 37,
    });
  }

  let weeklyVaultSealReady = false;
  if (opts.dayIndex !== undefined && opts.dayIndex > 0) {
    const week = vaultWeekForDay(opts.dayIndex);
    if (next.vaultWeek !== week) {
      next.vaultWeek = week;
      next.weeklyVaultRuns = 0;
      next.weeklyVaultBestKey = 0;
      next.claimedVaultSeals = [];
    }
    const prevRuns = next.weeklyVaultRuns;
    next.weeklyVaultRuns = Math.min(999, prevRuns + 1);
    if (mythicKey > next.weeklyVaultBestKey) next.weeklyVaultBestKey = mythicKey;
    weeklyVaultSealReady = WEEKLY_VAULT_SEALS.some(
      (s) => prevRuns < s.runsRequired && next.weeklyVaultRuns >= s.runsRequired && !next.claimedVaultSeals.includes(s.index),
    );
  }

  return {
    save: next,
    outcome: {
      chapterId: ch.id,
      difficulty: opts.difficulty,
      stars: starEval.stars,
      starReasons: starEval.reasons,
      firstClear,
      unlockedNextChapterId,
      newChapterMythicRecord,
      newBossRushPb,
      dailyContractCompleted,
      contractStreakAfter: next.contractStreak,
      weeklyVaultSealReady,
      xpAward,
      shardsGained,
      oreGained,
      sealsGained,
      chestAwarded,
    },
  };
};

/** Opens a queued Reliquary Chest from `save.unopenedChests` and adds its loot to inventory. */
export const unsealPendingChest = (
  save: CampaignSave,
  chestId: string,
): { save: CampaignSave; result: ChestOpenResult | null } => {
  const next = cleanCampaignSave(save);
  const idx = next.unopenedChests.findIndex((c) => c.id === chestId);
  if (idx < 0) return { save: next, result: null };
  const [chest] = next.unopenedChests.splice(idx, 1);
  const power = powerProfileOf(next);
  const result = openReliquaryChest({
    tier: chest!.tier,
    seed: chest!.seed,
    pity: next.pity,
    uidCounter: next.nextUid,
    luckBoost: power.rarityLuck,
    guaranteedTemplateId: chest!.guaranteedTemplateId,
  });
  next.nextUid = result.nextUidCounter;
  next.shards += result.bonusShards;
  next.ore += result.bonusOre;
  for (const item of result.items) {
    if (next.inventory.length < MAX_INVENTORY_ITEMS) {
      next.inventory.push(item);
    } else {
      const y = salvageYield(item);
      next.shards += y.shards;
      next.ore += y.ore;
    }
  }
  return { save: next, result };
};

export const investTalent = (save: CampaignSave, id: TalentId): CampaignSave => {
  const next = cleanCampaignSave(save);
  const lv = levelFromXp(next.xp).level;
  if (!canInvestTalent(lv, next.talents, id)) return next;
  next.talents[id] = (next.talents[id] ?? 0) + 1;
  return next;
};

export const respecTalents = (save: CampaignSave): CampaignSave => {
  const next = cleanCampaignSave(save);
  next.talents = {};
  return next;
};

/** Resets & invests all available Oath Points into a curated 1-click Archetype Preset build. */
export const applyTalentPreset = (
  save: CampaignSave,
  presetId: TalentPresetId,
): { save: CampaignSave; spent: number } => {
  const next = cleanCampaignSave(save);
  const lv = levelFromXp(next.xp).level;
  const ranks = buildTalentPresetRanks(lv, presetId);
  const spent = spentTalentPoints(ranks);
  if (spent <= 0) return { save: next, spent: 0 };
  next.talents = ranks;
  return { save: next, spent };
};

export const equipRelic = (save: CampaignSave, uid: string): CampaignSave => {
  const next = cleanCampaignSave(save);
  const item = next.inventory.find((i) => i.uid === uid);
  if (!item) return next;
  next.equipped[item.slot] = item.uid;
  return next;
};

export const REFORGE_ORDER_COST = Object.freeze({ shards: 220, ore: 30, seals: 1 });

/** Re-attunes any Relic to a chosen Sacred Order (Sunsworn / Cinderbound / Nightfang / Sovereign) at the Hearth Forge. */
export const reforgeRelicOrder = (
  save: CampaignSave,
  uid: string,
  targetSetId: RelicSetId,
): { save: CampaignSave; ok: boolean } => {
  const next = cleanCampaignSave(save);
  const idx = next.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { save: next, ok: false };
  const item = next.inventory[idx]!;
  if (item.setId === targetSetId) return { save: next, ok: false };
  if (
    next.shards < REFORGE_ORDER_COST.shards ||
    next.ore < REFORGE_ORDER_COST.ore ||
    next.seals < REFORGE_ORDER_COST.seals
  ) {
    return { save: next, ok: false };
  }
  next.shards -= REFORGE_ORDER_COST.shards;
  next.ore -= REFORGE_ORDER_COST.ore;
  next.seals -= REFORGE_ORDER_COST.seals;
  next.inventory[idx] = { ...item, setId: targetSetId };
  return { save: next, ok: true };
};

/** Etches a permanent Hearth Rune Inscription onto any Relic, granting bonus orthogonal combat stats. */
export const inscribeRelicRune = (
  save: CampaignSave,
  uid: string,
  inscription: RelicInscriptionId,
): { save: CampaignSave; ok: boolean } => {
  if (!(RELIC_INSCRIPTION_IDS as readonly string[]).includes(inscription)) return { save, ok: false };
  const next = cleanCampaignSave(save);
  const idx = next.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { save: next, ok: false };
  const item = next.inventory[idx]!;
  if (item.inscription === inscription) return { save: next, ok: false };
  if (
    next.shards < INSCRIBE_RELIC_COST.shards ||
    next.ore < INSCRIBE_RELIC_COST.ore ||
    next.seals < INSCRIBE_RELIC_COST.seals
  ) {
    return { save: next, ok: false };
  }
  next.shards -= INSCRIBE_RELIC_COST.shards;
  next.ore -= INSCRIBE_RELIC_COST.ore;
  next.seals -= INSCRIBE_RELIC_COST.seals;
  next.inventory[idx] = { ...item, inscription };
  return { save: next, ok: true };
};

export const temperRelic = (save: CampaignSave, uid: string): { save: CampaignSave; ok: boolean } => {
  const next = cleanCampaignSave(save);
  const idx = next.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { save: next, ok: false };
  const item = next.inventory[idx]!;
  const cost = forgeUpgradeCost(item);
  if (!cost) return { save: next, ok: false };
  if (next.shards < cost.shards || next.ore < cost.ore || next.seals < cost.seals) return { save: next, ok: false };
  next.shards -= cost.shards;
  next.ore -= cost.ore;
  next.seals -= cost.seals;
  next.inventory[idx] = { ...item, upgradeLevel: item.upgradeLevel + 1 };
  return { save: next, ok: true };
};

/** Tempers a Relic continuously up to the highest upgrade level currently affordable at the Hearth Forge. */
export const temperRelicMax = (
  save: CampaignSave,
  uid: string,
): { save: CampaignSave; steps: number; newLevel: number } => {
  let cur = save;
  let steps = 0;
  for (let guard = 0; guard < 10; guard++) {
    const res = temperRelic(cur, uid);
    if (!res.ok) break;
    cur = res.save;
    steps++;
  }
  const item = cur.inventory.find((i) => i.uid === uid);
  return { save: cur, steps, newLevel: item?.upgradeLevel ?? 0 };
};

/** Ascends any Relic below Mythic up 1 Rarity tier, re-scaling stats cleanly while preserving upgradeLevel, Sacred Order & Lock. */
export const ascendRelicRarity = (
  save: CampaignSave,
  uid: string,
): { save: CampaignSave; ok: boolean; newRarity: RelicRarity | null } => {
  const next = cleanCampaignSave(save);
  const idx = next.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { save: next, ok: false, newRarity: null };
  const item = next.inventory[idx]!;
  const targetRarity = nextRelicRarity(item.rarity);
  const cost = ascendRelicCost(item);
  const tpl = RELIC_TEMPLATE_BY_ID[item.templateId];
  if (!targetRarity || !cost || !tpl) return { save: next, ok: false, newRarity: null };
  if (next.shards < cost.shards || next.ore < cost.ore || next.seals < cost.seals) {
    return { save: next, ok: false, newRarity: null };
  }
  next.shards -= cost.shards;
  next.ore -= cost.ore;
  next.seals -= cost.seals;
  const ascended = instantiateRelic(tpl, targetRarity, item.uid, 0.5);
  next.inventory[idx] = {
    ...ascended,
    ...(item.setId ? { setId: item.setId } : {}),
    ...(item.inscription ? { inscription: item.inscription } : {}),
    upgradeLevel: item.upgradeLevel,
    ...(item.locked ? { locked: true } : {}),
  };
  return { save: next, ok: true, newRarity: targetRarity };
};

/** Computes overall Chronicles Campaign Saga Completion (0..100%) and Sovereign Finale victory flag. */
export const sagaCompletionOf = (
  save: CampaignSave,
): {
  readonly percent: number;
  readonly chaptersCleared: number;
  readonly stars: number;
  readonly deedsCompleted: number;
  readonly milestonesClaimed: number;
  readonly sovereignSlain: boolean;
} => {
  const chaptersCleared = CAMPAIGN_CHAPTERS.filter((c) => (save.chapters[c.id]?.clears ?? 0) > 0).length;
  const stars = totalCampaignStars(save);
  const deedsCompleted = Object.values(OATH_DEED_BY_ID).filter((d) => d.measure(save) >= d.target).length;
  const milestonesClaimed = save.claimedMilestones.length;
  const sovereignSlain = (save.chapters['ch12_ashen_sovereign']?.clears ?? 0) > 0;
  const totalDeeds = Math.max(1, Object.keys(OATH_DEED_BY_ID).length);
  const starFrac = Math.min(1, stars / 36);
  const deedFrac = Math.min(1, deedsCompleted / totalDeeds);
  const msFrac = Math.min(1, milestonesClaimed / Math.max(1, STAR_MILESTONES.length));
  const percent = Math.round((starFrac * 0.55 + deedFrac * 0.3 + msFrac * 0.15) * 100);
  return { percent, chaptersCleared, stars, deedsCompleted, milestonesClaimed, sovereignSlain };
};

export interface MythicRatingView {
  readonly rating: number;
  readonly title: string;
  readonly chaptersTimed: number;
  readonly bestKey: number;
}

/** Computes aggregate Endgame Mythic+ Rating across all 12 Chapters (`bestMythicKey` per chapter). */
export const mythicRatingOf = (save: CampaignSave): MythicRatingView => {
  let rating = 0;
  let chaptersTimed = 0;
  let bestKey = 0;
  for (const ch of CAMPAIGN_CHAPTERS) {
    const key = Math.min(MAX_MYTHIC_KEY, Math.max(0, Math.floor(save.chapters[ch.id]?.bestMythicKey ?? 0)));
    if (key > 0) {
      chaptersTimed++;
      rating += 100 + key * 125;
      if (key > bestKey) bestKey = key;
    }
  }
  const title =
    rating >= 20000
      ? 'Eternal Oathbound'
      : rating >= 12000
        ? 'Sovereign Conqueror'
        : rating >= 6000
          ? 'Mythic Champion'
          : rating >= 2500
            ? 'Crucible Vanquisher'
            : rating > 0
              ? 'Ember Challenger'
              : 'Unranked';
  return { rating, title, chaptersTimed, bestKey };
};

export interface BossRushSummary {
  readonly rushedCount: number;
  readonly totalChapters: number;
  readonly totalSec: number;
  readonly allComplete: boolean;
}

/** Aggregates per-chapter Boss Rush Speedrun Personal Best splits across all 12 Story Bosses. */
export const bossRushSummaryOf = (save: CampaignSave): BossRushSummary => {
  let rushedCount = 0;
  let totalSec = 0;
  for (const ch of CAMPAIGN_CHAPTERS) {
    const sec = save.chapters[ch.id]?.bestBossRushSec;
    if (typeof sec === 'number' && Number.isFinite(sec) && sec > 0) {
      rushedCount++;
      totalSec += Math.round(sec);
    }
  }
  return {
    rushedCount,
    totalChapters: CAMPAIGN_CHAPTERS.length,
    totalSec,
    allComplete: rushedCount === CAMPAIGN_CHAPTERS.length,
  };
};

export const toggleRelicLock = (save: CampaignSave, uid: string): { save: CampaignSave; locked: boolean } => {
  const next = cleanCampaignSave(save);
  const idx = next.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { save: next, locked: false };
  const item = next.inventory[idx]!;
  const locked = !item.locked;
  if (locked) {
    next.inventory[idx] = { ...item, locked: true };
  } else {
    const { locked: _drop, ...rest } = item;
    next.inventory[idx] = rest;
  }
  return { save: next, locked };
};

export const salvageRelicItem = (save: CampaignSave, uid: string): { save: CampaignSave; shards: number; ore: number } => {
  const next = cleanCampaignSave(save);
  const idx = next.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return { save: next, shards: 0, ore: 0 };
  const item = next.inventory[idx]!;
  if (next.equipped[item.slot] === item.uid || item.locked) return { save: next, shards: 0, ore: 0 };
  const y = salvageYield(item);
  next.inventory.splice(idx, 1);
  next.shards += y.shards;
  next.ore += y.ore;
  return { save: next, ...y };
};

export const craftChestAtForge = (save: CampaignSave, tier: ChestTier, seed: number): { save: CampaignSave; chest: PendingChest | null } => {
  const next = cleanCampaignSave(save);
  const cost = CRAFT_CHEST_COSTS[tier];
  if (next.shards < cost.shards || next.ore < cost.ore || next.seals < cost.seals) return { save: next, chest: null };
  next.shards -= cost.shards;
  next.ore -= cost.ore;
  next.seals -= cost.seals;
  const chest: PendingChest = {
    id: `chest_${++next.nextUid}`,
    tier,
    label: `Forged ${tier[0]!.toUpperCase()}${tier.slice(1)} Reliquary`,
    seed: (seed ^ (next.nextUid * 1597334677)) >>> 0,
  };
  next.unopenedChests.push(chest);
  return { save: next, chest };
};

export const claimStarMilestone = (save: CampaignSave, milestoneId: string): { save: CampaignSave; claimed: boolean } => {
  const next = cleanCampaignSave(save);
  const ms = STAR_MILESTONES.find((m) => m.id === milestoneId);
  if (!ms || next.claimedMilestones.includes(ms.id)) return { save: next, claimed: false };
  if (totalCampaignStars(next) < ms.starsRequired) return { save: next, claimed: false };
  next.claimedMilestones.push(ms.id);
  next.shards += ms.shards;
  next.ore += ms.ore;
  next.seals += ms.seals;
  next.unopenedChests.push({
    id: `chest_${++next.nextUid}`,
    tier: ms.chestTier,
    label: `${ms.title} Trophy Reliquary`,
    seed: (ms.starsRequired * 7919 + next.nextUid * 104729) >>> 0,
  });
  return { save: next, claimed: true };
};

/** Evaluates current week's Sovereign Weekly Vault progress & Mythic+ tier escalations (pure, rollover-safe). */
export const weeklyVaultOf = (save: CampaignSave, weekIndex = vaultWeekForMs()): WeeklyVaultView => {
  const sameWeek = save.vaultWeek === weekIndex;
  const runs = sameWeek ? Math.max(0, save.weeklyVaultRuns) : 0;
  const bestKey = sameWeek ? Math.max(0, Math.min(MAX_MYTHIC_KEY, save.weeklyVaultBestKey)) : 0;
  const claimedSet = new Set(sameWeek ? save.claimedVaultSeals : []);
  const keyBonusPct = Math.min(10, bestKey) * 10;
  const mult = 1 + keyBonusPct / 100;

  const seals: WeeklyVaultSealStatus[] = WEEKLY_VAULT_SEALS.map((def) => {
    const unlocked = runs >= def.runsRequired;
    const claimed = claimedSet.has(def.index);
    const upgraded = Boolean(def.upgradeKeyAt !== null && def.upgradedTier && bestKey >= def.upgradeKeyAt);
    const effectiveTier: ChestTier = upgraded && def.upgradedTier ? def.upgradedTier : def.baseTier;
    return {
      def,
      unlocked,
      claimed,
      ready: unlocked && !claimed,
      effectiveTier,
      upgraded,
      shards: Math.round(def.shards * mult),
      ore: Math.round(def.ore * mult),
      seals: def.seals,
    };
  });

  return {
    week: weekIndex,
    runs,
    bestKey,
    keyBonusPct,
    seals,
    readyCount: seals.filter((s) => s.ready).length,
  };
};

export const claimableWeeklyVaultCount = (save: CampaignSave, weekIndex = vaultWeekForMs()): number =>
  weeklyVaultOf(save, weekIndex).readyCount;

/** Claims an unlocked Weekly Sovereign Vault Seal (0 | 1 | 2), granting Mythic-scaled materials & escalated Reliquary. */
export const claimWeeklyVaultSeal = (
  save: CampaignSave,
  sealIndex: number,
  weekIndex = vaultWeekForMs(),
): { save: CampaignSave; claimed: boolean; tier: ChestTier | null } => {
  if (!Number.isInteger(sealIndex) || sealIndex < 0 || sealIndex > 2) {
    return { save, claimed: false, tier: null };
  }
  const view = weeklyVaultOf(save, weekIndex);
  const seal = view.seals[sealIndex];
  if (!seal || !seal.ready) return { save, claimed: false, tier: null };
  const next = cleanCampaignSave(save);
  if (next.vaultWeek !== weekIndex) {
    next.vaultWeek = weekIndex;
    next.weeklyVaultRuns = view.runs;
    next.weeklyVaultBestKey = view.bestKey;
    next.claimedVaultSeals = [];
  }
  next.claimedVaultSeals.push(seal.def.index);
  next.shards += seal.shards;
  next.ore += seal.ore;
  next.seals += seal.seals;
  next.unopenedChests.push({
    id: `chest_${++next.nextUid}`,
    tier: seal.effectiveTier,
    label: `Weekly Vault ${seal.def.numeral} ${seal.effectiveTier[0]!.toUpperCase()}${seal.effectiveTier.slice(1)} Reliquary`,
    seed: ((weekIndex * 1315423911) ^ (seal.def.runsRequired * 2654435761) ^ (next.nextUid * 104729)) >>> 0,
  });
  return { save: next, claimed: true, tier: seal.effectiveTier };
};

/** Claims a completed Oath Deed / Triumph reward (Shards, Ore, Seals, and optional Reliquary Chest). */
export const claimOathDeed = (save: CampaignSave, deedId: string): { save: CampaignSave; claimed: boolean } => {
  const next = cleanCampaignSave(save);
  const def = OATH_DEED_BY_ID[deedId];
  if (!def || next.claimedDeeds.includes(def.id)) return { save: next, claimed: false };
  if (def.measure(next) < def.target) return { save: next, claimed: false };
  next.claimedDeeds.push(def.id);
  next.shards += def.shards;
  next.ore += def.ore;
  next.seals += def.seals;
  if (def.chestTier) {
    next.unopenedChests.push({
      id: `chest_${++next.nextUid}`,
      tier: def.chestTier,
      label: `${def.title} Reliquary`,
      seed: ((next.claimedDeeds.length * 49157) ^ (next.nextUid * 104729)) >>> 0,
    });
  }
  return { save: next, claimed: true };
};

/** Claims a Hero Mastery Rank 5 (Veteran) or Rank 10 (Oathbound Legend) Trophy Reliquary for a given Hero. */
export const claimHeroMasteryMilestone = (
  save: CampaignSave,
  heroId: string,
  rankRequired: 5 | 10,
): { save: CampaignSave; claimed: boolean } => {
  if (!heroId || heroId.length >= 32) return { save, claimed: false };
  const ms = HERO_MASTERY_MILESTONES.find((m) => m.rankRequired === rankRequired);
  if (!ms) return { save, claimed: false };
  const key = heroMasteryMilestoneKey(heroId, rankRequired);
  const next = cleanCampaignSave(save);
  if (next.claimedMasteryMilestones.includes(key)) return { save: next, claimed: false };
  if (heroMasteryOf(next, heroId).rank < rankRequired) return { save: next, claimed: false };
  next.claimedMasteryMilestones.push(key);
  next.shards += ms.shards;
  next.ore += ms.ore;
  next.seals += ms.seals;
  const heroTag = `${heroId[0]!.toUpperCase()}${heroId.slice(1)}`;
  next.unopenedChests.push({
    id: `chest_${++next.nextUid}`,
    tier: ms.chestTier,
    label: `${heroTag} ${ms.title} Reliquary`,
    seed: ((next.claimedMasteryMilestones.length * 53113 + rankRequired * 997) ^ (next.nextUid * 104729)) >>> 0,
  });
  return { save: next, claimed: true };
};

/** Returns all currently claimable `(heroId, rankRequired)` Hero Mastery trophies across the provided hero IDs. */
export const claimableHeroMasteryOf = (
  save: CampaignSave,
  heroIds: readonly string[],
): Array<{ heroId: string; milestone: HeroMasteryMilestone }> => {
  const out: Array<{ heroId: string; milestone: HeroMasteryMilestone }> = [];
  for (const heroId of heroIds) {
    const rk = heroMasteryOf(save, heroId).rank;
    for (const ms of HERO_MASTERY_MILESTONES) {
      if (rk >= ms.rankRequired && !save.claimedMasteryMilestones.includes(heroMasteryMilestoneKey(heroId, ms.rankRequired))) {
        out.push({ heroId, milestone: ms });
      }
    }
  }
  return out;
};

/** Increments progress on every active Oath Bounty matching `metric`. */
export const recordBountyProgress = (
  save: CampaignSave,
  metric: BountyMetric,
  delta = 1,
): { save: CampaignSave; newlyCompleted: string[] } => {
  if (delta <= 0) return { save, newlyCompleted: [] };
  const next = cleanCampaignSave(save);
  const newlyCompleted: string[] = [];
  for (const b of next.bounties) {
    if (b.claimed) continue;
    const tpl = BOUNTY_BY_ID[b.templateId];
    if (!tpl || tpl.metric !== metric) continue;
    const before = b.progress;
    b.progress = Math.min(tpl.target, b.progress + Math.floor(delta));
    if (before < tpl.target && b.progress >= tpl.target) {
      newlyCompleted.push(tpl.title);
    }
  }
  return { save: next, newlyCompleted };
};

/** Claims a completed Oath Bounty, grants its Shards/Ore/XP/Seals/Chest, and rotates in a fresh bounty! */
export const claimOathBounty = (
  save: CampaignSave,
  templateId: string,
): { save: CampaignSave; claimed: boolean; leveledUp: boolean; newLevel: number } => {
  const next = cleanCampaignSave(save);
  const idx = next.bounties.findIndex((b) => b.templateId === templateId);
  if (idx < 0) return { save, claimed: false, leveledUp: false, newLevel: levelFromXp(save.xp).level };
  const entry = next.bounties[idx]!;
  const tpl = BOUNTY_BY_ID[entry.templateId];
  if (!tpl || entry.claimed || entry.progress < tpl.target) {
    return { save, claimed: false, leveledUp: false, newLevel: levelFromXp(save.xp).level };
  }
  const beforeLv = levelFromXp(next.xp).level;
  next.shards += tpl.shards;
  next.ore += tpl.ore;
  next.xp += tpl.xp;
  next.seals += tpl.seals;
  next.bountiesCompleted += 1;
  if (tpl.chestTier) {
    next.unopenedChests.push({
      id: `chest_${++next.nextUid}`,
      tier: tpl.chestTier,
      label: `${tpl.title} Reliquary`,
      seed: ((next.bountiesCompleted * 65537) ^ (next.nextUid * 104729)) >>> 0,
    });
  }
  // Rotate in a fresh un-held bounty immediately so the loop never runs dry!
  next.bounties[idx] = nextReplacementBounty(next.bounties, next.bountiesCompleted + next.nextUid);
  const afterLv = levelFromXp(next.xp).level;
  return { save: next, claimed: true, leveledUp: afterLv > beforeLv, newLevel: afterLv };
};

/** Sanitizes untrusted JSON into a valid, bounded `CampaignSave`. */
export const cleanCampaignSave = (raw: unknown): CampaignSave => {
  const out = defaultCampaignSave();
  if (!isObject(raw)) return out;

  out.xp = wholeUpTo(raw.xp, 1e9);
  out.shards = wholeUpTo(raw.shards, 1e9);
  out.ore = wholeUpTo(raw.ore, 1e9);
  out.seals = wholeUpTo(raw.seals, 1e9);
  out.totalKills = wholeUpTo(raw.totalKills, 1e9);
  out.bossesSlain = wholeUpTo(raw.bossesSlain, 1e9);
  out.highestCombo = wholeUpTo(raw.highestCombo, 1e6);
  out.nextUid = Math.max(10, wholeUpTo(raw.nextUid, 1e9));

  if (typeof raw.lastChapterId === 'string' && out.chapters[raw.lastChapterId]) {
    out.lastChapterId = raw.lastChapterId;
  }
  if (raw.lastDifficulty === 'story' || raw.lastDifficulty === 'heroic' || raw.lastDifficulty === 'mythic') {
    out.lastDifficulty = raw.lastDifficulty;
  }

  const maxTalentPts = totalTalentPointsForLevel(levelFromXp(out.xp).level);
  if (isObject(raw.talents)) {
    let spent = 0;
    for (const id of TALENT_IDS) {
      const v = Math.min(3, wholeUpTo(raw.talents[id], 3));
      const allowed = Math.min(v, Math.max(0, maxTalentPts - spent));
      if (allowed > 0) {
        out.talents[id] = allowed;
        spent += allowed;
      }
    }
  }

  if (Array.isArray(raw.inventory)) {
    const cleanItems: RelicItem[] = [];
    const seenUid = new Set<string>();
    for (const entry of raw.inventory) {
      if (cleanItems.length >= MAX_INVENTORY_ITEMS || !isObject(entry)) continue;
      const uid = typeof entry.uid === 'string' && entry.uid.length > 0 && entry.uid.length < 48 ? entry.uid : null;
      const tpl = typeof entry.templateId === 'string' ? RELIC_TEMPLATE_BY_ID[entry.templateId] : undefined;
      const rarity = typeof entry.rarity === 'string' && (RELIC_RARITIES as readonly string[]).includes(entry.rarity) ? (entry.rarity as RelicRarity) : null;
      if (!uid || seenUid.has(uid) || !tpl || !rarity) continue;
      seenUid.add(uid);
      const base = instantiateRelic(tpl, rarity, uid, 0.5);
      const upgradeLevel = wholeUpTo(entry.upgradeLevel, 10);
      const customSet =
        typeof entry.setId === 'string' && (RELIC_SET_IDS as readonly string[]).includes(entry.setId)
          ? (entry.setId as RelicSetId)
          : base.setId;
      const customRune =
        typeof entry.inscription === 'string' && (RELIC_INSCRIPTION_IDS as readonly string[]).includes(entry.inscription)
          ? (entry.inscription as RelicInscriptionId)
          : undefined;
      cleanItems.push({
        ...base,
        ...(customSet ? { setId: customSet } : {}),
        ...(customRune ? { inscription: customRune } : {}),
        upgradeLevel,
        ...(entry.locked === true ? { locked: true } : {}),
      });
    }
    if (cleanItems.length > 0) out.inventory = cleanItems;
  }

  out.equipped = {};
  if (isObject(raw.equipped)) {
    const validUids = new Set(out.inventory.map((i) => i.uid));
    for (const slot of RELIC_SLOTS) {
      const uid = raw.equipped[slot];
      if (typeof uid === 'string' && validUids.has(uid)) {
        const match = out.inventory.find((i) => i.uid === uid);
        if (match && match.slot === slot) out.equipped[slot] = uid;
      }
    }
  }

  if (isObject(raw.chapters)) {
    for (let i = 0; i < CAMPAIGN_CHAPTERS.length; i++) {
      const ch = CAMPAIGN_CHAPTERS[i]!;
      const c = raw.chapters[ch.id];
      if (!isObject(c)) continue;
      const bestStars = Math.min(3, wholeUpTo(c.bestStars, 3)) as 0 | 1 | 2 | 3;
      const diffs = Array.isArray(c.clearedDifficulties)
        ? [...new Set(c.clearedDifficulties.filter((d): d is CampaignDifficulty => d === 'story' || d === 'heroic' || d === 'mythic'))]
        : [];
      const rank = typeof c.bestComboRank === 'string' && (COMBO_RANKS as readonly string[]).includes(c.bestComboRank)
        ? (c.bestComboRank as ComboRank)
        : 'D';
      const time = typeof c.bestTimeSec === 'number' && Number.isFinite(c.bestTimeSec) && c.bestTimeSec > 0 && c.bestTimeSec < 36000
        ? Math.round(c.bestTimeSec)
        : null;
      const rushTime = typeof c.bestBossRushSec === 'number' && Number.isFinite(c.bestBossRushSec) && c.bestBossRushSec > 0 && c.bestBossRushSec < 36000
        ? Math.round(c.bestBossRushSec)
        : null;
      out.chapters[ch.id] = {
        unlocked: i === 0 || Boolean(c.unlocked) || bestStars > 0,
        bestStars,
        clearedDifficulties: diffs,
        bestComboRank: rank,
        bestTimeSec: time,
        bestBossRushSec: rushTime,
        bestMythicKey: wholeUpTo(c.bestMythicKey, MAX_MYTHIC_KEY),
        clears: wholeUpTo(c.clears, 1e6),
      };
    }
  }

  if (Array.isArray(raw.unopenedChests)) {
    out.unopenedChests = [];
    for (const c of raw.unopenedChests) {
      if (out.unopenedChests.length >= 24 || !isObject(c)) continue;
      const tier = c.tier === 'iron' || c.tier === 'gilded' || c.tier === 'sovereign' || c.tier === 'mythic' ? c.tier : null;
      const id = typeof c.id === 'string' && c.id.length > 0 && c.id.length < 48 ? c.id : null;
      const label = typeof c.label === 'string' && c.label.length > 0 && c.label.length < 80 ? c.label : 'Reliquary Chest';
      if (!tier || !id) continue;
      out.unopenedChests.push({
        id,
        tier,
        label,
        seed: wholeUpTo(c.seed, 0xffffffff),
        ...(typeof c.guaranteedTemplateId === 'string' && RELIC_TEMPLATE_BY_ID[c.guaranteedTemplateId]
          ? { guaranteedTemplateId: c.guaranteedTemplateId }
          : {}),
      });
    }
  }

  if (isObject(raw.pity)) {
    out.pity = {
      legendaryMisses: wholeUpTo(raw.pity.legendaryMisses, 50),
      mythicMisses: wholeUpTo(raw.pity.mythicMisses, 50),
    };
  }

  if (Array.isArray(raw.claimedMilestones)) {
    const validMs = new Set(STAR_MILESTONES.map((m) => m.id));
    out.claimedMilestones = [...new Set(raw.claimedMilestones.filter((id): id is string => typeof id === 'string' && validMs.has(id)))];
  }

  if (Array.isArray(raw.claimedDeeds)) {
    out.claimedDeeds = [...new Set(raw.claimedDeeds.filter((id): id is string => typeof id === 'string' && Boolean(OATH_DEED_BY_ID[id])))];
  }

  if (Array.isArray(raw.claimedMasteryMilestones)) {
    out.claimedMasteryMilestones = [
      ...new Set(
        raw.claimedMasteryMilestones.filter(
          (k): k is string => typeof k === 'string' && /^[a-z0-9_-]{1,24}:(5|10)$/.test(k),
        ),
      ),
    ].slice(0, 48);
  }

  out.bountiesCompleted = wholeUpTo(raw.bountiesCompleted, 1e6);
  out.lastContractDay = wholeUpTo(raw.lastContractDay, 1e7);
  out.contractStreak = wholeUpTo(raw.contractStreak, 999);
  out.vaultWeek = wholeUpTo(raw.vaultWeek, 1e6);
  out.weeklyVaultRuns = wholeUpTo(raw.weeklyVaultRuns, 999);
  out.weeklyVaultBestKey = wholeUpTo(raw.weeklyVaultBestKey, MAX_MYTHIC_KEY);
  if (Array.isArray(raw.claimedVaultSeals)) {
    out.claimedVaultSeals = [
      ...new Set(
        raw.claimedVaultSeals.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 2),
      ),
    ];
  }
  out.mythicKeyUnlocked = Math.max(1, Math.min(MAX_MYTHIC_KEY, wholeUpTo(raw.mythicKeyUnlocked, MAX_MYTHIC_KEY) || 1));
  out.selectedMythicKey = Math.min(out.mythicKeyUnlocked, wholeUpTo(raw.selectedMythicKey, MAX_MYTHIC_KEY));

  if (Array.isArray(raw.bounties)) {
    const validB: ActiveBounty[] = [];
    const seen = new Set<string>();
    for (const b of raw.bounties) {
      if (validB.length >= ACTIVE_BOUNTY_COUNT || !isObject(b)) continue;
      const tpl = typeof b.templateId === 'string' ? BOUNTY_BY_ID[b.templateId] : undefined;
      if (!tpl || seen.has(tpl.id)) continue;
      seen.add(tpl.id);
      validB.push({
        templateId: tpl.id,
        progress: wholeUpTo(b.progress, tpl.target),
        claimed: Boolean(b.claimed),
      });
    }
    while (validB.length < ACTIVE_BOUNTY_COUNT) {
      validB.push(nextReplacementBounty(validB, validB.length + out.bountiesCompleted));
    }
    out.bounties = validB;
  }

  if (isObject(raw.heroMastery)) {
    const entries = Object.entries(raw.heroMastery).slice(0, 24);
    for (const [hid, val] of entries) {
      if (hid.length === 0 || hid.length >= 32 || !isObject(val)) continue;
      const xp = wholeUpTo(val.xp, 1e8);
      const clears = wholeUpTo(val.clears, 1e6);
      if (xp > 0 || clears > 0) out.heroMastery[hid] = { xp, clears };
    }
  }

  const maxPts = totalTalentPointsForLevel(levelFromXp(out.xp).level);
  const byUid = new Map(out.inventory.map((i) => [i.uid, i]));
  out.loadouts = [null, null, null];
  if (Array.isArray(raw.loadouts)) {
    for (let idx = 0; idx < MAX_BUILD_LOADOUTS; idx++) {
      const entry = raw.loadouts[idx];
      if (!isObject(entry)) continue;
      const nameRaw = typeof entry.name === 'string' ? entry.name.trim().slice(0, 28) : '';
      const name = nameRaw || `Loadout ${['I', 'II', 'III'][idx]}`;
      const eq: Partial<Record<RelicSlot, string>> = {};
      if (isObject(entry.equipped)) {
        for (const slot of RELIC_SLOTS) {
          const uid = entry.equipped[slot];
          if (typeof uid === 'string') {
            const match = byUid.get(uid);
            if (match && match.slot === slot) eq[slot] = uid;
          }
        }
      }
      const tals: Partial<Record<TalentId, number>> = {};
      let spent = 0;
      if (isObject(entry.talents)) {
        for (const tid of TALENT_IDS) {
          const rk = Math.min(3, wholeUpTo(entry.talents[tid], 3));
          if (rk > 0 && spent + rk <= maxPts) {
            tals[tid] = rk;
            spent += rk;
          }
        }
      }
      const savedPower = wholeUpTo(entry.savedPower, 99999);
      out.loadouts[idx] = { name, equipped: eq, talents: tals, savedPower };
    }
  }
  out.activeLoadout =
    typeof raw.activeLoadout === 'number' &&
    Number.isInteger(raw.activeLoadout) &&
    raw.activeLoadout >= 0 &&
    raw.activeLoadout < MAX_BUILD_LOADOUTS &&
    out.loadouts[raw.activeLoadout] !== null
      ? raw.activeLoadout
      : null;

  return out;
};

/** Snapshots current equipped Relics & Oath Talents into Armory Loadout slot `0..2`. */
export const saveBuildLoadout = (save: CampaignSave, slotIndex: number, customName?: string): CampaignSave => {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_BUILD_LOADOUTS) return save;
  const next = cleanCampaignSave(save);
  const power = powerProfileOf(next);
  let autoName = `Loadout ${['I', 'II', 'III'][slotIndex]}`;
  const topSet = power.activeSets.find((s) => s.fourPiece) ?? power.activeSets[0];
  if (topSet) {
    autoName = RELIC_SETS[topSet.setId].name.split(' ')[0]!;
  }
  const cleanName = (customName ?? '').trim().slice(0, 28) || autoName;
  next.loadouts[slotIndex] = {
    name: cleanName,
    equipped: { ...next.equipped },
    talents: { ...next.talents },
    savedPower: power.powerScore,
  };
  next.activeLoadout = slotIndex;
  return next;
};

/** Equips all still-owned Relics & restores legal Oath Talents from Armory Loadout slot `0..2`. */
export const applyBuildLoadout = (save: CampaignSave, slotIndex: number): { save: CampaignSave; applied: boolean } => {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_BUILD_LOADOUTS) {
    return { save, applied: false };
  }
  const next = cleanCampaignSave(save);
  const preset = next.loadouts[slotIndex];
  if (!preset) return { save, applied: false };
  const byUid = new Map(next.inventory.map((i) => [i.uid, i]));
  const eq: Partial<Record<RelicSlot, string>> = {};
  for (const slot of RELIC_SLOTS) {
    const uid = preset.equipped[slot];
    if (uid) {
      const match = byUid.get(uid);
      if (match && match.slot === slot) eq[slot] = uid;
    }
  }
  const maxPts = totalTalentPointsForLevel(levelFromXp(next.xp).level);
  const tals: Partial<Record<TalentId, number>> = {};
  let spent = 0;
  for (const tid of TALENT_IDS) {
    const rk = Math.min(3, Math.max(0, Math.floor(preset.talents[tid] ?? 0)));
    if (rk > 0 && spent + rk <= maxPts) {
      tals[tid] = rk;
      spent += rk;
    }
  }
  next.equipped = eq;
  next.talents = tals;
  next.activeLoadout = slotIndex;
  const freshPwr = powerProfileOf(next).powerScore;
  next.loadouts[slotIndex] = { ...preset, savedPower: freshPwr };
  return { save: next, applied: true };
};

export const clearBuildLoadout = (save: CampaignSave, slotIndex: number): CampaignSave => {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_BUILD_LOADOUTS) return save;
  const next = cleanCampaignSave(save);
  next.loadouts[slotIndex] = null;
  if (next.activeLoadout === slotIndex) next.activeLoadout = null;
  return next;
};

const MASTERY_TITLES: readonly string[] = [
  'Novice',
  'Initiate',
  'Sworn',
  'Vanguard',
  'Veteran',
  'Warden',
  'Champion',
  'Paragon',
  'Ascendant',
  'Oathbound',
];

const MASTERY_STEP_XP = [0, 300, 750, 1400, 2300, 3500, 5100, 7200, 9800, 13000] as const;

/** Computes a hero's Campaign Mastery Rank (1..10) and title from their accumulated campaign victories. */
export const heroMasteryOf = (save: CampaignSave, heroId: string): HeroMasteryView => {
  const rec = save.heroMastery[heroId] ?? { xp: 0, clears: 0 };
  let rank = 1;
  for (let i = 1; i < MASTERY_STEP_XP.length; i++) {
    if (rec.xp >= MASTERY_STEP_XP[i]!) rank = i + 1;
    else break;
  }
  const maxRank = rank >= MASTERY_STEP_XP.length;
  const floorXp = MASTERY_STEP_XP[rank - 1]!;
  const nextXp = maxRank ? floorXp : MASTERY_STEP_XP[rank]!;
  const needed = Math.max(1, nextXp - floorXp);
  const into = Math.max(0, rec.xp - floorXp);
  return {
    rank,
    title: MASTERY_TITLES[rank - 1] ?? 'Oathbound',
    xp: rec.xp,
    clears: rec.clears,
    intoRank: maxRank ? needed : into,
    neededForNext: needed,
    fraction: maxRank ? 1 : Math.min(1, into / needed),
    maxRank,
    powerBonusPct: (rank - 1) * 2,
    hpBonus: (rank - 1) * 25,
  };
};

/** Canonical combat Power Score contribution of a single Relic (used for Hearth Forge comparison badges & Auto-Equip). */
export const relicScoreOf = (item: RelicItem): number => {
  const s = relicStatsAtLevel(item);
  return Math.round(
    s.power * 420 +
      s.maxHp * 0.28 +
      s.armor * 2.6 +
      s.stagger * 180 +
      s.critChance * 320 +
      s.critMult * 150 +
      s.cooldownRate * 240 +
      s.moveSpeed * 120 +
      s.lifesteal * 260 +
      s.shardBonus * 60 +
      rarityIndex(item.rarity) * 14 +
      item.upgradeLevel * 6,
  );
};

export const bestRelicInSlot = (save: CampaignSave, slot: RelicSlot): RelicItem | null => {
  const candidates = save.inventory.filter((i) => i.slot === slot);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => relicScoreOf(b) - relicScoreOf(a) || rarityIndex(b.rarity) - rarityIndex(a.rarity) || b.upgradeLevel - a.upgradeLevel);
  return candidates[0] ?? null;
};
