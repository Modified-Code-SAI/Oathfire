// Shaders, once built, are kept for good.
//
// Three builds one shader program for each kind of material it is asked to draw, and lets the program go as soon
// as the last material using it is thrown away. The effects make a material for each flash, ring and spark and
// throw it away when it fades, so a kind of effect that comes only now and then had its program let go between
// one use and the next, and built again in the middle of play: 12 to 27 times a match, a stall of 2 to 4 ms each
// on a laptop's card (14 ms the first time). The warming up of effects at the start (`Effects.prewarm`) was lost
// the same way, the moment the warm-up's effects faded.
//
// A program is let go when its count of users comes down to nothing. Counting one more user for each, the
// first time it is seen, keeps every program the game has ever drawn with. There are about eighty of them, a
// little memory on the graphics card each; the kinds of material are few, however many materials are made.
//
// One trap: a ShaderMaterial's program is told apart by numbers three gives its code, and three gives the same code
// a new number once every material using it has been thrown away. A ShaderMaterial made anew each match and thrown
// away at its end therefore has a new program built at every match start, and kept for good here: two more programs
// each match from the gate wards until they were made once and kept (`wards.ts`). Make such materials once.
//
// Kept is not yet built: whatever arrives after loading (a hero's body, what they carry, the hands, a beast's
// shape) has its shaders built ahead with `warmShaders` before it is put in the world, side by side and away from
// the frame, instead of by the first frame that draws it.

import type * as THREE from 'three';

/** The part of a three program this needs: how many materials use it. */
interface Counted {
  usedTimes: number;
}

/** Returns a function to call after drawing, which keeps every program built since it was last called. */
export const keepShaders = (renderer: Pick<THREE.WebGLRenderer, 'info'>): (() => void) => {
  const kept = new WeakSet<object>();
  let seen = 0;
  let last: object | undefined;
  return () => {
    const programs = renderer.info.programs as Counted[] | null;
    if (!programs) return;
    // Nothing new since the last call: the same number of programs, ending in the same one.
    if (programs.length === seen && programs[programs.length - 1] === last) return;
    for (const program of programs) {
      if (kept.has(program)) continue;
      kept.add(program);
      program.usedTimes++;
    }
    seen = programs.length;
    last = programs[programs.length - 1];
  };
};

let warmer: ((object: THREE.Object3D, inView: boolean) => Promise<void>) | null = null;

/** Called by the game's renderer, which is what builds shaders ahead (`GameRenderer.warm`). */
export const setWarmer = (warm: typeof warmer): void => {
  warmer = warm;
};

/**
 * Builds the shaders of something before it is first drawn, so the frame it first shows in is not held up while
 * the graphics card builds them one at a time: a hero's body, what they carry, the hands in front of the eye
 * (`inView`). Await it before putting the thing in the world. Settles at once where there is nothing to build it
 * with, and never fails.
 */
export const warmShaders = (object: THREE.Object3D, inView = false): Promise<void> =>
  warmer ? warmer(object, inView).catch(() => undefined) : Promise.resolve();
