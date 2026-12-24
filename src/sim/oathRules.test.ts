import { describe, expect, it } from 'vitest';
import { DT, TICK_RATE } from './data';
import {
  OATH_BOUNTY_SCORE,
  OATH_BOUNTY_ULT,
  OATH_LIT_COOLDOWN_HASTE,
  OATH_RULES,
  OathTracker,
  packOathSnapshot,
  unpackOathSnapshot,
} from './oathRules';

describe('OathTracker authoritative rules', () => {
  it('matches Oathfire heat thresholds and Lit Oath reward constants', () => {
    expect(OATH_RULES.full).toBe(100);
    expect(OATH_RULES.outBelow).toBe(45);
    expect(OATH_RULES.keptOnFall).toBe(0.25);
    expect(OATH_RULES.quiet).toBe(2);
    expect(OATH_RULES.cool).toBeCloseTo(1 / 30, 10);
    expect(OATH_LIT_COOLDOWN_HASTE).toBe(1.05);
    expect(OATH_BOUNTY_ULT).toBe(25);
    expect(OATH_BOUNTY_SCORE).toBe(1);
  });

  it('accumulates heat across damage, heal, shield, defeat, assist, and objective play', () => {
    const tracker = new OathTracker();

    tracker.recordDamage(1, 2500); // +10
    tracker.recordHeal(1, 3000); // +10
    tracker.recordShield(1, 1500); // +10
    tracker.recordDefeat(1); // +15
    tracker.recordAssist(1); // +6
    tracker.recordObjective(1, 3, false); // +3
    tracker.recordObjective(1, 3, true); // +6
    expect(tracker.stateOf(1).meter).toBeCloseTo(60, 6);
    expect(tracker.isLit(1)).toBe(false);
    expect(tracker.cooldownScale(1)).toBe(1);

    // Invalid / non-positive inputs are ignored
    tracker.recordDamage(1, -500);
    tracker.recordHeal(1, 0);
    tracker.recordShield(1, Number.NaN);
    expect(tracker.stateOf(1).meter).toBeCloseTo(60, 6);
  });

  it('ignites at 100 heat, grants +12% cooldown haste and active bounty, and emits lit event', () => {
    const tracker = new OathTracker();
    tracker.recordDefeat(1, 6); // 90
    expect(tracker.isLit(1)).toBe(false);
    expect(tracker.hasBounty(1)).toBe(false);

    tracker.recordDefeat(1); // 105 -> clamped to 100 -> ignites
    expect(tracker.stateOf(1).meter).toBe(100);
    expect(tracker.isLit(1)).toBe(true);
    expect(tracker.hasBounty(1)).toBe(true);
    expect(tracker.cooldownScale(1)).toBe(1.05);
    expect(tracker.litUnitIds()).toEqual([1]);

    const events = tracker.stepTick(DT);
    expect(events).toEqual([{ type: 'lit', unitId: 1, again: false }]);
    expect(tracker.stateOf(1).times).toBe(1);
  });

  it('respects the 2s quiet grace window and cools exponentially until extinguishing below 45', () => {
    const tracker = new OathTracker();
    tracker.recordDefeat(1, 7); // 100, lit
    tracker.stepTick(DT); // consumes gainedThisTick

    // 2.0s idle -> still inside quiet window, no cooling yet
    for (let i = 0; i < 2 * TICK_RATE; i++) {
      tracker.stepTick(DT);
    }
    expect(tracker.stateOf(1).meter).toBe(100);
    expect(tracker.isLit(1)).toBe(true);

    // After 10 more seconds idle: 100 * exp(-10 / 30) ~= 71.653, still lit
    for (let i = 0; i < 10 * TICK_RATE; i++) {
      tracker.stepTick(DT);
    }
    expect(tracker.stateOf(1).meter).toBeCloseTo(100 * Math.exp(-10 / 30), 1);
    expect(tracker.isLit(1)).toBe(true);

    // Step until extinguished (around 24s of cooling total)
    let outEventSeen = false;
    for (let i = 0; i < 20 * TICK_RATE; i++) {
      const evts = tracker.stepTick(DT);
      if (evts.some((e) => e.type === 'out' && e.unitId === 1 && !e.fell)) {
        outEventSeen = true;
        break;
      }
    }
    expect(outEventSeen).toBe(true);
    expect(tracker.isLit(1)).toBe(false);
    expect(tracker.cooldownScale(1)).toBe(1);
    expect(tracker.stateOf(1).meter).toBeLessThan(OATH_RULES.outBelow);
    expect(tracker.stateOf(1).burned).toBeGreaterThan(25);
    expect(tracker.stateOf(1).longest).toBeCloseTo(tracker.stateOf(1).burned, 4);
  });

  it('douses to 25% embers on fall and pays a Bounty when an opponent fells a Lit hero', () => {
    const tracker = new OathTracker();
    tracker.recordDefeat(1, 7); // Lit at 100
    tracker.stepTick(DT);

    const claim = tracker.recordFall(1, 2);
    expect(claim).toEqual({
      victimId: 1,
      killerId: 2,
      ultCharge: 25,
      bonusScore: 1,
    });
    expect(tracker.isLit(1)).toBe(false);
    expect(tracker.hasBounty(1)).toBe(false);
    expect(tracker.cooldownScale(1)).toBe(1);
    expect(tracker.stateOf(1).meter).toBeCloseTo(25, 6);

    const evts = tracker.stepTick(DT);
    expect(evts).toEqual([
      { type: 'out', unitId: 1, fell: true },
      { type: 'bounty', claim: { victimId: 1, killerId: 2, ultCharge: 25, bonusScore: 1 } },
    ]);

    // Falling while unlit leaves 25% of current embers and grants no bounty
    const noClaim = tracker.recordFall(1, 2);
    expect(noClaim).toBeNull();
    expect(tracker.stateOf(1).meter).toBeCloseTo(6.25, 4);

    // Re-igniting marks `again: true`
    tracker.recordDefeat(1, 7);
    const reIgnite = tracker.stepTick(DT);
    expect(reIgnite).toContainEqual({ type: 'lit', unitId: 1, again: true });
    expect(tracker.stateOf(1).times).toBe(2);

    // Environmental or self-fall extinguishes Lit Oath without awarding a bounty
    expect(tracker.recordFall(1, null)).toBeNull();
    expect(tracker.isLit(1)).toBe(false);
  });

  it('packs and unpacks compact snapshots accurately and deterministically', () => {
    const tracker = new OathTracker();
    tracker.recordDefeat(5, 7); // Lit 100
    tracker.recordDamage(2, 12500); // 50 unlit
    tracker.recordAssist(9, 4); // 24 unlit
    tracker.stepTick(DT);

    const packed = tracker.packSnapshot();
    expect(packed.v).toBe(1);
    expect(packed.entries).toEqual([
      [2, 500, 0, 0],
      [5, 1000, 1, 1],
      [9, 240, 0, 0],
    ]);

    const unpacked = unpackOathSnapshot(packed);
    expect(unpacked).toEqual([
      { unitId: 2, meter: 50, lit: false, bountyActive: false, times: 0 },
      { unitId: 5, meter: 100, lit: true, bountyActive: true, times: 1 },
      { unitId: 9, meter: 24, lit: false, bountyActive: false, times: 0 },
    ]);

    const restored = new OathTracker();
    restored.loadSnapshot(packed);
    expect(restored.isLit(5)).toBe(true);
    expect(restored.cooldownScale(5)).toBe(1.05);
    expect(restored.stateOf(2).meter).toBe(50);
    expect(restored.stateOf(9).meter).toBe(24);
    expect(restored.packSnapshot()).toEqual(packed);

    // Standalone helper matches tracker helper
    const manualPack = packOathSnapshot([
      [5, restored.stateOf(5)],
      [2, restored.stateOf(2)],
      [9, restored.stateOf(9)],
    ]);
    expect(manualPack).toEqual(packed);
  });

  it('wires Lit Oath +12% cooldown haste, Bounty +25 Ult, and getOathSnapshot inside Sim', async () => {
    const [{ initPhysics, MapCollision }, { SKIRMISH_YARD }, { Sim }, { v3 }] = await Promise.all([
      import('./physics'),
      import('./net/arena'),
      import('./sim'),
      import('./vec'),
    ]);
    await initPhysics();

    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    const heroA = sim.addHero('warrior', 0, 0);
    const heroB = sim.addHero('pyromancer', 1, 0);

    // Ignite heroA via OathTracker and step once to emit oathLit
    sim.oath.recordDefeat(heroA.id, 7);
    sim.step(new Map());
    expect(sim.events).toContainEqual({ type: 'oathLit', unit: heroA.id, lit: true });
    expect(heroA.oathLit).toBe(true);
    expect(sim.getOathSnapshot().entries.some((e) => e[0] === heroA.id && e[2] === 1)).toBe(true);

    // Cooldown ticks down at 1.05x while Lit (100 ticks -> 105 cooldown ticks deducted)
    heroA.hero!.cooldown.q = 600;
    for (let i = 0; i < 100; i++) sim.step(new Map());
    expect(heroA.hero!.cooldown.q).toBe(600 - 105);

    // Felling the Lit hero awards +25 Ult and emits oathBounty
    heroB.hero!.ult = 10;
    sim.events.length = 0;
    sim.damage(heroA, heroA.hp + 500, heroB, 'cinderfall', v3());
    expect(sim.events).toContainEqual({ type: 'oathBounty', killer: heroB.id, victim: heroA.id, ultBonus: 25 });
    expect(heroB.hero!.ult).toBeGreaterThanOrEqual(35);
    expect(heroA.oathLit).toBe(false);
  });
});
