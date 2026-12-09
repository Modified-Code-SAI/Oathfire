import * as THREE from 'three';

// Armour that looks like metal. Each hero's own picture is one painted sheet, and every part of it was drawn
// as if it were cloth: the templar's gilded gauntlets come out as yellow plastic, the warrior's steel as grey
// felt. Held up in front of the eye, that is the first thing a player sees. This finds the metal parts of a
// sheet by their colour (gold by its hue, steel and silver by having next to no colour at all) and gives them
// what metal has: they mirror the sky and catch the sun in a small, bright glint, and their colour tints the
// light they mirror rather than being lit itself. Everything else on the sheet is left as it was.

/** How a hero's metal is told from the rest of its picture, and how it shines. */
export interface MetalKey {
  /** Gold and the like: hues from, to (0 to 1 round the colour wheel), and the least saturation that counts. */
  hue?: [number, number, number];
  /** Steel, iron and silver: the most saturation that counts, and the darkest and lightest that do. */
  grey?: [number, number, number];
  /** How rough the metal is: low is a mirror, high is beaten and dull. */
  rough: number;
  /** How much the painted colour is raised, since metal is paler than paint of the same look. */
  lift: number;
}

/**
 * The heroes whose armour and weapons have metal on them, on their arms in their own view and on their whole
 * body as others see it. The others are cloth, leather and skin. The cleric's
 * silver bracers are painted the same white as the cloth of the sleeves, so they cannot be told apart by colour
 * and are left as they are: a sleeve made a mirror catches the sun in a glare.
 */
export const HERO_METAL: Partial<Record<string, MetalKey>> = {
  // Gilded plate.
  templar: { hue: [0.085, 0.17, 0.42], rough: 0.36, lift: 1.15 },
  // Steel plate and rings, with red leather between.
  warrior: { grey: [0.2, 0.16, 0.92], rough: 0.36, lift: 1.7 },
  // Blackened iron, with purple cloth between.
  necromancer: { grey: [0.16, 0.1, 0.6], rough: 0.42, lift: 1.6 },
};

/**
 * Where the two bodies of a hero differ, by the name of the body's mesh. The cleric man wears steel plate from his
 * collar to his greaves, painted as grey as the warrior's. The woman wears silver plate from her shoulders to her
 * feet; her arms in her own view are white sleeves, so they have none.
 */
export const BODY_METAL: Partial<Record<string, MetalKey>> = {
  // Below his white hair and beard, so they stay as they are.
  cleric_male: { grey: [0.15, 0.14, 0.72], rough: 0.38, lift: 1.5 },
  // The pyromancer man's gilt and bronze plate, from his shoulders to his knees, over dark cloth and leather. His
  // red hair and beard lie below its hues, his skin and the brown leather below its saturation. The woman's orange
  // is leather, stitched and buckled, as her arms in her own view show close: she has none.
  pyromancer_male: { hue: [0.06, 0.15, 0.5], rough: 0.4, lift: 1.15 },
  // Her silver plate is darker than her white hair and hood, and greyer than its teal inlays and her teal cape.
  cleric_female: { grey: [0.14, 0.2, 0.78], rough: 0.36, lift: 1.9 },
};

/** Copper plate, browner than gilt: the whole of a gauntlet or vambrace painted in it, its dark straps left out. */
const COPPER: MetalKey = { hue: [0.03, 0.12, 0.45], rough: 0.42, lift: 1.15 };

/**
 * Where a hero's arms in their own view (`fp_<body>`) or their hands with fingers (`hands_<body>`) shine
 * otherwise than their hero's metal, by hero and file; null where they have none.
 */
export const ARMS_METAL: Partial<Record<string, MetalKey | null>> = {
  // The pyromancer man's gauntlets and vambraces are copper from the fingers to the elbow.
  'pyromancer/fp_male': COPPER,
  'pyromancer/hands_male': COPPER,
};

/** How a hero's arms or hands from a file shine: their own, if it differs from their hero's. */
export const armsMetalOf = (hero: string, file: string): MetalKey | undefined => {
  const own = ARMS_METAL[`${hero}/${file}`];
  return own === undefined ? HERO_METAL[hero] : (own ?? undefined);
};

/** How a body's metal is told and shines: its own, if it differs from its hero's. */
export const metalOf = (hero: string | undefined, mesh: string): MetalKey | undefined =>
  BODY_METAL[mesh.replace(/_lod1$/, '')] ?? (hero ? HERO_METAL[hero] : undefined);

const FRAGMENT_HEAD = /* glsl */ `
uniform vec4 metalHue;
uniform vec4 metalGrey;
uniform vec2 metalShine;
float gMetal = 0.0;
vec3 metalHsv( vec3 c ) {
	vec4 k = vec4( 0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0 );
	vec4 p = mix( vec4( c.bg, k.wz ), vec4( c.gb, k.xy ), step( c.b, c.g ) );
	vec4 q = mix( vec4( p.xyw, c.r ), vec4( c.r, p.yzx ), step( p.x, c.r ) );
	float d = q.x - min( q.w, q.y );
	return vec3( abs( q.z + ( q.w - q.y ) / ( 6.0 * d + 1e-5 ) ), d / ( q.x + 1e-5 ), q.x );
}
// Fine unevenness over a metal face, from the place in the picture: hammered and worn, not cast in one piece.
float metalGrain( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	float a = fract( sin( dot( i, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
	float b = fract( sin( dot( i + vec2( 1.0, 0.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
	float c = fract( sin( dot( i + vec2( 0.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
	float d = fract( sin( dot( i + vec2( 1.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
	return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}
float metalShare( vec3 linear ) {
	// The picture as it was painted, before its colours were made linear for the light.
	vec3 hsv = metalHsv( pow( max( linear, 0.0 ), vec3( 1.0 / 2.2 ) ) );
	float gilt = smoothstep( metalHue.x - 0.02, metalHue.x + 0.01, hsv.x ) * ( 1.0 - smoothstep( metalHue.y - 0.01, metalHue.y + 0.02, hsv.x ) )
		* smoothstep( metalHue.z - 0.08, metalHue.z + 0.04, hsv.y ) * smoothstep( 0.15, 0.3, hsv.z ) * metalHue.w;
	float plain = ( 1.0 - smoothstep( metalGrey.x - 0.04, metalGrey.x + 0.04, hsv.y ) )
		* smoothstep( metalGrey.y - 0.05, metalGrey.y + 0.05, hsv.z ) * ( 1.0 - smoothstep( metalGrey.z - 0.05, metalGrey.z + 0.05, hsv.z ) ) * metalGrey.w;
	return max( gilt, plain );
}
`;

/**
 * Makes the metal parts of a hero's picture shine as metal, on top of whatever the material already does
 * when it is built (such as the close grain of a weapon).
 */
export const shineMetal = (mat: THREE.MeshStandardMaterial, key: MetalKey): void => {
  // Both arms can wear one material: it is made to shine once.
  if (mat.userData.metal) return;
  mat.userData.metal = true;
  const uniforms = {
    metalHue: { value: key.hue ? new THREE.Vector4(...key.hue, 1) : new THREE.Vector4(0, 0, 1, 0) },
    metalGrey: { value: key.grey ? new THREE.Vector4(...key.grey, 1) : new THREE.Vector4(0, 0, 0, 0) },
    metalShine: { value: new THREE.Vector2(key.rough, key.lift) },
  };
  const before = mat.onBeforeCompile;
  const beforeKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      // Told from the picture itself, before anything else changes its colour.
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
	gMetal = metalShare( diffuseColor.rgb );
	diffuseColor.rgb = mix( diffuseColor.rgb, min( diffuseColor.rgb * metalShine.y, vec3( 1.0 ) ), gMetal );`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
	{
		float uneven = 0.0;
		#ifdef USE_MAP
			uneven = metalGrain( vMapUv * 420.0 ) * 0.6 + metalGrain( vMapUv * 97.0 ) * 0.4 - 0.5;
		#endif
		roughnessFactor = mix( roughnessFactor, metalShine.x * ( 1.0 + uneven * 0.5 ), gMetal );
	}`)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `#include <metalnessmap_fragment>
	// Not wholly: a little of the paint still takes the light, so a part that mirrors only a dark corner
	// of the sky is never black.
	metalnessFactor = mix( metalnessFactor, 0.88, gMetal );`);
  };
  mat.customProgramCacheKey = () => `${beforeKey()}-metal`;
  mat.needsUpdate = true;
};
