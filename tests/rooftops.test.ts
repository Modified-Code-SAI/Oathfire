// Rooftops and wall tops. Every roof a hero can see can be stood on by anyone who gets up there: the
// slopes as they are drawn, the ridge, the space under the roof closed off. Merlons and fire bowls are as
// solid as they look. The walls round each team's start stay sealed, and nobody leaves a map over its walls.

import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH_YARD } from '../src/client/match/arena';
import { PRACTICE_YARD } from '../src/client/match/props';
import type { MapDef } from '../src/sim/map';
import { MATCH_MAPS } from '../src/sim/maps';
import { LID } from '../src/sim/maps/kit';
import { propPieces } from '../src/sim/maps/props';
import { MERLON_HEIGHT, type PitchedRoof, fireBowlsOf, merlonsOf, partsOf, roofHeightAt, roofOf } from '../src/sim/maps/shapes';
import { YARD } from '../src/sim/maps/yard';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const MAPS: MapDef[] = [PRACTICE_YARD, MATCH_YARD, ...Object.values(MATCH_MAPS)];
const DOWN = v3(0, -1, 0);
/** How far above a surface a standing hero's feet rest. */
const GAP = 0.03;

const roofsOf = (map: MapDef): PitchedRoof[] => map.pieces.map(roofOf).filter((r): r is PitchedRoof => r !== null);

/** A point on a roof: `across` from the ridge and `along` it from the middle, as shares of the way to the edge. */
const onRoof = (roof: PitchedRoof, across: number, along: number): { x: number; z: number } => {
  const a = across * roof.halfSpan, b = along * roof.halfLength;
  return roof.alongZ ? { x: roof.x + a, z: roof.z + b } : { x: roof.x + b, z: roof.z + a };
};

/** True where something besides the roof's own slopes stands up through it, its chimney or a merlon, or right on the ridge. */
const cluttered = (map: MapDef, roof: PitchedRoof, x: number, z: number): boolean => {
  const c = roof.chimney;
  if (c && Math.abs(x - c.x) < c.half + 0.6 && Math.abs(z - c.z) < c.half + 0.6) return true;
  if (Math.abs(roof.alongZ ? x - roof.x : z - roof.z) < 0.25) return true;
  return map.pieces.some((p) => merlonsOf(p).some((m) => Math.abs(x - m.pos.x) < m.half.x + 0.6 && Math.abs(z - m.pos.z) < m.half.z + 0.6));
};

/** Every roof drawn over a point, and how high it is there. */
const roofsOver = (map: MapDef, x: number, z: number): number[] =>
  roofsOf(map).map((r) => roofHeightAt(r, x, z)).filter((h): h is number => h !== null);

describe('the roofs', () => {
  it('are on the maps the heroes play: every town house, the hall, the barn and the hay shed', () => {
    const count = (id: string): number => roofsOf(MATCH_MAPS[id]!).length;
    expect(count('vowbridge')).toBe(8); // Four houses, the room over each toll arch, and each side's guildhall. The boatmen's stores have loft decks.
    expect(count('bellgarth')).toBe(4); // The hall, in two halves, and the press house on each terrace.
    expect(count('harrowmill')).toBe(5); // A barn and a farmhouse on each side, and the hay shed in the middle.
  });

  it('are solid exactly where they are drawn, with nothing unseen above them', () => {
    for (const map of MAPS) {
      const collision = new MapCollision(map);
      for (const roof of roofsOf(map)) {
        for (const across of [-0.95, -0.7, -0.4, -0.15, 0.15, 0.4, 0.7, 0.95]) {
          for (const along of [-0.95, -0.5, 0, 0.5, 0.95]) {
            const { x, z } = onRoof(roof, across, along);
            if (cluttered(map, roof, x, z)) continue;
            const drawn = roofHeightAt(roof, x, z)!;
            const hit = collision.raycast(v3(x, LID - 2, z), DOWN, LID);
            expect(hit, `${map.id}: roof at ${x}, ${z}`).not.toBeNull();
            const solid = LID - 2 - hit!.distance;
            // Where roofs overlap, the highest one drawn is the one stood on.
            expect(solid, `${map.id}: roof at ${x}, ${z}`).toBeCloseTo(Math.max(...roofsOver(map, x, z)), 2);
            expect(solid).toBeGreaterThanOrEqual(drawn - 0.01);
          }
        }
      }
      collision.dispose();
    }
  });

  it('are closed at their gable ends, so nobody gets in under one', () => {
    for (const map of MAPS) {
      const collision = new MapCollision(map);
      for (const roof of roofsOf(map)) {
        for (const end of [-1, 1]) {
          for (const up of [0.3, roof.rise * 0.5]) {
            const start = onRoof(roof, 0, end * (1 + 1 / roof.halfLength));
            const dir = roof.alongZ ? v3(0, 0, -end) : v3(-end, 0, 0);
            const hit = collision.raycast(v3(start.x, roof.wallTop + up, start.z), dir, 10);
            const toGable = roof.halfLength + 1 - roof.wallHalfLength;
            expect(hit, `${map.id}: gable at ${start.x}, ${start.z}`).not.toBeNull();
            expect(hit!.distance).toBeLessThan(toGable + 0.05);
          }
        }
      }
      collision.dispose();
    }
  });

  it('are the same from either end of a map', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const roofs = roofsOf(map);
      for (const r of roofs) {
        if (Math.abs(r.z) < 1e-6) continue;
        const twin = roofs.find((o) => Math.abs(o.x - r.x) < 1e-6 && Math.abs(o.z + r.z) < 1e-6);
        expect(twin, `${map.id}: roof at ${r.x}, ${r.z}`).toBeDefined();
        expect(twin!.rise).toBeCloseTo(r.rise, 6);
        if (r.chimney) {
          expect(twin!.chimney!.x).toBeCloseTo(r.chimney.x, 6);
          expect(twin!.chimney!.z).toBeCloseTo(-r.chimney.z, 6);
        }
      }
    }
  });

  it('hold up a hero who comes down anywhere on them, on a slope or on the ridge', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const m = new Match(map, true);
      const u = m.add('warrior', 0, 0, 0);
      for (const roof of roofsOf(map)) {
        for (const across of [-0.55, 0.55, 0.1]) {
          for (const along of [-0.6, 0.45]) {
            const { x, z } = onRoof(roof, across, along);
            if (cluttered(map, roof, x, z) && across !== 0.1) continue;
            const top = Math.max(...roofsOver(map, x, z));
            m.place(u, x, z, top + 0.6);
            m.run(1.2);
            const where = `${map.id}: roof at ${x.toFixed(1)}, ${z.toFixed(1)}`;
            expect(u.grounded, where).toBe(true);
            // On a slope the round foot of the body rests a little above the roof under its middle: no higher
            // than the highest roof it reaches over, and a little more where two roofs meet.
            let reach = top;
            for (const dx of [-0.4, -0.2, 0, 0.2, 0.4]) for (const dz of [-0.4, -0.2, 0, 0.2, 0.4]) reach = Math.max(reach, ...roofsOver(map, x + dx, z + dz));
            expect(u.pos.y, where).toBeGreaterThan(top - 0.05);
            expect(u.pos.y, where).toBeLessThan(reach + 0.25);
            // And stays there: a roof is not a slide.
            const settled = { ...u.pos };
            m.run(1.5);
            expect(Math.hypot(u.pos.x - settled.x, u.pos.y - settled.y, u.pos.z - settled.z), where).toBeLessThan(0.05);
          }
        }
      }
    }
  });
});

describe('a hero up on a roof', () => {
  it('walks up one slope, over the ridge and down the other', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const m = new Match(map, true);
      const u = m.add('warrior', 0, 0, 0);
      for (const roof of roofsOf(map)) {
        // Along a line square across the ridge, clear of the chimney.
        const along = [-0.4, 0.4].find((b) => {
          const c = roof.chimney;
          if (!c) return true;
          const line = onRoof(roof, 0, b);
          return roof.alongZ ? Math.abs(line.z - c.z) > c.half + 1 : Math.abs(line.x - c.x) > c.half + 1;
        })!;
        const from = onRoof(roof, -0.6, along), to = onRoof(roof, 0.6, along);
        m.place(u, from.x, from.z, roofHeightAt(roof, from.x, from.z)! + 0.3);
        m.run(0.5);
        m.face(u, Math.atan2(-(to.x - from.x), -(to.z - from.z)));
        m.hold(u, { moveZ: 1 });
        const where = `${map.id}: roof at ${roof.x}, ${roof.z}`;
        let over = false;
        for (let i = 0; i < 40 && !over; i++) {
          m.run(0.1);
          const across = roof.alongZ ? u.pos.x - roof.x : u.pos.z - roof.z;
          const sign = roof.alongZ ? Math.sign(to.x - from.x) : Math.sign(to.z - from.z);
          over = across * sign > 0.25 * roof.halfSpan;
        }
        m.release(u);
        expect(over, where).toBe(true);
      }
    }
  });
});

describe('the walls round each team\'s start', () => {
  it('stay sealed: nobody stands on their tops', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const collision = new MapCollision(map);
      const walls = map.pieces.filter((p) => p.style === 'gatewall' && p.shape === 'box');
      expect(walls.length).toBeGreaterThan(0);
      for (const wall of walls) {
        // Straight down from high above the wall, the first thing met is the unseen block over it, at the lid.
        const hit = collision.raycast(v3(wall.pos.x, LID - 0.5, wall.pos.z), DOWN, LID);
        expect(hit, map.id).not.toBeNull();
        expect(hit!.distance).toBeLessThan(0.01);
      }
      collision.dispose();
    }
  });
});

describe('the practice yard\'s walls', () => {
  /** The north wall's walk: between its merlons, on the outer face, and the yard. */
  const WALK_Z = -32.45;
  const WALL_TOP = 4.6;

  const onWall = (map: MapDef = PRACTICE_YARD): { m: Match; u: Unit } => {
    const m = new Match(map, true);
    const u = m.add('shaman', 0, 0, 10);
    m.place(u, 6, WALK_Z, WALL_TOP + 0.5);
    m.run(1);
    return { m, u };
  };

  it('can be walked along the top, behind merlons on the outer face', () => {
    const { m, u } = onWall();
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeCloseTo(WALL_TOP + GAP, 1);
    m.face(u, -Math.PI / 2); // East.
    m.hold(u, { moveZ: 1 });
    m.run(1.5);
    m.release(u);
    expect(u.pos.x).toBeGreaterThan(12);
    expect(u.pos.y).toBeCloseTo(WALL_TOP + GAP, 1);
    expect(u.pos.z).toBeCloseTo(WALK_Z, 0);
  });

  it('have merlons as solid as they look, and a hero can stand on one', () => {
    const m = new Match(PRACTICE_YARD, true);
    const u = m.add('warrior', 0, 0, 10);
    const wall = YARD.pieces.find((p) => p.style === 'wall' && p.shape === 'box' && p.pos.z < -30)!;
    const merlon = merlonsOf(wall)[5]!;
    m.place(u, merlon.pos.x, merlon.pos.z, WALL_TOP + MERLON_HEIGHT + 0.5);
    m.run(1);
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeCloseTo(WALL_TOP + MERLON_HEIGHT + GAP, 1);
  });

  it('keep everyone in: nobody walks, jumps or is thrown out over them', () => {
    for (const map of [PRACTICE_YARD, MATCH_YARD, YARD]) {
      const { m, u } = onWall(map);
      m.face(u, 0); // North, toward the outside.
      m.hold(u, { moveZ: 1 });
      for (let i = 0; i < 6; i++) {
        m.tap(u, BTN.JUMP);
        m.run(0.4);
      }
      m.release(u);
      // A great leap outward, faster and higher than any hero's own.
      u.vel = v3(0, 16, -14);
      u.grounded = false;
      m.run(3);
      expect(u.pos.z, map.id).toBeGreaterThan(-34.4);
    }
  });

  it('have an unseen barrier from the outer face of every wall up to the lid', () => {
    const collision = new MapCollision(YARD);
    for (const [x, z, dx, dz] of [[0, -32.45, 0, -1], [0, 24.45, 0, 1], [24.45, -4, 1, 0], [-24.45, -4, -1, 0]] as const) {
      for (const y of [WALL_TOP + 0.5, WALL_TOP + 3, 20, 44]) {
        const hit = collision.raycast(v3(x, y, z), v3(dx, 0, dz), 5);
        expect(hit, `${x}, ${y}, ${z}`).not.toBeNull();
        expect(hit!.distance).toBeLessThan(1.5);
      }
    }
    collision.dispose();
  });
});

describe('fire bowls', () => {
  it('are solid: a hero on a shrine stands on the rim of its bowl, not down in the fire', () => {
    for (const map of Object.values(MATCH_MAPS)) {
      const shrine = map.pieces.find((p) => p.style === 'shrine')!;
      const bowl = fireBowlsOf(shrine)[0]!;
      const m = new Match(map, true);
      const u = m.add('warrior', 0, 0, 20);
      m.place(u, bowl.x, bowl.z, bowl.y + bowl.height + 0.5);
      m.run(1);
      expect(u.grounded, map.id).toBe(true);
      expect(u.pos.y, map.id).toBeCloseTo(bowl.y + bowl.height + GAP, 1);
    }
  });

  it('stand on every shrine, lintel and statue plinth that is drawn with one', () => {
    for (const map of MAPS) {
      const collision = new MapCollision(map);
      for (const piece of map.pieces) {
        for (const bowl of fireBowlsOf(piece)) {
          const hit = collision.raycast(v3(bowl.x, bowl.y + 3, bowl.z), DOWN, 5);
          expect(3 - hit!.distance, `${map.id}: bowl at ${bowl.x}, ${bowl.z}`).toBeCloseTo(bowl.height, 2);
        }
      }
      collision.dispose();
    }
  });
});

describe('what is drawn on top of a piece', () => {
  it('is given to the rules on every map, once', () => {
    for (const map of MAPS) {
      const parts = map.pieces.filter((p) => p.style === 'part');
      // The solid shapes of the modelled props are parts too: their models are drawn in their place.
      const expected = [...map.pieces.flatMap(partsOf), ...propPieces(map.props ?? [])];
      expect(parts.length, map.id).toBe(expected.length);
    }
  });
});
