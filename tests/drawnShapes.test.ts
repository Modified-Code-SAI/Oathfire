// The rocks of the wood and the windmill are solid as they are drawn: rounded, not as the boxes and the
// cylinder they are placed with. A shot past a boulder's side goes past it, nobody stands on air at a corner of
// the great rock, and the windmill does not stand in a column of air up to the sky. The ways up the great rock
// still work: up the fallen column, and from a boulder at its foot.

import { beforeAll, describe, expect, it } from 'vitest';
import { ABBEY as BELLGARTH } from '../src/sim/maps/abbey';
import { TEMPLE as FANEWOOD } from '../src/sim/maps/temple';
import { HAMLET as HARROWMILL } from '../src/sim/maps/hamlet';
import { MILL, type Piece } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const box = (style: string, x: number, z: number): Extract<Piece, { shape: 'box' }> => {
  const found = FANEWOOD.pieces.find((p) => p.style === style && p.shape === 'box' && Math.abs(p.pos.x - x) < 0.5 && Math.abs(p.pos.z - z) < 0.5);
  if (!found || found.shape !== 'box') throw new Error(`No ${style} at ${x}, ${z}`);
  return found;
};
/** A forecourt boulder, 1.6 m by 1.4 m and 1.2 m high, and the great rock in the wall with a boulder at its foot. */
const BOULDER = box('rock', 19.4, 22.3);
const CRAG = box('crag', 14, 25);
const FOOT = box('rock', 13.5, 21);

const fanewood = (): { m: Match; u: ReturnType<Match['add']> } => {
  const m = new Match(FANEWOOD);
  const u = m.add('warrior', 0, FANEWOOD.spawns[0]!.pos.x, FANEWOOD.spawns[0]!.pos.z);
  m.ready();
  return { m, u };
};
const put = (m: Match, u: ReturnType<Match['add']>, x: number, y: number, z: number): void => {
  u.pos = v3(x, y, z);
  u.prevPos = v3(x, y, z);
  u.vel = v3();
  m.ticks(2);
};

describe('the rocks of the wood', () => {
  it('let a shot past a boulder where no stone is drawn, at the corner of the box it stands in', () => {
    const { m } = fanewood();
    const b = BOULDER;
    // Across the corner of its box, 10 cm in from each side, at waist height: as a box, it stopped this.
    const corner = v3(b.pos.x + b.half.x - 0.1, b.pos.y, b.pos.z + b.half.z - 0.1);
    const dir = v3(Math.SQRT1_2, 0, -Math.SQRT1_2);
    const from = v3(corner.x - dir.x * 3, corner.y, corner.z - dir.z * 3);
    expect(m.sim.collision.raycast(from, dir, 6)).toBeNull();
    // Through its middle, it is stone all the same.
    const mid = v3(b.pos.x - 3, b.pos.y, b.pos.z);
    expect(m.sim.collision.raycast(mid, v3(1, 0, 0), 6)?.distance).toBeLessThan(3 - b.half.x + 0.1);
  });

  it('let nobody stand on air at a corner of the great rock, where its stone is rounded away', () => {
    const { m, u } = fanewood();
    const top = CRAG.pos.y + CRAG.half.y;
    // 5 cm in from a corner of its box: as a box, a hero stood there at the rock's full height.
    put(m, u, CRAG.pos.x - CRAG.half.x + 0.05, top + 0.05, CRAG.pos.z - CRAG.half.z + 0.05);
    m.run(1);
    expect(u.pos.y).toBeLessThan(top - 1);
    // In the middle of its top, a hero stands at its full height.
    put(m, u, CRAG.pos.x, top + 0.05, CRAG.pos.z);
    m.run(1);
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeGreaterThan(top - 0.05);
  });

  it('can still be climbed: from the top of a boulder at its foot, a hero jumps at the great rock and pulls up onto it', () => {
    const { m, u } = fanewood();
    put(m, u, FOOT.pos.x, FOOT.pos.y + FOOT.half.y + 0.3, FOOT.pos.z);
    m.run(0.4);
    expect(u.pos.y).toBeGreaterThan(FOOT.pos.y + FOOT.half.y - 0.1);
    m.look(u, v3(CRAG.pos.x, u.pos.y + 1.6, CRAG.pos.z));
    m.hold(u, { moveZ: 1 });
    m.ticks(6);
    m.tap(u, BTN.JUMP, { moveZ: 1 });
    m.run(1.2);
    expect(u.pos.y).toBeGreaterThan(CRAG.pos.y + CRAG.half.y - 0.1);
  });

  it('can still be climbed up the column that fell against it', () => {
    const { m, u } = fanewood();
    const column = FANEWOOD.pieces.find((p) => p.style === 'fallen' && p.pos.z > 0 && p.shape === 'box' && p.ramp);
    if (!column || column.shape !== 'box' || !column.ramp) throw new Error('No fallen column on Fanewood');
    const r = column.ramp;
    const [low, high] = r.from.y < r.to.y ? [r.from, r.to] : [r.to, r.from];
    put(m, u, low.x, low.y + 0.05, low.z + 0.8 * Math.sign(low.z - high.z));
    m.look(u, v3(high.x, high.y + 1.6, high.z));
    m.hold(u, { moveZ: 1 });
    let highest = 0;
    for (let k = 0; k < 150; k++) {
      m.ticks(1);
      highest = Math.max(highest, u.pos.y);
    }
    expect(highest).toBeGreaterThan(CRAG.pos.y + CRAG.half.y - 0.1);
  });
});

describe('the windmill', () => {
  const mill = HARROWMILL.pieces.find((p) => p.style === 'mill');
  if (!mill || mill.shape !== 'cylinder') throw new Error('No windmill on Harrowmill');
  const foot = mill.pos.y - mill.halfHeight;

  it('narrows as its tower is drawn, so a shot past its upper part is not stopped short of the stone', () => {
    const m = new Match(HARROWMILL);
    m.ready();
    for (const up of [3, 9, 13]) {
      // The solid is full width to where the sails sweep lowest, then narrows straight to its top.
      const solid = up <= MILL.full ? mill.radius : mill.radius * (1 - ((1 - MILL.narrows) * (up - MILL.full)) / (MILL.tower - MILL.full));
      const hit = m.sim.collision.raycast(v3(mill.pos.x + 10, foot + up, mill.pos.z), v3(-1, 0, 0), 20);
      expect(hit).not.toBeNull();
      expect(Math.abs(10 - hit!.distance - solid)).toBeLessThan(0.05);
      if (up > MILL.full) expect(10 - hit!.distance).toBeLessThan(mill.radius - 0.1);
    }
  });

  it('stands in no column of air: a shot lobbed over its cap goes on', () => {
    const m = new Match(HARROWMILL);
    m.ready();
    const over = foot + MILL.capAt + MILL.capRise + 0.5;
    expect(m.sim.collision.raycast(v3(mill.pos.x + 10, over, mill.pos.z), v3(-1, 0, 0), 20)).toBeNull();
    // Its cap stops one.
    expect(m.sim.collision.raycast(v3(mill.pos.x + 10, foot + MILL.capAt + 0.5, mill.pos.z), v3(-1, 0, 0), 20)).not.toBeNull();
  });
});

describe('the hay carts and the statues', () => {
  // A cart on Harrowmill's bank, square to the map: its own sideways is the map's X.
  const cart = HARROWMILL.props!.find((p) => p.kind === 'hay_cart' && p.yaw === 0)!;
  const ground = cart.y ?? 0;
  const across = (m: Match, x: number, up: number) => m.sim.collision.raycast(v3(cart.x + x, ground + up, cart.z + 3), v3(0, 0, -1), 6);

  it('let a shot by the hay heaped on a cart where nothing is drawn, and stop one at the hay and the bed', () => {
    const m = new Match(HARROWMILL);
    m.ready();
    // Beside the hay, above the bed's side; and just past the bed's side, lower down. A box round it all stopped both.
    expect(across(m, 0.8, 1.35)).toBeNull();
    expect(across(m, 0.93, 1.0)).toBeNull();
    expect(across(m, 0.5, 1.35)?.distance).toBeCloseTo(3 - 0.98, 1);
    expect(across(m, 0.8, 1.0)?.distance).toBeCloseTo(3 - 0.98, 1);
  });

  it('let a hero stand on the hay, and only on the bed a little way out from it', () => {
    const m = new Match(HARROWMILL);
    const u = m.add('warrior', 0, HARROWMILL.spawns[0]!.pos.x, HARROWMILL.spawns[0]!.pos.z);
    m.ready();
    put(m, u, cart.x, ground + 1.6, cart.z);
    m.run(1);
    expect(u.pos.y - ground).toBeGreaterThan(1.4);
    // Over the bed's side, 0.4 m out from the hay: as a box, a hero stood here at the top of the hay.
    put(m, u, cart.x + 1.1, ground + 1.6, cart.z);
    m.run(1);
    expect(u.pos.y - ground).toBeLessThan(1.3);
  });

  it('let a shot by the head of a statue, and stop one at its shoulders', () => {
    const m = new Match(BELLGARTH);
    m.ready();
    const statue = BELLGARTH.props!.find((p) => p.kind === 'statue_knight' && p.yaw === 0)!;
    const by = (up: number) => m.sim.collision.raycast(v3(statue.x + 3, (statue.y ?? 0) + up, statue.z + 0.4), v3(-1, 0, 0), 6);
    expect(by(2.75)).toBeNull();
    expect(by(2.4)).not.toBeNull();
  });
});
