import { beforeAll, describe, expect, it } from 'vitest';
import { BODY, DRUID as D, MOVE, TICK_RATE } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { COVER_X } from '../arena';
import { Match } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const duel = (distance = 10) => {
  const m = new Match();
  const dru = m.add('druid', 0, 0, distance);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(dru, foe);
  m.look(foe, dru);
  return { m, dru, foe };
};

describe('Hawthorn Darts', () => {
  const V = D.thornVolley;

  it('throws three darts at a time, at its set rhythm', () => {
    const { m, dru, foe } = duel(10);
    m.run(V.interval * 2 + 0.05, [[dru, { buttons: BTN.FIRE }]]);
    m.run(0.3);
    expect(m.count('fire')).toBe(V.darts * 3);
    expect(m.damageTo(foe, 'thornVolley')).toBe(V.damage * V.darts * 3);
  });

  it('spreads: at long range the outer darts go wide', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 26);
    const foe = m.add('warrior', 1, 0, -14);
    m.ready();
    m.look(dru, foe);
    m.tap(dru, BTN.FIRE);
    m.run(0.8);
    expect(m.damageTo(foe, 'thornVolley')).toBe(V.damage);
  });
});

describe('Bramble Hide', () => {
  const H = D.brambleHide;

  it('soaks up damage for a while', () => {
    const { m, dru, foe } = duel(10);
    m.tap(dru, BTN.ALT);
    expect(dru.shield).toBe(H.shield);
    expect(dru.hero!.cooldown.alt).toBeGreaterThan(0);
    const hp = dru.hp;
    m.sim.damage(dru, 300, foe, 'test', dru.pos);
    expect(dru.hp).toBe(hp);
    expect(dru.shield).toBe(H.shield - 300);
    m.run(H.duration + 0.1);
    expect(dru.shield).toBe(0);
  });

  it('mends the druid while it lasts', () => {
    const { m, dru, foe } = duel(10);
    m.sim.damage(dru, 900, foe, 'test', dru.pos);
    m.run(2);
    m.clear();
    m.tap(dru, BTN.ALT);
    m.run(H.duration + 0.5);
    const pulses = H.duration / H.mendInterval;
    expect(m.healingTo(dru, 'brambleHide')).toBeGreaterThanOrEqual(H.mend * (pulses - 1));
    expect(m.healingTo(dru, 'brambleHide')).toBeLessThanOrEqual(H.mend * (pulses + 1));
  });
});

describe('Snaring Roots', () => {
  const R = D.snaringRoots;

  it('after a short warning, hurts and holds enemies along a line ahead', () => {
    const { m, dru, foe } = duel(9);
    const beside = m.add('pyromancer', 1, 5, 2);
    const beyond = m.add('rogue', 1, 0, 9 - R.length - 4);
    m.run(0.3);
    m.clear();
    m.tap(dru, BTN.Q);
    expect(m.count('strikeCall')).toBe(1);
    expect(dru.hero!.cooldown.q).toBeGreaterThan(0);
    expect(m.damageTo(foe)).toBe(0); // Not yet.
    m.run(R.delay + 0.1);
    expect(m.damageTo(foe, 'snaringRoots')).toBe(R.damage);
    expect(m.sim.isFrozen(foe)).toBe(true);
    expect(m.of('strikeLand')[0]!.hits).toBe(1);
    expect(m.damageTo(beside)).toBe(0);
    expect(m.damageTo(beyond)).toBe(0);
    // Held in place: the enemy cannot walk away.
    const z = foe.pos.z;
    m.run(0.8, [[foe, { moveX: 1 }]]);
    expect(foe.pos.z).toBeCloseTo(z, 1);
    expect(foe.pos.x).toBeCloseTo(0, 1);
    m.run(R.rootDuration);
    expect(m.sim.isFrozen(foe)).toBe(false);
  });

  it('can be sidestepped during the warning', () => {
    const { m, dru, foe } = duel(9);
    m.tap(dru, BTN.Q);
    m.place(foe, 6, 0);
    m.run(R.delay + 0.1);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('strikeLand')[0]!.hits).toBe(0);
  });

  it('stops at a wall', () => {
    const m = new Match();
    const dru = m.add('druid', 0, COVER_X - 6, 0);
    const hidden = m.add('warrior', 1, COVER_X + 3, 0);
    m.ready();
    m.look(dru, hidden);
    m.tap(dru, BTN.Q);
    expect(m.of('strikeCall')[0]!.length).toBeLessThan(6);
    m.run(R.delay + 0.1);
    expect(m.damageTo(hidden)).toBe(0);
  });
});

describe('Dire Cat', () => {
  const C = D.direCat;

  it('turns the druid into a fast cat with a pounce, and back again on a second press', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 20);
    m.ready();
    m.tap(dru, BTN.F);
    expect(dru.hero!.stance).toBe('cat');
    expect(dru.grounded).toBe(false); // Pouncing.
    expect(dru.hero!.cooldown.f).toBe(0); // The cooldown starts when the form ends.
    m.run(1);
    expect(20 - dru.pos.z).toBeGreaterThan(4);
    m.run(0.8, [[dru, { moveZ: 1 }]]);
    expect(m.speed(dru)).toBeCloseTo(D.moveSpeed * C.moveSpeed, 1);
    expect(dru.hero!.gauge).toBeGreaterThan(0);
    expect(dru.hero!.gauge).toBeLessThan(1);
    m.tap(dru, BTN.F);
    expect(dru.hero!.stance).toBe('');
    expect(dru.hero!.cooldown.f).toBeGreaterThan(0);
    expect(dru.hero!.gauge).toBe(0);
  });

  it('jumps a second time in the air, once, and can again after it lands', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 20);
    m.ready();
    m.tap(dru, BTN.F);
    m.run(0.8); // The pounce is over and the cat is on the ground.
    expect(dru.grounded).toBe(true);
    m.clear();
    m.tap(dru, BTN.JUMP);
    m.run(0.25);
    expect(dru.grounded).toBe(false);
    const before = dru.pos.y;
    m.tap(dru, BTN.JUMP);
    expect(dru.vel.y).toBeCloseTo(MOVE.jumpSpeed * C.jump - MOVE.gravity / TICK_RATE, 3);
    expect(m.count('jump')).toBe(2);
    m.run(0.2);
    expect(dru.pos.y).toBeGreaterThan(before);
    // A third press in the same leap does nothing.
    m.tap(dru, BTN.JUMP);
    expect(m.count('jump')).toBe(2);
    m.run(1.5);
    expect(dru.grounded).toBe(true);
    // Holding the key down is one jump, not two.
    m.clear();
    m.run(0.5, [[dru, { buttons: BTN.JUMP }]]);
    expect(m.count('jump')).toBe(1);
    m.run(1.2);
    expect(dru.grounded).toBe(true);
    expect(dru.hero!.stance).toBe('cat');
    m.clear();
    m.tap(dru, BTN.JUMP);
    m.run(0.2);
    m.tap(dru, BTN.JUMP);
    expect(m.count('jump')).toBe(2);
  });

  it('gives the second jump to a cat that walked off a ledge or is in its pounce', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 20);
    m.ready();
    m.tap(dru, BTN.F);
    m.run(0.2);
    expect(dru.grounded).toBe(false); // Pouncing.
    m.clear();
    m.tap(dru, BTN.JUMP);
    expect(m.count('jump')).toBe(1);
    expect(dru.vel.y).toBeGreaterThan(MOVE.jumpSpeed);
    m.tap(dru, BTN.JUMP);
    m.run(0.1);
    m.tap(dru, BTN.JUMP);
    expect(m.count('jump')).toBe(1);
  });

  it('is the cat alone that jumps twice: not the druid on two legs, nor the bear', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 20);
    m.ready();
    m.tap(dru, BTN.JUMP);
    m.run(0.25);
    m.tap(dru, BTN.JUMP);
    m.run(0.1);
    expect(m.count('jump')).toBe(1);
    m.run(2);
    m.charge(dru);
    m.tap(dru, BTN.ULT);
    m.run(1);
    expect(dru.hero!.stance).toBe('bear');
    m.clear();
    m.tap(dru, BTN.JUMP);
    m.run(0.25);
    m.tap(dru, BTN.JUMP);
    m.run(0.1);
    expect(m.count('jump')).toBe(1);
  });

  it('claws instead of throwing thorns', () => {
    const { m, dru, foe } = duel(9); // The pounce carries the cat most of the way.
    m.tap(dru, BTN.F);
    m.run(0.8);
    m.look(dru, foe);
    m.clear();
    m.run(1, [[dru, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(0);
    expect(m.count('melee')).toBe(3);
    expect(m.damageTo(foe, 'direCat')).toBe(C.clawDamage * 3);
  });

  it('claws miss what is out of reach or behind', () => {
    const { m, dru, foe } = duel(12);
    m.tap(dru, BTN.F, { yaw: Math.PI, pitch: 0 }); // Pounce away from the enemy.
    m.run(0.8);
    m.face(dru, Math.PI);
    m.run(0.5, [[dru, { buttons: BTN.FIRE }]]);
    expect(m.damageTo(foe)).toBe(0);
  });

  it('jumps higher as a cat', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 20);
    m.ready();
    m.tap(dru, BTN.JUMP);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      m.ticks(1);
      peak = Math.max(peak, dru.pos.y);
    }
    m.tap(dru, BTN.F);
    m.run(1);
    m.tap(dru, BTN.JUMP);
    let catPeak = 0;
    for (let i = 0; i < 60; i++) {
      m.ticks(1);
      catPeak = Math.max(catPeak, dru.pos.y);
    }
    expect(catPeak).toBeGreaterThan(peak * 1.4);
  });

  it('wears off by itself', () => {
    const m = new Match();
    const dru = m.add('druid', 0, 0, 20);
    m.ready();
    m.tap(dru, BTN.F);
    m.run(C.duration + 0.1);
    expect(dru.hero!.stance).toBe('');
    expect(dru.hero!.cooldown.f).toBeGreaterThan(0);
    // And cannot be used again until the cooldown is over.
    m.tap(dru, BTN.F);
    m.run(0.3);
    expect(dru.hero!.stance).toBe('');
  });
});

describe('Elderbear', () => {
  const B = D.elderbear;

  it('does nothing until the ultimate is charged', () => {
    const { m, dru } = duel(3);
    m.tap(dru, BTN.ULT);
    expect(dru.hero!.stance).toBe('');
  });

  it('turns the druid into a huge, tough bear that swipes wide', () => {
    const { m, dru, foe } = duel(3.4);
    const flank = m.add('pyromancer', 1, 2.6, 2);
    m.run(0.3);
    m.charge(dru);
    m.tap(dru, BTN.ULT);
    expect(dru.hero!.stance).toBe('bear');
    expect(dru.hero!.ult).toBe(0);
    expect(dru.shield).toBe(B.bonusHealth);
    expect(dru.radius).toBe(B.radius);
    expect(dru.height).toBe(B.height);
    m.clear();
    m.run(1, [[dru, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(0);
    expect(m.damageTo(foe, 'elderbear')).toBe(B.swipeDamage * 2);
    expect(m.damageTo(flank, 'elderbear')).toBe(B.swipeDamage * 2);
    // Hitting things as a bear does not fill the ultimate that made the bear.
    expect(dru.hero!.ult).toBe(0);
    m.run(0.8, [[dru, { moveX: 1 }]]);
    expect(m.speed(dru)).toBeCloseTo(D.moveSpeed * B.moveSpeed, 1);
  });

  it('wears off: back to size, the extra health gone, the ultimate free to charge again', () => {
    const { m, dru } = duel(12);
    m.charge(dru);
    m.tap(dru, BTN.ULT);
    m.run(B.duration + 0.1);
    expect(dru.hero!.stance).toBe('');
    expect(dru.shield).toBe(0);
    expect(dru.radius).toBe(BODY.radius);
    expect(dru.height).toBe(BODY.height);
    m.run(1);
    expect(dru.hero!.ult).toBeGreaterThan(0);
  });

  it('ends the cat form and starts its cooldown', () => {
    const { m, dru } = duel(12);
    m.tap(dru, BTN.F);
    m.run(0.5);
    m.charge(dru);
    m.tap(dru, BTN.ULT);
    expect(dru.hero!.stance).toBe('bear');
    expect(dru.hero!.cooldown.f).toBeGreaterThan(0);
  });

  it('is undone by defeat', () => {
    const { m, dru, foe } = duel(12);
    m.charge(dru);
    m.tap(dru, BTN.ULT);
    m.sim.damage(dru, 99999, foe, 'test', dru.pos);
    expect(dru.alive).toBe(false);
    expect(dru.radius).toBe(BODY.radius);
    expect(dru.hero!.stance).toBe('');
    expect(dru.hero!.ultLocked).toBe(false);
  });
});
