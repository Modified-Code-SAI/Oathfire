// A hero running up a slope or a flight of stairs leans into the climb, and going down sits back a little.
//
// Heroes ran up ramps and stairs as upright as on the flat, and down them the same, as if the ground were level under
// them. Now the ground is looked at a stride ahead and a stride behind along the way they run, and the whole body leans
// toward the climb, from the feet, as far as it is steep, easing in and out; going down, it leans back a little,
// holding itself against the slope. It adds to the lean into a start, a stop or a turn (actors.ts `LEAN_MOST`).

import type * as THREE from 'three';
import type { Ground } from './footIk';

/**
 * How far ahead and behind the ground is looked at, metres; how far the body leans, radians for each metre the ground
 * rises in a metre going up, and falls going down; the most either way; how quickly (a second) it follows; and the
 * least pace, metres a second, at which a body leans at all.
 */
export const SLOPE = { reach: 0.7, up: 0.55, down: 0.2, most: 0.22, ease: 5, least: 1.2 };

/**
 * How steep the ground is through (x, z), the body's feet at about `y`, along the way (dx, dz) (a unit length along
 * the ground): metres it rises for each metre, negative where it falls, or null where it is not found on either side.
 */
export const gradeAlong = (ground: Ground, x: number, y: number, z: number, dx: number, dz: number, normal: THREE.Vector3): number | null => {
  const ahead = ground(x + dx * SLOPE.reach, z + dz * SLOPE.reach, y, normal);
  if (ahead === null) return null;
  const behind = ground(x - dx * SLOPE.reach, z - dz * SLOPE.reach, y, normal);
  if (behind === null) return null;
  return (ahead - behind) / (2 * SLOPE.reach);
};

/** How far the body leans toward the way it runs, radians, on ground of `grade`: into a climb, back going down. */
export const slopeLean = (grade: number): number =>
  Math.max(-SLOPE.most, Math.min(SLOPE.most, grade * (grade > 0 ? SLOPE.up : SLOPE.down)));
