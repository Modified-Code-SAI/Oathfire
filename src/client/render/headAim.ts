/**
 * Heads go with the aim. A hero aiming up at a roof or down off a ledge leaned only the chest (rig.ts `turnUpper`,
 * a little over half the look), and the head rode on it: from below, foes on the walls looked at a point half way
 * up the wall rather than at you. Now the neck and head take the rest of the look, so the face turns to where the
 * hero aims, up to what a neck can do.
 */
export const HEAD_AIM = {
  /** The share of the look the chest leans, as before. */
  chest: 0.55,
  /** Of the rest, the share turned at the neck; the head turns the remainder. */
  neck: 0.35,
  /** The most the neck and head together turn past the chest, in radians, up or down. */
  most: 0.6,
};

/** How far the neck and the head turn up (positive) past the chest for a look `pitch` radians up from level. */
export const headAim = (pitch: number): { neck: number; head: number } => {
  const rest = Math.max(-HEAD_AIM.most, Math.min(HEAD_AIM.most, pitch * (1 - HEAD_AIM.chest)));
  return { neck: rest * HEAD_AIM.neck, head: rest * (1 - HEAD_AIM.neck) };
};
