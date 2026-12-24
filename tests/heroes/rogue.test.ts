import { beforeAll, describe, expect, it } from 'vitest';
import { ROGUE as R } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { Match } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const duel = (distance = 10, foeClass: 'warrior' | 'pyromancer' = 'warrior') => {
  const m = new Match();
  const rog = m.add('rogue', 0, 0, distance);
  const foe = m.add(foeClass, 1, 0, 0);
  m.ready();
  m.look(rog, foe);
  m.look(foe, rog);
  return { m, rog, foe };
};

import { rogueDistanceFactor } from '../../src/sim/heroes/rogue';

describe('Throwing Knives', () => {
  const K = R.throwingKnives;
  const D = R.distanceScale;

  it('are quick, and hit harder up close than at mid or long range', () => {
    const close = duel(D.nearRange - 1);
    close.m.run(K.interval * 4 + 0.05, [[close.rog, { buttons: BTN.FIRE }]]);
    close.m.run(0.3);
    expect(close.m.count('fire')).toBe(5);
    expect(close.m.damageTo(close.foe, 'throwingKnives')).toBe(Math.round(K.damage * D.nearShare) * 5);
  });

  it('lose strength continuously with distance, down to a floor', () => {
    const midDist = (D.nearRange + D.farRange) / 2;
    const { m, rog, foe } = duel(midDist);
    m.tap(rog, BTN.FIRE);
    m.run(0.5);
    const share = m.damageTo(foe, 'throwingKnives') / K.damage;
    const expectedMid = (D.nearShare + D.farShare) / 2;
    expect(share).toBeGreaterThan(expectedMid - 0.06);
    expect(share).toBeLessThan(expectedMid + 0.06);

    const far = new Match();
    const rog2 = far.add('rogue', 0, 0, 28);
    const foe2 = far.add('warrior', 1, 0, -14);
    far.ready();
    far.look(rog2, foe2);
    far.tap(rog2, BTN.FIRE);
    far.run(0.9);
    expect(far.damageTo(foe2, 'throwingKnives')).toBe(Math.round(K.damage * D.farShare));
  });
});

describe('Venom Fan', () => {
  const F = R.venomFan;

  it('throws a spread of blades: several land hard up close, one weaker at range', () => {
    const near = duel(2.5);
    near.m.tap(near.rog, BTN.ALT);
    near.m.run(0.3);
    expect(near.m.count('fire')).toBe(F.blades);
    expect(near.rog.hero!.cooldown.alt).toBeGreaterThan(0);
    expect(near.m.damageTo(near.foe, 'venomFan')).toBeGreaterThanOrEqual(Math.round(F.damage * R.distanceScale.nearShare) * 3);

    const far = duel(18);
    far.m.tap(far.rog, BTN.ALT);
    far.m.run(0.5);
    const farHit = far.m.damageTo(far.foe, 'venomFan');
    expect(farHit).toBeGreaterThan(0);
    expect(farHit).toBeLessThan(F.damage);
  });

  it('poisons: the venom keeps hurting for a while, and does not stack with itself', () => {
    const { m, rog, foe } = duel(2.5);
    m.tap(rog, BTN.ALT);
    m.run(F.poisonDuration + 1);
    const ticksOfPoison = F.poisonDuration / F.poisonInterval;
    const poison = m.damageTo(foe, 'venom');
    expect(poison).toBeGreaterThanOrEqual(F.poisonDamage * (ticksOfPoison - 1));
    expect(poison).toBeLessThanOrEqual(F.poisonDamage * (ticksOfPoison + 1));
  });
});

describe('Nightshroud', () => {
  const N = R.nightshroud;

  it('hides the rogue from aimed abilities and speeds them up', () => {
    const { m, rog, foe } = duel(10);
    expect(m.sim.pickEnemy(foe, 40, 20)).toBe(rog);
    m.tap(rog, BTN.Q);
    expect(m.sim.isStealthed(rog)).toBe(true);
    expect(rog.hero!.stance).toBe('veiled');
    expect(rog.hero!.cooldown.q).toBeGreaterThan(0);
    expect(m.sim.pickEnemy(foe, 40, 20)).toBe(null);
    m.run(0.8, [[rog, { moveX: 1 }]]);
    expect(m.speed(rog)).toBeCloseTo(R.moveSpeed * N.moveSpeed, 1);
    m.run(N.duration);
    expect(m.sim.isStealthed(rog)).toBe(false);
    expect(rog.hero!.stance).toBe('');
  });

  it('ends the moment the rogue attacks', () => {
    const { m, rog } = duel(10);
    m.tap(rog, BTN.Q);
    m.run(0.5);
    m.tap(rog, BTN.FIRE);
    expect(m.sim.isStealthed(rog)).toBe(false);
    m.run(0.5, [[rog, { moveX: 1 }]]);
    expect(m.speed(rog)).toBeCloseTo(R.moveSpeed, 1);
  });

  it('does not stop a shot that is already on its way', () => {
    const { m, rog, foe } = duel(10, 'pyromancer');
    m.tap(foe, BTN.FIRE);
    m.tap(rog, BTN.Q);
    m.run(0.5);
    expect(m.damageTo(rog)).toBeGreaterThan(0);
  });
});

describe('Duskstep', () => {
  const D = R.duskstep;

  it('crosses the ground in a blink, and a second press goes back', () => {
    const m = new Match();
    const rog = m.add('rogue', 0, 0, 20);
    m.ready();
    m.face(rog, 0, 0);
    m.tap(rog, BTN.F);
    expect(rog.pos.z).toBeCloseTo(20 - D.range, 0);
    expect(rog.hero!.cooldown.f).toBeGreaterThan(0);
    expect(rog.hero!.gauge).toBeGreaterThan(0.9);
    m.run(1);
    m.tap(rog, BTN.F);
    expect(rog.pos.z).toBeCloseTo(20, 0);
    expect(rog.hero!.gauge).toBe(0);
    // No third trip until the cooldown is over.
    m.run(0.5);
    m.tap(rog, BTN.F);
    m.run(0.3);
    expect(rog.pos.z).toBeCloseTo(20, 0);
  });

  it('cannot go back once the moment has passed', () => {
    const m = new Match();
    const rog = m.add('rogue', 0, 0, 20);
    m.ready();
    m.face(rog, 0, 0);
    m.tap(rog, BTN.F);
    m.run(D.returnWindow + 0.2);
    m.tap(rog, BTN.F);
    m.run(0.3);
    expect(rog.pos.z).toBeCloseTo(20 - D.range, 0);
  });

  it('goes to the spot aimed at when that is nearer', () => {
    const m = new Match();
    const rog = m.add('rogue', 0, 0, 20);
    m.ready();
    m.look(rog, v3(0, 0, 14));
    m.tap(rog, BTN.F);
    expect(rog.pos.z).toBeGreaterThan(13);
    expect(rog.pos.z).toBeLessThan(15.2);
    expect(rog.pos.y).toBeLessThan(0.2);
  });

  it('stops at walls', () => {
    const m = new Match();
    const rog = m.add('rogue', 0, 0, -22);
    m.ready();
    m.face(rog, 0, 0);
    m.tap(rog, BTN.F);
    expect(rog.pos.z).toBeGreaterThan(-30);
    expect(rog.pos.z).toBeLessThan(-28.5);
  });
});

describe('Killing Mark', () => {
  const M = R.killingMark;

  it('does nothing until the ultimate is charged, or with nobody in the sights', () => {
    const { m, rog, foe } = duel(12);
    m.tap(rog, BTN.ULT);
    expect(m.count('cast')).toBe(0);
    m.run(0.1);
    m.charge(rog);
    m.face(rog, Math.PI, 0); // Looking the other way.
    m.tap(rog, BTN.ULT);
    expect(m.count('noTarget')).toBe(1);
    expect(rog.hero!.ult).toBe(100);
    expect(m.sim.hasEffect(foe, 'mark')).toBe(false);
  });

  it('makes the next knife hit far harder, once, scaling with proximity', () => {
    const { m, rog, foe } = duel(12);
    m.charge(rog);
    m.tap(rog, BTN.ULT);
    expect(rog.hero!.ult).toBeLessThan(0.1);
    expect(m.sim.hasEffect(foe, 'mark')).toBe(true);
    m.tap(rog, BTN.FIRE);
    m.run(0.4);
    const expectedMark = Math.round(M.bonusDamage * rogueDistanceFactor(12));
    expect(m.damageTo(foe, 'throwingKnives')).toBeGreaterThanOrEqual(Math.round(R.throwingKnives.damage * rogueDistanceFactor(12)) - 2);
    expect(m.damageTo(foe, 'killingMark')).toBe(expectedMark);
    expect(m.sim.hasEffect(foe, 'mark')).toBe(false);
    m.tap(rog, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(foe, 'killingMark')).toBe(expectedMark);
    // The mark's own damage does not refill the ultimate.
    const twoKnives = m.damageTo(foe, 'throwingKnives');
    expect(rog.hero!.ult).toBeLessThan((twoKnives / R.ultDamageToFill) * 100 + 1);

    // Up close, the Killing Mark bonus hits harder than at range.
    const close = duel(4);
    close.m.charge(close.rog);
    close.m.tap(close.rog, BTN.ULT);
    close.m.tap(close.rog, BTN.FIRE);
    close.m.run(0.3);
    expect(close.m.damageTo(close.foe, 'killingMark')).toBeGreaterThan(expectedMark);
  });

  it('is not used up by poison that was already ticking', () => {
    const { m, rog, foe } = duel(2.5);
    m.tap(rog, BTN.ALT);
    m.run(0.4);
    m.charge(rog);
    m.tap(rog, BTN.ULT);
    m.clear();
    m.run(1.2);
    expect(m.damageTo(foe, 'venom')).toBeGreaterThan(0);
    expect(m.damageTo(foe, 'killingMark')).toBe(0);
    expect(m.sim.hasEffect(foe, 'mark')).toBe(true);
  });

  it('fades if it is not used', () => {
    const { m, rog, foe } = duel(12);
    m.charge(rog);
    m.tap(rog, BTN.ULT);
    m.run(M.duration + 0.2);
    expect(m.sim.hasEffect(foe, 'mark')).toBe(false);
    m.tap(rog, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(foe, 'killingMark')).toBe(0);
  });

  it('gives back Nightshroud and Duskstep if the marked enemy falls', () => {
    const { m, rog, foe } = duel(12, 'pyromancer');
    m.sim.damage(foe, 1700, rog, 'test', foe.pos);
    m.tap(rog, BTN.Q);
    m.tap(rog, BTN.F, { yaw: Math.PI, pitch: 0 }); // A step back, away from the enemy.
    m.run(0.2);
    expect(rog.hero!.cooldown.q).toBeGreaterThan(0);
    expect(rog.hero!.cooldown.f).toBeGreaterThan(0);
    m.look(rog, foe);
    m.charge(rog);
    m.tap(rog, BTN.ULT);
    expect(m.sim.hasEffect(foe, 'mark')).toBe(true);
    m.tap(rog, BTN.FIRE);
    m.run(0.5);
    expect(foe.alive).toBe(false);
    expect(rog.hero!.cooldown.q).toBe(0);
    expect(rog.hero!.cooldown.f).toBe(0);
  });
});
