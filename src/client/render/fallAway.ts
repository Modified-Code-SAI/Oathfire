// Falling away from the felling blow.
//
// Every hero falls the same way when defeated (the shared clip `death`): they stagger, buckle and go down onto
// their back. Struck from in front that is right, since the blow throws them back the way it came. Struck from
// behind or from the side, they went down onto their back all the same, toward the hero who felled them, while
// the blow carried the body the other way (sim `FALLEN`). Now, as they stagger, the felled turn to face the blow,
// so that they fall away from it: a quarter turn when struck from the side, and from behind a half turn, as if
// spun round by it.

/** How long the turn takes, in seconds from the blow: done before the knees give, a third of a second later. */
export const FALL_AWAY = { turn: 0.45 };

export interface Flat {
  x: number;
  z: number;
}

/**
 * The facing (a yaw: 0 looks toward -z) that puts a felled body's back away from the hero who felled it, so that
 * it falls away from them; undefined when nobody felled it, or they stood where it stands.
 */
export const fallFacing = (at: Flat, from?: Flat): number | undefined => {
  if (!from) return undefined;
  const x = from.x - at.x, z = from.z - at.z;
  if (Math.hypot(x, z) < 0.05) return undefined;
  return Math.atan2(-x, -z);
};

/** How far through its turn a felled body is, `down` seconds into its fall: 0 to 1, easing in and out. */
export const fallTurned = (down: number): number => {
  const t = Math.min(1, Math.max(0, down / FALL_AWAY.turn));
  return t * t * (3 - 2 * t);
};
