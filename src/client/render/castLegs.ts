// Every ability moves the legs too.
//
// The body moves for abilities (castMoves.ts) were made from the waist up, and the legs carried on with whatever they
// were doing: a warrior drove his weapon into the ground bent double at the waist on straight legs, a necromancer
// reached down to the earth to call up the dead without bending a knee, a templar raised a wall of light standing as
// stiff as a post. Now each move has the hips and legs go with it (played as blow.ts plays a swing, with the feet
// kept where they stand by footIk.ts `Feet.lunge`): down into a crouch to reach the ground or gather for a spring,
// forward behind a thrust or a push, back hauling something in, turned with a sweep or away under a cloak. A hero
// running puts less of it in, as into a swing; one in the air none.

import { type BlowKey } from './blow';
import { CAST_MOVE_KEYS } from './castMoves';

/** A moment of a move's legs, at `at` seconds into the move as made (castMoves.ts, before its speed). */
type LegKey = { at: number; down?: number; ahead?: number; hips?: number };

/**
 * The legs of each move, by the move's name: metres the hips drop and go forward (negative: back), radians they turn
 * to the left (negative: right). Each ends at rest when the move does.
 */
export const CAST_LEG_KEYS: Readonly<Record<string, readonly LegKey[]>> = {
  // Drawn in, low, then up tall with the chest thrown out, the hips a little forward under it.
  ab_roar: [{ at: 0.1, down: 0.08, ahead: -0.03 }, { at: 0.24, down: 0.02, ahead: 0.03 }, { at: 0.72, down: 0.02, ahead: 0.03 }],
  // Low and leaning into the rush, the left shoulder leading.
  ab_charge: [{ at: 0.08, down: 0.09, ahead: 0.1, hips: -0.2 }, { at: 0.5, down: 0.09, ahead: 0.1, hips: -0.2 }],
  // A crouch to spring from; once off the ground the legs are the jump's.
  ab_leap: [{ at: 0.1, down: 0.11, ahead: 0.03 }, { at: 0.24 }],
  // Up as the weapon goes over the head, then down deep with it as it strikes the ground, and held there.
  ab_slam: [{ at: 0.06, down: 0.01 }, { at: 0.15, down: 0.17, ahead: 0.12 }, { at: 0.46, down: 0.17, ahead: 0.12 }],
  // Down low to the earth, then up as the dead rise.
  ab_summon: [{ at: 0.14, down: 0.15, ahead: 0.05 }, { at: 0.42, down: 0.01 }, { at: 0.66, down: 0.01 }],
  // Up with the weapon raised, then down behind it as it is driven in.
  ab_plant: [{ at: 0.1, down: 0.01 }, { at: 0.22, down: 0.13, ahead: 0.1 }, { at: 0.52, down: 0.13, ahead: 0.1 }],
  // A little forward toward the friend.
  ab_bless: [{ at: 0.13, down: 0.02, ahead: 0.05, hips: 0.08 }, { at: 0.5, down: 0.02, ahead: 0.05, hips: 0.08 }],
  // Hunched and turned away.
  ab_cloak: [{ at: 0.08, hips: 0.1 }, { at: 0.2, down: 0.07, ahead: -0.03, hips: -0.18 }, { at: 0.55, down: 0.07, ahead: -0.03, hips: -0.18 }],
  // Gathered low, then stretched up tall to the sky.
  ab_sky: [{ at: 0.12, down: 0.08 }, { at: 0.34, down: 0.01, ahead: 0.03 }, { at: 0.9, down: 0.01, ahead: 0.03 }],
  // Drawn back, then the right side driven forward behind the thrust.
  ab_point: [{ at: 0.06, ahead: -0.03, hips: -0.1 }, { at: 0.14, down: 0.05, ahead: 0.09, hips: 0.16 }, { at: 0.45, down: 0.05, ahead: 0.09, hips: 0.16 }],
  // Thrown out forward, then leaning back to haul it in.
  ab_haul: [{ at: 0.08, down: 0.03, ahead: 0.07, hips: 0.12 }, { at: 0.22, down: 0.03, ahead: 0.07, hips: 0.12 }, { at: 0.36, down: 0.07, ahead: -0.08, hips: -0.15 }, { at: 0.5, down: 0.07, ahead: -0.08, hips: -0.15 }],
  // Wound to the left, then swept out to the right, low and wide.
  ab_sweep: [{ at: 0.1, down: 0.03, hips: 0.25 }, { at: 0.22, down: 0.08, ahead: 0.04, hips: -0.25 }, { at: 0.42, down: 0.08, ahead: 0.04, hips: -0.25 }],
  // Hunkered down to take it.
  ab_brace: [{ at: 0.12, down: 0.1, ahead: -0.02 }, { at: 0.5, down: 0.1, ahead: -0.02 }],
  // Gathered low, then up as it all flies out.
  ab_burst: [{ at: 0.12, down: 0.11 }, { at: 0.24, down: 0.01 }, { at: 0.48, down: 0.01 }],
  // A deep crouch to spring from; once off the ground the legs are the jump's.
  ab_spring: [{ at: 0.07, down: 0.13, ahead: 0.02 }, { at: 0.2 }],
  // Arrived low, then rising.
  ab_arrive: [{ at: 0, down: 0.15 }, { at: 0.2, down: 0.13 }],
  // Low as the hands come up from the ground, then pushing up and forward.
  ab_wall: [{ at: 0.1, down: 0.09 }, { at: 0.3, down: 0.02, ahead: 0.06 }, { at: 0.55, down: 0.02, ahead: 0.06 }],
  // Settled and steady.
  ab_ward: [{ at: 0.14, down: 0.04 }, { at: 0.55, down: 0.04 }],
};

/** How long a move takes as made, in seconds: its last moment. */
const lengthOf = (move: string): number => CAST_MOVE_KEYS[move]?.keys.at(-1)?.at ?? 1;

/** The legs of a move as moments through it (blow.ts `Blow.play`), or null for a move that has none. */
export const castLegs = (move: string): BlowKey[] | null => {
  const keys = CAST_LEG_KEYS[move];
  if (!keys) return null;
  const length = lengthOf(move);
  return [...keys.map(({ at, ...turns }) => ({ ...turns, at: at / length })), { at: 1 }];
};
