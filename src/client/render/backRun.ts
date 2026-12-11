// Running backward. The shared file's run backward is its run forward played in reverse. The feet come down and
// push off where a run backward would have them, so no foot slides; but a forward runner kicks the heel up behind and
// drives the knee high in front, and in reverse that reads as a film run the wrong way: the leg is flung out level
// behind the body, heel at hip height, and hangs there before it drops to the ground, and the body bounces a quarter
// of a metre at every step.
//
// A person running backward keeps the feet low and reaches back for the ground. So as the shared file is loaded, the
// swing of each leg in that clip is laid lower and shorter: the foot rises a hand's breadth above where it stands
// and no more, and what it travelled back beyond the place it lands is cut to under half. The body's bounce is
// taken down by a third. The time and the place each foot is on the ground are as they were, so the pace that keeps
// a planted foot still is unchanged. Thigh and shin are found again for each key from where the hip and the ankle
// now are (two bones, the knee kept bending the way it bent); the foot keeps its own tilt.

import * as THREE from 'three';
import { atKeys } from './clipRig';

/**
 * How the swing is laid down: `lift` is the most the ankle rises above where it stands, metres (a soft limit: low
 * lifts are kept, high ones flattened toward it); `back` the share kept of what the ankle travelled back beyond the
 * place it lands; `bounce` the share kept of the hips' rise and fall; `down` how near the ground the ball of the
 * foot is, metres, for the foot to count as standing.
 */
export const BACK_RUN = { lift: 0.16, back: 0.45, bounce: 0.65, down: 0.03 };

/** The clips laid down so: the run backward only. */
export const BACK_RUNS: ReadonlySet<string> = new Set(['run_back']);

const SIDES = ['l', 'r'] as const;

const done = new WeakSet<THREE.AnimationClip>();

/** The turn that takes the way `from` points to the way `to` points, by the shortest road. */
const swing = (from: THREE.Vector3, to: THREE.Vector3, into: THREE.Quaternion): THREE.Quaternion =>
  into.setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

/**
 * Lays the swing of the legs lower and shorter in one clip (see `BACK_RUN`), changing the clip where it is, and
 * hands it back. `rig` is the skeleton the clip was made on, standing as it was made. A clip already laid down, or
 * one that lacks a leg's keys, is left alone.
 */
export const runBackward = <T extends THREE.AnimationClip>(clip: T, rig: THREE.Object3D, by: typeof BACK_RUN = BACK_RUN): T => {
  if (done.has(clip)) return clip;
  const track = (name: string): THREE.KeyframeTrack | undefined => clip.tracks.find((t) => t.name === name);
  const bone = (name: string): THREE.Object3D | undefined => rig.getObjectByName(name);
  const pelvis = bone('pelvis'), travel = track('pelvis.position');
  const legs = SIDES.map((side) => ({
    thigh: bone(`thigh_${side}`), calf: bone(`calf_${side}`), foot: bone(`foot_${side}`), ball: bone(`ball_${side}`),
    thighKeys: track(`thigh_${side}.quaternion`), calfKeys: track(`calf_${side}.quaternion`), footKeys: track(`foot_${side}.quaternion`),
  }));
  if (!pelvis?.parent || !travel) return clip;
  for (const leg of legs) {
    if (!leg.thigh || !leg.calf || !leg.foot || !leg.ball || !leg.thighKeys || !leg.calfKeys || !leg.footKeys) return clip;
    // One key for each bone of the leg at each moment, or the leg cannot be found again key by key.
    if (leg.calfKeys.times.length !== leg.thighKeys.times.length || leg.footKeys.times.length !== leg.thighKeys.times.length) return clip;
    if (travel.times.length !== leg.thighKeys.times.length) return clip;
  }
  done.add(clip);

  const times = travel.times, count = times.length;
  const v = (): THREE.Vector3 => new THREE.Vector3(), q = (): THREE.Quaternion => new THREE.Quaternion();
  // Every key as the clip has it: where the hips, the knees, the ankles and the balls of the feet are, and how the
  // bones of the leg are turned, all in the world.
  const keys: Array<{ hips: THREE.Vector3; hipsTurn: THREE.Quaternion; legs: Array<{ hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; ball: number; thigh: THREE.Quaternion; calf: THREE.Quaternion; foot: THREE.Quaternion }> }> = [];
  atKeys(clip, rig, times, () => keys.push({
    hips: pelvis.getWorldPosition(v()), hipsTurn: pelvis.getWorldQuaternion(q()),
    legs: legs.map((leg) => ({
      hip: leg.thigh!.getWorldPosition(v()), knee: leg.calf!.getWorldPosition(v()), ankle: leg.foot!.getWorldPosition(v()), ball: leg.ball!.getWorldPosition(v()).y,
      thigh: leg.thigh!.getWorldQuaternion(q()), calf: leg.calf!.getWorldQuaternion(q()), foot: leg.foot!.getWorldQuaternion(q()),
    })),
  }));

  // The hips' mean height; and for each leg, the ground under the ball, the height the ankle stands at and the
  // place furthest back that it stands.
  const mean = keys.reduce((sum, k) => sum + k.hips.y, 0) / count;
  const under = q().copy(pelvis.parent.getWorldQuaternion(q())).invert();
  const upper = legs[0]!.calf!.position.length(), lower = legs[0]!.foot!.position.length();
  const shift = v(), target = v(), way = v(), pole = v(), knee = v(), hip = v(), turn = q(), thigh = q(), calf = q(), local = q();
  for (let s = 0; s < legs.length; s++) {
    const ground = Math.min(...keys.map((k) => k.legs[s]!.ball));
    const standing = keys.filter((k) => k.legs[s]!.ball < ground + by.down).map((k) => k.legs[s]!.ankle);
    if (!standing.length) continue;
    const stands = Math.max(...standing.map((a) => a.y)), lands = Math.min(...standing.map((a) => a.z));
    const leg = legs[s]!;
    for (let i = 0; i < count; i++) {
      const key = keys[i]!, was = key.legs[s]!;
      // The hips with less bounce: the hip joint goes up or down with them.
      shift.set(0, (mean + by.bounce * (key.hips.y - mean)) - key.hips.y, 0);
      hip.copy(was.hip).add(shift);
      target.copy(was.ankle);
      if (was.ball >= ground + by.down) {
        const rise = Math.max(0, target.y - stands);
        target.y = Math.min(target.y, stands) + by.lift * (1 - Math.exp(-rise / by.lift));
        if (target.z < lands) target.z = lands + (target.z - lands) * by.back;
      }
      // Two bones from the hip to the ankle: the knee on the side of that line it was on.
      way.copy(target).sub(hip);
      const reach = Math.min(way.length(), (upper + lower) * 0.998);
      way.normalize();
      target.copy(hip).addScaledVector(way, reach);
      const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
      const out = Math.sqrt(Math.max(0, upper * upper - along * along));
      pole.copy(was.knee).sub(was.hip);
      pole.addScaledVector(way, -pole.dot(way));
      if (pole.lengthSq() < 1e-10) pole.set(0, 0, 1).addScaledVector(way, -way.z);
      pole.normalize();
      knee.copy(hip).addScaledVector(way, along).addScaledVector(pole, out);
      // Each bone swung from where it pointed to where it now points, keeping its own twist.
      thigh.copy(swing(v().copy(was.knee).sub(was.hip), v().copy(knee).sub(hip), turn)).multiply(was.thigh);
      calf.copy(swing(v().copy(was.ankle).sub(was.knee), v().copy(target).sub(knee), turn)).multiply(was.calf);
      local.copy(key.hipsTurn).invert().multiply(thigh).normalize().toArray(leg.thighKeys!.values, i * 4);
      local.copy(thigh).invert().multiply(calf).normalize().toArray(leg.calfKeys!.values, i * 4);
      local.copy(calf).invert().multiply(was.foot).normalize().toArray(leg.footKeys!.values, i * 4);
    }
    // Neighbouring keys written the same way round, so the mixer turns the short way between them.
    for (const keysOf of [leg.thighKeys!, leg.calfKeys!, leg.footKeys!]) {
      const w = keysOf.values;
      for (let i = 4; i < w.length; i += 4) {
        if (w[i]! * w[i - 4]! + w[i + 1]! * w[i - 3]! + w[i + 2]! * w[i - 2]! + w[i + 3]! * w[i - 1]! >= 0) continue;
        for (let k = 0; k < 4; k++) w[i + k] = -w[i + k]!;
      }
    }
  }
  // The hips' own keys, with less bounce: the change is straight up in the world, written in what carries the hips.
  for (let i = 0; i < count; i++) {
    shift.set(0, (by.bounce - 1) * (keys[i]!.hips.y - mean), 0).applyQuaternion(under);
    travel.values[i * 3] = travel.values[i * 3]! + shift.x;
    travel.values[i * 3 + 1] = travel.values[i * 3 + 1]! + shift.y;
    travel.values[i * 3 + 2] = travel.values[i * 3 + 2]! + shift.z;
  }
  return clip;
};

/** Lays down the run backward of the shared file. */
export const runAllBackward = <T extends { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>(file: T): T => {
  for (const clip of file.animations) if (BACK_RUNS.has(clip.name)) runBackward(clip, file.scene);
  return file;
};
