// Things thrown and shot: each in flight, the blades that lodge in what they hit, and what a hit looks like.

import * as THREE from 'three';
import { PYROMANCER, TEMPLAR } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { Projectile, ProjectileKind, SimEvent } from '../../../sim/types';
import { drawnAt } from '../../num';
import { FIRE, type Palette, tv } from '../fx';
import { boltMaterial } from '../lightShapes';
import { LightningArc } from '../lightning';
import { RibbonTrail } from '../ribbon';
import {
  createBoneSpearGeo,
  createFlaskGeo,
  createPrismBoltGeo,
  createThornGeo,
} from '../vfxShaders';
import type { Brush } from './brush';
import type { NecromancerFx } from './necromancer';
import { BLOOD, BONE, BRIGHT_SHOTS, BY_SHOT, DUST, DUST_END, GRAVE, STORM, VENOM, WHITE } from './palettes';
import type { ShamanFx } from './shaman';
import { nearThin } from './views';
import type { WarriorFx } from './warrior';

/**
 * A thrown blade that bit into what it hit and stays there a moment: in a body it rides along with it, in the
 * ground or a wall it stays put a little longer. `off` is where it sits from the body's feet, as the body faced
 * (`yaw`) when it went in, and `turn` how it lay then.
 */
interface Lodged {
  group: THREE.Group;
  unit: number | null;
  off: THREE.Vector3;
  yaw: number;
  turn: THREE.Quaternion;
  life: number;
}

/**
 * Thrown blades that bite into what they hit, by how far they go in (metres), how long they stay in a body and how
 * long in the ground (seconds). Things of light and bolts of magic are not here: they burst, they do not stick.
 */
const LODGES: Partial<Record<ProjectileKind, { depth: number; body: number; ground: number }>> = {
  hurledAxe: { depth: 0.1, body: 0.9, ground: 2.4 },
  hatchet: { depth: 0.08, body: 0.7, ground: 2 },
  knife: { depth: 0.15, body: 0.7, ground: 2 },
  barbedKnife: { depth: 0.17, body: 1, ground: 2 },
  venomBlade: { depth: 0.14, body: 0.6, ground: 1.6 },
  giftBlade: { depth: 0.14, body: 0.6, ground: 1.6 },
};

const UP_AXIS = new THREE.Vector3(0, 1, 0);

/** The most blades that can be lodged at once; the oldest goes first. */
const MOST_LODGED = 24;

/** Ribbon parameters per projectile kind: [maxAge, halfWidth, opacity]. */
const RIBBON_SPEC: Partial<Record<ProjectileKind, readonly [number, number, number]>> = {
  hurledAxe: [0.18, 0.14, 0.68],
  returningAxe: [0.24, 0.16, 0.8],
  hatchet: [0.15, 0.09, 0.62],
  sparkFan: [0.16, 0.085, 0.78],
  thrownRing: [0.22, 0.16, 0.82],
  lingeringCinder: [0.28, 0.18, 0.88],
  knife: [0.14, 0.06, 0.58],
  barbedKnife: [0.16, 0.07, 0.65],
  venomBlade: [0.16, 0.075, 0.72],
  giftBlade: [0.16, 0.075, 0.72],
  noonstar: [0.3, 0.24, 0.9],
  knucklebone: [0.14, 0.07, 0.6],
  corpseCandle: [0.28, 0.14, 0.84],
  hemlockFlask: [0.24, 0.11, 0.72],
  longthorn: [0.2, 0.085, 0.76],
  tithe: [0.22, 0.11, 0.82],
  marrowLance: [0.24, 0.13, 0.86],
  thorn: [0.15, 0.065, 0.68],
  rebuke: [0.22, 0.12, 0.84],
};

interface Shot {
  group: THREE.Group;
  /** Dynamic 3D mesh ribbon trailing the projectile. */
  ribbon: RibbonTrail | null;
  /** The part that tumbles, if any. */
  spin: THREE.Object3D | null;
  /** From the true shot to where it left the weapon. It eases away in the first moments. */
  offset: THREE.Vector3;
  age: number;
  last: THREE.Vector3;
  kind: ProjectileKind;
  /** Thrown by the player, so it starts right in front of their eye. */
  own: boolean;
  /** For a shot that is an arc of lightning: the arc, and who threw it, since it runs back to their weapon. */
  arc?: LiveArc;
  owner?: number;
}

/** A continuous camera-facing lightning ribbon + crackling sub-branch kept alive frame to frame. */
interface LiveArc {
  main: LightningArc;
  branch: LightningArc;
  palette: Palette;
  /** How far each joint stands off the straight line, as a share of the arc's wander. Thrown afresh every few frames. */
  kinks: THREE.Vector3[];
  branchDir: THREE.Vector3;
  /** Seconds until the kinks are thrown again. */
  next: number;
}

/** The longest the shaman's arc of lightning stretches behind its head, in metres. */
const ARC_REACH = 16;

/** Returns true only when an impact landed on static map geometry (never on a unit or temporary barrier). */
const isSolidMapHit = (sim: WorldView, pos: { x: number; y: number; z: number }, hitUnit: number | null): boolean => {
  if (hitUnit !== null) return false;
  for (const b of sim.barriers) {
    const dx = pos.x - b.pos.x;
    const dy = pos.y - b.pos.y;
    const dz = pos.z - b.pos.z;
    if (Math.abs(dy) > b.halfHeight + 0.35) continue;
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const localX = dx * c - dz * s;
    const localZ = dx * s + dz * c;
    if (Math.abs(localX) <= b.halfWidth + 0.35 && Math.abs(localZ) <= 0.42) return false;
  }
  return true;
};

export class Shots {
  private readonly shots = new Map<number, Shot>();
  private readonly liveScratch = new Map<number, Projectile>();
  readonly lodged: Lodged[] = [];
  private readonly boneSpearGeo = createBoneSpearGeo();
  private readonly thornGeo = createThornGeo();
  private readonly prismGeo = createPrismBoltGeo();
  private readonly flaskGeo = createFlaskGeo();
  private readonly hemlockBottleMat: THREE.MeshStandardMaterial;
  private readonly hemlockStopperMat: THREE.MeshStandardMaterial;
  private readonly longthornMat: THREE.MeshStandardMaterial;
  private readonly thornMat: THREE.MeshStandardMaterial;

  constructor(
    private readonly b: Brush,
    private readonly warrior: WarriorFx,
    private readonly necromancer: NecromancerFx,
    private readonly shaman: ShamanFx,
  ) {
    this.hemlockBottleMat = new THREE.MeshStandardMaterial({
      color: 0x2d6e22,
      emissive: new THREE.Color(...VENOM.paintMid),
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
      transparent: true,
      opacity: 0.88,
      flatShading: true,
    });
    this.hemlockBottleMat.userData.shared = true;
    this.hemlockStopperMat = new THREE.MeshStandardMaterial({ color: 0x8a6d48, roughness: 0.9, flatShading: true });
    this.hemlockStopperMat.userData.shared = true;
    this.longthornMat = new THREE.MeshStandardMaterial({
      color: 0x4f3a1e,
      emissive: new THREE.Color(...BY_SHOT.longthorn.paintMid),
      emissiveIntensity: 0.65,
      roughness: 0.7,
      flatShading: true,
    });
    this.longthornMat.userData.shared = true;
    this.thornMat = new THREE.MeshStandardMaterial({
      color: 0x563f22,
      emissive: new THREE.Color(...BY_SHOT.thorn.paintMid),
      emissiveIntensity: 0.5,
      roughness: 0.75,
      flatShading: true,
    });
    this.thornMat.userData.shared = true;
  }

  /** A continuous camera-facing line of lightning + fork to be kept alive and moved about: see `arcLaid`. */
  private arcBorn(palette: Palette, pieces = 10): LiveArc {
    const main = new LightningArc(pieces);
    const branch = new LightningArc(4);
    const kinks: THREE.Vector3[] = [];
    for (let i = 0; i <= pieces; i++) kinks.push(new THREE.Vector3());
    return { main, branch, palette, kinks, branchDir: new THREE.Vector3(0, 1, 0), next: 0 };
  }

  /** Lays a living branching arc between two points. Its kinks are thrown afresh every few frames, so it writhes. */
  private arcLaid(arc: LiveArc, from: THREE.Vector3, to: THREE.Vector3, width: number, dt: number, taper = false): void {
    const length = from.distanceTo(to);
    const show = length > 0.05;
    arc.main.mesh.visible = arc.branch.mesh.visible = show;
    if (!show) return;
    arc.next -= dt;
    if (arc.next <= 0) {
      arc.next = 0.04;
      for (const kink of arc.kinks) this.b.fx.randomDir(kink).multiplyScalar(this.b.fx.rand(0.3, 1));
      this.b.fx.randomDir(arc.branchDir);
    }
    const n = arc.main.points.length;
    const wander = Math.min(0.55, length * 0.085);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const pt = arc.main.points[i]!;
      pt.lerpVectors(from, to, u);
      if (i > 0 && i < n - 1) pt.addScaledVector(arc.kinks[i]!, wander * Math.sin(u * Math.PI));
    }
    const corona = width * 4.4;
    arc.main.commit(n, corona, arc.palette.hot, 1, taper ? (i, total) => nearThin(length * (i / (total - 1))) : undefined);
    // Crackling side-fork leaping off the mid-bolt.
    const anchorIdx = Math.floor(n * 0.55);
    const bStart = arc.main.points[anchorIdx]!;
    const reach = Math.min(2.6, length * 0.25);
    const bEnd = this.b.a1.copy(bStart).addScaledVector(arc.branchDir, reach);
    const bn = arc.branch.points.length;
    for (let i = 0; i < bn; i++) {
      const u = i / (bn - 1);
      const pt = arc.branch.points[i]!;
      pt.lerpVectors(bStart, bEnd, u);
      if (i > 0 && i < bn - 1) pt.addScaledVector(arc.kinks[(i * 2) % arc.kinks.length]!, reach * 0.22);
    }
    arc.branch.commit(bn, corona * 0.55, arc.palette.mid, 0.82, (i, total) => 1 - (i / (total - 1)) * 0.75);
  }

  private arcGone(arc: LiveArc): void {
    arc.main.dispose();
    arc.branch.dispose();
  }

  /**
   * The near end of the shaman's arc: the fork that threw it, or, once its head has flown further than an arc
   * can stretch, a point that far behind the head.
   */
  private arcTail(sim: WorldView, shot: Shot, head: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.b.muzzle(sim, shot.owner ?? 0, out);
    const gap = out.distanceTo(head);
    if (gap > ARC_REACH) out.lerp(head, 1 - ARC_REACH / gap);
    return out;
  }

  private buildShot(kind: ProjectileKind, body?: import('../heroModel').Body): { group: THREE.Group; spin: THREE.Object3D | null } {
    const { fx } = this.b;
    const palette = BY_SHOT[kind];
    const group = new THREE.Group();
    // A smooth egg lit from within, pale at its heart and soft at its edges, in a glow of its own colour.
    const bolt = (wide: number, long: number, glow: number): void => {
      const mesh = new THREE.Mesh(fx.glowBoltGeo, boltMaterial(palette.paintMid, palette.paintHot));
      mesh.scale.set(wide * 1.65, wide * 1.65, long * 1.3);
      group.add(mesh, fx.sprite(palette.mid, glow));
    };
    const thrown = (source: THREE.Object3D | undefined, size: number, glow: number): THREE.Object3D | null => {
      if (!source) return null;
      const model = source.clone(true);
      const grip = model.getObjectByName('grip'), tip = model.getObjectByName('tip');
      // Balanced about the middle of its length, so it turns about its own centre.
      if (grip && tip) model.position.copy(grip.position).add(tip.position).multiplyScalar(-0.5);
      model.traverse((node) => {
        const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
        if (mat) mat.userData.shared = true;
      });
      const spin = new THREE.Group();
      spin.add(model);
      spin.scale.setScalar(size);
      group.add(spin, fx.sprite(palette.mid, glow));
      return spin;
    };
    let spin: THREE.Object3D | null = null;
    switch (kind) {
      case 'hurledAxe':
        spin = thrown(this.b.weaponModel('axe', body), 1.15, 0.75);
        if (!spin) bolt(0.3, 0.3, 1);
        break;
      case 'returningAxe':
        // The same axe, with brighter forge-gold light on it: it stays in the air and returns.
        spin = thrown(this.b.weaponModel('axe', body), 1.15, 1.25);
        if (!spin) bolt(0.3, 0.3, 1.2);
        break;
      case 'sparkFan':
        bolt(0.09, 0.38, 0.78);
        break;
      case 'thrownRing':
        // Crystalline ice core wrapped in a glowing frost halo.
        bolt(0.24, 0.14, 1.65);
        break;
      case 'lingeringCinder':
        // A heavy incandescent magma coal dripping fire all the way.
        bolt(0.22, 0.32, 1.85);
        break;
      case 'hatchet':
        // The same make of axe, well under its size.
        spin = thrown(this.b.weaponModel('axe', body), 0.72, 0.65);
        if (!spin) bolt(0.18, 0.2, 0.6);
        break;
      case 'knife':
      case 'barbedKnife':
      case 'venomBlade':
      case 'giftBlade':
        spin = thrown(this.b.weaponModel('knife', body), kind === 'barbedKnife' ? 1.75 : 1.5, kind === 'knife' ? 0.5 : 0.72);
        // A knife flies point first.
        if (spin) spin.rotation.x = Math.PI / 2;
        else bolt(0.1, 0.28, 0.5);
        spin = null;
        break;
      case 'noonstar': {
        // A miniature blazing sun: radiant core + tilted spinning solar corona halo.
        bolt(0.34, 0.22, 2.5);
        const halo = new THREE.Mesh(fx.shockTorusGeo, fx.flatMat(palette.hot, 0.75, true));
        halo.scale.setScalar(0.42);
        halo.rotation.set(0.6, 0.4, 0);
        spin = new THREE.Group();
        spin.add(halo);
        group.add(spin);
        break;
      }
      case 'knucklebone': {
        // A sculpted jagged bone shard tumbling end over end.
        const bone = new THREE.Mesh(this.boneSpearGeo, this.b.boneMat);
        bone.scale.setScalar(0.5);
        spin = new THREE.Group();
        spin.add(bone);
        group.add(spin, fx.sprite(palette.mid, 0.42));
        break;
      }
      case 'corpseCandle':
        // A hovering spectral green ghost-flame orb.
        bolt(0.16, 0.2, 1.85);
        break;
      case 'hemlockFlask': {
        // Sculpted 3D translucent emerald potion flask with glowing toxic core and cork stopper (pooled PBR mats).
        const bottle = new THREE.Mesh(this.flaskGeo, this.hemlockBottleMat);
        const stopper = new THREE.Mesh(fx.boltGeo, this.hemlockStopperMat);
        stopper.scale.set(0.06, 0.06, 0.05);
        stopper.rotation.x = Math.PI / 2;
        stopper.position.y = 0.27;
        spin = new THREE.Group();
        spin.add(bottle, stopper);
        group.add(spin, fx.sprite(palette.hot, 0.85));
        break;
      }
      case 'longthorn': {
        const spear = new THREE.Mesh(this.thornGeo, this.longthornMat);
        spear.scale.set(1.0, 1.0, 1.5);
        group.add(spear, fx.sprite(palette.hot, 0.7));
        break;
      }
      case 'tithe': {
        const prism = new THREE.Mesh(this.prismGeo, boltMaterial(palette.paintMid, palette.paintHot));
        prism.scale.set(0.95, 0.95, 1.3);
        group.add(prism, fx.sprite(palette.hot, 1.05));
        break;
      }
      case 'marrowLance': {
        // Sculpted barbed bone spear cloaked in necrotic emerald fire.
        const spear = new THREE.Mesh(this.boneSpearGeo, this.b.boneMat);
        spear.scale.set(1.15, 1.15, 1.45);
        const shroud = new THREE.Mesh(fx.glowBoltGeo, boltMaterial(palette.paintMid, palette.paintHot, 0.82));
        shroud.scale.set(0.18, 0.18, 0.72);
        group.add(spear, shroud, fx.sprite(palette.hot, 0.95));
        break;
      }
      case 'thorn': {
        const dart = new THREE.Mesh(this.thornGeo, this.thornMat);
        dart.scale.set(0.75, 0.75, 0.9);
        group.add(dart, fx.sprite(palette.mid, 0.5));
        break;
      }
      case 'rebuke': {
        const prism = new THREE.Mesh(this.prismGeo, boltMaterial(palette.paintMid, palette.paintHot));
        prism.scale.set(1.2, 1.2, 1.35);
        group.add(prism, fx.sprite(palette.hot, 1.25));
        break;
      }
      case 'skyfork':
        // Crackling storm head; continuous branching lightning ribbon runs back to the fork.
        group.add(fx.sprite(WHITE, 0.68), fx.sprite(palette.hot, 1.7));
        break;
      case 'cinderBolt':
        break;
    }
    return { group, spin };
  }

  shotFired(ev: Extract<SimEvent, { type: 'fire' }>, sim: WorldView): void {
    const p = sim.projectiles.find((q) => q.id === ev.projectile);
    if (!p) return;
    const origin = tv(ev.origin);
    const muzzle = this.b.muzzle(sim, ev.unit, new THREE.Vector3());
    if (ev.ability === 'cinderBolt') {
      this.b.fx.boltFired(p, muzzle, origin);
      return;
    }
    const { group, spin } = this.buildShot(ev.ability, this.b.host.bodyOf?.(ev.unit));
    group.position.copy(muzzle);
    group.scale.setScalar(ev.unit === this.b.host.me().id ? 0.1 : 0.4);
    const palette = BY_SHOT[ev.ability];
    const rSpec = RIBBON_SPEC[ev.ability];
    const ribbon = rSpec ? new RibbonTrail(rSpec[0], rSpec[1], palette.hot, palette.cool, rSpec[2], 14) : null;
    if (ribbon) {
      ribbon.step(muzzle, 0);
      this.b.fx.scene.add(ribbon.mesh);
    }
    this.b.fx.scene.add(group);
    const shot: Shot = { group, ribbon, spin, offset: muzzle.clone().sub(origin), age: 0, last: muzzle.clone(), kind: ev.ability, own: ev.unit === this.b.host.me().id };
    this.shots.set(p.id, shot);
    if (ev.ability === 'skyfork') {
      shot.arc = this.arcBorn(STORM);
      shot.owner = ev.unit;
      this.b.fx.scene.add(shot.arc.main.mesh, shot.arc.branch.mesh);
      this.b.flash(muzzle, STORM.hot, shot.own ? 0.42 : 1.0, 0.12);
    }
    const dir = tv(ev.dir);
    for (let i = 0, n = this.b.fx.scaleCount(5); i < n; i++) {
      this.b.fx.streaks.spawn({
        pos: muzzle,
        vel: this.b.fx.randomDir(this.b.v1, dir, 0.55).multiplyScalar(this.b.fx.rand(2.5, 6)),
        life: this.b.fx.rand(0.09, 0.18),
        width: 0.04,
        stretch: 0.042,
        color: palette.hot,
        colorEnd: palette.cool,
        drag: 5,
      });
    }
  }

  private dropShot(id: number): void {
    const shot = this.shots.get(id);
    if (!shot) return;
    this.b.fx.scene.remove(shot.group);
    shot.group.traverse((node) => {
      const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !mat.userData.shared) mat.dispose();
    });
    shot.ribbon?.dispose();
    if (shot.arc) this.arcGone(shot.arc);
    this.shots.delete(id);
  }

  /**
   * A blade that has stopped in something stays there: point first for a knife, and for an axe one bit in, with
   * the haft hanging out and down toward whoever threw it. It is taken from the shots in flight.
   */
  private lodge(ev: Extract<SimEvent, { type: 'impact' }>, sim: WorldView): void {
    const how = LODGES[ev.kind];
    const shot = this.shots.get(ev.projectile);
    // Not in the player's own body: it would stand in front of their eyes.
    if (!how || !shot || ev.hitUnit === this.b.host.me().id) return;
    const { fx } = this.b;
    shot.ribbon?.dispose();
    this.shots.delete(ev.projectile);
    const group = shot.group;
    // The way it was going, or straight into the surface if it had not yet moved.
    const way = new THREE.Vector3().copy(group.position).sub(shot.last);
    if (way.lengthSq() < 1e-6) way.set(-ev.normal.x, -ev.normal.y, -ev.normal.z);
    way.normalize();
    // Only the metal stays: its glow goes out.
    for (const child of [...group.children]) {
      if (!(child as THREE.Sprite).isSprite) continue;
      group.remove(child);
      const mat = (child as THREE.Sprite).material;
      if (!mat.userData.shared) mat.dispose();
    }
    group.scale.setScalar(1);
    const unit = ev.hitUnit === null ? undefined : sim.unit(ev.hitUnit);
    const at = this.b.v2.set(ev.pos.x, ev.pos.y, ev.pos.z);
    const face = this.b.v3.set(ev.normal.x, ev.normal.y, ev.normal.z);
    if (unit) {
      const dx = at.x - unit.pos.x, dz = at.z - unit.pos.z, d = Math.hypot(dx, dz);
      if (d > 1e-3) {
        at.x = unit.pos.x + (dx / d) * unit.radius * 0.85;
        at.z = unit.pos.z + (dz / d) * unit.radius * 0.85;
        face.set(dx / d, 0, dz / d);
      }
    }
    if (face.lengthSq() < 1e-6) face.copy(way).negate();
    face.normalize();
    const spin = group.children[0];
    if (shot.spin && spin) {
      const edge = new THREE.Vector3(), haft = new THREE.Vector3();
      if (face.y > 0.6) {
        const ahead = new THREE.Vector3(way.x, 0, way.z);
        if (ahead.lengthSq() < 1e-6) ahead.set(1, 0, 0);
        ahead.normalize().applyAxisAngle(UP_AXIS, fx.rand(-0.35, 0.35));
        const raise = 0.65;
        haft.copy(ahead).multiplyScalar(Math.cos(raise)).addScaledVector(face, -Math.sin(raise));
        edge.copy(face).multiplyScalar(-Math.cos(raise)).addScaledVector(ahead, -Math.sin(raise));
      } else {
        const droop = 0.55;
        edge.copy(face).multiplyScalar(-Math.cos(droop)).addScaledVector(UP_AXIS, -Math.sin(droop));
        haft.copy(UP_AXIS).multiplyScalar(Math.cos(droop)).addScaledVector(face, -Math.sin(droop));
        const lean = fx.rand(0.25, 0.55) * (Math.random() < 0.5 ? -1 : 1);
        edge.applyAxisAngle(face, lean);
        haft.applyAxisAngle(face, lean);
      }
      group.quaternion.identity();
      spin.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(edge, haft, new THREE.Vector3().crossVectors(edge, haft)));
      const size = spin.scale.x;
      const bit = new THREE.Vector3(0.18 * size, 0.155 * size, 0).applyQuaternion(spin.quaternion);
      group.position.copy(at).addScaledVector(edge, how.depth).sub(bit);
    } else {
      const lie = new THREE.Vector3().copy(way);
      if (unit) lie.y += 0.3;
      lie.add(fx.randomDir(this.b.v1).multiplyScalar(0.2)).normalize();
      group.position.copy(at);
      group.lookAt(this.b.v1.copy(at).add(lie));
      const half = spin ? 0.17 * spin.scale.x : 0.15;
      group.position.addScaledVector(lie, how.depth - half);
    }
    const off = new THREE.Vector3().copy(group.position);
    if (unit) off.sub(this.b.v3.set(unit.pos.x, unit.pos.y, unit.pos.z));
    this.lodged.push({ group, unit: unit ? unit.id : null, off, yaw: unit ? unit.yaw : 0, turn: group.quaternion.clone(), life: unit ? how.body : how.ground });
    if (this.lodged.length > MOST_LODGED) this.dropLodged(0);
  }

  private dropLodged(i: number): void {
    const [gone] = this.lodged.splice(i, 1);
    if (!gone) return;
    this.b.fx.scene.remove(gone.group);
    gone.group.traverse((node) => {
      const mat = (node as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !mat.userData.shared) mat.dispose();
    });
  }

  /** Lodged blades ride along with the bodies they are in, and shrink away when their time is up. */
  updateLodged(sim: WorldView, alpha: number, dt: number): void {
    for (let i = this.lodged.length - 1; i >= 0; i--) {
      const l = this.lodged[i]!;
      l.life -= dt;
      const unit = l.unit === null ? undefined : sim.unit(l.unit);
      if (l.life <= 0 || (l.unit !== null && (!unit || !unit.alive))) {
        this.dropLodged(i);
        continue;
      }
      if (unit) {
        l.group.visible = this.b.seen(sim, unit);
        const turn = l.yaw - unit.yaw;
        const yawQ = this.b.q1.setFromAxisAngle(UP_AXIS, -turn);
        l.group.position.copy(l.off).applyQuaternion(yawQ).add(drawnAt(unit, alpha, this.b.v1));
        l.group.quaternion.copy(yawQ).multiply(l.turn);
      }
      l.group.scale.setScalar(Math.min(1, l.life / 0.15));
    }
  }

  shotHit(ev: Extract<SimEvent, { type: 'impact' }>, sim: WorldView): void {
    const held = this.warrior.shieldStruck;
    if (ev.hitUnit === null && held.tick === sim.tick && Math.hypot(ev.pos.x - held.x, ev.pos.y - held.y, ev.pos.z - held.z) < 0.6) {
      this.dropShot(ev.projectile);
      return;
    }
    const solid = isSolidMapHit(sim, ev.pos, ev.hitUnit);
    if (ev.kind === 'cinderBolt') {
      this.b.fx.boltImpact(ev.projectile, ev.pos, ev.normal, PYROMANCER.cinderBolt.burstRadius, solid);
      return;
    }
    const { fx } = this.b;
    const p = tv(ev.pos), n = tv(ev.normal);
    if (ev.kind === 'skyfork') {
      const shot = this.shots.get(ev.projectile);
      if (shot?.arc) this.b.lightning(this.arcTail(sim, shot, p, new THREE.Vector3()), p.clone(), STORM, shot.own ? 0.05 : 0.065, 0.32, shot.own);
    }
    if (!sim.projectiles.some((q) => q.id === ev.projectile)) {
      this.lodge(ev, sim);
      this.dropShot(ev.projectile);
    }
    const palette = BY_SHOT[ev.kind];
    switch (ev.kind) {
      case 'sparkFan':
        this.b.flash(p, palette.hot, 0.85, 0.15);
        this.b.ring(p, n, PYROMANCER.sparkFan.burstRadius * 0.65, palette.paintMid, 0.24);
        this.b.sparks(p, n, palette, 9, 8, 0.14, 6);
        if (solid) fx.decal('scorch', p, n, 0.72, 9);
        break;
      case 'thrownRing':
        break;
      case 'lingeringCinder':
        this.b.flash(p, palette.hot, 1.25, 0.2);
        this.b.ring(p, n, 1.15, palette.paintMid, 0.26);
        this.b.sparks(p, n, palette, 14, 7, 0.16, 9);
        if (solid) fx.decal('scorch', p, n, 1.35, 12);
        fx.flashLight(p, palette.light, 22, 0.22);
        break;
      case 'hatchet':
        this.b.flash(p, palette.hot, 0.65, 0.14);
        this.b.ring(p, n, 0.55, palette.paintHot, 0.22);
        this.b.sparks(p, n, palette, 8, 9, 0.14);
        if (solid) {
          this.b.scraps(p, n, [0.5, 0.45, 0.4], 4, 5, 0.1);
          fx.decal('gouge', p, n, 0.62, 10);
        }
        break;
      case 'returningAxe':
      case 'hurledAxe':
        this.b.flash(p, palette.hot, 1.0, 0.18);
        this.b.ring(p, n, 0.9, palette.paintHot, 0.28);
        this.b.sparks(p, n, palette, 14, 10, 0.16);
        if (solid) {
          this.b.scraps(p, n, [0.5, 0.45, 0.4], 7, 5.5, 0.12);
          this.b.puff(p, DUST, DUST_END, 3, [0.3, 0.9], 0.4, 1);
          fx.decal('gouge', p, n, 0.92, 12);
        }
        fx.flashLight(p, palette.light, 20, 0.2);
        break;
      case 'marrowLance':
        this.b.flash(p, palette.hot, 0.85, 0.18);
        this.b.ring(p, n, 0.62, palette.paintMid, 0.22);
        this.b.scraps(p, n, BONE, solid ? 8 : 4, 6, 0.11);
        this.b.sparks(p, n, palette, 8, 6, 0.14, 3);
        this.b.puff(p, [0.3, 0.6, 0.35], [0.5, 0.7, 0.5], 2, [0.25, 0.8], 0.35, 0.8);
        if (solid) fx.decal('blight', p, n, 0.9, 9);
        if (!solid && ev.hitUnit !== null) this.necromancer.runThrough(ev, sim, p, n);
        break;
      case 'knife':
        this.b.flash(p, palette.hot, 0.5, 0.12);
        this.b.sparks(p, n, palette, 6, 7, 0.11);
        break;
      case 'barbedKnife':
        this.b.flash(p, palette.hot, 0.55, 0.13);
        this.b.sparks(p, n, palette, 6, 7, 0.11);
        if (ev.hitUnit !== null) this.b.scraps(p, n, BLOOD.paintMid, 7, 4.5, 0.085);
        break;
      case 'noonstar':
        // Radiant solar starburst; consecrate decal ONLY on solid map surfaces (never floating mid-air).
        fx.burst(p, n, TEMPLAR.noonstar.burstRadius, palette, 1.5);
        if (solid) fx.decal('consecrate', p, n, TEMPLAR.noonstar.burstRadius * 0.75, 10);
        break;
      case 'knucklebone':
        this.b.scraps(p, n, BONE, solid ? 4 : 3, 4.5, 0.085);
        this.b.sparks(p, n, palette, 3, 5, 0.1, 3);
        break;
      case 'corpseCandle':
        this.b.flash(p, palette.hot, 1.15, 0.22);
        this.b.ring(p, n, 0.75, palette.paintMid, 0.25);
        this.b.sparks(p, n, palette, 12, 5, 0.14, -3);
        this.b.puff(p, [0.6, 0.8, 0.62], [0.8, 0.9, 0.8], 3, [0.3, 1], 0.35, 0.8);
        break;
      case 'hemlockFlask':
        this.b.flash(p, palette.hot, 1.0, 0.18);
        this.b.ring(p, n, 0.85, palette.paintMid, 0.24);
        this.b.scraps(p, n, [0.75, 0.95, 0.7], 12, 6, 0.095);
        this.b.sparks(p, n, palette, 8, 5, 0.12, 4);
        this.b.puff(p, [0.4, 0.7, 0.2], [0.6, 0.8, 0.4], 5, [0.5, 1.6], 0.45, 1.2);
        break;
      case 'longthorn':
        this.b.flash(p, palette.hot, 0.7, 0.14);
        this.b.ring(p, n, 0.5, palette.paintMid, 0.2);
        this.b.scraps(p, n, [0.6, 0.42, 0.2], 7, 6, 0.1);
        this.b.sparks(p, n, palette, 8, 7, 0.13, 6);
        break;
      case 'tithe':
        this.b.flash(p, palette.hot, 0.88, 0.18);
        this.b.ring(p, n, 0.65, palette.paintMid, 0.26);
        this.b.sparks(p, n, palette, 8, 6, 0.13, 2);
        break;
      case 'giftBlade':
      case 'venomBlade':
        this.b.flash(p, palette.hot, 0.6, 0.14);
        this.b.scraps(p, n, palette.paintMid, 8, 4.5, 0.095);
        this.b.puff(p, [0.3, 0.6, 0.12], [0.5, 0.75, 0.3], 2, [0.25, 0.9], 0.4, 0.7);
        break;
      case 'thorn':
        this.b.scraps(p, n, [0.6, 0.42, 0.2], 4, 4.5, 0.085);
        this.b.sparks(p, n, palette, 5, 5, 0.1, 6);
        break;
      case 'rebuke':
        this.b.flash(p, palette.hot, 1.1, 0.2);
        this.b.ring(p, n, 0.82, palette.paintMid, 0.3);
        this.b.sparks(p, n, palette, 10, 7, 0.14, 2);
        fx.flashLight(p, palette.light, 20, 0.22);
        break;
      case 'skyfork':
        if (ev.hitUnit !== null) this.shaman.shocked(sim, ev.pos);
        this.b.flash(p, palette.hot, 0.9, 0.12);
        this.b.ring(p, n, 0.55, palette.paintMid, 0.22);
        for (let i = 0; i < 3; i++) {
          this.b.lightning(p, this.b.v2.copy(p).add(fx.randomDir(this.b.v1, n, 1).multiplyScalar(fx.rand(0.8, 1.8))).clone(), palette, 0.028, 0.2);
        }
        this.b.sparks(p, n, palette, 14, 11, 0.14, 6);
        if (solid) fx.decal('lightning', p, n, 1.1, 8);
        fx.flashLight(p, palette.light, 18, 0.16);
        break;
    }
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.shots.keys()]) this.dropShot(id);
    while (this.lodged.length > 0) this.dropLodged(0);
  }

  /** Shots in flight. */
  updateShots(sim: WorldView, alpha: number, dt: number): void {
    const { fx } = this.b;
    if (this.shots.size > 0) {
      const live = this.liveScratch;
      live.clear();
      for (const p of sim.projectiles) live.set(p.id, p);
      for (const [id, shot] of this.shots) {
        const p = live.get(id);
        if (!p) {
          this.dropShot(id);
          continue;
        }
        shot.age += dt;
        const settle = Math.max(0, 1 - shot.age / 0.12);
        const at = drawnAt(p, alpha, shot.group.position).addScaledVector(shot.offset, settle * settle);
        const way = this.b.v1.set(p.pos.x - p.prevPos.x, p.pos.y - p.prevPos.y, p.pos.z - p.prevPos.z);
        if (way.lengthSq() < 1e-8) way.set(p.dir.x, p.dir.y, p.dir.z);
        shot.group.lookAt(this.b.v2.copy(at).add(way));
        const grow = shot.own ? 0.1 + 0.9 * Math.min(1, shot.age / 0.18) : 0.4 + 0.6 * Math.min(1, shot.age / 0.1);
        shot.group.scale.setScalar(grow);
        shot.ribbon?.step(at, dt, grow);
        if (shot.spin) {
          shot.spin.rotation.x += dt * 17;
          if (shot.kind === 'noonstar') shot.spin.rotation.y += dt * 9;
        }
        const palette = BY_SHOT[shot.kind];
        const bright = BRIGHT_SHOTS.has(shot.kind);
        const quick = shot.kind === 'hatchet' || shot.kind === 'longthorn';
        const steps = shot.age > 0.03 ? (bright ? 2 : quick ? 3 : 1) : 0;
        for (let i = 0; i < steps; i++) {
          this.b.v2.copy(shot.last).lerp(at, (i + 1) / steps);
          fx.glow.spawn({ pos: this.b.v2, vel: fx.randomDir(this.b.v3).multiplyScalar(shot.kind === 'skyfork' ? 2.2 : quick ? 0.25 : 0.6), life: fx.rand(0.12, bright ? 0.28 : 0.18), size: [bright ? 0.15 : quick ? 0.09 : 0.075, 0.02], color: quick ? palette.hot : palette.mid, colorEnd: palette.cool, drag: 2 });
        }
        if (palette === FIRE) fx.tongues(at, shot.last, shot.kind === 'lingeringCinder' ? 1 : 0.4, dt);
        if (shot.kind === 'lingeringCinder' && Math.random() < dt * 40) {
          fx.streaks.spawn({ pos: at, vel: this.b.v3.set(fx.rand(-0.6, 0.6), -1.6, fx.rand(-0.6, 0.6)), life: fx.rand(0.28, 0.48), width: 0.05, stretch: 0.045, color: FIRE.hot, colorEnd: FIRE.cool, gravity: 8 });
        }
        if (shot.kind === 'corpseCandle' && Math.random() < dt * 40) {
          fx.glow.spawn({ pos: at, vel: this.b.v3.set(fx.rand(-0.3, 0.3), 1.1, fx.rand(-0.3, 0.3)), life: fx.rand(0.3, 0.5), size: [0.15, 0.02], color: GRAVE.hot, colorEnd: GRAVE.cool, gravity: -3 });
        }
        if ((shot.kind === 'venomBlade' || shot.kind === 'giftBlade' || shot.kind === 'hemlockFlask') && Math.random() < dt * 30) {
          fx.shards.spawn({ pos: at, vel: this.b.v3.set(fx.rand(-0.3, 0.3), -0.5, fx.rand(-0.3, 0.3)), life: 0.48, size: [0.06, 0.02], color: VENOM.paintMid, gravity: 9 });
        }
        if (shot.kind === 'lingeringCinder' || shot.kind === 'noonstar' || shot.kind === 'skyfork') {
          fx.ambientLight(10000 + id, at, palette.light, 11, 0.08);
        }
        if (shot.arc) this.arcLaid(shot.arc, this.arcTail(sim, shot, at, this.b.a3), at, shot.own ? 0.045 : 0.06, dt, shot.own);
        shot.last.copy(at);
      }
    }
  }
}
