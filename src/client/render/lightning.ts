// Continuous branching camera-facing lightning ribbons.
//
// Replaces disconnected 5-sided cylinder segments with seamless camera-aligned ribbons rendered
// through ONE singleton ShaderMaterial (keepShaders.ts compliant): bright HDR white-blue electric
// core, vivid storm-corona outer glow, and procedural branching sub-forks.

import * as THREE from 'three';
import { billowMap } from './billow';
import type { RGB } from './fx';
import { tickVfx, vfxTime } from './vfxShaders';

const LIGHTNING_VERT = /* glsl */ `
attribute vec3 prevPos;
attribute vec3 nextPos;
attribute float side;
attribute vec4 col;
varying vec2 vUv;
varying vec4 vCol;

void main() {
	vUv = uv;
	vCol = col;
	vec3 tangent = nextPos - prevPos;
	float tLen = length( tangent );
	tangent = tLen > 1e-4 ? tangent / tLen : vec3( 0.0, 1.0, 0.0 );
	vec3 toCam = cameraPosition - position;
	float dist = length( toCam );
	vec3 camDir = dist > 1e-4 ? toCam / dist : vec3( 0.0, 0.0, 1.0 );
	vec3 right = cross( camDir, tangent );
	float rLen = length( right );
	right = rLen > 1e-4 ? right / rLen : vec3( 1.0, 0.0, 0.0 );
	vec3 worldPos = position + right * side;
	gl_Position = projectionMatrix * viewMatrix * vec4( worldPos, 1.0 );
}
`;

const LIGHTNING_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
varying vec2 vUv;
varying vec4 vCol;

void main() {
	float across = abs( vUv.y * 2.0 - 1.0 );
	// High-frequency crackle flicker along the bolt length.
	float n = texture2D( billowMap, vec2( vUv.x * 3.5 + vfxTime * 6.0, 0.37 ) ).g;
	float flicker = 0.72 + 0.56 * n;
	// Razor-hot white-blue HDR electric core + wide glowing storm corona.
	float core = exp( - across * across * 26.0 );
	float corona = exp( - across * across * 3.4 );
	float endFade = smoothstep( 0.0, 0.04, vUv.x ) * ( 1.0 - smoothstep( 0.94, 1.0, vUv.x ) );
	vec3 coreCol = vec3( 1.85, 1.95, 2.2 );
	vec3 col = vCol.rgb * corona * 1.45 + coreCol * core * 1.55;
	float a = vCol.a * flicker * endFade;
	if ( ( corona + core ) * a < 0.004 ) discard;
	gl_FragColor = vec4( col * a, 1.0 );
}
`;

let sharedLightningMat: THREE.ShaderMaterial | null = null;
export const lightningMaterial = (): THREE.ShaderMaterial => {
  if (!sharedLightningMat) {
    sharedLightningMat = new THREE.ShaderMaterial({
      vertexShader: LIGHTNING_VERT,
      fragmentShader: LIGHTNING_FRAG,
      uniforms: {
        billowMap: { value: billowMap() },
        vfxTime: vfxTime,
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    sharedLightningMat.name = 'vfx-lightning';
    sharedLightningMat.userData.shared = true;
  }
  return sharedLightningMat;
};

/** Continuous camera-facing lightning ribbon polyline (single main bolt or sub-branch). */
export class LightningArc {
  readonly mesh: THREE.Mesh;
  readonly points: THREE.Vector3[];
  private readonly maxNodes: number;
  private readonly posArr: Float32Array;
  private readonly prevArr: Float32Array;
  private readonly nextArr: Float32Array;
  private readonly sideArr: Float32Array;
  private readonly uvArr: Float32Array;
  private readonly colArr: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly prevAttr: THREE.BufferAttribute;
  private readonly nextAttr: THREE.BufferAttribute;
  private readonly sideAttr: THREE.BufferAttribute;
  private readonly uvAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly geo: THREE.BufferGeometry;

  constructor(segments: number) {
    this.maxNodes = Math.max(3, segments + 1);
    this.points = Array.from({ length: this.maxNodes }, () => new THREE.Vector3());
    const verts = this.maxNodes * 2;
    this.posArr = new Float32Array(verts * 3);
    this.prevArr = new Float32Array(verts * 3);
    this.nextArr = new Float32Array(verts * 3);
    this.sideArr = new Float32Array(verts);
    this.uvArr = new Float32Array(verts * 2);
    this.colArr = new Float32Array(verts * 4);
    const idx: number[] = [];
    for (let i = 0; i < this.maxNodes - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.prevAttr = new THREE.BufferAttribute(this.prevArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.nextAttr = new THREE.BufferAttribute(this.nextArr, 3).setUsage(THREE.DynamicDrawUsage);
    this.sideAttr = new THREE.BufferAttribute(this.sideArr, 1).setUsage(THREE.DynamicDrawUsage);
    this.uvAttr = new THREE.BufferAttribute(this.uvArr, 2).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colArr, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('prevPos', this.prevAttr);
    this.geo.setAttribute('nextPos', this.nextAttr);
    this.geo.setAttribute('side', this.sideAttr);
    this.geo.setAttribute('uv', this.uvAttr);
    this.geo.setAttribute('col', this.colAttr);
    this.geo.setIndex(idx);
    this.geo.userData.own = true;

    this.mesh = new THREE.Mesh(this.geo, lightningMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 22;
    this.mesh.onBeforeRender = tickVfx;
  }

  /** Uploads current `points` with `halfWidth` (corona radius), `color`, `alpha`, and optional near-end `taper`. */
  commit(
    count: number,
    halfWidth: number,
    color: RGB,
    alpha: number,
    widthScale?: (index: number, total: number) => number,
  ): void {
    const n = Math.max(2, Math.min(this.maxNodes, count));
    for (let i = 0; i < n; i++) {
      const p = this.points[i]!;
      const prev = this.points[Math.max(0, i - 1)]!;
      const next = this.points[Math.min(n - 1, i + 1)]!;
      const u = i / (n - 1);
      const w = halfWidth * (widthScale ? widthScale(i, n) : 1);
      for (let k = 0; k < 2; k++) {
        const v = i * 2 + k;
        const v3 = v * 3;
        this.posArr[v3] = p.x;
        this.posArr[v3 + 1] = p.y;
        this.posArr[v3 + 2] = p.z;
        this.prevArr[v3] = prev.x;
        this.prevArr[v3 + 1] = prev.y;
        this.prevArr[v3 + 2] = prev.z;
        this.nextArr[v3] = next.x;
        this.nextArr[v3 + 1] = next.y;
        this.nextArr[v3 + 2] = next.z;
        this.sideArr[v] = k === 0 ? -w : w;
        this.uvArr[v * 2] = u;
        this.uvArr[v * 2 + 1] = k;
        const v4 = v * 4;
        this.colArr[v4] = color[0];
        this.colArr[v4 + 1] = color[1];
        this.colArr[v4 + 2] = color[2];
        this.colArr[v4 + 3] = alpha;
      }
    }
    this.posAttr.needsUpdate = true;
    this.prevAttr.needsUpdate = true;
    this.nextAttr.needsUpdate = true;
    this.sideAttr.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }

  /** Updates only vertex alpha without touching geometry positions (fast per-frame fade). */
  setAlpha(alpha: number): void {
    const verts = this.maxNodes * 2;
    for (let v = 0; v < verts; v++) this.colArr[v * 4 + 3] = alpha;
    this.colAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
  }
}

const tmpDir = new THREE.Vector3();

/** Populates a jagged midpoint-displaced path between `from` and `to` into `arc.points`. */
export const jaggedPath = (
  arc: LightningArc,
  from: THREE.Vector3,
  to: THREE.Vector3,
  wander: number,
  rand: (lo: number, hi: number) => number,
  randomDir: (out: THREE.Vector3) => THREE.Vector3,
): number => {
  const n = arc.points.length;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const pt = arc.points[i]!;
    pt.lerpVectors(from, to, u);
    if (i > 0 && i < n - 1) {
      // Taper displacement near endpoints so bolt anchors cleanly to muzzle and target.
      const env = Math.sin(u * Math.PI);
      pt.addScaledVector(randomDir(tmpDir), rand(0.25, 1) * wander * env);
    }
  }
  return n;
};
