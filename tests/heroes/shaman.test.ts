import { beforeAll, describe, expect, it } from 'vitest';
import { SHAMAN as S } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { COVER_X } from '../arena';
import { Match } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const duel = (distance = 10) => {
  const m = new Match();
  const sha = m.add('shaman', 0, 0, distance);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(sha, foe);
  m.look(foe, sha);
  return { m, sha, foe };
};

describe('Skyfork', () => {
  const F = S.skyfork;

  it('hits its target, then forks to the two nearest enemies around it', () => {
    const { m, sha, foe } = duel(12);
    const near = m.add('pyromancer', 1, 3, -1);
    const nearer = m.add('rogue', 1, -2, -1);
    const third = m.add('cleric', 1, 5, -3);
    const far = m.add('druid', 1, 0, -F.forkRange - 4);
    m.run(0.3);
    m.clear();
    m.tap(sha, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(foe, 'skyfork')).toBe(F.damage);
    const forked = Math.round(F.damage * F.forkShare);
    expect(m.damageTo(near, 'skyforkArc')).toBe(forked);
    expect(m.damageTo(nearer, 'skyforkArc')).toBe(forked);
    expect(m.damageTo(third)).toBe(0); // In range, but two forks are all there are.
    expect(m.damageTo(far)).toBe(0);
    expect(m.count('arc')).toBe(F.forks);
  });

  it('does not fork around walls, and keeps its rhythm', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, COVER_X - 8, 0);
    const foe = m.add('warrior', 1, COVER_X - 2, 0);
    const hidden = m.add('pyromancer', 1, COVER_X + 2, 0);
    m.ready();
    m.look(sha, foe);
    m.run(F.interval * 2 + 0.05, [[sha, { buttons: BTN.FIRE }]]);
    m.run(0.3);
    expect(m.count('fire')).toBe(3);
    expect(m.damageTo(foe, 'skyfork')).toBe(F.damage * 3);
    expect(m.damageTo(hidden)).toBe(0);
  });
});

describe('Wellspring Totem', () => {
  const W = S.wellspringTotem;

  it('stands where the shaman aims and heals allies near it', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    const friend = m.add('warrior', 0, 2, 10);
    const farFriend = m.add('druid', 0, 0, -12);
    const foe = m.add('pyromancer', 1, 20, -20);
    m.ready();
    m.sim.damage(friend, 4000, foe, 'test', friend.pos);
    m.sim.damage(farFriend, 1500, foe, 'test', farFriend.pos);
    m.run(2);
    m.clear();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.ALT);
    const [totem] = m.summons('wellspringTotem');
    expect(totem).toBeDefined();
    expect(totem!.pos.z).toBeCloseTo(10, 0);
    expect(totem!.hp).toBe(W.hp);
    expect(sha.hero!.charges.alt).toBe(W.charges - 1);
    m.run(W.duration + 0.3);
    const pulses = W.duration / W.interval;
    expect(m.healingTo(friend, 'wellspringTotem')).toBeGreaterThanOrEqual(W.heal * (pulses - 1));
    expect(m.healingTo(friend, 'wellspringTotem')).toBeLessThanOrEqual(W.heal * (pulses + 1));
    expect(m.healingTo(farFriend)).toBe(0);
    expect(m.summons('wellspringTotem').length).toBe(0);
    expect(m.of('summonEnd')[0]!.reason).toBe('expired');
  });

  it('holds its charges, which come back one at a time, each after the full wait', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    m.ready();
    m.look(sha, v3(0, 0, 10));
    expect(sha.hero!.charges.alt).toBe(W.charges);
    for (let i = 0; i < W.charges; i++) {
      expect(sha.hero!.cooldown.alt).toBe(0);
      m.tap(sha, BTN.ALT);
      m.run(0.5);
    }
    expect(m.summons('wellspringTotem').length).toBe(W.charges);
    expect(sha.hero!.charges.alt).toBe(0);
    expect(sha.hero!.cooldown.alt).toBeGreaterThan(0);
    // An extra press has nothing to plant.
    m.tap(sha, BTN.ALT);
    m.run(0.5);
    expect(m.of('summon').length).toBe(W.charges);
    // The first comes back a full wait after the first was planted, and the next a full wait after that.
    const spent = W.charges * 0.5 + 0.5;
    m.run(W.cooldown - spent - 0.2);
    expect(sha.hero!.charges.alt).toBe(0);
    m.run(0.4);
    expect(sha.hero!.charges.alt).toBe(1);
    expect(sha.hero!.cooldown.alt).toBe(0);
    m.run(W.cooldown - 0.6);
    expect(sha.hero!.charges.alt).toBe(1);
    m.run(0.6);
    expect(sha.hero!.charges.alt).toBe(W.charges);
    expect(sha.hero!.recharge.alt).toBe(0);
    // With all charges in hand nothing is counting down, so the next one spent takes the full wait again.
    m.run(5);
    m.tap(sha, BTN.ALT);
    expect(sha.hero!.charges.alt).toBe(W.charges - 1);
    m.run(W.cooldown - 0.5);
    expect(sha.hero!.charges.alt).toBe(W.charges - 1);
    m.run(0.6);
    expect(sha.hero!.charges.alt).toBe(W.charges);
  });

  it('heals the shaman who planted it half as much again as anyone else', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 12);
    const friend = m.add('warrior', 0, 2, 10);
    const other = m.add('shaman', 0, -2, 10);
    const foe = m.add('pyromancer', 1, 20, -20);
    m.ready();
    for (const hurt of [sha, friend, other]) m.sim.damage(hurt, 2300, foe, 'test', hurt.pos);
    m.run(2);
    m.clear();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.ALT);
    m.run(W.interval * 3 + 0.1);
    const pulses = m.of('heal').filter((e) => e.target === friend.id).length;
    expect(pulses).toBeGreaterThanOrEqual(3);
    expect(m.healingTo(friend, 'wellspringTotem')).toBe(W.heal * pulses);
    expect(m.healingTo(sha, 'wellspringTotem')).toBe(W.heal * W.ownShare * pulses);
    // Another shaman on the team gets what everyone gets: the more is only for the one whose totem it is.
    expect(m.healingTo(other, 'wellspringTotem')).toBe(W.heal * pulses);
  });

  it('is the only form of the button that holds more than one', () => {
    for (const form of [1, 2]) {
      const m = new Match();
      const sha = m.add('shaman', 0, 0, 20, undefined, { alt: form });
      m.ready();
      m.look(sha, v3(0, 0, 10));
      expect(sha.hero!.chargesMax.alt).toBe(1);
      m.tap(sha, BTN.ALT);
      expect(sha.hero!.cooldown.alt).toBeGreaterThan(0);
    }
  });

  it('can be shot down', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    const foe = m.add('pyromancer', 1, 0, 0);
    m.ready();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.ALT);
    const [totem] = m.summons('wellspringTotem');
    m.look(foe, totem!);
    for (let i = 0; i < 3 && totem!.alive; i++) {
      m.tap(foe, BTN.FIRE);
      m.run(0.7);
    }
    expect(m.summons('wellspringTotem').length).toBe(0);
    expect(m.of('summonEnd')[0]!.reason).toBe('defeated');
  });

  it('does not heal through walls', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, COVER_X - 6, 0);
    const hidden = m.add('warrior', 0, COVER_X + 2.5, 0);
    const foe = m.add('pyromancer', 1, -10, -20);
    m.ready();
    m.sim.damage(hidden, 1500, foe, 'test', hidden.pos);
    m.run(2);
    m.clear();
    m.look(sha, v3(COVER_X - 2, 0, 0));
    m.tap(sha, BTN.ALT);
    m.run(2);
    expect(m.healingTo(hidden)).toBe(0);
  });
});

describe('Granite Totem', () => {
  const G = S.graniteTotem;

  it('hardens allies near it against damage, for as long as it stands', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    const friend = m.add('warrior', 0, 2, 10);
    const farFriend = m.add('druid', 0, 0, -12);
    const foe = m.add('pyromancer', 1, 0, 6);
    m.ready();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.Q);
    expect(m.summons('graniteTotem').length).toBe(1);
    expect(sha.hero!.cooldown.q).toBeGreaterThan(0);
    m.run(0.5);
    expect(m.sim.damage(friend, 1000, foe, 'test', friend.pos)).toBe(1000 * G.damageTaken);
    expect(m.sim.damage(farFriend, 1000, foe, 'test', farFriend.pos)).toBe(1000);
    // Enemies standing by it get nothing.
    expect(m.sim.damage(foe, 400, sha, 'test', foe.pos)).toBe(400);
    m.run(G.duration + 0.5);
    expect(m.summons('graniteTotem').length).toBe(0);
    expect(m.sim.damage(friend, 1000, foe, 'test', friend.pos)).toBe(1000);
  });

  it('stops helping an ally who walks away from it', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    const friend = m.add('warrior', 0, 2, 10);
    const foe = m.add('pyromancer', 1, 0, -20);
    m.ready();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.Q);
    m.run(0.5);
    m.place(friend, 0, -10);
    m.run(G.linger + 0.2);
    expect(m.sim.damage(friend, 1000, foe, 'test', friend.pos)).toBe(1000);
  });
});

describe('Galeleap', () => {
  const G = S.galeleap;

  it('throws the shaman high and forward', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    m.ready();
    m.tap(sha, BTN.F);
    expect(sha.grounded).toBe(false);
    expect(sha.hero!.cooldown.f).toBeGreaterThan(0);
    let peak = 0;
    let airTicks = 0;
    for (let i = 0; i < 120 && !sha.grounded; i++) {
      m.ticks(1);
      peak = Math.max(peak, sha.pos.y);
      airTicks++;
    }
    expect(peak).toBeGreaterThan(3);
    expect(peak).toBeLessThan(4.5);
    expect(20 - sha.pos.z).toBeCloseTo((G.forward * airTicks) / 60, 0);
  });

  it('goes the way the shaman is moving, and can be steered in the air', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20);
    m.ready();
    m.tap(sha, BTN.F, { moveX: 1 });
    m.run(0.3, [[sha, { moveX: 1 }]]);
    expect(sha.pos.x).toBeGreaterThan(2.5);
    const steered = new Match();
    const sha2 = steered.add('shaman', 0, 0, 20);
    steered.ready();
    steered.tap(sha2, BTN.F);
    steered.run(1.3, [[sha2, { moveZ: -1 }]]); // Pulling back the whole way.
    const plain = new Match();
    const sha3 = plain.add('shaman', 0, 0, 20);
    plain.ready();
    plain.tap(sha3, BTN.F);
    plain.run(1.3);
    expect(sha2.pos.z).toBeGreaterThan(sha3.pos.z + 2);
  });
});

describe('Thunderhead', () => {
  const T = S.thunderhead;

  it('does nothing until the ultimate is charged', () => {
    const { m, sha } = duel(12);
    m.tap(sha, BTN.ULT);
    expect(m.summons('thunderheadTotem').length).toBe(0);
  });

  it('plants a storm totem that strikes enemies near it and quickens allies', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 14);
    const friend = m.add('rogue', 0, 3, 12);
    const foe = m.add('warrior', 1, 0, 2);
    const second = m.add('pyromancer', 1, -4, 3);
    const far = m.add('cleric', 1, 0, -20);
    m.ready();
    m.charge(sha);
    m.look(sha, v3(0, 0, 6));
    m.tap(sha, BTN.ULT);
    expect(sha.hero!.ult).toBeLessThan(0.1);
    const [totem] = m.summons('thunderheadTotem');
    expect(totem).toBeDefined();
    expect(totem!.hp).toBe(T.hp);
    m.run(3.1);
    // First strike after half a beat, then one each beat.
    const strikes = Math.floor((3.1 - T.interval / 2) / T.interval) + 1;
    expect(m.damageTo(foe, 'thunderhead')).toBe(T.damage * strikes);
    expect(m.damageTo(second, 'thunderhead')).toBe(T.damage * strikes);
    expect(m.damageTo(far)).toBe(0);
    // Allies near it move faster.
    m.run(0.6, [[friend, { moveX: -1 }]]);
    expect(m.speed(friend)).toBeGreaterThan(7 * T.allySpeed - 0.2);
    // Its damage does not refill the ultimate.
    expect(sha.hero!.ult).toBeLessThan(2.5);
    m.run(T.duration);
    expect(m.summons('thunderheadTotem').length).toBe(0);
  });

  it('cannot strike through a raised shield', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 14);
    const war = m.add('warrior', 1, 0, 0);
    m.ready();
    m.look(war, v3(0, 1, 6));
    m.hold(war, { buttons: BTN.ALT });
    m.run(0.3);
    m.charge(sha);
    m.look(sha, v3(0, 0, 6));
    m.tap(sha, BTN.ULT);
    m.run(2);
    expect(m.damageTo(war)).toBe(0);
    expect(m.count('barrierHit')).toBeGreaterThan(0);
  });
});
