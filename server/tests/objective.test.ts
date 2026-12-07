import { describe, expect, it } from 'vitest';
import { botObjective } from '../../src/sim/bots/objective';
import type { HeroId } from '../../src/sim/data';
import { MATCH_MAPS } from '../../src/sim/maps';
import { EMBER_RUN, type CartView, type ObjectiveView, Road } from '../../src/sim/modes';
import type { Unit } from '../../src/sim/types';

const def = MATCH_MAPS.harrowmill!.objective!;

/** As much of a hero as the bots' reading of the objective looks at. */
const hero = (heroId: HeroId, team: number): Unit => ({ team, hero: { heroId } }) as unknown as Unit;

const kindling = (): ObjectiveView => ({
  mode: 'emberRun',
  phase: 'kindle',
  score: [0, 0],
  target: EMBER_RUN.target,
  ring: { pos: def.point.pos, radius: def.point.radius, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0] },
  cart: null,
  clock: -1,
  overtime: false,
  matchClock: 1000,
  winner: null,
});

const marching = (cart: Partial<CartView> = {}): ObjectiveView => {
  const road = new Road(def.tracks[0]);
  const along = cart.along ?? 12;
  return {
    ...kindling(),
    phase: 'march',
    cart: { pos: road.at(along).pos, yaw: 0, pitch: 0, team: 0, along, length: road.length, pushers: 0, blocked: false, rolling: 0, ...cart },
  };
};

const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('what a bot makes of the objective', () => {
  it('sends everyone into the ring while the shrine is cold', () => {
    const objective = botObjective(kindling(), def);
    for (const id of ['warrior', 'pyromancer', 'rogue', 'cleric'] as const) {
      for (const team of [0, 1]) {
        const goal = objective.goal(hero(id, team))!;
        expect(flat(goal.pos, def.point.pos)).toBe(0);
        expect(goal.radius).toBeLessThan(def.point.radius);
      }
    }
  });

  it("sends a hero not in the Stronghold ring to where it goes next in its last seconds, and keeps those in it there", () => {
    const [middle, side] = def.holds;
    const view: ObjectiveView = { ...kindling(), mode: 'stronghold', phase: 'hold', ring: { ...kindling().ring!, pos: middle!.pos, radius: middle!.radius }, clock: 300, next: { pos: side!.pos, radius: side!.radius } };
    const objective = botObjective(view, def);
    const at = (unit: Unit, p: { x: number; y: number; z: number }): Unit => Object.assign(unit, { pos: { ...p } });
    const away = at(hero('rogue', 1), { x: middle!.pos.x, y: middle!.pos.y, z: middle!.pos.z + middle!.radius + 10 });
    const holding = at(hero('warrior', 0), middle!.pos);
    expect(flat(objective.goal(away)!.pos, side!.pos)).toBe(0);
    expect(flat(objective.goal(holding)!.pos, middle!.pos)).toBe(0);
    // In overtime the ring stays, so everyone fights for it.
    view.overtime = true;
    expect(flat(objective.goal(away)!.pos, middle!.pos)).toBe(0);
    view.overtime = false;
    view.next = null;
    expect(flat(objective.goal(away)!.pos, middle!.pos)).toBe(0);
  });

  it('reads the mode afresh each time it is asked', () => {
    const view = kindling();
    const objective = botObjective(view, def);
    Object.assign(view, marching());
    expect(flat(objective.goal(hero('warrior', 0))!.pos, view.cart!.pos)).toBe(0);
    view.winner = 0;
    expect(objective.goal(hero('warrior', 0))).toBeNull();
  });

  it('puts the pushers at the cart, near enough to count', () => {
    const view = marching();
    const objective = botObjective(view, def);
    for (const id of ['warrior', 'pyromancer', 'rogue', 'cleric'] as const) {
      const goal = objective.goal(hero(id, 0))!;
      expect(flat(goal.pos, view.cart!.pos)).toBe(0);
      expect(goal.radius).toBeLessThan(EMBER_RUN.cartReach);
    }
  });

  it('gives everyone at the cart a place beside it, not inside it', () => {
    const view = marching({ pushers: 1, blocked: false });
    const objective = botObjective(view, def);
    for (const [id, team] of [['warrior', 0], ['cleric', 0], ['templar', 1], ['pyromancer', 1]] as const) {
      const goal = objective.goal(hero(id, team))!;
      // Half the cart's length and a body's reach, with room between that and the edge of its reach.
      expect(goal.clear).toBeGreaterThan(1.26 + 0.4);
      expect(goal.radius).toBeGreaterThan(goal.clear! + 0.8);
    }
    // In the shrine's ring there is nothing solid in the middle.
    expect(botObjective(kindling(), def).goal(hero('warrior', 0))!.clear ?? 0).toBe(0);
  });

  it('lets a prowler range ahead of the cart, but only while someone else pushes it', () => {
    const view = marching({ pushers: 2 });
    const objective = botObjective(view, def);
    const ahead = objective.goal(hero('rogue', 0))!;
    expect(flat(ahead.pos, view.cart!.pos)).toBeGreaterThan(EMBER_RUN.cartReach);
    // Further down the road the cart is taking, not back up it.
    expect(Math.abs(ahead.pos.z)).toBeGreaterThan(Math.abs(view.cart!.pos.z));
    expect(flat(objective.goal(hero('warrior', 0))!.pos, view.cart!.pos)).toBe(0);
    // At the road's end there is nowhere ahead to go.
    const last = marching({ pushers: 2, along: new Road(def.tracks[0]).length - 2 });
    expect(flat(botObjective(last, def).goal(hero('rogue', 0))!.pos, last.cart!.pos)).toBe(0);
  });

  it('stands the sturdy in the cart\'s way, and the rest behind them once it is stopped', () => {
    const open = marching({ pushers: 1, blocked: false });
    // Nobody is stopping it, so everybody must.
    for (const id of ['warrior', 'pyromancer', 'rogue', 'cleric'] as const) {
      expect(flat(botObjective(open, def).goal(hero(id, 1))!.pos, open.cart!.pos)).toBe(0);
    }
    const stopped = marching({ pushers: 1, blocked: true });
    const objective = botObjective(stopped, def);
    expect(flat(objective.goal(hero('templar', 1))!.pos, stopped.cart!.pos)).toBe(0);
    expect(flat(objective.goal(hero('necromancer', 1))!.pos, stopped.cart!.pos)).toBe(0);
    for (const id of ['druid', 'shaman'] as const) {
      const goal = objective.goal(hero(id, 1))!;
      expect(flat(goal.pos, stopped.cart!.pos)).toBeGreaterThan(EMBER_RUN.cartReach);
      expect(Math.abs(goal.pos.z)).toBeGreaterThan(Math.abs(stopped.cart!.pos.z));
    }
  });

  it('knows the ways round on every map, one set for each team, and who likes to take them', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const objective = botObjective(kindling(), map.objective!);
      expect(objective.flanks[0].length).toBeGreaterThan(0);
      expect(objective.flanks[1]).toHaveLength(objective.flanks[0].length);
      // Each team's ways round are on its own half.
      const side = Math.sign(map.spawns.find((x) => x.team === 0)!.pos.z);
      for (const p of objective.flanks[0]) expect(Math.sign(p.z)).toBe(side);
      for (const p of objective.flanks[1]) expect(Math.sign(p.z)).toBe(-side);
    }
    const objective = botObjective(kindling(), def);
    expect(objective.flankChance(hero('rogue', 0))).toBeGreaterThan(objective.flankChance(hero('pyromancer', 0)));
    expect(objective.flankChance(hero('pyromancer', 0))).toBeGreaterThan(objective.flankChance(hero('warrior', 0)));
  });
});
