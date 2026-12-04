// The fire cart as a solid thing. It stops whoever walks into it, it can be jumped onto and ridden, it
// pushes whoever stands in its way, and nobody is ever left inside it. Its fire cannot be stood on.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/data';
import { ABBEY } from '../src/sim/maps/abbey';
import { BRIDGE } from '../src/sim/maps/bridge';
import { HAMLET } from '../src/sim/maps/hamlet';
import type { MapDef } from '../src/sim/map';
import { AXLE, CART_SOLID, EMBER_RUN, EmberRun } from '../src/sim/modes/emberRun';
import { Road } from '../src/sim/modes/road';
import { type Platform, type Pose, initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { COVER_X } from './arena';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** The rims of the boards round the cart's bed, which is what feet stand on, and how far above a surface feet rest. */
const RIM = 1.05, GAP = 0.03;
/** Half the cart's length, half its width at the wheels, and the reach of a hero's body. */
const HALF_LONG = 1.255, HALF_WIDE = 0.93, BODY = 0.4;

/** A cart on the flat test arena, facing north, with a hero to meet it. */
const setUp = (x = 0, z = 0, yaw = 0): { m: Match; u: Unit; cart: Platform; pose: Pose } => {
  const m = new Match(undefined, true);
  const u = m.add('warrior', 0, 20, 20);
  m.ready();
  const cart = m.sim.addPlatform(CART_SOLID);
  const pose = { pos: v3(x, 0, z), yaw, pitch: 0 };
  m.sim.placePlatform(cart, pose);
  return { m, u, cart, pose };
};

/** Rolls the cart the way it faces for some seconds, a tick at a time as the mode does, and says whether anyone was ever left inside it. */
const roll = (m: Match, cart: Platform, speed: number, seconds: number, watch: Unit[]): boolean => {
  let inside = false;
  for (let k = 0; k < seconds * TICK_RATE; k++) {
    m.ticks(1);
    const at = cart.pose!;
    const step = speed / TICK_RATE;
    m.sim.placePlatform(cart, { pos: v3(at.pos.x - Math.sin(at.yaw) * step, at.pos.y, at.pos.z - Math.cos(at.yaw) * step), yaw: at.yaw, pitch: 0 });
    for (const u of watch) if (m.sim.collision.touches(u.hero!.mover, u.pos, cart)) inside = true;
  }
  return inside;
};

describe('the cart is solid', () => {
  it('stops a hero who walks into it', () => {
    const { m, u } = setUp();
    m.place(u, 0, 5);
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    m.run(2);
    expect(u.pos.z).toBeGreaterThan(HALF_LONG + BODY);
    expect(u.pos.z).toBeLessThan(HALF_LONG + BODY + 0.06);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('is not there once it has been put away', () => {
    const { m, u, cart } = setUp();
    m.sim.placePlatform(cart, null);
    m.place(u, 0, 5);
    m.face(u, 0);
    m.hold(u, { moveZ: 1 });
    m.run(2);
    expect(u.pos.z).toBeLessThan(-2);
  });

  it('is jumped onto from behind, from the side and from in front', () => {
    for (const [yaw, x, z] of [[0, 0, 5], [Math.PI / 2, 5, 0.9], [Math.PI, 0, -5], [-Math.PI / 2, -5, -0.9]] as const) {
      const { m, u } = setUp();
      m.place(u, x, z);
      m.face(u, yaw);
      m.hold(u, { moveZ: 1 });
      let pressed = false;
      for (let k = 0; k < 150; k++) {
        // Jump once the cart is a short step away, and let go of the keys once up on it.
        const gap = Math.max(Math.abs(u.pos.x) - HALF_WIDE, Math.abs(u.pos.z) - HALF_LONG) - BODY;
        const press = !pressed && gap < 0.6;
        if (press) pressed = true;
        m.ticks(1, press ? [[u, { buttons: BTN.JUMP }]] : []);
        if (u.grounded && u.pos.y > 0.5) m.release(u);
      }
      expect(u.grounded).toBe(true);
      expect(u.pos.y).toBeGreaterThan(0.7);
      expect(u.pos.y).toBeLessThan(RIM + GAP + 0.02);
    }
  });

  it('stops shots and blocks sight, as cover, and only while it is out', () => {
    const { m, cart } = setUp();
    for (const y of [0.5, 1.2, 2.2]) expect(m.sim.collision.lineOfSight(v3(-6, y, 0), v3(6, y, 0))).toBe(false);
    // Over it, past its fire, the way is clear.
    expect(m.sim.collision.lineOfSight(v3(-6, 3.4, 0), v3(6, 3.4, 0))).toBe(true);
    // A shot from above comes down on its boards.
    expect(m.sim.collision.raycast(v3(0, 5, 1.1), v3(0, -1, 0), 10)!.distance).toBeCloseTo(5 - RIM, 2);
    m.sim.placePlatform(cart, null);
    expect(m.sim.collision.lineOfSight(v3(-6, 1.2, 0), v3(6, 1.2, 0))).toBe(true);
  });

  it('puts out whoever finds themselves inside it: a skeleton raised there, or a hero who teleports there', () => {
    const { m, u, cart } = setUp();
    for (const [x, z] of [[0, 0], [0.5, -0.9], [-0.7, 1]] as const) {
      m.sim.teleport(u, v3(x, 0.03, z));
      m.ticks(1);
      expect(m.sim.collision.touches(u.hero!.mover, u.pos, cart)).toBe(false);
      expect(Math.sign(u.pos.x)).toBe(x >= 0 ? 1 : -1);
      m.run(0.5);
      expect(u.pos.y).toBeLessThan(0.1);
    }
  });

  it('lets nobody stand on its fire', () => {
    const { m, u } = setUp();
    for (const [x, z] of [[0, 0.05], [0.3, 0.2], [-0.2, -0.3]] as const) {
      m.place(u, x, z, 5);
      m.run(2.5);
      expect(u.grounded).toBe(true);
      expect(u.pos.y).toBeLessThan(RIM + GAP + 0.02);
    }
  });
});

describe('the cart on the move', () => {
  it('carries a hero who stands on it, and they can get off when they like', () => {
    const { m, u, cart } = setUp(0, 10);
    m.place(u, 0.5, 10 + 1.3, RIM + 0.3);
    m.run(0.5);
    expect(u.pos.y).toBeCloseTo(RIM + GAP, 1);
    const side = u.pos.x, behind = u.pos.z - cart.pose!.pos.z;
    const inside = roll(m, cart, 1.35, 8, [u]);
    expect(inside).toBe(false);
    expect(cart.pose!.pos.z).toBeCloseTo(10 - 1.35 * 8, 1);
    // Still where they stood on it, to the centimetre.
    expect(u.grounded).toBe(true);
    expect(Math.abs(u.pos.x - side)).toBeLessThan(0.01);
    expect(Math.abs(u.pos.z - cart.pose!.pos.z - behind)).toBeLessThan(0.01);
    expect(u.pos.y).toBeCloseTo(RIM + GAP, 1);
    // And off the back of it.
    m.face(u, Math.PI);
    m.hold(u, { moveZ: 1 });
    m.run(1);
    m.release(u);
    m.run(0.5);
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('carries a hero who walks about on it as it goes', () => {
    const { m, u, cart } = setUp(0, 10);
    m.place(u, 0.6, 10 + 1.3, RIM + 0.3);
    m.run(0.5);
    // Across the tail from one corner to the other and back, while it rolls.
    m.face(u, 0);
    let high = true;
    for (let k = 0; k < 6 * TICK_RATE; k++) {
      m.hold(u, { moveX: u.pos.x > 0.55 ? -0.3 : u.pos.x < -0.55 ? 0.3 : k === 0 ? -0.3 : (m.sim.unit(u.id)!.vel.x > 0 ? 0.3 : -0.3) });
      m.ticks(1);
      const at = cart.pose!;
      m.sim.placePlatform(cart, { pos: v3(at.pos.x, at.pos.y, at.pos.z - 1.35 / TICK_RATE), yaw: 0, pitch: 0 });
      if (!u.grounded || u.pos.y < RIM - 0.05) high = false;
    }
    expect(high).toBe(true);
    expect(Math.abs(u.pos.z - cart.pose!.pos.z - 1.3)).toBeLessThan(0.15);
  });

  it('takes a hero who jumps on it as it rolls along with it, so they come down where they jumped from', () => {
    const { m, u, cart } = setUp(0, 10);
    // On its tail, close by the bowl of fire, which a jump goes up past.
    m.place(u, 0.3, 10 + 1.1, RIM + 0.3);
    m.run(0.5);
    roll(m, cart, 1.35, 0.5, [u]);
    const side = u.pos.x, behind = u.pos.z - cart.pose!.pos.z;
    m.hold(u, { buttons: BTN.JUMP });
    roll(m, cart, 1.35, 1 / TICK_RATE, [u]);
    m.release(u);
    expect(u.grounded).toBe(false);
    let flew = 0;
    while (!u.grounded && flew < 2 * TICK_RATE) {
      roll(m, cart, 1.35, 1 / TICK_RATE, [u]);
      flew++;
    }
    expect(flew).toBeGreaterThan(20);
    // Back on it, on the spot on it they jumped from: not a metre further back, off its tail.
    expect(u.pos.y).toBeCloseTo(RIM + GAP, 1);
    expect(Math.abs(u.pos.z - cart.pose!.pos.z - behind)).toBeLessThan(0.05);
    expect(Math.abs(u.pos.x - side)).toBeLessThan(0.01);
  });

  it('takes a hero who steps off its side as it rolls along with it until they land', () => {
    const { m, u, cart } = setUp(0, 10);
    m.place(u, 0.5, 10 + 1.1, RIM + 0.3);
    m.run(0.5);
    roll(m, cart, 1.35, 0.5, [u]);
    const behind = u.pos.z - cart.pose!.pos.z;
    // Off to its right, and down onto the road beside it.
    m.face(u, -Math.PI / 2);
    m.hold(u, { moveZ: 1 });
    let left = false;
    for (let k = 0; k < 2 * TICK_RATE && !(left && u.grounded); k++) {
      roll(m, cart, 1.35, 1 / TICK_RATE, [u]);
      if (!u.grounded) left = true;
    }
    m.release(u);
    expect(left).toBe(true);
    expect(u.pos.y).toBeLessThan(0.1);
    expect(u.pos.x).toBeGreaterThan(HALF_WIDE + BODY - 0.05);
    // Level with the spot on it they stepped off from, not left behind by it.
    expect(Math.abs(u.pos.z - cart.pose!.pos.z - behind)).toBeLessThan(0.05);
  });

  it('gives nothing to a hero who jumps from it once it has stopped', () => {
    const { m, u, cart } = setUp(0, 10);
    m.place(u, 0.5, 10 + 1.1, RIM + 0.3);
    m.run(0.5);
    roll(m, cart, 1.35, 0.5, [u]);
    m.run(0.2);
    const from = { ...u.pos };
    m.hold(u, { buttons: BTN.JUMP });
    m.ticks(1);
    m.release(u);
    m.run(1);
    expect(u.grounded).toBe(true);
    expect(Math.hypot(u.pos.x - from.x, u.pos.z - from.z)).toBeLessThan(0.01);
  });

  it('pushes along a hero who stands in its way, and never rolls into them', () => {
    const { m, u, cart } = setUp(0, 10);
    m.place(u, 0.3, 10 - HALF_LONG - BODY - 0.05);
    const inside = roll(m, cart, 1.35, 6, [u]);
    expect(inside).toBe(false);
    const front = cart.pose!.pos.z - HALF_LONG;
    expect(u.pos.z).toBeLessThan(front - BODY);
    expect(u.pos.z).toBeGreaterThan(front - BODY - 0.1);
    expect(u.pos.y).toBeLessThan(0.1);
  });

  it('pushes a hero aside when there is a wall ahead of them', () => {
    // Rolling east at the cover wall, with a hero standing against the wall in its road.
    const wall = COVER_X - 0.5;
    const { m, u, cart } = setUp(wall - 4, 0.4, -Math.PI / 2);
    m.place(u, wall - BODY - 0.03, 0.6);
    let inside = false;
    for (let k = 0; k < 4 * TICK_RATE; k++) {
      m.ticks(1);
      const at = cart.pose!;
      // The cart stops with its nose at the wall.
      const x = Math.min(wall - HALF_LONG - 0.02, at.pos.x + 1.35 / TICK_RATE);
      m.sim.placePlatform(cart, { pos: v3(x, 0, at.pos.z), yaw: at.yaw, pitch: 0 });
      if (m.sim.collision.touches(u.hero!.mover, u.pos, cart)) inside = true;
    }
    expect(inside).toBe(false);
    // Out to one side of it, on the ground, or up on top of it: anywhere but inside it or the wall.
    expect(u.pos.x).toBeLessThan(wall - BODY + 0.001);
    const aside = Math.abs(u.pos.z - cart.pose!.pos.z) >= HALF_WIDE + BODY - 0.001;
    expect(aside || u.pos.y > 0.7).toBe(true);
  });

  it('moves aside whoever stands where it rolls out', () => {
    for (const [x, z] of [[0, 0], [0.4, 0.8], [-0.6, -1], [0.9, 0.2]] as const) {
      const m = new Match(undefined, true);
      const u = m.add('warrior', 0, 20, 20);
      m.ready();
      m.place(u, x, z);
      m.run(0.2);
      const cart = m.sim.addPlatform(CART_SOLID);
      m.sim.placePlatform(cart, { pos: v3(0, 0, 0), yaw: 0, pitch: 0 });
      expect(m.sim.collision.touches(u.hero!.mover, u.pos, cart)).toBe(false);
      // Out the nearest way, off its side or its end, and no further than they need to go.
      const aside = HALF_WIDE + BODY - Math.abs(x), ahead = HALF_LONG + BODY - Math.abs(z);
      const moved = Math.hypot(u.pos.x - x, u.pos.z - z);
      expect(moved).toBeLessThan(Math.min(aside, ahead) + 0.25);
      if (aside < ahead - 0.2) {
        expect(Math.sign(u.pos.x)).toBe(x >= 0 ? 1 : -1);
        expect(Math.abs(u.pos.z - z)).toBeLessThan(0.01);
      }
      m.run(0.5);
      expect(u.grounded).toBe(true);
      expect(u.pos.y).toBeLessThan(0.1);
    }
  });
});

describe('the cart round a bend', () => {
  // The farm lane on Harrowmill swings west and back: the road bends by up to 23 degrees at a corner.
  const road = new Road(HAMLET.objective!.tracks[0]);
  const step = EMBER_RUN.cartSpeed[EMBER_RUN.cartSpeed.length - 1]! / TICK_RATE;
  const turn = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));

  it('turns a little at a time, not all at once at the corner', () => {
    let most = 0, all = 0;
    let was = road.pose(0, AXLE);
    for (let along = step; along <= road.length; along += step) {
      const now = road.pose(along, AXLE);
      most = Math.max(most, turn(was.yaw, now.yaw));
      all += turn(was.yaw, now.yaw);
      was = now;
    }
    // It does turn, by all the bends add up to, but by under a degree a tick at its fastest.
    expect(all).toBeGreaterThan(1.5);
    expect(most).toBeLessThan((1 * Math.PI) / 180);
  });

  it('moves a hero standing beside it as it turns by a few centimetres a tick, never a jolt', () => {
    // Into the first bend, with a hero standing against it on each side and at each corner.
    const from = 8.6;
    const start = road.pose(from, AXLE);
    const spots = [[1, 0.9], [-1, 0.9], [1, -0.9], [-1, -0.9]].flatMap(([side, end]) => [
      [side! * (HALF_WIDE + BODY + 0.02), end!],
      [side! * 0.6, Math.sign(end!) * (HALF_LONG + BODY + 0.02)],
    ]);
    let worst = 0, inside = false;
    for (const [x, z] of spots) {
      const m = new Match(HAMLET);
      const u = m.add('warrior', 1, 0, 30);
      m.ready();
      const cart = m.sim.addPlatform(CART_SOLID);
      m.sim.placePlatform(cart, start);
      const c = Math.cos(start.yaw), s = Math.sin(start.yaw);
      m.place(u, start.pos.x + x! * c + z! * s, start.pos.z - x! * s + z! * c, start.pos.y + 0.03);
      m.ticks(10);
      for (let along = from + step; along < from + 6; along += step) {
        m.ticks(1);
        const at = { ...u.pos };
        m.sim.placePlatform(cart, road.pose(along, AXLE));
        worst = Math.max(worst, Math.hypot(u.pos.x - at.x, u.pos.z - at.z));
        if (m.sim.collision.touches(u.hero!.mover, u.pos, cart)) inside = true;
      }
    }
    expect(inside).toBe(false);
    expect(worst).toBeLessThan(0.06);
  });
});

describe('riding the cart home in Ember Run', () => {
  const MAPS: Array<[string, MapDef]> = [['Vowbridge', BRIDGE], ['Bellgarth', ABBEY], ['Harrowmill', HAMLET]];

  for (const [name, map] of MAPS) {
    it(`two heroes light the shrine on ${name} and ride the cart all the way to the gate`, () => {
      const m = new Match(map);
      const def = map.objective!;
      const riders = [-1, 1].map((side) => {
        const u = m.add('warrior', 0, def.point.pos.x + side * 3, def.point.pos.z + 3);
        m.place(u, def.point.pos.x + side * 3, def.point.pos.z + 3, def.point.pos.y + 0.03);
        return u;
      });
      m.ready();
      const mode = new EmberRun(m.sim, def);
      const news: string[] = [];
      const tick = (): void => {
        m.ticks(1);
        for (const ev of mode.step()) news.push(ev.type);
      };
      // In the ring until the shrine is lit and the cart rolls out.
      for (let k = 0; k < (EMBER_RUN.kindleSeconds[0] + 2) * TICK_RATE && !mode.view.cart; k++) tick();
      const cart = mode.view.cart!;
      expect(cart).not.toBeNull();
      // Up onto its tail, one at each corner. The road runs north for this team, so the tail is to the south.
      riders.forEach((u, i) => m.place(u, cart.pos.x + (i ? 0.5 : -0.5), cart.pos.z + 1.3, cart.pos.y + RIM + 0.3));
      for (let k = 0; k < 30; k++) tick();
      // Where a rider stands on it, in the cart's own frame: across it, and back from its middle along its bed.
      // A road that turns turns the cart, and a slope tips it, and its riders with it.
      const onCart = (u: (typeof riders)[number]) => {
        const dx = u.pos.x - cart.pos.x, dy = u.pos.y - cart.pos.y, dz = u.pos.z - cart.pos.z;
        const c = Math.cos(cart.yaw), s = Math.sin(cart.yaw);
        const level = dx * s + dz * c;
        return { side: dx * c - dz * s, behind: level * Math.cos(cart.pitch) - dy * Math.sin(cart.pitch) };
      };
      const stood = riders.map((u) => {
        expect(u.grounded).toBe(true);
        return onCart(u);
      });
      let off = 0, ticks = 0;
      while (!news.includes('cartHome') && ticks < 120 * TICK_RATE) {
        tick();
        ticks++;
        // Their feet keep their place on it, on the level, on the slopes of the hill and round the farm lane's bends alike: nothing by the road scrapes them off.
        riders.forEach((u, i) => {
          const now = onCart(u);
          if (Math.abs(now.side - stood[i]!.side) > 0.15 || Math.abs(now.behind - stood[i]!.behind) > 0.3 || u.pos.y < cart.pos.y + 0.5) off++;
        });
      }
      expect(news).toContain('cartHome');
      expect(off).toBe(0);
    });
  }
});
