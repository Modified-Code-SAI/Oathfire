// Keeps track of the rooms. Each room is one match with its own code.
//
// Someone who arrives without a code gets a new room, filled with bots, and is
// told its code. They say what it is played for: an objective mode and its map,
// or the plain fight. A friend who types that code is seated in the same room,
// and plays what it plays. A room closes once it has been empty of people for a
// little while, and nobody is coming back to it.
//
// Quick play is the other way in: a seat in an open room where other people are
// already playing (`QUICK_PLAY`). Rooms opened by Quick play are open to the next
// player who asks the same; rooms opened otherwise are private, joined only by code.
//
// Someone opening a private room for friends can also leave the bots out, and play
// a duel or free play there (`roomSetup`).

import { FREEPLAY_YARD, MATCH_YARD } from '../src/client/match/arena';
import { TICK_RATE } from '../src/sim/data';
import type { MapDef } from '../src/sim/map';
import { DEFAULT_MAP, DUEL, FIRST_MATCH_MAP, HOSTED_GAMES, MAPS, type RoomGame, duelSize, roomChoice } from '../src/sim/net/arena';
import { type Hello, PROTOCOL_VERSION, REFUSALS, ROOM_CODE_LENGTH, type RefusalCode } from '../src/sim/net/protocol';
import { type Connection, Match, type MatchOptions, type Player } from './match';

export interface LobbyOptions {
  maxRooms?: number;
  /** Seconds a room stays open with nobody in it. */
  emptyRoomSeconds?: number;
  /** Settings every new room starts with. */
  match?: Omit<MatchOptions, 'code'>;
  rng?: () => number;
  /** Where a room that broke is written up. */
  log?: (line: string) => void;
}

/** What went wrong, for the log: where it happened if that is known. */
export const faultText = (error: unknown): string => (error instanceof Error ? (error.stack ?? error.message) : String(error));

/**
 * How Quick play chooses a room. Only open rooms with someone playing in them and a seat a bot is playing are
 * looked at; with none, a new open room is opened with what the player picked.
 */
export const QUICK_PLAY = {
  /**
   * `prefer`: a room playing the mode the player picked, and if no such room has people in it, any open room
   * that does, so that nobody plays alone with bots while someone else is online. `same`: only rooms playing the
   * mode picked. `any`: whichever open room has the most people, whatever it plays.
   */
  match: 'prefer' as 'prefer' | 'same' | 'any',
};

/**
 * How a new room is set up beyond what every room has, from what its opener asked for. A duel is one against one, or
 * two against two if `size` asks for it, in the yard with a screen before each end, with bots only if asked for. Free play is the practice yard with its dummies, keeping
 * no score, where heroes change at once anywhere: it has bots only if asked for. Any other room has bots in every
 * seat nobody plays, unless its opener asked for none; a room opened by Quick play always has them.
 */
export const roomSetup = (game: RoomGame, bots: boolean | null | undefined, quick: boolean, size?: unknown): Partial<MatchOptions> => {
  if (game === 'duel') {
    const each = duelSize(size);
    return { mapId: MATCH_YARD.id, seatsPerTeam: each, bots: bots === true, practice: false, target: DUEL.target[each], minutes: DUEL.minutes };
  }
  if (game === 'freeplay') return { mapId: FREEPLAY_YARD.id, practice: true, bots: bots === true };
  return { bots: quick || bots !== false };
};

/** Letters and digits that are hard to mix up when read aloud or typed. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** True for a code this server could have given a room. */
const isRoomCode = (code: string): boolean => code.length === ROOM_CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c));

export interface Seated {
  match: Match;
  player: Player;
}

export class Lobby {
  readonly rooms = new Map<string, Match>();
  private readonly emptySince = new Map<string, number>();
  private readonly maxRooms: number;
  private readonly emptyTicks: number;
  private readonly rng: () => number;

  constructor(private readonly options: LobbyOptions = {}) {
    this.maxRooms = options.maxRooms ?? 20;
    this.emptyTicks = Math.round((options.emptyRoomSeconds ?? 30) * TICK_RATE);
    this.rng = options.rng ?? Math.random;
  }

  get playerCount(): number {
    let n = 0;
    for (const room of this.rooms.values()) n += room.humans;
    return n;
  }

  /**
   * Every map a room here can be played on with bots, the likeliest first: the plain fight's, the maps built for
   * the objective modes, and the practice yard. Their route maps are worth building ahead (`navAhead`).
   */
  get botMaps(): MapDef[] {
    const objective = Object.values(MAPS).filter((m) => m.objective !== undefined).map((m) => m.id);
    const ids = new Set([this.options.match?.mapId ?? DEFAULT_MAP, FIRST_MATCH_MAP, ...objective, FREEPLAY_YARD.id]);
    return [...ids].map((id) => MAPS[id]).filter((m): m is MapDef => m !== undefined);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += CODE_LETTERS[Math.floor(this.rng() * CODE_LETTERS.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /** True if room `code` keeps a seat for the player who was given `key`: they come back to their own hero. */
  holds(code: string | null | undefined, key: string | null | undefined): boolean {
    if (!code || !key) return false;
    const match = this.rooms.get(code.trim().toUpperCase());
    return !!match && match.seats.some((s) => s.away?.key === key || s.player?.key === key);
  }

  /**
   * True if `hello` leads into a room of free play, where any form of any ability can be tried, earned or not: the
   * room its code names, or the one it is about to open.
   */
  triesAnything(hello: Hello): boolean {
    if (hello.room) return this.rooms.get(hello.room.trim().toUpperCase())?.practice === true;
    return roomChoice(hello.game, hello.map).game === 'freeplay';
  }

  /**
   * The open room Quick play seats a player in, who asked for `game` on `map`, or null if none will do and a new
   * one is to be opened. Rooms playing what was asked come first (unless any will do), then rooms with more people,
   * then the map asked for.
   */
  quickRoom(game: RoomGame, map: string | null, leaving: string | null = null): Match | null {
    let best: Match | null = null;
    let bestRank = -1;
    for (const room of this.rooms.values()) {
      if (!room.quick || room.code === leaving || room.humans === 0 || room.openSeats === 0) continue;
      const same = room.game === game;
      if (QUICK_PLAY.match === 'same' && !same) continue;
      const rank = (QUICK_PLAY.match === 'prefer' && same ? 1000 : 0) + room.humans * 10 + (same ? 2 : 0) + (map && room.map.id === map ? 1 : 0);
      if (rank > bestRank) {
        best = room;
        bestRank = rank;
      }
    }
    return best;
  }

  /** Seats a newly connected player. On refusal the reason is sent and the connection closed. */
  enter(conn: Connection, hello: Hello): Seated | null {
    const refuse = (code: RefusalCode): null => {
      conn.send(JSON.stringify({ t: 'error', code, message: REFUSALS[code] }));
      conn.close();
      return null;
    };
    if (hello.v !== PROTOCOL_VERSION) return refuse('version');

    let match: Match | null | undefined;
    // The one who opens a room says what it is played for. The plain fight is played where the server is set to play it.
    const { game, map } = roomChoice(hello.game, hello.map);
    // A duel and free play are only ever played in a room of one's own, by friends given its code.
    const quick = hello.quick === true && !HOSTED_GAMES.includes(game);
    if (hello.room) {
      const code = hello.room.trim().toUpperCase();
      match = this.rooms.get(code);
      if (!match) {
        // Someone coming back with their key to a room this server does not have: it went with the server's last
        // run, at an update or a restart. Asked to, it is opened again under its code, for all of them to come back to.
        if (hello.reopen !== true || !hello.key || !isRoomCode(code)) return refuse('room-not-found');
        if (this.rooms.size >= this.maxRooms) return refuse('server-full');
        match = this.open(code, game, map, quick, hello.bots, hello.duelSize);
        this.options.log?.(`Room ${code} opened again for its players coming back (${game} on ${match.map.id})`);
      }
    } else {
      if (quick) match = this.quickRoom(game, map, hello.leaving?.trim().toUpperCase() ?? null);
      if (!match) {
        if (this.rooms.size >= this.maxRooms) return refuse('server-full');
        match = this.open(this.newCode(), game, map, quick, hello.bots, hello.duelSize);
      }
    }
    const player = match.join(conn, hello);
    if (typeof player === 'string') return refuse(player);
    this.emptySince.delete(match.code);
    return { match, player };
  }

  /** Opens a room under `code`, played for `game` on `map`, with `size` heroes a side if it is a duel. */
  private open(code: string, game: RoomGame, map: string | null, quick: boolean, bots: boolean | null | undefined, size?: unknown): Match {
    const match = new Match({
      ...this.options.match,
      code,
      rng: this.options.match?.rng ?? this.rng,
      game,
      quick,
      ...roomSetup(game, bots, quick, size),
      ...(map ? { mapId: map } : {}),
    });
    this.rooms.set(code, match);
    return match;
  }

  /**
   * Steps every room once and closes the ones left empty. A room whose step fails is closed there and then, with
   * its players told, and the others play on: one room's fault must not stop the clock for every room.
   */
  step(): void {
    for (const [code, match] of this.rooms) {
      try {
        match.step();
      } catch (error) {
        this.options.log?.(`Room ${code} broke and was closed (${match.game} on ${match.map.id}, ${match.humans} playing): ${faultText(error)}`);
        match.abandon();
        this.rooms.delete(code);
        this.emptySince.delete(code);
        continue;
      }
      // A room someone is coming back to stays open for them, with bots covering, until their seat is let go.
      if (match.humans > 0 || match.held > 0) {
        this.emptySince.delete(code);
        continue;
      }
      const since = this.emptySince.get(code);
      if (since === undefined) this.emptySince.set(code, match.tick);
      else if (match.tick - since >= this.emptyTicks) {
        match.dispose();
        this.rooms.delete(code);
        this.emptySince.delete(code);
      }
    }
  }

  dispose(): void {
    for (const match of this.rooms.values()) match.dispose();
    this.rooms.clear();
  }
}
