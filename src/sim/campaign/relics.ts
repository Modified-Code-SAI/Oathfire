// Oathfire Relic Loot, 4 Named Sets, Hierarchical 2-Stage Drop Tables,
// Soft+Hard Pity Guarantee (v01-04), and Hearth Forge Tempering (+0 to +10).
// Pure deterministic simulation module with zero DOM imports.

import type { ChestTier } from './chapters';

export const RELIC_SLOTS = ['weapon', 'mantle', 'signet', 'talisman', 'crown'] as const;
export type RelicSlot = (typeof RELIC_SLOTS)[number];

export const RELIC_SLOT_LABELS: Readonly<Record<RelicSlot, string>> = Object.freeze({
  weapon: 'Weapon Crest',
  mantle: 'Oath Mantle',
  signet: 'Hearth Signet',
  talisman: 'Ward Talisman',
  crown: 'Crown Relic',
});

export const RELIC_RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'] as const;
export type RelicRarity = (typeof RELIC_RARITIES)[number];

export interface RaritySpec {
  readonly id: RelicRarity;
  readonly label: string;
  readonly color: string;
  readonly glowHex: number;
  readonly statMult: number;
  readonly maxUpgrade: number;
  readonly salvageShards: number;
  readonly salvageOre: number;
}

export const RARITY_SPECS: Readonly<Record<RelicRarity, RaritySpec>> = Object.freeze({
  common: { id: 'common', label: 'Common', color: '#cfc5b4', glowHex: 0xd9cfc0, statMult: 1.0, maxUpgrade: 5, salvageShards: 35, salvageOre: 5 },
  uncommon: { id: 'uncommon', label: 'Uncommon', color: '#58d67c', glowHex: 0x58d67c, statMult: 1.24, maxUpgrade: 6, salvageShards: 65, salvageOre: 12 },
  rare: { id: 'rare', label: 'Rare', color: '#4fa8ff', glowHex: 0x4fa8ff, statMult: 1.52, maxUpgrade: 8, salvageShards: 120, salvageOre: 24 },
  epic: { id: 'epic', label: 'Epic', color: '#b76cff', glowHex: 0xb76cff, statMult: 1.88, maxUpgrade: 9, salvageShards: 220, salvageOre: 45 },
  legendary: { id: 'legendary', label: 'Legendary', color: '#ffb844', glowHex: 0xffb844, statMult: 2.35, maxUpgrade: 10, salvageShards: 420, salvageOre: 85 },
  mythic: { id: 'mythic', label: 'Mythic', color: '#ff5268', glowHex: 0xff4662, statMult: 2.85, maxUpgrade: 10, salvageShards: 750, salvageOre: 150 },
});

export const RELIC_SET_IDS = ['sunsworn', 'cinderbound', 'nightfang', 'sovereign'] as const;
export type RelicSetId = (typeof RELIC_SET_IDS)[number];

export const RELIC_INSCRIPTION_IDS = ['sunfire', 'ironvow', 'sunder', 'gale', 'siphon', 'plunder'] as const;
export type RelicInscriptionId = (typeof RELIC_INSCRIPTION_IDS)[number];

export interface RelicInscriptionDef {
  readonly id: RelicInscriptionId;
  readonly name: string;
  readonly shortName: string;
  readonly accent: string;
  readonly summary: string;
  readonly stats: Partial<RelicBaseStats>;
}

export const RELIC_INSCRIPTIONS: Readonly<Record<RelicInscriptionId, RelicInscriptionDef>> = Object.freeze({
  sunfire: {
    id: 'sunfire',
    name: 'Rune of Sunfire',
    shortName: 'Sunfire',
    accent: '#ffb844',
    summary: '+6% Power · +4% Crit',
    stats: { power: 0.06, critChance: 0.04 },
  },
  ironvow: {
    id: 'ironvow',
    name: 'Rune of the Iron Vow',
    shortName: 'Iron Vow',
    accent: '#6bc4ff',
    summary: '+160 HP · +18 Armor',
    stats: { maxHp: 160, armor: 18 },
  },
  sunder: {
    id: 'sunder',
    name: 'Rune of Sundering',
    shortName: 'Sundering',
    accent: '#ff6b6b',
    summary: '+18% Stagger · +10% Crit Dmg',
    stats: { stagger: 0.18, critMult: 0.1 },
  },
  gale: {
    id: 'gale',
    name: 'Rune of the Gale',
    shortName: 'Gale',
    accent: '#56e8b8',
    summary: '+8% Haste · +4% Speed',
    stats: { cooldownRate: 0.08, moveSpeed: 0.04 },
  },
  siphon: {
    id: 'siphon',
    name: 'Rune of Siphoning',
    shortName: 'Siphoning',
    accent: '#c784ff',
    summary: '+4% Leech · +90 HP',
    stats: { lifesteal: 0.04, maxHp: 90 },
  },
  plunder: {
    id: 'plunder',
    name: 'Rune of Fortune',
    shortName: 'Fortune',
    accent: '#ffd466',
    summary: '+18% Shards · +4% Power',
    stats: { shardBonus: 0.18, power: 0.04 },
  },
});

export const INSCRIBE_RELIC_COST = Object.freeze({ shards: 180, ore: 25, seals: 1 });

export interface RelicSetDef {
  readonly id: RelicSetId;
  readonly name: string;
  readonly accent: string;
  readonly twoPieceLabel: string;
  readonly fourPieceLabel: string;
  readonly twoPieceStats: { power?: number; maxHp?: number; armor?: number; cooldownRate?: number; critChance?: number; lifesteal?: number };
  readonly fourPieceStats: { power?: number; stagger?: number; critMult?: number; detonationRefund?: number; shieldOnOathstep?: number; ultChargeRate?: number };
}

export const RELIC_SETS: Readonly<Record<RelicSetId, RelicSetDef>> = Object.freeze({
  sunsworn: {
    id: 'sunsworn',
    name: 'Sunsworn Vanguard',
    accent: '#f2b632',
    twoPieceLabel: '+280 Max HP & +18 Armor',
    fourPieceLabel: '+260 Oathstep Barrier & +20% Boss Stagger',
    twoPieceStats: { maxHp: 280, armor: 18 },
    fourPieceStats: { shieldOnOathstep: 260, stagger: 0.2 },
  },
  cinderbound: {
    id: 'cinderbound',
    name: 'Cinderbound Kiln-Lord',
    accent: '#ff7a2a',
    twoPieceLabel: '+12% Power & +8% Cooldown Haste',
    fourPieceLabel: '+22% Detonation Cooldown Refund & +18% Power',
    twoPieceStats: { power: 0.12, cooldownRate: 0.08 },
    fourPieceStats: { detonationRefund: 0.22, power: 0.18 },
  },
  nightfang: {
    id: 'nightfang',
    name: 'Nightfang Duskwatch',
    accent: '#9a5ce6',
    twoPieceLabel: '+9% Crit Chance & +5% Lifesteal',
    fourPieceLabel: '+35% Crit Damage & +20% Ultimate Charge Rate',
    twoPieceStats: { critChance: 0.09, lifesteal: 0.05 },
    fourPieceStats: { critMult: 0.35, ultChargeRate: 0.2 },
  },
  sovereign: {
    id: 'sovereign',
    name: "Ashen Sovereign's Regalia",
    accent: '#ff5268',
    twoPieceLabel: '+15% Power, +240 Max HP & +10% Haste',
    fourPieceLabel: '+25% Power, +30% Boss Stagger & +25% Ult Charge',
    twoPieceStats: { power: 0.15, maxHp: 240, cooldownRate: 0.1 },
    fourPieceStats: { power: 0.25, stagger: 0.3, ultChargeRate: 0.25 },
  },
});

export interface RelicBaseStats {
  readonly power: number;
  readonly maxHp: number;
  readonly armor: number;
  readonly stagger: number;
  readonly critChance: number;
  readonly critMult: number;
  readonly cooldownRate: number;
  readonly moveSpeed: number;
  readonly lifesteal: number;
  readonly shardBonus: number;
}

export interface RelicTemplate {
  readonly id: string;
  readonly name: string;
  readonly slot: RelicSlot;
  readonly setId?: RelicSetId;
  readonly minRarity: RelicRarity;
  readonly lore: string;
  readonly passiveName?: string;
  readonly stats: Partial<RelicBaseStats>;
}

export interface RelicItem {
  readonly uid: string;
  readonly templateId: string;
  readonly name: string;
  readonly slot: RelicSlot;
  readonly rarity: RelicRarity;
  readonly setId?: RelicSetId;
  readonly inscription?: RelicInscriptionId;
  readonly upgradeLevel: number;
  readonly locked?: boolean;
  readonly lore: string;
  readonly passiveName?: string;
  readonly baseStats: RelicBaseStats;
}

const ZERO_STATS: RelicBaseStats = {
  power: 0, maxHp: 0, armor: 0, stagger: 0, critChance: 0, critMult: 0, cooldownRate: 0, moveSpeed: 0, lifesteal: 0, shardBonus: 0,
};

export const RELIC_TEMPLATES: readonly RelicTemplate[] = Object.freeze([
  // Weapon Crests
  { id: 'crest_sun_edge', name: 'Dawnstone Edge Crest', slot: 'weapon', setId: 'sunsworn', minRarity: 'common', lore: 'Tempered in the sunlit forge of Vowbridge.', stats: { power: 0.08, stagger: 0.06 } },
  { id: 'crest_kiln_ember', name: 'Kiln-Core Brand', slot: 'weapon', setId: 'cinderbound', minRarity: 'common', lore: 'Hums with captive furnace lightning.', stats: { power: 0.1, critChance: 0.03 } },
  { id: 'crest_dusk_fang', name: 'Nightfang Whisper-Crest', slot: 'weapon', setId: 'nightfang', minRarity: 'uncommon', lore: 'Quenched in Fanewood hemlock under a moonless span.', stats: { power: 0.07, critChance: 0.05, critMult: 0.08 } },
  { id: 'relic_bridgebreaker_crest', name: "Vorn's Bridgebreaker Edge", slot: 'weapon', setId: 'cinderbound', minRarity: 'rare', lore: 'Prized trophy torn from the siege captain of Vowbridge.', passiveName: 'Span-Shatter', stats: { power: 0.12, stagger: 0.14 } },
  { id: 'relic_tharn_anvil_crest', name: "Tharn's Molten Hammer-Crest", slot: 'weapon', setId: 'cinderbound', minRarity: 'epic', lore: 'Masterwork slag still glowing from Harrowmill’s crown.', passiveName: 'Anvil Quake', stats: { power: 0.14, stagger: 0.18, critMult: 0.1 } },
  { id: 'crest_sovereign_blade', name: 'Sovereign Cleave Sigil', slot: 'weapon', setId: 'sovereign', minRarity: 'legendary', lore: 'Splintered from Malrik’s greatblade inside the Sanctum.', passiveName: 'Ashen Edge', stats: { power: 0.17, stagger: 0.16, critChance: 0.05 } },

  // Oath Mantles
  { id: 'mantle_keeper_weave', name: 'Keeper Bridge-Mantle', slot: 'mantle', setId: 'sunsworn', minRarity: 'common', lore: 'Gilded linen that turns aside stray cinders.', stats: { maxHp: 140, armor: 10 } },
  { id: 'mantle_quarry_hide', name: 'Hewnhollow Slate Cloak', slot: 'mantle', setId: 'cinderbound', minRarity: 'common', lore: 'Woven with volcanic glass fibers.', stats: { maxHp: 110, armor: 8, power: 0.04 } },
  { id: 'mantle_canopy_shroud', name: 'Duskwatch Rain-Shroud', slot: 'mantle', setId: 'nightfang', minRarity: 'uncommon', lore: 'Sheds rain and arrows alike beneath dark arches.', stats: { maxHp: 100, moveSpeed: 0.05, cooldownRate: 0.04 } },
  { id: 'relic_ostra_ember_mantle', name: "Ostra's Wildfire Shroud", slot: 'mantle', setId: 'cinderbound', minRarity: 'epic', lore: 'Spun from scorched barley-gold and ember silk.', passiveName: 'Cinder Draft', stats: { maxHp: 160, armor: 10, cooldownRate: 0.07 } },
  { id: 'relic_drek_quarry_plate', name: "Drek's Obsidian Bulwark Mantle", slot: 'mantle', setId: 'sunsworn', minRarity: 'epic', lore: 'Heavy chained shoulder-plates from the Deep Cut.', passiveName: 'Iron Resolve', stats: { maxHp: 220, armor: 18 } },
  { id: 'mantle_sovereign_ash', name: 'Ashen Sovereign Mantle', slot: 'mantle', setId: 'sovereign', minRarity: 'legendary', lore: 'Tattered volcanic regalia pulsing with warm hearthlight.', passiveName: 'Eclipse Ward', stats: { maxHp: 230, armor: 16, power: 0.08 } },

  // Hearth Signets
  { id: 'signet_abbey_gold', name: 'Bellgarth Choir Signet', slot: 'signet', setId: 'sunsworn', minRarity: 'common', lore: 'Cast in consecrated bronze beneath the abbey bells.', stats: { cooldownRate: 0.06, maxHp: 80 } },
  { id: 'signet_kiln_spark', name: 'Ember-Spark Ring', slot: 'signet', setId: 'cinderbound', minRarity: 'common', lore: 'Warms the knuckles whenever an Oath ignites.', stats: { power: 0.06, critChance: 0.03 } },
  { id: 'signet_hemlock_band', name: 'Nightfang Guild Signet', slot: 'signet', setId: 'nightfang', minRarity: 'uncommon', lore: 'Carries no twin’s true name in any ledger.', stats: { critChance: 0.05, moveSpeed: 0.04, shardBonus: 0.08 } },
  { id: 'relic_veyl_signet', name: "Veyl's Purged Dawn Signet", slot: 'signet', setId: 'sunsworn', minRarity: 'rare', lore: 'Cleansed of ash-corruption inside Bellgarth Cloister.', passiveName: 'Solstice Seal', stats: { cooldownRate: 0.09, armor: 10, lifesteal: 0.03 } },
  { id: 'relic_herald_censer', name: "Kaelith's Kiln-Band", slot: 'signet', setId: 'cinderbound', minRarity: 'rare', lore: 'Rings softly when solar detonations burst nearby.', passiveName: 'Herald Echo', stats: { power: 0.09, cooldownRate: 0.07 } },
  { id: 'signet_sovereign_oath', name: 'First Hearth Signet', slot: 'signet', setId: 'sovereign', minRarity: 'legendary', lore: 'Older than the Keepers and the Pact alike.', passiveName: 'First Flame', stats: { power: 0.1, critChance: 0.05, cooldownRate: 0.08 } },

  // Ward Talismans
  { id: 'talisman_lantern_charm', name: 'Vowbridge Lantern Charm', slot: 'talisman', setId: 'sunsworn', minRarity: 'common', lore: 'Never blows out in river squalls.', stats: { maxHp: 110, lifesteal: 0.03, shardBonus: 0.06 } },
  { id: 'talisman_storm_pine', name: 'Stormcarver Pine Totem', slot: 'talisman', setId: 'nightfang', minRarity: 'uncommon', lore: 'Carved from high-ridge timber split by summer thunder.', stats: { cooldownRate: 0.07, moveSpeed: 0.04 } },
  { id: 'relic_bellringer_chime', name: "Morvath's Bronze Chime", slot: 'talisman', setId: 'sunsworn', minRarity: 'rare', lore: 'Echoes with steadying resonance on heavy impacts.', passiveName: 'Choir Toll', stats: { stagger: 0.14, armor: 12, maxHp: 120 } },
  { id: 'relic_fenris_fang_talisman', name: "Fenris's Silver-Tipped Fang", slot: 'talisman', setId: 'nightfang', minRarity: 'epic', lore: 'Freed from the ash-collar in Fanewood’s misty brook.', passiveName: 'Pack Hunter', stats: { critChance: 0.06, lifesteal: 0.05, moveSpeed: 0.05 } },
  { id: 'relic_caelum_heartwood', name: "Caelum's Living Heartwood", slot: 'talisman', setId: 'sunsworn', minRarity: 'epic', lore: 'Warm sap still beats inside the ancient elder wood.', passiveName: 'Root Renewal', stats: { maxHp: 180, lifesteal: 0.06, cooldownRate: 0.06 } },
  { id: 'talisman_sovereign_core', name: 'Crucible Heart-Cinder', slot: 'talisman', setId: 'sovereign', minRarity: 'legendary', lore: 'A captive star drawn from the caldera moat.', passiveName: 'Caldera Pulse', stats: { power: 0.11, lifesteal: 0.05, shardBonus: 0.15 } },

  // Crown Relics (Capstone Slot)
  { id: 'crown_sunsworn_diadem', name: 'Dawnstone Circlet', slot: 'crown', setId: 'sunsworn', minRarity: 'rare', lore: 'Worn by bridge-wardens who never yielded an inch.', passiveName: 'Unfailing Lantern', stats: { maxHp: 160, armor: 14, power: 0.07 } },
  { id: 'crown_cinder_laurel', name: 'Kiln-Scholar Laurel', slot: 'crown', setId: 'cinderbound', minRarity: 'rare', lore: 'Leaves of forged copper that glow white-hot in battle.', passiveName: 'Overheated', stats: { power: 0.12, cooldownRate: 0.08 } },
  { id: 'crown_dusk_visor', name: 'Nightfang Shadow-Crown', slot: 'crown', setId: 'nightfang', minRarity: 'epic', lore: 'Turns every flank strike into an inescapable ambush.', passiveName: 'Deadly Cadence', stats: { critChance: 0.07, critMult: 0.14, moveSpeed: 0.05 } },
  { id: 'relic_korvath_war_crown', name: "Korvath's Pact War-Crown", slot: 'crown', setId: 'cinderbound', minRarity: 'legendary', lore: 'Gifted by the beaten General before the Obsidian Gate.', passiveName: 'Vanguard Fury', stats: { power: 0.15, stagger: 0.16, armor: 12 } },
  { id: 'relic_vaelor_obsidian_core', name: "Vaelor's Sanctum Halo", slot: 'crown', setId: 'sovereign', minRarity: 'legendary', lore: 'Orbital rune-ring salvaged from the Crucible sentinel.', passiveName: 'Solar Orbit', stats: { power: 0.14, cooldownRate: 0.1, maxHp: 180 } },
  { id: 'relic_ashen_crown_mythic', name: 'The Reforged Ashen Crown', slot: 'crown', setId: 'sovereign', minRarity: 'mythic', lore: 'Malrik’s shattered crown reforged in Dawnstone light—the ultimate prize of Oathfire.', passiveName: 'First Hearth Ascendant', stats: { power: 0.18, maxHp: 220, armor: 16, critChance: 0.06, cooldownRate: 0.1, stagger: 0.15 } },
]);

export const RELIC_TEMPLATE_BY_ID: Readonly<Record<string, RelicTemplate>> = Object.freeze(
  Object.fromEntries(RELIC_TEMPLATES.map((t) => [t.id, t])),
);

export const rarityIndex = (r: RelicRarity): number => RELIC_RARITIES.indexOf(r);

/** Scales a Relic's stats cleanly by its Hearth Forge upgrade level (+0 to +10 = +0% to +90%) plus etched Rune Inscription. */
export const relicStatsAtLevel = (item: RelicItem): RelicBaseStats => {
  const mult = 1 + Math.max(0, Math.min(10, Math.floor(item.upgradeLevel))) * 0.09;
  const b = item.baseStats;
  const r = item.inscription ? RELIC_INSCRIPTIONS[item.inscription]?.stats : undefined;
  return {
    power: b.power * mult + (r?.power ?? 0),
    maxHp: Math.round(b.maxHp * mult) + (r?.maxHp ?? 0),
    armor: Math.round(b.armor * mult) + (r?.armor ?? 0),
    stagger: b.stagger * mult + (r?.stagger ?? 0),
    critChance: b.critChance * (1 + Math.min(10, item.upgradeLevel) * 0.04) + (r?.critChance ?? 0),
    critMult: b.critMult * mult + (r?.critMult ?? 0),
    cooldownRate: b.cooldownRate * (1 + Math.min(10, item.upgradeLevel) * 0.05) + (r?.cooldownRate ?? 0),
    moveSpeed: b.moveSpeed * (1 + Math.min(10, item.upgradeLevel) * 0.03) + (r?.moveSpeed ?? 0),
    lifesteal: b.lifesteal * (1 + Math.min(10, item.upgradeLevel) * 0.05) + (r?.lifesteal ?? 0),
    shardBonus: b.shardBonus * mult + (r?.shardBonus ?? 0),
  };
};

// ------------------------------------------------------------------ Deterministic PRNG + 2-Stage Pity Loot

export interface PityState {
  legendaryMisses: number;
  mythicMisses: number;
}

export const PITY_RULES = {
  legendarySoftStart: 6,
  legendarySoftStep: 0.18,
  legendaryHardCap: 10,
  mythicSoftStart: 14,
  mythicSoftStep: 0.12,
  mythicHardCap: 20,
} as const;

const makeLootRng = (seed: number): (() => number) => {
  let s = (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0) || 0x6d2b79f5;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
};

const CHEST_RARITY_WEIGHTS: Readonly<Record<ChestTier, ReadonlyArray<readonly [RelicRarity, number]>>> = Object.freeze({
  iron: [['common', 34], ['uncommon', 36], ['rare', 22], ['epic', 6.5], ['legendary', 1.3], ['mythic', 0.2]],
  gilded: [['uncommon', 20], ['rare', 42], ['epic', 28], ['legendary', 8.5], ['mythic', 1.5]],
  sovereign: [['rare', 22], ['epic', 46], ['legendary', 26], ['mythic', 6]],
  mythic: [['epic', 32], ['legendary', 50], ['mythic', 18]],
});

const CHEST_DROP_COUNTS: Readonly<Record<ChestTier, number>> = Object.freeze({
  iron: 2,
  gilded: 2,
  sovereign: 3,
  mythic: 3,
});

const rollRarity = (
  tier: ChestTier,
  pity: PityState,
  luckBoost: number,
  rng: () => number,
): RelicRarity => {
  pity.legendaryMisses += 1;
  pity.mythicMisses += 1;

  // Hard & Soft Pity checks for Mythic and Legendary guarantees (v01-04)
  if (pity.mythicMisses >= PITY_RULES.mythicHardCap) {
    pity.mythicMisses = 0;
    pity.legendaryMisses = 0;
    return 'mythic';
  }
  if (pity.mythicMisses >= PITY_RULES.mythicSoftStart) {
    const softP = Math.min(1, 0.04 + (pity.mythicMisses - PITY_RULES.mythicSoftStart + 1) * PITY_RULES.mythicSoftStep);
    if (rng() < softP) {
      pity.mythicMisses = 0;
      pity.legendaryMisses = 0;
      return 'mythic';
    }
  }
  if (pity.legendaryMisses >= PITY_RULES.legendaryHardCap) {
    pity.legendaryMisses = 0;
    return 'legendary';
  }
  if (pity.legendaryMisses >= PITY_RULES.legendarySoftStart) {
    const softP = Math.min(1, 0.1 + (pity.legendaryMisses - PITY_RULES.legendarySoftStart + 1) * PITY_RULES.legendarySoftStep);
    if (rng() < softP) {
      pity.legendaryMisses = 0;
      return 'legendary';
    }
  }

  // Stage 1: Weighted Rarity Category Table (luck shifts weight upward smoothly)
  const base = CHEST_RARITY_WEIGHTS[tier];
  const luck = Math.max(0, Math.min(1.5, luckBoost));
  const weights = base.map(([rarity, w]) => {
    const idx = rarityIndex(rarity);
    const boost = idx >= 3 ? 1 + luck * (idx - 2) * 0.45 : Math.max(0.35, 1 - luck * 0.25);
    return [rarity, w * boost] as const;
  });
  let total = 0;
  for (const [, w] of weights) total += w;
  let cursor = rng() * total;
  let picked: RelicRarity = weights[weights.length - 1]![0];
  for (const [rarity, w] of weights) {
    if (cursor < w) {
      picked = rarity;
      break;
    }
    cursor -= w;
  }
  if (picked === 'mythic') {
    pity.mythicMisses = 0;
    pity.legendaryMisses = 0;
  } else if (picked === 'legendary') {
    pity.legendaryMisses = 0;
  }
  return picked;
};

export const instantiateRelic = (
  template: RelicTemplate,
  rarity: RelicRarity,
  uid: string,
  variance01 = 0.5,
): RelicItem => {
  const effectiveRarity = rarityIndex(rarity) < rarityIndex(template.minRarity) ? template.minRarity : rarity;
  const spec = RARITY_SPECS[effectiveRarity];
  const rollScale = spec.statMult * (0.94 + Math.max(0, Math.min(1, variance01)) * 0.14);
  const s = template.stats;
  const roundDec = (v: number): number => Math.round(v * 1000) / 1000;
  return {
    uid,
    templateId: template.id,
    name: template.name,
    slot: template.slot,
    rarity: effectiveRarity,
    ...(template.setId ? { setId: template.setId } : {}),
    upgradeLevel: 0,
    lore: template.lore,
    ...(template.passiveName ? { passiveName: template.passiveName } : {}),
    baseStats: {
      power: roundDec((s.power ?? ZERO_STATS.power) * rollScale),
      maxHp: Math.round((s.maxHp ?? ZERO_STATS.maxHp) * rollScale),
      armor: Math.round((s.armor ?? ZERO_STATS.armor) * rollScale),
      stagger: roundDec((s.stagger ?? ZERO_STATS.stagger) * rollScale),
      critChance: roundDec((s.critChance ?? ZERO_STATS.critChance) * (0.9 + 0.1 * spec.statMult)),
      critMult: roundDec((s.critMult ?? ZERO_STATS.critMult) * rollScale),
      cooldownRate: roundDec((s.cooldownRate ?? ZERO_STATS.cooldownRate) * (0.9 + 0.12 * spec.statMult)),
      moveSpeed: roundDec((s.moveSpeed ?? ZERO_STATS.moveSpeed) * (0.92 + 0.08 * spec.statMult)),
      lifesteal: roundDec((s.lifesteal ?? ZERO_STATS.lifesteal) * (0.9 + 0.12 * spec.statMult)),
      shardBonus: roundDec((s.shardBonus ?? ZERO_STATS.shardBonus) * rollScale),
    },
  };
};

export interface ChestOpenResult {
  readonly items: RelicItem[];
  readonly bonusShards: number;
  readonly bonusOre: number;
  readonly highestRarity: RelicRarity;
  readonly nextUidCounter: number;
}

/**
 * Opens one Reliquary Chest using hierarchical 2-stage loot rolls + Soft/Hard Pity.
 * Never yields an empty chest; optionally injects a Chapter Boss's guaranteed Trophy Relic.
 */
export const openReliquaryChest = (opts: {
  tier: ChestTier;
  seed: number;
  pity: PityState;
  uidCounter: number;
  luckBoost?: number;
  guaranteedTemplateId?: string;
}): ChestOpenResult => {
  const rng = makeLootRng(opts.seed);
  const count = CHEST_DROP_COUNTS[opts.tier];
  const items: RelicItem[] = [];
  let uidCounter = opts.uidCounter;

  if (opts.guaranteedTemplateId && RELIC_TEMPLATE_BY_ID[opts.guaranteedTemplateId]) {
    const tpl = RELIC_TEMPLATE_BY_ID[opts.guaranteedTemplateId]!;
    const rolled = rollRarity(opts.tier, opts.pity, (opts.luckBoost ?? 0) + 0.25, rng);
    items.push(instantiateRelic(tpl, rolled, `rel_${++uidCounter}`, rng()));
  }

  while (items.length < count) {
    const rarity = rollRarity(opts.tier, opts.pity, opts.luckBoost ?? 0, rng);
    // Stage 2: Pick an eligible item template for this rarity tier
    const rIdx = rarityIndex(rarity);
    const eligible = RELIC_TEMPLATES.filter((t) => rarityIndex(t.minRarity) <= rIdx);
    const pool = eligible.length > 0 ? eligible : RELIC_TEMPLATES;
    const tpl = pool[Math.floor(rng() * pool.length)]!;
    items.push(instantiateRelic(tpl, rarity, `rel_${++uidCounter}`, rng()));
  }

  const tierIdx = ['iron', 'gilded', 'sovereign', 'mythic'].indexOf(opts.tier);
  const bonusShards = Math.round((60 + tierIdx * 85) * (0.85 + rng() * 0.35));
  const bonusOre = Math.round((12 + tierIdx * 22) * (0.85 + rng() * 0.35));

  let highestRarity: RelicRarity = 'common';
  for (const item of items) {
    if (rarityIndex(item.rarity) > rarityIndex(highestRarity)) highestRarity = item.rarity;
  }

  return { items, bonusShards, bonusOre, highestRarity, nextUidCounter: uidCounter };
};

// ------------------------------------------------------------------ Hearth Forge Sinks & Tempering

export interface ForgeCost {
  readonly shards: number;
  readonly ore: number;
  readonly seals: number;
}

export const forgeUpgradeCost = (item: RelicItem): ForgeCost | null => {
  const spec = RARITY_SPECS[item.rarity];
  if (item.upgradeLevel >= spec.maxUpgrade) return null;
  const next = item.upgradeLevel + 1;
  const rScale = 0.75 + rarityIndex(item.rarity) * 0.25;
  return {
    shards: Math.round((75 + 48 * Math.pow(next, 1.55)) * rScale),
    ore: Math.round((10 + 9 * Math.pow(next, 1.45)) * rScale),
    seals: next >= 8 ? Math.max(1, next - 7) : 0,
  };
};

export const salvageYield = (item: RelicItem): { shards: number; ore: number } => {
  const spec = RARITY_SPECS[item.rarity];
  const bonus = 1 + item.upgradeLevel * 0.35;
  return {
    shards: Math.round(spec.salvageShards * bonus),
    ore: Math.round(spec.salvageOre * bonus),
  };
};

export const CRAFT_CHEST_COSTS: Readonly<Record<ChestTier, ForgeCost>> = Object.freeze({
  iron: { shards: 220, ore: 0, seals: 0 },
  gilded: { shards: 480, ore: 35, seals: 0 },
  sovereign: { shards: 920, ore: 95, seals: 2 },
  mythic: { shards: 1650, ore: 180, seals: 5 },
});

const ASCEND_COSTS_BY_SOURCE: Readonly<Partial<Record<RelicRarity, ForgeCost>>> = Object.freeze({
  common: { shards: 180, ore: 25, seals: 0 },
  uncommon: { shards: 340, ore: 50, seals: 1 },
  rare: { shards: 620, ore: 95, seals: 2 },
  epic: { shards: 1150, ore: 175, seals: 4 },
  legendary: { shards: 2200, ore: 340, seals: 8 },
});

/** Returns the next Rarity tier above `rarity`, or `null` if already Mythic. */
export const nextRelicRarity = (rarity: RelicRarity): RelicRarity | null => {
  const idx = rarityIndex(rarity);
  return idx >= 0 && idx + 1 < RELIC_RARITIES.length ? RELIC_RARITIES[idx + 1]! : null;
};

/** Hearth Forge Transmutation cost to ascend a Relic's Rarity by 1 tier (up to Mythic). */
export const ascendRelicCost = (item: RelicItem): ForgeCost | null => {
  if (!nextRelicRarity(item.rarity)) return null;
  return ASCEND_COSTS_BY_SOURCE[item.rarity] ?? null;
};
