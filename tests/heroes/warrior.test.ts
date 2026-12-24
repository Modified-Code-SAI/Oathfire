import { beforeAll, describe, expect, it } from 'vitest';
import { PYROMANCER, WARRIOR as W } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { Match } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const BOLT = PYROMANCER.cinderBolt;

const duel = (distance = 10) => {
  const m = new Match();
  const war = m.add('warrior', 0, 0, distance);
  const foe = m.add('pyromancer', 1, 0, 0);
  m.ready();
  m.look(war, foe);
  m.look(foe, war);
  return { m, war, foe };
};

describe('Hurled Axe', () => {
  it('hits for its damage at mid range, at its set rhythm', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 10);
    const foe = m.add('templar', 1, 0, 0);
    m.ready();
    m.look(war, foe);
    m.run(W.hurledAxe.interval * 3 + 0.05, [[war, { buttons: BTN.FIRE }]]);
    m.run(0.4);
    expect(m.of('fire').filter((e) => e.ability === 'hurledAxe').length).toBe(4);
    expect(m.damageTo(foe, 'hurledAxe')).toBe(W.hurledAxe.damage * 4);
  });

  it('arcs: thrown level, it rises a touch, then drops and falls short of a far target', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 28);
    const foe = m.add('pyromancer', 1, 0, -26);
    m.ready();
    m.face(war, 0, 0);
    m.tap(war, BTN.FIRE);
    const axe = m.sim.projectiles[0]!;
    const startY = axe.pos.y;
    m.run(0.05);
    expect(axe.pos.y).toBeGreaterThan(startY); // Still rising from the loft.
    m.run(1.5);
    expect(m.damageTo(foe)).toBe(0);
    const impact = m.of('impact')[0]!;
    expect(impact.pos.y).toBeLessThan(0.1);
    expect(impact.pos.z).toBeGreaterThan(-24);
    expect(impact.pos.z).toBeLessThan(10);
  });
});

describe('Raise Shield', () => {
  it('blocks shots from the front and slows the warrior while it is up', () => {
    const { m, war, foe } = duel(10);
    m.hold(war, { buttons: BTN.ALT });
    m.run(0.2);
    expect(m.sim.barriers.length).toBe(1);
    expect(war.hero!.stance).toBe('shield');
    m.tap(foe, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(war)).toBe(0);
    expect(m.sim.barriers[0]!.hp).toBe(W.raiseShield.maxHp - BOLT.directDamage);
    expect(war.hero!.gauge).toBeCloseTo((W.raiseShield.maxHp - BOLT.directDamage) / W.raiseShield.maxHp);

    m.run(0.5, [[war, { moveX: 1 }]]);
    expect(m.speed(war)).toBeCloseTo(W.moveSpeed * W.raiseShield.moveSpeedWhileRaised, 1);
  });

  it('does not block shots from behind', () => {
    const { m, war, foe } = duel(10);
    m.face(war, 0); // Facing north, toward the first foe.
    const sneak = m.add('pyromancer', 1, 0, 18);
    m.run(0.3);
    m.hold(war, { buttons: BTN.ALT });
    m.run(0.2);
    m.look(sneak, war);
    m.tap(sneak, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(war)).toBe(BOLT.directDamage);
    expect(foe.alive).toBe(true);
  });

  it('shelters an ally standing behind the warrior', () => {
    const { m, war, foe } = duel(6);
    const friend = m.add('cleric', 0, 0, 9);
    m.run(0.3);
    m.hold(war, { buttons: BTN.ALT });
    m.run(0.2);
    m.look(foe, friend);
    m.tap(foe, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.count('barrierHit')).toBeGreaterThan(0);
  });

  it('cannot be thrown past: no axes while the shield is up', () => {
    const { m, war } = duel(10);
    m.run(1, [[war, { buttons: BTN.ALT | BTN.FIRE }]]);
    expect(m.count('fire')).toBe(0);
  });

  it('lowers when the button is released, and mends after a pause', () => {
    const { m, war, foe } = duel(10);
    m.hold(war, { buttons: BTN.ALT });
    m.run(0.2);
    m.tap(foe, BTN.FIRE);
    m.run(0.5);
    m.release(war);
    m.run(0.1);
    expect(m.sim.barriers.length).toBe(0);
    expect(war.hero!.stance).toBe('');
    expect(m.of('barrierEnd')[0]!.reason).toBe('dropped');
    const kit = war.hero!.kit as { shieldHp: number };
    expect(kit.shieldHp).toBe(W.raiseShield.maxHp - BOLT.directDamage);
    m.run(W.raiseShield.regenDelay - 0.2);
    expect(kit.shieldHp).toBe(W.raiseShield.maxHp - BOLT.directDamage);
    m.run(1.5);
    expect(kit.shieldHp).toBe(W.raiseShield.maxHp);
  });

  it('breaks under enough damage and cannot be raised again for a while', () => {
    const { m, war, foe } = duel(10);
    m.hold(war, { buttons: BTN.ALT });
    m.run(0.2);
    m.sim.damageBarrier(m.sim.barriers[0]!, W.raiseShield.maxHp, foe, 'test', war.pos);
    m.run(0.1);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.flush().of('barrierEnd')[0]!.reason).toBe('broken');
    expect(war.hero!.cooldown.alt).toBeGreaterThan(5 * 60);
    m.run(W.raiseShield.breakCooldown - 0.5);
    expect(m.sim.barriers.length).toBe(0);
    m.run(0.6);
    expect(m.sim.barriers.length).toBe(1);
    // It comes back partly mended, not full.
    expect(m.sim.barriers[0]!.hp).toBeGreaterThan(1000);
    expect(m.sim.barriers[0]!.hp).toBeLessThan(W.raiseShield.maxHp);
  });
});

describe('Rallying Roar', () => {
  it('toughens nearby allies, slows nearby enemies, and leaves the far ones alone', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 4);
    const friend = m.add('cleric', 0, 3, 5);
    const farFriend = m.add('druid', 0, 0, 22);
    const foe = m.add('pyromancer', 1, 0, 0);
    const farFoe = m.add('rogue', 1, 0, -18);
    m.ready();
    m.tap(war, BTN.Q);
    expect(war.hero!.cooldown.q).toBeGreaterThan(0);
    expect(m.of('burst')[0]!.hits).toBe(1);
    const R = W.rallyingRoar;
    expect(m.sim.damage(friend, 1000, foe, 'test', friend.pos)).toBe(1000 * R.allyDamageTaken);
    expect(m.sim.damage(war, 1000, foe, 'test', war.pos)).toBe(1000 * R.allyDamageTaken);
    expect(m.sim.damage(farFriend, 1000, foe, 'test', farFriend.pos)).toBe(1000);
    expect(m.sim.damage(foe, 1000, war, 'test', foe.pos)).toBe(1000);
    m.run(1, [
      [foe, { moveX: 1 }],
      [farFoe, { moveX: 1 }],
    ]);
    expect(m.speed(foe)).toBeCloseTo(PYROMANCER.moveSpeed * R.enemySpeed, 1);
    expect(m.speed(farFoe)).toBeGreaterThan(6.5);
    m.run(R.allyDuration);
    expect(m.sim.damage(friend, 1000, foe, 'test', friend.pos)).toBe(1000);
  });
});

describe('Bull Rush', () => {
  it('covers its full distance when nothing is in the way', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 20);
    m.ready();
    m.tap(war, BTN.F);
    m.run(1);
    const R = W.bullRush;
    expect(20 - war.pos.z).toBeGreaterThan(R.speed * R.duration - 0.5);
    expect(20 - war.pos.z).toBeLessThan(R.speed * R.duration + 1.5);
    expect(war.hero!.cooldown.f).toBeGreaterThan(0);
    expect(m.speed(war)).toBeLessThan(0.01);
  });

  it('hits the first enemy in the way, throws them back, and stops there', () => {
    const { m, war, foe } = duel(7);
    m.tap(war, BTN.F);
    m.run(0.4);
    expect(m.damageTo(foe, 'bullRush')).toBe(W.bullRush.damage);
    expect(m.count('knock')).toBe(1);
    expect(war.hero!.dash).toBe(null);
    m.run(1.2);
    expect(foe.pos.z).toBeLessThan(-2.5);
    expect(war.pos.z).toBeGreaterThan(0);
    expect(war.pos.z).toBeLessThan(2.5);
  });

  it('stops at a wall', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, -26);
    m.ready();
    m.tap(war, BTN.F);
    m.run(0.3);
    expect(war.hero!.dash).toBe(null);
    expect(war.pos.z).toBeGreaterThan(-30);
    expect(war.pos.z).toBeLessThan(-29);
  });
});

describe('Avalanche', () => {
  it('does nothing until the ultimate is charged', () => {
    const { m, war } = duel(12);
    m.tap(war, BTN.ULT);
    m.run(0.5);
    expect(war.pos.z).toBeCloseTo(12, 1);
    expect(m.count('cast')).toBe(0);
  });

  it('leaps to the spot aimed at and stuns and hurts everyone there', () => {
    const { m, war, foe } = duel(14);
    const second = m.add('rogue', 1, 3, 0);
    const far = m.add('cleric', 1, 0, -16);
    m.run(0.3);
    m.charge(war);
    m.look(war, v3(0.8, 0, 0.8));
    m.tap(war, BTN.ULT);
    expect(war.hero!.ult).toBeLessThan(0.1);
    expect(war.grounded).toBe(false);
    m.run(0.4);
    expect(war.pos.y).toBeGreaterThan(1.5); // In the air.
    m.run(0.8);
    expect(war.grounded).toBe(true);
    expect(Math.hypot(war.pos.x - 0.8, war.pos.z - 0.8)).toBeLessThan(1);
    const A = W.avalanche;
    for (const hit of [foe, second]) {
      expect(m.damageTo(hit, 'avalanche')).toBeGreaterThanOrEqual(A.edgeDamage);
      expect(m.damageTo(hit, 'avalanche')).toBeLessThanOrEqual(A.centerDamage);
    }
    expect(m.sim.isStunned(foe)).toBe(true);
    expect(m.sim.isStunned(second)).toBe(true);
    expect(m.damageTo(far)).toBe(0);
    expect(m.sim.isStunned(far)).toBe(false);
    expect(m.of('burst').filter((e) => e.ability === 'avalanche')[0]!.hits).toBe(2);
    // The ultimate does not refill itself.
    expect(war.hero!.ult).toBeLessThan(1);
    m.run(A.stunDuration + 0.1);
    expect(m.sim.isStunned(foe)).toBe(false);
  });

  it('can carry the warrior up onto a ledge', () => {
    const m = new Match();
    const war = m.add('warrior', 0, -10, 20);
    m.ready();
    m.charge(war);
    m.look(war, v3(-19, 2, 20));
    m.tap(war, BTN.ULT);
    m.run(1.3);
    expect(war.grounded).toBe(true);
    expect(war.pos.y).toBeGreaterThan(1.9);
    expect(war.pos.x).toBeLessThan(-16.2);
    expect(m.of('burst').filter((e) => e.ability === 'avalanche').length).toBe(1);
  });
});
