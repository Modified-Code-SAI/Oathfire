// The druid's other forms: two more ways to play each of his five buttons.
// The standard kit is tested in druid.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, DRUID as D } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A druid on team 0 with the given forms, and a sturdy enemy to aim at. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const me = m.add('druid', 0, 0, distance, undefined, build);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(me, foe);
  return { m, me, foe };
};

describe('Whipvine', () => {
  const W = D.whipvine;

  it('lashes everyone in front of him a few steps out, and no one beyond', () => {
    const { m, me, foe } = duel({ primary: 1 }, 5);
    const beside = m.add('warrior', 1, 1.5, 1);
    const far = m.add('warrior', 1, 0, -4);
    m.run(0.3);
    m.clear();
    m.tap(me, BTN.FIRE);
    expect(m.count('fire')).toBe(0);
    expect(m.of('melee').map((e) => [e.ability, e.hits])).toEqual([['whipvine', 2]]);
    expect(m.damageTo(foe, 'whipvine')).toBe(W.damage);
    expect(m.damageTo(beside, 'whipvine')).toBe(W.damage);
    expect(m.damageTo(far)).toBe(0);
  });

  it('gives way to claws when he is a cat', () => {
    const { m, me, foe } = duel({ primary: 1 }, 5);
    m.tap(me, BTN.F);
    m.run(1);
    m.place(me, 0, 2.2);
    m.run(0.2);
    m.clear();
    m.look(me, foe);
    m.tap(me, BTN.FIRE);
    expect(m.of('melee').map((e) => e.ability)).toEqual(['direCat']);
  });
});

describe('Longthorn', () => {
  const L = D.longthorn;

  it('throws one hard thorn at a time, at a slow rhythm', () => {
    const { m, me, foe } = duel({ primary: 2 }, 20);
    m.run(2, [[me, { buttons: BTN.FIRE }]]);
    m.run(0.4);
    // Thrown at 0, 0.9 and 1.8 seconds.
    expect(m.of('fire').map((e) => e.ability)).toEqual(['longthorn', 'longthorn', 'longthorn']);
    expect(m.damageTo(foe, 'longthorn')).toBe(L.damage * 3);
    expect(L.damage).toBeGreaterThan(D.thornVolley.damage * D.thornVolley.darts);
  });
});

describe('Bristle', () => {
  const B = D.bristle;

  it('hurts and throws back the enemies close by, and leaves a small shield and no mending', () => {
    const { m, me, foe } = duel({ alt: 1 }, 3);
    const far = m.add('warrior', 1, 0, -6);
    m.sim.damage(me, 500, foe, 'test', me.pos);
    m.run(2);
    m.clear();
    m.tap(me, BTN.ALT);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['bristle', 1]]);
    expect(m.damageTo(foe, 'bristle')).toBe(B.damage);
    expect(m.damageTo(far)).toBe(0);
    expect(m.of('knock').map((e) => e.unit)).toEqual([foe.id]);
    expect(me.shield).toBe(B.shield);
    expect(B.shield).toBeLessThan(D.brambleHide.shield);
    m.run(1);
    expect(foe.pos.z).toBeLessThan(-2);
    expect(m.count('heal')).toBe(0);
  });
});

describe('Rootfast', () => {
  const R = D.rootfast;

  it('holds him where he stands, mending, for as long as right mouse is held', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    m.sim.damage(me, 900, foe, 'test', me.pos);
    m.run(2);
    m.clear();
    const at = { ...me.pos };
    m.run(1.6, [[me, { buttons: BTN.ALT | BTN.FIRE, moveZ: 1 }]]);
    expect(m.of('channelStart').map((e) => e.ability)).toEqual(['rootfast']);
    expect(m.count('fire')).toBe(0);
    expect(Math.hypot(me.pos.x - at.x, me.pos.z - at.z)).toBeLessThan(0.05);
    expect(m.healingTo(me, 'rootfast')).toBe(R.mend * 3);
    expect(me.hero!.gauge).toBeGreaterThan(0.4);
    expect(me.hero!.gauge).toBeLessThan(0.5);
    // Letting go ends it, and the wait begins.
    m.run(0.5, [[me, { moveZ: 1 }]]);
    expect(m.of('channelEnd').map((e) => e.ability)).toEqual(['rootfast']);
    expect(me.hero!.cooldown.alt).toBeGreaterThan(seconds(R.cooldown) - 60);
    expect(at.z - me.pos.z).toBeGreaterThan(1);
    expect(me.hero!.gauge).toBe(0);
  });

  it('halves what he takes and cannot be thrown', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    m.hold(me, { buttons: BTN.ALT });
    m.run(0.2);
    m.clear();
    m.sim.damage(me, 400, foe, 'test', me.pos);
    m.sim.knock(me, v3(0, 6, 10));
    m.flush();
    expect(m.damageTo(me, 'test')).toBe(400 * R.damageTaken);
    expect(m.count('knock')).toBe(0);
  });

  it('ends by itself at its limit', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    m.sim.damage(me, 900, foe, 'test', me.pos);
    m.run(2);
    m.clear();
    m.hold(me, { buttons: BTN.ALT });
    m.run(R.maxDuration + 0.5);
    expect(m.count('channelEnd')).toBe(1);
    expect(m.healingTo(me, 'rootfast')).toBe(R.mend * (R.maxDuration / R.mendInterval));
    expect(m.sim.damageTakenFactor(me)).toBe(1);
    expect(me.hero!.dash).toBeNull();
  });
});

describe('Briar Patch', () => {
  const P = D.briarPatch;

  it('grows where he aims, and slows and scratches the enemies in it', () => {
    const { m, me, foe } = duel({ q: 1 }, 12);
    m.look(me, v3(0, 0, 0));
    m.tap(me, BTN.Q);
    expect(m.count('strikeCall')).toBe(0);
    const patch = m.sim.zones[0]!;
    expect(patch.kind).toBe('briarPatch');
    expect(Math.hypot(patch.pos.x, patch.pos.z)).toBeLessThan(0.5);
    m.run(1.2);
    // Pulses at 0, 0.5 and 1 second.
    expect(m.damageTo(foe, 'briarPatch')).toBe(P.damage * 3);
    expect(m.sim.speedFactor(foe)).toBe(P.enemySpeed);
    expect(m.sim.isFrozen(foe)).toBe(false);
    m.run(P.duration);
    expect(m.sim.zones.length).toBe(0);
  });
});

describe('Reeling Vine', () => {
  const V = D.reelingVine;

  it('hauls the enemy he aims at to just in front of him', () => {
    const { m, me, foe } = duel({ q: 2 }, 14);
    m.tap(me, BTN.Q);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['reelingVine', foe.id]]);
    expect(m.damageTo(foe, 'reelingVine')).toBe(V.damage);
    expect(m.of('knock').map((e) => e.unit)).toEqual([foe.id]);
    m.run(1.2);
    const gap = Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z);
    expect(gap).toBeLessThan(V.stopShort + 1.5);
    expect(gap).toBeGreaterThan(0.5);
  });

  it('spends nothing with no one to aim at', () => {
    const { m, me } = duel({ q: 2 }, 14);
    m.face(me, Math.PI);
    m.tap(me, BTN.Q);
    expect(m.of('noTarget').map((e) => e.ability)).toEqual(['reelingVine']);
    expect(me.hero!.cooldown.q).toBe(0);
  });
});

describe('Stalking Cat', () => {
  const S = D.stalkingCat;

  it('is a cat that cannot be seen and does not pounce, and strikes hard from hiding once', () => {
    const { m, me, foe } = duel({ f: 1 }, 2.2);
    const at = { ...me.pos };
    m.tap(me, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['stalkingCat']);
    expect(me.hero!.stance).toBe('cat');
    expect(m.sim.isStealthed(me)).toBe(true);
    m.run(0.3);
    expect(Math.hypot(me.pos.x - at.x, me.pos.z - at.z)).toBeLessThan(0.05);
    m.clear();
    m.tap(me, BTN.FIRE);
    expect(m.damageTo(foe, 'stalkingCat')).toBe(D.direCat.clawDamage * S.firstStrike);
    expect(m.sim.isStealthed(me)).toBe(false);
    m.clear();
    m.run(D.direCat.clawInterval + 0.05, [[me, { buttons: BTN.FIRE }]]);
    expect(m.damageTo(foe, 'stalkingCat')).toBe(D.direCat.clawDamage);
  });

  it('comes out of hiding by itself after a few seconds, and is still a cat', () => {
    const { m, me } = duel({ f: 1 }, 12);
    m.tap(me, BTN.F);
    m.run(S.stealthDuration + 0.1);
    expect(m.sim.isStealthed(me)).toBe(false);
    expect(me.hero!.stance).toBe('cat');
    m.run(S.duration - S.stealthDuration);
    expect(me.hero!.stance).toBe('');
    expect(me.hero!.cooldown.f).toBeGreaterThan(seconds(S.cooldown) - 30);
  });
});

describe('Bounding Cat', () => {
  const B = D.boundingCat;

  it('leaps to where he aims and rakes everyone around the landing', () => {
    const { m, me, foe } = duel({ f: 2 }, 16);
    m.look(me, v3(0, 0, 2));
    m.tap(me, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['boundingCat']);
    expect(me.hero!.stance).toBe('cat');
    expect(me.grounded).toBe(false);
    m.run(1.1);
    expect(Math.hypot(me.pos.x, me.pos.z - 2)).toBeLessThan(1);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['boundingCat', 1]]);
    expect(m.damageTo(foe, 'boundingCat')).toBe(B.damage);
    // Then it fights as any cat does.
    m.clear();
    m.look(me, foe);
    m.tap(me, BTN.FIRE);
    expect(m.damageTo(foe, 'boundingCat')).toBe(D.direCat.clawDamage);
  });
});

describe('Denkeeper', () => {
  const K = D.denkeeper;

  it('is a bear that shelters the allies near it', () => {
    const { m, me } = duel({ ult: 1 }, 12);
    const near = m.add('cleric', 0, 4, 12);
    const far = m.add('cleric', 0, 0, 28);
    m.run(0.3);
    m.clear();
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['denkeeper']);
    expect(me.hero!.stance).toBe('bear');
    expect(me.shield).toBe(K.bonusHealth);
    m.run(0.5);
    expect(m.sim.damageTakenFactor(near)).toBe(K.allyDamageTaken);
    expect(m.sim.damageTakenFactor(far)).toBe(1);
    expect(m.sim.damageTakenFactor(me)).toBe(1);
    // An ally who walks away is on their own again.
    m.place(near, 20, 12);
    m.run(0.6);
    expect(m.sim.damageTakenFactor(near)).toBe(1);
    m.run(K.duration);
    expect(me.hero!.stance).toBe('');
    expect(me.shield).toBe(0);
  });
});

describe('Redmaw', () => {
  const R = D.redmaw;

  it('is a faster bear for a shorter time, with less extra health and swipes that throw', () => {
    const { m, me, foe } = duel({ ult: 2 }, 2.6);
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['redmaw']);
    expect(me.hero!.stance).toBe('bear');
    expect(me.shield).toBe(R.bonusHealth);
    expect(R.bonusHealth).toBeLessThan(D.elderbear.bonusHealth);
    m.clear();
    m.tap(me, BTN.FIRE);
    expect(m.damageTo(foe, 'redmaw')).toBe(R.swipeDamage);
    expect(m.of('knock').map((e) => e.unit)).toEqual([foe.id]);
    m.run(1, [[me, { moveX: 1 }]]);
    expect(m.speed(me)).toBeCloseTo(D.moveSpeed * R.moveSpeed, 1);
    expect(foe.pos.z).toBeLessThan(-3);
    m.run(R.duration - 1);
    expect(me.hero!.stance).toBe('');
    expect(me.hero!.ultLocked).toBe(false);
  });
});

describe('his waits', () => {
  it('follow the form on each button', () => {
    const m = new Match();
    const me = m.add('druid', 0, 0, 10, undefined, { alt: 1, q: 2, f: 1 });
    expect(me.hero!.cooldownMax).toEqual({
      alt: seconds(D.bristle.cooldown),
      q: seconds(D.reelingVine.cooldown),
      f: seconds(D.stalkingCat.cooldown),
    });
  });
});
