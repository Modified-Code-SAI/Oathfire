// Each team's gatehouse as home ground (`GATE_WARD`), as it is seen: a veil of light hangs in the great gate and
// each side door, rising in slow streaks from a glowing threshold, in the team's colour as this player sees it.
// One's own team's gate glows soft blue: a way home that is safe. The other team's burns in the enemy's colour,
// stronger: a way in that is not. Both can be seen through, and walked through; only the rules decide who may stay.
//
// Nothing here decides anything. It is laid from the map's wards and shown in the colours of whoever is watching.

import * as THREE from 'three';
import type { Ward } from '../../sim/map';
import { FOE_GLOW } from '../teamColors';
import { FRIEND } from './rings';

/** How strongly a ward glows, its own team's and the other team's. */
const OWN = 0.42;
const FOE = 0.78;
/** How deep the glowing threshold reaches either side of the gate wall's middle, in metres. */
const SILL = 1.35;

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vViewDist;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mv = viewMatrix * world;
    vViewDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

/** The veil: brightest low down and at its sides, streaks of light drifting up through it. */
const VEIL = /* glsl */ `
  uniform vec3 color;
  uniform float strength;
  uniform float time;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vViewDist;
  void main() {
    float side = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float edge = smoothstep(0.0, 0.06, side);
    float frame = 1.0 - smoothstep(0.0, 0.05, side);
    float up = pow(max(0.0, 1.0 - vUv.y), 1.4);
    float lintel = smoothstep(0.93, 1.0, vUv.y);
    float drift = sin(vWorld.x * 5.1 + sin(vWorld.x * 1.7) * 2.2) * sin(vWorld.y * 2.6 - time * 1.9 + vWorld.x * 2.3);
    float shimmer = 0.75 + 0.25 * sin(time * 1.3 + vWorld.x * 0.9 + vWorld.z * 0.4);
    float distFade = 1.0 - smoothstep(52.0, 96.0, vViewDist);
    float a = strength * distFade * edge * ((0.18 + 0.82 * up) * (0.62 + 0.38 * drift) * shimmer + 0.9 * frame + 0.6 * lintel);
    gl_FragColor = vec4(color, clamp(a, 0.0, 1.0));
  }
`;

/** The threshold: a band of light on the floor through the gateway, fading out to either side of the wall. */
const SILL_GLOW = /* glsl */ `
  uniform vec3 color;
  uniform float strength;
  uniform float time;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vViewDist;
  void main() {
    float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float through = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float pulse = 0.8 + 0.2 * sin(time * 2.1 + vWorld.x * 0.7);
    float distFade = 1.0 - smoothstep(38.0, 72.0, vViewDist);
    float a = strength * distFade * 0.55 * smoothstep(0.0, 0.15, across) * pow(max(0.0, through), 1.6) * pulse;
    gl_FragColor = vec4(color, clamp(a, 0.0, 1.0));
  }
`;

const material = (fragment: string): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color() }, strength: { value: 0 }, time: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: fragment,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
    // Added as light, so the order its faces are drawn in changes nothing: one go (see `Effects.flatMat`).
    forceSinglePass: true,
  });

/** A ward's two materials, in one of its two looks. */
interface Look {
  readonly veil: THREE.ShaderMaterial;
  readonly sill: THREE.ShaderMaterial;
}

/**
 * The two looks, own team's and the other team's, made once and kept for good, shared by every ward of every
 * match. Every own-team ward looks the same, and every other-team ward. Kept, not thrown away at the end of a
 * match: three forgets a shader's code once the last material using it is thrown away, and the same code made
 * again is given a new number, so the next match's wards had a new program built at its start, and kept for good
 * by `keepShaders` (two more programs each match, without end).
 */
let looks: { own: Look; foe: Look } | null = null;
const theLooks = (): { own: Look; foe: Look } =>
  (looks ??= { own: { veil: material(VEIL), sill: material(SILL_GLOW) }, foe: { veil: material(VEIL), sill: material(SILL_GLOW) } });

const paint = (m: THREE.ShaderMaterial, color: THREE.Color, strength: number, time: number): void => {
  m.uniforms.color!.value.copy(color);
  m.uniforms.strength!.value = strength;
  m.uniforms.time!.value = time;
};

interface Shown {
  readonly ward: Ward;
  readonly veil: THREE.Mesh;
  readonly sill: THREE.Mesh;
}

export class WardVisuals {
  readonly group = new THREE.Group();
  private readonly shown: Shown[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly foe = new THREE.Color();

  constructor(wards: readonly Ward[]) {
    this.group.name = 'wards';
    for (const ward of wards) {
      // The veil hangs in the middle of the gate wall, which is 1.5 m thick, from the outer face in.
      const z = ward.face - ward.out * 0.75;
      const veilGeo: THREE.BufferGeometry[] = [];
      const sillGeo: THREE.BufferGeometry[] = [];
      for (const o of ward.openings) {
        const w = o.x2 - o.x1, h = o.top - ward.floor;
        veilGeo.push(new THREE.PlaneGeometry(w - 0.02, h - 0.02, 1, 1).translate((o.x1 + o.x2) / 2, ward.floor + h / 2, z));
        sillGeo.push(new THREE.PlaneGeometry(w, SILL * 2, 1, 1).rotateX(-Math.PI / 2).translate((o.x1 + o.x2) / 2, ward.floor + 0.03, z));
      }
      const { foe } = theLooks();
      const veilMesh = new THREE.Mesh(merge(veilGeo), foe.veil);
      const sillMesh = new THREE.Mesh(merge(sillGeo), foe.sill);
      veilMesh.renderOrder = 3;
      sillMesh.renderOrder = 2;
      this.group.add(veilMesh, sillMesh);
      this.owned.push(veilMesh.geometry, sillMesh.geometry);
      this.shown.push({ ward, veil: veilMesh, sill: sillMesh });
    }
  }

  /** Each frame: shown in the colours of a player on team `mine`, `time` seconds into the world's clock. */
  update(mine: number, time: number): void {
    const { own, foe } = theLooks();
    this.foe.setRGB(...FOE_GLOW);
    paint(own.veil, FRIEND, OWN, time);
    paint(own.sill, FRIEND, OWN, time);
    paint(foe.veil, this.foe, FOE, time);
    paint(foe.sill, this.foe, FOE, time);
    for (const s of this.shown) {
      const look = s.ward.team === mine ? own : foe;
      s.veil.material = look.veil;
      s.sill.material = look.sill;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.shown.length = 0;
  }
}

/** Plain planes put together into one geometry, keeping their uvs. */
const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  for (const g of parts) {
    const base = position.length / 3;
    const p = g.getAttribute('position'), t = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      uv.push(t.getX(i), t.getY(i));
    }
    const idx = g.getIndex()!;
    for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
};
