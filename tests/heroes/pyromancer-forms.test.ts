// The pyromancer's other forms: one more way to play each of her five buttons.
// Her standard right mouse, Kilnbreath, is tested here too, beside the lances it shares the button with.
// The other standard forms are tested in tests/sim.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, PYROMANCER as P } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { COVER_X, LEDGE } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A pyromancer on team 0 with the given forms, and a sturdy enemy to aim at. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const me = m.add('pyromancer', 0, 0, distance, undefined, build);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(me, foe);
  return { m, me, foe };
};

/** Runs until an event of this type turns up, or the time is spent. */
const until = (m: Match, type: Parameters<Match['count']>[0], limit = 3): void => {
  for (let i = 0; i < seconds(limit) && m.count(type) === 0; i++) m.ticks(1);
};

describe('Spark Fan', () => {
  const S = P.sparkFan;

  it('throws three bolts at once, and all three land on someone close', () => {
    const { m, me, foe } = duel({ primary: 1 }, 4);
    m.tap(me, BTN.FIRE);
    m.run(0.4);
    expect(m.of('fire').filter((e) => e.ability === 'sparkFan').length).toBe(S.count);
    expect(m.damageTo(foe, 'sparkFan')).toBe(S.directDamage * S.count);
    // Up close that is more than the standard bolt, which is the point of it.
    expect(S.directDamage * S.count).toBeGreaterThan(P.cinderBolt.directDamage);
  });

  it('fans out: at range only the middle bolt finds its target', () => {
    const { m, me, foe } = duel({ primary: 1 }, 20);
    m.tap(me, BTN.FIRE);
    m.run(0.6);
    expect(m.damageTo(foe)).toBe(S.directDamage);
    expect(S.directDamage).toBeLessThan(P.cinderBolt.directDamage);
  });

  it('burns out well short of where the standard bolt reaches', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 28, undefined, { primary: 1 });
    const other = m.add('pyromancer', 0, 3, 28);
    const foe = m.add('warrior', 1, 0, -18);
    m.ready();
    m.look(me, foe);
    m.look(other, foe);
    m.tap(me, BTN.FIRE);
    m.run(1.2);
    expect(m.damageTo(foe)).toBe(0);
    m.tap(other, BTN.FIRE);
    m.run(1.2);
    expect(m.damageTo(foe, 'cinderBolt')).toBe(P.cinderBolt.directDamage);
  });

  it('keeps its own rhythm', () => {
    const { m, me } = duel({ primary: 1 }, 20);
    m.run(1.2, [[me, { buttons: BTN.FIRE }]]);
    // Volleys at 0, 0.55 and 1.1 seconds.
    expect(m.count('fire')).toBe(S.count * 3);
  });
});

describe('Kilnbreath', () => {
  const K = P.kilnbreath;
  /** Pulses of flame in a full store of fuel. */
  const pulses = Math.floor(seconds(K.maxDuration) / seconds(K.interval));

  it('pours flame for as long as right mouse is held, until its fuel is gone, with no charging', () => {
    const { m, me, foe } = duel({}, 6);
    m.hold(me, { buttons: BTN.ALT });
    m.ticks(1);
    // It bites on the very first tick.
    expect(m.damageTo(foe, 'kilnbreath')).toBe(K.damage);
    expect(m.count('chargeStart')).toBe(0);
    m.run(K.maxDuration + 0.5);
    expect(m.of('ray').length).toBe(pulses);
    expect(m.damageTo(foe, 'kilnbreath')).toBe(pulses * K.damage);
    expect(m.of('channelStart').map((e) => e.ability)).toEqual(['kilnbreath']);
    expect(m.of('channelEnd').map((e) => e.ability)).toEqual(['kilnbreath']);
    // Still holding the button after emptying does not stutter-fire until pressed again.
    m.run(K.refillPause + 1);
    expect(m.of('ray').length).toBe(pulses);
  });

  it('has no cooldown when run dry and can be used again as soon as charge returns in the meter', () => {
    const { m, me } = duel({}, 6);
    m.hold(me, { buttons: BTN.ALT });
    until(m, 'channelEnd', K.maxDuration + 1);
    m.release(me);
    expect(me.hero!.cooldown.alt).toBe(0);
    expect(me.hero!.gauge).toBeLessThan(0.05);
    // Still empty during refillPause, so it cannot light yet.
    m.run(K.refillPause - 0.1);
    expect(me.hero!.gauge).toBeLessThan(0.05);
    // Once charge starts coming back, it can be used immediately without waiting for a full meter.
    m.run(0.6);
    expect(me.hero!.gauge).toBeGreaterThan(0.05);
    expect(me.hero!.gauge).toBeLessThan(0.5);
    m.hold(me, { buttons: BTN.ALT });
    m.run(0.3);
    m.release(me);
    expect(m.count('channelStart')).toBe(2);
    expect(me.hero!.cooldown.alt).toBe(0);
    // Letting it refill completely puts the meter away and restores a full store.
    m.run(K.refillPause + K.maxDuration / K.refillRate + 0.5);
    expect(me.hero!.gauge).toBe(0);
    m.clear();
    m.hold(me, { buttons: BTN.ALT });
    m.run(K.maxDuration + 0.5);
    expect(m.of('ray').length).toBe(pulses);
  });

  it('gets its fuel back by itself when let go before it runs dry, after a short pause', () => {
    const { m, me } = duel({}, 6);
    m.run(1, [[me, { buttons: BTN.ALT }]]);
    m.ticks(1);
    expect(m.count('channelEnd')).toBe(1);
    // No wait: it could be lit again at once with what is left.
    expect(me.hero!.cooldown.alt).toBe(0);
    const left = 1 - 1 / K.maxDuration;
    expect(me.hero!.gauge).toBeCloseTo(left, 2);
    m.run(K.refillPause - 0.1);
    expect(me.hero!.gauge).toBeCloseTo(left, 2);
    m.run(1.1);
    expect(me.hero!.gauge).toBeCloseTo(left + K.refillRate / K.maxDuration, 1);
    m.run(K.maxDuration / K.refillRate);
    expect(me.hero!.gauge).toBe(0);
  });

  it('burns no faster for letting go and pressing again', () => {
    const { m, me, foe } = duel({}, 6);
    for (let i = 0; i < 30; i++) {
      m.tap(me, BTN.ALT);
      m.ticks(1);
    }
    // A second of tapping is worth no more than a second of holding.
    expect(m.of('ray').length).toBeLessThanOrEqual(Math.ceil(1 / K.interval));
    expect(m.damageTo(foe, 'kilnbreath')).toBeLessThanOrEqual(Math.ceil(1 / K.interval) * K.damage);
  });

  it('burns everyone inside the widening flame, and no one off to the side or beyond its reach', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 12);
    const near = m.add('warrior', 1, 0, 8);
    // Nine metres off and a good step to one side: inside the flame, which is wide by then.
    const wide = m.add('templar', 1, 1.2, 3);
    // Six metres off and four to the side: well clear of it.
    const beside = m.add('cleric', 1, 4, 6);
    const far = m.add('cleric', 1, 0, 12 - K.range - 3);
    const friend = m.add('druid', 0, 0.5, 9);
    m.ready();
    m.look(me, { x: 0, y: 1, z: 0 });
    m.run(0.35, [[me, { buttons: BTN.ALT }]]);
    expect(m.damageTo(near, 'kilnbreath')).toBe(K.damage * 4);
    expect(m.damageTo(wide, 'kilnbreath')).toBe(K.damage * 4);
    expect(m.damageTo(beside)).toBe(0);
    expect(m.damageTo(far)).toBe(0);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.of('ray')[0]!.hits).toBe(2);
  });

  it('stops at a wall, and does not burn whoever is behind it', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, COVER_X - 4, 0);
    const hidden = m.add('warrior', 1, COVER_X + 2, 0.5);
    m.ready();
    m.look(me, hidden);
    m.run(0.5, [[me, { buttons: BTN.ALT }]]);
    expect(m.count('ray')).toBeGreaterThan(3);
    expect(m.damageTo(hidden)).toBe(0);
    // The flame ends on the wall.
    expect(m.of('ray')[0]!.to.x).toBeLessThan(COVER_X);
  });

  it('leaves no hand free for bolts, and slows the walk a little', () => {
    const { m, me } = duel({}, 6);
    m.run(1, [[me, { buttons: BTN.ALT | BTN.FIRE, moveX: 1 }]]);
    expect(m.count('fire')).toBe(0);
    expect(m.speed(me)).toBeCloseTo(P.moveSpeed * K.moveSpeedWhileFiring, 1);
    // Let go, and the bolts come back.
    m.run(0.5, [[me, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBeGreaterThan(0);
  });

  it('is put out by a stun, and keeps the fuel it had not burned', () => {
    const { m, me, foe } = duel({}, 6);
    m.hold(me, { buttons: BTN.ALT });
    m.run(0.3);
    m.sim.applyStun(me, 1);
    const before = m.of('ray').length;
    m.run(0.5);
    expect(m.of('ray').length).toBe(before);
    expect(m.count('channelEnd')).toBe(1);
    expect(me.hero!.cooldown.alt).toBe(0);
    expect(me.hero!.gauge).toBeGreaterThan(0.8);
    expect(m.damageTo(foe)).toBe(before * K.damage);
  });

  it('is stopped by a raised shield', () => {
    const { m, me, foe } = duel({}, 6);
    m.look(foe, me);
    m.hold(foe, { buttons: BTN.ALT });
    m.run(0.2);
    m.run(0.5, [[me, { buttons: BTN.ALT }]]);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('barrierHit').every((e) => e.ability === 'kilnbreath')).toBe(true);
    expect(m.count('barrierHit')).toBeGreaterThan(3);
  });
});

describe('Thrown Ring', () => {
  const T = P.thrownRing;

  it('goes off where it lands, not around the one who threw it', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 14, undefined, { q: 1 });
    const foe = m.add('warrior', 1, 0, 2);
    const beside = m.add('templar', 1, 3, 16); // Close enough for the standard ring to catch.
    m.ready();
    m.look(me, foe);
    m.tap(me, BTN.Q);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['thrownRing']);
    expect(m.count('frostRing')).toBe(0);
    until(m, 'frostRing');
    const ring = m.of('frostRing')[0]!;
    expect(Math.hypot(ring.pos.x - foe.pos.x, ring.pos.z - foe.pos.z)).toBeLessThan(2.5);
    expect(ring.pos.y).toBeLessThan(0.2); // On the ground, wherever the shot itself stopped.
    expect(ring.radius).toBe(T.ringRadius);
    expect(m.damageTo(foe, 'thrownRing')).toBe(T.damage);
    expect(m.sim.isFrozen(foe)).toBe(true);
    expect(foe.rootAbility).toBe('frostRing');
    expect(m.damageTo(beside)).toBe(0);
    expect(m.sim.isFrozen(beside)).toBe(false);
    expect(me.hero!.cooldown.q).toBeGreaterThan(seconds(T.cooldown) - seconds(1.5));
  });

  it('holds a smaller circle, for less time, than the standard ring', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 14, undefined, { q: 1 });
    const foe = m.add('warrior', 1, 0, 2);
    const wide = m.add('templar', 1, 5.6, 2); // Inside the standard ring's reach, outside this one's.
    m.ready();
    m.look(me, foe);
    m.tap(me, BTN.Q);
    until(m, 'frostRing');
    expect(m.sim.isFrozen(foe)).toBe(true);
    expect(m.sim.isFrozen(wide)).toBe(false);
    expect(m.of('frozen')[0]!.duration).toBeCloseTo(T.rootDuration);
    expect(T.rootDuration).toBeLessThan(P.frostRing.rootDuration);
    expect(T.ringRadius).toBeLessThan(P.frostRing.radius);
  });

  it('is lobbed: thrown level, it comes down on the ground some way ahead', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { q: 1 });
    m.ready();
    m.face(me, 0, 0);
    m.tap(me, BTN.Q);
    until(m, 'frostRing');
    const ring = m.of('frostRing')[0]!;
    expect(20 - ring.pos.z).toBeGreaterThan(8);
    expect(20 - ring.pos.z).toBeLessThan(22);
    expect(ring.hits).toBe(0);
  });
});

describe('The trail of an Emberstep', () => {
  const E = P.emberstep;

  it('leaves the ground burning from the spot she left to the spot she reached, for three seconds', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 14);
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    const trail = m.of('zone');
    expect(trail.length).toBeGreaterThanOrEqual(Math.floor(E.distance / E.trailStep));
    expect(trail.every((z) => z.kind === 'emberTrail' && z.radius === E.trailRadius && z.duration === E.trailDuration)).toBe(true);
    // On the ground, in a row from where she stood to where she stands now, with no gap a foe could stand in.
    expect(trail.every((z) => Math.abs(z.pos.y) < 0.2 && Math.abs(z.pos.x) < 0.1)).toBe(true);
    const along = trail.map((z) => z.pos.z).sort((a, b) => a - b);
    expect(along[0]!).toBeCloseTo(me.pos.z, 0);
    expect(along[along.length - 1]!).toBeCloseTo(14, 0);
    for (let i = 1; i < along.length; i++) expect(along[i]! - along[i - 1]!).toBeLessThan(E.trailRadius * 2);
    expect(E.trailDuration).toBe(3);
    m.run(E.trailDuration + 0.2);
    expect(m.count('zoneEnd')).toBe(trail.length);
  });

  it('burns an enemy who stands in it, once however many patches they stand in, and nobody else', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 14);
    const chaser = m.add('warrior', 1, 0.4, 10);
    const friend = m.add('cleric', 0, -0.4, 11);
    const bystander = m.add('templar', 1, 5, 10);
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    m.run(E.trailDuration + 0.6);
    const burned = m.damageTo(chaser, 'emberstep');
    const pulses = E.trailDuration / E.burnInterval;
    expect(burned).toBeGreaterThanOrEqual(E.burnDamage * (pulses - 2));
    expect(burned).toBeLessThanOrEqual(E.burnDamage * (pulses + 2));
    expect(m.damageTo(friend)).toBe(0);
    expect(m.damageTo(bystander)).toBe(0);
    expect(m.damageTo(me)).toBe(0);
    // Burnt out: nothing more.
    m.clear();
    m.run(1);
    expect(m.damageTo(chaser)).toBe(0);
  });

  it('lets go of whoever walks out of the fire', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 14);
    const chaser = m.add('warrior', 1, 0, 10);
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    m.run(0.6);
    expect(m.damageTo(chaser, 'emberstep')).toBeGreaterThan(0);
    m.sim.teleport(chaser, v3(8, 0, 10));
    m.run(E.burnInterval + 0.2);
    m.clear();
    m.run(1);
    expect(m.damageTo(chaser)).toBe(0);
  });

  it('leaves nothing where she steps high through the air', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 14);
    m.ready();
    m.face(me, 0);
    m.sim.teleport(me, v3(0, E.dropReach + 6, 14));
    m.tap(me, BTN.F);
    expect(m.count('teleport')).toBeGreaterThan(0);
    expect(m.of('zone').length).toBe(0);
  });

  it('is not left by the other forms of the button', () => {
    for (const f of [1, 2]) {
      const m = new Match();
      const me = m.add('pyromancer', 0, 0, 14, undefined, { f });
      m.ready();
      m.face(me, 0);
      m.tap(me, BTN.F);
      expect(m.of('zone').filter((z) => z.kind === 'emberTrail').length).toBe(0);
    }
  });
});

describe('Scorched Exit', () => {
  const X = P.scorchedExit;

  it('teleports a shorter way and sets fire to the spot left behind', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 10, undefined, { f: 1 });
    const chaser = m.add('warrior', 1, 1.5, 10);
    const bystander = m.add('templar', 1, 6, 10);
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    expect(10 - me.pos.z).toBeCloseTo(X.distance, 0);
    expect(X.distance).toBeLessThan(P.emberstep.distance);
    const call = m.of('strikeCall')[0]!;
    expect(call.kind).toBe('scorchedExit');
    expect(Math.hypot(call.pos.x, call.pos.z - 10)).toBeLessThan(0.1);

    // Nothing yet: there is a moment to get off the spot.
    m.run(X.delay - 0.1);
    expect(m.damageTo(chaser)).toBe(0);
    m.run(0.2);
    const hurt = m.damageTo(chaser, 'scorchedExit');
    expect(hurt).toBeGreaterThan(X.edgeDamage);
    expect(hurt).toBeLessThan(X.centerDamage);
    expect(m.damageTo(bystander)).toBe(0);
    expect(m.damageTo(me)).toBe(0);
    expect(m.of('strikeLand')[0]!.hits).toBe(1);
    expect(me.hero!.cooldown.f).toBeGreaterThan(seconds(X.cooldown) - seconds(1));
  });

  it('cannot be used while rooted', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 10, undefined, { f: 1 });
    m.ready();
    m.sim.applyRoot(me, 2);
    m.tap(me, BTN.F);
    m.run(0.6);
    expect(m.count('strikeCall')).toBe(0);
    expect(me.pos.z).toBeCloseTo(10, 1);
  });
});

describe('Ember Rain', () => {
  const R = P.emberRain;
  const whole = R.count * R.interval + R.fallTime + 0.2;

  /** Marks the circle at a spot on the ground and confirms it. */
  const rainOn = (m: Match, me: ReturnType<Match['add']>, x: number, z: number): void => {
    m.look(me, v3(x, 0, z));
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.tap(me, BTN.FIRE);
  };

  it('rains small meteors over a wide circle for a few seconds', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { ult: 1 });
    m.ready();
    rainOn(m, me, 0, 0);
    const zone = m.of('zone')[0]!;
    expect(zone.kind).toBe('emberRain');
    expect(zone.radius).toBe(R.radius);
    expect(R.radius).toBeGreaterThan(P.cinderfall.radius);
    expect(me.hero!.ult).toBeLessThan(1);
    expect(m.count('meteorCall')).toBe(0);

    m.run(whole);
    const calls = m.of('strikeCall').filter((e) => e.kind === 'ember');
    expect(calls.length).toBe(R.count);
    expect(m.of('strikeLand').filter((e) => e.kind === 'ember').length).toBe(R.count);
    // Every meteor lands with its whole middle inside the circle, and no two on the same spot.
    for (const call of calls) expect(Math.hypot(call.pos.x - zone.pos.x, call.pos.z - zone.pos.z)).toBeLessThan(R.radius - R.emberRadius * 0.5 + 0.001);
    const spots = new Set(calls.map((c) => `${c.pos.x.toFixed(2)},${c.pos.z.toFixed(2)}`));
    expect(spots.size).toBe(R.count);
    expect(m.count('zoneEnd')).toBe(1);
  });

  it('wears down whoever stays under it, and barely touches whoever leaves', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 22, undefined, { ult: 1 });
    const stays = m.add('warrior', 1, 0, 0);
    const leaves = m.add('warrior', 1, 2, 2);
    m.ready();
    rainOn(m, me, 0, 0);
    // One walks out east at once; the other stands there.
    m.face(leaves, Math.PI);
    m.run(whole, [[leaves, { moveX: -1 }]]);
    const stayed = m.damageTo(stays, 'emberRain');
    const left = m.damageTo(leaves, 'emberRain');
    expect(stayed).toBeGreaterThan(900);
    expect(stayed).toBeLessThan(P.cinderfall.centerDamage + 400);
    expect(left).toBeLessThan(stayed / 2);
  });

  it('falls the same way every time it is called at the same moment', () => {
    const spots = () => {
      const m = new Match();
      const me = m.add('pyromancer', 0, 0, 20, undefined, { ult: 1 });
      m.ready();
      rainOn(m, me, 3, -2);
      m.run(whole);
      return m.of('strikeCall').map((e) => [e.pos.x, e.pos.y, e.pos.z]);
    };
    expect(spots()).toEqual(spots());
  });

  it('lands on whatever ground is under each meteor, high or low', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, -6, LEDGE.z, undefined, { ult: 1 });
    m.ready();
    // The circle lies half on the raised platform and half on the yard below it.
    rainOn(m, me, LEDGE.x + LEDGE.half + 1, LEDGE.z);
    m.run(whole);
    const heights = m.of('strikeCall').map((e) => Math.round(e.pos.y));
    expect(heights).toContain(0);
    expect(heights).toContain(LEDGE.top);
  });

  it('can be cancelled before it is placed, and keeps the charge', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { ult: 1 });
    m.ready();
    m.look(me, v3(0, 0, 0));
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.tap(me, BTN.ALT);
    m.run(0.5);
    expect(m.count('zone')).toBe(0);
    expect(me.hero!.ult).toBe(100);
  });
});
