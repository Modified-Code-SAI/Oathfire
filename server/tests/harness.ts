// A pretend internet for tests: a match and any number of players, joined by
// links with a chosen delay and unevenness, all running on a made-up clock.
// Nothing waits on real time, so a minute of play takes well under a second
// and every run is identical.

import { TICK_RATE } from '../../src/sim/data';
import type { InputCmd, Unit } from '../../src/sim/types';
import { NetClient } from '../../src/client/net/client';
import type { Hello } from '../../src/sim/net/protocol';
import type { Transport } from '../../src/client/net/transport';
import { type Connection, Match, type MatchOptions, type Player } from '../match';

export const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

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
}

export interface TestPlayer {
  client: NetClient;
  player: Player;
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

  /** Connects a new player over a link with the given delay, and waits until their game is ready. */
  async join(name: string, link: LinkOptions = {}, fps = 60, hero = 'pyromancer', build?: Hello['build']): Promise<TestPlayer> {
    const wire = new Link(this, link, this.rng);
    const up: Parcel[] = [];
    const down: Parcel[] = [];
    let seated: Player | null = null;

    const transport: Transport = {
      send: (data) => {
        up.push({ at: wire.up(), data: typeof data === 'string' ? data : data.slice() });
      },
      close: () => {},
      onOpen: () => {},
      onMessage: () => {},
      onClose: () => {},
    };
    const conn: Connection = {
      send: (data) => {
        down.push({ at: wire.down(), data: typeof data === 'string' ? data : data.slice() });
      },
      close: () => {},
      backlog: 0,
    };
    const downLink = { transport, parcels: down, dead: false };
    this.toClient.push(downLink);

    // The hello is handled here, the way the lobby would, to seat the player.
    const helloLink = {
      player: () => seated,
      parcels: up,
      dead: false,
      hello: (text: string): void => {
        const joined = this.match.join(conn, JSON.parse(text));
        if (typeof joined === 'string') throw new Error(`Join refused: ${joined}`);
        seated = joined;
      },
    };
    this.toServer.push(helloLink);

    let client: NetClient | null = null;
    let failure: unknown = null;
    const back = link.key ? { room: this.match.code, key: link.key } : {};
    NetClient.connect({ url: '', name, hero, build, team: link.team, title: link.title, ...back, transport, now: () => this.time, timeoutMs: 20000 }).then(
      (c) => (client = c),
      (e) => (failure = e),
    );
    await Promise.resolve();
    await Promise.resolve();
    transport.onOpen();
    for (let i = 0; i < 5000 && !client && !failure; i++) {
      this.advance(1);
      await Promise.resolve();
    }
    if (failure || !client || !seated) throw failure ?? new Error('The test player never became ready.');

    const ready: NetClient = client;
    const player: TestPlayer = {
      client: ready,
      player: seated,
      fps,
      input: { moveX: 0, moveZ: 0, yaw: ready.me.yaw, pitch: 0, buttons: 0 },
      onFrame: () => {},
      alpha: 0,
      nextFrame: this.time,
      lastFrame: this.time,
      frozenUntil: 0,
      drawn: () => glide(ready.me, player.alpha),
      drawnUnit: (id) => {
        const u = ready.world.unit(id);
        return u ? glide(u, player.alpha) : null;
      },
    };
    this.players.push(player);
    this.links.set(player, [helloLink, downLink]);
    return player;
  }

  /** Moves the clock on by `ms`, one millisecond at a time. */
  advance(ms: number): void {
    const end = this.time + ms;
    while (this.time < end) {
      this.time += 1;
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
          link.transport.onMessage(link.parcels.shift()!.data);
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
