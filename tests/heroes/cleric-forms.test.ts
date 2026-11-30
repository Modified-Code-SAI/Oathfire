// The cleric's other forms: two more ways to play each of her five buttons.
// The standard kit is tested in cleric.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, CLERIC as C, COMBAT, ticks } from '../../src/sim/data';
import { cleric } from '../../src/sim/heroes/cleric';
import { initPhysics } from '../../src/sim/physics';
import { BTN, type Unit } from '../../src/sim/types';
import { COVER_X } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A cleric on team 0 with the given forms, a friend 8 m ahead of her and an enemy 20 m ahead. */
const ward = (build: Partial<Build>) => {
  const m = new Match();
  const cle = m.add('cleric', 0, 0, 20, undefined, build);
  const friend = m.add('warrior', 0, 0, 12);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(cle, friend);
  return { m, cle, friend, foe };
};

/** Hurts these heroes, then waits until healing on them is back to full strength. */
const hurt = (m: Match, by: Unit, wounds: readonly (readonly [Unit, number])[]) => {
  for (const [u, amount] of wounds) m.sim.damage(u, amount, by, 'test', u.pos);
  m.run(COMBAT.underFireWindow + 0.2);
  m.clear();
};

describe('Reproach', () => {
  const R = C.reproach;

  it('pours a steady beam into the first enemy in its way, and into no one behind', () => {
    const { m, cle, friend, foe } = ward({ primary: 1 });
    m.place(friend, 8, 20);
    const behind = m.add('warrior', 1, 0, -4);
    m.run(0.3);
    m.clear();
    m.look(cle, foe);
    const held = seconds(1.2);
    m.ticks(held, [[cle, { buttons: BTN.FIRE }]]);
    const pulses = Math.ceil(held / ticks(R.interval));
    expect(m.count('fire')).toBe(0);
    expect(m.of('channelStart').map((e) => e.ability)).toEqual(['reproach']);
    expect(m.count('channelEnd')).toBe(0);
    expect(m.of('ray').length).toBe(pulses);
    expect(m.damageTo(foe, 'reproach')).toBe(R.damage * pulses);
    expect(m.damageTo(behind)).toBe(0);
    m.ticks(1);
    expect(m.of('channelEnd').map((e) => e.ability)).toEqual(['reproach']);
    // Held on a target it does a little more each second than her bolts do.
    expect(R.damage / R.interval).toBeLessThan((C.rebuke.damage / C.rebuke.interval) * 1.1);
    expect(R.damage / R.interval).toBeGreaterThan((C.rebuke.damage / C.rebuke.interval) * 0.85);
  });

  it('is no faster for letting go and pressing again', () => {
    const { m, cle, foe } = ward({ primary: 1 });
    m.look(cle, foe);
    const span = seconds(1.2);
    for (let i = 0; i < span; i++) m.ticks(1, i % 2 === 0 ? [[cle, { buttons: BTN.FIRE }]] : []);
    expect(m.damageTo(foe, 'reproach')).toBeLessThanOrEqual(R.damage * Math.ceil(span / ticks(R.interval)));
  });

  it('reaches only so far', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 25, undefined, { primary: 1 });
    const foe = m.add('warrior', 1, 0, 25 - R.range - 3);
    m.ready();
    m.look(cle, foe);
    m.run(0.5, [[cle, { buttons: BTN.FIRE }]]);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('ray').every((e) => e.hits === 0)).toBe(true);
  });

  it('is cut off by a stun, and starts again when the button is still held', () => {
    const { m, cle, foe } = ward({ primary: 1 });
    m.look(cle, foe);
    m.hold(cle, { buttons: BTN.FIRE });
    m.run(0.3);
    m.clear();
    m.sim.applyStun(cle, 0.5);
    m.flush();
    expect(m.count('channelEnd')).toBe(1);
    m.run(0.4);
    expect(m.count('ray')).toBe(0);
    m.run(0.4);
    expect(m.count('channelStart')).toBe(1);
    expect(m.count('ray')).toBeGreaterThan(0);
  });
});

describe('Tithing Light', () => {
  const T = C.tithingLight;

  it('hits less hard than her bolts, and each hit mends the most hurt ally near her', () => {
    const { m, cle, friend, foe } = ward({ primary: 2 });
    const scratched = m.add('druid', 0, 4, 20);
    const farAndWorse = m.add('druid', 0, 20, 20 + T.mendRange);
    m.run(0.3);
    hurt(m, foe, [[friend, 2000], [scratched, 200], [farAndWorse, 2000]]);
    m.look(cle, foe);
    m.tap(cle, BTN.FIRE);
    m.run(0.5);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['tithe']);
    expect(m.damageTo(foe, 'tithingLight')).toBe(T.damage);
    expect(m.healingTo(friend, 'tithingLight')).toBe(T.mend);
    expect(m.healingTo(scratched)).toBe(0);
    expect(m.healingTo(farAndWorse)).toBe(0);
    expect(T.damage).toBeLessThan(C.rebuke.damage);
  });

  it('mends her when she is the one most hurt', () => {
    const { m, cle, friend, foe } = ward({ primary: 2 });
    hurt(m, foe, [[friend, 200], [cle, 1500]]);
    m.look(cle, foe);
    m.tap(cle, BTN.FIRE);
    m.run(0.5);
    expect(m.healingTo(cle, 'tithingLight')).toBe(T.mend);
    expect(m.healingTo(friend)).toBe(0);
  });

  it('mends no one when the bolt misses', () => {
    const { m, cle, friend, foe } = ward({ primary: 2 });
    hurt(m, foe, [[friend, 2000]]);
    m.face(cle, Math.PI / 2, 0.3);
    m.tap(cle, BTN.FIRE);
    m.run(1.5);
    expect(m.count('fire')).toBe(1);
    expect(m.count('heal')).toBe(0);
  });
});

describe('Passing Grace', () => {
  const P = C.passingGrace;

  it('heals the ally she aims at, then passes on to the nearest two, weaker each time', () => {
    const { m, cle, friend, foe } = ward({ alt: 1 });
    const second = m.add('druid', 0, 4, 12);
    const third = m.add('druid', 0, 8, 12);
    const fourth = m.add('druid', 0, 12, 14);
    m.run(0.3);
    hurt(m, foe, [[friend, 2000], [second, 1500], [third, 1500], [fourth, 1500], [cle, 1500]]);
    m.look(cle, friend);
    m.tap(cle, BTN.ALT);
    const pass = Math.round(P.heal * P.hopShare);
    const last = Math.round(P.heal * P.hopShare * P.hopShare);
    expect(m.healingTo(friend, 'passingGrace')).toBe(P.heal);
    expect(m.healingTo(second, 'passingGrace')).toBe(pass);
    expect(m.healingTo(third, 'passingGrace')).toBe(last);
    expect(m.healingTo(fourth)).toBe(0);
    expect(m.healingTo(cle)).toBe(0);
    expect(m.of('arc').map((e) => e.ability)).toEqual(['passingGrace', 'passingGrace']);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['passingGrace', friend.id]]);
    // One ally gets less than Mending Light gives; three together get more.
    expect(P.heal).toBeLessThan(C.mendingLight.heal);
    expect(P.heal + pass + last).toBeGreaterThan(C.mendingLight.heal);
  });

  it('passes to her when she is the nearest, and stops when no one is close enough', () => {
    const { m, cle, friend, foe } = ward({ alt: 1 });
    const far = m.add('druid', 0, 0, 12 - P.hopRange - 9);
    m.run(0.3);
    hurt(m, foe, [[friend, 2000], [cle, 1500], [far, 1500]]);
    m.look(cle, friend);
    m.tap(cle, BTN.ALT);
    expect(m.healingTo(friend, 'passingGrace')).toBe(P.heal);
    expect(m.healingTo(cle, 'passingGrace')).toBe(Math.round(P.heal * P.hopShare));
    expect(m.healingTo(far)).toBe(0);
    expect(m.count('arc')).toBe(1);
  });

  it('held down, heals again each time it is ready, and spends nothing with no ally in view', () => {
    const { m, cle, friend, foe } = ward({ alt: 1 });
    hurt(m, foe, [[friend, 3000]]);
    m.face(cle, Math.PI, 0);
    m.run(0.5, [[cle, { buttons: BTN.ALT }]]);
    expect(m.count('heal')).toBe(0);
    expect(cle.hero!.cooldown.alt).toBe(0);
    m.look(cle, friend);
    m.run(P.cooldown * 2 + 0.2, [[cle, { buttons: BTN.ALT }]]);
    expect(m.healingTo(friend, 'passingGrace')).toBe(P.heal * 3);
  });
});

describe('Kept Flame', () => {
  const K = C.keptFlame;

  it('mends the ally she aims at steadily for several seconds, and nothing at once', () => {
    const { m, cle, friend, foe } = ward({ alt: 2 });
    hurt(m, foe, [[friend, 3000]]);
    m.tap(cle, BTN.ALT);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['keptFlame', friend.id]]);
    expect(m.count('heal')).toBe(0);
    expect(cle.hero!.cooldown.alt).toBe(ticks(K.cooldown));
    m.run(K.duration + 0.2);
    const whole = K.mend * (K.duration / K.mendInterval);
    expect(m.healingTo(friend, 'keptFlame')).toBe(whole);
    // Over its whole length it mends more than two Mending Lights, which is what she could cast in the wait.
    expect(whole).toBeGreaterThan(C.mendingLight.heal * (K.cooldown / C.mendingLight.cooldown));
  });

  it('renews on the same ally and does not double up', () => {
    const { m, cle, friend, foe } = ward({ alt: 2 });
    hurt(m, foe, [[friend, 3500]]);
    m.run(K.cooldown + 0.2, [[cle, { buttons: BTN.ALT }]]);
    expect(m.count('cast')).toBe(2);
    expect(friend.effects.filter((e) => e.kind === 'hot' && e.ability === 'keptFlame').length).toBe(1);
    m.clear();
    m.run(1);
    expect(m.healingTo(friend, 'keptFlame')).toBe(K.mend * 2);
  });

  it('can keep two allies mending at once', () => {
    const { m, cle, friend, foe } = ward({ alt: 2 });
    const other = m.add('druid', 0, 8, 12);
    m.run(0.3);
    hurt(m, foe, [[friend, 3500], [other, 1500]]);
    m.look(cle, friend);
    m.tap(cle, BTN.ALT);
    m.run(K.cooldown);
    m.look(cle, other);
    m.tap(cle, BTN.ALT);
    m.clear();
    m.run(1.2);
    expect(m.healingTo(friend, 'keptFlame')).toBeGreaterThan(0);
    expect(m.healingTo(other, 'keptFlame')).toBeGreaterThan(0);
  });
});

describe('Carried Vigil', () => {
  const V = C.carriedVigil;

  it('goes with the ally she aims at and heals everyone who stays inside it', () => {
    const { m, cle, friend, foe } = ward({ q: 1 });
    const beside = m.add('druid', 0, 2, 12);
    m.run(0.3);
    hurt(m, foe, [[friend, 3000], [beside, 1500], [cle, 1500]]);
    m.look(cle, friend);
    m.tap(cle, BTN.Q);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['carriedVigil', friend.id]]);
    expect(m.of('zone').map((e) => e.kind)).toEqual(['carriedVigil']);
    const circle = m.sim.zones.find((z) => z.kind === 'carriedVigil')!;
    expect(circle.radius).toBe(V.radius);
    // The bearer walks 12 m east. The circle goes too, and leaves the druid behind.
    m.run(2, [[friend, { moveX: 1 }]]);
    expect(friend.pos.x).toBeGreaterThan(8);
    expect(Math.hypot(circle.pos.x - friend.pos.x, circle.pos.z - friend.pos.z)).toBeLessThan(0.2);
    m.run(V.duration - 2 + 0.2);
    expect(m.healingTo(friend, 'carriedVigil')).toBe(V.heal * (V.duration / V.interval));
    expect(m.healingTo(beside, 'carriedVigil')).toBeGreaterThan(0);
    expect(m.healingTo(beside, 'carriedVigil')).toBeLessThan(V.heal * 4);
    expect(m.healingTo(cle)).toBe(0);
    expect(m.sim.zones.length).toBe(0);
    expect(V.radius).toBeLessThan(C.vigil.radius);
  });

  it('goes with her when there is no ally to aim at', () => {
    const { m, cle, friend, foe } = ward({ q: 1 });
    hurt(m, foe, [[cle, 1500], [friend, 2000]]);
    m.face(cle, Math.PI, 0);
    m.tap(cle, BTN.Q);
    expect(m.of('cast')[0]!.target).toBe(cle.id);
    m.run(1.5, [[cle, { moveZ: 1 }]]);
    const circle = m.sim.zones.find((z) => z.kind === 'carriedVigil')!;
    expect(Math.hypot(circle.pos.x - cle.pos.x, circle.pos.z - cle.pos.z)).toBeLessThan(0.2);
    // It pulses as it appears and every half second after.
    expect(m.healingTo(cle, 'carriedVigil')).toBe(V.heal * 4);
    expect(m.healingTo(friend)).toBe(0);
  });

  it('stays where its bearer fell', () => {
    const { m, cle, friend, foe } = ward({ q: 1 });
    m.tap(cle, BTN.Q);
    const circle = m.sim.zones.find((z) => z.kind === 'carriedVigil')!;
    const at = { x: friend.pos.x, z: friend.pos.z };
    m.sim.damage(friend, 99999, foe, 'test', friend.pos);
    m.run(1);
    expect(friend.alive).toBe(false);
    expect(circle.pos.x).toBeCloseTo(at.x, 1);
    expect(circle.pos.z).toBeCloseTo(at.z, 1);
  });
});

describe('Arresting Light', () => {
  const A = C.arrestingLight;

  it('marks a circle, and a moment later hurts and holds the enemies still in it', () => {
    const { m, cle, friend, foe } = ward({ q: 2 });
    m.place(friend, 1, 1);
    const edge = m.add('warrior', 1, A.radius + 3, 0);
    const leaver = m.add('warrior', 1, -3, 0);
    m.run(0.3);
    hurt(m, foe, [[friend, 2000]]);
    m.look(cle, { x: 0, y: 0, z: 0 });
    m.tap(cle, BTN.Q);
    expect(m.of('strikeCall').map((e) => [e.kind, e.radius, e.delay])).toEqual([['arrestingLight', A.radius, A.delay]]);
    expect(m.count('damage')).toBe(0);
    expect(cle.hero!.cooldown.q).toBe(ticks(A.cooldown));
    // Team 1 faces south, so its right hand is to the west: the leaver walks out of the circle.
    m.run(A.delay + 0.1, [[leaver, { moveX: 1 }]]);
    expect(leaver.pos.x).toBeLessThan(-A.radius - 1);
    expect(m.of('strikeLand').map((e) => [e.kind, e.hits])).toEqual([['arrestingLight', 1]]);
    expect(m.damageTo(foe, 'arrestingLight')).toBe(A.damage);
    expect(m.sim.isFrozen(foe)).toBe(true);
    expect(m.of('frozen').map((e) => [e.unit, e.ability])).toEqual([[foe.id, 'arrestingLight']]);
    expect(m.sim.isFrozen(edge)).toBe(false);
    expect(m.sim.isFrozen(leaver)).toBe(false);
    expect(m.damageTo(leaver)).toBe(0);
    // No healing in this form.
    expect(m.count('heal')).toBe(0);
    m.run(A.rootDuration);
    expect(m.sim.isFrozen(foe)).toBe(false);
  });
});

describe('Spoken Vow', () => {
  const S = C.spokenVow;

  it('shields the ally she aims at from where she stands', () => {
    const { m, cle, friend } = ward({ f: 1 });
    const from = { x: cle.pos.x, z: cle.pos.z };
    m.tap(cle, BTN.F);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['spokenVow', friend.id]]);
    expect(friend.shield).toBe(S.allyShield);
    expect(cle.shield).toBe(0);
    expect(cle.hero!.dash).toBeNull();
    expect(cle.hero!.cooldown.f).toBe(ticks(S.cooldown));
    m.run(0.5);
    expect(Math.hypot(cle.pos.x - from.x, cle.pos.z - from.z)).toBeLessThan(0.05);
    m.run(S.shieldDuration);
    expect(friend.shield).toBe(0);
    // Staying put earns a bigger shield for the ally than flying over does, and none for her.
    expect(S.allyShield).toBeGreaterThan(C.wingedVow.allyShield);
    expect(S.allyShield).toBeLessThan(C.wingedVow.allyShield + C.wingedVow.selfShield);
  });

  it('shields her, for less, when there is no ally to aim at', () => {
    const { m, cle, friend } = ward({ f: 1 });
    m.face(cle, Math.PI, 0);
    m.tap(cle, BTN.F);
    expect(cle.shield).toBe(S.selfShield);
    expect(friend.shield).toBe(0);
    expect(S.selfShield).toBeLessThan(S.allyShield);
  });

  it('works while she is rooted', () => {
    const { m, cle, friend } = ward({ f: 1 });
    m.sim.applyRoot(cle, 3, 'test');
    m.tap(cle, BTN.F);
    expect(friend.shield).toBe(S.allyShield);
  });
});

describe('Lone Wing', () => {
  const L = C.loneWing;

  it('flies her the way she looks with no ally to fly to, and lands her with a small shield', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 20, undefined, { f: 2 });
    m.ready();
    m.face(cle, 0, 0);
    m.tap(cle, BTN.F);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['loneWing', null]]);
    expect(cle.hero!.dash?.ability).toBe('loneWing');
    expect(cle.shield).toBe(0);
    m.run(L.duration + 0.1);
    expect(cle.hero!.dash).toBeNull();
    expect(20 - cle.pos.z).toBeGreaterThan(L.speed * L.duration - 1.5);
    expect(20 - cle.pos.z).toBeLessThan(L.speed * L.duration + 1.5);
    expect(cle.shield).toBe(L.selfShield);
  });

  it('climbs when she looks up', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 20, undefined, { f: 2 });
    m.ready();
    m.face(cle, 0, 0.6);
    m.tap(cle, BTN.F);
    m.run(L.duration - 0.05);
    expect(cle.pos.y).toBeGreaterThan(L.speed * L.duration * Math.sin(0.6) - 1.5);
  });

  it('does not ignore an ally, it simply does not need one', () => {
    const { m, cle, friend } = ward({ f: 2 });
    m.tap(cle, BTN.F);
    m.run(L.duration + 0.1);
    expect(friend.shield).toBe(0);
    expect(cle.shield).toBe(L.selfShield);
  });

  it('waits out a root', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 20, undefined, { f: 2 });
    m.ready();
    m.sim.applyRoot(cle, 1, 'test');
    m.tap(cle, BTN.F);
    expect(cle.hero!.dash).toBeNull();
    expect(cle.hero!.cooldown.f).toBe(0);
  });
});

describe('Dirge of Dusk', () => {
  const X = C.dirgeOfDusk;

  it('strikes and slows every enemy she can see, and does nothing for her allies', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, COVER_X - 6, 0, undefined, { ult: 1 });
    const friend = m.add('warrior', 0, COVER_X - 6, 6);
    const near = m.add('warrior', 1, COVER_X - 6, -10);
    const side = m.add('warrior', 1, -10, 8);
    const hidden = m.add('warrior', 1, COVER_X + 3, 0);
    m.ready();
    hurt(m, near, [[friend, 2000], [cle, 1000]]);
    m.tap(cle, BTN.ULT);
    expect(m.count('burst')).toBe(0);
    m.ticks(1);
    m.charge(cle);
    m.tap(cle, BTN.ULT);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['dirgeOfDusk', 2]]);
    expect(cle.hero!.ult).toBeLessThan(0.1);
    for (const foe of [near, side]) {
      expect(m.damageTo(foe, 'dirgeOfDusk')).toBe(X.damage);
      expect(m.sim.speedFactor(foe)).toBe(X.enemySpeed);
    }
    expect(m.damageTo(hidden)).toBe(0); // Behind the wall, out of sight.
    expect(m.count('heal')).toBe(0);
    m.run(X.enemyDuration + 0.1);
    expect(m.sim.speedFactor(near)).toBe(1);
    // Its own damage does not refill the ultimate.
    expect(cle.hero!.ult).toBeLessThan(2.5);
  });
});

describe('Anoint', () => {
  const A = C.anoint;

  it('gives one ally strong mending, a tougher hide and quicker feet for a while', () => {
    const { m, cle, friend, foe } = ward({ ult: 2 });
    hurt(m, foe, [[friend, 4400], [cle, 1500]]);
    m.charge(cle);
    m.tap(cle, BTN.ULT);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['anoint', friend.id]]);
    expect(cle.hero!.ult).toBeLessThan(0.1);
    expect(m.sim.speedFactor(friend)).toBe(A.moveSpeed);
    expect(m.sim.damageTakenFactor(friend)).toBe(A.damageTaken);
    expect(m.sim.speedFactor(cle)).toBe(1);
    m.run(A.duration + 0.2);
    expect(m.healingTo(friend, 'anoint')).toBe(A.mend * (A.duration / A.mendInterval));
    expect(m.healingTo(cle)).toBe(0);
    expect(m.sim.speedFactor(friend)).toBe(1);
    expect(m.sim.damageTakenFactor(friend)).toBe(1);
    // Its own healing does not refill the ultimate: only the slow fill of time has.
    expect(cle.hero!.ult).toBeLessThan((100 / C.ultPassiveFillTime) * (A.duration + 0.5));
  });

  it('falls on her when there is no ally to aim at', () => {
    const { m, cle, friend } = ward({ ult: 2 });
    m.face(cle, Math.PI, 0);
    m.charge(cle);
    m.tap(cle, BTN.ULT);
    expect(m.of('cast')[0]!.target).toBe(cle.id);
    expect(m.sim.speedFactor(cle)).toBe(A.moveSpeed);
    expect(m.sim.damageTakenFactor(cle)).toBe(A.damageTaken);
    expect(m.sim.speedFactor(friend)).toBe(1);
  });
});

describe('Her waits', () => {
  it('follow the form on each button', () => {
    const waits = cleric.cooldownsFor!({ primary: 0, alt: 2, q: 2, f: 1, ult: 0 });
    expect(waits).toEqual({ alt: C.keptFlame.cooldown, q: C.arrestingLight.cooldown, f: C.spokenVow.cooldown });
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 20, undefined, { alt: 2, f: 1 });
    const friend = m.add('warrior', 0, 0, 12);
    m.ready();
    m.look(cle, friend);
    m.tap(cle, BTN.ALT | BTN.F);
    expect(cle.hero!.cooldown.alt).toBe(ticks(C.keptFlame.cooldown));
    expect(cle.hero!.cooldown.f).toBe(ticks(C.spokenVow.cooldown));
  });
});
