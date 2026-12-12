// The view from over the hero's shoulder: where the eye stands, how walls hold it in, and that a shot loosed from
// the hero's own eyes still goes where the crosshair points.

import { beforeAll, describe, expect, it } from 'vitest';
import { BODY, HERO_IDS, TICK_RATE } from '../../sim/data';
import { DEFAULT_MAP, MAPS } from '../../sim/net/arena';
import { MapCollision, initPhysics } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { BTN, type InputCmd, type Unit } from '../../sim/types';
import { type V3, aimDir } from '../../sim/vec';
import { type CrossReach, type CrossWorld, ROLE_FRAME, SHOULDER_VIEW, STOPS_SHORT, type ShoulderImpulse, ShoulderView, type Solid, VIEWS, crossAim, crossReachIn, isView, shotStop, shoulderCmd, turnedMove, viewStep } from './shoulderView';

const S = SHOULDER_VIEW;
const dt = 1 / 60;
const head: V3 = { x: 0, y: BODY.eyeHeight, z: 0 };

/** Boxes of solid stone, each from its low corner to its high one, and the level ground at height 0. */
const world = (boxes: Array<[V3, V3]> = []): Solid => ({
  raycast(origin, dir, max) {
    let best = Infinity;
    const all: Array<[V3, V3]> = [[{ x: -1e3, y: -10, z: -1e3 }, { x: 1e3, y: 0, z: 1e3 }], ...boxes];
    for (const [lo, hi] of all) {
      let near = 0, far = max;
      let hit = true;
      for (const axis of ['x', 'y', 'z'] as const) {
        const o = origin[axis], d = dir[axis];
        if (Math.abs(d) < 1e-9) {
          if (o < lo[axis] || o > hi[axis]) hit = false;
          continue;
        }
        const a = (lo[axis] - o) / d, b = (hi[axis] - o) / d;
        near = Math.max(near, Math.min(a, b));
        far = Math.min(far, Math.max(a, b));
      }
      if (hit && near <= far) best = Math.min(best, near);
    }
    return best <= max ? { distance: best } : null;
  },
});

/** The eye after it has had `seconds` to settle behind a hero looking along `yaw` and `pitch`. */
const settled = (view: ShoulderView, solid: Solid, yaw = 0, pitch = 0, size = 1, seconds = 3): ShoulderView => {
  for (let t = 0; t < seconds; t += dt) view.update(dt, head, yaw, pitch, size, solid);
  return view;
};

const out = (name: (typeof VIEWS)[number]): ShoulderView => {
  const view = new ShoulderView();
  view.view = name;
  return view;
};

describe('the views the wheel steps through', () => {
  it('go out one at a time from the eyes and back, and stop at either end', () => {
    expect(viewStep('eye', 1)).toBe('near');
    expect(viewStep('near', 1)).toBe('mid');
    expect(viewStep('mid', 120)).toBe('far');
    expect(viewStep('far', 1)).toBe('far');
    expect(viewStep('far', -1)).toBe('mid');
    expect(viewStep('near', -3)).toBe('eye');
    expect(viewStep('eye', -1)).toBe('eye');
  });

  it('are farther back each time, and known by name', () => {
    for (let i = 1; i < VIEWS.length; i++) expect(S.back[VIEWS[i]!]).toBeGreaterThan(S.back[VIEWS[i - 1]!]);
    expect(S.back.eye).toBe(0);
    expect(isView('mid')).toBe(true);
    expect(isView('above')).toBe(false);
    expect(isView(2)).toBe(false);
  });
});

describe('where the eye stands', () => {
  it('is in the hero\'s own eyes in the first-person view, with the hands in the picture', () => {
    const view = settled(new ShoulderView(), world());
    expect(view.eye).toEqual(head);
    expect(view.out).toBe(false);
    expect(view.bodyShown).toBe(0);
    expect(view.hands).toBe(true);
  });

  it('is behind, above and to the right of the hero in the open, farther back in each view', () => {
    let last = 0;
    for (const name of ['near', 'mid', 'far'] as const) {
      const view = settled(out(name), world());
      // Looking toward -z: behind is +z, and the hero's right is +x.
      expect(view.eye.z).toBeCloseTo(S.back[name]);
      expect(view.eye.x).toBeCloseTo(S.side);
      expect(view.eye.y).toBeCloseTo(head.y + S.up);
      expect(view.out).toBe(true);
      expect(view.bodyShown).toBe(1);
      expect(view.hands).toBe(false);
      expect(view.eye.z).toBeGreaterThan(last);
      last = view.eye.z;
    }
  });

  it('turns with the hero: behind them whichever way they look', () => {
    // Looking toward -x (a quarter turn to the left): behind is +x, and the right is -z.
    const view = settled(out('mid'), world(), Math.PI / 2);
    expect(view.eye.x).toBeCloseTo(S.back.mid);
    expect(view.eye.z).toBeCloseTo(-S.side);
  });

  it('swings up over the hero as they look down, and stays above the ground as they look up', () => {
    const down = settled(out('mid'), world(), 0, -1.2);
    expect(down.eye.y).toBeGreaterThan(head.y + 2.5);
    const up = settled(out('mid'), world(), 0, 1.2);
    expect(up.eye.y).toBeGreaterThan(S.gap * 0.5);
    expect(up.apart).toBeLessThan(S.back.mid);
  });

  it('rides farther out behind a bear', () => {
    const bear = settled(out('mid'), world(), 0, 0, S.bear);
    expect(bear.eye.z).toBeCloseTo(S.back.mid * S.bear);
    expect(bear.eye.x).toBeCloseTo(S.side * S.bear);
  });

  it('moves out of the eyes and back in a moment, never in a jump', () => {
    const view = new ShoulderView();
    const solid = world();
    view.update(dt, head, 0, 0, 1, solid);
    view.view = 'mid';
    let was = 0;
    for (let t = 0; t < 1.5; t += dt) {
      view.update(dt, head, 0, 0, 1, solid);
      expect(view.apart - was).toBeLessThan(0.5);
      expect(view.apart).toBeGreaterThanOrEqual(was);
      was = view.apart;
    }
    expect(view.apart).toBeGreaterThan(S.back.mid * 0.99);
    // On its way back in, the hands wait until it is nearly home.
    view.view = 'eye';
    view.update(dt, head, 0, 0, 1, solid);
    expect(view.hands).toBe(false);
    settled(view, solid);
    expect(view.out).toBe(false);
    expect(view.hands).toBe(true);
  });

  it('settles at once when asked', () => {
    const view = out('far');
    view.settle();
    view.update(dt, head, 0, 0, 1, world());
    expect(view.eye.z).toBeCloseTo(S.back.far);
    expect(view.eye.x).toBeCloseTo(S.side);
  });
});

describe('walls about the eye', () => {
  it('a wall behind the hero brings the eye in short of it, at once', () => {
    const wall: [V3, V3] = [{ x: -20, y: 0, z: 1.5 }, { x: 20, y: 10, z: 3 }];
    const view = settled(out('far'), world());
    view.update(dt, head, 0, 0, 1, world([wall]));
    expect(view.eye.z).toBeLessThan(1.5 - S.gap * 0.9);
    expect(view.eye.z).toBeGreaterThan(0.8);
  });

  it('comes back out gently once the wall is gone', () => {
    const wall: [V3, V3] = [{ x: -20, y: 0, z: 1.5 }, { x: 20, y: 10, z: 3 }];
    const view = settled(out('far'), world([wall]));
    const held = view.eye.z;
    const open = world();
    view.update(dt, head, 0, 0, 1, open);
    // Not at once: it waits a moment, then eases.
    expect(view.eye.z).toBeCloseTo(held);
    for (let t = 0; t < 0.4; t += dt) view.update(dt, head, 0, 0, 1, open);
    expect(view.eye.z).toBeGreaterThan(held + 0.3);
    expect(view.eye.z).toBeLessThan(S.back.far);
    settled(view, open);
    expect(view.eye.z).toBeCloseTo(S.back.far);
  });

  it('brought in by a wall behind, it keeps more of its place at the hero\'s side, so the hero does not stand on the crosshair', () => {
    const wall: [V3, V3] = [{ x: -20, y: 0, z: 1.5 }, { x: 20, y: 10, z: 3 }];
    const view = settled(out('mid'), world([wall]));
    const share = view.eye.z / S.back.mid;
    expect(share).toBeLessThan(0.45);
    // Well over its share of the way to the side, and no farther than in the open.
    expect(view.eye.x).toBeGreaterThan(S.side * share + 0.2);
    expect(view.eye.x).toBeLessThanOrEqual(S.side);
    // The hero's weapon hand, a forearm to the right of their middle, is still to the left of the crosshair's line.
    expect(view.eye.x).toBeGreaterThan(0.5);
  });

  it('but not into a wall that stands at that side behind the hero', () => {
    const boxes: Array<[V3, V3]> = [
      [{ x: -20, y: 0, z: 1.5 }, { x: 20, y: 10, z: 3 }],
      // Beside the eye, not beside the hero: the hero's own right is open.
      [{ x: 0.5, y: 0, z: 0.6 }, { x: 3, y: 10, z: 3 }],
    ];
    const view = settled(out('mid'), world(boxes));
    expect(view.eye.x).toBeLessThan(0.5 - S.clear * 0.6);
    expect(view.eye.z).toBeLessThan(1.5 - S.gap * 0.9);
  });

  it('moves to that side gently when a wall brings it in, and gives the place up at once', () => {
    const wall: [V3, V3] = [{ x: -20, y: 0, z: 1.5 }, { x: 20, y: 10, z: 3 }];
    const view = settled(out('mid'), world());
    view.update(dt, head, 0, 0, 1, world([wall]));
    const first = view.eye.x;
    // In at once along its line to the hero's head, then aside over a few frames.
    expect(first).toBeLessThan(S.side * 0.5);
    for (let t = 0; t < 1; t += dt) view.update(dt, head, 0, 0, 1, world([wall]));
    const rested = view.eye.x;
    expect(rested).toBeGreaterThan(first + 0.15);
    // A wall come up at that side takes the place back in one frame.
    const side: [V3, V3] = [{ x: 0.5, y: 0, z: 0.6 }, { x: 3, y: 10, z: 3 }];
    view.update(dt, head, 0, 0, 1, world([wall, side]));
    expect(view.eye.x).toBeLessThan(0.5 - S.clear * 0.6);
  });

  it('a wall at the hero\'s right moves the eye in over them and up, not out of the picture', () => {
    const wall: [V3, V3] = [{ x: 0.5, y: 0, z: -20 }, { x: 2, y: 10, z: 20 }];
    const view = settled(out('mid'), world([wall]));
    expect(view.eye.x).toBeLessThan(0.5 - S.clear + 0.01);
    expect(view.eye.x).toBeGreaterThanOrEqual(0);
    expect(view.eye.y).toBeGreaterThan(head.y + S.up + 0.2);
    // And it is still as far back as ever.
    expect(view.eye.z).toBeCloseTo(S.back.mid);
  });

  it('a low roof keeps the eye under it', () => {
    const roof: [V3, V3] = [{ x: -20, y: head.y + 0.3, z: -20 }, { x: 20, y: head.y + 2, z: 20 }];
    const view = settled(out('mid'), world([roof]));
    expect(view.eye.y).toBeLessThan(head.y + 0.3 - S.gap * 0.5);
  });

  it('shut in on every side, the eye is back in the hero\'s head and their body is not drawn', () => {
    const cell: Array<[V3, V3]> = [
      [{ x: -3, y: 0, z: 0.45 }, { x: 3, y: 10, z: 2 }],
      [{ x: 0.45, y: 0, z: -3 }, { x: 2, y: 10, z: 3 }],
    ];
    const view = settled(out('mid'), world(cell));
    expect(view.apart).toBeLessThan(S.fade[1]);
    expect(view.bodyShown).toBe(0);
    // Still the over-the-shoulder view, so the hands stay out of it.
    expect(view.hands).toBe(false);
  });

  it('never stands the eye inside anything, whichever way the hero looks beside a wall', () => {
    const boxes: Array<[V3, V3]> = [
      [{ x: 1.1, y: 0, z: -6 }, { x: 3, y: 4, z: 6 }],
      [{ x: -6, y: 0, z: 2.2 }, { x: 6, y: 4, z: 4 }],
      [{ x: -6, y: 2.6, z: -6 }, { x: 6, y: 4, z: 6 }],
    ];
    const solid = world(boxes);
    const view = out('far');
    for (let step = 0; step < 720; step++) {
      const yaw = (step / 720) * Math.PI * 4, pitch = Math.sin(step / 37) * 1.5;
      view.update(dt, head, yaw, pitch, 1, solid);
      const e = view.eye;
      expect(e.y, `step ${step}`).toBeGreaterThan(0.05);
      for (const [lo, hi] of boxes) {
        const inside = e.x > lo.x && e.x < hi.x && e.y > lo.y && e.y < hi.y && e.z > lo.z && e.z < hi.z;
        expect(inside, `step ${step}`).toBe(false);
      }
    }
  });

  it('looks past a post between the hero and the eye, and past one at the hero\'s side', () => {
    const open = settled(out('mid'), world());
    // A post a hand's breadth across, a good step behind the hero, right on the line to the eye.
    const line = { x: open.eye.x - head.x, z: open.eye.z - head.z };
    const post = (share: number, half = 0.2): [V3, V3] => [
      { x: head.x + line.x * share - half, y: 0, z: head.z + line.z * share - half },
      { x: head.x + line.x * share + half, y: 4, z: head.z + line.z * share + half },
    ];
    const behind = settled(out('mid'), world([post(0.45)]));
    expect(behind.apart).toBeCloseTo(open.apart, 3);
    expect(behind.eye.x).toBeCloseTo(open.eye.x, 3);
    // And one beside their right shoulder does not push the eye in over them.
    const beside = settled(out('mid'), world([[{ x: 0.55, y: 0, z: -0.2 }, { x: 0.95, y: 4, z: 0.2 }]]));
    expect(beside.eye.x).toBeCloseTo(open.eye.x, 3);
    expect(beside.eye.y).toBeCloseTo(open.eye.y, 3);
  });

  it('but not past a post where the eye itself would stand, a pillar, or a wall however thin', () => {
    const open = settled(out('mid'), world());
    const line = { x: open.eye.x - head.x, z: open.eye.z - head.z };
    const block = (share: number, halfWide: number, halfDeep: number): [V3, V3] => [
      { x: head.x + line.x * share - halfWide, y: 0, z: head.z + line.z * share - halfDeep },
      { x: head.x + line.x * share + halfWide, y: 4, z: head.z + line.z * share + halfDeep },
    ];
    // At the eye's own place: the eye stops in front of it, never inside it.
    const atEye = settled(out('mid'), world([block(1, 0.2, 0.2)]));
    expect(atEye.apart).toBeLessThan(open.apart - 0.3);
    // A pillar a stride through.
    const pillar = settled(out('mid'), world([block(0.45, 0.5, 0.5)]));
    expect(pillar.apart).toBeLessThan(open.apart * 0.45);
    // A wall a hand thick and six strides long.
    const thinWall = settled(out('mid'), world([block(0.45, 3, 0.1)]));
    expect(thinWall.apart).toBeLessThan(open.apart * 0.45);
  });

  it('gives the same place for the tick as it drew', () => {
    const view = settled(out('mid'), world([[{ x: -20, y: 0, z: 2 }, { x: 20, y: 10, z: 3 }]]), 0.7, -0.3);
    const at = view.at(head, 0.7, -0.3, { x: 0, y: 0, z: 0 });
    expect(at.x).toBeCloseTo(view.eye.x);
    expect(at.y).toBeCloseTo(view.eye.y);
    expect(at.z).toBeCloseTo(view.eye.z);
  });
});

describe('aiming through the crosshair', () => {
  /** The crosshair rests on a wall across the way at z = `-far`. */
  const wallAt = (far: number, body = false): CrossReach => (from, dir) => ({ distance: dir.z < 0 ? (-far - from.z) / dir.z : S.farthest, body });
  const open: CrossReach = (_from, _dir, far) => ({ distance: far, body: false });

  it('leaves the aim alone when the eye is in the hero\'s head', () => {
    expect(crossAim(head, head, 0.4, -0.2, 1, wallAt(10))).toEqual({ yaw: 0.4, pitch: -0.2 });
  });

  it('turns the hero to look at what the crosshair rests on', () => {
    const view = settled(out('mid'), world());
    for (const far of [4, 10, 30]) {
      const at = { x: 0, y: 0, z: 0 };
      const aim = crossAim(view.eye, head, 0, 0, 1, wallAt(far), at);
      // The crosshair's place is straight ahead of the eye, on the wall.
      expect(at.z).toBeCloseTo(-far);
      expect(at.x).toBeCloseTo(view.eye.x);
      expect(at.y).toBeCloseTo(view.eye.y);
      // And a line from the hero's own eyes along the new aim passes through it.
      const dir = aimDir(aim.yaw, aim.pitch);
      const k = (at.z - head.z) / dir.z;
      expect(head.x + dir.x * k).toBeCloseTo(at.x, 4);
      expect(head.y + dir.y * k).toBeCloseTo(at.y, 4);
      // To the right is a smaller yaw, and it is a small turn.
      expect(aim.yaw).toBeLessThan(0);
      expect(Math.abs(aim.yaw)).toBeLessThan(S.mostTurn);
    }
  });

  it('aims nearly as the picture looks when the crosshair rests on nothing', () => {
    const view = settled(out('mid'), world());
    const aim = crossAim(view.eye, head, 0, 0, 1, open);
    // No more than the eye's step to the side is seen from as far off as the crosshair reaches: under a degree.
    expect(Math.abs(aim.yaw)).toBeLessThan(0.015);
    expect(Math.abs(aim.pitch)).toBeLessThan(0.015);
  });

  it('never takes the crosshair to rest nearer than a few steps ahead, so a wall at the hero\'s nose does not spin them', () => {
    const view = settled(out('mid'), world());
    const at = { x: 0, y: 0, z: 0 };
    const aim = crossAim(view.eye, head, 0, 0, 1, wallAt(0.4), at);
    expect(at.z).toBeCloseTo(-S.nearest);
    expect(Math.abs(aim.yaw)).toBeLessThan(0.3);
  });

  it('rests nearer on a foe at arm\'s length, and turns the hero farther to face them', () => {
    const view = settled(out('mid'), world());
    const at = { x: 0, y: 0, z: 0 };
    const aim = crossAim(view.eye, head, 0, 0, 1, wallAt(1.8, true), at);
    expect(at.z).toBeCloseTo(-1.8);
    // The hero looks straight at the place: a shot from their eyes goes through it.
    const dir = aimDir(aim.yaw, aim.pitch);
    const along = (at.z - head.z) / dir.z;
    expect(head.x + dir.x * along).toBeCloseTo(at.x, 4);
    expect(head.y + dir.y * along).toBeCloseTo(at.y, 4);
    expect(Math.abs(aim.yaw)).toBeGreaterThan(S.mostTurn);
    // But never nearer than the least, nor turned past the most.
    const close = crossAim(view.eye, head, 0, 0, 1, wallAt(0.5, true), at);
    expect(at.z).toBeCloseTo(-S.nearestBody);
    expect(Math.abs(close.yaw)).toBeLessThanOrEqual(S.mostTurnBody);
  });

  it('does not count what stands between the eye and the hero', () => {
    const view = settled(out('mid'), world());
    const asked: V3[] = [];
    crossAim(view.eye, head, 0, 0, 1, (from, _dir, far) => {
      asked.push({ ...from });
      return { distance: far, body: false };
    });
    // The line of sight is looked along from level with the hero, not from the eye behind them.
    expect(asked).toHaveLength(1);
    expect(asked[0]!.z).toBeCloseTo(head.z);
  });

  it('never turns the hero far from the picture, even looking straight down at their own feet', () => {
    const view = settled(out('mid'), world(), 0, -1.5);
    const ground: CrossReach = (from, dir) => ({ distance: dir.y < 0 ? -from.y / dir.y : S.farthest, body: false });
    const aim = crossAim(view.eye, head, 0, -1.5, 1, ground);
    expect(Math.abs(aim.yaw)).toBeLessThanOrEqual(S.mostTurn + 1e-9);
    expect(Math.abs(aim.pitch + 1.5)).toBeLessThanOrEqual(S.mostTurn + 1e-9);
  });
});

describe('the keys held, with the hero turned to aim', () => {
  /** The level way the rules walk a hero who faces `yaw` with keys (x, z) held: see Sim.stepHero. */
  const walked = (yaw: number, x: number, z: number): [number, number] => [x * Math.cos(yaw) - z * Math.sin(yaw), -x * Math.sin(yaw) - z * Math.cos(yaw)];

  it('still walk the way the picture looks', () => {
    for (const [x, z] of [[0, 1], [1, 0], [-1, 0], [0, -1], [0.3, 0.6]] as const) {
      for (const turn of [0.2, -0.3, 0.05]) {
        const yaw = 1.1;
        const want = walked(yaw, x, z);
        const move = turnedMove(x, z, turn);
        const got = walked(yaw + turn, move.x, move.z);
        expect(got[0]).toBeCloseTo(want[0]);
        expect(got[1]).toBeCloseTo(want[1]);
      }
    }
  });

  it('are no longer than a full lean, so turning them loses nothing to the rules\' own limits', () => {
    const move = turnedMove(1, 1, 0.3);
    expect(Math.hypot(move.x, move.z)).toBeCloseTo(1);
    expect(Math.abs(move.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(move.z)).toBeLessThanOrEqual(1);
    // The same way a hero not turned would go with both keys held.
    const want = Math.atan2(1, 1);
    const yaw = 0.5;
    const got = walked(yaw + 0.3, move.x, move.z), plain = walked(yaw, 1, 1);
    expect(Math.atan2(got[0], got[1])).toBeCloseTo(Math.atan2(plain[0], plain[1]));
    expect(want).toBeGreaterThan(0);
  });

  it('are left as they are with no turn, or none held', () => {
    expect(turnedMove(1, 1, 0)).toEqual({ x: 1, z: 1 });
    expect(turnedMove(0, 0, 0.3)).toEqual({ x: 0, z: 0 });
  });
});

describe('a shot that stops short of the crosshair', () => {
  /** A match of nothing but stone: the level ground and these boxes. */
  const stone = (boxes: Array<[V3, V3]>): CrossWorld => {
    const solid = world(boxes);
    return {
      units: [],
      shotReach: (_team, origin, dir, range) => ({ distance: solid.raycast(origin, dir, range)?.distance ?? range, wall: null, barrier: null }),
      isEnemy: () => false,
      isPhased: () => false,
      isStealthed: () => false,
    };
  };
  const me = { pos: { x: 0, y: 0, z: 0 }, team: 0 } as Unit;
  // A wall a step ahead of the hero that ends just to their right: the eye over their shoulder sees past its end.
  const wall: [V3, V3] = [{ x: -5, y: 0, z: -1.4 }, { x: 0.4, y: 3, z: -1 }];

  it('is found where the hero\'s own line to the place the crosshair rests on meets what is in the way', () => {
    const rests = { x: 0.75, y: 1.6, z: -20 };
    const at = { x: 0, y: 0, z: 0 };
    expect(shotStop(stone([wall]), me, rests, at)).toBe(at);
    expect(at.z).toBeCloseTo(-1, 2);
    expect(at.y).toBeCloseTo(BODY.eyeHeight, 1);
    expect(Math.abs(at.x)).toBeLessThan(0.1);
  });

  it('is nowhere when the way is clear, or when the crosshair rests on the very thing the shot strikes', () => {
    const at = { x: 0, y: 0, z: 0 };
    expect(shotStop(stone([]), me, { x: 0.75, y: 1.6, z: -20 }, at)).toBeNull();
    // The crosshair on the wall's own face: the shot goes there.
    expect(shotStop(stone([wall]), me, { x: 0.2, y: 1.4, z: -1 }, at)).toBeNull();
    // And on the ground a little way off, which the hero sees as well as the eye does.
    expect(shotStop(stone([]), me, { x: 0.75, y: 0, z: -6 }, at)).toBeNull();
    // A place at the hero's own nose is no shot at all.
    expect(shotStop(stone([wall]), me, { x: 0, y: BODY.eyeHeight, z: -STOPS_SHORT / 2 }, at)).toBeNull();
  });
});

describe('a shot in a real match', () => {
  let collision: MapCollision;
  beforeAll(async () => {
    await initPhysics();
    collision = new MapCollision(MAPS[DEFAULT_MAP]!);
  });

  /**
   * A pyromancer with the eye over her shoulder, looking down by `tilt` radians, and a foe standing where her
   * crosshair then rests on a chest. Fires once and says how far off the foe stood and how much it was hurt: with
   * the aim taken through the crosshair, or as the picture looks.
   */
  const shot = (tilt: number, through: boolean): { far: number; hurt: number } => {
    const map = MAPS[DEFAULT_MAP]!;
    const sim = new Sim(collision, map, { practice: false });
    const me = sim.addHero('pyromancer', 0, 0);
    const foe = sim.addHero('warrior', 1, 0);
    const yaw = me.yaw, pitch = -tilt;
    const eyes = sim.eye(me);
    const view = new ShoulderView();
    view.view = 'mid';
    view.settle();
    view.update(dt, eyes, yaw, pitch, 1, collision);
    // The foe stands where the picture's line of sight comes down to the height of a chest.
    const dir = aimDir(yaw, pitch);
    const along = (view.eye.y - (me.pos.y + 1.1)) / -dir.y;
    foe.pos = { x: view.eye.x + dir.x * along, y: me.pos.y, z: view.eye.z + dir.z * along };
    foe.prevPos = { ...foe.pos };
    const far = Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z);
    let hurt = 0;
    for (let t = 0; t < TICK_RATE * 1.5; t++) {
      const held: InputCmd = { moveX: 0, moveZ: 0, yaw, pitch, buttons: t < 2 ? BTN.FIRE : 0 };
      // As main.ts hands the rules each tick's input.
      const cmd = through ? shoulderCmd(held, view, sim, me, 1) : held;
      sim.step(new Map<number, InputCmd>([[me.id, cmd]]));
      for (const ev of sim.events.splice(0)) if (ev.type === 'damage' && ev.target === foe.id && ev.source === me.id) hurt += ev.amount;
    }
    return { far, hurt };
  };

  it('lands on the foe under the crosshair, near and far, which a shot aimed as the picture looks would miss', () => {
    const fars: number[] = [];
    for (const tilt of [0.2, 0.09, 0.045]) {
      const { far, hurt } = shot(tilt, true);
      expect(hurt, `at ${far.toFixed(1)} m`).toBeGreaterThan(0);
      fars.push(far);
    }
    // Tried from a few steps off to well across the yard.
    expect(fars[0]).toBeLessThan(5);
    expect(fars[2]).toBeGreaterThan(15);
    // The hero's own eyes are a good step to the left of the eye over her shoulder, and lower: aimed as the picture
    // looks, the bolt goes into the ground short of the foe, or passes them by.
    expect(shot(0.09, false).hurt).toBe(0);
  });

  it('rests the crosshair on an enemy in plain sight, and looks past a friend, a hidden enemy and one who cannot be struck', () => {
    const map = MAPS[DEFAULT_MAP]!;
    const sim = new Sim(collision, map, { practice: false });
    const me = sim.addHero('cleric', 0, 0);
    const friend = sim.addHero('warrior', 0, 1);
    const foe = sim.addHero('rogue', 1, 0);
    const from = sim.eye(me), dir = aimDir(me.yaw, 0);
    const stand = (u: typeof me, far: number): void => {
      u.pos = { x: me.pos.x + dir.x * far, y: me.pos.y, z: me.pos.z + dir.z * far };
      u.prevPos = { ...u.pos };
    };
    stand(friend, 4);
    stand(foe, 9);
    const reach = crossReachIn(sim, me);
    // Past the friend at four metres, onto the foe at nine.
    // On the middle of them, not their skin: a hero aiming there from one side aims at the middle of the foe too.
    expect(reach(from, dir, S.farthest)).toEqual({ distance: expect.closeTo(9, 5), body: true });
    // From above, on the crown of their head, the line of sight is never nearer their middle than where it goes in.
    const above = { x: foe.pos.x, y: foe.pos.y + 6, z: foe.pos.z + 0.1 };
    expect(reach(above, { x: 0, y: -1, z: 0 }, S.farthest).distance).toBeCloseTo(6 - foe.height, 1);
    // Hidden, the foe is looked past, as the player looks past them: the crosshair rests on the yard's far wall.
    const open = sim.shotReach(me.team, from, dir, S.farthest).distance;
    expect(open).toBeGreaterThan(12);
    sim.addEffect(foe, 'stealth', foe, 'shroud', 60);
    expect(reach(from, dir, S.farthest)).toEqual({ distance: expect.closeTo(open, 5), body: false });
    foe.effects.length = 0;
    sim.addEffect(foe, 'phased', foe, 'mistform', 60);
    expect(reach(from, dir, S.farthest)).toEqual({ distance: expect.closeTo(open, 5), body: false });
    foe.effects.length = 0;
    foe.alive = false;
    expect(reach(from, dir, S.farthest)).toEqual({ distance: expect.closeTo(open, 5), body: false });
  });

  it('turns every hero toward the foe under the crosshair by no more than the eye stands aside', () => {
    const map = MAPS[DEFAULT_MAP]!;
    for (const hero of HERO_IDS) {
      const sim = new Sim(collision, map, { practice: false });
      const me = sim.addHero(hero, 0, 0);
      const eyes = sim.eye(me);
      const view = new ShoulderView();
      view.view = 'far';
      view.settle();
      view.update(dt, eyes, me.yaw, 0, hero === 'druid' ? S.bear : 1, collision);
      const aim = shoulderCmd({ moveX: 0, moveZ: 1, yaw: me.yaw, pitch: 0, buttons: 0 }, view, sim, me, 1);
      expect(Math.abs(aim.yaw - me.yaw), hero).toBeLessThanOrEqual(S.mostTurn);
      expect(Math.abs(aim.pitch), hero).toBeLessThanOrEqual(S.mostTurn);
      // And still walks straight ahead as the picture has it: the keys are turned back by as much as the hero is turned.
      const way = Math.atan2(aim.moveX, aim.moveZ);
      expect(way, hero).toBeCloseTo(aim.yaw - me.yaw, 5);
    }
  });
});

describe('dynamic over-the-shoulder framing and corner recovery', () => {
  it('pulls back, tightens in, drops into heroic low-angle, and drives FOV via critically damped ShoulderImpulse with zero overshoot', () => {
    const open = world();
    const view = out('mid');
    view.settle();
    view.update(dt, head, 0, 0, 1, open);
    const baseZ = view.eye.z;
    const baseY = view.eye.y;

    const dashUlt: ShoulderImpulse = { back: 0.65, side: 0.12, up: -0.14, fov: 5.5 };
    let peakZ = baseZ;
    let peakFov = 0;
    for (let i = 0; i < 120; i++) {
      view.update(dt, head, 0, 0, 1, open, dashUlt);
      peakZ = Math.max(peakZ, view.eye.z);
      peakFov = Math.max(peakFov, view.fov);
    }
    // Zero overshoot past target, and settles cleanly on target.
    expect(peakZ).toBeLessThanOrEqual(baseZ + dashUlt.back + 1e-4);
    expect(peakFov).toBeLessThanOrEqual(dashUlt.fov + 1e-4);
    expect(view.eye.z).toBeCloseTo(baseZ + dashUlt.back, 3);
    expect(view.eye.y).toBeCloseTo(baseY + dashUlt.up, 3);
    expect(view.fov).toBeCloseTo(dashUlt.fov, 2);

    // Aiming tighten pulls closer in.
    const aimTight: ShoulderImpulse = { back: -0.45, side: 0.08, up: -0.04, fov: 0 };
    for (let i = 0; i < 120; i++) view.update(dt, head, 0, 0, 1, open, aimTight);
    expect(view.eye.z).toBeCloseTo(baseZ + aimTight.back, 3);

    // Returning to zero settles cleanly back to baseline.
    const zero: ShoulderImpulse = { back: 0, side: 0, up: 0, fov: 0 };
    for (let i = 0; i < 120; i++) view.update(dt, head, 0, 0, 1, open, zero);
    expect(view.eye.z).toBeCloseTo(baseZ, 3);
    expect(view.eye.y).toBeCloseTo(baseY, 3);
    expect(view.fov).toBeCloseTo(0, 3);
  });

  it('gives Bulwarks wider clearance and Prowlers tighter framing via ROLE_FRAME', () => {
    expect(ROLE_FRAME.bulwark.back).toBeGreaterThan(ROLE_FRAME.striker.back);
    expect(ROLE_FRAME.bulwark.side).toBeGreaterThan(ROLE_FRAME.striker.side);
    expect(ROLE_FRAME.bulwark.up).toBeGreaterThan(ROLE_FRAME.striker.up);
    expect(ROLE_FRAME.prowler.back).toBeLessThan(ROLE_FRAME.striker.back);
    expect(ROLE_FRAME.prowler.side).toBeLessThan(ROLE_FRAME.striker.side);
    expect(ROLE_FRAME.mender).toEqual(ROLE_FRAME.striker);
  });

  it('holds briefly on doorway corners to eliminate micro-stutter while snapping inward on walls immediately', () => {
    const open = world();
    const wall: [V3, V3] = [{ x: 0.5, y: 0, z: -20 }, { x: 2, y: 10, z: 20 }];
    const pinched = world([wall]);
    const view = settled(out('mid'), open);

    // Wall appears at right shoulder: snaps inward in 1 frame.
    view.update(dt, head, 0, 0, 1, pinched);
    const snappedX = view.eye.x;
    expect(snappedX).toBeLessThan(0.5 - S.clear + 0.01);

    // Brief 3-frame doorway gap (< sideHold = 0.08s): holds steady without popping outward.
    for (let i = 0; i < 3; i++) view.update(dt, head, 0, 0, 1, open);
    expect(view.eye.x).toBeCloseTo(snappedX, 5);

    // After sustained clearance past sideHold, eases back smoothly to full shoulder width.
    for (let i = 0; i < 90; i++) view.update(dt, head, 0, 0, 1, open);
    expect(view.eye.x).toBeCloseTo(S.side, 2);
  });

  it('snaps downward under a low lintel immediately and eases smoothly back up on exit', () => {
    const open = world();
    const lowRoof: [V3, V3] = [{ x: -20, y: head.y + 0.25, z: -20 }, { x: 20, y: head.y + 2, z: 20 }];
    const under = world([lowRoof]);
    const view = settled(out('mid'), open);
    const openY = view.eye.y;

    // Entering under the low lintel snaps downward immediately with zero ceiling clip.
    view.update(dt, head, 0, 0, 1, under);
    const duckedY = view.eye.y;
    expect(duckedY).toBeLessThan(head.y + 0.25 - S.gap * 0.5);

    // Exiting back into open air eases upward smoothly instead of popping in 1 frame.
    view.update(dt, head, 0, 0, 1, open);
    expect(view.eye.y).toBeGreaterThan(duckedY);
    expect(view.eye.y).toBeLessThan(openY - 0.1);
    for (let i = 0; i < 90; i++) view.update(dt, head, 0, 0, 1, open);
    expect(view.eye.y).toBeCloseTo(openY, 2);
  });

  it('keeps at() in exact parity with eye while ShoulderImpulse is transitioning and settled', () => {
    const open = world();
    const view = settled(out('mid'), open, 0.55, -0.2);
    const imp: ShoulderImpulse = { back: 0.5, side: 0.2, up: -0.1, fov: 4 };
    const outPos: V3 = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 90; i++) {
      view.update(dt, head, 0.55, -0.2, 1, open, imp);
      view.at(head, 0.55, -0.2, outPos);
      expect(outPos.x).toBeCloseTo(view.eye.x, 5);
      expect(outPos.y).toBeCloseTo(view.eye.y, 5);
      expect(outPos.z).toBeCloseTo(view.eye.z, 5);
    }
  });

  it('ignores ShoulderImpulse completely in first-person eye view', () => {
    const open = world();
    const view = new ShoulderView();
    const imp: ShoulderImpulse = { back: 0.6, side: 0.2, up: -0.15, fov: 6 };
    for (let i = 0; i < 30; i++) view.update(dt, head, 0.3, -0.1, 1, open, imp);
    expect(view.eye).toEqual(head);
    expect(view.fov).toBe(0);
    expect(view.out).toBe(false);
  });

  it('stays finite and recovers cleanly when given NaN or negative dt or non-finite impulse components', () => {
    const open = world();
    const view = settled(out('mid'), open);
    const badImpulse: ShoulderImpulse = {
      back: Number.NaN,
      side: Number.POSITIVE_INFINITY,
      up: Number.NEGATIVE_INFINITY,
      fov: Number.NaN,
    };
    view.update(Number.NaN, head, 0, 0, 1, open, badImpulse);
    view.update(-0.5, head, 0, 0, 1, open, badImpulse);
    expect(Number.isFinite(view.eye.x)).toBe(true);
    expect(Number.isFinite(view.eye.y)).toBe(true);
    expect(Number.isFinite(view.eye.z)).toBe(true);
    expect(Number.isFinite(view.apart)).toBe(true);
    expect(Number.isFinite(view.fov)).toBe(true);
    view.update(dt, head, 0, 0, 1, open);
    expect(Number.isFinite(view.eye.z)).toBe(true);
    expect(view.eye.z).toBeGreaterThan(2);
  });

  it('keeps shoulder tucked past a doorway pillar until the camera arm clears it, without single-tick snaps', () => {
    // Pillar standing along the hero's right (x in [0.6, 2.4], z in [-1.4, 0.4]), like the Proving Yard west arch.
    const pillar: [V3, V3] = [{ x: 0.6, y: 0, z: -1.4 }, { x: 2.4, y: 4, z: 0.4 }];
    const solid = world([pillar]);
    const view = out('mid');
    view.settle();
    const walkHead: V3 = { x: 0, y: BODY.eyeHeight, z: 0 };
    for (let i = 0; i < 20; i++) view.update(dt, walkHead, 0, 0, 1, solid);
    let prevX = view.eye.x, prevY = view.eye.y, prevZ = view.eye.z;
    let maxStep = 0;
    for (let i = 0; i < 120; i++) {
      walkHead.z -= 6.4 * dt;
      view.update(dt, walkHead, 0, 0, 1, solid);
      // Camera never clips into the pillar face.
      if (view.eye.z >= -1.4 && view.eye.z <= 0.4) expect(view.eye.x).toBeLessThan(0.6);
      const step = Math.hypot(view.eye.x - prevX, view.eye.y - prevY, view.eye.z - prevZ);
      if (step > maxStep) maxStep = step;
      prevX = view.eye.x;
      prevY = view.eye.y;
      prevZ = view.eye.z;
    }
    expect(maxStep).toBeLessThan(0.25);
    // Once well past the pillar, shoulder recovers smoothly to full offset.
    expect(view.eye.x).toBeCloseTo(S.side, 2);
  });
});
