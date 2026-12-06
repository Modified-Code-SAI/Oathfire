// The yard's layout, shared by every way of drawing it: where the paths run, where the
// banners hang, and what stands beyond the walls.

import * as THREE from 'three';
import type { MapDef } from '../../sim/map';

/** Direction pointing toward the sun. Set from the mood when the world is built. */
export const SUN_DIR = new THREE.Vector3(-0.44, 0.72, 0.5).normalize();

export interface WorldVisuals {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  /** Positions of decorative flames, for the effects layer to add sparks to. */
  flamePoints: THREE.Vector3[];
  update(time: number): void;
  /**
   * Sets up anything that belongs to a whole scene rather than to the world's own group, such as the light
   * of its sky. `lit` is told when that light is ready, so the first-person view can be lit by it too. `again`
   * is for after the graphics card has been reset: every picture made on it is gone and is made anew.
   */
  dress?(renderer: THREE.WebGLRenderer, scene: THREE.Scene, lit?: (sky: THREE.Texture, strength: number) => void, again?: boolean): void;
  /** Draws only a share of the grass, 0 to 1, for computers that struggle with all of it. */
  thin?(share: number): void;
  /** Stands up, or puts away, the pieces that are only there for a match. */
  setMatch?(on: boolean): void;
  /**
   * Whose eyes the world is seen through: the banners over each team's gate fly the team's colour as a player of
   * team `mine` sees it, their own blue and the other team's the enemy's colour. A world with no gates takes no notice.
   */
  setSide?(mine: number): void;
  /** How high the fire in the map's shrine burns: 0 for cold, 1 for full. A map with no shrine takes no notice. */
  setShrine?(level: number): void;
  /** Snow lying and falling for the Winter festival, or none. */
  setWinter?(on: boolean): void;
}

/** Paved paths as x1, z1, x2, z2 and a half-width. A zero-length segment is a round pad. */
export const PATHS: Array<[number, number, number, number, number]> = [
  [0, 19, 0, 19, 3.4],
  [0, 19, 0, 5.4, 1.9],
  [0, -4, 0, -4, 8.6],
  [0, -13, 0, -27.5, 1.6],
  [-8, -27.5, 8, -27.5, 1.7],
  [8, -4.5, 17, -5.6, 1.6],
  [-7, -6, -12, -13, 1.5],
  [-12, -13, -12, -23.5, 1.6],
  [-9, -2, -13.8, -2.3, 2.8],
];

/** How far a spot is from the nearest of some paths' edges. Less than nothing is on a path. */
export const distanceToPaths = (paths: ReadonlyArray<readonly [number, number, number, number, number]>, x: number, z: number): number => {
  let best = Infinity;
  for (const [x1, z1, x2, z2, w] of paths) {
    const bx = x2 - x1, bz = z2 - z1;
    const len2 = bx * bx + bz * bz;
    const t = len2 > 1e-6 ? THREE.MathUtils.clamp(((x - x1) * bx + (z - z1) * bz) / len2, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - x1 - bx * t, z - z1 - bz * t) - w);
  }
  return best;
};

/** How far a spot in the Proving Yard is from its nearest path. */
export const pathDistance = (x: number, z: number): number => distanceToPaths(PATHS, x, z);

/** Wall banners as x, z, the way they face, and which of the mood's two banner colours they fly. */
export const BANNER_SPOTS: Array<[number, number, number, 0 | 1]> = [
  [-16, -31.95, 0, 0], [-5, -31.95, 0, 1], [5.5, -31.95, 0, 0],
  [-13, 23.95, Math.PI, 1], [13, 23.95, Math.PI, 0],
  [23.95, 15, -Math.PI / 2, 0], [23.95, 5, -Math.PI / 2, 1],
  [-23.95, 15, Math.PI / 2, 1], [-23.95, 3, Math.PI / 2, 0], [-23.95, -24, Math.PI / 2, 1],
];

/** Houses beyond the walls as x, z, turn, width, depth, wall height, roof height and roof colour. */
export const HOUSES: Array<[number, number, number, number, number, number, number, 'roofRed' | 'roofTeal']> = [
  [-34, 15, 0.12, 7, 9, 5.6, 5.4, 'roofRed'], [-36, 1, -0.08, 8, 8, 6.8, 6.2, 'roofTeal'], [-34, -14, 0.06, 7, 9.5, 5.2, 5.8, 'roofRed'], [-37, -29, 0.2, 8, 8, 6.2, 5.4, 'roofTeal'],
  [34, 13, -0.1, 7.5, 9, 6.2, 5.6, 'roofTeal'], [36, -2, 0.07, 8, 8.5, 5.4, 6, 'roofRed'], [34, -17, -0.05, 7, 9, 6.6, 5.6, 'roofRed'], [37, -31, -0.18, 8, 8, 5.6, 5.8, 'roofTeal'],
  [-15, 35, 1.5, 7.5, 9, 6, 5.6, 'roofRed'], [2, 37, 1.62, 8, 9, 7, 6.4, 'roofTeal'], [17, 35, 1.52, 7, 9, 5.6, 5.4, 'roofRed'],
  [-19, -44, 1.48, 8, 9, 6.4, 6, 'roofRed'], [24, -45, 1.66, 7.5, 9, 5.8, 5.6, 'roofTeal'],
];

export const TREE_SPOTS: Array<[number, number]> = [
  [-29, 25], [-31, 8], [-30, -7], [-30, -22], [-29, -37], [-42, 22], [-44, -6], [-45, -20],
  [29, 24], [31, 5], [30, -10], [30, -25], [29, -38], [43, 20], [44, -9], [45, -24],
  [-8, 30], [9, 31], [-24, 31], [25, 31], [-10, -40], [10, -41], [-30, -52], [32, -54], [0, 46], [-18, 47], [20, 46],
];

/** True where a solid piece covers the ground, so no grass grows through it. */
export const blockedForGrass = (map: MapDef, x: number, z: number): boolean => {
  for (const piece of map.pieces) {
    if (piece.style === 'ground' || piece.style === 'barrier') continue;
    if (piece.shape === 'cylinder') {
      if (piece.pos.y - piece.halfHeight < 0.3 && Math.hypot(x - piece.pos.x, z - piece.pos.z) < piece.radius + 0.25) return true;
      continue;
    }
    if (piece.ramp) {
      const r = piece.ramp;
      const minX = Math.min(r.from.x, r.to.x) - r.width / 2 - 0.2, maxX = Math.max(r.from.x, r.to.x) + r.width / 2 + 0.2;
      const minZ = Math.min(r.from.z, r.to.z) - (r.from.x === r.to.x ? 0.2 : r.width / 2), maxZ = Math.max(r.from.z, r.to.z) + (r.from.x === r.to.x ? 0.2 : r.width / 2);
      // Only the low end of a ramp touches the grass; under the high end grass is fine.
      if (x > minX && x < maxX && z > minZ && z < maxZ) return true;
      continue;
    }
    if (piece.pos.y - piece.half.y > 0.3) continue;
    if (Math.abs(x - piece.pos.x) < piece.half.x + 0.2 && Math.abs(z - piece.pos.z) < piece.half.z + 0.2) return true;
  }
  return false;
};
