// The ring that the call wheel and the emote wheel are both drawn on: its sizes, the outline of one wedge, and
// where a place's label sits. The first place is at the top, and the rest follow clockwise.

/** The wheel's ring, from the middle out, in its own pixels; and the wheel's width (calls.css has it too). */
export const RING = { inner: 64, outer: 172, labels: 118 } as const;
const SIZE = 360;

/** The outline of the wedge at place `i` of a ring whose places are `step` degrees apart. It reaches `half` degrees to either side of its middle. */
export const wedge = (i: number, step: number, half: number): string => {
  const mid = (-90 + i * step) * (Math.PI / 180), reach = half * (Math.PI / 180);
  const p = (r: number, a: number): string => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  const a0 = mid - reach, a1 = mid + reach;
  return `M${p(RING.outer, a0)}A${RING.outer} ${RING.outer} 0 0 1 ${p(RING.outer, a1)}L${p(RING.inner, a1)}A${RING.inner} ${RING.inner} 0 0 0 ${p(RING.inner, a0)}Z`;
};

/** Where the label of place `i` sits on the wheel, as a style. */
export const labelAt = (i: number, step: number): string => {
  const a = (-90 + i * step) * (Math.PI / 180);
  return `left:${(SIZE / 2 + Math.cos(a) * RING.labels).toFixed(1)}px;top:${(SIZE / 2 + Math.sin(a) * RING.labels).toFixed(1)}px`;
};
