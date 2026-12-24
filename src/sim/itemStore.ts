// In-Match Credits & Spawn Item Store — Paladins-inspired tactical counter-building.
//
// Pure deterministic simulation module shared by client and server. Players earn
// Credits dynamically from objectives, eliminations, assists, healing, and shielding,
// and spend them in spawn (key I) to buy/upgrade up to 4 tactical items across
// 4 categories (Defense, Utility, Healing, Offense), each upgradable Tier I -> III.

import type { Role } from './data';

export type ItemCategory = 'defense' | 'utility' | 'healing' | 'offense';

export type ItemId =
  | 'aegisPlate'
  | 'steadfastWard'
  | 'windstrider'
  | 'hourglass'
  | 'siphon'
  | 'vanguardSurge'
  | 'siegebreaker'
  | 'oathbreaker';

export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly category: ItemCategory;
  /** Tier I, II, III purchase costs in Credits. */
  readonly costs: readonly [number, number, number];
  /** Concise 1-line effect label shown in the Item Store UI. */
  readonly summary: string;
  /** Per-tier stat values (magnitude per tier: 1, 2, 3). */
  readonly values: readonly [number, number, number];
  /** Short badge text per tier (e.g. "-6%" / "-12%" / "-18%"). */
  readonly tierLabels: readonly [string, string, string];
}

export const ITEM_STORE = {
  startingCredits: 400,
  passivePerSecond: 1,
  elimCredits: 300,
  assistCredits: 150,
  streakBonusPerStep: 40,
  objectivePulseCredits: 40,
  /** Every `roleChunk` damage/healing/shielding grants `roleBonusCredits`. */
  roleChunk: 1200,
  roleBonusCredits: 25,
  maxSlots: 4,
  maxTier: 3,
} as const;

export const ITEM_CATEGORIES: readonly ItemCategory[] = ['defense', 'utility', 'healing', 'offense'];

export const ITEM_CATEGORY_META: Readonly<Record<ItemCategory, { label: string; color: string }>> = {
  defense: { label: 'Defense', color: '#4CA6FF' },
  utility: { label: 'Utility', color: '#E8B84B' },
  healing: { label: 'Healing', color: '#3ED69A' },
  offense: { label: 'Offense', color: '#F06449' },
};

export const ITEMS: Readonly<Record<ItemId, ItemDef>> = {
  aegisPlate: {
    id: 'aegisPlate',
    name: 'Aegis Plate',
    category: 'defense',
    costs: [300, 600, 900],
    summary: 'Reduce all incoming damage',
    values: [0.06, 0.12, 0.18],
    tierLabels: ['-6%', '-12%', '-18%'],
  },
  steadfastWard: {
    id: 'steadfastWard',
    name: 'Steadfast Ward',
    category: 'defense',
    costs: [250, 500, 750],
    summary: 'Reduce stun, root & slow duration',
    values: [0.25, 0.5, 0.75],
    tierLabels: ['-25%', '-50%', '-75%'],
  },
  windstrider: {
    id: 'windstrider',
    name: 'Windstrider',
    category: 'utility',
    costs: [200, 400, 600],
    summary: 'Increase movement speed',
    values: [0.07, 0.14, 0.21],
    tierLabels: ['+7%', '+14%', '+21%'],
  },
  hourglass: {
    id: 'hourglass',
    name: 'Hourglass',
    category: 'utility',
    costs: [300, 600, 900],
    summary: 'Faster ability cooldown recovery',
    values: [0.1, 0.2, 0.3],
    tierLabels: ['+10%', '+20%', '+30%'],
  },
  siphon: {
    id: 'siphon',
    name: 'Siphon',
    category: 'healing',
    costs: [250, 500, 750],
    summary: 'Restore health from damage dealt',
    values: [0.1, 0.2, 0.3],
    tierLabels: ['+10%', '+20%', '+30%'],
  },
  vanguardSurge: {
    id: 'vanguardSurge',
    name: 'Vanguard Surge',
    category: 'healing',
    costs: [250, 500, 750],
    summary: 'Heal on elimination or assist',
    values: [350, 700, 1050],
    tierLabels: ['+350', '+700', '+1050'],
  },
  siegebreaker: {
    id: 'siegebreaker',
    name: 'Siegebreaker',
    category: 'offense',
    costs: [250, 500, 750],
    summary: 'Bonus damage to shields & barriers',
    values: [0.3, 0.6, 0.9],
    tierLabels: ['+30%', '+60%', '+90%'],
  },
  oathbreaker: {
    id: 'oathbreaker',
    name: 'Oathbreaker',
    category: 'offense',
    costs: [250, 500, 750],
    summary: 'Charge Ultimate faster',
    values: [0.12, 0.24, 0.36],
    tierLabels: ['+12%', '+24%', '+36%'],
  },
};

export const ITEM_IDS: readonly ItemId[] = [
  'aegisPlate',
  'steadfastWard',
  'windstrider',
  'hourglass',
  'siphon',
  'vanguardSurge',
  'siegebreaker',
  'oathbreaker',
];

export const isItemId = (value: unknown): value is ItemId =>
  typeof value === 'string' && Object.hasOwn(ITEMS, value);

export type ItemLevels = Partial<Record<ItemId, number>>;

/** Aggregated combat multipliers produced by a hero's purchased items. */
export interface ItemMods {
  readonly damageTakenMult: number;
  readonly ccDurationMult: number;
  readonly moveSpeedMult: number;
  readonly cooldownRate: number;
  readonly lifesteal: number;
  readonly killHeal: number;
  readonly shieldDamageMult: number;
  readonly ultChargeMult: number;
}

export const DEFAULT_ITEM_MODS: Readonly<ItemMods> = Object.freeze({
  damageTakenMult: 1,
  ccDurationMult: 1,
  moveSpeedMult: 1,
  cooldownRate: 1,
  lifesteal: 0,
  killHeal: 0,
  shieldDamageMult: 1,
  ultChargeMult: 1,
});

const tierVal = (id: ItemId, levels: ItemLevels | undefined): number => {
  const tier = levels?.[id] ?? 0;
  if (tier <= 0) return 0;
  return ITEMS[id].values[Math.min(ITEM_STORE.maxTier, tier) - 1] ?? 0;
};

/** Computes deterministic combat multipliers from purchased item tiers. */
export const computeItemMods = (levels: ItemLevels | undefined): ItemMods => {
  if (!levels) return DEFAULT_ITEM_MODS;
  let any = false;
  for (const id of ITEM_IDS) {
    if ((levels[id] ?? 0) > 0) {
      any = true;
      break;
    }
  }
  if (!any) return DEFAULT_ITEM_MODS;
  return {
    damageTakenMult: Math.max(0.5, 1 - tierVal('aegisPlate', levels)),
    ccDurationMult: Math.max(0.25, 1 - tierVal('steadfastWard', levels)),
    moveSpeedMult: 1 + tierVal('windstrider', levels),
    cooldownRate: 1 + tierVal('hourglass', levels),
    lifesteal: tierVal('siphon', levels),
    killHeal: tierVal('vanguardSurge', levels),
    shieldDamageMult: 1 + tierVal('siegebreaker', levels),
    ultChargeMult: 1 + tierVal('oathbreaker', levels),
  };
};

/** Number of distinct items currently owned in `levels`. */
export const ownedItemCount = (levels: ItemLevels | undefined): number => {
  if (!levels) return 0;
  let n = 0;
  for (const id of ITEM_IDS) if ((levels[id] ?? 0) > 0) n++;
  return n;
};

/** Cost in Credits to buy the next tier of `id`, or `null` if maxed or slot limit reached. */
export const nextItemCost = (id: ItemId, levels: ItemLevels | undefined): number | null => {
  const cur = levels?.[id] ?? 0;
  if (cur >= ITEM_STORE.maxTier) return null;
  if (cur === 0 && ownedItemCount(levels) >= ITEM_STORE.maxSlots) return null;
  return ITEMS[id].costs[cur] ?? null;
};

/** True if a hero with `credits` and `levels` can buy any item or upgrade right now. */
export const canAffordAnyItem = (credits: number, levels: ItemLevels | undefined): boolean => {
  for (const id of ITEM_IDS) {
    const cost = nextItemCost(id, levels);
    if (cost !== null && credits >= cost) return true;
  }
  return false;
};

export interface PurchaseResult {
  ok: boolean;
  reason?: 'maxed' | 'slots_full' | 'insufficient_credits';
  cost: number;
  newTier: number;
}

/** Validates and applies a single item purchase onto `levels` (pure helper; mutates `levels` on success). */
export const applyItemPurchase = (
  id: ItemId,
  credits: number,
  levels: ItemLevels,
): { result: PurchaseResult; remainingCredits: number } => {
  const cur = levels[id] ?? 0;
  if (cur >= ITEM_STORE.maxTier) {
    return { result: { ok: false, reason: 'maxed', cost: 0, newTier: cur }, remainingCredits: credits };
  }
  if (cur === 0 && ownedItemCount(levels) >= ITEM_STORE.maxSlots) {
    return { result: { ok: false, reason: 'slots_full', cost: 0, newTier: cur }, remainingCredits: credits };
  }
  const cost = ITEMS[id].costs[cur]!;
  if (credits < cost) {
    return { result: { ok: false, reason: 'insufficient_credits', cost, newTier: cur }, remainingCredits: credits };
  }
  const nextTier = cur + 1;
  levels[id] = nextTier;
  return { result: { ok: true, cost, newTier: nextTier }, remainingCredits: credits - cost };
};

/** Role-weighted priority list so AI bots build sensible counter-items in spawn. */
const BOT_ITEM_PRIORITY: Readonly<Record<Role, readonly ItemId[]>> = {
  bulwark: ['aegisPlate', 'steadfastWard', 'windstrider', 'vanguardSurge'],
  striker: ['siegebreaker', 'siphon', 'aegisPlate', 'oathbreaker'],
  prowler: ['windstrider', 'vanguardSurge', 'siphon', 'aegisPlate'],
  mender: ['hourglass', 'oathbreaker', 'aegisPlate', 'windstrider'],
};

/** Picks the next affordable item for an AI bot based on its hero role, or `null` if none affordable. */
export const pickBotItemPurchase = (role: Role, credits: number, levels: ItemLevels | undefined): ItemId | null => {
  const order = BOT_ITEM_PRIORITY[role];
  // Fill preferred 4 slots to Tier 1 first, then upgrade along priority order.
  for (const targetTier of [1, 2, 3]) {
    for (const id of order) {
      const cur = levels?.[id] ?? 0;
      if (cur >= targetTier) continue;
      const cost = nextItemCost(id, levels);
      if (cost !== null && credits >= cost) return id;
    }
  }
  return null;
};
