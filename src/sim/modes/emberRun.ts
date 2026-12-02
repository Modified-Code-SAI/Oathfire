// Ember Run: light the shrine, then march its fire to the enemy's gate.
//
// A round has two halves. First the shrine in the middle stands cold, and whichever team holds its ring
// long enough lights it and scores. Then the Emberforge rolls out: a cart carrying the shrine's fire.
// The team that lit the shrine pushes it down the road to the other team's gate by standing at it, and
// the other team stops it by standing at it too. Brought home before the clock runs out, it scores for
// the pushers; held off, it scores for the defenders. Then everyone goes home and the shrine is cold again.
//
// The first team to the target wins. A team one point short cannot win by holding the cart off: the last
// point has to be taken, by lighting the shrine or by bringing the cart home.

import { TICK_RATE } from '../data';
import type { ObjectiveDef } from '../map';
import type { Platform, SolidPart } from '../physics';
import type { Sim } from '../sim';
import { v3 } from '../vec';
import { headcount } from './heroes';
import { Road } from './road';
import type { CartView, Objective, ObjectiveEvent, ObjectiveView, RingView } from './types';

export const EMBER_RUN = {
  /** Points to win. */
  target: 4,
  /** If nobody gets there, the team ahead when the time runs out wins. */
  minutes: 12,
  /** Seconds one hero alone takes to light the shrine. More heroes are quicker, up to three. */
  kindleSeconds: [15, 11, 9],
  /** Seconds for a part-lit shrine to go cold again with nobody at it. */
  coolSeconds: 40,
  /** The other team's progress is undone this many times faster than one's own is made. */
  undo: 2,
  /** How near the cart a hero must be to push it or to stop it, in metres. */
  cartReach: 4.5,
  /** The cart's speed with one, two, and three or more at it, in metres a second. */
  cartSpeed: [0.9, 1.15, 1.35],
  /**
   * Held up, the cart still creeps on at this speed while there are more of its own side at it than of the
   * other. The cart is cover, so a fight round it lasts, and without this a stubborn few behind it could hold
   * it all round: in bot matches carts came home a third as often. With it they come home about as often as
   * they did before the cart was solid.
   */
  creepSpeed: 0.7,
  /** Left alone this long, the cart starts to roll back. */
  rollBackAfter: 5,
  rollBackSpeed: 0.6,
  /** Seconds to bring the cart home. */
  marchSeconds: 150,
  /** Once the clock is out the round goes on while a pusher is at the cart, and ends when none has been for this long. */
  overtimeFuse: 2.5,
  /** Seconds between a point and the next round. */
  rest: 5,
} as const;

const secs = (seconds: number): number => Math.round(seconds * TICK_RATE);

/** How far each of the cart's axles is from its middle. */
export const AXLE = 0.78;
/** The height of the cart's bed, of the rims of the boards round it, and of the top of its fire bowl. */
const BED = 0.74, RIM = 1.05, BOWL = 1.86;

/**
 * The cart's solid shape, as the screen draws it (`buildCart`): the body from the ground to the bed, out to
 * the wheels; the boards round the bed, as one block whose top is their rims; and the fire bowl on its legs in
 * the middle. There is room to stand at either end and at the corners, on the rims. The fire is a cone, too
 * steep to stand on: whoever comes down on it slides off.
 */
export const CART_SOLID: readonly SolidPart[] = [
  { shape: 'box', at: v3(0, BED / 2, 0), half: v3(0.93, BED / 2, 1.25) },
  { shape: 'box', at: v3(0, (BED + RIM) / 2, 0), half: v3(0.755, (RIM - BED) / 2, 1.255) },
  { shape: 'cylinder', at: v3(0, (RIM + BOWL) / 2, 0.05), halfHeight: (BOWL - RIM) / 2, radius: 0.68, bare: true },
  { shape: 'cone', at: v3(0, BOWL + 0.625, 0.05), halfHeight: 0.625, radius: 0.68 },
];

export class EmberRun implements Objective {
  readonly view: ObjectiveView;
  private readonly ring: RingView;
  private readonly roads: [Road, Road];
  private round = 0;
  /** Ticks since anyone of the pushing team was at the cart. */
  private alone = 0;
  private fuse = 0;
  private started = false;
  /** The cart as a solid thing in the world: it can be stood on and ridden, and it is cover. */
  readonly solid: Platform;

  /** `solid` is the cart of a match played before this one on the same world, to be used again. */
  constructor(
    private readonly sim: Sim,
    def: ObjectiveDef,
    solid?: Platform,
  ) {
    this.roads = [new Road(def.tracks[0]), new Road(def.tracks[1])];
    this.solid = solid ?? sim.addPlatform(CART_SOLID);
    // It stays put away until the shrine is lit.
    if (solid) sim.placePlatform(solid, null);
    this.ring = { pos: def.point.pos, radius: def.point.radius, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0] };
    this.view = {
      mode: 'emberRun',
      phase: 'kindle',
      score: [0, 0],
      target: EMBER_RUN.target,
      ring: this.ring,
      cart: null,
      clock: -1,
      overtime: false,
      matchClock: secs(EMBER_RUN.minutes * 60),
      winner: null,
    };
  }

  step(): ObjectiveEvent[] {
    const out: ObjectiveEvent[] = [];
    const view = this.view;
    if (view.winner !== null) return out;
    if (!this.started) {
      this.started = true;
      out.push({ type: 'roundStart', round: ++this.round });
    }
    if (view.matchClock > 0) view.matchClock--;

    if (view.phase === 'kindle') this.kindle(out);
    else if (view.phase === 'march') this.march(out);
    else if (--view.clock <= 0) this.nextRound(out);

    // The match clock ends the match between rounds; a cart on the road is always seen home or held first.
    if (view.winner === null && view.matchClock <= 0 && view.phase !== 'march') {
      const [a, b] = view.score;
      this.finish(a === b ? -1 : a > b ? 0 : 1, out);
    }
    return out;
  }

  private kindle(out: ObjectiveEvent[]): void {
    const ring = this.ring;
    const inside = headcount(this.sim, ring.pos, ring.radius);
    ring.inside = inside;
    ring.contested = inside[0] > 0 && inside[1] > 0;
    if (ring.contested) return;
    const team: 0 | 1 | null = inside[0] > 0 ? 0 : inside[1] > 0 ? 1 : null;
    if (team === null) {
      ring.progress = Math.max(0, ring.progress - 1 / secs(EMBER_RUN.coolSeconds));
      if (ring.progress === 0) ring.leader = -1;
      return;
    }
    const rate = 1 / secs(EMBER_RUN.kindleSeconds[Math.min(inside[team], EMBER_RUN.kindleSeconds.length) - 1]!);
    if (ring.leader !== team && ring.progress > 0) {
      // The other team's work is undone first.
      ring.progress = Math.max(0, ring.progress - rate * EMBER_RUN.undo);
      return;
    }
    ring.leader = team;
    ring.progress = Math.min(1, ring.progress + rate);
    if (ring.progress < 1) return;

    ring.owner = team;
    out.push({ type: 'ringTaken', team });
    this.score(team, out);
    if (this.view.winner !== null) return;
    const road = this.roads[team]!;
    const start = road.at(0);
    const cart: CartView = { pos: start.pos, yaw: start.yaw, pitch: road.tilt(0, AXLE), team, along: 0, length: road.length, pushers: 0, blocked: false, rolling: 0 };
    this.view.cart = cart;
    // Anyone standing where it rolls out is moved aside.
    this.sim.placePlatform(this.solid, { pos: cart.pos, yaw: cart.yaw, pitch: cart.pitch });
    this.view.phase = 'march';
    this.view.clock = secs(EMBER_RUN.marchSeconds);
    this.view.overtime = false;
    this.alone = 0;
    this.fuse = secs(EMBER_RUN.overtimeFuse);
    out.push({ type: 'cartOut', team });
  }

  private march(out: ObjectiveEvent[]): void {
    const view = this.view;
    const cart = view.cart!;
    const road = this.roads[cart.team]!;
    const at = headcount(this.sim, cart.pos, EMBER_RUN.cartReach);
    const theirs = at[1 - cart.team as 0 | 1];
    cart.pushers = at[cart.team as 0 | 1];
    cart.blocked = theirs > 0;
    cart.rolling = 0;
    if (cart.pushers > 0) {
      this.alone = 0;
      const speed = !cart.blocked
        ? EMBER_RUN.cartSpeed[Math.min(cart.pushers, EMBER_RUN.cartSpeed.length) - 1]!
        : cart.pushers > theirs
          ? EMBER_RUN.creepSpeed
          : 0;
      if (speed > 0) {
        cart.along = Math.min(road.length, cart.along + speed / TICK_RATE);
        cart.rolling = 1;
      }
    } else if (++this.alone > secs(EMBER_RUN.rollBackAfter) && cart.along > 0) {
      cart.along = Math.max(0, cart.along - EMBER_RUN.rollBackSpeed / TICK_RATE);
      cart.rolling = -1;
    }
    if (cart.rolling !== 0) {
      const spot = road.at(cart.along);
      cart.pos = spot.pos;
      cart.yaw = spot.yaw;
      cart.pitch = road.tilt(cart.along, AXLE);
      // Whoever rides it goes with it, and whoever stands in its way is pushed along.
      this.sim.placePlatform(this.solid, { pos: cart.pos, yaw: cart.yaw, pitch: cart.pitch });
    }

    if (cart.along >= road.length) {
      out.push({ type: 'cartHome', team: cart.team });
      this.score(cart.team, out);
      this.rest();
      return;
    }
    if (view.clock > 0) view.clock--;
    if (view.clock > 0) return;
    // Out of time. While a pusher is still at the cart the round goes on.
    if (cart.pushers > 0) {
      this.fuse = secs(EMBER_RUN.overtimeFuse);
      if (!view.overtime) {
        view.overtime = true;
        out.push({ type: 'overtime' });
      }
      return;
    }
    if (view.overtime && --this.fuse > 0) return;
    const defenders = 1 - cart.team;
    // The last point has to be taken, not waited for.
    const scored = view.score[defenders as 0 | 1] < view.target - 1;
    out.push({ type: 'cartHeld', team: defenders, scored });
    if (scored) this.score(defenders, out);
    this.rest();
  }

  private rest(): void {
    if (this.view.winner !== null) return;
    this.view.phase = 'rest';
    this.view.clock = secs(EMBER_RUN.rest);
    this.view.overtime = false;
    if (this.view.cart) this.view.cart.rolling = 0;
  }

  private nextRound(out: ObjectiveEvent[]): void {
    const view = this.view, ring = this.ring;
    view.cart = null;
    this.sim.placePlatform(this.solid, null);
    view.phase = 'kindle';
    view.clock = -1;
    ring.owner = -1;
    ring.leader = -1;
    ring.progress = 0;
    ring.contested = false;
    ring.inside = [0, 0];
    this.sim.sendHeroesHome();
    out.push({ type: 'roundStart', round: ++this.round });
  }

  private score(team: number, out: ObjectiveEvent[]): void {
    const view = this.view;
    view.score[team as 0 | 1]++;
    out.push({ type: 'point', team, score: [view.score[0], view.score[1]] });
    if (view.score[team as 0 | 1] >= view.target) this.finish(team, out);
  }

  private finish(winner: number, out: ObjectiveEvent[]): void {
    this.view.winner = winner;
    this.view.overtime = false;
    if (this.view.cart) this.view.cart.rolling = 0;
    out.push({ type: 'matchOver', winner });
  }
}
