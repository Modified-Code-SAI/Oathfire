// Puts the lobby on the network: a WebSocket endpoint for the game and a small
// status page for people.

import { type IncomingMessage, type Server, createServer } from 'node:http';
import { type WebSocket, WebSocketServer } from 'ws';
import { ABILITY_SLOTS, TICK_RATE } from '../src/sim/data';
import { type CallAsk, type EmoteAsk, type Hello, MAX_CLIENT_MESSAGE_BYTES, NAME_MAX, PROTOCOL_VERSION, type Pick, SOCKET_PATH } from '../src/sim/net/protocol';
import { cleanSpot, isCallId } from '../src/sim/calls';
import { isEmoteId } from '../src/sim/emotes';
import { cleanTitle } from '../src/sim/mastery';
import { initPhysics } from '../src/sim/physics';
import { type Accounts, TOKEN_MAX } from './accounts';
import { Lobby, type LobbyOptions, type Seated, faultText } from './lobby';
import { type Loop, runLoop } from './loop';
import type { Connection } from './match';

export interface ListenOptions extends LobbyOptions {
  port: number;
  host?: string;
  /** Web addresses allowed to connect. A `*` stands for anything, as in `http://localhost:*`. */
  allowedOrigins?: string[];
  log?: (line: string) => void;
  /** Checks signed-in players' forms against their saves. Left out, every build is taken as sent. */
  accounts?: Accounts;
}

export interface MatchServer {
  port: number;
  lobby: Lobby;
  close(): Promise<void>;
}

const HELLO_TIMEOUT_MS = 5000;
/** A hello is small, but a signed-in player's carries their sign-in token, about a kilobyte. */
const HELLO_MAX_BYTES = 600 + TOKEN_MAX;
/** More than this many malformed messages and the connection is dropped. */
const STRIKES_ALLOWED = 8;
/** The longest key a player may bring back to their seat. The server's own are 20 letters. */
const KEY_MAX = 64;

/** True for a seated player's goodbye: they are leaving on purpose, so their seat is not kept for them. */
const isBye = (text: string): boolean => text.length < 40 && /^\s*\{\s*"t"\s*:\s*"bye"\s*\}\s*$/.test(text);

export const DEFAULT_ORIGINS = [
  'http://localhost:*',
  'http://127.0.0.1:*',
  'https://modified-code-sai.github.io',
];

const originAllowed = (origin: string | undefined, allowed: readonly string[]): boolean => {
  // Only browsers send an origin. Tools and tests do not, and are let through.
  if (!origin) return true;
  return allowed.some((pattern) => {
    if (pattern === '*') return true;
    if (pattern.endsWith(':*')) {
      const base = pattern.slice(0, -2);
      return origin === base || origin.startsWith(`${base}:`);
    }
    return origin === pattern;
  });
};

/** The numbers a player sent for their build, and nothing else. The match decides which of them name a form. */
const parseBuild = (raw: unknown): Hello['build'] => {
  if (raw === null || typeof raw !== 'object') return null;
  const build: NonNullable<Hello['build']> = {};
  for (const slot of ABILITY_SLOTS) {
    const n = (raw as Record<string, unknown>)[slot];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 100) build[slot] = n;
  }
  return build;
};

/** 0 or 1 for a team asked for, or null for none. */
const parseTeam = (raw: unknown): number | null => (raw === 0 || raw === 1 ? raw : null);

const parseToken = (raw: unknown): string | null => (typeof raw === 'string' && raw.length <= TOKEN_MAX ? raw : null);

/** A title by its place in a hero's titles, -1 for none, or null if not said. */
const parseTitle = (raw: unknown): number | null => (raw === null || raw === undefined ? null : cleanTitle(raw));

/** A seated player's call to their team. Null for anything else. */
const parseCall = (text: string): CallAsk | null => {
  if (text.length > 300) return null;
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (raw === null || typeof raw !== 'object' || raw.t !== 'call' || !isCallId(raw.call)) return null;
    const unit = typeof raw.unit === 'number' && Number.isInteger(raw.unit) && raw.unit >= 0 ? raw.unit : null;
    return { t: 'call', call: raw.call, at: cleanSpot(raw.at), unit };
  } catch {
    return null;
  }
};

/** A seated player's emote. Null for anything else. */
const parseEmote = (text: string): EmoteAsk | null => {
  if (text.length > 100) return null;
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (raw === null || typeof raw !== 'object' || raw.t !== 'emote' || !isEmoteId(raw.emote)) return null;
    return { t: 'emote', emote: raw.emote };
  } catch {
    return null;
  }
};

/** A seated player's ask to change hero, version, forms or team. Null for anything else. */
const parsePick = (text: string): Pick | null => {
  if (text.length > HELLO_MAX_BYTES) return null;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (raw === null || typeof raw !== 'object' || raw.t !== 'pick') return null;
    return {
      t: 'pick',
      hero: typeof raw.hero === 'string' ? raw.hero.slice(0, 40) : '',
      body: raw.body === 'female' || raw.body === 'male' ? raw.body : null,
      build: parseBuild(raw.build),
      team: parseTeam(raw.team),
      token: parseToken(raw.token),
      title: parseTitle(raw.title),
    };
  } catch {
    return null;
  }
};

const parseHello = (text: string): Hello | null => {
  if (text.length > HELLO_MAX_BYTES) return null;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (raw === null || typeof raw !== 'object' || raw.t !== 'hello') return null;
    return {
      t: 'hello',
      v: typeof raw.v === 'number' ? raw.v : -1,
      name: typeof raw.name === 'string' ? raw.name.slice(0, NAME_MAX * 4) : '',
      hero: typeof raw.hero === 'string' ? raw.hero.slice(0, 40) : '',
      body: raw.body === 'female' || raw.body === 'male' ? raw.body : null,
      room: typeof raw.room === 'string' && raw.room.trim() !== '' ? raw.room.slice(0, 12) : null,
      // Checked against what is known when a room is opened (`roomChoice`).
      game: typeof raw.game === 'string' ? (raw.game.slice(0, 24) as Hello['game']) : null,
      map: typeof raw.map === 'string' ? raw.map.slice(0, 40) : null,
      bots: typeof raw.bots === 'boolean' ? raw.bots : null,
      build: parseBuild(raw.build),
      token: parseToken(raw.token),
      team: parseTeam(raw.team),
      quick: raw.quick === true,
      leaving: typeof raw.leaving === 'string' ? raw.leaving.slice(0, 12) : null,
      key: typeof raw.key === 'string' && raw.key.length <= KEY_MAX ? raw.key : null,
      title: parseTitle(raw.title),
    };
  } catch {
    return null;
  }
};

/** Starts the match server and resolves once it is accepting players. */
export const listen = async (options: ListenOptions): Promise<MatchServer> => {
  await initPhysics();
  const log = options.log ?? (() => {});
  const allowed = options.allowedOrigins ?? DEFAULT_ORIGINS;
  const lobby = new Lobby(options);
  const startedAt = Date.now();

  const http: Server = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (req.url === '/' || req.url === '/status') {
      const rooms = [...lobby.rooms.values()].map((m) => ({
        code: m.code,
        game: m.game,
        map: m.map.id,
        people: m.humans,
        quick: m.quick,
        bots: m.bots,
        away: m.held,
        minutes: Math.round(m.tick / TICK_RATE / 6) / 10,
        tickCostMs: Math.round(m.tickCostMs * 100) / 100,
      }));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(
        JSON.stringify(
          {
            game: 'Oathfire match server',
            protocol: PROTOCOL_VERSION,
            upMinutes: Math.round((Date.now() - startedAt) / 6000) / 10,
            people: lobby.playerCount,
            rooms,
          },
          null,
          2,
        ),
      );
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  });

  const wss = new WebSocketServer({
    server: http,
    path: SOCKET_PATH,
    maxPayload: Math.max(MAX_CLIENT_MESSAGE_BYTES, HELLO_MAX_BYTES),
    perMessageDeflate: false,
    verifyClient: (info: { origin?: string; req: IncomingMessage }) => originAllowed(info.origin, allowed),
  });

  wss.on('connection', (ws: WebSocket) => {
    let seated: Seated | null = null;
    /** True from the hello until the player is seated, while a signed-in player's save is read. */
    let greeted = false;
    let gone = false;
    /** True once the player has said goodbye: they are leaving on purpose. */
    let bye = false;
    let strikes = 0;
    /** True while a signed-in player's pick is being checked against their save, and the newest pick sent meanwhile. */
    let checking = false;
    let nextPick: Pick | null = null;
    const conn: Connection = {
      send: (data) => {
        if (ws.readyState === ws.OPEN) ws.send(data, { binary: typeof data !== 'string' });
      },
      close: () => ws.close(),
      get backlog() {
        return ws.bufferedAmount;
      },
    };
    const helloTimer = setTimeout(() => ws.close(), HELLO_TIMEOUT_MS);

    /**
     * Something failed while handling this player. It is written up and they are let go, and everyone else plays
     * on: left alone, a fault here would stop the whole server and close every room with it.
     */
    const fault = (error: unknown): void => {
      log(`Something broke handling ${seated ? `${seated.player.name} in room ${seated.match.code}` : 'a newcomer'}: ${faultText(error)}`);
      ws.close();
    };

    const seat = (hello: Hello): void => {
      if (gone) return;
      seated = lobby.enter(conn, hello);
      if (seated) log(`${seated.player.name} joined room ${seated.match.code} (${seated.match.humans} in the room)`);
    };

    /** Hands a pick to the match, checking a signed-in player's forms first. One check at a time: only the newest pick waits. */
    const pick = (asked: Pick): void => {
      if (gone || !seated) return;
      if (checking) {
        nextPick = asked;
        return;
      }
      const take = (p: Omit<Pick, 'token'>): void => {
        if (!gone && seated) seated.match.pick(seated.player, p);
      };
      if (!asked.token || !options.accounts || seated.match.practice) {
        delete asked.token;
        take(asked);
        return;
      }
      checking = true;
      const { token: _token, ...plain } = asked;
      void options.accounts
        .check(asked)
        .catch(() => plain)
        .then((checked) => {
          checking = false;
          take(checked);
          const waiting = nextPick;
          nextPick = null;
          if (waiting) pick(waiting);
        })
        .catch(fault);
    };

    const hear = (data: Buffer, isBinary: boolean): void => {
      if (!seated) {
        // Nothing more is read until the player is seated: their game sends nothing else until welcomed.
        if (greeted) return;
        greeted = true;
        clearTimeout(helloTimer);
        const hello = isBinary ? null : parseHello(data.toString('utf8'));
        if (!hello) {
          ws.close();
          return;
        }
        // Someone coming back to their kept seat takes back the hero as it was: there is nothing to check. In free
        // play any form can be tried, earned or not, so there is nothing to check either.
        if (lobby.holds(hello.room, hello.key) || lobby.triesAnything(hello)) {
          delete hello.token;
          seat(hello);
        } else if (hello.token && options.accounts) void options.accounts.check(hello).then(seat).catch(fault);
        else {
          // The token is only ever a key to the player's save, so it goes no further than the check.
          delete hello.token;
          seat(hello);
        }
        return;
      }
      if (!isBinary) {
        // Once seated, the only texts a player sends are picks (another hero, or the other team), calls to their team,
        // emotes and a goodbye.
        const text = data.toString('utf8');
        if (isBye(text)) {
          // Leaving on purpose: the seat goes to a bot at once, rather than being kept for them.
          bye = true;
          seated.match.leave(seated.player);
          ws.close();
          return;
        }
        const asked = parsePick(text);
        if (asked) {
          pick(asked);
          return;
        }
        const call = parseCall(text);
        if (call) {
          seated.match.call(seated.player, call);
          return;
        }
        const emote = parseEmote(text);
        if (emote) seated.match.emote(seated.player, emote);
        else if (++strikes > STRIKES_ALLOWED) ws.close();
        return;
      }
      if (!seated.match.receive(seated.player, data) && ++strikes > STRIKES_ALLOWED) ws.close();
    };
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      try {
        hear(data, isBinary);
      } catch (error) {
        fault(error);
      }
    });
    ws.on('close', () => {
      clearTimeout(helloTimer);
      gone = true;
      if (!seated) return;
      if (bye) {
        log(`${seated.player.name} left room ${seated.match.code}`);
        return;
      }
      // Gone without a goodbye: most likely the connection dropped. A bot covers, and the seat is kept for them.
      const was = seated.player.closed;
      try {
        seated.match.drop(seated.player);
      } catch (error) {
        fault(error);
      }
      if (!was) log(`${seated.player.name} dropped from room ${seated.match.code}; their seat is kept for them`);
    });
    ws.on('error', () => ws.close());
  });

  let loop: Loop | null = runLoop(TICK_RATE, () => lobby.step());

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, options.host ?? '0.0.0.0', () => resolve());
  });
  const address = http.address();
  const port = typeof address === 'object' && address ? address.port : options.port;

  return {
    port,
    lobby,
    close: () =>
      new Promise<void>((resolve) => {
        loop?.stop();
        loop = null;
        for (const client of wss.clients) client.terminate();
        wss.close(() => {
          lobby.dispose();
          http.close(() => resolve());
        });
      }),
  };
};
