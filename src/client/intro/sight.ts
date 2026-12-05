// How far the opening's camera can see along a line before something drawn on the map stops it. The rules' own
// ray (physics.ts) also stops at the unseen walls that keep heroes in, such as the one behind each team's yard,
// which a camera may pass through: this one looks at the map's pieces and leaves those out. It works on the map's
// list of pieces alone, so it runs the same in the tests.

import type { Piece } from '../../sim/map';
import type { Quat, V3 } from '../../sim/vec';
import type { Sight } from './shots';

/** `v` turned by the inverse of `q`: a way in the world, as a box turned by `q` sees it. */
const unturn = (q: Quat, v: V3): V3 => {
  // q* v q, with q* the conjugate.
  const x = -q.x, y = -q.y, z = -q.z, w = q.w;
  const ix = w * v.x + y * v.z - z * v.y;
  const iy = w * v.y + z * v.x - x * v.z;
  const iz = w * v.z + x * v.y - y * v.x;
  const iw = -x * v.x - y * v.y - z * v.z;
  return {
    x: ix * w + iw * -x + iy * -z - iz * -y,
    y: iy * w + iw * -y + iz * -x - ix * -z,
    z: iz * w + iw * -z + ix * -y - iy * -x,
  };
};

/** Where along a ray from `o` going `d` it first meets the box of half-sizes `h` about the origin, or null. */
const slabs = (o: V3, d: V3, h: V3, max: number): number | null => {
  let near = 0, far = max;
  for (const axis of ['x', 'y', 'z'] as const) {
    const od = o[axis], dd = d[axis], hh = h[axis];
    if (Math.abs(dd) < 1e-9) {
      if (od < -hh || od > hh) return null;
      continue;
    }
    let t1 = (-hh - od) / dd, t2 = (hh - od) / dd;
    if (t1 > t2) [t1, t2] = [t2, t1];
    near = Math.max(near, t1);
    far = Math.min(far, t2);
    if (near > far) return null;
  }
  return near;
};

/** Where along a ray it first meets an upright cylinder, or null. */
const drum = (o: V3, d: V3, c: { pos: V3; halfHeight: number; radius: number }, max: number): number | null => {
  const ox = o.x - c.pos.x, oz = o.z - c.pos.z;
  let near = 0, far = max;
  const a = d.x * d.x + d.z * d.z;
  const b = ox * d.x + oz * d.z;
  const k = ox * ox + oz * oz - c.radius * c.radius;
  if (a < 1e-12) {
    if (k > 0) return null;
  } else {
    const disc = b * b - a * k;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    near = Math.max(near, (-b - root) / a);
    far = Math.min(far, (-b + root) / a);
    if (near > far) return null;
  }
  const oy = o.y - c.pos.y;
  if (Math.abs(d.y) < 1e-9) return Math.abs(oy) <= c.halfHeight ? near : null;
  let t1 = (-c.halfHeight - oy) / d.y, t2 = (c.halfHeight - oy) / d.y;
  if (t1 > t2) [t1, t2] = [t2, t1];
  near = Math.max(near, t1);
  far = Math.min(far, t2);
  return near <= far ? near : null;
};

/** A `Sight` over the pieces of a map that are drawn: everything but the unseen walls and lids. `dir` must be unit length. */
export const seenSight = (pieces: readonly Piece[]): Sight => {
  const seen = pieces.filter((p) => p.style !== 'barrier');
  return (from, dir, max) => {
    let best: number | null = null;
    for (const p of seen) {
      const reach = best ?? max;
      let t: number | null;
      if (p.shape === 'cylinder') t = drum(from, dir, p, reach);
      else {
        const o = unturn(p.rot, { x: from.x - p.pos.x, y: from.y - p.pos.y, z: from.z - p.pos.z });
        t = slabs(o, unturn(p.rot, dir), p.half, reach);
      }
      if (t !== null && t <= reach) best = t;
    }
    return best;
  };
};
