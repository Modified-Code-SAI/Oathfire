// The shadow a body on bones casts.
//
// three draws the shadow of every plain mesh with one material of its own, and keeps one build of a material's
// shader in hand at a time. A body on bones needs another build than a thing that stands still, so with the two
// sharing the one material three went back to look the shader up each time one followed the other: a hero, then
// the weapon in its hand, then the next hero, sixteen times a frame in a full match. Bodies cast theirs with a
// material of their own, made just as three makes its own, so the shadows are the same.

import * as THREE from 'three';

const bodyDepth = new THREE.MeshDepthMaterial();

type Skin = THREE.Material & { map?: THREE.Texture | null; alphaMap?: THREE.Texture | null; displacementMap?: THREE.Texture | null };

/** Has a body on bones cast its shadow with the bodies' own material. A skin with holes cut in it is left to three, which shapes a shadow to it. */
export const castAsBody = (mesh: THREE.SkinnedMesh): void => {
  if (!mesh.isSkinnedMesh || Array.isArray(mesh.material)) return;
  const skin = mesh.material as Skin;
  if (skin.alphaTest > 0 || skin.alphaToCoverage || skin.alphaMap || skin.displacementMap) return;
  mesh.customDepthMaterial = bodyDepth;
};
