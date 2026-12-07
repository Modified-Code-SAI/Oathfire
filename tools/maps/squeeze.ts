// Looks over a match map for places that catch a hero's shoulders: gaps their legs fit through and their head
// does not (a stall's awning beside a statue, say), and gaps only just wide enough for a body. Either looks
// open and is not, or nearly is not, and a bot heading for the far side pushes into it.
//
//   npx tsx tools/maps/squeeze.ts            every match map
//   npx tsx tools/maps/squeeze.ts vowbridge  one of them
//
// A "bar" is somewhere legs pass and a body cannot, with standing room on both sides that is a long walk apart:
// those are the ones to mend, and the command fails while a map has one (`tests/squeeze.test.ts` keeps Vowbridge's
// from coming back). A "squeeze" is standing room no more than 30 cm wider than a body, open at both ends. That
// list is rough and for a map maker's eye: narrow walks along a wall and the insides of corners show up in it too.

import { NavGrid } from '../../src/sim/bots/nav';
import { BODY } from '../../src/sim/data';
import type { MapDef } from '../../src/sim/map';
import { MATCH_MAPS } from '../../src/sim/maps';
import { MapCollision, type Mover, initPhysics } from '../../src/sim/physics';
import { v3 } from '../../src/sim/vec';

/** The grid the map is felt over, in metres. */
const CELL = 0.1;
const SCAN_TOP = 44;
const WALKABLE_NORMAL_Y = 0.64;
const DOWN = v3(0, -1, 0), UP = v3(0, 1, 0);
/** How tall the probe is that stands for a hero's legs. */
const LEGS = 1.0;
/** Only ground this near somewhere the bots' walk reaches is looked at: roofs and ledges nobody stands on are left out. */
const NEAR_WALK = 1.6;
/** Two sides of a bar this far apart on foot, or further, are really apart. */
const LONG_WAY = 3.5;
/** And no further apart than this across it, or it is not one gap but two places. */
const ACROSS = 1.2;
/** The fewest cells a bar's patch has: a rail across a path at head height covers a body's width of them at least. */
const BAR_CELLS = 8;

interface Spot { ix: number; iz: number; y: number; body: boolean; legs: boolean; group: number }

export interface Found {
  kind: 'bar' | 'squeeze';
  x: number;
  y: number;
  z: number;
  cells: number;
  /** For a bar: how far apart its two sides are across it, and a spot on each. */
  width?: number;
  sides?: [[number, number], [number, number]];
  /** For a squeeze: how much wider than a body it is at its narrowest, to the nearest cell. */
  spare?: number;
}

/** A part of a map to look over, in place of everywhere the bots' walk reaches. */
export interface Area { minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * The bars and squeezes of `map`: over all the ground the bots' walk comes near, which takes most of a minute, or
 * over all the ground inside `area`, which takes a second or two.
 */
export const squeezes = (map: MapDef, area?: Area): Found[] => {
  const collision = new MapCollision(map);
  const body = collision.createMover(BODY.radius, BODY.height);
  const legs = collision.createMover(BODY.radius, LEGS);
  const nav = area ? null : NavGrid.build(collision, map);
  const fits = (probe: Mover, x: number, y: number, z: number): boolean => collision.sweep(probe, v3(x, y + 0.1, z), UP, 0.05) >= 0.05;

  // Where the walk goes, coarsely, so that the fine grid is only felt out near it.
  const walked = new Map<number, number[]>();
  const coarse = (x: number, z: number): number => (Math.round(x) + 4096) * 8192 + Math.round(z) + 4096;
  let minX = area?.minX ?? Infinity, maxX = area?.maxX ?? -Infinity, minZ = area?.minZ ?? Infinity, maxZ = area?.maxZ ?? -Infinity;
  for (const id of nav?.reachable ?? []) {
    const n = nav!.nodes[id]!;
    const key = coarse(n.x, n.z);
    const list = walked.get(key);
    if (list) list.push(n.y);
    else walked.set(key, [n.y]);
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minZ = Math.min(minZ, n.z); maxZ = Math.max(maxZ, n.z);
  }
  /** Whether the walk comes near (x, z) at about height `y`, or at any height when `y` is null. */
  const nearWalk = (x: number, y: number | null, z: number): boolean => {
    if (area) return true;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const ys = walked.get(coarse(x + dx, z + dz));
        if (!ys) continue;
        if (Math.hypot(Math.round(x + dx) - x, Math.round(z + dz) - z) > NEAR_WALK) continue;
        if (y === null) return true;
        for (const ny of ys) if (Math.abs(ny - y) < 1.2) return true;
      }
    }
    return false;
  };

  const spots: Spot[] = [];
  const columns = new Map<number, number[]>();
  const fine = (ix: number, iz: number): number => (ix + 8192) * 16384 + iz + 8192;
  const floor = map.killY;
  // A little past the walk's furthest points, for the ground beside them.
  const past = area ? 0 : 1.5;
  for (let ix = Math.floor((minX - past) / CELL); ix <= Math.ceil((maxX + past) / CELL); ix++) {
    for (let iz = Math.floor((minZ - past) / CELL); iz <= Math.ceil((maxZ + past) / CELL); iz++) {
      const x = ix * CELL, z = iz * CELL;
      if (!nearWalk(x, null, z)) continue;
      let y = SCAN_TOP;
      const here: number[] = [];
      for (let guard = 0; guard < 200 && y > floor && here.length < 5; guard++) {
        const hit = collision.raycast(v3(x, y, z), DOWN, y - floor);
        if (!hit) break;
        if (hit.distance < 1e-4) { y -= 0.3; continue; }
        const ground = y - hit.distance;
        if (hit.normal.y >= WALKABLE_NORMAL_Y && nearWalk(x, ground, z)) {
          const leg = fits(legs, x, ground, z);
          here.push(spots.length);
          spots.push({ ix, iz, y: ground, body: leg && fits(body, x, ground, z), legs: leg, group: -1 });
        }
        y = ground - 0.05;
      }
      if (here.length > 0) columns.set(fine(ix, iz), here);
    }
  }
  collision.removeMover(body);
  collision.removeMover(legs);
  collision.dispose();

  /** The spot beside `s` on its own level, or -1. */
  const beside = (s: Spot, dx: number, dz: number): number => {
    for (const id of columns.get(fine(s.ix + dx, s.iz + dz)) ?? []) if (Math.abs(spots[id]!.y - s.y) <= 0.3) return id;
    return -1;
  };
  const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
  const found: Found[] = [];

  // Bars: each patch where legs fit and a body does not, and the standing room round its rim.
  let groups = 0;
  for (let start = 0; start < spots.length; start++) {
    const first = spots[start]!;
    if (!first.legs || first.body || first.group >= 0) continue;
    const group = groups++;
    const patch = [start];
    first.group = group;
    const rim = new Set<number>();
    for (let head = 0; head < patch.length; head++) {
      const s = spots[patch[head]!]!;
      for (const [dx, dz] of AROUND) {
        const id = beside(s, dx, dz);
        if (id < 0) continue;
        const o = spots[id]!;
        if (o.body) rim.add(id);
        else if (o.legs && o.group < 0) { o.group = group; patch.push(id); }
      }
    }
    // A speck of a patch is the grid's doubt at the edge of a gap a body only just fits: that is a squeeze, below.
    if (rim.size < 2 || patch.length < BAR_CELLS) continue;
    // Two rim spots close across the patch and a long walk apart round it are the two sides of a bar. From each rim
    // spot in turn, walk the standing room out as far as the long way: a rim spot close by that the walk did not
    // come to is on the far side.
    const rimList = [...rim];
    const limit = Math.round(LONG_WAY / CELL);
    let nearest = Infinity;
    let sides: [[number, number], [number, number]] = [[0, 0], [0, 0]];
    for (let r = 0; r < rimList.length; r += 2) {
      const from = spots[rimList[r]!]!;
      const close = rimList.filter((id) => Math.hypot(spots[id]!.ix - from.ix, spots[id]!.iz - from.iz) * CELL <= ACROSS);
      if (close.length < 2) continue;
      const steps = new Map<number, number>([[rimList[r]!, 0]]);
      const queue = [rimList[r]!];
      for (let head = 0; head < queue.length; head++) {
        const id = queue[head]!;
        const d = steps.get(id)!;
        if (d >= limit) continue;
        for (const [dx, dz] of AROUND) {
          const next = beside(spots[id]!, dx, dz);
          if (next < 0 || !spots[next]!.body || steps.has(next)) continue;
          steps.set(next, d + 1);
          queue.push(next);
        }
      }
      for (const id of close) {
        if (steps.has(id)) continue;
        const t = spots[id]!;
        const gap = Math.hypot(from.ix - t.ix, from.iz - t.iz) * CELL;
        if (gap < nearest) {
          nearest = gap;
          sides = [[from.ix * CELL, from.iz * CELL], [t.ix * CELL, t.iz * CELL]];
        }
      }
    }
    if (nearest === Infinity) continue;
    const a = spots[rimList[0]!]!;
    let sx = 0, sz = 0;
    for (const id of patch) { sx += spots[id]!.ix; sz += spots[id]!.iz; }
    found.push({ kind: 'bar', x: (sx / patch.length) * CELL, y: a.y, z: (sz / patch.length) * CELL, cells: patch.length, width: nearest, sides });
  }

  // Squeezes: standing room no more than three cells across, with standing room opening out at both ends of it.
  const thin = new Map<number, number>();
  const LINES = [[1, 0], [0, 1], [1, 1], [1, -1]] as const;
  for (let id = 0; id < spots.length; id++) {
    const s = spots[id]!;
    if (!s.body) continue;
    let across = Infinity;
    for (const [dx, dz] of LINES) {
      let ahead = 0, behind = 0;
      for (let k = 1; k <= 3; k++) { const o = beside(s, dx * k, dz * k); if (o >= 0 && spots[o]!.body) ahead++; else break; }
      for (let k = 1; k <= 3; k++) { const o = beside(s, -dx * k, -dz * k); if (o >= 0 && spots[o]!.body) behind++; else break; }
      across = Math.min(across, ahead + behind + 1);
    }
    if (across <= 3) thin.set(id, across);
  }
  const seen = new Set<number>();
  for (const start of thin.keys()) {
    if (seen.has(start)) continue;
    const patch = [start];
    seen.add(start);
    const mouths = new Set<number>();
    for (let head = 0; head < patch.length; head++) {
      const s = spots[patch[head]!]!;
      for (const [dx, dz] of AROUND) {
        const id = beside(s, dx, dz);
        if (id < 0 || !spots[id]!.body) continue;
        if (thin.has(id)) { if (!seen.has(id)) { seen.add(id); patch.push(id); } } else mouths.add(id);
      }
    }
    // A way through has open room at two ends that do not touch: one mouth, or none, is a corner or a nook.
    const mouthList = [...mouths];
    if (patch.length < 4 || mouthList.length < 2) continue;
    const reached = new Set<number>([mouthList[0]!]);
    const queue = [mouthList[0]!];
    for (let head = 0; head < queue.length && reached.size < 4000; head++) {
      for (const [dx, dz] of AROUND) {
        const next = beside(spots[queue[head]!]!, dx, dz);
        if (next < 0 || !spots[next]!.body || thin.has(next) || reached.has(next)) continue;
        if (Math.hypot(spots[next]!.ix - spots[mouthList[0]!]!.ix, spots[next]!.iz - spots[mouthList[0]!]!.iz) * CELL > LONG_WAY) continue;
        reached.add(next);
        queue.push(next);
      }
    }
    if (mouthList.every((id) => reached.has(id))) continue;
    let sx = 0, sz = 0, tightest = Infinity;
    for (const id of patch) {
      sx += spots[id]!.ix;
      sz += spots[id]!.iz;
      tightest = Math.min(tightest, thin.get(id)!);
    }
    found.push({ kind: 'squeeze', x: (sx / patch.length) * CELL, y: spots[start]!.y, z: (sz / patch.length) * CELL, cells: patch.length, spare: tightest * CELL });
  }
  return found;
};

const main = async (): Promise<void> => {
  await initPhysics();
  const only = process.argv[2];
  const maps = only ? [MATCH_MAPS[only]].filter((m): m is MapDef => m !== undefined) : Object.values(MATCH_MAPS);
  if (maps.length === 0) throw new Error(`No match map is called ${only}. There are: ${Object.keys(MATCH_MAPS).join(', ')}.`);
  let bars = 0;
  for (const map of maps) {
    const started = Date.now();
    const found = squeezes(map);
    console.log(`\n${map.name} (${map.id}): ${found.filter((f) => f.kind === 'bar').length} bars, ${found.filter((f) => f.kind === 'squeeze').length} squeezes, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    for (const f of found) {
      if (f.kind === 'bar') bars++;
      console.log(`  ${f.kind.padEnd(7)} at (${f.x.toFixed(1)}, ${f.y.toFixed(1)}, ${f.z.toFixed(1)}), ${f.cells} cells${f.width !== undefined && f.sides ? `, sides ${f.width.toFixed(1)} m apart at (${f.sides[0][0].toFixed(1)}, ${f.sides[0][1].toFixed(1)}) and (${f.sides[1][0].toFixed(1)}, ${f.sides[1][1].toFixed(1)})` : ''}${f.spare !== undefined ? `, ${Math.round(f.spare * 100)} cm to spare` : ''}`);
    }
  }
  process.exitCode = bars > 0 ? 1 : 0;
};

if (process.argv[1]?.endsWith('squeeze.ts')) await main();
