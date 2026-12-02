// The fire cart as the server moves it, for standing it in the player's own run of the rules.
//
// The cart is solid: it stops a hero who walks into it, and carries one who rides it. Only the server
// moves it, but the player's own hero runs a little ahead of the server (`predict.ts`), so the cart has to
// stand there where the server will have it at that same tick. Otherwise a hero would walk through the
// front of the cart here and be put back by the server's answer a moment later, over and over.
//
// The cart only ever stands somewhere along its team's road, so the server's word on it comes down to two
// numbers: whose road, and how far along. For the ticks the server has told of, that is exact. For the
// ticks the hero has run ahead to, the cart carries on as it was going; if it changes pace in that time,
// the server's word puts it right as it does any other guess.

import type { ObjectiveDef } from '../../sim/map';
import { AXLE, Road } from '../../sim/modes';
import type { Pose } from '../../sim/physics';

interface Spot {
  team: number;
  along: number;
}

/** How many ticks of the server's word are kept: a few seconds, more than a player's game ever re-runs. */
const KEEP = 300;

export class CartTrack {
  private readonly roads: [Road, Road];
  /** What the server said of the cart after each tick: whose road it is on and how far along, or null while it is put away. */
  private readonly said = new Map<number, Spot | null>();
  private newest = -1;
  private oldest = -1;
  /** How far the cart went each tick, as last told. */
  private pace = 0;

  constructor(def: ObjectiveDef) {
    this.roads = [new Road(def.tracks[0]), new Road(def.tracks[1])];
  }

  /** Takes in the server's word on the cart after `tick`. Words must come in order. */
  record(tick: number, cart: Spot | null): void {
    if (tick <= this.newest) return;
    const last = this.newest >= 0 ? this.said.get(this.newest) : null;
    this.pace = last && cart && last.team === cart.team ? (cart.along - last.along) / (tick - this.newest) : 0;
    this.said.set(tick, cart ? { team: cart.team, along: cart.along } : null);
    this.newest = tick;
    if (this.oldest < 0) this.oldest = tick;
    while (this.oldest < tick - KEEP) this.said.delete(this.oldest++);
  }

  /** Where the cart stands after `tick`, or null while it is put away. */
  poseAt(tick: number): Pose | null {
    if (this.newest < 0) return null;
    let spot: Spot | null;
    if (tick >= this.newest) {
      // Ahead of the server's word: on as it was going.
      const last = this.said.get(this.newest) ?? null;
      spot = last && { team: last.team, along: last.along + this.pace * (tick - this.newest) };
    } else {
      // The newest word at or before that tick: the server may only send every other tick.
      let t = Math.max(tick, this.oldest);
      while (t > this.oldest && !this.said.has(t)) t--;
      spot = this.said.get(t) ?? null;
    }
    if (!spot) return null;
    const road = this.roads[spot.team as 0 | 1];
    if (!road) return null;
    const along = Math.max(0, Math.min(road.length, spot.along));
    const at = road.at(along);
    return { pos: at.pos, yaw: at.yaw, pitch: road.tilt(along, AXLE) };
  }
}

/** True if two places for the cart are the same. */
export const samePose = (a: Pose | null, b: Pose | null): boolean => {
  if (a === null || b === null) return a === b;
  return a.pos.x === b.pos.x && a.pos.y === b.pos.y && a.pos.z === b.pos.z && a.yaw === b.yaw && a.pitch === b.pitch;
};
