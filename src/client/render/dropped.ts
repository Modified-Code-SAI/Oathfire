// A weapon let go of as its hero falls.
//
// The defeated went down still gripping their weapons, the axe or the staff falling with the hand that held it and
// sinking away with the body. Now what they held is let go of as they fall: it is thrown on with the body, tumbles,
// strikes the ground and bounces, slides to a stop and settles flat on its broadest side, then sinks away with the
// body and is back in the hand when the hero stands up again.

import * as THREE from 'three';

/** The ground under a point near `near` in height, the height of its surface, or null where there is none. */
export type Under = (x: number, z: number, near: number) => number | null;

/**
 * How it falls: the pull down, metres a second each second; how much of its speed into the ground comes back as a
 * bounce, and the least that does bounce; what is kept of its speed along the ground at each strike; how quickly
 * sliding and spinning die away on the ground, a second; below what speed it settles; how quickly it lies down flat.
 */
const FALL = { gravity: 9.8, bounce: 0.3, bouncesFrom: 1.4, keep: 0.55, friction: 5, spinDrag: 4, settles: 0.5, lies: 7 };

const box = new THREE.Box3(), mid = new THREE.Vector3(), axis = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion(), turnTo = new THREE.Quaternion(), world = new THREE.Quaternion(), flat = new THREE.Vector3();
const local = new THREE.Matrix4(), corner = new THREE.Vector3();

export class Dropped {
  private readonly parent: THREE.Object3D | null;
  private readonly position: THREE.Vector3;
  private readonly quaternion: THREE.Quaternion;
  private readonly scale: THREE.Vector3;
  /** The item's own axis it is thinnest along: it comes to lie with this one pointing up or down. */
  private readonly thin: THREE.Vector3;
  private readonly vel = new THREE.Vector3();
  private readonly spin = new THREE.Vector3();
  private held = true;
  private onGround = false;
  /** How far it has sunk away, metres. */
  private sunk = 0;

  constructor(readonly item: THREE.Object3D) {
    this.parent = item.parent;
    this.position = item.position.clone();
    this.quaternion = item.quaternion.clone();
    this.scale = item.scale.clone();
    this.thin = thinnest(item);
  }

  /** Whether it is out of the hand. */
  get loose(): boolean {
    return !this.held;
  }

  /** Whether it lies still on the ground (for tests). */
  get settled(): boolean {
    return !this.held && this.onGround && this.vel.lengthSq() < 1e-4 && this.spin.lengthSq() < 1e-4;
  }

  /**
   * Lets go of it into `into` (the world), where it is now, moving at `vel` and turning at `spin` (about the world's
   * axes, radians a second).
   */
  drop(into: THREE.Object3D, vel: THREE.Vector3, spin: THREE.Vector3): void {
    if (!this.held) return;
    into.attach(this.item);
    this.vel.copy(vel);
    this.spin.copy(spin);
    this.held = false;
    this.onGround = false;
    this.sunk = 0;
  }

  /** Moves it on by `dt` over the ground `under`, sinking `sink` metres a second once the body sinks away. */
  update(dt: number, under: Under, sink = 0): void {
    if (this.held || dt <= 0) return;
    const item = this.item;
    if (sink > 0) {
      // Going down into the ground with the body: no ground to stop it now.
      this.sunk += sink * dt;
      item.position.y -= sink * dt;
      return;
    }
    // Turning and flying.
    const rate = this.spin.length();
    if (rate > 1e-5) item.quaternion.premultiply(q.setFromAxisAngle(axis.copy(this.spin).divideScalar(rate), rate * dt));
    if (!this.onGround || this.vel.y > 0) this.vel.y -= FALL.gravity * dt;
    item.position.addScaledVector(this.vel, dt);
    item.updateMatrixWorld(true);

    // The ground under it, and how far its lowest point is into it.
    box.setFromObject(item);
    box.getCenter(mid);
    const ground = under(mid.x, mid.z, box.min.y);
    this.onGround = false;
    if (ground === null || box.min.y > ground + 0.002) return;
    item.position.y += ground - box.min.y;
    this.onGround = true;
    if (this.vel.y < -FALL.bouncesFrom) {
      this.vel.y *= -FALL.bounce;
      this.vel.x *= FALL.keep;
      this.vel.z *= FALL.keep;
      this.spin.multiplyScalar(0.5);
    } else this.vel.y = 0;
    const drag = Math.max(0, 1 - dt * FALL.friction), spinDrag = Math.max(0, 1 - dt * FALL.spinDrag);
    this.vel.x *= drag;
    this.vel.z *= drag;
    this.spin.multiplyScalar(spinDrag);
    if (this.vel.lengthSq() < FALL.settles * FALL.settles && this.vel.y === 0) {
      // Slowed to a stop: it tips over onto its broadest side.
      this.vel.set(0, 0, 0);
      if (this.spin.lengthSq() < 0.25) this.spin.set(0, 0, 0);
      item.getWorldQuaternion(world);
      flat.copy(this.thin).applyQuaternion(world);
      turnTo.setFromUnitVectors(flat, flat.y >= 0 ? up : axis.set(0, -1, 0));
      item.quaternion.premultiply(q.identity().slerp(turnTo, Math.min(1, dt * FALL.lies)));
      item.updateMatrixWorld(true);
      box.setFromObject(item);
      item.position.y += ground - box.min.y;
    }
  }

  /** Back in the hand, as it was held. */
  restore(): void {
    if (this.held) return;
    this.held = true;
    if (this.parent) this.parent.add(this.item);
    else this.item.removeFromParent();
    this.item.position.copy(this.position);
    this.item.quaternion.copy(this.quaternion);
    this.item.scale.copy(this.scale);
  }
}

/** The item's own axis (x, y or z) along which its meshes reach least. */
const thinnest = (item: THREE.Object3D): THREE.Vector3 => {
  item.updateMatrixWorld(true);
  const inverse = local.copy(item.matrixWorld).invert();
  const own = new THREE.Box3();
  item.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox!;
    const toItem = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    for (let i = 0; i < 8; i++) own.expandByPoint(corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(toItem));
  });
  if (own.isEmpty()) return new THREE.Vector3(0, 1, 0);
  const size = own.getSize(new THREE.Vector3());
  return size.x <= size.y && size.x <= size.z ? new THREE.Vector3(1, 0, 0) : size.y <= size.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
};
