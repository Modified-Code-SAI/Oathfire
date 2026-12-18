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

import { TICK_RATE, ticks } from '../src/sim/data';
import type { MapDef } from '../src/sim/map';
import {
  type BotLevelId,
  DEFAULT_MAP,
  DEFAULT_RAID_MAP,
  DUEL,
  FIRST_MATCH_MAP,
  FREEPLAY_YARD,
  HOSTED_GAMES,
  MAPS,
  MATCH_YARD,
  type RoomGame,
  duelSize,
  isRaidGame,
  roomChoice,
} from '../src/sim/net/arena';
import { type Hello, PROTOCOL_VERSION, REFUSALS, ROOM_CODE_LENGTH, type RefusalCode, sameRules } from '../src/sim/net/protocol';
import { type Connection, Match, type MatchOptions, type Player } from './match';

export interface LobbyOptions {
  maxRooms?: number;
  /** Seconds a room stays open with nobody in it. */
  emptyRoomSeconds?: number;
  /** Settings every new room starts with. */
  match?: Omit<MatchOptions, 'code'>;
  rng?: () => number;
  /** Where what happens in the rooms is written. */
  log?: (line: string) => void;
  /** Where a room that broke is reported (server/reports.ts). Left out, it is written in the log. */
  fault?: (what: string, error: unknown) => void;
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
 * no score, where heroes change at once anywhere: it has bots only if asked for. Raid modes play on The Ashen Crucible:
 * Co-op Raid (`raid`) seats up to 5 heroes on team 0 with bot backfill, and Crownfall (`raidPvPvE`) seats 3 per side
 * with bot backfill. Any other room has bots in every seat nobody plays, unless its opener asked for none; a room
 * opened by Quick play always has them.
 */
const roomSetup = (game: RoomGame, bots: boolean | null | undefined, quick: boolean, size?: unknown): Partial<MatchOptions> => {
  if (game === 'duel') {
    const each = duelSize(size);
    return { mapId: MATCH_YARD.id, seatsPerTeam: each, bots: bots === true, practice: false, target: DUEL.target[each], minutes: DUEL.minutes };
  }
  if (game === 'freeplay') return { mapId: FREEPLAY_YARD.id, practice: true, bots: bots === true };
  if (game === 'raid') {
    return { mapId: DEFAULT_RAID_MAP, seatsPerTeam: 5, coop: true, bots: quick || bots !== false, practice: false, target: 0, minutes: 12 };
  }
  if (game === 'raidPvPvE') {
    return { mapId: DEFAULT_RAID_MAP, seatsPerTeam: 3, coop: false, bots: quick || bots !== false, practice: false, target: 0, minutes: 12 };
  }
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

/**
 * A room that has moved on to its next match somewhere else (`Match.moving`), kept for a while for its players to
 * come back to under its code: the first of them opens it there, as it is to be played, whatever their game asks for.
 */
interface Moved {
  game: RoomGame;
  map: string | null;
  quick: boolean;
  bots: boolean;
  /** How well its bots play, as its players last set it. */
  level: BotLevelId | null;
  /** The keys its players had, for each to keep there (`Match.carryKeys`). */
  keys: string[];
  /** The lobby's step past which it is forgotten. */
  until: number;
}

/** How long a room that moved on waits for its players to come over, in ticks: well past any game coming back. */
const MOVED_TICKS = TICK_RATE * 120;

export class Lobby {
  readonly rooms = new Map<string, Match>();
  private readonly emptySince = new Map<string, number>();
  private readonly moved = new Map<string, Moved>();
  /** Steps taken, the lobby's own clock. */
  private steps = 0;
  private readonly maxRooms: number;
  private readonly emptyTicks: number;
  private readonly rng: () => number;

  constructor(private readonly options: LobbyOptions = {}) {
    this.maxRooms = options.maxRooms ?? 20;
    this.emptyTicks = ticks(options.emptyRoomSeconds ?? 30);
    this.rng = options.rng ?? Math.random;
  }

  /** Where a room that has just moved on to its next match is to be played, while its players come over. Null otherwise. */
  movedTo(code: string): { game: RoomGame; map: string | null } | null {
    const moved = this.rooms.has(code) ? undefined : this.moved.get(code);
    return moved ? { game: moved.game, map: moved.map } : null;
  }

  /** Rooms open, and rooms moving on to their next match: a room keeps its place on the server while it moves. */
  private get roomsTaken(): number {
    return this.rooms.size + this.moved.size;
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
    const ids = new Set([this.options.match?.mapId ?? DEFAULT_MAP, FIRST_MATCH_MAP, ...objective, DEFAULT_RAID_MAP, FREEPLAY_YARD.id]);
    return [...ids].map((id) => MAPS[id]).filter((m): m is MapDef => m !== undefined);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += CODE_LETTERS[Math.floor(this.rng() * CODE_LETTERS.length)];
      // Not the code of a room on its way to its next match either: its players are coming back to it under that code.
      if (!this.rooms.has(code) && !this.moved.has(code)) return code;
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
   * then the map asked for. Raid queues match only the same Raid variant so Raid and PvP rooms never mix.
   */
  quickRoom(game: RoomGame, map: string | null, leaving: string | null = null): Match | null {
    const wantRaid = isRaidGame(game);
    let best: Match | null = null;
    let bestRank = -1;
    for (const room of this.rooms.values()) {
      if (!room.quick || room.code === leaving || room.humans === 0 || room.openSeats === 0) continue;
      if (wantRaid || isRaidGame(room.game)) {
        if (room.game !== game) continue;
      }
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
    // A page built from other rules than the server's would disagree with it about where everyone is.
    if (hello.v !== PROTOCOL_VERSION || !sameRules(hello.rules)) return refuse('version');

    let match: Match | null | undefined;
    // The one who opens a room says what it is played for. The plain fight is played where the server is set to play it.
    const { game, map } = roomChoice(hello.game, hello.map);
    // A duel and free play are only ever played in a room of one's own, by friends given its code.
    const quick = hello.quick === true && !HOSTED_GAMES.includes(game);
    if (hello.room) {
      const code = hello.room.trim().toUpperCase();
      match = this.rooms.get(code);
      const moved = match ? undefined : this.moved.get(code);
      if (moved) {
        // Its players coming over to where its next match is played: the first opens it there, under its own code.
        this.moved.delete(code);
        match = this.open(code, moved.game, moved.map, moved.quick, moved.bots, undefined, moved.level);
        match.carryKeys(moved.keys);
        this.options.log?.(`Room ${code} opened for its next match (${moved.game} on ${match.map.id})`);
      }
      if (!match) {
        // Someone coming back with their key to a room this server does not have: it went with the server's last
        // run, at an update or a restart. Asked to, it is opened again under its code, for all of them to come back to.
        if (hello.reopen !== true || !hello.key || !isRoomCode(code)) return refuse('room-not-found');
        if (this.roomsTaken >= this.maxRooms) return refuse('server-full');
        match = this.open(code, game, map, quick, hello.bots, hello.duelSize, hello.level);
        this.options.log?.(`Room ${code} opened again for its players coming back (${game} on ${match.map.id})`);
      }
    } else {
      if (quick) match = this.quickRoom(game, map, hello.leaving?.trim().toUpperCase() ?? null);
      if (!match) {
        if (this.roomsTaken >= this.maxRooms) return refuse('server-full');
        match = this.open(this.newCode(), game, map, quick, hello.bots, hello.duelSize, hello.level);
      }
    }
    const player = match.join(conn, hello);
    if (typeof player === 'string') return refuse(player);
    this.emptySince.delete(match.code);
    return { match, player };
  }

  /**
   * Opens a room under `code`, played for `game` on `map`, with `size` heroes a side if it is a duel, and its bots
   * playing as well as `level` says.
   */
  private open(code: string, game: RoomGame, map: string | null, quick: boolean, bots: boolean | null | undefined, size?: unknown, level?: BotLevelId | null): Match {
    const match = new Match({
      ...this.options.match,
      code,
      rng: this.options.match?.rng ?? this.rng,
      game,
      quick,
      ...(level ? { level } : {}),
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
    this.steps++;
    for (const [code, moved] of this.moved) if (this.steps > moved.until) this.moved.delete(code);
    for (const [code, match] of this.rooms) {
      try {
        match.step();
      } catch (error) {
        const what = `Room ${code} broke and was closed (${match.game} on ${match.map.id}, ${match.humans} playing)`;
        if (this.options.fault) this.options.fault(what, error);
        else this.options.log?.(`${what}: ${faultText(error)}`);
        match.abandon();
        this.rooms.delete(code);
        this.emptySince.delete(code);
        continue;
      }
      if (match.moving) {
        this.move(code, match);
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

  /**
   * Moves a room on to where its next match is played: everyone in it is sent there, and the room is opened there
   * under its code when the first of them comes back. Until then it is not open, and a seat kept for someone whose
   * link dropped goes with the match that is over.
   */
  private move(code: string, match: Match): void {
    const place = match.moving!;
    this.options.log?.(`Room ${code} moves on to ${place.game}${place.map ? ` on ${place.map}` : ''} (${match.humans} playing)`);
    this.moved.set(code, { game: place.game, map: place.map, quick: match.quick, bots: match.bots, level: match.level, keys: match.keys(), until: this.steps + MOVED_TICKS });
    match.moveOut();
    this.rooms.delete(code);
    this.emptySince.delete(code);
  }

  dispose(): void {
    for (const match of this.rooms.values()) match.dispose();
    this.rooms.clear();
  }
}
