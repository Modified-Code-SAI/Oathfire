// The marks every hero's effects are drawn with: sparks, smoke, flashes, rings, lines of lightning and of light,
// and the few shapes and scratch values they share.

import * as THREE from 'three';
import type { WorldView } from '../../world';
import type { SimEvent, Unit } from '../../../sim/types';
import type { V3 } from '../../../sim/vec';
import type { DecalKind } from '../decals';
import { type Effects, type Ground, GroundSheet, type Palette, type ParticleSpec, type RGB, UP, shockMap, tv } from '../fx';
import { type Body, hasPbrMaps, loadFile, sharpenMaps } from '../heroModel';
import { warmShaders } from '../keepShaders';
import { shaftMaterial, shellMaterial, tickLight } from '../lightShapes';
import { LightningArc, jaggedPath } from '../lightning';
import {
  createBasaltSlabGeo,
  createBoneRibGeo,
  createSlashGeo,
  energyBeamMaterial,
  shockRingMaterial,
  slashMaterial,
  tickVfx,
} from '../vfxShaders';
import { DAWN, DUST, DUST_END, FOE_RIM } from './palettes';
import { type KitFxHost, nearThin, plantedPaint } from './views';

/** The pale heart of an ordinary flame. */
const EMBER_HEART: RGB = [1.0, 0.82, 0.3];

const EMBER_BODY: RGB = [1.0, 0.5, 0.07];

const EMBER_TIP: RGB = [0.86, 0.14, 0.01];

type ThrownModelKey = 'axe' | 'axe_male' | 'axe_female' | 'knife' | 'knife_male' | 'knife_female' | 'shield' | 'shield_male' | 'shield_female';

export class Brush {
  readonly models: Partial<Record<ThrownModelKey, THREE.Object3D>> = {};
  readonly segGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  readonly crescentGeo = new THREE.RingGeometry(0.62, 1, 18, 1, Math.PI / 2 - 0.95, 1.9);
  /** Sculpted sweeping volumetric slash ribbon geometry (used with slashMaterial). */
  readonly slashGeo = createSlashGeo();
  /** Curved 3D skeletal rib bone geometry (for Necromancer Ribcage). */
  readonly boneRibGeo = createBoneRibGeo();
  /** Jagged fractured basalt rock slab geometry (for Warrior Riftcleave). */
  readonly basaltSlabGeo = createBasaltSlabGeo();
  /**
   * The ground for a wide circle to lie on: it follows a slope or a low step, and runs straight through
   * a crate or a wall in place of climbing it. Draped over a stack of crates, a glowing sheet is a tent.
   */
  readonly level: Ground = (x, z, near) => {
    const height = this.fx.ground(x, z, near);
    return Math.abs(height - near) > 0.7 ? near : height;
  };
  readonly pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
  readonly rootGeo: THREE.BufferGeometry;
  readonly rootMat = new THREE.MeshStandardMaterial({ color: 0x5b4127, roughness: 0.95, metalness: 0, flatShading: true });
  /** Old bone, for the ribs of a Ribcage. Like the stone, it carries a little light of its own. */
  readonly boneMat = new THREE.MeshStandardMaterial({ color: 0xe6dcb8, emissive: 0x3c3a2a, roughness: 0.8, metalness: 0, flatShading: true });
  readonly v1 = new THREE.Vector3();
  readonly v2 = new THREE.Vector3();
  readonly v3 = new THREE.Vector3();
  /** For the living arcs alone, so that laying one never disturbs what its caller holds in the three above. */
  readonly a1 = new THREE.Vector3();
  readonly a2 = new THREE.Vector3();
  readonly a3 = new THREE.Vector3();
  readonly q1 = new THREE.Quaternion();

  constructor(
    readonly fx: Effects,
    readonly host: KitFxHost,
  ) {
    // A root is a bent spike, thick at the ground.
    const root = new THREE.ConeGeometry(0.17, 1, 6, 4).translate(0, 0.5, 0);
    const at = root.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) + at.getY(i) * at.getY(i) * 0.28);
    root.computeVertexNormals();
    this.rootGeo = root;
    this.rootMat.userData.shared = true;
    this.boneMat.userData.shared = true;
    const files: ReadonlyArray<readonly [ThrownModelKey, string]> = [
      ['axe', 'heroes/warrior/axe.glb'],
      ['axe_male', 'heroes/warrior/axe_male.glb'],
      ['axe_female', 'heroes/warrior/axe_female.glb'],
      ['knife', 'heroes/rogue/knife.glb'],
      ['knife_male', 'heroes/rogue/knife_male.glb'],
      ['knife_female', 'heroes/rogue/knife_female.glb'],
      ['shield', 'heroes/warrior/shield.glb'],
      ['shield_male', 'heroes/warrior/shield_male.glb'],
      ['shield_female', 'heroes/warrior/shield_female.glb'],
    ];
    for (const [name, file] of files) {
      loadFile(file)
        .then((gltf) => {
          gltf.scene.traverse((node) => {
            const mat = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if ((node as THREE.Mesh).isMesh && mat && hasPbrMaps(mat)) sharpenMaps(mat);
          });
          this.models[name] = gltf.scene;
          // A planted shield wears paint of its own, whose shader is built now rather than when the first is planted.
          if (name === 'shield' || name === 'shield_male' || name === 'shield_female') {
            const sample = gltf.scene.clone(true);
            const paints = plantedPaint(sample);
            void warmShaders(sample).then(() => paints.forEach((paint) => paint.dispose()));
          }
        })
        .catch(() => {
          // A thrown weapon that cannot be fetched is drawn as a plain bolt, and a planted shield as its pane alone.
        });
    }
  }

  /** Picks the gendered thrown-weapon or planted-shield model when loaded, falling back to the shared model. */
  weaponModel(kind: 'axe' | 'knife' | 'shield', body?: Body): THREE.Object3D | undefined {
    if (body) {
      const keyed = this.models[`${kind}_${body}` as ThrownModelKey];
      if (keyed) return keyed;
    }
    return this.models[kind];
  }

  friendly(team: number): boolean {
    return team === this.host.me().team;
  }

  rim(palette: Palette, team: number): RGB {
    return this.friendly(team) ? palette.paintHot : FOE_RIM;
  }

  /** Fires a subtle distance-attenuated radial screen shockwave centered on `worldPos` when supported by the host. */
  shock(strength: number, worldPos: THREE.Vector3): void {
    this.host.shock?.(strength, worldPos);
  }

  /** Where a unit's weapon is, or failing that its eye. */
  muzzle(sim: WorldView, unitId: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.host.muzzle(unitId, out)) return out;
    const unit = sim.unit(unitId);
    if (unit) {
      const eye = sim.eye(unit);
      return out.set(eye.x, eye.y, eye.z);
    }
    return out.set(0, -200, 0);
  }

  /** Velocity-stretched glowing sparks mixed with lingering embers. */
  sparks(pos: THREE.Vector3, normal: THREE.Vector3 | null, palette: Palette, count: number, speed = 6, size = 0.16, gravity = 11): void {
    const { fx } = this;
    const total = fx.scaleCount(count);
    const streakN = Math.ceil(total * 0.7);
    for (let i = 0; i < streakN; i++) {
      fx.streaks.spawn({
        pos,
        vel: fx.randomDir(this.v1, normal ?? undefined, 0.95).multiplyScalar(fx.rand(speed * 0.5, speed * 1.25)),
        life: fx.rand(0.18, 0.44),
        width: fx.rand(size * 0.28, size * 0.52),
        stretch: 0.052,
        color: palette.hot,
        colorEnd: palette.cool,
        gravity,
        drag: 2.0,
      });
    }
    for (let i = streakN; i < total; i++) {
      fx.glow.spawn({
        pos,
        vel: fx.randomDir(this.v1, normal ?? undefined, 0.95).multiplyScalar(fx.rand(speed * 0.3, speed * 0.85)),
        life: fx.rand(0.28, 0.62),
        size: [fx.rand(size * 0.55, size), 0.01],
        color: palette.hot,
        colorEnd: palette.cool,
        gravity,
        drag: 1.8,
      });
    }
  }

  /** Spinning faceted solid scraps that fly and fall: chips of stone, splinters, leaves, feathers, bone. */
  scraps(pos: THREE.Vector3, normal: THREE.Vector3 | null, color: RGB, count: number, speed = 5, size = 0.12): void {
    const { fx } = this;
    for (let i = 0, n = fx.scaleCount(count); i < n; i++) {
      fx.shards.spawn({
        pos,
        vel: fx.randomDir(this.v1, normal ?? undefined, 0.9).multiplyScalar(fx.rand(speed * 0.35, speed * 1.05)).setY(Math.abs(this.v1.y) + fx.rand(0.6, 2.8)),
        life: fx.rand(0.45, 0.95),
        size: [fx.rand(size * 0.7, size * 1.15), size * 0.35],
        color,
        gravity: 15,
        drag: 1.1,
      });
    }
  }

  /**
   * How much of a soft, see-through thing to draw at a spot: all of it from two metres off, and none of it
   * at the player's own eye. A puff of smoke or a flash of light that fills a foe's chest fills the whole
   * screen when it is the player's own chest it is drawn on.
   */
  clear(pos: { x: number; y: number; z: number }): number {
    const me = this.host.me();
    const away = Math.hypot(pos.x - me.pos.x, pos.y - (me.pos.y + me.height * 0.9), pos.z - me.pos.z);
    return Math.min(1, Math.max(0, (away - 0.6) / 1.4));
  }

  /** A soft puff: smoke, dust, mist. */
  fog(spec: ParticleSpec): void {
    const show = this.clear(spec.pos);
    if (show < 0.06) return;
    this.fx.mist.spawn(show < 1 ? { ...spec, alpha: (spec.alpha ?? 1) * show } : spec);
  }

  puff(pos: THREE.Vector3, color: RGB, colorEnd: RGB, count: number, size: [number, number], alpha = 0.45, spread = 1.2): void {
    const { fx } = this;
    for (let i = 0, n = fx.scaleCount(count); i < n; i++) {
      this.fog({
        pos: this.v2.copy(pos).add(fx.randomDir(this.v1).multiplyScalar(size[0] * 0.5)),
        vel: fx.randomDir(this.v1).multiplyScalar(fx.rand(0.2, spread)).setY(fx.rand(0.3, spread)),
        life: fx.rand(0.5, 1),
        size,
        color,
        colorEnd,
        alpha,
        drag: 1.6,
      });
    }
  }

  flash(pos: THREE.Vector3, color: RGB, size: number, life = 0.2): void {
    const show = this.clear(pos);
    if (show < 0.06) return;
    const s = this.fx.sprite(color, size);
    s.position.copy(pos);
    this.fx.addTransient([s], life, (t) => {
      s.scale.setScalar(size * (1 + t * 0.8));
      s.material.opacity = (1 - t) * show;
    });
  }

  /** A 3D volumetric shockwave torus ring (replaces flat floating mid-air discs). */
  ring(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, color: RGB, life = 0.3, _additive = true): void {
    const show = this.clear(pos);
    if (show < 0.06) return;
    const hot: RGB = [Math.min(1.8, color[0] * 1.4 + 0.3), Math.min(1.8, color[1] * 1.4 + 0.3), Math.min(1.8, color[2] * 1.4 + 0.3)];
    const shock = shockRingMaterial(color, hot, 0.92 * show);
    const mesh = new THREE.Mesh(this.fx.shockTorusGeo, shock.material);
    this.fx.layFlat(mesh, pos, normal, 0.04);
    mesh.renderOrder = 14;
    this.fx.addTransient([mesh], life, (t) => {
      const s = radius * (0.24 + 0.76 * (1 - Math.pow(1 - t, 3)));
      mesh.scale.set(s, s, s * (0.45 + 0.35 * (1 - t)));
      shock.age.value = t;
    });
  }

  /** A wide ring that runs out over the ground, following steps and slopes. */
  wave(pos: THREE.Vector3, radius: number, color: RGB, life = 0.5, opacity = 0.9, additive = false): void {
    const sheet = new GroundSheet(this.fx.drawnMat(shockMap(), color, opacity, additive));
    sheet.drape(pos, radius, this.level, 0.07);
    this.fx.addTransient([sheet.mesh], life, (t) => {
      sheet.picture(0.12 + 0.88 * (1 - Math.pow(1 - t, 3)));
      sheet.material.opacity = opacity * (1 - t) * (1 - t);
    });
  }

  /** A continuous branching camera-facing ribbon of lightning between two points. */
  lightning(from: THREE.Vector3, to: THREE.Vector3, palette: Palette, width = 0.05, life = 0.2, taper = false, jag = 1): void {
    const { fx } = this;
    const length = from.distanceTo(to);
    if (length < 0.05) return;
    const pieces = Math.max(5, Math.min(16, Math.ceil((length * jag) / 0.85)));
    const main = new LightningArc(pieces);
    const branchCount = length > 3 ? (length > 12 ? 3 : 2) : 1;
    const branches = Array.from({ length: branchCount }, () => new LightningArc(4));
    const coronaWidth = width * 4.4;
    const bStart = new THREE.Vector3();
    const bEnd = new THREE.Vector3();
    const axis = new THREE.Vector3();

    const strike = (alpha: number): void => {
      const wander = Math.min(0.65, length * 0.08 * jag);
      const count = jaggedPath(main, from, to, wander, (a, b) => fx.rand(a, b), (o) => fx.randomDir(o));
      main.commit(count, coronaWidth, palette.hot, alpha, taper ? (i, n) => nearThin(length * (i / (n - 1))) : undefined);
      axis.copy(to).sub(from).normalize();
      for (let b = 0; b < branches.length; b++) {
        const fork = branches[b]!;
        const anchor = Math.max(1, Math.min(count - 2, Math.floor(((b + 1) / (branches.length + 1)) * (count - 1))));
        bStart.copy(main.points[anchor]!);
        const reach = Math.min(3.5, length * fx.rand(0.16, 0.34));
        fx.randomDir(this.v1, axis, 0.85);
        bEnd.copy(bStart).addScaledVector(this.v1, reach);
        const bc = jaggedPath(fork, bStart, bEnd, reach * 0.22, (a, c) => fx.rand(a, c), (o) => fx.randomDir(o));
        fork.commit(bc, coronaWidth * 0.55, palette.mid, alpha * 0.78, (i, n) => 1 - (i / (n - 1)) * 0.75);
      }
    };
    strike(1);
    let rejags = 0;
    const meshes = [main.mesh, ...branches.map((b) => b.mesh)];
    fx.addTransient(meshes, life, (t) => {
      const a = 1 - t * t;
      if (t > 0.33 && rejags === 0) {
        rejags = 1;
        strike(a);
      } else if (t > 0.66 && rejags === 1) {
        rejags = 2;
        strike(a);
      } else {
        main.setAlpha(a);
        for (const b of branches) b.setAlpha(a * 0.78);
      }
    });
    this.flash(to, palette.hot, 0.95 + width * 8.5, life);
    this.sparks(to, null, palette, 7, 8, 0.13, 6);
    fx.flashLight(to, palette.light, 34, life);
  }

  /**
   * Keeps the end of a beam out of the player's face. A beam that ends on the player ends at their
   * belt, below what they see, in place of at their eye, where they would be looking down its length.
   */
  lowered(point: THREE.Vector3): THREE.Vector3 {
    const me = this.host.me();
    const eye = me.pos.y + me.height * 0.9;
    if (Math.hypot(point.x - me.pos.x, point.z - me.pos.z) < 0.9 && Math.abs(point.y - eye) < 1.4) point.y = me.pos.y + me.height * 0.42;
    return point;
  }

  /**
   * Ends a beam at the player when it would pass through their head, so that they never look along
   * the inside of it. A beam of the player's own, which starts at their weapon, is left alone.
   */
  cut(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
    const me = this.host.me();
    const eye = new THREE.Vector3(me.pos.x, me.pos.y + me.height * 0.9, me.pos.z);
    const along = new THREE.Vector3().copy(to).sub(from);
    const length = along.length();
    if (length < 0.01) return to;
    along.multiplyScalar(1 / length);
    const reach = Math.min(length, Math.max(0, eye.clone().sub(from).dot(along)));
    if (reach < 0.9) return to;
    const nearest = new THREE.Vector3().copy(from).addScaledVector(along, reach);
    if (nearest.distanceTo(eye) > 0.8) return to;
    return to.copy(nearest).setY(me.pos.y + me.height * 0.42);
  }

  /** A helical volumetric beam of light between two points (replaces flat untextured cylinders). */
  link(from: THREE.Vector3, to: THREE.Vector3, palette: Palette, width = 0.07, life = 0.35): void {
    const { fx } = this;
    this.lowered(from);
    this.cut(from, this.lowered(to));
    const length = Math.max(0.05, from.distanceTo(to));
    const outer = energyBeamMaterial(palette.paintMid, palette.paintHot, 0.88, 2.0);
    const core = energyBeamMaterial(palette.paintHot, [1.5, 1.5, 1.5], 0.95, -3.0);
    outer.length.value = core.length.value = length;
    const a = new THREE.Mesh(fx.beamGeo, outer.material);
    const b = new THREE.Mesh(fx.beamGeo, core.material);
    for (const mesh of [a, b]) {
      mesh.position.copy(from);
      mesh.lookAt(to);
      mesh.onBeforeRender = tickVfx;
    }
    fx.addTransient([a, b], life, (t) => {
      const w = width * (1.25 - t * 0.8);
      a.scale.set(w * 2.1, w * 2.1, length);
      b.scale.set(w * 0.85, w * 0.85, length);
      outer.material.opacity = 0.88 * (1 - t);
      core.material.opacity = 0.95 * (1 - t);
    });
    const dir = this.v3.copy(to).sub(from).normalize();
    for (let i = 0, n = fx.scaleCount(10); i < n; i++) {
      fx.streaks.spawn({
        pos: this.v2.lerpVectors(from, to, fx.rand(0, 0.85)),
        vel: this.v1.copy(dir).multiplyScalar(Math.min(26, length * fx.rand(1.8, 3.4))),
        life: fx.rand(0.14, 0.28),
        width: 0.055,
        stretch: 0.045,
        color: palette.hot,
        colorEnd: palette.mid,
        drag: 1.4,
      });
    }
  }

  /** Motes that rise off a body: healing, a blessing, a soul. */
  motes(unit: Unit, color: RGB, colorEnd: RGB, count: number, size = 0.14): void {
    const { fx } = this;
    // Round the player's own body they rise a stride out, where they are seen as motes and not as a glare in the eye.
    const own = unit === this.host.me();
    const out = own ? [1.5, 2.4] : [unit.radius * 0.6, unit.radius * 1.4];
    if (own) size *= 0.55;
    for (let i = 0, n = fx.scaleCount(count); i < n; i++) {
      const a = fx.rand(0, Math.PI * 2), r = fx.rand(out[0]!, out[1]!);
      fx.glow.spawn({
        pos: this.v2.set(unit.pos.x + Math.cos(a) * r, unit.pos.y + fx.rand(0.1, unit.height * 0.8), unit.pos.z + Math.sin(a) * r),
        vel: this.v1.set(0, fx.rand(1, 2.4), 0),
        life: fx.rand(0.5, 0.9),
        size: [size, 0.02],
        color,
        colorEnd,
        gravity: -1.5,
        drag: 1.2,
      });
    }
  }

  /** A soft shell of light around a unit that follows it and fades. */
  shell(unit: Unit, color: RGB, life = 0.6, strength = 0.34): void {
    // The player is inside their own shell, where it would only tint the whole view.
    const me = this.host.me();
    if (unit === me) return;
    // A friend's at their elbow fills half the view and hides what is behind it: the nearer, the fainter.
    strength *= Math.min(1, Math.max(0.3, (Math.hypot(unit.pos.x - me.pos.x, unit.pos.z - me.pos.z) - 1) / 4));
    // A bubble of light: all but clear where it faces the eye, bright at its edges.
    const mat = shellMaterial(color, strength);
    const mesh = new THREE.Mesh(this.fx.ballGeo, mat);
    mesh.onBeforeRender = tickLight;
    this.fx.addTransient([mesh], life, (t) => {
      const swell = 1 + t * 0.25;
      mesh.position.set(unit.pos.x, unit.pos.y + unit.height * 0.5, unit.pos.z);
      mesh.scale.set(unit.radius * 2 * swell, unit.height * 0.62 * swell, unit.radius * 2 * swell);
      mat.opacity = strength * (1 - t);
    });
  }

  /**
   * A column of light standing on the ground: a soft shaft, brightest down its middle and at its foot, with streaks
   * running up it, or down it where the light `falls`.
   */
  pillar(pos: THREE.Vector3, radius: number, height: number, color: RGB, life = 0.6, strength = 0.5, falls = false): void {
    const me = this.host.me();
    if (Math.hypot(pos.x - me.pos.x, pos.z - me.pos.z) < radius + 0.4) return;
    const { material: mat, height: tall } = shaftMaterial(color, strength, falls);
    const mesh = new THREE.Mesh(this.pillarGeo, mat);
    mesh.position.copy(pos);
    mesh.onBeforeRender = tickLight;
    this.fx.addTransient([mesh], life, (t) => {
      const w = radius * (1 - t * 0.6);
      tall.value = height * (0.4 + 0.6 * Math.min(1, t * 5));
      mesh.scale.set(w, tall.value, w);
      mat.opacity = strength * (1 - t);
    });
  }

  /** A blow that shakes the ground: a blast, a ring, flying earth and a dark mark. */
  slam(pos: THREE.Vector3, radius: number, palette: Palette, chips: RGB, decalKind: DecalKind = 'scorch'): void {
    const { fx } = this;
    // The blast is kept well inside the circle it strikes: at full size its light would blind everyone it caught.
    fx.burst(pos, UP, Math.min(radius, 7) * 0.4, palette, 3);
    if (decalKind === 'scorch') fx.scorch(pos, UP, radius * 0.55, 12);
    else fx.decal(decalKind, pos, UP, radius * 0.8, 12);
    this.wave(pos, radius * 1.25, palette.paintHot, 0.7, 0.85);
    this.shock(0.55, pos);
    for (let i = 0, n = fx.scaleCount(20); i < n; i++) {
      const a = fx.rand(0, Math.PI * 2);
      fx.shards.spawn({ pos: this.v2.copy(pos).setY(pos.y + 0.3), vel: this.v1.set(Math.cos(a) * fx.rand(2.5, 9), fx.rand(5, 12), Math.sin(a) * fx.rand(2.5, 9)), life: fx.rand(0.7, 1.3), size: [fx.rand(0.14, 0.28), 0.07], color: chips, gravity: 20 });
    }
    const dusts = fx.scaleCount(12);
    for (let i = 0; i < dusts; i++) {
      const a = (i / dusts) * Math.PI * 2;
      this.fog({ pos: this.v2.set(pos.x + Math.cos(a) * radius * 0.4, pos.y + 0.3, pos.z + Math.sin(a) * radius * 0.4), vel: this.v1.set(Math.cos(a) * radius * 0.9, fx.rand(0.5, 1.5), Math.sin(a) * radius * 0.9), life: fx.rand(0.6, 0.95), size: [0.5, 1.7], color: DUST, colorEnd: DUST_END, alpha: 0.3, drag: 2.2 });
    }
  }

  /**
   * One flame of an ordinary fire, standing on the ground at a spot: painted in the shape of a flame, yellow at
   * the root and red at the tip. It is thinned out close to the player's own eye.
   */
  flame(x: number, y: number, z: number, size: number, life: number, rise: number): void {
    const { fx } = this;
    const show = this.clear(this.v3.set(x, y + size * 0.6, z));
    if (show < 0.1) return;
    // The picture is drawn round its middle, so a flame of this size stands with its root on the ground.
    fx.licks.spawn({
      pos: this.v3.set(x, y + size * 0.4, z),
      vel: this.v1.set(fx.rand(-0.25, 0.25), rise, fx.rand(-0.25, 0.25)),
      life,
      size: [size, size * 0.4],
      color: fx.rand(0, 1) < 0.3 ? EMBER_HEART : EMBER_BODY,
      colorEnd: EMBER_TIP,
      gravity: -1.5,
      drag: 1.6,
      alpha: 0.92 * show,
    });
  }

  /** False for an enemy who is hidden: nothing may give away where they are. */
  seen(sim: WorldView, unit: Unit): boolean {
    return !(sim.isStealthed(unit) && sim.isEnemy(this.host.me(), unit));
  }

  /** The top of a totem, where its lightning leaves it. */
  crown(sim: WorldView, unitId: number, fallback: V3): THREE.Vector3 {
    const unit = sim.unit(unitId);
    return unit ? new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height, unit.pos.z) : tv(fallback);
  }

  /** Light, a curse or a vine crossing from a caster's hand to whoever it was cast on. Null when that is the caster. */
  reach(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView, palette: Palette, width = 0.06, life = 0.35): THREE.Vector3 | null {
    const target = ev.target === null ? undefined : sim.unit(ev.target);
    if (!target || target.id === ev.unit) return null;
    const to = tv(sim.center(target));
    this.link(this.muzzle(sim, ev.unit, new THREE.Vector3()), to.clone(), palette, width, life);
    return to;
  }

  /**
   * Claws or a blade sweeping across in front of a unit with a volumetric shader arc and tangential spark streaks.
   * `soft` thins it in the eyes of whoever swung so fast swings never obscure first-person aim.
   */
  slash(unit: Unit, reach: number, palette: Palette, claws: number, wide: number, soft = false): void {
    const { fx } = this;
    const strength = soft && unit === this.host.me() ? 0.42 : 0.98;
    const group = new THREE.Group();
    group.position.set(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
    group.rotation.y = unit.yaw;
    const effects: ReturnType<typeof slashMaterial>[] = [];
    const tilt = fx.rand(-0.48, 0.48);
    const flip = fx.rand(0, 1) < 0.5 ? 1 : -1;
    for (let i = 0; i < claws; i++) {
      const fxMat = slashMaterial(palette.paintMid, palette.paintHot, strength);
      const lean = new THREE.Group();
      lean.rotation.z = tilt;
      lean.position.y = (i - (claws - 1) / 2) * 0.22 * wide;
      const mesh = new THREE.Mesh(this.slashGeo, fxMat.material);
      mesh.scale.x = flip;
      mesh.renderOrder = 18;
      lean.add(mesh);
      group.add(lean);
      effects.push(fxMat);
    }
    fx.addTransient([group], 0.24, (t) => {
      const out = reach * (0.58 + 0.44 * (1 - Math.pow(1 - t, 3)));
      group.scale.set(out * wide * 0.85, out, out);
      for (const e of effects) e.age.value = t;
    });
    // Tangential spark streaks flung off the sweeping blade edge.
    const fwdX = -Math.sin(unit.yaw), fwdZ = -Math.cos(unit.yaw);
    const rightX = Math.cos(unit.yaw), rightZ = -Math.sin(unit.yaw);
    for (let i = 0, n = fx.scaleCount(claws * 5); i < n; i++) {
      const ang = fx.rand(-0.9, 0.9);
      const r = reach * fx.rand(0.65, 1.0);
      const sx = fwdX * Math.cos(ang) + rightX * Math.sin(ang);
      const sz = fwdZ * Math.cos(ang) + rightZ * Math.sin(ang);
      const tx = (-fwdX * Math.sin(ang) + rightX * Math.cos(ang)) * flip;
      const tz = (-fwdZ * Math.sin(ang) + rightZ * Math.cos(ang)) * flip;
      const speed = fx.rand(4, 9);
      fx.streaks.spawn({
        pos: this.v2.set(unit.pos.x + sx * r, unit.pos.y + unit.height * 0.55 + fx.rand(-0.2, 0.25), unit.pos.z + sz * r),
        vel: this.v1.set(tx * speed, fx.rand(-0.5, 2.2), tz * speed),
        life: fx.rand(0.14, 0.28),
        width: 0.04,
        stretch: 0.048,
        color: palette.hot,
        colorEnd: palette.cool,
        drag: 3,
      });
    }
  }

  /** A vanishing step from one place to another, in the stepper's own colour. */
  step(from: V3, to: V3, palette: Palette): void {
    const a = tv(from).setY(from.y + 0.95), b = tv(to).setY(to.y + 0.95);
    for (const at of [a, b]) {
      this.puff(at, [0.2, 0.14, 0.3], [0.4, 0.34, 0.5], 6, [0.5, 1.5], 0.55, 1.2);
      this.sparks(at, null, palette, 14, 3.5, 0.16, -2);
    }
    this.streak(a, b, palette);
  }

  /** A helical energy streak from one place to another, thinning and fading in a quarter of a second. */
  streak(a: THREE.Vector3, b: THREE.Vector3, palette: Palette): void {
    const { fx } = this;
    const length = Math.max(0.05, a.distanceTo(b));
    const beam = energyBeamMaterial(palette.paintMid, palette.paintHot, 0.72, 2.5);
    beam.length.value = length;
    const streak = new THREE.Mesh(fx.beamGeo, beam.material);
    streak.position.copy(a);
    streak.lookAt(b);
    streak.onBeforeRender = tickVfx;
    fx.addTransient([streak], 0.24, (t) => {
      streak.scale.set(0.32 * (1 - t * 0.75), 0.52 * (1 - t * 0.75), length);
      beam.material.opacity = 0.72 * (1 - t) * (1 - t);
    });
  }

  along(pos: THREE.Vector3, yaw: number, length: number, halfWidth: number, each: (x: number, y: number, z: number, share: number) => void, count: number): void {
    const { fx } = this;
    const fx_ = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let i = 0; i < count; i++) {
      const d = ((i + fx.rand(0.1, 0.9)) / count) * length;
      const s = fx.rand(-1, 1) * halfWidth * 0.8;
      const x = pos.x + fx_ * d - fz * s, z = pos.z + fz * d + fx_ * s;
      each(x, fx.ground(x, z, pos.y), z, d / length);
    }
  }

  /**
   * What holds a rooted unit in place: ice crystals, gnarled brambles, curved skeletal ribs, or radiant bars of light.
   * `held` says whether it is still held, for a hold that can end before its time.
   */
  hold(unit: Unit, duration: number, ability: string, held?: () => boolean): void {
    const { fx } = this;
    const icy = ability === 'frostRing', ribs = ability === 'ribcage', bars = ability === 'arrestingLight';
    const pieces: THREE.Mesh[] = [];
    const shafts: Array<{ mat: THREE.MeshBasicMaterial; height: { value: number } }> = [];
    const count = bars ? 8 : ribs ? 8 : 7;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (bars ? 0 : fx.rand(-0.18, 0.18));
      let piece: THREE.Mesh;
      if (bars) {
        const s = shaftMaterial(DAWN.paintHot, 0.85);
        piece = new THREE.Mesh(this.pillarGeo, s.material);
        piece.onBeforeRender = tickLight;
        shafts.push({ mat: s.material, height: s.height });
      } else {
        piece = new THREE.Mesh(
          icy ? fx.shardGeo : ribs ? this.boneRibGeo : this.rootGeo,
          icy ? fx.iceMat : ribs ? this.boneMat : this.rootMat,
        );
      }
      piece.userData.a = a;
      // Ribs curve up and inward around the chest; bars of dawn light stand taller than the head.
      piece.userData.h = bars ? unit.height * 1.25 : ribs ? unit.height * fx.rand(0.78, 0.92) : fx.rand(0.55, 1.0) * (icy ? 1 : 1.25);
      piece.userData.w = bars ? 0.065 : ribs ? fx.rand(0.85, 1.05) : fx.rand(0.72, 1.12);
      if (icy) piece.rotation.set(-Math.sin(a) * 0.45, fx.rand(0, 6), Math.cos(a) * 0.45);
      else if (ribs) piece.rotation.set(0, -a, 0);
      else if (!bars) piece.rotation.set(0, -a + Math.PI, 0);
      piece.castShadow = !bars;
      pieces.push(piece);
    }
    // For Arresting Light, add a glowing radiant binding ring circling the captive's waist.
    let haloRing: THREE.Mesh | null = null;
    let haloMat: ReturnType<typeof shockRingMaterial> | null = null;
    if (bars) {
      haloMat = shockRingMaterial(DAWN.paintMid, DAWN.paintHot, 0.85);
      haloRing = new THREE.Mesh(fx.shockTorusGeo, haloMat.material);
      haloRing.rotation.x = Math.PI / 2;
      pieces.push(haloRing);
    }
    const life = Math.max(0.3, duration);
    let over = false;
    fx.addTransient(pieces, life, (t) => {
      over = over || !unit.alive || (held !== undefined && !held());
      const rise = Math.min(1, (t * life) / 0.12);
      const sink = Math.min(1, Math.max(0, (t * life - (life - 0.2)) / 0.2));
      const up = rise * (1 - sink * sink);
      const out = unit.radius + (bars ? 0.32 : ribs ? 0.28 : 0.22);
      const limit = haloRing ? pieces.length - 1 : pieces.length;
      for (let i = 0; i < limit; i++) {
        const p = pieces[i]!;
        const ang = p.userData.a + (bars ? t * life * 0.65 : 0);
        p.position.set(unit.pos.x + Math.cos(ang) * out, unit.pos.y - 0.04, unit.pos.z + Math.sin(ang) * out);
        const h = Math.max(0.001, p.userData.h * up);
        p.scale.set(p.userData.w, h, p.userData.w);
        p.visible = !over;
        if (bars) {
          shafts[i]!.height.value = h;
          shafts[i]!.mat.opacity = 0.82 * up * (0.82 + Math.sin(t * life * 20 + i) * 0.18);
        }
      }
      if (haloRing && haloMat) {
        haloRing.visible = !over;
        haloRing.position.set(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
        haloRing.scale.set(out * 1.05, out * 1.05, 0.5);
        haloRing.rotation.z = t * life * 2.5;
        haloMat.age.value = Math.max(0, 1 - up) * 0.6;
      }
    });
  }

  /** Stars that circle a stunned head. */
  stars(unit: Unit, duration: number): void {
    const stars = [0, 1, 2].map(() => this.fx.sprite([1.7, 1.45, 0.5], 0.26));
    const life = Math.max(0.2, duration);
    this.fx.addTransient(stars, life, (t) => {
      for (let i = 0; i < stars.length; i++) {
        const a = t * life * 6 + (i / stars.length) * Math.PI * 2;
        stars[i]!.position.set(unit.pos.x + Math.cos(a) * 0.38, unit.pos.y + unit.height + 0.25 + Math.sin(a * 2) * 0.04, unit.pos.z + Math.sin(a) * 0.38);
        stars[i]!.visible = unit.alive;
        stars[i]!.material.opacity = Math.min(1, (1 - t) * 6);
      }
    });
  }
}
