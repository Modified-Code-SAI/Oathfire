// Shields and walls: raised, struck, worn down and broken.

import * as THREE from 'three';
import type { WorldView } from '../../world';
import type { BarrierKind, SimEvent } from '../../../sim/types';
import { glowMap } from '../viewmodel';
import { FROST, type RGB, tv } from '../fx';
import { WallLight } from '../lightwall';
import { type ShieldPane, shieldPaneMaterial } from '../vfxShaders';
import type { Brush } from './brush';
import { DUST, DUST_END, FOE_RIM, SHIELDS, SPLINTER, STEEL, SUN, WALLS } from './palettes';
import { crackMap } from './pictures';
import { plantedPaint } from './views';
import type { WarriorFx } from './warrior';

interface BarrierView {
  kind: BarrierKind;
  mesh: THREE.Mesh;
  color: RGB;
  halfWidth: number;
  halfHeight: number;
  age: number;
  struck: number;
  ending: number;
  /** Something solid standing where the barrier is: the warrior's own shield, planted in the ground. */
  prop: THREE.Object3D | null;
  /** That thing's own paint, where it thins when seen from close by. */
  propPaint: THREE.MeshStandardMaterial[];
  /** The cracks of a wall of light worn near to breaking, drawn over it, if it is one. */
  cracks: THREE.Mesh | null;
  /** The light a wall of light is drawn in, if it is one. */
  light: WallLight | null;
  /** Energy force-pane shader handle for non-wall barriers, so impacts flare the shader directly. */
  pane: ShieldPane | null;
}

export class Barriers {
  private readonly barriers = new Map<number, BarrierView>();
  /** A flat sliver of a broken wall of light. */
  private readonly sliverGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.35, 0, 0.55, -0.25, 0, 0.05, 0.6, 0], 3));

  constructor(
    private readonly b: Brush,
    private readonly warrior: WarriorFx,
  ) {}

  /** A blow landed on a shield or a wall. */
  struck(ev: Extract<SimEvent, { type: 'barrierHit' }>, sim: WorldView): void {
    if (ev.barrier === this.warrior.myShield) {
      this.warrior.shieldStruck = { tick: sim.tick, x: ev.pos.x, y: ev.pos.y, z: ev.pos.z };
      this.warrior.ownShieldStruck(ev);
      return;
    }
    const view = this.barriers.get(ev.barrier);
    const p = tv(ev.pos);
    if (view && SHIELDS.has(view.kind)) {
      // A warrior's shield rings like iron, a heavy blow wider; what is thrown off it is sparks and splinters.
      view.struck = 1;
      const normal = this.b.v3.set(Math.sin(view.mesh.rotation.y), 0, Math.cos(view.mesh.rotation.y));
      const weight = Math.min(1, ev.amount / 450);
      this.b.ring(p, normal, 0.5 + 1 * weight, view.color, 0.26);
      this.b.flash(p, [1.4, 1.25, 1.0], 0.5 + 0.7 * weight, 0.12);
      this.b.sparks(p, null, STEEL, 5 + Math.round(9 * weight), 7, 0.12, 9);
      if (weight > 0.5) this.b.scraps(p, null, SPLINTER, 3, 4, 0.08);
    } else if (view) {
      view.struck = 1;
      const normal = this.b.v3.set(Math.sin(view.mesh.rotation.y), 0, Math.cos(view.mesh.rotation.y));
      if (view.light) {
        // A wall of light shows the weight of every blow: a ring of light runs out over it from where it landed,
        // wider from a heavy one, which throws more light.
        const weight = Math.min(1, ev.amount / 450);
        const mesh = view.mesh;
        const along = (p.x - mesh.position.x) * Math.cos(mesh.rotation.y) - (p.z - mesh.position.z) * Math.sin(mesh.rotation.y);
        view.light.struck(along + view.halfWidth, p.y - (mesh.position.y - mesh.scale.y), weight);
        this.b.ring(p, normal, 0.3 + 0.4 * weight, [1.5, 1.4, 1.1], 0.16);
        this.b.sparks(p, null, { ...STEEL, hot: view.color, cool: view.color }, 4 + Math.round(8 * weight), 5, 0.12, 3);
        this.b.flash(p, view.color, 0.6 + 0.8 * weight, 0.14);
      } else {
        this.b.sparks(p, null, { ...STEEL, hot: view.color, cool: view.color }, 6, 5, 0.12, 3);
        this.b.ring(p, normal, 0.7, view.color, 0.25);
      }
    }
  }

  /** A shield or a wall is gone: broken, it bursts; let go, it fades. */
  ended(ev: Extract<SimEvent, { type: 'barrierEnd' }>): void {
    const { fx } = this.b;
    if (ev.barrier === this.warrior.myShield) {
      // Broken, it was drawn with the blow that broke it.
      this.warrior.myShield = 0;
      return;
    }
    const view = this.barriers.get(ev.barrier);
    if (!view || view.ending >= 0) return;
    if (ev.reason === 'broken' && WALLS.has(view.kind)) {
      this.wallShattered(view);
      this.dropBarrier(ev.barrier);
    } else if (ev.reason === 'broken' && SHIELDS.has(view.kind)) {
      this.warrior.shieldShattered(view.mesh.position, view.mesh.rotation.y, view.halfWidth, view.halfHeight, view.color);
      this.dropBarrier(ev.barrier);
    } else if (ev.reason === 'broken' && view.kind === 'rimewall') {
      // Ice wall shatters into tumbling crystalline shards and blinding frost streaks.
      const mesh = view.mesh;
      const across = this.b.a1.set(Math.cos(mesh.rotation.y), 0, -Math.sin(mesh.rotation.y));
      const facing = this.b.a2.set(Math.sin(mesh.rotation.y), 0, Math.cos(mesh.rotation.y));
      for (let i = 0; i < 36; i++) {
        const at = this.b.v2.copy(mesh.position).addScaledVector(across, fx.rand(-1, 1) * view.halfWidth).setY(mesh.position.y + fx.rand(-0.9, 0.9) * view.halfHeight);
        const out = (i % 2 === 0 ? 1 : -1) * fx.rand(1.8, 6.5);
        const vel = this.b.v1.set(facing.x * out + fx.rand(-1.8, 1.8), fx.rand(1.2, 5.5), facing.z * out + fx.rand(-1.8, 1.8));
        fx.shards.spawn({ pos: at, vel, life: fx.rand(0.55, 1.15), size: [fx.rand(0.12, 0.28), 0.04], color: [0.76, 0.92, 1.0], gravity: 13, drag: 0.7, spin: fx.rand(-14, 14) });
      }
      for (let i = 0; i < 24; i++) {
        const at = this.b.v2.copy(mesh.position).addScaledVector(across, fx.rand(-1, 1) * view.halfWidth).setY(mesh.position.y + fx.rand(-0.9, 0.9) * view.halfHeight);
        const vel = fx.randomDir(this.b.v1).multiplyScalar(fx.rand(3.5, 9));
        fx.streaks.spawn({ pos: at, vel, life: fx.rand(0.25, 0.55), width: fx.rand(0.05, 0.11), stretch: 0.075, color: FROST.hot, colorEnd: FROST.cool, gravity: 6, drag: 1.4 });
      }
      this.b.puff(mesh.position, [0.76, 0.9, 1.0], [0.95, 0.98, 1.0], 6, [0.8, 2.2], 0.36, 1.8);
      this.b.flash(mesh.position, FROST.hot, 3.0, 0.3);
      fx.flashLight(mesh.position, FROST.light, 55, 0.35);
      this.b.shock(0.28, mesh.position);
      this.dropBarrier(ev.barrier);
    } else if (ev.reason === 'broken') {
      // It bursts into pieces of light.
      const mesh = view.mesh;
      const across = this.b.v3.set(Math.cos(mesh.rotation.y), 0, -Math.sin(mesh.rotation.y));
      for (let i = 0; i < 26; i++) {
        const at = this.b.v2.copy(mesh.position).addScaledVector(across, fx.rand(-1, 1) * view.halfWidth).setY(mesh.position.y + fx.rand(-1, 1) * view.halfHeight);
        const vel = fx.randomDir(this.b.v1).multiplyScalar(fx.rand(2.5, 7));
        fx.streaks.spawn({ pos: at, vel, life: fx.rand(0.25, 0.6), width: fx.rand(0.05, 0.1), stretch: 0.07, color: view.color, colorEnd: view.color, gravity: 6, drag: 1.5 });
      }
      this.b.flash(mesh.position, view.color, 2.6, 0.3);
      this.dropBarrier(ev.barrier);
    } else {
      view.ending = 0;
    }
  }

  /**
   * A wall of light driven into the ground: dust and light thrown out all along its foot, a seam of light opening
   * along the ground from its middle to its ends, and the wall flaring as it rises (in the update).
   */
  private wallPlanted(center: THREE.Vector3, yaw: number, halfWidth: number, halfHeight: number, great: boolean): void {
    const { fx } = this.b;
    const across = this.b.a1.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const facing = this.b.a2.set(Math.sin(yaw), 0, Math.cos(yaw));
    const footY = center.y - halfHeight;
    const n = Math.round(halfWidth * 2.4);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      const x = center.x + across.x * t * halfWidth, z = center.z + across.z * t * halfWidth;
      const y = fx.ground(x, z, footY);
      // Dust thrown low out of both faces.
      for (const side of [1, -1]) {
        const out = fx.rand(2.5, 4.5) * side;
        this.b.fog({ pos: this.b.v2.set(x, y + 0.25, z), vel: this.b.v1.set(facing.x * out, fx.rand(0.3, 0.9), facing.z * out), life: fx.rand(0.5, 0.8), size: [0.5, 1.4], color: DUST, colorEnd: DUST_END, alpha: 0.24, drag: 2.8 });
      }
      // Velocity-stretched light arcs leaping up the face.
      for (let k = 0; k < (great ? 2 : 3); k++) {
        fx.streaks.spawn({ pos: this.b.v2.set(x + across.x * fx.rand(-0.4, 0.4), y + 0.08, z + across.z * fx.rand(-0.4, 0.4)), vel: this.b.v1.set(fx.rand(-0.4, 0.4), fx.rand(4.5, 10), fx.rand(-0.4, 0.4)), life: fx.rand(0.28, 0.55), width: 0.08, stretch: 0.075, color: SUN.hot, colorEnd: SUN.cool, gravity: 5, drag: 1.1 });
      }
    }
    const seamMat = fx.drawnMat(glowMap(), SUN.paintHot, 1, true);
    const seam = new THREE.Mesh(fx.planeGeo, seamMat);
    seam.position.set(center.x, fx.ground(center.x, center.z, footY) + 0.06, center.z);
    seam.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
    seam.renderOrder = 2;
    fx.addTransient([seam], 0.55, (t) => {
      seam.scale.set(halfWidth * 1.3 * (1 - Math.pow(1 - Math.min(1, t * 4), 3)), 0.35 * (1 - t * 0.5), 1);
      seamMat.opacity = (1 - t) * (1 - t);
    });
    fx.flashLight(this.b.v3.set(center.x, footY + 1, center.z), SUN.light, great ? 70 : 45, 0.35);
    this.b.shock(great ? 0.35 : 0.18, this.b.v3);
  }

  barrierBegan(ev: Extract<SimEvent, { type: 'barrier' }>): void {
    // The player's own shield is on their arm, in front of their eyes. A pane over it would only blind them.
    if (ev.kind === 'towerShield' && ev.owner === this.b.host.me().id) {
      this.warrior.myShield = ev.barrier;
      return;
    }
    const { fx } = this.b;
    const friend = this.b.friendly(ev.team);
    const wall = WALLS.has(ev.kind);
    const color: RGB = friend ? (wall ? SUN.paintMid : [0.62, 0.8, 1.0]) : wall ? [1.0, 0.42, 0.16] : FOE_RIM;
    const light = wall ? new WallLight(color) : null;
    const pane = light ? null : shieldPaneMaterial(color, 0);
    const mesh = new THREE.Mesh(fx.planeGeo, light ? light.material : pane!.material);
    mesh.position.set(ev.pos.x, ev.pos.y, ev.pos.z);
    mesh.rotation.y = ev.yaw;
    mesh.scale.set(ev.halfWidth, ev.halfHeight, 1);
    mesh.renderOrder = 3;
    fx.scene.add(mesh);
    // A planted shield is the shield itself, stood in the ground, with the pane showing how far its cover reaches.
    let prop: THREE.Object3D | null = null;
    const propPaint: THREE.MeshStandardMaterial[] = [];
    const shieldModel = ev.kind === 'plantedShield' ? this.b.weaponModel('shield', this.b.host.bodyOf?.(ev.owner)) : undefined;
    if (shieldModel) {
      prop = shieldModel.clone(true);
      // The model stands on its lower edge, about a man's chest high. Planted, it is the height of the cover it gives.
      prop.scale.setScalar((ev.halfHeight * 2 * 0.86) / 1.35);
      prop.rotation.y = ev.yaw + Math.PI;
      propPaint.push(...plantedPaint(prop));
      fx.scene.add(prop);
    }
    if (ev.kind === 'rimewall') prop = this.iceWall(ev.halfWidth, ev.halfHeight, ev.yaw);
    let cracks: THREE.Mesh | null = null;
    if (wall) {
      // The cracks are there from the start, unseen until the wall is worn.
      cracks = new THREE.Mesh(fx.planeGeo, fx.drawnMat(crackMap(), friend ? [1.3, 1.05, 0.6] : [1.4, 0.7, 0.35], 0, true));
      cracks.renderOrder = 4;
      cracks.userData.flip = Math.random() < 0.5 ? -1 : 1;
      fx.scene.add(cracks);
    }
    // A wall of light flares as it rises.
    this.barriers.set(ev.barrier, { kind: ev.kind, mesh, color, halfWidth: ev.halfWidth, halfHeight: ev.halfHeight, age: 0, struck: wall ? 1 : 0, ending: -1, prop, propPaint, cracks, light, pane });
    if (wall) this.wallPlanted(mesh.position, ev.yaw, ev.halfWidth, ev.halfHeight, ev.kind === 'curtainOfDay');
  }

  /**
   * A wall of light broken: it bursts in a flash of white that swells as it goes, and flies apart in shards of
   * light that tumble to the ground, with dust thrown up along its foot.
   */
  private wallShattered(view: BarrierView): void {
    const { fx } = this.b;
    const mesh = view.mesh;
    const across = this.b.a1.set(Math.cos(mesh.rotation.y), 0, -Math.sin(mesh.rotation.y));
    const facing = this.b.a2.set(Math.sin(mesh.rotation.y), 0, Math.cos(mesh.rotation.y));
    // The last of it, a ghost in white swelling out as it goes.
    const ghostLight = new WallLight([1.6, 1.45, 1.1]);
    const ghost = new THREE.Mesh(fx.planeGeo, ghostLight.material);
    ghost.position.copy(mesh.position);
    ghost.rotation.y = mesh.rotation.y;
    ghost.renderOrder = 3;
    const eye = this.b.host.me().pos;
    const seen = 0.35 + 0.65 * Math.min(1, Math.max(0, (Math.hypot(mesh.position.x - eye.x, mesh.position.z - eye.z) - 2.5) / 9));
    fx.addTransient([ghost], 0.22, (t) => {
      ghost.scale.set(view.halfWidth * (1 + t * 0.1), view.halfHeight * (1 + t * 0.12), 1);
      ghostLight.frame(ghost.scale.x * 2, ghost.scale.y * 2, 0.9 * (1 - t) * (1 - t) * seen, t);
    });
    // Slivers of the wall itself, flung out both ways, tumbling as they fall and fade.
    const shardMat = fx.flatMat([view.color[0] * 1.3, view.color[1] * 1.3, view.color[2] * 1.3], 0.85, true);
    const slivers: { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3 }[] = [];
    const count = Math.round(Math.min(30, 8 + view.halfWidth * view.halfHeight * 1.5));
    for (let i = 0; i < count; i++) {
      const sliver = new THREE.Mesh(this.sliverGeo, shardMat);
      sliver.position.copy(mesh.position).addScaledVector(across, fx.rand(-0.95, 0.95) * view.halfWidth).setY(mesh.position.y + fx.rand(-0.9, 0.9) * view.halfHeight);
      sliver.rotation.set(fx.rand(-0.4, 0.4), mesh.rotation.y + fx.rand(-0.4, 0.4), fx.rand(0, Math.PI * 2));
      sliver.scale.setScalar(fx.rand(0.25, 0.6) * Math.min(1.6, Math.sqrt(view.halfHeight / 2)));
      const out = (i % 2 === 0 ? 1 : -1) * fx.rand(1, 4.5);
      slivers.push({
        mesh: sliver,
        vel: new THREE.Vector3(facing.x * out + across.x * fx.rand(-1.5, 1.5), fx.rand(0.5, 3.5), facing.z * out + across.z * fx.rand(-1.5, 1.5)),
        spin: new THREE.Vector3(fx.rand(-9, 9), fx.rand(-9, 9), fx.rand(-9, 9)),
      });
    }
    fx.addTransient(slivers.map((b) => b.mesh), 0.85, (t, dt) => {
      for (const b of slivers) {
        b.vel.y -= 9 * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.rotation.x += b.spin.x * dt;
        b.mesh.rotation.y += b.spin.y * dt;
        b.mesh.rotation.z += b.spin.z * dt;
      }
      shardMat.opacity = 0.85 * Math.pow(1 - t, 1.5);
    });
    const big = view.halfWidth * view.halfHeight;
    const n = Math.round(Math.min(60, 10 + big * 3.2));
    for (let i = 0; i < n; i++) {
      const at = this.b.v2.copy(mesh.position).addScaledVector(across, fx.rand(-1, 1) * view.halfWidth).setY(mesh.position.y + fx.rand(-1, 1) * view.halfHeight);
      const out = (i % 2 === 0 ? 1 : -1) * fx.rand(1.5, 6);
      // Shards: solid flakes of gold that tumble down. Sparks: velocity-stretched light arcs.
      if (i % 3 === 0) {
        fx.shards.spawn({ pos: at, vel: this.b.v1.set(facing.x * out + fx.rand(-1.5, 1.5), fx.rand(0.5, 4.5), facing.z * out + fx.rand(-1.5, 1.5)), life: fx.rand(0.6, 1.15), size: [fx.rand(0.1, 0.22), 0.05], color: [1.0, 0.84, 0.44], gravity: 12, drag: 1, spin: fx.rand(-12, 12) });
      } else {
        fx.streaks.spawn({ pos: at, vel: this.b.v1.set(facing.x * out + fx.rand(-2, 2), fx.rand(-0.5, 4.8), facing.z * out + fx.rand(-2, 2)), life: fx.rand(0.3, 0.7), width: fx.rand(0.05, 0.11), stretch: 0.075, color: view.color, colorEnd: view.color, gravity: 7, drag: 1.4 });
      }
    }
    for (let i = 0; i < 6; i++) {
      const at = this.b.v2.copy(mesh.position).addScaledVector(across, (((i + 0.5) / 6) * 2 - 1) * view.halfWidth * 0.9).setY(mesh.position.y - view.halfHeight + 0.3);
      this.b.puff(at, DUST, DUST_END, 2, [0.6, 1.6], 0.32, 1.6);
    }
    this.b.flash(mesh.position, view.color, 3.4, 0.35);
    fx.flashLight(mesh.position, SUN.light, 70, 0.4);
    this.b.shock(0.42, mesh.position);
  }

  /** A row of tall crystals, as wide and as high as the wall they are. All the ice in the game is one material. */
  private iceWall(halfWidth: number, halfHeight: number, yaw: number): THREE.Object3D {
    const { fx } = this.b;
    const wall = new THREE.Group();
    wall.rotation.y = yaw;
    const crystal = (x: number, z: number, tall: number, wide: number, lean: number): void => {
      const shard = new THREE.Mesh(fx.shardGeo, fx.iceMat);
      shard.position.set(x, -0.05, z);
      shard.rotation.set(fx.rand(-0.08, 0.08), fx.rand(0, 6), lean);
      shard.scale.set(wide, tall, wide);
      shard.castShadow = false;
      wall.add(shard);
    };
    const count = Math.max(5, Math.round(halfWidth * 2 / 0.55));
    for (let i = 0; i < count; i++) {
      const x = -halfWidth + ((i + 0.5) / count) * halfWidth * 2 + fx.rand(-0.08, 0.08);
      // Tallest in the middle, lower toward the ends, with lesser ones grown against each foot.
      const crown = 1 - 0.3 * Math.pow(Math.abs(x) / halfWidth, 2);
      crystal(x, fx.rand(-0.06, 0.06), halfHeight * 2 * crown * fx.rand(0.86, 1.04), fx.rand(1.7, 2.3), fx.rand(-0.1, 0.1));
      crystal(x + fx.rand(-0.2, 0.2), fx.rand(0.18, 0.3), halfHeight * fx.rand(0.5, 0.9), fx.rand(1, 1.4), fx.rand(-0.25, 0.25));
      crystal(x + fx.rand(-0.2, 0.2), -fx.rand(0.18, 0.3), halfHeight * fx.rand(0.4, 0.8), fx.rand(0.9, 1.3), fx.rand(-0.25, 0.25));
    }
    fx.scene.add(wall);
    return wall;
  }

  private dropBarrier(id: number): void {
    const view = this.barriers.get(id);
    if (!view) return;
    this.b.fx.scene.remove(view.mesh);
    (view.mesh.material as THREE.Material).dispose();
    // The shield's shape and pictures belong to the model it was copied from, so only the copy and its own paint go.
    if (view.prop) this.b.fx.scene.remove(view.prop);
    for (const paint of view.propPaint) paint.dispose();
    if (view.cracks) {
      this.b.fx.scene.remove(view.cracks);
      (view.cracks.material as THREE.Material).dispose();
    }
    this.barriers.delete(id);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.barriers.keys()]) this.dropBarrier(id);
  }

  /** Shields and walls. */
  update(sim: WorldView, dt: number, time: number): void {
    const { fx } = this.b;
    for (const [id, view] of this.barriers) {
      view.age += dt;
      view.struck = Math.max(0, view.struck - dt * 5);
      const barrier = sim.barriers.find((b) => b.id === id);
      // Reconcile against sim.barriers so missed barrierEnd events never leave phantom shields/walls on the map.
      if (!barrier && view.ending < 0) view.ending = 0;
      let fade = 1;
      if (view.ending >= 0) {
        view.ending += dt;
        // A wall of light takes a moment longer to go, as it breaks up into light from its crest down.
        fade = 1 - view.ending / (view.light ? 0.45 : 0.25);
        if (fade <= 0) {
          this.dropBarrier(id);
          continue;
        }
      }
      view.light?.age(dt);
      const health = barrier ? barrier.hp / barrier.maxHp : 1;
      const wall = WALLS.has(view.kind);
      // A wall rises from its foot; a shield is simply there.
      const up = wall ? 1 - Math.pow(1 - Math.min(1, view.age / 0.22), 3) : 1;
      if (barrier) {
        view.mesh.position.set(barrier.pos.x, barrier.pos.y - view.halfHeight * (1 - up), barrier.pos.z);
        view.mesh.rotation.y = barrier.yaw;
      }
      view.mesh.scale.set(view.halfWidth, view.halfHeight * Math.max(0.01, up), 1);
      if (view.kind === 'rollingDawn' && barrier && view.ending < 0 && Math.random() < dt * 24) {
        // A wall on the move throws light streaks off its foot as it goes.
        const across = fx.rand(-1, 1) * view.halfWidth;
        fx.streaks.spawn({ pos: this.b.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y - view.halfHeight + 0.1, barrier.pos.z - Math.sin(barrier.yaw) * across), vel: this.b.v1.set(fx.rand(-0.7, 0.7), fx.rand(2.0, 5.0), fx.rand(-0.7, 0.7)), life: fx.rand(0.26, 0.5), width: 0.06, stretch: 0.075, color: SUN.hot, colorEnd: SUN.cool, drag: 1.2 });
      }
      if (view.kind === 'lightwall' && barrier && view.ending < 0 && Math.random() < dt * 12) {
        // Rising streaks of light drift up off its foot, so it is plainly alive.
        const across = fx.rand(-0.9, 0.9) * view.halfWidth;
        fx.streaks.spawn({ pos: this.b.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y - view.halfHeight + 0.1, barrier.pos.z - Math.sin(barrier.yaw) * across), vel: this.b.v1.set(fx.rand(-0.2, 0.2), fx.rand(1.4, 3.0), fx.rand(-0.2, 0.2)), life: fx.rand(0.55, 0.95), width: 0.045, stretch: 0.065, color: view.color, colorEnd: view.color, drag: 0.4 });
      }
      if (view.kind === 'curtainOfDay' && barrier && view.ending < 0 && Math.random() < dt * 32) {
        // Light climbs off the foot of the Curtain all along it, so its line is plain even from right behind it.
        const across = fx.rand(-1, 1) * view.halfWidth;
        fx.streaks.spawn({ pos: this.b.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y - view.halfHeight + 0.05, barrier.pos.z - Math.sin(barrier.yaw) * across), vel: this.b.v1.set(0, fx.rand(2.4, 5.2), 0), life: fx.rand(0.55, 1.0), width: 0.06, stretch: 0.075, color: SUN.hot, colorEnd: SUN.cool, drag: 0.5 });
      }
      if (view.prop && view.kind === 'rimewall') {
        // Ice grows up out of the ground, and melts back into it at the end.
        const rise = 1 - Math.pow(1 - Math.min(1, view.age / 0.3), 3);
        view.prop.position.set(view.mesh.position.x, view.mesh.position.y - view.halfHeight, view.mesh.position.z);
        view.prop.scale.set(1, Math.max(0.001, rise * fade), 1);
        if (Math.random() < dt * 6) {
          const across = fx.rand(-1, 1) * view.halfWidth;
          this.b.fog({ pos: this.b.v2.set(view.mesh.position.x + Math.cos(view.mesh.rotation.y) * across, view.mesh.position.y - view.halfHeight + 0.3, view.mesh.position.z - Math.sin(view.mesh.rotation.y) * across), vel: this.b.v1.set(0, fx.rand(0.2, 0.6), 0), life: fx.rand(0.8, 1.3), size: [0.4, 1.1], color: [0.8, 0.92, 1], colorEnd: [0.95, 0.98, 1], alpha: 0.22, drag: 1.5 });
        }
      } else if (view.prop) {
        // It comes down hard into the ground, and when its time is up it sinks out of sight.
        const drop = Math.pow(1 - Math.min(1, view.age / 0.12), 2) * 0.9;
        const sink = view.ending >= 0 ? (1 - fade) * view.halfHeight * 2 : 0;
        view.prop.position.set(view.mesh.position.x, view.mesh.position.y - view.halfHeight - 0.2 + drop - sink, view.mesh.position.z);
        // Struck, it shudders.
        view.prop.rotation.x = Math.sin(time * 70) * view.struck * 0.03;
      }
      // Seen from close by, a wall or a shield thins, so whoever shelters behind it can still see to fight.
      const eye = this.b.host.me().pos;
      const away = Math.hypot(view.mesh.position.x - eye.x, view.mesh.position.z - eye.z);
      // The Curtain of Day is so wide that from behind it, it is the whole view: it thins further, and from further off.
      const near = view.kind === 'curtainOfDay' ? 0.26 + 0.74 * Math.min(1, Math.max(0, (away - 3) / 12)) : 0.3 + 0.7 * Math.min(1, Math.max(0, (away - 2.5) / 9));
      // The planted shield itself is solid from across the yard, and half seen through from right behind it.
      // Light is mixed before it is made ready for the eye, so a dark thing must stay mostly there to look half there.
      for (const paint of view.propPaint) paint.opacity = 0.84 + 0.16 * Math.min(1, Math.max(0, (away - 2.5) / 4));
      const base = (wall ? 0.5 : view.kind === 'rimewall' ? 0.2 : view.prop ? 0.26 : 0.4) * near;
      // A wall of light worn past half shows it: cracks of light spread over it, it stutters, and it sheds its light.
      const worn = wall ? Math.min(1, Math.max(0, (0.6 - health) / 0.5)) : 0;
      const stutter = 1 - worn * 0.3 * Math.max(0, Math.sin(time * 29 + id * 3) * Math.sin(time * 17.3 + id));
      const flicker = stutter * (0.92 + Math.sin(time * 6 + id) * 0.08);
      if (view.light) {
        // Its blows show as rings running over it, so the whole of it only brightens a little with each.
        view.light.frame(view.halfWidth * 2, view.mesh.scale.y * 2, Math.min(1, (base * (0.45 + 0.55 * health) + view.struck * 0.25) * flicker), time + id * 7, fade, 1 - Math.min(1, Math.max(0, (away - 3) / 4)));
      } else {
        (view.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (base * (0.45 + 0.55 * health) + view.struck * 0.5) * fade * flicker);
        if (view.pane) view.pane.struck.value = view.struck;
      }
      if (view.cracks) {
        view.cracks.position.copy(view.mesh.position);
        view.cracks.rotation.y = view.mesh.rotation.y;
        view.cracks.scale.set(view.halfWidth * view.cracks.userData.flip, view.mesh.scale.y, 1);
        // From right behind her own wall they are only a hint, so she can still see to fight through it.
        const seen = Math.min(1, Math.max(0.12, (away - 3) / 6));
        (view.cracks.material as THREE.MeshBasicMaterial).opacity = Math.min(1, worn * seen * (0.85 * stutter + view.struck * 0.3) * fade);
        if (worn > 0 && barrier && view.ending < 0 && Math.random() < dt * (4 + 26 * worn)) {
          const across = fx.rand(-1, 1) * view.halfWidth;
          const at = this.b.v2.set(barrier.pos.x + Math.cos(barrier.yaw) * across, barrier.pos.y + fx.rand(-0.6, 1) * view.halfHeight, barrier.pos.z - Math.sin(barrier.yaw) * across);
          fx.glow.spawn({ pos: at, vel: this.b.v1.set(fx.rand(-0.3, 0.3), fx.rand(-0.5, 0.3), fx.rand(-0.3, 0.3)), life: fx.rand(0.5, 0.9), size: [0.12, 0.02], color: SUN.hot, colorEnd: SUN.cool, gravity: 5, drag: 0.6 });
        }
      }
    }
  }
}
