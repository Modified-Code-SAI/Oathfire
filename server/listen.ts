// Puts the lobby on the network: a WebSocket endpoint for the game and a small
// status page for people.

import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import { type WebSocket, WebSocketServer } from 'ws';
import { ABILITY_SLOTS, TICK_RATE } from '../src/sim/data';
import { isBoonId } from '../src/sim/boons';
import { isItemId } from '../src/sim/itemStore';
import { type BoonPick, type BuyItemAsk, type CallAsk, type EmoteAsk, type Hello, type LevelAsk, type NextAsk, type SayAsk, MAX_CLIENT_MESSAGE_BYTES, NAME_MAX, PROTOCOL_VERSION, type Pick, RULES_MARK, ROOM_CODE_LENGTH, ROOM_LOOK_PATH, type RoomLook, SOCKET_PATH, type ServerStatus } from '../src/sim/net/protocol';
import { cleanSpot, isCallId } from '../src/sim/calls';
import { isObject } from '../src/sim/checks';
import { isEmoteId } from '../src/sim/emotes';
import { ROOM_GAMES, type RoomGame, isBotLevel } from '../src/sim/net/arena';
import { cleanTitle } from '../src/sim/mastery';
import { cleanCard } from '../src/sim/card';
import type { MapDef } from '../src/sim/map';
import { initPhysics } from '../src/sim/physics';
import { type Accounts, TOKEN_MAX } from './accounts';
import { Lobby, type LobbyOptions, type Seated } from './lobby';
import { NoteAllowance, type Reports, reportsHere } from './reports';
import { NOTE_MAX_BYTES, NOTE_PATH, cleanNote } from '../src/sim/net/notes';
import { type Loop, runLoop } from './loop';
import type { Connection } from './match';
import { navAhead } from '../src/sim/bots/nav';

export interface ListenOptions extends LobbyOptions {
  port: number;
  host?: string;
  /** Web addresses allowed to connect. A `*` stands for anything, as in `http://localhost:*`. */
  allowedOrigins?: string[];
  log?: (line: string) => void;
  /** Checks signed-in players' forms against their saves. Left out, every build is taken as sent. */
  accounts?: Accounts;
  /**
   * True to build every map's route map for the bots ahead, a little between ticks (`ROUTES_AHEAD`), so that the
   * first room opened on a map does not hold up the rooms already playing. Left out, each is built when a bot
   * first needs it, which takes about a second.
   */
  routesAhead?: boolean;
  /** Where faults and players' notes are reported. Left out, as Google Cloud reads them there, and in the log elsewhere. */
  reports?: Reports;
  /** For tests: the time now, in milliseconds, for counting notes. */
  nowMs?: () => number;
}

export interface MatchServer {
  port: number;
  lobby: Lobby;
  close(): Promise<void>;
}

const HELLO_TIMEOUT_MS = 15000;
/** A hello is small, but a signed-in player's carries their sign-in token, about a kilobyte. */
// A card (src/sim/card.ts) takes about 140 of these.
const HELLO_MAX_BYTES = 800 + TOKEN_MAX;
/** More than this many malformed messages and the connection is dropped. */
const STRIKES_ALLOWED = 8;
/** The longest key a player may bring back to their seat. The server's own are 20 letters. */
const KEY_MAX = 64;

/**
 * How much one connection may send. A game sends its inputs once a frame, 60 messages a second at most, and a ping
 * each second, so twice that is let through for good, with enough saved up for ten seconds held back by a poor
 * link and let go at once. Its texts are a hero picked in the menu, a call, an emote or a line of chat, a few a second at the very
 * most. Anything more is not read and counts against the connection as rubbish does: nothing a game sends comes
 * near it, and without it one player could have the server tell a room its roster thousands of times a second.
 */
export const ALLOWANCE = {
  messages: { saved: 600, perSecond: 120 },
  texts: { saved: 20, perSecond: 4 },
} as const;

/** Counts what is sent against an allowance: true while there is some left. */
const allowance = ({ saved, perSecond }: { saved: number; perSecond: number }, now: () => number): (() => boolean) => {
  let left: number = saved;
  let at = now();
  return () => {
    const t = now();
    left = Math.min(saved, left + ((t - at) / 1000) * perSecond);
    at = t;
    if (left < 1) return false;
    left -= 1;
    return true;
  };
};

/**
 * Building route maps ahead (`ListenOptions.routesAhead`): the milliseconds of each tick it may take when the
 * rooms leave that much of `within`, and the least it takes however busy they are, so that it always ends.
 */
const ROUTES_AHEAD = { most: 4, least: 0.5, within: 10 } as const;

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

/**
 * Reads a message of one kind that a player sent as text: `make` is given what it holds once it is known to be no
 * longer than `most`, an object, and of that kind (`t`). Null for anything else, and for anything that goes wrong
 * while it is read, so that nothing a player sends can stop the server.
 */
const read = <T>(text: string, most: number, kind: string, make: (raw: Record<string, unknown>) => T | null): T | null => {
  if (text.length > most) return null;
  try {
    const raw: unknown = JSON.parse(text);
    return isObject(raw) && raw.t === kind ? make(raw) : null;
  } catch {
    return null;
  }
};

/** A seated player's call to their team. Null for anything else. */
const parseCall = (text: string): CallAsk | null =>
  read(text, 300, 'call', (raw) => {
    if (!isCallId(raw.call)) return null;
    const unit = typeof raw.unit === 'number' && Number.isInteger(raw.unit) && raw.unit >= 0 ? raw.unit : null;
    return { t: 'call', call: raw.call, at: cleanSpot(raw.at), unit };
  });

/** A seated player's emote. Null for anything else. */
const parseEmote = (text: string): EmoteAsk | null => read(text, 100, 'emote', (raw) => (isEmoteId(raw.emote) ? { t: 'emote', emote: raw.emote } : null));

/** A seated player's pick of what their room plays next. Null for anything else. */
const parseNext = (text: string): NextAsk | null =>
  read(text, 100, 'next', (raw) => (ROOM_GAMES.includes(raw.game as RoomGame) ? { t: 'next', game: raw.game as RoomGame, map: typeof raw.map === 'string' ? raw.map.slice(0, 40) : null } : null));

/** A seated player's setting for how well their room's bots play. Null for anything else. */
const parseLevel = (text: string): LevelAsk | null => read(text, 100, 'level', (raw) => (isBotLevel(raw.level) ? { t: 'level', level: raw.level } : null));

/** A seated player's line of chat. Null for anything else; whether the room has chat is the match's to say. */
const parseSay = (text: string): SayAsk | null =>
  read(text, MAX_CLIENT_MESSAGE_BYTES, 'say', (raw) => (typeof raw.text === 'string' ? { t: 'say', text: raw.text, all: raw.all === true } : null));

/** A seated player's Raid Boon selection during a Boon Draft. Null for anything else. */
const parseBoonPick = (text: string): BoonPick | null =>
  read(text, 100, 'boonPick', (raw) => (typeof raw.boon === 'string' && isBoonId(raw.boon) ? { t: 'boonPick', boon: raw.boon } : null));

/** A seated player's Spawn Item Store purchase request. Null for anything else. */
const parseBuyItem = (text: string): BuyItemAsk | null =>
  read(text, 100, 'buyItem', (raw) => (typeof raw.item === 'string' && isItemId(raw.item) ? { t: 'buyItem', item: raw.item } : null));

/** A seated player's ask to change hero, version, forms or team. Null for anything else. */
const parsePick = (text: string): Pick | null =>
  read(text, HELLO_MAX_BYTES, 'pick', (raw) => ({
    t: 'pick',
    hero: typeof raw.hero === 'string' ? raw.hero.slice(0, 40) : '',
    body: raw.body === 'female' || raw.body === 'male' ? raw.body : null,
    build: parseBuild(raw.build),
    team: parseTeam(raw.team),
    token: parseToken(raw.token),
    title: parseTitle(raw.title),
    card: cleanCard(raw.card),
  }));

const parseHello = (text: string): Hello | null =>
  read(text, HELLO_MAX_BYTES, 'hello', (raw) => ({
    t: 'hello',
    v: typeof raw.v === 'number' ? raw.v : -1,
    rules: typeof raw.rules === 'string' ? raw.rules.slice(0, 32) : null,
    name: typeof raw.name === 'string' ? raw.name.slice(0, NAME_MAX * 4) : '',
    hero: typeof raw.hero === 'string' ? raw.hero.slice(0, 40) : '',
    body: raw.body === 'female' || raw.body === 'male' ? raw.body : null,
    room: typeof raw.room === 'string' && raw.room.trim() !== '' ? raw.room.slice(0, 12) : null,
    // Checked against what is known when a room is opened (`roomChoice`).
    game: typeof raw.game === 'string' ? (raw.game.slice(0, 24) as Hello['game']) : null,
    map: typeof raw.map === 'string' ? raw.map.slice(0, 40) : null,
    bots: typeof raw.bots === 'boolean' ? raw.bots : null,
    duelSize: raw.duelSize === 2 ? 2 : raw.duelSize === 1 ? 1 : null,
    level: isBotLevel(raw.level) ? raw.level : null,
    build: parseBuild(raw.build),
    token: parseToken(raw.token),
    team: parseTeam(raw.team),
    quick: raw.quick === true,
    leaving: typeof raw.leaving === 'string' ? raw.leaving.slice(0, 12) : null,
    key: typeof raw.key === 'string' && raw.key.length <= KEY_MAX ? raw.key : null,
    reopen: raw.reopen === true,
    title: parseTitle(raw.title),
    card: cleanCard(raw.card),
  }));

/** Starts the match server and resolves once it is accepting players. */
export const listen = async (options: ListenOptions): Promise<MatchServer> => {
  await initPhysics();
  const log = options.log ?? (() => {});
  const allowed = options.allowedOrigins ?? DEFAULT_ORIGINS;
  const reports = options.reports ?? reportsHere(log);
  const lobby = new Lobby({ ...options, fault: options.fault ?? ((what, error) => reports.serverFault(what, error)) });
  const startedAt = Date.now();
  const nowMs = options.nowMs ?? Date.now;
  const noteAllowance = new NoteAllowance();

  /**
   * A note from a player's page: what broke there, or how smoothly a match ran (src/sim/net/notes.ts). Only the
   * game's own pages may send one, a few a minute at most, and only what a note should hold is taken from it.
   */
  const takeNote = (req: IncomingMessage, res: ServerResponse, origin: string | undefined): void => {
    const done = (status: number): void => {
      res.writeHead(status, { 'cache-control': 'no-store', vary: 'origin', ...(origin && originAllowed(origin, allowed) ? { 'access-control-allow-origin': origin } : {}) }).end();
    };
    if (!origin || !originAllowed(origin, allowed)) return done(403);
    // Behind Google's front door the sender's address is the last one it adds; elsewhere it is the connection's.
    const forwarded = req.headers['x-forwarded-for'];
    const address = (typeof forwarded === 'string' ? forwarded.split(',').pop()?.trim() : undefined) || req.socket.remoteAddress || '';
    if (!noteAllowance.take(address, nowMs())) return done(429);
    const parts: Buffer[] = [];
    let size = 0;
    let refused = false;
    req.on('data', (chunk: Buffer) => {
      if (refused) return;
      size += chunk.length;
      if (size > NOTE_MAX_BYTES) {
        refused = true;
        done(413);
        req.destroy();
        return;
      }
      parts.push(chunk);
    });
    req.on('error', () => {});
    req.on('end', () => {
      if (refused) return;
      let note = null;
      try {
        note = cleanNote(JSON.parse(Buffer.concat(parts).toString('utf8')));
      } catch {
        note = null;
      }
      if (!note) return done(400);
      if (note.t === 'fault') reports.pageFault(note);
      else reports.ran(note);
      done(204);
    });
  };

  const http: Server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]!;
    if (path === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    // The game's own pages may ask from the browser, as they may connect: anyone else's are not answered there.
    const origin = req.headers.origin;
    if (path === NOTE_PATH && req.method === 'POST') {
      takeNote(req, res, origin);
      return;
    }
    const shared = origin && originAllowed(origin, allowed) ? { 'access-control-allow-origin': origin } : {};
    const answer = (body: unknown): void => {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'origin', ...shared }).end(JSON.stringify(body, null, 2));
    };
    if (path === '/' || path === '/status') {
      const status: ServerStatus = {
        game: 'Oathfire match server',
        protocol: PROTOCOL_VERSION,
        ...(RULES_MARK ? { rules: RULES_MARK } : {}),
        upMinutes: Math.round((Date.now() - startedAt) / 6000) / 10,
        people: lobby.playerCount,
        rooms: [...lobby.rooms.values()].map((m) => ({
          ...(m.quick ? { code: m.code } : {}),
          game: m.game,
          map: m.map.id,
          people: m.humans,
          quick: m.quick,
          bots: m.bots,
          away: m.held,
          minutes: Math.round(m.tick / TICK_RATE / 6) / 10,
          tickCostMs: Math.round(m.tickCostMs * 100) / 100,
        })),
      };
      answer(status);
      return;
    }
    // What a room is playing, asked by its code: a friend's game tells them before they join.
    if (path.startsWith(ROOM_LOOK_PATH)) {
      const code = path.slice(ROOM_LOOK_PATH.length).toUpperCase();
      if (code.length > 0 && code.length <= ROOM_CODE_LENGTH && /^[A-Z0-9]+$/.test(code)) {
        const m = lobby.rooms.get(code);
        // A room moving on to its next match is open to join: whoever comes first opens it there.
        const moved = m ? null : lobby.movedTo(code);
        const look: RoomLook = m
          ? { code, open: true, game: m.game, map: m.map.id, people: m.humans, openSeats: m.openSeats, bots: m.bots, perSide: m.perSide }
          : moved
            ? { code, open: true, game: moved.game, ...(moved.map ? { map: moved.map } : {}) }
            : { code, open: false };
        answer(look);
        return;
      }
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
    const clock = (): number => performance.now();
    const maySend = allowance(ALLOWANCE.messages, clock);
    const maySay = allowance(ALLOWANCE.texts, clock);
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
      reports.serverFault(`Something broke handling ${seated ? `${seated.player.name} in room ${seated.match.code}` : 'a newcomer'}`, error);
      ws.close();
    };

    const seat = (hello: Hello): void => {
      if (gone) return;
      // Back by their key: after a dropped link, or moving to a fresh connection before the host cuts the old one.
      const back = lobby.holds(hello.room, hello.key);
      seated = lobby.enter(conn, hello);
      if (seated) log(`${seated.player.name} ${back ? 'is back in' : 'joined'} room ${seated.match.code} (${seated.match.humans} in the room)`);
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
      // Past its allowance a connection is not listened to, and one that keeps on is let go of.
      if (!maySend() || (!isBinary && seated && !maySay())) {
        if (++strikes > STRIKES_ALLOWED) ws.close();
        return;
      }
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
        // emotes, what their room plays next, how well its bots play, lines of chat, and a goodbye.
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
        if (emote) {
          seated.match.emote(seated.player, emote);
          return;
        }
        const next = parseNext(text);
        if (next) {
          seated.match.next(seated.player, next);
          return;
        }
        const level = parseLevel(text);
        if (level) {
          seated.match.setLevel(seated.player, level.level);
          return;
        }
        const say = parseSay(text);
        if (say) {
          seated.match.say(seated.player, say);
          return;
        }
        const boonPick = parseBoonPick(text);
        if (boonPick) {
          seated.match.boonPick(seated.player, boonPick.boon);
          return;
        }
        const buyItem = parseBuyItem(text);
        if (buyItem) seated.match.buyItem(seated.player, buyItem.item);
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

  let ahead: MapDef[] | null = options.routesAhead ? lobby.botMaps : null;
  let loop: Loop | null = runLoop(TICK_RATE, () => {
    if (!ahead) {
      lobby.step();
      return;
    }
    const started = performance.now();
    lobby.step();
    try {
      const spare = ROUTES_AHEAD.within - (performance.now() - started);
      if (navAhead(ahead, Math.max(ROUTES_AHEAD.least, Math.min(ROUTES_AHEAD.most, spare)))) {
        log(`Route maps are built for ${ahead.map((m) => m.id).join(', ')}.`);
        ahead = null;
      }
    } catch (error) {
      // Each will be built when a room first needs it, as without this.
      ahead = null;
      reports.serverFault('Building route maps ahead broke, and was left off', error);
    }
  });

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
