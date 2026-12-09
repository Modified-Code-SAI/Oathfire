// Calls made with the body as well as the voice.
//
// A team mate's call was a voice, a word in the calls list and a mark over the head, while the hero who made it
// stood or ran on as if nothing had been said. Now the hero says it with an arm as well, the moment the call is made
// (calls/play.ts `TeamCalls.heard`): a ping points along the way they look, at the foe or the spot; a call to group
// up, to hold or for the ultimate throws a fist up; a greeting, thanks or "on my way" is a wave; "fall back" sweeps
// the arm back over the shoulder; "need healing" lays a hand on the chest. Each is the free arm's, from the waist up,
// so the legs carry on running, and the upper body is already turned where the hero looks (rig.ts), so a point
// follows the aim. The warrior's left arm keeps his shield up, so he makes them with his axe hand. A call made in the
// middle of a shot or an ability's move is said but not shown: those moves are what foes read.
//
// Directions are in the body's own space: +x to its left, +y up, +z ahead, so the left arm points along +x.

import type { CallId } from '../../sim/calls';
import type { HeroId } from '../../sim/data';
import type { Dir, Move, Pose } from './moves';

/** A pose held from `from` to `to` seconds. */
const held = (from: number, to: number, pose: Pose): Move['keys'] => [
  { at: from, ease: 'out', pose },
  { at: to, pose },
];

/** The left arm pointed straight along the way the hero looks, the left shoulder brought forward to it. */
const POINT: Pose = { twist: -0.28, armL: [[0.05, 0.1, 1], [0, 0.12, 1]], look: [0.05, 0] };

/** The gestures, for the left arm. */
const LEFT: Readonly<Record<string, Move>> = {
  /** "There": the arm thrust out to point, held a moment. */
  call_point: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.16, ease: 'out', pose: { ...POINT, twist: -0.34, armL: [[0.05, 0.12, 1], [0, 0.16, 1]] } },
      ...held(0.26, 0.9, POINT),
      { at: 1.25, pose: {} },
    ],
  },
  /** "With me": a fist thrown up over the head and pumped once. */
  call_rally: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.18, ease: 'out', pose: { tilt: -0.06, armL: [[0.45, 0.85, 0.2], [0.12, 1, 0.08]], look: [0, -0.08] } },
      { at: 0.34, pose: { tilt: -0.04, armL: [[0.55, 0.6, 0.25], [0.2, 1, 0.1]], look: [0, -0.04] } },
      ...held(0.48, 0.85, { tilt: -0.06, armL: [[0.4, 0.88, 0.18], [0.1, 1, 0.06]], look: [0, -0.08] }),
      { at: 1.2, pose: {} },
    ],
  },
  /** A wave, the hand up beside the head and swung from side to side. */
  call_wave: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.22, ease: 'out', pose: { twist: 0.1, armL: [[0.8, 0.45, 0.25], [0.1, 1, 0.12]] } },
      { at: 0.38, pose: { twist: 0.1, armL: [[0.8, 0.45, 0.25], [-0.45, 1, 0.12]] } },
      { at: 0.54, pose: { twist: 0.1, armL: [[0.8, 0.45, 0.25], [0.55, 1, 0.12]] } },
      { at: 0.7, pose: { twist: 0.1, armL: [[0.8, 0.45, 0.25], [-0.35, 1, 0.12]] } },
      { at: 0.86, pose: { twist: 0.1, armL: [[0.8, 0.45, 0.25], [0.1, 1, 0.12]] } },
      { at: 1.2, pose: {} },
    ],
  },
  /** "Fall back": the arm swept from ahead back over the shoulder, twice. */
  call_back: {
    keys: [
      { at: 0, pose: {} },
      { at: 0.16, ease: 'out', pose: { twist: -0.15, armL: [[0.35, 0.35, 0.86], [0.2, 0.75, 0.62]] } },
      { at: 0.38, pose: { twist: 0.25, armL: [[0.6, 0.6, -0.35], [0.25, 0.85, -0.45]], look: [0.25, 0] } },
      { at: 0.56, pose: { twist: -0.1, armL: [[0.4, 0.4, 0.8], [0.25, 0.75, 0.6]] } },
      { at: 0.78, pose: { twist: 0.25, armL: [[0.6, 0.6, -0.35], [0.25, 0.85, -0.45]], look: [0.25, 0] } },
      { at: 1.15, pose: {} },
    ],
  },
  /** "Need healing": a hand laid flat on the chest, the shoulders a little bowed. */
  call_chest: {
    keys: [
      { at: 0, pose: {} },
      ...held(0.22, 0.85, { bend: 0.12, armL: [[0.25, -0.85, 0.45], [-0.9, 0.25, 0.35]], look: [0, 0.1] }),
      { at: 1.2, pose: {} },
    ],
  },
};

/** The same direction on the other side of the body. */
const flip = (d: Dir): Dir => [-d[0], d[1], d[2]];

/** A left arm's gesture made with the right instead, the weapon held along the forearm. */
const onTheRight = (pose: Pose): Pose => {
  const { armL, twist, tilt, look, ...rest } = pose;
  return {
    ...rest,
    ...(twist !== undefined ? { twist: -twist } : {}),
    ...(tilt !== undefined ? { tilt: -tilt } : {}),
    ...(look ? { look: [-look[0], look[1]] as const } : {}),
    ...(armL ? { armR: [flip(armL[0]), flip(armL[1])] as const, gripR: flip(armL[1]) } : {}),
  };
};

/** The call gestures, by name: each for the left arm, and the same for the right with `_r`. */
export const CALL_MOVES: Readonly<Record<string, Move>> = Object.fromEntries(
  Object.entries(LEFT).flatMap(([name, move]) => [
    [name, move],
    [`${name}_r`, { keys: move.keys.map((key) => ({ ...key, pose: onTheRight(key.pose) })) }],
  ]),
);

/** Which gesture each call makes. */
export const CALL_GESTURE: Readonly<Record<CallId, string>> = {
  enemy: 'call_point',
  here: 'call_point',
  push: 'call_point',
  group: 'call_rally',
  hold: 'call_rally',
  ult: 'call_rally',
  hello: 'call_wave',
  thanks: 'call_wave',
  omw: 'call_wave',
  back: 'call_back',
  heal: 'call_chest',
};

/** Heroes whose left hand is not free to gesture with: they use the right. */
const RIGHT_HANDED: ReadonlySet<HeroId> = new Set<HeroId>(['warrior']);

/** The gesture `hero` makes for `call`, and whether it takes the weapon arm. */
export const callMoveOf = (hero: HeroId, call: CallId): { move: string; weaponArm: boolean } => {
  const right = RIGHT_HANDED.has(hero);
  return { move: right ? `${CALL_GESTURE[call]}_r` : CALL_GESTURE[call], weaponArm: right };
};
