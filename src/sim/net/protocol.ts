// The messages a player's game and the match server exchange.
//
// Set-up messages (hello, welcome, roster, errors) are small JSON texts, sent
// rarely. Everything sent every tick is binary: inputs going up, snapshots
// coming down.

import { type AbilitySlot, type Body, type HeroId, TICK_RATE } from '../data';
import type { InputCmd } from '../types';
import type { BotLevelId, RoomGame } from './arena';
import type { CallId } from '../calls';
import type { EmoteId } from '../emotes';
import type { ItemId } from '../itemStore';
import type { CardInfo } from '../card';
import type { RaidEvent } from '../raid/types';
import { ByteReader, type ByteWriter } from './wire';

/**
 * Bumped whenever either end would misread the other. 2: rooms play the objective modes. Changing hero or team
 * in a room (`Pick`, `SeatNote`, `Hello.team`), and Quick play and getting a seat back after a dropped link
 * (`Hello.quick`, `Hello.key`, `Welcome.key`, `Bye`), came later without a bump: an end that does not know them
 * leaves them be. 3: Signal Fires, a mode an older game would be seated in by Quick play and could not show.
 * 4: Raid (`raid` 1-5P Co-op Siege of the Ashen Crown & `raidPvPvE` 3v3vBoss Crownfall), binary Raid/Boss/Mob/
 * Telegraph/Hazard/Oath/Boon snapshot sections, `BoonPick`, `BoonOffer`, and `RaidNews` messages.
 */
export const PROTOCOL_VERSION = 4;

declare const __OATHFIRE_RULES__: string | undefined;

/**
 * The mark of the rules this page or server was built from (server/rulesMark.mjs), put in by the build. The number
 * above is raised by hand, and only for changes to the messages themselves; the mark changes by itself with any
 * change to the rules, which a page and a server must share to agree on where everyone is. Empty where no build
 * put it in (the server run as TypeScript while working on it), and then nothing is compared.
 */
export const RULES_MARK: string = typeof __OATHFIRE_RULES__ === 'string' ? __OATHFIRE_RULES__ : '';

/** Whether rules marked `mark` play together with this side's (`ours`): yes when they match, or either is unknown. */
export const sameRules = (mark: string | null | undefined, ours: string = RULES_MARK): boolean => !mark || !ours || mark === ours;

export const DEFAULT_PORT = 8787;
export const SOCKET_PATH = '/play';

export const NAME_MAX = 16;
export const ROOM_CODE_LENGTH = 5;

/** Where a page of the game asks over plain web requests, before joining, what a room by its code is playing. */
export const ROOM_LOOK_PATH = '/room/';

/** The server's answer at `ROOM_LOOK_PATH` + a code: enough to tell a friend what they are about to join. */
export interface RoomLook {
  code: string;
  /** False if no room is open under that code. The rest is only there when one is. */
  open: boolean;
  game?: RoomGame;
  map?: string;
  /** People playing in it now, not counting anyone whose seat is kept while they reconnect. */
  people?: number;
  /** Seats a newcomer could take. None, and the room is full. */
  openSeats?: number;
  bots?: boolean;
  /** Heroes on each side: five, or in a duel one or two. */
  perSide?: number;
}

/**
 * What the status page tells anyone who asks, the game's own pages included. A private room's code is its only
 * lock, so only rooms open to anyone through Quick play are named; the others are counted without their codes.
 */
export interface ServerStatus {
  game: string;
  protocol: number;
  /** The mark of the rules the server runs (`RULES_MARK`), when it knows it. */
  rules?: string;
  upMinutes: number;
  /** Everyone connected to a room. */
  people: number;
  rooms: Array<{ code?: string; game: RoomGame; map: string; people: number; quick: boolean; bots: boolean; away: number; minutes: number; tickCostMs: number }>;
}

/** First message from a player. */
export interface Hello {
  t: 'hello';
  v: number;
  /** The mark of the rules the page runs (`RULES_MARK`). A server running other rules refuses it as out of date. */
  rules?: string | null;
  name: string;
  hero: string;
  /** Which version of the hero to show, or null for that hero's usual one. */
  body: Body | null;
  /** A room code to join a friend, or null to start a new room. */
  room: string | null;
  /**
   * What a new room is to be played for, and the id of the map for an objective mode. Only the one who
   * opens a room chooses: whoever joins by its code plays what it plays. Left out, a plain fight.
   */
  game?: RoomGame | null;
  map?: string | null;
  /**
   * Opening a room of one's own: false for people only, where a seat nobody plays stands empty. Left out, bots
   * play every seat nobody does. A duel and free play have them only if asked for with true.
   */
  bots?: boolean | null;
  /** Opening a duel: how many heroes on each side, 1 or 2. Left out, one against one. */
  duelSize?: number | null;
  /**
   * Opening a room with bots: how well they play (`BOT_LEVELS`). Left out, every bot plays at the server's own skill,
   * as in rooms opened before there was a choice.
   */
  level?: BotLevelId | null;
  /**
   * The form chosen for each of the hero's buttons, by its place in that
   * button's list (0 is the standard one). Left out, or null, for the standard
   * kit. The server puts the standard form wherever it does not know a number.
   */
  build?: Partial<Record<AbilitySlot, number>> | null;
  /**
   * For a player signed in with Google: the sign-in token Firebase gave them. The server checks it and
   * reads their save, to seat them only with forms they have earned. Left out by anyone not signed in.
   */
  token?: string | null;
  /**
   * The team to play on, 0 or 1, when it has a free seat. Left out, or null, the newcomer goes where the people
   * already in the room are, so that friends who join by code play together.
   */
  team?: number | null;
  /**
   * Quick play: with no room code, a seat in an open room where other people are already playing, rather than a
   * new room of one's own. If no open room will do, a new one is opened, open to the next player who asks the same.
   * Left out, a room code-less hello opens a private room, which only those given its code can join.
   */
  quick?: boolean | null;
  /** With Quick play: the room the player is leaving to play something else, so they are not put straight back in it. */
  leaving?: string | null;
  /**
   * With a room code: the key the server gave in its welcome to that room, to take back the same seat after the
   * connection dropped. The hero comes back as it stands, with its tally. A key the room no longer holds is
   * ignored, and the player is seated as anyone joining by code would be.
   */
  key?: string | null;
  /**
   * With a room code and a key: if the server does not have the room (it was restarted or updated, and the room
   * went with it), open it again under the same code, played for `game` on `map`, with `bots` and `quick` as it
   * was, rather than refusing. The match in it starts afresh. Whoever comes back to it next joins it by its code.
   */
  reopen?: boolean | null;
  /**
   * The title the player wears as this hero, by its place in the hero's titles (src/sim/mastery.ts), or -1 or
   * left out for none. A signed-in player's is checked against their save, as their forms are.
   */
  title?: number | null;
  /** The player's card (src/sim/card.ts), for the others in the room to see. A signed-in player's is checked against their save. */
  card?: CardInfo | null;
}

/** From a seated player who is leaving on purpose: the seat is given to a bot at once rather than kept for them. */
export interface Bye {
  t: 'bye';
}

/**
 * From a player already seated: play another hero, version or set of forms, or play on the other team, without
 * leaving the room. Unless the room says otherwise, it happens at the player's own gate, or once they are back
 * from a defeat; until then it waits, and the server says so (`SeatNote`). Sending what is already played calls off
 * whatever was waiting.
 */
export interface Pick {
  t: 'pick';
  hero: string;
  body: Body | null;
  build?: Partial<Record<AbilitySlot, number>> | null;
  /** The team to play on, 0 or 1. Left out, or null, to stay on the team the player is on. */
  team?: number | null;
  /** For a player signed in with Google, as in the hello: their forms are checked against their save. */
  token?: string | null;
  /** The title worn as the hero picked, as in the hello. Left out, the title worn now is kept if the hero is the same. */
  title?: number | null;
  /** The player's card, as in the hello, when it has changed. Left out, the card stays as it is. */
  card?: CardInfo | null;
}

/** The messages a player's game sends as text: the hello, then any picks, and a bye on leaving. */
/**
 * From a seated player: a call to their team (src/sim/calls.ts). Sent only to a server whose welcome said it
 * passes calls on (`Welcome.calls`); one that does not would count it as rubbish.
 */
export interface CallAsk {
  t: 'call';
  call: CallId;
  /** For a ping, the spot pointed at. */
  at?: { x: number; y: number; z: number } | null;
  /** For an `enemy` ping, the foe pointed at, by unit. */
  unit?: number | null;
}

/**
 * From a seated player: an emote (src/sim/emotes.ts), for everyone else in the match to see. Sent only to a server
 * whose welcome said it passes emotes on (`Welcome.emotes`).
 */
export interface EmoteAsk {
  t: 'emote';
  emote: EmoteId;
}

/**
 * From a player in a room of their own (never Quick play): what the room plays from its next match on, sent only to
 * a server whose welcome said it takes this (`Welcome.next`). When the match being played is over and the rest after
 * it ends, the room moves there (`RoomMove`). Asking for what the room plays now calls off any other pick.
 */
export interface NextAsk {
  t: 'next';
  game: RoomGame;
  /** For an objective mode, the map. The other games have a yard of their own. */
  map?: string | null;
}

/**
 * From a player in a room of friends (never Quick play): a line of chat (src/sim/chat.ts) for their team, or for
 * everyone in the room with `all`. Sent only to a server whose welcome said the room has chat (`Welcome.chat`).
 */
export interface SayAsk {
  t: 'say';
  text: string;
  all?: boolean;
}

/** From a seated player during a Raid Boon Draft: select one of the offered Oath Boons. */
export interface BoonPick {
  t: 'boonPick';
  boon: string;
}

/** From a seated player in spawn: purchase or upgrade an Item Store tactical item. */
export interface BuyItemAsk {
  t: 'buyItem';
  item: ItemId;
}

export type ClientText = Hello | Pick | Bye | CallAsk | EmoteAsk | NextAsk | LevelAsk | SayAsk | BoonPick | BuyItemAsk;

/** One of the ten places in a match. */
export interface SeatInfo {
  seat: number;
  team: number;
  /** The id of the unit this seat controls right now. */
  unit: number;
  hero: HeroId;
  body: Body;
  name: string;
  bot: boolean;
  /** True while a bot covers for a person whose connection dropped, keeping the seat until they are back. */
  away?: boolean;
  /**
   * True while a bot plays for a person still in the room who has sent nothing for a while: their tab put away, or
   * their machine asleep. They have the hero back the moment their game sends again.
   */
  absent?: boolean;
  /**
   * True for a seat that stands empty in a room without bots: nobody plays it, its hero is not in the match, and
   * `unit` names nothing. A newcomer can take it.
   */
  empty?: boolean;
  /** The title the person in the seat wears, by its place in their hero's titles (src/sim/mastery.ts). Left out for none. */
  title?: number;
  /** The card of the person in the seat (src/sim/card.ts). Left out for a bot, and for a person whose game sent none. */
  card?: CardInfo;
}

export interface Welcome {
  t: 'welcome';
  v: number;
  /** The mark of the rules the server runs (`RULES_MARK`), when it knows it. */
  rules?: string;
  /** The code a friend types to join this room. */
  room: string;
  /** What the room is played for. The map is `map`. */
  game: RoomGame;
  map: string;
  tickRate: number;
  /** A snapshot is sent every this many ticks. */
  snapshotEvery: number;
  practice: boolean;
  seat: number;
  roster: SeatInfo[];
  /** The key that takes this seat back if the connection drops (`Hello.key`). Known only to this player. */
  key?: string;
  /** True if the room is open to Quick play, false if only those with its code can join. */
  quick?: boolean;
  /** False for a room of people only, where seats nobody plays stand empty. Left out, bots play them. */
  bots?: boolean;
  /** True if the server passes team calls on (`CallAsk`). Left out by servers from before there were calls. */
  calls?: boolean;
  /** True if the server passes emotes on (`EmoteAsk`). Left out by servers from before there were emotes. */
  emotes?: boolean;
  /** True if the room can move to another map for its next match (`NextAsk`, `RoomMove`). Left out by older servers. */
  next?: boolean;
  /** True if people in the room can chat (`SayAsk`): a room of friends. Left out in Quick play, and by older servers. */
  chat?: boolean;
  /** True for single-team Co-op Raid rooms (`game === 'raid'`). Left out for two-team modes. */
  coop?: boolean;
}

export interface RosterUpdate {
  t: 'roster';
  roster: SeatInfo[];
}

/**
 * How the match stands: the score, the clock and what each seat has done. Sent to a player
 * when they join, and to everyone whenever any of it changes. In an objective mode the score is
 * points and the target is the points that win; the rest of the objective comes with each snapshot.
 */
export interface Standing {
  t: 'standing';
  /** Defeats scored by each team, or points in an objective mode. */
  score: [number, number];
  /** The first team to this many wins. 0 if the room keeps no score. */
  target: number;
  tickRate: number;
  /** The server tick the match clock runs out at. */
  endsAt: number;
  /** The winning team once the match is decided: 0 or 1, or -1 for a draw. Null while it is being played. */
  winner: number | null;
  /** The server tick the next match starts at, once this one is decided. */
  nextAt: number | null;
  /**
   * Each seat's tally, in seat order: defeats, assists, falls, damage, healing and shielding, whole numbers in
   * the order of `TALLY_KEYS` (`src/sim/tally.ts`). Told at once when someone falls, and otherwise at most once
   * a second while damage and healing move.
   */
  tallies: number[][];
  /**
   * Where the room's next match is played, when that is somewhere other than where it is now: what a player in the
   * room picked (`by`, their name), or in Quick play the next map in turn. Left out to play on where it is.
   */
  next?: NextPlace | null;
  /** How well the room's bots play, and who set that, in a room whose opener chose. Left out in a room without bots. */
  level?: RoomLevel;
}

/** How well a room's bots play (`BOT_LEVELS`), and the name of whoever in the room changed it, if anyone did. */
export interface RoomLevel {
  level: BotLevelId;
  by?: string;
}

/**
 * From a player in a room of friends with bots: how well the bots play from now on. Everyone in the room is told
 * (`Standing.level`). Quick play rooms keep the setting they were opened with: nobody changes it for strangers.
 */
export interface LevelAsk {
  t: 'level';
  level: BotLevelId;
}

/** What a room plays next, and where. */
export interface NextPlace {
  game: RoomGame;
  /** For an objective mode, the map. Null for a game played in a yard of its own. */
  map: string | null;
  /** Who picked it, in a room of friends. Left out for Quick play's turn of maps. */
  by?: string;
}

/**
 * The rest after a match is over (in a room that keeps no score, a few seconds after the pick), and the room moves
 * on to its next match somewhere else (`Standing.next`). The
 * connection closes after this. The game comes straight back to the room under its code with its key, asking to
 * reopen it (`Hello.reopen`), and is seated on the same side in the next match, where the server has opened it.
 */
export interface RoomMove {
  t: 'move';
  game: RoomGame;
  /** For an objective mode, the map. Null for a game played in a yard of its own. */
  map: string | null;
}

/**
 * To one player, after they asked to change: which seat is theirs now, and what they asked for that has not
 * happened yet. Sent again when it happens, with nothing waiting.
 */
export interface SeatNote {
  t: 'seat';
  seat: number;
  /** The team that seat plays on. */
  team: number;
  /** The hero, version and team the player will have at their gate or once back from a defeat. Null if nothing waits. */
  waiting: { hero: HeroId; body: Body; team: number } | null;
  /** Something the player should be told in words, such as the team they asked for being full. */
  note?: string;
}

export type RefusalCode = 'version' | 'room-not-found' | 'room-full' | 'server-full' | 'bad-hello' | 'too-slow' | 'kicked' | 'replaced' | 'room-broke';

export interface Refusal {
  t: 'error';
  code: RefusalCode;
  /** Plain-language text that can be shown to the player as it is. */
  message: string;
}

/** A teammate's call, sent to the rest of their team. */
export interface CallHeard {
  t: 'call';
  /** Who called, by seat. */
  seat: number;
  call: CallId;
  at?: { x: number; y: number; z: number };
  unit?: number;
  /** For `ult`, how full the caller's ultimate was, 0 to 100, as the server has it. */
  charge?: number;
}

/** Someone else's emote, sent to everyone else in the match. */
export interface EmoteSeen {
  t: 'emote';
  /** Who made it, by seat. */
  seat: number;
  emote: EmoteId;
}

/**
 * A line of chat, sent to whoever it was said to: the speaker's team, or everyone in the room with `all`. The
 * speaker is sent it too, so a line shows on their screen only once the server has passed it on.
 */
export interface Said {
  t: 'said';
  /** Who said it, by seat, and their name and team as they were when they said it. */
  seat: number;
  name: string;
  team: number;
  text: string;
  all: boolean;
}

/** Offered during a Raid Boon Draft (and re-sent to a rejoining player while the draft is still open). */
export interface BoonOffer {
  t: 'boonOffer';
  choices: string[];
  deadlineSec: number;
}

/** High-level Raid event announcement sent to seated players. */
export interface RaidNews {
  t: 'raidNews';
  event: RaidEvent;
}

export type ServerText =
  | Welcome
  | RosterUpdate
  | Standing
  | SeatNote
  | Refusal
  | CallHeard
  | EmoteSeen
  | RoomMove
  | Said
  | BoonOffer
  | RaidNews;

export const REFUSALS: Record<RefusalCode, string> = {
  version: 'This page is out of date. Refresh it to get the latest version.',
  'room-not-found': 'No room has that code. A room closes when everyone has left it, and when the server is updated. Clear the code to open a new room.',
  'room-full': 'That room is full.',
  'server-full': 'The server is full right now. Try again in a minute.',
  'bad-hello': 'The game sent something the server did not understand.',
  'too-slow': 'The connection could not keep up, so the server let go of it.',
  kicked: 'The server closed the connection.',
  replaced: 'You came back into this match on another connection, so this one was closed.',
  'room-broke': 'Something went wrong in this match on the server, so its room was closed. Play opens a new one.',
};

/**
 * How long a seat is kept for a person whose connection dropped, while a bot covers for them. Back within this,
 * with the key from their welcome, they take the same seat and hero again, as the hero stands, with their tally.
 */
export const REJOIN_SECONDS = 90;

/** First byte of every binary message. */
export const MSG = {
  INPUT: 1,
  PING: 2,
  SNAPSHOT: 16,
  PONG: 17,
} as const;

/** Most inputs one message may carry. */
export const MAX_INPUTS_PER_MESSAGE = 12;
/** Largest binary message the server accepts from a player. */
export const MAX_CLIENT_MESSAGE_BYTES = 512;

/** Longest wait the snapshot header can report for an input, in milliseconds. */
export const INPUT_AGE_MAX_MS = 250;
/** In the snapshot header's `gap`: no input from this player has been used yet. */
export const GAP_NEVER = 255;
export const GAP_MAX = 254;
/** In the snapshot header's `late`: the player's inputs are for ticks too far in the future to keep. */
export const LATE_TOO_EARLY = 255;
export const LATE_MAX = 250;
/** How many ticks ahead of the match an input may be and still be kept. About a second. */
export const INPUT_WINDOW_TICKS = 64;

const MOVE_STEPS = 127;
const VIEW_STEPS = 256;
/** Just past straight up or down, and a number a 32-bit float holds exactly. */
const PITCH_LIMIT = 1.5625;

const wrapAngle = (a: number): number => {
  if (a >= -Math.PI && a < Math.PI) return a;
  const turn = Math.PI * 2;
  return a - turn * Math.floor((a + Math.PI) / turn);
};

/**
 * Rounds an input to exactly what the server will receive. A player's game
 * predicts with the rounded input, so both ends run the rules on the same numbers.
 */
export const quantizeInput = (cmd: InputCmd): InputCmd => ({
  moveX: Math.round(Math.max(-1, Math.min(1, cmd.moveX || 0)) * MOVE_STEPS) / MOVE_STEPS,
  moveZ: Math.round(Math.max(-1, Math.min(1, cmd.moveZ || 0)) * MOVE_STEPS) / MOVE_STEPS,
  yaw: Math.fround(wrapAngle(Number.isFinite(cmd.yaw) ? cmd.yaw : 0)),
  pitch: Math.fround(Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, Number.isFinite(cmd.pitch) ? cmd.pitch : 0))),
  buttons: cmd.buttons & 0xffff,
});

export interface InputMessage {
  /** The server tick the first input is meant for. The rest follow on, one tick each. */
  firstTick: number;
  /** The server tick the player was looking at when the last input was made. */
  viewTick: number;
  cmds: InputCmd[];
}

/** `cmds` must already be rounded with `quantizeInput`. */
export const writeInputs = (w: ByteWriter, firstTick: number, viewTick: number, cmds: readonly InputCmd[]): void => {
  w.u8(MSG.INPUT);
  w.varint(firstTick);
  w.u32(Math.max(0, Math.round(viewTick * VIEW_STEPS)));
  w.u8(cmds.length);
  for (const c of cmds) {
    w.u8(Math.round(c.moveX * MOVE_STEPS) + 128);
    w.u8(Math.round(c.moveZ * MOVE_STEPS) + 128);
    w.f32(c.yaw);
    w.f32(c.pitch);
    w.varint(c.buttons);
  }
};

/** Reads an input message whose first byte has been consumed. Throws on anything malformed. */
export const readInputs = (r: ByteReader): InputMessage => {
  const firstTick = r.varint();
  const viewTick = r.u32() / VIEW_STEPS;
  const count = r.u8();
  if (count === 0 || count > MAX_INPUTS_PER_MESSAGE) throw new RangeError('Bad input count');
  const cmds: InputCmd[] = [];
  for (let i = 0; i < count; i++) {
    const mx = r.u8() - 128, mz = r.u8() - 128;
    const yaw = r.f32(), pitch = r.f32();
    const buttons = r.varint();
    if (Math.abs(mx) > MOVE_STEPS || Math.abs(mz) > MOVE_STEPS) throw new RangeError('Bad move');
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) throw new RangeError('Bad view');
    if (buttons > 0xffff) throw new RangeError('Bad buttons');
    cmds.push({
      moveX: mx / MOVE_STEPS,
      moveZ: mz / MOVE_STEPS,
      yaw,
      pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch)),
      buttons,
    });
  }
  return { firstTick, viewTick, cmds };
};

export interface SnapshotHeader {
  tick: number;
  /**
   * How many ticks ago the server last had an input from this player to use.
   * 0 means their input for this very tick arrived in time. Anything more
   * means the server carried on with their last input for that many ticks.
   */
  gap: number;
  /** Milliseconds the last input used had been waiting at the server. */
  inputAge: number;
  /**
   * Inputs that arrived after their tick had already been played: how many
   * ticks too late the worst of them was since the last snapshot. 0 for none.
   */
  late: number;
  /** The id of the unit this player controls. */
  unit: number;
  /** How many ids this player's hero has used from its own range, for numbering what it makes next. */
  ids: number;
}

export const writeSnapshotHeader = (w: ByteWriter, h: SnapshotHeader): void => {
  w.u8(MSG.SNAPSHOT);
  w.varint(h.tick);
  w.u8(h.gap);
  w.u8(h.inputAge);
  w.u8(h.late);
  w.varint(h.unit);
  w.varint(h.ids);
};

export const readSnapshotHeader = (r: ByteReader): SnapshotHeader => ({
  tick: r.varint(),
  gap: r.u8(),
  inputAge: r.u8(),
  late: r.u8(),
  unit: r.varint(),
  ids: r.varint(),
});

/** A ping carries the sender's clock; the pong sends it straight back. */
export const writePing = (w: ByteWriter, type: number, clientTime: number): void => {
  w.u8(type);
  w.f64(clientTime);
};

export const peekType = (data: Uint8Array): number => (data.length > 0 ? data[0]! : -1);

export const openMessage = (data: Uint8Array): ByteReader => {
  const r = new ByteReader(data);
  r.u8();
  return r;
};

export const TICK_MS = 1000 / TICK_RATE;

/** Trims and cleans a player name so it is safe to show to others. */
export const cleanName = (raw: unknown): string => {
  const text = typeof raw === 'string' ? raw : '';
  const cleaned = text
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} _\-'.]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
  return cleaned.length >= 1 ? cleaned : 'Player';
};
