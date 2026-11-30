// Counting heroes about a spot, which every objective mode does.

import type { Sim } from '../sim';
import type { Unit } from '../types';
import type { V3 } from '../vec';

/** How far above or below a spot a hero may be and still count as standing at it. */
const REACH_UP = 3.2;
const REACH_DOWN = 1.6;

/** True for a living hero within `radius` of a spot on the ground, on its level. Summons and the fallen never count. */
export const standsAt = (u: Unit, pos: V3, radius: number): boolean =>
  u.hero !== undefined && u.alive && !u.removed && u.team >= 0 && u.team <= 1 &&
  u.pos.y - pos.y < REACH_UP && pos.y - u.pos.y < REACH_DOWN &&
  Math.hypot(u.pos.x - pos.x, u.pos.z - pos.z) <= radius;

/** How many heroes of each team stand at a spot. */
export const headcount = (sim: Sim, pos: V3, radius: number): [number, number] => {
  const inside: [number, number] = [0, 0];
  for (const u of sim.units) if (standsAt(u, pos, radius)) inside[u.team as 0 | 1]++;
  return inside;
};
