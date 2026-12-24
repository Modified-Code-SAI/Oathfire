// How a bot plays a moment: staged scenes on the flat test arena, each with one thing for the bot to get right.

import { beforeAll, describe, expect, it } from 'vitest';
import { type Build, PYROMANCER, SHAMAN, TEMPLAR, type HeroId } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN, type Unit } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { ARENA, COVER_X } from '../../tests/arena';
import { Match } from '../../tests/helpers';
import { Bot, type BotWorld, ORDERS } from '../../src/sim/bots/brain';
import { NavGrid } from '../../src/sim/bots/nav';
import { HERE_BOTS, callBots } from '../../src/sim/bots/orders';
import { seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

let nav: NavGrid | null = null;

/** A match on the test arena, and a way to hand heroes to bots of a given skill. */
const bench = (skill = 1, seed = 11) => {
  const m = new Match(ARENA);
  nav ??= NavGrid.build(m.sim.collision, ARENA);
  const world: BotWorld = { sim: m.sim, nav, rng: seeded(seed), skill };
  const bots: Bot[] = [];
  const add = (hero: HeroId, team: number, x: number, z: number, thinking = true, build?: Partial<Build>): Unit => {
    const u = m.add(hero, team, x, z, undefined, build);
    if (thinking) bots.push(new Bot(world, u));
    return u;
  };
  /** Runs with every bot at its keys. Heroes without a bot stand still. */
  const run = (seconds: number, each?: () => void): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      each?.();
      m.ticks(1, bots.map((b) => [b.unit, b.think()] as const));
    }
  };
  /** The bots playing `units`, as `callBots` hears them. */
  const hearers = (...units: Unit[]) => units.map((unit) => ({ bot: bots.find((b) => b.unit === unit)!, unit }));
  return { m, world, add, run, hearers };
};

const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('a bot in the moment', () => {
  it('steps out from under a meteor marked on it, where a bot that sees nothing would stand and take it', () => {
    for (const hero of ['warrior', 'rogue', 'cleric'] as const) {
      const { m, add, run } = bench();
      const caster = add('pyromancer', 0, -6, 14, false);
      const me = add(hero, 1, 0, 0);
      m.ready();
      const at = v3(me.pos.x, 0, me.pos.z);
      const strike = m.sim.scheduleStrike(caster, 'cinderfall', at, PYROMANCER.cinderfall.radius, PYROMANCER.cinderfall.delay);
      // How far from the middle it stands as the meteor comes down: once it has, the bot may go back to the fight.
      let out = 0;
      run(PYROMANCER.cinderfall.delay + 0.3, () => {
        if (m.sim.strikes.includes(strike)) out = flat(me.pos, at);
      });
      expect(m.sim.strikes.includes(strike), hero).toBe(false);
      expect(m.damageTo(me, 'cinderfall'), hero).toBe(0);
      expect(out, hero).toBeGreaterThan(PYROMANCER.cinderfall.radius);
    }
  });

  it('uses its F to get out from under a strike too quick to walk out of: a step, a leap, or a moment of mist', () => {
    // Most of a meteor's width with under a second to go: on foot there is no getting clear.
    const quick = 0.9;
    for (const hero of ['pyromancer', 'shaman', 'necromancer', 'cleric'] as const) {
      const { m, add, run } = bench(0.5);
      const caster = add('pyromancer', 0, -6, 14, false);
      const me = add(hero, 1, 0, 0);
      m.ready();
      m.sim.scheduleStrike(caster, 'cinderfall', v3(me.pos.x, 0, me.pos.z), PYROMANCER.cinderfall.radius, quick);
      run(quick + 0.3);
      const used = (me.hero!.cooldown as Record<string, number>).f! > 0;
      // The cleric's F is a shield for a friend, which gets nobody out of anything.
      expect(used, hero).toBe(hero !== 'cleric');
      expect(m.damageTo(me, 'cinderfall') === 0, hero).toBe(hero !== 'cleric');
    }
  });

  it('nearly beaten and still being hit, uses its F to get away rather than fall with it in hand', () => {
    for (const hero of ['pyromancer', 'rogue', 'necromancer'] as const) {
      const { m, add, run } = bench(0.5);
      const foe = add('warrior', 0, 0, 7, false);
      const me = add(hero, 1, 0, 0);
      m.ready();
      me.hp = me.maxHp * 0.25;
      // Blows keep landing, a few a second.
      let k = 0;
      run(1.5, () => {
        if (k++ % 20 === 0 && me.alive) m.sim.damage(me, 25, foe, 'test', me.pos);
      });
      expect((me.hero!.cooldown as Record<string, number>).f, hero).toBeGreaterThan(0);
      // A step or a leap carries it clear; the mist leaves it where it is, but out of reach of harm for a while.
      if (hero !== 'necromancer') expect(flat(me.pos, foe.pos), hero).toBeGreaterThan(11);
    }
  });

  it('having got away, keeps going toward its friends, still shooting, rather than walk back into the blows', () => {
    const { m, add, run } = bench(0.5);
    const foe = add('warrior', 0, 0, 7, false);
    const me = add('pyromancer', 1, 0, 0);
    const friend = add('rogue', 1, 0, -34, false);
    m.ready();
    me.hp = me.maxHp * 0.25;
    let k = 0;
    run(1.2, () => {
      if (k++ % 20 === 0 && me.alive) m.sim.damage(me, 25, foe, 'test', me.pos);
    });
    expect((me.hero!.cooldown as Record<string, number>).f).toBeGreaterThan(0);
    const out = flat(me.pos, friend.pos);
    run(2.5);
    expect(me.alive).toBe(true);
    expect(flat(me.pos, friend.pos)).toBeLessThan(out - 6);
    expect(flat(me.pos, foe.pos)).toBeGreaterThan(22);
    // Shooting back over its shoulder on the way.
    expect(m.damageTo(foe)).toBeGreaterThan(0);
  });

  it('goes in as the cat fresh, at an enemy standing apart, and not into their friends or when already hurt', () => {
    const dives = (friends: number, health: number): boolean => {
      const { m, add, run } = bench(0.5);
      add('templar', 0, 0, 10, false);
      for (let k = 0; k < friends; k++) add('cleric', 0, -3 + k * 6, 13, false);
      const me = add('druid', 1, 0, 0);
      m.ready();
      me.hp = me.maxHp * health;
      let cat = false;
      run(4, () => {
        // Without its bark, which would make it fresh again.
        (me.hero!.cooldown as Record<string, number>).alt = 600;
        if ((me.hero as { stance?: string }).stance === 'cat') cat = true;
      });
      return cat;
    };
    expect(dives(0, 1), 'alone').toBe(true);
    expect(dives(2, 1), 'among friends').toBe(false);
    expect(dives(0, 0.6), 'hurt').toBe(false);
  });

  it('as the cat, once it has had the worst of it, runs back to its healer for the rest of the form', () => {
    const { m, add, run } = bench(0.5);
    const foe = add('warrior', 0, 0, 10, false);
    const me = add('druid', 1, 0, 0);
    const healer = add('cleric', 1, 0, -30, false);
    m.ready();
    // In as the cat, by its own choice: the warrior stands alone.
    run(4);
    expect((me.hero as { stance?: string }).stance).toBe('cat');
    const near = flat(me.pos, foe.pos);
    expect(near).toBeLessThan(4);
    // The warrior turns on it: a third of its health in a second.
    let k = 0;
    run(1, () => {
      if (k++ % 10 === 0 && me.alive) m.sim.damage(me, me.maxHp * 0.06, foe, 'test', me.pos);
    });
    const from = flat(me.pos, healer.pos);
    run(1.5);
    expect(me.alive).toBe(true);
    expect((me.hero as { stance?: string }).stance).toBe('cat');
    expect(flat(me.pos, healer.pos)).toBeLessThan(from - 8);
    expect(flat(me.pos, foe.pos)).toBeGreaterThan(near + 8);
  });

  it('unseen and hurt, slips off toward its healer without throwing a knife, which would show it', () => {
    const { m, add, run } = bench(0.5);
    const foe = add('warrior', 0, 0, 10, false);
    const me = add('rogue', 1, 0, 0);
    const healer = add('cleric', 1, 0, -30, false);
    m.ready();
    run(0.5);
    me.hp = me.maxHp * 0.3;
    // Hurt in the thick of it: Nightshroud, its way out.
    run(0.5);
    expect(m.sim.hasEffect(me, 'stealth', 'nightshroud')).toBe(true);
    const from = flat(me.pos, healer.pos);
    run(3);
    expect(m.sim.hasEffect(me, 'stealth', 'nightshroud')).toBe(true);
    expect(foe.hp).toBe(foe.maxHp);
    expect(flat(me.pos, healer.pos)).toBeLessThan(from - 12);
  });

  it('unseen and whole, holds its knives until it is upon its enemy, where a clumsy bot throws at once', () => {
    for (const skill of [0.5, 0.1]) {
      const { m, add, run } = bench(skill);
      const foe = add('templar', 0, 0, 22, false);
      const me = add('rogue', 1, 0, 0);
      m.ready();
      m.sim.addEffect(me, 'stealth', me, 'nightshroud', 5);
      m.sim.addEffect(me, 'haste', me, 'nightshroud', 5, 1.2);
      // Where the veil ends: at its first knife, or not at all.
      let shown = -1;
      run(4, () => {
        if (shown < 0 && !m.sim.hasEffect(me, 'stealth', 'nightshroud')) shown = flat(me.pos, foe.pos);
      });
      if (skill === 0.5) {
        expect(shown).toBeGreaterThan(0);
        expect(shown).toBeLessThan(11);
        expect(foe.hp).toBeLessThan(foe.maxHp);
      } else expect(shown).toBeGreaterThan(14);
    }
  });

  it('keeps its F while it is healthy, and finishes a foe closer to falling than itself', () => {
    for (const [mine, theirs] of [[0.9, 1], [0.25, 0.1]] as const) {
      const { m, add, run } = bench(0.5);
      const foe = add('warrior', 0, 0, 7, false);
      const me = add('pyromancer', 1, 0, 0);
      m.ready();
      me.hp = me.maxHp * mine;
      foe.hp = foe.maxHp * theirs;
      let k = 0;
      run(1, () => {
        if (k++ % 20 === 0 && me.alive) m.sim.damage(me, 5, foe, 'test', me.pos);
      });
      expect((me.hero!.cooldown as Record<string, number>).f, `${mine}`).toBe(0);
    }
  });

  it('badly hurt, backs off to its healer and stays by them, where without one it fights on', () => {
    for (const healer of [true, false]) {
      const { m, add, run } = bench();
      const foe = add('templar', 0, 0, 12, false);
      const me = add('warrior', 1, 0, 0);
      const friend = add(healer ? 'cleric' : 'rogue', 1, 0, -20, false);
      m.ready();
      me.hp = me.maxHp * 0.33;
      // Its charge is spent, so backing off is all it has.
      (me.hero!.cooldown as Record<string, number>).f = 600;
      let k = 0;
      run(3.5, () => {
        if (k++ % 30 === 0 && me.alive) m.sim.damage(me, 10, foe, 'test', me.pos);
      });
      if (healer) expect(flat(me.pos, friend.pos), 'with a healer').toBeLessThan(8);
      else expect(flat(me.pos, friend.pos), 'without').toBeGreaterThan(17);
    }
  });

  it('has no eyes in the back of its head: a quiet foe behind it goes unnoticed until they shoot', () => {
    for (const where of ['ahead', 'behind'] as const) {
      const { m, add, run, hearers } = bench();
      const friend = add('warrior', 1, 4, 0, false);
      // A team 1 hero faces south, toward +z.
      const me = add('pyromancer', 1, 0, 0);
      const foe = add('templar', 0, 0, where === 'ahead' ? 16 : -16, false);
      m.ready();
      // Told to hold where it stands, it watches the way it faces.
      hearers(me)[0]!.bot.hear('hold', friend, v3(0, 0, 0));
      run(1.5);
      if (where === 'ahead') {
        expect(m.damageTo(foe), where).toBeGreaterThan(0);
        continue;
      }
      expect(m.damageTo(foe), where).toBe(0);
      // The foe opens up: heard at once, turned on, fought.
      m.hold(foe, { buttons: BTN.FIRE });
      run(2.2);
      expect(m.damageTo(foe), 'once they shoot').toBeGreaterThan(0);
    }
  });

  it('side-steps one way then the other in quick, uneven turns, slower when clumsy', () => {
    /** The gaps between its turns from one side to the other, in seconds, over 40 s of a fight. */
    const turns = (skill: number): number[] => {
      const { m, add, run } = bench(skill);
      // Out in the open, so that nothing but its own choice turns it.
      const foe = add('templar', 0, -4, -12, false);
      const me = add('warrior', 1, -4, -22);
      m.ready();
      // Nothing hurts it, so it only fights: side to side, as it would in any fight.
      foe.hp = foe.maxHp * 100;
      let side = 0, since = 0, t = 0;
      const gaps: number[] = [];
      run(40, () => {
        t++;
        me.hp = me.maxHp;
        // Its main attack only.
        const cool = me.hero!.cooldown as Record<string, number>;
        cool.alt = cool.q = cool.f = 600;
        me.hero!.ult = 0;
        const tx = foe.pos.x - me.pos.x, tz = foe.pos.z - me.pos.z, d = Math.hypot(tx, tz) || 1;
        const across = (me.vel.x * tz - me.vel.z * tx) / d;
        const now = across > 1.5 ? 1 : across < -1.5 ? -1 : 0;
        if (now !== 0 && now !== side) {
          if (side !== 0) gaps.push((t - since) / 60);
          side = now;
          since = t;
        }
      });
      return gaps;
    };
    const middle = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
    // Every foe on Super easy, Easy and Normal is as clumsy as this, or more.
    const quick = turns(0.5), slow = turns(0.15);
    expect(quick.length).toBeGreaterThanOrEqual(25);
    expect(middle(quick)).toBeLessThan(1.1);
    // Each turn about is its own choice: one is not taken for being stuck, which would hop it and turn it back.
    expect(slow.length).toBeLessThan(quick.length * 0.7);
  });

  it('gives ground toward a friend when it faces a crowd alone, and holds it when it does not', () => {
    for (const crowd of [3, 1]) {
      const { m, add, run } = bench();
      const me = add('pyromancer', 1, 0, -4);
      const friend = add('warrior', 1, 0, -22, false);
      for (let k = 0; k < crowd; k++) add('templar', 0, -4 + k * 4, 12, false);
      m.ready();
      const before = flat(me.pos, friend.pos);
      run(1.5);
      if (crowd === 3) expect(flat(me.pos, friend.pos)).toBeLessThan(before - 4);
      else expect(flat(me.pos, friend.pos)).toBeGreaterThan(before - 2);
    }
  });

  it('steps off ground the other team has set burning', () => {
    const { m, add, run } = bench();
    const templar = add('templar', 0, -10, 14, false);
    const me = add('pyromancer', 1, 0, 0);
    m.ready();
    m.sim.addZone(templar, 'sunward', v3(0, 0, 0), TEMPLAR.sunward.radius, TEMPLAR.sunward.duration, TEMPLAR.sunward.interval);
    run(2.5);
    expect(flat(me.pos, v3(0, 0, 0))).toBeGreaterThan(TEMPLAR.sunward.radius);
  });

  it('goes for the enemy who is nearly beaten rather than the one who is nearest', () => {
    const { m, add, run } = bench();
    const near = add('warrior', 0, -3, 9, false);
    const wounded = add('templar', 0, 4, 14, false);
    const me = add('pyromancer', 1, 0, 0);
    m.ready();
    wounded.hp = wounded.maxHp * 0.15;
    // Nothing goes to the nearer one while the wounded one stands.
    let early = 0;
    run(1.5, () => {
      if (wounded.alive) early = m.damageTo(near);
    });
    expect(m.damageTo(wounded)).toBeGreaterThan(0);
    expect(early).toBe(0);
    expect(me.alive).toBe(true);
  });

  it('keeps a meteor for when enemies stand together, and drops it in the middle of them', () => {
    const { m, add, run } = bench();
    const me = add('pyromancer', 1, 0, -6);
    const first = add('warrior', 0, 0, 14, false);
    m.ready();
    m.charge(me);
    const meteors = () => m.of('meteorCall');
    run(3);
    expect(meteors()).toHaveLength(0);
    // A second enemy walks up beside the first.
    const second = add('templar', 0, 3, 15, false);
    m.place(second, 3, 15);
    run(4);
    expect(meteors()).toHaveLength(1);
    const middle = v3((first.pos.x + second.pos.x) / 2, 0, (first.pos.z + second.pos.z) / 2);
    expect(flat(meteors()[0]!.pos, middle)).toBeLessThan(2.5);
  });

  it('does not keep a meteor for ever: a lone enemy gets it in the end', () => {
    const { m, add, run } = bench();
    const me = add('pyromancer', 1, 0, -6);
    const foe = add('warrior', 0, 0, 14, false);
    m.ready();
    foe.hp = foe.maxHp * 3;
    m.charge(me);
    run(22);
    expect(m.of('meteorCall').length).toBeGreaterThanOrEqual(1);
  });

  it('spends its ultimate rather than fall holding it, though the crowd it keeps it for has not come', () => {
    const { m, add, run } = bench();
    const foe = add('pyromancer', 0, 0, 14, false);
    const me = add('shaman', 1, 0, 0);
    m.ready();
    m.charge(me);
    // One enemy is no crowd for the Thunderhead: with health to spare, it keeps it.
    run(2);
    expect(me.hero!.ult).toBe(100);
    // Nearly beaten and still being hit: it goes down now.
    m.sim.damage(me, me.hp - me.maxHp * 0.25, foe, 'test', me.pos);
    let tick = 0;
    run(2, () => {
      if (++tick % 20 === 0 && me.hp > 40) m.sim.damage(me, 20, foe, 'test', me.pos);
    });
    expect(me.hero!.ult).toBeLessThan(100);
  });

  it('calls up the Walking Storm with the enemy a short run off, and carries it in among them', () => {
    const { m, add, run } = bench();
    const a = add('templar', 0, -2, 12, false);
    const b = add('templar', 0, 2, 12, false);
    const me = add('shaman', 1, 0, 0, true, { ult: 1 });
    m.ready();
    m.charge(me);
    run(1.5);
    expect(m.of('cast').some((e) => e.ability === 'walkingStorm')).toBe(true);
    // Fought from where it stood, the storm would strike nobody: he walks in until they are inside it.
    run(2.5);
    expect(Math.min(flat(me.pos, a.pos), flat(me.pos, b.pos))).toBeLessThan(SHAMAN.walkingStorm.auraRadius - 1);
  });

  it('saves the Chorus for when several friends are hurt', () => {
    const { m, add, run } = bench();
    const foe = add('pyromancer', 0, 0, 30, false);
    const me = add('cleric', 1, 0, -2);
    const a = add('warrior', 1, -3, 2, false);
    const b = add('rogue', 1, 3, 2, false);
    m.ready();
    m.charge(me);
    const chorus = (): number => m.of('heal').filter((e) => e.ability === 'chorusOfDawn').length;
    // One friend hurt: her own healing is enough for that.
    m.sim.damage(a, a.maxHp * 0.7, foe, 'test', a.pos);
    run(1);
    expect(chorus()).toBe(0);
    expect(me.hero!.ult).toBe(100);
    // Then the other is hurt as badly.
    m.sim.damage(a, a.hp * 0.8, foe, 'test', a.pos);
    m.sim.damage(b, b.maxHp * 0.7, foe, 'test', b.pos);
    run(1);
    expect(chorus()).toBeGreaterThan(0);
  });

  it('turns from one enemy to another it already has in view and fires at once, without the pause it takes over someone new', () => {
    // How long from the first enemy falling until it fires on the second, who stood in its view all along, or who has
    // only just come round the wall. A bot held back to an easier setting takes the whole moment either way.
    const afterFall = (inView: boolean, eased = false): number => {
      const { m, world, add, run } = bench(0.5);
      if (eased) world.ease = { react: 0.1 };
      const me = add('pyromancer', 0, 0, 0);
      const first = add('warrior', 1, -3, -10, false);
      const second = add('warrior', 1, inView ? 3 : COVER_X + 3, inView ? -10 : 0, false);
      m.ready();
      run(1.5);
      expect(m.of('fire').length).toBeGreaterThan(0);
      if (!inView) m.place(second, 3, -10);
      m.sim.damage(first, first.maxHp * 2, me, 'test', first.pos);
      me.hero!.fireTimer = 0;
      m.clear();
      for (let t = 1; t <= 120; t++) {
        run(1 / 60);
        if (m.of('fire').length > 0) return t / 60;
      }
      return Infinity;
    };
    const known = afterFall(true);
    expect(known).toBeLessThan(0.35);
    expect(afterFall(false)).toBeGreaterThan(known + 0.12);
    expect(afterFall(true, true)).toBeGreaterThan(known + 0.12);
  });

  it('notices a meteor later and less often the clumsier it is', () => {
    const dodged = [0, 0];
    for (let trial = 0; trial < 12; trial++) {
      for (const [i, skill] of [[0, 1], [1, 0]] as const) {
        const { m, world, add, run } = bench(skill);
        // Holding a place with nobody about, it stands still: only seeing the mark moves it.
        world.objective = { goal: () => ({ pos: v3(0, 0, 0), radius: 4 }), flanks: [[], []], flankChance: () => 0 };
        // The caster is out of sight behind the wall, so nothing but the mark gives the bot a reason to move.
        const caster = add('pyromancer', 0, COVER_X + 2, 0, false);
        const me = add('pyromancer', 1, 0, 0);
        m.ready();
        run(2);
        // Each mark is a new strike, and each bot decides afresh whether it has seen it.
        for (let k = 0; k < trial; k++) m.sim.scheduleStrike(caster, 'cinderfall', v3(-25, 0, -25), 1, 0.02);
        run(0.1);
        const at = v3(me.pos.x, 0, me.pos.z);
        // Narrower than a real one, so that a bot who sees it at once can walk clear without help.
        m.sim.scheduleStrike(caster, 'cinderfall', at, 4, PYROMANCER.cinderfall.delay);
        run(PYROMANCER.cinderfall.delay + 0.3);
        if (m.damageTo(me, 'cinderfall') === 0) dodged[i]!++;
      }
    }
    expect(dodged[0]).toBe(12);
    expect(dodged[1]).toBeLessThan(7);
  });
});

describe('a bot on the easiest settings', () => {
  /**
   * Damage a lone bot does in `seconds` to an enemy warrior strafing 10 to 22 m off, healed each moment: summed
   * over a few fights, since one alone turns on a hit or two.
   */
  const pressure = (hero: HeroId, ease: BotWorld['ease'], seconds: number): number => {
    let dealt = 0;
    for (let k = 0; k < 8; k++) {
      const { m, world, add, run } = bench(0, 11 + k);
      if (ease) world.ease = ease;
      const me = add(hero, 1, 0, -8);
      const foe = add('warrior', 0, 0, 8, false);
      m.ready();
      const move = seeded(5 + k);
      let side = 1, until = 0, i = 0;
      run(seconds, () => {
        if (i++ >= until) {
          side = move() < 0.5 ? -1 : 1;
          until = i + Math.round((0.4 + move()) * 60);
        }
        const d = flat(foe.pos, me.pos);
        m.look(foe, me);
        m.hold(foe, { moveX: side, moveZ: d < 10 ? -0.7 : d > 22 ? 0.7 : 0 });
        foe.hp = foe.maxHp;
      });
      dealt += m.damageTo(foe);
    }
    return dealt;
  };

  it('holds back: on Super easy it does well under half the damage of a bot of no skill that holds nothing back', () => {
    // Even a skill of 0 hits about three quarters as hard as Tough: the easiest settings need more than that.
    const superEasy = { aim: 2.5, react: 0.5, trigger: 0.45, abilities: 6 };
    for (const hero of ['pyromancer', 'warrior'] as const) {
      const full = pressure(hero, undefined, 15);
      const eased = pressure(hero, superEasy, 15);
      expect(full, hero).toBeGreaterThan(0);
      expect(eased / full, hero).toBeLessThan(0.55);
    }
  });
});

describe("a bot on a team mate's call", () => {
  it('comes to the one who called "Group up", and stays by them', () => {
    const { m, add, run, hearers } = bench();
    const me = add('warrior', 1, -20, -20, false);
    const a = add('pyromancer', 1, 8, 0);
    const b = add('cleric', 1, 6, -16);
    m.ready();
    run(1);
    expect(Math.min(flat(a.pos, me.pos), flat(b.pos, me.pos))).toBeGreaterThan(ORDERS.near * 3);
    expect(callBots(hearers(a, b), me, 'group', null, null)).toBeGreaterThanOrEqual(0);
    run(7);
    expect(flat(a.pos, me.pos)).toBeLessThan(ORDERS.near + 1);
    expect(flat(b.pos, me.pos)).toBeLessThan(ORDERS.near + 1);
    run(3);
    expect(flat(a.pos, me.pos)).toBeLessThan(ORDERS.near + 1);
  });

  it('fights the foe pinged before one nearer', () => {
    for (const pinged of [false, true]) {
      const { m, add, run, hearers } = bench();
      const me = add('warrior', 1, -8, -8, false);
      const near = add('warrior', 0, -3, 9, false);
      const far = add('templar', 0, 5, 16, false);
      const bot = add('pyromancer', 1, 0, 0);
      m.ready();
      if (pinged) callBots(hearers(bot), me, 'enemy', v3(far.pos.x, 2, far.pos.z), far);
      run(1.5);
      expect(m.damageTo(far) > 0, `pinged ${pinged}`).toBe(pinged);
      expect(m.damageTo(near) > 0, `pinged ${pinged}`).toBe(!pinged);
    }
  });

  it('heals the one who asked, though only lightly hurt, where it would otherwise save its healing', () => {
    for (const asked of [false, true]) {
      const { m, add, run, hearers } = bench();
      const me = add('warrior', 1, -16, 18, false);
      const cleric = add('cleric', 1, 10, -16);
      add('pyromancer', 0, 20, 26, false);
      m.ready();
      me.hp = me.maxHp * 0.85;
      if (asked) expect(callBots(hearers(cleric), me, 'heal', null, null)).toBe(0);
      run(6);
      const healed = m.of('heal').filter((e) => e.target === me.id).length;
      expect(healed > 0, `asked ${asked}`).toBe(asked);
    }
  });

  it('only a healer takes "Need healing"', () => {
    const { m, add, hearers } = bench();
    const me = add('warrior', 1, -16, 18, false);
    const mage = add('pyromancer', 1, 10, -16);
    m.ready();
    expect(callBots(hearers(mage), me, 'heal', null, null)).toBe(-1);
  });

  it('holds its ground on "Attack", where alone against a crowd it would give ground', () => {
    for (const pushed of [false, true]) {
      const { m, add, run, hearers } = bench();
      const me = add('pyromancer', 1, 0, -4);
      const friend = add('warrior', 1, 0, -22, false);
      for (let k = 0; k < 3; k++) add('templar', 0, -4 + k * 4, 12, false);
      m.ready();
      if (pushed) callBots(hearers(me), friend, 'push', null, null);
      const before = flat(me.pos, friend.pos);
      run(1.5);
      if (pushed) expect(flat(me.pos, friend.pos)).toBeGreaterThan(before - 2);
      else expect(flat(me.pos, friend.pos)).toBeLessThan(before - 4);
    }
  });

  it('falls back to the one who called "Fall back", leaving a fight it would stay in', () => {
    for (const called of [false, true]) {
      const { m, add, run, hearers } = bench();
      const me = add('warrior', 1, 0, -24, false);
      const bot = add('pyromancer', 1, 0, 0);
      add('templar', 0, 0, 14, false);
      m.ready();
      if (called) callBots(hearers(bot), me, 'back', null, null);
      run(5);
      expect(flat(bot.pos, me.pos) < ORDERS.near + 1, `called ${called}`).toBe(called);
    }
  });

  it('holds where "Defend" was called, with no objective to hold, though the caller moves on', () => {
    const { m, add, run, hearers } = bench();
    const me = add('warrior', 1, -20, -20, false);
    const bot = add('pyromancer', 1, 8, 0);
    m.ready();
    const spot = v3(me.pos.x, 0, me.pos.z);
    callBots(hearers(bot), me, 'hold', null, null);
    m.place(me, 20, -20);
    run(7);
    expect(flat(bot.pos, spot)).toBeLessThan(ORDERS.near + 1);
    run(5);
    expect(flat(bot.pos, spot)).toBeLessThan(ORDERS.near + 1);
  });

  it('sends the few nearest to a spot pinged "Over here", and one of them answers', () => {
    const { m, add, run, hearers } = bench();
    const me = add('warrior', 1, -20, -20, false);
    const spot = v3(-18, 0, 18);
    const near = add('rogue', 1, -12, 12);
    const next = add('cleric', 1, 0, 14);
    const far = add('pyromancer', 1, 16, -14);
    m.ready();
    const ears = hearers(far, next, near);
    const answer = callBots(ears, me, 'here', spot, null);
    expect(HERE_BOTS).toBe(2);
    expect(answer).toBe(2);
    expect(ears.map((h) => h.bot.asked)).toEqual([null, 'here', 'here']);
    run(5);
    expect(flat(near.pos, spot)).toBeLessThan(ORDERS.near);
    expect(flat(next.pos, spot)).toBeLessThan(ORDERS.near);
  });

  it('leaves "Group up" when the one who called it falls', () => {
    const { m, add, run, hearers } = bench();
    const me = add('warrior', 1, -20, -20, false);
    const bot = add('pyromancer', 1, 18, 10);
    const foe = add('templar', 0, -24, -26, false);
    m.ready();
    callBots(hearers(bot), me, 'group', null, null);
    run(0.5);
    expect(hearers(bot)[0]!.bot.asked).toBe('group');
    m.sim.damage(me, me.hp + 1000, foe, 'test', me.pos);
    expect(me.alive).toBe(false);
    run(0.2);
    expect(hearers(bot)[0]!.bot.asked).toBeNull();
  });

  it('says which foe it has in plain sight, for the team to be told of: none hidden behind a wall', () => {
    const { m, add, run, hearers } = bench();
    const bot = add('pyromancer', 1, 0, 0);
    const hidden = add('rogue', 0, COVER_X + 3, 0, false);
    m.ready();
    run(1);
    expect(hearers(bot)[0]!.bot.sighted).toBeNull();
    const open = add('warrior', 0, -4, 14, false);
    run(1);
    expect(hearers(bot)[0]!.bot.sighted).toBe(open);
    expect(hidden.alive).toBe(true);
  });

  it('does not take a call from the other team, nor one that asks nothing of it', () => {
    const { m, add, hearers } = bench();
    const foe = add('warrior', 0, -20, -20, false);
    const me = add('warrior', 1, -20, 20, false);
    const bot = add('pyromancer', 1, 18, 10);
    m.ready();
    expect(callBots(hearers(bot), foe, 'group', null, null)).toBe(-1);
    for (const call of ['thanks', 'hello', 'omw', 'ult'] as const) expect(callBots(hearers(bot), me, call, null, null)).toBe(-1);
    expect(hearers(bot)[0]!.bot.asked).toBeNull();
  });

  it('acknowledges an enemy ping aloud via callBots', () => {
    const { m, add, hearers } = bench();
    const me = add('warrior', 1, -8, -8, false);
    const foe = add('templar', 0, 5, 16, false);
    const bot = add('pyromancer', 1, 0, 0);
    m.ready();
    expect(callBots(hearers(bot), me, 'enemy', v3(foe.pos.x, 2, foe.pos.z), foe)).toBe(0);
  });
});

describe('teamplay bots (normal+)', () => {
  it('regroups near spawn when 2+ allies recently fell outside overtime, and pushes during overtime', () => {
    for (const overtime of [false, true]) {
      const { m, world, add, run } = bench(0.35);
      // Objective far away from spawn so the bot would walk toward it unless regrouping.
      world.objective = { goal: () => ({ pos: v3(0, 0, 26), radius: 5, overtime }), flanks: [[], []], flankChance: () => 0 };
      const me = add('warrior', 1, 0, -22);
      const deadA = add('rogue', 1, -3, -22, false);
      const deadB = add('cleric', 1, 3, -22, false);
      const foe = add('templar', 0, COVER_X + 4, 24, false);
      m.ready();
      // Place two teammates on the respawn timer.
      m.sim.damage(deadA, deadA.maxHp * 3, foe, 'test', deadA.pos);
      m.sim.damage(deadB, deadB.maxHp * 3, foe, 'test', deadB.pos);
      expect(deadA.alive).toBe(false);
      expect(deadB.alive).toBe(false);
      const startZ = me.pos.z;
      run(2.5);
      if (overtime) expect(me.pos.z, 'pushes in overtime').toBeGreaterThan(startZ + 8);
      else expect(me.pos.z, 'holds staging ground outside overtime').toBeLessThan(startZ + 6);
    }
  });

  it('peels an enemy diving an allied Mender over another equally close enemy', () => {
    const { m, add, run } = bench(0.45);
    const mender = add('cleric', 1, -8, 4, false);
    const diver = add('rogue', 0, -6, 8, false);
    const other = add('warrior', 0, 6, 8, false);
    add('pyromancer', 1, 0, -4);
    m.ready();
    run(1.5);
    expect(m.damageTo(diver)).toBeGreaterThan(0);
    expect(m.damageTo(other)).toBe(0);
    expect(mender.alive).toBe(true);
  });

  it('prioritizes healing a critical ally (<45% HP) over a lightly hurt teammate who pinged heal', () => {
    const { m, add, run, hearers } = bench(0.45);
    const critical = add('warrior', 1, -4, 4, false);
    const caller = add('rogue', 1, 4, 4, false);
    const cleric = add('cleric', 1, 0, -4);
    add('pyromancer', 0, 20, 26, false);
    m.ready();
    critical.hp = critical.maxHp * 0.3;
    caller.hp = caller.maxHp * 0.85;
    callBots(hearers(cleric), caller, 'heal', null, null);
    run(2);
    const healedCritical = m.of('heal').filter((e) => e.target === critical.id).length;
    expect(healedCritical).toBeGreaterThan(0);
  });

  it('combos AoE ultimate onto a CC-d (frozen/stunned) enemy at normal+ skill', () => {
    const { m, add, run } = bench(0.15);
    const me = add('pyromancer', 1, 0, -6);
    const foe = add('warrior', 0, 0, 14, false);
    m.ready();
    m.charge(me);
    // Freeze the enemy for 3 seconds: a normal+ bot should immediately combo Cinderfall instead of waiting for 2 enemies.
    foe.frozenUntil = m.sim.tick + 180;
    run(3);
    expect(m.of('meteorCall').length).toBeGreaterThanOrEqual(1);
  });
});
