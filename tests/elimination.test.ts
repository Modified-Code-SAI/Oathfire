import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/data';
import { ELIMINATION, Elimination } from '../src/sim/modes/elimination';
import type { ObjectiveEvent } from '../src/sim/modes/types';
import type { Sim } from '../src/sim/sim';

/** Five heroes a side, standing, and a way to send them all home as the rules world does. */
const yard = () => {
  const units = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, team: i < 5 ? 0 : 1, hero: {}, alive: true, hp: 200, maxHp: 200, removed: false, respawnTick: -1 }));
  let home = 0;
  const sim = {
    units,
    sendHeroesHome: () => {
      home++;
      for (const u of units) Object.assign(u, { alive: true, hp: u.maxHp, respawnTick: -1 });
    },
  };
  return { units, sim: sim as unknown as Sim, homes: () => home };
};

/** Fells a hero as the rules world does: down, to come back in six seconds. */
const fell = (u: { alive: boolean; respawnTick: number }, tick = 0): void => {
  u.alive = false;
  u.respawnTick = tick + 6 * TICK_RATE;
};

const run = (rules: Elimination, ticks: number): ObjectiveEvent[] => {
  const out: ObjectiveEvent[] = [];
  for (let i = 0; i < ticks && rules.view.winner === null; i++) out.push(...rules.step([]));
  return out;
};

describe('Elimination', () => {
  it('opens round one, and keeps the fallen down until the round is over', () => {
    const { units, sim } = yard();
    const rules = new Elimination(sim);
    expect(rules.step([])).toEqual([{ type: 'roundStart', round: 1 }]);
    expect(rules.view.standing).toEqual([5, 5]);
    fell(units[0]!);
    fell(units[6]!);
    rules.step([0, 1]);
    expect(units[0]!.respawnTick).toBe(-1);
    expect(units[6]!.respawnTick).toBe(-1);
    expect(rules.view.standing).toEqual([4, 4]);
    expect(rules.view.phase).toBe('fight');
  });

  it('gives the round to the team still standing, then sends everyone home for the next', () => {
    const { units, sim, homes } = yard();
    const rules = new Elimination(sim);
    rules.step([]);
    for (const u of units.slice(5, 9)) fell(u);
    // Their last hero is called.
    expect(rules.step([])).toEqual([{ type: 'lastStanding', team: 1 }]);
    fell(units[9]!);
    expect(rules.step([])).toEqual([{ type: 'roundWon', team: 0, byTime: false, score: [1, 0] }]);
    expect(rules.view.phase).toBe('rest');
    // During the breath the fallen stay down.
    run(rules, ELIMINATION.rest * TICK_RATE - 2);
    expect(units[9]!.alive).toBe(false);
    expect(homes()).toBe(0);
    const next = run(rules, 2);
    expect(next).toEqual([{ type: 'roundStart', round: 2 }]);
    expect(homes()).toBe(1);
    expect(rules.view.round).toBe(2);
    expect(rules.view.phase).toBe('fight');
    expect(rules.view.clock).toBe(ELIMINATION.roundSeconds * TICK_RATE);
  });

  it('settles a round on time by heroes standing, then by health left, else gives it to nobody', () => {
    const { units, sim } = yard();
    const rules = new Elimination(sim);
    fell(units[0]!);
    const news = run(rules, ELIMINATION.roundSeconds * TICK_RATE + 1);
    expect(news).toContainEqual({ type: 'roundWon', team: 1, byTime: true, score: [0, 1] });
    run(rules, ELIMINATION.rest * TICK_RATE);
    units[3]!.hp = 50;
    expect(run(rules, ELIMINATION.roundSeconds * TICK_RATE)).toContainEqual({ type: 'roundWon', team: 1, byTime: true, score: [0, 2] });
    run(rules, ELIMINATION.rest * TICK_RATE);
    expect(run(rules, ELIMINATION.roundSeconds * TICK_RATE)).toContainEqual({ type: 'roundLevel', byTime: true });
    expect(rules.view.score).toEqual([0, 2]);
  });

  it('gives nobody a round in which both sides fall at once', () => {
    const { units, sim } = yard();
    const rules = new Elimination(sim);
    rules.step([]);
    for (const u of units) fell(u);
    expect(rules.step([])).toEqual([{ type: 'roundLevel', byTime: false }]);
    expect(rules.view.score).toEqual([0, 0]);
  });

  it('is won by the first to take four rounds', () => {
    const { units, sim } = yard();
    const rules = new Elimination(sim);
    let news: ObjectiveEvent[] = [];
    for (let round = 0; round < ELIMINATION.target; round++) {
      rules.step([]);
      for (const u of units.slice(0, 5)) fell(u);
      news = run(rules, 1);
      if (rules.view.winner === null) run(rules, ELIMINATION.rest * TICK_RATE);
    }
    expect(news).toEqual([{ type: 'roundWon', team: 1, byTime: false, score: [0, 4] }, { type: 'matchOver', winner: 1 }]);
    expect(rules.view.winner).toBe(1);
    expect(rules.step([])).toEqual([]);
  });

  it('ends after its most rounds with the team ahead, or a draw', () => {
    const { sim } = yard();
    const rules = new Elimination(sim);
    // Nine rounds that nobody takes.
    for (let round = 0; round < ELIMINATION.rounds; round++) run(rules, (ELIMINATION.roundSeconds + ELIMINATION.rest) * TICK_RATE + 1);
    expect(rules.view.winner).toBe(-1);
    expect(rules.view.score).toEqual([0, 0]);
  });

  it('lets a hero change at their gate only as a round begins', () => {
    const { sim } = yard();
    const rules = new Elimination(sim);
    rules.step([]);
    expect(rules.picking).toBe(true);
    run(rules, ELIMINATION.pickSeconds * TICK_RATE);
    expect(rules.picking).toBe(false);
  });
});
