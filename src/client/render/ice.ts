// Ice, as the frost spells grow it: clear six-sided crystal. Shared by the Frost Ring
// and by anything that is frozen in place, so all the ice in the game is one material.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A six-sided crystal standing on its base, one unit tall: a straight shaft under a pointed tip. */
export const crystalGeo = (): THREE.BufferGeometry => {
  const shaft = new THREE.CylinderGeometry(0.15, 0.185, 0.64, 6, 1).translate(0, 0.32, 0);
  const tip = new THREE.ConeGeometry(0.15, 0.36, 6, 1).translate(0, 0.82, 0);
  const geo = mergeGeometries([shaft.toNonIndexed(), tip.toNonIndexed()]);
  geo.computeVertexNormals();
  return geo;
};

/** Clear ice in flat facets: it mirrors the sky, and carries a little cold light of its own so it reads in shadow. */
export const iceMaterial = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color: 0xb4dcff,
  roughness: 0.1,
  metalness: 0.45,
  emissive: 0x2f8fe0,
  emissiveIntensity: 0.42,
  flatShading: true,
  transparent: true,
  opacity: 0.92,
});
