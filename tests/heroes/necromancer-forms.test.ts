// The necromancer's other forms: two more ways to play each of his five
// buttons. The standard kit is tested in necromancer.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, NECROMANCER as N } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { COVER_X } from '../arena';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A necromancer on team 0 with the given forms, and a sturdy enemy to aim at. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const me = m.add('necromancer', 0, 0, distance, undefined, build);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(me, foe);
  return { m, me, foe };
};

describe('Knucklebones', () => {
  const K = N.knucklebones;

  it('lands every bone up close, fewer further off, and none at range', () => {
    const near = duel({ primary: 1 }, 3);
    near.m.tap(near.me, BTN.FIRE);
    near.m.run(0.5);
    expect(near.m.of('fire').map((e) => e.ability)).toEqual(Array(K.count).fill('knucklebone'));
    expect(near.m.damageTo(near.foe, 'knucklebones')).toBe(K.damage * K.count);

    const mid = duel({ primary: 1 }, 14);
    mid.m.tap(mid.me, BTN.FIRE);
    mid.m.run(0.5);
    expect(mid.m.damageTo(mid.foe, 'knucklebones')).toBeGreaterThan(0);
    expect(mid.m.damageTo(mid.foe, 'knucklebones')).toBeLessThan(K.damage * K.count);

    const far = duel({ primary: 1 }, 21);
    far.m.tap(far.me, BTN.FIRE);
    far.m.run(0.6);
    expect(far.m.damageTo(far.foe)).toBe(0);
  });

  it('does not pass through the one it hits', () => {
    const { m, me, foe } = duel({ primary: 1 }, 3);
    const behind = m.add('warrior', 1, 0, -2);
    m.run(0.3);
    m.clear();
    m.look(me, foe);
    m.tap(me, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(behind)).toBe(0);
  });
});

describe('Corpse-Candle', () => {
  const C = N.corpseCandle;

  it('follows the enemy he aimed at when they step aside', () => {
    const { m, me, foe } = duel({ primary: 2 }, 14);
    m.tap(me, BTN.FIRE);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['corpseCandle']);
    m.run(0.2);
    m.place(foe, 4, 0);
    m.run(1);
    expect(m.damageTo(foe, 'corpseCandle')).toBe(C.damage);
  });

  it('is lost against a wall when they step behind one', () => {
    const m = new Match();
    const me = m.add('necromancer', 0, COVER_X - 8, 0, undefined, { primary: 2 });
    const foe = m.add('warrior', 1, COVER_X - 4, 0);
    m.ready();
    m.look(me, foe);
    m.tap(me, BTN.FIRE);
    m.place(foe, COVER_X + 4, 0);
    m.run(1.5);
    expect(m.damageTo(foe)).toBe(0);
    expect(m.of('impact').map((e) => [e.kind, e.hitUnit])).toEqual([['corpseCandle', null]]);
  });

  it('flies straight when he aimed at no one', () => {
    const { m, me, foe } = duel({ primary: 2 }, 14);
    m.look(me, v3(14, 1, 14 - 14));
    m.tap(me, BTN.FIRE);
    m.run(C.lifetime + 0.2);
    expect(m.damageTo(foe)).toBe(0);
    expect(C.speed).toBeLessThan(N.marrowLance.speed / 3);
  });
});

describe('Ribcage', () => {
  const R = N.ribcage;

  it('hurts the enemy he aims at and holds them in place', () => {
    const { m, me, foe } = duel({ alt: 1 }, 10);
    m.tap(me, BTN.ALT);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['ribcage', foe.id]]);
    expect(m.count('channelStart')).toBe(0);
    expect(m.damageTo(foe, 'ribcage')).toBe(R.damage);
    expect(m.sim.isFrozen(foe)).toBe(true);
    expect(foe.rootAbility).toBe('ribcage');
    expect(me.hero!.cooldown.alt).toBeGreaterThan(seconds(R.cooldown) - 3);
    m.run(R.rootDuration + 0.1);
    expect(m.sim.isFrozen(foe)).toBe(false);
  });

  it('spends nothing with no one to aim at', () => {
    const { m, me } = duel({ alt: 1 }, 10);
    m.face(me, Math.PI);
    m.tap(me, BTN.ALT);
    expect(m.of('noTarget').map((e) => e.ability)).toEqual(['ribcage']);
    expect(me.hero!.cooldown.alt).toBe(0);
  });
});

describe('Brittle Hex', () => {
  const H = N.brittleHex;

  it('makes every blow on the cursed enemy land harder, whoever strikes it', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    const ally = m.add('templar', 0, 3, 10);
    m.run(0.3);
    m.clear();
    m.tap(me, BTN.ALT);
    expect(m.of('cast').map((e) => [e.ability, e.target])).toEqual([['brittleHex', foe.id]]);
    expect(m.damageTo(foe)).toBe(0);
    m.sim.damage(foe, 400, me, 'mine', foe.pos);
    m.sim.damage(foe, 400, ally, 'theirs', foe.pos);
    m.flush();
    expect(m.damageTo(foe, 'mine')).toBe(400 * H.damageTaken);
    expect(m.damageTo(foe, 'theirs')).toBe(400 * H.damageTaken);
    m.run(H.duration + 0.1);
    m.clear();
    m.sim.damage(foe, 400, me, 'mine', foe.pos);
    m.flush();
    expect(m.damageTo(foe, 'mine')).toBe(400);
  });

  it('is lifted by a cleanse', () => {
    const { m, me, foe } = duel({ alt: 2 }, 10);
    m.tap(me, BTN.ALT);
    m.sim.cleanse(foe);
    m.sim.damage(foe, 400, me, 'mine', foe.pos);
    m.flush();
    expect(m.damageTo(foe, 'mine')).toBe(400);
  });
});

describe('Charnel Rush', () => {
  const C = N.charnelRush;

  it('raises three that sprint at the enemy and burst on reaching them', () => {
    const { m, me, foe } = duel({ q: 1 }, 10);
    m.tap(me, BTN.Q);
    const rushers = m.summons('rusher');
    expect(rushers.length).toBe(C.count);
    expect(rushers.every((r) => r.maxHp === C.hp)).toBe(true);
    expect(C.hp).toBeLessThan(N.raiseThralls.hp);
    expect(C.speed).toBeGreaterThan(N.raiseThralls.speed);
    m.run(2);
    expect(m.of('burst').map((e) => e.ability)).toEqual(Array(C.count).fill('charnelRush'));
    expect(m.damageTo(foe, 'charnelRush')).toBeGreaterThan(C.edgeDamage * C.count);
    expect(m.damageTo(foe, 'charnelRush')).toBeLessThanOrEqual(C.centerDamage * C.count);
    expect(m.summons('rusher').length).toBe(0);
  });

  it('does nothing if they are cut down on the way', () => {
    const { m, me, foe } = duel({ q: 1 }, 20);
    m.tap(me, BTN.Q);
    for (const r of m.summons('rusher')) m.sim.damage(r, 999, foe, 'test', r.pos);
    m.run(3);
    expect(m.count('burst')).toBe(0);
    expect(m.damageTo(foe)).toBe(0);
  });
});

describe('Bone Thane', () => {
  const B = N.boneThane;

  it('raises one tough skeleton that stays by him and leaves far enemies alone', () => {
    const { m, me, foe } = duel({ q: 2 }, 22);
    m.tap(me, BTN.Q);
    const thanes = m.summons('boneThane');
    expect(thanes.length).toBe(1);
    const thane = thanes[0]!;
    expect(thane.maxHp).toBe(B.hp);
    expect(B.hp).toBeGreaterThan(N.raiseThralls.hp * 2);
    m.run(3);
    expect(m.damageTo(foe)).toBe(0);
    expect(Math.hypot(thane.pos.x - me.pos.x, thane.pos.z - me.pos.z)).toBeLessThan(B.postDistance + 0.8);
    // He walks, and it comes along.
    m.run(1.5, [[me, { moveX: 1 }]]);
    m.run(1);
    expect(Math.hypot(thane.pos.x - me.pos.x, thane.pos.z - me.pos.z)).toBeLessThan(B.postDistance + 0.8);
  });

  it('fights whoever comes near him', () => {
    const { m, me, foe } = duel({ q: 2 }, 5);
    m.tap(me, BTN.Q);
    m.run(2.5);
    expect(m.damageTo(foe, 'boneThane')).toBeGreaterThanOrEqual(B.damage * 2);
  });
});

describe('Barrow Sleep', () => {
  const B = N.barrowSleep;

  it('puts him out of reach where he stands, and mends him', () => {
    const { m, me, foe } = duel({ f: 1 }, 10);
    m.sim.damage(me, 900, foe, 'test', me.pos);
    m.run(2);
    m.clear();
    const at = { ...me.pos };
    m.tap(me, BTN.F, { moveZ: 1 });
    expect(m.of('cast').map((e) => e.ability)).toEqual(['barrowSleep']);
    expect(me.hero!.stance).toBe('barrow');
    expect(m.sim.isPhased(me)).toBe(true);
    m.run(1, [[me, { moveZ: 1, buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(0);
    expect(Math.hypot(me.pos.x - at.x, me.pos.z - at.z)).toBeLessThan(0.05);
    expect(m.sim.damage(me, 500, foe, 'test', me.pos)).toBe(0);
    m.run(B.duration - 1 + 0.1);
    expect(m.healingTo(me, 'barrowSleep')).toBe(B.mend * (B.duration / B.interval));
    expect(me.hero!.stance).toBe('');
    expect(m.sim.isPhased(me)).toBe(false);
    m.run(0.5, [[me, { moveZ: 1 }]]);
    expect(at.z - me.pos.z).toBeGreaterThan(1);
  });

  it('shows on the meter how long he has left in the earth', () => {
    const { m, me } = duel({ f: 1 }, 10);
    m.tap(me, BTN.F);
    expect(me.hero!.gauge).toBeGreaterThan(0.95);
    m.run(B.duration / 2);
    expect(me.hero!.gauge).toBeGreaterThan(0.4);
    expect(me.hero!.gauge).toBeLessThan(0.6);
    m.run(B.duration / 2 + 0.1);
    expect(me.hero!.gauge).toBe(0);
  });
});

describe('Cold Passage', () => {
  const C = N.coldPassage;

  it('rushes him through an enemy as mist, hurting and slowing them once', () => {
    const { m, me, foe } = duel({ f: 2 }, 4);
    m.tap(me, BTN.F, { moveZ: 1 });
    expect(m.of('cast').map((e) => e.ability)).toEqual(['coldPassage']);
    expect(me.hero!.stance).toBe('mist');
    expect(m.sim.damage(me, 500, foe, 'test', me.pos)).toBe(0);
    m.run(C.duration + 0.1);
    expect(me.pos.z).toBeLessThan(-1.5);
    expect(m.damageTo(foe, 'coldPassage')).toBe(C.damage);
    expect(m.sim.speedFactor(foe)).toBe(C.enemySpeed);
    expect(me.hero!.stance).toBe('');
    m.run(C.enemyDuration);
    expect(m.sim.speedFactor(foe)).toBe(1);
  });

  it('slips a root', () => {
    const { m, me } = duel({ f: 2 }, 12);
    m.sim.applyRoot(me, 3, 'test');
    m.tap(me, BTN.F, { moveZ: 1 });
    m.run(C.duration + 0.1);
    expect(12 - me.pos.z).toBeGreaterThan(C.speed * C.duration * 0.8);
  });
});

describe('Bonetide', () => {
  const B = N.bonetide;

  it('raises six thralls around him, and what they do does not fill the next one', () => {
    const { m, me, foe } = duel({ ult: 1 }, 6);
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['bonetide']);
    expect(m.summons('tideThrall').length).toBe(B.count);
    expect(m.summons('ossuaryGiant').length).toBe(0);
    m.run(4);
    expect(m.damageTo(foe, 'bonetide')).toBeGreaterThan(N.raiseThralls.damage * B.count);
    // Only the slow fill of time has gone in.
    expect(me.hero!.ult).toBeLessThan(3);
    m.run(B.duration);
    expect(m.summons('tideThrall').length).toBe(0);
  });
});

describe('Pale Acre', () => {
  const P = N.paleAcre;

  it('blights the ground he aims at: enemies on it are hurt and slowed, and he is mended', () => {
    const { m, me, foe } = duel({ ult: 2 }, 20);
    const off = m.add('warrior', 1, 14, 0);
    m.sim.damage(me, 900, foe, 'test', me.pos);
    m.run(2);
    m.clear();
    m.look(me, v3(0, 0, 0));
    m.charge(me);
    m.tap(me, BTN.ULT);
    const acre = m.sim.zones[0]!;
    expect(acre.kind).toBe('paleAcre');
    expect(Math.hypot(acre.pos.x, acre.pos.z)).toBeLessThan(0.5);
    m.run(1.2);
    // Pulses at 0, 0.5 and 1 second.
    expect(m.damageTo(foe, 'paleAcre')).toBe(P.damage * 3);
    expect(m.sim.speedFactor(foe)).toBe(P.enemySpeed);
    expect(m.healingTo(me, 'paleAcre')).toBe(P.damage * P.healShare * 3);
    expect(m.damageTo(off)).toBe(0);
    expect(me.hero!.ult).toBeLessThan(2);
    m.run(P.duration);
    expect(m.sim.zones.length).toBe(0);
    expect(m.sim.speedFactor(foe)).toBe(1);
  });
});

describe('his waits', () => {
  it('follow the form on each button', () => {
    const m = new Match();
    const me = m.add('necromancer', 0, 0, 10, undefined, { alt: 2, q: 1, f: 1 });
    expect(me.hero!.cooldownMax).toEqual({
      alt: seconds(N.brittleHex.cooldown),
      q: seconds(N.charnelRush.cooldown),
      f: seconds(N.barrowSleep.cooldown),
    });
  });
});
