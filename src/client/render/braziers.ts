// Fire bowls that look made. Every fire on the maps burned in a plain cone of dark iron with a flat top, and
// the shrine's great bowl, an empty black dish whenever its fire was out, sat in the middle of every map.
//
// A bowl is now turned on a lathe, as a smith would raise one: a foot ring, a narrow stem with a knop on it,
// a round belly with a rib round it, and a lip rolled over at the top. It is hollow, and its fire lies a few
// centimetres down inside the lip, so the rim stands proud of the coals. Under the coals is a heap of ash and
// charcoal, and on it lie a few logs, burnt black: across the coals of a burning fire, their cracks glowing,
// and in a cold bowl, grey ash and black logs waiting to be lit, that glow up as the fire is kindled.
//
// The solid shape of a bowl is unchanged (see `fireBowlsOf` in shapes.ts): what is drawn stays inside it.

import * as THREE from 'three';
import { rng } from './paint';
import { realGlobals, realNoise } from './real';

/** How far down inside its lip a bowl's coals lie, as a share of its height, and the least and most that is, in metres. */
const SINK = 0.13;
const SINK_LEAST = 0.04;
const SINK_MOST = 0.075;

/** The lip's roll: its radius as a share of the rim's, and the least it is, in metres. */
const ROLL = 0.04;
const ROLL_LEAST = 0.022;

/** What a bowl of a given size is made of: the radius of its rolled lip and how far down its coals lie, and how wide they are. */
export interface BowlParts {
  /** The middle of the lip's roll, from the axis, and its height above the bowl's foot, and the roll's own radius. */
  lip: { radius: number; y: number; tube: number };
  /** The rib round the belly: its radius from the axis and height above the foot. */
  rib: { radius: number; y: number };
  /** The top of the coals above the bowl's foot, and their radius. */
  coals: { y: number; radius: number };
}

/** The parts of a bowl `rim` wide at its top, `foot` at its foot, and `height` tall; on a stand of its own, or not (see `bowlGeo`). */
export const bowlParts = (rim: number, foot: number, height: number, stand = true): BowlParts => {
  const tube = Math.max(ROLL_LEAST, rim * ROLL);
  const sink = THREE.MathUtils.clamp(height * SINK, SINK_LEAST, SINK_MOST);
  const inner = rim - 2 * tube;
  // The inside of the wall slopes in a little on its way down to the coals.
  const coalsRadius = inner - sink * 0.3;
  const belly = (t: number): [number, number] => bellyAt(rim, foot, height, t, stand);
  const [ribR, ribY] = belly(RIB_AT);
  return {
    lip: { radius: rim - tube, y: height - tube, tube },
    rib: { radius: ribR, y: ribY },
    coals: { y: height - sink, radius: coalsRadius - 0.01 },
  };
};

/** How dark the soot leaves a bowl's foot and stem, and the inside of its wall, as a share of its clean metal. */
const SOOT_FOOT = 0.42;
/** The foot ring under a stand, blackest of all: it would otherwise shine with the blue of the sky. */
const SOOT_RING = 0.2;
const SOOT_INSIDE = 0.3;
/** How far up the belly, 0 at the stem and 1 at the lip, the soot has thinned to nothing. */
const SOOT_UP = 0.45;

/** Where on its way up the belly the rib goes, 0 at the stem and 1 at the lip. */
const RIB_AT = 0.6;
/** The belly from the top of the stem, a share of the height up, to just under the lip. */
const BELLY_FROM = 0.13;

/**
 * A point on the belly, `t` of the way from the stem, or the bottom of a bowl with no stand (0), to just under
 * the lip (1): [radius, height]. Deep, and rounded: it swells out a little faster low down, and rises upright to the lip.
 */
const bellyAt = (rim: number, foot: number, height: number, t: number, stand: boolean): [number, number] => {
  const tube = Math.max(ROLL_LEAST, rim * ROLL);
  // It rises to meet the lip's roll where the roll begins, under its outer side, so there is no fold between them.
  const r0 = stand ? foot * 0.92 : foot, r1 = rim - tube * 0.55;
  const y0 = stand ? height * BELLY_FROM : 0, y1 = height - tube * 2;
  return [r0 + (r1 - r0) * (1 - Math.pow(1 - t, 1.35)), y0 + (y1 - y0) * t];
};

/**
 * A bowl turned on a lathe, its foot at 0 and its lip at `height`: foot ring, stem and knop, a round belly
 * with a rib, the lip rolled over, and the inside down to a floor under where the coals lie. A bowl that
 * stands on legs or hangs (`stand` false) has no foot ring or stem: its belly starts at its bottom, `foot` wide.
 */
export const bowlGeo = (rim: number, foot: number, height: number, radial = 20, stand = true): THREE.BufferGeometry => {
  const { lip, coals } = bowlParts(rim, foot, height, stand);
  const h = height;
  // Each point of the profile, and how sooted the metal is there: dark at the foot and stem, where smoke and
  // ash settle and the fire's heat has blued and blackened it, clean metal up the belly to the lip.
  const p: [number, number, number][] = !stand ? [[0, 0, SOOT_FOOT]] : [
    // A foot ring, and a short neck up to the belly.
    [0, 0, SOOT_RING],
    [foot * 0.98, 0, SOOT_RING],
    [foot * 1.03, h * 0.015, SOOT_RING],
    [foot * 1.03, h * 0.055, SOOT_RING],
    [foot * 0.97, h * 0.075, SOOT_RING],
    [foot * 0.8, h * 0.095, SOOT_RING],
    [foot * 0.78, h * 0.115, SOOT_FOOT],
  ];
  // The belly, with a rib standing out round it.
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [r, y] = bellyAt(rim, foot, height, t, stand);
    const rib = Math.exp(-Math.pow((t - RIB_AT) / 0.05, 2)) * lip.tube * 0.55;
    p.push([r + rib, y, SOOT_FOOT + (1 - SOOT_FOOT) * THREE.MathUtils.smoothstep(t, 0, SOOT_UP)]);
  }
  // The lip, rolled outward and over: round from below its outer side, over the top, to its inner side.
  for (let i = 0; i <= 6; i++) {
    const a = -Math.PI * 0.35 + (i / 6) * Math.PI * 1.35;
    p.push([lip.radius + Math.cos(a) * lip.tube, lip.y + Math.sin(a) * lip.tube, 1]);
  }
  // Down the inside to just under the coals, then in across a floor: smoked dark above the fire.
  p.push([lip.radius - lip.tube, lip.y - lip.tube * 0.6, SOOT_INSIDE]);
  p.push([coals.radius + 0.01, coals.y, SOOT_INSIDE]);
  // Under the fuel, out of sight: only far enough down to close the bowl behind the heap.
  p.push([coals.radius * 0.94, coals.y - h * 0.12, SOOT_INSIDE]);
  p.push([0, coals.y - h * 0.16, SOOT_INSIDE]);
  const geo = new THREE.LatheGeometry(
    p.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)),
    radial,
  );
  // The lathe lays its points turn by turn, the whole profile each turn.
  const count = geo.getAttribute('position').count;
  const colour = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.fill(p[i % p.length]![2], i * 3, i * 3 + 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return geo;
};

/**
 * The fuel in a bowl, about the top of its coals: a heap of ash and charcoal that fills the bowl to just
 * under the coals, and `logs` burnt logs laid across it. Ash and logs are told apart by their vertex colours.
 */
export const fuelGeo = (radius: number, logs: number, seed: number): THREE.BufferGeometry => {
  const random = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  // The heap: a shallow dish of ash under the coals, lumpy where it is not hidden by them.
  const rings = 4, around = 16, depth = Math.max(0.025, radius * 0.06);
  const position: number[] = [0, -0.006, 0];
  for (let k = 1; k <= rings; k++) {
    const s = k / rings;
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2 + (k % 2) * (Math.PI / around);
      const lump = k < rings ? -random() * depth * 0.5 : 0;
      position.push(Math.cos(a) * radius * s, -0.006 - depth * Math.pow(s, 1.6) + lump, Math.sin(a) * radius * s);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < around; i++) index.push(0, 1 + ((i + 1) % around), 1 + i);
  for (let k = 1; k < rings; k++) {
    const a0 = 1 + (k - 1) * around, b0 = 1 + k * around;
    for (let i = 0; i < around; i++) {
      const j = (i + 1) % around;
      index.push(a0 + i, a0 + j, b0 + i, a0 + j, b0 + j, b0 + i);
    }
  }
  const heap = new THREE.BufferGeometry();
  heap.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  heap.setIndex(index);
  heap.computeVertexNormals();
  parts.push(paint(heap.toNonIndexed(), ASH));
  // The logs, crossing one another at a slant, each a little higher than the last.
  const thick = THREE.MathUtils.clamp(radius * 0.085, 0.035, 0.08);
  const turn = random() * Math.PI;
  for (let i = 0; i < logs; i++) {
    const r = thick * (0.8 + random() * 0.4);
    const a = turn + (i / logs) * Math.PI + (random() - 0.5) * 0.5;
    const off = (random() - 0.5) * radius * 0.35;
    const chord = 2 * Math.sqrt(Math.max(radius * radius - off * off, 0));
    const length = chord * (0.72 + random() * 0.18);
    const log = new THREE.CylinderGeometry(r * 0.9, r, length, 7, 1);
    log.rotateZ(Math.PI / 2 + (random() - 0.5) * 0.16);
    log.rotateY(a);
    log.translate(-Math.sin(a) * off, r * (0.3 + i * 0.45), -Math.cos(a) * off);
    parts.push(paint(log.toNonIndexed(), CHAR));
  }
  return merge(parts);
};

/** The colours of ash and of burnt wood, in sRGB: the char material mottles them with charcoal. */
const ASH = new THREE.Color(0x4a4744);
const CHAR = new THREE.Color(0x171615);

const paint = (geo: THREE.BufferGeometry, colour: THREE.Color): THREE.BufferGeometry => {
  const count = geo.getAttribute('position').count;
  const c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.set([colour.r, colour.g, colour.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
};

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color'] as const) {
    const total = parts.reduce((n, g) => n + g.getAttribute(name).array.length, 0);
    const array = new Float32Array(total);
    let at = 0;
    for (const g of parts) {
      array.set(g.getAttribute(name).array as Float32Array, at);
      at += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(array, 3));
  }
  return out;
};

const CHAR_PARS = /* glsl */ `
uniform float charHeat;
uniform float charTime;
uniform sampler2D charNoiseMap;
varying vec3 vCharAt;
varying float vCharUp;
// The noise every surface shares, a random value in each of its four channels, read across the fuel on a slant
// so that the sides of a log vary as well as the top of the heap. One read where a smooth noise worked out
// here would take eight: the fuel can fill much of the screen when the eye is close.
vec4 charGrain( vec3 p ) {
	return texture2D( charNoiseMap, vec2( p.x + p.y * 0.61, p.z - p.y * 0.83 ) * ( 1.0 / 64.0 ) );
}
`;

const CHAR_FRAGMENT = /* glsl */ `
{
	// Grey ash with bits of charcoal in it, and wood burnt black, its surface broken into blocks by cracks.
	// The two are told apart by their colours: ash is light, burnt wood dark.
	float ash = smoothstep( 0.02, 0.1, dot( vColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
	vec3 p = vCharAt * 9.0;
	vec4 coarse = charGrain( p );
	vec4 grain = charGrain( p * 2.7 + 5.1 );
	vec4 drift = charGrain( vCharAt * 5.0 + 1.7 );
	vec4 dust = charGrain( vCharAt * 26.0 + 3.0 );
	float lump = coarse.r * 0.65 + grain.r * 0.35;
	float bits = smoothstep( 0.68, 0.8, dust.a );
	float soft = drift.r * 0.6 + grain.b * 0.4;
	// Old ash is dark with charcoal dust, with drifts of pale ash where it has burnt right through.
	float pale = smoothstep( 0.5, 0.75, soft );
	diffuseColor.rgb *= mix( mix( 0.7, 1.5, lump ), mix( 0.8, 1.9, pale ) * ( 1.0 - 0.55 * bits ), ash );
	// The cracks between the blocks, where a fire glows through: where the noise passes its middle.
	float crack = 1.0 - abs( charGrain( p * 1.7 + 2.3 ).g * 2.0 - 1.0 );
	float fine = 1.0 - abs( grain.a * 2.0 - 1.0 );
	float glow = pow( crack, 11.0 ) + 0.5 * pow( fine, 16.0 );
	// A burning log is black on top, where the air cools it, and glows along its sides and underneath.
	glow *= mix( 1.0, mix( 1.0, 0.3, smoothstep( 0.1, 0.85, vCharUp ) ), 1.0 - ash );
	float breathe = 0.6 + 0.4 * sin( charTime * 1.9 + lump * 11.0 );
	// Embers in the ash glow less than the cracks in a burning log.
	totalEmissiveRadiance += vec3( 1.7, 0.45, 0.07 ) * glow * breathe * mix( 1.0, 0.45, ash ) * charHeat;
	// Hot wood glows a little all over, a dull red under its soot.
	totalEmissiveRadiance += vec3( 0.1, 0.02, 0.003 ) * ( 1.0 - ash ) * charHeat * charHeat;
}
`;

/**
 * Ash, charcoal and burnt wood, in the colours a fuel geometry brings (see `fuelGeo`), glowing through their
 * cracks as hot as `heat` (0 cold, 1 a fire burning in full). Set it again with `setCharHeat`. Its pattern is
 * laid by the mesh's own space, which for batched scenery is the world's, so it rides with a cart or a cresset.
 */
export const charMaterial = (heat: number): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const uniforms = { charHeat: { value: heat }, charTime: realGlobals.time, charNoiseMap: realNoise() };
  mat.onBeforeCompile = (shader) => {
    for (const part of ['#include <common>', '#include <begin_vertex>']) {
      if (!shader.vertexShader.includes(part)) throw new Error('three has changed its standard shader; see braziers.ts');
    }
    for (const part of ['#include <common>', '#include <emissivemap_fragment>']) {
      if (!shader.fragmentShader.includes(part)) throw new Error('three has changed its standard shader; see braziers.ts');
    }
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', () => '#include <common>\nvarying vec3 vCharAt;\nvarying float vCharUp;')
      .replace('#include <begin_vertex>', () => '#include <begin_vertex>\nvCharAt = transformed;\nvCharUp = normalize( mat3( modelMatrix ) * objectNormal ).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', () => '#include <common>\n' + CHAR_PARS)
      .replace('#include <emissivemap_fragment>', () => '#include <emissivemap_fragment>\n' + CHAR_FRAGMENT);
  };
  mat.customProgramCacheKey = () => 'char';
  mat.userData.char = uniforms;
  mat.name = 'char';
  return mat;
};

/** How hot a char material's fuel is, 0 to 1. */
export const setCharHeat = (mat: THREE.Material, heat: number): void => {
  (mat.userData.char as { charHeat: { value: number } }).charHeat.value = heat;
};
