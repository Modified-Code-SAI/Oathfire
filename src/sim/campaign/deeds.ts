// Oathfire Campaign Deeds & Triumphs — 12 deterministic long-horizon achievements
// evaluated directly from `CampaignSave` state with instant Shard, Ore, Seal, and Reliquary rewards.
// Pure zero-DOM module safe for both client and server simulation parity.

import type { ChestTier } from './chapters';
import { CAMPAIGN_CHAPTERS } from './chapters';
import { levelFromXp } from './progression';
import { equippedRelicMap, powerProfileOf, totalCampaignStars, type CampaignSave } from './save';

export interface OathDeedDef {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: 'saga' | 'combat' | 'forge' | 'mastery';
  readonly accent: string;
  readonly target: number;
  readonly shards: number;
  readonly ore: number;
  readonly seals: number;
  readonly chestTier?: ChestTier;
  readonly measure: (save: CampaignSave) => number;
}

export interface OathDeedStatus {
  readonly def: OathDeedDef;
  readonly progress: number;
  readonly completed: boolean;
  readonly claimed: boolean;
  readonly ready: boolean;
}

const actStars = (save: CampaignSave, act: number): number =>
  CAMPAIGN_CHAPTERS.filter((c) => c.act === act).reduce(
    (sum, c) => sum + (save.chapters[c.id]?.bestStars ?? 0),
    0,
  );

const maxRelicTemper = (save: CampaignSave): number =>
  save.inventory.reduce((best, item) => Math.max(best, item.upgradeLevel), 0);

const distinctHeroesWithClear = (save: CampaignSave): number =>
  Object.values(save.heroMastery).filter((m) => m.clears > 0).length;

const equippedMythicCount = (save: CampaignSave): number =>
  Object.values(equippedRelicMap(save)).filter((item) => item?.rarity === 'mythic').length;

const equippedInscribedCount = (save: CampaignSave): number =>
  Object.values(equippedRelicMap(save)).filter((item) => Boolean(item?.inscription)).length;

const bossRushChaptersCleared = (save: CampaignSave): number =>
  CAMPAIGN_CHAPTERS.filter((c) => save.chapters[c.id]?.bestBossRushSec !== null && save.chapters[c.id]?.bestBossRushSec !== undefined).length;

export const OATH_DEEDS: readonly OathDeedDef[] = Object.freeze([
  {
    id: 'deed_first_spark',
    title: 'First Spark',
    description: 'Clear any Chronicles Campaign chapter.',
    category: 'saga',
    accent: '#f2b632',
    target: 1,
    shards: 180,
    ore: 25,
    seals: 1,
    measure: (s) => Math.min(1, s.bossesSlain),
  },
  {
    id: 'deed_act1_stars',
    title: "Bridgebreaker's Bane",
    description: 'Earn all 6 Stars across Act I: Vowbridge.',
    category: 'saga',
    accent: '#ffae42',
    target: 6,
    shards: 260,
    ore: 40,
    seals: 1,
    chestTier: 'iron',
    measure: (s) => actStars(s, 1),
  },
  {
    id: 'deed_act3_clear',
    title: 'Anvil of the Harvest',
    description: 'Defeat Forgemaster Tharn in Chapter 6.',
    category: 'saga',
    accent: '#ff8a34',
    target: 1,
    shards: 360,
    ore: 65,
    seals: 2,
    chestTier: 'gilded',
    measure: (s) => ((s.chapters['ch06_kilnmasters_toll']?.clears ?? 0) > 0 ? 1 : 0),
  },
  {
    id: 'deed_saga_crown',
    title: 'Crown Shattered',
    description: 'Vanquish Malrik, The Ashen Sovereign in Chapter 12.',
    category: 'saga',
    accent: '#ff5268',
    target: 1,
    shards: 850,
    ore: 160,
    seals: 4,
    chestTier: 'sovereign',
    measure: (s) => ((s.chapters['ch12_ashen_sovereign']?.clears ?? 0) > 0 ? 1 : 0),
  },
  {
    id: 'deed_36_stars',
    title: 'Thirty-Six Vows',
    description: 'Earn every Campaign Star across all 12 Chapters (36/36).',
    category: 'mastery',
    accent: '#ffd86e',
    target: 36,
    shards: 1600,
    ore: 320,
    seals: 10,
    chestTier: 'mythic',
    measure: (s) => totalCampaignStars(s),
  },
  {
    id: 'deed_oathbound_combo',
    title: 'Incandescent Fury',
    description: 'Reach a 25-Hit Style Combo streak during Campaign battle.',
    category: 'combat',
    accent: '#ff9c3c',
    target: 25,
    shards: 320,
    ore: 50,
    seals: 1,
    measure: (s) => s.highestCombo,
  },
  {
    id: 'deed_vanguard_slayer',
    title: 'Reaper of Cinder',
    description: 'Slay 250 Cinderbound Vanguard foes across the Campaign.',
    category: 'combat',
    accent: '#ff6c48',
    target: 250,
    shards: 420,
    ore: 75,
    seals: 2,
    chestTier: 'gilded',
    measure: (s) => s.totalKills,
  },
  {
    id: 'deed_bounty_ledger',
    title: "Vowkeeper's Ledger",
    description: 'Complete and claim 5 rotating Oath Bounties.',
    category: 'combat',
    accent: '#e8b954',
    target: 5,
    shards: 380,
    ore: 65,
    seals: 2,
    chestTier: 'gilded',
    measure: (s) => s.bountiesCompleted,
  },
  {
    id: 'deed_master_smith',
    title: 'Master of the Anvil',
    description: 'Temper any Oath Relic to +5 or higher at the Hearth Forge.',
    category: 'forge',
    accent: '#ff9e44',
    target: 5,
    shards: 420,
    ore: 80,
    seals: 2,
    measure: (s) => maxRelicTemper(s),
  },
  {
    id: 'deed_order_awakened',
    title: 'Sacred Order Awakened',
    description: 'Equip a full 4-Piece Sacred Relic Order Set simultaneously.',
    category: 'forge',
    accent: '#c57aff',
    target: 4,
    shards: 550,
    ore: 110,
    seals: 3,
    chestTier: 'sovereign',
    measure: (s) => powerProfileOf(s).activeSets.reduce((best, st) => Math.max(best, st.count), 0),
  },
  {
    id: 'deed_fellowship',
    title: 'Fellowship of the Hearth',
    description: 'Clear Campaign chapters with 3 distinct playable Heroes.',
    category: 'mastery',
    accent: '#68d4a0',
    target: 3,
    shards: 460,
    ore: 85,
    seals: 2,
    chestTier: 'gilded',
    measure: (s) => distinctHeroesWithClear(s),
  },
  {
    id: 'deed_mythic_delver',
    title: 'Crucible Ascendant',
    description: 'Unlock Mythic+ Escalation Key +5 or higher.',
    category: 'mastery',
    accent: '#ff4b6a',
    target: 5,
    shards: 800,
    ore: 150,
    seals: 5,
    chestTier: 'mythic',
    measure: (s) => s.mythicKeyUnlocked,
  },
  {
    id: 'deed_masterwork_10',
    title: 'Forge Sovereign',
    description: 'Temper any Oath Relic all the way to +10 Masterwork.',
    category: 'forge',
    accent: '#ffd866',
    target: 10,
    shards: 750,
    ore: 140,
    seals: 4,
    chestTier: 'sovereign',
    measure: (s) => maxRelicTemper(s),
  },
  {
    id: 'deed_mythic_armory',
    title: 'Mythic Regalia',
    description: 'Equip 3 or more Mythic-rarity Relics simultaneously.',
    category: 'forge',
    accent: '#ff5268',
    target: 3,
    shards: 1000,
    ore: 180,
    seals: 6,
    chestTier: 'mythic',
    measure: (s) => equippedMythicCount(s),
  },
  {
    id: 'deed_boss_rush_blitz',
    title: 'Crucible Blitz',
    description: 'Set a Boss Rush Speedrun PB across 6 different Chapters.',
    category: 'combat',
    accent: '#ffae42',
    target: 6,
    shards: 850,
    ore: 150,
    seals: 5,
    chestTier: 'sovereign',
    measure: (s) => bossRushChaptersCleared(s),
  },
  {
    id: 'deed_sovereign_ascendant',
    title: 'Eternal Paragon',
    description: 'Reach Sovereign Ascension ★1 past Campaign Level 50.',
    category: 'mastery',
    accent: '#ff7096',
    target: 1,
    shards: 1500,
    ore: 260,
    seals: 8,
    chestTier: 'mythic',
    measure: (s) => levelFromXp(s.xp).ascensionRank,
  },
  {
    id: 'deed_runemaster',
    title: 'Hearth Runemaster',
    description: 'Etch Hearth Rune Inscriptions onto 3 Equipped Relics simultaneously.',
    category: 'forge',
    accent: '#56e8b8',
    target: 3,
    shards: 900,
    ore: 140,
    seals: 5,
    chestTier: 'sovereign',
    measure: (s) => equippedInscribedCount(s),
  },
]);

export const OATH_DEED_BY_ID: Readonly<Record<string, OathDeedDef>> = Object.freeze(
  Object.fromEntries(OATH_DEEDS.map((d) => [d.id, d])),
);

/** Evaluates live completion & claim readiness across all 12 Oath Deeds. */
export const evaluateOathDeeds = (save: CampaignSave): OathDeedStatus[] =>
  OATH_DEEDS.map((def) => {
    const progress = Math.min(def.target, Math.max(0, Math.floor(def.measure(save))));
    const completed = progress >= def.target;
    const claimed = save.claimedDeeds.includes(def.id);
    return { def, progress, completed, claimed, ready: completed && !claimed };
  });
