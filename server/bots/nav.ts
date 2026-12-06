// How bots find their way around a map.
//
// Nothing here is drawn by hand. The map is sampled on a grid of points one
// metre apart, on every level a hero could stand on (the ground, the top of the
// dais, the watch platform). Two neighbouring points are linked if a hero can
// actually walk from one to the other, which is checked with the same movement
// code heroes use, so ramps, stairs and drops off a ledge all come out right.
// A rope lift adds one more link, from the ground at its foot to the high
// ground at its head. Bots then follow the shortest chain of links.

import { BODY, LIFT } from '../../src/sim/data';
import type { MapDef } from '../../src/sim/map';
import { MapCollision, type Mover } from '../../src/sim/physics';
import { type V3, flatLen, v3 } from '../../src/sim/vec';

export interface NavNode {
  x: number;
  y: number;
  z: number;
  links: number[];
  costs: number[];
  /** Can be walked to from a spawn point. */
  reached: boolean;
}

const UP = v3(0, 1, 0);
const DOWN = v3(0, -1, 0);
const SCAN_TOP = 44;
const WALKABLE_NORMAL_Y = 0.64;
const MAX_DROP = 5;
const MAX_LAYERS = 4;
/**
 * How far round a point to look for ground that the walk reaches, when the point is somewhere it never
 * does: a roof that a leap or a teleport carried a bot up onto, say. In cells.
 */
const STRANDED_REACH = 12;
/** Up on something by more than this above all the ground the walk reaches round about, a hero is stranded there. */
const STRANDED_HEIGHT = 1.5;
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

/**
 * How far a point on the open edge of something raised is moved in off it. Less than half a cell, so the
 * point stays in its cell.
 */
const EDGE_STEP_IN = 0.45;
/** How much lower than a point the ground just beside it must be for the point to be on an edge. */
const EDGE_DROP = 0.4;

/**
 * A point on the very edge of something raised, a stair's open side say, moved in off the edge.
 *
 * Map pieces mostly start and end on whole metres, as the grid's points do, so many points fall exactly on
 * an edge. The probe walks the line between two of them fine, half on and half off, but a hero who comes
 * within reach of such a point ends up on the floor beside the stair, not on it, and paces up and down
 * there. Left where it is if both sides drop away (a beam), or if the spot moved to is not the same ground.
 */
const inFromEdge = (collision: MapCollision, probe: Mover, x: number, ground: number, z: number, normalY: number): { x: number; z: number } => {
  const slope = Math.sqrt(Math.max(0, 1 - normalY * normalY)) / Math.max(normalY, 0.1);
  const drop = Math.max(EDGE_DROP, EDGE_STEP_IN * slope + 0.15);
  const top = ground + 0.45;
  const lowAt = (ox: number, oz: number): boolean => {
    const hit = collision.raycast(v3(x + ox, top, z + oz), DOWN, top - ground + drop + 0.05);
    if (hit && hit.distance < 1e-4) return false; // Inside a wall: not a drop.
    return !hit || top - hit.distance < ground - drop;
  };
  const west = lowAt(-EDGE_STEP_IN, 0), east = lowAt(EDGE_STEP_IN, 0);
  const south = lowAt(0, -EDGE_STEP_IN), north = lowAt(0, EDGE_STEP_IN);
  const dx = (west && !east ? EDGE_STEP_IN : 0) - (east && !west ? EDGE_STEP_IN : 0);
  const dz = (south && !north ? EDGE_STEP_IN : 0) - (north && !south ? EDGE_STEP_IN : 0);
  if (dx === 0 && dz === 0) return { x, z };
  const hit = collision.raycast(v3(x + dx, top, z + dz), DOWN, 0.9);
  if (!hit || hit.distance < 1e-4 || Math.abs(top - hit.distance - ground) > 0.25 + slope * EDGE_STEP_IN) return { x, z };
  if (collision.sweep(probe, v3(x + dx, ground + 0.1, z + dz), UP, 0.05) < 0.05) return { x, z };
  return { x: x + dx, z: z + dz };
};

const cellKey = (ix: number, iz: number): number => (ix + 4096) * 8192 + (iz + 4096);

/** A rope lift's link: from the node at its foot, where a bot jumps to take hold, to the node at its head. */
export interface LiftLink {
  /** Which of the map's lifts. */
  lift: number;
  foot: number;
  head: number;
  /** Until this tick the rope is taken to be held fast by someone standing at its head, and routes leave it out. */
  heldUntil: number;
}

/** What a ride costs, in metres of walking: about what a hero runs in the time, and a little for lining up. */
const liftCost = (rise: number): number => 2 + 5.5 * (LIFT.baseTime + rise * LIFT.timePerMetre);

export class NavGrid {
  readonly nodes: NavNode[] = [];
  /** Ids of every node a hero can walk to. */
  readonly reachable: number[] = [];
  /** The rope lifts' links, by the node at the foot of each. */
  readonly lifts = new Map<number, LiftLink>();
  private readonly cells = new Map<number, number[]>();

  private constructor(readonly cell: number) {}

  /** Samples `map` and works out every walkable link. Takes about a second for a small arena. */
  static build(collision: MapCollision, map: MapDef, cell = 1): NavGrid {
    const steps = NavGrid.steps(collision, map, cell);
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
    }
  }

  /** The grid written down as `toBaked` wrote it. It comes out the same as the one written. */
  static fromBaked(baked: BakedRoute): NavGrid {
    const grid = new NavGrid(baked.cell);
    const reached = new Set(baked.reachable);
    const { points, starts, links, costs } = baked;
    for (let id = 0; id * 3 < points.length; id++) {
      grid.nodes.push({
        x: points[id * 3]!,
        y: points[id * 3 + 1]!,
        z: points[id * 3 + 2]!,
        links: links.slice(starts[id]!, starts[id + 1]!),
        costs: costs.slice(starts[id]!, starts[id + 1]!),
        reached: reached.has(id),
      });
    }
    grid.reachable.push(...baked.reachable);
    for (const [lift, foot, head] of baked.lifts) grid.lifts.set(foot, { lift, foot, head, heldUntil: -1 });
    for (const [key, ids] of baked.cells) grid.cells.set(key, ids);
    return grid;
  }

  /** The grid written down, to be kept in a file and read back with `fromBaked`. `stamp` is the map's (`mapStamp`). */
  toBaked(stamp: string): BakedRoute {
    const points: number[] = [], starts: number[] = [], links: number[] = [], costs: number[] = [];
    for (const n of this.nodes) {
      points.push(n.x, n.y, n.z);
      starts.push(links.length);
      links.push(...n.links);
      costs.push(...n.costs);
    }
    starts.push(links.length);
    return {
      stamp,
      cell: this.cell,
      points,
      reachable: [...this.reachable],
      starts,
      links,
      costs,
      cells: [...this.cells].map(([key, ids]) => [key, [...ids]]),
      lifts: [...this.lifts.values()].map((l) => [l.lift, l.foot, l.head]),
    };
  }

  /**
   * The same work as `build`, a little at a time: each `next()` works out the links of one more point, and the
   * last one gives the finished grid. For building ahead of need without holding everything else up for a second
   * (`navAhead`). The grid comes out the same either way.
   */
  static *steps(collision: MapCollision, map: MapDef, cell = 1): Generator<void, NavGrid, void> {
    const grid = new NavGrid(cell);
    const probe = collision.createMover(BODY.radius, BODY.height);
    try {
      yield* grid.fill(collision, map, probe);
    } finally {
      collision.removeMover(probe);
    }
    return grid;
  }

  private *fill(collision: MapCollision, map: MapDef, probe: Mover): Generator<void, void, void> {
    let floor = Infinity;
    for (const s of map.spawns) floor = Math.min(floor, s.pos.y);
    floor = Math.max(map.killY, floor - 12);

    const queue: number[] = [];
    for (const s of map.spawns) {
      const ix = Math.round(s.pos.x / this.cell), iz = Math.round(s.pos.z / this.cell);
      const start = this.closestLayer(this.layersAt(collision, probe, ix, iz, floor), s.pos.y);
      if (start >= 0 && !this.nodes[start]!.reached) {
        this.nodes[start]!.reached = true;
        queue.push(start);
      }
    }

    // Each rope lift's foot and head, as the nodes nearest them on their own levels.
    for (const [lift, { foot, head }] of (map.lifts ?? []).entries()) {
      const from = this.layerNear(collision, probe, foot, floor, LIFT.reach - 0.3);
      const to = this.layerNear(collision, probe, head, floor, 1.2);
      if (from >= 0 && to >= 0) this.lifts.set(from, { lift, foot: from, head: to, heldUntil: -1 });
    }

    for (let head = 0; head < queue.length; head++) {
      const id = queue[head]!;
      const a = this.nodes[id]!;
      const ride = this.lifts.get(id);
      if (ride) {
        a.links.push(ride.head);
        a.costs.push(liftCost(this.nodes[ride.head]!.y - a.y));
        if (!this.nodes[ride.head]!.reached) {
          this.nodes[ride.head]!.reached = true;
          queue.push(ride.head);
        }
      }
      const ix = Math.round(a.x / this.cell), iz = Math.round(a.z / this.cell);
      for (const [dx, dz] of NEIGHBOURS) {
        for (const other of this.layersAt(collision, probe, ix + dx, iz + dz, floor)) {
          const b = this.nodes[other]!;
          if (b.y - a.y > 1.5 || a.y - b.y > MAX_DROP) continue;
          const cost = walkCost(collision, probe, a, b);
          if (cost < 0) continue;
          a.links.push(other);
          a.costs.push(cost);
          if (!b.reached) {
            b.reached = true;
            queue.push(other);
          }
        }
      }
      yield;
    }
    for (let i = 0; i < this.nodes.length; i++) if (this.nodes[i]!.reached) this.reachable.push(i);
  }

  /** The standable levels above one grid point, sampled the first time it is asked for. */
  private layersAt(collision: MapCollision, probe: Mover, ix: number, iz: number, floor: number): number[] {
    const key = cellKey(ix, iz);
    const known = this.cells.get(key);
    if (known) return known;
    const layers: number[] = [];
    this.cells.set(key, layers);
    const x = ix * this.cell, z = iz * this.cell;
    let y = SCAN_TOP;
    for (let guard = 0; guard < 400 && y > floor && layers.length < MAX_LAYERS; guard++) {
      const hit = collision.raycast(v3(x, y, z), DOWN, y - floor);
      if (!hit) break;
      if (hit.distance < 1e-4) {
        y -= 0.3; // Started inside something solid: step down through it.
        continue;
      }
      const ground = y - hit.distance;
      if (hit.normal.y >= WALKABLE_NORMAL_Y && collision.sweep(probe, v3(x, ground + 0.1, z), UP, 0.05) >= 0.05) {
        layers.push(this.nodes.length);
        const spot = inFromEdge(collision, probe, x, ground, z, hit.normal.y);
        this.nodes.push({ x: spot.x, y: ground, z: spot.z, links: [], costs: [], reached: false });
      }
      y = ground - 0.05;
    }
    return layers;
  }

  /** The node on the level of `at` in the cells round it that is nearest it across the ground, within `within`; or -1. */
  private layerNear(collision: MapCollision, probe: Mover, at: V3, floor: number, within: number): number {
    const ix = Math.round(at.x / this.cell), iz = Math.round(at.z / this.cell);
    let best = -1, bestGap = within;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const id of this.layersAt(collision, probe, ix + dx, iz + dz, floor)) {
          const n = this.nodes[id]!;
          if (Math.abs(n.y - at.y) > 0.4) continue;
          const gap = Math.hypot(n.x - at.x, n.z - at.z);
          if (gap < bestGap) {
            bestGap = gap;
            best = id;
          }
        }
      }
    }
    return best;
  }

  private closestLayer(layers: readonly number[], y: number): number {
    let best = -1, bestGap = Infinity;
    for (const id of layers) {
      const gap = Math.abs(this.nodes[id]!.y - y);
      if (gap < bestGap) {
        bestGap = gap;
        best = id;
      }
    }
    return best;
  }

  /**
   * The node nearest to a position, preferring ones that lead somewhere. -1 if none is close.
   *
   * Up where the walk never goes, on a roof say, that is the nearest ground it does reach at or below the
   * position, further off if need be: a route from there leads off the edge and down to it.
   */
  nearest(pos: V3): number {
    const near = this.nearby(pos);
    if (near >= 0 && this.nodes[near]!.reached) return near;
    const below = this.reachedBelow(pos);
    return below >= 0 ? below : near;
  }

  /** The nearest reached node at or below a height, in widening rings of cells round a point, or -1. */
  private reachedBelow(pos: V3): number {
    const ix = Math.round(pos.x / this.cell), iz = Math.round(pos.z / this.cell);
    for (let r = 1; r <= STRANDED_REACH; r++) {
      let best = -1, bestGap = Infinity;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          for (const id of this.cells.get(cellKey(ix + dx, iz + dz)) ?? []) {
            const n = this.nodes[id]!;
            if (!n.reached || n.y > pos.y + 0.5) continue;
            const gap = Math.hypot(n.x - pos.x, n.z - pos.z);
            if (gap < bestGap) {
              bestGap = gap;
              best = id;
            }
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  private nearby(pos: V3): number {
    const ix = Math.round(pos.x / this.cell), iz = Math.round(pos.z / this.cell);
    let best = -1, bestScore = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const layers = this.cells.get(cellKey(ix + dx, iz + dz));
        if (!layers) continue;
        for (const id of layers) {
          const n = this.nodes[id]!;
          const dy = Math.abs(n.y - pos.y);
          let score = flatLen(n.x - pos.x, n.z - pos.z) + dy * 2;
          if (!n.reached) score += 50;
          if (score < bestScore) {
            bestScore = score;
            best = id;
          }
        }
      }
    }
    return best;
  }

  /**
   * True if a hero is up somewhere the walk never goes, a roof say: no ground the walk reaches is close
   * by at about their height, only further down.
   */
  stranded(pos: V3): boolean {
    const ix = Math.round(pos.x / this.cell), iz = Math.round(pos.z / this.cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const id of this.cells.get(cellKey(ix + dx, iz + dz)) ?? []) {
          const n = this.nodes[id]!;
          if (n.reached && Math.abs(n.y - pos.y) <= STRANDED_HEIGHT) return false;
        }
      }
    }
    return true;
  }

  /** True if a hero at height `y` who steps to (x, z) has ground to stand on there, no more than `drop` below. */
  standable(x: number, y: number, z: number, drop: number): boolean {
    const layers = this.cells.get(cellKey(Math.round(x / this.cell), Math.round(z / this.cell)));
    if (!layers) return false;
    for (const id of layers) {
      const n = this.nodes[id]!;
      if (n.reached && n.y <= y + 1.5 && y - n.y <= drop) return true;
    }
    return false;
  }

  /** True if there is ground the walk reaches beside a point, or a short drop below it. */
  reachedNear(x: number, y: number, z: number): boolean {
    const ix = Math.round(x / this.cell), iz = Math.round(z / this.cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const id of this.cells.get(cellKey(ix + dx, iz + dz)) ?? []) {
          const n = this.nodes[id]!;
          if (n.reached && n.y <= y + 0.5 && y - n.y <= MAX_DROP) return true;
        }
      }
    }
    return false;
  }

  /**
   * What a search works on, kept from one search to the next. Bots ask for routes all through a match, and a
   * fresh set of lists the size of the map for each one was a tenth of all a match costs the server. A node's
   * entries count only if it was marked in this search, so nothing has to be wiped in between.
   */
  private scratch: { g: Float32Array; came: Int32Array; seen: Uint32Array; closed: Uint32Array; heap: MinHeap; search: number } | null = null;

  /** The shortest walk from one node to another, as a list of node ids, or null. A rope held fast at `tick` is left out. */
  path(from: number, to: number, tick = 0): number[] | null {
    if (from < 0 || to < 0) return null;
    if (from === to) return [from];
    const count = this.nodes.length;
    let s = this.scratch;
    if (!s || s.g.length !== count) {
      s = this.scratch = { g: new Float32Array(count), came: new Int32Array(count), seen: new Uint32Array(count), closed: new Uint32Array(count), heap: new MinHeap(), search: 0 };
    }
    if (++s.search > 0xffffffff) {
      s.seen.fill(0);
      s.closed.fill(0);
      s.search = 1;
    }
    const { g, came, seen, closed, heap, search } = s;
    heap.clear();
    const goal = this.nodes[to]!;
    g[from] = 0;
    came[from] = -1;
    seen[from] = search;
    heap.push(from, 0);
    while (heap.size > 0) {
      const id = heap.pop();
      if (id === to) break;
      if (closed[id] === search) continue;
      closed[id] = search;
      const n = this.nodes[id]!;
      const ride = this.lifts.get(id);
      for (let i = 0; i < n.links.length; i++) {
        const next = n.links[i]!;
        if (closed[next] === search) continue;
        if (ride && next === ride.head && ride.heldUntil > tick) continue;
        const cost = g[id]! + n.costs[i]!;
        if (seen[next] === search && cost >= g[next]!) continue;
        g[next] = cost;
        came[next] = id;
        seen[next] = search;
        const m = this.nodes[next]!;
        // The straight line left to walk. Worked out by hand: Math.hypot makes a little list of its numbers on
        // every call, and this line is run several hundred times a tick in a match full of bots.
        const dx = m.x - goal.x, dy = m.y - goal.y, dz = m.z - goal.z;
        heap.push(next, cost + Math.sqrt(dx * dx + dy * dy + dz * dz));
      }
    }
    if (seen[to] !== search) return null;
    const out: number[] = [];
    for (let id = to; id !== -1; id = came[id]!) out.push(id);
    return out.reverse();
  }
}

/** The cost of walking from `a` to its neighbour `b`, or -1 if a hero cannot. */
const walkCost = (collision: MapCollision, probe: Mover, a: NavNode, b: NavNode): number => {
  const dx = b.x - a.x, dz = b.z - a.z;
  const flat = Math.hypot(dx, dz);
  const dirX = dx / flat, dirZ = dz / flat;
  // Level ground with nothing in the way is by far the common case and needs no walking test.
  if (Math.abs(b.y - a.y) < 0.01) {
    const clear = collision.sweep(probe, v3(a.x, a.y + 0.12, a.z), v3(dirX, 0, dirZ), flat) >= flat - 1e-3;
    const under = clear ? collision.raycast(v3((a.x + b.x) / 2, a.y + 0.3, (a.z + b.z) / 2), DOWN, 0.6) : null;
    if (under && Math.abs(under.distance - 0.3) < 0.05) return flat;
  }
  const stride = 0.2;
  const pos = v3(a.x, a.y, a.z);
  let grounded = true;
  const limit = Math.ceil(flat / stride) + 6;
  for (let i = 0; i < limit; i++) {
    const left = Math.hypot(b.x - pos.x, b.z - pos.z);
    if (left < 0.12) break;
    const step = Math.min(stride, left);
    const moved = collision.move(probe, pos, v3(dirX * step, -0.1, dirZ * step), grounded);
    const gained = Math.hypot(moved.pos.x - pos.x, moved.pos.z - pos.z);
    pos.x = moved.pos.x;
    pos.y = moved.pos.y;
    pos.z = moved.pos.z;
    grounded = moved.grounded;
    if (gained < step * 0.35) return -1; // Something is in the way.
  }
  if (Math.hypot(b.x - pos.x, b.z - pos.z) > 0.25) return -1;
  const above = pos.y - b.y;
  if (above < -0.3) return -1; // Ended up underneath: a different level.
  let cost = Math.hypot(flat, b.y - a.y);
  if (above > 0.3) {
    // Walked off an edge. Fine as long as the fall is clear and not too far.
    if (above > MAX_DROP) return -1;
    if (collision.sweep(probe, pos, DOWN, above) < above - 0.2) return -1;
    cost += 0.5 + above * 0.3;
  }
  return cost;
};

class MinHeap {
  private readonly ids: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  clear(): void {
    this.ids.length = 0;
    this.keys.length = 0;
  }

  push(id: number, key: number): void {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      ids[i] = ids[parent]!;
      keys[i] = keys[parent]!;
      i = parent;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const { ids, keys } = this;
    const top = ids[0]!;
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1]! < keys[child]!) child++;
        if (keys[child]! >= lastKey) break;
        ids[i] = ids[child]!;
        keys[i] = keys[child]!;
        i = child;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

const built = new Map<string, NavGrid>();

/**
 * A map's route map written down: worked out when the match server is built (`server/bots/bake.ts`) and read
 * when it starts, so that no room waits for one. On the live server, working one out took 5 s for Bellgarth, in
 * which no room's clock moved.
 */
export interface BakedRoute {
  /** The map's own stamp when this was worked out (`mapStamp`). If the map has changed since, this is not used. */
  stamp: string;
  cell: number;
  /** Each node's x, y and z, one node after another. */
  points: number[];
  reachable: number[];
  /** Where each node's links begin in `links` and `costs`, and at the end where the last one's end. */
  starts: number[];
  links: number[];
  costs: number[];
  /** Each grid point looked at, by its key, with the nodes on it in order. */
  cells: Array<[number, number[]]>;
  /** Each rope lift's link: which lift, the node at its foot, the node at its head. */
  lifts: Array<[number, number, number]>;
}

/** Every map's route map, as `bakeRoutes` writes them. */
export interface BakedRoutes {
  /** Which way of writing them down this is. Raised when `BakedRoute` changes shape. */
  format: number;
  maps: Record<string, BakedRoute>;
}

const BAKED_FORMAT = 1;

/**
 * A short print of everything in `map`, and of the hero's size and the lifts' timing that its route map depends on:
 * any change to them changes it. A change to how route maps are worked out does not, so the file is always made by
 * the code that reads it (the Dockerfile makes it as it builds the server).
 */
export const mapStamp = (map: MapDef): string => {
  const text = JSON.stringify([map, BODY, LIFT]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`;
};

/** Works out the route maps of `maps` in a single go each, and writes them down. Takes some seconds. */
export const bakeRoutes = (maps: readonly MapDef[]): BakedRoutes => {
  const baked: BakedRoutes = { format: BAKED_FORMAT, maps: {} };
  for (const map of maps) {
    const collision = new MapCollision(map);
    try {
      baked.maps[map.id] = NavGrid.build(collision, map).toBaked(mapStamp(map));
    } finally {
      collision.dispose();
    }
  }
  return baked;
};

/**
 * Takes up the route maps in `baked` (as `bakeRoutes` wrote them) for every map in `maps` that has not changed
 * since, so that they are never worked out here. Says which it took and which it left to be built as needed.
 */
export const loadRoutes = (baked: BakedRoutes, maps: Readonly<Record<string, MapDef>>): { loaded: string[]; stale: string[] } => {
  if (baked?.format !== BAKED_FORMAT || typeof baked.maps !== 'object' || baked.maps === null) {
    throw new Error(`not route maps this server can read (format ${String(baked?.format)})`);
  }
  const loaded: string[] = [], stale: string[] = [];
  for (const [id, route] of Object.entries(baked.maps)) {
    const map = Object.hasOwn(maps, id) ? maps[id] : undefined;
    if (!map || route.stamp !== mapStamp(map)) {
      stale.push(id);
      continue;
    }
    if (!built.has(id)) built.set(id, NavGrid.fromBaked(route));
    loaded.push(id);
  }
  return { loaded, stale };
};

/** The route map being built ahead of need (`navAhead`), on a solid world of its own. */
let ahead: { map: MapDef; collision: MapCollision; steps: Generator<void, NavGrid, void> } | null = null;

const keep = (map: MapDef, nav: NavGrid): NavGrid => {
  built.set(map.id, nav);
  if (ahead?.map.id === map.id) {
    ahead.collision.dispose();
    ahead = null;
  }
  return nav;
};

/**
 * The route map bots use on `map`, built the first time it is asked for and kept: every match on that map uses
 * the one. One that is being built ahead is finished there and then rather than begun again.
 */
export const navFor = (map: MapDef, collision: MapCollision): NavGrid => {
  const known = built.get(map.id);
  if (known) return known;
  if (ahead?.map.id !== map.id) return keep(map, NavGrid.build(collision, map));
  for (;;) {
    const step = ahead.steps.next();
    if (step.done) return keep(map, step.value);
  }
};

/** True once the route map of `map` is built and kept. */
export const navBuilt = (map: MapDef): boolean => built.has(map.id);

/**
 * Builds the route maps of `maps` ahead of the first match that needs them, in order, working for `ms`
 * milliseconds and then leaving off until it is called again. Built in one go a route map takes about a second,
 * in which a match server moves no room's clock; built like this between ticks, nobody waits. True once every
 * one of them is built.
 */
export const navAhead = (maps: readonly MapDef[], ms: number, now: () => number = () => performance.now()): boolean => {
  const until = now() + ms;
  for (;;) {
    if (!ahead) {
      const map = maps.find((m) => !built.has(m.id));
      if (!map) return true;
      const collision = new MapCollision(map);
      ahead = { map, collision, steps: NavGrid.steps(collision, map) };
    }
    const working = ahead;
    try {
      for (;;) {
        if (now() >= until) return false;
        const step = working.steps.next();
        if (step.done) {
          keep(working.map, step.value);
          break;
        }
      }
    } catch (error) {
      // Left as if never begun: whoever asks for this map's routes builds them afresh, and meets the fault there.
      working.collision.dispose();
      if (ahead === working) ahead = null;
      throw error;
    }
  }
};
