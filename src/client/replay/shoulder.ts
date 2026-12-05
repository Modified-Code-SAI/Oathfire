// A camera that rides over the right shoulder of a hero and looks where they look, kept out of walls, slopes and
// the ground. The replays see through it (theatre.ts), and so does a fallen player watching a team mate until
// they are back (watch/watch.ts).

import * as THREE from 'three';
import { BODY } from '../../sim/data';
import type { MapCollision } from '../../sim/physics';
import type { Unit } from '../../sim/types';
import { aimDir } from '../../sim/vec';

export const SHOULDER = {
  /** The camera behind the hero it follows: how far back, how far up and how far to the right, in metres. */
  back: 3.1,
  up: 0.5,
  right: 0.7,
  /** The nearest the camera comes to the hero when a wall is behind them. */
  nearest: 0.55,
  /** The least room the camera keeps from a wall at its side, so that no wall fills half the picture. */
  clear: 0.7,
  /** How quickly the camera follows the hero's eyes (per second). */
  follow: 9,
  turn: 10,
  /** How much farther back and higher the camera rides behind a hero in the bear's great shape. */
  bear: 1.6,
} as const;

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const DOWN = { x: 0, y: -1, z: 0 };
const side = { x: 0, y: 0, z: 0 };

/** How far to turn from one heading to another, the short way round. */
const turnGap = (from: number, to: number): number => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class Shoulder {
  /** Where the camera is, and the point it looks at, eased. */
  readonly eye = new THREE.Vector3();
  readonly look = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  /** True when the next placing goes straight to the hero, with no easing: a new hero, or a new stretch of play. */
  fresh = true;

  /**
   * Rides behind `u`, drawn `alpha` of the way from its last place to its new one, `dt` seconds on. A hero who
   * is down keeps the camera where it was: it does not sink into the ground with the body.
   */
  follow(u: Unit, collision: MapCollision, alpha: number, dt: number): void {
    if (!u.alive && !this.fresh) return;
    const x = u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha;
    const y = u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha;
    const z = u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha;
    const head = u.hero ? BODY.eyeHeight : u.height * 0.85;
    const ease = this.fresh ? 1 : 1 - Math.exp(-dt * SHOULDER.turn);
    this.yaw += turnGap(this.yaw, u.yaw) * ease;
    this.pitch += (Math.max(-0.9, Math.min(0.9, u.pitch)) - this.pitch) * ease;
    const ahead = aimDir(this.yaw, this.pitch);
    const size = u.hero?.stance === 'bear' ? SHOULDER.bear : 1;
    // Rising a little as the hero looks down, so the ground does not fill the picture.
    const lift = SHOULDER.up * size + Math.max(0, -this.pitch) * 0.6;
    const origin = v1.set(x, y + head, z);
    // Over the right shoulder, or nearer the middle where a wall stands close at that side.
    side.x = Math.cos(this.yaw);
    side.z = -Math.sin(this.yaw);
    let right = SHOULDER.right * size;
    const atSide = collision.raycast(origin, side, right + SHOULDER.clear);
    if (atSide) right = Math.max(0, atSide.distance - SHOULDER.clear);
    const shoulder = v4.set(origin.x + side.x * right, origin.y, origin.z + side.z * right);
    const want = v2.set(shoulder.x - ahead.x * SHOULDER.back * size, shoulder.y - ahead.y * SHOULDER.back * size + lift, shoulder.z - ahead.z * SHOULDER.back * size);
    // A wall or a slope behind the hero brings the camera in, short of it.
    const way = v3.copy(want).sub(shoulder);
    const reach = way.length();
    way.divideScalar(Math.max(1e-6, reach));
    const hit = collision.raycast(shoulder, way, reach + 0.3);
    if (hit) want.copy(shoulder).addScaledVector(way, Math.max(SHOULDER.nearest, hit.distance - 0.3));
    // And a wall right beside the camera pushes it off, so that the wall does not fill half the picture.
    for (let sign = 1; sign >= -1; sign -= 2) {
      side.x = Math.cos(this.yaw) * sign;
      side.z = -Math.sin(this.yaw) * sign;
      const near = collision.raycast(want, side, SHOULDER.clear);
      if (near) want.addScaledVector(v3.set(side.x, 0, side.z), near.distance - SHOULDER.clear);
    }
    // And never below the ground it stands over.
    const ground = collision.raycast({ x: want.x, y: want.y + 2, z: want.z }, DOWN, 4);
    if (ground) want.y = Math.max(want.y, want.y + 2 - ground.distance + 0.35);
    if (this.fresh) this.eye.copy(want);
    else this.eye.lerp(want, 1 - Math.exp(-dt * SHOULDER.follow));
    this.look.set(origin.x + ahead.x * 30, origin.y + ahead.y * 30, origin.z + ahead.z * 30);
    this.fresh = false;
  }

  /** Puts `camera` where this stands, looking where it looks. */
  aim(camera: THREE.PerspectiveCamera): void {
    camera.position.copy(this.eye);
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
  }
}
