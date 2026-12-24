// 3D In-World Dopamine Loot Drops & Rarity Light-Beam Pillars for Oathfire Campaign & Raid encounters.
//
// When elites, seals, or Story Bosses fall, glowing faceted Relic Crystals & Shard Orbs drop
// onto the battlefield with tall translucent rarity light-beams, multiplicative Gaussian ground
// glow pools, bobbing spin physics, magnetic pull when the player approaches, and pickup bursts.
// Strictly zero network/GLB dependencies; pooled & disposed cleanly.

import * as THREE from 'three';
import { RARITY_SPECS, type RelicRarity } from '../../sim/campaign/relics';
import type { V3 } from '../../sim/vec';

export interface LootDropKind {
  readonly id: number;
  readonly kind: 'shard' | 'ore' | 'relic' | 'chest';
  readonly rarity: RelicRarity;
  readonly label: string;
  readonly amount: number;
  readonly pos: V3;
}

interface ActiveDrop {
  readonly spec: LootDropKind;
  readonly group: THREE.Group;
  readonly crystal: THREE.Mesh;
  readonly beam: THREE.Mesh;
  readonly halo: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly pos: THREE.Vector3;
  age: number;
  pickedUp: boolean;
  burstAge: number;
}

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uAlpha;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  float y = clamp(vUv.y, 0.0, 1.0);
  float facing = abs(dot(normalize(vNormalView), normalize(vViewPos)));
  float core = pow(facing, 1.65);
  float rise = 0.72 + 0.28 * sin(y * 16.0 - uTime * 5.2 + vUv.x * 6.2832);
  float vFade = smoothstep(0.0, 0.08, y) * pow(max(0.0, 1.0 - y), 1.45);
  float a = core * vFade * rise * uAlpha;
  if (a < 0.004) discard;
  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.90), core * 0.45 * (1.0 - y));
  gl_FragColor = vec4(col * a * 1.45, a);
}
`;

/** Multiplicative-friendly smooth Gaussian light-pool shader (v02-02 lightPoolFalloff). */
const POOL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  if (r >= 1.0) discard;
  float gauss = exp(-(r * r) / (2.0 * 0.42 * 0.42));
  float taper = 1.0 - smoothstep(0.5, 1.0, r);
  float k = gauss * taper * uAlpha;
  if (k < 0.004) discard;
  gl_FragColor = vec4(uColor * k, k);
}
`;

const POOL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BEAM_HEIGHT_BY_RARITY: Readonly<Record<RelicRarity, number>> = {
  common: 2.2,
  uncommon: 3.4,
  rare: 5.0,
  epic: 6.8,
  legendary: 9.2,
  mythic: 11.5,
};

export interface LootPickupEvent {
  readonly drop: LootDropKind;
}

export class LootDropVisuals {
  readonly group = new THREE.Group();
  private readonly drops: ActiveDrop[] = [];
  private nextId = 1;
  private clock = 0;

  private readonly crystalGeo = new THREE.OctahedronGeometry(0.28, 0);
  private readonly chestGeo = new THREE.BoxGeometry(0.72, 0.48, 0.5);
  private readonly beamGeo = new THREE.CylinderGeometry(0.09, 0.34, 1, 14, 1, true).translate(0, 0.5, 0);
  private readonly poolGeo = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2);
  private readonly ringGeo = new THREE.RingGeometry(0.45, 0.58, 28).rotateX(-Math.PI / 2);

  constructor() {
    this.group.name = 'campaign_loot_drops';
  }

  /** Spawns a glowing 3D loot crystal or chest drop with a rarity light-beam pillar. */
  spawn(opts: {
    kind: LootDropKind['kind'];
    rarity: RelicRarity;
    label: string;
    amount: number;
    pos: V3;
  }): LootDropKind {
    // Hard cap active drops to keep GPU draw calls tiny even during intense AoE waves.
    if (this.drops.length >= 28) {
      const oldest = this.drops.shift();
      if (oldest) this.removeDrop(oldest);
    }

    const spec: LootDropKind = {
      id: this.nextId++,
      kind: opts.kind,
      rarity: opts.rarity,
      label: opts.label,
      amount: opts.amount,
      pos: { x: opts.pos.x, y: opts.pos.y, z: opts.pos.z },
    };

    const rSpec = RARITY_SPECS[opts.rarity];
    const col = new THREE.Color(rSpec.glowHex);
    const root = new THREE.Group();
    root.position.set(opts.pos.x, opts.pos.y + 0.05, opts.pos.z);

    const crystalMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: opts.rarity === 'mythic' ? 2.2 : opts.rarity === 'legendary' ? 1.85 : 1.35,
      roughness: 0.2,
      metalness: 0.72,
    });
    const crystal = new THREE.Mesh(opts.kind === 'chest' ? this.chestGeo : this.crystalGeo, crystalMat);
    crystal.position.y = opts.kind === 'chest' ? 0.34 : 0.75;
    crystal.scale.setScalar(opts.kind === 'shard' ? 0.78 : opts.kind === 'relic' ? 1.25 : 1.05);

    const beamHeight = BEAM_HEIGHT_BY_RARITY[opts.rarity] * (opts.kind === 'shard' ? 0.55 : 1);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uColor: { value: col.clone() },
        uTime: { value: this.clock },
        uAlpha: { value: opts.kind === 'shard' ? 0.42 : 0.78 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(this.beamGeo, beamMat);
    beam.scale.set(opts.kind === 'chest' ? 1.6 : 1.0, beamHeight, opts.kind === 'chest' ? 1.6 : 1.0);
    beam.renderOrder = 5;

    const haloMat = new THREE.ShaderMaterial({
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      uniforms: {
        uColor: { value: col.clone() },
        uAlpha: { value: opts.kind === 'shard' ? 0.45 : 0.72 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      toneMapped: false,
    });
    const halo = new THREE.Mesh(this.poolGeo, haloMat);
    halo.position.y = 0.03;
    halo.renderOrder = 3;

    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.05;
    ring.renderOrder = 4;

    root.add(halo, ring, beam, crystal);
    this.group.add(root);

    this.drops.push({
      spec,
      group: root,
      crystal,
      beam,
      halo,
      ring,
      pos: root.position.clone(),
      age: 0,
      pickedUp: false,
      burstAge: 0,
    });
    return spec;
  }

  /**
   * Advances drop bobbing, rarity pillar shimmer, magnetic vacuum toward the player,
   * and pickup burst shockwaves. Returns all drops collected this frame.
   */
  update(dt: number, playerPos: V3 | null, autoVacuum = false): LootPickupEvent[] {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.clock += safeDt;
    const collected: LootPickupEvent[] = [];

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      d.age += safeDt;

      if (d.pickedUp) {
        d.burstAge += safeDt;
        const p = Math.min(1, d.burstAge / 0.36);
        const s = 1 + p * 3.8;
        d.ring.scale.setScalar(s);
        (d.ring.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
        d.crystal.visible = false;
        (d.beam.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = (1 - p) * 0.9;
        (d.halo.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = (1 - p) * 0.75;
        if (p >= 1) {
          this.removeDrop(d);
          this.drops.splice(i, 1);
        }
        continue;
      }

      // Pop-in arc on spawn, then buoyant hover + spin
      const intro = Math.min(1, d.age / 0.35);
      const bounce = Math.sin(intro * Math.PI) * 0.65 * (1 - intro * 0.5);
      d.crystal.position.y = (d.spec.kind === 'chest' ? 0.34 : 0.72) + bounce + Math.sin(this.clock * 3.2 + d.spec.id) * 0.12;
      d.crystal.rotation.y += safeDt * (d.spec.kind === 'chest' ? 0.8 : 2.1);
      d.ring.rotation.z = this.clock * 1.4;
      d.ring.scale.setScalar(0.92 + 0.14 * Math.sin(this.clock * 4 + d.spec.id));
      (d.beam.material as THREE.ShaderMaterial).uniforms.uTime!.value = this.clock;

      // Magnetic pull & auto-collect when player walks within 7.5 m (or instant vacuum at victory)
      if (playerPos && d.age > 0.3) {
        const dx = playerPos.x - d.pos.x;
        const dz = playerPos.z - d.pos.z;
        const dist = Math.hypot(dx, dz);
        const pullRange = autoVacuum ? 200 : 7.5;
        if (dist < pullRange) {
          const pullSpeed = autoVacuum ? 26 : 14 * (1 - dist / pullRange) + 4.5;
          const step = Math.min(dist, pullSpeed * safeDt);
          if (dist > 0.01) {
            d.pos.x += (dx / dist) * step;
            d.pos.z += (dz / dist) * step;
          }
          d.pos.y += (playerPos.y + 0.5 - d.pos.y) * Math.min(1, safeDt * 8);
          d.group.position.copy(d.pos);
        }
        if (dist <= 1.85 || (autoVacuum && dist <= 3.2)) {
          d.pickedUp = true;
          d.burstAge = 0;
          collected.push({ drop: d.spec });
        }
      }
    }
    return collected;
  }

  get count(): number {
    return this.drops.length;
  }

  clear(): void {
    for (const d of this.drops) this.removeDrop(d);
    this.drops.length = 0;
  }

  dispose(): void {
    this.clear();
    this.crystalGeo.dispose();
    this.chestGeo.dispose();
    this.beamGeo.dispose();
    this.poolGeo.dispose();
    this.ringGeo.dispose();
    this.group.removeFromParent();
  }

  private removeDrop(d: ActiveDrop): void {
    (d.crystal.material as THREE.Material).dispose();
    (d.beam.material as THREE.Material).dispose();
    (d.halo.material as THREE.Material).dispose();
    (d.ring.material as THREE.Material).dispose();
    d.group.removeFromParent();
  }
}
