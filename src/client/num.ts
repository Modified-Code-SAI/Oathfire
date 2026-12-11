// Small sums with plain numbers, angles and places that several parts of the game do the same way.

import type { V3 } from '../sim/vec';

/** The number `t` of the way from `a` to `b`. */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** An angle brought within half a turn either way. */
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The shortest turn from one heading to another, in radians, between -pi and pi. */
export const turnGap = (from: number, to: number): number => {
  let gap = (to - from) % (Math.PI * 2);
  if (gap > Math.PI) gap -= Math.PI * 2;
  if (gap < -Math.PI) gap += Math.PI * 2;
  return gap;
};

/**
 * Where something is drawn between two ticks of the rules: `alpha` of the way from where it stood at the last
 * tick to where it stands at this one, put into `out`.
 */
export const drawnAt = <T extends { set(x: number, y: number, z: number): T }>(thing: { prevPos: V3; pos: V3 }, alpha: number, out: T): T =>
  out.set(lerp(thing.prevPos.x, thing.pos.x, alpha), lerp(thing.prevPos.y, thing.pos.y, alpha), lerp(thing.prevPos.z, thing.pos.z, alpha));

/**
 * True where the player's eye is in a body standing at (x, y, z), or all but: the eye would see the inside of its
 * skin, so such a body is not drawn. Over a hero's shoulder the eye is often where something else stands, with
 * their back to a foe or a dummy.
 */
export const eyeInside = (eye: V3, x: number, y: number, z: number, radius: number, height: number): boolean =>
  Math.hypot(eye.x - x, eye.z - z) < radius + 0.3 && eye.y > y - 0.2 && eye.y < y + height + 0.3;
