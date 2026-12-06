// A wall of light: the templar's Lightwall, Rolling Dawn and Curtain of Day. Drawn as one flat picture it read as a
// pane of tinted glass in a square frame. Here it is light itself: rays that stream up from its foot, slow clouds of
// brighter light drifting over it, a crest that frays and flickers like the top of a flame, and soft ends. Seen
// straight on it is mostly clear, so a fight is seen through it; seen at a slant more of its light lies along the
// line of sight, so it thickens toward edge on, as a sheet of light would. Where it is struck, a ring of light runs
// out over it from the blow. When its time is up it breaks up into light from its crest down.
//
// Its light is read from the soft noise smoke and flame are made of (billow.ts), twice: once stretched tall for the
// rays, once for the drifting clouds and the fray of its crest.

import * as THREE from 'three';
import { billowMap } from './billow';

/** How many blows at a time can send rings out over one wall. */
export const WALL_HITS = 4;

/** Seconds a ring of light runs out over the wall from a blow. */
export const WALL_RING_LIFE = 0.55;

const VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalMatrix * normal;
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform vec3 wallColor;
uniform vec2 wallSize;
uniform float wallTime;
uniform float wallStrength;
uniform float wallLife;
uniform float wallClose;
uniform vec4 wallHits[${WALL_HITS}];
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  // Everything is laid out in metres from its left foot, so a wide wall is not a stretched narrow one.
  vec2 p = vUv * wallSize;
  float side = min(p.x, wallSize.x - p.x);
  // Rays of light streaming up from its foot: the fine noise stretched tall and slid upward.
  vec4 rays = texture2D(billowMap, vec2(p.x * 0.4, p.y * 0.035 - wallTime * 0.2));
  // Slow clouds of brighter light drifting over it.
  vec4 drift = texture2D(billowMap, vec2(p.x * 0.05 + wallTime * 0.015, p.y * 0.07 - wallTime * 0.06));
  // From right behind it the rays would stand across the whole view like bars: there they all but even out.
  float ray = smoothstep(0.52, 0.82, rays.g) * (0.4 + 0.6 * rays.r) * (1.0 - 0.9 * wallClose);
  // Its crest frays and flickers, a little higher here and lower there.
  float crestAt = wallSize.y - p.y - (drift.b - 0.5) * 0.24;
  float crestLine = exp(-abs(crestAt - 0.07) * 16.0);
  float crest = crestLine * 1.1 + exp(-max(crestAt, 0.0) * 2.5) * 0.3;
  float foot = exp(-p.y * 4.0) * 1.0;
  float ends = exp(-side * 4.0) * 0.6;
  // Seen at a slant, more of the light is in the line of sight.
  float slant = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
  float body = (0.22 + 0.3 * drift.b) * (0.7 + 1.2 * slant * slant) + ray * (0.45 + 0.75 * exp(-p.y * 0.7));
  // Rings of light running out from each blow, and a flash where it landed.
  float struck = 0.0;
  for (int i = 0; i < ${WALL_HITS}; i++) {
    vec4 hit = wallHits[i];
    float left = 1.0 - hit.z / ${WALL_RING_LIFE.toFixed(2)};
    if (hit.w <= 0.0 || left <= 0.0) continue;
    float d = distance(p, hit.xy);
    float ring = (d - hit.z * (4.0 + 4.0 * hit.w)) * 3.5;
    struck += (exp(-ring * ring) * left * left * 2.8 + exp(-d * d * 3.0) * max(0.0, 1.0 - hit.z * 5.0)) * hit.w;
  }
  float edge = crest + foot + ends;
  // Only its crest, a blow and where it breaks up burn pale: the rest of it keeps its colour, friend's or foe's.
  // As it goes it breaks up into light from its crest down, and the edge it breaks along burns bright.
  float n = 0.55 * p.y / wallSize.y + 0.25 * drift.r + 0.2 * rays.g;
  float kept = 1.0 - smoothstep(wallLife - 0.08, wallLife, n);
  float breaking = smoothstep(wallLife - 0.16, wallLife - 0.04, n) * kept * step(wallLife, 1.0);
  // Cut off above the frayed crest, and soft at its two ends.
  float shape = smoothstep(0.0, 0.03, crestAt) * smoothstep(0.0, 0.08, side) * kept;
  float light = (body + edge + struck + breaking * 1.2) * shape;
  vec3 color = mix(wallColor, vec3(1.0, 0.94, 0.78), clamp(crestLine * 0.55 + struck * 0.5 + breaking, 0.0, 0.6));
  gl_FragColor = vec4(color * light, wallStrength);
}
`;

/**
 * The light of one wall. `strength` is how much of it shows, as a picture's opacity would be; `life` falls from 1
 * to 0 as it goes; `size` is its width and height in metres as drawn now, so it rises with its crest at the top.
 */
export class WallLight {
  readonly material: THREE.ShaderMaterial;
  private readonly hits: THREE.Vector4[] = Array.from({ length: WALL_HITS }, () => new THREE.Vector4(0, 0, 0, 0));
  private next = 0;

  constructor(color: readonly [number, number, number]) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        billowMap: { value: billowMap() },
        wallColor: { value: new THREE.Color(color[0], color[1], color[2]) },
        wallSize: { value: new THREE.Vector2(1, 1) },
        wallTime: { value: 0 },
        wallStrength: { value: 0 },
        wallLife: { value: 1.2 },
        wallClose: { value: 0 },
        wallHits: { value: this.hits },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.material.name = 'wall-light';
  }

  /**
   * Lays it out for this frame: its size as drawn in metres, how much of it shows, how far it has gone, and how
   * close the eye is to it, from 0 (far enough to see it whole) to 1 (right behind it).
   */
  frame(width: number, height: number, strength: number, time: number, fade = 1, close = 0): void {
    const u = this.material.uniforms;
    u.wallClose!.value = close;
    (u.wallSize!.value as THREE.Vector2).set(width, height);
    u.wallStrength!.value = strength;
    u.wallTime!.value = time;
    // At 1.2 nothing of it has broken up; at 0 all of it has.
    u.wallLife!.value = 1.2 * Math.max(0, Math.min(1, fade));
  }

  /** A blow landed `x` metres along from its left end and `y` up from its foot; `weight` from 0 to 1. */
  struck(x: number, y: number, weight: number): void {
    this.hits[this.next]!.set(x, y, 0, Math.max(0.05, Math.min(1, weight)));
    this.next = (this.next + 1) % WALL_HITS;
  }

  /** Runs its rings on. */
  age(dt: number): void {
    for (const hit of this.hits) {
      if (hit.w <= 0) continue;
      hit.z += dt;
      if (hit.z >= WALL_RING_LIFE) hit.w = 0;
    }
  }

  /** The rings still running. */
  get running(): number {
    return this.hits.filter((h) => h.w > 0).length;
  }
}

let kept: THREE.ShaderMaterial | null = null;
/**
 * A wall's light that is never thrown away. Three lets go of a shader's code once no material using it is left, and
 * then builds its program again for the next wall to come up, a stall in the middle of a fight (see keepShaders.ts).
 * This one is drawn when the effects are warmed up and kept, and holds the code for every wall after it.
 */
export const keptWallLight = (): THREE.ShaderMaterial => {
  if (!kept) {
    kept = new WallLight([1, 1, 1]).material;
    kept.userData.shared = true;
  }
  return kept;
};
