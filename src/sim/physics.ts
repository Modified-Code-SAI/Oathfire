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
const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };
/** The walker keeps this far from everything it slides along. */
const SKIN = 0.02;
/**
 * For a search straight down for ground: something the body already touches higher up, with its side or
 * its head, is passed over as the body moves away from it. Otherwise whatever a hero leans against is
 * taken for the ground under them, and they are raised a little to stand clear of it, tick after tick:
 * pushing at the side of the plank ramp in the yard used to carry a hero up it like a lift.
 */
const PASS_TOUCHING = false;
/** How far above the ground a standing capsule rests: outside the skin, so level walking never touches the floor. */
const GROUND_GAP = SKIN + 0.01;

// Footing. The body is a capsule, and a capsule's round end rolls off whatever it is not squarely over: a
// hero who came down with their feet on the edge of a crate slid off it, and one who met the rim of
// something a little too tall hung there by the curve of the body and sank. So the feet are judged apart
// from the body, as a flat disc under it. Wherever any part of that disc is over something level, the
// hero stands on it: a crate's edge, a barrel, a rail, the top of a wall.
/** The disc's width as a share of the body's. A little narrower, so that it never reaches a wall the body stands against. */
const FOOT_SHARE = 0.9;
const FOOT_HALF_THICK = 0.02;
/** The search for footing starts this far above the soles, so that it does not start inside what they rest on. */
const FOOT_LIFT = 0.04;
/** A surface is level when its normal is within about ten degrees of straight up. Anything steeper is a slope, which the body follows by itself. */
const LEVEL_NORMAL_Y = 0.985;
/** A slope the body can stand on: no steeper than the steepest it can climb. */
const WALKABLE_NORMAL_Y = Math.cos(((MOVE.maxSlopeDegrees + 0.5) * Math.PI) / 180);
/** Just after a landing the body hangs this far above what stopped it, at most. */
const LANDED_REACH = SKIN + 0.02;
/** How far onto a ledge a hero is put when they step up onto it: enough for the feet to have a hold. */
const STEP_IN = 0.12;
/** A ledge this near is near enough to step onto: a body stopped by one stands a skin's width off it. */
const STEP_TOUCH = SKIN + 0.04;
/** How squarely a hero must be going at a ledge they have run into to be put up onto it: this is about 70 degrees off head on. */
const STEP_SQUARE = 0.35;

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
  /** The mover was put up onto a ledge this step. That is a change of place, not of speed. */
  stepped?: boolean;
}

/** A capsule that walks around the map. */
export class Mover {
  constructor(
    readonly collider: RAPIER.Collider,
    readonly controller: RAPIER.KinematicCharacterController,
    readonly shape: RAPIER.Capsule,
    readonly radius: number,
    readonly height: number,
    /** The soles of the feet: a flat disc, for finding what there is to stand on. */
    readonly foot: RAPIER.Cylinder = new RAPIER.Cylinder(FOOT_HALF_THICK, radius * FOOT_SHARE),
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
    const controller = this.world.createCharacterController(SKIN);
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

  /**
   * Slides a capsule standing at `feet` by `delta`, stepping up small ledges and following slopes.
   * `snapToGround` says the mover was standing and is to walk; without it the mover is in the air.
   * `wish` is the way whoever steers the mover is trying to go, if they are: only its direction counts.
   */
  move(mover: Mover, feet: V3, delta: V3, snapToGround: boolean, wish?: V3): MoveResult {
    if (snapToGround) return this.walk(mover, feet, delta);

    // Coming down: if the soles reach something level this tick, that is a landing, however little of
    // them is over it. The rest of the step is walked along it.
    if (delta.y < 0) {
      const top = this.footing(mover, feet.x, feet.y, feet.z, GROUND_GAP - delta.y);
      if (top !== null && this.clearBelow(mover, feet, feet.y - top - GROUND_GAP)) {
        return this.walk(mover, v3(feet.x, top + GROUND_GAP, feet.z), delta);
      }
    }

    // In the air: the whole step, pull of gravity included.
    mover.collider.setTranslation({ x: feet.x, y: feet.y + mover.height / 2, z: feet.z });
    mover.controller.computeColliderMovement(mover.collider, delta, undefined, QUERY_WORLD);
    const moved = mover.controller.computedMovement();
    const pos = v3(feet.x + moved.x, feet.y + moved.y, feet.z + moved.z);
    if (delta.y > 0) return { pos, grounded: false }; // Still rising.
    // At a ledge the feet have almost cleared: up onto it.
    const ledge = this.stepOnto(mover, pos, delta, wish);
    if (ledge) return { pos: ledge, grounded: true, stepped: true };
    // The physics engine calls a body grounded when anything at all touches it from below, the rim of a
    // wall it is sliding down included. Here a hero is on the ground only when there is something to stand on.
    return { pos, grounded: this.standing(mover, pos) };
  }

  /** A step taken on the ground: level, then seated on whatever is below. */
  private walk(mover: Mover, feet: V3, delta: V3): MoveResult {
    // Pressing down into the floor every tick, as a plain step with gravity
    // does, makes the physics engine's walker unreliable: it reads the floor as
    // a slope or a wall now and then and swallows the whole step, which showed
    // up as a hitch in walking, worst when moving at an angle to the map.
    let x = feet.x, y = feet.y, z = feet.z;
    if (Math.abs(delta.x) > 1e-9 || Math.abs(delta.z) > 1e-9) {
      mover.collider.setTranslation({ x, y: y + mover.height / 2, z });
      mover.controller.computeColliderMovement(mover.collider, { x: delta.x, y: 0, z: delta.z }, undefined, QUERY_WORLD);
      const moved = mover.controller.computedMovement();
      x += moved.x;
      y += moved.y;
      z += moved.z;
    }
    const below = this.world.castShape(
      { x, y: y + mover.height / 2, z },
      IDENTITY_ROT,
      DOWN,
      mover.shape,
      0,
      MOVE.snapToGround,
      PASS_TOUCHING,
      undefined,
      QUERY_WORLD,
    );
    // Where the body comes to rest: a little above the surface, clear of the walker's own margin.
    const seat = below ? y + GROUND_GAP / Math.max(0.5, Math.abs(below.normal1.y)) - Math.max(0, below.time_of_impact) : -Infinity;
    // With ground no more than a step below the middle of the body, the body's round end rolls down over
    // the edge of a stair or a kerb onto it, which is how stairs are walked down.
    if (this.groundUnder(x, y, z)) return below ? { pos: v3(x, seat, z), grounded: true } : { pos: v3(x, y, z), grounded: false };
    // Otherwise the middle of the body is out over a drop, and to roll is to hang from the edge and sink.
    // Feet still partly on the level hold the hero up; an edge too steep to stand on does not.
    let rest = below && below.normal1.y >= WALKABLE_NORMAL_Y ? seat : -Infinity;
    const top = this.footing(mover, x, y, z, MOVE.snapToGround);
    if (top !== null) rest = Math.max(rest, top + GROUND_GAP);
    if (rest === -Infinity) return { pos: v3(x, y, z), grounded: false }; // Walked off an edge.
    return { pos: v3(x, rest, z), grounded: true };
  }

  /** True when there is ground to stand on straight below a point, no further down than a step. */
  private groundUnder(x: number, y: number, z: number): boolean {
    this.ray.origin = { x, y: y + FOOT_LIFT, z };
    this.ray.dir = DOWN;
    const hit = this.world.castRayAndGetNormal(this.ray, FOOT_LIFT + GROUND_GAP + MOVE.stepHeight, true, undefined, QUERY_WORLD);
    return hit !== null && hit.normal.y >= WALKABLE_NORMAL_Y;
  }

  /**
   * The height of whatever level surface lies under any part of a mover's feet, from just above the soles
   * at height `y` to `reach` below them, or null. A slope gives null: the body follows a slope by itself.
   */
  private footing(mover: Mover, x: number, y: number, z: number, reach: number): number | null {
    const hit = this.world.castShape(
      { x, y: y + FOOT_LIFT + FOOT_HALF_THICK, z },
      IDENTITY_ROT,
      DOWN,
      mover.foot,
      0,
      reach + FOOT_LIFT,
      true,
      undefined,
      QUERY_WORLD,
    );
    if (!hit) return null;
    // Started inside something: the feet are on a slope, or against a kerb. Neither is level footing.
    if (hit.time_of_impact < FOOT_LIFT * 0.25) return null;
    if (hit.normal1.y < LEVEL_NORMAL_Y) return null;
    return y + FOOT_LIFT - hit.time_of_impact;
  }

  /** True when the body can sink straight down by `drop` without meeting anything. */
  private clearBelow(mover: Mover, feet: V3, drop: number): boolean {
    if (drop <= 1e-4) return true;
    const hit = this.world.castShape(
      { x: feet.x, y: feet.y + mover.height / 2, z: feet.z },
      IDENTITY_ROT,
      DOWN,
      mover.shape,
      0,
      drop,
      PASS_TOUCHING,
      undefined,
      QUERY_WORLD,
    );
    return !hit || hit.time_of_impact >= drop - 1e-3;
  }

  /** True when a mover that has just come to a stop in the air has something under it to stand on. */
  private standing(mover: Mover, feet: V3): boolean {
    const below = this.world.castShape(
      { x: feet.x, y: feet.y + mover.height / 2, z: feet.z },
      IDENTITY_ROT,
      DOWN,
      mover.shape,
      0,
      LANDED_REACH,
      PASS_TOUCHING,
      undefined,
      QUERY_WORLD,
    );
    if (below && below.normal1.y >= WALKABLE_NORMAL_Y) return true;
    return this.footing(mover, feet.x, feet.y, feet.z, LANDED_REACH) !== null;
  }

  /**
   * A mover in the air is at something that is in its way. If that is a ledge whose level top is no more
   * than a step above the soles, with room on it, this is where the mover stands once up on it. Null
   * otherwise. It is what lets a jump that all but clears a crate end on the crate, from any side, and on
   * round things as on square ones.
   *
   * "In its way" is judged three times over. First, by what the walker ran into on this step, if the
   * mover is being steered into it or was travelling into it: a body that meets a round thing off its
   * middle is turned aside and slides round it, and after that neither its steering nor its travel points
   * straight at the thing, though its player is still pushing toward it. Then by what lies a touch away
   * along its steering, and last by what lies just ahead along its travel, so that a fall past a ledge
   * is not too quick to catch it.
   */
  private stepOnto(mover: Mover, feet: V3, delta: V3, wish?: V3): V3 | null {
    const travel = Math.hypot(delta.x, delta.z);
    const steer = wish ? Math.hypot(wish.x, wish.z) : 0;
    const count = Math.min(mover.controller.numComputedCollisions(), 4);
    for (let i = 0; i < count; i++) {
      const hit = mover.controller.computedCollision(i);
      if (!hit) continue;
      const nx = hit.normal1.x, nz = hit.normal1.z;
      const flat = Math.hypot(nx, nz);
      if (flat < 0.5) continue; // A floor or a ceiling.
      // How squarely the mover is steered at it, and how squarely it was travelling at it: 1 is head on.
      const steered = steer > 1e-6 ? -(wish!.x * nx + wish!.z * nz) / (steer * flat) : 0;
      const headed = travel > 1e-6 ? -(delta.x * nx + delta.z * nz) / (travel * flat) : 0;
      if (Math.max(steered, headed) < STEP_SQUARE) continue;
      const to = this.ledgeBehind(mover, feet, nx / flat, nz / flat);
      if (to) return to;
    }
    if (steer > 1e-6) {
      const to = this.stepToward(mover, feet, wish!.x / steer, wish!.z / steer, STEP_TOUCH);
      if (to) return to;
    }
    return travel > 1e-6 ? this.stepToward(mover, feet, delta.x / travel, delta.z / travel, travel + STEP_TOUCH) : null;
  }

  /** The place up on a ledge that lies within `reach` of a mover along a level direction, or null. */
  private stepToward(mover: Mover, feet: V3, dirX: number, dirZ: number, reach: number): V3 | null {
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    const wall = this.world.castShape(centre, IDENTITY_ROT, { x: dirX, y: 0, z: dirZ }, mover.shape, 0, reach, true, undefined, QUERY_WORLD);
    if (!wall) return null;
    const flat = Math.hypot(wall.normal1.x, wall.normal1.z);
    if (flat < 0.5) return null; // A floor or a ceiling, not a ledge.
    return this.ledgeBehind(mover, feet, wall.normal1.x / flat, wall.normal1.z / flat);
  }

  /**
   * The place up on the ledge behind a face that a mover is against, or null if there is none to stand
   * on. (`nx`, `nz`) is the level direction the face looks in, out toward the mover.
   */
  private ledgeBehind(mover: Mover, feet: V3, nx: number, nz: number): V3 | null {
    const x = feet.x - nx * STEP_IN, z = feet.z - nz * STEP_IN;
    const top = this.footing(mover, x, feet.y + MOVE.stepHeight, z, MOVE.stepHeight - 0.02);
    if (top === null) return null;
    const rise = top + GROUND_GAP - feet.y;
    // Room to go up, and room to stand once there.
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    if (this.world.castShape(centre, IDENTITY_ROT, UP, mover.shape, 0, rise, PASS_TOUCHING, undefined, QUERY_WORLD)) return null;
    const there = { x, y: top + GROUND_GAP + mover.height / 2, z };
    if (this.world.intersectionWithShape(there, IDENTITY_ROT, mover.shape, undefined, QUERY_WORLD)) return null;
    return v3(x, top + GROUND_GAP, z);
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
