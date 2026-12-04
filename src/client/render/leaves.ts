// Leaves coming down from the trees. At golden hour in early autumn a leaf now and then lets go of a
// turned tree and rocks its way down, and where the low sun catches it, or shines through it, it lights
// up like a spark of the tree's own colour. A few of them make the trees feel alive and the air feel still.
//
// Each tree gives a handful of leaves, many more from a tree that has turned. A leaf lets go from the lower
// edge of its crown, falls rocking from side to side and turning over, is carried a little on the breeze
// the far clouds drift on, and is gone as it reaches the ground; after a while another lets go. All of it is
// worked out by the graphics card from the clock: nothing is done per leaf each frame. A leaf is lit as a
// thin leaf is, by the sun on whichever side faces it, glowing when the sun is behind it, and it reads the
// sun's shadow, so a leaf falling in the shade of its tree stays dim until it drifts into the light.

import * as THREE from 'three';
import { hazeUniforms } from './haze';
import { realGlobals } from './real';

/** The most leaves one tree has on the go: a tree that has turned uses them all, a green one a few. */
export const LEAVES_TURNED = 24;
export const LEAVES_GREEN = 6;
/** A leaf's half width and half length, in metres. */
const HALF = [0.05, 0.07] as const;
/** The breeze, in metres a second: the way the far clouds drift, much slower down here. */
const BREEZE = new THREE.Vector2(4.2, 1.6).normalize().multiplyScalar(0.35);
/** Leaves further than this from the eye, in metres, are not drawn: too small to see. */
const FAR = 48;
/** A leaf is never drawn smaller than this many dots across; a smaller one is dimmed instead. */
const MIN_DOTS = 2.5;

/** One tree's crown: its middle, its half sizes, the ground under it, and whether it has turned for autumn. */
export interface LeafTree {
  centre: THREE.Vector3;
  radii: THREE.Vector3;
  ground: number;
  turned: boolean;
}

/** The colours of fallen leaves (linear): reds, oranges and golds from a turned tree, yellowing greens from the rest. */
const TURNED = [0xd0661c, 0xb8401a, 0xe0a030, 0xc8822a].map((c) => new THREE.Color(c));
const GREEN = [0xa8a83a, 0x8c9a34, 0xb89a40].map((c) => new THREE.Color(c));

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
attribute vec2 corner;
attribute vec4 crown;
attribute vec4 seed;
attribute vec3 leafColor;
uniform float leafTime;
uniform float leafPixels;
uniform vec3 leafSun;
varying vec2 vCorner;
varying vec3 vLeafColor;
varying float vLeaf;
varying float vSunSide;
varying float vThrough;
void main() {
	// How long this leaf's turn lasts, and how far into it the clock is.
	float period = 7.0 + 6.0 * seed.y;
	float t = mod( leafTime + seed.x * period, period );
	// It lets go from the lower edge of the crown.
	float a = seed.z * 6.2832;
	vec3 rim = vec3( cos( a ) * 0.8, - 0.45 + 0.35 * seed.w, sin( a ) * 0.8 );
	vec3 start = position + rim * crown.xyz;
	float fall = 0.65 + 0.35 * fract( seed.y * 7.13 );
	float flight = max( start.y - crown.w, 0.5 ) / fall;
	float s = min( t, flight );
	// It rocks from side to side as it falls, rising a little at each end of the swing, and turns as it goes.
	float rock = 2.2 + 1.2 * fract( seed.w * 5.7 );
	vec3 swing = normalize( vec3( - rim.z, 0.0, rim.x ) + 0.001 );
	vec2 breeze = vec2( ${BREEZE.x.toFixed(4)}, ${BREEZE.y.toFixed(4)} );
	vec3 at = start + vec3( breeze.x * s, - fall * s, breeze.y * s )
		+ swing * sin( s * rock + seed.x * 6.2832 ) * 0.38
		+ vec3( 0.0, 0.1 * cos( 2.0 * ( s * rock + seed.x * 6.2832 ) ), 0.0 );
	float turn = s * ( 1.6 + 1.8 * fract( seed.z * 3.1 ) ) + seed.w * 6.2832;
	float tip = sin( s * rock + seed.x * 6.2832 ) * 0.9;
	vec3 normal = normalize( vec3( sin( turn ) * 0.7 + swing.x * tip, 1.0, cos( turn * 0.8 ) * 0.7 + swing.z * tip ) );
	vec3 along = normalize( cross( normal, vec3( cos( turn * 1.3 ), 0.0, sin( turn * 1.3 ) ) ) );
	vec3 across = cross( normal, along );
	// Seen as it lets go and while it falls; gone at the ground, and gone far from the eye.
	float seen = smoothstep( 0.0, 0.5, t ) * ( 1.0 - smoothstep( flight - 0.35, flight, t ) );
	float far = length( at - cameraPosition );
	seen *= 1.0 - smoothstep( ${(FAR - 8).toFixed(1)}, ${FAR.toFixed(1)}, far );
	// Drawn no smaller than a couple of dots, and dimmed instead, so a far leaf does not glitter.
	float dots = ${(2 * HALF[1]).toFixed(3)} * leafPixels / max( far, 0.1 );
	float grow = max( 1.0, ${MIN_DOTS.toFixed(1)} / dots );
	vLeaf = seen * min( 1.0, dots / ${MIN_DOTS.toFixed(1)} );
	vec3 here = vLeaf > 0.002 ? at + ( across * corner.x * ${HALF[0].toFixed(3)} + along * corner.y * ${HALF[1].toFixed(3)} ) * grow : position;
	vec4 worldPosition = vec4( here, 1.0 );
	vec4 mvPosition = viewMatrix * worldPosition;
	gl_Position = projectionMatrix * mvPosition;
	vCorner = corner;
	vLeafColor = leafColor;
	// Lit on whichever side faces the sun; seen from the other side, the light comes through it.
	float sunSide = dot( normal, leafSun );
	float eyeSide = dot( normal, cameraPosition - at );
	vSunSide = abs( sunSide );
	vThrough = sunSide * eyeSide < 0.0 ? 1.0 : 0.0;
	#include <shadowmap_vertex>
	#include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 leafLight;
uniform vec3 leafSky;
varying vec2 vCorner;
varying vec3 vLeafColor;
varying float vLeaf;
varying float vSunSide;
varying float vThrough;
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
#include <fog_pars_fragment>
void main() {
	if ( vLeaf < 0.002 ) discard;
	// A leaf's outline: pointed at the tip, round at the base, on a short stalk.
	float y = vCorner.y;
	float wide = 0.78 * sqrt( max( 0.0, 1.0 - y * y ) ) * ( 1.0 - 0.3 * y );
	float stalk = step( y, - 0.8 ) * step( abs( vCorner.x ), 0.06 );
	float body = max( smoothstep( wide, wide - 0.18, abs( vCorner.x ) ), stalk );
	if ( body < 0.01 ) discard;
	// A darker rib down the middle.
	float rib = 1.0 - 0.25 * ( 1.0 - smoothstep( 0.0, 0.08, abs( vCorner.x ) ) );
	// Light on its face, or coming through it, warmer and deeper in colour.
	vec3 sun = leafLight * getShadowMask() * vSunSide;
	vec3 lit = vThrough > 0.5 ? sun * 0.85 : sun;
	gl_FragColor = vec4( vLeafColor * rib * ( leafSky + lit ), body * vLeaf );
	#include <fog_fragment>
}
`;

export interface Leaves {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  /** Draws only this share of the leaves, 0 to 1: how many fall (the look) times how many lower quality keeps. */
  thin(share: number): void;
}

/**
 * Leaves falling from `trees`, lit by `sun` from `sunWay` and by the sky's light `sky` (linear, on a white
 * wall). `amount` is the share of the most leaves a tree can have on the go that are used, 0 to 1.
 */
export const makeLeaves = (trees: readonly LeafTree[], sun: THREE.DirectionalLight, sunWay: THREE.Vector3, sky: THREE.Color, amount: number, seed = 13): Leaves => {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  // The leaves are laid out first, second, third of every tree in turn, so drawing only the first part
  // of the list draws fewer leaves from every tree rather than all of them from some trees.
  // Each leaf's place is how far down its own tree's list it is, so a tree with fewer leaves still keeps its share.
  const order: { tree: LeafTree; rank: number }[] = [];
  for (const tree of trees) {
    const most = tree.turned ? LEAVES_TURNED : LEAVES_GREEN;
    for (let k = 0; k < most; k++) order.push({ tree, rank: k / most });
  }
  order.sort((p, q) => p.rank - q.rank);
  const count = order.length;
  const position = new Float32Array(count * 12);
  const corner = new Float32Array(count * 8);
  const crown = new Float32Array(count * 16);
  const seeds = new Float32Array(count * 16);
  const colors = new Float32Array(count * 12);
  const index = new (count * 4 > 65535 ? Uint32Array : Uint16Array)(count * 6);
  const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
  const ranks = order.map((o) => o.rank);
  order.forEach(({ tree }, n) => {
    const own = [rand(), rand(), rand(), rand()];
    const palette = tree.turned ? TURNED : GREEN;
    const c = palette[Math.floor(rand() * palette.length)]!.clone().multiplyScalar(0.85 + 0.3 * rand());
    for (let k = 0; k < 4; k++) {
      const v = n * 4 + k;
      position.set([tree.centre.x, tree.centre.y, tree.centre.z], v * 3);
      corner.set([CORNERS[k * 2]!, CORNERS[k * 2 + 1]!], v * 2);
      crown.set([tree.radii.x, tree.radii.y, tree.radii.z, tree.ground], v * 4);
      seeds.set(own, v * 4);
      colors.set([c.r, c.g, c.b], v * 3);
    }
    index.set([0, 1, 2, 0, 2, 3].map((i) => n * 4 + i), n * 6);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('crown', new THREE.BufferAttribute(crown, 4));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('leafColor', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      ...THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]),
      ...hazeUniforms(),
      leafLight: { value: new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity / Math.PI) },
      leafSky: { value: sky.clone() },
      leafSun: { value: sunWay.clone().normalize() },
      leafPixels: { value: 800 },
    },
    lights: true,
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // The clock is the one every swaying leaf and cloth already reads.
  material.uniforms.leafTime = realGlobals.time;
  material.name = 'leaves';
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'leaves';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  // With the smoke, after the world and the heroes and before the effects of a fight.
  mesh.renderOrder = 9;
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    // Dots across a metre seen a metre away, for this screen and this camera.
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 70;
    renderer.getDrawingBufferSize(size);
    const target = renderer.getRenderTarget();
    const high = target ? target.height : size.y;
    material.uniforms.leafPixels!.value = high / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  };
  const used = Math.min(1, Math.max(0, amount));
  const thin = (share: number): void => {
    const keep = used * Math.min(1, Math.max(0, share));
    // Every leaf whose place in its own tree's list is below the share kept: a whole first part of the list.
    let n = 0;
    while (n < count && ranks[n]! < keep - 1e-9) n++;
    geo.setDrawRange(0, n * 6);
    mesh.visible = n > 0;
  };
  thin(1);
  return { mesh, material, thin };
};
