// The river under Vowbridge. It was a tiled sheet of ripples over a teal colour, lit like painted stone, and
// it read as a swimming pool. Real water has almost no colour of its own where it is deep: what shows is
// what it mirrors, the evening sky and the mountains, broken by the ripples. Here the water's own colour is
// kept dark, and it mirrors a picture of the sky and the far land made once from the middle of the river
// when its world is put up (the town is too near to mirror from one place, so it is left out). The ripples
// are two layers of the one picture, of different sizes, turned and drifting apart, so the repeat cannot be
// found, and they settle with distance, so far water is calm and mirrors the mountains nearly whole.

import * as THREE from 'three';

/** How the river is drawn: how rough its ripples are near the eye, how far off they have settled to half,
 * in metres, and how blurred its mirror is (the surface's roughness). */
export interface WaterLook {
  ripple: number;
  calm: number;
  blur: number;
}

/** The sizes of the two layers of ripples, in metres across one picture. */
const BIG = 41;
const SMALL = 17.3;

const VERTEX_PARS = /* glsl */ `
varying vec3 vWaterAt;
`;

const VERTEX = /* glsl */ `
vWaterAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec4 waterDrift;
uniform vec2 waterShape;
varying vec3 vWaterAt;
`;

// After three has read the ripple picture: the surface is tilted by both layers instead, settled with distance.
const FRAGMENT = /* glsl */ `
{
	vec2 p = vWaterAt.xz;
	vec2 big = texture2D( normalMap, p * ${(1 / BIG).toFixed(6)} + waterDrift.xy ).xy * 2.0 - 1.0;
	vec2 small = texture2D( normalMap, vec2( p.y, - p.x ) * ${(1 / SMALL).toFixed(6)} + waterDrift.zw ).yx * 2.0 - 1.0;
	float far = distance( vWaterAt, cameraPosition );
	vec2 slope = ( big * 0.55 + small * 0.35 ) * waterShape.x / ( 1.0 + far / waterShape.y );
	normal = normalize( ( viewMatrix * vec4( normalize( vec3( - slope.x, 1.0, - slope.y ) ), 0.0 ) ).xyz );
}
`;

/** The river's material, mirroring nothing until `mirrorWater` gives it its picture of the sky and the far land. */
export const waterMaterial = (ripples: THREE.Texture, look: WaterLook): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x22443f, roughness: look.blur, metalness: 0, normalMap: ripples });
  const uniforms = {
    waterDrift: { value: new THREE.Vector4() },
    waterShape: { value: new THREE.Vector2(look.ripple, look.calm) },
  };
  mat.onBeforeCompile = (shader) => {
    if (!shader.vertexShader.includes('#include <begin_vertex>') || !shader.fragmentShader.includes('#include <normal_fragment_maps>')) {
      throw new Error('three has changed its standard shader; see water.ts');
    }
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', () => '#include <common>\n' + VERTEX_PARS)
      .replace('#include <begin_vertex>', () => '#include <begin_vertex>\n' + VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => '#include <common>\n' + FRAGMENT_PARS)
      .replace('#include <normal_fragment_maps>', () => '#include <normal_fragment_maps>\n' + FRAGMENT);
  };
  mat.customProgramCacheKey = () => 'river';
  mat.userData.water = uniforms;
  mat.name = 'river';
  return mat;
};

/** Moves the ripples on: the big ones with the stream, the small ones across it a little. */
export const driftWater = (mat: THREE.MeshStandardMaterial, time: number): void => {
  (mat.userData.water as { waterDrift: { value: THREE.Vector4 } }).waterDrift.value.set(time * 0.012, time * 0.002, time * -0.004, time * 0.017);
};

/**
 * Gives the river its mirror: a picture of the sky and the far land, seen from the middle of the river just
 * above it. It is made once, and only when the sky's picture has come in.
 */
export const mirrorWater = (renderer: THREE.WebGLRenderer, mat: THREE.MeshStandardMaterial, seen: THREE.Object3D[], level: number, brightness: number): void => {
  const around = new THREE.Scene();
  for (const thing of seen) around.add(thing);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(around, 0, 0.5, 2000, { size: 256, position: new THREE.Vector3(0, level + 0.5, 0) });
  generator.dispose();
  mat.envMap = target.texture;
  mat.envMapIntensity = brightness;
  mat.needsUpdate = true;
};
