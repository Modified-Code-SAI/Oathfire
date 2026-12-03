// Friends seen through walls. A team mate behind a wall, a house or a rise in the ground is shown as a faint
// outline in the team's colour, brightest at the body's edges, so it is always plain where the team is.
//
// Each body gets a twin of its mesh: the same shape (its lighter copy) and the same bones, so it moves with the
// body for nothing more than drawing it again. The twin is drawn after the world and before any hero, and only where something
// already drawn is nearer than the body (the depth test is "greater"). Where the body is in plain view the twin
// draws nothing, and the body itself is drawn over that spot afterwards anyway. Drawn before the heroes, the
// body's own arms and legs do not count as walls, so a friend in the open is never outlined over themselves.

import * as THREE from 'three';

/** Draw order: the world first (spell walls and marks go up to 2), then the outlines, then the heroes themselves. */
export const OUTLINE_ORDER = 3;
export const HERO_ORDER = 4;

/** How bright the outline is at the body's edge and across its middle, as shares of its full brightness. */
const EDGE = 1;
const MIDDLE = 0.12;

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vOutlineNormal;
varying vec3 vOutlineView;
void main() {
	#include <beginnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	vOutlineNormal = transformedNormal;
	vOutlineView = - mvPosition.xyz;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 outlineColor;
uniform float outlineStrength;
varying vec3 vOutlineNormal;
varying vec3 vOutlineView;
void main() {
	float facing = abs( dot( normalize( vOutlineNormal ), normalize( vOutlineView ) ) );
	float edge = pow( 1.0 - facing, 2.0 );
	gl_FragColor = vec4( outlineColor * outlineStrength * ( ${MIDDLE.toFixed(2)} + ${(EDGE - MIDDLE).toFixed(2)} * edge ), 1.0 );
}
`;

/** The settings one body's outline shares across all its pieces: its colour and how strong it is now. */
export interface Outline {
  color: { value: THREE.Color };
  strength: { value: number };
}

/** The outline's material, drawn only where the body is hidden, and added to what is behind it. */
export const outlineMaterial = (outline: Outline): THREE.ShaderMaterial => {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { outlineColor: outline.color, outlineStrength: outline.strength },
    blending: THREE.AdditiveBlending,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    // Kept with the solid things, so it is drawn between the world and the heroes (see OUTLINE_ORDER).
    transparent: false,
    fog: false,
  });
  mat.name = 'outline';
  return mat;
};

/**
 * Gives every shown skinned mesh of a body a twin that is its outline, and draws the body's own meshes after
 * the outlines. Returns the twins.
 */
export const addOutline = (root: THREE.Object3D, outline: Outline): THREE.SkinnedMesh[] => {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.visible && mesh.name !== 'outline') meshes.push(mesh);
  });
  const mat = meshes.length ? outlineMaterial(outline) : null;
  const twins: THREE.SkinnedMesh[] = [];
  for (const shown of meshes) {
    // An outline needs no fine detail: the body's lighter copy, on the same bones, draws it for a third of the work.
    const light = shown.parent?.getObjectByName(`${shown.name}_lod1`) as THREE.SkinnedMesh | undefined;
    const mesh = light?.isSkinnedMesh ? light : shown;
    const twin = new THREE.SkinnedMesh(mesh.geometry, mat!);
    twin.name = 'outline';
    twin.position.copy(mesh.position);
    twin.quaternion.copy(mesh.quaternion);
    twin.scale.copy(mesh.scale);
    twin.bind(mesh.skeleton, mesh.bindMatrix);
    twin.castShadow = false;
    twin.receiveShadow = false;
    twin.frustumCulled = false;
    twin.renderOrder = OUTLINE_ORDER;
    shown.parent!.add(twin);
    twins.push(twin);
  }
  orderHero(root);
  return twins;
};

/**
 * Draws everything of a hero's after the outlines: the body and whatever it holds. Things held are drawn
 * with the world otherwise, and an outline would then show on a sword held across its bearer's chest.
 * Call again once the hands are filled.
 */
export const orderHero = (root: THREE.Object3D): void => {
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh && node.name !== 'outline') node.renderOrder = HERO_ORDER;
  });
};
