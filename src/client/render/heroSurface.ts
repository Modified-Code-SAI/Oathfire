// The heroes' surfaces up close. Each hero wears one painted picture, 2048 across, spread over the whole
// body: from across a yard it reads well, but near the eye the paint is smeared flat, and the gold of a
// templar's armour or the leather of a rogue's coat shows no more relief than a plastic toy. The picture
// itself carries the relief, though: engraving, rivets, stitching and folds are painted in as darker and
// lighter lines. Here it is read as a very shallow height, a few millimetres from its darkest to its
// lightest, so the low sun catches every ridge. The height is measured in metres on the body, not per dot
// on screen, so a hero far off, whose picture is read from its smaller, smoother copies, stays calm and
// does not glitter. The picture is also read sharply at a slant (anisotropic filtering).

import * as THREE from 'three';

/** How deep the painted relief is, in metres from the picture's black to its white; 0 for none. Shared by every hero. */
const relief = { value: 0 };

/** Sets how deep the painted relief on every hero is, in metres (see the look's `heroRelief`). */
export const setHeroRelief = (metres: number): void => {
  relief.value = metres;
};

/** How deep the relief is now, for tests and pictures. */
export const heroRelief = (): number => relief.value;

// After three has worked out the surface's facing: tip it by the slope of the painted height, as Mikkelsen's
// bump mapping does, but with the dot's true size on the body, so the slope is per metre.
const RELIEF = /* glsl */ `
#ifdef USE_MAP
if ( heroRelief > 0.0 ) {
	vec2 dx = dFdx( vMapUv ), dy = dFdy( vMapUv );
	const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );
	float h = dot( texture2D( map, vMapUv ).rgb, LUMA );
	float hx = ( dot( texture2D( map, vMapUv + dx ).rgb, LUMA ) - h ) * heroRelief;
	float hy = ( dot( texture2D( map, vMapUv + dy ).rgb, LUMA ) - h ) * heroRelief;
	vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );
	vec3 r1 = cross( py, normal ), r2 = cross( normal, px );
	float det = dot( px, r1 ) * faceDirection;
	normal = normalize( abs( det ) * normal - sign( det ) * ( hx * r1 + hy * r2 ) );
}
#endif
`;

/** Materials already given their relief: a model's own materials are shared by every copy of it. */
const dressed = new WeakSet<THREE.Material>();

/**
 * Gives a hero's material its painted relief and a sharp read of its picture. Keeps whatever else the
 * material already does to its shader, and does nothing to a material it has already dressed.
 */
export const heroSurface = (mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
  if (dressed.has(mat)) return mat;
  dressed.add(mat);
  if (mat.map) mat.map.anisotropy = 16;
  // Where pictures and tests can find the shared depth.
  mat.userData.heroRelief = relief;
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    if (!shader.fragmentShader.includes('#include <normal_fragment_maps>')) throw new Error('three has changed its standard shader; see heroSurface.ts');
    shader.uniforms.heroRelief = relief;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => '#include <common>\nuniform float heroRelief;')
      .replace('#include <normal_fragment_maps>', () => '#include <normal_fragment_maps>\n' + RELIEF);
  };
  return mat;
};
