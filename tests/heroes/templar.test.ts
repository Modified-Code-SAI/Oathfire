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
  const H = T.sunhammer;
  const calls = (m: Match) => m.of('strikeCall').filter((e) => e.kind === 'sunhammer');
  const landings = (m: Match) => m.of('strikeLand').filter((e) => e.kind === 'sunhammer');

  it('calls one hammer for each click, none more for holding the button down, and each lands for its damage', () => {
    const { m, tem, foe } = duel(10);
    // Held down for a second: the one hammer of the click that began it.
    m.run(1, [[tem, { buttons: BTN.FIRE }]]);
    m.run(0.4);
    expect(calls(m).length).toBe(1);
    expect(m.count('fire')).toBe(0);
    expect(m.damageTo(foe, 'sunhammer')).toBe(H.damage);
    // Three clicks: three hammers.
    m.clear();
    for (let i = 0; i < 3; i++) {
      m.tap(tem, BTN.FIRE);
      m.run(H.interval + 0.03);
    }
    m.run(0.4);
    expect(calls(m).length).toBe(3);
    expect(m.damageTo(foe, 'sunhammer')).toBe(H.damage * 3);
  });

  it('keeps two clicks spaced by its interval, holding a click made too soon until the hammer is ready', () => {
    expect(H.interval).toBe(0.34);
    const { m, tem } = duel(10);
    m.tap(tem, BTN.FIRE);
    m.run(H.interval - H.clickKept + 0.03);
    m.tap(tem, BTN.FIRE);
    m.run(0.03);
    expect(calls(m).length).toBe(1);
    m.run(H.clickKept);
    expect(calls(m).length).toBe(2);
  });

  it('caps hammer rate to its tactical interval, however fast the clicks come', () => {
    const { m, tem } = duel(10);
    // Thirty clicks a second for three seconds: each click is held one tick and let go for one.
    for (let i = 0; i < 90; i++) {
      m.tap(tem, BTN.FIRE);
      m.run(1 / 60);
    }
    const maxCalls = Math.floor(3 / H.interval) + 1;
    expect(calls(m).length).toBeGreaterThanOrEqual(maxCalls - 1);
    expect(calls(m).length).toBeLessThanOrEqual(maxCalls + 1);
  });

  it('lands a moment after the click, not at once', () => {
    const { m, tem, foe } = duel(10);
    m.tap(tem, BTN.FIRE);
    expect(m.damageTo(foe)).toBe(0);
    m.run(H.fallTime - 0.05);
    expect(m.damageTo(foe)).toBe(0);
    m.run(0.1);
    expect(m.damageTo(foe, 'sunhammer')).toBe(H.damage);
  });

  it('cannot miss someone the crosshair was on at the click, wherever they get to', () => {
    const { m, tem, foe } = duel(10);
    m.tap(tem, BTN.FIRE);
    expect(calls(m)[0]!.target).toBe(foe.id);
    // The enemy is somewhere else entirely by the time it comes down.
    m.place(foe, 9, -6);
    m.run(H.fallTime + 0.1);
    expect(m.damageTo(foe, 'sunhammer')).toBe(H.damage);
    const landed = landings(m)[0]!;
    expect(landed.hits).toBe(1);
    expect(landed.pos.x).toBeCloseTo(foe.pos.x, 1);
    expect(landed.pos.z).toBeCloseTo(foe.pos.z, 1);
  });

  it('misses when the crosshair is on no one at the click, even if someone walks under it', () => {
    const { m, tem, foe } = duel(10);
    m.look(tem, { x: 3, y: 0.9, z: 0 });
    m.tap(tem, BTN.FIRE);
    expect(calls(m)[0]!.target).toBeUndefined();
    m.place(foe, 3, 0);
    m.run(H.fallTime + 0.1);
    expect(m.damageTo(foe)).toBe(0);
    expect(landings(m)[0]!.hits).toBe(0);
  });

  it('falls on the nearest of two enemies in line', () => {
    const { m, tem, foe } = duel(12);
    const nearer = m.add('warrior', 1, 0, 6);
    m.run(0.3);
    m.look(tem, foe);
    m.clear();
    m.tap(tem, BTN.FIRE);
    m.run(H.fallTime + 0.1);
    expect(m.damageTo(nearer, 'sunhammer')).toBe(H.damage);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('falls on an enemy wall of light in the way, and spares whoever is behind it', () => {
    const m = new Match();
    const tem = m.add('templar', 0, 0, 12);
    const foe = m.add('templar', 1, 0, 0);
    m.ready();
    m.look(tem, foe);
    m.look(foe, tem);
    m.tap(foe, BTN.ALT);
    const wall = m.sim.barriers[0]!;
    m.tap(tem, BTN.FIRE);
    m.run(H.fallTime + 0.1);
    expect(m.damageTo(foe)).toBe(0);
    expect(wall.hp).toBe(T.lightwall.hp - H.damage);
  });

  it('does nothing to someone who cannot be hurt when it lands', () => {
    const { m, tem, foe } = duel(10);
    m.tap(tem, BTN.FIRE);
    m.sim.addEffect(foe, 'immune', foe, 'test', 1);
    m.run(H.fallTime + 0.1);
    expect(foe.hp).toBe(foe.maxHp);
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

describe('Radiant Rebuff', () => {
  const R = T.radiantRebuff;

  it('hurts the enemies close in front of her and throws them back', () => {
    const { m, tem, foe } = duel(4);
    m.tap(tem, BTN.F);
    expect(tem.hero!.cooldown.f).toBeGreaterThan(0);
    expect(m.damageTo(foe, 'radiantRebuff')).toBe(R.damage);
    expect(m.of('knock').map((e) => e.unit)).toEqual([foe.id]);
    m.run(0.8);
    // Thrown straight away from her, and she herself has not moved.
    expect(4 - foe.pos.z).toBeGreaterThan(5);
    expect(foe.pos.x).toBeCloseTo(0, 0);
    expect(tem.pos.z).toBeCloseTo(4, 1);
  });

  it('reaches everyone in its arc, and no one behind her or beyond its reach', () => {
    const m = new Match();
    const tem = m.add('templar', 0, 0, 6);
    const ahead = m.add('warrior', 1, 0, 2);
    const beside = m.add('warrior', 1, 2.5, 3);
    const behind = m.add('warrior', 1, 0, 9);
    const far = m.add('warrior', 1, 0, 6 - R.reach - 3);
    const friend = m.add('cleric', 0, -1.5, 3);
    m.ready();
    m.look(tem, ahead);
    m.tap(tem, BTN.F);
    expect(m.damageTo(ahead, 'radiantRebuff')).toBe(R.damage);
    expect(m.damageTo(beside, 'radiantRebuff')).toBe(R.damage);
    expect(m.damageTo(behind)).toBe(0);
    expect(m.damageTo(far)).toBe(0);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.of('knock').map((e) => e.unit).sort()).toEqual([ahead.id, beside.id].sort());
  });

  it('is taken by an enemy wall of light, which shelters whoever is behind it', () => {
    const m = new Match();
    const tem = m.add('templar', 0, 0, 6);
    const foe = m.add('templar', 1, 0, 0);
    m.ready();
    m.look(tem, foe);
    m.look(foe, tem);
    m.tap(foe, BTN.ALT);
    const wall = m.sim.barriers[0]!;
    m.clear();
    m.tap(tem, BTN.F);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.count('knock')).toBe(0);
    expect(wall.hp).toBe(T.lightwall.hp - R.damage);
  });

  it('can be used while rooted, and leaves her free to be hurt', () => {
    const { m, tem, foe } = duel(4);
    m.sim.applyRoot(tem, 2, 'test');
    m.tap(tem, BTN.F);
    expect(m.damageTo(foe, 'radiantRebuff')).toBe(R.damage);
    expect(m.sim.damage(tem, 500, foe, 'test', tem.pos)).toBe(500);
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
