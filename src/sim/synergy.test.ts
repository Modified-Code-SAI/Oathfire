import { describe, expect, it } from 'vitest';
import { HERO_DATA, HERO_IDS, TICK_RATE, ticks } from './data';
import {
  DETONATION_ICD_TICKS,
  DETONATION_SPECS,
  OATHSTEP_COOLDOWN_REFUND,
  OATHSTEP_STAGGER_BONUS,
  OATHSTEP_WINDOW_TICKS,
  PRIMER_DURATION_TICKS,
  activePrimer,
  applyOathstepStagger,
  canDetonateTarget,
  checkOathstep,
  consumeOathstepWindow,
  createSynergyState,
  detonationFor,
  detonatorOfAbility,
  isInOathstepWindow,
  isOathstepAbility,
  openOathstepWindow,
  primerOfAbility,
  pruneSynergyState,
  refundCooldownTicks,
  resolveSynergyHit,
} from './synergy';

describe('synergy ability mapping across all 8 Oathfire heroes', () => {
  it('maps real abilities from every hero in HERO_DATA to primer and/or detonator roles', () => {
    for (const heroId of HERO_IDS) {
      const hero = HERO_DATA[heroId];
      const allForms = hero.forms
        ? Object.values(hero.forms).flat()
        : Object.values(hero.slots);
      const mapped = allForms.filter((a) => primerOfAbility(a) !== null || detonatorOfAbility(a) !== null);
      expect(mapped.length, `${heroId} should have mapped synergy abilities`).toBeGreaterThanOrEqual(4);
    }
  });

  it('matches timing constants at 60 Hz', () => {
    expect(TICK_RATE).toBe(60);
    expect(PRIMER_DURATION_TICKS).toBe(270);
    expect(DETONATION_ICD_TICKS).toBe(360);
    expect(OATHSTEP_WINDOW_TICKS).toBe(ticks(0.22));
    expect(OATHSTEP_WINDOW_TICKS).toBe(13);
    expect(OATHSTEP_COOLDOWN_REFUND).toBe(0.35);
    expect(OATHSTEP_STAGGER_BONUS).toBe(1.25);
  });

  it('covers expected primer and detonator pairs', () => {
    expect(primerOfAbility('cinderBolt')).toBe('burn');
    expect(primerOfAbility('skyfork')).toBe('storm');
    expect(primerOfAbility('witheringGrasp')).toBe('curse');
    expect(primerOfAbility('barbedKnives')).toBe('curse');
    expect(primerOfAbility('thornVolley')).toBe('curse');
    expect(primerOfAbility('sunward')).toBe('radiance');
    expect(primerOfAbility('rebuke')).toBe('radiance');

    expect(detonatorOfAbility('avalanche')).toBe('heavy');
    expect(detonatorOfAbility('tollingMace')).toBe('heavy');
    expect(detonatorOfAbility('elderbear')).toBe('heavy');
    expect(detonatorOfAbility('knifework')).toBe('heavy');
    expect(detonatorOfAbility('ossuaryGiant')).toBe('heavy');
    expect(detonatorOfAbility('boltFromTheBlue')).toBe('storm');
    expect(detonatorOfAbility('sunhammer')).toBe('radiance');
    expect(detonatorOfAbility('flameLance')).toBe('burn');

    expect(detonationFor('burn', 'storm')).toBe('solarOverload');
    expect(detonationFor('storm', 'burn')).toBe('solarOverload');
    expect(detonationFor('storm', 'radiance')).toBe('shatterWard');
    expect(detonationFor('radiance', 'storm')).toBe('shatterWard');
    expect(detonationFor('curse', 'heavy')).toBe('soulRend');
    expect(detonationFor('curse', 'burn')).toBe('cinderBloom');
    expect(detonationFor('burn', 'heavy')).toBeNull();
    expect(detonationFor('radiance', 'burn')).toBeNull();
  });
});

describe('Oath Detonations, primer duration, and per-target ICD', () => {
  it('triggers Solar Overload (burn + storm) with exact blast, damage, and stagger bonus', () => {
    const state = createSynergyState();

    const p = resolveSynergyHit(state, {
      targetId: 10,
      targetTeam: 1,
      sourceId: 1,
      sourceTeam: 0,
      ability: 'cinderBolt',
      tick: 100,
    });
    expect(p.detonation).toBeNull();
    expect(p.primerApplied).toEqual({
      kind: 'burn',
      source: 1,
      team: 0,
      untilTick: 100 + PRIMER_DURATION_TICKS,
    });

    const d = resolveSynergyHit(state, {
      targetId: 10,
      targetTeam: 1,
      sourceId: 2,
      sourceTeam: 0,
      ability: 'boltFromTheBlue',
      tick: 160,
    });
    expect(d.primerApplied).toBeNull();
    expect(d.detonation).not.toBeNull();
    expect(d.detonation?.kind).toBe('solarOverload');
    expect(d.detonation?.isTeamCombo).toBe(true);
    expect(d.detonation?.primerSourceId).toBe(1);
    expect(d.detonation?.spec).toEqual(DETONATION_SPECS.solarOverload);
    if (d.detonation?.spec.kind === 'solarOverload') {
      expect(d.detonation.spec.radius).toBe(5.5);
      expect(d.detonation.spec.damage).toBe(55);
      expect(d.detonation.spec.staggerBonus).toBe(0.35);
      expect(d.detonation.spec.staggerMult).toBe(1.35);
    }
    // Primer is consumed on detonation.
    expect(activePrimer(state, 10, 160)).toBeNull();
  });

  it('triggers Shatter Ward from storm + radiance and from environmental water + radiance', () => {
    // Explicit storm primer -> Templar sunhammer
    const state = createSynergyState();
    resolveSynergyHit(state, {
      targetId: 20,
      targetTeam: 1,
      sourceId: 3,
      sourceTeam: 0,
      ability: 'stormleash',
      tick: 50,
    });
    const res1 = resolveSynergyHit(state, {
      targetId: 20,
      targetTeam: 1,
      sourceId: 4,
      sourceTeam: 0,
      ability: 'sunhammer',
      tick: 120,
      inWater: true,
    });
    expect(res1.detonation?.kind).toBe('shatterWard');
    expect(res1.detonation?.fromWater).toBe(false);
    expect(res1.detonation?.primerSourceId).toBe(3);
    expect(res1.detonation?.isTeamCombo).toBe(true);

    // Pure water + Cleric rebuke (no prior primer)
    const res2 = resolveSynergyHit(state, {
      targetId: 21,
      targetTeam: 1,
      sourceId: 5,
      sourceTeam: 0,
      ability: 'rebuke',
      tick: 120,
      inWater: true,
    });
    expect(res2.detonation?.kind).toBe('shatterWard');
    expect(res2.detonation?.fromWater).toBe(true);
    expect(res2.detonation?.primerSourceId).toBeNull();
    if (res2.detonation?.spec.kind === 'shatterWard') {
      expect(res2.detonation.spec.shieldStrip).toBe(140);
      expect(res2.detonation.spec.brittleDuration).toBe(3.0);
      expect(res2.detonation.spec.brittleDurationTicks).toBe(180);
      expect(res2.detonation.spec.brittleMult).toBe(1.2);
    }
  });

  it('triggers Soul Rend (curse + heavy/melee) with burst damage, cooldown refund, and ally heal pulse', () => {
    const state = createSynergyState();
    resolveSynergyHit(state, {
      targetId: 30,
      targetTeam: 1,
      sourceId: 6,
      sourceTeam: 0,
      ability: 'brittleHex',
      tick: 200,
    });
    const res = resolveSynergyHit(state, {
      targetId: 30,
      targetTeam: 1,
      sourceId: 7,
      sourceTeam: 0,
      ability: 'avalanche',
      tick: 240,
    });
    expect(res.detonation?.kind).toBe('soulRend');
    if (res.detonation?.spec.kind === 'soulRend') {
      expect(res.detonation.spec.damage).toBe(65);
      expect(res.detonation.spec.cooldownRefund).toBe(0.15);
      expect(res.detonation.spec.healPulse).toBe(45);
    }
  });

  it('triggers Cinder Bloom (bleed/thorn curse + burn) with 4.5m pulse and 45 DoT over 3s', () => {
    const state = createSynergyState();
    resolveSynergyHit(state, {
      targetId: 40,
      targetTeam: 1,
      sourceId: 8,
      sourceTeam: 0,
      ability: 'barbedKnives',
      tick: 300,
    });
    const res = resolveSynergyHit(state, {
      targetId: 40,
      targetTeam: 1,
      sourceId: 9,
      sourceTeam: 0,
      ability: 'flameLance',
      tick: 350,
    });
    expect(res.detonation?.kind).toBe('cinderBloom');
    if (res.detonation?.spec.kind === 'cinderBloom') {
      expect(res.detonation.spec.radius).toBe(4.5);
      expect(res.detonation.spec.dotTotalDamage).toBe(45);
      expect(res.detonation.spec.dotDuration).toBe(3.0);
      expect(res.detonation.spec.dotDurationTicks).toBe(180);
      expect(res.detonation.spec.dotPulseDamage * (res.detonation.spec.dotDuration / res.detonation.spec.dotInterval)).toBe(45);
    }
  });

  it('expires primers strictly after 4.5s (270 ticks)', () => {
    const state = createSynergyState();
    resolveSynergyHit(state, {
      targetId: 50,
      targetTeam: 1,
      sourceId: 1,
      sourceTeam: 0,
      ability: 'thornVolley',
      tick: 100,
    });

    expect(activePrimer(state, 50, 370)?.kind).toBe('curse');
    expect(activePrimer(state, 50, 371)).toBeNull();

    const late = resolveSynergyHit(state, {
      targetId: 50,
      targetTeam: 1,
      sourceId: 2,
      sourceTeam: 0,
      ability: 'bullRush',
      tick: 371,
    });
    expect(late.detonation).toBeNull();
  });

  it('enforces a 6.0s (360 tick) per-target ICD without blocking other targets', () => {
    const state = createSynergyState();

    // First detonation on target 60 at tick 100
    resolveSynergyHit(state, { targetId: 60, targetTeam: 1, sourceId: 1, sourceTeam: 0, ability: 'cinderBolt', tick: 90 });
    const first = resolveSynergyHit(state, { targetId: 60, targetTeam: 1, sourceId: 2, sourceTeam: 0, ability: 'skyfork', tick: 100 });
    expect(first.detonation?.kind).toBe('solarOverload');
    expect(canDetonateTarget(state, 60, 459)).toBe(false);
    expect(canDetonateTarget(state, 60, 460)).toBe(true);
    expect(canDetonateTarget(state, 61, 100)).toBe(true);

    // Re-prime target 60 while on ICD and try detonating at tick 459 (1 tick early)
    resolveSynergyHit(state, { targetId: 60, targetTeam: 1, sourceId: 1, sourceTeam: 0, ability: 'cinderBolt', tick: 400 });
    const blocked = resolveSynergyHit(state, { targetId: 60, targetTeam: 1, sourceId: 2, sourceTeam: 0, ability: 'skyfork', tick: 459 });
    expect(blocked.detonation).toBeNull();
    expect(blocked.primerApplied?.kind).toBe('storm');

    // Another target (61) can detonate immediately during target 60's ICD
    resolveSynergyHit(state, { targetId: 61, targetTeam: 1, sourceId: 1, sourceTeam: 0, ability: 'cinderBolt', tick: 110 });
    const otherTarget = resolveSynergyHit(state, { targetId: 61, targetTeam: 1, sourceId: 2, sourceTeam: 0, ability: 'skyfork', tick: 120 });
    expect(otherTarget.detonation?.kind).toBe('solarOverload');

    // Target 60 can detonate again once tick >= 460 (100 + 360) via storm + burn -> solarOverload
    const allowed = resolveSynergyHit(state, { targetId: 60, targetTeam: 1, sourceId: 1, sourceTeam: 0, ability: 'cinderBolt', tick: 460 });
    expect(allowed.detonation?.kind).toBe('solarOverload');

    pruneSynergyState(state, 1000);
    expect(state.primers.size).toBe(0);
    expect(state.icdUntil.size).toBe(0);
  });

  it('ignores friendly fire and rejects cross-team primer detonation', () => {
    const state = createSynergyState();
    const friendly = resolveSynergyHit(state, {
      targetId: 1,
      targetTeam: 0,
      sourceId: 2,
      sourceTeam: 0,
      ability: 'cinderBolt',
      tick: 10,
    });
    expect(friendly).toEqual({ primerApplied: null, detonation: null });

    // Team 0 primes boss (team 2), Team 1 tries to detonate Team 0's primer -> should not detonate
    resolveSynergyHit(state, {
      targetId: 99,
      targetTeam: 2,
      sourceId: 1,
      sourceTeam: 0,
      ability: 'cinderBolt',
      tick: 20,
    });
    const stolen = resolveSynergyHit(state, {
      targetId: 99,
      targetTeam: 2,
      sourceId: 5,
      sourceTeam: 1,
      ability: 'skyfork',
      tick: 30,
    });
    expect(stolen.detonation).toBeNull();
    expect(stolen.primerApplied?.team).toBe(1);
    expect(stolen.primerApplied?.kind).toBe('storm');
  });
});

describe('Oathstep perfect-dodge and guard counter helpers', () => {
  it('recognizes defensive/evasive Oathfire abilities across heroes', () => {
    expect(isOathstepAbility('raiseShield')).toBe(true);
    expect(isOathstepAbility('ironhide')).toBe(true);
    expect(isOathstepAbility('emberstep')).toBe(true);
    expect(isOathstepAbility('duskstep')).toBe(true);
    expect(isOathstepAbility('gravewalk')).toBe(true);
    expect(isOathstepAbility('galeleap')).toBe(true);
    expect(isOathstepAbility('hurledAxe')).toBe(false);
  });

  it('enforces the exact 0.22s (13 tick) counter window and single consumption', () => {
    const win = openOathstepWindow(100, 'emberstep');
    expect(win.untilTick).toBe(113);

    expect(isInOathstepWindow(100, 99)).toBe(false);
    expect(isInOathstepWindow(100, 100)).toBe(true);
    expect(isInOathstepWindow(100, 113)).toBe(true);
    expect(isInOathstepWindow(100, 114)).toBe(false);

    const early = checkOathstep(win, 99);
    expect(early.triggered).toBe(false);

    const hit = checkOathstep(win, 113);
    expect(hit.triggered).toBe(true);
    expect(hit.cooldownRefund).toBe(0.35);
    expect(hit.staggerBonus).toBe(1.25);
    expect(hit.counterUntilTick).toBe(113 + ticks(2.5));

    const late = checkOathstep(win, 114);
    expect(late.triggered).toBe(false);

    const consumed = consumeOathstepWindow(win);
    expect(checkOathstep(consumed, 105).triggered).toBe(false);
    expect(checkOathstep(null, 105).triggered).toBe(false);
  });

  it('computes cooldown refund and stagger counter multiplier cleanly', () => {
    expect(refundCooldownTicks(600)).toBe(390);
    expect(refundCooldownTicks(0)).toBe(0);
    expect(refundCooldownTicks(100, 0.15)).toBe(85);

    expect(applyOathstepStagger(40, 200, 250)).toBe(50);
    expect(applyOathstepStagger(40, 251, 250)).toBe(40);
  });
});

describe('Sim Wave 2 synergy, Oathstep, and Stagger Break wiring', () => {
  it('triggers Solar Overload detonation, Oathstep refund+shield, and Stagger Break 1.65x damage inside Sim', async () => {
    const [{ initPhysics, MapCollision }, { SKIRMISH_YARD }, { Sim }, { v3 }] = await Promise.all([
      import('./physics'),
      import('./net/arena'),
      import('./sim'),
      import('./vec'),
    ]);
    await initPhysics();

    const sim = new Sim(new MapCollision(SKIRMISH_YARD), SKIRMISH_YARD, { practice: false });
    const pyro = sim.addHero('pyromancer', 0, 0);
    const shaman = sim.addHero('shaman', 0, 1);
    const foe = sim.addHero('warrior', 1, 0);
    foe.pos = v3(0, 0, 0);
    pyro.pos = v3(0, 0, 5);
    shaman.pos = v3(2, 0, 5);

    // 1. Elemental detonation inside Sim.damage()
    sim.damage(foe, 100, pyro, 'cinderBolt', foe.pos);
    expect(foe.primer?.kind).toBe('burn');

    const hpBeforeDet = foe.hp;
    sim.events.length = 0;
    sim.damage(foe, 100, shaman, 'skyfork', foe.pos);
    const detEvent = sim.events.find((e) => e.type === 'detonation');
    expect(detEvent).toBeDefined();
    if (detEvent?.type === 'detonation') {
      expect(detEvent.kind).toBe('solarOverload');
      expect(detEvent.damage).toBe(55);
    }
    expect(foe.hp).toBe(hpBeforeDet - 100 - 55);
    expect(foe.primer).toBeNull();

    // 2. Oathstep counter window + 35% cooldown refund + ironStep shield
    sim.applyBoon(pyro.id, 'ironStep');
    pyro.hero!.cooldown.q = 600;
    expect(sim.triggerOathstep(pyro.id, 'emberstep')).toBe(true);
    expect(pyro.oathstepUntil).toBe(sim.tick + OATHSTEP_WINDOW_TICKS);

    sim.events.length = 0;
    sim.damage(pyro, 100, foe, 'hurledAxe', pyro.pos);
    expect(sim.events.some((e) => e.type === 'oathstep' && e.unit === pyro.id)).toBe(true);
    expect(pyro.hero!.cooldown.q).toBe(390);
    expect(pyro.oathstepBuffed).toBe(true);
    expect(pyro.shield).toBe(250); // 350 ironStep shield soaked the 100 damage hit

    // 3. Stagger Break grants 4s 1.65x damage taken
    foe.staggerMax = 100;
    foe.stagger = 0;
    sim.events.length = 0;
    // Pyro has active Oathstep counter (+1.25x stagger): 80 * 1.25 = 100 -> immediate Stagger Break!
    expect(sim.addStagger(foe, 80, pyro)).toBe(true);
    expect(sim.events.some((e) => e.type === 'staggerBreak' && e.unit === foe.id)).toBe(true);
    expect(sim.damageTakenFactor(foe)).toBeCloseTo(1.65, 5);
  });
});
