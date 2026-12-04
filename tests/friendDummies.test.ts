// The yard's friendly dummies: friends to practise heals and shields on, which start hurt and lose health again.

import { beforeAll, describe, expect, it } from 'vitest';
import { CLERIC, FRIEND_DUMMY } from '../src/sim/data';
import { YARD } from '../src/sim/maps/yard';
import { initPhysics } from '../src/sim/physics';
import { TEAM_FRIENDS, friendRest } from '../src/sim/sim';
import { BTN, type Unit } from '../src/sim/types';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const friends = (m: Match): Unit[] => m.sim.units.filter((u) => u.dummy?.friendly);
const wounded = (m: Match): Unit => friends(m).find((u) => u.dummy!.friendly === 'wounded')!;
const struck = (m: Match): Unit => friends(m).find((u) => u.dummy!.friendly === 'struck')!;

/** The yard as it is practised in, with a hero standing a few metres south of the friends and looking at `at`. */
const yard = (hero: 'cleric' | 'pyromancer', at: (m: Match) => Unit): { m: Match; u: Unit; friend: Unit } => {
  const m = new Match(YARD, true);
  const u = m.add(hero, 0, 12.5, 23);
  m.ready();
  const friend = at(m);
  m.look(u, friend);
  return { m, u, friend };
};

describe('friendly dummies', () => {
  it('stand in the yard on the practising hero\'s side, hurt from the start', () => {
    const m = new Match(YARD, true);
    const all = friends(m);
    expect(all.map((u) => u.dummy!.friendly).sort()).toEqual(['struck', 'wounded', 'wounded']);
    for (const u of all) {
      expect(u.team).toBe(TEAM_FRIENDS);
      expect(u.maxHp).toBe(FRIEND_DUMMY.maxHp);
      expect(u.hp).toBe(friendRest(u, u.dummy!.friendly!));
      expect(u.hp).toBeLessThan(u.maxHp * 0.5);
    }
  });

  it('take the whole of a heal, which shows as a heal event', () => {
    const { m, u, friend } = yard('cleric', wounded);
    const before = friend.hp;
    m.tap(u, BTN.ALT);
    expect(m.healingTo(friend, 'mendingLight')).toBe(CLERIC.mendingLight.heal);
    expect(friend.hp).toBe(before + CLERIC.mendingLight.heal);
  });

  it('hold their health a while after a heal, then sink back to where they started', () => {
    const { m, u, friend } = yard('cleric', wounded);
    const rest = friend.hp;
    m.tap(u, BTN.ALT);
    const healed = friend.hp;
    m.run(FRIEND_DUMMY.wounded.pause - 0.3);
    expect(friend.hp).toBe(healed);
    m.run(1);
    expect(friend.hp).toBeLessThan(healed);
    m.run(CLERIC.mendingLight.heal / FRIEND_DUMMY.wounded.sink + 1);
    expect(friend.hp).toBe(rest);
    // And can be healed again just the same.
    m.clear();
    m.tap(u, BTN.ALT);
    expect(m.healingTo(friend, 'mendingLight')).toBe(CLERIC.mendingLight.heal);
  });

  it('are not hurt by their own side\'s shots, which pass through them', () => {
    const { m, u, friend } = yard('pyromancer', wounded);
    m.run(1.5, [[u, { buttons: BTN.FIRE }]]);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.of('impact').some((e) => e.hitUnit === friend.id)).toBe(false);
    expect(friend.hp).toBe(friendRest(friend, 'wounded'));
    expect(m.count('fire')).toBeGreaterThan(1);
  });

  it('take a shield, and the one under fire spends it before its health', () => {
    const { m, u, friend } = yard('cleric', struck);
    // Heal it first, so that it has health to lose.
    m.tap(u, BTN.ALT);
    m.run(0.1);
    const healed = friend.hp;
    m.tap(u, BTN.F);
    expect(friend.shield).toBe(CLERIC.shieldingVow.shield);
    expect(m.of('shield').some((e) => e.target === friend.id && e.ability === 'shieldingVow')).toBe(true);
    m.run(1);
    // A second of fire came off the shield, and none off its health.
    expect(friend.shield).toBe(CLERIC.shieldingVow.shield - FRIEND_DUMMY.struck.sink);
    expect(friend.hp).toBe(healed);
    m.run(CLERIC.shieldingVow.shield / FRIEND_DUMMY.struck.sink + 0.5);
    expect(friend.shield).toBe(0);
    expect(friend.hp).toBeLessThan(healed);
  });

  it('under fire, lose health all the time but never past where they started', () => {
    const { m, u, friend } = yard('cleric', struck);
    m.tap(u, BTN.ALT);
    const healed = friend.hp;
    m.run(1);
    expect(friend.hp).toBe(healed - FRIEND_DUMMY.struck.sink);
    m.run(30);
    expect(friend.hp).toBe(friendRest(friend, 'struck'));
    expect(friend.alive).toBe(true);
  });

  it('fill a healer\'s ultimate as healing a friend does', () => {
    const { m, u } = yard('cleric', wounded);
    u.hero!.ult = 0;
    m.tap(u, BTN.ALT);
    expect(u.hero!.ult).toBeGreaterThan(0);
  });

  it('keep the enemy dummies as they were: they mend to full when left alone', () => {
    const m = new Match(YARD, true);
    const target = m.sim.units.find((t) => t.dummy && !t.dummy.friendly)!;
    expect(target.hp).toBe(target.maxHp);
    expect(target.team).not.toBe(TEAM_FRIENDS);
    m.run(10);
    expect(target.hp).toBe(target.maxHp);
  });
});
