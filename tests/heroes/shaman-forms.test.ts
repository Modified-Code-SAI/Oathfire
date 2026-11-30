// The shaman's other forms: two more ways to play each of his five buttons.
// The standard kit is tested in shaman.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, COMBAT, MOVE, SHAMAN as S, ticks } from '../../src/sim/data';
import { shaman } from '../../src/sim/heroes/shaman';
import { initPhysics } from '../../src/sim/physics';
import { BTN, type Unit } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { COVER_X } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A shaman on team 0 with the given forms, and a sturdy enemy `distance` ahead of him. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const sha = m.add('shaman', 0, 0, distance, undefined, build);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(sha, foe);
  return { m, sha, foe };
};

/** Hurts these heroes, then waits until healing on them is back to full strength. */
const hurt = (m: Match, by: Unit, wounds: readonly (readonly [Unit, number])[]) => {
  for (const [u, amount] of wounds) m.sim.damage(u, amount, by, 'test', u.pos);
  m.run(COMBAT.underFireWindow + 0.2);
  m.clear();
};

describe('Stormleash', () => {
  const L = S.stormleash;

  it('takes hold of the enemy in front of him and stays on them wherever he looks', () => {
    const { m, sha, foe } = duel({ primary: 1 }, 8);
    const other = m.add('warrior', 1, 6, 4);
    m.run(0.3);
    m.clear();
    m.hold(sha, { buttons: BTN.FIRE });
    const held = seconds(1);
    m.ticks(held);
    const pulses = Math.ceil(held / ticks(L.interval));
    expect(m.count('fire')).toBe(0);
    expect(m.of('channelStart').map((e) => [e.ability, e.target])).toEqual([['stormleash', foe.id]]);
    expect(m.of('arc').length).toBe(pulses);
    expect(m.damageTo(foe, 'stormleash')).toBe(L.damage * pulses);
    // He turns right round. The leash stays on the one it has.
    m.clear();
    m.face(sha, Math.PI, 0);
    m.ticks(held);
    expect(m.damageTo(foe, 'stormleash')).toBe(L.damage * pulses);
    expect(m.damageTo(other)).toBe(0);
    expect(m.count('channelEnd')).toBe(0);
    m.release(sha);
    m.ticks(1);
    expect(m.of('channelEnd').map((e) => e.ability)).toEqual(['stormleash']);
    // For that, it does less each second than his bolts do.
    expect(L.damage / L.interval).toBeLessThan(S.skyfork.damage / S.skyfork.interval);
  });

  it('needs the enemy close to take hold, and lets go when they get away', () => {
    const { m, sha, foe } = duel({ primary: 1 }, L.range + 2);
    m.hold(sha, { buttons: BTN.FIRE });
    m.run(0.5);
    expect(m.count('channelStart')).toBe(0);
    expect(m.damageTo(foe)).toBe(0);
    // Close enough to take hold. Then a little further than that, and it still holds.
    m.place(sha, 0, L.range - 2);
    m.run(0.5);
    expect(m.count('channelStart')).toBe(1);
    m.place(sha, 0, L.range + 2);
    m.clear();
    m.run(0.5);
    expect(m.damageTo(foe, 'stormleash')).toBeGreaterThan(0);
    expect(m.count('channelEnd')).toBe(0);
    m.place(sha, 0, L.breakRange + 3);
    m.clear();
    m.run(0.5);
    expect(m.count('channelEnd')).toBe(1);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('lets go of an enemy who gets behind a wall, and takes the next one in front', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, COVER_X - 6, 0, undefined, { primary: 1 });
    const foe = m.add('warrior', 1, COVER_X - 2, 0);
    const next = m.add('warrior', 1, COVER_X - 6, -7);
    m.ready();
    m.look(sha, foe);
    m.hold(sha, { buttons: BTN.FIRE });
    m.run(0.5);
    expect(m.damageTo(foe, 'stormleash')).toBeGreaterThan(0);
    m.place(foe, COVER_X + 3, 0);
    m.clear();
    m.run(0.5);
    expect(m.count('channelEnd')).toBe(1);
    expect(m.damageTo(foe)).toBe(0);
    m.look(sha, next);
    m.run(0.5);
    expect(m.of('channelStart').map((e) => e.target)).toEqual([next.id]);
    expect(m.damageTo(next, 'stormleash')).toBeGreaterThan(0);
  });

  it('is no faster for letting go and pressing again', () => {
    const { m, sha, foe } = duel({ primary: 1 }, 8);
    const span = seconds(1.2);
    for (let i = 0; i < span; i++) m.ticks(1, i % 2 === 0 ? [[sha, { buttons: BTN.FIRE }]] : []);
    expect(m.damageTo(foe, 'stormleash')).toBeLessThanOrEqual(L.damage * Math.ceil(span / ticks(L.interval)));
  });

  it('is cut off by a stun', () => {
    const { m, sha } = duel({ primary: 1 }, 8);
    m.hold(sha, { buttons: BTN.FIRE });
    m.run(0.3);
    m.clear();
    m.sim.applyStun(sha, 0.5);
    m.flush();
    expect(m.count('channelEnd')).toBe(1);
  });
});

describe('Bolt from the Blue', () => {
  const B = S.boltFromTheBlue;

  it('lands where he aimed a moment later and hits everyone close to that spot', () => {
    const { m, sha, foe } = duel({ primary: 2 }, 20);
    const beside = m.add('rogue', 1, 1.5, 0.5);
    const clear = m.add('rogue', 1, B.radius + 3, 0);
    m.run(0.3);
    m.clear();
    m.look(sha, v3(0, 0, 0));
    m.tap(sha, BTN.FIRE);
    expect(m.count('fire')).toBe(0);
    expect(m.of('strikeCall').map((e) => [e.kind, e.radius, e.delay])).toEqual([['boltFromTheBlue', B.radius, B.delay]]);
    const call = m.of('strikeCall')[0]!;
    expect(Math.hypot(call.pos.x, call.pos.z)).toBeLessThan(0.5);
    m.run(B.delay - 0.1);
    expect(m.count('damage')).toBe(0);
    m.run(0.2);
    expect(m.of('strikeLand').map((e) => [e.kind, e.hits])).toEqual([['boltFromTheBlue', 2]]);
    expect(m.damageTo(foe, 'boltFromTheBlue')).toBe(B.damage);
    expect(m.damageTo(beside, 'boltFromTheBlue')).toBe(B.damage);
    expect(m.damageTo(clear)).toBe(0);
    // One bolt hits harder than one of his standard bolts, and comes less often.
    expect(B.damage).toBeGreaterThan(S.skyfork.damage);
    expect(B.interval).toBeGreaterThan(S.skyfork.interval);
  });

  it('misses an enemy who steps off the spot, and keeps its rhythm', () => {
    const { m, sha, foe } = duel({ primary: 2 }, 20);
    m.look(sha, v3(0, 0, 0));
    m.hold(sha, { buttons: BTN.FIRE });
    m.ticks(1);
    m.place(foe, B.radius + 4, 0);
    m.run(1.7);
    m.release(sha);
    // Called at 0, 0.8 and 1.6 seconds.
    expect(m.count('strikeCall')).toBe(3);
    m.run(B.delay + 0.1);
    expect(m.count('strikeLand')).toBe(3);
    expect(m.damageTo(foe)).toBe(0);
  });
});

describe('Sudden Rain', () => {
  const R = S.suddenRain;

  it('heals him and every ally near him at once, and plants nothing', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, COVER_X - 6, 0, undefined, { alt: 1 });
    const friend = m.add('warrior', 0, COVER_X - 6, 6);
    const far = m.add('warrior', 0, COVER_X - 6, R.radius + 4);
    const hidden = m.add('druid', 0, COVER_X + 2, 0);
    const foe = m.add('pyromancer', 1, -10, -20);
    m.ready();
    hurt(m, foe, [[sha, 1500], [friend, 2000], [far, 2000], [hidden, 1500]]);
    m.tap(sha, BTN.ALT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['suddenRain']);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['suddenRain', 2]]);
    expect(m.healingTo(sha, 'suddenRain')).toBe(R.heal);
    expect(m.healingTo(friend, 'suddenRain')).toBe(R.heal);
    expect(m.healingTo(far)).toBe(0);
    expect(m.healingTo(hidden)).toBe(0); // Behind the wall, out of sight.
    expect(m.count('summon')).toBe(0);
    expect(sha.hero!.cooldown.alt).toBe(ticks(R.cooldown));
    // At once it gives far less than a Wellspring Totem gives over its whole time.
    expect(R.heal).toBeLessThan((S.wellspringTotem.heal * S.wellspringTotem.duration) / S.wellspringTotem.interval / 2);
  });
});

describe('Twin Springs', () => {
  const T = S.twinSprings;

  it('plants two small totems side by side, each healing the allies near it for less', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20, undefined, { alt: 2 });
    const between = m.add('warrior', 0, 0, 10);
    const oneSide = m.add('warrior', 0, T.apart / 2 + 4.5, 10);
    const beyond = m.add('warrior', 0, -T.apart / 2 - T.auraRadius - 3, 10);
    const foe = m.add('pyromancer', 1, 20, -20);
    m.ready();
    hurt(m, foe, [[between, 3500], [oneSide, 3500], [beyond, 3500]]);
    m.look(sha, v3(0, 0, 10.5));
    m.tap(sha, BTN.ALT);
    const totems = m.summons('springTotem');
    expect(totems.length).toBe(2);
    expect(totems.map((t) => Math.round(t.pos.x)).sort((a, b) => a - b)).toEqual([-T.apart / 2, T.apart / 2]);
    for (const t of totems) {
      expect(t.hp).toBe(T.hp);
      expect(t.pos.z).toBeCloseTo(10.5, 0);
      expect(t.pos.y).toBeLessThan(0.1);
    }
    expect(m.of('cast').map((e) => e.ability)).toEqual(['twinSprings']);
    expect(sha.hero!.cooldown.alt).toBe(ticks(T.cooldown));
    m.run(T.duration + 0.3);
    const pulses = T.duration / T.interval;
    // In reach of both, an ally gets both: a little more than one Wellspring Totem gives.
    expect(m.healingTo(between, 'twinSprings')).toBeGreaterThanOrEqual(T.heal * 2 * (pulses - 1));
    expect(m.healingTo(between, 'twinSprings')).toBeLessThanOrEqual(T.heal * 2 * (pulses + 1));
    expect(m.healingTo(oneSide, 'twinSprings')).toBeGreaterThanOrEqual(T.heal * (pulses - 1));
    expect(m.healingTo(oneSide, 'twinSprings')).toBeLessThanOrEqual(T.heal * (pulses + 1));
    expect(m.healingTo(beyond)).toBe(0);
    expect(m.summons('springTotem').length).toBe(0);
    expect(T.heal).toBeLessThan(S.wellspringTotem.heal);
    expect(T.heal * 2).toBeGreaterThan(S.wellspringTotem.heal);
    expect(T.hp).toBeLessThan(S.wellspringTotem.hp);
  });
});

describe('Mire Totem', () => {
  const M = S.mireTotem;

  it('slows the enemies near it, and no one else', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20, undefined, { q: 1 });
    const friend = m.add('warrior', 0, 2, 10);
    const foe = m.add('warrior', 1, 0, 7);
    const far = m.add('warrior', 1, 0, 10 - M.auraRadius - 4);
    m.ready();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.Q);
    expect(m.summons('mireTotem').length).toBe(1);
    expect(m.summons('mireTotem')[0]!.hp).toBe(M.hp);
    expect(sha.hero!.cooldown.q).toBe(ticks(M.cooldown));
    m.run(0.5);
    expect(m.sim.speedFactor(foe)).toBe(M.enemySpeed);
    expect(m.sim.speedFactor(far)).toBe(1);
    expect(m.sim.speedFactor(friend)).toBe(1);
    expect(m.sim.damageTakenFactor(friend)).toBe(1);
    // Out of its reach, the slow soon lifts.
    m.place(foe, 0, -15);
    m.run(M.linger + 0.2);
    expect(m.sim.speedFactor(foe)).toBe(1);
    m.place(foe, 0, 7);
    m.run(M.duration);
    expect(m.summons('mireTotem').length).toBe(0);
    expect(m.sim.speedFactor(foe)).toBe(1);
  });
});

describe('Shudderstone Totem', () => {
  const T = S.shudderstoneTotem;

  it('shudders every two seconds, hurting the enemies near it and throwing them back from it', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20, undefined, { q: 2 });
    const friend = m.add('warrior', 0, 2, 10);
    const foe = m.add('warrior', 1, 0, 7);
    const far = m.add('warrior', 1, 0, 10 - T.auraRadius - 5);
    m.ready();
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.Q);
    const [totem] = m.summons('shudderstoneTotem');
    expect(totem!.hp).toBe(T.hp);
    m.run(T.firstPulse - 0.1);
    expect(m.count('damage')).toBe(0);
    m.run(0.2);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['shudderstoneTotem', 1]]);
    expect(m.damageTo(foe, 'shudderstoneTotem')).toBe(T.damage);
    expect(m.damageTo(far)).toBe(0);
    // Thrown north, away from the totem to his south. The ally beside it stays where they are.
    expect(foe.vel.z).toBeLessThan(-T.knockback * 0.7);
    expect(foe.vel.y).toBeGreaterThan(0);
    expect(m.speed(friend)).toBeLessThan(0.1);
    // He walks back in, and is thrown out again at the next shudder.
    m.run(1);
    m.place(foe, 0, 7);
    m.clear();
    m.run(T.interval - 1 + 0.1);
    expect(m.damageTo(foe, 'shudderstoneTotem')).toBe(T.damage);
    m.run(T.duration);
    expect(m.summons('shudderstoneTotem').length).toBe(0);
  });
});

describe('Squall', () => {
  const Q = S.squall;

  it('throws back the enemies close in front of him, and he stays where he is', () => {
    const { m, sha, foe } = duel({ f: 1 }, 5);
    const behind = m.add('warrior', 1, 0, 9);
    const far = m.add('warrior', 1, 0, 5 - Q.reach - 3);
    m.run(0.3);
    m.clear();
    const from = { x: sha.pos.x, z: sha.pos.z };
    m.tap(sha, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['squall']);
    expect(m.damageTo(foe, 'squall')).toBe(Q.damage);
    expect(foe.vel.z).toBeLessThan(-Q.knockback * 0.8);
    expect(foe.vel.y).toBeGreaterThan(0);
    expect(m.damageTo(behind)).toBe(0);
    expect(m.speed(behind)).toBeLessThan(0.1);
    expect(m.damageTo(far)).toBe(0);
    expect(sha.hero!.cooldown.f).toBe(ticks(Q.cooldown));
    m.run(1);
    expect(Math.hypot(sha.pos.x - from.x, sha.pos.z - from.z)).toBeLessThan(0.05);
    expect(sha.pos.y).toBeLessThan(0.1);
    expect(foe.pos.z).toBeLessThan(-6);
  });

  it('works while he is rooted, and does not blow through a wall', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, COVER_X - 3, 0, undefined, { f: 1 });
    const hidden = m.add('warrior', 1, COVER_X + 3, 0);
    const open = m.add('warrior', 1, COVER_X - 3, -5);
    m.ready();
    m.sim.applyRoot(sha, 3, 'test');
    m.face(sha, -Math.PI / 2, 0);
    m.tap(sha, BTN.F);
    expect(m.damageTo(hidden)).toBe(0);
    m.run(Q.cooldown + 0.1);
    m.face(sha, 0, 0);
    m.sim.applyRoot(sha, 3, 'test');
    m.tap(sha, BTN.F);
    expect(m.damageTo(open, 'squall')).toBe(Q.damage);
  });
});

describe('Cloudstride', () => {
  const C = S.cloudstride;

  it('quickens his feet and lifts his jumps for a few seconds, with no leap', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20, undefined, { f: 2 });
    m.ready();
    m.tap(sha, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['cloudstride']);
    expect(sha.grounded).toBe(true);
    expect(m.sim.speedFactor(sha)).toBe(C.moveSpeed);
    expect(sha.hero!.cooldown.f).toBe(ticks(C.cooldown));
    m.ticks(1);
    expect(sha.hero!.gauge).toBeGreaterThan(0.9);
    m.tap(sha, BTN.JUMP);
    let peak = 0;
    for (let i = 0; i < 120 && !sha.grounded; i++) {
      m.ticks(1);
      peak = Math.max(peak, sha.pos.y);
    }
    const plain = (MOVE.jumpSpeed * MOVE.jumpSpeed) / (2 * MOVE.gravity);
    expect(peak).toBeGreaterThan(plain * C.jump * C.jump - 0.4);
    expect(peak).toBeGreaterThan(plain * 2.5);
    m.run(C.duration);
    expect(m.sim.speedFactor(sha)).toBe(1);
    expect(sha.hero!.gauge).toBe(0);
    m.tap(sha, BTN.JUMP);
    peak = 0;
    for (let i = 0; i < 120 && !sha.grounded; i++) {
      m.ticks(1);
      peak = Math.max(peak, sha.pos.y);
    }
    expect(peak).toBeLessThan(plain + 0.3);
  });
});

describe('Walking Storm', () => {
  const W = S.walkingStorm;

  it('rides on him: lightning strikes the enemies near him wherever he goes', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 14, undefined, { ult: 1 });
    const friend = m.add('rogue', 0, 3, 14);
    const foe = m.add('warrior', 1, 0, 8);
    const later = m.add('warrior', 1, -18, -14);
    m.ready();
    m.charge(sha);
    m.tap(sha, BTN.ULT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['walkingStorm']);
    expect(m.count('summon')).toBe(0);
    expect(sha.hero!.ult).toBeLessThan(0.1);
    expect(sha.hero!.ultLocked).toBe(true);
    m.run(3.1);
    // First strike after half a beat, then one each beat.
    const strikes = Math.floor((3.1 - W.interval / 2) / W.interval) + 1;
    expect(m.damageTo(foe, 'walkingStorm')).toBe(W.damage * strikes);
    expect(m.damageTo(later)).toBe(0);
    expect(m.of('arc').every((e) => e.unit === sha.id)).toBe(true);
    // He and the ally beside him run faster.
    expect(m.sim.speedFactor(sha)).toBe(W.allySpeed);
    expect(m.sim.speedFactor(friend)).toBe(W.allySpeed);
    expect(sha.hero!.gauge).toBeGreaterThan(0.5);
    // He goes somewhere else. The storm goes with him.
    m.place(sha, -18, -8);
    m.clear();
    m.run(1.5);
    expect(m.damageTo(later, 'walkingStorm')).toBeGreaterThanOrEqual(W.damage);
    expect(m.damageTo(foe)).toBe(0);
    m.run(W.duration);
    expect(sha.hero!.ultLocked).toBe(false);
    expect(sha.hero!.gauge).toBe(0);
    m.clear();
    m.run(1.5);
    expect(m.count('damage')).toBe(0);
    // Its own damage does not refill the ultimate, and nor does time while the storm lasts:
    // all there is came from the six seconds or so since it ended.
    expect(sha.hero!.ult).toBeLessThan((100 / S.ultPassiveFillTime) * 6.5);
    // It reaches less far and hits less hard than the totem does.
    expect(W.auraRadius).toBeLessThan(S.thunderhead.auraRadius);
    expect(W.damage).toBeLessThan(S.thunderhead.damage);
  });

  it('dies with him', () => {
    const { m, sha, foe } = duel({ ult: 1 }, 6);
    m.charge(sha);
    m.tap(sha, BTN.ULT);
    m.run(1);
    m.sim.damage(sha, 99999, foe, 'test', sha.pos);
    m.clear();
    m.run(2);
    expect(sha.alive).toBe(false);
    expect(m.damageTo(foe)).toBe(0);
    expect(sha.hero!.ultLocked).toBe(false);
  });
});

describe('Deepwell Totem', () => {
  const D = S.deepwellTotem;

  it('heals the allies near it strongly and washes slows and poison off them', () => {
    const m = new Match();
    const sha = m.add('shaman', 0, 0, 20, undefined, { ult: 2 });
    const friend = m.add('warrior', 0, 2, 10);
    const farFriend = m.add('warrior', 0, 0, 10 - D.auraRadius - 5);
    const foe = m.add('pyromancer', 1, 20, -20);
    m.ready();
    hurt(m, foe, [[friend, 4400], [farFriend, 3000]]);
    m.sim.addEffect(friend, 'slow', foe, 'test', 20, 0.5);
    m.sim.addEffect(friend, 'dot', foe, 'testPoison', 20, 10, 0.5);
    m.sim.addEffect(farFriend, 'slow', foe, 'test', 20, 0.5);
    m.sim.applyRoot(friend, 3, 'test');
    m.clear();
    m.charge(sha);
    m.look(sha, v3(0, 0, 10));
    m.tap(sha, BTN.ULT);
    expect(sha.hero!.ult).toBeLessThan(0.1);
    const [totem] = m.summons('deepwellTotem');
    expect(totem!.hp).toBe(D.hp);
    m.run(1.1);
    expect(m.sim.hasEffect(friend, 'slow')).toBe(false);
    expect(m.sim.hasEffect(friend, 'dot')).toBe(false);
    // A root is not washed off.
    expect(m.sim.isFrozen(friend)).toBe(true);
    expect(m.sim.hasEffect(farFriend, 'slow')).toBe(true);
    m.run(D.duration);
    const pulses = D.duration / D.interval;
    expect(m.healingTo(friend, 'deepwellTotem')).toBeGreaterThanOrEqual(D.heal * (pulses - 1));
    expect(m.healingTo(friend, 'deepwellTotem')).toBeLessThanOrEqual(D.heal * (pulses + 1));
    expect(m.healingTo(farFriend)).toBe(0);
    expect(m.summons('deepwellTotem').length).toBe(0);
    // Its own healing does not refill the ultimate.
    expect(sha.hero!.ult).toBeLessThan((100 / S.ultPassiveFillTime) * (D.duration + 2));
    expect(D.heal).toBeGreaterThan(S.wellspringTotem.heal);
  });
});

describe('His waits', () => {
  it('follow the form on each button', () => {
    const waits = shaman.cooldownsFor!({ primary: 0, alt: 1, q: 2, f: 2, ult: 0 });
    expect(waits).toEqual({ alt: S.suddenRain.cooldown, q: S.shudderstoneTotem.cooldown, f: S.cloudstride.cooldown });
  });
});
