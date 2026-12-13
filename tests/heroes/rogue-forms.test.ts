// The rogue's other forms: two more ways to play each of her five buttons.
// The standard kit is tested in rogue.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, ROGUE as R } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { Match, seconds } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A rogue on team 0 with the given forms, and a sturdy enemy to aim at. The enemy faces south, toward her. */
const duel = (build: Partial<Build>, distance: number) => {
  const m = new Match();
  const me = m.add('rogue', 0, 0, distance, undefined, build);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(me, foe);
  return { m, me, foe };
};

describe('Knifework', () => {
  const K = R.knifework;

  it('slashes whoever is in reach, at a quick rhythm, and throws nothing', () => {
    const { m, me, foe } = duel({ primary: 1 }, 2.4);
    const far = m.add('warrior', 1, 0, -6);
    m.run(0.3);
    m.clear();
    m.run(1, [[me, { buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBe(0);
    // Slashes at 0, 0.3, 0.6 and 0.9 seconds.
    expect(m.of('melee').map((e) => e.ability)).toEqual(['knifework', 'knifework', 'knifework', 'knifework']);
    expect(m.damageTo(foe, 'knifework')).toBe(K.damage * 4);
    expect(m.damageTo(far)).toBe(0);
  });

  it('cuts deeper into a back', () => {
    const m = new Match();
    const me = m.add('rogue', 0, 0, -2.4, undefined, { primary: 1 });
    const foe = m.add('warrior', 1, 0, 0);
    m.ready();
    m.look(me, foe);
    m.tap(me, BTN.FIRE);
    expect(m.damageTo(foe, 'knifework')).toBe(K.damage * K.backShare);
  });
});

describe('Barbed Knives', () => {
  const B = R.barbedKnives;

  it('scale with proximity on impact and leave a full bleed even at range', () => {
    const close = duel({ primary: 2 }, 4);
    close.m.tap(close.me, BTN.FIRE);
    close.m.run(0.5);
    const nearHit = close.m.damageTo(close.foe, 'barbedKnives');
    expect(nearHit).toBe(Math.round(B.damage * R.distanceScale.nearShare));

    const { m, me, foe } = duel({ primary: 2 }, 28);
    m.tap(me, BTN.FIRE);
    m.run(B.bleedDuration + 0.8);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['barbedKnife']);
    expect(m.damageTo(foe, 'barbedKnives')).toBeLessThan(B.damage);
    expect(m.damageTo(foe, 'barbedKnives')).toBeLessThan(nearHit);
    expect(m.damageTo(foe, 'bleed')).toBe(B.bleedDamage * (B.bleedDuration / B.bleedInterval));
  });

  it('are thrown less often than her knives, and the bleed does not stack', () => {
    const { m, me, foe } = duel({ primary: 2 }, 8);
    m.run(1, [[me, { buttons: BTN.FIRE }]]);
    // Thrown at 0, 0.4 and 0.8 seconds.
    expect(m.count('fire')).toBe(3);
    expect(foe.effects.filter((e) => e.kind === 'dot' && e.ability === 'bleed').length).toBe(1);
    expect(B.interval).toBeGreaterThan(R.throwingKnives.interval);
  });
});

describe('Hemlock Flask', () => {
  const H = R.hemlockFlask;

  it('breaks into a cloud that poisons enemies for as long as they stay in it', () => {
    const { m, me, foe } = duel({ alt: 1 }, 14);
    const ally = m.add('cleric', 0, 0, 16);
    m.run(0.3);
    m.clear();
    m.look(me, v3(0, 0, 4));
    m.tap(me, BTN.ALT);
    expect(m.of('fire').map((e) => e.ability)).toEqual(['hemlockFlask']);
    expect(me.hero!.cooldown.alt).toBeGreaterThan(seconds(H.cooldown) - 3);
    m.run(1.5);
    const cloud = m.sim.zones[0]!;
    expect(cloud.kind).toBe('hemlockCloud');
    expect(cloud.radius).toBe(H.cloudRadius);
    m.place(foe, cloud.pos.x, cloud.pos.z);
    m.place(ally, cloud.pos.x + 1, cloud.pos.z);
    m.clear();
    m.run(1.6);
    const sofar = m.damageTo(foe, 'hemlock');
    expect(sofar).toBeGreaterThanOrEqual(H.poisonDamage * 2);
    expect(m.damageTo(ally)).toBe(0);
    // Out of the cloud, the poison stops within a beat.
    m.place(foe, 0, -20);
    m.run(2);
    expect(m.damageTo(foe, 'hemlock')).toBeLessThanOrEqual(sofar + H.poisonDamage);
    m.run(H.cloudDuration);
    expect(m.sim.zones.length).toBe(0);
  });

  it('hurts the one the flask itself strikes, harder up close', () => {
    const { m, me, foe } = duel({ alt: 1 }, 4);
    m.tap(me, BTN.ALT);
    m.run(0.5);
    expect(m.damageTo(foe, 'hemlockFlask')).toBe(Math.round(H.damage * R.distanceScale.nearShare));
    expect(m.sim.zones.length).toBe(1);
  });
});

describe('Strewn Caltrops', () => {
  const C = R.strewnCaltrops;

  it('lays ground that stings and slows the enemies on it', () => {
    const { m, me, foe } = duel({ alt: 2 }, 9);
    m.look(me, v3(0, 0, 1));
    m.tap(me, BTN.ALT);
    expect(m.count('fire')).toBe(0);
    const patch = m.sim.zones[0]!;
    expect(patch.kind).toBe('caltrops');
    expect(Math.hypot(patch.pos.x, patch.pos.z - 1)).toBeLessThan(0.5);
    m.run(1.2);
    // Pulses at 0, 0.5 and 1 second.
    expect(m.damageTo(foe, 'strewnCaltrops')).toBe(C.damage * 3);
    expect(m.sim.speedFactor(foe)).toBe(C.enemySpeed);
    m.run(C.duration);
    expect(m.sim.zones.length).toBe(0);
    expect(m.sim.speedFactor(foe)).toBe(1);
  });

  it('can be thrown no further than its range', () => {
    const { m, me } = duel({ alt: 2 }, 20);
    m.look(me, v3(0, 0, -20));
    m.tap(me, BTN.ALT);
    const patch = m.sim.zones[0]!;
    expect(Math.hypot(patch.pos.x - me.pos.x, patch.pos.z - me.pos.z)).toBeLessThan(C.range + 0.1);
  });
});

describe('Slip Away', () => {
  const S = R.slipAway;

  it('frees her, hides her for a moment and mends her', () => {
    const { m, me, foe } = duel({ q: 1 }, 10);
    m.sim.damage(me, 700, foe, 'test', me.pos);
    m.run(2);
    m.sim.applyRoot(me, 4, 'test');
    m.sim.addEffect(me, 'slow', foe, 'test', 4, 0.5);
    m.clear();
    m.tap(me, BTN.Q);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['slipAway']);
    expect(m.sim.isFrozen(me)).toBe(false);
    expect(m.sim.speedFactor(me)).toBe(1);
    expect(m.sim.isStealthed(me)).toBe(true);
    expect(me.hero!.stance).toBe('veiled');
    m.run(S.mendDuration + 0.1);
    expect(m.healingTo(me, 'slipAway')).toBe(S.mend * (S.mendDuration / S.mendInterval));
    m.run(S.duration - S.mendDuration);
    expect(m.sim.isStealthed(me)).toBe(false);
    expect(S.duration).toBeLessThan(R.nightshroud.duration);
  });

  it('keeps mending when an attack ends the hiding', () => {
    const { m, me, foe } = duel({ q: 1 }, 10);
    m.sim.damage(me, 700, foe, 'test', me.pos);
    m.run(2);
    m.clear();
    m.tap(me, BTN.Q);
    m.tap(me, BTN.FIRE);
    expect(m.sim.isStealthed(me)).toBe(false);
    expect(me.hero!.stance).toBe('');
    m.run(S.mendDuration + 0.1);
    expect(m.healingTo(me, 'slipAway')).toBe(S.mend * (S.mendDuration / S.mendInterval));
  });

  it('shows on the meter how long the hiding has left', () => {
    const { m, me } = duel({ q: 1 }, 10);
    m.tap(me, BTN.Q);
    expect(me.hero!.gauge).toBeGreaterThan(0.95);
    m.run(S.duration / 2);
    expect(me.hero!.gauge).toBeGreaterThan(0.4);
    expect(me.hero!.gauge).toBeLessThan(0.6);
    m.run(S.duration / 2 + 0.1);
    expect(me.hero!.gauge).toBe(0);
  });
});

describe('Blood Up', () => {
  const B = R.bloodUp;

  it('quickens her feet and her hands for a few seconds, in plain sight', () => {
    const { m, me } = duel({ q: 2 }, 10);
    m.tap(me, BTN.Q);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['bloodUp']);
    expect(m.sim.isStealthed(me)).toBe(false);
    expect(m.sim.speedFactor(me)).toBe(B.moveSpeed);
    expect(me.hero!.gauge).toBeGreaterThan(0.9);
    m.clear();
    m.run(1, [[me, { buttons: BTN.FIRE }]]);
    const quick = m.count('fire');
    m.run(B.duration);
    expect(m.sim.speedFactor(me)).toBe(1);
    expect(me.hero!.gauge).toBe(0);
    m.clear();
    m.run(1, [[me, { buttons: BTN.FIRE }]]);
    expect(quick).toBeGreaterThan(m.count('fire'));
  });
});

describe('Run Through', () => {
  const T = R.runThrough;

  it('dashes through everyone in her way, cutting each once, with no way back', () => {
    const { m, me, foe } = duel({ f: 1 }, 5);
    const next = m.add('warrior', 1, 0, -2);
    m.run(0.3);
    m.clear();
    m.look(me, foe);
    m.tap(me, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['runThrough']);
    expect(m.count('teleport')).toBe(0);
    m.run(T.duration + 0.1);
    expect(m.damageTo(foe, 'runThrough')).toBe(T.damage);
    expect(m.damageTo(next, 'runThrough')).toBe(T.damage);
    expect(me.pos.z).toBeLessThan(-2.5);
    // A second press does not take her back.
    const at = me.pos.z;
    m.tap(me, BTN.F);
    m.run(0.2);
    expect(Math.abs(me.pos.z - at)).toBeLessThan(0.5);
    expect(me.hero!.gauge).toBe(0);
  });
});

describe('Parting Gift', () => {
  const G = R.partingGift;

  it('throws poisoned blades where she was looking and leaps back from it', () => {
    const { m, me, foe } = duel({ f: 2 }, 6);
    m.tap(me, BTN.F);
    expect(m.of('cast').map((e) => e.ability)).toEqual(['partingGift']);
    expect(m.of('fire').map((e) => e.ability)).toEqual(Array(G.blades).fill('giftBlade'));
    m.run(1.2);
    expect(me.pos.z).toBeGreaterThan(6 + 5);
    expect(m.damageTo(foe, 'partingGift')).toBeGreaterThan(R.venomFan.damage);
    expect(m.damageTo(foe, 'venom')).toBeGreaterThan(0);
    expect(m.damageTo(foe, 'venomFan')).toBe(0);
  });
});

describe('Hundred Knives', () => {
  const H = R.hundredKnives;

  it('strikes every enemy near her at once, and no one further off', () => {
    const { m, me, foe } = duel({ ult: 1 }, 4);
    const edge = m.add('warrior', 1, 6, 9);
    const far = m.add('warrior', 1, 0, -10);
    m.run(0.3);
    m.clear();
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['hundredKnives', 2]]);
    expect(m.damageTo(foe, 'hundredKnives')).toBeGreaterThan(H.edgeDamage);
    expect(m.damageTo(foe, 'hundredKnives')).toBeLessThan(H.centerDamage);
    expect(m.damageTo(edge, 'hundredKnives')).toBeLessThan(m.damageTo(foe, 'hundredKnives'));
    expect(m.damageTo(far)).toBe(0);
    // What it did does not fill the next one.
    expect(me.hero!.ult).toBeLessThan(1);
  });
});

describe('Moonless Hour', () => {
  const M = R.moonlessHour;

  it('hides her and the allies near her, each until they hurt someone', () => {
    const { m, me, foe } = duel({ ult: 2 }, 10);
    const near = m.add('templar', 0, 4, 10);
    const far = m.add('templar', 0, 0, 26);
    m.run(0.3);
    m.clear();
    m.charge(me);
    m.tap(me, BTN.ULT);
    expect(m.of('burst').map((e) => [e.ability, e.hits])).toEqual([['moonlessHour', 1]]);
    expect(m.sim.isStealthed(me)).toBe(true);
    expect(me.hero!.stance).toBe('veiled');
    expect(m.sim.isStealthed(near)).toBe(true);
    expect(m.sim.canBeTargeted(near)).toBe(false);
    expect(m.sim.isStealthed(far)).toBe(false);
    // The ally strikes, and is seen. She is not.
    m.look(near, foe);
    m.tap(near, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(foe, 'sunhammer')).toBeGreaterThan(0);
    expect(m.sim.isStealthed(near)).toBe(false);
    expect(m.sim.isStealthed(me)).toBe(true);
    m.run(M.duration);
    expect(m.sim.isStealthed(me)).toBe(false);
    expect(me.hero!.stance).toBe('');
  });
});

describe('Killing Mark', () => {
  it('is set off by the other forms of her left mouse too, boosted up close', () => {
    const { m, me, foe } = duel({ primary: 1 }, 2.4);
    m.charge(me);
    m.tap(me, BTN.ULT);
    m.tap(me, BTN.FIRE);
    expect(m.damageTo(foe, 'killingMark')).toBe(Math.round(R.killingMark.bonusDamage * R.distanceScale.nearShare));
  });
});

describe('her waits', () => {
  it('follow the form on each button', () => {
    const m = new Match();
    const me = m.add('rogue', 0, 0, 10, undefined, { alt: 1, q: 2, f: 1 });
    expect(me.hero!.cooldownMax).toEqual({
      alt: seconds(R.hemlockFlask.cooldown),
      q: seconds(R.bloodUp.cooldown),
      f: seconds(R.runThrough.cooldown),
    });
  });
});
