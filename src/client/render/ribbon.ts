// Camera-facing 3D volumetric energy ribbons for projectiles, meteors, hammers, and hero dashes.
//
// Uses ONE module-scoped singleton ShaderMaterial (keepShaders.ts compliant, zero shader leaks or
// mid-fight compiles). Per-ribbon colors and fade are streamed via vertex attributes.

import * as THREE from 'three';
import { billowMap } from './billow';
import type { RGB } from './fx';
import { tickVfx, vfxTime } from './vfxShaders';

const RIBBON_VERT = /* glsl */ `
attribute vec3 prevPos;
attribute vec3 nextPos;
attribute float side;
attribute vec4 col;
varying vec2 vUv;
varying vec4 vCol;
varying float vNear;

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
	vNear = 0.25 + 0.75 * smoothstep( 0.45, 2.2, dist );
	gl_Position = projectionMatrix * viewMatrix * vec4( worldPos, 1.0 );
}
`;

const RIBBON_FRAG = /* glsl */ `
uniform sampler2D billowMap;
uniform float vfxTime;
varying vec2 vUv;
varying vec4 vCol;
varying float vNear;

void main() {
	// vUv.x: 0 at oldest tail -> 1 at leading head; vUv.y: 0..1 across width.
	float across = abs( vUv.y * 2.0 - 1.0 );
	vec4 n = texture2D( billowMap, vec2( vUv.x * 2.2 - vfxTime * 2.4, vUv.y * 1.4 ) );
	float turb = n.r * 0.55 + n.g * 0.45;
	float softEdge = 1.0 - smoothstep( 0.12, 1.0, across + ( 1.0 - vUv.x ) * ( 0.45 - turb * 0.45 ) );
	float core = exp( - across * across * 9.0 ) * smoothstep( 0.1, 0.95, vUv.x );
	float tail = smoothstep( 0.0, 0.25, vUv.x ) * ( 1.0 - smoothstep( 0.94, 1.0, vUv.x ) );
	float a = clamp( softEdge * tail * vCol.a * vNear, 0.0, 1.0 );
	if ( a < 0.004 ) discard;
	vec3 col = mix( vCol.rgb, vCol.rgb * 1.6 + vec3( 0.5, 0.48, 0.42 ), clamp( core * 0.85, 0.0, 0.95 ) );
	gl_FragColor = vec4( col * a * 1.45, min( a * 0.55, 1.0 ) );
}
`;

let sharedRibbonMat: THREE.ShaderMaterial | null = null;
export const ribbonMaterial = (): THREE.ShaderMaterial => {
  if (!sharedRibbonMat) {
    sharedRibbonMat = new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      uniforms: {
        billowMap: { value: billowMap() },
        vfxTime: vfxTime,
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
      fog: false,
    });
    sharedRibbonMat.name = 'vfx-ribbon';
    sharedRibbonMat.userData.shared = true;
  }
  return sharedRibbonMat;
};

/** Camera-facing volumetric ribbon mesh trailing a moving projectile or dashing hero. */
export class RibbonTrail {
  readonly mesh: THREE.Mesh;
  private readonly max: number;
  private readonly points: THREE.Vector3[] = [];
  private readonly ages: number[] = [];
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

  constructor(
    private readonly maxAge: number,
    private readonly halfWidth: number,
    private readonly headColor: RGB,
    private readonly tailColor: RGB,
    private readonly opacity = 0.85,
    maxPoints = 16,
  ) {
    this.max = Math.max(4, maxPoints);
    const verts = this.max * 2;
    this.posArr = new Float32Array(verts * 3);
    this.prevArr = new Float32Array(verts * 3);
    this.nextArr = new Float32Array(verts * 3);
    this.sideArr = new Float32Array(verts);
    this.uvArr = new Float32Array(verts * 2);
    this.colArr = new Float32Array(verts * 4);
    const idx: number[] = [];
    for (let i = 0; i < this.max - 1; i++) {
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
    this.geo.setDrawRange(0, 0);
    this.geo.userData.own = true;

    this.mesh = new THREE.Mesh(this.geo, ribbonMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 16;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = tickVfx;
  }

  get pointCount(): number {
    return this.points.length;
  }

  /** Appends a new head position (or advances fade only when `head` is null) and rebuilds the ribbon strip. */
  step(head: THREE.Vector3 | null, dt: number, opacityScale = 1): boolean {
    for (let i = 0; i < this.ages.length; i++) this.ages[i]! += dt;
    while (this.ages.length > 0 && this.ages[0]! >= this.maxAge) {
      this.ages.shift();
      this.points.shift();
    }
    if (head) {
      const last = this.points.at(-1);
      if (!last || last.distanceToSquared(head) > 0.0025) {
        this.points.push(head.clone());
        this.ages.push(0);
        if (this.points.length > this.max) {
          this.points.shift();
          this.ages.shift();
        }
      } else {
        last.copy(head);
        this.ages[this.ages.length - 1] = 0;
      }
    }
    const n = this.points.length;
    if (n < 2) {
      this.mesh.visible = false;
      this.geo.setDrawRange(0, 0);
      return head !== null || n > 0;
    }
    const { headColor: hc, tailColor: tc } = this;
    for (let i = 0; i < n; i++) {
      const p = this.points[i]!;
      const prev = this.points[Math.max(0, i - 1)]!;
      const next = this.points[Math.min(n - 1, i + 1)]!;
      const u = i / (n - 1);
      const lifeFade = Math.max(0, 1 - this.ages[i]! / this.maxAge);
      const w = this.halfWidth * (0.15 + 0.85 * Math.pow(u, 0.7)) * lifeFade;
      const r = tc[0] + (hc[0] - tc[0]) * u;
      const g = tc[1] + (hc[1] - tc[1]) * u;
      const b = tc[2] + (hc[2] - tc[2]) * u;
      const a = this.opacity * opacityScale * lifeFade * lifeFade;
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
        this.colArr[v4] = r;
        this.colArr[v4 + 1] = g;
        this.colArr[v4 + 2] = b;
        this.colArr[v4 + 3] = a;
      }
    }
    this.posAttr.needsUpdate = true;
    this.prevAttr.needsUpdate = true;
    this.nextAttr.needsUpdate = true;
    this.sideAttr.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
    return true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
  }
}
