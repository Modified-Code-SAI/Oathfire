import { beforeAll, describe, expect, it } from 'vitest';
import { CLERIC as C, COMBAT } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { COVER_X, LEDGE } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A cleric with a hurt friend 8 m ahead and an enemy well beyond. */
const ward = () => {
  const m = new Match();
  const cle = m.add('cleric', 0, 0, 20);
  const friend = m.add('warrior', 0, 0, 12);
  const foe = m.add('pyromancer', 1, 0, -8);
  m.ready();
  m.look(cle, friend);
  m.sim.damage(friend, 2000, foe, 'test', friend.pos);
  m.run(COMBAT.underFireWindow + 0.2);
  m.clear();
  return { m, cle, friend, foe };
};

describe('Rebuke', () => {
  it('hits for its damage at its set rhythm', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 10);
    const foe = m.add('warrior', 1, 0, 0);
    m.ready();
    m.look(cle, foe);
    m.run(C.rebuke.interval * 2 + 0.05, [[cle, { buttons: BTN.FIRE }]]);
    m.run(0.3);
    expect(m.count('fire')).toBe(3);
    expect(m.damageTo(foe, 'rebuke')).toBe(C.rebuke.damage * 3);
  });
});

describe('Mending Light', () => {
  const M = C.mendingLight;

  it('heals the ally the cleric is looking at', () => {
    const { m, cle, friend } = ward();
    m.tap(cle, BTN.ALT);
    expect(m.healingTo(friend, 'mendingLight')).toBe(M.heal);
    expect(cle.hero!.cooldown.alt).toBeGreaterThan(0);
    expect(m.of('cast')[0]!.target).toBe(friend.id);
  });

  it('held down, heals again each time it is ready', () => {
    const { m, cle, friend } = ward();
    friend.hp = 100;
    m.run(M.cooldown * 2 + 0.2, [[cle, { buttons: BTN.ALT }]]);
    expect(m.healingTo(friend, 'mendingLight')).toBe(M.heal * 3);
  });

  it('heals less while the ally is taking damage', () => {
    const { m, cle, friend, foe } = ward();
    m.sim.damage(friend, 100, foe, 'test', friend.pos);
    m.tap(cle, BTN.ALT);
    expect(m.healingTo(friend, 'mendingLight')).toBe(Math.round(M.heal * COMBAT.underFireHealing));
  });

  it('with no ally in view and nothing wrong with her, nothing is spent', () => {
    const { m, cle, friend } = ward();
    m.face(cle, Math.PI, 0);
    m.run(0.5, [[cle, { buttons: BTN.ALT }]]);
    expect(m.healingTo(friend)).toBe(0);
    expect(m.healingTo(cle)).toBe(0);
    expect(m.count('cast')).toBe(0);
    expect(cle.hero!.cooldown.alt).toBe(0);
  });

  it('heals the cleric herself when she is hurt and aims at nobody', () => {
    const { m, cle, friend, foe } = ward();
    m.sim.damage(cle, 1500, foe, 'test', cle.pos);
    m.run(COMBAT.underFireWindow + 0.2);
    m.clear();
    m.face(cle, Math.PI, 0);
    m.tap(cle, BTN.ALT);
    expect(m.healingTo(cle, 'mendingLight')).toBe(M.heal);
    expect(m.healingTo(friend)).toBe(0);
    expect(cle.hero!.cooldown.alt).toBeGreaterThan(0);
    expect(m.of('cast')[0]!.target).toBe(cle.id);
    // Held, it keeps mending her at the same rhythm, and stops spending once she is whole.
    m.run(M.cooldown * 4, [[cle, { buttons: BTN.ALT }]]);
    expect(m.healingTo(cle, 'mendingLight')).toBe(1500);
    expect(cle.hp).toBe(cle.maxHp);
    m.run(M.cooldown + 0.1);
    m.clear();
    m.run(0.5, [[cle, { buttons: BTN.ALT }]]);
    expect(m.count('cast')).toBe(0);
    expect(cle.hero!.cooldown.alt).toBe(0);
  });

  it('goes to the ally she aims at, not to herself, even when she is hurt too', () => {
    const { m, cle, friend, foe } = ward();
    m.sim.damage(cle, 1500, foe, 'test', cle.pos);
    m.run(COMBAT.underFireWindow + 0.2);
    m.clear();
    m.tap(cle, BTN.ALT);
    expect(m.healingTo(friend, 'mendingLight')).toBe(M.heal);
    expect(m.healingTo(cle)).toBe(0);
  });

  it('cannot reach an ally behind a wall', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, COVER_X - 5, 0);
    const friend = m.add('warrior', 0, COVER_X + 3, 0);
    const foe = m.add('pyromancer', 1, 0, -20);
    m.ready();
    m.sim.damage(friend, 1000, foe, 'test', friend.pos);
    m.run(2);
    m.clear();
    m.look(cle, friend);
    m.run(0.5, [[cle, { buttons: BTN.ALT }]]);
    expect(m.healingTo(friend)).toBe(0);
  });

  it('never heals an enemy', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 10);
    const foe = m.add('warrior', 1, 0, 0);
    m.ready();
    m.sim.damage(foe, 1000, cle, 'test', foe.pos);
    m.run(2);
    m.clear();
    m.look(cle, foe);
    m.run(0.5, [[cle, { buttons: BTN.ALT }]]);
    expect(m.healingTo(foe)).toBe(0);
  });
});

describe('Vigil', () => {
  const V = C.vigil;

  it('lays healing ground where the cleric aims', () => {
    const { m, cle, friend } = ward();
    const elsewhere = m.add('druid', 0, 14, 12);
    m.sim.damage(elsewhere, 1000, friend, 'test', elsewhere.pos); // No friendly fire: this does nothing.
    m.look(cle, v3(0, 0, 12));
    m.tap(cle, BTN.Q);
    expect(m.sim.zones.length).toBe(1);
    expect(m.sim.zones[0]!.pos.z).toBeCloseTo(12, 0);
    expect(cle.hero!.cooldown.q).toBeGreaterThan(0);
    m.run(V.duration + 0.3);
    const pulses = V.duration / V.interval;
    expect(m.healingTo(friend, 'vigil')).toBeGreaterThanOrEqual(V.heal * (pulses - 1));
    expect(m.healingTo(friend, 'vigil')).toBeLessThanOrEqual(V.heal * (pulses + 1));
    expect(m.sim.zones.length).toBe(0);
  });

  it('heals the cleric too, and nobody outside it', () => {
    const { m, cle, friend, foe } = ward();
    m.sim.damage(cle, 800, foe, 'test', cle.pos);
    m.run(2);
    m.clear();
    m.look(cle, v3(0, 0, 21));
    m.tap(cle, BTN.Q);
    m.run(2);
    expect(m.healingTo(cle, 'vigil')).toBeGreaterThan(0);
    expect(m.healingTo(friend, 'vigil')).toBe(0);
  });
});

describe('Shielding Vow', () => {
  const S = C.shieldingVow;

  it('shields the ally she aims at and herself, each in full, from where she stands', () => {
    const { m, cle, friend } = ward();
    const from = { x: cle.pos.x, z: cle.pos.z };
    m.tap(cle, BTN.F);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['shieldingVow', friend.id]]);
    expect(friend.shield).toBe(S.shield);
    expect(cle.shield).toBe(S.shield);
    expect(m.of('shield').map((e) => [e.target, e.amount]).sort()).toEqual([[cle.id, S.shield], [friend.id, S.shield]].sort());
    expect(cle.hero!.dash).toBeNull();
    expect(cle.hero!.cooldown.f).toBe(seconds(S.cooldown));
    m.run(0.5);
    expect(Math.hypot(cle.pos.x - from.x, cle.pos.z - from.z)).toBeLessThan(0.05);
    m.run(S.shieldDuration);
    expect(friend.shield).toBe(0);
    expect(cle.shield).toBe(0);
  });

  it('is hers alone, in full, when there is no ally in her aim', () => {
    const { m, cle, friend } = ward();
    m.face(cle, Math.PI, 0);
    m.tap(cle, BTN.F);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['shieldingVow', cle.id]]);
    expect(cle.shield).toBe(S.shield);
    expect(friend.shield).toBe(0);
  });

  it('soaks up harm before health does', () => {
    const { m, cle, friend, foe } = ward();
    m.tap(cle, BTN.F);
    const before = friend.hp;
    m.sim.damage(friend, S.shield + 100, foe, 'test', friend.pos);
    expect(friend.shield).toBe(0);
    expect(friend.hp).toBe(before - 100);
  });

  it('works while she is rooted', () => {
    const { m, cle, friend } = ward();
    m.sim.applyRoot(cle, 3, 'test');
    m.tap(cle, BTN.F);
    expect(friend.shield).toBe(S.shield);
    expect(cle.shield).toBe(S.shield);
  });
});

// Winged Vow is the second form of F. It is tested here beside the standard one, as it was the standard one first.
describe('Winged Vow', () => {
  const V = C.wingedVow;

  it('flies the cleric to the ally in view and shields them both', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 22, undefined, { f: 1 });
    const friend = m.add('warrior', 0, 0, 4);
    m.ready();
    m.look(cle, friend);
    m.tap(cle, BTN.F);
    expect(cle.hero!.dash).not.toBe(null);
    expect(cle.hero!.cooldown.f).toBeGreaterThan(0);
    m.run(1);
    expect(cle.hero!.dash).toBe(null);
    expect(Math.hypot(cle.pos.x - friend.pos.x, cle.pos.z - friend.pos.z)).toBeLessThan(V.arriveDistance + 1);
    expect(friend.shield).toBe(V.allyShield);
    expect(cle.shield).toBe(V.selfShield);
    m.run(V.shieldDuration);
    expect(friend.shield).toBe(0);
  });

  it('can fly up to an ally on a ledge', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, LEDGE.x + 12, LEDGE.z, undefined, { f: 1 });
    const friend = m.add('warrior', 0, LEDGE.x, LEDGE.z);
    m.place(friend, LEDGE.x, LEDGE.z, LEDGE.top + 0.05);
    m.ready();
    expect(friend.pos.y).toBeGreaterThan(LEDGE.top - 0.1);
    m.look(cle, friend);
    m.tap(cle, BTN.F);
    m.run(1.2);
    expect(cle.pos.y).toBeGreaterThan(LEDGE.top - 0.1);
    expect(cle.grounded).toBe(true);
    expect(friend.shield).toBe(V.allyShield);
  });

  it('follows an ally who moves during the flight', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 22, undefined, { f: 1 });
    const friend = m.add('warrior', 0, 0, 4);
    m.ready();
    m.look(cle, friend);
    m.tap(cle, BTN.F);
    for (let i = 0; i < 90 && cle.hero!.dash; i++) m.ticks(1, [[friend, { moveX: 1 }]]);
    expect(cle.hero!.dash).toBe(null);
    expect(friend.pos.x).toBeGreaterThan(2);
    expect(Math.hypot(cle.pos.x - friend.pos.x, cle.pos.z - friend.pos.z)).toBeLessThan(V.arriveDistance + 0.6);
    expect(friend.shield).toBe(V.allyShield);
  });

  it('with no ally in view, is a short dash forward with a small shield', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, 0, 22, undefined, { f: 1 });
    m.ready();
    m.tap(cle, BTN.F);
    m.run(0.6);
    expect(22 - cle.pos.z).toBeGreaterThan(V.hopSpeed * V.hopTime - 0.5);
    expect(22 - cle.pos.z).toBeLessThan(V.hopSpeed * V.hopTime + 1.5);
    expect(cle.shield).toBe(V.selfShield);
  });
});

describe('Chorus of Dawn', () => {
  const X = C.chorusOfDawn;

  it('does nothing until the ultimate is charged', () => {
    const { m, cle, friend } = ward();
    m.tap(cle, BTN.ULT);
    expect(m.healingTo(friend)).toBe(0);
  });

  it('heals every ally in sight at once, keeps mending them, and frees them', () => {
    const m = new Match();
    const cle = m.add('cleric', 0, COVER_X - 6, 0);
    const friend = m.add('warrior', 0, COVER_X - 6, 14);
    const hidden = m.add('druid', 0, COVER_X + 3, 0);
    const foe = m.add('pyromancer', 1, -10, -20);
    m.ready();
    for (const u of [cle, friend, hidden]) m.sim.damage(u, 1900, foe, 'test', u.pos);
    m.run(2);
    m.sim.addEffect(friend, 'slow', foe, 'test', 10, 0.5);
    m.sim.applyRoot(friend, 5, 'test');
    m.clear();
    m.charge(cle);
    m.tap(cle, BTN.ULT);
    expect(cle.hero!.ult).toBeLessThan(0.1);
    expect(m.healingTo(friend, 'chorusOfDawn')).toBe(X.heal);
    expect(m.healingTo(cle, 'chorusOfDawn')).toBe(X.heal);
    expect(m.healingTo(hidden)).toBe(0); // Behind the wall, out of sight.
    expect(m.of('burst')[0]!.hits).toBe(2);
    expect(m.sim.isFrozen(friend)).toBe(false);
    expect(m.sim.hasEffect(friend, 'slow')).toBe(false);
    m.run(X.mendDuration + 0.5);
    // The warrior was missing 1900: 1500 at once, then the rest from the mending.
    expect(friend.hp).toBe(friend.maxHp);
    expect(m.healingTo(friend, 'chorusOfDawn')).toBe(1900);
    // Its own healing does not refill the ultimate.
    expect(cle.hero!.ult).toBeLessThan(2.5);
  });
});

describe('Ultimate charge', () => {
  it('comes from healing allies as well as from damage', () => {
    const { m, cle, friend } = ward();
    const before = cle.hero!.ult;
    m.tap(cle, BTN.ALT);
    const healed = m.healingTo(friend, 'mendingLight');
    const passive = 100 / C.ultPassiveFillTime / 60;
    expect(cle.hero!.ult - before).toBeCloseTo(passive + (healed / C.ultHealToFill!) * 100, 3);
  });

  it('does not come from healing yourself', () => {
    const { m, cle, foe } = ward();
    m.sim.damage(cle, 800, foe, 'test', cle.pos);
    m.run(2);
    m.clear();
    const before = cle.hero!.ult;
    m.look(cle, v3(0, 0, 21));
    m.tap(cle, BTN.Q);
    m.run(1);
    expect(m.healingTo(cle, 'vigil')).toBeGreaterThan(0);
    const passive = (100 / C.ultPassiveFillTime) * (1 + 1 / 60);
    expect(cle.hero!.ult - before).toBeCloseTo(passive, 3);
  });
});
