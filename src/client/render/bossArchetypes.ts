// Six bespoke sculpted dark-fantasy PBR procedural 3D Boss Archetypes for Oathfire's
// 6-Act Chronicles Campaign (`warlord`, `kilnHerald`, `inquisitor`, `forgemaster`, `blightstalker`, `sentinel`),
// complementing Malrik's `sovereign` rig in `raidAssets.ts` (7 unique 3D Boss silhouettes total).
// Every rig conforms strictly to `RaidRigInstance` & `RaidRigParts` so full attack kinematics,
// Stagger kneel, Phase 1/2/3 flares, hit flash, Fresnel silhouette rim, and contact shadows work seamlessly.

import * as THREE from 'three';
import type { BossVisualArchetype } from '../../sim/campaign';
import {
  type RaidInstanceOptions,
  type RaidRigInstance,
  type RaidRigParts,
  createProceduralRaidRig,
} from './raidAssets';
import { Skin } from './rig';

export interface CampaignBossRigOptions extends RaidInstanceOptions {
  readonly armorHex?: number;
  readonly accentHex?: number;
}

interface BossCtx {
  skin: Skin;
  ownedGeometries: THREE.BufferGeometry[];
  ownedMaterials: THREE.Material[];
  emissiveMaterials: THREE.MeshStandardMaterial[];
  auraNodes: THREE.Mesh[];
}

interface BossPalette {
  armor: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  core: THREE.MeshStandardMaterial;
  rune: THREE.MeshStandardMaterial;
}

const makeContactShadow = (ctx: BossCtx, rx: number, rz = rx, darkness = 0.66): THREE.Mesh => {
  const geo = new THREE.PlaneGeometry(rx * 2, rz * 2);
  geo.rotateX(-Math.PI / 2);
  ctx.ownedGeometries.push(geo);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uDarkness: { value: darkness } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDarkness;
      varying vec2 vUv;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, pow(max(0.0, 1.0 - r2), 1.65) * uDarkness);
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  ctx.ownedMaterials.push(mat);
  const disc = new THREE.Mesh(geo, mat);
  disc.name = 'contact_shadow';
  disc.position.y = 0.03;
  disc.renderOrder = 1;
  return disc;
};

const makePalette = (ctx: BossCtx, armorHex: number, accentHex: number, clothHex: number, trimHex = 0xc89a4e): BossPalette => {
  const make = (params: THREE.MeshStandardMaterialParameters, trackEmissive = false): THREE.MeshStandardMaterial => {
    const base = new THREE.MeshStandardMaterial(params);
    const worn = ctx.skin.wear(base);
    base.dispose();
    worn.metalness = params.metalness ?? 0.45;
    worn.roughness = params.roughness ?? 0.48;
    if (params.emissive !== undefined) worn.emissive.set(params.emissive);
    if (params.emissiveIntensity !== undefined) worn.emissiveIntensity = params.emissiveIntensity;
    if (params.flatShading !== undefined) worn.flatShading = params.flatShading;
    if (trackEmissive) ctx.emissiveMaterials.push(worn);
    return worn;
  };
  const darkColor = new THREE.Color(armorHex).multiplyScalar(0.58);
  return {
    armor: make({ color: armorHex, metalness: 0.7, roughness: 0.34, flatShading: false }),
    dark: make({ color: darkColor, metalness: 0.32, roughness: 0.62, flatShading: false }),
    trim: make({ color: trimHex, metalness: 0.88, roughness: 0.24, flatShading: false }),
    cloth: make({ color: clothHex, metalness: 0.08, roughness: 0.84 }),
    core: make({ color: accentHex, emissive: accentHex, emissiveIntensity: 1.65, metalness: 0.14, roughness: 0.22 }, true),
    rune: make({ color: accentHex, emissive: accentHex, emissiveIntensity: 1.05, metalness: 0.24, roughness: 0.3 }, true),
  };
};

const part = (
  ctx: BossCtx,
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  name: string,
  pos: readonly [number, number, number] = [0, 0, 0],
  rot: readonly [number, number, number] = [0, 0, 0],
  scale: readonly [number, number, number] = [1, 1, 1],
  aura = false,
): THREE.Mesh => {
  ctx.ownedGeometries.push(geo);
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  if (aura) ctx.auraNodes.push(m);
  return m;
};

const shieldPlate = (w: number, h: number, d: number): THREE.ExtrudeGeometry => {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();
  s.moveTo(0, hh);
  s.lineTo(hw, hh * 0.56);
  s.lineTo(hw * 0.84, -hh * 0.62);
  s.lineTo(0, -hh);
  s.lineTo(-hw * 0.84, -hh * 0.62);
  s.lineTo(-hw, hh * 0.56);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: Math.min(w, h) * 0.07,
    bevelSize: Math.min(w, h) * 0.05,
    bevelSegments: 2,
  });
  g.center();
  return g;
};

const buildHeavyLegs = (ctx: BossCtx, bodyPivot: THREE.Object3D, p: BossPalette, hipY: number, stanceX = 0.48): { legLeft: THREE.Group; legRight: THREE.Group } => {
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * stanceX, -0.1, 0);
    bodyPivot.add(leg);
    const total = hipY - 0.1;
    const thighH = total * 0.48;
    const shinH = total * 0.44;
    part(ctx, leg, new THREE.SphereGeometry(0.3, 12, 8), p.dark, 'hip_socket', [0, -0.04, 0]);
    part(ctx, leg, new THREE.CylinderGeometry(0.28, 0.24, thighH, 12), p.armor, 'thigh', [0, -thighH * 0.5, 0]);
    part(ctx, leg, shieldPlate(0.36, thighH * 0.68, 0.08), p.armor, 'thigh_cuisse', [0, -thighH * 0.48, 0.2], [0.06, 0, 0]);
    part(ctx, leg, new THREE.BoxGeometry(0.05, thighH * 0.58, 0.055), p.trim, 'thigh_ridge', [0, -thighH * 0.48, 0.26], [0.06, 0, 0]);
    part(ctx, leg, new THREE.SphereGeometry(0.23, 10, 8), p.dark, 'knee_joint', [0, -thighH, 0.04]);
    part(ctx, leg, shieldPlate(0.36, 0.34, 0.14), p.trim, 'knee', [0, -thighH, 0.22], [0.14, 0, 0]);
    part(ctx, leg, new THREE.ConeGeometry(0.075, 0.22, 6), p.trim, 'knee_spur', [0, -thighH + 0.02, 0.36], [Math.PI / 2 - 0.14, 0, 0]);
    part(ctx, leg, new THREE.CylinderGeometry(0.25, 0.28, shinH, 12), p.armor, 'greave', [0, -thighH - shinH * 0.48, -0.02]);
    part(ctx, leg, new THREE.BoxGeometry(0.42, 0.22, 0.66), p.dark, 'boot', [0, -total + 0.11, 0.12]);
    part(ctx, leg, new THREE.ConeGeometry(0.21, 0.28, 8), p.trim, 'boot_toe', [0, -total + 0.11, 0.48], [Math.PI / 2, 0, 0]);
    part(ctx, leg, new THREE.BoxGeometry(0.44, 0.08, 0.7), p.trim, 'boot_trim', [0, -total + 0.04, 0.13]);
    return leg;
  };
  return { legLeft: makeLeg(-1), legRight: makeLeg(1) };
};

// ---------------------------------------------------------------------------
// 1. WARLORD — Siege Juggernaut with Twin Bull-Horns, Tower Shield & Cinder Battleaxe
// ---------------------------------------------------------------------------
const buildWarlordRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x3b2c2a, opts?.accentHex ?? 0xff7b28, 0x5c1f1a, 0xd49c48);
  const root = new THREE.Group();
  root.name = 'boss_warlord';
  const contactShadow = makeContactShadow(ctx, 1.62, 1.62, 0.66);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 1.76, 0);
  root.add(bodyPivot);

  const { legLeft, legRight } = buildHeavyLegs(ctx, bodyPivot, p, 1.76, 0.52);

  // Broad siege torso + spiked war-belt + armored waist tassets + pelt mantle
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.96, 0.64, 1.18, 16), p.armor, 'torso', [0, 0.76, 0]);
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.7, 0.68, 0.22, 16), p.trim, 'war_belt', [0, 0.08, 0]);
  part(ctx, bodyPivot, shieldPlate(0.62, 0.88, 0.08), p.cloth, 'war_tabard_front', [0, -0.44, 0.5], [0.08, 0, 0]);
  part(ctx, bodyPivot, shieldPlate(0.66, 0.92, 0.05), p.trim, 'war_tabard_trim', [0, -0.44, 0.46], [0.08, 0, 0]);
  for (const side of [-1, 1] as const) {
    part(ctx, bodyPivot, shieldPlate(0.54, 0.66, 0.12), p.armor, `war_tasset_${side}`, [side * 0.66, -0.26, 0.18], [0, side * 0.45, side * -0.18]);
    part(ctx, bodyPivot, shieldPlate(0.58, 0.14, 0.14), p.trim, `war_tasset_trim_${side}`, [side * 0.68, -0.54, 0.18], [0, side * 0.45, side * -0.18]);
  }
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.68, 0.64, 0.38, 16), p.dark, 'pelvis_guard', [0, -0.02, 0]);
  part(ctx, bodyPivot, shieldPlate(1.56, 1.02, 0.28), p.armor, 'chest_slab', [0, 0.84, 0.56]);
  for (const side of [-1, 1] as const) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.4, 0.065, 0.1), p.trim, `chest_rib_hi_${side}`, [side * 0.46, 1.08, 0.74], [0, side * -0.18, side * 0.24]);
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.36, 0.06, 0.1), p.trim, `chest_rib_lo_${side}`, [side * 0.44, 0.64, 0.74], [0, side * -0.18, side * -0.22]);
  }
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.24, 1), p.core, 'hearth_core', [0, 0.86, 0.83], [0, 0, 0], [0.95, 1.15, 0.44], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.32, 0.044, 10, 24), p.trim, 'hearth_bezel', [0, 0.86, 0.84]);
  for (const ox of [-0.14, 0, 0.14]) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.048, 0.54, 0.07), p.dark, `hearth_bar_${ox}`, [ox, 0.86, 0.88]);
  }
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.35, 0.022, 8, 28), p.rune, 'hearth_ring', [0, 0.86, 0.905], [0, 0, 0], [1, 1, 1], true);

  // Draped 3-panel Siege Warlord Mantle with gilded spine bar, emblem clasp & bronze-trimmed side wings (cleanly proud, zero Z-clip!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 1.32, -0.5);
  bodyPivot.add(tailPivot);
  part(ctx, tailPivot, shieldPlate(0.84, 2.02, 0.055), p.cloth, 'warlord_cloak', [0, -1.0, -0.14], [0.18, 0, 0]);
  part(ctx, tailPivot, new THREE.BoxGeometry(0.075, 1.56, 0.065), p.trim, 'cloak_spine_gold', [0, -0.98, -0.255], [0.18, 0, 0]);
  part(ctx, tailPivot, new THREE.OctahedronGeometry(0.15, 0), p.core, 'cloak_ember_clasp', [0, -0.34, -0.155], [0.18, 0, 0], [1.05, 1.35, 0.42], true);
  part(ctx, tailPivot, new THREE.TorusGeometry(0.24, 0.024, 8, 20), p.rune, 'cloak_sigil_ring', [0, -0.78, -0.295], [0.18, 0, 0], [1, 1, 1], true);
  for (const side of [-1, 1] as const) {
    part(ctx, tailPivot, shieldPlate(0.46, 1.72, 0.048), p.cloth, `warlord_cloak_wing_${side}`, [side * 0.52, -0.88, -0.06], [0.18, side * 0.34, side * -0.18]);
    part(ctx, tailPivot, new THREE.BoxGeometry(0.055, 1.58, 0.06), p.trim, `warlord_cloak_trim_${side}`, [side * 0.7, -0.86, -0.04], [0.18, side * 0.34, side * -0.18]);
  }
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.76, 0.14, 10, 24), p.dark, 'pelt_mantle', [0, 1.38, -0.04], [Math.PI / 2 + 0.15, 0, 0]);

  // Sculpted Horned Siege Greathelm with domed brow
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.52, 0.06);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.CylinderGeometry(0.32, 0.38, 0.54, 14), p.armor, 'helm', [0, 0.26, 0]);
  part(ctx, headPivot, new THREE.SphereGeometry(0.33, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), p.trim, 'helm_dome', [0, 0.48, 0]);
  part(ctx, headPivot, new THREE.BoxGeometry(0.38, 0.07, 0.08), p.core, 'visor_glow', [0, 0.3, 0.35], [0, 0, 0], [1, 1, 1], true);
  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.42, 0);
  headPivot.add(crownPivot);
  for (const side of [-1, 1] as const) {
    part(ctx, crownPivot, new THREE.ConeGeometry(0.12, 0.86, 10), p.trim, `bull_horn_a_${side}`, [side * 0.46, 0.22, 0.04], [0.18, 0, side * -0.95]);
    part(ctx, crownPivot, new THREE.ConeGeometry(0.082, 0.62, 10), p.trim, `bull_horn_b_${side}`, [side * 0.84, 0.56, 0.18], [0.35, 0, side * -0.32]);
  }

  // Massive spiked shoulder pauldrons & arms
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 1.18, 1.24, 0);
    bodyPivot.add(arm);
    part(ctx, arm, new THREE.SphereGeometry(0.5, 14, 10), p.armor, 'pauldron', [side * 0.1, 0.14, 0], [0, 0, side * -0.22], [1.22, 0.92, 1.1]);
    part(ctx, arm, new THREE.TorusGeometry(0.46, 0.055, 8, 18), p.trim, 'pauldron_rim', [side * 0.1, -0.02, 0], [Math.PI / 2, side * 0.22, 0]);
    part(ctx, arm, new THREE.ConeGeometry(0.11, 0.52, 8), p.trim, 'pauldron_spike', [side * 0.42, 0.48, 0], [0, 0, side * -0.58]);
    part(ctx, arm, new THREE.CylinderGeometry(0.28, 0.22, 0.72, 14), p.armor, 'upper_arm', [side * 0.12, -0.38, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.22, 10, 8), p.dark, 'elbow_couter', [side * 0.13, -0.72, -0.04]);
    part(ctx, arm, new THREE.ConeGeometry(0.08, 0.26, 6), p.trim, 'elbow_spur', [side * 0.24, -0.72, -0.22], [-Math.PI / 2, 0, side * -0.32]);
    part(ctx, arm, new THREE.CylinderGeometry(0.23, 0.28, 0.7, 14), p.dark, 'forearm', [side * 0.14, -1.02, 0.08], [-0.14, 0, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.28, 0.046, 8, 18), p.trim, 'wrist_cuff', [side * 0.14, -1.28, 0.12], [Math.PI / 2 - 0.14, 0, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.22, 12, 10), p.trim, 'gauntlet', [side * 0.14, -1.46, 0.14], [0, 0, 0], [1.05, 0.96, 1.12]);
    part(ctx, arm, new THREE.ConeGeometry(0.065, 0.22, 8), p.trim, 'gauntlet_spur', [side * 0.14, -1.48, 0.36], [Math.PI / 2, 0, 0]);
    return arm;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  // Left-arm Battered Siege Tower Shield with molten ram-boss
  const shieldPivot = new THREE.Group();
  shieldPivot.name = 'shield_pivot';
  shieldPivot.position.set(-0.38, -0.96, 0.24);
  shieldPivot.rotation.set(0.08, -0.32, 0.08);
  armLeft.add(shieldPivot);
  part(ctx, shieldPivot, shieldPlate(1.26, 2.25, 0.16), p.armor, 'tower_shield', [0, 0, 0]);
  part(ctx, shieldPivot, shieldPlate(1.06, 1.98, 0.06), p.trim, 'tower_shield_frame', [0, 0, 0.095]);
  part(ctx, shieldPivot, shieldPlate(0.9, 1.76, 0.05), p.armor, 'tower_shield_field', [0, 0, 0.125]);
  part(ctx, shieldPivot, new THREE.BoxGeometry(0.11, 1.88, 0.06), p.trim, 'tower_shield_vrib', [0, 0, 0.19]);
  part(ctx, shieldPivot, new THREE.BoxGeometry(0.98, 0.11, 0.06), p.trim, 'tower_shield_hrib', [0, 0.18, 0.19]);
  part(ctx, shieldPivot, new THREE.TorusGeometry(0.28, 0.044, 8, 20), p.trim, 'tower_shield_collar', [0, 0.18, 0.21]);
  part(ctx, shieldPivot, new THREE.ConeGeometry(0.2, 0.34, 8), p.core, 'shield_boss', [0, 0.18, 0.28], [Math.PI / 2, 0, 0], [1, 1, 1], true);
  for (const s of [-1, 1] as const) {
    part(ctx, shieldPivot, new THREE.ConeGeometry(0.075, 0.28, 6), p.trim, `tower_shield_horn_${s}`, [s * 0.44, 1.06, 0.04], [0, 0, s * -0.22]);
  }

  // Right-arm Colossal Double-Bitted Cinder-Cleaver Battleaxe (smooth 12-seg iron haft)
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.14, -1.48, 0.2);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, -0.06);
  armRight.add(weaponPivot);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.075, 0.085, 3.1, 12), p.dark, 'axe_haft', [0, 0.95, 0]);
  part(ctx, weaponPivot, new THREE.TorusGeometry(0.11, 0.032, 8, 16), p.trim, 'axe_collar', [0, 1.56, 0], [Math.PI / 2, 0, 0]);
  part(ctx, weaponPivot, new THREE.OctahedronGeometry(0.16, 0), p.trim, 'axe_pommel', [0, -0.62, 0]);
  for (const s of [-1, 1] as const) {
    part(ctx, weaponPivot, shieldPlate(0.88, 1.06, 0.12), p.armor, `axe_blade_${s}`, [s * 0.5, 2.02, 0], [0, 0, s * -0.18]);
    part(ctx, weaponPivot, new THREE.BoxGeometry(0.14, 0.96, 0.15), p.core, `axe_edge_${s}`, [s * 0.92, 2.02, 0], [0, 0, s * -0.18], [1, 1, 1], true);
  }
  part(ctx, weaponPivot, new THREE.ConeGeometry(0.16, 0.56, 4), p.trim, 'axe_spear_tip', [0, 2.74, 0]);

  return {
    root, bodyPivot, headPivot, crownPivot, armLeft, armRight, weaponPivot, shieldPivot, legLeft, legRight, tailPivot,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

// ---------------------------------------------------------------------------
// 2. KILN HERALD — Levitating 6-Wing Flame Seraph with Censers & Sun-Spear
// ---------------------------------------------------------------------------
const buildKilnHeraldRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x2b1d28, opts?.accentHex ?? 0xff5a22, 0x3b1318, 0xe8b24c);
  const root = new THREE.Group();
  root.name = 'boss_kiln_herald';
  const contactShadow = makeContactShadow(ctx, 1.48, 1.48, 0.52);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 2.05, 0); // Levitates visibly above ground
  root.add(bodyPivot);

  // Flowing smooth 16-seg armored seraph robe skirt with gilded brocade stole ribs + obsidian chest reliquary
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.56, 1.08, 1.62, 16, 1, true), p.cloth, 'seraph_skirt', [0, -0.78, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    part(ctx, bodyPivot, shieldPlate(0.32, 1.48, 0.045), p.armor, `seraph_brocade_${i}`, [Math.sin(a) * 0.78, -0.78, Math.cos(a) * 0.78], [Math.cos(a) * -0.28, a, Math.sin(a) * 0.28]);
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.055, 1.38, 0.06), p.trim, `seraph_brocade_trim_${i}`, [Math.sin(a) * 0.82, -0.78, Math.cos(a) * 0.82], [Math.cos(a) * -0.28, a, Math.sin(a) * 0.28]);
  }
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.62, 0.055, 8, 24), p.trim, 'seraph_sash', [0, 0.04, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.94, 0.036, 10, 28), p.rune, 'levitation_ring', [0, -1.62, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(1.16, 0.032, 8, 28), p.trim, 'levitation_outer_ring', [0, -1.64, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.68, 0.46, 1.14, 14), p.armor, 'cuirass', [0, 0.62, 0]);
  part(ctx, bodyPivot, shieldPlate(0.96, 0.84, 0.16), p.armor, 'seraph_breastplate', [0, 0.68, 0.42]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.54, 0.08, 10, 24), p.trim, 'seraph_collar', [0, 1.2, 0], [Math.PI / 2 + 0.14, 0, 0]);
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.22, 1), p.core, 'kiln_heart', [0, 0.68, 0.61], [0, 0, 0], [0.85, 1.25, 0.44], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.29, 0.036, 10, 24), p.trim, 'kiln_bezel', [0, 0.68, 0.62]);
  for (const a of [-0.6, 0.6]) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.045, 0.52, 0.055), p.dark, `kiln_mullion_${a}`, [0, 0.68, 0.655], [0, 0, a]);
  }
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.34, 0.02, 8, 28), p.rune, 'kiln_halo', [0, 0.68, 0.675], [0, 0, 0], [1, 1, 1], true);

  // Six sweeping articulated Dark-Iron & Satin-Gold Flame-Pinion Seraph Wings (zero specular or bloom blowout!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 1.05, -0.38);
  bodyPivot.add(tailPivot);
  part(ctx, tailPivot, shieldPlate(0.46, 0.96, 0.1), p.trim, 'dorsal_wing_harness', [0, -0.14, -0.14]);
  part(ctx, tailPivot, new THREE.OctahedronGeometry(0.14, 0), p.rune, 'dorsal_harness_gem', [0, 0.04, -0.22], [0, 0, 0], [0.85, 1.25, 0.5], true);
  for (const side of [-1, 1] as const) {
    for (let w = 0; w < 3; w++) {
      const span = 1.72 - w * 0.24;
      const yOff = 0.58 - w * 0.46;
      const zTilt = side * -(0.35 + w * 0.34);
      part(ctx, tailPivot, new THREE.SphereGeometry(0.14, 10, 8), p.trim, `wing_socket_${side}_${w}`, [side * 0.42, yOff + 0.06, -0.14 - w * 0.06]);
      part(ctx, tailPivot, shieldPlate(span, 0.32 - w * 0.02, 0.055), p.dark, `wing_pinion_${side}_${w}`, [side * (0.56 + span * 0.42), yOff, -0.18 - w * 0.08], [0.16, side * -0.22, zTilt]);
      part(ctx, tailPivot, new THREE.BoxGeometry(span * 0.96, 0.052, 0.07), p.trim, `wing_rib_${side}_${w}`, [side * (0.56 + span * 0.42), yOff + 0.1, -0.18 - w * 0.08], [0.16, side * -0.22, zTilt]);
      part(ctx, tailPivot, new THREE.BoxGeometry(span * 0.78, 0.032, 0.055), p.rune, `wing_flame_${side}_${w}`, [side * (0.6 + span * 0.44), yOff - 0.14, -0.18 - w * 0.08], [0.16, side * -0.22, zTilt], [1, 1, 1], true);
    }
  }

  // Veiled Iron Furnace-Mask Head + Domed Crest + Orbiting Halo Crown
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.32, 0.04);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.CylinderGeometry(0.25, 0.33, 0.56, 14), p.armor, 'furnace_mask', [0, 0.28, 0]);
  part(ctx, headPivot, new THREE.SphereGeometry(0.26, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), p.trim, 'mask_crown_cap', [0, 0.54, 0]);
  part(ctx, headPivot, new THREE.BoxGeometry(0.065, 0.36, 0.08), p.core, 'mask_slit', [0, 0.28, 0.31], [0, 0, 0], [1, 1, 1], true);
  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.54, -0.12);
  headPivot.add(crownPivot);
  part(ctx, crownPivot, new THREE.TorusGeometry(0.58, 0.026, 10, 28), p.rune, 'seraph_halo', [0, 0.1, 0], [0, 0, 0], [1, 1, 1], true);
  part(ctx, crownPivot, new THREE.TorusGeometry(0.44, 0.036, 8, 24), p.trim, 'seraph_halo_inner', [0, 0.1, 0.02]);

  // Slender Armored Seraph Arms + Orbiting Astrolabe Censer (Left) & Blazing Sun-Spear (Right)
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.88, 1.12, 0);
    bodyPivot.add(arm);
    part(ctx, arm, new THREE.ConeGeometry(0.38, 0.62, 12), p.trim, 'mantle_cap', [side * 0.1, 0.18, 0], [0, 0, side * -0.35]);
    part(ctx, arm, new THREE.CylinderGeometry(0.17, 0.14, 0.68, 12), p.armor, 'upper_arm', [side * 0.08, -0.36, 0]);
    part(ctx, arm, new THREE.CylinderGeometry(0.15, 0.18, 0.68, 12), p.dark, 'forearm', [side * 0.1, -0.96, 0.08], [-0.14, 0, 0]);
    return arm;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  // Left-hand swinging Double-Ringed Astrolabe Thurible Censer
  part(ctx, armLeft, new THREE.CylinderGeometry(0.025, 0.025, 0.72, 8), p.trim, 'censer_chain', [-0.12, -1.62, 0.14]);
  part(ctx, armLeft, new THREE.TorusGeometry(0.34, 0.035, 8, 20), p.trim, 'censer_gyro_ring', [-0.12, -2.02, 0.14], [0.45, 0.3, 0]);
  part(ctx, armLeft, new THREE.OctahedronGeometry(0.26, 1), p.core, 'censer_orb', [-0.12, -2.02, 0.14], [0, 0, 0], [1, 1.25, 1], true);

  // Right-hand Blazing 3.8m Sun-Spear
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.12, -1.32, 0.16);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, -0.04);
  armRight.add(weaponPivot);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.045, 0.055, 3.2, 7), p.trim, 'spear_shaft', [0, 0.85, 0]);
  part(ctx, weaponPivot, new THREE.TorusGeometry(0.26, 0.04, 8, 16), p.trim, 'spear_ring', [0, 2.48, 0]);
  part(ctx, weaponPivot, new THREE.ConeGeometry(0.19, 0.95, 4), p.core, 'spear_head', [0, 3.05, 0], [0, Math.PI / 4, 0], [1, 1, 0.42], true);

  return {
    root, bodyPivot, headPivot, crownPivot, armLeft, armRight, weaponPivot, tailPivot,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

// ---------------------------------------------------------------------------
// 3. INQUISITOR — Towering Cathedral Choir-Mitre, 12-Spoke Halo & Abbey Bell-Hammer
// ---------------------------------------------------------------------------
const buildInquisitorRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x2c243d, opts?.accentHex ?? 0xffc654, 0x321c44, 0xe8be5e);
  const root = new THREE.Group();
  root.name = 'boss_inquisitor';
  const contactShadow = makeContactShadow(ctx, 1.5, 1.5, 0.62);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 1.85, 0);
  root.add(bodyPivot);

  const { legLeft, legRight } = buildHeavyLegs(ctx, bodyPivot, p, 1.85, 0.42);

  // Smooth 14-seg Cathedral Vestments + Flared Cassock Skirt + Gilded Rib-Collar + Chest Reliquary
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.78, 0.56, 1.24, 14), p.armor, 'torso', [0, 0.78, 0]);
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.56, 0.94, 1.48, 14, 1, true), p.cloth, 'cathedral_cassock', [0, -0.58, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.68, 0.085, 10, 24), p.trim, 'gothic_collar', [0, 1.38, 0], [Math.PI / 2 + 0.12, 0, 0]);
  part(ctx, bodyPivot, shieldPlate(0.52, 1.66, 0.08), p.cloth, 'front_stole', [0, -0.22, 0.48]);
  part(ctx, bodyPivot, shieldPlate(0.58, 1.72, 0.05), p.trim, 'stole_trim', [0, -0.22, 0.44]);
  part(ctx, bodyPivot, shieldPlate(1.04, 0.84, 0.18), p.armor, 'inquisitor_breastplate', [0, 0.88, 0.48]);
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.22, 1), p.core, 'reliquary_heart', [0, 0.9, 0.69], [0, 0, 0], [0.88, 1.24, 0.44], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.3, 0.038, 10, 24), p.trim, 'reliquary_bezel', [0, 0.9, 0.7]);
  part(ctx, bodyPivot, new THREE.BoxGeometry(0.048, 0.56, 0.06), p.dark, 'reliquary_cross_v', [0, 0.9, 0.735]);
  part(ctx, bodyPivot, new THREE.BoxGeometry(0.5, 0.048, 0.06), p.dark, 'reliquary_cross_h', [0, 0.92, 0.735]);
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.35, 0.02, 8, 28), p.rune, 'reliquary_ring', [0, 0.9, 0.755], [0, 0, 0], [1, 1, 1], true);

  // Flowing Cathedral Vestment Cape with embossed gilded cathedral cross-stole & reliquary medallion (zero blank rear slab!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 1.38, -0.44);
  bodyPivot.add(tailPivot);
  part(ctx, tailPivot, shieldPlate(1.28, 2.35, 0.05), p.cloth, 'vestment_cape', [0, -1.16, -0.14], [0.14, 0, 0]);
  part(ctx, tailPivot, new THREE.BoxGeometry(0.085, 1.88, 0.06), p.trim, 'vestment_cross_v', [0, -1.12, -0.225], [0.14, 0, 0]);
  part(ctx, tailPivot, new THREE.BoxGeometry(0.76, 0.085, 0.06), p.trim, 'vestment_cross_h', [0, -0.78, -0.175], [0.14, 0, 0]);
  part(ctx, tailPivot, new THREE.TorusGeometry(0.24, 0.028, 8, 22), p.trim, 'vestment_seal_ring', [0, -0.78, -0.215], [0.14, 0, 0]);
  part(ctx, tailPivot, new THREE.OctahedronGeometry(0.14, 0), p.rune, 'vestment_seal_gem', [0, -0.78, -0.235], [0.14, 0, 0], [0.85, 1.25, 0.45], true);

  // Sculpted Twin-Peaked Gilded Choir-Mitre Helm + 12-Spoke Stained-Glass Sunburst Halo
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.54, 0.04);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.CylinderGeometry(0.27, 0.33, 0.52, 14), p.armor, 'mitre_base', [0, 0.26, 0]);
  part(ctx, headPivot, new THREE.TorusGeometry(0.3, 0.045, 8, 20), p.trim, 'mitre_brow_band', [0, 0.48, 0], [Math.PI / 2, 0, 0]);
  part(ctx, headPivot, shieldPlate(0.54, 0.94, 0.14), p.trim, 'choir_mitre_front', [0, 0.92, 0.14], [-0.08, 0, 0]);
  part(ctx, headPivot, shieldPlate(0.5, 0.88, 0.12), p.armor, 'choir_mitre_back', [0, 0.9, -0.14], [0.08, 0, 0]);
  part(ctx, headPivot, new THREE.OctahedronGeometry(0.11, 0), p.core, 'mitre_gem', [0, 0.78, 0.24], [0, 0, 0], [0.9, 1.4, 0.45], true);
  part(ctx, headPivot, new THREE.BoxGeometry(0.32, 0.06, 0.06), p.core, 'inquisitor_eyes', [0, 0.3, 0.33], [0, 0, 0], [1, 1, 1], true);

  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.52, -0.22);
  headPivot.add(crownPivot);
  part(ctx, crownPivot, new THREE.TorusGeometry(0.86, 0.052, 10, 28), p.trim, 'sunburst_ring', [0, 0.16, 0]);
  part(ctx, crownPivot, new THREE.TorusGeometry(0.73, 0.02, 8, 24), p.rune, 'sunburst_glow', [0, 0.16, -0.02], [0, 0, 0], [1, 1, 1], true);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const len = i % 2 === 0 ? 0.44 : 0.26;
    const r = 0.86 + len * 0.45;
    part(ctx, crownPivot, new THREE.ConeGeometry(0.05, len, 6), i % 2 === 0 ? p.trim : p.rune, `halo_ray_${i}`, [Math.sin(a) * r, 0.16 + Math.cos(a) * r, 0], [0, 0, -a], [1, 1, 1], i % 2 !== 0);
  }

  // Smooth 12-seg Armored Cathedral Arms + Left Sanctuary Thurible Bell + Right Abbey Bell-Greathammer
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.98, 1.3, 0);
    bodyPivot.add(arm);
    part(ctx, arm, shieldPlate(0.72, 0.64, 0.16), p.trim, 'mantle_plate', [side * 0.14, 0.14, 0], [0, side * 0.3, side * -0.4]);
    part(ctx, arm, new THREE.CylinderGeometry(0.22, 0.18, 0.72, 12), p.armor, 'upper_arm', [side * 0.12, -0.38, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.19, 10, 8), p.dark, 'elbow_couter', [side * 0.13, -0.72, -0.04]);
    part(ctx, arm, new THREE.CylinderGeometry(0.19, 0.23, 0.72, 12), p.dark, 'forearm', [side * 0.14, -1.04, 0.08], [-0.14, 0, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.23, 0.038, 8, 18), p.trim, 'wrist_cuff', [side * 0.14, -1.32, 0.12], [Math.PI / 2 - 0.14, 0, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.19, 12, 10), p.trim, 'gauntlet', [side * 0.14, -1.46, 0.14], [0, 0, 0], [1.05, 0.96, 1.1]);
    return arm;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  // Left-hand swinging Sanctuary Bell-Censer on gold chain
  part(ctx, armLeft, new THREE.CylinderGeometry(0.025, 0.025, 0.64, 8), p.trim, 'bell_censer_chain', [-0.14, -1.78, 0.18]);
  part(ctx, armLeft, new THREE.CylinderGeometry(0.14, 0.28, 0.38, 14), p.armor, 'sanctuary_bell', [-0.14, -2.24, 0.18]);
  part(ctx, armLeft, new THREE.TorusGeometry(0.27, 0.032, 8, 18), p.trim, 'sanctuary_bell_rim', [-0.14, -2.42, 0.18], [Math.PI / 2, 0, 0]);
  part(ctx, armLeft, new THREE.SphereGeometry(0.09, 10, 8), p.rune, 'sanctuary_bell_core', [-0.14, -2.44, 0.18], [0, 0, 0], [1, 1, 1], true);

  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.14, -1.46, 0.2);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, -0.06);
  armRight.add(weaponPivot);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.065, 0.075, 3.35, 10), p.dark, 'hammer_haft', [0, 1.05, 0]);
  // Twin dark-obsidian & cast-bronze gothic Abbey War-Bells (metallic silhouette, zero cartoon yellow megaphone!)
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.28, 0.28, 0.44, 14), p.dark, 'bell_yoke', [0, 2.38, 0], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1] as const) {
    part(ctx, weaponPivot, new THREE.CylinderGeometry(0.26, 0.44, 0.62, 16), p.armor, `bell_head_${s}`, [s * 0.42, 2.38, 0], [0, 0, s * -Math.PI / 2]);
    part(ctx, weaponPivot, new THREE.TorusGeometry(0.34, 0.042, 8, 20), p.trim, `bell_band_${s}`, [s * 0.42, 2.38, 0], [0, Math.PI / 2, 0]);
    part(ctx, weaponPivot, new THREE.TorusGeometry(0.44, 0.05, 8, 22), p.trim, `bell_rim_${s}`, [s * 0.72, 2.38, 0], [0, Math.PI / 2, 0]);
    part(ctx, weaponPivot, new THREE.SphereGeometry(0.13, 10, 8), p.rune, `bell_clapper_${s}`, [s * 0.72, 2.38, 0], [0, 0, 0], [1, 1, 1], true);
  }
  part(ctx, weaponPivot, new THREE.OctahedronGeometry(0.24, 0), p.trim, 'bell_finial', [0, 2.88, 0]);

  return {
    root, bodyPivot, headPivot, crownPivot, armLeft, armRight, weaponPivot, legLeft, legRight, tailPivot,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

// ---------------------------------------------------------------------------
// 4. FORGEMASTER — Hulking Magma-Smith with Twin Slag-Chimneys & Anvil-Maul
// ---------------------------------------------------------------------------
const buildForgemasterRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x4b3f3c, opts?.accentHex ?? 0xff7020, 0x38231c, 0xd89644);
  p.armor.metalness = 0.74;
  p.armor.roughness = 0.34;
  const root = new THREE.Group();
  root.name = 'boss_forgemaster';
  const contactShadow = makeContactShadow(ctx, 1.72, 1.72, 0.7);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 1.66, 0);
  root.add(bodyPivot);

  const { legLeft, legRight } = buildHeavyLegs(ctx, bodyPivot, p, 1.66, 0.58);

  // Massive Riveted Iron Furnace-Barrel Torso + Pelvis Hip Skirt + Proud Boiler Furnace Grate (zero Z-clip & zero exposed rear thighs!)
  part(ctx, bodyPivot, new THREE.CylinderGeometry(1.1, 0.86, 1.38, 16), p.armor, 'furnace_belly', [0, 0.8, 0]);
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.88, 0.94, 0.5, 16), p.dark, 'boiler_pelvis_skirt', [0, -0.02, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.92, 0.065, 10, 24), p.trim, 'boiler_pelvis_trim', [0, -0.22, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(1.0, 0.09, 10, 24), p.trim, 'boiler_band_top', [0, 1.24, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.92, 0.09, 10, 24), p.trim, 'boiler_band_bot', [0, 0.36, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(1.08, 0.052, 8, 28), p.trim, 'forge_chain_sash', [0, 0.82, 0], [Math.PI / 2 - 0.56, 0.38, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.4, 0.056, 10, 24), p.trim, 'furnace_bezel', [0, 0.82, 1.0]);
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.3, 1), p.core, 'belly_furnace', [0, 0.82, 1.01], [0, 0, 0], [1.0, 1.15, 0.32], true);
  for (const bx of [-0.16, 0, 0.16]) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.055, 0.62, 0.07), p.dark, `grate_bar_${bx}`, [bx, 0.82, 1.12]);
  }
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.44, 0.024, 8, 28), p.rune, 'furnace_rim', [0, 0.82, 1.14], [0, 0, 0], [1, 1, 1], true);

  // Twin Towering Belching Slag-Chimney Stacks + Rear Boiler Hatch & Smith's Aprons
  for (const side of [-1, 1] as const) {
    part(ctx, bodyPivot, new THREE.CylinderGeometry(0.24, 0.34, 1.55, 14), p.armor, `chimney_stack_${side}`, [side * 0.64, 1.68, -0.54], [-0.22, 0, side * -0.18]);
    part(ctx, bodyPivot, new THREE.TorusGeometry(0.26, 0.06, 10, 20), p.trim, `chimney_rim_${side}`, [side * 0.78, 2.42, -0.72], [Math.PI / 2 - 0.22, side * 0.18, 0]);
    part(ctx, bodyPivot, new THREE.ConeGeometry(0.2, 0.52, 12), p.rune, `chimney_plume_${side}`, [side * 0.82, 2.68, -0.78], [-0.22, 0, side * -0.18], [1, 1, 1], true);
  }
  part(ctx, bodyPivot, shieldPlate(1.02, 1.08, 0.1), p.cloth, 'forge_apron', [0, -0.32, 0.58], [0.1, 0, 0]);
  part(ctx, bodyPivot, shieldPlate(0.96, 0.96, 0.1), p.cloth, 'forge_rear_apron', [0, -0.32, -0.58], [-0.1, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.32, 0.044, 8, 20), p.trim, 'rear_boiler_hatch', [0, 0.78, -0.96]);
  part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.14, 0), p.rune, 'rear_boiler_vent', [0, 0.78, -0.99], [0, 0, 0], [1, 1.1, 0.45], true);

  // Sculpted Domed Iron Foundry-Mask Head (replaces raw cube)
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.48, 0.22);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.CylinderGeometry(0.29, 0.34, 0.54, 14), p.armor, 'iron_mask', [0, 0.24, 0]);
  part(ctx, headPivot, new THREE.SphereGeometry(0.3, 14, 10), p.trim, 'mask_dome', [0, 0.48, 0], [0, 0, 0], [1.0, 0.58, 1.0]);
  part(ctx, headPivot, new THREE.BoxGeometry(0.42, 0.065, 0.08), p.core, 'mask_slit_1', [0, 0.3, 0.31], [0, 0, 0], [1, 1, 1], true);
  part(ctx, headPivot, new THREE.BoxGeometry(0.32, 0.045, 0.08), p.rune, 'mask_slit_2', [0, 0.18, 0.31], [0, 0, 0], [1, 1, 1], true);

  // Colossal Piston-Gauntlet Arms with Riveted Brass Shoulder Bands, Slag Vents & Knuckle Spikes + Titanic Anvil-Maul
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 1.28, 1.24, 0);
    bodyPivot.add(arm);
    part(ctx, arm, new THREE.CylinderGeometry(0.46, 0.44, 0.56, 16), p.armor, 'shoulder_drum', [side * 0.06, 0.14, 0], [0, 0, Math.PI / 2]);
    part(ctx, arm, new THREE.TorusGeometry(0.46, 0.052, 8, 20), p.trim, 'shoulder_drum_band_in', [side * -0.18, 0.14, 0], [0, Math.PI / 2, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.46, 0.052, 8, 20), p.trim, 'shoulder_drum_band', [side * 0.32, 0.14, 0], [0, Math.PI / 2, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.15, 10, 8), p.rune, 'shoulder_slag_vent', [side * 0.36, 0.14, 0], [0, 0, 0], [0.45, 0.9, 0.9], true);
    part(ctx, arm, new THREE.CylinderGeometry(0.32, 0.28, 0.72, 12), p.dark, 'upper_arm', [side * 0.14, -0.36, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.28, 10, 8), p.trim, 'elbow_couter', [side * 0.15, -0.72, -0.04]);
    part(ctx, arm, new THREE.CylinderGeometry(0.3, 0.36, 0.74, 14), p.armor, 'forearm', [side * 0.16, -1.04, 0.08], [-0.14, 0, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.34, 0.032, 8, 18), p.rune, 'forearm_furnace_ring', [side * 0.16, -1.24, 0.12], [Math.PI / 2 - 0.14, 0, 0], [1, 1, 1], true);
    part(ctx, arm, new THREE.SphereGeometry(0.28, 12, 10), p.trim, 'forge_fist', [side * 0.16, -1.52, 0.14], [0, 0, 0], [1.05, 0.96, 1.1]);
    part(ctx, arm, new THREE.ConeGeometry(0.08, 0.28, 8), p.trim, 'knuckle_spur', [side * 0.16, -1.54, 0.44], [Math.PI / 2, 0, 0]);
    return arm;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.16, -1.54, 0.22);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, -0.06);
  armRight.add(weaponPivot);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.09, 0.1, 3.05, 12), p.dark, 'maul_haft', [0, 0.92, 0]);
  // Colossal Beveled Octagonal Anvil Head with forged brass straps & molten slag core
  part(ctx, weaponPivot, shieldPlate(1.58, 0.86, 0.68), p.armor, 'anvil_head', [0, 2.28, 0], [0, 0, Math.PI / 2]);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.46, 0.46, 1.46, 12), p.trim, 'anvil_straps', [0, 2.28, 0], [0, 0, Math.PI / 2], [0.92, 1, 0.92]);
  part(ctx, weaponPivot, new THREE.ConeGeometry(0.38, 0.74, 12), p.trim, 'anvil_horn', [0.98, 2.32, 0], [0, 0, -Math.PI / 2]);
  part(ctx, weaponPivot, new THREE.TorusGeometry(0.42, 0.032, 8, 20), p.rune, 'anvil_slag_ring_l', [-0.46, 2.28, 0], [0, Math.PI / 2, 0], [1, 1, 1], true);
  part(ctx, weaponPivot, new THREE.TorusGeometry(0.42, 0.032, 8, 20), p.rune, 'anvil_slag_ring_r', [0.46, 2.28, 0], [0, Math.PI / 2, 0], [1, 1, 1], true);
  part(ctx, weaponPivot, new THREE.OctahedronGeometry(0.22, 0), p.core, 'anvil_heart', [0, 2.28, 0.44], [0, 0, 0], [1.25, 0.72, 0.4], true);

  return {
    root, bodyPivot, headPivot, armLeft, armRight, weaponPivot, legLeft, legRight,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

// ---------------------------------------------------------------------------
// 5. BLIGHTSTALKER — Hunched Horned Alpha Wolf-Behemoth with Burning Ash-Collar, Fur-Mane Ruff & Rend Claws
// ---------------------------------------------------------------------------
const buildBlightstalkerRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x3b4d3e, opts?.accentHex ?? 0x6ce87a, 0x263529, 0xd8cbb2);
  p.armor.roughness = 0.44;
  p.trim.metalness = 0.28;
  p.trim.roughness = 0.4;
  const root = new THREE.Group();
  root.name = 'boss_blightstalker';
  const contactShadow = makeContactShadow(ctx, 1.62, 1.82, 0.64);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 1.58, 0);
  root.add(bodyPivot);

  // Muscular Armored Digitigrade Lupine Beast Legs
  const makeBeastLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * 0.5, -0.08, -0.14);
    bodyPivot.add(leg);
    part(ctx, leg, new THREE.SphereGeometry(0.34, 12, 10), p.armor, 'haunch_muscle', [0, -0.22, 0.08], [0, 0, 0], [0.95, 1.25, 1.1]);
    part(ctx, leg, shieldPlate(0.42, 0.56, 0.12), p.dark, 'haunch_barding', [side * 0.16, -0.24, 0.16], [-0.25, side * 0.45, 0]);
    part(ctx, leg, new THREE.CylinderGeometry(0.24, 0.18, 0.64, 12), p.armor, 'thigh', [0, -0.46, 0.12], [-0.36, 0, 0]);
    part(ctx, leg, new THREE.SphereGeometry(0.2, 10, 8), p.trim, 'knee_spur_cap', [0, -0.74, 0.24]);
    part(ctx, leg, new THREE.CylinderGeometry(0.19, 0.15, 0.72, 12), p.dark, 'hock', [0, -1.02, -0.06], [0.42, 0, 0]);
    part(ctx, leg, new THREE.SphereGeometry(0.25, 12, 8), p.armor, 'claw_paw', [0, -1.4, 0.14], [0, 0, 0], [0.96, 0.56, 1.48]);
    for (const cx of [-0.11, 0, 0.11]) {
      part(ctx, leg, new THREE.ConeGeometry(0.05, 0.3, 8), p.trim, `toe_claw_${cx}`, [cx, -1.44, 0.48], [Math.PI / 2, 0, 0]);
    }
    return leg;
  };
  const legLeft = makeBeastLeg(-1);
  const legRight = makeBeastLeg(1);

  // Organic Hunched Alpha Dire-Wolf Ribcage, Armored Barding Harness, Burning Ash-Collar & Layered Fur-Mane Ruff
  part(ctx, bodyPivot, new THREE.SphereGeometry(0.86, 16, 12), p.armor, 'beast_ribcage', [0, 0.96, 0.2], [0.36, 0, 0], [1.08, 0.88, 0.94]);
  part(ctx, bodyPivot, new THREE.SphereGeometry(0.62, 14, 10), p.dark, 'beast_abdomen', [0, 0.3, 0.02], [0.24, 0, 0], [0.92, 0.96, 0.88]);
  // Layered Iron-Bound Cinderbound Barding Plates framing the pulsing emerald Blight-Heart
  for (const side of [-1, 1] as const) {
    part(ctx, bodyPivot, shieldPlate(0.62, 0.92, 0.18), p.dark, `chest_barding_${side}`, [side * 0.54, 0.88, 0.56], [0.32, side * 0.44, side * -0.14]);
    part(ctx, bodyPivot, shieldPlate(0.66, 0.16, 0.2), p.trim, `barding_trim_${side}`, [side * 0.56, 1.24, 0.66], [0.32, side * 0.44, side * -0.14]);
  }
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.76, 0.068, 8, 24), p.dark, 'harness_sash_a', [0, 0.82, 0.14], [Math.PI / 2 - 0.55, 0.42, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.76, 0.068, 8, 24), p.dark, 'harness_sash_b', [0, 0.82, 0.14], [Math.PI / 2 - 0.55, -0.42, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.56, 0.065, 8, 22), p.trim, 'waist_cinch', [0, 0.08, -0.02], [Math.PI / 2 + 0.18, 0, 0]);
  // Burning Cinderbound Ash-Collar locked around Fenris's throat with radiant shackles!
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.58, 0.095, 10, 24), p.dark, 'ash_collar_band', [0, 1.38, 0.36], [Math.PI / 2 + 0.38, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.62, 0.048, 8, 24), p.core, 'ash_collar_glow', [0, 1.4, 0.38], [Math.PI / 2 + 0.38, 0, 0], [1, 1, 1], true);
  // Dense layered hackle fur-mane ruff sweeping across shoulders and upper spine
  for (let i = -4; i <= 4; i++) {
    const a = i * 0.32;
    part(
      ctx,
      bodyPivot,
      new THREE.ConeGeometry(0.24 - Math.abs(i) * 0.018, 0.98 - Math.abs(i) * 0.05, 8),
      i % 2 === 0 ? p.dark : p.armor,
      `mane_hackle_${i}`,
      [Math.sin(a) * 0.82, 1.5 - Math.abs(i) * 0.07, 0.04 - Math.cos(a) * 0.28],
      [-0.76, 0, -a * 0.58],
    );
  }
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.24, 1), p.core, 'blight_heart', [0, 0.86, 0.99], [0.24, 0, 0], [0.9, 1.2, 0.48], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.32, 0.04, 10, 24), p.trim, 'blight_rib_bezel', [0, 0.86, 1.0], [0.24, 0, 0]);
  for (const a of [-0.55, 0.55]) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.045, 0.56, 0.06), p.dark, `blight_rib_guard_${a}`, [0, 0.86, 1.035], [0.24, 0, a]);
  }
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.36, 0.022, 8, 28), p.rune, 'blight_halo', [0, 0.86, 1.055], [0.24, 0, 0], [1, 1, 1], true);
  // Jagged Briar Spine Thorns down the arched wolf back
  for (let i = 0; i < 5; i++) {
    part(ctx, bodyPivot, new THREE.ConeGeometry(0.13 - i * 0.01, 0.74 - i * 0.05, 8), i % 2 === 0 ? p.trim : p.rune, `spine_thorn_${i}`, [0, 1.54 - i * 0.28, -0.26 - i * 0.12], [-1.02, 0, 0], [1, 1, 1], i % 2 !== 0);
  }

  // Long Whipping Barbed Dire-Wolf Tail (tail_barb seated flush at the exact cone apex y = +0.01, z = -1.71!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 0.08, -0.58);
  bodyPivot.add(tailPivot);
  part(ctx, tailPivot, new THREE.ConeGeometry(0.2, 1.85, 10), p.dark, 'beast_tail', [0, -0.22, -0.82], [-1.32, 0, 0]);
  part(ctx, tailPivot, new THREE.OctahedronGeometry(0.15, 0), p.rune, 'tail_barb', [0, 0.01, -1.71], [-0.25, 0, 0], [0.7, 0.7, 1.55], true);

  // Sculpted Snarling Armored Dire-Wolf Cranium + Brow Ridge + Snarling Mandible + Swept Ears + Briar Antler Crown
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.48, 0.62);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.SphereGeometry(0.36, 14, 10), p.armor, 'wolf_cranium', [0, 0.18, 0.16], [0, 0, 0], [1.0, 0.88, 1.2]);
  part(ctx, headPivot, shieldPlate(0.54, 0.34, 0.12), p.dark, 'wolf_brow_plate', [0, 0.32, 0.44], [-0.42, 0, 0]);
  part(ctx, headPivot, new THREE.ConeGeometry(0.23, 0.72, 12), p.dark, 'wolf_snout', [0, 0.1, 0.68], [Math.PI / 2, 0, 0], [1.0, 1.0, 0.68]);
  part(ctx, headPivot, new THREE.ConeGeometry(0.18, 0.56, 10), p.armor, 'wolf_mandible', [0, -0.1, 0.62], [Math.PI / 2 + 0.18, 0, 0], [1.0, 1.0, 0.55]);
  for (const s of [-1, 1] as const) {
    part(ctx, headPivot, new THREE.ConeGeometry(0.12, 0.48, 8), p.dark, `wolf_ear_${s}`, [s * 0.25, 0.44, -0.02], [-0.42, 0, s * -0.28]);
    part(ctx, headPivot, new THREE.SphereGeometry(0.058, 10, 8), p.core, `predator_eye_${s}`, [s * 0.17, 0.24, 0.48], [0, 0, 0], [1.4, 0.62, 0.62], true);
    part(ctx, headPivot, new THREE.ConeGeometry(0.054, 0.26, 8), p.trim, `fang_${s}`, [s * 0.12, -0.04, 0.82], [Math.PI, 0, 0]);
  }
  part(ctx, headPivot, new THREE.BoxGeometry(0.24, 0.055, 0.36), p.core, 'maw_glow', [0, -0.02, 0.66], [0, 0, 0], [1, 1, 1], true);
  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.38, 0.08);
  headPivot.add(crownPivot);
  for (const side of [-1, 1] as const) {
    part(ctx, crownPivot, new THREE.ConeGeometry(0.095, 1.2, 10), p.trim, `antler_main_${side}`, [side * 0.34, 0.48, -0.06], [-0.28, 0, side * -0.46]);
    part(ctx, crownPivot, new THREE.ConeGeometry(0.058, 0.62, 8), p.trim, `antler_tine_${side}`, [side * 0.56, 0.78, -0.04], [0.06, 0, side * -0.16]);
    part(ctx, crownPivot, new THREE.ConeGeometry(0.048, 0.46, 8), p.rune, `antler_ember_${side}`, [side * 0.42, 0.54, -0.1], [-0.42, 0, side * -0.68], [1, 1, 1], true);
  }

  // Sculpted Organic Wolf-Hide Pauldrons, Fur-Tuft Caps, Elbow Spurs & Bone-Scythe Rend Claws
  const makeBeastArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.96, 1.16, 0.24);
    bodyPivot.add(arm);
    part(ctx, arm, new THREE.SphereGeometry(0.42, 14, 10), p.dark, 'shoulder_muscle', [side * 0.08, 0.08, 0.02], [0, 0, side * -0.2], [1.12, 0.96, 1.05]);
    part(ctx, arm, shieldPlate(0.62, 0.66, 0.16), p.armor, 'shoulder_barding', [side * 0.14, 0.16, 0.06], [0.1, side * 0.32, side * -0.48]);
    part(ctx, arm, new THREE.ConeGeometry(0.18, 0.72, 8), p.armor, 'shoulder_tuft', [side * 0.28, 0.32, -0.14], [-0.62, 0, side * -0.58]);
    part(ctx, arm, new THREE.ConeGeometry(0.095, 0.58, 8), p.trim, 'shoulder_spur', [side * 0.36, 0.48, 0.06], [-0.15, 0, side * -0.72]);
    part(ctx, arm, new THREE.CylinderGeometry(0.25, 0.21, 0.78, 12), p.armor, 'upper_arm', [side * 0.12, -0.4, 0.08], [-0.18, 0, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.21, 10, 8), p.dark, 'elbow_joint', [side * 0.13, -0.74, 0.14]);
    part(ctx, arm, new THREE.ConeGeometry(0.075, 0.28, 6), p.trim, 'elbow_bone_spur', [side * 0.22, -0.74, -0.06], [-Math.PI / 2 - 0.15, 0, side * -0.25]);
    part(ctx, arm, new THREE.CylinderGeometry(0.22, 0.26, 0.84, 12), p.dark, 'forearm', [side * 0.14, -1.12, 0.26], [-0.32, 0, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.25, 0.045, 8, 18), p.trim, 'wrist_shackle', [side * 0.14, -1.36, 0.34], [Math.PI / 2 - 0.32, 0, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.22, 12, 10), p.armor, 'claw_knuckles', [side * 0.14, -1.5, 0.4], [0, 0, 0], [1.1, 0.9, 1.15]);
    for (const c of [-0.12, 0, 0.12]) {
      part(ctx, arm, new THREE.ConeGeometry(0.06, 0.86, 8), c === 0 ? p.core : p.trim, `rend_claw_${c}`, [side * 0.14 + c, -1.84, 0.6], [Math.PI * 0.78, 0, 0], [1, 1, 1], c === 0);
    }
    return arm;
  };
  const armLeft = makeBeastArm(-1);
  const armRight = makeBeastArm(1);

  return {
    root, bodyPivot, headPivot, crownPivot, armLeft, armRight, legLeft, legRight, tailPivot,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

// ---------------------------------------------------------------------------
// 6. SENTINEL — Levitating Sanctum Automaton with Gyro-Reactor, Cyclops Visor & Solar Halberd
// ---------------------------------------------------------------------------
const buildSentinelRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x262936, opts?.accentHex ?? 0xff6a24, 0x2a1820, 0xe8b854);
  p.armor.metalness = 0.82;
  p.armor.roughness = 0.26;
  const root = new THREE.Group();
  root.name = 'boss_sentinel';
  const contactShadow = makeContactShadow(ctx, 1.55, 1.55, 0.56);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 2.08, 0);
  root.add(bodyPivot);

  // Lower floating tapered cathedral chassis pedestal + 4 gilded Gothic stabilizer vanes + twin glowing containment rings
  part(ctx, bodyPivot, new THREE.ConeGeometry(0.68, 1.48, 16), p.armor, 'chassis_keel', [0, -0.96, 0], [Math.PI, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    part(ctx, bodyPivot, shieldPlate(0.46, 1.06, 0.08), p.armor, `chassis_vane_${i}`, [Math.cos(a) * 0.62, -0.64, Math.sin(a) * 0.62], [0, -a + Math.PI / 2, 0.14]);
    part(ctx, bodyPivot, shieldPlate(0.5, 0.14, 0.095), p.trim, `chassis_vane_trim_${i}`, [Math.cos(a) * 0.66, -0.22, Math.sin(a) * 0.66], [0, -a + Math.PI / 2, 0.14]);
  }
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.58, 0.065, 10, 24), p.trim, 'chassis_belt_upper', [0, -0.46, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.36, 0.045, 8, 20), p.core, 'chassis_rune_mid', [0, -0.98, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.96, 0.065, 10, 28), p.trim, 'hover_gyro_outer', [0, -1.66, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.72, 0.05, 8, 24), p.core, 'hover_gyro_inner', [0, -1.82, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true);

  // Segmented floating armored torso + gyro waist joint + proud solar-furnace reactor core (zero Z-clip!)
  part(ctx, bodyPivot, new THREE.SphereGeometry(0.48, 14, 10), p.dark, 'waist_gyro_core', [0, -0.12, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.5, 0.045, 8, 22), p.trim, 'waist_gyro_ring', [0, -0.12, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.98, 0.56, 1.18, 16), p.armor, 'reactor_frame', [0, 0.56, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.68, 0.11, 10, 24), p.trim, 'sentinel_gorget', [0, 1.24, 0], [Math.PI / 2 + 0.12, 0, 0]);
  for (const side of [-1, 1] as const) {
    part(ctx, bodyPivot, shieldPlate(0.66, 1.2, 0.22), p.armor, `chest_valve_${side}`, [side * 0.58, 0.62, 0.42], [0, side * 0.34, 0]);
    part(ctx, bodyPivot, shieldPlate(0.7, 0.16, 0.24), p.trim, `chest_trim_${side}`, [side * 0.6, 1.14, 0.44], [0, side * 0.34, 0]);
  }
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.28, 1), p.core, 'solar_reactor_core', [0, 0.64, 0.83], [0, 0, 0], [0.92, 1.25, 0.52], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.37, 0.045, 10, 24), p.trim, 'solar_reactor_bezel', [0, 0.64, 0.84]);
  for (const ox of [-0.14, 0.14]) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.05, 0.62, 0.075), p.dark, `reactor_shutter_${ox}`, [ox, 0.64, 0.875]);
  }
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.41, 0.024, 8, 28), p.rune, 'solar_reactor_ring', [0, 0.64, 0.895], [0, 0, 0], [1, 1, 1], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.32, 0.042, 8, 20), p.trim, 'dorsal_reactor_bezel', [0, 0.64, -0.78]);
  part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.16, 0), p.rune, 'dorsal_reactor_vent', [0, 0.64, -0.81], [0, 0, 0], [0.9, 1.2, 0.45], true);

  // Dorsal Twin Reactor Pylons + Orbiting Aegis Plates on tailPivot (sways dynamically!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 0.92, -0.46);
  bodyPivot.add(tailPivot);
  for (const side of [-1, 1] as const) {
    part(ctx, tailPivot, new THREE.CylinderGeometry(0.16, 0.24, 1.72, 12), p.armor, `reactor_pylon_${side}`, [side * 0.74, 0.42, -0.22], [-0.18, 0, side * -0.26]);
    part(ctx, tailPivot, new THREE.ConeGeometry(0.18, 0.54, 10), p.core, `pylon_tip_${side}`, [side * 0.98, 1.44, -0.38], [-0.18, 0, side * -0.26], [1, 1, 1], true);
    part(ctx, tailPivot, shieldPlate(0.58, 0.96, 0.1), p.trim, `dorsal_aegis_${side}`, [side * 1.48, 0.04, 0.04], [0, side * -0.45, side * -0.14]);
  }

  // Domed Cyclops Cathedral War-Helm with angled cheek-guards + Twin Rotating Astrolabe Crown Halo
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.36, 0.06);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.CylinderGeometry(0.28, 0.36, 0.58, 14), p.armor, 'sentinel_helm', [0, 0.28, 0]);
  part(ctx, headPivot, new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), p.trim, 'sentinel_dome', [0, 0.55, 0]);
  part(ctx, headPivot, shieldPlate(0.12, 0.76, 0.28), p.trim, 'helm_fin', [0, 0.54, 0.04]);
  for (const s of [-1, 1] as const) {
    part(ctx, headPivot, shieldPlate(0.2, 0.46, 0.1), p.armor, `helm_cheek_${s}`, [s * 0.28, 0.26, 0.24], [0, s * 0.5, 0]);
  }
  part(ctx, headPivot, new THREE.SphereGeometry(0.16, 12, 10), p.core, 'cyclops_lens', [0, 0.34, 0.32], [0, 0, 0], [1.45, 0.52, 0.48], true);

  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.68, -0.06);
  headPivot.add(crownPivot);
  part(ctx, crownPivot, new THREE.TorusGeometry(0.76, 0.052, 10, 28), p.trim, 'astrolabe_outer', [0, 0.16, 0]);
  part(ctx, crownPivot, new THREE.TorusGeometry(0.56, 0.036, 8, 24), p.core, 'astrolabe_inner', [0, 0.16, 0], [0.42, 0.3, 0], [1, 1, 1], true);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    part(ctx, crownPivot, new THREE.OctahedronGeometry(0.12, 0), p.core, `astrolabe_node_${i}`, [Math.cos(a) * 0.76, 0.16 + Math.sin(a) * 0.76, 0], [0, 0, 0], [1, 1, 1], true);
  }

  // Sculpted Winged Cathedral Automaton Pauldrons & Heavy Gauntlet Arms (eliminates bare sphere-shoulder robot look!)
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 1.06, 1.16, 0.04);
    bodyPivot.add(arm);
    part(ctx, arm, shieldPlate(0.84, 0.88, 0.26), p.armor, 'pauldron_arch', [side * 0.14, 0.18, 0], [0, side * 0.26, side * -0.44]);
    part(ctx, arm, shieldPlate(0.92, 0.22, 0.3), p.trim, 'pauldron_crown_trim', [side * 0.22, 0.42, 0], [0, side * 0.26, side * -0.44]);
    part(ctx, arm, shieldPlate(0.68, 0.44, 0.2), p.dark, 'pauldron_lame', [side * 0.18, -0.22, 0], [0, side * 0.2, side * -0.22]);
    part(ctx, arm, new THREE.OctahedronGeometry(0.14, 0), p.core, 'pauldron_vent', [side * 0.44, 0.18, 0.12], [0, 0, 0], [0.6, 1.25, 0.85], true);
    part(ctx, arm, new THREE.CylinderGeometry(0.24, 0.2, 0.68, 14), p.armor, 'upper_arm', [side * 0.14, -0.42, 0]);
    part(ctx, arm, new THREE.CylinderGeometry(0.21, 0.27, 0.72, 14), p.armor, 'forearm', [side * 0.16, -1.04, 0.08], [-0.14, 0, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.27, 0.044, 8, 18), p.trim, 'forearm_cuff', [side * 0.16, -1.32, 0.12], [Math.PI / 2 - 0.14, 0, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.21, 12, 10), p.trim, 'gauntlet', [side * 0.16, -1.48, 0.14], [0, 0, 0], [1.05, 0.98, 1.1]);
    return arm;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  const shieldPivot = new THREE.Group();
  shieldPivot.name = 'shield_pivot';
  shieldPivot.position.set(-0.32, -0.92, 0.26);
  shieldPivot.rotation.set(0.08, -0.28, 0.06);
  armLeft.add(shieldPivot);
  part(ctx, shieldPivot, shieldPlate(1.12, 1.92, 0.12), p.armor, 'sentinel_aegis', [0, 0, 0]);
  part(ctx, shieldPivot, shieldPlate(0.96, 1.68, 0.05), p.trim, 'sentinel_aegis_trim', [0, 0, 0.072]);
  part(ctx, shieldPivot, shieldPlate(0.82, 1.48, 0.05), p.armor, 'sentinel_aegis_field', [0, 0, 0.098]);
  part(ctx, shieldPivot, new THREE.BoxGeometry(0.09, 1.54, 0.055), p.trim, 'sentinel_aegis_v', [0, 0, 0.155]);
  part(ctx, shieldPivot, new THREE.BoxGeometry(0.86, 0.09, 0.055), p.trim, 'sentinel_aegis_h', [0, 0.08, 0.155]);
  part(ctx, shieldPivot, new THREE.TorusGeometry(0.32, 0.028, 8, 22), p.rune, 'aegis_ring', [0, 0.08, 0.18], [0, 0, 0], [1, 1, 1], true);

  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.22, -1.36, 0.24);
  weaponPivot.rotation.set(Math.PI * 0.22, 0, -0.24);
  armRight.add(weaponPivot);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.065, 0.075, 3.6, 12), p.dark, 'halberd_shaft', [0, 1.15, 0]);
  part(ctx, weaponPivot, shieldPlate(0.92, 0.24, 0.14), p.trim, 'halberd_crossguard', [0, 2.48, 0]);
  part(ctx, weaponPivot, new THREE.TorusGeometry(0.36, 0.052, 8, 22), p.trim, 'halberd_ring', [0, 2.76, 0]);
  part(ctx, weaponPivot, new THREE.OctahedronGeometry(0.18, 1), p.core, 'halberd_core', [0, 2.76, 0], [0, 0, 0], [0.9, 1.35, 0.7], true);
  for (const s of [-1, 1] as const) {
    part(ctx, weaponPivot, new THREE.ConeGeometry(0.16, 1.24, 8), p.core, `halberd_prong_${s}`, [s * 0.28, 3.24, 0], [0, 0, s * -0.16], [0.75, 1, 0.5], true);
  }

  return {
    root, bodyPivot, headPivot, crownPivot, armLeft, armRight, weaponPivot, shieldPivot, tailPivot,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

// ---------------------------------------------------------------------------
// 7. REVENANT — Towering Ancient Elder Root-Warden with Stag-Antler Crown, Heartwood Core & Spirit Greatstaff
// ---------------------------------------------------------------------------
const buildRevenantRig = (ctx: BossCtx, opts?: CampaignBossRigOptions): RaidRigParts => {
  const p = makePalette(ctx, opts?.armorHex ?? 0x2f4844, opts?.accentHex ?? 0x3fcdb8, 0x24342d, 0x9bc88d);
  p.armor.metalness = 0.22;
  p.armor.roughness = 0.46;
  p.trim.metalness = 0.34;
  p.trim.roughness = 0.4;
  const root = new THREE.Group();
  root.name = 'boss_revenant';
  const contactShadow = makeContactShadow(ctx, 1.58, 1.58, 0.58);
  root.add(contactShadow);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'body_pivot';
  bodyPivot.position.set(0, 1.88, 0);
  root.add(bodyPivot);

  // Grounded Root-Greave Legs with sculpted ironbark plates
  const makeRootLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.name = side < 0 ? 'leg_left' : 'leg_right';
    leg.position.set(side * 0.42, -0.1, 0);
    bodyPivot.add(leg);
    part(ctx, leg, new THREE.CylinderGeometry(0.24, 0.19, 0.86, 12), p.armor, 'bark_thigh', [0, -0.44, 0]);
    part(ctx, leg, new THREE.SphereGeometry(0.22, 10, 8), p.trim, 'knot_knee', [0, -0.9, 0.08]);
    part(ctx, leg, new THREE.CylinderGeometry(0.19, 0.26, 0.82, 12), p.dark, 'root_greave', [0, -1.34, 0]);
    part(ctx, leg, new THREE.CylinderGeometry(0.26, 0.34, 0.18, 10), p.armor, 'root_base', [0, -1.78, 0.08]);
    return leg;
  };
  const legLeft = makeRootLeg(-1);
  const legRight = makeRootLeg(1);

  // Sculpted Elder Ironbark Cathedral Vestments, Flared Root-Cassock Skirt & Recessed Heartwood Core
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.84, 0.56, 1.38, 16), p.armor, 'heartwood_torso', [0, 0.64, 0]);
  // Flared Weeping-Moss & Bark Cathedral Vestment Skirt + Sculpted Ironbark Belt & Front Root-Stole (organic majestic Warden silhouette!)
  part(ctx, bodyPivot, new THREE.CylinderGeometry(0.56, 1.04, 1.54, 16, 1, true), p.cloth, 'root_cassock', [0, -0.64, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.6, 0.075, 10, 24), p.trim, 'heartwood_belt', [0, 0.06, 0], [Math.PI / 2, 0, 0]);
  part(ctx, bodyPivot, shieldPlate(0.54, 1.48, 0.08), p.dark, 'front_root_stole', [0, -0.44, 0.52], [0.1, 0, 0]);
  part(ctx, bodyPivot, shieldPlate(0.58, 1.54, 0.05), p.trim, 'front_stole_trim', [0, -0.44, 0.48], [0.1, 0, 0]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.74, 0.12, 10, 24), p.dark, 'elder_root_collar', [0, 1.34, 0], [Math.PI / 2 + 0.14, 0, 0]);
  // Layered beveled Ironbark chest plates framing a prominently recessed glowing Living Heartwood Spirit Core
  for (const side of [-1, 1] as const) {
    part(ctx, bodyPivot, shieldPlate(0.56, 1.12, 0.2), p.armor, `ironbark_plate_${side}`, [side * 0.64, 0.74, 0.44], [0, side * 0.46, 0]);
    part(ctx, bodyPivot, shieldPlate(0.46, 0.72, 0.12), p.armor, `root_tasset_${side}`, [side * 0.64, -0.26, 0.22], [0, side * 0.5, side * -0.18]);
    part(ctx, bodyPivot, new THREE.TorusGeometry(0.44, 0.06, 8, 18, Math.PI * 0.85), p.trim, `bark_rib_hi_${side}`, [side * 0.28, 0.96, 0.62], [0.22, side * 0.48, side * -0.42]);
    part(ctx, bodyPivot, new THREE.TorusGeometry(0.4, 0.055, 8, 18, Math.PI * 0.85), p.trim, `bark_rib_lo_${side}`, [side * 0.26, 0.56, 0.58], [0.18, side * 0.45, side * -0.36]);
  }
  const weakpointCore = part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.24, 1), p.core, 'living_heartwood', [0, 0.78, 0.79], [0, 0, 0], [0.88, 1.26, 0.5], true);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.32, 0.042, 10, 24), p.dark, 'heartwood_bark_bezel', [0, 0.78, 0.8]);
  for (const a of [-0.55, 0.55]) {
    part(ctx, bodyPivot, new THREE.BoxGeometry(0.05, 0.56, 0.065), p.trim, `heartwood_vine_bar_${a}`, [0, 0.78, 0.835], [0, 0, a]);
  }
  const weakpointHalo = part(ctx, bodyPivot, new THREE.TorusGeometry(0.37, 0.024, 8, 28), p.rune, 'spirit_vine_halo', [0, 0.78, 0.855], [0, 0, 0], [1, 1, 1], true);

  // Flowing Weeping-Moss & Root Spectral Cloak Tendrils on tailPivot (wisps seated cleanly on bough tips!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'tail_pivot';
  tailPivot.position.set(0, 1.06, -0.44);
  bodyPivot.add(tailPivot);
  for (const offset of [-0.52, -0.18, 0.18, 0.52]) {
    part(ctx, tailPivot, new THREE.ConeGeometry(0.14, 1.85, 8), p.dark, `moss_frond_${offset}`, [offset, -0.82, -0.14], [Math.PI + 0.14, 0, offset * 0.18]);
  }
  for (const side of [-1, 1] as const) {
    part(ctx, tailPivot, new THREE.ConeGeometry(0.11, 1.35, 8), p.trim, `back_bough_${side}`, [side * 0.62, 0.52, -0.18], [-0.28, 0, side * -0.42]);
    part(ctx, tailPivot, new THREE.OctahedronGeometry(0.1, 0), p.rune, `bough_wisp_${side}`, [side * 0.88, 1.08, -0.35], [0, 0, 0], [0.9, 1.25, 0.9], true);
  }
  // Glowing dorsal Heartwood spirit sigil cleanly proud of rear torso so Caelum reads vividly from 360°
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.32, 0.036, 8, 20), p.trim, 'dorsal_spirit_bezel', [0, 0.86, -0.78], [0, 0, 0], [1, 1.15, 1]);
  part(ctx, bodyPivot, new THREE.TorusGeometry(0.26, 0.022, 8, 20), p.rune, 'dorsal_spirit_ring', [0, 0.86, -0.81], [0, 0, 0], [1, 1.15, 1], true);
  part(ctx, bodyPivot, new THREE.OctahedronGeometry(0.14, 0), p.core, 'dorsal_spirit_gem', [0, 0.86, -0.82], [0, 0, 0], [0.85, 1.25, 0.5], true);

  // Hooded Hollow-Bark Spectral Cowl Helm + Towering 6-Tine Stag-Antler Spirit Crown
  const headPivot = new THREE.Group();
  headPivot.name = 'head_pivot';
  headPivot.position.set(0, 1.44, 0.06);
  bodyPivot.add(headPivot);
  part(ctx, headPivot, new THREE.SphereGeometry(0.32, 14, 12), p.dark, 'cowl_hood', [0, 0.28, -0.02], [0, 0, 0], [1.05, 1.2, 1.05]);
  part(ctx, headPivot, new THREE.ConeGeometry(0.34, 0.62, 12), p.armor, 'cowl_peak', [0, 0.58, -0.08], [-0.24, 0, 0]);
  part(ctx, headPivot, new THREE.CylinderGeometry(0.22, 0.18, 0.42, 10), p.trim, 'bark_visage', [0, 0.26, 0.16]);
  for (const s of [-1, 1] as const) {
    part(ctx, headPivot, new THREE.SphereGeometry(0.055, 10, 8), p.core, `spirit_eye_${s}`, [s * 0.11, 0.3, 0.33], [0, 0, 0], [1.35, 0.65, 0.6], true);
  }

  const crownPivot = new THREE.Group();
  crownPivot.name = 'crown_pivot';
  crownPivot.position.set(0, 0.52, 0);
  headPivot.add(crownPivot);
  for (const side of [-1, 1] as const) {
    part(ctx, crownPivot, new THREE.ConeGeometry(0.085, 1.32, 8), p.trim, `stag_beam_${side}`, [side * 0.38, 0.56, -0.04], [-0.14, 0, side * -0.44]);
    part(ctx, crownPivot, new THREE.ConeGeometry(0.055, 0.64, 8), p.trim, `stag_tine_hi_${side}`, [side * 0.6, 0.9, -0.02], [0.06, 0, side * -0.14]);
    part(ctx, crownPivot, new THREE.ConeGeometry(0.05, 0.52, 8), p.trim, `stag_tine_mid_${side}`, [side * 0.44, 0.54, 0.04], [0.24, 0, side * -0.68]);
    part(ctx, crownPivot, new THREE.OctahedronGeometry(0.095, 0), p.rune, `antler_wisp_${side}`, [side * 0.66, 1.22, -0.01], [0, 0, 0], [0.85, 1.25, 0.85], true);
  }
  part(ctx, crownPivot, new THREE.TorusGeometry(0.46, 0.024, 8, 22), p.rune, 'crown_spirit_ring', [0, 0.86, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true);

  // Sculpted Organic Bough-Mantle Shoulders & Gnarled Ironbark Arms (eliminates bare sphere-shoulders & thin stick arms!)
  const makeRootArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm_left' : 'arm_right';
    arm.position.set(side * 0.96, 1.2, 0.04);
    bodyPivot.add(arm);
    part(ctx, arm, new THREE.SphereGeometry(0.38, 12, 10), p.dark, 'shoulder_knot_socket', [side * 0.1, -0.02, 0], [0, 0, 0], [1.05, 0.92, 1.05]);
    part(ctx, arm, shieldPlate(0.78, 0.86, 0.24), p.armor, 'bark_mantle_upper', [side * 0.14, 0.16, 0], [0, side * 0.28, side * -0.42]);
    part(ctx, arm, shieldPlate(0.64, 0.56, 0.18), p.cloth, 'moss_cowl_drape', [side * 0.18, -0.18, -0.04], [0.1, side * 0.25, side * -0.25]);
    part(ctx, arm, new THREE.ConeGeometry(0.11, 0.74, 8), p.trim, 'pauldron_branch', [side * 0.36, 0.46, -0.06], [-0.18, 0, side * -0.46]);
    part(ctx, arm, new THREE.OctahedronGeometry(0.09, 0), p.rune, 'pauldron_bud', [side * 0.52, 0.78, -0.11], [0, 0, 0], [0.85, 1.25, 0.85], true);
    part(ctx, arm, new THREE.CylinderGeometry(0.25, 0.21, 0.76, 12), p.dark, 'upper_arm', [side * 0.14, -0.42, 0.02]);
    part(ctx, arm, new THREE.CylinderGeometry(0.21, 0.26, 0.78, 12), p.armor, 'forearm', [side * 0.16, -1.12, 0.12], [-0.18, 0, 0]);
    part(ctx, arm, new THREE.TorusGeometry(0.25, 0.042, 8, 18), p.trim, 'bark_wrist_ring', [side * 0.16, -1.36, 0.16], [Math.PI / 2 - 0.18, 0, 0]);
    part(ctx, arm, new THREE.SphereGeometry(0.2, 12, 10), p.dark, 'elder_gauntlet', [side * 0.16, -1.52, 0.18], [0, 0, 0], [1.0, 0.95, 1.15]);
    return arm;
  };
  const armLeft = makeRootArm(-1);
  const armRight = makeRootArm(1);

  const shieldPivot = new THREE.Group();
  shieldPivot.name = 'shield_pivot';
  shieldPivot.position.set(-0.34, -0.96, 0.28);
  shieldPivot.rotation.set(0.08, -0.28, 0.08);
  armLeft.add(shieldPivot);
  part(ctx, shieldPivot, shieldPlate(1.06, 1.88, 0.14), p.armor, 'weeping_bark_shield', [0, 0, 0]);
  part(ctx, shieldPivot, shieldPlate(0.9, 1.66, 0.055), p.trim, 'weeping_bark_trim', [0, 0, 0.078]);
  part(ctx, shieldPivot, shieldPlate(0.76, 1.46, 0.05), p.dark, 'weeping_bark_field', [0, 0, 0.105]);
  part(ctx, shieldPivot, new THREE.BoxGeometry(0.085, 1.48, 0.055), p.trim, 'bark_bough_v', [0, 0, 0.155]);
  part(ctx, shieldPivot, new THREE.BoxGeometry(0.78, 0.085, 0.055), p.trim, 'bark_bough_h', [0, 0.12, 0.155]);
  part(ctx, shieldPivot, new THREE.TorusGeometry(0.28, 0.026, 8, 22), p.rune, 'shield_heart_sigil', [0, 0.12, 0.185], [0, 0, 0], [1, 1.22, 1], true);

  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.2, -1.36, 0.24);
  weaponPivot.rotation.set(Math.PI * 0.2, 0, -0.22);
  armRight.add(weaponPivot);
  part(ctx, weaponPivot, new THREE.CylinderGeometry(0.075, 0.09, 3.65, 10), p.dark, 'elder_staff_shaft', [0, 1.1, 0]);
  // Forked Crescent Wooden Lantern cradling a radiant floating emerald Spirit Orb
  for (const s of [-1, 1] as const) {
    part(ctx, weaponPivot, new THREE.ConeGeometry(0.09, 0.92, 8), p.trim, `staff_fork_${s}`, [s * 0.34, 3.06, 0], [0, 0, s * -0.42]);
  }
  part(ctx, weaponPivot, new THREE.TorusGeometry(0.42, 0.052, 8, 22), p.trim, 'staff_crescent_ring', [0, 3.16, 0]);
  part(ctx, weaponPivot, new THREE.OctahedronGeometry(0.28, 1), p.core, 'staff_spirit_orb', [0, 3.16, 0], [0, 0, 0], [1, 1.28, 1], true);

  return {
    root, bodyPivot, headPivot, crownPivot, armLeft, armRight, weaponPivot, shieldPivot, legLeft, legRight, tailPivot,
    weakpointCore, weakpointHalo, auraNodes: ctx.auraNodes, emissiveMaterials: ctx.emissiveMaterials, contactShadow, skin: ctx.skin,
  };
};

/**
 * Instantiates a signature sculpted PBR 3D Boss rig matching the Campaign Boss's archetype.
 * `'sovereign'` delegates directly to Malrik's cathedral colossus rig in `raidAssets.ts`.
 */
export const createCampaignBossRig = (
  archetype: BossVisualArchetype,
  options?: CampaignBossRigOptions,
): RaidRigInstance => {
  if (archetype === 'sovereign') {
    return createProceduralRaidRig('ashenSovereign', options);
  }
  const skin = new Skin();
  const ctx: BossCtx = {
    skin,
    ownedGeometries: [],
    ownedMaterials: [],
    emissiveMaterials: [],
    auraNodes: [],
  };

  let parts: RaidRigParts;
  let height = 4.2;
  switch (archetype) {
    case 'warlord':
      parts = buildWarlordRig(ctx, options);
      height = 4.1;
      break;
    case 'kilnHerald':
      parts = buildKilnHeraldRig(ctx, options);
      height = 4.3;
      break;
    case 'inquisitor':
      parts = buildInquisitorRig(ctx, options);
      height = 4.35;
      break;
    case 'forgemaster':
      parts = buildForgemasterRig(ctx, options);
      height = 4.2;
      break;
    case 'blightstalker':
      parts = buildBlightstalkerRig(ctx, options);
      height = 3.8;
      break;
    case 'revenant':
      parts = buildRevenantRig(ctx, options);
      height = 4.45;
      break;
    case 'sentinel':
      parts = buildSentinelRig(ctx, options);
      height = 4.35;
      break;
  }

  skin.setRim(options?.rimColor ?? 0xff5a2c, options?.rimStrength ?? 1.15, options?.rimNear ?? 0.38);

  let disposed = false;
  return {
    kind: 'ashenSovereign',
    source: 'procedural',
    root: parts.root,
    parts,
    mixer: null,
    clips: [],
    skin,
    height,
    dispose() {
      if (disposed) return;
      disposed = true;
      parts.root.removeFromParent();
      skin.dispose();
      for (const m of ctx.ownedMaterials) m.dispose();
      for (const g of ctx.ownedGeometries) g.dispose();
      ctx.ownedMaterials.length = 0;
      ctx.ownedGeometries.length = 0;
    },
  };
};
