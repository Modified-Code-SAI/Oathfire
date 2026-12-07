// Hewnhollow, the quarry: its levels work as drawn. The gallery under the shrine's court can be walked from one
// pit to the other, a hero who steps into a shaft drops into it, and nobody in it counts as standing at the shrine
// overhead. The timber stair's upper half can be walked under. And the bots' walk reaches every level: the pits'
// floors, the gallery, the terrace, the stage and the court.

import { beforeAll, describe, expect, it } from 'vitest';
import { NavGrid } from '../src/sim/bots/nav';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { QUARRY } from '../src/sim/maps/quarry';
import { standsAt } from '../src/sim/modes/heroes';
import { type V3, v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const FLOOR = -4.5;
const ring = QUARRY.objective!.point;

const quarry = (): { m: Match; u: ReturnType<Match['add']> } => {
  const m = new Match(QUARRY);
  const u = m.add('warrior', 0, QUARRY.spawns[0]!.pos.x, QUARRY.spawns[0]!.pos.z);
  m.ready();
  return { m, u };
};
const put = (m: Match, u: ReturnType<Match['add']>, x: number, y: number, z: number): void => {
  u.pos = v3(x, y, z);
  u.prevPos = v3(x, y, z);
  u.vel = v3();
  m.ticks(2);
};

describe('the gallery under the court', () => {
  it('runs from the west pit to the east pit', () => {
    const { m, u } = quarry();
    put(m, u, -13, FLOOR + 0.05, 0);
    m.face(u, -Math.PI / 2);
    m.hold(u, { moveZ: 1 });
    m.run(5.5);
    expect(u.pos.x).toBeGreaterThan(11);
    expect(Math.abs(u.pos.y - FLOOR)).toBeLessThan(0.1);
  });

  it('is dropped into from the court through either shaft', () => {
    for (const x of [-7.5, 7.5]) {
      const { m, u } = quarry();
      put(m, u, x, 0.05, 0);
      m.run(1.5);
      expect(Math.abs(u.pos.y - FLOOR)).toBeLessThan(0.1);
      expect(u.grounded).toBe(true);
    }
  });

  it('is too far under the shrine for anyone in it to count as standing at it', () => {
    const { m, u } = quarry();
    put(m, u, 2, FLOOR + 0.05, 0);
    m.run(0.3);
    expect(standsAt(u, ring.pos, ring.radius)).toBe(false);
    put(m, u, 2, 0.05, 3);
    m.run(0.3);
    expect(standsAt(u, ring.pos, ring.radius)).toBe(true);
  });
});

describe('the timber stair up to the court', () => {
  it('can be walked under where it stands on posts', () => {
    const { m, u } = quarry();
    // Walking north to south across under its lower half, the cribbing stops a hero: it is solid.
    put(m, u, 16.5, FLOOR + 0.05, 3.5);
    m.face(u, Math.PI);
    m.hold(u, { moveZ: 1 });
    m.run(1);
    expect(u.pos.z).toBeLessThan(5);
    put(m, u, 13, FLOOR + 0.05, 4);
    m.face(u, Math.PI);
    m.hold(u, { moveZ: 1 });
    m.run(1);
    // Under its upper half, across from one side to the other between the posts.
    expect(u.pos.z).toBeGreaterThan(9);
    expect(Math.abs(u.pos.y - FLOOR)).toBeLessThan(0.1);
  });
});

describe("the bots' walk", () => {
  const reached = (nav: NavGrid, at: V3): boolean =>
    nav.reachable.some((id) => {
      const n = nav.nodes[id]!;
      return Math.hypot(n.x - at.x, n.z - at.z) < 1.2 && Math.abs(n.y - at.y) < 0.4;
    });

  it('reaches every level of the quarry from the gates', () => {
    const nav = NavGrid.build(new MapCollision(QUARRY), QUARRY);
    for (const s of [1, -1]) {
      for (const [name, at] of [
        ['the court', v3(-4, 0, 4 * s)],
        ['the ridge', v3(0, 0, 25 * s)],
        ['the west pit', v3(-15, FLOOR, 14 * s)],
        ['the east pit', v3(15, FLOOR, 14 * s)],
        ['the gallery', v3(0, FLOOR, 0)],
        ['the terrace', v3(-22, -2.5, 14 * s)],
        ['the stage', v3(22.2, -2.5, 13 * s)],
        ['under the timber stair', v3(12, FLOOR, 7 * s)],
      ] as const) {
        expect(reached(nav, at), `${name} at z ${at.z}`).toBe(true);
      }
    }
  });
});
