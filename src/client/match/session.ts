// One sitting of play: either the practice yard, or a match of two teams of five
// where every seat but the player's is taken by a bot.
//
// The match runs whole in the browser, on the same rules the match server uses.
// Bots are the ones the match server uses (`src/sim/bots`): each tick they produce the same
// input a keyboard and mouse would, so nothing here is special to them.

import { type BoonId, isBoonId } from '../../sim/boons';
import { type ItemId, type PurchaseResult } from '../../sim/itemStore';
import {
  CAMPAIGN_DIFFICULTIES,
  type CampaignDifficulty,
  type CampaignPowerProfile,
  campaignLayoutFor,
  chapterById,
  mythicEscalationFor,
} from '../../sim/campaign';
import { type Bot as BotBrain, Bot, type BotWorld } from '../../sim/bots/brain';
import { type BotLevel, BOT_SKILLS, duelFoeAt } from '../../sim/bots/levels';
import { navFor } from '../../sim/bots/nav';
import type { BotObjective } from '../../sim/bots/objective';
import { botBuild } from '../../sim/bots/profiles';
import { chooseRaidTarget, evadeTelegraphDir } from '../../sim/bots/raidBrain';
import type { CallId } from '../../sim/calls';
import type { CardInfo } from '../../sim/card';
import { type Body, type Build, HERO_DATA, HERO_DEFAULT_BODY, HERO_IDS, type HeroId, TICK_RATE, heroName } from '../../sim/data';
import type { HazardSnapshot } from '../../sim/hazards';
import type { MapDef } from '../../sim/map';
import { CRUCIBLE, MATCH_MAPS } from '../../sim/maps';
import { PRACTICE_YARD } from '../../sim/maps/yardProps';
import { MatchCore, pickTeam, playAt } from '../../sim/matchCore';
import { type ObjectiveEvent, type ObjectiveView, type RaidEvent, type RaidSnapshot, startHomeRun, stepHomeRun } from '../../sim/modes';
import { DUEL, type DuelSize, MATCH_YARD, SEATS_PER_TEAM, TEAM_COUNT, duelSize, isObjective, isRaidGame } from '../../sim/net/arena';
import { GAUNTLET } from '../../sim/gauntlet';
import { MapCollision } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { type Tally, emptyTally } from '../../sim/tally';
import { type InputCmd, NO_INPUT, type SimEvent, type Unit } from '../../sim/types';
import { v3 } from '../../sim/vec';
import { NO_YARD_RULES, PARTNER_SPOT, type YardRules, huntFor, keepReady, startAlong, strafeFor } from '../practice/yard';
import type { Difficulty, Game, Mode } from '../settings';
import type { WorldView } from '../world';
import { Matcher, levelOf, levelsAt } from './matched';
import { rng as seededRng } from '../rng';

export type { Difficulty, Game, Mode };

/** The map an objective match is played on when none is asked for. */
export const FIRST_MAP = 'vowbridge';

/** A hero, version and forms the player has asked to play, in place of the one they play now. */
export interface HeroAsk {
  hero: HeroId;
  body: Body;
  build: Build;
}

/** How a change of hero asked for stands: made at once, waiting for the gate, or nothing to change. */
export type HeroSwitch = 'now' | 'waiting' | 'same';

/** Active Boon Draft offer shown to the local player. */
export interface BoonOfferView {
  choices: BoonId[];
  deadlineSec: number;
}

/** Authoritative Oath heat & Lit state for one unit. */
export interface OathStateView {
  meter: number;
  lit: boolean;
}

/** How a match against bots is won. */
export const SKIRMISH = {
  /** The first team to defeat this many of the other side wins. */
  target: 50,
  /** If neither gets there, the team ahead when the time runs out wins. */
  minutes: 8,
  /** How well the bots play at each setting, for the player's own team and for the other: see BOT_SKILLS. */
  levels: BOT_SKILLS,
} as const;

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
  /** Active Roguelite Gauntlet Oath Boons applied to the player's hero at match start. */
  gauntletBoons?: BoonId[];
  /** Story Campaign Chapter launch spec: spans all 6 realms with bespoke waves, boss scaling, and RPG power. */
  campaign?: {
    chapterId: string;
    difficulty: CampaignDifficulty;
    power: CampaignPowerProfile;
    mythicKey?: number;
    bossRush?: boolean;
  };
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
  /** Live Raid state (boss, mobs, seals, stage, embers, extraction, PvPvE scores, telegraphs), or null outside Raid. */
  raidView(): RaidSnapshot | null;
  /** Live arena hazard & Ember Surge Shrine snapshot, or null when hazards are inactive. */
  hazardSnapshot(): HazardSnapshot | null;
  /** Authoritative Oath heat meter (`0..100`) and Lit status for `unitId`. */
  oathState(unitId: number): OathStateView;
  /** Pending Oath Boon Draft offer awaiting selection by the local player, or null. */
  boonOffer(): BoonOfferView | null;
  /** Selects an offered Oath Boon for the local player. */
  pickBoon(boonId: BoonId): void;
}

/**
 * The map a sitting of `config` is played on here in the browser: the practice yard's own, The Ashen Crucible
 * for Raid/Crownfall, an objective mode's map, or the Proving Yard for a skirmish or a duel.
 */
export const placeOf = (config: Pick<SessionConfig, 'mode' | 'game' | 'map' | 'campaign'>): MapDef => {
  if (config.mode === 'practice') return PRACTICE_YARD;
  if (config.campaign) {
    const ch = chapterById(config.campaign.chapterId);
    if (ch.realmId === 'crucible') return CRUCIBLE;
    return MATCH_MAPS[ch.realmId] ?? CRUCIBLE;
  }
  if (config.game && isRaidGame(config.game)) return CRUCIBLE;
  return config.game && isObjective(config.game) ? (MATCH_MAPS[config.map ?? FIRST_MAP] ?? MATCH_MAPS[FIRST_MAP]!) : MATCH_YARD;
};

/**
 * A sitting played here in the browser. The seats, the score, who is credited for what and the rest of what running
 * a match comes to are the match core's (sim/matchCore.ts), which the match server runs its rooms on too.
 */
export class Session extends MatchCore<Seat> implements Sitting {
  /** What was asked for. The hero, version and forms follow the player's changes of hero during the match. */
  config: SessionConfig;
  readonly mode: Mode;
  readonly me: Seat;
  /** Ticks left on the match clock. */
  ticksLeft = 0;
  /** Ticks of the match played so far. */
  ticksPlayed = 0;
  /** What the match is played for. Null in the practice yard. */
  readonly game: Game | null;
  /** In a match decided by defeats, how many win it: a skirmish's fifty, or a duel's own. */
  readonly target: number = SKIRMISH.target;
  /** Bots that match the player: what moves their strength as the match goes. Null for a bot setting kept all match. */
  readonly matcher: Matcher | null = null;
  /** What each team's bots know and how well they play, the player's own team first: shared by the team's bots. */
  private worlds: BotWorld[] = [];
  /** In a duel, each of the other team's bots plays on its own, as well as its hero's bot should (`duelFoeAt`). */
  private duelFoes: Array<{ world: BotWorld; hero: HeroId }> = [];
  /** What the objective mode has announced and the screen has not yet been told. See `takeNews`. */
  private news: ObjectiveEvent[] = [];
  /** What the Raid controller has announced since `takeRaidNews` was last called. */
  private raidNews: RaidEvent[] = [];

  /** A change of hero the player has asked for, waiting for them to reach their gate. */
  private wanted_: HeroAsk | null = null;

  /** The practice yard's controls, as the yard is played now: see practice/yard.ts. Unchanged in a match. */
  yard: YardRules = NO_YARD_RULES;
  /** The practice yard's sparring partner, while there is one. */
  partner: Seat | null = null;
  /** Random numbers for the sparring partner: their forms, and the bot's own. */
  private readonly sparring: () => number;
  private readonly inputs = new Map<number, InputCmd>();

  constructor(config: SessionConfig, seed = (Math.random() * 0xffffffff) >>> 0) {
    const map = placeOf(config);
    const collision = new MapCollision(map);
    // A duel against bots, or a bout of the Gauntlet, plays the heroes' duel numbers (DUEL_TUNING in sim/data.ts).
    const duel = config.mode !== 'practice' && config.game === 'duel';
    // Two against two lays the pair shares over those too; a bout of the Gauntlet is one against one.
    const pairs = duel && !config.gauntlet && duelSize(config.duelSize) === 2;
    const hazards = config.mode !== 'practice';
    super(new Sim(collision, map, { practice: config.mode === 'practice', duel, pairs, hazards, hazardSeed: seed }), map, collision);
    this.config = config;
    this.mode = config.mode;
    // Free play is only played online: asked for here, it is a skirmish. Raid, Crownfall, Objective, and Duel run locally.
    this.game =
      config.mode === 'practice'
        ? null
        : config.game && (isObjective(config.game) || isRaidGame(config.game) || config.game === 'duel')
          ? config.game
          : 'skirmish';
    const rng = seededRng(seed);
    // The bots' builds are rolled apart from everything else, so the teams of a seeded match stay as they were.
    const forms = seededRng(seed ^ 0x5f0f3a17);
    this.sparring = seededRng(seed ^ 0x2545f491);

    const sit = (team: number, slot: number, hero: HeroId, body: Body, bot: boolean, world: BotWorld | null): Seat => {
      const unit = this.sim.addHero(hero, team, slot, { body, build: bot ? botBuild(hero, forms, duel) : config.build });
      return this.seat({
        index: this.seats.length,
        team,
        hero,
        body,
        name: heroName(hero, body),
        unit,
        bot: bot && world ? new Bot(world, unit) : null,
        ...emptyTally(),
      });
    };

    if (config.mode === 'practice') {
      this.enableHazards(false);
      this.me = sit(0, 0, config.hero, config.body, false, null);
      if (config.gauntletBoons?.length) {
        for (const boon of config.gauntletBoons) this.sim.applyBoon(this.me.unit.id, boon);
      }
      return;
    }

    // Standard 5v5 arena modes keep hazards off to match authoritative online PvP rooms; Raid/Campaign turn them on.
    const isRaidOrCampaign = Boolean(config.campaign) || (this.game !== null && isRaidGame(this.game));
    this.enableHazards(isRaidOrCampaign);
    const nav = navFor(this.map, collision);
    // Bots that match the player start where their last matches left them, and move as this one goes.
    const matched = config.matched !== undefined && Number.isFinite(config.matched) ? config.matched : null;
    if (matched !== null) this.matcher = new Matcher(matched);
    const levels: { friends: BotLevel; foes: BotLevel } = matched !== null ? levelsAt(matched) : SKIRMISH.levels[config.difficulty ?? 'normal'];
    const raidGame = this.game !== null && isRaidGame(this.game);
    const coopRaid = this.game === 'raid' || Boolean(config.campaign);
    const isCampaign = Boolean(config.campaign);

    if (isCampaign && config.campaign) {
      const ch = chapterById(config.campaign.chapterId);
      const diff = CAMPAIGN_DIFFICULTIES[config.campaign.difficulty];
      const mythicEsc =
        config.campaign.difficulty === 'mythic'
          ? mythicEscalationFor(config.campaign.mythicKey ?? 0, ch.index)
          : mythicEscalationFor(0, ch.index);
      this.openRaid('coop', 1, {
        seatCount: SEATS_PER_TEAM,
        seed: seed || 1,
        layout: campaignLayoutFor(this.map),
        clockTicks: ch.clockSeconds * TICK_RATE,
        respawnEmbers: ch.respawnEmbers,
        sealNames: [`${ch.realmName} South Seal`, `${ch.realmName} North Seal`],
        bossScale: {
          hpMult: ch.boss.hpMult * diff.enemyHpMult * mythicEsc.hpMult,
          damageMult: ch.boss.damageMult * diff.enemyDmgMult * mythicEsc.dmgMult,
          staggerMult: ch.boss.staggerMult,
        },
        mobScale: {
          hpMult: diff.enemyHpMult * mythicEsc.hpMult,
          damageMult: diff.enemyDmgMult * mythicEsc.dmgMult,
        },
        customSealWaves: ch.sealWaves.map((w) => w.mobs),
        customBossWaves: ch.bossWaves.map((w) => w.mobs),
        bossRush: config.campaign.bossRush,
      });
    } else if (this.game !== null && isObjective(this.game)) {
      this.openRules(this.game, seed & 1);
    } else if (raidGame) {
      this.openRaid(coopRaid ? 'coop' : 'pvpve', coopRaid ? 1 : 6, {
        seatCount: coopRaid ? SEATS_PER_TEAM : 6,
        seed: seed || 1,
      });
    }

    const objective = raidGame || isCampaign ? this.raidBotObjective() : this.botGoal();
    const worlds: BotWorld[] = [levels.friends, levels.foes].map(({ skill, ease }) => ({
      sim: this.sim, nav, rng, skill, ...(ease ? { ease } : {}), ...(objective ? { objective } : {}),
    }));
    this.worlds = worlds;
    // A duel is one against one, or two against two, to its own count and on its own clock.
    // A bout of the Gauntlet is one against one, against the hero it names, to its own count and on its own clock.
    // Co-op Raid & Campaign seat 5 heroes on team 0; Crownfall seats 3 heroes per team.
    const bout = duel ? (config.gauntlet ?? null) : null;
    const teamCount = coopRaid ? 1 : TEAM_COUNT;
    const size = raidGame || isCampaign ? (coopRaid ? SEATS_PER_TEAM : 3) : bout ? 1 : duel ? duelSize(config.duelSize) : SEATS_PER_TEAM;
    if (duel) this.target = bout ? GAUNTLET.target : DUEL.target[size as DuelSize];
    this.ticksLeft = this.raid
      ? this.raid.getView().clockTicks
      : this.rules
        ? this.rules.view.matchClock
        : (bout ? GAUNTLET.minutes : duel ? DUEL.minutes : SKIRMISH.minutes) * 60 * TICK_RATE;
    let me: Seat | null = null;
    for (let team = 0; team < teamCount; team++) {
      const heroes =
        bout && team === 1
          ? [bout.foe]
          : duel
            ? pickSide(rng, team === 0 ? config.hero : null)
            : pickTeam(rng, team === 0 ? config.hero : null);
      for (let slot = 0; slot < size; slot++) {
        const hero = heroes[slot % heroes.length]!;
        if (team === 0 && slot === 0) {
          me = sit(team, slot, config.hero, config.body, false, null);
          continue;
        }
        // The same hero on both teams is a man on one and a woman on the other, so no two in a match share a name.
        const twin = this.seats.find((x) => x.team !== team && x.hero === hero);
        const body: Body = twin ? (twin.body === 'male' ? 'female' : 'male') : bout ? bout.body : rng() < 0.5 ? 'male' : 'female';
        // In a duel each bot of the other team plays as tough as any other hero's at the setting, not as its hero makes it.
        let world = worlds[team]!;
        if (duel && team !== 0) {
          world = { ...world };
          playAt(world, duelFoeAt(hero, this.matcher ? this.matcher.level : levelOf(config.difficulty ?? 'normal')));
          this.duelFoes.push({ world, hero });
        }
        sit(team, slot, hero, body, true, world);
      }
    }
    this.me = me!;
    if (config.campaign) {
      this.sim.setCampaignPower(this.me.unit.id, config.campaign.power);
    }
    if (config.gauntletBoons?.length) {
      for (const boon of config.gauntletBoons) this.sim.applyBoon(this.me.unit.id, boon);
    }
    if (this.raid) {
      this.sim.syncRaidProxies(this.raid.getView());
    }
    // Mount everyone onto their Swift Steed out of the starting gate for arena modes.
    if (this.rules || (!this.raid && !config.campaign)) startHomeRun(this.sim);
  }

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

  get objective(): ObjectiveView | null {
    return this.rules ? this.rules.view : null;
  }

  override raidView(): RaidSnapshot | null {
    return super.raidView();
  }

  hazardSnapshot(): HazardSnapshot | null {
    return this.sim.hazardsEnabled ? this.sim.getHazardSnapshot() : null;
  }

  oathState(unitId: number): OathStateView {
    const st = this.sim.oath.stateOf(unitId);
    return { meter: st.meter, lit: st.lit };
  }

  boonOffer(): BoonOfferView | null {
    if (!this.raid) return null;
    const view = this.raid.getView();
    if (view.stage !== 'boonDraft' || view.pickedBoons[this.me.index] !== undefined) return null;
    const choices = view.boonChoices.filter(isBoonId);
    if (choices.length === 0) return null;
    return { choices, deadlineSec: Math.max(0, view.boonDraftTicks / TICK_RATE) };
  }

  pickBoon(boonId: BoonId): void {
    if (!isBoonId(boonId)) return;
    if (this.raid) {
      if (!this.pickRaidBoon(this.me.index, boonId)) return;
      // Auto-draft for bot seats once the local player selects a boon so Raid advances immediately to the Sovereign.
      const rv = this.raid.getView();
      if (rv.stage === 'boonDraft' && rv.boonChoices.length > 0) {
        for (const s of this.seats) {
          if (s === this.me || rv.pickedBoons[s.index] !== undefined) continue;
          const pick = rv.boonChoices[s.index % rv.boonChoices.length];
          if (pick) this.pickRaidBoon(s.index, pick);
        }
      }
      return;
    }
    this.sim.applyBoon(this.me.unit.id, boonId);
  }

  /** What the Raid controller has announced since this was last asked, oldest first. */
  takeRaidNews(): RaidEvent[] {
    const out = this.raidNews;
    if (out.length > 0) this.raidNews = [];
    return out;
  }

  /**
   * A call made by someone on a team (the player, here): the bots on that team take it as asked (see
   * src/sim/bots/orders.ts), and one of them says, a moment later, that it is on its way. See `takeReplies`.
   */
  teamCall(from: Seat, call: CallId, at: { x: number; y: number; z: number } | null = null, unit: number | null = null): void {
    const foe = unit === null ? null : (this.sim.unit(unit) ?? null);
    const bots = this.seats.filter((s): s is Seat & { bot: BotBrain } => s.bot !== null);
    this.callTo(bots, from.unit, call, at ? v3(at.x, at.y, at.z) : null, foe);
  }

  /** The bots' answers to calls that are due to be said, oldest first. */
  takeReplies(): Array<{ seat: Seat; call: CallId }> {
    // A bot that falls before it answers says nothing.
    return this.dueAnswers().filter((seat) => seat.unit.alive).map((seat) => ({ seat, call: 'omw' }));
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
    return this.playsNow(this.me, ask.hero, ask.body, ask.build);
  }

  /** Purchases or upgrades a tactical Item Store item for the local player when in spawn (or anywhere in Practice). */
  buyItem(itemId: ItemId): PurchaseResult {
    return this.buyItemFor(this.me, itemId, this.mode === 'practice');
  }

  /** True if the local player can open/use the Spawn Item Store right now. */
  canOpenStore(): boolean {
    return this.canShop(this.me, this.mode === 'practice');
  }

  /** True if the player's change of hero can be made this moment: at their gate, alive. A fallen hero changes as they come back there. */
  private mayChange(): boolean {
    return this.changeable(this.me.unit, this.mode === 'practice');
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
    this.rehero(seat, 0, want.hero, want.body, want.build);
    seat.name = heroName(want.hero, want.body);
    this.config = { ...this.config, hero: want.hero, body: want.body, build: want.build };
    this.tellBack(seat);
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
    this.partner = this.seat(seat);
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
    const raidTelegraphs = this.raid ? this.raid.getTelegraphs() : null;
    for (const s of this.seats) {
      let next = s.bot ? s.bot.think() : s === this.me ? cmd : NO_INPUT;
      if (s.bot && raidTelegraphs && raidTelegraphs.length > 0 && s.unit.alive) {
        const evade = evadeTelegraphDir(s.unit.pos, raidTelegraphs);
        if (evade) {
          const sinYaw = Math.sin(next.yaw);
          const cosYaw = Math.cos(next.yaw);
          next = {
            ...next,
            moveX: evade.x * cosYaw - evade.z * sinYaw,
            moveZ: -evade.x * sinYaw - evade.z * cosYaw,
          };
        }
      }
      this.inputs.set(s.unit.id, next);
    }
    this.sim.step(this.inputs);
    const events = this.sim.events;
    this.sim.events = [];
    if (this.mode !== 'skirmish') {
      if (this.me.unit.hero) keepReady(this.me.unit.hero, this.yard);
      return events;
    }

    const rules = this.rules;
    const falls = this.scorekeeper.take(events, this.sim.tick);
    /** The team of each hero who fell this tick. */
    const lost: number[] = [];
    for (const { fallen, by } of falls) {
      lost.push(fallen.team);
      this.matcher?.fell(this.sim.tick, fallen.team === this.me.team, fallen === this.me, by === this.me);
    }
    this.ticksPlayed++;
    if (this.raid) {
      const raidEvents = this.stepRaid();
      if (this.sim.events.length > 0) {
        events.push(...this.sim.events);
        this.sim.events = [];
      }
      if (raidEvents.length > 0) this.raidNews.push(...raidEvents);
      this.ticksLeft = this.raid.getView().clockTicks;
      return events;
    }
    if (rules) {
      const news = this.playRules(rules, lost, () => {
        // A new round sends everyone home, which the rules tell as each hero coming back.
        if (this.sim.events.length > 0) {
          events.push(...this.sim.events);
          this.sim.events = [];
        }
        return events;
      });
      this.stepEconomy(falls, (s) => s.bot !== null);
      if (news.length > 0) this.news.push(...news);
      this.ticksLeft = rules.view.matchClock;
      this.match(rules.view.target);
      return events;
    }
    stepHomeRun(this.sim, events, null);
    this.stepEconomy(falls, (s) => s.bot !== null);
    this.ticksLeft--;
    this.countFight(falls, this.target, this.ticksLeft <= 0);
    this.match(this.target);
    return events;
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
    this.worlds.forEach((world, team) => playAt(world, team === this.me.team ? friends : foes));
    for (const { world, hero } of this.duelFoes) playAt(world, duelFoeAt(hero, matcher.level));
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
