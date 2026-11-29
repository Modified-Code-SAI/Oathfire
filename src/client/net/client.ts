// A player's connection to a match. This is the one object the rest of the
// game talks to for online play: see README.md in this folder for how to wire
// it to the screen.

import { DT } from '../../sim/data';
import type { MapDef } from '../../sim/map';
import { MAPS } from '../../sim/net/arena';
import { isServerDecided } from '../../sim/net/events';
import {
  DEFAULT_PORT,
  type Hello,
  LATE_TOO_EARLY,
  MSG,
  PROTOCOL_VERSION,
  REFUSALS,
  SOCKET_PATH,
  type SeatInfo,
  type ServerText,
  TICK_MS,
  type Variant,
  type Welcome,
  quantizeInput,
  readSnapshotHeader,
  writeInputs,
  writePing,
} from '../../sim/net/protocol';
import type { IncomingEvent } from '../../sim/net/snapshot';
import type { Plain } from '../../sim/net/state';
import { ByteReader, ByteWriter } from '../../sim/net/wire';
import { MapCollision, initPhysics } from '../../sim/physics';
import type { InputCmd, Projectile, SimEvent, Strike, Unit } from '../../sim/types';
import type { V3 } from '../../sim/vec';
import { Pacer, SAFE_MARGIN_MS, ViewClock } from './clock';
import { Predictor } from './predict';
import { RemoteWorld } from './remote';
import { type LagOptions, type Transport, openSocket, withLag } from './transport';

export interface ConnectOptions {
  /** Where the match server is, for example `ws://localhost:8787/play`. */
  url: string;
  name: string;
  hero: string;
  variant?: Variant;
  /** A friend's room code, or leave out to start a new room with bots. */
  room?: string | null;
  /** Pretend the connection is slow, to feel what that is like. */
  simulate?: LagOptions;
  /** For tests: a clock in milliseconds and a ready-made connection. */
  now?: () => number;
  transport?: Transport;
  /** Milliseconds to wait for the server before giving up. */
  timeoutMs?: number;
}

/** The address of a match server running on this same machine. */
export const localServerUrl = (port: number = DEFAULT_PORT): string => `ws://localhost:${port}${SOCKET_PATH}`;

/** Something that happened in the match, ready for graphics and sound. */
export interface WorldEvent {
  ev: SimEvent;
  /** Shown ahead of the server, the instant this player acted. */
  predicted: boolean;
  /** Already handed out through `drainFeedback`, so on-screen feedback for it has been given. */
  early: boolean;
  /** The id of the unit whose action caused it, or 0. */
  cause: number;
}

export interface NetStats {
  /** Round trip to the server in milliseconds. */
  pingMs: number;
  /** How far in the past other players are drawn, in milliseconds. */
  viewDelayMs: number;
  /** The least time any recent input waited at the server before use. Negative means some were late. */
  inputMarginMs: number;
  /** How many ticks this player's hero is running ahead of the server's newest answer. */
  pendingInputs: number;
  /** Inputs that reached the server too late to be used. */
  lateInputs: number;
  /** How fast this game is ticking relative to normal. Within a few percent of 1. */
  tickSpeed: number;
  /** Times the game went back to the server's answer. Most are invisible. */
  rollbacks: number;
  /** Times that moved the player's hero by more than a centimetre. */
  corrections: number;
  /** Size of the most recent such move, in metres. */
  lastCorrection: number;
  /** The newest server tick received. */
  serverTick: number;
  kilobytesInPerSecond: number;
  kilobytesOutPerSecond: number;
  /** No word from the server for a while. */
  stalled: boolean;
}

/**
 * The match as this player sees it. It has the same shape the renderer reads
 * from the offline rules world: lists of units, projectiles and strikes, each
 * with `pos` and `prevPos` to glide between.
 */
export class NetWorld {
  /** The server tick other players are drawn at. */
  tick = 0;
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  readonly strikes: Strike[] = [];
  /** Every list of things in the match by name, including any the rules add later. */
  readonly lists = new Map<string, { id: number }[]>([
    ['units', this.units],
    ['projectiles', this.projectiles],
    ['strikes', this.strikes],
  ]);
  /** This player's own hero. */
  me!: Unit;
  /** The tick this player's own hero is on, which runs ahead of everyone else's. */
  myTick = 0;
  private readonly byId = new Map<number, Unit>();

  constructor(
    readonly map: MapDef,
    readonly collision: MapCollision,
  ) {}

  unit(id: number): Unit | undefined {
    return this.byId.get(id);
  }

  isFrozen(u: Unit): boolean {
    return u.frozenUntil > (u === this.me ? this.myTick : this.tick);
  }

  /** Used by the connection to refresh the lists each tick. */
  list(name: string): { id: number }[] {
    let l = this.lists.get(name);
    if (!l) {
      l = [];
      this.lists.set(name, l);
    }
    return l;
  }

  index(): void {
    this.byId.clear();
    for (const u of this.units) this.byId.set(u.id, u);
  }
}

/** The most inputs made in one drawn frame. More time than that has gone by only after a stutter. */
const MAX_TICKS_PER_FRAME = 8;
/** How many frames back to look when judging how many ticks a normal frame covers. */
const FRAME_MEMORY = 64;
/** Before the timing is known, make inputs for this many ticks past the newest snapshot. */
const START_LEAD = 2;
/** Inputs arriving this much earlier than needed are held back rather than gently slowed. */
const HOLD_ABOVE_MS = 150;
const PING_EVERY_MS = 1000;
const STALL_AFTER_MS = 1500;
/** Predicting further ahead than this without an answer is pointless; wait instead. */
const MAX_PENDING = 150;
/** The longest gap between frames that is counted in full. Past this the game was away, not stuttering. */
const MAX_GAP_SECONDS = 30;
/** A correction this large is not smoothed: the hero was moved, not nudged. */
const SNAP_DISTANCE = 3;
/** How quickly a small correction is blended away. About a tenth of a second. */
const BLEND_PER_TICK = Math.exp(-DT / 0.09);

export class NetClient {
  /** Opens a connection and resolves once the match is ready to draw. */
  static async connect(options: ConnectOptions): Promise<NetClient> {
    await initPhysics();
    const now = options.now ?? (() => performance.now());
    let transport = options.transport ?? openSocket(options.url);
    if (options.simulate && (options.simulate.latencyMs > 0 || (options.simulate.jitterMs ?? 0) > 0)) {
      transport = withLag(transport, options.simulate);
    }
    const client = new NetClient(transport, now);
    return new Promise<NetClient>((resolve, reject) => {
      const timer = setTimeout(() => {
        client.close();
        reject(new Error('Could not reach the match server.'));
      }, options.timeoutMs ?? 8000);
      client.onReady = () => {
        clearTimeout(timer);
        resolve(client);
      };
      client.onRefused = (message) => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      transport.onOpen = () => {
        const hello: Hello = {
          t: 'hello',
          v: PROTOCOL_VERSION,
          name: options.name,
          hero: options.hero,
          variant: options.variant ?? 'male',
          room: options.room?.trim() ? options.room.trim().toUpperCase() : null,
        };
        transport.send(JSON.stringify(hello));
      };
    });
  }

  /** The code a friend types to join this room. */
  room = '';
  roster: SeatInfo[] = [];
  seat = -1;
  map!: MapDef;
  world!: NetWorld;
  readonly stats: NetStats = {
    pingMs: 0,
    viewDelayMs: 0,
    inputMarginMs: 0,
    pendingInputs: 0,
    lateInputs: 0,
    tickSpeed: 1,
    rollbacks: 0,
    corrections: 0,
    lastCorrection: 0,
    serverTick: 0,
    kilobytesInPerSecond: 0,
    kilobytesOutPerSecond: 0,
    stalled: false,
  };
  /** Called when the list of who is in which seat changes. */
  onRoster: (roster: SeatInfo[]) => void = () => {};
  /** Called once if the connection ends, with a reason that can be shown to the player. */
  onClose: (reason: string) => void = () => {};

  private onReady: () => void = () => {};
  private onRefused: (message: string) => void = () => {};
  private ready = false;
  private closed = false;
  private welcome: Welcome | null = null;
  private practice = false;

  private readonly inbox: { data: Uint8Array; at: number }[] = [];
  private remote = new RemoteWorld();
  private clock = new ViewClock(1);
  private readonly pacer = new Pacer();
  private predictor: Predictor | null = null;
  private view: Unit | null = null;
  private readonly stand = new Map<number, Unit>();
  private readonly blend = { x: 0, y: 0, z: 0 };
  private acc = 0;

  /** The server tick this player's newest input was made for. */
  private myTick = 0;
  /** True once the server has used an input of this player's, so the timing is known to be roughly right. */
  private synced = false;
  /** Ticks to leap ahead by at the next frame, because inputs have been arriving late. */
  private leap = 0;
  /** Late reports about inputs meant for ticks before this one are old news. */
  private leapGuard = 0;
  private lateStreak = 0;
  private lateWorst = 0;
  private lateSeenAt = -1000;
  private rebase = false;
  private readonly recentTicks = new Uint8Array(FRAME_MEMORY);
  private recentAt = 0;

  private readonly events: WorldEvent[] = [];
  private readonly feedback: SimEvent[] = [];
  private readonly outbox: InputCmd[] = [];
  private outboxFirst = 0;
  private readonly writer = new ByteWriter(256);

  private lastPing = -Infinity;
  private lastHeard = 0;
  private bytesIn = 0;
  private bytesOut = 0;
  private rateSince = 0;

  private constructor(
    private readonly transport: Transport,
    private readonly now: () => number,
  ) {
    transport.onMessage = (data) => this.incoming(data);
    transport.onClose = (reason) => this.ended(reason);
    this.lastHeard = now();
    this.rateSince = now();
  }

  /** This player's own hero, positioned for drawing. Same as `world.me`. */
  get me(): Unit {
    return this.world.me;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.transport.close();
    this.predictor?.dispose();
  }

  private ended(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.predictor?.dispose();
    if (!this.ready) this.onRefused(reason);
    else this.onClose(reason);
  }

  // ---------------------------------------------------------------- receiving

  private incoming(data: Uint8Array | string): void {
    if (this.closed) return;
    this.lastHeard = this.now();
    if (typeof data === 'string') {
      this.bytesIn += data.length;
      let text: ServerText;
      try {
        text = JSON.parse(data) as ServerText;
      } catch {
        return;
      }
      if (text.t === 'welcome') this.welcomed(text);
      else if (text.t === 'roster') {
        this.roster = text.roster;
        if (this.ready) this.onRoster(this.roster);
      } else if (text.t === 'error') {
        const message = text.message || REFUSALS[text.code] || 'The server closed the connection.';
        this.closed = true;
        this.transport.close();
        this.predictor?.dispose();
        if (!this.ready) this.onRefused(message);
        else this.onClose(message);
      }
      return;
    }
    this.bytesIn += data.length;
    if (data.length === 0) return;
    if (data[0] === MSG.PONG) {
      if (data.length >= 9) {
        const rtt = this.now() - new ByteReader(data.subarray(1)).f64();
        this.stats.pingMs = this.stats.pingMs === 0 ? rtt : this.stats.pingMs + (rtt - this.stats.pingMs) * 0.2;
      }
      return;
    }
    if (data[0] !== MSG.SNAPSHOT) return;
    this.inbox.push({ data, at: this.lastHeard });
    // Until the game loop is running, nobody else will look at the inbox.
    if (!this.ready) this.pump();
  }

  private welcomed(w: Welcome): void {
    const map = MAPS[w.map];
    if (w.v !== PROTOCOL_VERSION || !map) {
      this.closed = true;
      this.transport.close();
      this.onRefused(REFUSALS.version);
      return;
    }
    this.welcome = w;
    this.room = w.room;
    this.roster = w.roster;
    this.seat = w.seat;
    this.practice = w.practice;
    this.map = map;
    this.clock = new ViewClock(w.snapshotEvery);
    this.world = new NetWorld(map, new MapCollision(map));
  }

  /** Takes in every message that has arrived since the last call. */
  private pump(): void {
    if (!this.welcome) return;
    for (const { data, at } of this.inbox) {
      try {
        this.snapshot(data, at);
      } catch (err) {
        // A message this game cannot read means the two ends disagree. Nothing after it can be trusted.
        console.error(err);
        this.closed = true;
        this.transport.close();
        const reason = 'The game and the server fell out of step. Refresh the page to rejoin.';
        if (!this.ready) this.onRefused(reason);
        else this.onClose(reason);
        break;
      }
    }
    this.inbox.length = 0;
  }

  private snapshot(data: Uint8Array, at: number): void {
    const r = new ByteReader(data);
    r.u8();
    const header = readSnapshotHeader(r);
    const events = this.remote.receive(header.tick, data, r.offset);
    this.clock.arrived(header.tick, at);
    this.stats.serverTick = header.tick;

    const mine = this.remote.latest.items('units').get(header.unit);
    if (mine) {
      if (!this.predictor || this.predictor.me.id !== header.unit) this.begin(mine, header.tick);
      else {
        const result = this.predictor.reconcile(mine, header.tick, header.gap);
        if (result.rolledBack) this.corrected(result.moved);
        for (const ev of result.late) this.events.push({ ev, predicted: true, early: false, cause: header.unit });
        if (result.missed) this.pacer.missed();
        else if (header.gap === 0) {
          this.pacer.report(header.inputAge);
          this.synced = true;
        }
      }
    }
    this.lateness(header.tick, header.late);

    // Things this player caused, or that happened to them, are worth knowing at once.
    const me = header.unit;
    for (const e of events) {
      if (isEarly(e, me)) this.feedback.push(e.ev as unknown as SimEvent);
    }

    if (!this.ready && this.predictor) {
      // Show the match as it stands straight away, rather than an empty map for the first few ticks.
      this.ready = true;
      this.clock.advance(0, at);
      this.remote.playTo(header.tick);
      this.refresh();
      this.onReady();
    }
  }

  /**
   * Acts on the server's word that inputs arrived after their tick. One late
   * input is a blip, and the pacer deals with it. Several in a row mean the
   * connection has slowed, so this game leaps ahead by enough to be on time again.
   */
  private lateness(tick: number, late: number): void {
    if (late === 0) return;
    if (late === LATE_TOO_EARLY) {
      this.rebase = true;
      return;
    }
    this.stats.lateInputs++;
    // Roughly the tick the late input was meant for.
    const meantFor = tick - late - (this.welcome!.snapshotEvery - 1);
    if (meantFor < this.leapGuard) return;
    if (tick - this.lateSeenAt > 20) this.lateStreak = this.lateWorst = 0;
    this.lateSeenAt = tick;
    this.lateStreak++;
    this.lateWorst = Math.max(this.lateWorst, late);
    if (this.lateStreak < 2 && this.synced) return;
    const by = this.lateWorst + 1;
    this.leap += by;
    this.leapGuard = Infinity; // Set properly when the leap is made.
    this.pacer.shift(by * TICK_MS);
    this.lateStreak = this.lateWorst = 0;
  }

  /** Starts (or restarts) predicting, from the hero exactly as the server sent it. */
  private begin(server: Plain, tick: number): void {
    this.predictor?.dispose();
    this.predictor = new Predictor(this.world.collision, this.map, { practice: this.practice }, server, tick);
    const real = this.predictor.me;
    // What the renderer sees: the real hero, with a drawing position that can be eased.
    const view = Object.create(real) as Unit;
    view.pos = { ...real.pos };
    view.prevPos = { ...real.pos };
    this.view = view;
    this.world.me = view;
    this.blend.x = this.blend.y = this.blend.z = 0;
    this.outbox.length = 0;
    if (!this.synced) this.myTick = tick + START_LEAD;
  }

  /** Starts over from the server's newest word, when the two clocks have come badly apart. */
  private startOver(): void {
    this.rebase = false;
    const tick = this.remote.newestTick;
    const mine = this.predictor ? this.remote.latest.items('units').get(this.predictor.me.id) : undefined;
    if (!mine) return;
    this.synced = false;
    this.begin(mine, tick);
    this.pacer.reset();
    this.leap = 0;
    this.leapGuard = this.myTick;
    this.lateStreak = this.lateWorst = 0;
    this.acc = 0;
  }

  private corrected(moved: V3): void {
    this.stats.rollbacks++;
    const size = Math.hypot(moved.x, moved.y, moved.z);
    if (size > 0.01) {
      this.stats.corrections++;
      this.stats.lastCorrection = size;
    }
    if (size > SNAP_DISTANCE) this.blend.x = this.blend.y = this.blend.z = 0;
    else {
      // Keep drawing the hero where it was, and ease across to where it should be.
      this.blend.x -= moved.x;
      this.blend.y -= moved.y;
      this.blend.z -= moved.z;
      if (Math.hypot(this.blend.x, this.blend.y, this.blend.z) > SNAP_DISTANCE) {
        this.blend.x = this.blend.y = this.blend.z = 0;
      }
    }
  }

  // ------------------------------------------------------------------ the frame

  /**
   * Call once per drawn frame with the time since the last one, in seconds.
   * `sample` is asked for the player's input once for each tick that runs,
   * exactly as the offline game loop does. Returns how far into the next tick
   * the frame is (0 to 1), for gliding between `prevPos` and `pos`.
   */
  frame(dtSeconds: number, sample: () => InputCmd): number {
    if (!this.ready || this.closed || !this.predictor) return 0;
    const now = this.now();
    this.pump();
    if (this.closed) return 0;
    if (this.rebase) this.startOver();
    const predictor = this.predictor;

    // How many ticks of time have gone by since the last frame.
    const speed = this.pacer.speed;
    this.acc += Math.min(MAX_GAP_SECONDS, Math.max(0, dtSeconds)) * speed;
    let due = Math.floor(this.acc / DT);
    this.acc -= due * DT;
    if (predictor.tick - this.remote.newestTick >= MAX_PENDING) due = 0; // The server has gone quiet: wait for it.

    // Far too early? Then sit out some ticks, so inputs stop queueing up at the server.
    const early = this.pacer.margin - SAFE_MARGIN_MS;
    if (early > HOLD_ABOVE_MS && due > 0) {
      const sitOut = Math.min(due, Math.floor((early - HOLD_ABOVE_MS / 3) / TICK_MS));
      due -= sitOut;
      this.pacer.shift(-sitOut * TICK_MS);
      this.clock.advance(sitOut / speed, now);
    }

    // Inputs are made for the newest ticks only. After a stutter, the ticks
    // that went by while nothing was drawn are in the past: the server has
    // already played them by repeating this player's last input, so the hero
    // here is run through them the same way and nothing is sent for them.
    const real = Math.min(due, this.usualTicks());
    this.recentTicks[this.recentAt] = Math.min(due, 255);
    this.recentAt = (this.recentAt + 1) % FRAME_MEMORY;
    const leap = this.leap;
    this.leap = 0;
    this.myTick += due + leap;
    // If the server has got ahead of this game's count, carry on from where it is.
    if (this.myTick - real < predictor.tick) this.myTick = predictor.tick + real;
    const unsent = this.myTick - real - predictor.tick;
    if (unsent > 0) {
      for (const ev of predictor.skip(unsent)) this.events.push({ ev, predicted: true, early: false, cause: predictor.me.id });
      if (due > real) this.clock.advance((due - real) / speed, now - ((this.acc + real * DT) / speed) * 1000);
      if (real === 0) {
        this.refresh();
        this.placeView();
      }
    }
    if (leap > 0) this.leapGuard = predictor.tick + 1;

    for (let i = 0; i < real; i++) {
      // The moment this tick stands for, which is a little before "now" when several run in one frame.
      this.tickOnce(sample(), now - ((this.acc + (real - 1 - i) * DT) / speed) * 1000, speed);
    }

    this.flush();
    if (now - this.lastPing >= PING_EVERY_MS) {
      this.lastPing = now;
      const w = this.writer;
      w.reset();
      writePing(w, MSG.PING, now);
      this.send(w.finish());
    }
    this.measure(now);
    return this.acc / DT;
  }

  /**
   * The most ticks a normal frame covers on this machine: the largest number
   * that at least three recent frames reached. One long frame on its own is a
   * stutter and does not count; a steadily low frame rate does.
   */
  private usualTicks(): number {
    for (let v = MAX_TICKS_PER_FRAME; v > 1; v--) {
      let n = 0;
      for (let i = 0; i < FRAME_MEMORY; i++) if (this.recentTicks[i]! >= v) n++;
      if (n >= 3) return v;
    }
    return 1;
  }

  private tickOnce(raw: InputCmd, atMs: number, speed: number): void {
    const predictor = this.predictor!;
    const cmd = quantizeInput(raw);

    // Everyone else: move the view of the past forward and place them in it.
    this.clock.advance(1 / speed, atMs);
    this.refresh();

    // This player's own hero: run the input now.
    const caused = predictor.step(cmd);
    for (const ev of caused) this.events.push({ ev, predicted: true, early: false, cause: predictor.me.id });
    this.pacer.ticked();
    this.placeView();

    if (this.outbox.length === 0) this.outboxFirst = predictor.tick;
    this.outbox.push(cmd);
  }

  /** Brings the drawn world of other players up to the view clock. */
  private refresh(): void {
    const { remote, world, clock } = this;
    const predictor = this.predictor!;
    const me = predictor.me.id;
    const tick = Math.max(0, clock.tick);
    for (const { event } of remote.playTo(Math.floor(tick))) {
      // This player's own casts were already shown when they pressed the button.
      if (event.cause === me && !isServerDecided(event.ev.type)) continue;
      this.events.push({
        ev: event.ev as unknown as SimEvent,
        predicted: false,
        early: isEarly(event, me),
        cause: event.cause,
      });
    }
    remote.pose(tick);
    world.tick = Math.floor(tick);
    world.myTick = predictor.sim.tick;

    // Rebuild the lists the renderer reads: everyone else from the server,
    // this player's own hero and its bolts from the local run of the rules.
    const own = predictor.ownLists();
    const names = new Set<string>(['units']);
    for (const name of remote.shown.lists.keys()) names.add(name);
    for (const l of own) names.add(l.name);
    for (const name of names) {
      const out = world.list(name);
      out.length = 0;
      const units = name === 'units';
      const theirs = remote.shown.lists.get(name);
      if (theirs) {
        for (const entry of theirs.items.values()) {
          if (units ? entry.id === me : entry.owner === me) continue;
          out.push(entry as unknown as { id: number });
        }
      }
      if (units) out.push(this.view!);
      else {
        const mine = own.find((l) => l.name === name);
        if (mine) for (const e of mine.list) out.push(e);
      }
    }
    world.index();

    // Stand-ins for everyone else in the local rules, so this player's own
    // bolts burst on what is drawn. Each reads through to the drawn unit, and
    // anything the local run does to it is forgotten next tick.
    const { stand } = this;
    for (const id of stand.keys()) if (!world.unit(id) || id === me) stand.delete(id);
    for (const u of world.units) {
      if (u.id === me) continue;
      let s = stand.get(u.id);
      if (!s || Object.getPrototypeOf(s) !== u) {
        s = Object.create(u) as Unit;
        stand.set(u.id, s);
      } else {
        for (const key of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[key];
      }
      // Without these the rules would try to run them as heroes or dummies.
      s.hero = undefined;
      s.dummy = undefined;
      // Its own copies, so nothing the local rules do can disturb what is drawn.
      s.pos = { x: u.pos.x, y: u.pos.y, z: u.pos.z };
      s.prevPos = { x: u.pos.x, y: u.pos.y, z: u.pos.z };
      s.vel = u.vel ? { x: u.vel.x, y: u.vel.y, z: u.vel.z } : { x: 0, y: 0, z: 0 };
    }
    predictor.setOthers(stand.values());
  }

  /** Sets where the player's own hero is drawn: the true position plus whatever correction is still easing out. */
  private placeView(): void {
    const real = this.predictor!.me;
    const view = this.view!;
    const b = this.blend;
    view.prevPos.x = real.prevPos.x + b.x;
    view.prevPos.y = real.prevPos.y + b.y;
    view.prevPos.z = real.prevPos.z + b.z;
    b.x *= BLEND_PER_TICK;
    b.y *= BLEND_PER_TICK;
    b.z *= BLEND_PER_TICK;
    if (Math.abs(b.x) + Math.abs(b.y) + Math.abs(b.z) < 0.001) b.x = b.y = b.z = 0;
    view.pos.x = real.pos.x + b.x;
    view.pos.y = real.pos.y + b.y;
    view.pos.z = real.pos.z + b.z;
  }

  // ------------------------------------------------------------------ sending

  private flush(): void {
    if (this.outbox.length === 0) return;
    const w = this.writer;
    w.reset();
    writeInputs(w, this.outboxFirst, Math.max(0, this.clock.tick), this.outbox);
    this.outbox.length = 0;
    this.send(w.finish());
  }

  private send(data: Uint8Array): void {
    this.bytesOut += data.length;
    this.transport.send(data);
  }

  private measure(now: number): void {
    const s = this.stats;
    s.viewDelayMs = this.clock.delay * TICK_MS;
    s.inputMarginMs = this.pacer.margin;
    s.tickSpeed = this.pacer.speed;
    s.pendingInputs = this.predictor?.pending ?? 0;
    s.stalled = now - this.lastHeard > STALL_AFTER_MS;
    const span = now - this.rateSince;
    if (span >= 1000) {
      s.kilobytesInPerSecond = this.bytesIn / span;
      s.kilobytesOutPerSecond = this.bytesOut / span;
      this.bytesIn = this.bytesOut = 0;
      this.rateSince = now;
    }
  }

  // ----------------------------------------------------------------- reading

  /**
   * Everything that happened since the last call, to drive graphics and sound.
   * It arrives in step with what is drawn: this player's own actions at once,
   * everyone else's at the moment they are shown.
   */
  drainEvents(): WorldEvent[] {
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  /**
   * The server's verdict on things this player did or had done to them (a hit
   * landed, damage taken, a kill), handed over the moment it arrives rather
   * than when it is drawn. Use it for hit markers, damage numbers and hurt
   * flashes. The same events turn up later in `drainEvents` marked `early`.
   */
  drainFeedback(): SimEvent[] {
    const out = this.feedback.slice();
    this.feedback.length = 0;
    return out;
  }
}

/** True for an outcome that involves this player directly. */
const isEarly = (e: IncomingEvent, me: number): boolean => {
  const ev = e.ev;
  if (!isServerDecided(ev.type)) return false;
  return e.cause === me || ev.target === me || ev.unit === me || ev.source === me;
};

