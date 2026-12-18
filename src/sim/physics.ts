// Collision against the fixed parts of a map. Rapier does the geometry; this
// wrapper keeps Rapier's types out of the rest of the rules code.
//
// Only map geometry lives in the physics world. Heroes and dummies are tested
// with plain capsule maths in the rules, which keeps hit detection cheap and
// easy to rewind when the match server needs to compensate for lag.

import RAPIER from '@dimforge/rapier3d-compat';
import { MOVE } from './data';
import { type MapDef, filledBeneath, rampFill, roundedSolid } from './map';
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
/**
 * The middle of the soles, as a share of the body's width: narrow enough not to reach back to the edge a body rolls
 * off, which the whole disc still stands on until it has nearly left it.
 */
const SOLE_SHARE = 0.5;
const FOOT_HALF_THICK = 0.02;
/** The search for footing starts this far above the soles, so that it does not start inside what they rest on. */
const FOOT_LIFT = 0.04;
/** A surface is level when its normal is within about ten degrees of straight up. Anything steeper is a slope, which the body follows by itself. */
const LEVEL_NORMAL_Y = 0.985;
/** A slope the body can stand on: no steeper than the steepest it can climb. */
const WALKABLE_NORMAL_Y = Math.cos(((MOVE.maxSlopeDegrees + 0.5) * Math.PI) / 180);
/**
 * How steep a slope is before the walker slides a body down it. On the ground there is a margin over what can be
 * stood on: the round end of a body riding up over the edge of a kerb or the side of a ramp meets its corner at
 * every angle, and slid off there it caught. In the air there is none.
 */
const WALK_SLIDE = ((MOVE.maxSlopeDegrees + 5) * Math.PI) / 180;
const AIR_SLIDE = ((MOVE.maxSlopeDegrees + 0.5) * Math.PI) / 180;
/** How far under the soles to look for the slope a hero stands on: on the steepest that can be climbed, the body's round end hangs about this far over it. */
const SLOPE_SEARCH = 0.3;
/** Just after a landing the body hangs this far above what stopped it, at most. */
const LANDED_REACH = SKIN + 0.02;
/** How far onto a ledge a hero is put when they step up onto it: enough for the feet to have a hold. */
const STEP_IN = 0.12;
/** A ledge this near is near enough to step onto: a body stopped by one stands a skin's width off it. */
const STEP_TOUCH = SKIN + 0.04;
/** A wall this near is near enough to take hold of for a climb. */
const CLIMB_TOUCH = SKIN + 0.08;
/** How far in over the top of a wall a climb ends: well onto it if there is room, else just onto its edge. */
const CLIMB_IN = [0.5, 0.12];
/** How squarely a hero must be going at a ledge they have run into to be put up onto it: this is about 70 degrees off head on. */
const STEP_SQUARE = 0.35;
/** How far a tick slides a body off something that nobody can stand on. */
const SHED_STEP = 0.04;
/** Put down this far or more by the search for the ground, a body is first checked for landing inside something. */
const SEAT_CHECK = 0.05;
/** How far a body may be in among a platform's parts before it counts as inside: a brush or a corner is not. */
const INSIDE_SLACK = 0.04;
/** A surface met whose outward face points down at least this much is overhead: the underside of a stair, say. */
const OVERHEAD_FACING = 0.05;
// Walking up a low edge. The physics engine's walker steps up a kerb, a stair or a crate's edge, or slides up it on
// the body's round end, or stops dead against it, by where in a tick the edge was met: from 30 cm on, a hero ran
// up onto an edge one time and was stopped by it the next, and stood there shaking against it while they pushed.
/** A step that got less than this share of the way it meant to go was stopped or turned aside: try stepping up over what did it. */
const STEP_UP_SHORT = 0.85;
/** A step that already rose this far on the body's round end is going up the edge by itself. */
const STEP_UP_RODE = 0.05;
/** Stepping up over it must get this much more of the way, as a share of the step, to be worth taking, */
const STEP_UP_GAIN = 0.2;
/** or else get nearly all of the way: an edge met late in the tick stops only the end of the step. */
const STEP_UP_FULL = 0.97;
/** Nor is it a step up unless the body ends at least this much higher. */
const STEP_UP_LEAST = 0.02;
/** The least a stair is lower than the one behind it, going down a flight. */
const STAIR_LEAST = 0.05;
/** Resting on an edge's corner, the level top the feet are going onto is looked for this much further on. */
const STEP_UP_LOOK = 0.12;
/**
 * The top of an edge that slopes, the side of a ramp or the foot of a stair, is looked for this far past the corner
 * the body rests on: there is no level top for the feet there, and the slope under a wide foot rises out of reach.
 */
const STEP_UP_PAST = 0.05;
/** How far in from an edge's corner its top is felt, to tell a level top from a ramp's. */
const EDGE_TOP_IN = 0.03;
/** How narrow a top the physics engine's walker steps up onto by itself: no narrower than this. */
const AUTOSTEP_WIDTH = 0.15;
/**
 * The walker's own step up, tried at an edge a little higher than a step (42 to 46 cm), lifts the body part way up
 * the edge's corner. Seated back on the floor the body was then in the corner, and was pushed back out of it the next
 * tick: a hero running into such an edge stood there shaking against it, up to 8 cm back and forth. Or the lift left
 * the body perched on the corner, from where it went on up onto an edge too high to walk up: some heroes head on, all
 * at a slant. A lift of more than this that the body does not keep is taken again without the step up, as at a wall.
 */
const LIFT_KEPT = 0.001;
/**
 * A body stopped by a wall is not tried up it a step's height: that costs as much as the step itself, every tick
 * that a hero runs along a wall. A wall is felt for this far over a step's height above the soles, straight the
 * way the keys steer, as anything facing level and no further from the middle of the body than its side and this.
 */
const WALL_FEEL_ABOVE = 0.02;
const WALL_FEEL_NEAR = 0.1;
/** Facing less up than this, a surface is a wall to feel for: a ramp's top faces up more. */
const WALL_FEEL_FACING = 0.5;
// Brushing a corner. The walker slides a body that clips the corner of a doorway, a post or a pillar round it, and
// what that took off the step was taken off the run: a hero who caught a door frame with a shoulder dropped to three
// quarters of a run, one who ran at a doorway half a metre off its middle to a quarter, and they picked up again
// from there over the next tenth of a second. Now the step is turned aside, by as little as takes it round.
/** A step that got less than this share of the way it meant to go met something: it may be turned aside. */
const NUDGE_SHORT = 0.97;
/** A step is turned no further aside than this, in degrees' cosine: a corner met more squarely is run into, not brushed. */
const NUDGE_MOST = Math.cos((70 * Math.PI) / 180);
/**
 * Turned the way the walker slid it, a step may still clip what it met: round, or met only part of the way along the
 * step, where the walker's slide is as much straight on as aside. It is turned this much further, up to twice.
 */
const NUDGE_MORE = [Math.cos((15 * Math.PI) / 180), Math.sin((15 * Math.PI) / 180)] as const;
/**
 * Only a step going the way the keys steer, to within about 25 degrees, is turned: not one thrown by a knock, or
 * still swinging round to where the keys now point.
 */
const NUDGE_ALONG = 0.9;
/** Slid off less than this share of the step aside, the walker met it head on: a kerb, the next stair. */
const NUDGE_ASIDE = 0.05;
/** Turned, the step must go at least this share of its length, or it was not got round. */
const NUDGE_FULL = 0.97;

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
  /** What the mover came to stand on, when that is something that moves. */
  platform?: Platform;
  /**
   * The level part of the move the walker set out to make, when that was not the level part of the move
   * asked for: going up a slope, the step is taken along it, so less of it is level. Anything short of
   * this was a wall's doing.
   */
  planned?: { x: number; z: number };
  /**
   * The step was turned aside round the corner of something it clipped, a door frame or a post: a change of the
   * way it went, not of speed.
   */
  nudged?: boolean;
}

/** One solid part of something that moves, in its own space: metres, from the middle of where it meets the ground, with its front toward -z. */
export type SolidPart =
  | { shape: 'box'; at: V3; half: V3 }
  /**
   * A cone stands point up. Nothing can stand on one: it is for fire, and whoever comes down on it slides
   * off. A cylinder marked bare is the same: solid to walk into, and no ground to anyone.
   */
  | { shape: 'cylinder' | 'cone'; at: V3; halfHeight: number; radius: number; bare?: boolean };

/** Where a platform stands: the middle of where it meets the ground, the way it faces, and how its front is tipped up. */
export interface Pose {
  pos: V3;
  yaw: number;
  pitch: number;
}

/** A point of a platform's own space, out in the world. */
export const outOf = (pose: Pose, p: V3): V3 => {
  const sp = Math.sin(pose.pitch), cp = Math.cos(pose.pitch), sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw);
  const y = p.y * cp - p.z * sp, z = p.y * sp + p.z * cp;
  return v3(pose.pos.x + p.x * cy + z * sy, pose.pos.y + y, pose.pos.z - p.x * sy + z * cy);
};

/** A point of the world, in a platform's own space. */
export const into = (pose: Pose, p: V3): V3 => {
  const sp = Math.sin(pose.pitch), cp = Math.cos(pose.pitch), sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw);
  const dx = p.x - pose.pos.x, dy = p.y - pose.pos.y, dz = p.z - pose.pos.z;
  const x = dx * cy - dz * sy, z = dx * sy + dz * cy;
  return v3(x, dy * cp + z * sp, -dy * sp + z * cp);
};

/**
 * A step less any part of it that goes on in under something overhead, whose level way out is `out`: what
 * is left goes along under it. Null when nothing is left, or the step was going out from under it anyway.
 */
const alongside = (delta: V3, out: { x: number; z: number }): V3 | null => {
  const into = delta.x * out.x + delta.z * out.z;
  if (into >= 0) return null;
  const x = delta.x - out.x * into, z = delta.z - out.z * into;
  return Math.hypot(x, z) > 1e-6 ? v3(x, delta.y, z) : null;
};

/**
 * Something solid that moves about the map: the fire cart. Unlike the map it can be put somewhere else from
 * one tick to the next, and it can be stood on while it goes.
 */
export class Platform {
  /** Where it stands. Null while it is put away. */
  pose: Pose | null = null;
  constructor(
    readonly parts: ReadonlyArray<{ part: SolidPart; collider: RAPIER.Collider }>,
    /** How high its tallest part reaches above the ground it stands on. */
    readonly height: number,
  ) {}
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
    /** The middle of the soles, for finding the stair under a body still hung on the edge of the one behind it. */
    readonly sole: RAPIER.Cylinder = new RAPIER.Cylinder(FOOT_HALF_THICK, radius * SOLE_SHARE),
    /** The body less a little all round, for telling a body that is inside something from one that brushes it. */
    readonly core: RAPIER.Capsule = new RAPIER.Capsule(shape.halfHeight, radius - INSIDE_SLACK),
  ) {}
}

export class MapCollision {
  private readonly world: RAPIER.World;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  /** One of the things a walker's move met, read back from the physics engine. */
  private readonly met = new RAPIER.CharacterCollision();
  /** Where a body meets one of the map's pieces, read back from the physics engine. */
  private readonly contact = new RAPIER.ShapeContact(0, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  /** The platform each of its solid parts belongs to. */
  private readonly platformOf = new Map<number, Platform>();
  /** How many platforms are out on the map. */
  private out = 0;
  private readonly isPlatform = (collider: RAPIER.Collider): boolean => this.platformOf.has(collider.handle);
  private readonly notPlatform = (collider: RAPIER.Collider): boolean => !this.platformOf.has(collider.handle);
  /** Solid parts that are no ground to anyone: the cart's brazier and its fire. */
  private readonly bare = new Set<number>();
  private readonly isBare = (collider: RAPIER.Collider): boolean => this.bare.has(collider.handle);
  private readonly isGround = (collider: RAPIER.Collider): boolean => !this.bare.has(collider.handle);

  constructor(map: MapDef) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    for (const piece of map.pieces) {
      // A piece drawn rounded is solid as it is drawn.
      const rounded = roundedSolid(piece);
      if (rounded) {
        for (const corners of rounded) {
          const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(corners.flatMap((c) => [c.x, c.y, c.z])));
          if (hull) this.world.createCollider(hull.setCollisionGroups(WORLD_GROUPS));
        }
        continue;
      }
      const desc =
        piece.shape === 'box'
          ? RAPIER.ColliderDesc.cuboid(piece.half.x, piece.half.y, piece.half.z).setRotation(piece.rot)
          : RAPIER.ColliderDesc.cylinder(piece.halfHeight, piece.radius);
      desc.setTranslation(piece.pos.x, piece.pos.y, piece.pos.z).setCollisionGroups(WORLD_GROUPS);
      this.world.createCollider(desc);
      // A ramp drawn solid beneath is solid beneath.
      if (piece.shape === 'box' && piece.ramp && filledBeneath(piece)) {
        const corners = rampFill(piece.ramp);
        const fill = corners.length > 0 ? RAPIER.ColliderDesc.convexHull(new Float32Array(corners.flatMap((c) => [c.x, c.y, c.z]))) : null;
        if (fill) this.world.createCollider(fill.setCollisionGroups(WORLD_GROUPS));
      }
    }
    this.refresh();
  }

  /**
   * Builds again the lookup structure that queries use, after map pieces are made or moved. The physics
   * engine's own `World.step` also wraps again, in JavaScript, every solid the engine made or took away itself
   * during the step, by going over every one of them: well over 400 a map, about 60 µs and a hundred
   * kilobytes for the collector each time, once a tick while the fire cart rolls. The engine makes and takes
   * away none here (it only does so for soft bodies that tear), so only the step itself is run: about 3 µs.
   */
  private refresh(): void {
    const w = this.world;
    w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
  }

  createMover(radius: number, height: number): Mover {
    const halfSegment = height / 2 - radius;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfSegment, radius).setCollisionGroups(MOVER_GROUPS),
    );
    const controller = this.world.createCharacterController(SKIN);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setSlideEnabled(true);
    controller.enableAutostep(MOVE.stepHeight, AUTOSTEP_WIDTH, false);
    controller.setMaxSlopeClimbAngle((MOVE.maxSlopeDegrees * Math.PI) / 180);
    controller.setMinSlopeSlideAngle(WALK_SLIDE);
    controller.setApplyImpulsesToDynamicBodies(false);
    return new Mover(collider, controller, new RAPIER.Capsule(halfSegment, radius), radius, height);
  }

  removeMover(mover: Mover): void {
    this.world.removeCharacterController(mover.controller);
    this.world.removeCollider(mover.collider, false);
  }

  /** Makes a platform out of its solid parts. It is put away until it is placed. */
  addPlatform(parts: readonly SolidPart[]): Platform {
    let height = 0;
    const made = parts.map((part) => {
      const desc =
        part.shape === 'box'
          ? RAPIER.ColliderDesc.cuboid(part.half.x, part.half.y, part.half.z)
          : part.shape === 'cylinder'
            ? RAPIER.ColliderDesc.cylinder(part.halfHeight, part.radius)
            : RAPIER.ColliderDesc.cone(part.halfHeight, part.radius);
      height = Math.max(height, part.at.y + (part.shape === 'box' ? part.half.y : part.halfHeight));
      return { part, collider: this.world.createCollider(desc.setCollisionGroups(WORLD_GROUPS).setEnabled(false)) };
    });
    const platform = new Platform(made, height);
    for (const { part, collider } of made) {
      this.platformOf.set(collider.handle, platform);
      if (part.shape === 'cone' || (part.shape === 'cylinder' && part.bare)) this.bare.add(collider.handle);
    }
    return platform;
  }

  /** Stands a platform somewhere, or puts it away with null. Whoever is on it or in its way is the caller's to see to. */
  placePlatform(platform: Platform, pose: Pose | null): void {
    if (pose && !platform.pose) this.out++;
    if (!pose && platform.pose) this.out--;
    platform.pose = pose;
    if (pose) {
      const sp = Math.sin(pose.pitch / 2), cp = Math.cos(pose.pitch / 2), sy = Math.sin(pose.yaw / 2), cy = Math.cos(pose.yaw / 2);
      // A turn about the upright, after a tip about the axle.
      const rot = { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
      for (const { part, collider } of platform.parts) {
        collider.setTranslation(outOf(pose, part.at));
        collider.setRotation(rot);
        collider.setEnabled(true);
      }
    } else {
      for (const { collider } of platform.parts) collider.setEnabled(false);
    }
    this.refresh();
  }

  /**
   * True when a body standing at `feet` is in among a platform's solid parts at all, or with `deep`, by more
   * than a brush: a body resting against it, or on a corner of it, is not deep in it.
   */
  touches(mover: Mover, feet: V3, platform: Platform, deep = false): boolean {
    if (!platform.pose) return false;
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    const inPlatform = (collider: RAPIER.Collider): boolean => this.platformOf.get(collider.handle) === platform;
    const shape = deep ? mover.core : mover.shape;
    return this.world.intersectionWithShape(centre, IDENTITY_ROT, shape, undefined, QUERY_WORLD, undefined, undefined, inPlatform) !== null;
  }

  /**
   * Where a body ends up when a platform carries or pushes it by `delta`: all the way, or as far as the map
   * lets it go. Platforms themselves are passed through: this is for the one doing the carrying.
   */
  shift(mover: Mover, feet: V3, delta: V3): V3 {
    const length = Math.hypot(delta.x, delta.y, delta.z);
    if (length < 1e-9) return feet;
    const dir = { x: delta.x / length, y: delta.y / length, z: delta.z / length };
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    const hit = this.world.castShape(centre, IDENTITY_ROT, dir, mover.shape, 0, length + SKIN, PASS_TOUCHING, undefined, QUERY_WORLD, undefined, undefined, this.notPlatform);
    const go = hit ? Math.max(0, hit.time_of_impact - SKIN) : length;
    return v3(feet.x + dir.x * go, feet.y + dir.y * go, feet.z + dir.z * go);
  }

  /** The platform under a standing mover's feet, if what they stand on is one. Any part of the feet on it counts. */
  private platformUnder(mover: Mover, feet: V3): Platform | undefined {
    const hit = this.world.castShape(
      { x: feet.x, y: feet.y + FOOT_LIFT + FOOT_HALF_THICK, z: feet.z },
      IDENTITY_ROT,
      DOWN,
      mover.foot,
      0,
      FOOT_LIFT + GROUND_GAP + 0.04,
      true,
      undefined,
      QUERY_WORLD,
      undefined,
      undefined,
      this.isPlatform,
    );
    return hit && !this.bare.has(hit.collider.handle) ? this.platformOf.get(hit.collider.handle) : undefined;
  }

  /** What may be stood on, for a search for ground. With no platform out everything may, and nothing need be asked. */
  private get ground(): ((collider: RAPIER.Collider) => boolean) | undefined {
    return this.out > 0 && this.bare.size > 0 ? this.isGround : undefined;
  }

  /**
   * Where a mover that has come down on something that is no ground to anyone is slid to: a little way off
   * it, straight out from its middle. Null when there is nothing of the kind under them.
   */
  private shedFrom(mover: Mover, feet: V3): V3 | null {
    if (this.out === 0 || this.bare.size === 0) return null;
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    const hit = this.world.castShape(centre, IDENTITY_ROT, DOWN, mover.shape, 0, LANDED_REACH + SHED_STEP, true, undefined, QUERY_WORLD, undefined, undefined, this.isBare);
    if (!hit) return null;
    const middle = hit.collider.translation();
    let dx = feet.x - middle.x, dz = feet.z - middle.z;
    const off = Math.hypot(dx, dz);
    // Dead on its point there is no way that is out, so any way will do.
    if (off < 1e-4) { dx = 1; dz = 0; } else { dx /= off; dz /= off; }
    mover.collider.setTranslation(centre);
    mover.controller.computeColliderMovement(mover.collider, { x: dx * SHED_STEP, y: 0, z: dz * SHED_STEP }, undefined, QUERY_WORLD);
    const moved = mover.controller.computedMovement();
    return v3(feet.x + moved.x, feet.y + moved.y, feet.z + moved.z);
  }

  /**
   * Slides a capsule standing at `feet` by `delta`, stepping up small ledges and following slopes.
   * `snapToGround` says the mover was standing and is to walk; without it the mover is in the air.
   * `wish` is the way whoever steers the mover is trying to go, if they are: only its direction counts.
   */
  move(mover: Mover, feet: V3, delta: V3, snapToGround: boolean, wish?: V3): MoveResult {
    const result = this.moveOnMap(mover, feet, delta, snapToGround, wish);
    if (this.out > 0 && result.grounded) {
      const platform = this.platformUnder(mover, result.pos);
      if (platform) result.platform = platform;
    }
    return result;
  }

  private moveOnMap(mover: Mover, feet: V3, delta: V3, snapToGround: boolean, wish?: V3): MoveResult {
    if (snapToGround) return this.walk(mover, feet, delta, wish);

    // Coming down: if the soles reach something level this tick, that is a landing, however little of
    // them is over it. The rest of the step is walked along it.
    if (delta.y < 0) {
      const top = this.footing(mover, feet.x, feet.y, feet.z, GROUND_GAP - delta.y);
      if (top !== null && this.clearBelow(mover, feet, feet.y - top - GROUND_GAP)) {
        return this.walk(mover, v3(feet.x, top + GROUND_GAP, feet.z), delta, wish);
      }
    }

    // In the air: the whole step, pull of gravity included. Anything too steep to stand on is slid down: with the
    // walker's margin, a body that met a face a little steeper than that (a rock's side, at 51 to 55 degrees) and
    // pushed on into it was held there, up in the air, for as long as the key was held.
    mover.collider.setTranslation({ x: feet.x, y: feet.y + mover.height / 2, z: feet.z });
    mover.controller.setMinSlopeSlideAngle(AIR_SLIDE);
    mover.controller.computeColliderMovement(mover.collider, delta, undefined, QUERY_WORLD);
    mover.controller.setMinSlopeSlideAngle(WALK_SLIDE);
    const moved = mover.controller.computedMovement();
    let pos = v3(feet.x + moved.x, feet.y + moved.y, feet.z + moved.z);
    // Met nothing but ground that can be stood on, the slope of a ramp or a roof come down on, or run into on the way
    // up: what it took off the level move is the slope's, as on a walk up it, and not a wall's. A hero who came down
    // on the way up a steep ramp, or a roof, lost half their run or more on touching it, and picked up again from there.
    const planned = this.metOnlyGround(mover) ? { x: moved.x, z: moved.z } : undefined;
    if (delta.y > 0) return { pos, grounded: false, planned }; // Still rising.
    // In a gap barely wider than the body, between a bank and a barrel say, the physics engine's walker can
    // jam against both sides at once and go nowhere, even straight down with nothing under it: a hero who
    // jumped in there hung in the air for as long as they held a key. The body drops on down between them.
    const refused = moved.y - delta.y;
    if (refused > -delta.y * 0.5) {
      const drop = Math.min(refused, this.sweep(mover, pos, DOWN, SKIN + refused) - SKIN);
      if (drop > 1e-4) pos = v3(pos.x, pos.y - drop, pos.z);
    }
    // Come down on fire: off it, down its side.
    const shed = this.shedFrom(mover, pos);
    if (shed) return { pos: shed, grounded: false };
    // At a ledge the feet have almost cleared: up onto it.
    const ledge = this.stepOnto(mover, pos, delta, wish);
    if (ledge) return { pos: ledge, grounded: true, stepped: true };
    // The physics engine calls a body grounded when anything at all touches it from below, the rim of a
    // wall it is sliding down included. Here a hero is on the ground only when there is something to stand on.
    return { pos, grounded: this.standing(mover, pos), planned };
  }

  /** Whether the walker's last move met something, and all it met was ground that can be stood on. */
  private metOnlyGround(mover: Mover): boolean {
    const count = mover.controller.numComputedCollisions();
    if (count === 0) return false;
    for (let i = 0; i < count; i++) {
      const hit = mover.controller.computedCollision(i, this.met);
      if (hit && hit.normal1.y < WALKABLE_NORMAL_Y) return false;
    }
    return true;
  }

  /**
   * A step taken on the ground. Under something that comes down overhead, the underside of a stair say, the
   * walker slid forward along it and down, and seating the body back on the floor pressed it up into the
   * stair. Step by step a hero crept in under it, deeper and deeper, until they were wedged there for good.
   * Now no step takes a body further in among the map's pieces than it was: what comes down to meet the head
   * stops a hero as a wall does, and they go along under it, or no further. A body already in among them,
   * where a throw or a blink left it, walks on as before, and out.
   */
  private walk(mover: Mover, feet: V3, delta: V3, wish?: V3): MoveResult {
    const step = this.stride(mover, feet, delta, wish);
    if (!this.inside(mover, step.pos)) return step;
    const deepest = Math.max(this.depth(mover, feet), INSIDE_SLACK) + 1e-4;
    if (this.depth(mover, step.pos) <= deepest) return step;
    const along = step.overhead ? alongside(delta, step.overhead) : null;
    if (along) {
      const slid = this.stride(mover, feet, along);
      if (this.depth(mover, slid.pos) <= deepest) return slid;
    }
    return { pos: feet, grounded: true };
  }

  /** Whether a body standing at `feet` is in among the map's pieces, more than brushing them. */
  private inside(mover: Mover, feet: V3): boolean {
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    return this.world.intersectionWithShape(centre, IDENTITY_ROT, mover.core, undefined, QUERY_WORLD) !== null;
  }

  /** How far a body standing at `feet` is in among the map's pieces, at the deepest. */
  private depth(mover: Mover, feet: V3): number {
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    let deepest = 0;
    this.world.intersectionsWithShape(centre, IDENTITY_ROT, mover.shape, (collider) => {
      const contact = collider.contactShape(mover.shape, centre, IDENTITY_ROT, 0, this.contact);
      if (contact) deepest = Math.max(deepest, -contact.distance);
      return true;
    }, undefined, QUERY_WORLD);
    return deepest;
  }

  /** A step taken on the ground: level, then seated on whatever is below. */
  private stride(mover: Mover, feet: V3, delta: V3, wish?: V3): MoveResult & { overhead?: { x: number; z: number } } {
    // Pressing down into the floor every tick, as a plain step with gravity
    // does, makes the physics engine's walker unreliable: it reads the floor as
    // a slope or a wall now and then and swallows the whole step, which showed
    // up as a hitch in walking, worst when moving at an angle to the map.
    let x = feet.x, y = feet.y, z = feet.z;
    let planned: { x: number; z: number } | undefined;
    let overhead: { x: number; z: number } | null = null;
    let nudged = false;
    if (Math.abs(delta.x) > 1e-9 || Math.abs(delta.z) > 1e-9) {
      // Up a slope the step is taken along it, as long as a step on the level. Pushed level into a slope,
      // the walker would slide up it and lose more of the step the steeper it is: a roof was climbed at
      // half speed.
      let step = { x: delta.x, y: 0, z: delta.z };
      const slope = this.slopeUnder(x, y, z);
      if (slope) {
        const rise = -(slope.x * delta.x + slope.z * delta.z) / slope.y;
        if (rise > 0) {
          const level = Math.hypot(delta.x, delta.z);
          const k = level / Math.hypot(level, rise);
          step = { x: delta.x * k, y: rise * k, z: delta.z * k };
          planned = { x: step.x, z: step.z };
        }
      }
      mover.collider.setTranslation({ x, y: y + mover.height / 2, z });
      mover.controller.computeColliderMovement(mover.collider, step, undefined, QUERY_WORLD);
      let moved = mover.controller.computedMovement();
      // Lifted more than the slope's own rise along the step, if any: a step met across a slope is planned a hair up.
      if (moved.y - step.y > LIFT_KEPT && !this.keepsLift(mover, x, y, z, moved, moved.y - step.y)) {
        mover.controller.disableAutostep();
        mover.collider.setTranslation({ x, y: y + mover.height / 2, z });
        mover.controller.computeColliderMovement(mover.collider, step, undefined, QUERY_WORLD);
        mover.controller.enableAutostep(MOVE.stepHeight, AUTOSTEP_WIDTH, false);
        moved = mover.controller.computedMovement();
      }
      let mx = moved.x, my = moved.y, mz = moved.z;
      overhead = this.overheadMet(mover);
      // Stopped short by a low edge: up over it, as every time.
      // How far it got the way it was meant to go: the way the keys steer, if they do, as the speed is bent along
      // an edge met at a slant and no longer points at it. A step turned aside along a kerb got less of the way too.
      const meant = Math.hypot(step.x, step.z);
      const steer = wish ? Math.hypot(wish.x, wish.z) : 0;
      const wx = steer > 1e-6 ? (wish!.x / steer) * meant : step.x, wz = steer > 1e-6 ? (wish!.z / steer) * meant : step.z;
      const went = (mx * wx + mz * wz) / meant;
      // A wall straight ahead, higher than a step, is neither stepped up nor got round.
      const short = !slope && went < meant * NUDGE_SHORT && my < STEP_UP_RODE && !this.wallAhead(mover, x, y, z, wx, wz);
      let up: V3 | null = null;
      if (short && went < meant * STEP_UP_SHORT) {
        up = this.stepUp(mover, x, y, z, wx, wz);
        if (up && ((up.x - x) * wx + (up.z - z) * wz) / meant >= Math.min(went + meant * STEP_UP_GAIN, meant * STEP_UP_FULL)) {
          mx = up.x - x;
          my = up.y - y;
          mz = up.z - z;
          overhead = null;
        } else up = null;
      }
      // Clipped something at the side, and not stepped up over it: turned aside round it, the way the walker slid
      // it off, but on its whole length.
      if (short && !up && steer > 1e-6 && step.x * wx + step.z * wz >= meant * meant * NUDGE_ALONG) {
        const turned = this.turnAside(mover, x, y, z, wx, wz, mx, mz, went);
        if (turned) {
          mx = turned.x;
          my = turned.y;
          mz = turned.z;
          overhead = this.overheadMet(mover);
          nudged = true;
        }
      }
      x += mx;
      y += my;
      z += mz;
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
      undefined,
      undefined,
      this.ground,
    );
    // Where the body comes to rest: a little above the surface, clear of the walker's own margin.
    let seat = below ? y + GROUND_GAP / Math.max(0.5, Math.abs(below.normal1.y)) - Math.max(0, below.time_of_impact) : -Infinity;
    // A body come up onto a step with the middle of its round end right over the step's edge can be passed down by
    // the search for the ground, which finds the floor at the foot of the step: put down there, it would be in the
    // step, and the walk would be refused and stop dead for a tick. It stays where the walker left it instead.
    if (below && seat < y - SEAT_CHECK && this.inside(mover, v3(x, seat, z)) && !this.inside(mover, v3(x, y, z))) seat = y;
    // With ground no more than a step below the middle of the body, the body's round end rolls down over
    // the edge of a stair or a kerb onto it, which is how stairs are walked down.
    const plan = { ...(planned ? { planned } : {}), ...(overhead ? { overhead } : {}), ...(nudged ? { nudged } : {}) };
    if (this.groundUnder(x, y, z)) return below ? { pos: v3(x, seat, z), grounded: true, ...plan } : { pos: v3(x, y, z), grounded: false, ...plan };
    // Otherwise the middle of the body is out over a drop, and to roll is to hang from the edge and sink.
    // Feet still partly on the level hold the hero up; an edge too steep to stand on does not.
    // Going down stairs steeper than the body is round, the round end still hangs on the edge of the stair behind
    // when the middle of the body is already out over the next one, or the one after: the soles ride high above the
    // stair under them, and measured from there it was more than a step down. The body rolls on down instead, and the
    // feet on the stair behind do not hold it up level with it, or it falls further behind the stairs with each one.
    if (below && seat < y && this.stairBelow(mover, below, x, seat, z)) return { pos: v3(x, seat, z), grounded: true, ...plan };
    let rest = below && below.normal1.y >= WALKABLE_NORMAL_Y ? seat : -Infinity;
    const top = this.footing(mover, x, y, z, MOVE.snapToGround);
    if (top !== null) rest = Math.max(rest, top + GROUND_GAP);
    if (rest === -Infinity) return { pos: v3(x, y, z), grounded: false, ...plan }; // Walked off an edge.
    return { pos: v3(x, rest, z), grounded: true, ...plan };
  }

  /**
   * Whether the walker's move `moved` from feet at (`x`, `y`, `z`), which lifted the body by `lift` more than a slope
   * walked up rises, leaves it up there, on the top or the corner of something no more than a step above the floor
   * under the middle of the body there (a long move, a blink's, goes up a whole flight of stairs a step at a time).
   * Not if it sinks back down to where it was, as it does against an edge it does not get up; nor where what it rests
   * on is higher than a step, where from there it went on up onto an edge too high to walk up.
   */
  private keepsLift(mover: Mover, x: number, y: number, z: number, moved: { x: number; y: number; z: number }, lift: number): boolean {
    const below = this.groundBelow(mover, x + moved.x, y + moved.y, z + moved.z, lift + GROUND_GAP);
    if (!below || lift - (Math.max(0, below.time_of_impact) - GROUND_GAP) < Math.min(lift / 2, STEP_UP_LEAST)) return false;
    const floor = this.floorUnder(x + moved.x, y + moved.y, z + moved.z);
    return floor === null || this.edgeBeside(below, x + moved.x, z + moved.z) - floor <= MOVE.stepHeight + STEP_UP_LEAST;
  }

  /**
   * How high the top a body rests on at `hit` stands beside the middle of the body at (`x`, `z`): where it touches
   * the corner of an edge, the edge's height level with the middle. That is the height of the corner it touches on a
   * level top, and lower along a ramp's side, which the round of the body touches further up the slope.
   */
  private edgeBeside(hit: RAPIER.ShapeCastHit, x: number, z: number): number {
    const w = hit.witness1, n = hit.normal1;
    const out = Math.hypot(n.x, n.z);
    if (out < 1e-3) return w.y; // Resting on a top, not on its corner.
    // The top, just past the corner from the body.
    this.ray.origin = { x: w.x - (n.x / out) * EDGE_TOP_IN, y: w.y + FOOT_LIFT, z: w.z - (n.z / out) * EDGE_TOP_IN };
    this.ray.dir = DOWN;
    const top = this.world.castRayAndGetNormal(this.ray, FOOT_LIFT * 2, true, undefined, QUERY_WORLD, undefined, undefined, this.ground);
    if (top === null || top.normal.y < WALKABLE_NORMAL_Y) return w.y;
    // The edge runs across both the way to the body and the top's own up.
    const t = top.normal;
    const ex = n.y * t.z - n.z * t.y, ey = n.z * t.x - n.x * t.z, ez = n.x * t.y - n.y * t.x;
    const flat = ex * ex + ez * ez;
    if (flat < 1e-6) return w.y;
    const along = ((x - w.x) * ex + (z - w.z) * ez) / flat;
    return Math.min(w.y, w.y + ey * along);
  }

  /**
   * Whether a body resting with its soles at (`x`, `y`, `z`) on the edge `hit` behind it goes on down a flight of stairs:
   * under the middle of the soles lies a stair, or other ground it can stand on, no more than a step below that edge.
   * Off the edge of anything higher than a step, a ledge, a wall's top, the body falls as before.
   */
  private stairBelow(mover: Mover, hit: RAPIER.ShapeCastHit, x: number, y: number, z: number): boolean {
    const found = this.world.castShape(
      { x, y: y + FOOT_LIFT + FOOT_HALF_THICK, z },
      IDENTITY_ROT,
      DOWN,
      mover.sole,
      0,
      FOOT_LIFT + MOVE.stepHeight + GROUND_GAP,
      true,
      undefined,
      QUERY_WORLD,
      undefined,
      undefined,
      this.ground,
    );
    if (!found || found.time_of_impact < FOOT_LIFT * 0.25 || found.normal1.y < WALKABLE_NORMAL_Y) return false;
    // Lower than that edge: not the top of the edge itself, which a body come down on its rim, short of the middle,
    // stands up level with as before.
    const down = hit.witness1.y - (y + FOOT_LIFT - found.time_of_impact);
    return down >= STAIR_LEAST && down <= MOVE.stepHeight + STEP_UP_LEAST;
  }

  /** What a body standing at (`x`, `y`, `z`) would come down on, within `reach`, if anything. */
  private groundBelow(mover: Mover, x: number, y: number, z: number, reach: number): RAPIER.ShapeCastHit | null {
    return this.world.castShape(
      { x, y: y + mover.height / 2, z },
      IDENTITY_ROT,
      DOWN,
      mover.shape,
      0,
      reach,
      PASS_TOUCHING,
      undefined,
      QUERY_WORLD,
      undefined,
      undefined,
      this.ground,
    );
  }

  /**
   * A step on the ground (`dx`, `dz`) from feet at (`x`, `y`, `z`), taken a step's height up: up as high as there
   * is room for, across, and down onto what is there. Where the body comes to rest, or null if it does not rest on
   * anything that can be stood on, no higher than a step and higher than it was.
   */
  private stepUp(mover: Mover, x: number, y: number, z: number, dx: number, dz: number): V3 | null {
    const centre = { x, y: y + mover.height / 2, z };
    const lift = MOVE.stepHeight + GROUND_GAP;
    const roof = this.world.castShape(centre, IDENTITY_ROT, UP, mover.shape, 0, lift, PASS_TOUCHING, undefined, QUERY_WORLD);
    const rise = roof ? Math.max(0, roof.time_of_impact - SKIN) : lift;
    if (rise < STEP_UP_LEAST) return null;
    mover.collider.setTranslation({ x, y: centre.y + rise, z });
    mover.controller.computeColliderMovement(mover.collider, { x: dx, y: 0, z: dz }, undefined, QUERY_WORLD);
    const across = mover.controller.computedMovement();
    const ax = x + across.x, ay = y + rise + across.y, az = z + across.z;
    const below = this.world.castShape(
      { x: ax, y: ay + mover.height / 2, z: az },
      IDENTITY_ROT,
      DOWN,
      mover.shape,
      0,
      rise + GROUND_GAP,
      PASS_TOUCHING,
      undefined,
      QUERY_WORLD,
      undefined,
      undefined,
      this.ground,
    );
    if (!below) return null; // Over a drop: not a step up.
    const rest = ay - Math.max(0, below.time_of_impact) + GROUND_GAP;
    if (rest - y < STEP_UP_LEAST || rest - y > lift) return null;
    // Resting on something that can be stood on, or on the corner of an edge whose top the feet are going onto,
    // level or a slope that can be walked (the side of a ramp): the body's round end rolls on up onto it from there,
    // as it does up a stair. Not on a slope too steep to walk, which a hero is not to climb a step at a time.
    if (below.normal1.y < WALKABLE_NORMAL_Y) {
      const step = Math.hypot(dx, dz);
      const k = step > 1e-6 ? STEP_UP_LOOK / step : 0;
      const past = step > 1e-6 ? STEP_UP_PAST / step : 0;
      const corner = below.witness1;
      const top =
        this.footing(mover, ax + dx * k, ay, az + dz * k, rise + GROUND_GAP) ??
        this.floorUnder(corner.x + dx * past, ay, corner.z + dz * past, rise + GROUND_GAP);
      if (top === null || top < y + STEP_UP_LEAST) return null;
      // No more than a step above the ground under the body: a body already resting on an edge's corner is not to
      // step from there up a second time, and so up an edge too high to walk up. Along a ramp's side, the height
      // beside the body: the round of the body rests on the side further up, where it is higher.
      const floor = this.floorUnder(x, y, z);
      if (floor === null || Math.min(top, this.edgeBeside(below, ax, az)) - floor > MOVE.stepHeight + STEP_UP_LEAST) return null;
    } else {
      // Nor, from the floor, onto a corner round enough to stand on of an edge a little higher than a step: from there
      // the body went on up it as up a slope, a rogue or a druid up an edge of 45 cm head on. A body already up on the
      // corner of a ramp's side goes on along it and up onto the ramp.
      const floor = this.floorUnder(x, y, z);
      if (floor !== null && y - floor < GROUND_GAP + STEP_UP_LEAST && this.edgeBeside(below, ax, az) - floor > MOVE.stepHeight + STEP_UP_LEAST) return null;
    }
    return v3(ax, rest, az);
  }

  /**
   * A level step (`dx`, `dz`) from feet at (`x`, `y`, `z`) that clipped something and was slid off it by the walker
   * as (`mx`, `mz`), `went` of the way it was meant to go: the step turned that way instead, on its whole length, or
   * a little further where it still clips what it met. The move the walker makes then, or null if it is turned too
   * far, or still falls short.
   */
  private turnAside(mover: Mover, x: number, y: number, z: number, dx: number, dz: number, mx: number, mz: number, went: number): V3 | null {
    const len = Math.hypot(dx, dz), slid = Math.hypot(mx, mz);
    const ux = dx / len, uz = dz / len;
    if (Math.abs(mz * ux - mx * uz) < len * NUDGE_ASIDE) return null;
    // The way it slid, as the cosine and sine of its turn from the way meant, toward the side it slid to.
    let c = (mx * ux + mz * uz) / slid;
    let s = Math.abs(mz * ux - mx * uz) / slid;
    const side = mz * ux - mx * uz > 0 ? 1 : -1;
    const px = -uz * side, pz = ux * side;
    for (let more = 0; more < 3; more++) {
      if (c < NUDGE_MOST) return null;
      mover.collider.setTranslation({ x, y: y + mover.height / 2, z });
      mover.controller.computeColliderMovement(mover.collider, { x: (ux * c + px * s) * len, y: 0, z: (uz * c + pz * s) * len }, undefined, QUERY_WORLD);
      const moved = mover.controller.computedMovement();
      if (moved.y < STEP_UP_RODE && Math.hypot(moved.x, moved.z) >= len * NUDGE_FULL && moved.x * ux + moved.z * uz > went + 1e-6) return v3(moved.x, moved.y, moved.z);
      [c, s] = [c * NUDGE_MORE[0] - s * NUDGE_MORE[1], s * NUDGE_MORE[0] + c * NUDGE_MORE[1]];
    }
    return null;
  }

  /**
   * True when a wall higher than a step stands against the body at (`x`, `y`, `z`), the way (`dx`, `dz`): it is not
   * to be stepped up. The way the keys steer meets any wall that stops a step squarely enough to be tried within
   * 60 degrees, so the feeler reaches as far as the body's side is from the middle at that slant.
   */
  private wallAhead(mover: Mover, x: number, y: number, z: number, dx: number, dz: number): boolean {
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) return false;
    const ux = dx / len, uz = dz / len;
    const near = mover.radius + WALL_FEEL_NEAR;
    this.ray.origin = { x, y: y + MOVE.stepHeight + GROUND_GAP + WALL_FEEL_ABOVE, z };
    this.ray.dir = { x: ux, y: 0, z: uz };
    const hit = this.world.castRayAndGetNormal(this.ray, near * 2, true, undefined, QUERY_WORLD);
    if (!hit || Math.abs(hit.normal.y) >= WALL_FEEL_FACING) return false;
    // How far the wall is from the middle of the body, square to it: a stair's next riser, a run further on, is not.
    const level = Math.hypot(hit.normal.x, hit.normal.z);
    const nx = hit.normal.x / level, nz = hit.normal.z / level;
    if (hit.timeOfImpact * -(nx * ux + nz * uz) > near) return false;
    // And it is that high beside the body, where the body meets it, felt for square to it. A ramp's side met at a
    // slant near its foot is lower than a step there and higher further on, where the feeler met it: the hero ran
    // along it at three quarters of a run, and never up onto the ramp the keys steered for.
    this.ray.dir = { x: -nx, y: 0, z: -nz };
    return this.world.castRay(this.ray, near, true, undefined, QUERY_WORLD) !== null;
  }

  /**
   * The level way out from under whatever the walker's last move met overhead: the underside of a stair,
   * facing down, and out toward where it is higher. Null if it met nothing overhead.
   */
  private overheadMet(mover: Mover): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null;
    let lowest = -OVERHEAD_FACING;
    for (let i = mover.controller.numComputedCollisions() - 1; i >= 0; i--) {
      const hit = mover.controller.computedCollision(i, this.met);
      if (!hit || hit.normal1.y >= lowest) continue;
      const level = Math.hypot(hit.normal1.x, hit.normal1.z);
      if (level < 1e-4) continue; // Flat overhead: it comes no lower ahead than behind.
      lowest = hit.normal1.y;
      best = { x: hit.normal1.x / level, z: hit.normal1.z / level };
    }
    return best;
  }

  /** The way a walkable slope straight under the feet faces, or null where the ground there is level, too steep, or not there. */
  private slopeUnder(x: number, y: number, z: number): V3 | null {
    this.ray.origin = { x, y: y + FOOT_LIFT, z };
    this.ray.dir = DOWN;
    // A round-ended body on a slope stands clear of the slope straight under its middle, the more so the steeper it is.
    const hit = this.world.castRayAndGetNormal(this.ray, FOOT_LIFT + GROUND_GAP + SLOPE_SEARCH, true, undefined, QUERY_WORLD, undefined, undefined, this.ground);
    if (!hit || hit.normal.y >= LEVEL_NORMAL_Y || hit.normal.y < WALKABLE_NORMAL_Y) return null;
    return v3(hit.normal.x, hit.normal.y, hit.normal.z);
  }

  /** The height of the ground to stand on straight below a point, no further down than `reach` (a step), or null. */
  private floorUnder(x: number, y: number, z: number, reach = GROUND_GAP + MOVE.stepHeight): number | null {
    this.ray.origin = { x, y: y + FOOT_LIFT, z };
    this.ray.dir = DOWN;
    const hit = this.world.castRayAndGetNormal(this.ray, FOOT_LIFT + reach, true, undefined, QUERY_WORLD, undefined, undefined, this.ground);
    return hit !== null && hit.normal.y >= WALKABLE_NORMAL_Y ? y + FOOT_LIFT - hit.timeOfImpact : null;
  }

  /** True when there is ground to stand on straight below a point, no further down than a step. */
  private groundUnder(x: number, y: number, z: number): boolean {
    this.ray.origin = { x, y: y + FOOT_LIFT, z };
    this.ray.dir = DOWN;
    const hit = this.world.castRayAndGetNormal(this.ray, FOOT_LIFT + GROUND_GAP + MOVE.stepHeight, true, undefined, QUERY_WORLD, undefined, undefined, this.ground);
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
      undefined,
      undefined,
      this.ground,
    );
    if (!hit) return null;
    // Started inside something: the feet are on a slope, or against a kerb. Neither is level footing.
    if (hit.time_of_impact < FOOT_LIFT * 0.25) return null;
    if (hit.normal1.y < LEVEL_NORMAL_Y) return null;
    return y + FOOT_LIFT - hit.time_of_impact;
  }

  /**
   * Where the soles of a body come to rest on a slope that can be stood on, the top of a ramp's side or of a rock say,
   * lowered from soles at (`x`, `y`, `z`) by no more than `reach`: null if it meets nothing, starts inside something,
   * or comes to rest on something too steep to stand on. A level top is `footing`'s to find.
   */
  private restOnSlope(mover: Mover, x: number, y: number, z: number, reach: number): number | null {
    const hit = this.world.castShape(
      { x, y: y + mover.height / 2, z }, IDENTITY_ROT, DOWN, mover.shape, 0, reach, true, undefined, QUERY_WORLD, undefined, undefined, this.ground,
    );
    if (!hit || hit.time_of_impact <= 0 || hit.normal1.y < WALKABLE_NORMAL_Y) return null;
    const rest = y - hit.time_of_impact;
    // Straight under the middle of the body, the same slope: not the corner of something, which the round end of a
    // body comes to rest on at every angle, and from which it would only roll off.
    this.ray.origin = { x, y: rest + FOOT_LIFT, z };
    this.ray.dir = DOWN;
    const under = this.world.castRayAndGetNormal(this.ray, FOOT_LIFT + SLOPE_SEARCH, true, undefined, QUERY_WORLD, undefined, undefined, this.ground);
    if (!under || Math.abs(under.normal.y - hit.normal1.y) > 0.02) return null;
    return rest;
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
      undefined,
      undefined,
      this.ground,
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

  /**
   * Where a mover in the air can pull themselves up to, on top of the wall they are pushing at along the level
   * direction (`dirX`, `dirZ`), or null. The top must lie between `lowest` and `reach` above the soles, with
   * room to rise straight up beside the wall, to move in over its top, and to stand there.
   */
  climbSpot(mover: Mover, feet: V3, dirX: number, dirZ: number, lowest: number, reach: number, square: number): V3 | null {
    const centre = { x: feet.x, y: feet.y + mover.height / 2, z: feet.z };
    // A cart or other moving platform is not climbed: it would move off from under the end of the climb.
    const wall = this.world.castShape(
      centre, IDENTITY_ROT, { x: dirX, y: 0, z: dirZ }, mover.shape, 0, CLIMB_TOUCH, true, undefined, QUERY_WORLD, undefined, undefined, this.notPlatform,
    );
    if (!wall) return null;
    const flat = Math.hypot(wall.normal1.x, wall.normal1.z);
    if (flat < 0.5) return null; // A floor or a ceiling, not a wall.
    // Ground that can be stood on, the slope of a steep ramp or a roof: the hero comes down on it and runs on up. They
    // used to take hold of it in the air, a tick before touching it, and pull themselves up it at a standstill.
    if (wall.normal1.y >= WALKABLE_NORMAL_Y) return null;
    const nx = wall.normal1.x / flat, nz = wall.normal1.z / flat;
    if (-(dirX * nx + dirZ * nz) < square) return null; // Brushing along it, not pushing at it.
    for (const inward of CLIMB_IN) {
      const x = feet.x - nx * inward, z = feet.z - nz * inward;
      const top = this.footing(mover, x, feet.y + reach, z, reach - lowest) ?? this.restOnSlope(mover, x, feet.y + reach, z, reach - lowest);
      if (top === null) continue;
      const rise = top + GROUND_GAP - feet.y;
      if (rise < lowest) continue;
      // Room to go up beside the wall, to move in over the top, and to stand there.
      if (this.world.castShape(centre, IDENTITY_ROT, UP, mover.shape, 0, rise, PASS_TOUCHING, undefined, QUERY_WORLD)) return null;
      const high = { x: feet.x, y: top + GROUND_GAP + mover.height / 2, z: feet.z };
      if (this.world.castShape(high, IDENTITY_ROT, { x: -nx, y: 0, z: -nz }, mover.shape, 0, inward, PASS_TOUCHING, undefined, QUERY_WORLD)) continue;
      const there = { x, y: top + GROUND_GAP + mover.height / 2, z };
      if (this.world.intersectionWithShape(there, IDENTITY_ROT, mover.shape, undefined, QUERY_WORLD)) continue;
      return v3(x, top + GROUND_GAP, z);
    }
    return null;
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

  /**
   * First map surface along a ray, or null. `dir` must be unit length. Whatever moves about the map counts as
   * much as a wall: the cart stops shots and blocks sight, and is cover to hide behind.
   */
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

/**
 * Smoothly accelerates a moving body's vertical velocity upward inside a thermal
 * or gale updraft volume. Returns true when upward lift was applied.
 */
export const applyUpdraftLift = (vel: V3, liftVel: number, dt: number): boolean => {
  if (liftVel <= 0 || dt <= 0) return false;
  if (vel.y >= liftVel) return false;
  // Reach full updraft launch speed smoothly within ~0.18 s without snapping.
  const accel = Math.max(MOVE.gravity * 2.8, liftVel * 5.5);
  vel.y = Math.min(liftVel, vel.y + accel * dt);
  return true;
};

/** Applies shallow-water movement speed drag (default 0.84x) when standing in water. */
export const applyWaterDrag = (speed: number, inWater: boolean, waterSpeedMult = 0.84): number =>
  inWater ? speed * waterSpeedMult : speed;

/**
 * Applies a directional boss or map-hazard knockback impulse while preserving
 * existing horizontal momentum and clamping extreme speeds so movers cannot tunnel.
 */
export const applyKnockbackMomentum = (vel: V3, impulse: V3, maxHorizontalSpeed = 34, maxVerticalSpeed = 24): V3 => {
  let vx = vel.x * 0.35 + impulse.x;
  let vz = vel.z * 0.35 + impulse.z;
  const flat = Math.hypot(vx, vz);
  if (flat > maxHorizontalSpeed && flat > 1e-6) {
    vx *= maxHorizontalSpeed / flat;
    vz *= maxHorizontalSpeed / flat;
  }
  const vy = Math.min(maxVerticalSpeed, Math.max(vel.y * 0.25 + impulse.y, impulse.y));
  return v3(vx, vy, vz);
};
