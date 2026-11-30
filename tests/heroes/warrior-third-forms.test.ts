// The warrior's third forms: one more way again to play each of his five
// buttons. The second forms are tested in warrior-forms.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, WARRIOR as W } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { LEDGE } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A warrior on team 0 with the given forms, and a sturdy enemy to aim at. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const me = m.add('warrior', 0, 0, distance, undefined, build);
  const foe = m.add('templar', 1, 0, 0);
  m.ready();
  m.look(me, foe);
  return { m, me, foe };
};

describe('Twin Hatchets', () => {
  const T = W.twinHatchets;

  it('throws light hatchets one after the other, each hitting less hard than the axe', () => {
    const { m, me, foe } = duel({ primary: 2 }, 8);
    m.run(1, [[me, { buttons: BTN.FIRE }]]);
    m.run(0.4);
    // Throws at 0, 0.3, 0.6 and 0.9 seconds.
    expect(m.of('fire').map((e) => e.ability)).toEqual(['hatchet', 'hatchet', 'hatchet', 'hatchet']);
    expect(m.damageTo(foe, 'twinHatchets')).toBe(T.damage * 4);
    expect(T.damage).toBeLessThan(W.hurledAxe.damage / 2);
    // Over time they come to about what the axe does.
    const axe = W.hurledAxe.damage / W.hurledAxe.interval;
    expect(Math.abs(T.damage / T.interval - axe) / axe).toBeLessThan(0.1);
  });

  it('flies flat and fast, and falls short of the far end of the yard', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 28, undefined, { primary: 2 });
    const mid = m.add('templar', 1, 3, 3);
    const far = m.add('templar', 1, 0, -24);
    m.ready();
    m.look(me, mid);
    m.tap(me, BTN.FIRE);
    m.run(1.2);
    expect(m.damageTo(mid, 'twinHatchets')).toBe(T.damage);
    m.look(me, far);
    m.tap(me, BTN.FIRE);
    m.run(1.5);
    expect(m.damageTo(far)).toBe(0);
    expect(T.speed).toBeGreaterThan(W.hurledAxe.speed);
    expect(T.gravity).toBeLessThan(W.hurledAxe.gravity);
  });
});

describe('Ironhide', () => {
  const I = W.ironhide;

  it('halves what he takes from every side for a few seconds, and leaves his hands free', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10, undefined, { alt: 2 });
    const behind = m.add('pyromancer', 1, 0, 18);
    const ahead = m.add('templar', 1, 0, 0);
    m.ready();
    m.look(me, ahead);
    m.tap(me, BTN.ALT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['ironhide']);
    expect(m.count('barrier')).toBe(0);
    expect(me.hero!.stance).toBe('');
    expect(me.hero!.gauge).toBeGreaterThan(0.95);
    expect(me.hero!.cooldown.alt).toBeGreaterThan(seconds(I.cooldown) - 3);

    // A blow in the back, where no shield would have been.
    m.sim.damage(me, 400, behind, 'test', me.pos);
    m.flush();
    expect(m.damageTo(me, 'test')).toBe(400 * I.damageTaken);

    // He throws axes all the while, at his usual walk.
    m.clear();
    m.run(1, [[me, { buttons: BTN.FIRE, moveX: 1 }]]);
    expect(m.count('fire')).toBeGreaterThan(0);
    expect(m.speed(me)).toBeCloseTo(W.moveSpeed, 1);

    // Then it wears off.
    m.run(I.duration);
    expect(me.hero!.gauge).toBe(0);
    m.clear();
    m.sim.damage(me, 400, behind, 'test', me.pos);
    m.flush();
    expect(m.damageTo(me, 'test')).toBe(400);
  });

  it('does nothing for an ally standing behind him', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10, undefined, { alt: 2 });
    const ally = m.add('cleric', 0, 0, 12);
    const foe = m.add('pyromancer', 1, 0, -6);
    m.ready();
    m.look(me, foe);
    m.look(foe, ally);
    m.tap(me, BTN.ALT);
    m.sim.damage(ally, 400, foe, 'test', ally.pos);
    m.flush();
    expect(m.damageTo(ally, 'test')).toBe(400);
  });

  it('waits its turn like any other press', () => {
    const { m, me } = duel({ alt: 2 }, 10);
    m.tap(me, BTN.ALT);
    m.run(I.duration + 0.5);
    m.clear();
    m.tap(me, BTN.ALT);
    m.run(0.3);
    expect(m.count('cast')).toBe(0);
    m.run(I.cooldown);
    m.tap(me, BTN.ALT);
    expect(m.count('cast')).toBe(1);
  });
});

describe('Marching Roar', () => {
  const R = W.marchingRoar;

  it('frees the team near him of slows and roots and sets them moving faster, and does nothing to enemies', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10, undefined, { q: 2 });
    const near = m.add('cleric', 0, 4, 10);
    const far = m.add('cleric', 0, 0, 26);
    const foe = m.add('pyromancer', 1, 0, 5);
    m.ready();
    m.sim.addEffect(me, 'slow', foe, 'test', 6, 0.5);
    m.sim.applyRoot(near, 4);
    m.sim.addEffect(far, 'slow', foe, 'test', 6, 0.5);
    m.clear();
    m.tap(me, BTN.Q);
    const shout = m.of('burst')[0]!;
    expect(shout.ability).toBe('marchingRoar');
    expect(shout.hits).toBe(1);
    expect(m.sim.speedFactor(me)).toBeCloseTo(R.allySpeed);
    expect(m.sim.speedFactor(near)).toBeCloseTo(R.allySpeed);
    expect(m.sim.isFrozen(near)).toBe(false);
    // Too far off to hear it.
    expect(m.sim.speedFactor(far)).toBeCloseTo(0.5);
    expect(m.sim.speedFactor(foe)).toBe(1);
    expect(m.damageTo(foe)).toBe(0);
    expect(me.hero!.cooldown.q).toBeGreaterThan(seconds(R.cooldown) - 3);

    m.face(me, 0);
    m.run(0.6, [[me, { moveX: 1 }]]);
    expect(m.speed(me)).toBeCloseTo(W.moveSpeed * R.allySpeed, 1);
    m.run(R.allyDuration);
    expect(m.sim.speedFactor(me)).toBe(1);
  });

  it('does not lift a stun or cure poison', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10, undefined, { q: 2 });
    const ally = m.add('cleric', 0, 3, 10);
    const foe = m.add('pyromancer', 1, 0, 5);
    m.ready();
    m.sim.applyStun(ally, 3);
    m.sim.addEffect(ally, 'dot', foe, 'test', 5, 10, 0.5);
    m.tap(me, BTN.Q);
    expect(m.sim.isStunned(ally)).toBe(true);
    expect(m.sim.hasEffect(ally, 'dot')).toBe(true);
  });
});

describe('Vaulting Rush', () => {
  const V = W.vaultingRush;

  it('carries him up onto a ledge that a charge would only run into', () => {
    const m = new Match();
    const vaulter = m.add('warrior', 0, LEDGE.x, LEDGE.z + LEDGE.half + 5, undefined, { f: 2 });
    const charger = m.add('warrior', 0, LEDGE.x + 2, LEDGE.z + LEDGE.half + 5);
    m.ready();
    m.face(vaulter, 0);
    m.face(charger, 0);
    m.tap(vaulter, BTN.F);
    m.tap(charger, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['vaultingRush', 'bullRush']);
    m.run(1.5);
    expect(vaulter.pos.y).toBeCloseTo(LEDGE.top, 0);
    expect(vaulter.pos.z).toBeLessThan(LEDGE.z + LEDGE.half - 0.5);
    expect(vaulter.grounded).toBe(true);
    expect(charger.pos.y).toBeLessThan(0.3);
    expect(charger.pos.z).toBeGreaterThan(LEDGE.z + LEDGE.half);
    expect(vaulter.hero!.cooldown.f).toBeGreaterThan(seconds(V.cooldown) - seconds(1.7));
  });

  it('hurts and slows whoever he comes down among, and passes over whoever is under the leap', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10, undefined, { f: 2 });
    const under = m.add('templar', 1, 0, 5);
    const landing = m.add('templar', 1, 1.5, -1);
    m.ready();
    m.face(me, 0);
    // Keys held all the way: there is no steering a vault.
    m.tap(me, BTN.F);
    m.run(1.3, [[me, { moveX: 1 }]]);
    const down = m.of('burst').find((e) => e.ability === 'vaultingRush')!;
    expect(down.hits).toBe(1);
    expect(10 - down.pos.z).toBeGreaterThan(9);
    expect(10 - down.pos.z).toBeLessThan(13);
    expect(Math.abs(down.pos.x)).toBeLessThan(0.3);
    expect(m.damageTo(landing, 'vaultingRush')).toBe(V.damage);
    expect(m.sim.speedFactor(landing)).toBeCloseTo(V.enemySpeed);
    expect(m.damageTo(under)).toBe(0);
    // There is no throwing axes on the way.
    expect(m.count('fire')).toBe(0);
  });

  it('comes to nothing if he is stunned in the air, and cannot be begun while rooted', () => {
    const { m, me, foe } = duel({ f: 2 }, 11);
    m.face(me, 0);
    m.tap(me, BTN.F);
    m.run(0.3);
    m.sim.applyStun(me, 0.5);
    m.run(1.5);
    expect(m.of('burst').filter((e) => e.ability === 'vaultingRush').length).toBe(0);
    expect(m.damageTo(foe)).toBe(0);

    const rooted = duel({ f: 2 }, 11);
    rooted.m.sim.applyRoot(rooted.me, 2);
    rooted.m.tap(rooted.me, BTN.F);
    rooted.m.run(0.5);
    expect(rooted.m.count('cast')).toBe(0);
    expect(rooted.me.pos.z).toBeCloseTo(11, 1);
  });
});

describe('Unbroken', () => {
  const N = W.unbroken;

  it('frees and shields the team near him, and for a while nothing can slow, root, stun or throw them', () => {
    const m = new Match();
    const me = m.add('warrior', 0, 0, 10, undefined, { ult: 2 });
    const near = m.add('cleric', 0, 4, 10);
    const far = m.add('cleric', 0, 0, 26);
    const foe = m.add('pyromancer', 1, 0, 2);
    m.ready();
    m.sim.addEffect(me, 'slow', foe, 'test', 6, 0.5);
    m.sim.applyRoot(near, 4);
    m.charge(me);
    m.clear();
    m.tap(me, BTN.ULT);
    expect(me.hero!.ult).toBeLessThan(1);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['unbroken']);
    expect(m.of('burst')[0]!.hits).toBe(1);
    expect(me.shield).toBe(N.ownShield);
    expect(near.shield).toBe(N.allyShield);
    expect(far.shield).toBe(0);
    expect(m.sim.isFrozen(near)).toBe(false);
    expect(m.sim.speedFactor(me)).toBe(1);

    // Everything that would hold them slides off.
    m.clear();
    m.sim.applyStun(me, 1);
    m.sim.applyRoot(near, 2);
    m.sim.knock(me, v3(12, 6, 0));
    expect(m.sim.addEffect(near, 'slow', foe, 'test', 3, 0.5)).toBe(false);
    m.flush();
    expect(m.sim.isStunned(me)).toBe(false);
    expect(m.sim.isFrozen(near)).toBe(false);
    expect(m.count('stun') + m.count('frozen') + m.count('knock')).toBe(0);
    expect(Math.hypot(me.vel.x, me.vel.y)).toBeLessThan(1);
    // The one who was too far gets none of it.
    m.sim.applyStun(far, 1);
    expect(m.sim.isStunned(far)).toBe(true);

    // They can still be hurt: the shield goes first.
    m.sim.damage(me, 500, foe, 'test', me.pos);
    m.flush();
    expect(m.of('damage')[0]!.absorbed).toBe(500);
    expect(me.shield).toBe(N.ownShield - 500);

    // When it ends, so does the shield, and a stun is a stun again.
    m.run(N.duration + 0.1);
    expect(me.shield).toBe(0);
    expect(near.shield).toBe(0);
    m.sim.applyStun(me, 1);
    expect(m.sim.isStunned(me)).toBe(true);
  });

  it('can be shouted while rooted, and frees him', () => {
    const { m, me } = duel({ ult: 2 }, 10);
    m.sim.applyRoot(me, 3);
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.sim.isFrozen(me)).toBe(false);
    expect(m.sim.isSteady(me)).toBe(true);
  });

  it('deals no damage of its own, so it never fills itself', () => {
    const { m, me, foe } = duel({ ult: 2 }, 5);
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.run(1);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.count('strikeCall')).toBe(0);
    expect(me.vel.y).toBeCloseTo(0, 1);
  });
});
