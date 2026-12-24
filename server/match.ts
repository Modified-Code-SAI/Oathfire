// One match: ten seats, a rules world stepped 60 times a second, and a message
// to every connected player after each step.
//
// A seat is always filled. A bot plays it until a person takes it, and takes it
// back the moment that person leaves. If their connection drops instead, the
// bot covers for them under their name and the seat is kept for them a while,
// so they can come back to the same hero. One still connected who sends nothing
// for a few seconds (a hidden tab, a machine asleep) has the bot play for them
// until they send again. A room can be opened without bots:
// then a seat nobody plays stands empty, with no hero in the match, until a
// person takes it. Nothing here knows about sockets; a
// player is anything that can be sent bytes, which is what lets the tests run
// whole matches in memory.

import { randomBytes } from 'node:crypto';
import { type Body, type Build, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, TICK_RATE, cleanBuild, ticks } from '../src/sim/data';
import { CallLimiter, PING_CALLS } from '../src/sim/calls';
import { EmoteLimiter } from '../src/sim/emotes';
import { ChatLimiter, cleanChat } from '../src/sim/chat';
import { type CardInfo, sameCard } from '../src/sim/card';
import { cleanTitle } from '../src/sim/mastery';
import { startHomeRun, stepHomeRun } from '../src/sim/modes';
import type { ItemId } from '../src/sim/itemStore';
import { BOT_LEVELS, type BotLevelId, DEFAULT_MAP, MAPS, NEXT_GAMES, type RoomGame, SEATS_PER_TEAM, TEAM_COUNT, isBotLevel, isObjective, isRaidGame, nextInTurn, roomChoice } from '../src/sim/net/arena';
import { NEWS, type NewsEvent, OBJECTIVE_LIST, ObjectiveSender, RAID_NEWS, type RaidNewsEvent } from '../src/sim/net/objective';
import {
  type CallAsk,
  type CallHeard,
  type EmoteAsk,
  type EmoteSeen,
  GAP_MAX,
  GAP_NEVER,
  type Hello,
  type NextAsk,
  type NextPlace,
  INPUT_AGE_MAX_MS,
  INPUT_WINDOW_TICKS,
  LATE_MAX,
  LATE_TOO_EARLY,
  MAX_CLIENT_MESSAGE_BYTES,
  MSG,
  PROTOCOL_VERSION,
  type Pick,
  REFUSALS,
  REJOIN_SECONDS,
  RULES_MARK,
  type RefusalCode,
  type RoomLevel,
  type Said,
  type SayAsk,
  sameRules,
  type SeatInfo,
  type ServerText,
  type Standing,
  cleanName,
  readInputs,
  writePing,
  writeSnapshotHeader,
} from '../src/sim/net/protocol';
import type { RaidWireFrame, RaidWireHeroExtra, RaidWireShrine } from '../src/sim/net/raidWire';
import { type OutgoingEvent, SnapshotEncoder, SnapshotTables } from '../src/sim/net/snapshot';
import { entityLists } from '../src/sim/net/state';
import { ByteReader, ByteWriter } from '../src/sim/net/wire';
import { MatchCore, pickTeam, playAt } from '../src/sim/matchCore';
import { MapCollision } from '../src/sim/physics';
import type { RaidEvent } from '../src/sim/raid/types';
import { type Fall, type Tally, clearTally, emptyTally, packTally } from '../src/sim/tally';
import type { InputCmd, SimEvent, Unit } from '../src/sim/types';
import { v3 } from '../src/sim/vec';
import { Bot, type BotWorld } from '../src/sim/bots/brain';
import { type BotLevel, BOT_SKILLS, duelFoeAt } from '../src/sim/bots/levels';
import { botName } from '../src/sim/bots/names';
import { botBuild } from '../src/sim/bots/profiles';
import { type NavGrid, navFor } from '../src/sim/bots/nav';
import type { BotObjective } from '../src/sim/bots/objective';
import { chooseRaidTarget } from '../src/sim/bots/raidBrain';
import { ServerSim } from './netsim';
import { atGate } from '../src/sim/switching';

/** Two seats trade what their heroes have done, when a player moves from one to the other and a bot the other way. */
const swapTallies = (a: Tally, b: Tally): void => {
  const held = { ...a };
  Object.assign(a, { defeats: b.defeats, assists: b.assists, falls: b.falls, damage: b.damage, healing: b.healing, shielded: b.shielded });
  Object.assign(b, { defeats: held.defeats, assists: held.assists, falls: held.falls, damage: held.damage, healing: held.healing, shielded: held.shielded });
};

/** Anything a match can send bytes to. */
export interface Connection {
  send(data: Uint8Array | string): void;
  close(): void;
  /** Bytes handed to `send` that have not left yet. */
  readonly backlog: number;
}

export interface MatchOptions {
  /** The room code friends join with. */
  code: string;
  mapId?: string;
  /** What the room is played for. An objective mode needs a map built for it. A plain fight if left out. */
  game?: RoomGame;
  /** Practice rules: ultimates fill faster. */
  practice?: boolean;
  /** How well every bot plays, 0 to 1, in a room opened without a bot setting (`level`). */
  botSkill?: number;
  /**
   * How well the room's bots play (`BOT_LEVELS`, `BOT_SKILLS`): on a side with nobody on it at the setting, and on a
   * side with people as team mates do. Left out, every bot plays at `botSkill`.
   */
  level?: BotLevelId | null;
  /** False for a room of people only: a seat nobody plays stands empty rather than being played by a bot. */
  bots?: boolean;
  /** Seats on each team. Five unless set otherwise; one for a duel; 3 for Crownfall; 5 on team 0 for Co-op Raid. */
  seatsPerTeam?: number;
  /** True for single-team Co-op Raid rooms (`game === 'raid'`), seating all heroes on team 0. */
  coop?: boolean;
  /** Bots stand where they spawn and do nothing. For testing and for a quiet room. */
  idleBots?: boolean;
  /** Send a snapshot every this many ticks. 1 is the smoothest. */
  snapshotEvery?: number;
  /** Judge each player's hits against what was on their screen. On unless set false. */
  lagCompensation?: boolean;
  /** The furthest back a player's view is honoured, in milliseconds. */
  maxRewindMs?: number;
  /** The first team to this many defeats wins. 0 keeps no score. A practice room never keeps one. */
  target?: number;
  /** Minutes on the match clock. If neither team reaches the target, the one ahead when it runs out wins. */
  minutes?: number;
  /** Seconds between one match being decided and the next starting. */
  restSeconds?: number;
  /** True if the room is open to Quick play: strangers are seated in it. Otherwise only those with its code join. */
  quick?: boolean;
  /** Seconds a seat is kept for a person whose connection dropped. 0 hands it to a bot at once. */
  rejoinSeconds?: number;
  /** A clock in milliseconds. */
  now?: () => number;
  rng?: () => number;
}

/** How a match is won, unless the room is set up otherwise. The same as a match against bots in the browser. */
export const MATCH_RULES = { target: 50, minutes: 8, restSeconds: 15 } as const;

/**
 * Changing hero or team in a room. A change asked for out in the field waits until the hero is back at their gate,
 * or back from a defeat, so that it is no way out of a fight. Between matches, and in a practice room, it is at once.
 */
export const HERO_SWITCH = {
  /** True to change at once wherever the hero is. */
  anywhere: false,
  /** Seconds between one change and the next, so that a game sending change after change cannot flood the room. */
  gapSeconds: 1,
} as const;

/** What a player has asked to play, once it is known to be something the rules have. */
interface Wanted {
  hero: HeroId;
  body: Body;
  build: Build;
  team: number;
  /** The title to wear as the hero, by its place in the hero's titles, or -1 for none. */
  title: number;
}

interface WaitingInput {
  cmd: InputCmd;
  /** When it arrived, on the match clock. */
  at: number;
  /** The server tick the player had on screen when they made it. */
  viewTick: number;
}

/** In a room that keeps no score, free play say, how long after someone picks what it plays next it moves there. */
export const PICK_MOVE_TICKS = TICK_RATE * 10;
/** A player this far behind on receiving is not sent more until they catch up. */
const BACKLOG_PAUSE_BYTES = 96 * 1024;
/** A player who stays that far behind for this long is dropped. */
const BACKLOG_DROP_TICKS = TICK_RATE * 8;
/**
 * How long a hero carries on with its player's last input when nothing more arrives. A shorter gap is
 * the internet being itself. A longer one is a game that has stopped sending, a hidden tab or a frozen
 * machine, and the hero then stands still and holds its fire rather than run on with keys nobody is holding.
 */
const QUIET_TICKS = Math.round(TICK_RATE / 2);
/**
 * Nothing at all from a player for this long, not even the input a game sends every frame while its hero stands
 * still: their tab is put away, their machine has gone to sleep, or their link has gone quiet. The seat's bot plays
 * the hero for them, from where it stands, and hands it back the moment anything comes from them again. Well past
 * any stutter the game rides out, and past the point where their own game takes the link to have dropped.
 */
export const AWAY_TICKS = TICK_RATE * 5;
/**
 * Away this long, they are taken to have gone: the connection is let go and the seat kept for them, as after a
 * dropped link, so that the seat is not held for good by a tab left open, and their game takes it back by itself
 * once they are there to play.
 */
export const AWAY_LET_GO_TICKS = TICK_RATE * 180;
/**
 * A player whose game still sends, but who has touched nothing for this long: no key, button, mouse or stick. They
 * have walked away from a page left open, or sit in its menu. The seat's bot plays the hero for them, as for one
 * whose page has gone quiet, and hands it back the moment they move. Well past the wait to go back into the fight
 * after a defeat, its replay and a look at the scoreboard, in which a player may rightly touch nothing.
 */
export const IDLE_TICKS = TICK_RATE * 45;
/**
 * In Quick play, idle this long, they are let go with a word of why, and their game does not come back by itself:
 * a seat among strangers is not held for a page nobody is at.
 */
export const IDLE_LET_GO_TICKS = TICK_RATE * 180;
/** What a player let go for standing idle in Quick play is told. */
export const IDLE_LET_GO_MESSAGE = 'You were away from the keys for three minutes, so your seat went to someone else. Play finds you a new match.';
const HELD_EVENTS_MAX = 600;

/** Whether an input moves, presses or looks anything that the one before it did not: someone is at the keys. */
const touched = (cmd: InputCmd, before: InputCmd): boolean =>
  cmd.buttons !== 0 || cmd.moveX !== 0 || cmd.moveZ !== 0 || Math.abs(cmd.yaw - before.yaw) > 1e-4 || Math.abs(cmd.pitch - before.pitch) > 1e-4;

/** A key that takes a seat back after a dropped link. Long and random, so that nobody can guess another's. */
const newKey = (): string => randomBytes(15).toString('base64url');

export class Player {
  seat!: Seat;
  /** Takes this player's seat back if their connection drops. Sent to them alone, in their welcome. */
  key = '';
  /** The player's card (src/sim/card.ts) as their game last sent it, checked for a signed-in player. Null for none. */
  card: CardInfo | null = null;
  /**
   * Inputs that have arrived, each filed under the tick it is meant for. The
   * player's game runs a little ahead of the match so that every input is
   * already waiting here when its tick comes round.
   */
  readonly waiting = new Map<number, WaitingInput>();
  /** The last input used. The match carries on with it when the next one has not arrived. */
  lastCmd: InputCmd;
  /** The tick the last input used was for, or -1 before the first. */
  appliedTick = -1;
  /** Buttons from inputs that arrived too late, so a tap in them is not lost. */
  carryButtons = 0;
  viewTick = -1;
  inputAge = 0;
  /** How many ticks too late the worst recent input was. Sent with the next snapshot. */
  late = 0;
  stalledTicks = 0;
  /** Ticks on which the server had no input for this player and repeated the last one. */
  starvedTicks = 0;
  /** How many ticks in a row have had no input. */
  quietTicks = 0;
  /** Inputs that arrived after their tick had been played. */
  lateInputs = 0;
  closed = false;
  /** A change of hero or team the player has asked for that waits until they are at their gate. */
  wanted: Wanted | null = null;
  /** The tick of their last change of hero or team. */
  changedAt = -Infinity;
  /** Keeps them from calling to their team too often. */
  readonly calls = new CallLimiter();
  /** Keeps them from emoting too often. */
  readonly emotes = new EmoteLimiter();
  /** Keeps them from flooding the room's chat. */
  readonly chats = new ChatLimiter();
  readonly encoder = new SnapshotEncoder();
  readonly held: { tick: number; cause: number; ev: unknown }[] = [];
  /** The same player on the connection that took over from this one, once one has. */
  next: Player | null = null;
  /** The tick on which anything last came from this player, or -1 before the first. */
  heardAt = -1;
  /** True while the seat's bot plays the hero for them, because nothing has come from them for a while. */
  absent = false;
  /**
   * The tick on which this player last moved, pressed or looked anything: -1 until their first input. Their game
   * sends every frame whether or not anyone is at it, so this is what says whether anyone is.
   */
  movedAt = -1;

  constructor(
    readonly conn: Connection,
    readonly name: string,
    facing: number,
  ) {
    this.lastCmd = { moveX: 0, moveZ: 0, yaw: facing, pitch: 0, buttons: 0 };
  }

  /**
   * Carries on from `old`, this same player on the connection this one takes over from, as when their game opens
   * a new link before the host cuts the old one: the inputs already sent for ticks still to come, the timing as it
   * stood, a change of hero waiting for the gate, and whatever has happened that they have not yet been told of.
   * Anything that still comes in over the old connection is passed on to this one. The new connection is sent the
   * match afresh, as to a newcomer, since what was sent over the old one counts for nothing on it.
   */
  carryOn(old: Player): void {
    for (const [tick, input] of old.waiting) this.waiting.set(tick, input);
    this.lastCmd = old.lastCmd;
    this.appliedTick = old.appliedTick;
    this.carryButtons = old.carryButtons;
    this.viewTick = old.viewTick;
    this.inputAge = old.inputAge;
    this.quietTicks = old.quietTicks;
    this.starvedTicks = old.starvedTicks;
    this.lateInputs = old.lateInputs;
    this.wanted = old.wanted;
    this.changedAt = old.changedAt;
    this.absent = old.absent;
    this.held.push(...old.held);
    old.held.length = 0;
    old.waiting.clear();
    old.next = this;
  }

  /** This player as they are connected now: themselves, or whoever took over from them on a newer connection. */
  get current(): Player {
    let player: Player = this;
    while (player.closed && player.next) player = player.next;
    return player;
  }
}

/** A place in the match, with what its hero has done in the match being played. */
export interface Seat extends Tally {
  index: number;
  team: number;
  slot: number;
  hero: HeroId;
  body: Body;
  name: string;
  unit: Unit;
  bot: Bot;
  player: Player | null;
  /**
   * The title the person in the seat wears as its hero, by its place in the hero's titles (src/sim/mastery.ts),
   * or -1 for none. Bots wear none.
   */
  title: number;
  /** The card of the person in the seat, kept with their name while a bot covers for them. Null for a bot's seat. */
  card: CardInfo | null;
  /**
   * Kept for a person whose connection dropped, while the bot covers for them under their name: the key they
   * come back with, and the tick it is kept until. Null for a seat that nobody is coming back to. In a room
   * without bots the hero stands where it was until they are back.
   */
  away: { key: string; until: number } | null;
  /** True for a seat that stands empty in a room without bots: nobody plays it, and its hero is out of the match. */
  empty: boolean;
}

/**
 * A room's match. What it shares with a match run in the browser is in `MatchCore` (src/sim/matchCore.ts): the rules
 * world, the seats, the score and the winner, the objective's rules, and what the bots are told.
 */
export class Match extends MatchCore<Seat, ServerSim> {
  readonly code: string;
  /** What the room is played for. */
  readonly game: RoomGame;
  readonly players = new Set<Player>();
  readonly snapshotEvery: number;
  readonly practice: boolean;
  /** The first team to this many wins. 0 if this room keeps no score. */
  readonly target: number;
  /** The tick the match clock runs out at. */
  endsAt = 0;
  /** The tick the next match starts at, once this one is decided. */
  nextAt: number | null = null;
  /** Matches this room has played to the end. */
  matchesPlayed = 0;
  /** Milliseconds each of the recent ticks took, for the status page. */
  tickCostMs = 0;
  /** Bytes sent to players since the match began. */
  bytesOut = 0;
  /** True if the room is open to Quick play. */
  readonly quick: boolean;
  /** False for a room of people only, where a seat nobody plays stands empty. */
  readonly bots: boolean;
  /** True for single-team Co-op Raid rooms (`game === 'raid'`), seating all heroes on team 0. */
  readonly coop: boolean;
  /**
   * Set once the room is to move on to its next match somewhere else (`nextPlace`), when the rest after a match ends,
   * or in a room that keeps no score a few seconds after the pick. The lobby moves it (`moveOut`), and it plays no more.
   */
  moving: NextPlace | null = null;
  /** Where someone in this room of friends asked for its next match to be played (`NextAsk`). */
  private picked: NextPlace | null = null;
  /** In a room that keeps no score, the tick it moves on to what was picked. */
  private moveAt: number | null = null;
  /**
   * In a room opened where another moved to, the keys its players had there (`carryKeys`): each keeps theirs, so
   * that a game whose first try to come over timed out takes the same seat when it tries again.
   */
  private readonly carried = new Set<string>();

  /** How well the room's bots play (`MatchOptions.level`), or null for every bot at the server's own skill. */
  level: BotLevelId | null;
  /** Who in the room last changed how well its bots play (`setLevel`). */
  private levelBy: string | null = null;
  /** Which sides had people on them when the bots' skill was last set (`fitBots`), and at what setting. */
  private fitted = '';
  private readonly botSkill: number;

  /** What each side's bots know of the match, and how well they play: one for each team. */
  private readonly botWorlds: BotWorld[];
  /**
   * In a duel each bot plays on its own, by its seat's place in `seats`: on a side with nobody on it as its hero's bot
   * should at the setting (`duelFoeAt`), so that each hero's is about as tough; on a side with people, as team mates do.
   */
  private readonly ownWorlds = new Map<number, BotWorld>();
  private readonly tables = new SnapshotTables();
  /** True when a tally has changed since players were last told. Damage and healing change all the time, so they are told at most once a second. */
  private talliesMoved = false;
  private toldAt = -Infinity;
  private readonly inputs = new Map<number, InputCmd>();
  private readonly out = new ByteWriter(4096);
  private readonly now: () => number;
  private readonly rng: () => number;
  private readonly idleBots: boolean;
  private readonly clockTicks: number;
  private readonly restTicks: number;
  private readonly rejoinTicks: number;
  private readonly sender = new ObjectiveSender();
  /** The rules' events of the tick being played, for the run out of the gate. */
  private readonly happened: SimEvent[] = [];

  constructor(options: MatchOptions) {
    const map = MAPS[options.mapId ?? DEFAULT_MAP];
    if (!map) throw new Error(`Unknown map: ${options.mapId}`);
    const practice = options.practice ?? false;
    const collision = new MapCollision(map);
    // A duel plays the heroes' duel numbers (DUEL_TUNING in src/sim/data.ts), and two against two its pair shares too.
    const duel = options.game === 'duel';
    const pairs = duel && Math.round(options.seatsPerTeam ?? SEATS_PER_TEAM) === 2;
    super(new ServerSim(collision, map, { practice, duel, pairs }), map, collision);
    this.idleBots = options.idleBots ?? false;
    this.code = options.code;
    this.now = options.now ?? (() => performance.now());
    this.rng = options.rng ?? Math.random;
    this.practice = practice;
    this.game = options.game ?? 'skirmish';
    this.coop = options.coop ?? this.game === 'raid';
    this.clockTicks = Math.max(1, ticks((options.minutes ?? MATCH_RULES.minutes) * 60));
    this.restTicks = Math.max(1, ticks(options.restSeconds ?? MATCH_RULES.restSeconds));
    this.rejoinTicks = Math.max(0, ticks(options.rejoinSeconds ?? REJOIN_SECONDS));
    this.quick = options.quick ?? false;
    this.bots = options.bots ?? true;
    this.snapshotEvery = Math.max(1, Math.round(options.snapshotEvery ?? 1));
    if (isObjective(this.game)) this.openRules(this.game, this.rng() < 0.5 ? 0 : 1);
    const defaultSeats = this.game === 'raidPvPvE' ? 3 : SEATS_PER_TEAM;
    const seatsPerTeam = Math.max(1, Math.min(SEATS_PER_TEAM, Math.round(options.seatsPerTeam ?? defaultSeats)));
    const teamCount = this.coop ? 1 : TEAM_COUNT;
    if (isRaidGame(this.game)) {
      this.openRaid(this.game === 'raid' ? 'coop' : 'pvpve', this.game === 'raid' ? seatsPerTeam : seatsPerTeam * 2, {
        seatCount: seatsPerTeam * teamCount,
        seed: Math.max(1, Math.floor(this.rng() * 0x7fffffff)),
      });
    }
    // An objective mode keeps its own score and clock. The plain fight counts defeats against the room's settings.
    this.target = this.rules ? this.rules.view.target : this.raid || this.practice ? 0 : Math.max(0, Math.round(options.target ?? MATCH_RULES.target));
    this.endsAt = this.rules ? this.rules.view.matchClock : this.raid ? this.raid.getView().clockTicks : this.clockTicks;
    this.sim.maxRewindTicks = ticks((options.maxRewindMs ?? 300) / 1000);
    if (options.lagCompensation !== false) {
      this.sim.views = {
        viewTick: (unit) => {
          const player = this.byUnit.get(unit.id)?.player;
          return player && player.viewTick >= 0 ? player.viewTick : null;
        },
      };
    }
    let nav: NavGrid | null = null;
    this.botSkill = Math.max(0, Math.min(1, options.botSkill ?? 0.5));
    this.level = isBotLevel(options.level) ? options.level : null;
    const objective = this.raid ? this.raidBotObjective() : this.botGoal();
    // Each side's bots play as well as the room sets them to (`fitBots`), but share one map of the ways about it.
    const newWorld = (): BotWorld => ({
      sim: this.sim,
      // Built when a bot first looks for its way. A room of people only, a duel say, never asks.
      get nav() {
        return (nav ??= navFor(map, collision));
      },
      rng: this.rng,
      skill: this.botSkill,
      ...(objective ? { objective } : {}),
    });
    this.botWorlds = Array.from({ length: TEAM_COUNT }, newWorld);

    const taken = new Set<string>();
    for (let team = 0; team < teamCount; team++) {
      const heroes = this.pickSide(seatsPerTeam);
      for (let slot = 0; slot < seatsPerTeam; slot++) {
        const hero = heroes[slot % heroes.length]!;
        const body: Body = this.rng() < 0.5 ? 'male' : 'female';
        const unit = this.sim.addHero(hero, team, slot, { body, build: botBuild(hero, this.rng, this.sim.options.duel) });
        const name = botName(taken, this.rng);
        taken.add(name);
        const world = this.sim.options.duel ? newWorld() : this.botWorlds[team]!;
        if (this.sim.options.duel) this.ownWorlds.set(this.seats.length, world);
        const seat = this.seat({
          index: this.seats.length,
          team,
          slot,
          hero,
          body,
          name,
          unit,
          bot: new Bot(world, unit),
          player: null,
          title: -1,
          card: null,
          away: null,
          empty: false,
          ...emptyTally(),
        });
        // A room of people only starts with every seat empty.
        if (!this.bots) this.vacate(seat);
      }
    }
    this.fitBots();
    // Everyone runs out of their gate at the start, as they will each time they come back.
    if (this.rules || (!this.raid && this.game !== 'freeplay')) startHomeRun(this.sim);
  }

  /** Bot objective adapter feeding `chooseRaidTarget` (`src/sim/bots/raidBrain.ts`) to Raid ally/PvPvE bots. */
  private raidBotObjective(): BotObjective {
    const flanks = this.map.objective?.flanks ?? [[], []];
    return {
      flanks,
      flankChance: () => 0.25,
      goal: (unit) => {
        if (!this.raid) return null;
        const view = this.raid.getView();
        const decision = chooseRaidTarget(unit.pos, unit.team, view);
        if (!decision) return null;
        const radius = decision.kind === 'seal' || decision.kind === 'extraction' ? 3.5 : 5.0;
        return { pos: decision.pos, radius };
      },
    };
  }

  /**
   * Heroes for one team of bots: one of each role, then whoever is left (`pickTeam`). A side of fewer seats than
   * that, in a duel, takes any of them, so a lone bot is not always a Bulwark.
   */
  private pickSide(seats: number): HeroId[] {
    const team = pickTeam(this.rng);
    if (seats < 4) {
      for (let i = team.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [team[i], team[j]] = [team[j]!, team[i]!];
      }
    }
    return team;
  }

  get tick(): number {
    return this.sim.tick;
  }

  /** Heroes on each side: five, three in Crownfall, five on team 0 in Co-op Raid, or one/two in a duel. */
  get perSide(): number {
    return this.coop ? this.seats.length : this.seats.length / TEAM_COUNT;
  }

  get humans(): number {
    return this.players.size;
  }

  /** Seats kept for people whose connection dropped, with a bot covering for each. */
  get held(): number {
    let n = 0;
    for (const s of this.seats) if (s.away) n++;
    return n;
  }

  /** Seats a newcomer could take: a bot plays them, or they stand empty, and nobody is coming back to them. */
  get openSeats(): number {
    let n = 0;
    for (const s of this.seats) if (!s.player && !s.away) n++;
    return n;
  }

  roster(): SeatInfo[] {
    return this.seats.map((s) => ({
      seat: s.index,
      team: s.team,
      unit: s.unit.id,
      hero: s.hero,
      body: s.body,
      name: s.name,
      bot: s.player === null,
      ...(s.away ? { away: true } : {}),
      ...(s.player?.absent ? { absent: true } : {}),
      ...(s.empty ? { empty: true } : {}),
      ...(s.title >= 0 ? { title: s.title } : {}),
      ...(s.card ? { card: s.card } : {}),
    }));
  }

  /** The score, the clock and each seat's tally, as players are told them. */
  standing(): Standing {
    const next = this.nextPlace;
    return {
      t: 'standing',
      score: [this.score[0], this.score[1]],
      target: this.target,
      tickRate: TICK_RATE,
      endsAt: this.endsAt,
      winner: this.winner,
      nextAt: this.moveAt ?? this.nextAt,
      tallies: this.seats.map(packTally),
      // Said only while the room is to move: it is sent every second or so.
      ...(next ? { next } : {}),
      ...(this.roomLevel ? { level: this.roomLevel } : {}),
    };
  }

  // ------------------------------------------------------------ the bots' skill

  /** How well the room's bots play, and who set it, as players are told. Null in a room without bots or a setting. */
  get roomLevel(): RoomLevel | null {
    if (!this.bots || !this.level) return null;
    return { level: this.level, ...(this.levelBy ? { by: this.levelBy } : {}) };
  }

  /**
   * A player in a room of friends with bots sets how well they play, from now on. Everyone is told. Quick play rooms
   * keep what they were opened with: nobody changes it for strangers.
   */
  setLevel(player: Player, level: BotLevelId): void {
    player = player.current;
    if (player.closed || !this.players.has(player) || this.quick || !this.roomLevel || !isBotLevel(level)) return;
    if (level === this.level) return;
    this.level = level;
    this.levelBy = player.seat.name;
    this.fitBots();
    this.announceStanding();
  }

  /** How well the bots on `team` play now (`fitBots`). */
  botPlay(team: number): BotLevel {
    const world = this.botWorlds[team]!;
    return { skill: world.skill, ...(world.ease ? { ease: world.ease } : {}) };
  }

  /**
   * Sets how well each side's bots play, from the room's setting and who is where: on a side with nobody on it, at
   * the setting; on a side with people on it, someone kept away by a dropped link included, as team mates do. With
   * people on both sides neither side has sharper bots. Done each tick, as people come, go and change sides.
   */
  private fitBots(): void {
    const level = this.level;
    const peopled = this.botWorlds.map((_, team) => this.seats.some((s) => s.team === team && (s.player !== null || s.away !== null)));
    // In a duel each bot of a side with nobody on it plays as its hero's should, so a change of hero changes it too.
    const heroes = this.ownWorlds.size > 0 ? this.seats.map((s) => s.hero).join() : '';
    const key = `${level ?? this.botSkill}:${peopled.join()}:${heroes}`;
    if (key === this.fitted) return;
    this.fitted = key;
    this.botWorlds.forEach((world, team) => playAt(world, level ? BOT_SKILLS[level][peopled[team] ? 'friends' : 'foes'] : { skill: this.botSkill }));
    for (const [index, world] of this.ownWorlds) {
      const seat = this.seats[index]!;
      playAt(world, level && !peopled[seat.team] ? duelFoeAt(seat.hero, BOT_LEVELS.indexOf(level)) : this.botPlay(seat.team));
    }
  }

  /** How well the bot in `seat` plays now: in a duel each on its own (`fitBots`), otherwise as its side's do. */
  botPlayOf(seat: Seat): BotLevel {
    const world = this.ownWorlds.get(seat.index) ?? this.botWorlds[seat.team]!;
    return { skill: world.skill, ...(world.ease ? { ease: world.ease } : {}) };
  }

  // ------------------------------------------------------- the next match

  /** Where the room's next match is played, if not here: what someone in it picked, or in Quick play the next map in turn. */
  get nextPlace(): NextPlace | null {
    if (this.picked) return this.picked;
    if (this.quick && this.rules && this.map.objective) {
      const map = nextInTurn(this.map.id);
      if (map !== this.map.id) return { game: this.game, map };
    }
    return null;
  }

  /**
   * A player in a room of friends picks what it plays next. Everyone is told. Picking what it plays now calls off
   * the pick. Quick play rooms take their maps in turn, and nobody picks for strangers.
   */
  next(player: Player, ask: Omit<NextAsk, 't'>): void {
    player = player.current;
    if (player.closed || !this.players.has(player) || this.quick || this.moving) return;
    if (!NEXT_GAMES.includes(ask.game)) return;
    const { game, map } = roomChoice(ask.game, ask.map);
    const here = game === this.game && (map === null || map === this.map.id);
    this.picked = here ? null : { game, map, by: player.seat.name };
    // A room that keeps no score has no end of a match to wait for: it moves on a few seconds after the pick.
    if (this.target === 0 && !this.rules) this.moveAt = this.picked ? this.sim.tick + PICK_MOVE_TICKS : null;
    this.announceStanding();
  }

  /** The rest after a match is over: the next match starts here, or the room moves on to where it is to be played. */
  private restOver(): void {
    const place = this.nextPlace;
    if (place) this.moving = place;
    else this.rematch();
  }

  /** The keys of everyone in the room, seated or with their seat kept: to carry to where it moves (`carryKeys`). */
  keys(): string[] {
    const keys: string[] = [];
    for (const seat of this.seats) {
      if (seat.away) keys.push(seat.away.key);
      else if (seat.player) keys.push(seat.player.key);
    }
    return keys;
  }

  /** Keys the players of the room this one moved on from had there, for each to keep here (`keys`). */
  carryKeys(keys: Iterable<string>): void {
    for (const key of keys) this.carried.add(key);
  }

  /**
   * Sends everyone in the room on to where its next match is played (`moving`): each is told where, and their
   * connection is closed, for their game to come back to the room under its code once the lobby has opened it
   * there. Then lets go of everything the match holds.
   */
  moveOut(): void {
    const place = this.moving;
    if (!place) return;
    this.sendOff({ t: 'move', game: place.game, map: place.map });
    this.collision.dispose();
  }

  /** Tells everyone in the room one last thing and closes their connections. */
  private sendOff(last: ServerText): void {
    const text = JSON.stringify(last);
    for (const p of this.players) {
      p.closed = true;
      try {
        p.conn.send(text);
        p.conn.close();
      } catch {
        // A connection that has already gone.
      }
    }
    this.players.clear();
  }

  // ------------------------------------------------------- joining and leaving

  /** Seats a new player, or says why not. A player coming back with their key takes back the seat kept for them. */
  join(conn: Connection, hello: Hello): Player | RefusalCode {
    if (hello.v !== PROTOCOL_VERSION || !sameRules(hello.rules)) return 'version';
    const kept = hello.key ? this.keptFor(hello.key) : null;
    if (kept) return this.rejoin(kept, conn);
    // Strangers seated by Quick play are spread over both teams, so that people play against people.
    const seat = this.freeSeat(hello.team, hello.quick === true);
    if (!seat) return 'room-full';

    const others = new Set(this.seats.filter((s) => s !== seat).map((s) => s.name));
    let name = cleanName(hello.name);
    for (let n = 2; others.has(name); n++) name = `${cleanName(hello.name).slice(0, 13)} ${n}`;
    // The newcomer starts fresh at the spawn point with the hero they chose.
    const hero = (HERO_IDS as readonly string[]).includes(hello.hero) ? (hello.hero as HeroId) : seat.hero;
    const body: Body = hello.body === 'female' || hello.body === 'male' ? hello.body : HERO_DEFAULT_BODY[hero];
    // Their build comes with them. Anything in it the rules do not know becomes the standard form.
    this.rehero(seat, seat.slot, hero, body, hello.build);
    seat.empty = false;
    const player = new Player(conn, name, seat.unit.yaw);
    // A player of the room this one moved on from keeps their key; anyone else is given one.
    player.key = hello.key && this.carried.delete(hello.key) ? hello.key : newKey();
    player.seat = seat;
    seat.name = name;
    // A title belongs to the hero it was earned with, so one sent with a hero the rules do not know is not worn.
    seat.title = hero === hello.hero ? cleanTitle(hello.title) : -1;
    player.card = hello.card ?? null;
    seat.card = player.card;
    seat.player = player;
    this.players.add(player);
    this.spareMates(seat);
    this.welcome(player);
    this.announceRoster(player);
    return player;
  }

  /**
   * In a duel a bot on the newcomer's side that plays the same hero takes another, so that two a side are two
   * heroes. Only while it still stands alive at its gate, as when the room has just opened: a bot out fighting
   * carries on as it is.
   */
  private spareMates(seat: Seat): void {
    if (this.perSide >= SEATS_PER_TEAM) return;
    for (const mate of this.seats) {
      if (mate === seat || mate.team !== seat.team || mate.hero !== seat.hero || mate.player || mate.away || mate.empty) continue;
      if (!mate.unit.alive || !atGate(this.map, mate.unit)) continue;
      const taken = new Set(this.seats.filter((s) => s.team === seat.team).map((s) => s.hero));
      const free = HERO_IDS.filter((h) => !taken.has(h));
      const hero = free[Math.floor(this.rng() * free.length)]!;
      const body: Body = this.rng() < 0.5 ? 'male' : 'female';
      this.rehero(mate, mate.slot, hero, body, botBuild(hero, this.rng, this.sim.options.duel));
      mate.bot.control(mate.unit);
      this.tellBack(mate);
    }
  }

  /** The seat kept for, or still held by, the player whose welcome carried `key`. */
  private keptFor(key: string): Seat | null {
    return this.seats.find((s) => s.away?.key === key || (s.player !== null && s.player.key === key)) ?? null;
  }

  /**
   * Gives a player back their seat after a dropped link. The bot that covered for them steps out, and they take
   * the hero as it stands, where it stands, with what it has charged and their tally. If their old connection has
   * not yet been seen to close, as a dropped link can take a while to show, or is still open because their game
   * is moving to a new one before the host cuts it, the new one takes over from it and carries straight on.
   */
  private rejoin(seat: Seat, conn: Connection): Player {
    const old = seat.player;
    const key = seat.away?.key ?? old!.key;
    const player = new Player(conn, seat.name, seat.unit.yaw);
    if (old) {
      this.sendText(old, { t: 'error', code: 'replaced', message: REFUSALS.replaced });
      this.players.delete(old);
      old.closed = true;
      old.conn.close();
      player.carryOn(old);
      // Their hello is word from them: they are back, whatever the old connection last carried. A bot playing for
      // them stops, and the hero waits for their first input, as it does for anyone just seated.
      player.heardAt = this.sim.tick;
    }
    seat.away = null;
    player.key = key;
    player.seat = seat;
    player.card = seat.card;
    seat.player = player;
    this.players.add(player);
    this.welcome(player);
    this.announceRoster(player);
    return player;
  }

  /** Tells a newly seated player where they are: the room, their seat, who sits where, and how the match stands. */
  private welcome(player: Player): void {
    this.sendText(player, {
      t: 'welcome',
      v: PROTOCOL_VERSION,
      ...(RULES_MARK ? { rules: RULES_MARK } : {}),
      room: this.code,
      game: this.game,
      map: this.map.id,
      tickRate: TICK_RATE,
      snapshotEvery: this.snapshotEvery,
      practice: this.practice,
      ...(this.bots ? {} : { bots: false }),
      seat: player.seat.index,
      roster: this.roster(),
      key: player.key,
      quick: this.quick,
      calls: true,
      emotes: true,
      next: true,
      ...(this.quick ? {} : { chat: true }),
      ...(this.coop ? { coop: true } : {}),
    });
    this.sendText(player, this.standing());
    if (this.raid) {
      const rv = this.raid.getView();
      if (rv.stage === 'boonDraft' && rv.boonChoices.length > 0 && rv.pickedBoons[player.seat.index] === undefined) {
        this.sendText(player, {
          t: 'boonOffer',
          choices: rv.boonChoices,
          deadlineSec: Math.max(1, Math.ceil(rv.boonDraftTicks / TICK_RATE)),
        });
      }
    }
  }

  /**
   * The seat a newcomer gets: an open seat (a bot's, or an empty one) on the team they asked for, if it has one.
   * Otherwise one on the team with the most people that still has an open seat, so that friends who join by code
   * play side by side. With `spread`, for a stranger seated by Quick play, the team with the fewest people instead.
   * In a fight without bots, a newcomer who has not asked for a team goes where they will have someone to fight.
   */
  private freeSeat(team?: number | null, spread = false): Seat | null {
    if (team === 0 || team === 1) {
      const asked = this.openSeatOn(team);
      if (asked) return asked;
    }
    const people = this.peopleOn();
    // In a fight without bots, newcomers are spread over the teams so that there is someone to fight. In free play
    // they go in beside their friends, as in any room, and can move across if they want to fight one another.
    if (!this.bots && !this.practice) spread = true;
    let best: Seat | null = null;
    for (const s of this.seats) {
      if (s.player || s.away) continue;
      if (!best) best = s;
      else if (spread ? people[s.team]! < people[best.team]! : people[s.team]! > people[best.team]!) best = s;
    }
    return best;
  }

  /** A seat on `team` that a bot plays, or that stands empty, and nobody is coming back to, or null if there is none. */
  private openSeatOn(team: number): Seat | null {
    return this.seats.find((s) => s.team === team && !s.player && !s.away) ?? null;
  }

  /** How many people are playing on each team, counting those a seat is kept for. */
  private peopleOn(): number[] {
    const people = new Array<number>(TEAM_COUNT).fill(0);
    for (const s of this.seats) if (s.player || s.away) people[s.team]!++;
    return people;
  }

  // ------------------------------------------------------ changing hero or team

  /**
   * A seated player asks to play another hero, version or set of forms, or on the other team. It happens now
   * if they are at their gate (or the room allows it anywhere), and otherwise once they are. Asking for what
   * they already play calls off anything waiting. The player is told how it stands either way.
   */
  pick(player: Player, pick: Omit<Pick, 't' | 'token'>): void {
    player = player.current;
    if (player.closed || !this.players.has(player)) return;
    const seat = player.seat;
    const known = (HERO_IDS as readonly string[]).includes(pick.hero);
    const hero = known ? (pick.hero as HeroId) : seat.hero;
    const body: Body = pick.body === 'female' || pick.body === 'male' ? pick.body : hero === seat.hero ? seat.body : HERO_DEFAULT_BODY[hero];
    // Anything in the build the rules do not know becomes the standard form, as when joining.
    const build = cleanBuild(hero, known ? pick.build : seat.unit.hero?.build);
    let team = pick.team === 0 || pick.team === 1 ? pick.team : seat.team;
    let note: string | undefined;
    if (team !== seat.team && !this.openSeatOn(team)) {
      note = `Team ${team + 1} is full of players, so you stay where you are.`;
      team = seat.team;
    }
    // A title left out stays as it is while the hero does. A new hero starts with none unless one is asked for.
    const title = typeof pick.title === 'number' ? cleanTitle(pick.title) : hero === seat.hero ? seat.title : -1;
    // A new card is shown at once, wherever the hero is: it is not a change of hero.
    let told = false;
    if (pick.card && !sameCard(pick.card, player.card)) {
      player.card = seat.card = pick.card;
      told = true;
    }
    const want: Wanted = { hero, body, build, team, title };
    if (this.plays(seat, want)) {
      player.wanted = null;
      // Wearing another title is not a change of hero, so it waits for nothing.
      if (seat.title !== title) {
        seat.title = title;
        told = true;
      }
      if (told) this.announceRoster(null);
      this.tellSeat(player, note);
      return;
    }
    if (told) this.announceRoster(null);
    player.wanted = want;
    if (this.mayChange(player)) this.change(player);
    else this.tellSeat(player, note);
  }

  /** True if the seat already plays what is wanted. */
  private plays(seat: Seat, want: Wanted): boolean {
    return seat.team === want.team && this.playsNow(seat, want.hero, want.body, want.build);
  }

  /** True if the player's change can be made this moment. */
  private mayChange(player: Player): boolean {
    if (this.sim.tick - player.changedAt < HERO_SWITCH.gapSeconds * TICK_RATE) return false;
    return this.changeable(player.seat.unit, HERO_SWITCH.anywhere || this.practice);
  }

  /** Makes the changes that have been waiting for their players to reach their gates. Run before each tick. */
  private changeWaiting(): void {
    for (const player of this.players) if (player.wanted && this.mayChange(player)) this.change(player);
  }

  /**
   * Gives the player what they asked for. A new team means a bot's seat there: the bot steps out, and the
   * player's old seat goes to a bot, which carries on with the hero where it stands. Each player keeps their own
   * tally. Either way the player's hero starts afresh at the gate, as it would coming back from a defeat.
   */
  private change(player: Player): void {
    const want = player.wanted;
    player.wanted = null;
    if (!want) return;
    let seat = player.seat;
    let note: string | undefined;
    if (want.team !== seat.team) {
      const to = this.openSeatOn(want.team);
      if (!to) {
        // Someone took the last seat there while this waited. The rest of the change still goes ahead.
        note = `Team ${want.team + 1} filled up, so you stay where you are.`;
        if (this.plays(seat, { ...want, team: seat.team })) {
          this.tellSeat(player, note);
          return;
        }
      } else {
        // The bot that had the seat takes over the one the player leaves, under its own name, with its own tally.
        // In a room without bots the seat left stands empty.
        const left = seat;
        swapTallies(left, to);
        left.player = null;
        if (this.bots) {
          left.name = to.name;
          left.title = -1;
          left.card = null;
          left.bot.control(left.unit);
        } else this.vacate(left);
        seat = to;
      }
    }
    this.rehero(seat, seat.slot, want.hero, want.body, want.build);
    seat.empty = false;
    seat.name = player.name;
    seat.title = want.title;
    seat.card = player.card;
    seat.player = player;
    player.seat = seat;
    player.changedAt = this.sim.tick;
    player.lastCmd = { moveX: 0, moveZ: 0, yaw: seat.unit.yaw, pitch: 0, buttons: 0 };
    player.carryButtons = 0;
    this.tellBack(seat);
    this.announceRoster(null);
    this.tellSeat(player, note);
  }

  /**
   * A player calls to their team (src/sim/calls.ts). It is passed on to the other people on their team, unless
   * they are calling too often. A ping names the foe pointed at only if it is a foe's hero, and a call about the
   * ultimate carries how full it really is. The bots on the team take it as asked (src/sim/bots/orders.ts), and
   * one of them says, a moment later, that it is on its way.
   */
  call(player: Player, ask: Omit<CallAsk, 't'>): void {
    player = player.current;
    if (player.closed || !this.players.has(player)) return;
    // A ping with no spot says nothing.
    if (PING_CALLS.has(ask.call) && !ask.at) return;
    if (!player.calls.allow(ask.call, this.sim.tick / TICK_RATE)) return;
    const seat = player.seat;
    const heard: CallHeard = { t: 'call', seat: seat.index, call: ask.call };
    let foeUnit: Unit | null = null;
    if (PING_CALLS.has(ask.call) && ask.at) {
      heard.at = ask.at;
      const foe = ask.unit === null || ask.unit === undefined ? undefined : this.byUnit.get(ask.unit);
      if (ask.call === 'enemy' && foe && foe.team !== seat.team) {
        heard.unit = foe.unit.id;
        foeUnit = foe.unit;
      }
    }
    if (ask.call === 'ult') heard.charge = Math.max(0, Math.min(100, Math.floor(seat.unit.hero?.ult ?? 0)));
    for (const other of this.players) if (other !== player && other.seat.team === seat.team) this.sendText(other, heard);
    // In a room without bots nobody else is there to hear it.
    if (this.idleBots || !this.bots) return;
    const bots = this.seats.filter((s) => s.player === null && !s.empty);
    const at = heard.at ? v3(heard.at.x, heard.at.y, heard.at.z) : null;
    this.callTo(bots, seat.unit, ask.call, at, foeUnit);
  }

  /**
   * A player emotes (src/sim/emotes.ts). Everyone else in the match is told, friend and foe, unless they are
   * emoting too often or their hero is down: the emote is drawn on the hero's body, which each game stops as
   * the hero moves or acts.
   */
  emote(player: Player, ask: Omit<EmoteAsk, 't'>): void {
    player = player.current;
    if (player.closed || !this.players.has(player)) return;
    const seat = player.seat;
    if (!seat.unit.alive || !player.emotes.allow(this.sim.tick / TICK_RATE)) return;
    const seen: EmoteSeen = { t: 'emote', seat: seat.index, emote: ask.emote };
    for (const other of this.players) if (other !== player) this.sendText(other, seen);
  }

  /**
   * A player in a room of friends says something (src/sim/chat.ts): to the people on their team, or with `all` to
   * everyone in the room. It goes to them too, so their own line shows once it has been passed on. Nothing is passed
   * on in Quick play, which strangers share, nor a line with nothing left once made plain, nor one too many.
   */
  say(player: Player, ask: Omit<SayAsk, 't'>): void {
    player = player.current;
    if (player.closed || !this.players.has(player) || this.quick) return;
    const text = cleanChat(ask.text);
    if (!text || !player.chats.allow(this.sim.tick / TICK_RATE)) return;
    const seat = player.seat;
    const all = ask.all === true;
    const said: Said = { t: 'said', seat: seat.index, name: seat.name, team: seat.team, text, all };
    for (const other of this.players) if (all || other.seat.team === seat.team) this.sendText(other, said);
  }

  /** Bots' answers to calls that are due: each is told to the people on its team, as a call of the bot's own. */
  private sayReplies(): void {
    for (const seat of this.dueAnswers()) {
      // A bot that falls before it answers, or whose seat a person has taken, says nothing.
      if (seat.player || seat.empty || !seat.unit.alive) continue;
      const heard: CallHeard = { t: 'call', seat: seat.index, call: 'omw' };
      for (const other of this.players) if (other.seat.team === seat.team) this.sendText(other, heard);
    }
  }

  /** Tells a player which seat is theirs, what is waiting to change, and anything they should know about it. */
  private tellSeat(player: Player, note?: string): void {
    const w = player.wanted;
    this.sendText(player, {
      t: 'seat',
      seat: player.seat.index,
      team: player.seat.team,
      waiting: w ? { hero: w.hero, body: w.body, team: w.team } : null,
      ...(note ? { note } : {}),
    });
  }

  /** Hands a player's seat back to a bot, which carries on with the same hero where it stands. */
  leave(player: Player): void {
    this.letGo(player, false);
  }

  /**
   * A player's connection dropped without them saying goodbye. A bot covers for them under their name, and the
   * seat is kept for them for `REJOIN_SECONDS`, for them to come back to with their key.
   */
  drop(player: Player): void {
    this.letGo(player, true);
  }

  private letGo(player: Player, keep: boolean): void {
    if (!this.players.delete(player)) return;
    player.closed = true;
    const seat = player.seat;
    if (seat.player !== player) return;
    seat.player = null;
    // A bot covering for a dropped player does so under their name and title. One taking the seat for good has neither.
    // In a room without bots, the dropped player's hero stands where it is until they are back, and a seat left for good stands empty.
    if (keep && this.rejoinTicks > 0) seat.away = { key: player.key, until: this.sim.tick + this.rejoinTicks };
    else this.giveUp(seat);
    if (!seat.empty) seat.bot.control(seat.unit);
    this.announceRoster(null);
  }

  /** A seat nobody is coming back to goes to its bot for good, under a bot's name. In a room without bots it stands empty. */
  private giveUp(seat: Seat): void {
    if (!this.bots) this.vacate(seat);
    else {
      seat.name = botName(new Set(this.seats.map((s) => s.name)), this.rng);
      seat.title = -1;
      seat.card = null;
    }
  }

  /** Takes a seat's hero out of the match, in a room without bots, so that the seat stands empty until a person takes it. */
  private vacate(seat: Seat): void {
    this.retire(seat.unit);
    seat.empty = true;
    seat.name = '';
    seat.title = -1;
    seat.card = null;
    clearTally(seat);
  }

  /** Gives the seats nobody came back to in time to their bots for good, under bots' names. */
  private forgetAway(): void {
    let changed = false;
    for (const seat of this.seats) {
      if (!seat.away || this.sim.tick < seat.away.until) continue;
      seat.away = null;
      this.giveUp(seat);
      changed = true;
    }
    if (changed) this.announceRoster(null);
  }

  private announceRoster(except: Player | null): void {
    const text: ServerText = { t: 'roster', roster: this.roster() };
    for (const p of this.players) if (p !== except) this.sendText(p, text);
  }

  private announceStanding(): void {
    this.talliesMoved = false;
    this.toldAt = this.sim.tick;
    const text = this.standing();
    for (const p of this.players) this.sendText(p, text);
  }

  private sendText(player: Player, text: ServerText): void {
    const json = JSON.stringify(text);
    this.bytesOut += json.length;
    player.conn.send(json);
  }

  /** Tells a player why they are being let go, then closes their connection. Their seat is kept for them to come back to. */
  refuse(player: Player, code: RefusalCode): void {
    this.sendText(player, { t: 'error', code, message: REFUSALS[code] });
    this.drop(player);
    player.conn.close();
  }

  // ------------------------------------------------------------------ input

  /** Handles one binary message from a player. Returns false if it was malformed. */
  receive(player: Player, data: Uint8Array): boolean {
    if (data.length === 0 || data.length > MAX_CLIENT_MESSAGE_BYTES) return false;
    // Still on its way over a connection that a newer one has taken over from: it belongs to the newer one.
    player = player.current;
    // Back after a spell of sending nothing (a tab brought back, a machine woken): someone brought it back.
    if (player.heardAt >= 0 && this.sim.tick - player.heardAt > AWAY_TICKS) player.movedAt = this.sim.tick;
    player.heardAt = this.sim.tick;
    try {
      const r = new ByteReader(data);
      const type = r.u8();
      if (type === MSG.INPUT) {
        const msg = readInputs(r);
        const at = this.now();
        const played = this.sim.tick;
        const last = msg.cmds.length - 1;
        for (let i = 0; i <= last; i++) {
          const tick = msg.firstTick + i;
          const cmd = msg.cmds[i]!;
          if (tick <= played) {
            // Its tick has already been played with a guess. Too late to use,
            // but a button tapped in it still counts, and the player's game is
            // told how late it was so it can run further ahead.
            player.carryButtons |= cmd.buttons;
            player.lateInputs++;
            if (player.late !== LATE_TOO_EARLY) player.late = Math.max(player.late, Math.min(LATE_MAX, played + 1 - tick));
          } else if (tick > played + INPUT_WINDOW_TICKS) {
            // Meant for a tick absurdly far off: the two clocks have come apart.
            player.late = LATE_TOO_EARLY;
          } else {
            player.waiting.set(tick, { cmd, at, viewTick: msg.viewTick - (last - i) });
          }
        }
        return true;
      }
      if (type === MSG.PING) {
        const sent = r.f64();
        const w = new ByteWriter(16);
        writePing(w, MSG.PONG, sent);
        this.bytesOut += w.length;
        player.conn.send(w.finish());
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * True if the seat's bot plays the hero for its player on `tick`, because nothing has come from them for
   * `AWAY_TICKS`. The bot takes over from where the hero stands, and the player has it back the moment they send
   * again. A player not yet heard from at all is still getting ready to play: their hero waits for them.
   */
  private standIn(seat: Seat, player: Player, tick: number): boolean {
    const gone = player.heardAt >= 0 && tick - player.heardAt > AWAY_TICKS;
    const idle = player.movedAt >= 0 && tick - player.movedAt > IDLE_TICKS;
    const absent = this.bots && !this.idleBots && (gone || idle);
    if (absent !== player.absent) {
      player.absent = absent;
      if (absent) seat.bot.control(seat.unit);
      this.announceRoster(null);
    }
    return absent;
  }

  /**
   * Lets go of players nothing has come from for `AWAY_LET_GO_TICKS`, keeping their seats for them to come back to;
   * and in Quick play, of players who have touched nothing for `IDLE_LET_GO_TICKS`, telling them why.
   */
  private letGoOfAbsent(): void {
    for (const player of [...this.players]) {
      if (this.quick && player.movedAt >= 0 && this.sim.tick - player.movedAt > IDLE_LET_GO_TICKS) {
        // Told as a refusal is, which their game takes as the end, and does not come back from by itself.
        this.sendText(player, { t: 'error', code: 'kicked', message: IDLE_LET_GO_MESSAGE });
        this.drop(player);
        player.conn.close();
        continue;
      }
      if (player.heardAt < 0 || this.sim.tick - player.heardAt <= AWAY_LET_GO_TICKS) continue;
      this.drop(player);
      player.conn.close();
    }
  }

  /** The input a player's hero uses on `tick`. */
  private inputFor(player: Player, tick: number, now: number): InputCmd {
    const next = player.waiting.get(tick);
    if (!next) {
      // Nothing arrived for this tick: carry on with what they were doing.
      if (player.appliedTick >= 0) player.starvedTicks++;
      if (player.viewTick >= 0) player.viewTick += 1;
      if (++player.quietTicks === QUIET_TICKS + 1) {
        // Gone quiet: the hero keeps looking where it was looking, and lets go of everything else.
        player.lastCmd = { ...player.lastCmd, moveX: 0, moveZ: 0, buttons: 0 };
        player.carryButtons = 0;
      }
      return player.lastCmd;
    }
    player.quietTicks = 0;
    player.waiting.delete(tick);
    player.appliedTick = tick;
    if (player.movedAt < 0 || touched(next.cmd, player.lastCmd)) player.movedAt = tick;
    player.viewTick = next.viewTick;
    player.inputAge = Math.max(0, Math.min(INPUT_AGE_MAX_MS, Math.round(now - next.at)));
    player.lastCmd = next.cmd;
    if (player.carryButtons === 0) return next.cmd;
    const cmd = { ...next.cmd, buttons: next.cmd.buttons | player.carryButtons };
    player.carryButtons = 0;
    return cmd;
  }

  // ------------------------------------------------------------------- step

  /** Authoritatively handles a Spawn Item Store purchase from a seated player. */
  buyItem(player: Player, itemId: ItemId): boolean {
    player = player.current;
    if (player.closed || !this.players.has(player)) return false;
    return this.buyItemFor(player.seat, itemId, this.game === 'freeplay').ok;
  }

  /**
   * Authoritatively handles a `BoonPick` message from a seated Raid player during `boonDraft`.
   * Applies the chosen Oath Boon to the player's hero and lets bot seats auto-draft once all
   * connected humans have chosen so the squad moves straight into the Sovereign encounter.
   */
  boonPick(player: Player, boonId: string): boolean {
    player = player.current;
    if (player.closed || !this.players.has(player) || !this.raid) return false;
    const accepted = this.pickRaidBoon(player.seat.index, boonId);
    if (accepted) this.autoPickBotBoons();
    return accepted;
  }

  /** Lets remaining bot seats pick deterministic boons once all connected human players have chosen. */
  private autoPickBotBoons(): void {
    if (!this.raid) return;
    const rv = this.raid.getView();
    if (rv.stage !== 'boonDraft' || rv.boonChoices.length === 0) return;
    for (const p of this.players) {
      if (rv.pickedBoons[p.seat.index] === undefined) return;
    }
    for (const seat of this.seats) {
      if (seat.empty || seat.player || seat.away) continue;
      if (rv.pickedBoons[seat.index] !== undefined) continue;
      const choice = rv.boonChoices[seat.index % rv.boonChoices.length];
      if (choice) this.pickRaidBoon(seat.index, choice);
    }
  }

  /** Builds the compact Protocol v4 binary Raid/Hazard/Oath section for this tick, or null outside Raid rooms. */
  buildRaidWireFrame(): RaidWireFrame | null {
    if (!this.raid) return null;
    const raid = this.raid.getView();
    const hSnap = this.sim.getHazardSnapshot();
    const anyHazardActive = hSnap.telegraphs.some((t) => t.active);
    const hazardMask =
      (hSnap.floodActive ? 1 : 0) |
      (hSnap.galeSurgeActive ? 2 : 0) |
      (anyHazardActive ? 4 : 0) |
      ((hSnap.waveCount & 0xf) << 4);

    const shrine: RaidWireShrine = {
      active: hSnap.shrine.status === 'open',
      status: hSnap.shrine.status,
      owner: hSnap.shrine.capturedByTeam ?? hSnap.shrine.capturingTeam ?? -1,
      progress: hSnap.shrine.progress,
      contested: hSnap.shrine.contested,
      pos: hSnap.shrine.pos,
      boonId: hSnap.shrine.grantedBoon,
    };

    const heroes: RaidWireHeroExtra[] = [];
    for (const seat of this.seats) {
      if (seat.empty) continue;
      const u = seat.unit;
      heroes.push({
        unitId: u.id,
        oathMeter: u.oathMeter ?? 0,
        oathLit: u.oathLit === true,
        primer: u.primer?.kind ?? null,
        boons: [...this.sim.getBoons(u.id)],
      });
    }

    return { raid, hazardMask, shrine, heroes };
  }

  /** Advances the match by one tick and tells every player what changed. */
  step(): void {
    // Moving on: the lobby is to send everyone to where the next match is played, and this one plays no more.
    if (this.moving) return;
    const started = this.now();
    const { sim, inputs } = this;
    // Changes of hero or team are made between ticks, as a newcomer is seated, so the tick plays them as it plays the rest.
    this.changeWaiting();
    this.forgetAway();
    this.letGoOfAbsent();
    this.fitBots();
    inputs.clear();
    const next = sim.tick + 1;
    for (const seat of this.seats) {
      if (seat.empty) continue;
      const player = seat.player;
      if (player) {
        const input = this.inputFor(player, next, started);
        inputs.set(seat.unit.id, this.standIn(seat, player, next) ? seat.bot.think() : input);
      } else if (this.bots && !this.idleBots) inputs.set(seat.unit.id, seat.bot.think());
      // A bot that does nothing, or in a room without bots the hero of someone whose connection dropped: it stands still.
      else inputs.set(seat.unit.id, { moveX: 0, moveZ: 0, yaw: seat.unit.yaw, pitch: 0, buttons: 0 });
    }
    sim.step(inputs);
    const events = sim.takeEvents();
    const tick = sim.tick;
    this.sayReplies();
    if (this.moveAt !== null && tick >= this.moveAt) {
      this.moveAt = null;
      this.moving = this.nextPlace;
    }
    if (this.raid) this.playRaid(events, tick);
    else if (this.rules) this.playObjective(events, tick);
    else if (this.target > 0) this.keepScore(events, tick);
    // Defeats are told at once. Damage and healing move all the time, so the board is brought up to date once a second.
    if (this.talliesMoved && this.winner === null && tick - this.toldAt >= TICK_RATE) this.announceStanding();

    if (this.players.size > 0) {
      this.tables.beginTick();
      const lists = entityLists(sim, this.listNames);
      if (this.rules) lists.push({ name: OBJECTIVE_LIST, list: this.sender.entries(this.rules.view) });
      const raidFrame = this.buildRaidWireFrame();
      const sendNow = tick % this.snapshotEvery === 0;
      for (const player of this.players) this.update(player, lists, events, tick, sendNow, raidFrame);
    }
    const cost = this.now() - started;
    this.tickCostMs += (cost - this.tickCostMs) * 0.05;
  }

  // ------------------------------------------------------------------ score

  /** The tick's events that a tally counts, gathered here so as not to make a new list each tick. */
  private readonly counting: SimEvent[] = [];

  /** Counts the tick's events into the seats' tallies. Returns the heroes who fell, with who defeated each. */
  private tally(events: readonly OutgoingEvent[], tick: number): Fall<Seat>[] {
    const counting = this.counting;
    counting.length = 0;
    for (const { ev } of events) {
      const e = ev as SimEvent;
      if (e.type === 'damage' || e.type === 'heal' || e.type === 'shield' || e.type === 'death') counting.push(e);
    }
    if (counting.length === 0) return [];
    this.talliesMoved = true;
    return this.scorekeeper.take(counting, tick);
  }

  /**
   * Counts the heroes that fell this tick, decides the match when a team reaches the target or
   * the clock runs out, and starts the next one after a rest. Nothing counts during the rest.
   */
  private keepScore(events: readonly OutgoingEvent[], tick: number): void {
    if (this.winner !== null) {
      if (this.nextAt !== null && tick >= this.nextAt) this.restOver();
      return;
    }
    const falls = this.tally(events, tick);
    stepHomeRun(this.sim, events.map((e) => e.ev as SimEvent), null);
    this.stepEconomy(falls, (s) => !s.empty && !s.player && !s.away);
    const changed = this.countFight(falls, this.target, tick >= this.endsAt);
    if (this.winner !== null) this.rest(tick);
    if (changed) this.announceStanding();
  }

  /** The match has just been decided: the rest before the next one starts. */
  private rest(tick: number): void {
    this.nextAt = tick + this.restTicks;
    this.matchesPlayed++;
  }

  /**
   * Steps the authoritative RaidMode controller for the tick just stepped, relays BoonDraft offers
   * and major RaidNews events to connected players, and updates scores/victory state.
   */
  private playRaid(events: OutgoingEvent[], tick: number): void {
    if (!this.raid) return;
    if (this.winner !== null) {
      if (this.nextAt !== null && tick >= this.nextAt) this.restOver();
      return;
    }
    let changed = this.tally(events, tick).length > 0;
    const [first, second] = this.score;
    const raidEvents = this.stepRaid();
    if (this.sim.events.length > 0) {
      for (const e of this.sim.takeEvents()) events.push(e);
    }

    const majorTypes = new Set<RaidEvent['type']>([
      'stageChange',
      'sealCompleted',
      'bossPhaseChange',
      'bossStaggerBreak',
      'bossAegisBroken',
      'bossDefeated',
      'extractionStart',
      'extractionHolder',
      'raidEnded',
    ]);

    for (const re of raidEvents) {
      events.push({ cause: 0, back: 0, ev: { type: RAID_NEWS, news: re } satisfies RaidNewsEvent });
      if (re.type === 'boonDraftStart') {
        const deadlineSec = Math.max(1, Math.round(re.durationTicks / TICK_RATE));
        for (const p of this.players) {
          this.sendText(p, { t: 'boonOffer', choices: re.choices, deadlineSec });
        }
      }
      if (majorTypes.has(re.type)) {
        for (const p of this.players) {
          this.sendText(p, { t: 'raidNews', event: re });
        }
      }
    }

    if (this.score[0] !== first || this.score[1] !== second) changed = true;
    if (this.winner !== null) {
      this.rest(tick);
      changed = true;
    }
    if (changed) this.announceStanding();
  }

  /**
   * Plays the objective's rules for the tick just stepped. Tallies who fell and tells the rules, gives the
   * heroes who came back their run out of the gate, passes on what the rules announce, and takes the score
   * and the result from them. Nothing counts during the rest between matches.
   */
  private playObjective(events: OutgoingEvent[], tick: number): void {
    const rules = this.rules!;
    if (this.winner !== null) {
      if (this.nextAt !== null && tick >= this.nextAt) this.restOver();
      return;
    }
    let changed = false;
    /** The team of each hero who fell this tick. */
    const lost: number[] = [];
    const falls = this.tally(events, tick);
    for (const { fallen } of falls) {
      lost.push(fallen.team);
      changed = true;
    }
    const [first, second] = this.score;
    const news = this.playRules(rules, lost, () => {
      // A new round sends everyone home, which the rules tell as each hero coming back.
      if (this.sim.events.length > 0) for (const e of this.sim.takeEvents()) events.push(e);
      this.happened.length = 0;
      for (const { ev } of events) this.happened.push(ev as SimEvent);
      return this.happened;
    });
    this.stepEconomy(falls, (s) => !s.empty && !s.player && !s.away);
    for (const n of news) events.push({ cause: 0, back: 0, ev: { type: NEWS, news: n } satisfies NewsEvent });
    if (this.score[0] !== first || this.score[1] !== second) changed = true;
    if (this.winner !== null) {
      this.rest(tick);
      changed = true;
    }
    if (changed) this.announceStanding();
  }

  /**
   * Starts the next match in the same room: every seat keeps its hero and whoever is playing it,
   * and gets that hero afresh at its own end of the map, with the score and the clock set back.
   */
  private rematch(): void {
    if (isRaidGame(this.game)) {
      this.openRaid(this.game === 'raid' ? 'coop' : 'pvpve', this.game === 'raid' ? Math.max(1, this.seats.length) : this.seats.length, {
        seatCount: this.seats.length,
        seed: Math.max(1, Math.floor(this.rng() * 0x7fffffff)),
      });
      const objective = this.raidBotObjective();
      for (const world of [...this.botWorlds, ...this.ownWorlds.values()]) world.objective = objective;
    } else if (this.rules) {
      this.openRules(this.rules.view.mode, this.rng() < 0.5 ? 0 : 1);
      const objective = this.botGoal();
      if (objective) for (const world of [...this.botWorlds, ...this.ownWorlds.values()]) world.objective = objective;
    }
    this.dropAnswers();
    for (const seat of this.seats) {
      clearTally(seat);
      if (seat.empty) continue;
      // The hero comes back built as it was: the same form on every button.
      this.rehero(seat, seat.slot, seat.hero, seat.body, seat.unit.hero?.build);
      seat.bot.control(seat.unit);
      const player = seat.player;
      if (player) {
        player.lastCmd = { moveX: 0, moveZ: 0, yaw: seat.unit.yaw, pitch: 0, buttons: 0 };
        player.carryButtons = 0;
      }
    }
    this.scorekeeper.reset();
    this.score[0] = this.score[1] = 0;
    this.winner = null;
    this.nextAt = null;
    this.endsAt = this.sim.tick + (this.rules ? this.rules.view.matchClock : this.raid ? this.raid.getView().clockTicks : this.clockTicks);
    if (this.rules || (!this.raid && this.game !== 'freeplay')) startHomeRun(this.sim);
    this.announceRoster(null);
    this.announceStanding();
  }

  private update(
    player: Player,
    lists: ReturnType<typeof entityLists>,
    events: readonly OutgoingEvent[],
    tick: number,
    sendNow: boolean,
    raidFrame: RaidWireFrame | null = null,
  ): void {
    for (const e of events) player.held.push({ tick, cause: e.cause, ev: e.ev });
    if (player.conn.backlog > BACKLOG_PAUSE_BYTES) {
      // Their connection is not keeping up. Sending more would only make it
      // worse, so wait; the next message will carry everything that changed.
      player.stalledTicks++;
      if (player.stalledTicks > BACKLOG_DROP_TICKS || player.held.length > HELD_EVENTS_MAX) this.refuse(player, 'too-slow');
      return;
    }
    player.stalledTicks = 0;
    if (!sendNow) return;

    const w = this.out;
    w.reset();
    writeSnapshotHeader(w, {
      tick,
      gap: player.appliedTick < 0 ? GAP_NEVER : Math.min(GAP_MAX, tick - player.appliedTick),
      inputAge: player.inputAge,
      late: player.late,
      unit: player.seat.unit.id,
      ids: this.sim.ownIds(player.seat.unit.id),
    });
    player.late = 0;
    player.encoder.writeLists(w, this.tables, lists, player.seat.unit.id);
    const outgoing: OutgoingEvent[] = player.held.map((h) => ({ cause: h.cause, back: tick - h.tick, ev: h.ev }));
    player.held.length = 0;
    player.encoder.writeEvents(w, outgoing);
    if (raidFrame) player.encoder.writeRaid(w, raidFrame);
    this.bytesOut += w.length;
    player.conn.send(w.finish());
  }

  /**
   * Closes a room that broke. Each player is told why and let go, and nothing of the match itself is asked to do
   * anything more, since that may be what broke.
   */
  abandon(): void {
    this.sendOff({ t: 'error', code: 'room-broke', message: REFUSALS['room-broke'] });
    try {
      this.collision.dispose();
    } catch {
      // Whatever broke the room may have broken this too.
    }
  }

  /** Lets go of everything the match holds. */
  dispose(): void {
    for (const p of [...this.players]) {
      this.leave(p);
      p.conn.close();
    }
    this.collision.dispose();
  }
}
