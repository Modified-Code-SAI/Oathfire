// Velocity-stretched glowing sparks & spinning solid micro-shards rendered in two single-draw-call
// InstancedMeshes backed by module-scoped singleton ShaderMaterials (keepShaders.ts compliant).
// Zero per-frame heap allocations.

import * as THREE from 'three';
import type { RGB } from './fx';
import { SUN_DIR } from './yard';

export interface StreakSpec {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  width: number;
  /** Streak length multiplier relative to speed (metres per m/s). */
  stretch?: number;
  color: RGB;
  colorEnd?: RGB;
  gravity?: number;
  drag?: number;
  alpha?: number;
}

export interface ShardSpec {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  size: [number, number];
  color: RGB;
  gravity?: number;
  drag?: number;
  spin?: number;
}

const STREAK_VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aVel;
attribute vec4 aColor;
attribute vec3 aParams; // x = width, y = length, z = alpha
varying vec2 vUv;
varying vec4 vCol;

void main() {
	vUv = uv;
	float alpha = aParams.z;
	if ( alpha <= 0.001 || aParams.x <= 0.0001 ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
		vCol = vec4( 0.0 );
		return;
	}
	vec4 mvCenter = modelViewMatrix * vec4( aPos, 1.0 );
	vec3 viewVel = ( viewMatrix * vec4( aVel, 0.0 ) ).xyz;
	// Project velocity onto camera screen plane so sparks stretch cleanly along apparent motion.
	vec2 dir2 = viewVel.xy;
	float len2 = length( dir2 );
	vec2 axis = len2 > 0.05 ? dir2 / len2 : vec2( 0.0, 1.0 );
	vec2 perp = vec2( - axis.y, axis.x );

	float halfW = aParams.x * 0.5;
	float halfL = max( halfW * 1.15, aParams.y * 0.5 );
	// Quad position.x in [-1, 1] is across width; position.y in [-1, 1] is tail (-1) to leading tip (+1).
	vec2 offset = perp * ( position.x * halfW ) + axis * ( position.y * halfL );
	mvCenter.xy += offset;
	gl_Position = projectionMatrix * mvCenter;
	vCol = vec4( aColor.rgb, alpha );
}
`;

const STREAK_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vCol;

void main() {
	// Taper from bright hot leading tip (vUv.y ~ 0.8) to soft wispy trailing tail (vUv.y ~ 0.0).
	float across = abs( vUv.x * 2.0 - 1.0 );
	float along = vUv.y;
	float widthProfile = sin( clamp( along, 0.0, 1.0 ) * 3.14159265 );
	float edge = across / max( widthProfile, 0.08 );
	float body = exp( - edge * edge * 2.8 ) * smoothstep( 0.0, 0.25, along ) * ( 1.0 - smoothstep( 0.82, 1.0, along ) );
	if ( body * vCol.a < 0.004 ) discard;
	float core = exp( - edge * edge * 9.5 ) * smoothstep( 0.35, 0.82, along ) * ( 1.0 - smoothstep( 0.84, 1.0, along ) );
	vec3 col = mix( vCol.rgb, vec3( 1.85, 1.75, 1.55 ), clamp( core * 0.85, 0.0, 0.9 ) );
	gl_FragColor = vec4( col * body * vCol.a * 1.35, 1.0 );
}
`;

const SHARD_VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aColor;
attribute vec3 aParams; // x = size, y = angle, z = alpha
uniform vec3 sunWay;
varying vec2 vUv;
varying vec4 vCol;
varying float vLight;

void main() {
	vUv = uv;
	if ( aParams.z <= 0.001 || aParams.x <= 0.0001 ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
		vCol = vec4( 0.0 );
		vLight = 1.0;
		return;
	}
	vec4 mvCenter = modelViewMatrix * vec4( aPos, 1.0 );
	float c = cos( aParams.y ), s = sin( aParams.y );
	// Elongated diamond/leaf/shard aspect.
	vec2 q = vec2( position.x * 0.65, position.y ) * aParams.x;
	vec2 rot = vec2( q.x * c - q.y * s, q.x * s + q.y * c );
	mvCenter.xy += rot;
	gl_Position = projectionMatrix * mvCenter;
	vec3 viewSun = normalize( ( viewMatrix * vec4( sunWay, 0.0 ) ).xyz );
	vLight = 0.68 + 0.42 * ( 0.5 + 0.5 * dot( normalize( vec3( rot, 0.6 ) ), viewSun ) );
	vCol = vec4( aColor.rgb, aParams.z );
}
`;

const SHARD_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vCol;
varying float vLight;

void main() {
	vec2 p = vUv * 2.0 - 1.0;
	// Faceted diamond / leaf / blade splinter silhouette.
	float d = abs( p.x ) * 1.15 + abs( p.y );
	if ( d > 1.0 ) discard;
	float bevel = 0.82 + 0.28 * sign( p.x + p.y * 0.4 );
	float edge = 1.0 - smoothstep( 0.78, 1.0, d );
	gl_FragColor = vec4( vCol.rgb * vLight * bevel, edge * vCol.a );
}
`;

let sharedStreakMat: THREE.ShaderMaterial | null = null;
export const streakMaterial = (): THREE.ShaderMaterial => {
  if (!sharedStreakMat) {
    sharedStreakMat = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    sharedStreakMat.name = 'vfx-streaks';
    sharedStreakMat.userData.shared = true;
  }
  return sharedStreakMat;
};

let sharedShardMat: THREE.ShaderMaterial | null = null;
export const shardMaterial = (): THREE.ShaderMaterial => {
  if (!sharedShardMat) {
    sharedShardMat = new THREE.ShaderMaterial({
      vertexShader: SHARD_VERT,
      fragmentShader: SHARD_FRAG,
      uniforms: { sunWay: { value: SUN_DIR } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    sharedShardMat.name = 'vfx-shards';
    sharedShardMat.userData.shared = true;
  }
  return sharedShardMat;
};

/** Single-draw-call instanced pool of velocity-aligned glowing spark/rain/knife streaks. */
export class StreakParticles {
  readonly mesh: THREE.InstancedMesh;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly color: Float32Array;
  private readonly params: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly widthBase: Float32Array;
  private readonly stretch: Float32Array;
  private readonly colors: Float32Array;
  private readonly physics: Float32Array;
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly velAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly paramAttr: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private active = 0;

  constructor(max = 1200) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.color = new Float32Array(max * 4);
    this.params = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.widthBase = new Float32Array(max);
    this.stretch = new Float32Array(max);
    this.colors = new Float32Array(max * 7);
    this.physics = new Float32Array(max * 2);

    const geo = new THREE.PlaneGeometry(2, 2);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.velAttr = new THREE.InstancedBufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.InstancedBufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    this.paramAttr = new THREE.InstancedBufferAttribute(this.params, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.posAttr);
    geo.setAttribute('aVel', this.velAttr);
    geo.setAttribute('aColor', this.colAttr);
    geo.setAttribute('aParams', this.paramAttr);

    this.mesh = new THREE.InstancedMesh(geo, streakMaterial(), max);
    this.mesh.name = 'vfx-streaks-mesh';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 21;
    this.mesh.count = 0;
  }

  get activeCount(): number {
    return this.active;
  }

  spawn(s: StreakSpec): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    if (this.life[i]! <= 0) this.active++;
    const i3 = i * 3;
    this.pos[i3] = s.pos.x;
    this.pos[i3 + 1] = s.pos.y;
    this.pos[i3 + 2] = s.pos.z;
    this.vel[i3] = s.vel.x;
    this.vel[i3 + 1] = s.vel.y;
    this.vel[i3 + 2] = s.vel.z;
    this.life[i] = this.maxLife[i] = Math.max(0.02, s.life);
    this.widthBase[i] = s.width;
    this.stretch[i] = s.stretch ?? 0.055;
    const end = s.colorEnd ?? s.color;
    const c = i * 7;
    this.colors[c] = s.color[0];
    this.colors[c + 1] = s.color[1];
    this.colors[c + 2] = s.color[2];
    this.colors[c + 3] = end[0];
    this.colors[c + 4] = end[1];
    this.colors[c + 5] = end[2];
    this.colors[c + 6] = s.alpha ?? 1;
    this.physics[i * 2] = s.gravity ?? 0;
    this.physics[i * 2 + 1] = s.drag ?? 0;
    const speed = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
    this.params[i3] = s.width;
    this.params[i3 + 1] = Math.min(2.4, Math.max(s.width * 1.4, speed * this.stretch[i]!));
    this.params[i3 + 2] = s.alpha ?? 1;
    const c4 = i * 4;
    this.color[c4] = s.color[0];
    this.color[c4 + 1] = s.color[1];
    this.color[c4 + 2] = s.color[2];
    this.color[c4 + 3] = 1;
    this.mesh.count = this.max;
  }

  update(dt: number): void {
    if (this.active <= 0) return;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      const rem = this.life[i]!;
      if (rem <= 0) {
        this.params[i * 3 + 2] = 0;
        continue;
      }
      const next = rem - dt;
      this.life[i] = next;
      const i3 = i * 3;
      if (next <= 0) {
        this.params[i3 + 2] = 0;
        continue;
      }
      alive++;
      const t = 1 - next / this.maxLife[i]!;
      const drag = Math.max(0, 1 - this.physics[i * 2 + 1]! * dt);
      const vx = (this.vel[i3] = this.vel[i3]! * drag);
      const vy = (this.vel[i3 + 1] = this.vel[i3 + 1]! * drag - this.physics[i * 2]! * dt);
      const vz = (this.vel[i3 + 2] = this.vel[i3 + 2]! * drag);
      this.pos[i3]! += vx * dt;
      this.pos[i3 + 1]! += vy * dt;
      this.pos[i3 + 2]! += vz * dt;
      const speed = Math.hypot(vx, vy, vz);
      const w = this.widthBase[i]! * (1 - t * 0.65);
      this.params[i3] = w;
      this.params[i3 + 1] = Math.min(2.4, Math.max(w * 1.35, speed * this.stretch[i]!));
      const c = i * 7;
      const c4 = i * 4;
      this.color[c4] = this.colors[c]! + (this.colors[c + 3]! - this.colors[c]!) * t;
      this.color[c4 + 1] = this.colors[c + 1]! + (this.colors[c + 4]! - this.colors[c + 1]!) * t;
      this.color[c4 + 2] = this.colors[c + 2]! + (this.colors[c + 5]! - this.colors[c + 2]!) * t;
      this.params[i3 + 2] = this.colors[c + 6]! * Math.min(1, (1 - t) / 0.35);
    }
    this.active = alive;
    this.mesh.count = alive > 0 ? this.max : 0;
    this.posAttr.needsUpdate = true;
    this.velAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.paramAttr.needsUpdate = true;
  }

  reset(): void {
    this.life.fill(0);
    this.params.fill(0);
    this.active = 0;
    this.cursor = 0;
    this.mesh.count = 0;
    this.paramAttr.needsUpdate = true;
  }
}

/** Single-draw-call instanced pool of spinning lit shards (leaves, feathers, bone chips, stone, ice splinters). */
export class ShardParticles {
  readonly mesh: THREE.InstancedMesh;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly color: Float32Array;
  private readonly params: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly sizes: Float32Array;
  private readonly spin: Float32Array;
  private readonly physics: Float32Array;
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly paramAttr: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private active = 0;

  constructor(max = 500) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.color = new Float32Array(max * 4);
    this.params = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.sizes = new Float32Array(max * 2);
    this.spin = new Float32Array(max);
    this.physics = new Float32Array(max * 2);

    const geo = new THREE.PlaneGeometry(2, 2);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.InstancedBufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    this.paramAttr = new THREE.InstancedBufferAttribute(this.params, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.posAttr);
    geo.setAttribute('aColor', this.colAttr);
    geo.setAttribute('aParams', this.paramAttr);

    this.mesh = new THREE.InstancedMesh(geo, shardMaterial(), max);
    this.mesh.name = 'vfx-shards-mesh';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.count = 0;
  }

  get activeCount(): number {
    return this.active;
  }

  spawn(s: ShardSpec): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    if (this.life[i]! <= 0) this.active++;
    const i3 = i * 3;
    this.pos[i3] = s.pos.x;
    this.pos[i3 + 1] = s.pos.y;
    this.pos[i3 + 2] = s.pos.z;
    this.vel[i3] = s.vel.x;
    this.vel[i3 + 1] = s.vel.y;
    this.vel[i3 + 2] = s.vel.z;
    this.life[i] = this.maxLife[i] = Math.max(0.02, s.life);
    this.sizes[i * 2] = s.size[0];
    this.sizes[i * 2 + 1] = s.size[1];
    this.spin[i] = s.spin ?? ((i % 2 === 0 ? 1 : -1) * (5 + (i % 7)));
    this.physics[i * 2] = s.gravity ?? 14;
    this.physics[i * 2 + 1] = s.drag ?? 1.2;
    const c4 = i * 4;
    this.color[c4] = s.color[0];
    this.color[c4 + 1] = s.color[1];
    this.color[c4 + 2] = s.color[2];
    this.color[c4 + 3] = 1;
    this.params[i3] = s.size[0];
    this.params[i3 + 1] = (i * 1.7) % 6.283;
    this.params[i3 + 2] = 1;
    this.mesh.count = this.max;
  }

  update(dt: number): void {
    if (this.active <= 0) return;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      const rem = this.life[i]!;
      if (rem <= 0) {
        this.params[i * 3 + 2] = 0;
        continue;
      }
      const next = rem - dt;
      this.life[i] = next;
      const i3 = i * 3;
      if (next <= 0) {
        this.params[i3 + 2] = 0;
        continue;
      }
      alive++;
      const t = 1 - next / this.maxLife[i]!;
      const drag = Math.max(0, 1 - this.physics[i * 2 + 1]! * dt);
      const vx = (this.vel[i3] = this.vel[i3]! * drag);
      const vy = (this.vel[i3 + 1] = this.vel[i3 + 1]! * drag - this.physics[i * 2]! * dt);
      const vz = (this.vel[i3 + 2] = this.vel[i3 + 2]! * drag);
      this.pos[i3]! += vx * dt;
      this.pos[i3 + 1]! += vy * dt;
      this.pos[i3 + 2]! += vz * dt;
      this.params[i3] = this.sizes[i * 2]! + (this.sizes[i * 2 + 1]! - this.sizes[i * 2]!) * t;
      this.params[i3 + 1]! += this.spin[i]! * dt;
      this.params[i3 + 2] = Math.min(1, (1 - t) / 0.3);
    }
    this.active = alive;
    this.mesh.count = alive > 0 ? this.max : 0;
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.paramAttr.needsUpdate = true;
  }

  reset(): void {
    this.life.fill(0);
    this.params.fill(0);
    this.active = 0;
    this.cursor = 0;
    this.mesh.count = 0;
    this.paramAttr.needsUpdate = true;
  }
}
