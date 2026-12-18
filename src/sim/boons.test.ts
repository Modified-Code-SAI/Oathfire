import { describe, expect, it } from 'vitest';
import {
  BOONS,
  BOON_CAPS,
  BOON_IDS,
  BOON_POOL,
  BoonPool,
  DEFAULT_BOON_MODS,
  type BoonId,
  aggregateBoonMods,
  boonById,
  draftBoons,
  isBoonId,
} from './boons';

describe('Oath Boons catalog and deterministic drafting', () => {
  it('defines 12 distinct Oath Boons with complete metadata and non-empty effects', () => {
    expect(BOON_IDS).toHaveLength(12);
    expect(BoonPool).toHaveLength(12);
    expect(BOON_POOL).toBe(BoonPool);

    const uniqueIds = new Set(BoonPool.map((b) => b.id));
    expect(uniqueIds.size).toBe(12);

    for (const id of BOON_IDS) {
      expect(isBoonId(id)).toBe(true);
      const boon = boonById(id);
      expect(boon).toBe(BOONS[id]);
      expect(boon.name.length).toBeGreaterThan(0);
      expect(boon.blurb.length).toBeGreaterThan(10);
      expect(Object.keys(boon.mods).length).toBeGreaterThan(0);
    }

    expect(isBoonId('notABoon')).toBe(false);
    expect(isBoonId(null)).toBe(false);
  });

  it('drafts 3 distinct boons deterministically for a given seed and respects exclusions', () => {
    const a = draftBoons(42, 3);
    const b = draftBoons(42, 3);
    expect(a).toHaveLength(3);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    expect(new Set(a.map((x) => x.id)).size).toBe(3);

    // Excludes previously picked IDs
    const excluded: BoonId[] = a.map((x) => x.id);
    const next = draftBoons(42, 3, excluded);
    expect(next).toHaveLength(3);
    for (const boon of next) {
      expect(excluded).not.toContain(boon.id);
    }

    // Different seeds spread across the pool
    const seen = new Set<BoonId>();
    for (let seed = 1; seed <= 40; seed++) {
      for (const boon of draftBoons(seed, 3)) seen.add(boon.id);
    }
    expect(seen.size).toBe(12);
  });

  it('handles edge draft counts and depleted pools cleanly', () => {
    expect(draftBoons(7, 0)).toEqual([]);
    expect(draftBoons(7, -2)).toEqual([]);
    expect(draftBoons(7, 3, BOON_IDS)).toEqual([]);

    const tenExcluded = BOON_IDS.slice(0, 10);
    const remaining = draftBoons(99, 5, tenExcluded);
    expect(remaining).toHaveLength(2);
    expect(new Set(remaining.map((b) => b.id))).toEqual(new Set(BOON_IDS.slice(10)));
  });
});

describe('aggregateBoonMods', () => {
  it('returns identity multipliers when no boons are active', () => {
    expect(aggregateBoonMods([])).toEqual(DEFAULT_BOON_MODS);
  });

  it('aggregates multiple boons cleanly and independently of order', () => {
    const picks: BoonId[] = ['pyreHaste', 'sunderStrike', 'aegisWard', 'cinderEcho', 'vowLeech'];
    const forward = aggregateBoonMods(picks);
    const reversed = aggregateBoonMods([...picks].reverse());

    expect(forward.damageMult).toBeCloseTo(1 + 0.06 + 0.12 + 0.08, 6);
    expect(forward.staggerMult).toBeCloseTo(1 + 0.25, 6);
    expect(forward.cooldownRate).toBeCloseTo(1 + 0.18, 6);
    expect(forward.moveSpeedMult).toBeCloseTo(1, 6);
    expect(forward.shieldOnOathstep).toBe(220);
    expect(forward.detonationRefund).toBeCloseTo(0.2, 6);
    expect(forward.lifesteal).toBeCloseTo(0.12, 6);
    expect(forward.maxHpBonus).toBe(700);

    expect(reversed.damageMult).toBeCloseTo(forward.damageMult, 10);
    expect(reversed.staggerMult).toBeCloseTo(forward.staggerMult, 10);
    expect(reversed.cooldownRate).toBeCloseTo(forward.cooldownRate, 10);
    expect(reversed.shieldOnOathstep).toBe(forward.shieldOnOathstep);
    expect(reversed.maxHpBonus).toBe(forward.maxHpBonus);
  });

  it('clamps extreme boon stacks safely at BOON_CAPS and ignores unknown IDs', () => {
    const hugeStack: BoonId[] = Array.from({ length: 20 }, () => 'oathsurge');
    const mods = aggregateBoonMods(hugeStack);
    expect(mods.damageMult).toBe(BOON_CAPS.damageMultMax);
    expect(mods.staggerMult).toBe(BOON_CAPS.staggerMultMax);
    expect(mods.cooldownRate).toBe(BOON_CAPS.cooldownRateMax);
    expect(mods.moveSpeedMult).toBe(BOON_CAPS.moveSpeedMultMax);
    expect(mods.lifesteal).toBe(BOON_CAPS.lifestealMax);

    const refundStack: BoonId[] = Array.from({ length: 10 }, () => 'cinderEcho');
    expect(aggregateBoonMods(refundStack).detonationRefund).toBe(BOON_CAPS.detonationRefundMax);

    // Invalid ID cast at runtime is ignored
    const mixed: BoonId[] = ['pyreHaste', 'bogusBoon' as BoonId];
    expect(aggregateBoonMods(mixed)).toEqual(aggregateBoonMods(['pyreHaste']));
  });
});

describe('Wave 2 Gauntlet roguelite boons, Sim.applyBoon, and synced accessibility settings', () => {
  it('supports Gauntlet boon drafting, boss milestones, and backward-compatible serialization', async () => {
    const {
      gauntletBossKind,
      gauntletBoutChoices,
      gauntletFrom,
      gauntletText,
      giveUpRun,
      newGauntlet,
      pickGauntletBoon,
      recordBout,
    } = await import('./gauntlet');

    expect(gauntletBossKind(1)).toBeNull();
    expect(gauntletBossKind(4)).toBe('warden');
    expect(gauntletBossKind(8)).toBe('sovereign');
    expect(gauntletBossKind(9)).toBeNull();

    let save = newGauntlet(42);
    const choices = gauntletBoutChoices(save.run);
    expect(choices).toHaveLength(3);
    expect(new Set(choices).size).toBe(3);

    save = pickGauntletBoon(save, choices[0]!);
    expect(save.run.boons).toEqual([choices[0]]);
    // Serializes and restores cleanly
    expect(gauntletFrom(gauntletText(save))).toEqual(save);

    // Winning keeps boons; next choices exclude owned boons
    save = recordBout(save, 'won', 'warrior').after;
    expect(save.run.boons).toEqual([choices[0]]);
    expect(gauntletBoutChoices(save.run)).not.toContain(choices[0]);

    // Losing or giving up clears run boons
    const gaveUp = giveUpRun(save);
    expect(gaveUp.run.boons).toBeUndefined();
    const lost = recordBout(save, 'lost', 'warrior').after;
    expect(lost.run.boons).toBeUndefined();
  });

  it('applies Oath Boons onto Sim units and syncs accessibility settings in progress.ts', async () => {
    const [{ initPhysics, MapCollision }, { SKIRMISH_YARD }, { Sim }, { v3 }, { SYNCED_SETTINGS, cleanProgress }] = await Promise.all([
      import('./physics'),
      import('./net/arena'),
      import('./sim'),
      import('./vec'),
      import('./progress'),
    ]);
    await initPhysics();

    expect(SYNCED_SETTINGS).toContain('fogRelief');
    expect(SYNCED_SETTINGS).toContain('reducedMotion');
    expect(SYNCED_SETTINGS).toContain('shapeMarkers');
    const cleaned = cleanProgress({
      heroes: {},
      settings: { fogRelief: true, reducedMotion: true, shapeMarkers: false },
    });
    expect(cleaned.settings).toEqual({ fogRelief: true, reducedMotion: true, shapeMarkers: false });

    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    const hero = sim.addHero('warrior', 0, 0);
    const foe = sim.addHero('warrior', 1, 0);
    const baseHp = hero.maxHp;

    expect(sim.applyBoon(hero.id, 'aegisWard')).toBe(true);
    expect(sim.applyBoon(hero.id, 'executionersVow')).toBe(true);
    expect(sim.applyBoon(hero.id, 'vowLeech')).toBe(true);
    expect(sim.getBoons(hero.id)).toEqual(['aegisWard', 'executionersVow', 'vowLeech']);
    expect(hero.maxHp).toBe(baseHp + 450 + 250);

    hero.hp = hero.maxHp - 500;
    const dealt = sim.damage(foe, 1000, hero, 'testStrike', v3());
    expect(dealt).toBe(1200); // +20% executionersVow
    expect(hero.hp).toBe(hero.maxHp - 500 + Math.round(1200 * 0.12)); // 12% vowLeech lifesteal
  });
});
