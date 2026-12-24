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
  readonly crystal: THREE.Object3D;
  readonly orbitals: THREE.Mesh[];
  readonly sparks: THREE.Mesh[];
  readonly beamHeight: number;
  readonly ownedMats: THREE.Material[];
  readonly beam: THREE.Mesh;
  readonly halo: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly pos: THREE.Vector3;
  readonly startPos: THREE.Vector3;
  readonly targetPos: THREE.Vector3;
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
  float core = pow(max(0.0, facing), 1.65);
  float rise = 0.72 + 0.28 * sin(y * 16.0 - uTime * 5.2 + vUv.x * 6.2832);
  float helix = pow(max(0.0, 0.5 + 0.5 * sin((vUv.x * 2.0 + y * 2.6) * 6.2832 - uTime * 3.8)), 4.0);
  float vFade = smoothstep(0.0, 0.08, y) * pow(max(0.0, 1.0 - y), 1.42);
  float a = (core * rise + helix * 0.34 * facing) * vFade * uAlpha;
  if (a < 0.004) discard;
  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.90), clamp((core * 0.42 + helix * 0.45) * (1.0 - y * 0.7), 0.0, 1.0));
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

/** Feathered GLSL runic pulse ring replacing flat polygonal rings on loot drops & caches. */
const LOOT_RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0 || r < 0.35) discard;
  float ang = atan(p.y, p.x);
  float band = exp(-pow((r - 0.78) / 0.08, 2.0));
  float ticks = 0.7 + 0.3 * pow(max(0.0, 0.5 + 0.5 * cos(ang * 8.0 + uTime * 2.4)), 3.0);
  float edge = (1.0 - smoothstep(0.86, 1.0, r)) * smoothstep(0.35, 0.55, r);
  float a = clamp(band * ticks * edge * uAlpha, 0.0, 0.9);
  if (a < 0.004) discard;
  vec3 col = mix(uColor, vec3(1.0, 0.96, 0.8), band * 0.45);
  gl_FragColor = vec4(col * a * 1.25, a);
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

interface AscensionPillar {
  readonly group: THREE.Group;
  readonly beam: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly beamMat: THREE.ShaderMaterial;
  readonly ringMat: THREE.ShaderMaterial;
  readonly scale: number;
  age: number;
  readonly duration: number;
}

export class LootDropVisuals {
  readonly group = new THREE.Group();
  private readonly drops: ActiveDrop[] = [];
  private readonly pillars: AscensionPillar[] = [];
  private nextId = 1;
  private clock = 0;

  private readonly crystalGeo = new THREE.OctahedronGeometry(0.28, 0);
  private readonly shardGeo = new THREE.OctahedronGeometry(0.085, 0);
  private readonly sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
  private readonly chestBodyGeo = new THREE.BoxGeometry(0.76, 0.38, 0.52);
  private readonly chestLidGeo = new THREE.CylinderGeometry(0.25, 0.28, 0.76, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
  private readonly chestStrapGeo = new THREE.BoxGeometry(0.085, 0.44, 0.55);
  private readonly chestBandGeo = new THREE.BoxGeometry(0.8, 0.06, 0.56);
  private readonly chestGemGeo = new THREE.OctahedronGeometry(0.11, 0);
  private readonly beamGeo = new THREE.CylinderGeometry(0.09, 0.34, 1, 14, 1, true).translate(0, 0.5, 0);
  private readonly poolGeo = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2);
  private readonly ringGeo = new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2);

  constructor() {
    this.group.name = 'campaign_loot_drops';
  }

  /** Spawns a glowing 3D loot crystal or sculpted Gothic Reliquary Coffer with a rarity light-beam pillar. */
  spawn(opts: {
    kind: LootDropKind['kind'];
    rarity: RelicRarity;
    label: string;
    amount: number;
    pos: V3;
    origin?: V3;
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
    const startVec = opts.origin
      ? new THREE.Vector3(opts.origin.x, opts.origin.y + 0.35, opts.origin.z)
      : new THREE.Vector3(opts.pos.x, opts.pos.y + 0.05, opts.pos.z);
    const targetVec = new THREE.Vector3(opts.pos.x, opts.pos.y + 0.05, opts.pos.z);
    root.position.copy(startVec);

    const ownedMats: THREE.Material[] = [];
    const crystalMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: opts.rarity === 'mythic' ? 2.2 : opts.rarity === 'legendary' ? 1.85 : 1.35,
      roughness: 0.2,
      metalness: 0.72,
    });
    ownedMats.push(crystalMat);

    let crystal: THREE.Object3D;
    if (opts.kind === 'chest') {
      // Sculpted Gothic Obsidian-and-Gold 3D Reliquary Coffer with glowing central Oath Lock diamond!
      const coffer = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x221824, roughness: 0.44, metalness: 0.58 });
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xe2b44c,
        emissive: col,
        emissiveIntensity: 0.32,
        roughness: 0.26,
        metalness: 0.88,
      });
      ownedMats.push(bodyMat, goldMat);
      const body = new THREE.Mesh(this.chestBodyGeo, bodyMat);
      body.position.y = 0.19;
      body.castShadow = true;
      const lid = new THREE.Mesh(this.chestLidGeo, bodyMat);
      lid.position.y = 0.38;
      lid.castShadow = true;
      const band = new THREE.Mesh(this.chestBandGeo, goldMat);
      band.position.y = 0.38;
      for (const sx of [-0.24, 0.24]) {
        const strap = new THREE.Mesh(this.chestStrapGeo, goldMat);
        strap.position.set(sx, 0.22, 0);
        coffer.add(strap);
      }
      const lockGem = new THREE.Mesh(this.chestGemGeo, crystalMat);
      lockGem.position.set(0, 0.38, 0.29);
      const backGem = new THREE.Mesh(this.chestGemGeo, crystalMat);
      backGem.position.set(0, 0.38, -0.29);
      coffer.add(body, lid, band, lockGem, backGem);
      coffer.position.y = 0.06;
      crystal = coffer;
    } else {
      const mesh = new THREE.Mesh(this.crystalGeo, crystalMat);
      mesh.position.y = 0.75;
      mesh.scale.setScalar(opts.kind === 'shard' ? 0.78 : opts.kind === 'relic' ? 1.25 : 1.05);
      crystal = mesh;
    }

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

    const ringMat = new THREE.ShaderMaterial({
      name: 'loot_ring_glsl',
      vertexShader: POOL_VERT,
      fragmentShader: LOOT_RING_FRAG,
      uniforms: {
        uColor: { value: col.clone() },
        uTime: { value: this.clock },
        uAlpha: { value: opts.kind === 'chest' ? 0.88 : 0.72 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.05;
    ring.scale.setScalar(opts.kind === 'chest' ? 1.35 : 0.92);
    ring.renderOrder = 4;

    const orbitals: THREE.Mesh[] = [];
    const sparks: THREE.Mesh[] = [];
    const isHighTier = opts.rarity === 'epic' || opts.rarity === 'legendary' || opts.rarity === 'mythic' || opts.kind === 'chest';
    if (isHighTier) {
      const orbCount = opts.rarity === 'mythic' || opts.kind === 'chest' ? 4 : opts.rarity === 'legendary' ? 3 : 2;
      const sparkCount = opts.rarity === 'mythic' || opts.kind === 'chest' ? 6 : 4;
      const sparkMat = new THREE.MeshBasicMaterial({
        color: col.clone().lerp(new THREE.Color(0xfff6d4), 0.52),
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      ownedMats.push(sparkMat);
      for (let oi = 0; oi < orbCount; oi++) {
        const orb = new THREE.Mesh(this.shardGeo, crystalMat);
        orb.scale.set(0.75, 1.35, 0.75);
        root.add(orb);
        orbitals.push(orb);
      }
      for (let si = 0; si < sparkCount; si++) {
        const sp = new THREE.Mesh(this.sparkGeo, sparkMat);
        sp.renderOrder = 6;
        root.add(sp);
        sparks.push(sp);
      }
    }

    root.add(halo, ring, beam, crystal);
    this.group.add(root);

    this.drops.push({
      spec,
      group: root,
      crystal,
      orbitals,
      sparks,
      beamHeight,
      ownedMats,
      beam,
      halo,
      ring,
      pos: targetVec.clone(),
      startPos: startVec,
      targetPos: targetVec,
      age: 0,
      pickedUp: false,
      burstAge: 0,
    });
    return spec;
  }

  /**
   * Erupts a towering 26 m volumetric Golden Ascension Pillar & expanding runic shockwave ring
   * at a slain Story Boss's throne (dissolves smoothly over 2.8s with clean GPU disposal).
   */
  spawnBossAscensionPillar(pos: V3, accentHex = 0xffcf5c, scale = 1): void {
    const col = new THREE.Color(accentHex).lerp(new THREE.Color(0xffdf7a), 0.45);
    const g = new THREE.Group();
    g.name = 'boss_ascension_pillar';
    g.position.set(pos.x, pos.y + 0.04, pos.z);

    const beamMat = new THREE.ShaderMaterial({
      name: 'boss_ascension_beam_glsl',
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uColor: { value: col.clone() },
        uTime: { value: this.clock },
        uAlpha: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(this.beamGeo, beamMat);
    beam.scale.set(4.4 * scale, 26 * scale, 4.4 * scale);
    beam.renderOrder = 6;

    const ringMat = new THREE.ShaderMaterial({
      name: 'boss_ascension_ring_glsl',
      vertexShader: POOL_VERT,
      fragmentShader: LOOT_RING_FRAG,
      uniforms: {
        uColor: { value: col.clone() },
        uTime: { value: this.clock },
        uAlpha: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.06;
    ring.renderOrder = 5;

    g.add(beam, ring);
    this.group.add(g);
    this.pillars.push({ group: g, beam, ring, beamMat, ringMat, scale, age: 0, duration: scale < 0.8 ? 1.65 : 2.8 });
  }

  /**
   * Advances drop bobbing, parabolic fountain arc, rarity pillar shimmer, magnetic vacuum toward the player,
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
        (d.ring.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = (1 - p) * 0.95;
        d.crystal.visible = false;
        for (const o of d.orbitals) o.visible = false;
        for (const sp of d.sparks) sp.visible = false;
        (d.beam.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = (1 - p) * 0.9;
        (d.halo.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = (1 - p) * 0.75;
        if (p >= 1) {
          this.removeDrop(d);
          this.drops.splice(i, 1);
        }
        continue;
      }

      // Parabolic outward fountain arc on spawn (0..0.46s), then buoyant hover + spin
      const intro = Math.min(1, d.age / 0.46);
      const easeOut = 1 - (1 - intro) * (1 - intro);
      if (intro < 1) {
        d.pos.lerpVectors(d.startPos, d.targetPos, easeOut);
        d.group.position.copy(d.pos);
      }
      const bounce = Math.sin(intro * Math.PI) * (d.spec.kind === 'chest' ? 1.15 : 0.85);
      d.crystal.position.y = (d.spec.kind === 'chest' ? 0.08 : 0.72) + bounce + Math.sin(this.clock * 3.2 + d.spec.id) * (d.spec.kind === 'chest' ? 0.06 : 0.12);
      d.crystal.rotation.y += safeDt * (d.spec.kind === 'chest' ? 0.65 : 2.1);
      d.ring.rotation.y = this.clock * 1.1;
      const baseRingScale = d.spec.kind === 'chest' ? 1.32 : 0.92;
      d.ring.scale.setScalar(baseRingScale * (0.94 + 0.1 * Math.sin(this.clock * 4 + d.spec.id)));
      (d.ring.material as THREE.ShaderMaterial).uniforms.uTime!.value = this.clock;
      (d.beam.material as THREE.ShaderMaterial).uniforms.uTime!.value = this.clock;
      // Orbiting rarity crown shards + spiraling rising sparks on Epic/Legendary/Mythic drops & Coffers
      const baseR = d.spec.kind === 'chest' ? 0.82 : 0.56;
      const baseY = d.spec.kind === 'chest' ? 0.62 : 0.82;
      for (let oi = 0; oi < d.orbitals.length; oi++) {
        const orb = d.orbitals[oi]!;
        const ang = this.clock * 2.1 + (oi * Math.PI * 2) / d.orbitals.length;
        orb.position.set(
          Math.cos(ang) * baseR,
          baseY + bounce * 0.75 + Math.sin(this.clock * 3.8 + oi * 1.7) * 0.14,
          Math.sin(ang) * baseR,
        );
        orb.rotation.y = -ang * 1.5;
        orb.rotation.z = Math.sin(this.clock * 2.4 + oi) * 0.25;
      }
      const maxH = Math.max(1.8, d.beamHeight * 0.62);
      for (let si = 0; si < d.sparks.length; si++) {
        const sp = d.sparks[si]!;
        const phase = (this.clock * 0.55 + si / d.sparks.length) % 1;
        const spiralAng = phase * Math.PI * 4 + si * 1.1;
        const spiralR = (0.36 + 0.16 * Math.sin(phase * Math.PI)) * (d.spec.kind === 'chest' ? 1.35 : 1.0);
        sp.position.set(Math.cos(spiralAng) * spiralR, 0.25 + phase * maxH, Math.sin(spiralAng) * spiralR);
        const sc = Math.sin(phase * Math.PI) * 1.15;
        sp.scale.setScalar(Math.max(0.01, sc));
        sp.rotation.y = spiralAng;
      }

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

    // Advance Boss Ascension Pillar climaxes
    for (let i = this.pillars.length - 1; i >= 0; i--) {
      const p = this.pillars[i]!;
      p.age += safeDt;
      const u = Math.min(1, p.age / p.duration);
      const swell = Math.min(1, p.age / 0.28);
      const fade = u < 0.2 ? swell : Math.pow(Math.max(0, 1 - (u - 0.2) / 0.8), 1.4);
      p.beamMat.uniforms.uTime!.value = this.clock * 1.8;
      p.beamMat.uniforms.uAlpha!.value = fade * 0.92;
      const width = 4.6 * p.scale * (0.4 + 0.6 * swell) * (1 - u * 0.32);
      p.beam.scale.set(width, 26 * p.scale * (0.35 + 0.65 * swell), width);
      p.ringMat.uniforms.uTime!.value = this.clock * 2.2;
      p.ringMat.uniforms.uAlpha!.value = fade * 0.95;
      p.ring.scale.setScalar((1.4 + u * 8.5) * p.scale);
      p.ring.rotation.y = this.clock * 1.4;
      if (u >= 1) {
        p.beamMat.dispose();
        p.ringMat.dispose();
        p.group.removeFromParent();
        this.pillars.splice(i, 1);
      }
    }

    return collected;
  }

  get count(): number {
    return this.drops.length + this.pillars.length;
  }

  /** Returns active uncollected Oath Cache coffers in the world for proximity treasure waypoints. */
  activeCaches(): ReadonlyArray<{ id: number; label: string; rarity: RelicRarity; pos: V3 }> {
    const out: Array<{ id: number; label: string; rarity: RelicRarity; pos: V3 }> = [];
    for (const d of this.drops) {
      if (d.spec.kind === 'chest') {
        out.push({ id: d.spec.id, label: d.spec.label, rarity: d.spec.rarity, pos: d.spec.pos });
      }
    }
    return out;
  }

  clear(): void {
    for (const d of this.drops) this.removeDrop(d);
    this.drops.length = 0;
    for (const p of this.pillars) {
      p.beamMat.dispose();
      p.ringMat.dispose();
      p.group.removeFromParent();
    }
    this.pillars.length = 0;
  }

  dispose(): void {
    this.clear();
    this.crystalGeo.dispose();
    this.shardGeo.dispose();
    this.sparkGeo.dispose();
    this.chestBodyGeo.dispose();
    this.chestLidGeo.dispose();
    this.chestStrapGeo.dispose();
    this.chestBandGeo.dispose();
    this.chestGemGeo.dispose();
    this.beamGeo.dispose();
    this.poolGeo.dispose();
    this.ringGeo.dispose();
    this.group.removeFromParent();
  }

  private removeDrop(d: ActiveDrop): void {
    for (const m of d.ownedMats) m.dispose();
    (d.beam.material as THREE.Material).dispose();
    (d.halo.material as THREE.Material).dispose();
    (d.ring.material as THREE.Material).dispose();
    d.group.removeFromParent();
  }
}
