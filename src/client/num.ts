// Small sums with plain numbers and angles that several parts of the game do the same way.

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
