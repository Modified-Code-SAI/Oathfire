// The pyromancer's third forms: one more way again to play each of her five
// buttons. The second forms are tested in pyromancer-forms.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { BODY, type Build, PYROMANCER as P } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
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

describe('Lingering Cinder', () => {
  const L = P.lingeringCinder;

  it('hits less hard than the standard bolt and leaves the ground burning under where it lands', () => {
    const { m, me, foe } = duel({ primary: 2 }, 12);
    m.tap(me, BTN.FIRE);
    until(m, 'zone');
    expect(m.of('fire').map((e) => e.ability)).toEqual(['lingeringCinder']);
    expect(m.damageTo(foe, 'lingeringCinder')).toBe(L.directDamage);
    expect(L.directDamage).toBeLessThan(P.cinderBolt.directDamage);
    expect(L.speed).toBeLessThan(P.cinderBolt.speed);
    const patch = m.of('zone')[0]!;
    expect(patch.kind).toBe('cinderPatch');
    expect(patch.radius).toBe(L.patchRadius);
    // On the ground under the enemy, though the bolt itself stopped at chest height.
    expect(patch.pos.y).toBeLessThan(0.2);
    expect(Math.hypot(patch.pos.x - foe.pos.x, patch.pos.z - foe.pos.z)).toBeLessThan(1);

    // Whoever stands in it burns until it has burnt out, and no longer.
    m.run(L.patchDuration + 0.6);
    const burned = m.damageTo(foe, 'lingeringCinder') - L.directDamage;
    const pulses = Math.round(L.patchDuration / L.burnInterval);
    expect(burned).toBeGreaterThanOrEqual(L.burnDamage * (pulses - 1));
    expect(burned).toBeLessThanOrEqual(L.burnDamage * (pulses + 2));
    expect(m.count('zoneEnd')).toBe(1);
    m.clear();
    m.run(1);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('burns no faster for someone standing in two patches at once', () => {
    const { m, me, foe } = duel({ primary: 2 }, 12);
    m.run(L.interval + 0.1, [[me, { buttons: BTN.FIRE }]]);
    m.run(L.patchDuration + 1.5);
    expect(m.of('zone').length).toBe(2);
    const burned = m.damageTo(foe, 'lingeringCinder') - L.directDamage * 2;
    // Two patches one after the other burn for a little longer than one, never twice as hard.
    const pulses = Math.round(L.patchDuration / L.burnInterval);
    expect(burned).toBeGreaterThan(L.burnDamage * pulses);
    expect(burned).toBeLessThanOrEqual(L.burnDamage * (pulses * 2));
  });

  it('lets go of whoever walks out of the fire', () => {
    const { m, me, foe } = duel({ primary: 2 }, 12);
    m.tap(me, BTN.FIRE);
    until(m, 'zone');
    // The enemy walks north, away from her and out of the patch.
    m.face(foe, 0);
    m.run(1, [[foe, { moveZ: 1 }]]);
    expect(Math.abs(foe.pos.z)).toBeGreaterThan(L.patchRadius + 1);
    m.clear();
    m.run(L.patchDuration);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('is put out by a shield, and sets no fire at its foot', () => {
    const { m, me, foe } = duel({ primary: 2 }, 12);
    m.look(foe, me);
    m.hold(foe, { buttons: BTN.ALT });
    m.run(0.2);
    m.tap(me, BTN.FIRE);
    until(m, 'barrierHit');
    m.run(0.5);
    expect(m.of('barrierHit')[0]!.amount).toBe(L.directDamage);
    expect(m.count('zone')).toBe(0);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('keeps its own rhythm', () => {
    const { m, me } = duel({ primary: 2 }, 25);
    m.run(L.interval * 2 + 0.05, [[me, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(3);
  });
});

describe('Ricochet Lance', () => {
  const L = P.ricochetLance;

  /** Charges the lance all the way and lets go. */
  const fullShot = (m: Match, me: ReturnType<Match['add']>): void => {
    m.run(L.chargeTime + 0.1, [[me, { buttons: BTN.ALT }]]);
    m.ticks(2);
  };

  it('strikes the first enemy in its way and no one behind them', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 12, undefined, { alt: 2 });
    const near = m.add('warrior', 1, 0, 4);
    const behind = m.add('templar', 1, 0, 0);
    m.ready();
    m.look(me, behind);
    fullShot(m, me);
    expect(m.damageTo(near, 'ricochetLance')).toBe(L.maxDamage);
    expect(m.damageTo(behind)).toBe(0);
    const beam = m.of('beam')[0]!;
    expect(beam.hits).toBe(1);
    expect(beam.bounce).toBeUndefined();
    expect(L.maxDamage).toBeGreaterThan(P.flameLance.maxDamage);
    expect(me.hero!.cooldown.alt).toBeGreaterThan(seconds(L.cooldown) - seconds(0.5));
  });

  it('glances off a wall and finds someone it was never pointed at', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, -5, -22, undefined, { alt: 2 });
    const foe = m.add('warrior', 1, 5, -22);
    m.ready();
    // Level at the north wall, half way between the two of them.
    m.look(me, v3(0, BODY.eyeHeight + me.pos.y, -30));
    fullShot(m, me);
    const beam = m.of('beam')[0]!;
    expect(beam.bounce).toBeDefined();
    expect(beam.bounce!.z).toBeCloseTo(-30, 1);
    expect(beam.bounce!.x).toBeCloseTo(0, 0);
    expect(beam.hits).toBe(1);
    expect(m.damageTo(foe, 'ricochetLance')).toBe(L.maxDamage);
    // It stopped at the enemy.
    expect(beam.to.x).toBeGreaterThan(4);
    expect(beam.to.x).toBeLessThan(5.1);
  });

  it('glances once and no more', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, -5, -22, undefined, { alt: 2 });
    // Standing where a second glance, off the east wall, would come back to.
    const foe = m.add('warrior', 1, 20, -10);
    m.ready();
    m.look(me, v3(15, BODY.eyeHeight + me.pos.y, -30));
    fullShot(m, me);
    const beam = m.of('beam')[0]!;
    expect(beam.bounce!.z).toBeCloseTo(-30, 1);
    expect(beam.to.x).toBeCloseTo(30, 1);
    expect(beam.hits).toBe(0);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('hits harder the longer it is charged, like the standard lance', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    m.run(0.1, [[me, { buttons: BTN.ALT }]]);
    m.ticks(2);
    const quick = m.damageTo(foe, 'ricochetLance');
    expect(quick).toBeGreaterThanOrEqual(L.minDamage);
    expect(quick).toBeLessThan(L.maxDamage / 2);
    expect(m.count('chargeStart')).toBe(1);
  });

  it('is stopped by a shield, and does not glance off it', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    m.look(foe, me);
    m.hold(foe, { buttons: BTN.ALT });
    m.run(0.2);
    fullShot(m, me);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('barrierHit')[0]!.amount).toBe(L.maxDamage);
    expect(m.of('beam')[0]!.bounce).toBeUndefined();
  });
});

describe('Rimewall', () => {
  const R = P.rimewall;

  it('raises a wall of ice ahead of her that stops shots and freezes no one', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 10, undefined, { q: 2 });
    const close = m.add('warrior', 1, 2, 9); // Well inside the standard ring's reach.
    const shooter = m.add('pyromancer', 1, 0, -4);
    m.ready();
    m.face(me, 0);
    m.look(shooter, me);
    m.tap(me, BTN.Q);
    const wall = m.of('barrier')[0]!;
    expect(wall.kind).toBe('rimewall');
    expect(wall.pos.z).toBeCloseTo(10 - R.placeDistance, 1);
    expect(wall.pos.y).toBeCloseTo(R.halfHeight, 1);
    expect(wall.halfWidth).toBe(R.halfWidth);
    expect(m.sim.barriers[0]!.hp).toBe(R.hp);
    expect(m.count('frostRing')).toBe(0);
    expect(m.sim.isFrozen(close)).toBe(false);
    expect(m.damageTo(close)).toBe(0);
    expect(me.hero!.cooldown.q).toBeGreaterThan(seconds(R.cooldown) - seconds(0.5));

    // Bolts from the far side stop on it.
    m.run(1.5, [[shooter, { buttons: BTN.FIRE }]]);
    expect(m.damageTo(me)).toBe(0);
    expect(m.count('barrierHit')).toBeGreaterThan(1);

    // When it melts, they land again.
    m.run(R.duration);
    expect(m.of('barrierEnd').map((e) => e.reason)).toEqual(['expired']);
    m.clear();
    m.run(1.5, [[shooter, { buttons: BTN.FIRE }]]);
    expect(m.damageTo(me)).toBeGreaterThan(0);
  });

  it('breaks when it has taken enough', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 10, undefined, { q: 2 });
    const foe = m.add('warrior', 1, 0, -4);
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.Q);
    const wall = m.sim.barriers[0]!;
    m.sim.damageBarrier(wall, R.hp, foe, 'test', wall.pos);
    m.flush();
    expect(m.of('barrierEnd').map((e) => e.reason)).toEqual(['broken']);
    expect(m.sim.barriers.length).toBe(0);
  });

  it('stands on the ground when she raises it from the air, and short of a wall in the way', () => {
    const m = new Match();
    const high = m.add('pyromancer', 0, 0, 10, undefined, { q: 2 });
    m.ready();
    m.place(high, 0, 10, 3);
    m.face(high, 0);
    m.tap(high, BTN.Q);
    expect(m.of('barrier')[0]!.pos.y).toBeCloseTo(R.halfHeight, 1);

    const m2 = new Match();
    const boxed = m2.add('pyromancer', 0, 0, -28.5, undefined, { q: 2 });
    m2.ready();
    m2.face(boxed, 0);
    m2.tap(boxed, BTN.Q);
    // The north wall is a metre and a half ahead: the ice rises in front of it, not inside it.
    expect(m2.of('barrier')[0]!.pos.z).toBeGreaterThan(-30);
  });
});

describe('Double Step', () => {
  const D = P.doubleStep;

  it('takes two short steps, and the wait begins only after the second', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { f: 2 });
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    expect(20 - me.pos.z).toBeCloseTo(D.distance, 0);
    expect(me.hero!.cooldown.f).toBe(0);
    // Her meter shows how long the second step is still owed, and empties once it is taken.
    expect(me.hero!.gauge).toBeGreaterThan(0.9);
    m.run(0.6);
    expect(me.hero!.gauge).toBeCloseTo(1 - 0.6 / D.window, 1);
    m.tap(me, BTN.F);
    expect(me.hero!.gauge).toBe(0);
    expect(20 - me.pos.z).toBeCloseTo(D.distance * 2, 0);
    expect(m.count('teleport')).toBe(2);
    expect(me.hero!.cooldown.f).toBeGreaterThan(seconds(D.cooldown) - 3);
    expect(D.distance).toBeLessThan(P.emberstep.distance);
    expect(D.distance * 2).toBeGreaterThan(P.emberstep.distance);
    // There is no third.
    m.run(0.3);
    m.tap(me, BTN.F);
    m.run(0.3);
    expect(m.count('teleport')).toBe(2);
  });

  it('asks a shorter wait of someone who took only the first step', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { f: 2 });
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    m.run(D.window - 0.2);
    expect(me.hero!.cooldown.f).toBe(0);
    m.run(0.3);
    const wait = me.hero!.cooldown.f;
    expect(wait).toBeGreaterThan(seconds(D.cooldown * D.oneStepCooldownShare) - seconds(0.3));
    expect(wait).toBeLessThanOrEqual(seconds(D.cooldown * D.oneStepCooldownShare));
    // The second step is gone: the next press waits like any other.
    m.tap(me, BTN.F);
    m.run(0.3);
    expect(m.count('teleport')).toBe(1);
  });

  it('can turn between the steps', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 10, undefined, { f: 2 });
    m.ready();
    m.face(me, 0);
    m.tap(me, BTN.F);
    m.run(0.3);
    m.face(me, -Math.PI / 2); // East.
    m.tap(me, BTN.F);
    expect(me.pos.x).toBeCloseTo(D.distance, 0);
    expect(10 - me.pos.z).toBeCloseTo(D.distance, 0);
  });
});

describe('Starfall Ride', () => {
  const R = P.starfallRide;

  /** Marks the circle at a spot on the ground and confirms it. */
  const rideTo = (m: Match, me: ReturnType<Match['add']>, x: number, z: number): void => {
    m.look(me, v3(x, 0, z));
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.tap(me, BTN.FIRE);
  };

  it('takes her out of everyone\'s reach, then brings her down on the circle with the meteor', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { ult: 2 });
    const under = m.add('warrior', 1, 1.5, 0);
    const shooter = m.add('pyromancer', 1, 6, 14);
    m.ready();
    m.look(shooter, me);
    m.hold(shooter, { buttons: BTN.FIRE });
    rideTo(m, me, 0, 0);
    const call = m.of('strikeCall')[0]!;
    expect(call.kind).toBe('starfallRide');
    expect(call.radius).toBe(R.radius);
    expect(me.hero!.ult).toBeLessThan(1);
    expect(m.sim.isPhased(me)).toBe(true);
    m.clear();

    // In the sky: nothing lands on her, nothing stops her, and she has no hands.
    m.sim.applyStun(me, 2);
    m.run(R.delay - 0.15, [[me, { buttons: BTN.FIRE | BTN.Q, moveX: 1 }]]);
    expect(m.damageTo(me)).toBe(0);
    expect(m.sim.isStunned(me)).toBe(false);
    expect(m.of('fire').filter((e) => e.unit === me.id).length).toBe(0);
    expect(m.count('frostRing')).toBe(0);
    expect(me.pos.z).toBeCloseTo(20, 0);
    expect(m.damageTo(under)).toBe(0);

    m.run(0.3);
    expect(Math.hypot(me.pos.x, me.pos.z)).toBeLessThan(0.6);
    expect(m.sim.isPhased(me)).toBe(false);
    const hurt = m.damageTo(under, 'starfallRide');
    expect(hurt).toBeGreaterThan(R.edgeDamage);
    expect(hurt).toBeLessThan(R.centerDamage);
    expect(m.of('strikeLand')[0]!.kind).toBe('starfallRide');
    expect(m.of('strikeLand')[0]!.hits).toBe(1);
    // Her own meteor does not touch her, and it does not fill the next one.
    expect(m.of('damage').filter((e) => e.target === me.id && e.ability === 'starfallRide').length).toBe(0);
    expect(me.hero!.ult).toBeLessThan(1);

    // Down again, she stands on the ground and fights as before.
    m.release(shooter);
    m.run(0.6);
    expect(me.grounded).toBe(true);
    m.look(me, under);
    m.clear();
    m.tap(me, BTN.FIRE);
    expect(m.of('fire').filter((e) => e.unit === me.id).length).toBe(1);
  });

  it('sets her down clear of a wall when the circle is marked hard against one', () => {
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, -12, undefined, { ult: 2 });
    m.ready();
    rideTo(m, me, 0, -29.95);
    m.run(R.delay + 0.5);
    expect(me.pos.z).toBeLessThan(-28);
    expect(me.pos.z).toBeGreaterThanOrEqual(-30 + me.radius);
    expect(me.grounded).toBe(true);
    // She is not stuck: she can walk away from it.
    m.face(me, Math.PI);
    m.run(0.6, [[me, { moveZ: 1 }]]);
    expect(me.pos.z).toBeGreaterThan(-27.5);
  });

  it('reaches less far than the meteor, hits less hard, and can be called off before it is begun', () => {
    expect(R.range).toBeLessThan(P.cinderfall.range);
    expect(R.centerDamage).toBeLessThan(P.cinderfall.centerDamage);
    const m = new Match();
    const me = m.add('pyromancer', 0, 0, 20, undefined, { ult: 2 });
    m.ready();
    m.look(me, v3(0, 0, 0));
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.tap(me, BTN.ALT);
    m.run(0.5);
    expect(m.count('strikeCall')).toBe(0);
    expect(me.hero!.ult).toBe(100);
    expect(m.sim.isPhased(me)).toBe(false);
  });
});
