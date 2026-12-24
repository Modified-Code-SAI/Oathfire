// Two teams: hero-against-hero damage, healing, shields, effects, barriers,
// defeat and respawn. These are the rules every hero's kit is built from.

import { beforeAll, describe, expect, it } from 'vitest';
import {
  ABILITY_SLOTS,
  COMBAT,
  CONTROL,
  HERO_DATA,
  HERO_DEFAULT_BODY,
  HERO_IDS,
  HERO_NAMES,
  MATCH,
  PYROMANCER,
  TEMPLAR,
  WARRIOR,
  abilityText,
  heroName,
} from '../src/sim/data';
import { HEROES } from '../src/sim/heroes';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { COVER_X, TEAM_A_Z, TEAM_B_Z } from './arena';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const BOLT = PYROMANCER.cinderBolt;

describe('the roster', () => {
  it('has rules and numbers for all eight heroes, two per role', () => {
    expect(HERO_IDS.length).toBe(8);
    const roles: Record<string, number> = {};
    for (const id of HERO_IDS) {
      expect(HEROES[id].numbers).toBe(HERO_DATA[id]);
      expect(HERO_DATA[id].id).toBe(id);
      roles[HERO_DATA[id].role] = (roles[HERO_DATA[id].role] ?? 0) + 1;
    }
    expect(roles).toEqual({ bulwark: 2, striker: 2, prowler: 2, mender: 2 });
  });

  it('names every ability once, with a one-line description', () => {
    const seen = new Set<string>();
    for (const id of HERO_IDS) {
      for (const slot of ABILITY_SLOTS) {
        const text = abilityText(id, slot);
        expect(text.name.length, `${id} ${slot} name`).toBeGreaterThan(2);
        expect(text.blurb.length, `${id} ${slot} blurb`).toBeGreaterThan(10);
        expect(seen.has(text.name), `${text.name} is used twice`).toBe(false);
        seen.add(text.name);
      }
    }
    expect(seen.size).toBe(40);
  });

  it('gives every hero a male and a female name that share a surname', () => {
    for (const id of HERO_IDS) {
      const { male, female } = HERO_NAMES[id];
      expect(male).not.toBe(female);
      expect(male.split(' ')[1]).toBe(female.split(' ')[1]);
      expect(heroName(id)).toBe(HERO_NAMES[id][HERO_DEFAULT_BODY[id]]);
      expect(HERO_DATA[id].name).toBe(heroName(id));
    }
    expect(heroName('warrior', 'female')).toBe('Ragnhild Warbrand');
    expect(heroName('pyromancer')).toBe('Sorcha Cinderwrath');
  });

  it('plays the male and the female version exactly alike', () => {
    const play = (body: 'male' | 'female'): string => {
      const m = new Match();
      const a = m.add('warrior', 0, 0, 8, body);
      const b = m.add('pyromancer', 1, 0, -2);
      m.ready();
      expect(a.hero!.body).toBe(body);
      m.look(a, b);
      m.run(2, [[a, { buttons: BTN.FIRE, moveX: 1 }]]);
      return JSON.stringify([a.pos, b.hp, a.hero!.ult]);
    };
    expect(play('male')).toBe(play('female'));
  });
});

describe('two teams', () => {
  it('start at their own ends of the map', () => {
    const m = new Match();
    const a = m.sim.addHero('warrior', 0);
    const b = m.sim.addHero('templar', 1);
    const a2 = m.sim.addHero('cleric', 0, 1);
    expect(a.pos.z).toBe(TEAM_A_Z);
    expect(b.pos.z).toBe(TEAM_B_Z);
    expect(a2.pos.z).toBe(TEAM_A_Z);
    expect(a2.pos.x).not.toBe(a.pos.x);
  });

  it('hurt each other', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.look(a, b);
    m.tap(a, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(b)).toBe(BOLT.directDamage);
    expect(b.hp).toBe(PYROMANCER.maxHp - BOLT.directDamage);
    expect(a.hp).toBe(PYROMANCER.maxHp);
  });

  it('cannot hurt their own side: shots pass through allies and blasts spare them', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 10);
    const friend = m.add('warrior', 0, 0, 5);
    const foe = m.add('pyromancer', 1, 0, 0);
    m.ready();
    m.look(a, foe);
    m.tap(a, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.damageTo(foe)).toBe(BOLT.directDamage);

    // A bolt bursting at a friend's feet.
    m.clear();
    m.place(friend, 6, 4);
    m.run(0.3);
    m.look(a, v3(6.6, 0, 4));
    m.tap(a, BTN.FIRE);
    m.run(0.4);
    expect(m.count('impact')).toBe(1);
    expect(m.damageTo(friend)).toBe(0);
    expect(m.sim.damage(friend, 500, a, 'test', friend.pos)).toBe(0);
    expect(m.sim.damage(a, 500, a, 'test', a.pos)).toBe(0);
  });

  it('fill the ultimate by hurting heroes', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('warrior', 1, 0, -2);
    m.ready();
    const before = a.hero!.ult;
    m.look(a, b);
    m.tap(a, BTN.FIRE);
    m.run(0.4);
    expect(a.hero!.ult - before).toBeGreaterThan((BOLT.directDamage / PYROMANCER.ultDamageToFill) * 100);
    expect(a.hero!.ult - before).toBeLessThan((BOLT.directDamage / PYROMANCER.ultDamageToFill) * 100 + 0.5);
  });
});

describe('defeat and respawn', () => {
  it('takes a defeated hero out, credits the blow, and brings them back at their own spawn', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    b.hp = BOLT.directDamage - 20;
    m.look(a, b);
    m.tap(a, BTN.FIRE);
    m.run(0.4);
    expect(b.alive).toBe(false);
    expect(b.hp).toBe(0);
    const death = m.of('death')[0]!;
    expect(death.unit).toBe(b.id);
    expect(death.killer).toBe(a.id);
    expect(m.of('damage').at(-1)!.killed).toBe(true);

    // Shots pass through where they fell.
    m.clear();
    m.tap(a, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(b)).toBe(0);

    m.run(MATCH.respawnTime - 1.2);
    expect(b.alive).toBe(false);
    m.run(0.5);
    expect(b.alive).toBe(true);
    expect(b.hp).toBe(PYROMANCER.maxHp);
    expect(b.pos.z).toBeCloseTo(TEAM_B_Z, 0);
    expect(m.of('respawn').some((e) => e.unit === b.id)).toBe(true);
  });

  it('protects a hero for a moment after they come back', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.damage(b, 99999, a, 'test', b.pos);
    m.run(MATCH.respawnTime + 0.05);
    expect(b.alive).toBe(true);
    m.clear();
    expect(m.sim.damage(b, 500, a, 'test', b.pos)).toBe(0);
    expect(m.flush().count('immune')).toBe(1);
    m.run(MATCH.spawnProtection + 0.1);
    expect(m.sim.damage(b, 500, a, 'test', b.pos)).toBe(500);
  });

  it('keeps cooldowns running and the ultimate charge while a hero is out', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    b.hero!.ult = 60;
    m.tap(b, BTN.Q);
    const started = b.hero!.cooldown.q;
    expect(started).toBeGreaterThan(0);
    m.sim.damage(b, 99999, a, 'test', b.pos);
    m.run(2);
    expect(b.alive).toBe(false);
    expect(b.hero!.cooldown.q).toBe(started - 120);
    expect(b.hero!.ult).toBeGreaterThanOrEqual(60);
  });

  it('wipes effects and shields on defeat', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.addEffect(b, 'slow', a, 'test', 30, 0.5);
    m.sim.addEffect(b, 'dot', a, 'test', 30, 10, 0.5);
    m.sim.addShield(b, 300, 30, b, 'test');
    m.sim.damage(b, 99999, a, 'test', b.pos);
    m.run(MATCH.respawnTime + MATCH.spawnProtection + 0.5);
    expect(b.alive).toBe(true);
    expect(b.effects.length).toBe(0);
    expect(b.shield).toBe(0);
    expect(b.hp).toBe(b.maxHp);
  });
});

describe('healing', () => {
  it('restores health up to full and reports what it restored', () => {
    const m = new Match();
    const a = m.add('cleric', 0, 0, 8);
    const b = m.add('warrior', 0, 2, 8);
    m.ready();
    b.hp = b.maxHp - 500;
    expect(m.sim.heal(b, 300, a, 'test')).toBe(300);
    expect(m.sim.heal(b, 300, a, 'test')).toBe(200);
    expect(m.sim.heal(b, 300, a, 'test')).toBe(0);
    expect(b.hp).toBe(b.maxHp);
    expect(m.sim.events.filter((e) => e.type === 'heal').length).toBe(2);
  });

  it('is weaker on a hero who was hurt a moment ago', () => {
    const m = new Match();
    const a = m.add('cleric', 0, 0, 8);
    const b = m.add('warrior', 0, 2, 8);
    const foe = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.damage(b, 2000, foe, 'test', b.pos);
    expect(m.sim.heal(b, 400, a, 'test')).toBe(400 * COMBAT.underFireHealing);
    m.run(COMBAT.underFireWindow + 0.1);
    expect(m.sim.heal(b, 400, a, 'test')).toBe(400);
  });
});

describe('shields', () => {
  it('soak damage before health and fade when their time is up', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.addShield(b, 300, 2, b, 'test');
    expect(b.shield).toBe(300);
    expect(m.sim.damage(b, 200, a, 'test', b.pos)).toBe(200);
    expect(b.shield).toBe(100);
    expect(b.hp).toBe(b.maxHp);
    expect(m.sim.damage(b, 250, a, 'test', b.pos)).toBe(250);
    expect(b.shield).toBe(0);
    expect(b.hp).toBe(b.maxHp - 150);
    const last = m.sim.events.filter((e) => e.type === 'damage').at(-1)!;
    expect(last.type === 'damage' && last.absorbed).toBe(100);

    m.sim.addShield(b, 300, 2, b, 'test');
    m.run(1.9);
    expect(b.shield).toBe(300);
    m.run(0.2);
    expect(b.shield).toBe(0);
  });

  it('from the same ability replace each other, and from different abilities add up', () => {
    const m = new Match();
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.addShield(b, 300, 5, b, 'one');
    m.sim.addShield(b, 200, 5, b, 'one');
    expect(b.shield).toBe(200);
    m.sim.addShield(b, 150, 2, b, 'two');
    expect(b.shield).toBe(350);
    // The one that runs out first is spent first.
    const a = m.add('pyromancer', 0, 0, 8);
    m.sim.damage(b, 100, a, 'test', b.pos);
    expect(b.shields.map((s) => [s.ability, s.amount])).toEqual([
      ['two', 50],
      ['one', 200],
    ]);
  });
});

describe('effects', () => {
  const duel = () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    return { m, a, b };
  };

  it('slow and speed up movement, and only the strongest of each applies', () => {
    const { m, a, b } = duel();
    m.sim.addEffect(b, 'slow', a, 'one', 5, 0.5);
    m.sim.addEffect(b, 'slow', a, 'two', 5, 0.8);
    m.run(1, [[b, { moveX: 1 }]]);
    expect(m.speed(b)).toBeCloseTo(PYROMANCER.moveSpeed * 0.5, 1);
    m.sim.addEffect(b, 'haste', b, 'three', 5, 1.4);
    m.run(1, [[b, { moveX: 1 }]]);
    expect(m.speed(b)).toBeCloseTo(PYROMANCER.moveSpeed * 0.5 * 1.4, 1);
    m.run(4);
    expect(b.effects.length).toBe(0);
    expect(m.count('effectEnd')).toBe(3);
  });

  it('cut the damage a guarded hero takes', () => {
    const { m, a, b } = duel();
    m.sim.addEffect(b, 'guard', b, 'one', 5, 0.7);
    m.sim.addEffect(b, 'guard', b, 'two', 5, 0.9);
    expect(m.sim.damage(b, 1000, a, 'test', b.pos)).toBe(700);
  });

  it('wear a hero down with poison and build them up with mending, pulse by pulse', () => {
    const { m, a, b } = duel();
    m.sim.addEffect(b, 'dot', a, 'poison', 3, 40, 0.5);
    m.run(3.1);
    expect(m.damageTo(b, 'poison')).toBe(240);
    expect(m.of('damage').length).toBe(6);
    m.run(COMBAT.underFireWindow);
    m.clear();
    m.sim.addEffect(b, 'hot', b, 'salve', 2, 50, 0.5);
    m.run(2.1);
    expect(m.healingTo(b, 'salve')).toBe(200);
  });

  it('refresh rather than stack when the same effect is applied again', () => {
    const { m, a, b } = duel();
    m.sim.addEffect(b, 'dot', a, 'poison', 3, 40, 0.5);
    m.run(2);
    m.sim.addEffect(b, 'dot', a, 'poison', 3, 40, 0.5);
    expect(b.effects.length).toBe(1);
    m.run(3.1);
    expect(m.damageTo(b, 'poison')).toBe(40 * 10);
    expect(m.count('effect')).toBe(1);
  });

  it('do nothing to a hero who cannot be hurt, and say so', () => {
    const { m, a, b } = duel();
    m.sim.addEffect(b, 'immune', b, 'test', 2);
    expect(m.sim.damage(b, 500, a, 'test', b.pos)).toBe(0);
    expect(m.sim.addEffect(b, 'slow', a, 'test', 2, 0.5)).toBe(false);
    m.sim.applyRoot(b, 2);
    m.sim.applyStun(b, 2);
    expect(m.sim.isFrozen(b)).toBe(false);
    expect(m.sim.isStunned(b)).toBe(false);
    expect(m.sim.events.filter((e) => e.type === 'immune').length).toBe(1);
    expect(b.hp).toBe(b.maxHp);
  });

  it('let shots pass straight through a phased hero', () => {
    const { m, a, b } = duel();
    const behind = m.add('pyromancer', 1, 0, -6);
    m.run(0.3);
    m.sim.addEffect(b, 'phased', b, 'test', 2);
    m.look(a, b);
    m.tap(a, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(b)).toBe(0);
    expect(m.damageTo(behind)).toBe(BOLT.directDamage);
  });

  it('are removed by a cleanse, which also breaks roots and stuns', () => {
    const { m, a, b } = duel();
    m.sim.addEffect(b, 'slow', a, 'test', 5, 0.5);
    m.sim.addEffect(b, 'dot', a, 'test', 5, 10, 0.5);
    m.sim.addEffect(b, 'haste', b, 'keep', 5, 1.2);
    m.sim.applyRoot(b, 3);
    m.sim.applyStun(b, 3);
    m.sim.cleanse(b);
    expect(b.effects.map((e) => e.kind)).toEqual(['haste']);
    expect(m.sim.isFrozen(b)).toBe(false);
    expect(m.sim.isStunned(b)).toBe(false);
  });
});

describe('stuns, roots and knock-backs', () => {
  it('a stunned hero cannot move, shoot or cast, but can still look', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.applyStun(b, 1);
    m.face(b, 1.2, 0.3);
    m.run(0.9, [[b, { moveX: 1, buttons: BTN.FIRE | BTN.Q | BTN.F | BTN.JUMP }]]);
    expect(Math.hypot(b.pos.x, b.pos.z + 2)).toBeLessThan(0.05);
    expect(m.count('fire') + m.count('frostRing') + m.count('teleport') + m.count('jump')).toBe(0);
    expect(b.yaw).toBeCloseTo(1.2);
    m.run(0.3, [[b, { moveX: 1, buttons: BTN.FIRE }]]);
    expect(m.count('fire')).toBeGreaterThan(0);
    expect(a.hp).toBe(a.maxHp);
  });

  it('a stun throws away a half-charged lance', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2, undefined, { alt: 1 });
    m.ready();
    m.look(b, a);
    m.hold(b, { buttons: BTN.ALT });
    m.run(0.5);
    expect(b.hero!.charging).toBe(true);
    m.sim.applyStun(b, 0.5);
    m.run(0.4);
    expect(b.hero!.charging).toBe(false);
    m.release(b);
    m.run(1);
    expect(m.count('beam')).toBe(0);
    expect(a.hp).toBe(a.maxHp);
    expect(b.hero!.cooldown.alt).toBe(0);
  });

  it('a rooted hero cannot walk or jump but can still fight', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 8);
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.applyRoot(b, 1, 'test');
    m.look(b, a);
    m.run(0.9, [[b, { moveX: 1, buttons: BTN.FIRE | BTN.JUMP }]]);
    expect(Math.hypot(b.pos.x, b.pos.z + 2)).toBeLessThan(0.05);
    expect(m.count('jump')).toBe(0);
    expect(m.damageTo(a)).toBeGreaterThan(0);
    expect(m.of('frozen')[0]!.ability).toBe('test');
  });

  it('stuns and roots chained close together get shorter', () => {
    const m = new Match();
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.applyStun(b, 1);
    m.sim.applyRoot(b, 1);
    m.sim.applyStun(b, 1);
    const lengths = [...m.sim.events].flatMap((e) => (e.type === 'stun' || e.type === 'frozen' ? [e.duration] : []));
    expect(lengths[0]).toBe(1);
    expect(lengths[1]).toBeCloseTo(CONTROL.diminishFactor);
    expect(lengths[2]).toBeCloseTo(CONTROL.diminishFactor ** 2);
  });

  it('a knock-back throws a hero and briefly weakens their footing', () => {
    const m = new Match();
    const b = m.add('pyromancer', 1, 0, -2);
    m.ready();
    m.sim.knock(b, v3(10, 5, 0));
    m.run(0.1);
    expect(b.pos.x).toBeGreaterThan(0.8);
    expect(b.pos.y).toBeGreaterThan(0.3);
    expect(b.grounded).toBe(false);
    m.run(1.5);
    expect(b.grounded).toBe(true);
    expect(b.pos.x).toBeGreaterThan(3);
    expect(m.speed(b)).toBeLessThan(0.01);
  });
});

describe('barriers', () => {
  const WALL = TEMPLAR.lightwall;

  it("stop the other team's shots and let their own team's through", () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 10);
    const b = m.add('pyromancer', 1, 0, -4);
    m.ready();
    // Team 1 owns a wall between the two.
    const wall = m.sim.addBarrier(b, 'lightwall', v3(0, 2, 2), 0, WALL.halfWidth, WALL.halfHeight, 1000, 0);
    m.look(a, b);
    m.look(b, a);
    m.tap(a, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(b)).toBe(0);
    expect(wall.hp).toBe(1000 - BOLT.directDamage);
    const hit = m.of('barrierHit')[0]!;
    expect(hit.amount).toBe(BOLT.directDamage);
    expect(hit.broken).toBe(false);

    m.clear();
    m.tap(b, BTN.FIRE);
    m.run(0.5);
    expect(m.damageTo(a)).toBe(BOLT.directDamage);
    expect(wall.hp).toBe(1000 - BOLT.directDamage);
  });

  it('break when their health runs out', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 10);
    const b = m.add('pyromancer', 1, 0, -4);
    m.ready();
    m.sim.addBarrier(b, 'lightwall', v3(0, 2, 2), 0, WALL.halfWidth, WALL.halfHeight, BOLT.directDamage * 2 - 50, 0);
    m.look(a, b);
    m.run(BOLT.interval * 2 + 0.15, [[a, { buttons: BTN.FIRE }]]);
    m.run(0.5);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.of('barrierEnd')[0]!.reason).toBe('broken');
    // Two bolts broke it; the third went through.
    expect(m.damageTo(b)).toBe(BOLT.directDamage);
  });

  it('stop a beam and shelter those behind from a blast', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 10, undefined, { alt: 1 });
    const b = m.add('pyromancer', 1, 0, -4);
    m.ready();
    const wall = m.sim.addBarrier(b, 'lightwall', v3(0, 2, 2), 0, WALL.halfWidth, WALL.halfHeight, 5000, 0);
    m.look(a, b);
    m.run(PYROMANCER.flameLance.chargeTime + 0.1, [[a, { buttons: BTN.ALT }]]);
    m.run(0.1);
    expect(m.damageTo(b)).toBe(0);
    expect(wall.hp).toBe(5000 - PYROMANCER.flameLance.maxDamage);
    expect(m.of('beam')[0]!.to.z).toBeCloseTo(2, 1);

    // A bolt bursting on the near side of the wall, an arm's length from the hero behind it.
    m.clear();
    m.place(b, 0, 1);
    m.run(0.3);
    m.look(a, v3(0, 0, 2.6));
    m.tap(a, BTN.FIRE);
    m.run(0.5);
    expect(m.count('impact')).toBe(1);
    expect(m.damageTo(b)).toBe(0);
    expect(m.count('barrierHit')).toBe(1);
  });

  it('do not shelter anyone from their own side of the blast', () => {
    const m = new Match();
    const a = m.add('pyromancer', 0, 0, 10);
    const b = m.add('pyromancer', 1, 0, -4);
    m.ready();
    m.sim.addBarrier(b, 'lightwall', v3(0, 2, 2), 0, WALL.halfWidth, WALL.halfHeight, 5000, 0);
    // Lob a bolt over the wall to land at the feet of the hero behind it.
    m.place(a, 0, 10, 12);
    a.grounded = false;
    m.look(a, v3(0, 0, -3.4));
    m.tap(a, BTN.FIRE);
    m.run(0.6);
    expect(m.damageTo(b, 'cinderBurst')).toBeGreaterThan(0);
  });

  it('fade when their time is up', () => {
    const m = new Match();
    const b = m.add('pyromancer', 1, 0, -4);
    m.ready();
    m.sim.addBarrier(b, 'lightwall', v3(0, 2, 2), 0, WALL.halfWidth, WALL.halfHeight, 1000, 1);
    m.run(0.9);
    expect(m.sim.barriers.length).toBe(1);
    m.run(0.2);
    expect(m.sim.barriers.length).toBe(0);
    expect(m.of('barrierEnd')[0]!.reason).toBe('expired');
  });
});

describe('aimed abilities', () => {
  it('pick the one nearest the crosshair, forgive a near miss, and respect cover', () => {
    const m = new Match();
    const a = m.add('cleric', 0, 0, 10);
    const left = m.add('warrior', 0, -3, 0);
    const right = m.add('templar', 0, 3, 0);
    const hidden = m.add('druid', 0, COVER_X + 3, 0);
    m.ready();
    m.look(a, v3(-2, 1, 0));
    m.ticks(1);
    expect(m.sim.pickAlly(a, 30, 13)).toBe(left);
    m.look(a, v3(2.2, 1, 0));
    m.ticks(1);
    expect(m.sim.pickAlly(a, 30, 13)).toBe(right);
    expect(m.sim.pickAlly(a, 5, 13)).toBe(null);
    m.look(a, v3(0, 1, 30));
    m.ticks(1);
    expect(m.sim.pickAlly(a, 30, 13)).toBe(null);

    // Behind the cover wall, seen from the west.
    m.place(a, COVER_X - 6, 0);
    m.run(0.3);
    m.look(a, hidden);
    m.ticks(1);
    expect(m.sim.pickAlly(a, 30, 13)).toBe(null);
  });

  it('cannot pick out an enemy who is invisible, phased or behind an enemy barrier', () => {
    const m = new Match();
    const a = m.add('necromancer', 0, 0, 10);
    const b = m.add('pyromancer', 1, 0, 0);
    m.ready();
    m.look(a, b);
    m.ticks(1);
    expect(m.sim.pickEnemy(a, 30, 10)).toBe(b);
    m.sim.addEffect(b, 'stealth', b, 'test', 1);
    expect(m.sim.pickEnemy(a, 30, 10)).toBe(null);
    m.run(1.1);
    expect(m.sim.pickEnemy(a, 30, 10)).toBe(b);
    m.sim.addBarrier(b, 'lightwall', v3(0, 2, 5), 0, 3, 2, 1000, 0);
    expect(m.sim.pickEnemy(a, 30, 10)).toBe(null);
  });
});

describe('a fight between two full teams', () => {
  it('gives identical results for identical input', () => {
    const play = (): string => {
      const m = new Match();
      const teamA = (['warrior', 'pyromancer', 'rogue', 'cleric'] as const).map((id, i) => m.add(id, 0, -6 + i * 4, 9));
      const teamB = (['templar', 'necromancer', 'druid', 'shaman'] as const).map((id, i) => m.add(id, 1, -6 + i * 4, -9));
      m.ready();
      for (const u of [...teamA, ...teamB]) u.hero!.ult = 100;
      const all = [...teamA, ...teamB];
      const script = [
        BTN.FIRE,
        BTN.FIRE | BTN.Q,
        BTN.FIRE | BTN.ALT,
        BTN.F,
        BTN.FIRE | BTN.ULT,
        BTN.FIRE | BTN.JUMP,
        BTN.ALT | BTN.Q,
        BTN.FIRE,
      ];
      for (let step = 0; step < script.length; step++) {
        for (let i = 0; i < all.length; i++) {
          const foes = i < teamA.length ? teamB : teamA;
          m.look(all[i]!, foes[(i + step) % foes.length]!);
        }
        m.run(0.75, all.map((u, i) => [u, { buttons: script[(step + i) % script.length]!, moveZ: 1, moveX: i % 2 ? 1 : -1 }] as const));
      }
      return JSON.stringify([
        m.sim.tick,
        m.sim.units.map((u) => [u.id, u.kind, u.hp, u.shield, u.pos, u.alive]),
        all.map((u) => [u.hero!.ult, u.hero!.cooldown, u.hero!.stance]),
        m.events.length,
        m.sim.projectiles.length,
      ]);
    };
    const first = play();
    expect(first).toBe(play());
    // And it was a real fight.
    expect(first.length).toBeGreaterThan(500);
  });

  it('ends with every number still sane', () => {
    const m = new Match();
    const ids = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman'] as const;
    const teamA = ids.map((id, i) => m.add(id, 0, -10.5 + i * 3, 7));
    const teamB = ids.map((id, i) => m.add(id, 1, -10.5 + i * 3, -7));
    m.ready();
    const all = [...teamA, ...teamB];
    const buttons = [BTN.FIRE, BTN.ALT, BTN.Q, BTN.F, BTN.ULT, BTN.JUMP];
    for (let step = 0; step < 60; step++) {
      for (let i = 0; i < all.length; i++) {
        const foes = i < teamA.length ? teamB : teamA;
        m.look(all[i]!, foes[(i * 3 + step) % foes.length]!);
        if (step % 9 === 0) all[i]!.hero!.ult = 100;
      }
      m.run(0.5, all.map((u, i) => [u, { buttons: BTN.FIRE | buttons[(step + i) % buttons.length]!, moveZ: step % 4 < 2 ? 1 : -1, moveX: (i + step) % 3 - 1 }] as const));
      for (const u of m.sim.units) {
        expect(Number.isFinite(u.pos.x + u.pos.y + u.pos.z), `unit ${u.id} position`).toBe(true);
        expect(u.hp).toBeGreaterThanOrEqual(0);
        expect(u.hp).toBeLessThanOrEqual(u.maxHp);
        expect(u.shield).toBeGreaterThanOrEqual(0);
        expect(Math.abs(u.pos.x)).toBeLessThan(31);
        expect(Math.abs(u.pos.z)).toBeLessThan(31);
        expect(u.pos.y).toBeGreaterThan(-1);
        expect(u.removed).toBe(false);
      }
    }
    expect(m.count('death')).toBeGreaterThan(0);
    expect(m.count('respawn')).toBeGreaterThan(0);
    // Summons that ran out or fell are gone from the list.
    expect(m.sim.units.filter((u) => u.summon).length).toBeLessThan(12);
    expect(WARRIOR.maxHp).toBeGreaterThan(PYROMANCER.maxHp);
  });
});
