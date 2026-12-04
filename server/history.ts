// A short memory of where every unit has been, so the server can work out
// where a player saw their target at the moment they acted.

import { blendUnitPos } from '../src/sim/net/interp';
import type { Unit } from '../src/sim/types';
import type { V3 } from '../src/sim/vec';

interface Pose {
  x: number;
  y: number;
  z: number;
  alive: boolean;
}

interface Frame {
  tick: number;
  poses: Map<number, Pose>;
}

/** Ticks of history kept: a little over a second. */
const DEPTH = 72;

export type Sampled = 'seen' | 'gone' | 'unknown';

export class PoseHistory {
  private readonly frames: Frame[] = [];
  private readonly a = { x: 0, y: 0, z: 0 };
  private readonly b = { x: 0, y: 0, z: 0 };

  constructor() {
    for (let i = 0; i < DEPTH; i++) this.frames.push({ tick: -1, poses: new Map() });
  }

  /** Remembers where every unit stands at the end of `tick`. */
  record(tick: number, units: readonly Unit[]): void {
    const frame = this.frames[tick % DEPTH]!;
    frame.tick = tick;
    for (const u of units) {
      let p = frame.poses.get(u.id);
      if (!p) {
        p = { x: 0, y: 0, z: 0, alive: false };
        frame.poses.set(u.id, p);
      }
      p.x = u.pos.x;
      p.y = u.pos.y;
      p.z = u.pos.z;
      p.alive = u.alive;
    }
    // Summoned units come and go. Forget any that were here the last time this slot was used.
    if (frame.poses.size > units.length) {
      const here = new Set<number>();
      for (const u of units) here.add(u.id);
      for (const id of frame.poses.keys()) if (!here.has(id)) frame.poses.delete(id);
    }
  }

  /** True if what stood where at `tick` (which may fall between two ticks) is still remembered. */
  remembers(tick: number): boolean {
    const whole = Math.floor(tick);
    return whole >= 0 && this.frames[whole % DEPTH]!.tick === whole;
  }

  private at(tick: number, id: number): Pose | undefined {
    if (tick < 0) return undefined;
    const frame = this.frames[tick % DEPTH]!;
    return frame.tick === tick ? frame.poses.get(id) : undefined;
  }

  /**
   * Where unit `id` was at `tick`, which may fall between two ticks. Writes the
   * position to `out` and returns 'seen'; returns 'gone' if the unit was not
   * alive then, or 'unknown' if that moment is no longer remembered.
   */
  sample(id: number, tick: number, out: V3): Sampled {
    const whole = Math.floor(tick);
    const from = this.at(whole, id);
    if (!from) return 'unknown';
    if (!from.alive) return 'gone';
    const to = this.at(whole + 1, id);
    this.a.x = from.x;
    this.a.y = from.y;
    this.a.z = from.z;
    if (!to) {
      out.x = from.x;
      out.y = from.y;
      out.z = from.z;
      return 'seen';
    }
    this.b.x = to.x;
    this.b.y = to.y;
    this.b.z = to.z;
    blendUnitPos(this.a, this.b, tick - whole, out);
    return 'seen';
  }
}
