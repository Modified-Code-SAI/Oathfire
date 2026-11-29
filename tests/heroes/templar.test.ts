import { beforeAll, describe, expect, it } from 'vitest';
import { PYROMANCER, TEMPLAR as T } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { Match } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const BOLT = PYROMANCER.cinderBolt;

const duel = (distance = 10) => {
  const m = new Match();
  const tem = m.add('templar', 0, 0, distance);
  const foe = m.add('pyromancer', 1, 0, 0);
  m.ready();
  m.look(tem, foe);
  m.look(foe, tem);
  return { m, tem, foe };
};

describe('Sunhammer', () => {
  it('hits for its damage at its set rhythm', () => {
    const { m, tem, foe } = duel(10);
    m.run(1, [[tem, { buttons: BTN.FIRE }]]);
    m.run(0.4);
    expect(m.of('fire').filter((e) => e.ability === 'sunhammer').length).toBe(3);
    expect(m.damageTo(foe, 'sunhammer')).toBe(T.sunhammer.damage * 3);
  });
});

describe('Lightwall', () => {
  it('stands a few steps ahead and stops enemy shots', () => {
    const { m, tem, foe } = duel(10);
    m.tap(tem, BTN.ALT);
    expect(m.sim.barriers.length).toBe(1);
    const wall = m.sim.barriers[0]!;
    expect(wall.kind).toBe('lightwall');
    expect(wall.hp).toBe(T.lightwall.hp);
    expect(wall.pos.z).toBeCloseTo(10 - T.lightwall.placeDistance, 1);
    expect(tem.hero!.cooldown.alt).toBeGreaterThan(0);
    m.tap(foe, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(tem)).toBe(0);
    expect(wall.hp).toBe(T.lightwall.hp - BOLT.directDamage);
  });

  it("lets the templar's own side shoot through it", () => {
    const { m, tem, foe } = duel(10);
    const friend = m.add('cleric', 0, 1.5, 11);
    m.run(0.3);
    m.look(friend, foe);
    m.tap(tem, BTN.ALT);
    m.tap(tem, BTN.FIRE);
    m.tap(friend, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(foe, 'sunhammer')).toBe(T.sunhammer.damage);
    expect(m.damageTo(foe, 'rebuke')).toBeGreaterThan(0);
    expect(m.sim.barriers[0]!.hp).toBe(T.lightwall.hp);
  });

  it('stays where it was put, and fades when its time is up', () => {
    const { m, tem } = duel(10);
    m.tap(tem, BTN.ALT);
    const z = m.sim.barriers[0]!.pos.z;
    m.run(2, [[tem, { moveX: 1 }]]);
    expect(m.sim.barriers[0]!.pos.z).toBe(z);
    expect(m.sim.barriers[0]!.pos.x).toBeCloseTo(0, 1);
    m.run(T.lightwall.duration - 2 + 0.1);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.of('barrierEnd')[0]!.reason).toBe('expired');
  });

  it('can be broken down', () => {
    const { m, tem, foe } = duel(10);
    m.tap(tem, BTN.ALT);
    m.sim.damageBarrier(m.sim.barriers[0]!, T.lightwall.hp, foe, 'test', tem.pos);
    m.run(0.1);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.flush().of('barrierEnd')[0]!.reason).toBe('broken');
    // Now shots get through.
    m.tap(foe, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(tem)).toBeGreaterThanOrEqual(BOLT.directDamage);
  });
});

describe('Sunward', () => {
  it('burns enemies and mends allies standing on it, and nobody outside it', () => {
    const m = new Match();
    const tem = m.add('templar', 0, 0, 4);
    const friend = m.add('cleric', 0, 2, 5);
    const foe = m.add('pyromancer', 1, 0, 0);
    const farFoe = m.add('rogue', 1, 0, -18);
    const farFriend = m.add('druid', 0, 0, 22);
    m.ready();
    m.sim.damage(friend, 1000, foe, 'test', friend.pos);
    m.sim.damage(farFriend, 1000, foe, 'test', farFriend.pos);
    m.run(2); // Long enough that the healing is not weakened by fresh damage.
    m.clear();
    m.tap(tem, BTN.Q);
    expect(m.sim.zones.length).toBe(1);
    expect(tem.hero!.cooldown.q).toBeGreaterThan(0);
    const S = T.sunward;
    m.run(S.duration + 0.3);
    const pulses = S.duration / S.interval;
    expect(m.damageTo(foe, 'sunward')).toBeGreaterThanOrEqual(S.burn * (pulses - 1));
    expect(m.damageTo(foe, 'sunward')).toBeLessThanOrEqual(S.burn * (pulses + 1));
    expect(m.healingTo(friend, 'sunward')).toBeGreaterThanOrEqual(S.mend * (pulses - 1));
    expect(m.healingTo(friend, 'sunward')).toBeLessThanOrEqual(S.mend * (pulses + 1));
    expect(m.damageTo(farFoe)).toBe(0);
    expect(m.healingTo(farFriend)).toBe(0);
    expect(m.sim.zones.length).toBe(0);
    expect(m.count('zoneEnd')).toBe(1);
  });

  it('stays where it was cast when the templar walks away', () => {
    const { m, tem, foe } = duel(3);
    m.tap(tem, BTN.Q);
    m.place(tem, 0, 26);
    m.run(1.2);
    expect(m.damageTo(foe, 'sunward')).toBeGreaterThan(0);
  });

  it('charges the ultimate through healing an ally', () => {
    const m = new Match();
    const tem = m.add('templar', 0, 0, 4);
    const friend = m.add('cleric', 0, 2, 5);
    const foe = m.add('pyromancer', 1, 0, -20);
    m.ready();
    m.sim.damage(friend, 1500, foe, 'test', friend.pos);
    m.run(2);
    m.clear();
    const before = tem.hero!.ult;
    m.tap(tem, BTN.Q);
    m.run(3);
    const healed = m.healingTo(friend, 'sunward');
    expect(healed).toBeGreaterThan(0);
    const passive = (100 / T.ultPassiveFillTime) * (3 + 1 / 60);
    expect(tem.hero!.ult - before).toBeCloseTo(passive + (healed / T.ultHealToFill) * 100, 3);
  });
});

describe('Radiant Step', () => {
  it('dashes the way the templar is facing and shrugs off damage on the way', () => {
    const { m, tem, foe } = duel(14);
    m.tap(tem, BTN.F);
    expect(tem.hero!.cooldown.f).toBeGreaterThan(0);
    expect(m.sim.damage(tem, 500, foe, 'test', tem.pos)).toBe(0);
    expect(m.flush().count('immune')).toBe(1);
    m.run(0.6);
    const R = T.radiantStep;
    expect(14 - tem.pos.z).toBeGreaterThan(R.speed * R.duration - 0.5);
    expect(14 - tem.pos.z).toBeLessThan(R.speed * R.duration + 1.5);
    // The protection is over once the dash is.
    expect(m.sim.damage(tem, 500, foe, 'test', tem.pos)).toBe(500);
  });

  it('goes the way the templar is moving, if they are', () => {
    const { m, tem } = duel(14);
    m.tap(tem, BTN.F, { moveX: 1 });
    m.run(0.6);
    expect(tem.pos.x).toBeGreaterThan(T.radiantStep.speed * T.radiantStep.duration - 0.5);
    expect(tem.pos.z).toBeCloseTo(14, 0);
  });
});

describe('Aegis', () => {
  it('does nothing until the ultimate is charged', () => {
    const { m, tem } = duel(8);
    m.tap(tem, BTN.ULT);
    expect(m.sim.zones.length).toBe(0);
  });

  it('keeps allies inside the dome from all harm, and only them', () => {
    const m = new Match();
    const tem = m.add('templar', 0, 0, 8);
    const friend = m.add('cleric', 0, 3, 9);
    const farFriend = m.add('druid', 0, 0, 24);
    const foe = m.add('pyromancer', 1, 0, 5);
    m.ready();
    m.charge(tem);
    m.tap(tem, BTN.ULT);
    expect(tem.hero!.ult).toBeLessThan(0.1);
    expect(m.sim.zones[0]!.kind).toBe('aegis');
    m.run(0.5);
    expect(m.sim.damage(friend, 800, foe, 'test', friend.pos)).toBe(0);
    expect(m.sim.damage(tem, 800, foe, 'test', tem.pos)).toBe(0);
    expect(m.sim.damage(farFriend, 800, foe, 'test', farFriend.pos)).toBe(800);
    // An enemy standing in the dome gets nothing from it.
    expect(m.sim.damage(foe, 300, tem, 'test', foe.pos)).toBe(300);

    // Stepping out ends the safety almost at once.
    m.place(friend, 0, 24);
    m.run(0.15);
    expect(m.sim.damage(friend, 300, foe, 'test', friend.pos)).toBe(300);

    m.run(T.aegis.duration);
    expect(m.sim.zones.length).toBe(0);
    expect(m.sim.damage(tem, 300, foe, 'test', tem.pos)).toBe(300);
  });
});
