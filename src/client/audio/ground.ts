// What is underfoot. Sound asks this for every footstep, landing and blow that reaches the
// world, so that stone answers like stone and grass like grass.
//
// The answer comes from the same map pieces the rules collide with, so it holds for any map.
// The Proving Yard also has paved paths painted on its grass, with a fringe of bare earth
// beside them, and those are read from the layout the renderer draws.

import type { MapDef, Piece } from '../../sim/map';
import { pathDistance } from '../render/yard';

export type Ground = 'stone' | 'wood' | 'grass' | 'earth' | 'hay';

/** How far above a surface feet may be and still count as standing on it. */
const REACH = 0.45;

/** The height of a piece's top at (x, z), or null if the point is not over it. */
function topAt(p: Piece, x: number, z: number): number | null {
  if (p.shape === 'cylinder') {
    return Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius + 0.05 ? p.pos.y + p.halfHeight : null;
  }
  if (p.ramp) {
    const { from, to, width } = p.ramp;
    const ax = to.x - from.x, az = to.z - from.z;
    const run2 = ax * ax + az * az;
    if (run2 < 1e-6) return null;
    const t = ((x - from.x) * ax + (z - from.z) * az) / run2;
    if (t < -0.02 || t > 1.02) return null;
    const side = Math.abs((x - from.x) * az - (z - from.z) * ax) / Math.sqrt(run2);
    if (side > width / 2 + 0.05) return null;
    return from.y + (to.y - from.y) * Math.max(0, Math.min(1, t));
  }
  // A box that has been turned on the spot: bring the point into the box's own frame.
  const { x: qx, y: qy, z: qz, w: qw } = p.rot;
  const dx = x - p.pos.x, dz = z - p.pos.z;
  const cos = 1 - 2 * (qy * qy + qz * qz), sin = 2 * (qw * qy - qx * qz);
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
  return Math.abs(lx) <= p.half.x + 0.05 && Math.abs(lz) <= p.half.z + 0.05 ? p.pos.y + p.half.y : null;
}

/** The highest surface at or below a height, and how high it is. */
function below(map: MapDef, x: number, y: number, z: number): { piece: Piece | null; top: number } {
  let piece: Piece | null = null;
  let top = -Infinity;
  for (const p of map.pieces) {
    if (p.style === 'barrier') continue;
    const h = topAt(p, x, z);
    if (h === null || h > y + REACH || h <= top) continue;
    piece = p;
    top = h;
  }
  return { piece, top };
}

function dressed(map: MapDef, piece: Piece | null, x: number, z: number): Ground {
  if (!piece) return 'grass';
  if (piece.style === 'ground' && map.id.startsWith('proving-yard')) {
    const d = pathDistance(x, z);
    if (d < 0.05) return 'stone';
    if (d < 1.2) return 'earth';
  }
  return piece.surface;
}

/** What someone with their feet at (x, y, z) is standing on, or would land on. */
export function groundUnder(map: MapDef, x: number, y: number, z: number): Ground {
  return dressed(map, below(map, x, y, z).piece, x, z);
}

/**
 * What a shot or a blast struck at a point in the world: the piece whose surface the point lies
 * on, or the ground just below it. Null if the point is in the open air, where there is nothing
 * to strike (a shot that ran out, or one stopped by a shield).
 */
export function groundAt(map: MapDef, x: number, y: number, z: number): Ground | null {
  const near = 0.3;
  let found: Piece | null = null;
  let smallest = Infinity;
  for (const p of map.pieces) {
    // A ramp is a turned box, which this simple test cannot see inside: a stair, or the slope of a roof. Found from below instead.
    if (p.style === 'barrier' || p.style === 'ground' || p.style === 'ramp' || (p.shape === 'box' && p.ramp)) continue;
    let inside: boolean;
    let size: number;
    if (p.shape === 'cylinder') {
      inside = Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius + near && Math.abs(y - p.pos.y) <= p.halfHeight + near;
      size = p.radius * p.radius * p.halfHeight;
    } else {
      inside = Math.abs(x - p.pos.x) <= p.half.x + near && Math.abs(y - p.pos.y) <= p.half.y + near && Math.abs(z - p.pos.z) <= p.half.z + near;
      size = p.half.x * p.half.y * p.half.z;
    }
    // Where pieces touch, the smaller one is the thing that was aimed at: a crate, not the wall behind it.
    if (inside && size < smallest) {
      found = p;
      smallest = size;
    }
  }
  if (found) return found.surface;
  const under = below(map, x, y + 0.2, z);
  return under.piece && y - under.top < 0.6 ? dressed(map, under.piece, x, z) : null;
}
