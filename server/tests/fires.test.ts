// Signal Fires on the server's side: how the bots share themselves out between the three fires, and a room
// played for it, which shows a player every fire and tells them as each one is lit.

import { beforeAll, describe, expect, it } from 'vitest';
import { botObjective } from '../../src/sim/bots/objective';
import type { HeroId } from '../../src/sim/data';
import { MATCH_MAPS } from '../../src/sim/maps';
import { type ObjectiveEvent, type ObjectiveView, type RingView, SIGNAL_FIRES, homeFires } from '../../src/sim/modes';
import { OBJECTIVE_LIST, readObjective } from '../../src/sim/net/objective';
import type { Plain } from '../../src/sim/net/state';
import { initPhysics } from '../../src/sim/physics';
import type { Unit } from '../../src/sim/types';
import type { NetClient } from '../../src/client/net/client';
import { TestNet } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const def = MATCH_MAPS.harrowmill!.objective!;
const [HOME0, HOME1] = homeFires(def);

const fires = (): RingView[] => def.holds.map((h) => ({ pos: h.pos, radius: h.radius, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0] }));

const viewOf = (list: RingView[]): ObjectiveView => ({
  mode: 'signalFires',
  phase: 'hold',
  score: [0, 0],
  target: SIGNAL_FIRES.target,
  ring: null,
  cart: null,
  clock: -1,
  overtime: false,
  matchClock: 1000,
  winner: null,
  fires: list,
});

const ROLES: HeroId[] = ['warrior', 'pyromancer', 'rogue', 'cleric', 'necromancer'];

/** Five heroes a team, standing at their gate: as much of each as the bots' reading of the objective looks at. */
const teams = (): Unit[] => {
  const out: Unit[] = [];
  for (const team of [0, 1]) {
    const gate = def.tracks[1 - team]!.at(-1)!;
    ROLES.forEach((heroId, i) => out.push({ id: team * 10 + i + 1, team, alive: true, removed: false, pos: { x: gate.x + i, y: gate.y, z: gate.z }, hero: { heroId } } as unknown as Unit));
  }
  return out;
};

/** How many of a team are sent to each fire. */
const shares = (objective: ReturnType<typeof botObjective>, units: Unit[], team: number): number[] => {
  const n = def.holds.map(() => 0);
  for (const u of units) {
    if (u.team !== team) continue;
    const goal = objective.goal(u)!;
    const at = def.holds.findIndex((h) => h.pos === goal.pos);
    n[at]!++;
  }
  return n;
};

describe('what bots make of Signal Fires', () => {
  it('sends one of each team to light its own fire, and the rest to the middle', () => {
    const units = teams();
    const objective = botObjective(viewOf(fires()), def, () => units);
    const want0 = [4, 0, 0], want1 = [4, 0, 0];
    want0[HOME0] = 1;
    want1[HOME1] = 1;
    expect(shares(objective, units, 0)).toEqual(want0);
    expect(shares(objective, units, 1)).toEqual(want1);
    // A hero sent to their own fire goes straight there, not round by a side way.
    const guard = units.find((u) => u.team === 0 && objective.goal(u)!.pos === def.holds[HOME0]!.pos)!;
    expect(objective.flankChance(guard)).toBe(0);
  });

  it('leaves its own fire be once it is lit and safe, and sends some on once the middle is theirs', () => {
    const units = teams();
    const list = fires();
    const view = viewOf(list);
    const objective = botObjective(view, def, () => units);
    list[HOME0]!.owner = 0;
    list[HOME0]!.progress = 1;
    view.matchClock -= 10 * 60;
    expect(shares(objective, units, 0)[0]).toBe(5);
    // The middle theirs but still fought over, five against five: nobody goes off alone to be caught.
    list[0]!.owner = 0;
    list[0]!.progress = 1;
    list[0]!.inside = [2, 1];
    view.matchClock--;
    expect(shares(objective, units, 0)[HOME1]).toBe(0);
    // One of the other team falls: two slip round to the far fire together.
    units.find((u) => u.team === 1)!.alive = false;
    view.matchClock--;
    expect(shares(objective, units, 0)[HOME1]).toBe(2);
    // Safe for a while: about half go on.
    list[0]!.inside = [2, 0];
    view.matchClock -= 5 * 60;
    expect(shares(objective, units, 0)[HOME1]).toBe(3);
  });

  it('sees a raid through once it has set out, and while the fire is going its way', () => {
    const units = teams();
    const list = fires();
    const view = viewOf(list);
    const objective = botObjective(view, def, () => units);
    const fallen = units.find((u) => u.team === 1)!;
    const step = (seconds: number): void => {
      for (let i = 0; i < seconds * 60; i++) {
        view.matchClock--;
        shares(objective, units, 0);
      }
    };
    list[HOME0]!.owner = 0;
    list[HOME0]!.progress = 1;
    list[HOME1]!.owner = 1;
    list[HOME1]!.progress = 1;
    list[0]!.owner = 0;
    list[0]!.progress = 1;
    list[0]!.inside = [2, 1];
    view.matchClock -= 10 * 60;
    fallen.alive = false;
    step(1);
    expect(shares(objective, units, 0)[HOME1]).toBe(2);
    // Back on their feet at once: the two carry on all the same.
    fallen.alive = true;
    step(10);
    expect(shares(objective, units, 0)[HOME1]).toBe(2);
    // In its ring and the fire going out: still on.
    list[HOME1]!.inside = [2, 0];
    list[HOME1]!.progress = 0.6;
    step(6);
    expect(shares(objective, units, 0)[HOME1]).toBe(2);
    // Thrown out of it with nothing gained, and the time up: they come back to the middle.
    list[HOME1]!.inside = [0, 2];
    list[HOME1]!.progress = 1;
    step(5);
    expect(shares(objective, units, 0)[HOME1]).toBe(0);
  });

  it('sends a guard home when the enemy is at its own fire, and keeps the sturdy at the middle', () => {
    const units = teams();
    const list = fires();
    const view = viewOf(list);
    const objective = botObjective(view, def, () => units);
    list[HOME0]!.owner = 0;
    list[HOME0]!.progress = 1;
    view.matchClock -= 10 * 60;
    shares(objective, units, 0);
    list[HOME0]!.progress = 0.7;
    list[HOME0]!.inside = [0, 2];
    view.matchClock--;
    expect(shares(objective, units, 0)[HOME0]).toBe(2);
    // The warrior holds the middle; the rogue is among those sent back.
    const sentHome = units.filter((u) => u.team === 0 && objective.goal(u)!.pos === def.holds[HOME0]!.pos).map((u) => u.hero!.heroId);
    expect(sentHome).not.toContain('warrior');
    expect(sentHome).toContain('rogue');
  });

  it('keeps each hero at their fire while the plan stands', () => {
    const units = teams();
    const view = viewOf(fires());
    const objective = botObjective(view, def, () => units);
    const first = units.map((u) => objective.goal(u)!.pos);
    for (let i = 0; i < 30; i++) {
      view.matchClock--;
      // Heroes move about; the plan does not chase them.
      for (const u of units) u.pos = { x: u.pos.x + 1, y: u.pos.y, z: u.pos.z - 1 };
      expect(units.map((u) => objective.goal(u)!.pos)).toEqual(first);
    }
  });
});

const shown = (client: NetClient): ObjectiveView | null => {
  const entries = client.world.lists.get(OBJECTIVE_LIST) as Plain[] | undefined;
  return entries && entries.length > 0 ? readObjective(entries) : null;
};

describe('a Signal Fires room', () => {
  it('shows a player all three fires, and tells them as one is lit', async () => {
    const net = new TestNet({ game: 'signalFires', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 8 });
    const news: ObjectiveEvent[] = [];
    ann.onFrame = () => news.push(...ann.client.drainNews());
    net.run(0.5);
    const first = shown(ann.client)!;
    expect(first).toMatchObject({ mode: 'signalFires', phase: 'hold', target: SIGNAL_FIRES.target, ring: null, cart: null });
    expect(first.fires!.map((f) => f.pos)).toEqual(def.holds.map((h) => h.pos));

    // Her team's bots stood in the middle ring light it.
    const team = net.unitOf(ann).team;
    const middle = def.holds[0]!;
    let n = 0;
    for (const seat of net.match.seats) {
      if (seat.team !== team || seat.player) continue;
      const a = (n++ / 4) * Math.PI * 2;
      const at = { x: middle.pos.x + Math.cos(a) * 2, y: middle.pos.y + 0.3, z: middle.pos.z + Math.sin(a) * 2 };
      seat.unit.pos = { ...at };
      seat.unit.prevPos = { ...at };
      seat.unit.vel = { x: 0, y: 0, z: 0 };
    }
    net.run(SIGNAL_FIRES.lightSeconds[2] + 1);
    const view = shown(ann.client)!;
    expect(view.fires![0]).toMatchObject({ owner: team, progress: 1 });
    expect(news).toContainEqual({ type: 'fireLit', team, index: 0 });
    // Every turn arrives once.
    expect(news.filter((e) => e.type === 'fireLit' && e.index === 0 && e.team === team)).toHaveLength(1);
  });
});
