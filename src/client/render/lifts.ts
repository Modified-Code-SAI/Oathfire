// The rope lifts on the match maps, as they are seen: a timber hoist at the top of each, its arm reaching out over
// the edge to a pulley, a winch drum by its post, and a rope hanging from the pulley to a wooden toggle at about
// waist height over the place to stand. When someone takes hold, the toggle goes up in their hand, the pulley and
// the drum turn, and when they step off at the top the rope runs back down.
//
// Nothing here decides anything. It is told who took hold of which rope, and follows them up from the world.

import * as THREE from 'three';
import { LIFT } from '../../sim/data';
import type { Lift } from '../../sim/map';
import type { SimEvent } from '../../sim/types';
import type { WorldView } from '../world';
import { Batcher, type Shade } from './geo';
import { realMaterial } from './real';

/** How high over the foot the toggle hangs while nobody is on the rope. */
const REST = 1.15;
/** How high over a rider's feet their raised hand holds the toggle. */
const HAND = 2.05;
/** The pulley's radius, and the winch drum's. */
const WHEEL = 0.2;
const DRUM = 0.16;
/** How far below the arm the pulley's middle hangs. */
const DROP = 0.42;
/** Metres a second the toggle runs back down at once its rider has let go. */
const RUN_DOWN = 5;
/** How far from the rope a rider may be and still be holding it: they are drawn in under it as they start up. */
const HOLDING = 0.8;
const ROPE_RADIUS = 0.024;
const TIMBER: Shade = { vary: 0.1, hueVary: 0.01, gradient: [0.88, 1.03] };
const X = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

interface Shown {
  readonly lift: Lift;
  /** Where the hanging rope leaves the pulley. */
  readonly top: THREE.Vector3;
  readonly rope: THREE.Group;
  readonly grip: THREE.Group;
  readonly wheel: THREE.Group;
  readonly drum: THREE.Group;
  /** The way the pulley's and the drum's axles lie, as a turn about the upright. */
  readonly yaw: number;
  readonly phase: number;
  /** How high the toggle is now. */
  gripY: number;
  /** Who is on the rope, or -1, and the world time by which their ride is over (NaN until the next frame says when). */
  rider: number;
  until: number;
}

/** A box `size` long along x, set between two points. */
const beamBetween = (b: Batcher, key: string, from: THREE.Vector3, to: THREE.Vector3, thick: number, deep: number, shade: Shade): void => {
  const along = to.clone().sub(from);
  const length = along.length();
  const q = new THREE.Quaternion().setFromUnitVectors(X, along.normalize());
  b.add(key, new THREE.BoxGeometry(length, thick, deep), from.clone().add(to).multiplyScalar(0.5), shade, q);
};

/** A rope between two points. */
const ropeBetween = (b: Batcher, from: THREE.Vector3, to: THREE.Vector3): void => {
  const along = to.clone().sub(from);
  const length = along.length();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, along.normalize());
  b.add('rope', new THREE.CylinderGeometry(ROPE_RADIUS, ROPE_RADIUS, length, 6, 1, true), from.clone().add(to).multiplyScalar(0.5), {}, q);
};

export class LiftVisuals {
  readonly group = new THREE.Group();
  private readonly shown: Shown[] = [];
  private readonly owned: { dispose(): void }[] = [];

  constructor(lifts: readonly Lift[]) {
    this.group.name = 'lifts';
    if (lifts.length === 0) return;
    const wood = realMaterial({ set: 'rough_wood', size: 1.5, color: 0xcbb9a2, relief: 1.2 });
    const dark = realMaterial({ set: 'rough_wood', size: 1.5, color: 0x7d6b5c, relief: 1.2 });
    const iron = realMaterial({ set: 'rusty_metal_04', size: 1.3, color: 0x77726c, metalness: 1, roughness: 0.9 });
    const rope = new THREE.MeshStandardMaterial({ color: 0xa08a66, roughness: 1, metalness: 0, vertexColors: true });
    const mats = { wood, dark, iron, rope };
    this.owned.push(wood, dark, iron, rope);
    const keep = (built: THREE.Group): THREE.Group => {
      built.traverse((n) => (n as THREE.Mesh).isMesh && this.owned.push((n as THREE.Mesh).geometry));
      return built;
    };

    const still = new Batcher(53);
    lifts.forEach((lift, i) => {
      const { foot, head, arm } = lift;
      const out = new THREE.Vector3(foot.x - arm.x, 0, foot.z - arm.z);
      const reach = out.length();
      const dir = reach > 1e-6 ? out.divideScalar(reach) : new THREE.Vector3(1, 0, 0);
      // Across the arm, for the axles; and the side of the rope away from the arm's root, for the spare coil.
      const across = new THREE.Vector3(-dir.z, 0, dir.x);
      const yaw = Math.atan2(-across.z, across.x);
      const armYaw = Math.atan2(-dir.z, dir.x);

      // The arm, from its post or wall out past the pulley, and a brace under it.
      const root = new THREE.Vector3(arm.x - dir.x * 0.12, arm.y, arm.z - dir.z * 0.12);
      const end = new THREE.Vector3(foot.x + dir.x * 0.2, arm.y, foot.z + dir.z * 0.2);
      beamBetween(still, 'wood', root, end, 0.22, 0.18, TIMBER);
      const braceFoot = new THREE.Vector3(arm.x + dir.x * 0.1, arm.y - 1.1, arm.z + dir.z * 0.1);
      const braceHead = new THREE.Vector3(arm.x + dir.x * Math.min(1.05, reach * 0.55), arm.y - 0.1, arm.z + dir.z * Math.min(1.05, reach * 0.55));
      beamBetween(still, 'wood', braceFoot, braceHead, 0.12, 0.12, TIMBER);
      // A band of iron round the arm's end, and the yoke the pulley hangs in.
      const wheelAt = new THREE.Vector3(foot.x - dir.x * WHEEL, arm.y - DROP, foot.z - dir.z * WHEEL);
      still.add('iron', new THREE.BoxGeometry(0.08, 0.25, 0.21), [end.x - dir.x * 0.08, arm.y, end.z - dir.z * 0.08], {}, [0, armYaw, 0]);
      for (const side of [-1, 1]) {
        const plate = wheelAt.clone().addScaledVector(across, side * 0.065);
        plate.y = (arm.y - 0.11 + wheelAt.y - 0.06) / 2;
        still.add('iron', new THREE.BoxGeometry(0.11, arm.y - 0.11 - (wheelAt.y - 0.06), 0.018), plate, {}, [0, armYaw, 0]);
      }

      // The winch drum, beside the post or the wall where the arm is fixed: high on a wall, out of the way of heads.
      const drumAt = new THREE.Vector3(arm.x + dir.x * 0.32, lift.post ? head.y + 1.0 : head.y + 2.3, arm.z + dir.z * 0.32);
      for (const side of [-1, 1]) {
        const cheek = new THREE.Vector3(arm.x + dir.x * 0.18, drumAt.y, arm.z + dir.z * 0.18).addScaledVector(across, side * 0.29);
        still.add('dark', new THREE.BoxGeometry(0.42, 0.34, 0.06), cheek, TIMBER, [0, armYaw, 0]);
      }
      // The rope from the pulley back to the drum.
      ropeBetween(still, wheelAt.clone().addScaledVector(dir, -WHEEL), drumAt.clone().add(new THREE.Vector3(0, DRUM + 0.01, 0)));
      // A spare coil of rope on the ground by the foot, on the side away from the post.
      const away = Math.sign((arm.x - foot.x) * across.x + (arm.z - foot.z) * across.z) || 1;
      const coil = new THREE.Vector3(foot.x, foot.y, foot.z).addScaledVector(across, -away * 0.8);
      for (const [k, r] of [[0, 0.24], [1, 0.2], [2, 0.15]] as const) {
        still.add('rope', new THREE.TorusGeometry(r, 0.045, 6, 18).rotateX(Math.PI / 2), [coil.x, foot.y + 0.045 + k * 0.07, coil.z], { vary: 0.08 });
      }

      // What moves: the drum, the pulley, the toggle, and the rope it hangs on.
      const drumParts = new Batcher(61 + i);
      drumParts.add('dark', new THREE.CylinderGeometry(DRUM, DRUM, 0.46, 14).rotateZ(Math.PI / 2), [0, 0, 0], TIMBER);
      drumParts.add('rope', new THREE.CylinderGeometry(DRUM + 0.03, DRUM + 0.03, 0.34, 14).rotateZ(Math.PI / 2), [0, 0, 0], { vary: 0.05 });
      for (const side of [-1, 1]) drumParts.add('dark', new THREE.CylinderGeometry(0.21, 0.21, 0.04, 14).rotateZ(Math.PI / 2), [side * 0.21, 0, 0], TIMBER);
      // The crank on its far end.
      drumParts.add('iron', new THREE.BoxGeometry(0.035, 0.3, 0.035), [0.3, 0.13, 0], {});
      drumParts.add('wood', new THREE.CylinderGeometry(0.025, 0.025, 0.16, 6).rotateZ(Math.PI / 2), [0.38, 0.27, 0], TIMBER);
      const drum = keep(drumParts.build(mats));
      drum.position.copy(drumAt);
      drum.rotation.order = 'YXZ';
      drum.rotation.y = yaw;

      const wheelParts = new Batcher(71 + i);
      wheelParts.add('dark', new THREE.CylinderGeometry(WHEEL, WHEEL, 0.08, 16).rotateZ(Math.PI / 2), [0, 0, 0], TIMBER);
      wheelParts.add('iron', new THREE.BoxGeometry(0.1, WHEEL * 1.6, 0.03), [0, 0, 0], {});
      wheelParts.add('iron', new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8).rotateZ(Math.PI / 2), [0, 0, 0], {});
      const wheel = keep(wheelParts.build(mats, { castShadow: false }));
      wheel.position.copy(wheelAt);
      wheel.rotation.order = 'YXZ';
      wheel.rotation.y = yaw;

      const gripParts = new Batcher(81 + i);
      gripParts.add('wood', new THREE.CylinderGeometry(0.035, 0.04, 0.36, 8).rotateZ(Math.PI / 2), [0, 0, 0], TIMBER);
      gripParts.add('iron', new THREE.TorusGeometry(0.05, 0.012, 5, 12), [0, 0.06, 0], {});
      const grip = keep(gripParts.build(mats, { castShadow: false }));
      grip.rotation.y = yaw;

      // A rope a metre long standing up from its foot, stretched to fit each frame.
      const ropeParts = new Batcher(91 + i);
      ropeParts.add('rope', new THREE.CylinderGeometry(ROPE_RADIUS, ROPE_RADIUS, 1, 6, 1, true).translate(0, 0.5, 0), [0, 0, 0], {});
      const hanging = keep(ropeParts.build(mats));

      this.group.add(drum, wheel, grip, hanging);
      const top = new THREE.Vector3(foot.x, wheelAt.y, foot.z);
      this.shown.push({ lift, top, rope: hanging, grip, wheel, drum, yaw, phase: i * 2.1, gripY: foot.y + REST, rider: -1, until: 0 });
    });
    this.group.add(keep(still.build(mats)));
  }

  /** Hears who takes hold of which rope. */
  handle(ev: SimEvent): void {
    if (ev.type !== 'lift') return;
    const s = this.shown[ev.lift];
    if (!s) return;
    s.rider = ev.unit;
    s.until = Number.NaN;
  }

  /** Draws the ropes as the world has them. `time` is the world's clock in seconds, `dt` the time since the last frame. */
  update(world: WorldView, time: number, dt: number): void {
    for (const s of this.shown) {
      const { foot } = s.lift;
      const rest = foot.y + REST;
      if (s.rider >= 0 && Number.isNaN(s.until)) s.until = time + LIFT.baseTime + (s.lift.head.y - foot.y) * LIFT.timePerMetre;
      const u = s.rider >= 0 ? world.unit(s.rider) : undefined;
      const holding = u !== undefined && u.alive && time < s.until + 0.4 && u.pos.y > foot.y - 0.3 && Math.hypot(u.pos.x - foot.x, u.pos.z - foot.z) < HOLDING;
      if (holding) s.gripY = Math.min(s.top.y - WHEEL - 0.15, Math.max(rest, u.pos.y + HAND));
      else {
        s.rider = -1;
        s.gripY = Math.max(rest, s.gripY - RUN_DOWN * dt);
      }
      // Hanging still it stirs a little; held, it hangs straight under the pulley.
      const stir = holding ? 0 : 0.035;
      const gx = foot.x + Math.sin(time * 1.3 + s.phase) * stir;
      const gz = foot.z + Math.cos(time * 1.1 + s.phase * 1.7) * stir;
      s.grip.position.set(gx, s.gripY, gz);
      const from = new THREE.Vector3(gx, s.gripY + 0.1, gz);
      const along = s.top.clone().sub(from);
      s.rope.position.copy(from);
      s.rope.quaternion.setFromUnitVectors(UP, along.clone().normalize());
      s.rope.scale.set(1, along.length(), 1);
      // The rope that has gone up through the pulley has been wound onto the drum.
      const wound = s.gripY - rest;
      s.wheel.rotation.x = wound / WHEEL;
      s.drum.rotation.x = -wound / (DRUM + 0.03);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const thing of this.owned) thing.dispose();
    this.owned.length = 0;
    this.shown.length = 0;
  }
}
