// What a hand holds, carried as a body carries it.
//
// The arm that holds a weapon, and the warrior's shield arm, are posed by one clip made for this game
// (`hold_staff`, `hold_shield`): the upper arm hanging, the forearm level, so that a gripped shaft stands upright.
// That pose is fixed to the chest. So whatever the chest did, the weapon did with it: at a run the chest leans
// 23 degrees over and every staff, mace and sceptre tipped as far forward, across the runner's own face; coming down
// from a jump the chest dips to 50 degrees and more and the staff stabbed at the ground ahead. And the arm itself
// never moved: one arm pumped as the hero ran, the other was carried like a tray.
//
// Three things mend it, all worked out each frame from what the clips are doing:
//  - the held arm is turned back at the shoulder by most of what the chest leans beyond how it leans standing, so the
//    arm hangs from the shoulder and what it holds stays as it stands at rest (`uprightTurn`);
//  - it is turned back by most of the swing of the shoulders too (`aheadTurn`). A runner's chest turns a long way to
//    each side with every stride, and a staff fixed to it swept across the body and the face and out again. Now the
//    shoulder goes forward and back and takes the hand with it, and the forearm keeps pointing the way the body goes;
//  - the arm keeps a share of the swing the clip gives a free arm at that moment of its stride (`armSwing`), so the
//    weapon arm pumps a little in step with the legs, and breathes a little standing.
// Looking up or down, or to one side, still takes the weapon with the chest: a staff points where its bolt will go.

import * as THREE from 'three';

export const CARRY_ARM = {
  /** How far the chest leans forward standing at rest, in radians, once the clips are straightened (posture.ts). */
  standing: 0.08,
  /** The share of the chest's lean beyond that which a held arm is turned back by. */
  upright: 0.8,
  /** The share of the chest's turn to either side, as the shoulders swing in a stride, that it is turned back by. */
  ahead: 0.7,
  /** The most a held arm is turned for the chest's lean, and for its turn to a side, either way, in radians. */
  most: 0.95,
  /** The share of a free arm's swing the weapon arm keeps: at the shoulder, and at the elbow. */
  swing: 0.38,
  elbow: 0.25,
  /** The same for the arm with the lowered shield, which is heavier and hangs lower. */
  shield: 0.22,
} as const;

/**
 * How far forward a chest leans, in radians: `up` is the chest's own up, in the body's frame (x to its side, y up,
 * z the way it faces). Upright is 0, bowed forward is positive.
 */
export const leanOf = (up: THREE.Vector3): number => Math.atan2(up.z, up.y);

/** The turn of a held arm about the body's side-to-side line for a chest that leans `lean`: back for a lean forward. */
export const uprightTurn = (lean: number): number => {
  const turn = -(lean - CARRY_ARM.standing) * CARRY_ARM.upright;
  return Math.max(-CARRY_ARM.most, Math.min(CARRY_ARM.most, turn));
};

/**
 * How far a chest is turned to its left, in radians: `ahead` is the way the chest faces, in the body's frame.
 * Square to the way the body goes is 0.
 */
export const sideOf = (ahead: THREE.Vector3): number => Math.atan2(ahead.x, ahead.z);

/** The turn of a held arm about the body's upright line for a chest turned `side` to its left: back the other way. */
export const aheadTurn = (side: number): number => {
  const turn = -side * CARRY_ARM.ahead;
  return Math.max(-CARRY_ARM.most, Math.min(CARRY_ARM.most, turn));
};

/** An arm bone's swing through a clip: its turn away from where it is on average, at even steps through the clip. */
export interface Swing {
  /** Seconds the clip lasts. */
  length: number;
  /** Turns as three numbers each: an axis in the frame of the bone's parent, its length the angle in radians. */
  turns: Float32Array;
}

const swings = new WeakMap<THREE.AnimationClip, Map<string, Swing | null>>();
const STEPS = 24;

/** A track of turns read at `time` seconds, between the keys either side of it. */
const turnAt = (track: THREE.KeyframeTrack, time: number): THREE.Quaternion => {
  const times = track.times, values = track.values;
  let next = 0;
  while (next < times.length && times[next]! <= time) next++;
  const before = Math.max(0, next - 1), after = Math.min(times.length - 1, next);
  const a = new THREE.Quaternion().fromArray(values, before * 4);
  if (after === before) return a;
  const b = new THREE.Quaternion().fromArray(values, after * 4);
  return a.slerp(b, (time - times[before]!) / (times[after]! - times[before]!));
};

/**
 * The swing a clip gives the bone `name` (`upperarm_r`, `lowerarm_l`): none if the clip does not move it. Worked out
 * once for a clip and kept, since every body plays the same clips.
 */
export const armSwing = (clip: THREE.AnimationClip, name: string): Swing | null => {
  let kept = swings.get(clip);
  if (!kept) swings.set(clip, (kept = new Map()));
  const known = kept.get(name);
  if (known !== undefined) return known;
  const track = clip.tracks.find((t) => t.name === `${name}.quaternion`);
  let swing: Swing | null = null;
  if (track && clip.duration > 0 && track.times.length > 0) {
    const keys: THREE.Quaternion[] = [];
    const mean = new THREE.Vector4(0, 0, 0, 0);
    for (let i = 0; i < STEPS; i++) {
      const q = turnAt(track, (i / STEPS) * clip.duration);
      // The same turn can be written two ways round; they are all taken the way the first is.
      if (keys.length && q.dot(keys[0]!) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      keys.push(q);
      mean.set(mean.x + q.x, mean.y + q.y, mean.z + q.z, mean.w + q.w);
    }
    const middle = new THREE.Quaternion(mean.x, mean.y, mean.z, mean.w).normalize().invert();
    const turns = new Float32Array(STEPS * 3);
    const turn = new THREE.Quaternion();
    for (let i = 0; i < STEPS; i++) {
      // key = turn * middle: the turn is about the parent's axes.
      turn.copy(keys[i]!).multiply(middle);
      if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
      const sine = Math.hypot(turn.x, turn.y, turn.z);
      const angle = 2 * Math.atan2(sine, turn.w);
      const k = sine > 1e-9 ? angle / sine : 0;
      turns[i * 3] = turn.x * k;
      turns[i * 3 + 1] = turn.y * k;
      turns[i * 3 + 2] = turn.z * k;
    }
    swing = { length: clip.duration, turns };
  }
  kept.set(name, swing);
  return swing;
};

/** Adds to `out` the swing at `time` seconds into its clip (any time: the clip goes round), `share` of it. */
export const addSwing = (swing: Swing, time: number, share: number, out: THREE.Vector3): THREE.Vector3 => {
  const at = ((((time / swing.length) % 1) + 1) % 1) * STEPS;
  const i = Math.floor(at) % STEPS, j = (i + 1) % STEPS, f = at - Math.floor(at);
  const t = swing.turns;
  out.x += (t[i * 3]! * (1 - f) + t[j * 3]! * f) * share;
  out.y += (t[i * 3 + 1]! * (1 - f) + t[j * 3 + 1]! * f) * share;
  out.z += (t[i * 3 + 2]! * (1 - f) + t[j * 3 + 2]! * f) * share;
  return out;
};

/** A turn written as an axis whose length is its angle, as a quaternion. */
export const turnOf = (turn: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion => {
  const angle = turn.length();
  if (angle < 1e-9) return out.identity();
  const s = Math.sin(angle / 2) / angle;
  return out.set(turn.x * s, turn.y * s, turn.z * s, Math.cos(angle / 2));
};
