// Running at an angle, the hips turn toward the way the hero runs, and the chest still faces where they aim.
//
// A hero running at an angle to where they aimed kept their hips square to the aim and blended a run forward with a
// run sideways, so the legs scissored across each other and the feet slid. Now, running forward and to one side, the
// hips turn toward the way they run, up to 40°, and the run forward plays nearly straight; backing away at an angle,
// they turn the other way, so that the run backward plays nearly straight. The chest turns back from the hips to
// where the eyes look (rig.ts `turnUpper`), so the aim is where it was. A run straight to the side stays a sidestep,
// and a hero walking slowly, standing, down, in a beast's shape or in an emote keeps their hips to the aim.

/**
 * The most the hips turn from the aim, radians; up to how far off the aim (forward, or straight back) a run turns
 * them fully, and from how far it turns them not at all, as a sidestep; the pace, metres a second, from which they
 * start to turn and by which they turn fully.
 */
export const HIPS = { most: 0.7, full: 0.8, none: 1.48, slow: 1.2, quick: 2.4 };

/**
 * How far the hips turn from where the hero aims, toward the way they run, radians (positive: to their left), for a
 * run of `ahead` metres a second along where they aim and `across` to their right.
 */
export const hipsToward = (ahead: number, across: number): number => {
  const speed = Math.hypot(ahead, across);
  if (speed <= HIPS.slow) return 0;
  // The way they run, to the left of the aim; and how far that is off the nearer of straight ahead or straight back.
  const way = Math.atan2(-across, ahead);
  const off = Math.abs(way) <= Math.PI / 2 ? way : way - Math.sign(way) * Math.PI;
  const a = Math.abs(off);
  const share = a <= HIPS.full ? 1 : a >= HIPS.none ? 0 : 1 - (a - HIPS.full) / (HIPS.none - HIPS.full);
  const pace = Math.min(1, (speed - HIPS.slow) / (HIPS.quick - HIPS.slow));
  return Math.sign(off) * Math.min(a, HIPS.most) * share * pace;
};
