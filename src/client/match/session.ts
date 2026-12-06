// One sitting of play: either the practice yard, or a match of two teams of five
// where every seat but the player's is taken by a bot.
//
// The match runs whole in the browser, on the same rules the match server uses.
// Bots are the server's own (`server/bots`): each tick they produce the same
// input a keyboard and mouse would, so nothing here is special to them.

import { type Bot as BotBrain, Bot, type BotWorld } from '../../../server/bots/brain';
import { type BotLevel, BOT_SKILLS } from '../../../server/bots/levels';
import { navFor } from '../../../server/bots/nav';
import { botObjective } from '../../../server/bots/objective';
import { REPLY_DELAY, callBots } from '../../../server/bots/orders';
import { botBuild } from '../../../server/bots/profiles';
import type { CallId } from '../../sim/calls';
import type { CardInfo } from '../../sim/card';
import { type Body, type Build, HERO_DATA, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, type Role, TICK_RATE, heroName } from '../../sim/data';
import type { MapDef } from '../../sim/map';
import { MATCH_MAPS } from '../../sim/maps';
import { type Objective, type ObjectiveEvent, type ObjectiveView, makeObjective, startHomeRun, stepHomeRun } from '../../sim/modes';
import { DUEL, type DuelSize, SEATS_PER_TEAM, TEAM_COUNT, duelSize, isObjective } from '../../sim/net/arena';
import { GAUNTLET } from '../../sim/gauntlet';
import { LAST_STAND, LastStand, type LastStandEvent, type Wave, waveOf } from '../../sim/laststand';
import { entityLists } from '../../sim/net/state';
import { MapCollision } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { Scorekeeper, type Tally, emptyTally } from '../../sim/tally';
import { type InputCmd, NO_INPUT, type SimEvent, type Unit } from '../../sim/types';
import { v3 } from '../../sim/vec';
import { NO_YARD_RULES, PARTNER_SPOT, type YardRules, huntFor, keepReady, startAlong, strafeFor } from '../practice/yard';
import type { Difficulty, Game, Mode } from '../settings';
import type { WorldView } from '../world';
import { MATCH_YARD } from './arena';
import { Matcher, levelsAt } from './matched';
import { PRACTICE_YARD } from './props';

export type { Difficulty, Game, Mode };

/** The map an objective match is played on when none is asked for. */
export const FIRST_MAP = 'vowbridge';

/** Changing hero in a match against bots, as in an online room (server/match.ts HERO_SWITCH). */
export const HERO_SWITCH = {
  /** Metres from the nearest of the team's starting places that count as being at the gate. */
  gateRadius: 10,
} as const;

/** A hero, version and forms the player has asked to play, in place of the one they play now. */
export interface HeroAsk {
  hero: HeroId;
  body: Body;
  build: Build;
}

/** How a change of hero asked for stands: made at once, waiting for the gate, or nothing to change. */
export type HeroSwitch = 'now' | 'waiting' | 'same';

/** How a match against bots is won. */
export const SKIRMISH = {
  /** The first team to defeat this many of the other side wins. */
  target: 50,
  /** If neither gets there, the team ahead when the time runs out wins. */
  minutes: 8,
  /** How well the bots play at each setting, for the player's own team and for the other: see BOT_SKILLS. */
  levels: BOT_SKILLS,
} as const;

export type { BotLevel };

export interface SessionConfig {
  mode: Mode;
  hero: HeroId;
  body: Body;
  /**
   * What a match against bots is played for: an objective mode on a map built for it, or 'skirmish' for a
   * plain count of defeats in the Proving Yard, which is also what it is if left out.
   */
  game?: Game;
  /** Which map an objective match is played on, by its id. */
  map?: string;
  /** How well the other team's bots play. Normal if left out. */
  difficulty?: Difficulty;
  /** Which form of each button the player carries. The standard ones if left out. */
  build?: Partial<Build> | null;
  /** Online: the name other players see. */
  name?: string;
  /** Online: a friend's room code, or nothing to start a new room. */
  room?: string;
  /** Online: the team to play on in the room, 0 or 1, or null to go where the people already there are. */
  team?: number | null;
  /** Against bots: true for a match on the ranked ladder (ladder/ladder.ts), which counts toward the player's rank. */
  ranked?: boolean;
  /** A duel: how many heroes on each side, one against one if left out. Online, only for a new room. */
  duelSize?: DuelSize;
  /**
   * Against bots: a bout of the Gauntlet (sim/gauntlet.ts), its number from 1 and the hero faced. Played as a duel of
   * one against one, to the Gauntlet's own count and clock.
   */
  gauntlet?: { bout: number; foe: HeroId; body: Body };
  /**
   * Against bots: bots that match the player (matched.ts). Where on the line from Super easy (0) to Extreme (5) the
   * bots start, to be eased or sharpened as the match goes. Left out, they play `difficulty` all match.
   */
  matched?: number;
}

/** One place in a match: a hero, and whoever is playing them, with what they have done in it so far. */
export interface Seat extends Tally {
  index: number;
  team: number;
  hero: HeroId;
  body: Body;
  /** The hero's own name, which is what is shown above their head. */
  name: string;
  unit: Unit;
  /** The bot playing the seat here in the browser. Null for the player's own seat, and for every seat online. */
  bot: BotBrain | null;
  /**
   * Online, the title the person in the seat wears, by its place in their hero's titles (src/sim/mastery.ts), as the
   * server last said; -1 for none. Left out here in the browser, where the only person is the player.
   */
  title?: number;
  /** Online, the card of the person in the seat (src/sim/card.ts), as the server last said. Left out for a bot. */
  card?: CardInfo | null;
}

/**
 * One sitting of play as the screen sees it. A sitting played here in the browser is a `Session`;
 * one played on a match server is an `OnlineSession` (`online.ts`). The game loop, the graphics,
 * the sound and the display read this and do not ask which it is.
 */
export interface Sitting {
  readonly mode: Mode;
  readonly config: SessionConfig;
  readonly map: MapDef;
  /** The match to draw. */
  readonly world: WorldView;
  readonly seats: readonly Seat[];
  readonly me: Seat;
  /** What each team has scored: defeats in a skirmish, points in an objective mode. */
  readonly score: readonly [number, number];
  /** Ticks left on the match clock. */
  readonly ticksLeft: number;
  /** The objective being played for, as its rules show it. Null where a match is decided by defeats alone. */
  readonly objective: ObjectiveView | null;
  /** The winning team once the match is over: 0 or 1, or -1 for a draw. Null while it is being played. */
  readonly winner: number | null;
  readonly over: boolean;
  /** True once nothing more can be played here, so that Play has to start a new sitting. */
  readonly spent: boolean;
  seatOf(unitId: number): Seat | undefined;
  /** The seat that should be credited for something a unit did: a thrall's work counts for its necromancer. */
  creditTo(unitId: number | null): Seat | undefined;
}

/**
 * The map a sitting of `config` is played on here in the browser: the practice yard's own, an objective mode's map,
 * or the Proving Yard for a skirmish or a duel.
 */
export const placeOf = (config: Pick<SessionConfig, 'mode' | 'game' | 'map'>): MapDef => {
  if (config.mode === 'practice') return PRACTICE_YARD;
  return config.game && isObjective(config.game) ? (MATCH_MAPS[config.map ?? FIRST_MAP] ?? MATCH_MAPS[FIRST_MAP]!) : MATCH_YARD;
};

/** A small repeatable random number maker, so a match can be played again exactly when testing. */
const mulberry = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};


export class Session implements Sitting {
  /** What was asked for. The hero, version and forms follow the player's changes of hero during the match. */
  config: SessionConfig;
  readonly mode: Mode;
  readonly map: MapDef;
  readonly sim: Sim;
  readonly seats: Seat[] = [];
  readonly me: Seat;
  /** What each team has scored: defeats in a skirmish, points in an objective mode. */
  readonly score: [number, number] = [0, 0];
  /** Ticks left on the match clock. */
  ticksLeft = 0;
  /** Ticks of the match played so far. */
  ticksPlayed = 0;
  /** The winning team once the match is over: 0 or 1, or -1 for a draw. Null while it is being played. */
  winner: number | null = null;
  /** What the match is played for. Null in the practice yard. */
  readonly game: Game | null;
  /** In a match decided by defeats, how many win it: a skirmish's fifty, or a duel's own. */
  readonly target: number = SKIRMISH.target;
  /** The objective mode's rules, in a match that has one. */
  private readonly rules: Objective | null = null;
  /** Bots that match the player: what moves their strength as the match goes. Null for a bot setting kept all match. */
  readonly matcher: Matcher | null = null;
  /** What each team's bots know and how well they play, the player's own team first: shared by the team's bots. */
  private worlds: BotWorld[] = [];
  /** Bots' answers to calls, waiting to be said. See `teamCall`. */
  private replies: Array<{ seat: Seat; call: CallId; at: number }> = [];
  /** What the objective mode has announced and the screen has not yet been told. See `takeNews`. */
  private news: ObjectiveEvent[] = [];
  /** Last Stand (sim/laststand.ts): the count of the run's waves. Null in any other match. */
  readonly stand: LastStand | null = null;
  /** What Last Stand has said and the screen has not yet been told. See `takeStandNews`. */
  private standNews: LastStandEvent[] = [];
  /** True once seats have come or gone since the screen last asked: a wave of Last Stand came in, or was cleared away. */
  private reseated = false;
  /** Random numbers for the bots' heroes and forms, kept for the waves of Last Stand that come later. */
  private readonly rng: () => number;
  private readonly forms: () => number;

  /** A change of hero the player has asked for, waiting for them to reach their gate. */
  private wanted_: HeroAsk | null = null;
  private readonly collision: MapCollision;
  /** The lists of things in the rules world, as `entityLists` finds them. */
  private readonly listNames = new Set<string>();

  /** The practice yard's controls, as the yard is played now: see practice/yard.ts. Unchanged in a match. */
  yard: YardRules = NO_YARD_RULES;
  /** The practice yard's sparring partner, while there is one. */
  partner: Seat | null = null;
  /** Random numbers for the sparring partner: their forms, and the bot's own. */
  private readonly sparring: () => number;
  private readonly inputs = new Map<number, InputCmd>();
  private readonly byUnit = new Map<number, Seat>();
  /** Counts each seat's defeats, assists, falls, damage, healing and shielding from the rules' events. */
  private readonly scorekeeper = new Scorekeeper<Seat>((unit) => this.byUnit.get(unit), (unit) => this.creditTo(unit));

  constructor(config: SessionConfig, seed = (Math.random() * 0xffffffff) >>> 0) {
    this.config = config;
    this.mode = config.mode;
    // Free play is only played online: asked for here, it is a skirmish. A duel and Last Stand are played here against bots.
    this.game = config.mode === 'practice' ? null : config.game && (isObjective(config.game) || config.game === 'duel' || config.game === 'lastStand') ? config.game : 'skirmish';
    this.map = placeOf(config);
    const collision = new MapCollision(this.map);
    this.collision = collision;
    this.sim = new Sim(collision, this.map, { practice: config.mode === 'practice' });
    const rng = mulberry(seed);
    this.rng = rng;
    // The bots' builds are rolled apart from everything else, so the teams of a seeded match stay as they were.
    const forms = mulberry(seed ^ 0x5f0f3a17);
    this.forms = forms;
    this.sparring = mulberry(seed ^ 0x2545f491);
    const seat = (team: number, slot: number, hero: HeroId, body: Body, bot: boolean, world: BotWorld | null): Seat => this.seat(team, slot, hero, body, bot ? world : null);

    if (config.mode === 'practice') {
      this.me = seat(0, 0, config.hero, config.body, false, null);
      return;
    }

    const nav = navFor(this.map, collision);
    // Last Stand's foes come wave by wave, each sharper than the last, against team mates who play as well all run.
    const stand = this.game === 'lastStand';
    if (stand) this.stand = new LastStand();
    // Bots that match the player start where their last matches left them, and move as this one goes.
    const matched = !stand && config.matched !== undefined && Number.isFinite(config.matched) ? config.matched : null;
    if (matched !== null) this.matcher = new Matcher(matched);
    const levels: { friends: BotLevel; foes: BotLevel } = stand
      ? { friends: { skill: LAST_STAND.mates }, foes: levelsAt(waveOf(1).level).foes }
      : matched !== null ? levelsAt(matched) : SKIRMISH.levels[config.difficulty ?? 'normal'];

    if (this.game !== null && isObjective(this.game)) this.rules = makeObjective(this.game, this.sim, this.map, seed & 1);
    const objective = this.rules && this.map.objective ? botObjective(this.rules.view, this.map.objective, () => this.sim.units, () => this.sim.tick) : undefined;
    const worlds: BotWorld[] = [levels.friends, levels.foes].map(({ skill, ease }) => ({
      sim: this.sim, nav, rng, skill, ...(ease ? { ease } : {}), ...(objective ? { objective } : {}),
    }));
    this.worlds = worlds;
    // A duel is one against one, or two against two, to its own count and on its own clock.
    const duel = this.game === 'duel';
    // A bout of the Gauntlet is one against one, against the hero it names, to its own count and on its own clock.
    const bout = duel ? (config.gauntlet ?? null) : null;
    const size = bout ? 1 : duel ? duelSize(config.duelSize) : SEATS_PER_TEAM;
    if (duel) this.target = bout ? GAUNTLET.target : DUEL.target[size as DuelSize];
    this.ticksLeft = this.stand ? this.stand.view.clock : this.rules ? this.rules.view.matchClock : (bout ? GAUNTLET.minutes : duel ? DUEL.minutes : SKIRMISH.minutes) * 60 * TICK_RATE;
    let me: Seat | null = null;
    for (let team = 0; team < TEAM_COUNT; team++) {
      // Last Stand's foes come with its first wave, a moment after the start.
      if (stand && team === 1) continue;
      const heroes = bout && team === 1 ? [bout.foe] : duel ? pickSide(rng, team === 0 ? config.hero : null) : pickTeam(rng, team === 0 ? config.hero : null);
      for (let slot = 0; slot < size; slot++) {
        const hero = heroes[slot % heroes.length]!;
        if (team === 0 && slot === 0) {
          me = seat(team, slot, config.hero, config.body, false, null);
          continue;
        }
        // The same hero on both teams is a man on one and a woman on the other, so no two in a match share a name.
        const twin = this.seats.find((x) => x.team !== team && x.hero === hero);
        const body: Body = twin ? (twin.body === 'male' ? 'female' : 'male') : bout ? bout.body : rng() < 0.5 ? 'male' : 'female';
        seat(team, slot, hero, body, true, worlds[team]!);
      }
    }
    this.me = me!;
    // Everyone runs out of their gate at the start, as they will each time they come back.
    if (this.rules) startHomeRun(this.sim);
  }

  /**
   * Puts a hero in the match in a seat of its own: the player's, or a bot's playing with what `world` knows and as well
   * as it says. A seat's place is its team's and its slot's, as online, so that a seat filled again keeps its place.
   */
  private seat(team: number, slot: number, hero: HeroId, body: Body, world: BotWorld | null): Seat {
    const unit = this.sim.addHero(hero, team, slot, { body, build: world ? botBuild(hero, this.forms) : this.config.build });
    const made: Seat = {
      index: this.stand ? team * SEATS_PER_TEAM + slot : this.seats.length,
      team,
      hero,
      body,
      name: heroName(hero, body),
      unit,
      bot: world ? new Bot(world, unit) : null,
      ...emptyTally(),
    };
    this.seats.push(made);
    this.byUnit.set(unit.id, made);
    return made;
  }

  get objective(): ObjectiveView | null {
    return this.rules ? this.rules.view : null;
  }

  /** What Last Stand has said since this was last asked, oldest first: waves begun and held, the last one standing, the end. */
  takeStandNews(): LastStandEvent[] {
    const out = this.standNews;
    if (out.length > 0) this.standNews = [];
    return out;
  }

  /** True once, after seats have come or gone: a wave of Last Stand came in, or was cleared away. The screen makes or lets go of bodies. */
  takeReseated(): boolean {
    const was = this.reseated;
    this.reseated = false;
    return was;
  }

  /**
   * A call made by someone on a team (the player, here): the bots on that team take it as asked (see
   * server/bots/orders.ts), and one of them says, a moment later, that it is on its way. See `takeReplies`.
   */
  teamCall(from: Seat, call: CallId, at: { x: number; y: number; z: number } | null = null, unit: number | null = null): void {
    const foe = unit === null ? null : (this.sim.unit(unit) ?? null);
    const bots = this.seats.filter((s): s is Seat & { bot: BotBrain } => s.bot !== null);
    const answer = callBots(bots, from.unit, call, at ? v3(at.x, at.y, at.z) : null, foe);
    if (answer >= 0) this.replies.push({ seat: bots[answer]!, call: 'omw', at: this.sim.tick + Math.round(REPLY_DELAY * TICK_RATE) });
  }

  /** The bots' answers to calls that are due to be said, oldest first. */
  takeReplies(): Array<{ seat: Seat; call: CallId }> {
    // A bot that falls before it answers says nothing.
    const due = this.replies.filter((r) => r.at <= this.sim.tick);
    this.replies = this.replies.filter((r) => r.at > this.sim.tick);
    return due.filter((r) => r.seat.unit.alive).map(({ seat, call }) => ({ seat, call }));
  }

  /** What the objective mode has announced since this was last asked, oldest first. */
  takeNews(): ObjectiveEvent[] {
    const out = this.news;
    if (out.length > 0) this.news = [];
    return out;
  }

  get world(): WorldView {
    return this.sim;
  }

  get over(): boolean {
    return this.winner !== null;
  }

  /** A match that has been won cannot be played on. */
  get spent(): boolean {
    return this.over;
  }

  seatOf(unitId: number): Seat | undefined {
    return this.byUnit.get(unitId);
  }

  /** The seat that should be credited for something a unit did: a thrall's work counts for its necromancer. */
  creditTo(unitId: number | null): Seat | undefined {
    if (unitId === null) return undefined;
    const unit = this.sim.unit(unitId);
    return this.byUnit.get(unit?.summon ? unit.summon.owner : unitId);
  }

  // ------------------------------------------------------ changing hero

  /** The change of hero waiting for the player to reach their gate, or null. */
  get wanted(): HeroAsk | null {
    return this.wanted_;
  }

  /**
   * The player asks to play another hero, version or set of forms. It is made at once if they stand at their
   * gate (or anywhere in the practice yard), and otherwise once they are there: walking back, or coming back
   * from a defeat. Asking for what they already play calls off anything waiting. As in an online room.
   */
  pick(ask: HeroAsk): HeroSwitch {
    if (this.plays(ask)) {
      this.wanted_ = null;
      return 'same';
    }
    this.wanted_ = { hero: ask.hero, body: ask.body, build: { ...ask.build } };
    if (!this.mayChange()) return 'waiting';
    this.change();
    return 'now';
  }

  /** True if the player's seat already plays what is asked. */
  private plays(ask: HeroAsk): boolean {
    const now = this.me.unit.hero?.build;
    return this.me.hero === ask.hero && this.me.body === ask.body && !!now && (Object.keys(ask.build) as Array<keyof Build>).every((slot) => now[slot] === ask.build[slot]);
  }

  /** True if the player's change of hero can be made this moment: at their gate, alive. A fallen hero changes as they come back there. */
  private mayChange(): boolean {
    if (this.mode === 'practice' || this.over) return true;
    const unit = this.me.unit;
    if (!unit.alive) return false;
    // In Last Stand a fresh hero would be a second life: a change is made between waves, at the gate, or before the first.
    if (this.stand?.fighting) return false;
    const near = (at: { x: number; z: number }): boolean => Math.hypot(at.x - unit.pos.x, at.z - unit.pos.z) <= HERO_SWITCH.gateRadius;
    // Where they come back counts as a gate too: in Ember Run that can be a camp by the shrine.
    return this.map.spawns.some((s) => (s.team === undefined || s.team === unit.team) && near(s.pos)) || (!!unit.hero && near(unit.hero.spawn.pos));
  }

  /**
   * Gives the player the hero asked for: the old one leaves the world with everything it put there, and the new
   * one starts at the gate as if coming back from a defeat. The seat keeps its tally.
   */
  private change(): void {
    const want = this.wanted_;
    this.wanted_ = null;
    if (!want) return;
    const seat = this.me;
    this.retire(seat.unit);
    seat.unit = this.sim.addHero(want.hero, seat.team, 0, { body: want.body, build: want.build });
    seat.hero = want.hero;
    seat.body = want.body;
    seat.name = heroName(want.hero, want.body);
    this.byUnit.set(seat.unit.id, seat);
    this.config = { ...this.config, hero: want.hero, body: want.body, build: want.build };
    // Told as the hero coming back, so that it runs out of the gate as everyone does, and the screen treats it so.
    this.sim.events.push({ type: 'respawn', unit: seat.unit.id });
  }

  /** Takes a hero out of the world, with its summons, walls and everything else of theirs. As the match server does. */
  private retire(unit: Unit): void {
    const { sim } = this;
    this.byUnit.delete(unit.id);
    for (const other of [...sim.units]) if (other.summon?.owner === unit.id) sim.removeSummon(other, 'expired');
    for (const barrier of [...sim.barriers]) if (barrier.owner === unit.id) sim.removeBarrier(barrier, 'dropped');
    for (const { name, list } of entityLists(sim, this.listNames)) {
      if (name === 'units') continue;
      for (let i = list.length - 1; i >= 0; i--) {
        const thing = list[i] as { id: number; owner?: unknown; kind?: unknown };
        if (thing.owner !== unit.id) continue;
        list.splice(i, 1);
        if (name === 'zones') sim.events.push({ type: 'zoneEnd', zone: thing.id, kind: thing.kind } as SimEvent);
      }
    }
    unit.alive = false;
    unit.respawnTick = -1;
    unit.team = -1;
    unit.vel = { x: 0, y: 0, z: 0 };
    if (unit.hero) this.collision.removeMover(unit.hero.mover);
    const at = sim.units.indexOf(unit);
    if (at >= 0) (sim.units as Unit[]).splice(at, 1);
    for (let i = sim.units.length - 1; i >= 0; i--) if (sim.units[i]!.removed) (sim.units as Unit[]).splice(i, 1);
  }

  /**
   * Sets the practice yard's controls (practice/yard.ts): the dummies set walking or stood back where they stand,
   * and a sparring partner brought in, changed or sent away, at the bots' strength `level`. Returns true if the
   * seats changed, so that the screen makes or lets go of a body. Does nothing in a match.
   */
  setYard(rules: YardRules, level: Difficulty = 'normal'): boolean {
    if (this.mode !== 'practice') return false;
    const before = this.yard;
    this.yard = { ...rules };
    if (rules.strafe !== before.strafe) {
      for (const u of this.sim.units) {
        const d = u.dummy;
        if (!d) continue;
        const way = rules.strafe ? strafeFor(d.spawn, this.map.pieces) : null;
        if (!way && !d.sway) continue;
        d.sway = way;
        if (way) {
          d.railT = startAlong(way, u.pos);
          d.railDir = 1;
        } else {
          // Back where it stands, and its rail, if it has one, from the start.
          d.railT = 0;
          d.railDir = 1;
          u.pos = { ...d.spawn.pos };
          u.prevPos = { ...d.spawn.pos };
          u.vel = v3();
        }
      }
    }
    const want = rules.partner;
    const has = this.partner;
    if (has && (!want || has.hero !== want || this.partnerLevel !== level)) {
      this.retire(has.unit);
      this.seats.splice(this.seats.indexOf(has), 1);
      this.partner = null;
    }
    if (!want || this.partner) return has !== this.partner;
    // A hero of the other side, on the far side of the yard, who comes back there when defeated.
    // As the panel shows them, unless that is the player's own hero and version: then the other version.
    const shown = HERO_DEFAULT_BODY[want];
    const body: Body = want === this.me.hero && shown === this.me.body ? (shown === 'male' ? 'female' : 'male') : shown;
    const unit = this.sim.addHero(want, 1, 0, { body, build: botBuild(want, this.sparring) });
    unit.hero!.spawn = { pos: { ...PARTNER_SPOT.pos }, yaw: PARTNER_SPOT.yaw, team: 1 };
    unit.pos = { ...PARTNER_SPOT.pos };
    unit.prevPos = { ...PARTNER_SPOT.pos };
    unit.yaw = PARTNER_SPOT.yaw;
    const { skill, ease } = SKIRMISH.levels[level].foes as BotLevel;
    this.nav ??= navFor(this.map, this.collision);
    const world: BotWorld = { sim: this.sim, nav: this.nav, rng: this.sparring, skill, ...(ease ? { ease } : {}), objective: huntFor(this.sim, () => this.me.unit), ignores: (u) => !!u.dummy };
    const seat: Seat = { index: this.seats.length, team: 1, hero: want, body: unit.hero!.body, name: heroName(want, unit.hero!.body), unit, bot: new Bot(world, unit), ...emptyTally() };
    this.partnerLevel = level;
    this.seats.push(seat);
    this.byUnit.set(unit.id, seat);
    this.partner = seat;
    this.sim.events.push({ type: 'respawn', unit: unit.id });
    return true;
  }

  /** The way round the practice yard for the sparring partner's bot, made when first needed. */
  private nav: ReturnType<typeof navFor> | null = null;
  /** The bots' strength the sparring partner plays at. */
  private partnerLevel: Difficulty | null = null;

  /** Runs one tick of the rules with the player's input and each bot's. Returns what happened. */
  step(cmd: InputCmd): SimEvent[] {
    if (this.over) return [];
    // A change of hero waiting for the gate is made as the player reaches it, or comes back there from a defeat.
    if (this.wanted_ && this.mayChange()) this.change();
    for (const s of this.seats) this.inputs.set(s.unit.id, s.bot ? s.bot.think() : s === this.me ? cmd : NO_INPUT);
    this.sim.step(this.inputs);
    const events = this.sim.events;
    this.sim.events = [];
    if (this.mode !== 'skirmish') {
      if (this.me.unit.hero) keepReady(this.me.unit.hero, this.yard);
      return events;
    }

    const rules = this.rules;
    /** The team of each hero who fell this tick. */
    const lost: number[] = [];
    for (const { fallen, by } of this.scorekeeper.take(events, this.sim.tick)) {
      lost.push(fallen.team);
      if (!rules && !this.stand) this.score[fallen.team === 0 ? 1 : 0]++;
      this.matcher?.fell(this.sim.tick, fallen.team === this.me.team, fallen === this.me, by === this.me);
    }
    this.ticksPlayed++;
    if (this.stand) {
      this.standStep(this.stand, events);
      return events;
    }
    if (rules) {
      const news = rules.step(lost);
      if (news.length > 0) this.news.push(...news);
      // A new round sends everyone home, which the rules tell as each hero coming back.
      if (this.sim.events.length > 0) {
        events.push(...this.sim.events);
        this.sim.events = [];
      }
      const view = rules.view;
      stepHomeRun(this.sim, events, view.cart ? view.cart.pos : view.ring ? view.ring.pos : null);
      this.score[0] = view.score[0];
      this.score[1] = view.score[1];
      this.ticksLeft = view.matchClock;
      this.winner = view.winner;
      this.match(view.target);
      return events;
    }
    this.ticksLeft--;
    const [ours, theirs] = this.score;
    if (ours >= this.target || theirs >= this.target || this.ticksLeft <= 0) {
      this.winner = ours === theirs ? -1 : ours > theirs ? 0 : 1;
    }
    this.match(this.target);
    return events;
  }

  /**
   * One tick of Last Stand, after the rules': the fallen kept down, the standing counted, and a wave brought in, or
   * cleared away once held. What it says is kept for the screen (`takeStandNews`).
   */
  private standStep(stand: LastStand, events: SimEvent[]): void {
    // Nobody comes back during a wave: the fallen stay down until it is held, or the run is over.
    for (const s of this.seats) if (!s.unit.alive && s.unit.respawnTick >= 0) s.unit.respawnTick = -1;
    const standing = (team: number): number => this.seats.reduce((n, s) => n + (s.team === team && s.unit.alive ? 1 : 0), 0);
    for (const news of stand.step(standing(0), standing(1))) {
      this.standNews.push(news);
      if (news.type === 'waveStart') this.bringWave(news.wave);
      else if (news.type === 'waveHeld') this.clearWave(events);
    }
    const view = stand.view;
    this.score[0] = view.held;
    this.score[1] = view.standing[1];
    this.ticksLeft = view.clock;
    // A run ends with the whole side down. Held long enough, it counts as won.
    if (view.phase === 'over') this.winner = view.held >= LAST_STAND.win ? 0 : 1;
  }

  /** A wave of Last Stand comes from the far gate: so many heroes, of every role, playing as well as the wave says. */
  private bringWave(wave: Wave): void {
    const world = this.worlds[1]!;
    const { skill, ease } = levelsAt(wave.level).foes;
    world.skill = skill;
    if (ease) world.ease = ease;
    else delete world.ease;
    // One of each role first, as any team, then shuffled, so a small wave is not always the same three roles.
    const heroes = pickTeam(this.rng, null);
    for (let i = heroes.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [heroes[i], heroes[j]] = [heroes[j]!, heroes[i]!];
    }
    for (let slot = 0; slot < wave.foes; slot++) {
      const hero = heroes[slot % heroes.length]!;
      const twin = this.seats.find((x) => x.team === 0 && x.hero === hero);
      const body: Body = twin ? (twin.body === 'male' ? 'female' : 'male') : this.rng() < 0.5 ? 'male' : 'female';
      this.seat(1, slot, hero, body, world);
    }
    this.reseated = true;
  }

  /**
   * A wave of Last Stand is held: whatever is left of it goes, and the player's side goes home whole, the fallen with
   * them, for a breath before the next. The heroes coming back are told among `events`.
   */
  private clearWave(events: SimEvent[]): void {
    for (const seat of this.seats.filter((s) => s.team === 1)) {
      this.retire(seat.unit);
      this.seats.splice(this.seats.indexOf(seat), 1);
    }
    this.replies = this.replies.filter((r) => this.seats.includes(r.seat));
    this.sim.sendHeroesHome();
    events.push(...this.sim.events);
    this.sim.events = [];
    this.reseated = true;
  }

  /**
   * How one-sided the score is, from the player's side: the difference as a share of what wins, from -1 (the other
   * side has it all) to 1.
   */
  lead(target = this.rules ? this.rules.view.target : this.target): number {
    const mine = this.me.team;
    return Math.max(-1, Math.min(1, (this.score[mine]! - this.score[1 - mine]!) / Math.max(1, target)));
  }

  /** Bots that match the player: lets the matcher look at how the match is going, and plays the bots as it says. */
  private match(target: number): void {
    const matcher = this.matcher;
    if (!matcher || this.over || !matcher.step(this.sim.tick, this.lead(target))) return;
    const { friends, foes } = levelsAt(matcher.level);
    this.worlds.forEach((world, team) => {
      const level = team === this.me.team ? friends : foes;
      world.skill = level.skill;
      if (level.ease) world.ease = level.ease;
      else delete world.ease;
    });
  }
}

/**
 * Heroes for one side of a duel: any of them, with the player's own choice first, but never two Menders together,
 * who would only heal each other through a two against two.
 */
const pickSide = (rng: () => number, first: HeroId | null): HeroId[] => {
  const left = HERO_IDS.filter((h) => h !== first);
  for (let i = left.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [left[i], left[j]] = [left[j]!, left[i]!];
  }
  const side = first ? [first, ...left] : left;
  const mends = (h: HeroId): boolean => HERO_DATA[h].role === 'mender';
  if (mends(side[0]!) && mends(side[1]!)) {
    const other = side.findIndex((h, i) => i > 1 && !mends(h));
    [side[1], side[other]] = [side[other]!, side[1]!];
  }
  return side;
};

/** Heroes for one team: one of each role, then whoever is left, with the player's own choice first. */
const pickTeam = (rng: () => number, first: HeroId | null): HeroId[] => {
  const left: HeroId[] = [...HERO_IDS];
  const team: HeroId[] = [];
  const take = (hero: HeroId): void => {
    left.splice(left.indexOf(hero), 1);
    team.push(hero);
  };
  if (first) take(first);
  for (const role of ['bulwark', 'striker', 'mender', 'prowler'] satisfies Role[]) {
    if (team.some((h) => HERO_DATA[h].role === role)) continue;
    const pool = left.filter((h) => HERO_DATA[h].role === role);
    take(pool[Math.floor(rng() * pool.length)]!);
  }
  while (team.length < SEATS_PER_TEAM && left.length > 0) take(left[Math.floor(rng() * left.length)]!);
  return team;
};
