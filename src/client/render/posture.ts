// Standing tall. The shared clips (`heroes/shared/anims.glb`) stoop: standing at rest the chest is curled 17 degrees
// forward of how the body was made and the face looks 13 degrees down at the ground; at a run the chest is bent 40
// degrees over and the eyes are on the ground a few steps ahead. On a slight body that reads as readiness. On the
// heroes, broad and heavy in the shoulder, it reads as a hunched back and a hanging head, from every side.
//
// So each clip is straightened once, as the shared file is loaded: the bones of the back, the neck and the head are
// turned back about their own side-to-side line by a fixed angle on every key (`UPRIGHT`), which keeps all of the
// clip's own movement (the breath, the twist of a run, a cast's reach) and takes out only the stoop it is laid over.
// Each hero's own way of standing (idleLife.ts `BEARING`) and the look up or down (rig.ts `turnUpper`) still lie on top.

import type * as THREE from 'three';

/** The bones a clip can be straightened at, from the waist up. */
export type BackBone = 'spine_01' | 'spine_02' | 'spine_03' | 'neck_01' | 'Head';

/** Degrees each bone is turned back, about its own side-to-side line. A bone turned back carries all above it back too. */
export type Upright = Partial<Record<BackBone, number>>;

/**
 * How far each clip is straightened. The chest's stoop is the sum of the three back bones' turns; the head's is that
 * plus the neck's and its own. Clips that are not named are left as they are: a fall, a jump, a landing, a blow taken
 * and a death are bent on purpose.
 */
export const UPRIGHT: Readonly<Record<string, Upright>> = {
  // Standing: the chest from 17 degrees forward to 5, the face from 13 down to level.
  idle: { spine_02: 4, spine_03: 8, Head: 2 },
  spell_ready: { spine_02: 4, spine_03: 7, Head: 6 },
  cast_primary: { spine_02: 3, spine_03: 6, Head: 6 },
  victory: { spine_02: 4, spine_03: 9, Head: 11 },
  dance: { spine_03: 3, Head: 8 },
  // Walking: from 18 forward to 8.
  walk: { spine_02: 4, spine_03: 6, Head: 4 },
  // Running: the chest from 40 degrees over to 23, still leaning into it, and the eyes up off the ground.
  run_fwd: { spine_01: 3, spine_02: 6, spine_03: 8, Head: 2 },
  run_back: { spine_01: 3, spine_02: 6, spine_03: 8, Head: 2 },
  strafe_l: { spine_01: 3, spine_02: 6, spine_03: 8, Head: 2 },
  strafe_r: { spine_01: 3, spine_02: 6, spine_03: 8, Head: 2 },
  sprint: { spine_02: 4, spine_03: 6, Head: 6 },
  // Blows and big casts keep their lean, but look at what they strike rather than at the ground.
  cast_ability: { spine_03: 5, Head: 14 },
  cast_ult: { spine_03: 5, Head: 12 },
};

const done = new WeakSet<THREE.AnimationClip>();

/**
 * Straightens one clip by `by` (its own entry in `UPRIGHT` if none is given), changing it where it is, and hands it
 * back. A clip already straightened is left alone, so the shared file may be passed through here any number of times.
 */
export const standTall = <T extends THREE.AnimationClip>(clip: T, by: Upright | undefined = UPRIGHT[clip.name]): T => {
  if (!by || done.has(clip)) return clip;
  done.add(clip);
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    if (track.name.slice(dot + 1) !== 'quaternion') continue;
    const degrees = by[track.name.slice(0, dot) as BackBone];
    if (!degrees) continue;
    // Turning about the side-to-side line by a positive angle tips the top of a bone forward; back is the other way.
    const half = (-degrees * Math.PI) / 360;
    const rx = Math.sin(half), rw = Math.cos(half);
    const v = track.values;
    for (let i = 0; i + 3 < v.length; i += 4) {
      const x = v[i]!, y = v[i + 1]!, z = v[i + 2]!, w = v[i + 3]!;
      // The key's own turn first, then the turn back about the bone's own x: q * (rx, 0, 0, rw).
      v[i] = w * rx + x * rw;
      v[i + 1] = y * rw + z * rx;
      v[i + 2] = z * rw - y * rx;
      v[i + 3] = w * rw - x * rx;
    }
  }
  return clip;
};

/** Straightens every clip of the shared file that `UPRIGHT` names. */
export const standAllTall = <T extends { animations: THREE.AnimationClip[] }>(file: T): T => {
  for (const clip of file.animations) standTall(clip);
  return file;
};
