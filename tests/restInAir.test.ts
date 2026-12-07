// A hero who comes down just past the edge of a crate, a bale or a wall's end rolls off it and lands. Unless
// something stands a body's width from that edge, to the hair (0.78 to 0.82 m): then the body is held against it,
// its round end resting on the rim, the feet not on the top and the body too wide to go down past it, and the hero
// hangs there in the air. The crates in the back corners of every team's court stood so from the back wall, the
// hay in Harrowmill's barn from the barn's wall, and the end of Fanewood's precinct wall from the map's edge.
// Here a hero is let down past every edge on every map that has something beside it, and must not come to rest so.

import { beforeAll, describe, expect, it } from 'vitest';
import { BODY } from '../src/sim/data';
import type { MapDef, Piece } from '../src/sim/map';
import { MATCH_MAPS } from '../src/sim/maps';
import { YARD } from '../src/sim/maps/yard';
import { initPhysics } from '../src/sim/physics';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** How far apart the places tried lie along an edge. */
const STEP = 0.2;
/** How far past the edge the middle of the body is let down: past where the feet still reach the top, short of where the body clears it. */
const PAST = BODY.radius - 0.02;
/** Feet this far under the top they hang by, or more, are not on it. */
const UNDER = 0.1;

interface EdgePoint {
  x: number;
  z: number;
  /** The level direction that looks out from the top, over the edge. */
  nx: number;
  nz: number;
}

/** Points along the outline of a piece's level top with its height, or null for a piece that has none: a ramp, or a box that leans. */
const outline = (p: Piece): { top: number; points: EdgePoint[] } | null => {
  const points: EdgePoint[] = [];
  if (p.shape === 'cylinder') {
    const n = Math.max(12, Math.ceil((2 * Math.PI * p.radius) / STEP));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 2 * Math.PI;
      points.push({ x: p.pos.x + Math.cos(a) * p.radius, z: p.pos.z + Math.sin(a) * p.radius, nx: Math.cos(a), nz: Math.sin(a) });
    }
    return { top: p.pos.y + p.halfHeight, points };
  }
  if (p.ramp || Math.abs(p.rot.x) > 1e-4 || Math.abs(p.rot.z) > 1e-4) return null;
  const yaw = 2 * Math.atan2(p.rot.y, p.rot.w);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // From the box's own axes to the map's.
  const turned = (lx: number, lz: number): [number, number] => [lx * c + lz * s, -lx * s + lz * c];
  for (const alongZ of [true, false]) {
    const along = alongZ ? p.half.z : p.half.x, out = alongZ ? p.half.x : p.half.z;
    for (const sign of [1, -1]) {
      // A little past each corner as well: what holds a body there may stand beyond the corner.
      for (let t = -along - 0.3; t <= along + 0.3 + 1e-6; t += STEP) {
        const [x, z] = alongZ ? turned(sign * out, t) : turned(t, sign * out);
        const [nx, nz] = alongZ ? turned(sign, 0) : turned(0, sign);
        points.push({ x: p.pos.x + x, z: p.pos.z + z, nx, nz });
      }
    }
  }
  return { top: p.pos.y + p.half.y, points };
};

/** The places on a map, as text, where a hero let down just past an edge comes to rest in the air below the top of it. */
const hangs = (map: MapDef, wholeMap: boolean): string[] => {
  // No gate fires: the far court's corners are the other team's, and its gate burns whoever stands there.
  const match = new Match({ ...map, wards: [] });
  const start = map.spawns[0]!.pos;
  const hero = match.add('warrior', 0, start.x, start.z);
  const { collision } = match.sim;
  const mover = hero.hero!.mover;
  const unseen = map.pieces.filter((p) => p.shape === 'box' && p.style === 'barrier');
  const found = new Set<string>();
  for (const p of map.pieces) {
    // The north half of a match map is the south half's mirror image.
    if (!wholeMap && p.pos.z < -1) continue;
    const edge = outline(p);
    if (!edge || edge.top > 40) continue;
    const { top } = edge;
    for (const o of edge.points) {
      // Only where something stands within a body's width of the edge, at some height of the body: anywhere else
      // the body rolls off and lands.
      const beside = [-0.2, 0.3, 0.9, 1.5].some((h) => collision.raycast({ x: o.x + o.nx * 0.05, y: top + h, z: o.z + o.nz * 0.05 }, { x: o.nx, y: 0, z: o.nz }, 0.95) !== null);
      if (!beside) continue;
      const x = o.x + o.nx * PAST, z = o.z + o.nz * PAST;
      // Not a place inside something: the unseen wall that closes the map over a rampart, say.
      if (collision.sweep(mover, { x, y: top + 0.05, z }, { x: 0, y: 1, z: 0 }, 0.05) < 0.049) continue;
      if (unseen.some((b) => b.shape === 'box' && Math.abs(x - b.pos.x) < b.half.x + 0.3 && Math.abs(z - b.pos.z) < b.half.z + 0.3 && Math.abs(top + 0.9 - b.pos.y) < b.half.y)) continue;
      match.place(hero, x, z, top + 0.05);
      hero.hp = hero.maxHp;
      match.run(0.7);
      const before = { ...hero.pos };
      match.run(0.3);
      const still = Math.hypot(hero.pos.x - before.x, hero.pos.y - before.y, hero.pos.z - before.z) < 1e-3;
      if (hero.alive && still && !hero.grounded && hero.pos.y < top - UNDER) {
        found.add(`${p.style} with its top at ${top.toFixed(1)}, near (${hero.pos.x.toFixed(1)}, ${hero.pos.z.toFixed(1)})`);
      }
      // Into Vowbridge's river: back on their feet for the next place.
      if (!hero.alive) match.run(8);
    }
  }
  return [...found];
};

describe('a hero let down just past an edge', () => {
  it.each(Object.keys(MATCH_MAPS))('is not held up in the air by its rim anywhere on %s', (id) => {
    expect(hangs(MATCH_MAPS[id]!, false)).toEqual([]);
  }, 60_000);

  it('is not held up in the air by its rim anywhere in the practice yard', () => {
    expect(hangs(YARD, true)).toEqual([]);
  }, 60_000);
});
