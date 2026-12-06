// Online rooms played for an objective: the one who opens a room chooses what it plays and where,
// friends who join by its code play the same, and the server runs the objective's rules. A player's
// game is shown the shrine, the ring, the cart and the score, told of each turn as it happens, and
// stands the cart where the server has it, so that riding it or walking into it needs no correcting.

import { beforeAll, describe, expect, it } from 'vitest';
import type { NetClient } from '../../src/client/net/client';
import { MATCH_MAPS } from '../../src/sim/maps';
import { TICK_RATE } from '../../src/sim/data';
import { EMBER_RUN, type EmberRun, type ObjectiveEvent, type ObjectiveView, Road, STRONGHOLD } from '../../src/sim/modes';
import { DEFAULT_MAP, roomChoice } from '../../src/sim/net/arena';
import { OBJECTIVE_LIST, readObjective } from '../../src/sim/net/objective';
import { type Hello, PROTOCOL_VERSION, type ServerText, type Welcome } from '../../src/sim/net/protocol';
import type { Plain } from '../../src/sim/net/state';
import { initPhysics, outOf } from '../../src/sim/physics';
import { BTN, type Unit } from '../../src/sim/types';
import { Lobby } from '../lobby';
import type { Connection, Match } from '../match';
import { TestNet, seeded } from './harness';

beforeAll(async () => {
  await initPhysics();
});

interface Wire extends Connection {
  texts: ServerText[];
}

const wire = (): Wire => {
  const w: Wire = {
    texts: [],
    backlog: 0,
    send: (data) => {
      if (typeof data === 'string') w.texts.push(JSON.parse(data) as ServerText);
    },
    close: () => {},
  };
  return w;
};

const hello = (extra: Partial<Hello> = {}): Hello => ({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ada', hero: 'templar', body: null, room: null, ...extra });
const welcomeOf = (w: Wire): Welcome => w.texts.find((t): t is Welcome => t.t === 'welcome')!;

/** The objective as a player's game shows it. */
const shown = (client: NetClient): ObjectiveView | null => {
  const entries = client.world.lists.get(OBJECTIVE_LIST) as Plain[] | undefined;
  return entries && entries.length > 0 ? readObjective(entries) : null;
};

/** The server's own rules for the room's objective. */
const rulesOf = (match: Match): EmberRun => (match as unknown as { rules: EmberRun }).rules;

/** Stands a unit on the server somewhere, as a test set-up. */
const put = (u: Unit, at: { x: number; y: number; z: number }): void => {
  u.pos = { ...at };
  u.prevPos = { ...at };
  u.vel = { x: 0, y: 0, z: 0 };
};

/** Stands the heroes of `team` in the ring in the middle, and runs until their shrine is lit. */
const lightShrine = (net: TestNet, team: number, cartOut = true): void => {
  const ring = MATCH_MAPS[net.match.map.id]!.objective!.point;
  let n = 0;
  for (const seat of net.match.seats) {
    if (seat.team !== team || seat.player) continue;
    const a = (n++ / 4) * Math.PI * 2;
    put(seat.unit, { x: ring.pos.x + Math.cos(a) * 2, y: ring.pos.y + 0.3, z: ring.pos.z + Math.sin(a) * 2 });
  }
  const view = rulesOf(net.match).view;
  for (let i = 0; i < 30 && view.phase === 'kindle' && view.winner === null; i++) net.run(1);
  if (cartOut) expect(view.phase).toBe('march');
};

describe('what a room is played for', () => {
  it('is what its opener asks, on the map they ask for', () => {
    expect(roomChoice('emberRun', 'harrowmill')).toEqual({ game: 'emberRun', map: 'harrowmill' });
    expect(roomChoice('stronghold', 'bellgarth')).toEqual({ game: 'stronghold', map: 'bellgarth' });
  });

  it('is the plain fight for anything unknown, and the first match map for an unknown map', () => {
    expect(roomChoice(undefined, undefined)).toEqual({ game: 'skirmish', map: null });
    expect(roomChoice('capture', 'harrowmill')).toEqual({ game: 'skirmish', map: null });
    expect(roomChoice('skirmish', 'harrowmill')).toEqual({ game: 'skirmish', map: null });
    expect(roomChoice('stronghold', 'atlantis')).toEqual({ game: 'stronghold', map: 'vowbridge' });
    expect(roomChoice('emberRun', '__proto__')).toEqual({ game: 'emberRun', map: 'vowbridge' });
    // The yard has no shrine or road, so an objective mode cannot be played there.
    expect(roomChoice('emberRun', 'proving-yard-match')).toEqual({ game: 'emberRun', map: 'vowbridge' });
  });

  it('is kept for friends who join by the code, whatever they ask for', () => {
    const lobby = new Lobby({ rng: seeded(3), match: { idleBots: true } });
    const ada = wire();
    const seated = lobby.enter(ada, hello({ game: 'emberRun', map: 'harrowmill' }))!;
    expect(seated.match.game).toBe('emberRun');
    expect(seated.match.map.id).toBe('harrowmill');
    expect(welcomeOf(ada)).toMatchObject({ game: 'emberRun', map: 'harrowmill', room: seated.match.code });

    const ben = wire();
    const joined = lobby.enter(ben, hello({ name: 'Ben', room: seated.match.code, game: 'stronghold', map: 'bellgarth' }))!;
    expect(joined.match).toBe(seated.match);
    expect(welcomeOf(ben)).toMatchObject({ game: 'emberRun', map: 'harrowmill' });

    // Someone who asks for nothing gets the plain fight, where the server is set to play it.
    const cy = wire();
    const plain = lobby.enter(cy, hello({ name: 'Cy' }))!;
    expect(plain.match.game).toBe('skirmish');
    expect(plain.match.map.id).toBe(DEFAULT_MAP);
    lobby.dispose();
  });

  it('keeps its own score: points to the objective target, not defeats', () => {
    const lobby = new Lobby({ rng: seeded(4), match: { idleBots: true, target: 50 } });
    const ada = wire();
    const { match } = lobby.enter(ada, hello({ game: 'stronghold', map: 'vowbridge' }))!;
    expect(match.target).toBe(rulesOf(match).view.target);
    expect(match.standing()).toMatchObject({ score: [0, 0], target: rulesOf(match).view.target, winner: null });
    lobby.dispose();
  });
});

describe('an Ember Run room', () => {
  it('shows a player the shrine, the cart and the score, and tells them each turn as it happens', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 8 });
    const news: ObjectiveEvent[] = [];
    ann.onFrame = () => news.push(...ann.client.drainNews());
    net.run(0.5);
    expect(shown(ann.client)).toMatchObject({ mode: 'emberRun', phase: 'kindle', score: [0, 0], target: EMBER_RUN.target, cart: null });
    // The first round had begun before she came in.
    expect(news).toEqual([]);

    const team = net.unitOf(ann).team;
    lightShrine(net, team);
    net.run(0.5);
    const view = shown(ann.client)!;
    expect(view.phase).toBe('march');
    // Out, and already rolling with her team by it. It is shown where it is, but for the moment the picture is behind.
    expect(view.cart!.team).toBe(team);
    expect(view.cart!.pushers).toBeGreaterThan(0);
    const real = rulesOf(net.match).view.cart!;
    expect(Math.hypot(view.cart!.pos.x - real.pos.x, view.cart!.pos.z - real.pos.z)).toBeLessThan(0.4);
    expect(real.along - view.cart!.along).toBeLessThan(0.4);
    expect(news.map((n) => n.type)).toEqual(['ringTaken', 'point', 'cartOut']);
    expect(ann.client.standing).toMatchObject({ score: team === 0 ? [1, 0] : [0, 1], target: EMBER_RUN.target });
    // Every one of them arrives once.
    net.run(1);
    expect(news.length).toBe(3);
  });

  it('stands the cart where the server has it, so that riding it needs no correcting', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 10 });
    const team = net.unitOf(ann).team;
    lightShrine(net, team);

    // Ann climbs onto the back of the cart, and rides it: with her by it, it rolls.
    const cart = () => rulesOf(net.match).view.cart!;
    const onBack = outOf({ pos: cart().pos, yaw: cart().yaw, pitch: cart().pitch }, { x: 0, y: 1.15, z: 1.15 });
    put(net.unitOf(ann), onBack);
    net.run(2);
    const along = cart().along;
    const corrections = ann.client.stats.corrections;
    const drift: number[] = [];
    ann.onFrame = () => {
      const c = cart();
      const me = net.unitOf(ann);
      drift.push(Math.hypot(ann.drawn().x - me.pos.x, ann.drawn().z - me.pos.z));
      expect(me.pos.y).toBeGreaterThan(c.pos.y + 0.9);
    };
    net.run(6);
    // The cart went on, and she went with it, standing on it all the way.
    expect(cart().along - along).toBeGreaterThan(4);
    expect(Math.hypot(net.unitOf(ann).pos.x - cart().pos.x, net.unitOf(ann).pos.z - cart().pos.z)).toBeLessThan(1.6);
    // Her game had her where the server did: hardly a correction, and drawn where she is but for her head start.
    expect(ann.client.stats.corrections - corrections).toBeLessThanOrEqual(2);
    expect(Math.max(...drift)).toBeLessThan(0.35);
  });

  it('lets a rider jump on the rolling cart and come down on it, here as on the server', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 10 });
    lightShrine(net, net.unitOf(ann).team);
    const cart = () => rulesOf(net.match).view.cart!;
    put(net.unitOf(ann), outOf({ pos: cart().pos, yaw: cart().yaw, pitch: cart().pitch }, { x: 0, y: 1.15, z: 1.15 }));
    net.run(2);
    const along = cart().along;
    const corrections = ann.client.stats.corrections;
    let off = false;
    ann.onFrame = () => {
      if (net.unitOf(ann).pos.y < cart().pos.y + 0.5) off = true;
    };
    // Three jumps on its tail as it rolls. Each comes down on it, where it went up from on it.
    let jumped = 0;
    for (let j = 0; j < 3; j++) {
      ann.input = { ...ann.input, buttons: BTN.JUMP };
      net.run(0.1);
      if (!net.unitOf(ann).grounded) jumped++;
      ann.input = { ...ann.input, buttons: 0 };
      net.run(1);
    }
    expect(jumped).toBe(3);
    expect(off).toBe(false);
    expect(cart().along - along).toBeGreaterThan(2);
    // And her game knew where she would come down: hardly a correction.
    expect(ann.client.stats.corrections - corrections).toBeLessThanOrEqual(2);
  });

  it('is solid to walk into, here as on the server', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 10 });
    const team = net.unitOf(ann).team;
    lightShrine(net, team);
    // Out of the cart's way, its own team gone home: it stands, and rolls back only after a while.
    for (const seat of net.match.seats) if (seat.team === team && !seat.player) put(seat.unit, seat.unit.hero!.spawn.pos);
    const c = rulesOf(net.match).view.cart!;
    const pose = { pos: c.pos, yaw: c.yaw, pitch: c.pitch };
    // Ann stands to one side of it and walks straight at it.
    const side = outOf(pose, { x: 3, y: 0.3, z: 0 });
    put(net.unitOf(ann), side);
    net.run(1);
    const facing = Math.atan2(-(c.pos.x - side.x), -(c.pos.z - side.z));
    ann.input = { ...ann.input, yaw: facing, moveZ: 1 };
    const corrections = ann.client.stats.corrections;
    net.run(2);
    const me = net.unitOf(ann);
    // She was stopped at its side, on the ground, and her game knew it.
    expect(Math.hypot(me.pos.x - c.pos.x, me.pos.z - c.pos.z)).toBeGreaterThan(0.9);
    expect(me.pos.y).toBeLessThan(c.pos.y + 0.5);
    expect(ann.client.stats.corrections - corrections).toBeLessThanOrEqual(1);
  });

  it('rolls past someone standing by a bend in its road without jolting them, here as on the server', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'harrowmill' });
    const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 20 });
    const team = net.unitOf(ann).team;
    lightShrine(net, team);
    const cart = rulesOf(net.match).view.cart!;
    // One of her side rides the cart's bed, so that it rolls on down the farm lane.
    const rider = net.match.seats.find((seat) => seat.team === team && !seat.player)!;
    put(rider.unit, outOf({ pos: cart.pos, yaw: cart.yaw, pitch: cart.pitch }, { x: 0, y: 1.15, z: 0.3 }));
    // Ann stands by the lane where it swings west, just where the cart's front corner comes round.
    const bend = new Road(MATCH_MAPS.harrowmill!.objective!.tracks[team as 0 | 1]).at(10.6);
    put(net.unitOf(ann), outOf({ pos: bend.pos, yaw: bend.yaw, pitch: 0 }, { x: -1.35, y: 0.05, z: -1.2 }));
    net.run(1);
    const corrections = ann.client.stats.corrections;
    let last = { ...ann.drawn() }, jump = 0;
    ann.onFrame = () => {
      const now = ann.drawn();
      jump = Math.max(jump, Math.hypot(now.x - last.x, now.z - last.z));
      last = { ...now };
    };
    for (let i = 0; i < 25 && cart.along < 14; i++) net.run(1);
    expect(cart.along).toBeGreaterThan(14);
    // It brushed her aside a few centimetres at a time, on her screen as on the server.
    expect(jump).toBeLessThan(0.08);
    expect(ann.client.stats.corrections - corrections).toBe(0);
  });

  it('starts the next match with the same cart, put away until the shrine is lit again', async () => {
    const net = new TestNet({ game: 'emberRun', mapId: 'vowbridge', restSeconds: 1 });
    const ann = await net.join('Ann', { latencyMs: 40 });
    const team = net.unitOf(ann).team;
    const before = rulesOf(net.match);
    const platforms = (net.match.sim as unknown as { platforms: unknown[] }).platforms.length;
    // One point short, and the shrine lit: the match is won there and then.
    before.view.score[team as 0 | 1] = EMBER_RUN.target - 1;
    lightShrine(net, team, false);
    expect(net.match.winner).toBe(team);
    net.run(0.2);
    expect(ann.client.standing?.winner).toBe(team);
    net.run(2);
    const after = rulesOf(net.match);
    expect(after).not.toBe(before);
    expect(after.solid).toBe(before.solid);
    expect(after.solid.pose).toBeNull();
    expect((net.match.sim as unknown as { platforms: unknown[] }).platforms.length).toBe(platforms);
    expect(net.match.winner).toBeNull();
    expect(net.match.score).toEqual([0, 0]);
    expect(shown(ann.client)).toMatchObject({ phase: 'kindle', score: [0, 0], winner: null, cart: null });
  });
});

describe('a Stronghold room', () => {
  it('scores for the team in the ring, and shows the ring where it stands', async () => {
    const net = new TestNet({ game: 'stronghold', mapId: 'bellgarth' });
    const ann = await net.join('Ann', { latencyMs: 60 });
    const team = net.unitOf(ann).team;
    const ring = (net.match as unknown as { rules: { view: ObjectiveView } }).rules.view.ring!;
    let n = 0;
    for (const seat of net.match.seats) {
      if (seat.team !== team || seat.player) continue;
      const a = (n++ / 4) * Math.PI * 2;
      put(seat.unit, { x: ring.pos.x + Math.cos(a) * 1.5, y: ring.pos.y + 0.3, z: ring.pos.z + Math.sin(a) * 1.5 });
    }
    net.run(6);
    expect(net.match.score[team]).toBeGreaterThanOrEqual(4);
    expect(net.match.score[1 - team]).toBe(0);
    const view = shown(ann.client)!;
    expect(view.mode).toBe('stronghold');
    expect(view.ring).toMatchObject({ owner: team });
    expect(view.ring!.pos).toEqual(ring.pos);
    // The word on the score is on its way while it goes on rising.
    expect(ann.client.standing!.score[team]).toBeGreaterThanOrEqual(net.match.score[team]! - 1);
  });

  it('shows where the ring goes next in its last seconds, and stops once it has gone there', async () => {
    const net = new TestNet({ game: 'stronghold', mapId: 'bellgarth' });
    const ann = await net.join('Ann', { latencyMs: 60 });
    const view = (net.match as unknown as { rules: { view: ObjectiveView } }).rules.view;
    // Half a second before the warning.
    view.clock = STRONGHOLD.warnSeconds * TICK_RATE + 30;
    net.run(1.5);
    const warned = shown(ann.client)!;
    expect(view.next).toBeTruthy();
    expect(warned.next!.pos).toEqual(view.next!.pos);
    expect(warned.next!.radius).toBe(view.next!.radius);
    const to = view.next!.pos;
    net.run(STRONGHOLD.warnSeconds);
    const moved = shown(ann.client)!;
    expect(moved.next).toBeNull();
    expect(moved.ring!.pos).toEqual(to);
  });
});
