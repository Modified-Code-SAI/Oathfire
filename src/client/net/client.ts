// A player's connection to a match. This is the one object the rest of the
// game talks to for online play: see README.md in this folder for how to wire
// it to the screen.

import { type BoonId, isBoonId } from '../../sim/boons';
import { type ItemId, isItemId } from '../../sim/itemStore';
import { BODY, type Body, DT, TICK_RATE } from '../../sim/data';
import type { MapDef } from '../../sim/map';
import type { ObjectiveEvent, RaidEvent } from '../../sim/modes';
import { type BotLevelId, MAPS, type RoomGame, TEAM_COUNT } from '../../sim/net/arena';
import { NEWS, type NewsEvent, OBJECTIVE_LIST, RAID_NEWS, type RaidNewsEvent, cartOnRoad } from '../../sim/net/objective';
import { isServerDecided } from '../../sim/net/events';
import { type CallId, isCallId } from '../../sim/calls';
import { type EmoteId, isEmoteId } from '../../sim/emotes';
import { cleanChat } from '../../sim/chat';
import type { CardInfo } from '../../sim/card';
import {
  type BoonOffer,
  type BoonPick,
  type BuyItemAsk,
  type CallAsk,
  type CallHeard,
  type EmoteAsk,
  type EmoteSeen,
  DEFAULT_PORT,
  type Bye,
  type Hello,
  type LevelAsk,
  MAX_CLIENT_MESSAGE_BYTES,
  type NextAsk,
  type NextPlace,
  GAP_NEVER,
  LATE_TOO_EARLY,
  MSG,
  PROTOCOL_VERSION,
  type Pick,
  type RaidNews,
  REFUSALS,
  RULES_MARK,
  type RefusalCode,
  type RoomLevel,
  type Said,
  type SayAsk,
  SOCKET_PATH,
  type SeatNote,
  type SeatInfo,
  type ServerText,
  type Standing,
  TICK_MS,
  type Welcome,
  quantizeInput,
  readSnapshotHeader,
  sameRules,
  writeInputs,
  writePing,
} from '../../sim/net/protocol';
import type { RaidWireFrame, RaidWireHeroExtra } from '../../sim/net/raidWire';
import type { IncomingEvent } from '../../sim/net/snapshot';
import { ByteReader, ByteWriter } from '../../sim/net/wire';
import { MapCollision, type Pose, type RayHit, initPhysics } from '../../sim/physics';
import type { Barrier, Draught, EffectKind, InputCmd, Projectile, SimEvent, Strike, Unit, Zone } from '../../sim/types';
import { type V3, aimDir, rayUprightRect } from '../../sim/vec';
import { CartTrack } from './cart';
import { Pacer, SAFE_MARGIN_MS, ViewClock } from './clock';
import { Predictor, type ServerWord } from './predict';
import { RemoteWorld, STALE_EVENT_TICKS } from './remote';
import { type LagOptions, type Transport, openSocket, withLag } from './transport';

export interface ConnectOptions {
  /** Where the match server is, for example `ws://localhost:8787/play`. */
  url: string;
  name: string;
  /** One of the hero ids in the rules, such as `pyromancer`. */
  hero: string;
  /** Which version of the hero to show. Left out, the hero's usual one. */
  body?: Body;
  /** The form chosen for each of the hero's buttons, by its place in that button's list. Left out, the standard ones. */
  build?: Hello['build'];
  /** A friend's room code, or leave out to start a new room with bots. */
  room?: string | null;
  /** The player's sign-in token, if they are signed in, so the server can check their forms against their save. */
  token?: string | null;
  /** The title worn as the hero, by its place in the hero's titles (src/sim/mastery.ts), shown to everyone in the room. Left out or -1, none. */
  title?: number | null;
  /** The player's card (src/sim/card.ts), shown to everyone in the room. */
  card?: CardInfo | null;
  /** What a new room is to be played for, and on which map. Joining a friend's room, it plays what that room plays. */
  game?: RoomGame | null;
  map?: string | null;
  /** Opening a private room: false to leave the seats nobody plays empty rather than give them to bots. */
  bots?: boolean | null;
  /** Opening a duel: how many heroes on each side, 1 or 2. */
  duelSize?: number | null;
  /** Opening a room, Quick play's too: how well its bots play. Joining a friend's room, its bots play as set there. */
  level?: BotLevelId | null;
  /** Pretend the connection is slow, to feel what that is like. */
  simulate?: LagOptions;
  /** For tests: a clock in milliseconds and a ready-made connection. */
  now?: () => number;
  transport?: Transport;
  /** Milliseconds to wait for the server before giving up. */
  timeoutMs?: number;
  /** The team to play on, 0 or 1, if it has room. Left out, the server seats the player beside the people already there. */
  team?: number | null;
  /** Quick play: with no room code, a seat in an open room where other people already play, or a new open room. */
  quick?: boolean;
  /** With Quick play, the room being left to play something else, so as not to be put straight back in it. */
  leaving?: string | null;
  /** With a room code: the key from an earlier welcome to it (`NetClient.key`), to take back the same seat. */
  key?: string | null;
  /**
   * With a room code and its key: if the server no longer has the room (it was updated since), open it again under
   * the same code, played for `game` on `map` with `bots` and `quick` as it was. The match in it starts afresh.
   */
  reopenRoom?: boolean;
  /** For tests, with `transport`: opens another connection to the same server, for moving to a fresh link. */
  reopen?: () => Transport;
  /** How long a connection is kept before the game moves to a fresh one. Left out, `RENEW_AFTER_MS`. */
  renewAfterMs?: number;
}

/** Why the server would not seat the player, in words that can be shown, with the server's code for it when it gave one. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly code: RefusalCode | null = null,
  ) {
    super(message);
  }
}

/** What a player asks to change to in the room they are in. */
export type PickAsk = Omit<Pick, 't'>;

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
  /**
   * The shortest of the last few round trips, in milliseconds: how far away the server is, leaving out pings held
   * up behind a hiccup, which lengthen `pingMs` for a while.
   */
  pingLowMs: number;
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
  /** Milliseconds since the server last said anything. */
  quietMs: number;
  /** Moves to a fresh connection made without a break, before the host cut the old one. */
  renewals: number;
  /** Rolling packet / snapshot loss percentage over the recent window (0 to 100). */
  lossPct: number;
  /** Rolling RTT / arrival jitter in milliseconds. */
  jitterMs: number;
}

/**
 * The match as this player sees it. It has the same shape the renderer reads
 * from the offline rules world: lists of units, projectiles, strikes, zones
 * and barriers, each thing with `pos` (and `prevPos` to glide from where it
 * moves), and the same questions answered about a unit.
 */
export class NetWorld {
  /** The server tick other players are drawn at. */
  tick = 0;
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  readonly strikes: Strike[] = [];
  readonly zones: Zone[] = [];
  readonly barriers: Barrier[] = [];
  readonly draughts: Draught[] = [];
  /** Every list of things in the match by name, including any the rules add later. */
  readonly lists = new Map<string, { id: number }[]>([
    ['units', this.units],
    ['projectiles', this.projectiles],
    ['strikes', this.strikes],
    ['zones', this.zones],
    ['barriers', this.barriers],
    ['draughts', this.draughts],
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

  /** The tick a unit's timers are measured against: the player's own hero runs ahead of everyone else. */
  tickOf(u: Unit): number {
    return u === this.me ? this.myTick : this.tick;
  }

  isFrozen(u: Unit): boolean {
    return u.frozenUntil > this.tickOf(u);
  }

  isStunned(u: Unit): boolean {
    return u.stunnedUntil > this.tickOf(u);
  }

  hasEffect(u: Unit, kind: EffectKind, ability?: string): boolean {
    const now = this.tickOf(u);
    for (const e of u.effects) {
      if (e.kind === kind && e.until > now && (ability === undefined || e.ability === ability)) return true;
    }
    return false;
  }

  isPhased(u: Unit): boolean {
    return this.hasEffect(u, 'phased');
  }

  isStealthed(u: Unit): boolean {
    return this.hasEffect(u, 'stealth');
  }

  isEnemy(a: Unit, b: Unit): boolean {
    return a.team !== b.team;
  }

  eye(u: Unit): V3 {
    return { x: u.pos.x, y: u.pos.y + BODY.eyeHeight, z: u.pos.z };
  }

  center(u: Unit): V3 {
    return { x: u.pos.x, y: u.pos.y + u.height / 2, z: u.pos.z };
  }

  aim(u: Unit): V3 {
    return aimDir(u.yaw, u.pitch);
  }

  /**
   * How far a shot by `team` travels along a ray before the map or an enemy barrier stops it,
   * answered as the rules world answers it, from what this player has been shown. Effects that
   * draw a shot's length ask this, so that a beam stops at the wall it would stop at.
   */
  shotReach(team: number, origin: V3, dir: V3, range: number): { distance: number; wall: RayHit | null; barrier: Barrier | null } {
    const wall = this.collision.raycast(origin, dir, range);
    let distance = wall ? wall.distance : range;
    let guard: Barrier | null = null;
    for (const b of this.barriers) {
      if (b.team === team) continue;
      const t = rayUprightRect(origin, dir, b.pos, b.yaw, b.halfWidth, b.halfHeight);
      if (t >= 0 && t <= distance) {
        guard = b;
        distance = t;
      }
    }
    return guard ? { distance, wall: null, barrier: guard } : { distance, wall, barrier: null };
  }

  /** Used by the connection to refresh the lists each frame. */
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

/**
 * How long a connection to the match server is kept before the game moves to a fresh one. The host the server runs
 * on ends every connection after an hour (Cloud Run's longest request), so a while before that the game opens a new
 * one to the same seat, carries on over it and lets the old one go, and nobody playing sees a thing.
 */
const RENEW_AFTER_MS = 50 * 60_000;
/** A move to a fresh connection that did not work out is tried again this much later, while the old one lasts. */
const RENEW_RETRY_MS = 60_000;
/** A fresh connection that has not been welcomed in this long is given up on. */
const RENEW_WAIT_MS = 8000;
/**
 * Once the fresh connection is welcomed, the old one has only a moment's worth left to say. If it has not finished
 * this long after, whatever it still holds is let go, and the fresh connection's word taken in.
 */
const OLD_WAIT_MS = 1500;

/** A move to a fresh connection, under way. */
interface Renewal {
  /** The fresh connection. */
  link: Transport;
  /** The connection being let go of, which goes on being listened to until it has said all it has to say. */
  old: Transport;
  /** True once the hello has gone out over the fresh connection. */
  greeted: boolean;
  /** True once the server has welcomed the fresh connection to the seat: inputs go over it from then on. */
  welcomed: boolean;
  welcomedAt: number;
  /** True once the old connection has finished: the server has said it was taken over from, or it has closed. */
  oldDone: boolean;
  /** Why the old connection closed, if it closed on its own. */
  reason: string;
  /** Snapshots that came over the fresh connection before the old one had finished. */
  held: { data: Uint8Array; at: number }[];
  startedAt: number;
}

/** Stops listening to a connection and closes it. */
const letGo = (link: Transport): void => {
  link.onMessage = () => {};
  link.onClose = () => {};
  link.close();
};

/** The most inputs made in one drawn frame. More time than that has gone by only after a stutter. */
const MAX_TICKS_PER_FRAME = 8;
/** Before the timing is known, make inputs for this many ticks past the newest snapshot, on top of the round trip. */
const START_LEAD = 2;
/** Inputs arriving this much earlier than needed are held back rather than gently slowed. */
const HOLD_ABOVE_MS = 150;
const PING_EVERY_MS = 1000;
/** Round trips kept for `NetStats.pingLowMs`: a few seconds' worth. */
const PINGS_KEPT = 5;
const STALL_AFTER_MS = 1500;
/** Nothing at all from the server for this long while the game is drawn, and the link is taken to have dropped. */
const SILENT_AFTER_MS = 6000;
/**
 * This many messages waiting for a frame means none is being drawn: about two seconds' worth, where a game that
 * draws takes them in every frame and leaves a handful at most.
 */
const UNSEEN_MESSAGES = TICK_RATE * 2;
/**
 * How far behind the newest word the drawn world is brought while no frames are drawn, in ticks: as long as
 * something that happened is still shown, and the furthest back the view ever sits.
 */
const UNSEEN_KEPT_TICKS = STALE_EVENT_TICKS + 16;
/** The most things waiting to be shown that are kept for a frame that has not come. */
const UNSHOWN_MAX = 512;
/** Predicting further ahead than this without an answer is pointless; wait instead. */
const MAX_PENDING = 150;
/** The longest gap between frames that is counted in full. Past this the game was away, not stuttering. */
const MAX_GAP_SECONDS = 30;
/** A non-knocked correction this large (or a respawn/teleport) is hard-snapped rather than smoothed. */
export const SNAP_DISTANCE = 1.2;
/** Exponential smoothing time constant (seconds) for minor non-knocked reconciliation corrections (100 ms, within 80-120 ms). */
export const BLEND_TAU = 0.1;
/**
 * A knock from someone else is only heard of a round trip after it landed, by when the hero should already
 * be well on their way. They catch up over about a fifth of a second, so that it reads as a shove: caught
 * up in a tenth, it was a jerk three times the speed of the knock, and over 3 m a jump.
 */
export const KNOCK_BLEND_TAU = 0.22;
/** A knock is caught up with, not jumped to, unless the hero is this far from where they are drawn. */
export const KNOCK_SNAP_DISTANCE = 8;
/** Rolling window (ms) over which packet/snapshot loss percentage is measured. */
const LOSS_WINDOW_MS = 5000;

/** Decays a visual reconciliation error offset exponentially over `dtSeconds` with time constant `tauSeconds`. */
export const decayBlend = (blend: V3, dtSeconds: number, tauSeconds: number, grounded: boolean): void => {
  const dt = Math.max(0, dtSeconds);
  if (dt > 0 && tauSeconds > 0) {
    const keep = Math.exp(-dt / tauSeconds);
    blend.x *= keep;
    blend.y *= keep;
    blend.z *= keep;
  }
  // Never drawn sunk into the ground the hero stands on, as one still catching up with a knock could be on landing.
  if (grounded && blend.y < 0) blend.y = 0;
  if (Math.abs(blend.x) + Math.abs(blend.y) + Math.abs(blend.z) < 0.001) blend.x = blend.y = blend.z = 0;
};

export class NetClient {
  /** Opens a connection and resolves once the match is ready to draw. */
  static async connect(options: ConnectOptions): Promise<NetClient> {
    await initPhysics();
    const now = options.now ?? (() => performance.now());
    const lag = options.simulate && (options.simulate.latencyMs > 0 || (options.simulate.jitterMs ?? 0) > 0) ? options.simulate : null;
    const open = (made?: Transport): Transport => {
      const link = made ?? openSocket(options.url);
      return lag ? withLag(link, lag) : link;
    };
    const transport = open(options.transport);
    const client = new NetClient(transport, now);
    // A fresh connection to the same server, for moving to before the host cuts this one.
    const reopen = options.reopen;
    client.reopen = reopen ? () => open(reopen()) : options.transport ? null : () => open();
    client.renewAfterMs = options.renewAfterMs ?? RENEW_AFTER_MS;
    return new Promise<NetClient>((resolve, reject) => {
      const waitMs = options.timeoutMs ?? 15000;
      const giveUp = (): void => {
        client.close();
        reject(new Error('Could not reach the match server.'));
      };
      let timer = setTimeout(giveUp, waitMs);
      // Once the server has answered, the player has a seat, and what is left is this game's own work of raising
      // the map, which a slow machine can take a while over: the wait starts again, and is longer.
      client.onWelcome = () => {
        clearTimeout(timer);
        timer = setTimeout(giveUp, Math.max(waitMs, 30000));
      };
      client.onReady = () => {
        clearTimeout(timer);
        resolve(client);
      };
      client.onRefused = (message, code) => {
        clearTimeout(timer);
        reject(new Refused(message, code));
      };
      transport.onOpen = () => {
        client.helloAt = now();
        const hello: Hello = {
          t: 'hello',
          v: PROTOCOL_VERSION,
          ...(RULES_MARK ? { rules: RULES_MARK } : {}),
          name: options.name,
          hero: options.hero,
          body: options.body ?? null,
          build: options.build ?? null,
          room: options.room?.trim() ? options.room.trim().toUpperCase() : null,
          game: options.game ?? null,
          map: options.map ?? null,
        };
        if (options.team === 0 || options.team === 1) hello.team = options.team;
        if (options.token) hello.token = options.token;
        if (typeof options.title === 'number' && options.title >= 0) hello.title = options.title;
        if (options.card) hello.card = options.card;
        if (options.quick && !hello.room) {
          hello.quick = true;
          if (options.leaving) hello.leaving = options.leaving;
        }
        if (options.key && hello.room) hello.key = options.key;
        if (typeof options.bots === 'boolean' && !hello.room && !hello.quick) hello.bots = options.bots;
        const size = options.duelSize === 2 ? 2 : options.duelSize === 1 ? 1 : null;
        if (size && hello.game === 'duel' && !hello.room && !hello.quick) hello.duelSize = size;
        if (options.reopenRoom && hello.key) {
          // What the room was, should it have to be opened again.
          hello.reopen = true;
          if (options.quick) hello.quick = true;
          if (typeof options.bots === 'boolean') hello.bots = options.bots;
          if (size && hello.game === 'duel') hello.duelSize = size;
        }
        if (options.level && (!hello.room || hello.reopen)) hello.level = options.level;
        client.hello = hello;
        transport.send(JSON.stringify(hello));
      };
    });
  }

  /** The code a friend types to join this room. */
  room = '';
  /** Takes this player's seat back if the connection drops: pass it as `key` when connecting to the same room. */
  key = '';
  /** True if the room is open to Quick play, false if only those with its code can join. */
  quick = false;
  /**
   * True once the connection has ended without the server saying why: most likely the link dropped, and the
   * seat is being kept, so joining the room again with `key` takes it back. False for a refusal or a goodbye.
   */
  dropped = false;
  /**
   * Where the room went once it moved on to its next match (`RoomMove`): the connection has ended, and the game is
   * to come straight back to the room under its code with `key`, to be seated there. Null otherwise.
   */
  moveTo: NextPlace | null = null;
  /** What the room is played for. */
  game: RoomGame = 'skirmish';
  /** False for a room of people only, where seats nobody plays stand empty. */
  bots = true;
  /** True for Co-op Raid rooms where all seated heroes share team 0. */
  coop = false;
  /** True for a room with practice rules: free play, where no score is kept and any form can be tried. */
  practice = false;
  roster: SeatInfo[] = [];
  seat = -1;
  /** A change of hero or team this player asked for that the server is holding until they are at their gate. */
  waiting: SeatNote['waiting'] = null;
  map!: MapDef;
  world!: NetWorld;
  readonly stats: NetStats = {
    pingMs: 0,
    pingLowMs: 0,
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
    quietMs: 0,
    renewals: 0,
    lossPct: 0,
    jitterMs: 0,
  };
  /** The score, the clock and each seat's tally, once the server has sent them. */
  standing: Standing | null = null;
  /** Called when the list of who is in which seat changes. */
  onRoster: (roster: SeatInfo[]) => void = () => {};
  /** Called when the score changes, a match is decided or the next one starts. */
  onStanding: (standing: Standing) => void = () => {};
  /** Called once if the connection ends, with a reason that can be shown to the player. */
  onClose: (reason: string) => void = () => {};
  /** Called when the server answers a pick: the seat may be another, and a change may be waiting. */
  onSeat: (note: SeatNote) => void = () => {};
  /** Called when a team mate makes a call (src/sim/calls.ts). */
  onCall: (call: CallHeard) => void = () => {};
  /** A line of chat said in the room to this player: by their team, by anyone to everyone, or by themselves. */
  onSaid: (said: Said) => void = () => {};
  /** Called when someone else in the match makes an emote (src/sim/emotes.ts). */
  onEmote: (emote: EmoteSeen) => void = () => {};
  /** Called when the server offers Oath Boons during a Raid Boon Draft. */
  onBoonOffer: (offer: BoonOffer) => void = () => {};
  /** Called when the server sends a high-level Raid announcement (`RaidNews`). */
  onRaidNews: (news: RaidNews) => void = () => {};

  private onReady: () => void = () => {};
  private onWelcome: () => void = () => {};
  private onRefused: (message: string, code: RefusalCode | null) => void = () => {};
  private ready = false;
  private closed = false;
  private welcome: Welcome | null = null;

  private readonly inbox: { data: Uint8Array; at: number; fresh: boolean }[] = [];
  private remote = new RemoteWorld();
  private clock = new ViewClock(1);
  private readonly pacer = new Pacer();
  private predictor: Predictor | null = null;
  private view: Unit | null = null;
  private readonly blend = { x: 0, y: 0, z: 0 };
  /** Exponential smoothing time constant (seconds): quicker for minor nudges, slower for knockbacks. */
  private blendTau = BLEND_TAU;
  private acc = 0;
  /** The usual time between drawn frames, in milliseconds. */
  private frameMs = TICK_MS;

  private helloAt = -1;
  private firstRoundTripMs = 0;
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
  /** The last few round trips, newest last. */
  private readonly pings: number[] = [];
  /** Previous RTT sample (ms) for RTT jitter calculation, or -1 before the first pong. */
  private lastRtt = -1;
  /** Smoothed RTT jitter (ms). */
  private rttJitter = 0;
  /** Previous snapshot server tick and arrival timestamp (ms) for inter-arrival jitter & gap detection. */
  private lastSnapTick = -1;
  private lastSnapAt = -1;
  /** Smoothed snapshot inter-arrival jitter (ms). */
  private arrivalJitter = 0;
  /** Recent packet/snapshot outcomes for rolling `lossPct` over `LOSS_WINDOW_MS`. */
  private readonly lossLog: { at: number; expected: number; lost: number }[] = [];
  /** The newest count of ids the server has sent for this player's hero. */
  private lastIds = 0;

  private readonly events: WorldEvent[] = [];
  private readonly feedback: SimEvent[] = [];
  /** What the objective's rules have announced, in step with the picture, and not yet handed out. */
  private readonly news: ObjectiveEvent[] = [];
  /** Raid events received via snapshots (`RAID_NEWS`) or server text (`raidNews`), oldest first. */
  private readonly raidNewsQueue: RaidEvent[] = [];
  /** Most recent server `boonOffer` message for this seat while a draft is open. */
  private boonOfferState: { choices: BoonId[]; expiresAtMs: number } | null = null;
  /** Where the server has the fire cart, in a room that plays for one. */
  private cart: CartTrack | null = null;
  private readonly outbox: InputCmd[] = [];
  private outboxFirst = 0;
  private readonly writer = new ByteWriter(256);

  private lastPing = -Infinity;
  private lastHeard = 0;
  private bytesIn = 0;
  private bytesOut = 0;
  private rateSince = 0;

  /** The hello this game was seated with, said again over a fresh connection along with the seat's key. */
  private hello: Hello | null = null;
  /** Opens another connection to the same server, or null where this game cannot. */
  private reopen: (() => Transport) | null = null;
  private renewAfterMs = RENEW_AFTER_MS;
  /** When the game next moves to a fresh connection. */
  private renewAt = Infinity;
  private renewal: Renewal | null = null;
  /** True until the first snapshot over a fresh connection is taken in: it starts the stream again from nothing. */
  private restartStream = false;

  private constructor(
    /** The connection inputs and requests go out over. */
    private link: Transport,
    private readonly now: () => number,
  ) {
    link.onMessage = (data) => this.heard(link, data);
    link.onClose = (reason) => this.lost(link, reason);
    this.lastHeard = now();
    this.rateSince = now();
  }

  /** This player's own hero, positioned for drawing. Same as `world.me`. */
  get me(): Unit {
    return this.world.me;
  }

  /**
   * Asks to play another hero, version or set of forms, or on the other team, without leaving the room. The
   * server makes the change at the player's gate, and answers through `onSeat`.
   */
  pick(ask: PickAsk): void {
    if (this.closed || !this.ready) return;
    const text: Pick = { t: 'pick', hero: ask.hero, body: ask.body, build: ask.build ?? null, team: ask.team ?? null };
    if (ask.token) text.token = ask.token;
    if (typeof ask.title === 'number') text.title = ask.title;
    if (ask.card) text.card = ask.card;
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.link.send(json);
  }

  /** True if the server passes team calls on, so that it is worth sending them. */
  get calls(): boolean {
    return this.welcome?.calls === true;
  }

  /** Tells the player's team a call, with the spot pointed at and the foe named for a ping. */
  call(call: CallId, at: { x: number; y: number; z: number } | null = null, unit: number | null = null): void {
    if (this.closed || !this.ready || !this.calls) return;
    const text: CallAsk = { t: 'call', call };
    if (at) text.at = { x: Math.round(at.x * 100) / 100, y: Math.round(at.y * 100) / 100, z: Math.round(at.z * 100) / 100 };
    if (unit !== null) text.unit = unit;
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.link.send(json);
  }

  /** True if the server passes emotes on, so that it is worth sending them. */
  get emotes(): boolean {
    return this.welcome?.emotes === true;
  }

  /** Shows everyone else in the match the player's emote. */
  emote(emote: EmoteId): void {
    if (this.closed || !this.ready || !this.emotes) return;
    const text: EmoteAsk = { t: 'emote', emote };
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.link.send(json);
  }

  /** True if people in this room can chat: a room of friends, on a server that passes chat on. */
  get chat(): boolean {
    return this.welcome?.chat === true && !this.quick;
  }

  /**
   * Says a line of chat to the player's team, or with `all` to everyone in the room. It shows once the server passes
   * it back (`onSaid`), as it does for everyone it goes to. Made plain and cut short here as the server would, and
   * short enough in bytes that the server reads it however many each character takes.
   */
  say(line: string, all: boolean): void {
    if (this.closed || !this.ready || !this.chat) return;
    const clean = cleanChat(line);
    if (!clean) return;
    const chars = [...clean];
    let json = '';
    for (;;) {
      const text: SayAsk = { t: 'say', text: chars.join(''), all };
      json = JSON.stringify(text);
      if (new TextEncoder().encode(json).length <= MAX_CLIENT_MESSAGE_BYTES || chars.length === 0) break;
      chars.pop();
    }
    if (chars.length === 0) return;
    this.bytesOut += json.length;
    this.link.send(json);
  }

  /** True if players in this room can pick what it plays next (`NextAsk`): a room of friends on a server that takes it. */
  get picksNext(): boolean {
    return this.welcome?.next === true && !this.quick;
  }

  /** Asks for the room's next match to be played for `game`, on `map` for an objective mode. Everyone in it is told. */
  askNext(game: RoomGame, map: string | null): void {
    if (this.closed || !this.ready || !this.picksNext) return;
    const text: NextAsk = { t: 'next', game, map };
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.link.send(json);
  }

  /** How well the room's bots play, and who set it, as the server last said. Null in a room without bots, or on an older server. */
  get roomLevel(): RoomLevel | null {
    return this.standing?.level ?? null;
  }

  /** True if players in this room can set how well its bots play (`LevelAsk`): a room of friends with bots. */
  get setsLevel(): boolean {
    return this.roomLevel !== null && !this.quick;
  }

  /** Asks for the room's bots to play as well as `level` says, from now on. Everyone in it is told. */
  askLevel(level: BotLevelId): void {
    if (this.closed || !this.ready || !this.setsLevel || this.roomLevel?.level === level) return;
    const text: LevelAsk = { t: 'level', level };
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.link.send(json);
  }

  /** Selects an offered Oath Boon during a Raid Boon Draft (`BoonPick`). */
  sendBoonPick(boon: BoonId): void {
    if (this.closed || !this.ready || !isBoonId(boon)) return;
    const text: BoonPick = { t: 'boonPick', boon };
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.boonOfferState = null;
    this.link.send(json);
  }

  /** Requests an Item Store purchase from the authoritative match server (`BuyItemAsk`). */
  sendBuyItem(item: ItemId): void {
    if (this.closed || !this.ready || !isItemId(item)) return;
    const text: BuyItemAsk = { t: 'buyItem', item };
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    this.link.send(json);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.closeLinks();
    this.predictor?.dispose();
  }

  /** Leaves the room on purpose: the server is told, so that the seat goes to a bot at once rather than being kept. */
  leave(): void {
    if (this.closed) return;
    if (this.ready) {
      const bye = JSON.stringify({ t: 'bye' } satisfies Bye);
      this.link.send(bye);
      // Moving to a fresh connection, whose hello may reach the server first: it hears the goodbye there too.
      const renewal = this.renewal;
      if (renewal?.greeted && renewal.link !== this.link) renewal.link.send(bye);
    }
    this.close();
  }

  /** Closes the connection, and any other this game has open to the server. */
  private closeLinks(): void {
    const renewal = this.renewal;
    this.renewal = null;
    if (renewal) {
      letGo(renewal.link);
      letGo(renewal.old);
    }
    this.link.close();
  }

  private ended(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    const renewal = this.renewal;
    this.renewal = null;
    if (renewal) {
      letGo(renewal.link);
      letGo(renewal.old);
    }
    this.predictor?.dispose();
    this.dropped = this.ready;
    if (!this.ready) this.onRefused(reason, null);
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
      } else if (text.t === 'standing') {
        this.standing = text;
        if (this.ready) this.onStanding(text);
      } else if (text.t === 'seat') {
        this.seat = text.seat;
        this.waiting = text.waiting;
        if (this.ready) this.onSeat(text);
      } else if (text.t === 'call') {
        if (this.ready && isCallId(text.call)) this.onCall(text);
      } else if (text.t === 'emote') {
        if (this.ready && isEmoteId(text.emote) && Number.isInteger(text.seat)) this.onEmote(text);
      } else if (text.t === 'said') {
        if (this.ready && typeof text.text === 'string' && typeof text.name === 'string' && Number.isInteger(text.seat)) this.onSaid(text);
      } else if (text.t === 'boonOffer') {
        const choices = Array.isArray(text.choices) ? text.choices.filter(isBoonId) : [];
        const deadlineSec = typeof text.deadlineSec === 'number' && Number.isFinite(text.deadlineSec) ? Math.max(0, text.deadlineSec) : 0;
        this.boonOfferState = choices.length > 0 ? { choices, expiresAtMs: this.now() + deadlineSec * 1000 } : null;
        if (this.ready) this.onBoonOffer(text);
      } else if (text.t === 'raidNews') {
        if (text.event && typeof text.event === 'object' && typeof text.event.type === 'string') {
          if (text.event.type === 'stageChange' && text.event.to !== 'boonDraft') {
            this.boonOfferState = null;
          }
          if (this.raidNewsQueue.length < UNSHOWN_MAX) this.raidNewsQueue.push(text.event);
          if (this.ready) this.onRaidNews(text);
        }
      } else if (text.t === 'move') {
        // The room has moved on to its next match somewhere else. The server closes this connection next: the game
        // comes back to the room there, rather than taking this for a dropped link.
        if (!this.ready) return;
        this.moveTo = { game: text.game, map: text.map ?? null };
        this.closed = true;
        this.dropped = false;
        this.closeLinks();
        this.predictor?.dispose();
        this.onClose('The room moves on to its next match.');
      } else if (text.t === 'error') {
        const message = text.message || REFUSALS[text.code] || 'The server closed the connection.';
        // The connection being moved from has been taken over from by the fresh one: it has said all it will.
        if (text.code === 'replaced' && this.renewal) {
          this.oldDone(this.renewal, '');
          return;
        }
        this.closed = true;
        // A connection that could not keep up gets its seat kept, as a dropped one does.
        this.dropped = this.ready && text.code === 'too-slow';
        this.closeLinks();
        this.predictor?.dispose();
        if (!this.ready) this.onRefused(message, text.code ?? null);
        else this.onClose(message);
      }
      return;
    }
    this.bytesIn += data.length;
    if (data.length === 0) return;
    if (data[0] === MSG.PONG) {
      if (data.length >= 9) {
        const rtt = Math.max(0, this.now() - new ByteReader(data.subarray(1)).f64());
        this.stats.pingMs = this.stats.pingMs === 0 ? rtt : this.stats.pingMs + (rtt - this.stats.pingMs) * 0.2;
        if (this.lastRtt >= 0) {
          const delta = Math.abs(rtt - this.lastRtt);
          this.rttJitter = this.rttJitter === 0 ? delta : this.rttJitter + (delta - this.rttJitter) * 0.25;
        }
        this.lastRtt = rtt;
        this.pings.push(rtt);
        if (this.pings.length > PINGS_KEPT) this.pings.shift();
        this.stats.pingLowMs = Math.min(...this.pings);
      }
      return;
    }
    if (data[0] !== MSG.SNAPSHOT) return;
    this.queue(data, this.lastHeard);
    this.keepLinked();
  }

  /** Files a snapshot to be taken in. The first over a fresh connection starts the stream again. */
  private queue(data: Uint8Array, at: number): void {
    this.inbox.push({ data, at, fresh: this.restartStream });
    this.restartStream = false;
    // Until the game loop is running, nobody else will look at the inbox.
    if (!this.ready) this.pump();
    else if (this.inbox.length > UNSEEN_MESSAGES) this.takeUnseen();
  }

  // ------------------------------------------------------- keeping the link

  /** A message over one of this game's connections. One that has been let go of is not listened to. */
  private heard(link: Transport, data: Uint8Array | string): void {
    const renewal = this.renewal;
    if (renewal) {
      if (link === renewal.link) this.heardFresh(renewal, data);
      else if (link === renewal.old) this.incoming(data);
    } else if (link === this.link) this.incoming(data);
  }

  /** One of this game's connections has closed. */
  private lost(link: Transport, reason: string): void {
    const renewal = this.renewal;
    if (renewal) {
      if (link === renewal.link) this.renewFailed(renewal, reason, null);
      else if (link === renewal.old) this.oldDone(renewal, reason);
    } else if (link === this.link) this.ended(reason);
  }

  /** Moves to a fresh connection when it is time to, and gives up on one that the server has not answered. */
  private keepLinked(): void {
    if (this.closed || !this.ready) return;
    const now = this.now();
    const renewal = this.renewal;
    if (renewal) {
      if (!renewal.welcomed && now - renewal.startedAt > RENEW_WAIT_MS) this.renewFailed(renewal, '', null);
      else if (renewal.welcomed && now - renewal.welcomedAt > OLD_WAIT_MS) this.oldDone(renewal, '');
    } else if (now >= this.renewAt) this.renew();
  }

  /**
   * Opens a fresh connection to the same seat. The server hands the seat over to it and tells the old one it was
   * taken over from; inputs go over the fresh one from its welcome, and what it sends is taken in once the old one
   * has finished, so that nothing arrives out of turn.
   */
  private renew(): void {
    this.renewAt = Infinity;
    const hello = this.hello;
    if (!this.reopen || !hello || !this.key) return;
    let link: Transport;
    try {
      link = this.reopen();
    } catch {
      this.renewAt = this.now() + RENEW_RETRY_MS;
      return;
    }
    const renewal: Renewal = { link, old: this.link, greeted: false, welcomed: false, welcomedAt: 0, oldDone: false, reason: '', held: [], startedAt: this.now() };
    this.renewal = renewal;
    link.onOpen = () => {
      if (this.renewal !== renewal) return;
      // Back to the seat by its key, as after a dropped link, with nothing in it that would seat anyone else.
      const again: Hello = { t: 'hello', v: hello.v, ...(hello.rules ? { rules: hello.rules } : {}), name: hello.name, hero: hello.hero, body: hello.body, build: hello.build, room: this.room, game: null, map: null, key: this.key };
      link.send(JSON.stringify(again));
      renewal.greeted = true;
    };
    link.onMessage = (data) => this.heard(link, data);
    link.onClose = (reason) => this.lost(link, reason);
  }

  /** A message over the fresh connection. */
  private heardFresh(renewal: Renewal, data: Uint8Array | string): void {
    if (this.closed) return;
    this.lastHeard = this.now();
    if (!renewal.welcomed) {
      // The server's first word is a welcome to the seat or a refusal.
      if (typeof data !== 'string') return;
      let text: ServerText;
      try {
        text = JSON.parse(data) as ServerText;
      } catch {
        return;
      }
      if (text.t === 'error') this.renewFailed(renewal, text.message ?? '', text.code ?? null);
      else if (text.t === 'welcome') {
        if (text.v !== PROTOCOL_VERSION || text.room !== this.room || text.seat !== this.seat || text.map !== this.map.id) {
          this.renewFailed(renewal, '', null);
          return;
        }
        renewal.welcomed = true;
        renewal.welcomedAt = this.now();
        this.link = renewal.link;
        if (typeof text.key === 'string') this.key = text.key;
        this.roster = text.roster;
        this.onRoster(this.roster);
        if (renewal.oldDone) this.renewed(renewal);
      }
      return;
    }
    if (!renewal.oldDone && typeof data !== 'string' && data.length > 0 && data[0] === MSG.SNAPSHOT) {
      renewal.held.push({ data, at: this.lastHeard });
      return;
    }
    this.incoming(data);
  }

  /** The connection being moved from has finished: told it was taken over from, or closed. */
  private oldDone(renewal: Renewal, reason: string): void {
    if (renewal.oldDone) return;
    renewal.oldDone = true;
    renewal.reason = reason;
    letGo(renewal.old);
    // Otherwise the fresh one is still on its way. If it does not come, the link has dropped.
    if (renewal.welcomed) this.renewed(renewal);
  }

  /** The move is made: the fresh connection is the only one, and what came over it is taken in. */
  private renewed(renewal: Renewal): void {
    this.renewal = null;
    this.stats.renewals++;
    this.renewAt = this.now() + this.renewAfterMs;
    this.restartStream = true;
    for (const { data, at } of renewal.held) this.queue(data, at);
  }

  /** The fresh connection did not work out. The old one carries on if it can, and the move is tried again later. */
  private renewFailed(renewal: Renewal, reason: string, code: RefusalCode | null): void {
    if (this.renewal !== renewal) return;
    this.renewal = null;
    letGo(renewal.link);
    // Once welcomed, the seat went to the fresh connection and the old one was let go: the link has dropped, and the
    // seat is kept to be taken back, as after any dropped link. So too if the old one has closed meanwhile.
    if (renewal.welcomed || renewal.oldDone) {
      letGo(renewal.old);
      this.ended(renewal.reason || reason || 'The connection to the match server was lost.');
      return;
    }
    this.link = renewal.old;
    // A server that does not know the room is not the one this match is played on: it has been updated since, and
    // fresh connections reach the new one. The old one is kept for as long as it lasts.
    this.renewAt = code === 'room-not-found' ? Infinity : this.now() + RENEW_RETRY_MS;
  }

  /**
   * Takes in what has arrived while no frames are drawn. A hidden tab draws none, yet is sent the whole match:
   * left to wait for a frame, ten minutes away were 36,000 messages, all worked through in the first frame back,
   * which held the screen still for seconds. The drawn world follows on behind the newest word by as long as
   * anything that happens stays worth showing, so a frame drawn the next moment shows exactly what it would have;
   * what happened before that is let go unshown, as it would have been.
   */
  private takeUnseen(): void {
    this.pump();
    if (this.closed || !this.predictor) return;
    this.remote.playTo(this.remote.newestTick - UNSEEN_KEPT_TICKS);
    // Whoever has just come into the drawn world is stood in it, as a frame would stand them: the next frame may
    // be one in which no tick falls due, and it must still find everyone whole (where they are, and were a step ago).
    this.remote.pose(Math.max(0, this.clock.tick));
    for (const unshown of [this.events, this.feedback, this.news, this.raidNewsQueue]) {
      if (unshown.length > UNSHOWN_MAX) unshown.splice(0, unshown.length - UNSHOWN_MAX);
    }
  }

  private welcomed(w: Welcome): void {
    // The first measure of the round trip, so the very first inputs can be timed about right.
    if (this.helloAt >= 0) this.firstRoundTripMs = Math.min(1000, Math.max(0, this.now() - this.helloAt));
    const map = MAPS[w.map];
    if (w.v !== PROTOCOL_VERSION || !sameRules(w.rules) || !map) {
      this.closed = true;
      this.closeLinks();
      this.onRefused(REFUSALS.version, 'version');
      return;
    }
    this.welcome = w;
    this.room = w.room;
    this.key = typeof w.key === 'string' ? w.key : '';
    this.quick = w.quick === true;
    this.game = w.game;
    this.bots = w.bots !== false;
    this.coop = w.coop === true;
    this.boonOfferState = null;
    this.raidNewsQueue.length = 0;
    this.roster = w.roster;
    this.seat = w.seat;
    this.practice = w.practice;
    this.map = map;
    this.clock = new ViewClock(w.snapshotEvery);
    this.world = new NetWorld(map, new MapCollision(map));
    this.cart = w.game === 'emberRun' && map.objective ? new CartTrack(map.objective) : null;
    this.renewAt = this.now() + this.renewAfterMs;
    this.onWelcome();
  }

  /** Takes in every message that has arrived since the last call. */
  private pump(): void {
    if (!this.welcome) return;
    for (const { data, at, fresh } of this.inbox) {
      try {
        this.snapshot(data, at, fresh);
      } catch (err) {
        // A message this game cannot read means the two ends disagree. Nothing after it can be trusted.
        console.error(err);
        this.closed = true;
        this.closeLinks();
        const reason = 'The game and the server fell out of step. Refresh the page to rejoin.';
        if (!this.ready) this.onRefused(reason, null);
        else this.onClose(reason);
        break;
      }
    }
    this.inbox.length = 0;
  }

  private snapshot(data: Uint8Array, at: number, fresh: boolean): void {
    const r = new ByteReader(data);
    r.u8();
    const header = readSnapshotHeader(r);
    const events = this.remote.receive(header.tick, data, r.offset, fresh);
    this.cart?.record(header.tick, cartOnRoad(this.remote.latest.items(OBJECTIVE_LIST).values()));
    this.clock.arrived(header.tick, at);
    this.stats.serverTick = header.tick;
    this.lastIds = header.ids;

    // Track rolling inter-arrival jitter and snapshot sequence gaps.
    let expected = 1;
    let missedSnaps = 0;
    if (!fresh && this.lastSnapTick >= 0 && header.tick > this.lastSnapTick) {
      const step = Math.max(1, this.welcome?.snapshotEvery ?? 1);
      const tickDelta = header.tick - this.lastSnapTick;
      expected = Math.max(1, Math.round(tickDelta / step));
      missedSnaps = Math.max(0, expected - 1);
      const arrivalDelta = Math.abs(at - this.lastSnapAt - tickDelta * TICK_MS);
      this.arrivalJitter += (arrivalDelta - this.arrivalJitter) * (1 / 16);
    }
    this.lastSnapTick = header.tick;
    this.lastSnapAt = at;

    let missedInput = false;
    const me = header.unit;
    const mine = this.remote.latest.items('units').get(me);
    if (mine) {
      const word: ServerWord = { hero: mine, tick: header.tick, gap: header.gap, ids: header.ids, lists: this.remote.latest.lists };
      const predictor = this.predictor;
      if (!predictor || predictor.me.id !== me) this.begin(word);
      else {
        // If the server has got ahead of this game, catch up with it first, so the two are talking about the same ticks.
        for (const ev of predictor.catchUp(header.tick)) this.events.push({ ev, predicted: true, early: false, cause: me });
        // What this player's own hero did was shown the moment they pressed the
        // button. Only what the server has it doing that was not shown is news.
        for (const e of events) {
          if (e.cause !== me || isServerDecided(e.ev.type)) continue;
          if (predictor.claim(header.tick - e.back, e.ev.type as string)) continue;
          this.events.push({ ev: e.ev as unknown as SimEvent, predicted: false, early: false, cause: me });
        }
        const result = predictor.reconcile(word);
        if (result.rolledBack) this.corrected(result.moved, result.teleported === true);
        for (const ev of result.late) this.events.push({ ev, predicted: true, early: false, cause: me });
        if (result.missed) {
          missedInput = true;
          this.pacer.missed();
        } else if (header.gap === 0) {
          this.pacer.report(header.inputAge);
          this.synced = true;
        }
      }
    }
    this.lateness(header.tick, header.late);
    const lateDrop = header.late > 0 && header.late !== LATE_TOO_EARLY ? 1 : 0;
    const lost = Math.min(expected, missedSnaps + (missedInput || lateDrop > 0 ? 1 : 0));
    this.lossLog.push({ at, expected, lost });

    // Things this player caused, or that happened to them, are worth knowing at once.
    for (const e of events) {
      if (isEarly(e, me)) this.feedback.push(e.ev as unknown as SimEvent);
    }

    if (!this.ready && this.predictor) {
      // Show the match as it stands straight away, rather than an empty map for the first few ticks.
      this.ready = true;
      this.clock.advance(0, at);
      this.remote.playTo(header.tick);
      this.refresh();
      this.publish();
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
  private begin(word: ServerWord): void {
    this.predictor?.dispose();
    // A duel's numbers, as the server plays them: two against two has four seats.
    const duel = this.game === 'duel';
    this.predictor = new Predictor(this.world.collision, this.map, { practice: this.practice, duel, pairs: duel && this.roster.length === 2 * TEAM_COUNT }, word);
    if (this.cart) this.predictor.followCart(this.cart);
    const real = this.predictor.me;
    // What the renderer sees: the real hero, with a drawing position that can be eased.
    const view = Object.create(real) as Unit;
    view.pos = { ...real.pos };
    view.prevPos = { ...real.pos };
    this.view = view;
    this.world.me = view;
    this.blend.x = this.blend.y = this.blend.z = 0;
    this.outbox.length = 0;
    if (!this.synced) this.myTick = word.tick + START_LEAD;
  }

  /** Starts over from the server's newest word, when the two clocks have come badly apart. */
  private startOver(): void {
    this.rebase = false;
    const tick = this.remote.newestTick;
    const mine = this.predictor ? this.remote.latest.items('units').get(this.predictor.me.id) : undefined;
    if (!mine) return;
    this.synced = false;
    this.begin({ hero: mine, tick, gap: GAP_NEVER, ids: this.lastIds, lists: this.remote.latest.lists });
    this.pacer.reset();
    this.leap = 0;
    this.leapGuard = this.myTick;
    this.lateStreak = this.lateWorst = 0;
    this.acc = 0;
  }

  private corrected(moved: V3, teleported = false): void {
    this.stats.rollbacks++;
    const size = Math.hypot(moved.x, moved.y, moved.z);
    if (size > 0.01) {
      this.stats.corrections++;
      this.stats.lastCorrection = size;
    }
    if (teleported) {
      this.blend.x = this.blend.y = this.blend.z = 0;
      this.blendTau = BLEND_TAU;
      return;
    }
    // Knocked by someone, or felled and thrown: the server's word is the first this game heard of it.
    const me = this.predictor!.me;
    const knocked = !me.alive || this.predictor!.tick < me.knockUntil;
    const snap = knocked ? KNOCK_SNAP_DISTANCE : SNAP_DISTANCE;
    this.blendTau = knocked ? KNOCK_BLEND_TAU : BLEND_TAU;
    if (size >= snap) this.blend.x = this.blend.y = this.blend.z = 0;
    else {
      // Keep drawing the hero where it was, and ease across to where it should be.
      this.blend.x -= moved.x;
      this.blend.y -= moved.y;
      this.blend.z -= moved.z;
      if (Math.hypot(this.blend.x, this.blend.y, this.blend.z) >= snap) {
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
    this.keepLinked();
    if (this.closed) return 0;
    if (now - this.lastHeard > SILENT_AFTER_MS) {
      // The server sends something every tick. This long without a word, the link has dropped, even if the
      // browser has not noticed yet (as after a change of network): end it, so that the seat can be taken back.
      this.closeLinks();
      this.ended('The connection to the match server was lost.');
      return 0;
    }
    if (this.rebase) this.startOver();
    const predictor = this.predictor;
    const blendBefore = { x: this.blend.x, y: this.blend.y, z: this.blend.z };

    // Inputs can only be made when a frame is drawn, so that is as finely as their timing can be held.
    const usualMs = this.frameMs;
    this.frameMs += (Math.min(50, usualMs * 2, Math.max(0, dtSeconds) * 1000) - usualMs) * 0.05;
    this.pacer.slackMs = this.frameMs;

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

    // Each tick due now was meant to be made at a moment already past: the
    // newest a fraction of a tick ago, the one before it a whole tick earlier,
    // and so on. On an ordinary frame none is more than a frame late, and the
    // pacer leaves room for that. One later than that fell in a stutter: the
    // server has already played it by repeating this player's last input, so
    // the hero here is run through it the same way and nothing is sent for it.
    const allowance = ((usualMs + TICK_MS / 2) / 1000) * speed;
    let real = Math.min(due, 1);
    while (real < due && real < MAX_TICKS_PER_FRAME && this.acc + real * DT <= allowance) real++;
    const leap = this.leap;
    this.leap = 0;
    this.myTick += due + leap;
    // Until the server has used an input of this player's, the timing is a
    // guess from the round trip: far enough ahead that inputs arrive in time.
    if (!this.synced && due > 0) this.myTick = Math.max(this.myTick, this.remote.newestTick + this.startLead());
    // If the server has got ahead of this game's count, carry on from where it is.
    if (this.myTick - real < predictor.tick) this.myTick = predictor.tick + real;
    const unsent = this.myTick - real - predictor.tick;
    if (unsent > 0) {
      for (const ev of predictor.skip(unsent)) this.events.push({ ev, predicted: true, early: false, cause: predictor.me.id });
      if (due > real) this.clock.advance((due - real) / speed, now - ((this.acc + real * DT) / speed) * 1000);
      if (real === 0) this.refresh();
    }
    if (leap > 0) this.leapGuard = predictor.tick + 1;

    for (let i = 0; i < real; i++) {
      // The moment this tick stands for, which is a little before "now" when several run in one frame.
      this.tickOnce(sample(), now - ((this.acc + (real - 1 - i) * DT) / speed) * 1000, speed);
    }

    // Smooth visual reconciliation error per drawn frame (independent of display refresh rate).
    this.placeView(Math.min(0.1, Math.max(0, dtSeconds)), real > 0 || unsent > 0, blendBefore);

    this.publish();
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
   * How many ticks past the newest snapshot the first inputs are made for. The
   * snapshot is half a round trip old and an input takes the other half to
   * arrive, so the lead is a round trip and a little more. Guessing high costs a
   * moment of extra delay that the pacer then trims; guessing low makes the
   * first inputs late.
   */
  private startLead(): number {
    const roundTrip = this.stats.pingMs > 0 ? this.stats.pingMs : this.firstRoundTripMs;
    return START_LEAD + Math.ceil((roundTrip * 1.2 + this.frameMs) / TICK_MS);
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

    if (this.outbox.length === 0) this.outboxFirst = predictor.tick;
    this.outbox.push(cmd);
  }

  /**
   * Brings the picture of everyone else up to the view clock, and stands them
   * in the player's own run of the rules, so that the player's bolts burst on
   * what is drawn.
   */
  private refresh(): void {
    const { remote, clock } = this;
    const predictor = this.predictor!;
    const me = predictor.me.id;
    const tick = Math.max(0, clock.tick);
    for (const { event } of remote.playTo(Math.floor(tick))) {
      if (event.ev.type === NEWS) {
        this.news.push((event.ev as unknown as NewsEvent).news);
        continue;
      }
      if (event.ev.type === RAID_NEWS) {
        const re = (event.ev as unknown as RaidNewsEvent).news;
        if (re) {
          if (re.type === 'stageChange' && re.to !== 'boonDraft') this.boonOfferState = null;
          if (this.raidNewsQueue.length < UNSHOWN_MAX) this.raidNewsQueue.push(re);
        }
        continue;
      }
      // What this player's own hero did was dealt with the moment the server's word arrived.
      if (event.cause === me && !isServerDecided(event.ev.type)) continue;
      this.events.push({
        ev: event.ev as unknown as SimEvent,
        predicted: false,
        early: isEarly(event, me),
        cause: event.cause,
      });
    }
    remote.pose(tick);
    this.world.tick = Math.floor(tick);
    predictor.setOthers(remote.shown.lists, remote.shownTick);
  }

  /**
   * Rebuilds the lists the renderer reads: everyone else from the server's
   * picture, this player's own hero and what it has made from the local run
   * of the rules.
   */
  private publish(): void {
    const { remote, world } = this;
    const predictor = this.predictor!;
    const me = predictor.me.id;
    world.myTick = predictor.tick;
    const names = new Set<string>(world.lists.keys());
    for (const name of remote.shown.lists.keys()) names.add(name);
    for (const name of predictor.listNames()) names.add(name);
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
      if (units) {
        out.push(this.view!);
        // Units the hero has just called up stand where they were placed until the server's own arrive.
        for (const u of predictor.placeholders()) out.push(u);
      } else {
        for (const e of predictor.own(name)) out.push(e);
      }
    }
    world.index();
  }

  /** Sets where the player's own hero is drawn: the true position plus whatever correction is still easing out. */
  private placeView(dtSeconds: number, stepped: boolean, blendBefore: V3): void {
    const real = this.predictor!.me;
    const view = this.view!;
    const b = this.blend;
    decayBlend(b, dtSeconds, this.blendTau, real.grounded);
    if (stepped) {
      // At 60 Hz (dt === DT), midK === 1 so prevPos matches the blend right before this tick; on multi-tick frames it aligns to real.prevPos.
      const midK = dtSeconds > DT ? Math.exp(-(dtSeconds - DT) / this.blendTau) : 1;
      const py = real.grounded && blendBefore.y * midK < 0 ? 0 : blendBefore.y * midK;
      view.prevPos.x = real.prevPos.x + blendBefore.x * midK;
      view.prevPos.y = real.prevPos.y + py;
      view.prevPos.z = real.prevPos.z + blendBefore.z * midK;
    } else {
      // Between simulation ticks (e.g. 120/144 Hz), keep prevPos and pos offset by the decayed blend so lerp glides continuously.
      view.prevPos.x = real.prevPos.x + b.x;
      view.prevPos.y = real.prevPos.y + b.y;
      view.prevPos.z = real.prevPos.z + b.z;
    }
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
    this.link.send(data);
  }

  private measure(now: number): void {
    const s = this.stats;
    s.viewDelayMs = this.clock.delay * TICK_MS;
    s.inputMarginMs = this.pacer.margin;
    s.tickSpeed = this.pacer.speed;
    s.pendingInputs = this.predictor?.pending ?? 0;
    s.quietMs = Math.max(0, now - this.lastHeard);
    s.stalled = s.quietMs > STALL_AFTER_MS;
    const cutoff = now - LOSS_WINDOW_MS;
    while (this.lossLog.length > 0 && this.lossLog[0]!.at < cutoff) this.lossLog.shift();
    let expected = 0;
    let lost = 0;
    for (const entry of this.lossLog) {
      expected += entry.expected;
      lost += entry.lost;
    }
    s.lossPct = expected > 0 ? Math.min(100, Math.round((lost / expected) * 1000) / 10) : 0;
    s.jitterMs = Math.round(Math.max(this.rttJitter, this.arrivalJitter) * 10) / 10;
    const span = now - this.rateSince;
    if (span >= 1000) {
      s.kilobytesInPerSecond = this.bytesIn / span;
      s.kilobytesOutPerSecond = this.bytesOut / span;
      this.bytesIn = this.bytesOut = 0;
      this.rateSince = now;
    }
  }

  // ----------------------------------------------------------------- reading

  /** Latest decoded Protocol v4 Raid/Hazard/Oath binary frame, or null outside Raid rooms. */
  get raidWire(): RaidWireFrame | null {
    return this.remote.shown.raid ?? this.remote.latest.raid ?? null;
  }

  /** Per-hero Oath/Primer/Boon extras decoded from the latest Protocol v4 snapshot, if present. */
  heroExtra(unitId: number): RaidWireHeroExtra | null {
    const wire = this.raidWire;
    if (!wire) return null;
    for (const h of wire.heroes) {
      if (h.unitId === unitId) return h;
    }
    return null;
  }

  /** Active Raid Boon Draft offer for this seat, or null when no pick is pending. */
  getBoonOffer(): { choices: BoonId[]; deadlineSec: number } | null {
    const raid = this.raidWire?.raid ?? null;
    if (raid && raid.pickedBoons[this.seat] !== undefined) {
      this.boonOfferState = null;
      return null;
    }
    if (raid && raid.stage === 'boonDraft') {
      const choices = raid.boonChoices.filter(isBoonId);
      if (choices.length > 0) {
        return { choices, deadlineSec: Math.max(0, raid.boonDraftTicks / TICK_RATE) };
      }
    }
    if (this.boonOfferState) {
      const remainingSec = Math.max(0, (this.boonOfferState.expiresAtMs - this.now()) / 1000);
      if (remainingSec <= 0) {
        this.boonOfferState = null;
        return null;
      }
      return { choices: [...this.boonOfferState.choices], deadlineSec: remainingSec };
    }
    return null;
  }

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

  /** What the objective's rules have announced since the last call, in step with what is drawn. */
  drainNews(): ObjectiveEvent[] {
    const out = this.news.slice();
    this.news.length = 0;
    return out;
  }

  /** High-level Raid announcements received since the last call, oldest first. */
  drainRaidNews(): RaidEvent[] {
    const out = this.raidNewsQueue.slice();
    this.raidNewsQueue.length = 0;
    return out;
  }

  /**
   * Where the fire cart stands in this player's own run of the rules, which is where it is drawn: the hero
   * rides it and bumps into it there. Null in a room without one, or while it is put away.
   */
  cartPose(): Pose | null {
    return this.cart && this.predictor ? this.cart.poseAt(this.predictor.tick) : null;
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

