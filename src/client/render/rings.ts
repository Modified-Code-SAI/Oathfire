// What the objective modes lay on the ground and raise over it: a band of colour round a ring, and a soft
// column of light that can be seen from the far end of the map. Shared by the modes' drawings
// (`objective.ts`, `fires.ts`).

import * as THREE from 'three';
import { FOE_GLOW } from '../teamColors';

/** Where the ground is under a spot, looking from about `near`. */
export type GroundAt = (x: number, z: number, near: number) => number;

export const FRIEND = new THREE.Color(0.32, 0.72, 1.6);
/** The enemy's colour, made again from the setting each time it is asked for (see teamColors.ts). */
const FOE = new THREE.Color();
export const NOBODY = new THREE.Color(1.5, 1.12, 0.5);
export const CONTESTED = new THREE.Color(1.9, 1.7, 1.25);

const SEGMENTS = 96;
export const LIFT = 0.07;

/** Shared by every ring and column: the time their light moves by. */
const ringTime = { value: 0 };
const tick = (): void => {
  ringTime.value = (performance.now() / 1000) % 1000;
};

/**
 * Draws a band as light on the ground rather than a strip of paint: a line brightest down its middle, soft at
 * its edges, with a faint shimmer running round it; or, for the wash inside a ring, light that gathers toward
 * the rim. As bright as before where it is brightest, so a ring is as plain to see.
 */
const glowing = (material: THREE.MeshBasicMaterial, wash: boolean): void => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ringTime = ringTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 bandAt;\nvarying vec2 vBandAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvBandAt = bandAt;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float ringTime;\nvarying vec2 vBandAt;')
      .replace(
        '#include <color_fragment>',
        wash
          ? /* glsl */ `#include <color_fragment>
	diffuseColor.a *= 0.6 + 0.9 * pow( vBandAt.x, 6.0 );`
          : /* glsl */ `#include <color_fragment>
	float bandMiddle = 1.0 - abs( 2.0 * vBandAt.x - 1.0 );
	float bandShimmer = 0.92 + 0.08 * sin( vBandAt.y * 6.2831853 * 36.0 - ringTime * 2.5 );
	diffuseColor.a *= smoothstep( 0.0, 0.45, bandMiddle ) * bandShimmer;
	diffuseColor.rgb *= 1.0 + 0.35 * smoothstep( 0.55, 1.0, bandMiddle );`,
      );
  };
  material.customProgramCacheKey = () => (wash ? 'band-wash' : 'band-line');
};

/** A flat band laid on the ground in a circle, following steps and slopes under it. */
export class Band {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  private readonly position: THREE.BufferAttribute;

  /**
   * `inner` and `outer` are shares of the ring's radius. A band out from the middle is a wash of light that
   * brightens toward its rim; any other band is a line of light, brightest down its middle and soft at both edges.
   */
  constructor(
    private readonly inner: number,
    private readonly outer: number,
    opacity: number,
  ) {
    const geo = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 2 * 3), 3);
    geo.setAttribute('position', this.position);
    // How far across the band each corner is (0 inside, 1 out), and how far round (0 to 1).
    const at = new Float32Array((SEGMENTS + 1) * 2 * 2);
    for (let i = 0; i <= SEGMENTS; i++) at.set([0, i / SEGMENTS, 1, i / SEGMENTS], i * 4);
    geo.setAttribute('bandAt', new THREE.BufferAttribute(at, 2));
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      index.push(a, c, b, b, c, d);
    }
    geo.setIndex(index);
    // One colour lying on the ground: drawn in one go, not far faces and then near (see `Effects.flatMat`).
    this.material = new THREE.MeshBasicMaterial({ color: NOBODY.clone(), transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    glowing(this.material, inner === 0);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.onBeforeRender = tick;
  }

  /** Lays the band round a spot. It starts at the north and runs clockwise as seen from above. */
  lay(x: number, y: number, z: number, radius: number, ground: GroundAt): void {
    const p = this.position;
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      const sx = Math.sin(a), sz = -Math.cos(a);
      for (const [k, share] of [[0, this.inner], [1, this.outer]] as const) {
        const px = x + sx * radius * share, pz = z + sz * radius * share;
        // Near the middle, something standing there (the shrine) is not ground to drape the band over: it passes under it.
        const at = ground(px, pz, y);
        p.setXYZ(i * 2 + k, px, (share < 0.5 && at - y > 1 ? y : at) + LIFT, pz);
      }
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }

  /** Shows only the first `share` of the way round. */
  sweep(share: number): void {
    this.mesh.geometry.setDrawRange(0, Math.round(Math.min(1, Math.max(0, share)) * SEGMENTS) * 6);
  }
}

/** The colour a team is shown in to this player. */
export const colourOf = (team: number, mine: number): THREE.Color => (team < 0 ? NOBODY : team === mine ? FRIEND : FOE.setRGB(...FOE_GLOW));

const COLUMN_VERTEX_HEAD = /* glsl */ `
varying vec3 vColumnNormal;
varying vec3 vColumnView;
varying float vColumnUp;
varying float vColumnAround;
`;

const COLUMN_FRAGMENT_HEAD = /* glsl */ `
uniform float columnTime;
varying vec3 vColumnNormal;
varying vec3 vColumnView;
varying float vColumnUp;
varying float vColumnAround;
`;

/**
 * A soft column of light over a ring, so that it can be found from the far end of the map. It stands on its own
 * origin. It is drawn as light passing through haze: brightest down its middle, where the eye looks through
 * the most of it, and fading to nothing at its sides, with brighter swirls of it drifting slowly upward.
 */
export const lightColumn = (): { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial } => {
  const column = new THREE.CylinderGeometry(0.3, 0.44, 26, 16, 26, true);
  const fade = new Float32Array(column.getAttribute('position').count * 3);
  const cp = column.getAttribute('position');
  for (let i = 0; i < cp.count; i++) {
    const up = (cp.getY(i) + 13) / 26;
    // Gathering out of the air above everyone's heads over its first few metres, and fading as it rises.
    const k = Math.pow(1 - up, 1.6) * THREE.MathUtils.smootherstep(up, 0, 0.12);
    fade.set([k, k, k], i * 3);
  }
  column.setAttribute('color', new THREE.BufferAttribute(fade, 3));
  column.translate(0, 13, 0);
  // Added as light, so the order its faces are drawn in changes nothing: one go (see `Effects.flatMat`).
  const material = new THREE.MeshBasicMaterial({ color: NOBODY.clone(), vertexColors: true, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.columnTime = ringTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${COLUMN_VERTEX_HEAD}`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
	vColumnNormal = normalize( normalMatrix * normal );
	vColumnView = - mvPosition.xyz;
	vColumnUp = position.y;
	vColumnAround = atan( position.z, position.x );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COLUMN_FRAGMENT_HEAD}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
	// Seen side on, a face of the column is looked through edgewise at its middle and glancingly at its sides.
	float columnFacing = abs( dot( normalize( vColumnNormal ), normalize( vColumnView ) ) );
	float columnDrift = 0.8 + 0.2 * sin( vColumnUp * 0.8 - columnTime * 1.6 + 1.8 * sin( vColumnAround * 2.0 + vColumnUp * 0.11 ) )
		* ( 0.75 + 0.25 * sin( vColumnUp * 2.3 - columnTime * 2.9 + vColumnAround * 3.0 ) );
	// From far off it is only a few dots wide: kept nearly solid there, so that it can still be found.
	float columnFar = smoothstep( 18.0, 60.0, length( vColumnView ) );
	diffuseColor.rgb *= mix( 2.3, 1.4, columnFar ) * pow( max( 0.0, columnFacing ), mix( 1.6, 0.4, columnFar ) ) * columnDrift;`,
      );
  };
  material.customProgramCacheKey = () => 'light-column';
  const mesh = new THREE.Mesh(column, material);
  mesh.renderOrder = 3;
  mesh.onBeforeRender = tick;
  return { mesh, material };
};
