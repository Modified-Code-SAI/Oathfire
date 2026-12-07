// A pretend internet for tests: a match and any number of players, joined by
// links with a chosen delay and unevenness, all running on a made-up clock.
// Nothing waits on real time, so a minute of play takes well under a second
// and every run is identical.

import { TICK_RATE } from '../../src/sim/data';
import type { InputCmd, Unit } from '../../src/sim/types';
import { NetClient } from '../../src/client/net/client';
import { type Hello, PROTOCOL_VERSION, REFUSALS, type ServerText, type Welcome } from '../../src/sim/net/protocol';
import type { Transport } from '../../src/client/net/transport';
import { type Connection, Match, type MatchOptions, type Player } from '../match';

export const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

/**
 * One end of a link as the server holds it, for a test that speaks to a room or the lobby by hand rather than
 * through a whole pretend internet: it keeps every word the server sends down it, and notes when the server hangs up.
 */
export interface Wire extends Connection {
  texts: ServerText[];
  closed: boolean;
}

export const wire = (): Wire => {
  const w: Wire = {
    texts: [],
    closed: false,
    backlog: 0,
    send: (data) => {
      if (typeof data === 'string') w.texts.push(JSON.parse(data) as ServerText);
    },
    close: () => {
      w.closed = true;
    },
  };
  return w;
};

/** What a player's game says first, with the plainest choices and whatever a test asks for on top. */
export const hello = (extra: Partial<Hello> = {}): Hello => ({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ada', hero: 'templar', body: null, room: null, ...extra });

/** The welcome sent down a wire, if the server let its player in. */
export const welcomeOf = (w: Wire): Welcome | undefined => w.texts.find((t): t is Welcome => t.t === 'welcome');

export interface LinkOptions {
  /** Round trip in milliseconds. */
  latencyMs?: number;
  /** Extra random delay per message, up to this many milliseconds. */
  jitterMs?: number;
  /** The team the player asks to play on. Left out, they go where the people already in the match are. */
  team?: number;
  /** The key from an earlier welcome to this match, to take back a seat kept after a dropped link. */
  key?: string;
  /** The title the player wears, by its place in the hero's titles. */
  title?: number;
  /**
   * Share of messages lost on the way (0 to 1), as on a poor Wi-Fi or phone link. The connection is TCP, which
   * sends a lost message again once it hears of the loss: it arrives a round trip and a little late, and everything
   * sent after it waits behind it. Now and then the loss is only noticed by a timeout, which takes longer.
   */
  loss?: number;
  /**
   * Moments when the link stops altogether and then lets everything through at once, as Wi-Fi does while it
   * looks for other networks, or a phone while its cell is busy: one every `everyMs` on average (both ways at
   * once), each lasting between half of `ms` and `ms`.
   */
  stalls?: { everyMs: number; ms: number };
  /** Added to the round trip, given the milliseconds since joining: a link that slows while someone else downloads. */
  swell?: (ms: number) => number;
  /** How long the player's game keeps a connection before moving to a fresh one. Left out, as in the game. */
  renewAfterMs?: number;
}

/** Milliseconds by which a lost message is late, beyond the round trip, when the loss is noticed quickly. */
const RESEND_EXTRA_MS = 30;
/** The share of losses noticed only by a timeout, and how long the shortest timeout is. */
const TIMEOUT_SHARE = 0.15;
const TIMEOUT_MS = 200;

/** When messages sent now arrive, on a link with the given delays, losses and stalls. */
class Link {
  private lastUp = 0;
  private lastDown = 0;
  private stallFrom = Infinity;
  private stallTo = -Infinity;
  private readonly since: number;

  constructor(
    private readonly net: { time: number },
    private readonly options: LinkOptions,
    private readonly rng: () => number,
  ) {
    this.since = net.time;
    if (options.stalls) this.nextStall(net.time);
  }

  up(): number {
    this.lastUp = this.arrival(this.lastUp);
    return this.lastUp;
  }

  down(): number {
    this.lastDown = this.arrival(this.lastDown);
    return this.lastDown;
  }

  private roundTrip(): number {
    const { latencyMs = 0, swell } = this.options;
    return Math.max(0, latencyMs + (swell ? swell(this.net.time - this.since) : 0));
  }

  private nextStall(after: number): void {
    const { everyMs, ms } = this.options.stalls!;
    this.stallFrom = after + -Math.log(1 - this.rng()) * everyMs;
    this.stallTo = this.stallFrom + ms * (0.5 + 0.5 * this.rng());
  }

  private arrival(last: number): number {
    const now = this.net.time;
    const rtt = this.roundTrip();
    let at = now + rtt / 2 + this.rng() * (this.options.jitterMs ?? 0);
    const loss = this.options.loss ?? 0;
    if (loss > 0 && this.rng() < loss) {
      at += this.rng() < TIMEOUT_SHARE ? Math.max(TIMEOUT_MS, rtt * 2) + this.rng() * 100 : rtt + RESEND_EXTRA_MS + this.rng() * 40;
    }
    if (this.options.stalls) {
      while (this.stallTo < now) this.nextStall(this.stallTo);
      // Anything that would have got through while the link was stopped gets through as it starts again.
      if (at >= this.stallFrom && at < this.stallTo) at = this.stallTo;
    }
    return Math.max(last, at);
  }
}

interface Parcel {
  at: number;
  data: Uint8Array | string;
  /** True for the server closing the connection: it reaches the game after everything sent before it. */
  closes?: boolean;
}

export interface TestPlayer {
  client: NetClient;
  /** The player as the server has them, on their newest connection. */
  player: Player;
  /** Every connection the player's game has opened, the first one first. */
  connections: number;
  /** Frames drawn per second. */
  fps: number;
  /** What the player is pressing. Change it at any time. */
  input: InputCmd;
  /** Called after every drawn frame with the glide fraction. */
  onFrame: (alpha: number) => void;
  /** Where this player's own hero is drawn right now. */
  drawn(): { x: number; y: number; z: number };
  /** Where another unit is drawn on this player's screen right now. */
  drawnUnit(id: number): { x: number; y: number; z: number } | null;
  alpha: number;
  nextFrame: number;
  lastFrame: number;
  frozenUntil: number;
}

export class TestNet {
  /** The made-up clock, in milliseconds. */
  time = 1000;
  readonly match: Match;
  readonly players: TestPlayer[] = [];
  private readonly toServer: { player: () => Player | null; parcels: Parcel[]; dead?: boolean }[] = [];
  private readonly toClient: { transport: Transport; parcels: Parcel[]; dead?: boolean }[] = [];
  private nextTick: number;
  private readonly rng: () => number;
  private readonly links = new Map<TestPlayer, { dead?: boolean }[]>();
  /** Connections being opened, and when each opens. */
  private readonly opening: { at: number; transport: Transport }[] = [];

  constructor(options: Partial<MatchOptions> = {}, seed = 7) {
    this.rng = seeded(seed);
    this.match = new Match({
      code: 'TESTS',
      idleBots: true,
      rng: seeded(seed + 1),
      ...options,
      now: () => this.time,
    });
    this.nextTick = this.time + 1000 / TICK_RATE;
  }

  /**
   * Opens a pretend connection over a link like `link`: the hello it carries is handled the way the lobby would,
   * a refusal sent back as the lobby sends it, and whoever it seats is handed to `seated`.
   */
  private connect(link: LinkOptions, seated: (player: Player) => void): { transport: Transport; lines: { dead?: boolean }[] } {
    const wire = new Link(this, link, this.rng);
    const up: Parcel[] = [];
    const down: Parcel[] = [];
    let player: Player | null = null;

    const transport: Transport = {
      send: (data) => {
        up.push({ at: wire.up(), data: typeof data === 'string' ? data : data.slice() });
      },
      close: () => {},
      onOpen: () => {},
      onMessage: () => {},
      onClose: () => {},
    };
    let closing = false;
    /** When the last message sent this way arrives. The close follows it, without a draw of its own from the link. */
    let lastAt = 0;
    const conn: Connection = {
      send: (data) => {
        if (closing) return;
        lastAt = wire.down();
        down.push({ at: lastAt, data: typeof data === 'string' ? data : data.slice() });
      },
      close: () => {
        if (closing) return;
        closing = true;
        down.push({ at: Math.max(lastAt, this.time) + 1, data: '', closes: true });
      },
      backlog: 0,
    };
    const downLink = { transport, parcels: down, dead: false };
    this.toClient.push(downLink);

    const helloLink = {
      player: () => player,
      parcels: up,
      dead: false,
      hello: (text: string): void => {
        const joined = this.match.join(conn, JSON.parse(text));
        if (typeof joined === 'string') {
          conn.send(JSON.stringify({ t: 'error', code: joined, message: REFUSALS[joined] }));
          return;
        }
        player = joined;
        seated(joined);
      },
    };
    this.toServer.push(helloLink);
    return { transport, lines: [helloLink, downLink] };
  }

  /** Connects a new player over a link with the given delay, and waits until their game is ready. */
  async join(name: string, link: LinkOptions = {}, fps = 60, hero = 'pyromancer', build?: Hello['build']): Promise<TestPlayer> {
    let seated: Player | null = null;
    let player: TestPlayer | null = null;
    const lines: { dead?: boolean }[] = [];
    let connections = 0;
    /** A connection for this player, the first or a fresh one their game moves to. */
    const open = (): Transport => {
      connections++;
      const made = this.connect(link, (p) => {
        seated = p;
        if (player) player.player = p;
      });
      lines.push(...made.lines);
      if (player) player.connections = connections;
      return made.transport;
    };
    const first = open();
    // A fresh connection opens half a round trip later, as a real one takes a moment to set up.
    const reopen = (): Transport => {
      const transport = open();
      this.opening.push({ at: this.time + Math.max(1, (link.latencyMs ?? 0) / 2), transport });
      return transport;
    };

    let client: NetClient | null = null;
    let failure: unknown = null;
    const back = link.key ? { room: this.match.code, key: link.key } : {};
    NetClient.connect({
      url: '',
      name,
      hero,
      build,
      team: link.team,
      title: link.title,
      ...back,
      transport: first,
      reopen,
      renewAfterMs: link.renewAfterMs,
      now: () => this.time,
      timeoutMs: 20000,
    }).then(
      (c) => (client = c),
      (e) => (failure = e),
    );
    await Promise.resolve();
    await Promise.resolve();
    first.onOpen();
    for (let i = 0; i < 5000 && !client && !failure; i++) {
      this.advance(1);
      await Promise.resolve();
    }
    if (failure || !client || !seated) throw failure ?? new Error('The test player never became ready.');

    const ready: NetClient = client;
    const made: TestPlayer = {
      client: ready,
      player: seated,
      connections,
      fps,
      input: { moveX: 0, moveZ: 0, yaw: ready.me.yaw, pitch: 0, buttons: 0 },
      onFrame: () => {},
      alpha: 0,
      nextFrame: this.time,
      lastFrame: this.time,
      frozenUntil: 0,
      drawn: () => glide(ready.me, made.alpha),
      drawnUnit: (id) => {
        const u = ready.world.unit(id);
        return u ? glide(u, made.alpha) : null;
      },
    };
    player = made;
    this.players.push(made);
    this.links.set(made, lines);
    return made;
  }

  /** Moves the clock on by `ms`, one millisecond at a time. */
  advance(ms: number): void {
    const end = this.time + ms;
    while (this.time < end) {
      this.time += 1;
      for (let i = 0; i < this.opening.length; i++) {
        if (this.opening[i]!.at > this.time) continue;
        const [{ transport }] = this.opening.splice(i--, 1) as [{ at: number; transport: Transport }];
        transport.onOpen();
      }
      for (const link of this.toServer) {
        if (link.dead) continue;
        while (link.parcels.length > 0 && link.parcels[0]!.at <= this.time) {
          const { data } = link.parcels.shift()!;
          if (typeof data === 'string') {
            // The first text is the hello. Anything after it is a pick: another hero, or the other team.
            const seatedAs = link.player();
            if (seatedAs) this.match.pick(seatedAs, JSON.parse(data));
            else (link as unknown as { hello(text: string): void }).hello(data);
          } else {
            const player = link.player();
            if (player) this.match.receive(player, data);
          }
        }
      }
      if (this.time >= this.nextTick) {
        this.match.step();
        this.nextTick += 1000 / TICK_RATE;
      }
      for (const link of this.toClient) {
        if (link.dead) continue;
        while (link.parcels.length > 0 && link.parcels[0]!.at <= this.time) {
          const parcel = link.parcels.shift()!;
          if (parcel.closes) {
            link.dead = true;
            link.transport.onClose('The server closed the connection.');
            break;
          }
          link.transport.onMessage(parcel.data);
        }
      }
      for (const p of this.players) {
        if (this.time < p.nextFrame || this.time < p.frozenUntil) continue;
        const dt = (this.time - p.lastFrame) / 1000;
        p.lastFrame = this.time;
        p.nextFrame = Math.max(p.nextFrame + 1000 / p.fps, this.time);
        p.alpha = p.client.frame(dt, () => p.input);
        p.onFrame(p.alpha);
      }
    }
  }

  /**
   * Cuts a player's link without a word, as a dropped connection does: nothing more gets through either way, their
   * game stops being drawn, and the server, which notices a moment later, keeps their seat for them.
   */
  cut(p: TestPlayer): void {
    const at = this.players.indexOf(p);
    if (at < 0) return;
    this.players.splice(at, 1);
    for (const link of this.links.get(p) ?? []) link.dead = true;
    this.match.drop(p.player);
  }

  /** Runs for `seconds` of made-up time. */
  run(seconds: number): void {
    this.advance(Math.round(seconds * 1000));
  }

  /** The server's own copy of a player's hero. */
  unitOf(p: TestPlayer): Unit {
    return p.player.seat.unit;
  }
}

const glide = (u: Unit, alpha: number): { x: number; y: number; z: number } => ({
  x: u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha,
  y: u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha,
  z: u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha,
});

/** Yaw and pitch that look from `from` (an eye position) at `to`. */
export const lookAt = (
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
): { yaw: number; pitch: number } => {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};
