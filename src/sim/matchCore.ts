// What running a match comes to, wherever it is run.
//
// A match is run in two places: in the browser, for the practice yard and a match against bots
// (client/match/session.ts), and on the match server, for a room of players (server/match.ts). Each has much that
// is its own. The browser's has the player's own seat, bots that match the player, and the yard's controls. The
// server's has people coming and going, what each of them is sent, and the rest between matches. What the two share
// is here, so that a change to how a match is run is made once: the rules world and its map, the seats and who is
// credited for what, the count that decides a match, the objective's rules played after each tick, a hero changed
// for another, the heroes picked for a team, and what the bots are told.

import { type BoonId, isBoonId } from './boons';
import {
  ITEM_STORE,
  type ItemId,
  type PurchaseResult,
  pickBotItemPurchase,
} from './itemStore';
import type { BotWorld } from './bots/brain';
import type { BotLevel } from './bots/levels';
import { type BotObjective, botObjective } from './bots/objective';
import { type Hearer, REPLY_DELAY, callBots } from './bots/orders';
import type { CallId } from './calls';
import { ABILITY_SLOTS, type Body, type Build, HERO_DATA, HERO_IDS, type HeroId, type Role, TICK_RATE, ticks } from './data';
import type { MapDef } from './map';
import {
  type Objective,
  type ObjectiveEvent,
  type ObjectiveMode,
  type RaidEvent,
  type RaidHeroInput,
  RaidMode,
  type RaidModeOptions,
  type RaidSnapshot,
  type RaidVariant,
  makeObjective,
  stepHomeRun,
} from './modes';
import { SEATS_PER_TEAM } from './net/arena';
import type { MapCollision } from './physics';
import type { Sim } from './sim';
import { atGate, retireUnit } from './switching';
import { type Counted, type Fall, Scorekeeper } from './tally';
import type { SimEvent, Unit } from './types';
import { type V3, clone } from './vec';

/** One place in a match, as far as running it goes: a hero, whose it is to count for, and what they have done. */
export interface CoreSeat extends Counted {
  index: number;
  hero: HeroId;
  body: Body;
  name: string;
  unit: Unit;
}

/**
 * Heroes for one team: one of each role, then whoever is left. `first`, the hero someone on the team has chosen
 * to play, comes first, and fills their role.
 */
export const pickTeam = (rng: () => number, first: HeroId | null = null): HeroId[] => {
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

/** Sets how well the bots that share `world` play from now on. */
export const playAt = (world: BotWorld, play: BotLevel): void => {
  world.skill = play.skill;
  if (play.ease) world.ease = play.ease;
  else delete world.ease;
};

const NOBODY: never[] = [];

export class MatchCore<S extends CoreSeat, W extends Sim = Sim> {
  readonly seats: S[] = [];
  /** What each team has scored: defeats in a plain fight, points in an objective mode. */
  readonly score: [number, number] = [0, 0];
  /** The winning team once the match is decided: 0 or 1, or -1 for a draw. Null while it is being played. */
  winner: number | null = null;
  /** Active Siege of the Ashen Crown (Co-op) or Crownfall (PvPvE) raid controller, if running a raid. */
  raid: RaidMode | null = null;
  /** The objective mode's rules, in a match that has one. Made afresh for each match (`openRules`). */
  protected rules: Objective | null = null;
  /** The lists of things in the rules world, as `entityLists` finds them. */
  protected readonly listNames = new Set<string>();
  protected readonly byUnit = new Map<number, S>();
  /** Counts each seat's defeats, assists, falls, damage, healing and shielding from the rules' events. */
  protected readonly scorekeeper = new Scorekeeper<S>((unit) => this.byUnit.get(unit), (unit) => this.creditTo(unit));
  /** Bots that took a call, waiting a moment to say that they are on their way. See `callTo`. */
  private answers: Array<{ seat: S; at: number }> = [];
  /** Tracks which seat indices have already had their Raid Boon applied to `sim`. */
  private readonly appliedRaidBoons = new Set<number>();
  /** Per-seat cumulative role output chunks already rewarded with Credits. */
  private readonly roleCreditSteps = new Map<number, number>();
  /** Per-seat current kill streak for streak Credit bonuses. */
  private readonly killStreaks = new Map<number, number>();

  constructor(
    readonly sim: W,
    readonly map: MapDef,
    protected readonly collision: MapCollision,
  ) {}

  // ------------------------------------------------------------------ seats

  /** The seat of the hero a unit is, if it is one. */
  seatOf(unitId: number): S | undefined {
    return this.byUnit.get(unitId);
  }

  /** The seat that should be credited for something a unit did: a thrall's work counts for its necromancer. */
  creditTo(unitId: number | null): S | undefined {
    if (unitId === null) return undefined;
    const unit = this.sim.unit(unitId);
    return this.byUnit.get(unit?.summon ? unit.summon.owner : unitId);
  }

  /** Adds a seat to the match, with the hero it has. */
  protected seat<T extends S>(seat: T): T {
    this.seats.push(seat);
    this.byUnit.set(seat.unit.id, seat);
    return seat;
  }

  /** Takes a hero out of the world for good, with its summons, walls and everything else of theirs (switching.ts). */
  protected retire(unit: Unit): void {
    if (retireUnit(this.sim, this.collision, unit, this.listNames)) this.byUnit.delete(unit.id);
  }

  /**
   * Gives a seat a hero afresh, at its team's gate: the one it had leaves the world with everything it put there.
   * The seat keeps its tally. `slot` is the seat's place among its team's starting places.
   */
  protected rehero(seat: S, slot: number, hero: HeroId, body: Body, build: Partial<Build> | null | undefined): void {
    const prevUnit = seat.unit;
    const keptCredits = prevUnit.credits;
    const keptItems = prevUnit.items ? { ...prevUnit.items } : {};
    this.sim.clearUnitCaches(prevUnit.id);
    this.retire(prevUnit);
    seat.unit = this.sim.addHero(hero, seat.team, slot, { body, build });
    if (keptCredits !== undefined) seat.unit.credits = keptCredits;
    seat.unit.items = keptItems;
    this.sim.refreshUnitItems(seat.unit);
    seat.hero = hero;
    seat.body = body;
    this.byUnit.set(seat.unit.id, seat);
  }

  /** True when `seat` can purchase items from the Spawn Item Store right now (at gate, dead/respawning, or free practice). */
  canShop(seat: S, free = false): boolean {
    if (free || this.winner !== null) return true;
    return !seat.unit.alive || atGate(this.map, seat.unit);
  }

  /** Purchases or upgrades an Item Store item for `seat` when allowed in spawn. */
  buyItemFor(seat: S, itemId: ItemId, free = false): PurchaseResult {
    if (!this.canShop(seat, free)) return { ok: false, reason: 'insufficient_credits', cost: 0, newTier: seat.unit.items?.[itemId] ?? 0 };
    return this.sim.buyItem(seat.unit, itemId);
  }

  /**
   * Advances Paladins-style match economy: passive Credit trickle, elimination/assist/streak payouts,
   * objective capture/push payouts, role contribution bonuses, Vanguard Surge assist heals, and
   * role-smart AI bot shopping when bots are inside spawn.
   */
  protected stepEconomy(falls: readonly Fall<S>[], botsFilter?: (seat: S) => boolean): void {
    if (this.winner !== null) return;
    const tick = this.sim.tick;

    // 1. Elimination & assist Credits + Vanguard Surge assist heal
    for (const f of falls) {
      this.killStreaks.set(f.fallen.index, 0);
      if (f.by && f.by !== f.fallen && f.by.team !== f.fallen.team) {
        const streak = (this.killStreaks.get(f.by.index) ?? 0) + 1;
        this.killStreaks.set(f.by.index, streak);
        const bonus = Math.min(5, Math.max(0, streak - 1)) * ITEM_STORE.streakBonusPerStep;
        this.sim.awardCredits(f.by.unit, ITEM_STORE.elimCredits + bonus);
      }
      for (const helper of f.assisted ?? []) {
        if (helper === f.by || helper === f.fallen || helper.team === f.fallen.team) continue;
        this.sim.awardCredits(helper.unit, ITEM_STORE.assistCredits);
        const assistHeal = this.sim.getItemMods(helper.unit).killHeal;
        if (assistHeal > 0 && helper.unit.alive) this.sim.heal(helper.unit, assistHeal, helper.unit, 'vanguardSurge');
      }
    }

    // 2. Passive trickle (+1 Cr/s) + role contribution chunks
    if (tick % TICK_RATE === 0) {
      for (const seat of this.seats) {
        if (!seat.unit.hero || seat.unit.removed) continue;
        this.sim.awardCredits(seat.unit, ITEM_STORE.passivePerSecond);
        const totalWork = seat.damage + seat.healing + seat.shielded;
        const steps = Math.floor(totalWork / ITEM_STORE.roleChunk);
        const prev = this.roleCreditSteps.get(seat.index) ?? 0;
        if (steps > prev) {
          this.roleCreditSteps.set(seat.index, steps);
          this.sim.awardCredits(seat.unit, (steps - prev) * ITEM_STORE.roleBonusCredits);
        }
      }
    }

    // 3. Objective presence Credits (+40 Cr every 2s standing on active shrine/ring/cart)
    if (this.rules && tick % (TICK_RATE * 2) === 0) {
      const view = this.rules.view;
      const anchor = view.cart ? view.cart.pos : view.ring ? view.ring.pos : null;
      const reach = view.cart ? 5.0 : view.ring ? view.ring.radius + 0.5 : 0;
      if (anchor && reach > 0) {
        for (const seat of this.seats) {
          const u = seat.unit;
          if (!u.hero || !u.alive || u.removed) continue;
          if (Math.hypot(u.pos.x - anchor.x, u.pos.z - anchor.z) <= reach) {
            this.sim.awardCredits(u, ITEM_STORE.objectivePulseCredits);
          }
        }
      }
    }

    // 4. Role-smart Bot auto-shopping while in spawn
    if (botsFilter && tick % TICK_RATE === 30) {
      for (const seat of this.seats) {
        if (!botsFilter(seat) || !seat.unit.hero || seat.unit.removed) continue;
        if (!this.canShop(seat, false)) continue;
        const role = HERO_DATA[seat.hero].role;
        let pick = pickBotItemPurchase(role, seat.unit.credits ?? 0, seat.unit.items);
        let guard = 0;
        while (pick && guard++ < 4) {
          const res = this.sim.buyItem(seat.unit, pick);
          if (!res.ok) break;
          pick = pickBotItemPurchase(role, seat.unit.credits ?? 0, seat.unit.items);
        }
      }
    }
  }

  /**
   * Tells a seat's new hero as one coming back from a defeat, so that it runs out of the gate as everyone does, and
   * every screen treats it so.
   */
  protected tellBack(seat: S): void {
    this.sim.events.push({ type: 'respawn', unit: seat.unit.id });
  }

  /** True if the seat already plays this hero, in this version, with these forms on its buttons. */
  protected playsNow(seat: S, hero: HeroId, body: Body, build: Readonly<Build>): boolean {
    const now = seat.unit.hero?.build;
    return seat.hero === hero && seat.body === body && !!now && ABILITY_SLOTS.every((slot) => now[slot] === build[slot]);
  }

  /**
   * True if a hero may be changed for another this moment: anywhere where that is `free` (the practice yard) or
   * once the match is decided, and otherwise alive at their gate. A fallen hero changes as they come back there:
   * the wait to come back is not skipped.
   */
  protected changeable(unit: Unit, free: boolean): boolean {
    if (free || this.winner !== null) return true;
    return unit.alive && atGate(this.map, unit);
  }

  // ------------------------------------------------------------------ the count

  /**
   * Counts a tick of a plain fight: each hero that fell is a point to the other side, and the match is decided
   * when a side has `target` of them or the clock has run out (`clockOut`), the side ahead winning. True if the
   * score moved or the match was decided.
   */
  protected countFight(falls: readonly Fall<S>[], target: number, clockOut: boolean): boolean {
    let changed = false;
    for (const { fallen } of falls) {
      this.score[fallen.team === 0 ? 1 : 0]++;
      changed = true;
    }
    const [first, second] = this.score;
    if (first >= target || second >= target || clockOut) {
      this.winner = first === second ? -1 : first > second ? 0 : 1;
      changed = true;
    }
    return changed;
  }

  /** Sets up an objective mode's rules for a new match on this world. `coin` is 0 or 1: which side goes first. */
  protected openRules(mode: ObjectiveMode, coin: number): Objective {
    this.raid = null;
    this.sim.setRaidDamageBridge(null);
    this.sim.clearRaidProxies();
    return (this.rules = makeObjective(mode, this.sim, this.map, coin, this.rules ?? undefined));
  }

  /** Enables or disables dynamic arena hazards & Ember Surge Shrines on this match's `Sim`. */
  enableHazards(enabled = true): void {
    this.sim.setHazardsEnabled(enabled);
  }

  /**
   * Opens a Siege of the Ashen Crown (`'coop'`) or Crownfall (`'pvpve'`) Raid
   * session on this match core and activates Crucible arena hazards.
   */
  openRaid(
    variant: RaidVariant,
    humanCount = variant === 'pvpve' ? 6 : Math.max(1, this.seats.length),
    options: Omit<RaidModeOptions, 'variant' | 'humanCount'> = {},
  ): RaidMode {
    this.rules = null;
    this.winner = null;
    this.score[0] = 0;
    this.score[1] = 0;
    this.appliedRaidBoons.clear();
    this.raid = new RaidMode({
      variant,
      humanCount,
      seatCount: options.seatCount ?? (this.seats.length > 0 ? this.seats.length : undefined),
      ...options,
    });
    this.sim.setRaidDamageBridge((proxy, amount, stagger, attacker, at, isDetonation) => {
      if (!this.raid) {
        return { applied: false, blocked: false, weakpoint: false, damageDealt: 0, shieldDamage: 0, killed: false };
      }
      const input = {
        amount,
        stagger,
        sourceUnitId: attacker.id,
        sourceTeam: attacker.team,
        hitPos: at,
        sourcePos: attacker.pos,
        isDetonation,
      };
      return proxy.kind === 'boss'
        ? this.raid.applyDamageToBoss(input)
        : this.raid.applyDamageToMob(proxy.raidId, input);
    });
    this.sim.setHazardsEnabled(true);
    return this.raid;
  }

  /** Records a Raid Boon pick for `seatIndex` and applies the boon immediately to that seat's hero in `Sim`. */
  pickRaidBoon(seatIndex: number, boonId: string): boolean {
    if (!this.raid) return false;
    const accepted = this.raid.pickBoon(seatIndex, boonId);
    if (accepted && isBoonId(boonId)) {
      this.applySeatRaidBoon(seatIndex, boonId);
    }
    return accepted;
  }

  /** Returns the current serializable Raid snapshot, or `null` when not in a Raid. */
  raidView(): RaidSnapshot | null {
    return this.raid ? this.raid.getView() : null;
  }

  /**
   * Advances the active Raid controller for the current `sim.tick`, applies Boss/Mob hits
   * and auto-drafted Boons onto `sim` units, and updates match score/winner state.
   */
  stepRaid(): RaidEvent[] {
    if (!this.raid) return [];
    const heroes: RaidHeroInput[] = this.seats.map((s) => ({
      id: s.unit.id,
      seatIndex: s.index,
      team: s.team,
      pos: s.unit.pos,
      alive: s.unit.alive,
      role: HERO_DATA[s.hero].role,
      grounded: s.unit.grounded,
    }));

    const events = this.raid.step(heroes, this.sim.tick);
    for (const ev of events) {
      if (ev.type === 'boonPicked' && isBoonId(ev.boonId)) {
        this.applySeatRaidBoon(ev.seatIndex, ev.boonId);
      } else if (ev.type === 'heroHit') {
        const target = this.sim.unit(ev.unitId);
        if (target && target.alive && !target.removed) {
          this.sim.applyExternalDamage(target, ev.damage, ev.attack, this.sim.center(target), ev.knockback);
        }
      } else if (ev.type === 'bossStaggerBreak') {
        const boss = this.raid.getBoss();
        this.sim.events.push({
          type: 'staggerBreak',
          unit: boss.id,
          source: 0,
          pos: clone(boss.pos),
          duration: ev.durationTicks / TICK_RATE,
        });
      }
    }

    const view = this.raid.getView();
    this.sim.syncRaidProxies(view);
    if (this.raid.variant === 'pvpve') {
      this.score[0] = view.teamScore[0];
      this.score[1] = view.teamScore[1];
    }
    if (view.winner !== null) this.winner = view.winner;
    return events;
  }

  private applySeatRaidBoon(seatIndex: number, boonId: BoonId): void {
    if (this.appliedRaidBoons.has(seatIndex)) return;
    const seat = this.seats.find((s) => s.index === seatIndex);
    if (!seat) return;
    this.appliedRaidBoons.add(seatIndex);
    this.sim.applyBoon(seat.unit.id, boonId);
  }

  /**
   * Plays the objective's rules for the tick just stepped. They are told who fell (`lost`, the team of each), the
   * heroes who came back get their run out of the gate, and the score and the result are taken from the rules.
   * A new round sends everyone home, which the rules tell as each hero coming back: so `happened` is asked, once
   * the rules have had their say, for everything the rules world told this tick, those included. Returns what the
   * rules announce.
   */
  protected playRules(rules: Objective, lost: readonly number[], happened: () => readonly SimEvent[]): ObjectiveEvent[] {
    const news = rules.step(lost);
    const view = rules.view;
    stepHomeRun(this.sim, happened(), view.cart ? view.cart.pos : view.ring ? view.ring.pos : null);
    this.score[0] = view.score[0];
    this.score[1] = view.score[1];
    const atMatchPoint = view.winner === null && (view.score[0] >= view.target - 1 || view.score[1] >= view.target - 1);
    this.sim.setMatchPoint(atMatchPoint);
    if (view.winner !== null) this.winner = view.winner;
    return news;
  }

  // ------------------------------------------------------------------ bots

  /** What is being fought over, as the bots are to read it. Nothing in a match without an objective. */
  protected botGoal(): BotObjective | undefined {
    return this.rules && this.map.objective ? botObjective(this.rules.view, this.map.objective, () => this.sim.units, () => this.sim.tick) : undefined;
  }

  /**
   * A call made by someone on a team is passed to the bots on it among `bots`, which take it as asked
   * (bots/orders.ts). One of them answers, a moment later, that it is on its way: see `dueAnswers`.
   */
  protected callTo(bots: readonly (S & Hearer)[], from: Unit, call: CallId, at: V3 | null, foe: Unit | null): void {
    const answer = callBots(bots, from, call, at, foe);
    if (answer >= 0) this.answers.push({ seat: bots[answer]!, at: this.sim.tick + ticks(REPLY_DELAY) });
  }

  /** The seats of the bots whose answers to calls are due to be said, oldest first. */
  protected dueAnswers(): readonly S[] {
    if (this.answers.length === 0) return NOBODY;
    const tick = this.sim.tick;
    const due = this.answers.filter((r) => r.at <= tick);
    this.answers = this.answers.filter((r) => r.at > tick);
    return due.map((r) => r.seat);
  }

  /** Forgets the answers that are waiting, as a new match starts. */
  protected dropAnswers(): void {
    this.answers = [];
  }
}

