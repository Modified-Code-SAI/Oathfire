// Things thrown and shot: each in flight, the blades that lodge in what they hit, and what a hit looks like.

import * as THREE from 'three';
import { PYROMANCER, TEMPLAR } from '../../../sim/data';
import type { WorldView } from '../../world';
import type { Projectile, ProjectileKind, SimEvent } from '../../../sim/types';
import { drawnAt } from '../../num';
import { FIRE, type Palette, tv } from '../fx';
import { boltMaterial } from '../lightShapes';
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

interface Shot {
  group: THREE.Group;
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

/** A jagged line of lightning that is kept alive and moved from frame to frame. */
interface LiveArc {
  group: THREE.Group;
  inner: THREE.Mesh[];
  outer: THREE.Mesh[];
  core: THREE.MeshBasicMaterial;
  sheath: THREE.MeshBasicMaterial;
  /** How far each joint stands off the straight line, as a share of the arc's wander. It is thrown afresh every few frames. */
  kinks: THREE.Vector3[];
  /** Seconds until the kinks are thrown again. */
  next: number;
}

/** The longest the shaman's arc of lightning stretches behind its head, in metres. */
const ARC_REACH = 16;

export class Shots {
  private readonly shots = new Map<number, Shot>();
  readonly lodged: Lodged[] = [];

  constructor(
    private readonly b: Brush,
    private readonly warrior: WarriorFx,
    private readonly necromancer: NecromancerFx,
    private readonly shaman: ShamanFx,
  ) {}

  /** A line of lightning to be kept alive and moved about: see `arcLaid`. */
  private arcBorn(palette: Palette, pieces = 9): LiveArc {
    const core = this.b.fx.flatMat([1.5, 1.6, 1.8], 1, false);
    const sheath = this.b.fx.flatMat(palette.paintMid, 0.7, true);
    const group = new THREE.Group();
    const inner: THREE.Mesh[] = [], outer: THREE.Mesh[] = [], kinks: THREE.Vector3[] = [];
    for (let i = 0; i < pieces; i++) {
      inner.push(new THREE.Mesh(this.b.segGeo, core));
      outer.push(new THREE.Mesh(this.b.segGeo, sheath));
    }
    for (let i = 0; i <= pieces; i++) kinks.push(new THREE.Vector3());
    group.add(...inner, ...outer);
    return { group, inner, outer, core, sheath, kinks, next: 0 };
  }

  /** Lays a living arc between two points. Its kinks are thrown afresh every few frames, so it writhes as lightning does. */
  private arcLaid(arc: LiveArc, from: THREE.Vector3, to: THREE.Vector3, width: number, dt: number, taper = false): void {
    const length = from.distanceTo(to);
    arc.group.visible = length > 0.05;
    if (!arc.group.visible) return;
    arc.next -= dt;
    if (arc.next <= 0) {
      arc.next = 0.045;
      for (const kink of arc.kinks) this.b.fx.randomDir(kink).multiplyScalar(this.b.fx.rand(0.3, 1));
    }
    const pieces = arc.inner.length;
    const wander = Math.min(0.5, length * 0.08);
    const a = this.b.a1, b = this.b.a2;
    for (let i = 0; i < pieces; i++) {
      a.lerpVectors(from, to, i / pieces);
      if (i > 0) a.addScaledVector(arc.kinks[i]!, wander);
      b.lerpVectors(from, to, (i + 1) / pieces);
      if (i + 1 < pieces) b.addScaledVector(arc.kinks[i + 1]!, wander);
      const span = a.distanceTo(b);
      const thin = taper ? nearThin(from.distanceTo(a)) : 1;
      for (const [mesh, w] of [[arc.inner[i]!, width * thin], [arc.outer[i]!, width * 3.2 * thin]] as const) {
        mesh.position.copy(a);
        mesh.lookAt(b);
        mesh.scale.set(w, w, span);
      }
    }
  }

  private arcGone(arc: LiveArc): void {
    this.b.fx.scene.remove(arc.group);
    arc.core.dispose();
    arc.sheath.dispose();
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
      mesh.scale.set(wide * 1.6, wide * 1.6, long * 1.25);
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
        spin = thrown(this.b.weaponModel('axe', body), 1.15, 0.7);
        if (!spin) bolt(0.3, 0.3, 1);
        break;
      case 'returningAxe':
        // The same axe, with more light on it: it is in the air for a long time and comes back.
        spin = thrown(this.b.weaponModel('axe', body), 1.15, 1.1);
        if (!spin) bolt(0.3, 0.3, 1.2);
        break;
      case 'sparkFan':
        bolt(0.085, 0.34, 0.7);
        break;
      case 'thrownRing':
        // A ball of cold, round where a bolt is long.
        bolt(0.24, 0.1, 1.5);
        break;
      case 'lingeringCinder':
        // A heavy coal of a bolt: fat, slow, and dripping fire all the way.
        bolt(0.2, 0.3, 1.7);
        break;
      case 'hatchet':
        // The same make of axe, well under its size.
        spin = thrown(this.b.weaponModel('axe', body), 0.72, 0.6);
        if (!spin) bolt(0.18, 0.2, 0.6);
        break;
      case 'knife':
      case 'barbedKnife':
      case 'venomBlade':
      case 'giftBlade':
        spin = thrown(this.b.weaponModel('knife', body), kind === 'barbedKnife' ? 1.75 : 1.5, kind === 'knife' ? 0.45 : 0.6);
        // A knife flies point first.
        if (spin) spin.rotation.x = Math.PI / 2;
        else bolt(0.1, 0.28, 0.5);
        spin = null;
        break;
      case 'noonstar':
        // A small sun: round, heavy and slow.
        bolt(0.34, 0.2, 2.4);
        break;
      case 'knucklebone': {
        // A bone, end over end.
        const bone = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...BONE), toneMapped: false }));
        bone.scale.set(0.11, 0.11, 0.15);
        spin = new THREE.Group();
        spin.add(bone);
        group.add(spin, fx.sprite(palette.mid, 0.34));
        break;
      }
      case 'corpseCandle':
        // A pale flame: far more glow than bolt.
        bolt(0.14, 0.17, 1.7);
        break;
      case 'hemlockFlask': {
        // A round flask with a stopper, tumbling as it falls.
        const glass = new THREE.Mesh(fx.ballGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...palette.paintMid), toneMapped: false }));
        glass.scale.setScalar(0.16);
        const stopper = new THREE.Mesh(fx.boltGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.78, 0.68, 0.5), toneMapped: false }));
        stopper.scale.set(0.09, 0.09, 0.09);
        stopper.position.z = 0.19;
        spin = new THREE.Group();
        spin.add(glass, stopper);
        group.add(spin, fx.sprite(palette.mid, 0.7));
        break;
      }
      case 'longthorn':
        bolt(0.075, 0.62, 0.6);
        break;
      case 'tithe':
        bolt(0.12, 0.28, 0.9);
        break;
      case 'marrowLance':
        bolt(0.1, 0.5, 0.8);
        break;
      case 'thorn':
        bolt(0.07, 0.3, 0.4);
        break;
      case 'rebuke':
        bolt(0.17, 0.26, 1.1);
        break;
      case 'skyfork':
        // Only the bright head of it. The arc of lightning that runs back to the fork is drawn as it flies.
        group.add(fx.sprite(WHITE, 0.55), fx.sprite(palette.mid, 1.5));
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
    this.b.fx.scene.add(group);
    const shot: Shot = { group, spin, offset: muzzle.clone().sub(origin), age: 0, last: muzzle.clone(), kind: ev.ability, own: ev.unit === this.b.host.me().id };
    this.shots.set(p.id, shot);
    if (ev.ability === 'skyfork') {
      // The shaman's bolt is an arc of lightning that leaps from the fork and runs out to wherever its head has got to.
      shot.arc = this.arcBorn(STORM);
      shot.owner = ev.unit;
      this.b.fx.scene.add(shot.arc.group);
      this.b.flash(muzzle, STORM.hot, shot.own ? 0.35 : 0.9, 0.12);
    }
    const palette = BY_SHOT[ev.ability];
    const dir = tv(ev.dir);
    for (let i = 0; i < 4; i++) {
      this.b.fx.glow.spawn({ pos: muzzle, vel: this.b.fx.randomDir(this.b.v1, dir, 0.6).multiplyScalar(this.b.fx.rand(1, 4)), life: this.b.fx.rand(0.1, 0.2), size: [0.07, 0.01], color: palette.mid, colorEnd: palette.cool, drag: 4 });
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
    // Where it bites: on a body, the skin under the point it struck (the rules say where the shot's own width first
    // touched, a hand's breadth out); elsewhere, where it struck.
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
      // An axe, two-bitted. One bit (its own +X) goes into the target and the other stands out. In a body or a wall
      // the haft (its own +Y, toward the head) hangs from the head and out, its end toward whoever threw it, leaning
      // a little to one side so it never hides edge-on behind the sights. In the ground one bit goes down and the
      // haft rises back toward the thrower.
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
      // The edge of the bit meets the target: it is out along +X from the haft and a little up it from the middle.
      const size = spin.scale.x;
      const bit = new THREE.Vector3(0.18 * size, 0.155 * size, 0).applyQuaternion(spin.quaternion);
      group.position.copy(at).addScaledVector(edge, how.depth).sub(bit);
    } else {
      // A knife flies point first, centred on its middle: the point goes in, the rest stands out. In a body its
      // weight tips the handle down a little, and no two sit quite alike.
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
        // Hidden with a hidden foe, or it would give them away.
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
    // A shot stopped by the shield the player holds up bursts an arm's length from their eye: it is drawn as fire or
    // sparks thrown off round the shield, with the blow that struck it, not as a burst that fills the view.
    const held = this.warrior.shieldStruck;
    if (ev.hitUnit === null && held.tick === sim.tick && Math.hypot(ev.pos.x - held.x, ev.pos.y - held.y, ev.pos.z - held.z) < 0.6) {
      this.dropShot(ev.projectile);
      return;
    }
    if (ev.kind === 'cinderBolt') {
      this.b.fx.boltImpact(ev.projectile, ev.pos, ev.normal, PYROMANCER.cinderBolt.burstRadius);
      return;
    }
    const { fx } = this.b;
    const p = tv(ev.pos), n = tv(ev.normal);
    if (ev.kind === 'skyfork') {
      // The arc lands: one last hard stroke from the fork, or from as far back as the arc reached, to where it struck.
      const shot = this.shots.get(ev.projectile);
      if (shot?.arc) this.b.lightning(this.arcTail(sim, shot, p, new THREE.Vector3()), p.clone(), STORM, shot.own ? 0.05 : 0.065, 0.32, shot.own);
    }
    // A shot that passes through its target flies on. A blade that stops bites in and stays a moment.
    if (!sim.projectiles.some((q) => q.id === ev.projectile)) {
      this.lodge(ev, sim);
      this.dropShot(ev.projectile);
    }
    const palette = BY_SHOT[ev.kind];
    const solid = ev.hitUnit === null;
    switch (ev.kind) {
      case 'sparkFan':
        this.b.flash(p, palette.hot, 0.8, 0.14);
        this.b.ring(p, n, PYROMANCER.sparkFan.burstRadius * 0.7, palette.paintMid, 0.22);
        this.b.sparks(p, n, palette, 7, 7, 0.13, 6);
        if (solid) fx.decal('scorch', p, n, 0.75, 9);
        break;
      case 'thrownRing':
        // The ring it bursts into is drawn when it goes off.
        break;
      case 'lingeringCinder':
        // A splash of fire. The burning ground it leaves is drawn as the patch begins.
        this.b.flash(p, palette.hot, 1.1, 0.18);
        this.b.ring(p, n, 1.1, palette.paintMid, 0.25);
        this.b.sparks(p, n, palette, 12, 6, 0.15, 9);
        if (solid) fx.decal('scorch', p, n, 1.4, 12);
        fx.flashLight(p, palette.light, 18, 0.2);
        break;
      case 'hatchet':
        this.b.flash(p, palette.hot, 0.6, 0.13);
        this.b.ring(p, n, 0.55, palette.paintHot, 0.22);
        this.b.sparks(p, n, palette, 7, 8, 0.13);
        if (solid) {
          this.b.scraps(p, n, [0.5, 0.45, 0.4], 3, 4, 0.1);
          fx.decal('gouge', p, n, 0.65, 10);
        }
        break;
      case 'returningAxe':
      case 'hurledAxe':
        this.b.flash(p, palette.hot, 0.9, 0.16);
        this.b.ring(p, n, 0.9, palette.paintHot, 0.28);
        this.b.sparks(p, n, palette, 12, 9, 0.16);
        if (solid) {
          this.b.scraps(p, n, [0.5, 0.45, 0.4], 6, 5, 0.12);
          this.b.puff(p, DUST, DUST_END, 3, [0.3, 0.9], 0.4, 1);
          fx.decal('gouge', p, n, 0.95, 12);
        }
        fx.flashLight(p, palette.light, 16, 0.18);
        break;
      case 'marrowLance':
        this.b.flash(p, palette.hot, 0.7, 0.16);
        this.b.scraps(p, n, BONE, solid ? 7 : 3, 5, 0.1);
        this.b.sparks(p, n, palette, 6, 5, 0.13, 3);
        this.b.puff(p, [0.3, 0.6, 0.35], [0.5, 0.7, 0.5], 2, [0.25, 0.8], 0.35, 0.8);
        if (solid) fx.decal('blight', p, n, 0.95, 9);
        if (!solid) this.necromancer.runThrough(ev, sim, p, n);
        break;
      case 'knife':
        this.b.flash(p, palette.hot, 0.45, 0.12);
        this.b.sparks(p, n, palette, 5, 6, 0.1);
        break;
      case 'barbedKnife':
        // It goes in and stays in: what flies from a body is blood.
        this.b.flash(p, palette.hot, 0.5, 0.12);
        this.b.sparks(p, n, palette, 5, 6, 0.1);
        if (!solid) this.b.scraps(p, n, BLOOD.paintMid, 6, 3.5, 0.08);
        break;
      case 'noonstar':
        // It bursts as a Cinder Bolt does, in gold, out to as far as it burns.
        fx.burst(p, n, TEMPLAR.noonstar.burstRadius, palette, 1.4);
        fx.decal('consecrate', p, n, TEMPLAR.noonstar.burstRadius * 0.75, 10);
        break;
      case 'knucklebone':
        this.b.scraps(p, n, BONE, solid ? 3 : 2, 4, 0.08);
        this.b.sparks(p, n, palette, 2, 4, 0.1, 3);
        break;
      case 'corpseCandle':
        // It gutters out: sparks that climb, and a breath of pale smoke.
        this.b.flash(p, palette.hot, 1, 0.2);
        this.b.sparks(p, n, palette, 10, 4, 0.14, -3);
        this.b.puff(p, [0.6, 0.8, 0.62], [0.8, 0.9, 0.8], 3, [0.3, 1], 0.35, 0.8);
        break;
      case 'hemlockFlask':
        // Glass, and the first breath of the cloud. The cloud itself is drawn as it begins.
        this.b.flash(p, palette.hot, 0.9, 0.16);
        this.b.scraps(p, n, [0.75, 0.9, 0.7], 9, 5, 0.09);
        this.b.puff(p, [0.4, 0.7, 0.2], [0.6, 0.8, 0.4], 5, [0.5, 1.6], 0.45, 1.2);
        break;
      case 'longthorn':
        this.b.flash(p, palette.hot, 0.6, 0.13);
        this.b.scraps(p, n, [0.6, 0.42, 0.2], 6, 5, 0.1);
        this.b.sparks(p, n, palette, 7, 6, 0.12, 6);
        break;
      case 'tithe':
        this.b.flash(p, palette.hot, 0.8, 0.18);
        this.b.ring(p, n, 0.6, palette.paintMid, 0.26);
        this.b.sparks(p, n, palette, 6, 5, 0.13, 2);
        break;
      case 'giftBlade':
      case 'venomBlade':
        this.b.flash(p, palette.hot, 0.55, 0.14);
        this.b.scraps(p, n, palette.paintMid, 7, 4, 0.09);
        this.b.puff(p, [0.3, 0.6, 0.12], [0.5, 0.75, 0.3], 2, [0.25, 0.9], 0.4, 0.7);
        break;
      case 'thorn':
        this.b.scraps(p, n, [0.6, 0.42, 0.2], 3, 4, 0.08);
        this.b.sparks(p, n, palette, 4, 4, 0.1, 6);
        break;
      case 'rebuke':
        this.b.flash(p, palette.hot, 1, 0.2);
        this.b.ring(p, n, 0.8, palette.paintMid, 0.3);
        this.b.sparks(p, n, palette, 8, 6, 0.14, 2);
        fx.flashLight(p, palette.light, 16, 0.2);
        break;
      case 'skyfork':
        if (ev.hitUnit !== null) this.shaman.shocked(sim, ev.pos);
        // Where the arc earths itself: a small flash, a ring, and small forks crawling off over whatever it struck.
        // The flash is kept small and short, or its glare hides the arcs that leap on from here.
        this.b.flash(p, palette.hot, 0.8, 0.1);
        this.b.ring(p, n, 0.5, palette.paintMid, 0.22);
        for (let i = 0; i < 4; i++) {
          this.b.lightning(p, this.b.v2.copy(p).add(fx.randomDir(this.b.v1, n, 1).multiplyScalar(fx.rand(0.8, 1.7))).clone(), palette, 0.03, 0.2);
        }
        this.b.sparks(p, n, palette, 12, 10, 0.13, 6);
        if (solid) fx.decal('lightning', p, n, 1.15, 8);
        fx.flashLight(p, palette.light, 14, 0.14);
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
      const live = new Map<number, Projectile>();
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
        shot.group.scale.setScalar(shot.own ? 0.1 + 0.9 * Math.min(1, shot.age / 0.18) : 0.4 + 0.6 * Math.min(1, shot.age / 0.1));
        if (shot.spin) shot.spin.rotation.x += dt * 17;
        const palette = BY_SHOT[shot.kind];
        const bright = BRIGHT_SHOTS.has(shot.kind);
        // A hatchet is small and very fast, so it is followed by the line of sparks it leaves. So is a long thorn.
        const quick = shot.kind === 'hatchet' || shot.kind === 'longthorn';
        const steps = shot.age > 0.03 ? (bright ? 3 : quick ? 4 : 1) : 0;
        for (let i = 0; i < steps; i++) {
          this.b.v2.copy(shot.last).lerp(at, (i + 1) / steps);
          fx.glow.spawn({ pos: this.b.v2, vel: fx.randomDir(this.b.v3).multiplyScalar(shot.kind === 'skyfork' ? 2.2 : quick ? 0.25 : 0.6), life: fx.rand(0.12, bright ? 0.3 : 0.2), size: [bright ? 0.16 : quick ? 0.1 : 0.08, 0.02], color: quick ? palette.hot : palette.mid, colorEnd: palette.cool, drag: 2 });
        }
        if (palette === FIRE) fx.tongues(at, shot.last, shot.kind === 'lingeringCinder' ? 1 : 0.4, dt);
        if (shot.kind === 'lingeringCinder' && Math.random() < dt * 40) {
          fx.glow.spawn({ pos: at, vel: this.b.v3.set(fx.rand(-0.4, 0.4), -1.2, fx.rand(-0.4, 0.4)), life: fx.rand(0.3, 0.5), size: [0.13, 0.02], color: FIRE.hot, colorEnd: FIRE.cool, gravity: 7 });
        }
        if (shot.kind === 'corpseCandle' && Math.random() < dt * 40) {
          // A flame, so what it sheds climbs.
          fx.glow.spawn({ pos: at, vel: this.b.v3.set(fx.rand(-0.3, 0.3), 1.1, fx.rand(-0.3, 0.3)), life: fx.rand(0.3, 0.5), size: [0.15, 0.02], color: GRAVE.hot, colorEnd: GRAVE.cool, gravity: -3 });
        }
        if ((shot.kind === 'venomBlade' || shot.kind === 'giftBlade' || shot.kind === 'hemlockFlask') && Math.random() < dt * 30) {
          fx.paint.spawn({ pos: at, vel: this.b.v3.set(0, -0.5, 0), life: 0.5, size: [0.07, 0.03], color: VENOM.paintMid, gravity: 9 });
        }
        if (shot.kind === 'lingeringCinder' || shot.kind === 'noonstar' || shot.kind === 'skyfork') {
          fx.ambientLight(10000 + id, at, palette.light, 10, 0.08);
        }
        if (shot.arc) this.arcLaid(shot.arc, this.arcTail(sim, shot, at, this.b.a3), at, shot.own ? 0.045 : 0.06, dt, shot.own);
        shot.last.copy(at);
      }
    }
  }
}
