// Running over what a match puts underfoot. A low edge, a kerb, a stair's step, a crate or the side of a ramp no
// higher than a step, is walked up every time, from any side, wherever in the tick it is met: from 30 cm on a hero
// used to walk up it one time and be stopped dead by it the next, and slid along a ramp's side to where it was
// lower. Walking up over it, or onto the foot of a slope, takes nothing off the run. And a jump that meets the face
// of a crate or a wall top before the feet clear it goes on over at the pace it came at, once the hero is up past
// the lip, where it used to stop dead and drift over at a crawl.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_DATA, type HeroId } from '../src/sim/data';
import { type MapDef, type Piece, box, cylinder, ramp } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { ARENA } from './arena';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A field of its own for each test: flat ground, and one thing on it whose near face is at z = FACE. */
const FACE = -4;
const field = (things: Piece[]): MapDef => ({
  ...ARENA,
  id: 'stride-test',
  pieces: [box(v3(0, -1, -10), v3(60, 1, 40), 'grass', 'ground'), ...things],
});
/** A long, wide edge of this height, its face across the way north. */
const edge = (h: number): MapDef => field([box(v3(0, h / 2, FACE - 6), v3(30, h / 2, 6), 'stone', 'step')]);

/** A hero `back` metres from the face (measured from where they are headed), running at it `yaw` off straight on. */
const runAt = (map: MapDef, hero: HeroId, yaw: number, back: number): { m: Match; u: Unit } => {
  const m = new Match(map);
  const u = m.add(hero, 0, 0, 0);
  m.place(u, Math.sin(yaw) * back, FACE + 0.45 + Math.cos(yaw) * back);
  m.face(u, yaw);
  m.ready();
  m.hold(u, { moveZ: 1 });
  return { m, u };
};

describe('a low edge', () => {
  it('is walked up every time, met head on or at a slant, wherever in the tick', () => {
    const missed: string[] = [];
    for (const h of [0.3, 0.36, 0.38]) {
      const map = edge(h);
      for (const hero of ['warrior', 'rogue', 'druid'] as HeroId[]) {
        const tick = HERO_DATA[hero].moveSpeed / 60;
        for (const deg of [0, 25, 50]) {
          for (let k = 0; k < 6; k++) {
            const { m, u } = runAt(map, hero, (deg * Math.PI) / 180, 3 + (k / 6) * tick);
            m.run(1.2);
            if (!(u.grounded && u.pos.y > h - 0.02 && u.pos.z < FACE - 0.5)) missed.push(`${h} ${hero} ${deg} ${k}: z ${u.pos.z.toFixed(2)} y ${u.pos.y.toFixed(2)}`);
          }
        }
      }
    }
    expect(missed).toEqual([]);
  });

  it('is not climbed when it is higher than a step', () => {
    const { m, u } = runAt(edge(0.45), 'warrior', 0, 3);
    m.run(1.2);
    expect(u.pos.y).toBeLessThan(0.1);
    expect(u.pos.z).toBeGreaterThan(FACE);
  });

  it('a little higher than a step stops a hero pushing into it dead still, and is not climbed at a slant', () => {
    // From 42 to 46 cm the walker lifted the body part way up the edge's corner. Seated back on the floor it was then
    // in the corner, and was pushed back out the next tick: a hero running into the edge shook against it, back and
    // forth by up to 8 cm. Or the body was left perched on the corner, and went on up onto the top from there: a rogue
    // or a druid head on, a warrior at a slant.
    const shook: string[] = [], climbed: string[] = [];
    for (const h of [0.42, 0.44, 0.46]) {
      for (const hero of ['warrior', 'rogue', 'druid'] as HeroId[]) {
        for (const deg of [0, 30]) {
          const { m, u } = runAt(edge(h), hero, (deg * Math.PI) / 180, 2);
          m.run(1);
          let back = 0;
          for (let t = 0; t < 60; t++) {
            const was = u.pos.z;
            m.ticks(1);
            back += Math.max(0, u.pos.z - was);
          }
          // Met at a slant the body slides along it, and the side of its round end meets the corner: a few millimetres
          // in and out as it goes, where it was pushed back up to 15 cm in a second.
          if (back > (deg === 0 ? 0.02 : 0.08)) shook.push(`${h} ${hero} ${deg}: ${(back * 100).toFixed(1)} cm back in a second`);
          if (u.pos.y > 0.1) climbed.push(`${h} ${hero} ${deg}: y ${u.pos.y.toFixed(2)}`);
        }
      }
    }
    expect(shook).toEqual([]);
    expect(climbed).toEqual([]);
  });

  it('a little higher than a step stops a hero on a slope pushing into it dead still', () => {
    // Standing on a road that climbs 24 degrees along the edge, as Hewnhollow's haul roads do beside the ridge, a
    // step into the edge was planned a hair uphill, and the lift up its corner went unchecked: the hero shook against
    // it, 24 cm back in a second.
    const tilt = Math.tan((24 * Math.PI) / 180);
    const shook: string[] = [], climbed: string[] = [];
    for (const h of [0.42, 0.45]) {
      const map = field([
        ramp(v3(-8, 1 - 8 * tilt, FACE + 3), v3(8, 1 + 8 * tilt, FACE + 3), 6, 'stone', 4),
        box(v3(0, (1 + h) / 2, FACE - 6), v3(30, (1 + h) / 2, 6), 'stone', 'step'),
      ]);
      for (const hero of ['warrior', 'rogue', 'druid'] as HeroId[]) {
        const m = new Match(map);
        const u = m.add(hero, 0, 0, 0);
        m.place(u, 0, FACE + 1.5, 1.05);
        m.face(u, 0);
        m.ready();
        m.hold(u, { moveZ: 1 });
        m.run(1);
        let back = 0;
        for (let t = 0; t < 60; t++) {
          const was = u.pos.z;
          m.ticks(1);
          back += Math.max(0, u.pos.z - was);
        }
        if (back > 0.02) shook.push(`${h} ${hero}: ${(back * 100).toFixed(1)} cm back in a second`);
        if (u.pos.z < FACE) climbed.push(`${h} ${hero}: y ${u.pos.y.toFixed(2)}`);
      }
    }
    expect(shook).toEqual([]);
    expect(climbed).toEqual([]);
  });

  it('takes nothing off the run: the hero keeps their speed going up over it', () => {
    const { m, u } = runAt(edge(0.3), 'warrior', 0, 3);
    const run = HERO_DATA.warrior.moveSpeed;
    let slowest = Infinity;
    for (let t = 0; t < 70; t++) {
      m.ticks(1);
      if (u.pos.z < FACE + 1.5) slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.z));
    }
    expect(u.pos.y).toBeGreaterThan(0.29);
    // It used to drop to about 60% of a run, and pick up again from there.
    expect(slowest).toBeGreaterThan(run * 0.97);
  });

  it('is no step up onto a slope too steep to walk', () => {
    // A slope of 60 degrees, rising from the ground at the face: a hero runs at it and is held at its foot.
    const rise = Math.tan((60 * Math.PI) / 180) * 3;
    const { m, u } = runAt(field([ramp(v3(0, 0, FACE), v3(0, rise, FACE - 3), 6, 'stone', 0.6)]), 'warrior', 0, 3);
    m.run(1.5);
    expect(u.pos.y).toBeLessThan(0.45);
  });
});

describe('the side of a ramp', () => {
  it('is walked up onto where it is no higher than a step, without a catch in the stride', () => {
    // A ramp rising 15 degrees to the east, its side along the face: 30 cm high straight ahead of the hero. It used
    // to take half the run off a hero met head on, slid along it to where it was lower, and stopped one at a slant.
    const tilt = Math.tan((15 * Math.PI) / 180);
    const map = field([ramp(v3(-8, 0.3 - 8 * tilt, FACE - 2), v3(8, 0.3 + 8 * tilt, FACE - 2), 4, 'stone', 0.6)]);
    const missed: string[] = [];
    for (const deg of [0, 25, -25]) {
      const tick = HERO_DATA.warrior.moveSpeed / 60;
      for (let k = 0; k < 4; k++) {
        const { m, u } = runAt(map, 'warrior', (deg * Math.PI) / 180, 2 + (k / 4) * tick);
        let slowest = Infinity;
        for (let t = 0; t < 50; t++) {
          m.ticks(1);
          if (u.pos.z < FACE + 1.5 && u.pos.z > FACE - 0.5) slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.z));
        }
        if (!(u.grounded && u.pos.z < FACE - 0.5 && slowest > HERO_DATA.warrior.moveSpeed * 0.85)) missed.push(`${deg} ${k}: z ${u.pos.z.toFixed(2)} y ${u.pos.y.toFixed(2)} slowest ${slowest.toFixed(2)}`);
      }
    }
    expect(missed).toEqual([]);
  });

  it('is walked up onto when met at a broad slant, turned the way it rises', () => {
    // Met 55 degrees or more off square, turned up the ramp, the side is lower than a step where the body meets it
    // and higher a little further on, where a feeler for walls the way the keys steer met it. Taken for a wall, it
    // was not tried a step up: the hero ran along beside the ramp at three quarters of a run, never onto it.
    const tilt = Math.tan((15 * Math.PI) / 180);
    const map = field([ramp(v3(-8, 0.3 - 8 * tilt, FACE - 2), v3(8, 0.3 + 8 * tilt, FACE - 2), 4, 'stone', 0.6)]);
    const run = HERO_DATA.warrior.moveSpeed;
    const missed: string[] = [];
    for (const deg of [-45, -55, -65]) {
      for (let k = 0; k < 4; k++) {
        const { m, u } = runAt(map, 'warrior', (deg * Math.PI) / 180, 2 + (k / 4) * (run / 60));
        let slowest = Infinity;
        for (let t = 0; t < 45; t++) {
          m.ticks(1);
          if (t > 8) slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.y, u.vel.z));
        }
        // Up on the ramp, past its side, at a run all the way.
        if (!(u.grounded && u.pos.z < FACE - 0.1 && u.pos.y > 0.3 && slowest > run * 0.95)) missed.push(`${deg} ${k}: z ${u.pos.z.toFixed(2)} y ${u.pos.y.toFixed(2)} slowest ${(slowest / run).toFixed(2)}`);
      }
    }
    expect(missed).toEqual([]);
  });
});

describe('the foot of a slope', () => {
  it('is run onto without a catch in the stride', () => {
    const { m, u } = runAt(field([ramp(v3(0, 0, FACE), v3(0, Math.tan((35 * Math.PI) / 180) * 10, FACE - 10), 4, 'stone', 0.6)]), 'templar', 0, 3);
    const run = HERO_DATA.templar.moveSpeed;
    let slowest = Infinity;
    for (let t = 0; t < 70; t++) {
      m.ticks(1);
      if (u.pos.z < FACE + 1.5) slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.z));
    }
    expect(u.pos.y).toBeGreaterThan(0.5);
    // It used to drop to two thirds of a run for a few ticks.
    expect(slowest).toBeGreaterThan(run * 0.97);
  });
});

/**
 * A landing whose north edge is at the face, and a flight of `n` stairs of this rise and run going down from it to the
 * ground, built of boxes, wide enough to cross at a slant.
 */
const stairsDown = (rise: number, run: number, n = 8): MapDef => {
  const h = rise * n;
  const pieces = [box(v3(0, h / 2, FACE + 8), v3(20, h / 2, 8), 'stone', 'landing')];
  for (let i = 1; i < n; i++) pieces.push(box(v3(0, (h - i * rise) / 2, FACE - (i - 0.5) * run), v3(20, (h - i * rise) / 2, run / 2), 'stone', 'stair'));
  return field(pieces);
};

/** A hero on the landing `back` metres from its edge (measured from where they are headed), running down `yaw` off straight on. */
const runDown = (map: MapDef, h: number, hero: HeroId, yaw: number, back: number): { m: Match; u: Unit } => {
  const m = new Match(map);
  const u = m.add(hero, 0, 0, 0);
  m.place(u, Math.sin(yaw) * back, FACE + Math.cos(yaw) * back, h + 0.02);
  m.face(u, yaw);
  m.ready();
  m.hold(u, { moveZ: 1 });
  return { m, u };
};

describe('a flight of stairs run down', () => {
  it('is run down on the stairs at a run, however steep, met head on or at a slant, wherever in the tick', () => {
    const off: string[] = [];
    for (const [rise, run] of [[0.2, 0.4], [0.25, 0.35], [0.3, 0.35], [0.33, 0.3]] as const) {
      const map = stairsDown(rise, run);
      const h = rise * 8;
      for (const hero of ['warrior', 'rogue', 'druid'] as HeroId[]) {
        const tick = HERO_DATA[hero].moveSpeed / 60;
        for (const deg of [0, 40]) {
          for (let k = 0; k < 4; k++) {
            const { m, u } = runDown(map, h, hero, (deg * Math.PI) / 180, 2 + (k / 4) * tick);
            let air = 0, slowest = Infinity;
            for (let t = 0; t < 120 && u.pos.y > 0.05; t++) {
              m.ticks(1);
              if (u.pos.z > FACE - 0.2) continue;
              if (!u.grounded) air++;
              slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.z));
            }
            // Box-built stairs steeper than about 35 degrees used to throw a hero off them, to come down most of the way below.
            if (air > 0 || u.pos.y > 0.05 || slowest < HERO_DATA[hero].moveSpeed * 0.97) off.push(`${rise}/${run} ${hero} ${deg} ${k}: ${air} ticks off, slowest ${slowest.toFixed(2)}, y ${u.pos.y.toFixed(2)}`);
          }
        }
      }
    }
    expect(off).toEqual([]);
  });

  it('goes down a single stair as high as a step on foot, and off anything higher in a fall', () => {
    const fall = (h: number): number => {
      const { m, u } = runDown(stairsDown(h, 1, 1), h, 'warrior', 0, 2);
      let air = 0;
      for (let t = 0; t < 60; t++) {
        m.ticks(1);
        if (!u.grounded) air++;
      }
      expect(u.pos.y).toBeLessThan(0.05);
      return air;
    };
    expect(fall(0.38)).toBe(0);
    expect(fall(0.5)).toBeGreaterThan(5);
    expect(fall(0.8)).toBeGreaterThan(10);
  });
});

/**
 * Something a hero running north along x = 0 passes at the face, reaching `into` metres in across the right side of
 * their body (radius 0.4): the frame of a doorway 1.2 m wide, a square post 0.4 m wide, or a round pillar 0.6 m across.
 */
const passing = (what: 'door' | 'post' | 'pillar', into: number): MapDef => {
  const edge = 0.4 - into;
  if (what === 'door') return field([box(v3(edge + 2, 1.5, FACE - 0.3), v3(2, 1.5, 0.3), 'stone', 'wall'), box(v3(edge - 1.2 - 2, 1.5, FACE - 0.3), v3(2, 1.5, 0.3), 'stone', 'wall')]);
  if (what === 'post') return field([box(v3(edge + 0.2, 1.5, FACE - 0.2), v3(0.2, 1.5, 0.2), 'wood', 'post')]);
  return field([cylinder(v3(edge + 0.3, 1.5, FACE - 0.3), 1.5, 0.3, 'stone', 'column')]);
};

describe('a corner brushed in passing', () => {
  it('keeps the run: a door frame, a post or a pillar clipped with a shoulder', () => {
    // It used to take a quarter of the run off for a tenth of a second, and more the further in it reached. Met at
    // the very end of a tick's step, it takes the little that was left of that step, and no more.
    const missed: string[] = [];
    for (const what of ['door', 'post', 'pillar'] as const) {
      for (const into of [0.05, 0.1, 0.2]) {
        const map = passing(what, into);
        for (const hero of ['warrior', 'rogue', 'templar'] as HeroId[]) {
          const run = HERO_DATA[hero].moveSpeed;
          for (let k = 0; k < 3; k++) {
            const { m, u } = runAt(map, hero, 0, 3 + (k / 3) * (run / 60));
            let slowest = Infinity;
            for (let t = 0; t < 60; t++) {
              m.ticks(1);
              if (u.pos.z < FACE + 1 && u.pos.z > FACE - 1.5) slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.z));
            }
            // Past it, put aside by no more than it reached in, and at a run all the way.
            if (!(u.pos.z < FACE - 1.5 && u.pos.x < 0 && u.pos.x > -into - 0.05 && slowest > run * 0.93)) missed.push(`${what} ${into} ${hero} ${k}: x ${u.pos.x.toFixed(2)} z ${u.pos.z.toFixed(2)} slowest ${(slowest / run).toFixed(2)}`);
          }
        }
      }
    }
    expect(missed).toEqual([]);
  });

  it('still stops a hero who runs into the wall beside a doorway', () => {
    // The wall reaches in past the middle of the body: that is running into it, not brushing its corner.
    const { m, u } = runAt(passing('door', 0.55), 'warrior', 0, 3);
    m.run(1.5);
    expect(u.pos.z).toBeGreaterThan(FACE);
  });

  it('keeps a hero glancing along a wall at its side, neither pushed off it nor into it', () => {
    // A long wall, met 15 degrees off running along it: the hero runs on along it at their pace.
    const yaw = (15 * Math.PI) / 180;
    const map = field([box(v3(1.4, 1.5, -10), v3(0.5, 1.5, 20), 'stone', 'wall')]);
    const m = new Match(map);
    const u = m.add('warrior', 0, 0, 0);
    m.place(u, 0.4, 6);
    m.face(u, -yaw);
    m.ready();
    m.hold(u, { moveZ: 1 });
    const run = HERO_DATA.warrior.moveSpeed;
    let slowest = Infinity;
    for (let t = 0; t < 90; t++) {
      m.ticks(1);
      if (t > 30) slowest = Math.min(slowest, Math.hypot(u.vel.x, u.vel.z));
    }
    expect(u.pos.x).toBeGreaterThan(0.45);
    expect(u.pos.x).toBeLessThan(0.5);
    expect(slowest).toBeGreaterThan(run * 0.97);
  });
});

/** A crate 3 m wide and 6 m deep whose near face is at z = FACE, `h` high. */
const crate = (h: number): MapDef => field([box(v3(0, h / 2, FACE - 3), v3(1.5, h / 2, 3), 'wood', 'crate')]);

/**
 * A warrior runs at a crate and jumps `off` metres (middle to face) before it. Ticks from the jump until they are a
 * metre in over it.
 */
const jumpOnto = (map: MapDef, off: number, during?: (m: Match, u: Unit, t: number) => void): { m: Match; u: Unit; ticks: number } => {
  const { m, u } = runAt(map, 'warrior', 0, 4);
  let jumpedAt = -1;
  let t = 0;
  for (; t < 240 && u.pos.z > FACE - 1; t++) {
    if (jumpedAt < 0 && u.pos.z - FACE <= off) {
      m.ticks(1, [[u, { buttons: BTN.JUMP }]]);
      jumpedAt = t;
    } else m.ticks(1);
    during?.(m, u, t);
  }
  return { m, u, ticks: t - jumpedAt };
};

describe('a jump at a ledge', () => {
  it('that meets its face goes on over at the pace it came at, once up past the lip', () => {
    const run = HERO_DATA.warrior.moveSpeed;
    let fastest = 0, stopped = false;
    const { u } = jumpOnto(crate(1), 0.8, (_m, u) => {
      const v = Math.hypot(u.vel.x, u.vel.z);
      if (v < 0.5) stopped = true;
      if (stopped && u.pos.y > 1) fastest = Math.max(fastest, v);
    });
    expect(stopped).toBe(true); // It did meet the face.
    expect(u.pos.y).toBeGreaterThan(0.99); // And ended on top.
    // Up past the lip, it has its run back at once: it used to crawl over at what the keys could win back in the air.
    expect(fastest).toBeGreaterThan(run * 0.99);
  });

  it('that steps up onto the top from the fall has its run back too', () => {
    const run = HERO_DATA.warrior.moveSpeed;
    let landed = -1;
    const { u } = jumpOnto(crate(1.4), 1.2, (_m, u, t) => {
      if (landed < 0 && u.grounded && u.pos.y > 1.3) landed = t;
      if (landed >= 0 && t === landed) expect(Math.hypot(u.vel.x, u.vel.z)).toBeGreaterThan(run * 0.99);
    });
    expect(landed).toBeGreaterThan(0);
    expect(u.pos.y).toBeGreaterThan(1.39);
  });

  it('gets onto the top sooner than it used to', () => {
    // Jumped 0.8 m off a 1 m crate, the warrior is a metre in over it 24 ticks after the jump; it used to take 30.
    expect(jumpOnto(crate(1), 0.8).ticks).toBeLessThanOrEqual(25);
  });

  it('that falls back down short of the top keeps nothing', () => {
    // Too high to get onto: the hero meets its face, rises, comes back down, and walks on at an ordinary pace.
    const { m, u } = runAt(crate(3), 'warrior', 0, 4);
    let jumped = false;
    for (let t = 0; t < 90; t++) {
      if (!jumped && u.pos.z - FACE <= 0.8) {
        m.ticks(1, [[u, { buttons: BTN.JUMP }]]);
        jumped = true;
      } else m.ticks(1);
    }
    expect(u.grounded).toBe(true);
    expect(u.pos.y).toBeLessThan(0.1);
    expect(u.hero!.lip).toBeNull();
    // Turned to run along the face, there is no burst of speed from the jump into it.
    m.hold(u, { moveX: 1 });
    let fastest = 0;
    for (let t = 0; t < 30; t++) {
      m.ticks(1);
      fastest = Math.max(fastest, Math.hypot(u.vel.x, u.vel.z));
    }
    expect(fastest).toBeLessThan(HERO_DATA.warrior.moveSpeed + 0.01);
  });

  it('keeps nothing for a hero who lets go of the keys against the face', () => {
    const { m, u } = jumpOnto(crate(1), 0.8, (m, u) => {
      if (Math.hypot(u.vel.x, u.vel.z) < 0.5) m.release(u);
    });
    // Let go, they rise against it standing still, and are put up onto it as they come back past its top.
    expect(u.hero!.lip).toBeNull();
    expect(Math.hypot(u.vel.x, u.vel.z)).toBeLessThan(0.5);
  });

  it('keeps nothing through a knock', () => {
    let knocked = -1;
    let after = 0;
    jumpOnto(crate(1), 0.8, (m, u, t) => {
      const v = Math.hypot(u.vel.x, u.vel.z);
      if (knocked < 0 && v < 0.5 && u.vel.y > 0) {
        knocked = t;
        // Thrown straight up off the face: nothing of the run comes back with the throw, or once it is over.
        m.sim.knock(u, v3(0, 3, 0));
      }
      if (knocked >= 0 && t > knocked && t < knocked + 20 && !u.grounded) after = Math.max(after, v);
    });
    expect(knocked).toBeGreaterThan(0);
    expect(after).toBeLessThan(HERO_DATA.warrior.moveSpeed * 0.5);
  });
});
