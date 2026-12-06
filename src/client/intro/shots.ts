// Where the camera goes in the few seconds before a match: the shots of the match's opening, worked out from the
// map and the player's own team as they stand at their gate. Nothing here touches the rules or the screen; main.ts
// asks where the camera is at each moment (`shotAt`) and stands it there.
//
// The opening is one unbroken move in three parts:
//  - the sweep: high over the far half of the map, looking toward the player's own end, then over the middle and
//    the gate's wall, and down into the yard in front of the team;
//  - the line-up: low in front of the player, the rest of the row standing beside them as both teams are named,
//    and then round the player to stand over their shoulder;
//  - the dive: into the player's own eye, turning to look where they look as play begins.
//
// Each map's sweep is set by hand from pictures, for team 0, whose gate is in the south (+z). Every match map is
// the mirror image of itself across the middle line (z = 0), so team 1's sweep is the same one mirrored. The
// line-up is worked out from where the team stands and what stands round them, so it suits any map.

import type { V3 } from '../../sim/vec';

/** Where the camera stands, what it looks at, and its upright field of view in degrees. */
export interface Key {
  eye: V3;
  look: V3;
  fov: number;
}

/** The camera's way through an opening: the sweep's keys, and the line-up's. */
export interface Plan {
  /** The sweep, from its first key to the one before the line-up. */
  sweep: readonly Key[];
  /** The line-up, from the shot of the team the sweep comes down to, round the player to over their shoulder, where the dive starts. */
  line: readonly Key[];
}

/** Seconds each part of the opening takes. */
export const TIMES = { sweep: 3.9, line: 3.7, dive: 0.75 } as const;
/** Seconds the whole opening takes. */
export const INTRO_LENGTH = TIMES.sweep + TIMES.line + TIMES.dive;

/** Where a hero of the team stands at their gate, and which way they face (yaw 0 looks north, -z). */
export interface Standing {
  pos: V3;
  yaw: number;
}

const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
const key = (eye: readonly [number, number, number], look: readonly [number, number, number], fov: number): Key => ({ eye: v(...eye), look: v(...look), fov });

/**
 * Each map's sweep for team 0, by the map's id; `yard` is the Proving Yard's skirmish. Each was set from pictures:
 * the far half seen first, from high on one side, then the middle, and then high over the team's own gate wall,
 * from where the camera comes down into the yard in front of them.
 */
export const SWEEPS: Readonly<Record<string, readonly Key[]>> = {
  harrowmill: [
    key([16, 24, -34], [-2, 1, 4], 52),
    key([-12, 19, 14], [0, 2, 40], 50),
    key([-7, 14, 45], [0, 0.5, 54.5], 52),
  ],
  bellgarth: [
    key([14, 26, -36], [-2, 6, 2], 52),
    key([-11, 21, 16], [0, 3, 44], 50),
    key([-7, 16, 49], [0, 0.5, 58.5], 52),
  ],
  vowbridge: [
    key([12, 26, -36], [-2, 8, 4], 52),
    key([-9, 22, 18], [0, 8, 46], 50),
    key([-7, 24, 51], [0, 8.5, 60.5], 52),
  ],
  fanewood: [
    key([16, 24, -34], [-2, 1, 4], 52),
    key([-12, 19, 14], [0, 2, 42], 50),
    key([-7, 14, 47], [0, 0.5, 56.5], 52),
  ],
  hewnhollow: [
    key([16, 22, -34], [-2, -2, 4], 52),
    key([-12, 18, 14], [0, 0, 42], 50),
    key([-7, 14, 47], [0, 0.5, 56.5], 52),
  ],
  yard: [
    key([14, 16, -30], [0, 1, -4], 52),
    key([-10, 13, 6], [0, 1, 20], 50),
  ],
};

/** The same key seen from the other end of a mirrored map. */
const mirror = (k: Key): Key => ({ eye: v(k.eye.x, k.eye.y, -k.eye.z), look: v(k.look.x, k.look.y, -k.look.z), fov: k.fov });

/** How far a line from a point goes before something solid stops it, or null if nothing does within `max`. */
export type Sight = (from: V3, dir: V3, max: number) => number | null;

/** The line-up's shots: the upright field of view, the camera's height in front of the player, and over their shoulder. */
const LINE = {
  fov: 50,
  /** Height of the camera over the player's feet in front of them: a little below their eyes, looking up at the team. */
  low: 1.35,
  /** Over the shoulder at the end: how far behind, how far to the side, how high. */
  behind: 3.4,
  aside: 0.9,
  high: 2.45,
  /** Of the way from the middle of the picture to its bottom edge, where the player's feet stand in front of them, clear of the portraits. */
  feet: 0.2,
} as const;

/**
 * A point for a camera at `eye` to look at, looking along the ground toward `toward` (from the eye), so that `at`
 * comes out `below` of the way from the middle of the picture to its bottom edge, with an upright field of view
 * of `fov` degrees.
 */
const aimAlong = (eye: V3, toward: { x: number; z: number }, at: V3, below: number, fov: number): V3 => {
  const flat = Math.hypot(toward.x, toward.z) || 1;
  const reach = Math.hypot(at.x - eye.x, at.z - eye.z) || 1;
  const down = Math.atan2(eye.y - at.y, reach) - Math.atan(below * Math.tan((fov * Math.PI) / 360));
  return v(eye.x + (toward.x / flat) * 10, eye.y - Math.tan(down) * 10, eye.z + (toward.z / flat) * 10);
};

/** An angle brought within half a turn either way. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** How many steps the line-up's way round the player is set in. */
const SWING_STEPS = 5;

/**
 * The line-up's shots for a team standing as `row` says, the player at `me`, on a screen `aspect` times as wide as
 * it is tall: in front of the player, low, with as many of the team in the picture beside them as can be seen, and
 * then round the player on the side the camera stands, to over their shoulder looking out toward the gate. `sight`
 * keeps every shot in the open and in sight of the team.
 */
export const lineShots = (row: readonly Standing[], me: Standing, aspect: number, sight: Sight = () => null): Key[] => {
  // The way the player looks along the ground, and their right hand.
  const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  const at = (s: Standing, h: number): V3 => v(s.pos.x, s.pos.y + h, s.pos.z);
  const clear = (a: V3, b: V3, short = 0): boolean => {
    const d = v(b.x - a.x, b.y - a.y, b.z - a.z);
    const len = Math.hypot(d.x, d.y, d.z);
    return len <= short + 1e-6 || sight(a, v(d.x / len, d.y / len, d.z / len), len - short) === null;
  };
  /** A place `d` out from the player at `angle` from the way they look, toward their right. */
  const around = (angle: number, d: number, h: number): V3 =>
    v(me.pos.x + (fx * Math.cos(angle) + rx * Math.sin(angle)) * d, me.pos.y + h, me.pos.z + (fz * Math.cos(angle) + rz * Math.sin(angle)) * d);
  const others = row.filter((s) => s !== me && Math.hypot(s.pos.x - me.pos.x, s.pos.z - me.pos.z) > 0.1);
  // Which hand the rest of the team stands on.
  let lean = 0;
  for (const s of others) lean += (s.pos.x - me.pos.x) * rx + (s.pos.z - me.pos.z) * rz;
  const side = Math.abs(lean) < 1 ? 1 : Math.sign(lean);
  /** True if a camera at `p` stands clear of the team's heroes. */
  const roomy = (p: V3): boolean => others.every((s) => Math.hypot(s.pos.x - p.x, s.pos.z - p.z) > 1.4);

  const shoulderAngle = side * (Math.PI - Math.atan2(LINE.aside, LINE.behind));
  const shoulderReach = Math.hypot(LINE.aside, LINE.behind);
  const ahead = v(me.pos.x + fx * 12, me.pos.y + 0.6, me.pos.z + fz * 12);
  const chest = at(me, 1.3);

  /**
   * The way round the player from a place in front of them at `angle` and `d` out, on its own hand, to the shoulder
   * on the team's side: the short way if that is the same hand, else round behind them. Each step stands only as far
   * out as is clear of walls and the team, and no step comes in or goes out much more than the one before, so the
   * camera does not lurch; `strain` is how far in all it is kept from where it would go.
   */
  const swing = (angle: number, d: number, frontLook: V3): { keys: Key[]; strain: number } => {
    const hand = Math.sign(angle) || 1;
    const end = hand === side ? shoulderAngle : shoulderAngle - side * 2 * Math.PI;
    const steps: Array<{ angle: number; h: number; d: number; q: number }> = [];
    let strain = 0;
    for (let i = 1; i <= SWING_STEPS; i++) {
      const q = i / SWING_STEPS;
      const a = angle + (end - angle) * q;
      const h = LINE.low + (LINE.high - LINE.low) * q + 0.35 * Math.sin(Math.PI * q);
      const want = d + (shoulderReach - d) * q;
      // As far out as is clear at this step's angle and either side of it toward the steps before and after,
      // since the camera's way between them bends.
      let reach = want;
      const from = at(me, h);
      const span = (end - angle) / SWING_STEPS;
      for (let k = -4; k <= 4; k++) {
        const out = around(a + (span * k) / 4, 1, h);
        const hit = sight(from, v(out.x - from.x, 0, out.z - from.z), want + 0.6);
        if (hit !== null) reach = Math.min(reach, hit - 0.6);
      }
      while (reach > 1.6 && !roomy(around(a, reach, h))) reach -= 0.2;
      steps.push({ angle: a, h, d: Math.max(1.6, reach), q });
    }
    // No step more than a metre nearer or further than the one before it, from the shot in front on.
    for (let pass = 0; pass < SWING_STEPS; pass++) {
      for (let i = 0; i < steps.length; i++) {
        const before = i === 0 ? d : steps[i - 1]!.d;
        const after = steps[i + 1]?.d ?? Infinity;
        steps[i]!.d = Math.min(steps[i]!.d, before + 1, after + 1);
      }
    }
    const keys = steps.map(({ angle: a, h, d: reach, q }) => {
      strain += Math.abs(reach - (d + (shoulderReach - d) * q));
      // The camera looks from the team to the player as it goes round, and then out past them to the gate.
      const look = q < 0.5 ? mix(frontLook, chest, smooth(q * 2)) : mix(chest, ahead, smooth(q * 2 - 1));
      return { eye: around(a, reach, h), look, fov: LINE.fov + (48 - LINE.fov) * q };
    });
    return { keys, strain };
  };

  // In front of the player: of a few places at either hand, the one with the most of the team in the picture,
  // and among those the one nearest to three quarters on at a middling distance, away from the team, with an
  // easy way round.
  const tanV = Math.tan((LINE.fov * Math.PI) / 360);
  const halfAcross = Math.atan(tanV * aspect);
  const fits = 2 * (halfAcross - 0.12);
  let best: { keys: Key[]; score: number } | null = null;
  for (const hand of [-side, side]) {
    for (const deg of [30, 40, 50, 60, 70]) {
      for (const d of [3.5, 4.5, 5.5]) {
        const angle = hand * ((deg * Math.PI) / 180);
        const eye = around(angle, d, LINE.low);
        // In the open, with room about it, and the player in sight.
        if (!roomy(eye) || !clear(at(me, LINE.low), around(angle, d + 0.6, LINE.low)) || !clear(eye, at(me, 1.0), 0.3)) continue;
        // Each of the team the camera can see, by how far across from the player.
        const toMe = Math.atan2(me.pos.x - eye.x, me.pos.z - eye.z);
        const seen = [0];
        for (const s of others) {
          const across = wrap(Math.atan2(s.pos.x - eye.x, s.pos.z - eye.z) - toMe);
          if (Math.abs(across) < Math.PI / 2 && clear(eye, at(s, 1.0), 0.3) && clear(eye, at(s, 1.8), 0.3)) seen.push(across);
        }
        // The largest group, the player among them, that fits across the picture.
        seen.sort((a, b) => a - b);
        let group = [0, 0], count = 0;
        for (const lo of seen) {
          if (lo > 0) break;
          if (lo + fits < 0) continue;
          const inside = seen.filter((a) => a >= lo && a <= lo + fits);
          if (inside.length > count) {
            count = inside.length;
            group = [inside[0]!, inside[inside.length - 1]!];
          }
        }
        const yaw = toMe + (group[0]! + group[1]!) / 2;
        const look = aimAlong(eye, { x: Math.sin(yaw), z: Math.cos(yaw) }, at(me, 0), LINE.feet, LINE.fov);
        const round = swing(angle, d, look);
        const score = count * 10 - Math.abs(deg - 45) / 15 - Math.abs(d - 4.5) + (hand === -side ? 1 : 0) - round.strain * 1.5;
        if (!best || score > best.score) best = { keys: [{ eye, look, fov: LINE.fov }, ...round.keys], score };
      }
    }
  }
  // Nowhere clear in front, as in a cramped corner: straight over the shoulder.
  return best?.keys ?? [{ eye: around(shoulderAngle, shoulderReach, LINE.high), look: ahead, fov: 48 }];
};

/** True if the camera, sampled through the sweep, never passes through anything `sight` sees. */
const sweepClear = (plan: Plan, sight: Sight): boolean => {
  const shot = freshShot();
  let last: V3 | null = null;
  for (let t = 0; t < TIMES.sweep; t += 1 / 60) {
    shotAt(plan, t, shot);
    const p = v(shot.eye.x, shot.eye.y, shot.eye.z);
    if (last) {
      const d = v(p.x - last.x, p.y - last.y, p.z - last.z);
      const len = Math.hypot(d.x, d.y, d.z);
      if (len > 1e-6 && sight(last, v(d.x / len, d.y / len, d.z / len), len + 0.3) !== null) return false;
    }
    last = p;
  }
  return true;
};

/**
 * The opening for a team on a map, by the name its world goes by; team 1's sweep is team 0's mirrored. Where the
 * sweep would come down to the line-up through a wall, it comes down from over the line-up's first shot instead,
 * from no higher than it has to.
 */
export const planFor = (world: string, team: number, row: readonly Standing[], me: Standing, aspect: number, sight?: Sight): Plan => {
  const sweep = (SWEEPS[world] ?? SWEEPS.yard!).map((k) => (team === 1 ? mirror(k) : k));
  const line = lineShots(row, me, aspect, sight);
  if (!sight) return { sweep, line };
  const first = line[0]!;
  for (const rise of [0, 2.5, 4, 6, 9]) {
    const plan = rise === 0 ? { sweep, line } : { sweep: [...sweep, { eye: v(first.eye.x, first.eye.y + rise, first.eye.z), look: first.look, fov: first.fov }], line };
    if (sweepClear(plan, sight)) return plan;
  }
  return { sweep, line };
};

const smooth = (t: number): number => t * t * (3 - 2 * t);
const smoother = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix = (a: V3, b: V3, t: number): V3 => v(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));

/** A point on the smooth curve through `p1` and `p2`, with `p0` and `p3` either side, `t` of the way from `p1`. */
const catmull = (p0: V3, p1: V3, p2: V3, p3: V3, t: number, out: V3): V3 => {
  const t2 = t * t, t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  out.x = f(p0.x, p1.x, p2.x, p3.x);
  out.y = f(p0.y, p1.y, p2.y, p3.y);
  out.z = f(p0.z, p1.z, p2.z, p3.z);
  return out;
};

/** How far apart two points are. */
const gap = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** `u` of the way along the smooth curve through `points`, at an even pace, into `out`. */
const along = (points: readonly Key[], u: number, out: Key): void => {
  if (points.length === 1) {
    Object.assign(out.eye, points[0]!.eye);
    Object.assign(out.look, points[0]!.look);
    out.fov = points[0]!.fov;
    return;
  }
  // Each stretch takes time in step with its length, the turn of the camera counted in.
  const lengths = points.slice(1).map((p, i) => gap(points[i]!.eye, p.eye) + gap(points[i]!.look, p.look) * 0.35);
  const total = lengths.reduce((a, b) => a + b, 0) || 1;
  let left = u * total;
  let i = 0;
  while (i < lengths.length - 1 && left > lengths[i]!) left -= lengths[i++]!;
  const w = Math.min(1, left / (lengths[i] || 1));
  const k = (j: number): Key => points[Math.max(0, Math.min(points.length - 1, j))]!;
  catmull(k(i - 1).eye, k(i).eye, k(i + 1).eye, k(i + 2).eye, w, out.eye);
  catmull(k(i - 1).look, k(i).look, k(i + 1).look, k(i + 2).look, w, out.look);
  out.fov = lerp(k(i).fov, k(i + 1).fov, w);
};

/** What `shotAt` gives: the camera's place and aim, and how far into the dive it is, from 0 to 1. */
export interface Shot extends Key {
  /** 0 until the dive, then up to 1 as the camera reaches the player's eye. */
  dive: number;
  /** The part of the opening under way. */
  part: 'sweep' | 'line' | 'dive' | 'done';
}

/**
 * Where the camera is `t` seconds into the opening. The sweep runs through its keys and on to the line-up's first
 * shot along a smooth curve, at an even pace that starts and ends gently. The line-up goes the same way through
 * its own, slowly at first while both teams are named and then round the player. The dive is left to the caller,
 * which knows the eye: `dive` says how far into it the camera is, and the key given is where it starts from.
 */
export const shotAt = (plan: Plan, t: number, out: Shot): Shot => {
  if (t < TIMES.sweep) {
    along([...plan.sweep, plan.line[0]!], smooth(Math.max(0, t) / TIMES.sweep), out);
    out.dive = 0;
    out.part = 'sweep';
    return out;
  }
  // Slow while the portraits come in, quickest about two thirds of the way, and settling over the shoulder.
  const u = Math.min(1, (t - TIMES.sweep) / TIMES.line);
  along(plan.line, smooth(u ** 1.5), out);
  const into = t - TIMES.sweep - TIMES.line;
  out.dive = into <= 0 ? 0 : smoother(Math.min(1, into / TIMES.dive));
  out.part = into <= 0 ? 'line' : into < TIMES.dive ? 'dive' : 'done';
  return out;
};

/** A fresh shot to fill. */
export const freshShot = (): Shot => ({ eye: v(0, 0, 0), look: v(0, 0, -1), fov: 50, dive: 0, part: 'sweep' });
