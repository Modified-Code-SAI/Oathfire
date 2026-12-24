import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ITEM_MODS,
  ITEM_STORE,
  applyItemPurchase,
  canAffordAnyItem,
  computeItemMods,
  nextItemCost,
  pickBotItemPurchase,
} from './itemStore';
import { OOC_DELAY_TICKS, OOC_REGEN, isOutOfCombat, oocPulseHeal } from './oocRegen';

describe('Paladins Spawn Item Store', () => {
  it('computes default modifiers when no items are owned', () => {
    expect(computeItemMods(undefined)).toBe(DEFAULT_ITEM_MODS);
    expect(computeItemMods({})).toBe(DEFAULT_ITEM_MODS);
  });

  it('buys and upgrades items up to Tier III and enforces 4-slot cap', () => {
    const levels: Record<string, number> = {};
    let credits = 4000;

    // Tier 1 -> 2 -> 3 of Aegis Plate
    for (const expectedTier of [1, 2, 3]) {
      const { result, remainingCredits } = applyItemPurchase('aegisPlate', credits, levels);
      expect(result.ok).toBe(true);
      expect(result.newTier).toBe(expectedTier);
      credits = remainingCredits;
    }
    expect(credits).toBe(4000 - (300 + 600 + 900));
    expect(applyItemPurchase('aegisPlate', credits, levels).result.reason).toBe('maxed');

    // Fill remaining 3 slots
    expect(applyItemPurchase('windstrider', credits, levels).result.ok).toBe(true);
    expect(applyItemPurchase('hourglass', credits, levels).result.ok).toBe(true);
    expect(applyItemPurchase('siphon', credits, levels).result.ok).toBe(true);

    // 5th distinct item is rejected
    const fifth = applyItemPurchase('siegebreaker', credits, levels);
    expect(fifth.result.ok).toBe(false);
    expect(fifth.result.reason).toBe('slots_full');
    expect(nextItemCost('siegebreaker', levels)).toBeNull();

    // Aggregated modifiers match tier values
    const mods = computeItemMods(levels);
    expect(mods.damageTakenMult).toBeCloseTo(0.82, 5);
    expect(mods.moveSpeedMult).toBeCloseTo(1.07, 5);
    expect(mods.cooldownRate).toBeCloseTo(1.1, 5);
    expect(mods.lifesteal).toBeCloseTo(0.1, 5);
  });

  it('guides AI bots to buy role-appropriate items with starting credits', () => {
    expect(pickBotItemPurchase('bulwark', ITEM_STORE.startingCredits, {})).toBe('aegisPlate');
    expect(pickBotItemPurchase('mender', ITEM_STORE.startingCredits, {})).toBe('hourglass');
    expect(pickBotItemPurchase('prowler', ITEM_STORE.startingCredits, {})).toBe('windstrider');
    expect(canAffordAnyItem(150, {})).toBe(false);
    expect(canAffordAnyItem(200, {})).toBe(true);
  });
});

describe('Out-of-Combat Health Regeneration', () => {
  it('activates only after full OOC delay from both combat and damage ticks', () => {
    expect(isOutOfCombat(OOC_DELAY_TICKS - 1, 0, 0)).toBe(false);
    expect(isOutOfCombat(OOC_DELAY_TICKS, 0, 0)).toBe(true);
    expect(isOutOfCombat(OOC_DELAY_TICKS + 100, OOC_DELAY_TICKS + 50, 0)).toBe(false);
    expect(isOutOfCombat(OOC_DELAY_TICKS + 100, 0, OOC_DELAY_TICKS + 50)).toBe(false);
  });

  it('computes positive proportional pulse heals', () => {
    const pulse = oocPulseHeal(2000);
    expect(pulse).toBe(Math.round((2000 * OOC_REGEN.ratePerSecond) / OOC_REGEN.pulsesPerSecond));
    expect(pulse).toBeGreaterThan(0);
  });
});
