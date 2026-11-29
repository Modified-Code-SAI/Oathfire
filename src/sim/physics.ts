// Collision against the fixed parts of a map. Rapier does the geometry; this
// wrapper keeps Rapier's types out of the rest of the rules code.
//
// Only map geometry lives in the physics world. Heroes and dummies are tested
// with plain capsule maths in the rules, which keeps hit detection cheap and
// easy to rewind when the match server needs to compensate for lag.

import RAPIER from '@dimforge/rapier3d-compat';
import { MOVE } from './data';
import type { MapDef } from './map';
import { type V3, v3 } from './vec';

const GROUP_WORLD = 0x0001;
const GROUP_MOVER = 0x0002;
/** Map geometry: a member of WORLD, visible to every query. */
const WORLD_GROUPS = ((GROUP_WORLD << 16) | 0xffff) >>> 0;
/** A hero's own capsule: never returned by a query. */
const MOVER_GROUPS = ((GROUP_MOVER << 16) | GROUP_WORLD) >>> 0;
/** Query filter that only sees map geometry. */
const QUERY_WORLD = ((0xffff << 16) | GROUP_WORLD) >>> 0;

const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };

let ready: Promise<void> | null = null;

/** Loads the physics engine. Safe to call more than once. */
export const initPhysics = (): Promise<void> => {
  ready ??= RAPIER.init();
  return ready;
};

export interface RayHit {
  distance: number;
  normal: V3;
}

export interface MoveResult {
  pos: V3;
  grounded: boolean;
}

/** A capsule that walks around the map. */
export class Mover {
  constructor(
    readonly collider: RAPIER.Collider,
    readonly controller: RAPIER.KinematicCharacterController,
    readonly shape: RAPIER.Capsule,
    readonly radius: number,
    readonly height: number,
  ) {}
}

export class MapCollision {
  private readonly world: RAPIER.World;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(map: MapDef) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    for (const piece of map.pieces) {
      const desc =
        piece.shape === 'box'
          ? RAPIER.ColliderDesc.cuboid(piece.half.x, piece.half.y, piece.half.z).setRotation(piece.rot)
          : RAPIER.ColliderDesc.cylinder(piece.halfHeight, piece.radius);
      desc.setTranslation(piece.pos.x, piece.pos.y, piece.pos.z).setCollisionGroups(WORLD_GROUPS);
      this.world.createCollider(desc);
    }
    // One step builds the lookup structure that queries use.
    this.world.step();
  }

  createMover(radius: number, height: number): Mover {
    const halfSegment = height / 2 - radius;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfSegment, radius).setCollisionGroups(MOVER_GROUPS),
    );
    const controller = this.world.createCharacterController(0.02);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setSlideEnabled(true);
    controller.enableAutostep(MOVE.stepHeight, 0.15, false);
    controller.setMaxSlopeClimbAngle((MOVE.maxSlopeDegrees * Math.PI) / 180);
    controller.setMinSlopeSlideAngle(((MOVE.maxSlopeDegrees + 5) * Math.PI) / 180);
    controller.setApplyImpulsesToDynamicBodies(false);
    return new Mover(collider, controller, new RAPIER.Capsule(halfSegment, radius), radius, height);
  }

  removeMover(mover: Mover): void {
    this.world.removeCharacterController(mover.controller);
    this.world.removeCollider(mover.collider, false);
  }

  /** Slides a capsule standing at `feet` by `delta`, stepping up small ledges and following slopes. */
  move(mover: Mover, feet: V3, delta: V3, snapToGround: boolean): MoveResult {
    const centerY = feet.y + mover.height / 2;
    mover.collider.setTranslation({ x: feet.x, y: centerY, z: feet.z });
    if (snapToGround) mover.controller.enableSnapToGround(MOVE.snapToGround);
    else mover.controller.disableSnapToGround();
    mover.controller.computeColliderMovement(mover.collider, delta, undefined, QUERY_WORLD);
    const moved = mover.controller.computedMovement();
    return {
      pos: v3(feet.x + moved.x, feet.y + moved.y, feet.z + moved.z),
      grounded: mover.controller.computedGrounded(),
    };
  }

  /** First map surface along a ray, or null. `dir` must be unit length. */
  raycast(origin: V3, dir: V3, maxDistance: number): RayHit | null {
    this.ray.origin = origin;
    this.ray.dir = dir;
    const hit = this.world.castRayAndGetNormal(this.ray, maxDistance, true, undefined, QUERY_WORLD);
    if (!hit) return null;
    return { distance: hit.timeOfImpact, normal: v3(hit.normal.x, hit.normal.y, hit.normal.z) };
  }

  /** True when nothing on the map blocks the straight line between two points. */
  lineOfSight(from: V3, to: V3): boolean {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-4) return true;
    return this.raycast(from, v3(dx / d, dy / d, dz / d), d - 0.01) === null;
  }

  /**
   * How far a capsule standing at `feet` can travel along `dir` before the map
   * stops it, up to `maxDistance`. `dir` must be unit length.
   */
  sweep(mover: Mover, feet: V3, dir: V3, maxDistance: number): number {
    const hit = this.world.castShape(
      { x: feet.x, y: feet.y + mover.height / 2, z: feet.z },
      IDENTITY_ROT,
      dir,
      mover.shape,
      0,
      maxDistance,
      true,
      undefined,
      QUERY_WORLD,
    );
    return hit ? Math.max(0, hit.time_of_impact) : maxDistance;
  }

  dispose(): void {
    this.world.free();
  }
}
