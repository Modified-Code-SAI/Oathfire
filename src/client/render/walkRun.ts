/**
 * How a body goes slower than its run.
 *
 * The shared file has one run, a flying stride that covers four and a half metres. A hero going slower than that
 * (slowed by an enemy's ground, advancing behind a raised shield, charging a lance, in the middle of a swing) used to
 * play that same run slowed down: a sprint in slow motion at two thirds of the pace, and below about half of it the
 * legs could be slowed no further, so the feet slid a foot's length over the ground at every step.
 *
 * A person who goes slower takes shorter steps, and slow enough, walks. So the legs are a mix of the run and the
 * walk that goes the same way (walks.ts), played in step:
 *
 *   a walk   up to a brisk one, the feet standing half of each stride as a walk's do;
 *   a jog    from there, at least a third of it the run so that the feet leave the ground cleanly, taking steps
 *            at an even rate while more of the run comes into it and the stride grows with the speed;
 *   the run  alone, once the speed needs all of its stride, quickening its steps from there as it always did.
 *
 * Between a brisk walk and the slowest jog the mix crosses over in a narrow band of speed, since a mix with only a
 * little of the run in it has feet that neither stand nor fly.
 *
 * How fast the steps are taken follows from how far a planted foot travels in a stride of the mix the legs are in
 * at that moment (`travel`), so that the foot stays where it was put down at any speed and through every change.
 */
export const WALK_RUN = {
  /** Strides a second (two steps each) of the briskest walk: faster than that, the run starts to come into it. */
  walkMost: 1.5,
  /** The run's share of the slowest jog. With less of it the feet hang low over the ground through half the stride. */
  jog: 0.35,
  /** Strides a second of the slowest jog, and of every jog from where its stride starts to grow. */
  jogSlowest: 0.85,
  cadence: 1.15,
  /**
   * The run's share from which the mix leans toward the run as the game has always played it, which takes its steps
   * a sixth quicker than its feet strictly ask. Up to this share the steps are exactly what the feet ask.
   */
  lean: 0.5,
  /** The fewest and the most strides a second that the legs are ever played at. */
  slowest: 0.4,
  quickest: 1.82,
} as const;

/**
 * Metres that a planted foot travels in one stride, for each metre of leg (hip to knee to ankle), at each tenth of
 * the run in the mix from the walk alone to the run alone. Measured on the sixteen bodies, which agree to within a
 * few parts in a hundred (walkRun.test.ts measures it again). It is not a straight line: a tenth of the run already
 * lifts the feet off the ground for half of the time a walk has them down.
 */
export const TRAVEL: readonly number[] = [1.42, 1.97, 2.61, 3.18, 3.74, 4.27, 4.78, 5.27, 5.74, 6.21, 6.74];

/** What the gait needs to know of a body: the length of its leg, and how far its run alone goes in a stride, metres. */
export interface Legs {
  leg: number;
  run: number;
}

const unit = (x: number): number => Math.max(0, Math.min(1, x));

/** Metres a planted foot of `legs` travels in one stride when `share` of the mix is the run and the rest the walk. */
export const travel = (share: number, legs: Legs): number => {
  const r = unit(share), at = r * (TRAVEL.length - 1), i = Math.min(TRAVEL.length - 2, Math.floor(at));
  const measured = (TRAVEL[i]! + (TRAVEL[i + 1]! - TRAVEL[i]!) * (at - i)) * legs.leg;
  // The run alone is played as this body has always played it; the mix comes round to that from `lean` on.
  const lean = Math.max(0, (r - WALK_RUN.lean) / (1 - WALK_RUN.lean));
  return measured + lean * (legs.run - TRAVEL[TRAVEL.length - 1]! * legs.leg);
};

/** The run's share of the legs, the rest being the walk, for a body going `speed` metres a second over the ground. */
export const runShare = (speed: number, legs: Legs): number => {
  const walkTop = travel(0, legs) * WALK_RUN.walkMost;
  if (!(speed > walkTop)) return 0;
  const jog = travel(WALK_RUN.jog, legs), jogLeast = Math.max(walkTop + 1e-3, jog * WALK_RUN.jogSlowest);
  if (speed < jogLeast) return (WALK_RUN.jog * (speed - walkTop)) / (jogLeast - walkTop);
  // A jog takes its steps at an even rate, so its stride is what the speed asks for at that rate.
  const stride = speed / WALK_RUN.cadence;
  if (stride <= jog) return WALK_RUN.jog;
  if (stride >= travel(1, legs)) return 1;
  let low: number = WALK_RUN.jog, high = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2;
    if (travel(mid, legs) < stride) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
};

/**
 * Strides a second that keep a planted foot still for a body going `speed` metres a second while `share` of its
 * legs is the run, within what the legs can be played at.
 */
export const strides = (speed: number, share: number, legs: Legs): number =>
  Math.max(WALK_RUN.slowest, Math.min(WALK_RUN.quickest, Math.max(0, speed) / travel(share, legs)));

/** The legs of a hero of ordinary build, for what follows the gait without a body to measure: the sound of steps. */
export const ORDINARY: Legs = { leg: 0.84, run: 4.6 };

/** Metres of ground between one footfall and the next for a body going `speed` metres a second. */
export const stepLength = (speed: number, legs: Legs = ORDINARY): number => travel(runShare(speed, legs), legs) / 2;
