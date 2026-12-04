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
   * How something on wheels stands on the road at `along`, each of its axles `axle` metres from its middle: its
   * middle on the road, facing the way from its back wheels to its front ones, and tipped up as the road lies
   * between them. Round a bend or over a change of slope it turns and tips gradually, as a cart does, rather
   * than all at once at the corner.
   */
  pose(along: number, axle: number): { pos: V3; yaw: number; pitch: number } {
    const here = this.at(along);
    const back = this.at(along - axle).pos, front = this.at(along + axle).pos;
    const dx = front.x - back.x, dz = front.z - back.z;
    const flat = Math.hypot(dx, dz);
    return {
      pos: here.pos,
      yaw: flat > 1e-6 ? Math.atan2(-dx, -dz) : here.yaw,
      pitch: Math.atan2(front.y - back.y, flat || 1),
    };
  }
}
