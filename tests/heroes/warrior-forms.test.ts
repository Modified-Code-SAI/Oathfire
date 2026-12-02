// The warrior's other forms: one more way to play each of his five buttons.
// The standard forms are tested in tests/heroes/warrior.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, PYROMANCER, WARRIOR as W } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { COVER_X } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const BOLT = PYROMANCER.cinderBolt;
/** Facing east, toward the cover wall. */
const EAST = -Math.PI / 2;

/** A warrior on team 0 with the given forms, facing an enemy to the north. */
const duel = (build: Partial<Build>, distance = 10) => {
  const m = new Match();
  const war = m.add('warrior', 0, 0, distance, undefined, build);
  const foe = m.add('templar', 1, 0, 0);
  m.ready();
  m.look(war, foe);
  m.look(foe, war);
  return { m, war, foe };
};

describe('Returning Axe', () => {
  const A = W.returningAxe;

  it('cuts on the way out and again on the way back, then is caught', () => {
    const { m, war, foe } = duel({ primary: 1 });
    m.tap(war, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(foe, 'returningAxe')).toBe(A.damage);
    m.run(1.1);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['returningAxe']);
    expect(m.damageTo(foe, 'returningAxe')).toBe(A.damage * 2);
    const caught = m.of('catch');
    expect(caught.length).toBe(1);
    expect(caught[0]!.unit).toBe(war.id);
    // The axe that came back is the one that went out.
    expect(caught[0]!.projectile).toBe(m.of('fire')[0]!.projectile);
    expect(m.sim.projectiles.length).toBe(0);
  });

  it('is one axe: no second throw until the first is back in hand', () => {
    const { m, war } = duel({ primary: 1 });
    m.run(1, [[war, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(1);
    m.run(1, [[war, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(2);
    expect(m.count('catch')).toBe(1);
  });

  it('flies straight, where the standard axe drops', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 10, undefined, { primary: 1 });
    m.ready();
    m.face(war, 0, 0);
    m.tap(war, BTN.FIRE);
    const axe = m.sim.projectiles[0]!;
    const startY = axe.pos.y;
    m.run(0.4);
    expect(axe.pos.y).toBeCloseTo(startY, 5);
  });

  it('passes through one enemy to reach the next', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 10, undefined, { primary: 1 });
    const front = m.add('templar', 1, 0, 5);
    const back = m.add('cleric', 1, 0, 0);
    m.ready();
    m.look(war, back);
    m.tap(war, BTN.FIRE);
    m.run(1.5);
    expect(m.damageTo(front, 'returningAxe')).toBe(A.damage * 2);
    expect(m.damageTo(back, 'returningAxe')).toBe(A.damage * 2);
  });

  it('turns back early at a wall', () => {
    const m = new Match();
    const war = m.add('warrior', 0, COVER_X - 6, 0, undefined, { primary: 1 });
    m.ready();
    m.face(war, EAST);
    m.tap(war, BTN.FIRE);
    m.run(0.5);
    expect(m.count('impact')).toBe(1);
    expect(m.count('catch')).toBe(1);
  });

  it('bounces home off an enemy shield, and hurts the shield', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 10, undefined, { primary: 1 });
    const foe = m.add('warrior', 1, 0, 0);
    m.ready();
    m.look(war, foe);
    m.look(foe, war);
    m.hold(foe, { buttons: BTN.ALT });
    m.run(0.2);
    m.tap(war, BTN.FIRE);
    m.run(1);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('barrierHit').map((e) => e.amount)).toEqual([A.damage]);
    expect(m.count('catch')).toBe(1);
  });

  it('is given up for lost if the warrior falls before it is back, and he has an axe again when he returns', () => {
    const { m, war, foe } = duel({ primary: 1 });
    m.tap(war, BTN.FIRE);
    m.run(0.2);
    m.sim.damage(war, 99999, foe, 'test', war.pos);
    m.run(1.5);
    expect(m.count('catch')).toBe(0);
    expect(m.sim.projectiles.length).toBe(0);
    expect((war.hero!.kit as { axeOut: number }).axeOut).toBe(0);
  });
});

describe('Planted Shield', () => {
  const S = W.plantedShield;

  it('stands where it is planted while the warrior walks off at full speed', () => {
    const { m, war } = duel({ alt: 1 });
    m.tap(war, BTN.ALT);
    expect(m.sim.barriers.length).toBe(1);
    const shield = m.sim.barriers[0]!;
    expect(shield.kind).toBe('plantedShield');
    expect(10 - shield.pos.z).toBeCloseTo(S.placeDistance, 1);
    expect(war.hero!.stance).toBe('');
    expect(war.hero!.gauge).toBe(1);
    const at = { ...shield.pos };
    m.run(1, [[war, { moveX: 1 }]]);
    expect(m.speed(war)).toBeCloseTo(W.moveSpeed, 1);
    expect(shield.pos).toEqual(at);
    expect(m.sim.barriers.length).toBe(1);
  });

  it('shelters whoever stands behind it, and shows its health', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 10, undefined, { alt: 1 });
    const friend = m.add('cleric', 0, 0, 12);
    const foe = m.add('pyromancer', 1, 0, 0);
    m.ready();
    m.face(war, 0);
    m.tap(war, BTN.ALT);
    m.run(0.8, [[war, { moveX: 1 }]]); // The warrior steps aside.
    m.look(foe, friend);
    m.tap(foe, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.sim.barriers[0]!.hp).toBe(S.hp - BOLT.directDamage);
    expect(war.hero!.gauge).toBeCloseTo((S.hp - BOLT.directDamage) / S.hp);
  });

  it('leaves both hands free: axes fly past it', () => {
    const { m, war, foe } = duel({ alt: 1 });
    m.tap(war, BTN.ALT);
    m.run(0.5, [[war, { buttons: BTN.FIRE }]]);
    m.run(0.4);
    expect(m.count('fire')).toBe(1);
    expect(m.damageTo(foe, 'hurledAxe')).toBe(W.hurledAxe.damage);
  });

  it('comes down when its time is up, and can be planted again after its wait', () => {
    const { m, war } = duel({ alt: 1 });
    m.tap(war, BTN.ALT);
    m.run(S.duration - 0.2);
    expect(m.sim.barriers.length).toBe(1);
    m.run(0.4);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.of('barrierEnd').map((e) => e.reason)).toEqual(['expired']);
    expect(war.hero!.gauge).toBe(0);
    // The wait runs from the moment it was planted.
    m.tap(war, BTN.ALT);
    m.run(0.5);
    expect(m.sim.barriers.length).toBe(0);
    m.run(S.cooldown - S.duration - 0.5);
    m.tap(war, BTN.ALT);
    expect(m.sim.barriers.length).toBe(1);
  });

  it('stays up through a charge, a stun and the fall of the warrior', () => {
    const { m, war, foe } = duel({ alt: 1 }, 20);
    m.tap(war, BTN.ALT);
    m.tap(war, BTN.F);
    m.run(0.7);
    expect(m.sim.barriers.length).toBe(1);
    m.sim.applyStun(war, 0.5);
    m.run(0.7);
    expect(m.sim.barriers.length).toBe(1);
    m.sim.damage(war, 99999, foe, 'test', war.pos);
    m.run(0.5);
    expect(m.sim.barriers.length).toBe(1);
  });

  it('breaks under enough damage', () => {
    const { m, war, foe } = duel({ alt: 1 });
    m.tap(war, BTN.ALT);
    m.sim.damageBarrier(m.sim.barriers[0]!, S.hp, foe, 'test', war.pos);
    m.run(0.1);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.flush().of('barrierEnd')[0]!.reason).toBe('broken');
    expect(war.hero!.gauge).toBe(0);
  });
});

describe('Dread Roar', () => {
  const R = W.dreadRoar;

  it('hurts, throws back and slows the enemies near, and does nothing for allies', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 5, undefined, { q: 1 });
    const foe = m.add('templar', 1, 0, 0);
    const friend = m.add('cleric', 0, 2, 6);
    const far = m.add('pyromancer', 1, 0, -6);
    m.ready();
    m.tap(war, BTN.Q);
    expect(m.damageTo(foe, 'dreadRoar')).toBe(R.damage);
    expect(m.of('knock').map((e) => e.unit)).toEqual([foe.id]);
    expect(m.sim.hasEffect(foe, 'slow', 'dreadRoar')).toBe(true);
    expect(m.sim.hasEffect(friend, 'guard')).toBe(false);
    expect(m.damageTo(far)).toBe(0);
    expect(m.sim.hasEffect(far, 'slow')).toBe(false);
    expect(m.of('burst')[0]!.hits).toBe(1);
    // Thrown straight away from the warrior: north, and no further east or west.
    m.run(0.6);
    expect(foe.pos.z).toBeLessThan(-3);
    expect(Math.abs(foe.pos.x)).toBeLessThan(0.2);
    expect(war.hero!.cooldown.q).toBeGreaterThan(seconds(R.cooldown) - seconds(1));
  });

  it('does not reach round a wall', () => {
    const m = new Match();
    const war = m.add('warrior', 0, COVER_X - 2, 0, undefined, { q: 1 });
    const hidden = m.add('pyromancer', 1, COVER_X + 2, 0);
    m.ready();
    m.tap(war, BTN.Q);
    m.run(0.2);
    expect(m.damageTo(hidden)).toBe(0);
    expect(m.count('knock')).toBe(0);
  });
});

describe('Breakthrough', () => {
  const B = W.breakthrough;

  it('runs through everyone in the way and knocks each of them aside, once', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 12, undefined, { f: 1 });
    const first = m.add('templar', 1, 0.3, 8);
    const second = m.add('cleric', 1, -0.3, 5);
    m.ready();
    m.face(war, 0);
    m.tap(war, BTN.F);
    m.run(B.duration + 0.5);
    expect(m.damageTo(first, 'breakthrough')).toBe(B.damage);
    expect(m.damageTo(second, 'breakthrough')).toBe(B.damage);
    // He ends up past them both.
    expect(war.pos.z).toBeLessThan(3);
    // Each goes to their own side of the charge.
    expect(first.pos.x).toBeGreaterThan(1.5);
    expect(second.pos.x).toBeLessThan(-1.5);
    expect(war.hero!.dash).toBeNull();
    expect(war.hero!.cooldown.f).toBeGreaterThan(seconds(B.cooldown) - seconds(1.5));
  });

  it('hits softer than the standard charge, which stops at the first enemy', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 12);
    const first = m.add('templar', 1, 0.3, 8);
    const second = m.add('cleric', 1, -0.3, 5);
    m.ready();
    m.face(war, 0);
    m.tap(war, BTN.F);
    m.run(1);
    expect(m.damageTo(first, 'bullRush')).toBe(W.bullRush.damage);
    expect(m.damageTo(second)).toBe(0);
    expect(B.damage).toBeLessThan(W.bullRush.damage);
  });

  it('is turned by a raised shield: the shield takes the blow', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 8, undefined, { f: 1 });
    const foe = m.add('warrior', 1, 0, 3);
    m.ready();
    m.look(war, foe);
    m.look(foe, war);
    m.hold(foe, { buttons: BTN.ALT });
    m.run(0.2);
    m.tap(war, BTN.F);
    m.run(1);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('barrierHit').map((e) => e.amount)).toEqual([B.damage]);
  });
});

describe('Riftcleave', () => {
  const C = W.riftcleave;

  /** A warrior with a full ultimate at the south end of a line of enemies running north. */
  const line = () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 20, undefined, { ult: 1 });
    const near = m.add('templar', 1, 0, 14);
    const along = m.add('cleric', 1, 1, 3);
    const aside = m.add('pyromancer', 1, 4, 10);
    const beyond = m.add('rogue', 1, 0, -3);
    m.ready();
    m.face(war, 0);
    m.charge(war);
    return { m, war, near, along, aside, beyond };
  };

  it('splits the ground in a line ahead and stuns everyone standing on it', () => {
    const { m, war, near, along, aside, beyond } = line();
    m.tap(war, BTN.ULT);
    const call = m.of('strikeCall')[0]!;
    expect(call.kind).toBe('riftcleave');
    expect(call.length).toBeCloseTo(C.length);
    expect(call.radius).toBe(C.halfWidth);
    expect(war.hero!.ult).toBeLessThan(1);

    // There is a moment to step off the line.
    m.run(C.delay - 0.1);
    expect(m.count('damage')).toBe(0);
    m.run(0.2);
    for (const caught of [near, along]) {
      expect(m.damageTo(caught, 'riftcleave')).toBe(C.damage);
      expect(m.sim.isStunned(caught)).toBe(true);
    }
    for (const spared of [aside, beyond]) {
      expect(m.damageTo(spared)).toBe(0);
      expect(m.sim.isStunned(spared)).toBe(false);
    }
    expect(m.of('strikeLand')[0]!.hits).toBe(2);
    // His own ultimate does not refill itself.
    expect(war.hero!.ult).toBeLessThan(1);
  });

  it('holds the warrior all but still through the swing, with no leap', () => {
    const { m, war } = line();
    m.tap(war, BTN.ULT);
    // Sideways, so that he does not walk into the templar in the line ahead of him.
    m.run(0.3, [[war, { moveX: -1, buttons: BTN.FIRE }]]);
    expect(m.speed(war)).toBeCloseTo(W.moveSpeed * C.moveSpeedWhileSwinging, 1);
    expect(war.pos.y).toBeLessThan(0.1);
    expect(m.count('fire')).toBe(0);
    m.run(C.delay + 0.6, [[war, { moveX: -1 }]]);
    expect(m.speed(war)).toBeCloseTo(W.moveSpeed, 1);
  });

  it('stops at a wall, and spares whoever is behind it', () => {
    const m = new Match();
    const war = m.add('warrior', 0, COVER_X - 6, 0, undefined, { ult: 1 });
    const hidden = m.add('pyromancer', 1, COVER_X + 3, 0);
    m.ready();
    m.face(war, EAST);
    m.charge(war);
    m.tap(war, BTN.ULT);
    const call = m.of('strikeCall')[0]!;
    expect(call.length).toBeGreaterThan(4.5);
    expect(call.length).toBeLessThan(6);
    m.run(C.delay + 0.2);
    expect(m.damageTo(hidden)).toBe(0);
  });

  it('can be made while rooted, where the leap cannot', () => {
    const { m, war, near } = line();
    m.sim.applyRoot(war, 3);
    m.tap(war, BTN.ULT);
    m.run(C.delay + 0.2);
    expect(m.damageTo(near, 'riftcleave')).toBe(C.damage);
  });

  it('needs a full ultimate', () => {
    const { m, war } = line();
    war.hero!.ult = 80;
    m.tap(war, BTN.ULT);
    m.run(1);
    expect(m.count('strikeCall')).toBe(0);
    expect(m.count('damage')).toBe(0);
  });
});
