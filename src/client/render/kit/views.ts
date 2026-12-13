// What the parts of the heroes' effects share besides the brush: what they are told of the game around them,
// what a hero's file answers to, and a few small things more than one of them uses.

import * as THREE from 'three';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import { type Body, hasPbrMaps, sharpenMaps } from '../heroModel';

/** What the effects need to know from the game around them. */
export interface KitFxHost {
  /** Where a shot leaves a unit's weapon. False if that is not known, and the eye should be used. */
  muzzle(unit: number, out: THREE.Vector3): boolean;
  /** The player's own unit. */
  me(): Unit;
  /** Optional radial screen-space shockwave pulse anchored at `worldPos` (gated by player settings). */
  shock?(strength: number, worldPos: THREE.Vector3): void;
  /** Which body (male or female) a hero unit wears, if known, so thrown weapons and planted shields match. */
  bodyOf?(unit: number): Body | undefined;
}

export const FADE = 0.35;

/**
 * How thin a line of lightning is drawn at a given distance from the player's own hand. A line that leaves the
 * hand begins an arm's length from the eye, where its true width would fill the middle of the view.
 */
export const nearThin = (distance: number): number => Math.min(1, 0.1 + distance / 7);

/**
 * Paints a planted shield with a copy of its own paint, so that it can thin when seen from close by, and its
 * shaded back is lifted a little (unless it already carries embedded PBR/emissive maps). Returns the copies.
 */
export const plantedPaint = (prop: THREE.Object3D): THREE.MeshStandardMaterial[] => {
  const paints: THREE.MeshStandardMaterial[] = [];
  prop.traverse((node) => {
    const part = node as THREE.Mesh;
    if (!part.isMesh) return;
    part.castShadow = true;
    const paint = (part.material as THREE.MeshStandardMaterial).clone();
    paint.transparent = true;
    if (hasPbrMaps(paint)) {
      sharpenMaps(paint);
    } else if (!paint.emissiveMap) {
      paint.emissive.set(0xffffff);
      paint.emissiveMap = paint.map;
      paint.emissiveIntensity = 0.18;
    }
    part.material = paint;
    paints.push(paint);
  });
  return paints;
};

/** A hero's own effects, as the switch asks for them: each answers true when the ability was theirs to draw. */
export interface HeroFx {
  cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, unit: Unit, feet: THREE.Vector3, chest: THREE.Vector3): boolean;
  burst?(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView, p: THREE.Vector3, unit: Unit | undefined): boolean;
}
