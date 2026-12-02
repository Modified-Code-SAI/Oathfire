// The templar's other forms: two more ways to play each of her five buttons.
// The standard kit is tested in templar.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, PYROMANCER, TEMPLAR as T } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { COVER_X } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const BOLT = PYROMANCER.cinderBolt;

/** A templar on team 0 with the given forms, and a sturdy enemy to aim at. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const me = m.add('templar', 0, 0, distance, undefined, build);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(me, foe);
  return { m, me, foe };
};

describe('Noonstar', () => {
  const N = T.noonstar;

  it('hits the one it lands on in full and burns those close by for less', () => {
    const m = new Match();
    const me = m.add('templar', 0, 0, 10, undefined, { primary: 1 });
    const foe = m.add('warrior', 1, 0, 0);
    const near = m.add('warrior', 1, 2, 0);
    const far = m.add('warrior', 1, 7, 0);
    m.ready();
    m.look(me, foe);
    m.tap(me, BTN.FIRE);
    m.run(1);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['noonstar']);
    expect(m.damageTo(foe, 'noonstar')).toBe(N.damage);
    expect(m.damageTo(foe, 'noonstarBurst')).toBe(0);
    expect(m.damageTo(near, 'noonstarBurst')).toBeGreaterThan(N.burstDamage * N.burstEdgeShare);
    expect(m.damageTo(near, 'noonstarBurst')).toBeLessThan(N.burstDamage);
    expect(m.damageTo(far)).toBe(0);
  });

  it('is thrown, where her hammer is called down, and less often', () => {
    const { m, me } = duel({ primary: 1 }, 10);
    m.run(1.8, [[me, { buttons: BTN.FIRE }]]);
    // Thrown at 0, 0.85 and 1.7 seconds.
    expect(m.count('fire')).toBe(3);
    expect(m.count('strikeCall')).toBe(0);
    expect(N.interval).toBeGreaterThan(T.sunhammer.interval * 2);
  });
});

describe('Tolling Mace', () => {
  const M = T.tollingMace;

  it('strikes everyone in the arc in front of her, and no one beyond its reach', () => {
    const m = new Match();
    const me = m.add('templar', 0, 0, 3, undefined, { primary: 2 });
    const ahead = m.add('warrior', 1, 0, 0.5);
    const beside = m.add('warrior', 1, 1.5, 1);
    const behind = m.add('warrior', 1, 0, 5.5);
    const far = m.add('warrior', 1, 0, -6);
    m.ready();
    m.look(me, ahead);
    m.tap(me, BTN.FIRE);
    expect(m.count('fire')).toBe(0);
    expect(m.of('melee').map((e) => [e.ability, e.hits])).toEqual([['tollingMace', 2]]);
    expect(m.damageTo(ahead, 'tollingMace')).toBe(M.damage);
    expect(m.damageTo(beside, 'tollingMace')).toBe(M.damage);
    expect(m.damageTo(behind)).toBe(0);
    expect(m.damageTo(far)).toBe(0);
  });

  it('swings at its own rhythm', () => {
    const { m, me, foe } = duel({ primary: 2 }, 2.5);
    m.run(1.2, [[me, { buttons: BTN.FIRE }]]);
    // Swings at 0, 0.55 and 1.1 seconds.
    expect(m.damageTo(foe, 'tollingMace')).toBe(M.damage * 3);
  });
});

describe('Daymantle', () => {
  const D = T.daymantle;

  it('shields the ally she aims at', () => {
    const { m, me } = duel({ alt: 1 }, 10);
    const ally = m.add('cleric', 0, 3, 4);
    m.run(0.3);
    m.clear();
    m.look(me, ally);
    m.tap(me, BTN.ALT);
    expect(m.sim.barriers.length).toBe(0);
    expect(ally.shield).toBe(D.shield);
    expect(me.shield).toBe(0);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['daymantle', ally.id]]);
    expect(me.hero!.cooldown.alt).toBeGreaterThan(seconds(D.cooldown) - 3);
    m.run(D.duration + 0.1);
    expect(ally.shield).toBe(0);
  });

  it('shields herself, for less, when there is no ally to aim at', () => {
    const { m, me } = duel({ alt: 1 }, 10);
    const ally = m.add('cleric', 0, 0, 20);
    m.run(0.3);
    m.tap(me, BTN.ALT);
    expect(me.shield).toBe(D.selfShield);
    expect(ally.shield).toBe(0);
    expect(D.selfShield).toBeLessThan(D.shield);
  });
});

describe('Rolling Dawn', () => {
  const R = T.rollingDawn;

  it('slides forward, stopping enemy shots as it goes', () => {
    const m = new Match();
    const me = m.add('templar', 0, 0, 10, undefined, { alt: 2 });
    const foe = m.add('pyromancer', 1, 0, -12);
    m.ready();
    m.look(me, foe);
    m.look(foe, me);
    m.tap(me, BTN.ALT);
    const wall = m.sim.barriers[0]!;
    expect(wall.kind).toBe('rollingDawn');
    expect(wall.hp).toBe(R.hp);
    expect(wall.halfWidth).toBeLessThan(T.lightwall.halfWidth);
    expect(wall.pos.z).toBeCloseTo(10 - R.placeDistance, 1);
    m.run(2);
    expect(wall.pos.z).toBeCloseTo(10 - R.placeDistance - R.speed * 2, 0);
    m.tap(foe, BTN.FIRE);
    m.run(0.6);
    expect(m.damageTo(me)).toBe(0);
    expect(wall.hp).toBe(R.hp - BOLT.directDamage);
    m.run(R.duration);
    expect(m.sim.barriers.length).toBe(0);
  });

  it('stops at a wall', () => {
    const m = new Match();
    const me = m.add('templar', 0, COVER_X - 4, 0, undefined, { alt: 2 });
    m.ready();
    // Facing east, at the block of cover.
    m.face(me, -Math.PI / 2);
    m.tap(me, BTN.ALT);
    const wall = m.sim.barriers[0]!;
    m.run(3);
    expect(wall.pos.x).toBeGreaterThan(COVER_X - 4 + R.placeDistance);
    expect(wall.pos.x).toBeLessThan(COVER_X - 0.5);
  });
});

describe("Pilgrim's Halo", () => {
  const H = T.pilgrimsHalo;

  it('goes where she goes, burning the enemies she walks up to', () => {
    const { m, me, foe } = duel({ q: 1 }, 12);
    m.tap(me, BTN.Q);
    const halo = m.sim.zones[0]!;
    expect(halo.kind).toBe('pilgrimsHalo');
    expect(halo.radius).toBeLessThan(T.sunward.radius);
    m.run(0.4);
    expect(m.damageTo(foe)).toBe(0);
    m.run(1.5, [[me, { moveZ: 1 }]]);
    // It is put under her feet before she takes each step, so it trails her by that step.
    expect(Math.abs(halo.pos.z - me.pos.z)).toBeLessThan(0.15);
    expect(halo.pos.z).toBeLessThan(6);
    m.run(1);
    const burns = m.of('damage').filter((e) => e.target === foe.id);
    expect(burns.length).toBeGreaterThan(1);
    expect(burns.every((e) => e.ability === 'pilgrimsHalo' && e.amount === H.burn)).toBe(true);
  });

  it('mends her and her allies inside it', () => {
    const { m, me, foe } = duel({ q: 1 }, 20);
    const ally = m.add('cleric', 0, 2, 20);
    m.run(0.3);
    m.sim.damage(me, 600, foe, 'test', me.pos);
    m.sim.damage(ally, 600, foe, 'test', ally.pos);
    m.run(2);
    m.clear();
    m.tap(me, BTN.Q);
    m.run(1.2);
    expect(m.healingTo(me, 'pilgrimsHalo')).toBe(H.mend * 3);
    expect(m.healingTo(ally, 'pilgrimsHalo')).toBe(H.mend * 3);
  });
});

describe('Scouring Light', () => {
  const S = T.scouringLight;

  it('burns enemies harder than Sunward and slows them while they stand in it', () => {
    const { m, me, foe } = duel({ q: 2 }, 3);
    m.tap(me, BTN.Q);
    expect(m.sim.zones[0]!.kind).toBe('scouringLight');
    m.run(1.2);
    // Pulses at 0, 0.5 and 1 second.
    expect(m.damageTo(foe, 'scouringLight')).toBe(S.burn * 3);
    expect(S.burn).toBeGreaterThan(T.sunward.burn);
    expect(m.sim.speedFactor(foe)).toBe(S.enemySpeed);
    // Out of the circle, the slow is gone almost at once.
    m.place(foe, 0, -20);
    m.run(0.8);
    expect(m.sim.speedFactor(foe)).toBe(1);
  });

  it('mends no one', () => {
    const { m, me, foe } = duel({ q: 2 }, 20);
    const ally = m.add('cleric', 0, 2, 20);
    m.run(0.3);
    m.sim.damage(me, 600, foe, 'test', me.pos);
    m.sim.damage(ally, 600, foe, 'test', ally.pos);
    m.run(2);
    m.clear();
    m.tap(me, BTN.Q);
    m.run(2);
    expect(m.count('heal')).toBe(0);
  });
});

describe('Steadfast Light', () => {
  const S = T.steadfastLight;

  it('makes her untouchable where she stands, slow, and unable to attack', () => {
    const { m, me, foe } = duel({ f: 1 }, 8);
    const from = { ...me.pos };
    m.tap(me, BTN.F, { moveZ: 1 });
    expect(m.of('cast').map((e) => e.ability)).toEqual(['steadfastLight']);
    expect(me.hero!.dash).toBeNull();
    expect(m.sim.isImmune(me)).toBe(true);
    m.sim.damage(me, 500, foe, 'test', me.pos);
    m.flush();
    expect(m.damageTo(me)).toBe(0);
    m.clear();
    m.run(0.8, [[me, { buttons: BTN.FIRE, moveZ: 1 }]]);
    expect(m.count('strikeCall')).toBe(0);
    expect(m.speed(me)).toBeCloseTo(T.moveSpeed * S.moveSpeed, 1);
    expect(from.z - me.pos.z).toBeLessThan(T.moveSpeed * S.moveSpeed * 0.9);
    // Then it ends: she can be hurt, and her hammer falls again at a click. One made while she stood fast is not kept.
    m.run(0.4);
    expect(m.sim.isImmune(me)).toBe(false);
    expect(m.count('strikeCall')).toBe(0);
    m.tap(me, BTN.FIRE);
    expect(m.count('strikeCall')).toBe(1);
    m.sim.damage(me, 500, foe, 'test', me.pos);
    m.flush();
    expect(m.damageTo(me, 'test')).toBe(500);
    expect(me.hero!.cooldownMax.f).toBe(seconds(S.cooldown));
    expect(S.cooldown).toBeGreaterThan(T.radiantRebuff.cooldown);
  });

  it('can be used while rooted', () => {
    const { m, me } = duel({ f: 1 }, 8);
    m.sim.applyRoot(me, 2, 'test');
    m.tap(me, BTN.F);
    expect(m.sim.isImmune(me)).toBe(true);
  });
});

describe('Gilded Wake', () => {
  const G = T.gildedWake;

  it('dashes without safety and sets her and nearby allies running', () => {
    const { m, me, foe } = duel({ f: 2 }, 16);
    const near = m.add('cleric', 0, 4, 16);
    const far = m.add('cleric', 0, 0, 28);
    m.run(0.3);
    m.clear();
    m.tap(me, BTN.F, { moveZ: 1 });
    expect(m.of('cast').map((e) => e.ability)).toEqual(['gildedWake']);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['gildedWake', 1]]);
    expect(m.sim.isImmune(me)).toBe(false);
    m.sim.damage(me, 300, foe, 'test', me.pos);
    m.flush();
    expect(m.damageTo(me, 'test')).toBe(300);
    m.run(G.duration + 0.05);
    expect(16 - me.pos.z).toBeGreaterThan(G.speed * G.duration * 0.85);
    expect(m.sim.speedFactor(me)).toBe(G.allySpeed);
    expect(m.sim.speedFactor(near)).toBe(G.allySpeed);
    expect(m.sim.speedFactor(far)).toBe(1);
    m.run(G.allyDuration);
    expect(m.sim.speedFactor(near)).toBe(1);
  });
});

describe('Suncrowned', () => {
  const C = T.suncrowned;

  it('gives her a great shield, sure feet and harder bolts for a while', () => {
    const { m, me, foe } = duel({ ult: 1 }, 10);
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['suncrowned']);
    expect(m.sim.zones.length).toBe(0);
    expect(me.hero!.ult).toBe(0);
    expect(me.shield).toBe(C.shield);
    expect(m.sim.isSteady(me)).toBe(true);
    expect(me.hero!.gauge).toBeGreaterThan(0.95);
    m.sim.applyStun(me, 1);
    expect(m.sim.isStunned(me)).toBe(false);
    m.tap(me, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(foe, 'sunhammer')).toBe(Math.round(T.sunhammer.damage * C.damageBonus));
    // Her own blows do not fill the next crown while this one lasts.
    expect(me.hero!.ult).toBe(0);

    m.run(C.duration);
    expect(me.shield).toBe(0);
    expect(m.sim.isSteady(me)).toBe(false);
    expect(me.hero!.gauge).toBe(0);
    m.clear();
    m.tap(me, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(foe, 'sunhammer')).toBe(T.sunhammer.damage);
    expect(me.hero!.ult).toBeGreaterThan(0);
  });

  it('ends with her defeat', () => {
    const { m, me, foe } = duel({ ult: 1 }, 10);
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.sim.damage(me, 99999, foe, 'test', me.pos);
    expect(me.alive).toBe(false);
    expect(me.hero!.ultLocked).toBe(false);
    expect(me.hero!.gauge).toBe(0);
  });
});

describe('Curtain of Day', () => {
  const C = T.curtainOfDay;

  it('raises one huge wall that stops shots far out to either side', () => {
    const m = new Match();
    const me = m.add('templar', 0, 0, 10, undefined, { ult: 2 });
    const ally = m.add('cleric', 0, 6, 12);
    const foe = m.add('pyromancer', 1, 6, -10);
    m.ready();
    m.look(me, { x: 0, y: 1, z: 0 });
    m.look(foe, ally);
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(me.hero!.ult).toBeLessThan(1);
    const wall = m.sim.barriers[0]!;
    expect(wall.kind).toBe('curtainOfDay');
    expect(wall.hp).toBe(C.hp);
    expect(wall.halfWidth).toBeGreaterThan(T.lightwall.halfWidth * 2);
    expect(wall.pos.z).toBeCloseTo(10 - C.placeDistance, 1);
    m.tap(foe, BTN.FIRE);
    m.run(0.6);
    expect(m.damageTo(ally)).toBe(0);
    expect(wall.hp).toBe(C.hp - BOLT.directDamage);
    m.run(C.duration);
    expect(m.sim.barriers.length).toBe(0);
  });
});

describe('her waits', () => {
  it('follow the form on each button', () => {
    const m = new Match();
    const me = m.add('templar', 0, 0, 10, undefined, { alt: 1, q: 2, f: 1 });
    expect(me.hero!.cooldownMax).toEqual({
      alt: seconds(T.daymantle.cooldown),
      q: seconds(T.scouringLight.cooldown),
      f: seconds(T.steadfastLight.cooldown),
    });
  });
});
