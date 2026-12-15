// The heroes' surfaces up close. Each hero wears one painted picture, 2048 across, spread over the whole
// body: from across a yard it reads well, but near the eye the paint is smeared flat, and the gold of a
// templar's armour or the leather of a rogue's coat shows no more relief than a plastic toy. The picture
// itself carries the relief, though: engraving, rivets, stitching and folds are painted in as darker and
// lighter lines. Here it is read as a very shallow height, a few millimetres from its darkest to its
// lightest, so the low sun catches every ridge. The height is measured in metres on the body, not per dot
// on screen, so a hero far off, whose picture is read from its smaller, smoother copies, stays calm and
// does not glitter. The picture is also read sharply at a slant (anisotropic filtering).
//
// The darkest paint is raised too. Several heroes are painted so dark (the warrior's plate, the rogue's leather,
// most boots) that those parts gave back under a hundredth of the light and stood as black patches whatever the sun
// did. The colour read from the picture is brought up there, the darkest plate the most and the black gaps between
// plates hardly at all, so the shape shows and the plates keep their edges.

import * as THREE from 'three';

/** How deep the painted relief is, in metres from the picture's black to its white; 0 for none. Shared by every hero. */
const relief = { value: 0 };

/** Sets how deep the painted relief on every hero is, in metres (see the look's `heroRelief`). */
export const setHeroRelief = (metres: number): void => {
  relief.value = metres;
};

/**
 * How far the darkest paint is raised, as light given back (linear, 0 to 1): `x` is the most that is added, `y` the
 * brightness from which paint is left alone, and `z` the brightness below which less and less is added, so that the
 * painted gaps between plates stay the darkest thing on a body. 0 in `x` for none. Shared by every hero.
 */
const darks = { value: new THREE.Vector3(0, 0.3, 0.004) };

/**
 * Sets how far the heroes' darkest paint is raised (see the look's `heroDarks`): by up to `most`, nothing from `knee`
 * up, and less below `toe`. `most` is held under half of `knee`, so that darker paint never comes out the lighter.
 */
export const setHeroDarks = (most: number, knee = 0.3, toe = 0.004): void => {
  darks.value.set(Math.max(0, Math.min(most, knee * 0.45)), knee, Math.max(1e-5, toe));
};

/** How far the darkest paint is raised now, for tests and pictures: [most, knee, toe]. */
export const heroDarks = (): [number, number, number] => [darks.value.x, darks.value.y, darks.value.z];

/**
 * What paint giving back `light` (linear, 0 to 1) gives back once raised by `most`, `knee` and `toe`: the same sum
 * the shader does, for tests and for choosing the numbers.
 */
export const raisedDark = (light: number, most: number, knee: number, toe: number): number => {
  const t = 1 - Math.min(light / knee, 1);
  return light + most * t * t * (light / (light + toe));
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
	if ( abs( det ) > 1e-10 ) normal = normalize( abs( det ) * normal - sign( det ) * ( hx * r1 + hy * r2 ) );
}
#endif
`;

// As the picture's colour is read: paint darker than `heroDarks.y` is raised, the darkest plates the most and the
// black of the gaps between them hardly at all. The paint keeps its hue up to six times its own brightness; what is
// raised beyond that comes up as grey, as black steel and black leather do in the light.
const DARKS = /* glsl */ `
#ifdef USE_MAP
if ( heroDarks.x > 0.0 ) {
	float heroL = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
	float heroT = 1.0 - min( heroL / heroDarks.y, 1.0 );
	float heroUp = heroL + heroDarks.x * heroT * heroT * ( heroL / ( heroL + heroDarks.z ) );
	float heroK = min( heroUp / max( heroL, 1e-5 ), 6.0 );
	diffuseColor.rgb = diffuseColor.rgb * heroK + vec3( heroUp - heroL * heroK );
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
    shader.uniforms.heroDarks = darks;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => '#include <common>\nuniform float heroRelief;\nuniform vec3 heroDarks;')
      .replace('#include <map_fragment>', () => '#include <map_fragment>\n' + DARKS)
      .replace('#include <normal_fragment_maps>', () => '#include <normal_fragment_maps>\n' + RELIEF);
  };
  return mat;
};

/**
 * A copy of a hero's material for one hero alone, dressed as the one it is made from: three copies neither what a
 * material does to its shader nor the name that shader is kept under.
 */
export const ownSurface = <M extends THREE.Material>(mat: M): M => {
  const own = mat.clone();
  own.onBeforeCompile = mat.onBeforeCompile;
  own.customProgramCacheKey = mat.customProgramCacheKey;
  if (dressed.has(mat)) {
    dressed.add(own);
    own.userData.heroRelief = relief;
  }
  return own;
};
