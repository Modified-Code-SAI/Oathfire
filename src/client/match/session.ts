// One sitting of play: either the practice yard, or a match of two teams of five
// where every seat but the player's is taken by a bot.
//
// The match runs whole in the browser, on the same rules the match server uses.
// Bots are the server's own (`server/bots`): each tick they produce the same
// input a keyboard and mouse would, so nothing here is special to them.

import { type Bot as BotBrain, Bot, type BotWorld } from '../../../server/bots/brain';
import { NavGrid } from '../../../server/bots/nav';
import { botBuild } from '../../../server/bots/profiles';
import { type Body, type Build, HERO_DATA, HERO_IDS, type HeroId, type Role, TICK_RATE, heroName } from '../../sim/data';
import type { MapDef } from '../../sim/map';
import { SEATS_PER_TEAM, TEAM_COUNT } from '../../sim/net/arena';
import { MapCollision } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { type InputCmd, NO_INPUT, type SimEvent, type Unit } from '../../sim/types';
import type { Difficulty, Mode } from '../settings';
import type { WorldView } from '../world';
import { MATCH_YARD } from './arena';
import { PRACTICE_YARD } from './props';

export type { Difficulty, Mode };

/** How a match against bots is won. */
export const SKIRMISH = {
  /** The first team to defeat this many of the other side wins. */
  target: 50,
  /** If neither gets there, the team ahead when the time runs out wins. */
  minutes: 8,
  /**
   * How well the bots play, 0 (slow and wild) to 1 (quick and steady), for the player's own team and for
   * the other. At the usual setting the player's team is a little the steadier, so that a first match is
   * an even fight for someone still learning a hero. Easy gives them sharper friends and duller foes; hard
   * the other way about.
   */
  skill: {
    easy: { friends: 0.6, foes: 0.1 },
    normal: { friends: 0.45, foes: 0.35 },
    hard: { friends: 0.4, foes: 0.75 },
  },
} as const;

export interface SessionConfig {
  mode: Mode;
  hero: HeroId;
  body: Body;
  /** How well the other team's bots play. Normal if left out. */
  difficulty?: Difficulty;
  /** Which form of each button the player carries. The standard ones if left out. */
  build?: Partial<Build> | null;
  /** Online: the name other players see. */
  name?: string;
  /** Online: a friend's room code, or nothing to start a new room. */
  room?: string;
}

/** One place in a match: a hero, and whoever is playing them. */
export interface Seat {
  index: number;
  team: number;
  hero: HeroId;
  body: Body;
  /** The hero's own name, which is what is shown above their head. */
  name: string;
  unit: Unit;
  /** The bot playing the seat here in the browser. Null for the player's own seat, and for every seat online. */
  bot: BotBrain | null;
  defeats: number;
  falls: number;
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
  /** Defeats scored by each team. */
  readonly score: readonly [number, number];
  /** Ticks left on the match clock. */
  readonly ticksLeft: number;
  /** The winning team once the match is over: 0 or 1, or -1 for a draw. Null while it is being played. */
  readonly winner: number | null;
  readonly over: boolean;
  /** True once nothing more can be played here, so that Play has to start a new sitting. */
  readonly spent: boolean;
  seatOf(unitId: number): Seat | undefined;
  /** The seat that should be credited for something a unit did: a thrall's work counts for its necromancer. */
  creditTo(unitId: number | null): Seat | undefined;
}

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

const navs = new Map<string, NavGrid>();
/** The route map bots use, built the first time a map is played. It takes about a second. */
const navFor = (map: MapDef, collision: MapCollision): NavGrid => {
  let nav = navs.get(map.id);
  if (!nav) navs.set(map.id, (nav = NavGrid.build(collision, map)));
  return nav;
};

export class Session implements Sitting {
  readonly mode: Mode;
  readonly map: MapDef;
  readonly sim: Sim;
  readonly seats: Seat[] = [];
  readonly me: Seat;
  /** Defeats scored by each team. */
  readonly score: [number, number] = [0, 0];
  /** Ticks left on the match clock. */
  ticksLeft = 0;
  /** The winning team once the match is over: 0 or 1, or -1 for a draw. Null while it is being played. */
  winner: number | null = null;

  private readonly inputs = new Map<number, InputCmd>();
  private readonly byUnit = new Map<number, Seat>();

  constructor(readonly config: SessionConfig, seed = (Math.random() * 0xffffffff) >>> 0) {
    this.mode = config.mode;
    this.map = config.mode === 'practice' ? PRACTICE_YARD : MATCH_YARD;
    const collision = new MapCollision(this.map);
    this.sim = new Sim(collision, this.map, { practice: config.mode === 'practice' });
    const rng = mulberry(seed);
    // The bots' builds are rolled apart from everything else, so the teams of a seeded match stay as they were.
    const forms = mulberry(seed ^ 0x5f0f3a17);

    const seat = (team: number, slot: number, hero: HeroId, body: Body, bot: boolean, world: BotWorld | null): Seat => {
      const unit = this.sim.addHero(hero, team, slot, { body, build: bot ? botBuild(hero, forms) : config.build });
      const made: Seat = {
        index: this.seats.length,
        team,
        hero,
        body,
        name: heroName(hero, body),
        unit,
        bot: bot && world ? new Bot(world, unit) : null,
        defeats: 0,
        falls: 0,
      };
      this.seats.push(made);
      this.byUnit.set(unit.id, made);
      return made;
    };

    if (config.mode === 'practice') {
      this.me = seat(0, 0, config.hero, config.body, false, null);
      return;
    }

    const nav = navFor(this.map, collision);
    const { friends, foes } = SKIRMISH.skill[config.difficulty ?? 'normal'];
    const worlds: BotWorld[] = [friends, foes].map((skill) => ({ sim: this.sim, nav, rng, skill }));
    this.ticksLeft = SKIRMISH.minutes * 60 * TICK_RATE;
    let me: Seat | null = null;
    for (let team = 0; team < TEAM_COUNT; team++) {
      const heroes = pickTeam(rng, team === 0 ? config.hero : null);
      for (let slot = 0; slot < SEATS_PER_TEAM; slot++) {
        const hero = heroes[slot % heroes.length]!;
        if (team === 0 && slot === 0) {
          me = seat(team, slot, config.hero, config.body, false, null);
          continue;
        }
        // The same hero on both teams is a man on one and a woman on the other, so no two in a match share a name.
        const twin = this.seats.find((x) => x.team !== team && x.hero === hero);
        const body: Body = twin ? (twin.body === 'male' ? 'female' : 'male') : rng() < 0.5 ? 'male' : 'female';
        seat(team, slot, hero, body, true, worlds[team]!);
      }
    }
    this.me = me!;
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

  /** Runs one tick of the rules with the player's input and each bot's. Returns what happened. */
  step(cmd: InputCmd): SimEvent[] {
    if (this.over) return [];
    for (const s of this.seats) this.inputs.set(s.unit.id, s.bot ? s.bot.think() : s === this.me ? cmd : NO_INPUT);
    this.sim.step(this.inputs);
    const events = this.sim.events;
    this.sim.events = [];
    if (this.mode !== 'skirmish') return events;

    for (const ev of events) {
      if (ev.type !== 'death') continue;
      const fallen = this.byUnit.get(ev.unit);
      if (!fallen) continue;
      fallen.falls++;
      const by = this.creditTo(ev.killer);
      if (by && by.team !== fallen.team) by.defeats++;
      this.score[fallen.team === 0 ? 1 : 0]++;
    }
    this.ticksLeft--;
    const [ours, theirs] = this.score;
    if (ours >= SKIRMISH.target || theirs >= SKIRMISH.target || this.ticksLeft <= 0) {
      this.winner = ours === theirs ? -1 : ours > theirs ? 0 : 1;
    }
    return events;
  }
}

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
