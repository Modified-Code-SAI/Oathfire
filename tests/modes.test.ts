// The objective modes' own rules, played out with a few heroes stood where the test wants them.

import { beforeAll, describe, expect, it } from 'vitest';
import { MATCH, TICK_RATE } from '../src/sim/data';
import { BRIDGE } from '../src/sim/maps/bridge';
import { EMBER_RUN, EmberRun, HOME_RUN, STRONGHOLD, Stronghold, makeObjective, running, startHomeRun, stepHomeRun } from '../src/sim/modes';
import type { Objective, ObjectiveEvent } from '../src/sim/modes';
import { initPhysics } from '../src/sim/physics';
import type { Unit } from '../src/sim/types';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const DECK = BRIDGE.objective!.point.pos.y;
const FEET = DECK + 0.02;

/** A match on Vowbridge with a mode laid over it. */
class Round {
  readonly m = new Match(BRIDGE);
  events: ObjectiveEvent[] = [];
  mode!: Objective;
  /** Heroes kept at the cart's side, with how far to its side each stands. */
  private readonly escort = new Map<Unit, number>();

  /** A hero standing in their own team's court, off the cart road, unless told otherwise. */
  hero(team: number, x = 0, z = team === 0 ? 59 : -59): Unit {
    const u = this.m.add(team === 0 ? 'warrior' : 'templar', team, x, z);
    this.m.place(u, x, z, FEET);
    return u;
  }

  move(u: Unit, x: number, z: number): void {
    this.escort.delete(u);
    this.m.place(u, x, z, FEET);
  }

  /** Walks a hero with the cart from now on. */
  toCart(u: Unit, side = 1.5): void {
    this.escort.set(u, side);
  }

  ticks(n: number): void {
    for (let i = 0; i < n; i++) {
      const cart = this.mode.view.cart;
      if (cart) for (const [u, side] of this.escort) this.m.place(u, cart.pos.x + side, cart.pos.z, cart.pos.y + 0.02);
      const before = this.m.events.length;
      this.m.ticks(1);
      const lost: number[] = [];
      for (const ev of this.m.events.slice(before)) {
        if (ev.type !== 'death') continue;
        const fallen = this.m.sim.unit(ev.unit);
        if (fallen?.hero) lost.push(fallen.team);
      }
      this.events.push(...this.mode.step(lost));
    }
  }

  run(seconds: number): void {
    this.ticks(Math.round(seconds * TICK_RATE));
  }

  of<T extends ObjectiveEvent['type']>(type: T): Extract<ObjectiveEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<ObjectiveEvent, { type: T }> => e.type === type);
  }
}

const emberRun = (): Round => {
  const r = new Round();
  r.mode = new EmberRun(r.m.sim, BRIDGE.objective!);
  return r;
};

/** Lights the shrine for a team by standing one of its heroes in the ring, and returns that hero. */
const light = (r: Round, u: Unit): void => {
  r.move(u, 3, 0);
  r.run(EMBER_RUN.kindleSeconds[0] + 0.5);
};

describe('Ember Run', () => {
  it('lights the shrine for a team that holds its ring alone, scores, and sends the cart out', () => {
    const r = emberRun();
    const a = r.hero(0);
    r.hero(1);
    r.move(a, 3, 0);
    r.run(EMBER_RUN.kindleSeconds[0] - 1);
    expect(r.mode.view.phase).toBe('kindle');
    expect(r.mode.view.ring!.progress).toBeGreaterThan(0.85);
    expect(r.mode.view.ring!.leader).toBe(0);
    r.run(1.5);
    expect(r.of('ringTaken')).toEqual([{ type: 'ringTaken', team: 0 }]);
    expect(r.mode.view.score).toEqual([1, 0]);
    expect(r.mode.view.phase).toBe('march');
    expect(r.mode.view.cart!.team).toBe(0);
    expect(r.of('cartOut')).toHaveLength(1);
  });

  it('lights it sooner with more heroes in the ring', () => {
    const r = emberRun();
    r.move(r.hero(0), 3, 0);
    r.move(r.hero(0), -3, 0);
    r.move(r.hero(0), 0, 3);
    r.run(EMBER_RUN.kindleSeconds[2] + 0.5);
    expect(r.mode.view.phase).toBe('march');
  });

  it('stands still while both teams are in the ring, and undoes the other team\'s work before starting its own', () => {
    const r = emberRun();
    const a = r.hero(0), b = r.hero(1);
    r.move(a, 3, 0);
    r.run(4);
    const made = r.mode.view.ring!.progress;
    expect(made).toBeGreaterThan(0.25);
    r.move(b, -3, 0);
    r.run(4);
    expect(r.mode.view.ring!.contested).toBe(true);
    expect(r.mode.view.ring!.progress).toBeCloseTo(made, 5);
    r.move(a, 0, 40);
    r.run(1);
    expect(r.mode.view.ring!.leader).toBe(0);
    expect(r.mode.view.ring!.progress).toBeLessThan(made);
    r.run(4);
    expect(r.mode.view.ring!.leader).toBe(1);
  });

  it('cools slowly with nobody at it', () => {
    const r = emberRun();
    const a = r.hero(0);
    r.move(a, 3, 0);
    r.run(6);
    const made = r.mode.view.ring!.progress;
    r.move(a, 0, 40);
    r.run(10);
    expect(r.mode.view.ring!.progress).toBeLessThan(made);
    expect(r.mode.view.ring!.progress).toBeGreaterThan(made - 0.3);
  });

  it('rolls the cart toward the enemy gate while its team is at it, faster with more, only creeping while an enemy is too, and not at all once they are as many', () => {
    const r = emberRun();
    const a = r.hero(0), a2 = r.hero(0), b = r.hero(1);
    light(r, a);
    const cart = r.mode.view.cart!;
    // Team 0 starts in the south, so its cart goes north.
    r.toCart(a);
    r.run(5);
    const alone = cart.along;
    expect(alone).toBeCloseTo(EMBER_RUN.cartSpeed[0] * 5, 0);
    expect(cart.pos.z).toBeLessThan(BRIDGE.objective!.tracks[0][0]!.z);
    expect(cart.rolling).toBe(1);
    r.toCart(a2, -1.5);
    r.run(5);
    expect(cart.along - alone).toBeCloseTo(EMBER_RUN.cartSpeed[1] * 5, 0);
    const before = cart.along;
    r.toCart(b, 2.2);
    r.run(3);
    expect(cart.blocked).toBe(true);
    expect(cart.rolling).toBe(1);
    expect(cart.along - before).toBeCloseTo(EMBER_RUN.creepSpeed * 3, 0);
    expect(EMBER_RUN.creepSpeed).toBeLessThan(EMBER_RUN.cartSpeed[0]);
    // One against one: held.
    r.move(a2, 0, 59);
    const held = cart.along;
    r.run(3);
    expect(cart.blocked).toBe(true);
    expect(cart.rolling).toBe(0);
    expect(cart.along).toBeCloseTo(held, 5);
  });

  it('rolls back when left alone, but never past where it started', () => {
    const r = emberRun();
    const a = r.hero(0);
    r.hero(1);
    light(r, a);
    const cart = r.mode.view.cart!;
    r.toCart(a);
    r.run(4);
    const reached = cart.along;
    r.move(a, 0, 40);
    r.run(EMBER_RUN.rollBackAfter - 0.5);
    expect(cart.along).toBeCloseTo(reached, 5);
    r.run(3);
    expect(cart.rolling).toBe(-1);
    expect(cart.along).toBeLessThan(reached);
    r.run(30);
    expect(cart.along).toBe(0);
  });

  it('scores for the pushers when the cart comes home, then sends everyone home for a new round', () => {
    const r = emberRun();
    const a = r.hero(0), b = r.hero(1);
    light(r, a);
    r.toCart(a);
    r.run(r.mode.view.cart!.length / EMBER_RUN.cartSpeed[0] + 1);
    expect(r.of('cartHome')).toEqual([{ type: 'cartHome', team: 0 }]);
    expect(r.mode.view.score).toEqual([2, 0]);
    expect(r.mode.view.phase).toBe('rest');
    // The forward camp opened on the way, and is struck now the cart is home.
    expect(r.of('campOpen')).toHaveLength(1);
    expect(r.mode.view.camp).toBeNull();
    r.move(a, 0, -40);
    r.move(b, 0, 30);
    r.run(EMBER_RUN.rest + 0.2);
    expect(r.mode.view.phase).toBe('kindle');
    expect(r.mode.view.cart).toBeNull();
    expect(r.mode.view.ring!.progress).toBe(0);
    expect(r.of('roundStart').map((e) => e.round)).toEqual([1, 2]);
    // Home is each hero's own end of the bridge.
    expect(a.pos.z).toBeGreaterThan(55);
    expect(b.pos.z).toBeLessThan(-55);
  });

  it('gives the pushers a forward camp by the shrine once the cart is halfway, where their fallen come back, and strikes it if the cart rolls back', () => {
    const r = emberRun();
    const a = r.hero(0), b = r.hero(1), c = r.hero(0, 4);
    const gate = { ...a.hero!.spawn.pos };
    const foeGate = b.hero!.spawn;
    light(r, a);
    const cart = r.mode.view.cart!;
    r.toCart(a);
    r.toCart(c, -1.5);
    const speed = EMBER_RUN.cartSpeed[1];
    // Not yet, a metre short of halfway.
    r.run((cart.length * EMBER_RUN.campOpens - 1) / speed);
    expect(r.mode.view.camp).toBeNull();
    expect(a.hero!.spawn.pos).toEqual(gate);
    r.run(2 / speed);
    expect(r.of('campOpen')).toEqual([{ type: 'campOpen', team: 0 }]);
    const camp = (r.mode as EmberRun).camps[0];
    expect(r.mode.view.camp!.team).toBe(0);
    expect(a.hero!.spawn).toBe(camp[0]);
    expect(c.hero!.spawn).toBe(camp[0]);
    // The defenders still come back at their own gate.
    expect(b.hero!.spawn).toBe(foeGate);
    // By the shrine, well behind the cart.
    const shrine = BRIDGE.objective!.point.pos;
    for (const spot of camp) expect(Math.hypot(spot.pos.x - shrine.x, spot.pos.z - shrine.z)).toBeLessThan(9);
    expect(Math.hypot(camp[0]!.pos.x - cart.pos.x, camp[0]!.pos.z - cart.pos.z)).toBeGreaterThan(cart.length * EMBER_RUN.campOpens - 3);

    // A pusher who falls comes back there, facing down the road after the cart.
    r.move(a, 0, 30);
    r.m.sim.damage(a, 99999, b, 'test', a.pos);
    expect(a.alive).toBe(false);
    r.run(MATCH.respawnTime + 0.3);
    expect(Math.hypot(a.pos.x - camp[0]!.pos.x, a.pos.z - camp[0]!.pos.z)).toBeLessThan(0.3);
    expect(a.yaw).toBeCloseTo(camp[0]!.yaw, 5);
    // So does a hero who joins the team now.
    const late = r.m.sim.addHero('warrior', 0, 1);
    expect(late.hero!.spawn).toBe(camp[1]);
    expect(Math.hypot(late.pos.x - camp[1]!.pos.x, late.pos.z - camp[1]!.pos.z)).toBeLessThan(0.01);

    // Left alone, the cart rolls back, and once it is far enough back the camp is struck.
    r.move(c, 0, 30);
    r.move(a, -4, 30);
    r.m.place(late, 4, 30, FEET);
    const back = (cart.along - cart.length * EMBER_RUN.campCloses) / EMBER_RUN.rollBackSpeed;
    r.run(EMBER_RUN.rollBackAfter + back - 0.5);
    expect(r.mode.view.camp).not.toBeNull();
    r.run(1);
    expect(r.of('campClosed')).toEqual([{ type: 'campClosed', team: 0 }]);
    expect(r.mode.view.camp).toBeNull();
    expect(a.hero!.spawn.pos).toEqual(gate);
    expect(late.hero!.spawn.pos).toEqual(r.m.sim.map.spawns.filter((s) => s.team === 0)[1]!.pos);
    // Pushed on again, it opens again.
    r.toCart(a);
    r.toCart(c, -1.5);
    r.run(((EMBER_RUN.campOpens - EMBER_RUN.campCloses) * cart.length) / speed + 1);
    expect(r.of('campOpen')).toHaveLength(2);
    expect(a.hero!.spawn).toBe(camp[0]);
    // A match begun afresh on the same world starts with no camp.
    r.mode = makeObjective('emberRun', r.m.sim, BRIDGE, 0, r.mode);
    expect(a.hero!.spawn.pos).toEqual(gate);
    expect(r.mode.view.camp).toBeNull();
  });

  it('scores for the defenders when the clock runs out with no pusher at the cart', () => {
    const r = emberRun();
    const a = r.hero(0);
    r.hero(1);
    light(r, a);
    r.move(a, 0, 40);
    r.run(EMBER_RUN.marchSeconds + 0.2);
    expect(r.of('cartHeld')).toEqual([{ type: 'cartHeld', team: 1, scored: true }]);
    expect(r.mode.view.score).toEqual([1, 1]);
    expect(r.mode.view.phase).toBe('rest');
  });

  it('plays on past the clock while a pusher is at the cart, and ends soon after they leave', () => {
    const r = emberRun();
    const a = r.hero(0), b = r.hero(1);
    light(r, a);
    r.toCart(a);
    r.toCart(b, -1.5);
    r.run(EMBER_RUN.marchSeconds + 4);
    expect(r.mode.view.phase).toBe('march');
    expect(r.mode.view.overtime).toBe(true);
    expect(r.of('overtime')).toHaveLength(1);
    r.move(a, 0, 40);
    r.run(EMBER_RUN.overtimeFuse - 0.5);
    expect(r.mode.view.phase).toBe('march');
    r.run(1);
    expect(r.mode.view.phase).toBe('rest');
    expect(r.of('cartHeld')).toHaveLength(1);
  });

  it('is won by the first team to the target, and the last point cannot be had by holding the cart off', () => {
    const r = emberRun();
    const a = r.hero(0);
    r.hero(1);
    const view = r.mode.view;
    // The defenders are one point from winning. Holding the cart off must not give them that point.
    view.score[1] = EMBER_RUN.target - 1;
    light(r, a);
    r.move(a, 0, 40);
    r.run(EMBER_RUN.marchSeconds + 0.2);
    expect(r.of('cartHeld')).toEqual([{ type: 'cartHeld', team: 1, scored: false }]);
    expect(view.score).toEqual([1, EMBER_RUN.target - 1]);
    expect(view.winner).toBeNull();
    r.run(EMBER_RUN.rest + 0.2);
    // The pushers, though, can win on the attack: lighting the shrine is their fourth point.
    view.score[0] = EMBER_RUN.target - 1;
    light(r, a);
    expect(view.score).toEqual([EMBER_RUN.target, EMBER_RUN.target - 1]);
    expect(view.winner).toBe(0);
    expect(r.of('matchOver')).toEqual([{ type: 'matchOver', winner: 0 }]);
    const settled = r.events.length;
    r.run(2);
    expect(r.events).toHaveLength(settled);
  }, 60_000);

  it('gives the match to the team ahead when its time runs out', () => {
    const r = emberRun();
    const a = r.hero(0);
    r.hero(1);
    light(r, a);
    r.mode.view.matchClock = TICK_RATE * 2;
    // The cart is out, so the match waits for it to be seen home or held.
    r.run(4);
    expect(r.mode.view.winner).toBeNull();
    r.mode.view.cart!.along = r.mode.view.cart!.length - 0.5;
    r.toCart(a);
    r.run(2);
    expect(r.mode.view.score).toEqual([2, 0]);
    expect(r.mode.view.winner).toBe(0);
    expect(r.of('suddenDeath')).toHaveLength(0);
  });

  it('goes to sudden death when its time runs out with the score level: whoever lights the shrine next wins', () => {
    const r = emberRun();
    const a = r.hero(0);
    const b = r.hero(1);
    const view = r.mode.view;
    light(r, a);
    r.move(a, 0, 40);
    view.matchClock = TICK_RATE * 2;
    r.run(EMBER_RUN.marchSeconds);
    // Held: one point each, and the clock is out.
    expect(view.score).toEqual([1, 1]);
    expect(view.winner).toBeNull();
    expect(view.sudden).toBe(true);
    expect(r.of('suddenDeath')).toHaveLength(1);
    r.run(EMBER_RUN.rest + 0.2);
    expect(view.phase).toBe('kindle');
    expect(view.winner).toBeNull();
    // A long sudden death is still decided by the shrine, not by the clock.
    r.run(20);
    expect(view.winner).toBeNull();
    light(r, b);
    expect(view.score).toEqual([1, 2]);
    expect(view.winner).toBe(1);
    expect(r.of('matchOver')).toEqual([{ type: 'matchOver', winner: 1 }]);
    expect(r.of('suddenDeath')).toHaveLength(1);
  }, 60_000);

  it('ends a sudden death fought over for its whole time: the team that had lit more of the shrine wins', () => {
    const r = emberRun();
    const a = r.hero(0);
    const b = r.hero(1);
    const view = r.mode.view;
    view.matchClock = 2;
    r.run(0.1);
    expect(view.sudden).toBe(true);
    // The pushers' team gets a start on the shrine, then the other team comes and stands in the ring too.
    r.move(a, 3, 0);
    r.run(EMBER_RUN.kindleSeconds[0] / 3);
    r.move(b, -3, 0);
    r.run(EMBER_RUN.suddenSeconds - EMBER_RUN.kindleSeconds[0] / 3 - 1);
    expect(view.winner).toBeNull();
    r.run(1.2);
    expect(view.winner).toBe(0);
    expect(view.score).toEqual([1, 0]);
    expect(r.of('matchOver')).toEqual([{ type: 'matchOver', winner: 0 }]);
  }, 60_000);

  it('flares when the shrine has stood cold a minute: the side with more heroes in the ring then lights it with both there', () => {
    const r = emberRun();
    const view = r.mode.view;
    const a = r.hero(0), c = r.hero(0, 2), b = r.hero(1);
    r.move(a, 3, 0);
    r.move(c, 0, 3);
    r.move(b, -3, 0);
    r.run(EMBER_RUN.flareSeconds - 1);
    // Fought over: nothing yet, two against one or not.
    expect(view.ring!.contested).toBe(true);
    expect(view.ring!.progress).toBe(0);
    expect(view.flare).toBe(false);
    expect(r.of('shrineFlare')).toHaveLength(0);
    r.run(1.1);
    expect(view.flare).toBe(true);
    expect(r.of('shrineFlare')).toHaveLength(1);
    // As fast as the one hero they have over the other team, alone.
    r.run(EMBER_RUN.kindleSeconds[0] - 1.5);
    expect(view.ring!.contested).toBe(true);
    expect(view.ring!.leader).toBe(0);
    expect(view.ring!.progress).toBeGreaterThan(0.85);
    expect(view.phase).toBe('kindle');
    r.run(2);
    expect(r.of('ringTaken')).toEqual([{ type: 'ringTaken', team: 0 }]);
    expect(r.of('shrineFlare')).toHaveLength(1);
  }, 60_000);

  it('still stands still for even numbers once it flares, and starts the next round cold and unflared', () => {
    const r = emberRun();
    const view = r.mode.view;
    const a = r.hero(0), b = r.hero(1);
    r.move(a, 3, 0);
    r.move(b, -3, 0);
    r.run(EMBER_RUN.flareSeconds + 10);
    expect(view.flare).toBe(true);
    expect(view.ring!.progress).toBe(0);
    // The one who outlasts the other lights it.
    r.move(b, 0, -40);
    r.run(EMBER_RUN.kindleSeconds[0] + 0.5);
    expect(view.phase).toBe('march');
    r.move(a, 0, 40);
    r.run(EMBER_RUN.marchSeconds + EMBER_RUN.rest + 0.5);
    expect(view.phase).toBe('kindle');
    expect(view.flare).toBe(false);
    expect(r.of('shrineFlare')).toHaveLength(1);
  }, 60_000);
});

describe('Stronghold', () => {
  const stronghold = (): Round => {
    const r = new Round();
    r.mode = new Stronghold(r.m.sim, BRIDGE.objective!);
    return r;
  };

  it('pays a team for each second it holds the ring alone, and nothing while the other team is in it too', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    r.move(a, 3, 0);
    r.run(10);
    expect(r.mode.view.score[0]).toBe(10 * STRONGHOLD.perSecond);
    expect(r.mode.view.ring!.owner).toBe(0);
    r.move(b, -3, 0);
    r.run(5);
    expect(r.mode.view.ring!.contested).toBe(true);
    expect(r.mode.view.score).toEqual([10 * STRONGHOLD.perSecond, 0]);
  });

  it('pays for every hero of the other team that falls', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    r.move(a, 2, 30);
    r.move(b, 0, 30);
    r.m.sim.damage(b, 99999, a, 'test', b.pos);
    r.ticks(1);
    expect(r.mode.view.score).toEqual([STRONGHOLD.perDefeat, 0]);
  });

  it('moves the ring on after its time: the middle, one side, the middle, the other side', () => {
    const r = stronghold();
    r.hero(0);
    r.hero(1);
    const holds = BRIDGE.objective!.holds;
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      r.run(STRONGHOLD.ringSeconds + 0.1);
      expect(r.mode.view.phase).toBe('rest');
      r.run(STRONGHOLD.lightSeconds + 0.1);
      expect(r.mode.view.phase).toBe('hold');
      seen.push(holds.findIndex((h) => h.pos === r.mode.view.ring!.pos));
    }
    expect(seen).toEqual([1, 0, 2, 0]);
    expect(r.of('ringMoved').map((e) => e.index)).toEqual([1, 0, 2, 0]);
  });

  it('shows where the ring goes next for its last seconds, and clears that once it has moved', () => {
    const r = stronghold();
    r.hero(0);
    r.hero(1);
    const view = r.mode.view;
    const holds = BRIDGE.objective!.holds;
    r.run(STRONGHOLD.ringSeconds - STRONGHOLD.warnSeconds - 0.1);
    expect(view.next).toBeNull();
    r.run(0.2);
    expect(view.next!.pos).toBe(holds[1]!.pos);
    expect(view.next!.radius).toBe(holds[1]!.radius);
    expect(r.of('ringSoon').map((e) => e.index)).toEqual([1]);
    // The ring itself has not moved yet.
    expect(view.ring!.pos).toBe(holds[0]!.pos);
    r.run(STRONGHOLD.warnSeconds);
    expect(view.phase).toBe('rest');
    expect(view.ring!.pos).toBe(holds[1]!.pos);
    expect(view.next).toBeNull();
    // Then the next turn says the middle, again in its last seconds.
    r.run(STRONGHOLD.lightSeconds + STRONGHOLD.ringSeconds - STRONGHOLD.warnSeconds + 0.1);
    expect(view.next!.pos).toBe(holds[0]!.pos);
    expect(r.of('ringSoon').map((e) => e.index)).toEqual([1, 0]);
  });

  it('says nothing of a next ring the match will end before', () => {
    const r = stronghold();
    r.hero(0);
    r.hero(1);
    const view = r.mode.view;
    view.score = [100, 0];
    view.clock = TICK_RATE * STRONGHOLD.warnSeconds + 1;
    view.matchClock = TICK_RATE * STRONGHOLD.warnSeconds - 10;
    r.run(STRONGHOLD.warnSeconds);
    expect(view.winner).toBe(0);
    expect(r.of('ringSoon')).toHaveLength(0);
    expect(view.next).toBeNull();
  });

  it('keeps the ring where it is in overtime, however long that runs', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    const view = r.mode.view;
    view.score = [40, 30];
    r.move(a, 3, 0);
    r.move(b, -3, 0);
    // The ring would go out a moment after the clock runs out.
    view.clock = 5;
    view.matchClock = 2;
    r.run(STRONGHOLD.overtimeSeconds - 1);
    expect(view.overtime).toBe(true);
    expect(view.winner).toBeNull();
    expect(view.phase).toBe('hold');
    expect(view.ring!.pos).toBe(BRIDGE.objective!.holds[0]!.pos);
    expect(r.of('ringMoved')).toHaveLength(0);
    expect(r.of('ringSoon')).toHaveLength(0);
  });

  it('is won by the first team to the target', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    r.move(a, 2, 30);
    r.move(b, 0, 30);
    r.mode.view.score[0] = STRONGHOLD.target - STRONGHOLD.perDefeat;
    r.m.sim.damage(b, 99999, a, 'test', b.pos);
    r.ticks(1);
    expect(r.mode.view.score[0]).toBe(STRONGHOLD.target);
    expect(r.mode.view.winner).toBe(0);
  });

  it('gives the match to the team ahead when its time runs out with the team behind out of the ring', () => {
    const r = stronghold();
    r.hero(0);
    r.hero(1);
    const view = r.mode.view;
    view.score = [40, 30];
    view.matchClock = 2;
    r.ticks(3);
    expect(view.winner).toBe(0);
    expect(view.overtime).toBe(false);
    expect(r.of('overtime')).toHaveLength(0);
  });

  it('plays on in overtime while the team behind is in the ring, and ends soon after they leave it', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    const view = r.mode.view;
    view.score = [40, 30];
    r.move(a, 3, 0);
    r.move(b, -3, 0);
    view.matchClock = 2;
    r.run(10);
    // Both teams are in it, so nobody scores, and the match waits for the team behind.
    expect(view.winner).toBeNull();
    expect(view.overtime).toBe(true);
    expect(r.of('overtime')).toHaveLength(1);
    expect(view.score).toEqual([40, 30]);
    r.move(b, 0, -59);
    r.run(STRONGHOLD.overtimeFuse - 0.5);
    expect(view.winner).toBeNull();
    r.run(0.6);
    expect(view.winner).toBe(0);
  });

  it('lets the team behind turn it in overtime: level, the next point wins', () => {
    const r = stronghold();
    r.hero(0);
    const b = r.hero(1);
    const view = r.mode.view;
    view.score = [33, 30];
    r.move(b, -3, 0);
    view.matchClock = 2;
    // Three seconds in the ring alone bring them level, and the next second wins it for them.
    r.run(3.05);
    expect(view.score).toEqual([33, 33]);
    expect(view.sudden).toBe(true);
    expect(r.of('suddenDeath')).toHaveLength(1);
    expect(view.winner).toBeNull();
    r.run(1);
    expect(view.score).toEqual([33, 34]);
    expect(view.winner).toBe(1);
  });

  it('goes to sudden death when its time runs out level, and to a draw if nobody scores for a minute', () => {
    const r = stronghold();
    r.hero(0);
    r.hero(1);
    const view = r.mode.view;
    view.score = [50, 50];
    view.matchClock = 2;
    r.run(1);
    expect(view.sudden).toBe(true);
    expect(view.overtime).toBe(true);
    r.run(STRONGHOLD.overtimeSeconds - 1.5);
    expect(view.winner).toBeNull();
    r.run(1);
    expect(view.winner).toBe(-1);
  });

  it('has no overtime for a team too far behind to catch up', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    const view = r.mode.view;
    view.score = [30 + STRONGHOLD.overtimeWithin + 1, 30];
    r.move(a, 3, 0);
    r.move(b, -3, 0);
    view.matchClock = 2;
    r.ticks(3);
    expect(view.winner).toBe(0);
    expect(r.of('overtime')).toHaveLength(0);
  });

  it('ends overtime after a minute however it is fought', () => {
    const r = stronghold();
    const a = r.hero(0), b = r.hero(1);
    const view = r.mode.view;
    view.score = [40, 30];
    r.move(a, 3, 0);
    r.move(b, -3, 0);
    view.clock = TICK_RATE * 200;
    view.matchClock = 2;
    r.run(STRONGHOLD.overtimeSeconds - 0.5);
    expect(view.winner).toBeNull();
    r.run(1);
    expect(view.winner).toBe(0);
  });
});

describe('the run out of base', () => {
  it('doubles a hero\'s speed from the start, and ends when an enemy is near', () => {
    const r = emberRun();
    // Up the middle of Vowbridge's street beyond the toll arch, which runs 4 m east of the street before it.
    const a = r.hero(0, 4, 46), b = r.hero(1, 4, -46);
    startHomeRun(r.m.sim);
    expect(running(a)).toBe(true);
    r.m.hold(a, { moveZ: 1 });
    r.m.run(1.5);
    stepHomeRun(r.m.sim, [], null);
    const fast = r.m.speed(a);
    r.m.place(b, a.pos.x, a.pos.z - HOME_RUN.enemyNear + 4, FEET);
    for (let i = 0; i < 8; i++) {
      r.m.ticks(1);
      stepHomeRun(r.m.sim, [], null);
    }
    expect(running(a)).toBe(false);
    r.m.run(1);
    expect(fast / r.m.speed(a)).toBeCloseTo(HOME_RUN.speed, 0);
  });

  it('is given again to a hero who comes back, and ends when they reach what is being fought over', () => {
    const r = emberRun();
    const a = r.hero(0), b = r.hero(1);
    r.m.sim.damage(a, 99999, b, 'test', a.pos);
    r.m.clear();
    let back = false;
    for (let i = 0; i < (MATCH.respawnTime + 1) * TICK_RATE && !back; i++) {
      const before = r.m.events.length;
      r.m.ticks(1);
      const now = r.m.events.slice(before);
      stepHomeRun(r.m.sim, now, BRIDGE.objective!.point.pos);
      back = now.some((e) => e.type === 'respawn');
    }
    expect(back).toBe(true);
    expect(running(a)).toBe(true);
    r.m.place(a, 0, HOME_RUN.objectiveNear - 2, FEET);
    for (let i = 0; i < 8; i++) {
      r.m.ticks(1);
      stepHomeRun(r.m.sim, [], BRIDGE.objective!.point.pos);
    }
    expect(running(a)).toBe(false);
  });
});

describe('a fall from the bridge', () => {
  it('is the end of a hero, and whoever last hurt them has the defeat', () => {
    const m = new Match(BRIDGE);
    const a = m.add('warrior', 0, 0, 30), b = m.add('templar', 1, 0, 26);
    m.place(a, 0, 30, FEET);
    m.place(b, 0, 26, FEET);
    m.ready();
    m.sim.damage(b, 10, a, 'test', b.pos);
    // Out past the river walk's rail, over the water.
    m.place(b, 22, 26, 4);
    m.run(2);
    const deaths = m.of('death');
    expect(deaths).toHaveLength(1);
    expect(deaths[0]!.unit).toBe(b.id);
    expect(deaths[0]!.killer).toBe(a.id);
    expect(b.alive).toBe(false);
  });

  it('is nobody\'s defeat when the hero was not hurt first', () => {
    const m = new Match(BRIDGE);
    const b = m.add('templar', 1, 0, 26);
    m.place(b, 22, 26, 4);
    m.run(2);
    expect(m.of('death')[0]!.killer).toBeNull();
  });
});
