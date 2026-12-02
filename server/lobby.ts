// Keeps track of the rooms. Each room is one match with its own code.
//
// Someone who arrives without a code gets a new room, filled with bots, and is
// told its code. They say what it is played for: an objective mode and its map,
// or the plain fight. A friend who types that code is seated in the same room,
// and plays what it plays. A room closes once it has been empty of people for a
// little while.

import { TICK_RATE } from '../src/sim/data';
import { roomChoice } from '../src/sim/net/arena';
import { type Hello, PROTOCOL_VERSION, REFUSALS, ROOM_CODE_LENGTH, type RefusalCode } from '../src/sim/net/protocol';
import { type Connection, Match, type MatchOptions, type Player } from './match';

export interface LobbyOptions {
  maxRooms?: number;
  /** Seconds a room stays open with nobody in it. */
  emptyRoomSeconds?: number;
  /** Settings every new room starts with. */
  match?: Omit<MatchOptions, 'code'>;
  rng?: () => number;
}

/** Letters and digits that are hard to mix up when read aloud or typed. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += CODE_LETTERS[Math.floor(this.rng() * CODE_LETTERS.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /** Seats a newly connected player. On refusal the reason is sent and the connection closed. */
  enter(conn: Connection, hello: Hello): Seated | null {
    const refuse = (code: RefusalCode): null => {
      conn.send(JSON.stringify({ t: 'error', code, message: REFUSALS[code] }));
      conn.close();
      return null;
    };
    if (hello.v !== PROTOCOL_VERSION) return refuse('version');

    let match: Match | undefined;
    if (hello.room) {
      match = this.rooms.get(hello.room.trim().toUpperCase());
      if (!match) return refuse('room-not-found');
    } else {
      if (this.rooms.size >= this.maxRooms) return refuse('server-full');
      // The one who opens a room says what it is played for. The plain fight is played where the server is set to play it.
      const { game, map } = roomChoice(hello.game, hello.map);
      match = new Match({
        ...this.options.match,
        code: this.newCode(),
        rng: this.options.match?.rng ?? this.rng,
        game,
        ...(map ? { mapId: map } : {}),
      });
      this.rooms.set(match.code, match);
    }
    const player = match.join(conn, hello);
    if (typeof player === 'string') return refuse(player);
    this.emptySince.delete(match.code);
    return { match, player };
  }

  /** Steps every room once and closes the ones left empty. */
  step(): void {
    for (const [code, match] of this.rooms) {
      match.step();
      if (match.humans > 0) {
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
