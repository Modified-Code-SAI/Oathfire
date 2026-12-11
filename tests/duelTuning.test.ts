// Duels play the heroes' numbers with DUEL_TUNING's shares laid over them; every other match plays them as they are.

import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BOT_SKILLS, duelFoeAt, foesAt } from '../src/sim/bots/levels';
import { ABILITY_SLOTS, CLERIC, DUEL_TUNING, HERO_IDS, WARRIOR, formsOf, ticks } from '../src/sim/data';
import { BOT_LEVELS } from '../src/sim/net/arena';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** The tables as the game has them, put back after each test that changes them. */
const kept = JSON.parse(JSON.stringify(DUEL_TUNING)) as typeof DUEL_TUNING;
afterEach(() => {
  for (const key of Object.keys(kept) as Array<keyof typeof DUEL_TUNING>) {
    const table = DUEL_TUNING[key] as Record<string, unknown>;
    for (const k of Object.keys(table)) delete table[k];
    Object.assign(table, JSON.parse(JSON.stringify(kept[key])));
  }
});

/** Every share back to 1, for a test that sets its own. */
const allOnes = (): void => {
  for (const key of Object.keys(DUEL_TUNING) as Array<keyof typeof DUEL_TUNING>) {
    const table = DUEL_TUNING[key] as Record<string, unknown>;
    for (const k of Object.keys(table)) {
      if (key === 'health') table[k] = 1;
      else delete table[k];
    }
  }
};

describe('duel numbers', () => {
  it('scale health, damage, healing, shields, waits, ultimates and what barriers can take, in a duel only', () => {
    allOnes();
    DUEL_TUNING.health.warrior = 0.5;
    DUEL_TUNING.damage.hurledAxe = 0.5;
    DUEL_TUNING.heal.mendingLight = 0.5;
    DUEL_TUNING.shield.shieldingVow = 0.5;
    DUEL_TUNING.cooldown.bullRush = 0.5;
    DUEL_TUNING.cooldown.avalanche = 2;
    DUEL_TUNING.standing.towerShield = 0.5;
    const seen = [false, true].map((duel) => {
      const m = new Match(undefined, false, duel);
      const warrior = m.add('warrior', 0, 0, 0);
      const cleric = m.add('cleric', 1, 0, 10);
      m.ready();
      const hurt = m.sim.damage(cleric, 400, warrior, 'hurledAxe', v3());
      const other = m.sim.damage(cleric, 400, warrior, 'bullRush', v3());
      const healed = m.sim.heal(cleric, 400, cleric, 'mendingLight');
      m.sim.addShield(cleric, 400, 4, cleric, 'shieldingVow');
      m.hold(warrior, { buttons: BTN.ALT });
      m.run(0.2);
      const shield = m.sim.barriers.find((b) => b.kind === 'towerShield')!;
      m.sim.damageBarrier(shield, 400, cleric, 'rebuke', v3());
      warrior.hero!.ult = 0;
      m.sim.addUlt(warrior, 10);
      return { hp: warrior.maxHp, hurt, other, healed, shield: cleric.shield, wait: warrior.hero!.cooldownMax.f, barrier: shield.maxHp - shield.hp, ult: warrior.hero!.ult };
    });
    const [plain, duel] = seen as [(typeof seen)[0], (typeof seen)[0]];
    expect(plain).toEqual({ hp: WARRIOR.maxHp, hurt: 400, other: 400, healed: 300, shield: 400, wait: ticks(WARRIOR.bullRush.cooldown), barrier: 400, ult: 10 });
    // Healing on a hero hurt a moment ago lands at its usual share, on top of the duel's.
    expect(duel).toEqual({ hp: WARRIOR.maxHp / 2, hurt: 200, other: 400, healed: 150, shield: 200, wait: ticks(WARRIOR.bullRush.cooldown / 2), barrier: 800, ult: 5 });
  });

  it('scale one hero\'s damage to one particular other hero, its summons\' too, in a duel only', () => {
    allOnes();
    DUEL_TUNING.matchups.druid = { warrior: 0.5 };
    DUEL_TUNING.matchups.necromancer = { warrior: 2 };
    const seen = [false, true].map((duel) => {
      const m = new Match(undefined, false, duel);
      const druid = m.add('druid', 0, 0, 0);
      const necro = m.add('necromancer', 0, 2, 0);
      const warrior = m.add('warrior', 1, 0, 10);
      const templar = m.add('templar', 1, 2, 10);
      m.ready();
      const bones = m.sim.addSummon(necro, 'thrall', v3(1, 0.1, 8), 0, { hp: 100, radius: 0.4, height: 1.6, duration: 20 });
      return [
        m.sim.damage(warrior, 40, druid, 'thornVolley', v3()),
        m.sim.damage(templar, 40, druid, 'thornVolley', v3()),
        m.sim.damage(warrior, 40, bones, 'thrall', v3()),
        m.sim.damage(druid, 40, warrior, 'hurledAxe', v3()),
        m.sim.damage(bones, 40, warrior, 'hurledAxe', v3()),
      ];
    });
    expect(seen).toEqual([[40, 40, 40, 40, 40], [20, 40, 80, 40, 40]]);
  });

  it('lay the pair shares over a duel two against two only: health, and the healing and shields a hero gives', () => {
    allOnes();
    DUEL_TUNING.pairHealth.cleric = 0.5;
    DUEL_TUNING.pairMending.cleric = 0.5;
    const seen = ([[false, false], [true, false], [true, true]] as const).map(([duel, pairs]) => {
      const m = new Match(undefined, false, duel, pairs);
      const cleric = m.add('cleric', 0, 0, 0);
      const mate = m.add('warrior', 0, 2, 0);
      const druid = m.add('druid', 0, 4, 0);
      m.ready();
      for (const u of [cleric, mate]) u.hp = 1;
      // What she gives her team mate and herself alike; a hero the table leaves out gives as in any duel.
      const toMate = m.sim.heal(mate, 40, cleric, 'mendingLight');
      const toSelf = m.sim.heal(cleric, 40, cleric, 'mendingLight');
      const fromDruid = m.sim.heal(mate, 40, druid, 'rootfast');
      m.sim.addShield(mate, 40, 4, cleric, 'wingedVow');
      m.sim.addShield(cleric, 40, 4, cleric, 'wingedVow');
      return { hp: cleric.maxHp, mateHp: mate.maxHp, toMate, toSelf, fromDruid, mateShield: mate.shield, ownShield: cleric.shield };
    });
    const whole = { hp: CLERIC.maxHp, mateHp: WARRIOR.maxHp, toMate: 40, toSelf: 40, fromDruid: 40, mateShield: 40, ownShield: 40 };
    expect(seen).toEqual([whole, whole, { ...whole, hp: CLERIC.maxHp / 2, toMate: 20, toSelf: 20, mateShield: 20, ownShield: 20 }]);
  });

  it('make lasting effects stronger or weaker by their ability, in a duel only', () => {
    allOnes();
    DUEL_TUNING.effect.ironhide = 0.6;
    DUEL_TUNING.effect.marchingRoar = 2;
    DUEL_TUNING.effect.vaultingRush = 1.5;
    DUEL_TUNING.effect.moonlessHour = 1.5;
    DUEL_TUNING.effect.arrestingLight = 0.5;
    const seen = [false, true].map((duel) => {
      const m = new Match(undefined, false, duel);
      const warrior = m.add('warrior', 0, 0, 0);
      const rogue = m.add('rogue', 0, 0, 3);
      const cleric = m.add('cleric', 1, 0, 10);
      m.ready();
      m.sim.addEffect(warrior, 'guard', warrior, 'ironhide', 3, 0.5);
      m.sim.addEffect(rogue, 'haste', warrior, 'marchingRoar', 3, 1.3);
      m.sim.addEffect(cleric, 'slow', warrior, 'vaultingRush', 3, 0.6);
      m.sim.addEffect(rogue, 'stealth', rogue, 'moonlessHour', 4, 1);
      m.sim.addEffect(cleric, 'guard', cleric, 'anoint', 3, 0.5);
      const now = m.sim.tick;
      m.sim.applyRoot(warrior, 2, 'arrestingLight');
      const stealth = rogue.effects.find((e) => e.kind === 'stealth')!;
      return {
        guard: m.sim.damageTakenFactor(warrior),
        other: m.sim.damageTakenFactor(cleric),
        haste: +m.sim.speedFactor(rogue).toFixed(3),
        slow: +m.sim.speedFactor(cleric).toFixed(3),
        hidden: stealth.until - now,
        rooted: warrior.frozenUntil - now,
      };
    });
    const [plain, duel] = seen as [(typeof seen)[0], (typeof seen)[0]];
    expect(plain).toEqual({ guard: 0.5, other: 0.5, haste: 1.3, slow: 0.6, hidden: ticks(4), rooted: ticks(2) });
    // Ironhide spares 30% instead of 50%, the roar adds twice the speed, the slow takes off 60% instead of 40%, the
    // vanish lasts half as long again, the root half as long, and Anoint, with no share, is as it was.
    expect(duel).toEqual({ guard: 0.7, other: 0.5, haste: 1.6, slow: 0.4, hidden: ticks(6), rooted: ticks(1) });
  });

  it('keeps every share near the numbers made for teams, and names only things the rules have', () => {
    const { bots: _, matchups: __, ...tables } = DUEL_TUNING;
    const shares = Object.values(tables).flatMap((table) => Object.entries(table as Record<string, number>));
    for (const [name, share] of shares) {
      expect(share, name).toBeGreaterThanOrEqual(0.3);
      expect(share, name).toBeLessThanOrEqual(2);
    }
    expect(Object.keys(DUEL_TUNING.health).sort()).toEqual([...HERO_IDS].sort());
    for (const hero of [...Object.keys(DUEL_TUNING.pairHealth), ...Object.keys(DUEL_TUNING.pairMending)]) expect(HERO_IDS, hero).toContain(hero);
    // A matchup names two different heroes, and nudges their damage to each other only a little.
    for (const [by, foes] of Object.entries(DUEL_TUNING.matchups)) {
      expect(HERO_IDS, by).toContain(by);
      for (const [foe, share] of Object.entries(foes!)) {
        expect(HERO_IDS, foe).toContain(foe);
        expect(foe, by).not.toBe(by);
        expect(share, `${by} to ${foe}`).toBeGreaterThanOrEqual(0.6);
        expect(share, `${by} to ${foe}`).toBeLessThanOrEqual(1.6);
      }
    }
    const forms = new Set(HERO_IDS.flatMap((id) => ABILITY_SLOTS.flatMap((slot) => formsOf(id, slot))));
    // Every button but the primary waits between uses, and an ultimate fills: those are the forms a wait share can name.
    const primaries = new Set(HERO_IDS.flatMap((id) => formsOf(id, 'primary')));
    for (const form of Object.keys(DUEL_TUNING.cooldown)) {
      expect(forms.has(form), form).toBe(true);
      expect(primaries.has(form), `${form} is a primary`).toBe(false);
    }
    // Damage, healing, shields and what stands are named as the rules name them: each name is in the rules' code.
    const rules = ['src/sim/sim.ts', ...readdirSync('src/sim/heroes').map((f) => `src/sim/heroes/${f}`), 'src/sim/types.ts']
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    for (const table of [DUEL_TUNING.damage, DUEL_TUNING.heal, DUEL_TUNING.shield, DUEL_TUNING.standing, DUEL_TUNING.effect]) {
      for (const name of Object.keys(table)) expect(rules.includes(`'${name}'`) || forms.has(name), name).toBe(true);
    }
  });

  it('moves each hero\'s bot of the other team along the settings, and keeps those moves small', () => {
    allOnes();
    // On a setting the bots play as it says; between two, part of the way; a little below Super easy, holding back more.
    BOT_LEVELS.forEach((level, i) => expect(foesAt(i)).toEqual(BOT_SKILLS[level].foes));
    expect(foesAt(2.5).skill).toBeCloseTo(0.25);
    expect(foesAt(2.5).ease).toEqual({ aim: 1.15, react: 0.05, trigger: 0.925, abilities: 0.75 });
    expect(foesAt(-1)).toEqual({ skill: 0, ease: { aim: 3.3, react: 0.75, trigger: 0.25, abilities: 9 } });
    expect(foesAt(-3)).toEqual(foesAt(-1));
    expect(foesAt(7)).toEqual(foesAt(5));
    // With nothing named, every hero's bot plays its setting; a move names the hero and the setting.
    expect(duelFoeAt('cleric', 0)).toEqual(BOT_SKILLS.superEasy.foes);
    DUEL_TUNING.bots.cleric = { superEasy: 1, hard: -0.5 };
    expect(duelFoeAt('cleric', 0)).toEqual(BOT_SKILLS.easy.foes);
    expect(duelFoeAt('cleric', 4)).toEqual(foesAt(3.5));
    expect(duelFoeAt('cleric', 5)).toEqual(BOT_SKILLS.extreme.foes);
    // Between two settings the move is part of the way from one's to the next's: "Match me" plays there.
    expect(duelFoeAt('cleric', 0.5)).toEqual(foesAt(1));
    expect(duelFoeAt('druid', 0)).toEqual(BOT_SKILLS.superEasy.foes);
  });

  it('names only heroes and settings in the bots\' moves, each within a setting either way', () => {
    for (const [hero, moves] of Object.entries(DUEL_TUNING.bots)) {
      expect(HERO_IDS as readonly string[], hero).toContain(hero);
      for (const [level, move] of Object.entries(moves ?? {})) {
        expect(BOT_LEVELS as readonly string[], `${hero} ${level}`).toContain(level);
        expect(Math.abs(move), `${hero} ${level}`).toBeLessThanOrEqual(1.5);
      }
    }
  });
});
