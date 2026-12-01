// A road the cart rolls along.

import { type V3, v3 } from '../vec';

/** A road as a run of straight stretches, measured once. */
export class Road {
  readonly length: number;
  private readonly starts: number[] = [];

  constructor(private readonly points: readonly V3[]) {
    let sum = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      this.starts.push(sum);
      sum += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y, points[i + 1]!.z - points[i]!.z);
    }
    this.length = sum;
  }

  /** The spot `along` metres down the road, and the way the road runs there. */
  at(along: number): { pos: V3; yaw: number } {
    const d = Math.min(this.length, Math.max(0, along));
    let i = this.starts.length - 1;
    while (i > 0 && this.starts[i]! > d) i--;
    const a = this.points[i]!, b = this.points[i + 1]!;
    const stretch = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1;
    const t = (d - this.starts[i]!) / stretch;
    return {
      pos: v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t),
      yaw: Math.atan2(-(b.x - a.x), -(b.z - a.z)),
    };
  }

  /**
   * How much the front of something standing on the road at `along` is tipped up, in radians: the lie of the
   * road between its two axles, each `axle` metres from its middle. Over a change of slope it tips over
   * gradually, as a cart does.
   */
  tilt(along: number, axle: number): number {
    const back = this.at(along - axle).pos, front = this.at(along + axle).pos;
    return Math.atan2(front.y - back.y, Math.hypot(front.x - back.x, front.z - back.z) || 1);
  }
}
