// Deterministic Oath Boons for Ember Surge Shrines, the Siege of the Ashen
// Crown mid-raid Boon Dais, and Roguelite Gauntlet runs.
//
// Pure data + seeded drafting + modifier aggregation with zero external
// dependencies so browser, tests, and match server compute identical drafts.

export const BOON_IDS = [
  'pyreHaste',
  'aegisWard',
  'sunderStrike',
  'cinderEcho',
  'ironStep',
  'executionersVow',
  'stormConduit',
  'vowLeech',
  'galeStride',
  'radiantAegis',
  'ashbreaker',
  'oathsurge',
] as const;

export type BoonId = (typeof BOON_IDS)[number];

export type BoonCategory = 'offense' | 'defense' | 'tempo' | 'synergy' | 'sustain';

/** Additive deltas contributed by a single Oath Boon. */
export interface BoonModDeltas {
  /** Bonus damage share (e.g. `0.12` adds `+12%` to `damageMult`). */
  damageMult?: number;
  /** Bonus stagger share (e.g. `0.25` adds `+25%` to `staggerMult`). */
  staggerMult?: number;
  /** Bonus cooldown recovery speed share (e.g. `0.18` adds `+18%` to `cooldownRate`). */
  cooldownRate?: number;
  /** Bonus movement speed share (e.g. `0.10` adds `+10%` to `moveSpeedMult`). */
  moveSpeedMult?: number;
  /** Flat barrier granted when triggering a Perfect Oathstep. */
  shieldOnOathstep?: number;
  /** Extra cooldown refund share triggered by Oath Detonations. */
  detonationRefund?: number;
  /** Share of damage dealt returned as health. */
  lifesteal?: number;
  /** Flat bonus maximum health. */
  maxHpBonus?: number;
}

/** Definition of one Oath Boon. */
export interface BoonDef {
  readonly id: BoonId;
  readonly name: string;
  readonly category: BoonCategory;
  readonly blurb: string;
  readonly mods: Readonly<BoonModDeltas>;
}

/** Aggregated modifiers returned by `aggregateBoonMods`. */
export interface BoonMods {
  damageMult: number;
  staggerMult: number;
  cooldownRate: number;
  moveSpeedMult: number;
  shieldOnOathstep: number;
  detonationRefund: number;
  lifesteal: number;
  maxHpBonus: number;
}

/** Safety ceilings so heavily stacked runs remain physically well-behaved. */
export const BOON_CAPS = {
  damageMultMax: 2.5,
  staggerMultMax: 3.0,
  cooldownRateMax: 2.25,
  moveSpeedMultMax: 1.65,
  detonationRefundMax: 0.75,
  lifestealMax: 0.5,
} as const;

export const DEFAULT_BOON_MODS: Readonly<BoonMods> = Object.freeze({
  damageMult: 1,
  staggerMult: 1,
  cooldownRate: 1,
  moveSpeedMult: 1,
  shieldOnOathstep: 0,
  detonationRefund: 0,
  lifesteal: 0,
  maxHpBonus: 0,
});

export const BOONS: Readonly<Record<BoonId, BoonDef>> = Object.freeze({
  pyreHaste: {
    id: 'pyreHaste',
    name: 'Pyre Haste',
    category: 'tempo',
    blurb: 'Abilities recharge 18% faster and attacks deal 6% more damage.',
    mods: { cooldownRate: 0.18, damageMult: 0.06 },
  },
  aegisWard: {
    id: 'aegisWard',
    name: 'Aegis Ward',
    category: 'defense',
    blurb: 'Gain +450 maximum health and a 220 shield whenever you land an Oathstep.',
    mods: { maxHpBonus: 450, shieldOnOathstep: 220 },
  },
  sunderStrike: {
    id: 'sunderStrike',
    name: 'Sunder Strike',
    category: 'offense',
    blurb: 'Deal 12% more damage and inflict 25% heavier stagger against bosses and wards.',
    mods: { damageMult: 0.12, staggerMult: 0.25 },
  },
  cinderEcho: {
    id: 'cinderEcho',
    name: 'Cinder Echo',
    category: 'synergy',
    blurb: 'Oath Detonations refund an extra 20% cooldown and all strikes deal 8% more damage.',
    mods: { detonationRefund: 0.2, damageMult: 0.08 },
  },
  ironStep: {
    id: 'ironStep',
    name: 'Iron Step',
    category: 'defense',
    blurb: 'Perfect Oathsteps grant a 350 iron barrier and you move 8% faster.',
    mods: { shieldOnOathstep: 350, moveSpeedMult: 0.08 },
  },
  executionersVow: {
    id: 'executionersVow',
    name: "Executioner's Vow",
    category: 'offense',
    blurb: 'Deal 20% increased damage and 10% bonus stagger on every strike.',
    mods: { damageMult: 0.2, staggerMult: 0.1 },
  },
  stormConduit: {
    id: 'stormConduit',
    name: 'Storm Conduit',
    category: 'synergy',
    blurb: 'Gain 14% cooldown haste, +15% cooldown refund on Detonations, and 5% movement speed.',
    mods: { cooldownRate: 0.14, detonationRefund: 0.15, moveSpeedMult: 0.05 },
  },
  vowLeech: {
    id: 'vowLeech',
    name: 'Vow Leech',
    category: 'sustain',
    blurb: 'Recover 12% of damage dealt as health and gain +250 maximum health.',
    mods: { lifesteal: 0.12, maxHpBonus: 250 },
  },
  galeStride: {
    id: 'galeStride',
    name: 'Gale Stride',
    category: 'tempo',
    blurb: 'Move 16% faster across the arena and recover abilities 10% quicker.',
    mods: { moveSpeedMult: 0.16, cooldownRate: 0.1 },
  },
  radiantAegis: {
    id: 'radiantAegis',
    name: 'Radiant Aegis',
    category: 'sustain',
    blurb: 'Gain +350 maximum health, a 260 Oathstep shield, and 5% lifesteal.',
    mods: { maxHpBonus: 350, shieldOnOathstep: 260, lifesteal: 0.05 },
  },
  ashbreaker: {
    id: 'ashbreaker',
    name: 'Ashbreaker',
    category: 'offense',
    blurb: 'Deal 35% bonus stagger to interrupt raid casts, +12% Detonation refund, and +5% damage.',
    mods: { staggerMult: 0.35, detonationRefund: 0.12, damageMult: 0.05 },
  },
  oathsurge: {
    id: 'oathsurge',
    name: 'Oathsurge',
    category: 'synergy',
    blurb: 'All-around surge: +10% damage, +12% stagger, +12% cooldown haste, +6% speed, and 6% lifesteal.',
    mods: { damageMult: 0.1, staggerMult: 0.12, cooldownRate: 0.12, moveSpeedMult: 0.06, lifesteal: 0.06 },
  },
});

export type BoonPool = readonly BoonDef[];

/** Canonical ordered pool of all 12 Oath Boons. */
export const BoonPool: BoonPool = Object.freeze(BOON_IDS.map((id) => BOONS[id]));

/** Alias matching constant casing conventions across `src/sim/`. */
export const BOON_POOL: BoonPool = BoonPool;

/** Type guard checking whether an unknown value is a valid `BoonId`. */
export const isBoonId = (value: unknown): value is BoonId =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(BOONS, value);

/** Looks up a boon definition by id. */
export const boonById = (id: BoonId): BoonDef => BOONS[id];

/**
 * Deterministic xorshift32 PRNG step matching `src/sim/gauntlet.ts` conventions.
 * Mixed once with SplitMix-style avalanche so adjacent integer seeds (1, 2, 3)
 * yield completely decorrelated drafts.
 */
const makePrng = (seed: number): (() => number) => {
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

/**
 * Deterministically drafts up to `count` (default 3) distinct Oath Boons from
 * `BoonPool`, omitting any IDs present in `excludeIds`.
 */
export const draftBoons = (
  seed: number,
  count = 3,
  excludeIds: Iterable<BoonId> = [],
): BoonDef[] => {
  if (count <= 0) return [];
  const excluded = new Set<BoonId>(excludeIds);
  const eligible = BoonPool.filter((boon) => !excluded.has(boon.id));
  if (eligible.length === 0) return [];

  const next = makePrng(seed);
  const deck = [...eligible];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const tmp = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = tmp;
  }

  return deck.slice(0, Math.min(count, deck.length));
};

const clampMax = (value: number, max: number): number => (value > max ? max : value);

/**
 * Aggregates any collection of active `BoonId`s into clean, capped simulation
 * multipliers. Invalid IDs are safely ignored.
 */
export const aggregateBoonMods = (boonIds: Iterable<BoonId>): BoonMods => {
  let damageBonus = 0;
  let staggerBonus = 0;
  let cooldownBonus = 0;
  let moveSpeedBonus = 0;
  let shieldOnOathstep = 0;
  let detonationRefund = 0;
  let lifesteal = 0;
  let maxHpBonus = 0;

  for (const id of boonIds) {
    if (!isBoonId(id)) continue;
    const m = BOONS[id].mods;
    if (m.damageMult) damageBonus += m.damageMult;
    if (m.staggerMult) staggerBonus += m.staggerMult;
    if (m.cooldownRate) cooldownBonus += m.cooldownRate;
    if (m.moveSpeedMult) moveSpeedBonus += m.moveSpeedMult;
    if (m.shieldOnOathstep) shieldOnOathstep += m.shieldOnOathstep;
    if (m.detonationRefund) detonationRefund += m.detonationRefund;
    if (m.lifesteal) lifesteal += m.lifesteal;
    if (m.maxHpBonus) maxHpBonus += m.maxHpBonus;
  }

  return {
    damageMult: clampMax(1 + damageBonus, BOON_CAPS.damageMultMax),
    staggerMult: clampMax(1 + staggerBonus, BOON_CAPS.staggerMultMax),
    cooldownRate: clampMax(1 + cooldownBonus, BOON_CAPS.cooldownRateMax),
    moveSpeedMult: clampMax(1 + moveSpeedBonus, BOON_CAPS.moveSpeedMultMax),
    shieldOnOathstep,
    detonationRefund: clampMax(detonationRefund, BOON_CAPS.detonationRefundMax),
    lifesteal: clampMax(lifesteal, BOON_CAPS.lifestealMax),
    maxHpBonus,
  };
};
