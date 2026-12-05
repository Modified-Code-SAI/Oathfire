// The emotes, made in code as moves of the whole body (moves.ts): four that every hero has, a gesture of each
// hero's own, and the pose each strikes in the line-up of the winning team at the end of a match.
//
// Directions are in the body's own space: +x to its left, +y up, +z ahead, so the right arm points along -x.
// A move ends at rest unless it is held (sitting, and the victory poses), which the body keeps at its last pose
// until it is let go. The dance loops: it starts and ends on the same pose.

import type { HeroId } from '../../sim/data';
import type { Dir, Move, Pose } from './moves';

/** The same direction on the other side of the body. */
const flip = (d: Dir): Dir => [-d[0], d[1], d[2]];
/** A limb's two directions on the other side. */
const other = (limb: readonly [Dir, Dir]): readonly [Dir, Dir] => [flip(limb[0]), flip(limb[1])];

/** A pose with its arms and legs as given for the right side, and the same on the left. */
const both = (pose: Pose & { arm?: readonly [Dir, Dir]; leg?: readonly [Dir, Dir] }): Pose => {
  const { arm, leg, ...rest } = pose;
  return { ...rest, ...(arm ? { armR: arm, armL: other(arm) } : {}), ...(leg ? { legR: leg, legL: other(leg) } : {}) };
};

/** A hand laid flat on the chest, and an arm hanging easy at the side. */
const HAND_ON_CHEST: readonly [Dir, Dir] = [[-0.25, -0.85, 0.45], [0.9, 0.25, 0.35]];
const ARM_EASY: readonly [Dir, Dir] = [[-0.2, -1, 0.05], [-0.1, -1, 0.2]];
/** Knees a little bent, feet a little apart, as one stands braced. */
const BRACED: readonly [Dir, Dir] = [[-0.18, -0.95, 0.18], [-0.05, -1, -0.12]];
/** Knees bent deep, feet wide: a crouch. */
const CROUCH: readonly [Dir, Dir] = [[-0.35, -0.72, 0.6], [-0.08, -1, -0.12]];

/** The emotes every hero has, by the name of their move. */
const SHARED: Record<string, Move> = {
  /** A wave, the hand raised beside the head and swung from side to side. */
  emote_wave: {
    whole: true,
    keys: [
      { at: 0, pose: {} },
      { at: 0.28, ease: 'out', pose: { twist: -0.12, tilt: 0.05, armR: [[-0.8, 0.45, 0.25], [-0.1, 1, 0.12]], look: [-0.1, -0.05] } },
      { at: 0.46, pose: { twist: -0.12, tilt: 0.05, armR: [[-0.8, 0.45, 0.25], [0.45, 1, 0.12]], look: [-0.1, -0.05] } },
      { at: 0.64, pose: { twist: -0.12, tilt: 0.05, armR: [[-0.8, 0.45, 0.25], [-0.55, 1, 0.12]], look: [-0.1, -0.05] } },
      { at: 0.82, pose: { twist: -0.12, tilt: 0.05, armR: [[-0.8, 0.45, 0.25], [0.45, 1, 0.12]], look: [-0.1, -0.05] } },
      { at: 1.0, pose: { twist: -0.12, tilt: 0.05, armR: [[-0.8, 0.45, 0.25], [-0.55, 1, 0.12]], look: [-0.1, -0.05] } },
      { at: 1.2, pose: { twist: -0.12, tilt: 0.05, armR: [[-0.8, 0.45, 0.25], [-0.1, 1, 0.12]], look: [-0.1, -0.05] } },
      { at: 1.7, pose: {} },
    ],
  },
  /** A bow from the waist, one hand on the heart and the other swept out behind. */
  emote_bow: {
    whole: true,
    keys: [
      { at: 0, pose: {} },
      { at: 0.35, ease: 'out', pose: { bend: 0.1, armR: HAND_ON_CHEST, armL: [[0.55, -0.75, -0.35], [0.35, -0.8, -0.45]], legL: [[0.08, -1, 0.12], [0.02, -1, -0.05]], legR: [[-0.1, -0.97, -0.2], [-0.04, -1, -0.28]] } },
      { at: 0.85, pose: { bend: 0.8, armR: HAND_ON_CHEST, armL: [[0.6, -0.3, -0.75], [0.4, -0.2, -0.9]], look: [0, 0.35], legL: [[0.08, -1, 0.15], [0.02, -1, -0.05]], legR: [[-0.1, -0.95, -0.28], [-0.04, -1, -0.32]] } },
      { at: 1.35, pose: { bend: 0.78, armR: HAND_ON_CHEST, armL: [[0.6, -0.32, -0.74], [0.4, -0.22, -0.9]], look: [0, 0.35], legL: [[0.08, -1, 0.15], [0.02, -1, -0.05]], legR: [[-0.1, -0.95, -0.28], [-0.04, -1, -0.32]] } },
      { at: 1.95, pose: {} },
    ],
  },
  /** A dance on the spot: the hips swing from side to side, a knee bending, a fist pumping overhead each way. */
  emote_dance: {
    whole: true,
    keys: [
      { at: 0, pose: { twist: 0.25, tilt: 0.12, hips: [0.07, 0, 0], armL: [[0.45, 0.85, 0.15], [0.15, 1, 0.05]], armR: [[-0.35, -0.55, 0.55], [0.5, 0.35, 0.75]], legL: [[0.12, -1, 0.02], [0.03, -1, 0]], legR: [[-0.08, -0.88, 0.4], [-0.04, -1, -0.25]], look: [-0.18, -0.05] } },
      { at: 0.3, ease: 'in', pose: both({ hips: [0, -0.02, 0], arm: [[-0.6, -0.35, 0.6], [-0.15, 0.85, 0.45]], leg: [[-0.12, -0.94, 0.28], [-0.04, -1, -0.18]], look: [0, 0.08] }) },
      { at: 0.6, ease: 'out', pose: { twist: -0.25, tilt: -0.12, hips: [-0.07, 0, 0], armR: [[-0.45, 0.85, 0.15], [-0.15, 1, 0.05]], armL: [[0.35, -0.55, 0.55], [-0.5, 0.35, 0.75]], legR: [[-0.12, -1, 0.02], [-0.03, -1, 0]], legL: [[0.08, -0.88, 0.4], [0.04, -1, -0.25]], look: [0.18, -0.05] } },
      { at: 0.9, ease: 'in', pose: both({ hips: [0, -0.02, 0], arm: [[-0.6, -0.35, 0.6], [-0.15, 0.85, 0.45]], leg: [[-0.12, -0.94, 0.28], [-0.04, -1, -0.18]], look: [0, 0.08] }) },
      { at: 1.2, ease: 'out', pose: { twist: 0.25, tilt: 0.12, hips: [0.07, 0, 0], armL: [[0.45, 0.85, 0.15], [0.15, 1, 0.05]], armR: [[-0.35, -0.55, 0.55], [0.5, 0.35, 0.75]], legL: [[0.12, -1, 0.02], [0.03, -1, 0]], legR: [[-0.08, -0.88, 0.4], [-0.04, -1, -0.25]], look: [-0.18, -0.05] } },
    ],
  },
  /** Sits down cross-legged on the ground, forearms on the knees, and stays. */
  emote_sit: {
    whole: true,
    keys: [
      { at: 0, pose: {} },
      { at: 0.45, ease: 'in', pose: both({ bend: 0.35, arm: [[-0.3, -0.75, 0.6], [-0.15, -0.3, 0.95]], leg: [[-0.25, -0.55, 0.8], [-0.05, -1, -0.1]] }) },
      { at: 0.9, ease: 'out', pose: both({ bend: 0.12, arm: [[-0.28, -0.82, 0.5], [-0.05, -0.45, 0.9]], leg: [[-0.78, -0.1, 0.62], [0.78, -0.28, 0.55]], look: [0, 0.05] }) },
    ],
  },
};

/** Each hero's gesture of their own: what it is called, and the move. */
export const SIGNATURES: Readonly<Record<HeroId, { name: string; move: Move }>> = {
  warrior: {
    name: 'Beat the chest',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.2, ease: 'out', pose: { twist: 0.15, armR: [[-0.35, -0.45, 0.8], [0.9, 0.3, 0.3]], legR: BRACED, legL: other(BRACED) } },
        { at: 0.36, pose: { twist: 0, armR: [[-0.5, -0.3, 0.8], [-0.1, 0.3, 1]], armL: [[0.5, -0.3, 0.8], [0.1, 0.3, 1]], legR: BRACED, legL: other(BRACED) } },
        { at: 0.52, ease: 'out', pose: { twist: -0.15, armL: [[0.35, -0.45, 0.8], [-0.9, 0.3, 0.3]], armR: [[-0.5, -0.3, 0.8], [-0.1, 0.3, 1]], legR: BRACED, legL: other(BRACED) } },
        { at: 0.68, pose: { twist: 0, armR: [[-0.5, -0.3, 0.8], [-0.1, 0.3, 1]], armL: [[0.5, -0.3, 0.8], [0.1, 0.3, 1]], legR: BRACED, legL: other(BRACED) } },
        { at: 0.84, ease: 'out', pose: { twist: 0.15, armR: [[-0.35, -0.45, 0.8], [0.9, 0.3, 0.3]], legR: BRACED, legL: other(BRACED) } },
        { at: 1.25, ease: 'out', pose: both({ bend: -0.28, arm: [[-0.92, 0.3, 0.2], [-0.75, 0.65, 0.1]], leg: [[-0.32, -0.94, 0.02], [-0.1, -1, 0]], look: [0, -0.4] }) },
        { at: 1.85, pose: both({ bend: -0.3, arm: [[-0.92, 0.33, 0.2], [-0.75, 0.68, 0.1]], leg: [[-0.32, -0.94, 0.02], [-0.1, -1, 0]], look: [0, -0.42] }) },
        { at: 2.4, pose: {} },
      ],
    },
  },
  templar: {
    name: 'Salute',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.35, ease: 'out', pose: { armR: [[-0.3, -0.35, 0.88], [0.35, 0.9, 0.25]], gripR: [0, 1, 0.08], look: [0, 0.08], legL: [[0.02, -1, 0], [0, -1, 0]], legR: [[-0.02, -1, 0], [0, -1, 0]] } },
        { at: 1.1, pose: { armR: [[-0.3, -0.35, 0.88], [0.35, 0.9, 0.25]], gripR: [0, 1, 0.08], look: [0, 0.1], legL: [[0.02, -1, 0], [0, -1, 0]], legR: [[-0.02, -1, 0], [0, -1, 0]] } },
        { at: 1.5, ease: 'out', pose: { bend: 0.15, armR: [[-0.6, -0.6, 0.5], [-0.6, -0.5, 0.6]], gripR: [-0.5, -0.6, 0.6], look: [0, 0.2] } },
        { at: 2.1, pose: {} },
      ],
    },
  },
  rogue: {
    name: 'Shrug',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.3, ease: 'out', pose: both({ tilt: 0.12, arm: [[-0.5, -0.82, 0.28], [-0.7, 0.15, 0.7]], look: [0.25, -0.12] }) },
        { at: 1.0, pose: both({ tilt: 0.14, arm: [[-0.52, -0.8, 0.28], [-0.72, 0.18, 0.68]], look: [0.28, -0.14] }) },
        { at: 1.5, pose: {} },
      ],
    },
  },
  cleric: {
    name: 'Blessing',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.45, ease: 'out', pose: both({ bend: -0.15, arm: [[-0.4, 0.5, 0.75], [-0.25, 0.85, 0.45]], look: [0, -0.3] }) },
        { at: 1.2, pose: both({ bend: -0.18, arm: [[-0.42, 0.55, 0.72], [-0.27, 0.88, 0.4]], look: [0, -0.32] }) },
        { at: 1.6, ease: 'inOut', pose: both({ bend: 0.25, arm: [[-0.3, -0.75, 0.55], [0.7, 0.55, 0.45]], look: [0, 0.35] }) },
        { at: 2.2, pose: both({ bend: 0.27, arm: [[-0.3, -0.75, 0.55], [0.7, 0.55, 0.45]], look: [0, 0.37] }) },
        { at: 2.7, pose: {} },
      ],
    },
  },
  pyromancer: {
    name: 'Kindle',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.35, ease: 'out', pose: both({ bend: 0.18, arm: [[-0.3, -0.8, 0.5], [0.6, 0.15, 0.8]], look: [0, 0.4], leg: BRACED }) },
        { at: 0.9, pose: both({ bend: 0.2, arm: [[-0.3, -0.78, 0.52], [0.6, 0.2, 0.78]], look: [0, 0.42], leg: BRACED }) },
        { at: 1.2, ease: 'out', pose: both({ bend: -0.28, arm: [[-0.55, 0.78, 0.3], [-0.3, 1, 0.05]], look: [0, -0.45] }) },
        { at: 1.7, pose: both({ bend: -0.3, arm: [[-0.57, 0.8, 0.28], [-0.32, 1, 0.02]], look: [0, -0.45] }) },
        { at: 2.2, pose: {} },
      ],
    },
  },
  necromancer: {
    name: 'Beckon',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.3, ease: 'out', pose: { bend: 0.12, armR: [[-0.25, -0.1, 0.95], [-0.1, 0.15, 1]], look: [0, 0.15] } },
        { at: 0.55, pose: { bend: 0.12, armR: [[-0.25, -0.1, 0.95], [-0.1, 0.95, -0.25]], look: [0, 0.15] } },
        { at: 0.8, pose: { bend: 0.12, armR: [[-0.25, -0.1, 0.95], [-0.1, 0.25, 1]], look: [0, 0.15] } },
        { at: 1.05, pose: { bend: 0.12, armR: [[-0.25, -0.1, 0.95], [-0.1, 0.95, -0.25]], look: [0, 0.15] } },
        { at: 1.3, pose: { bend: 0.12, armR: [[-0.25, -0.1, 0.95], [-0.1, 0.25, 1]], look: [0, 0.12] } },
        { at: 1.8, pose: {} },
      ],
    },
  },
  shaman: {
    name: 'War stomp',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.3, ease: 'out', pose: { bend: -0.1, armR: [[-0.6, 0.5, 0.4], [-0.1, 1, 0.2]], armL: [[0.6, 0.5, 0.4], [0.1, 1, 0.2]], legR: [[-0.1, -0.35, 0.93], [-0.05, -1, 0.1]], legL: [[0.12, -1, 0], [0.04, -1, 0]] } },
        { at: 0.5, ease: 'in', pose: both({ bend: 0.3, arm: [[-0.4, -0.7, 0.5], [-0.2, -0.9, 0.4]], leg: CROUCH, look: [0, 0.15] }) },
        { at: 0.8, ease: 'out', pose: { bend: -0.1, armR: [[-0.6, 0.5, 0.4], [-0.1, 1, 0.2]], armL: [[0.6, 0.5, 0.4], [0.1, 1, 0.2]], legL: [[0.1, -0.35, 0.93], [0.05, -1, 0.1]], legR: [[-0.12, -1, 0], [-0.04, -1, 0]] } },
        { at: 1.0, ease: 'in', pose: both({ bend: 0.3, arm: [[-0.4, -0.7, 0.5], [-0.2, -0.9, 0.4]], leg: CROUCH, look: [0, 0.15] }) },
        { at: 1.35, pose: both({ bend: 0.25, arm: [[-0.4, -0.7, 0.5], [-0.2, -0.9, 0.4]], leg: CROUCH, look: [0, 0.05] }) },
        { at: 1.9, pose: {} },
      ],
    },
  },
  druid: {
    name: 'Roar',
    move: {
      whole: true,
      keys: [
        { at: 0, pose: {} },
        { at: 0.4, ease: 'out', pose: both({ bend: 0.5, arm: [[-0.85, -0.3, 0.4], [-0.5, 0.3, 0.8]], leg: CROUCH, look: [0, -0.3] }) },
        { at: 0.75, pose: both({ bend: 0.52, arm: [[-0.85, -0.28, 0.42], [-0.5, 0.32, 0.8]], leg: CROUCH, look: [0, -0.32] }) },
        { at: 1.05, ease: 'out', pose: both({ bend: -0.3, arm: [[-0.7, 0.6, 0.3], [-0.4, 0.9, 0.2]], leg: BRACED, look: [0, -0.45] }) },
        { at: 1.6, pose: both({ bend: -0.32, arm: [[-0.72, 0.62, 0.3], [-0.42, 0.9, 0.2]], leg: BRACED, look: [0, -0.47] }) },
        { at: 2.2, pose: {} },
      ],
    },
  },
};

/** The pose each hero strikes and holds in the line-up of the winning team. */
export const VICTORY_POSES: Readonly<Record<HeroId, Pose>> = {
  // Arms flung wide, roaring at the sky.
  warrior: both({ bend: -0.25, arm: [[-0.92, 0.3, 0.2], [-0.75, 0.65, 0.1]], leg: [[-0.3, -0.95, 0.02], [-0.1, -1, 0]], look: [0, -0.35] }),
  // The hammer held high, the shield before her.
  templar: { bend: -0.08, armR: [[-0.3, 0.9, 0.2], [-0.1, 1, 0.1]], gripR: [0.1, 1, 0.15], legR: BRACED, legL: other(BRACED), look: [0, -0.15] },
  // Arms folded, weight on one leg, a look aside.
  rogue: { tilt: -0.05, hips: [-0.04, 0, 0], armR: [[-0.25, -0.75, 0.6], [0.9, 0.15, 0.2]], armL: [[0.25, -0.7, 0.65], [-0.9, 0.22, 0.25]], legR: [[-0.06, -1, 0], [-0.02, -1, 0]], legL: [[0.12, -0.96, 0.22], [0.05, -1, -0.08]], look: [0.3, 0.02] },
  // Hands raised to the sky.
  cleric: both({ bend: -0.18, arm: [[-0.42, 0.55, 0.72], [-0.27, 0.88, 0.4]], look: [0, -0.3] }),
  // A hand held up as if fire sat in it; the other on the hip.
  pyromancer: { twist: -0.12, armR: [[-0.5, -0.15, 0.85], [-0.2, 0.65, 0.73]], armL: [[0.55, -0.6, -0.25], [-0.6, -0.4, 0.1]], legR: [[-0.06, -1, 0], [-0.02, -1, 0]], legL: [[0.14, -0.97, 0.12], [0.05, -1, -0.06]], look: [-0.2, 0.15] },
  // Arms spread low, commanding, chin raised.
  necromancer: both({ bend: -0.06, arm: [[-0.72, -0.55, 0.3], [-0.68, -0.3, 0.62]], leg: [[-0.14, -0.99, 0], [-0.05, -1, 0]], look: [0, -0.15] }),
  // A fist raised high, the other at the side.
  shaman: { armR: [[-0.25, 0.95, 0.1], [-0.05, 1, 0.05]], armL: [[0.35, -0.85, 0.3], [0.2, -0.75, 0.6]], legR: BRACED, legL: other(BRACED), look: [0, -0.2] },
  // Crouched low with claws out.
  druid: both({ bend: 0.35, arm: [[-0.85, -0.25, 0.45], [-0.45, 0.35, 0.8]], leg: CROUCH, look: [0, -0.25] }),
};

/** Every emote move by name: the shared ones, each hero's own as `emote_<hero>`, and each victory pose as `pose_<hero>`. */
export const EMOTE_MOVES: Readonly<Record<string, Move>> = {
  ...SHARED,
  ...Object.fromEntries(Object.entries(SIGNATURES).map(([hero, sig]) => [`emote_${hero}`, sig.move])),
  ...Object.fromEntries(
    Object.entries(VICTORY_POSES).map(([hero, pose]) => [`pose_${hero}`, { whole: true, keys: [{ at: 0, pose: {} }, { at: 0.55, ease: 'out', pose }] } satisfies Move]),
  ),
};

/** The emote moves that end in a pose the body keeps until let go, and the one that loops. */
export const HELD_MOVES: ReadonlySet<string> = new Set(['emote_sit', ...Object.keys(VICTORY_POSES).map((hero) => `pose_${hero}`)]);
export const LOOPED_MOVES: ReadonlySet<string> = new Set(['emote_dance']);
