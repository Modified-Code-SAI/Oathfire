// Ember Run: light the shrine, then march its fire to the enemy's gate.
//
// A round has two halves. First the shrine in the middle stands cold, and whichever team holds its ring
// long enough lights it and scores. Then the Emberforge rolls out: a cart carrying the shrine's fire.
// The team that lit the shrine pushes it down the road to the other team's gate by standing at it, and
// the other team stops it by standing at it too. Brought home before the clock runs out, it scores for
// the pushers; held off, it scores for the defenders. Then everyone goes home and the shrine is cold again.
//
// The first team to the target wins. A team one point short cannot win by holding the cart off: the last
// point has to be taken, by lighting the shrine or by bringing the cart home. When the clock runs out the team
// ahead wins; level, it is sudden death: the shrine is lit once more, and whoever lights it wins.

import { TICK_RATE } from '../data';
import type { ObjectiveDef, SpawnPoint } from '../map';
import type { Platform, SolidPart } from '../physics';
import type { Sim } from '../sim';
import { v3 } from '../vec';
import { headcount } from './heroes';
import { Road } from './road';
import type { CartView, Objective, ObjectiveEvent, ObjectiveView, RingView } from './types';

export const EMBER_RUN = {
  /** Points to win. */
  target: 4,
  /**
   * If nobody gets there, the team ahead when the time runs out wins. Level, the match goes on to sudden death:
   * the next point wins it, and since the clock is only ever looked at between marches, that is whoever lights
   * the shrine. In bot matches about one in sixteen were level on time, and ended in a draw before this.
   */
  minutes: 12,
  /**
   * Seconds sudden death may last. A shrine fought over all that while goes to the team that had lit more of it
   * before the fight came to it, or if neither had begun, the match is a draw.
   */
  suddenSeconds: 120,
  /** Seconds one hero alone takes to light the shrine. More heroes are quicker, up to three. */
  kindleSeconds: [15, 11, 9],
  /**
   * Seconds into a round after which a shrine still cold flares up. From then on a team with more heroes at it than
   * the other lights it even while both are there, as fast as that many more alone would. Level numbers still hold
   * it. Without this, two even teams could fight over the cold shrine for minutes: in 80 bot matches 11 rounds in
   * 249 took over a minute and a half to light, the longest more than two and a half. With it, 1 in 248 did, and
   * the longest took 92 seconds; how long matches ran, and who won them, was much the same.
   */
  flareSeconds: 60,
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
  /**
   * Once the cart is this share of the way down its road, its team's fallen come back at a forward camp by the
   * shrine they lit, rather than at their own gate a long run behind. The defenders' gate is near the cart by
   * then, and without it a push that was going well died out as the pushers fell one by one.
   */
  campOpens: 0.5,
  /** The camp is struck again if the cart rolls back to less than this share of the way. */
  campCloses: 0.4,
  /** Where the camp's places are: two abreast on the cart's road, this far apart, from this far down it. */
  campFrom: 1.5,
  campRow: 1.4,
  campAbreast: 1.6,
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

/** A team's own starting places, as the sim reckons them. */
const gates = (sim: Sim, team: number): SpawnPoint[] => {
  const own = sim.map.spawns.filter((s) => s.team === undefined || s.team === team);
  return own.length > 0 ? own : sim.map.spawns;
};

/**
 * `count` places for heroes to come back at on a road, near its start by the shrine: in rows of two either side of
 * where the cart rolled, facing down the road after it.
 */
export const campOn = (road: Road, count: number): SpawnPoint[] => {
  const out: SpawnPoint[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / 2);
    // A last one on its own stands in the middle of its row.
    const side = i % 2 === 0 ? (i === count - 1 ? 0 : -1) : 1;
    const along = EMBER_RUN.campFrom + row * EMBER_RUN.campRow;
    const here = road.at(along);
    const ahead = road.at(along + 0.5).pos;
    const dx = ahead.x - here.pos.x, dz = ahead.z - here.pos.z;
    const flat = Math.hypot(dx, dz) || 1;
    // Across the road, the same way round on either team's road, so that the two camps are mirror images as the maps are.
    const flip = -dz < 0 ? -1 : 1;
    const off = (flip * side * EMBER_RUN.campAbreast) / 2;
    out.push({ pos: v3(here.pos.x + (-dz / flat) * off, here.pos.y, here.pos.z + (dx / flat) * off), yaw: here.yaw });
  }
  return out;
};

export class EmberRun implements Objective {
  readonly view: ObjectiveView;
  private readonly ring: RingView;
  private readonly roads: [Road, Road];
  private round = 0;
  /** Ticks since anyone of the pushing team was at the cart. */
  private alone = 0;
  private fuse = 0;
  /** Ticks of sudden death played. */
  private suddenTicks = 0;
  /** Ticks this round's shrine has stood cold. */
  private cold = 0;
  private started = false;
  /** The cart as a solid thing in the world: it can be stood on and ridden, and it is cover. */
  readonly solid: Platform;
  /** Each team's forward camp: one place for each of the team's starting places, in the same order. */
  readonly camps: [SpawnPoint[], SpawnPoint[]];

  /** `solid` is the cart of a match played before this one on the same world, to be used again. */
  constructor(
    private readonly sim: Sim,
    def: ObjectiveDef,
    solid?: Platform,
  ) {
    this.roads = [new Road(def.tracks[0]), new Road(def.tracks[1])];
    this.camps = [campOn(this.roads[0], gates(sim, 0).length), campOn(this.roads[1], gates(sim, 1).length)];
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
      camp: null,
      sudden: false,
      flare: false,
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
    if (view.sudden && ++this.suddenTicks >= secs(EMBER_RUN.suddenSeconds)) {
      // The shrine goes to whoever had lit more of it, as if they had lit it: a point, and the match.
      const ring = this.ring;
      if (ring.progress > 0 && ring.leader >= 0) this.score(ring.leader, out);
      else this.finish(-1, out);
      return out;
    }

    if (view.phase === 'kindle') this.kindle(out);
    else if (view.phase === 'march') this.march(out);
    else if (--view.clock <= 0) this.nextRound(out);

    // The match clock ends the match between rounds; a cart on the road is always seen home or held first.
    // Level then, the next point wins.
    if (view.winner === null && view.matchClock <= 0 && view.phase !== 'march' && !view.sudden) {
      const [a, b] = view.score;
      if (a !== b) this.finish(a > b ? 0 : 1, out);
      else {
        view.sudden = true;
        out.push({ type: 'suddenDeath' });
      }
    }
    return out;
  }

  private kindle(out: ObjectiveEvent[]): void {
    const ring = this.ring, view = this.view;
    if (!view.flare && ++this.cold >= secs(EMBER_RUN.flareSeconds)) {
      view.flare = true;
      out.push({ type: 'shrineFlare' });
    }
    const inside = headcount(this.sim, ring.pos, ring.radius);
    ring.inside = inside;
    ring.contested = inside[0] > 0 && inside[1] > 0;
    // Once it flares, the side with more heroes at it lights it, as fast as the heroes it has over the other.
    const ahead: 0 | 1 | null = inside[0] > inside[1] ? 0 : inside[1] > inside[0] ? 1 : null;
    if (ring.contested && (!view.flare || ahead === null)) return;
    const team: 0 | 1 | null = ring.contested ? ahead : inside[0] > 0 ? 0 : inside[1] > 0 ? 1 : null;
    if (team === null) {
      ring.progress = Math.max(0, ring.progress - 1 / secs(EMBER_RUN.coolSeconds));
      if (ring.progress === 0) ring.leader = -1;
      return;
    }
    const heroes = ring.contested ? inside[team] - inside[1 - team]! : inside[team];
    const rate = 1 / secs(EMBER_RUN.kindleSeconds[Math.min(heroes, EMBER_RUN.kindleSeconds.length) - 1]!);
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
    const start = road.pose(0, AXLE);
    const cart: CartView = { pos: start.pos, yaw: start.yaw, pitch: start.pitch, team, along: 0, length: road.length, pushers: 0, blocked: false, rolling: 0 };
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
      const spot = road.pose(cart.along, AXLE);
      cart.pos = spot.pos;
      cart.yaw = spot.yaw;
      cart.pitch = spot.pitch;
      // Whoever rides it goes with it, and whoever stands in its way is pushed along.
      this.sim.placePlatform(this.solid, { pos: cart.pos, yaw: cart.yaw, pitch: cart.pitch });
    }

    // The pushers' forward camp opens once the cart is well on its way, and is struck if it is pushed back.
    const share = cart.along / road.length;
    if (!view.camp && share >= EMBER_RUN.campOpens) {
      this.sim.setCamp(cart.team, this.camps[cart.team as 0 | 1]);
      view.camp = { team: cart.team, pos: this.roads[cart.team]!.at(EMBER_RUN.campFrom + EMBER_RUN.campRow).pos };
      out.push({ type: 'campOpen', team: cart.team });
    } else if (view.camp && share < EMBER_RUN.campCloses) {
      this.strikeCamp();
      out.push({ type: 'campClosed', team: cart.team });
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
    // The camp is for the push. Once the cart is home or held, the fallen wait at their gates for the next round.
    this.strikeCamp();
    if (this.view.winner !== null) return;
    this.view.phase = 'rest';
    this.view.clock = secs(EMBER_RUN.rest);
    this.view.overtime = false;
    if (this.view.cart) this.view.cart.rolling = 0;
  }

  private nextRound(out: ObjectiveEvent[]): void {
    const view = this.view, ring = this.ring;
    this.strikeCamp();
    view.cart = null;
    this.sim.placePlatform(this.solid, null);
    view.phase = 'kindle';
    view.clock = -1;
    ring.owner = -1;
    ring.leader = -1;
    ring.progress = 0;
    ring.contested = false;
    ring.inside = [0, 0];
    view.flare = false;
    this.cold = 0;
    this.sim.sendHeroesHome();
    out.push({ type: 'roundStart', round: ++this.round });
  }

  /** Takes the forward camp away, if there is one: its team's fallen come back at their gate again. */
  private strikeCamp(): void {
    const camp = this.view.camp;
    if (!camp) return;
    this.sim.setCamp(camp.team, null);
    this.view.camp = null;
  }

  private score(team: number, out: ObjectiveEvent[]): void {
    const view = this.view;
    view.score[team as 0 | 1]++;
    out.push({ type: 'point', team, score: [view.score[0], view.score[1]] });
    if (view.score[team as 0 | 1] >= view.target || view.sudden) this.finish(team, out);
  }

  private finish(winner: number, out: ObjectiveEvent[]): void {
    this.view.winner = winner;
    this.view.overtime = false;
    if (this.view.cart) this.view.cart.rolling = 0;
    out.push({ type: 'matchOver', winner });
  }
}
