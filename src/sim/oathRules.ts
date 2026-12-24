// Authoritative simulation rules for Oath heat, Lit Oath cooldown haste, and
// Lit Oath Bounties.
//
// Mirrors the thresholds in `src/client/oath/oath.ts` (`full: 100`,
// `outBelow: 45`, `keptOnFall: 0.25`, `quiet: 2s`, `cool: 1/30`) without
// importing any client code so the match server and simulation share one
// deterministic source of truth.

import { DT } from './data';

export const OATH_RULES = {
  /** A full meter ignites the hero's Oath. */
  full: 100,
  /** Oath heat gained on hero defeat and assist. */
  defeat: 15,
  assist: 6,
  /** Oath heat per point of enemy damage, ally healing, and shield soak. */
  damage: 1 / 250,
  healing: 1 / 300,
  shielded: 1 / 150,
  /** Oath heat per second spent on an objective, or while contested. */
  objective: 1,
  contested: 2,
  /** Idle seconds before heat begins cooling. */
  quiet: 2,
  /** Exponential cooling rate per second (`meter *= exp(-cool * dt)`). */
  cool: 1 / 30,
  /** Once lit, the Oath burns until heat cools strictly below this mark. */
  outBelow: 45,
  /** Share of heat preserved as embers when the hero falls. */
  keptOnFall: 0.25,
} as const;

/** Cooldown recovery speed multiplier while a hero's Oath is lit (+5% — keeps tactical cooldown cadence readable). */
export const OATH_LIT_COOLDOWN_HASTE = 1.05;

/** Instant Ultimate charge awarded to whoever fells a Lit hero. */
export const OATH_BOUNTY_ULT = 25;

/** Bonus match point or Raid Respawn Ember awarded to whoever fells a Lit hero. */
export const OATH_BOUNTY_SCORE = 1;

/** Authoritative per-unit Oath state. */
export interface OathUnitState {
  /** Current Oath heat in `[0, OATH_RULES.full]`. */
  meter: number;
  /** True while the hero is Lit (grants cooldown haste + carries a Bounty). */
  lit: boolean;
  /** Seconds elapsed since the hero last gained Oath heat. */
  quiet: number;
  /** Number of times this unit's Oath has ignited this match. */
  times: number;
  /** Cumulative seconds spent Lit this match. */
  burned: number;
  /** Longest uninterrupted Lit streak in seconds. */
  longest: number;
  /** Seconds spent Lit during the current streak. */
  now: number;
}

/** Reward triggered when a Lit hero is defeated by an opponent. */
export interface OathBountyClaim {
  victimId: number;
  killerId: number;
  ultCharge: number;
  bonusScore: number;
}

/** Deterministic events emitted by `OathTracker`. */
export type OathRuleEvent =
  | { type: 'lit'; unitId: number; again: boolean }
  | { type: 'out'; unitId: number; fell: boolean }
  | { type: 'bounty'; claim: OathBountyClaim };

/**
 * Compact wire-safe tuple per unit:
 * `[unitId, meterTenths, litBit, times]` where `meterTenths = Math.round(meter * 10)`.
 */
export type OathPackedEntry = readonly [unitId: number, meterTenths: number, lit: 0 | 1, times: number];

export interface OathPackedSnapshot {
  v: 1;
  entries: OathPackedEntry[];
}

export interface OathSnapshotEntry {
  unitId: number;
  meter: number;
  lit: boolean;
  bountyActive: boolean;
  times: number;
}

interface InternalOathState extends OathUnitState {
  gainedThisTick: boolean;
}

const blankInternal = (): InternalOathState => ({
  meter: 0,
  lit: false,
  quiet: 0,
  times: 0,
  burned: 0,
  longest: 0,
  now: 0,
  gainedThisTick: false,
});

const EMPTY_OATH_STATE: Readonly<OathUnitState> = Object.freeze({
  meter: 0,
  lit: false,
  quiet: 0,
  times: 0,
  burned: 0,
  longest: 0,
  now: 0,
});

/** Packs an array or map of unit Oath states into a compact JSON-friendly snapshot. */
export const packOathSnapshot = (entries: Iterable<readonly [number, Readonly<OathUnitState>]>): OathPackedSnapshot => {
  const packed: OathPackedEntry[] = [];
  for (const [unitId, state] of entries) {
    const clamped = Math.max(0, Math.min(OATH_RULES.full, state.meter));
    packed.push([unitId, Math.round(clamped * 10), state.lit ? 1 : 0, Math.max(0, Math.floor(state.times))]);
  }
  packed.sort((a, b) => a[0] - b[0]);
  return { v: 1, entries: packed };
};

/** Unpacks a compact wire snapshot back into readable per-unit Oath summaries. */
export const unpackOathSnapshot = (snapshot: Readonly<OathPackedSnapshot>): OathSnapshotEntry[] => {
  if (!snapshot || snapshot.v !== 1 || !Array.isArray(snapshot.entries)) return [];
  const out: OathSnapshotEntry[] = [];
  for (const entry of snapshot.entries) {
    const unitId = entry[0];
    const meterTenths = entry[1];
    const litBit = entry[2];
    const times = entry[3];
    if (!Number.isFinite(unitId) || !Number.isFinite(meterTenths)) continue;
    const meter = Math.max(0, Math.min(OATH_RULES.full, meterTenths / 10));
    const lit = litBit === 1;
    out.push({
      unitId,
      meter,
      lit,
      bountyActive: lit,
      times: Math.max(0, Math.floor(times ?? 0)),
    });
  }
  out.sort((a, b) => a.unitId - b.unitId);
  return out;
};

/**
 * Pure deterministic server/sim tracker for every hero's Oath heat, Lit Oath
 * haste (+12% cooldown recovery), and active Bounties.
 */
export class OathTracker {
  private readonly units = new Map<number, InternalOathState>();
  private pendingEvents: OathRuleEvent[] = [];

  /** Returns the current Oath state for `unitId` (or an empty default if unseen). */
  stateOf(unitId: number): Readonly<OathUnitState> {
    const state = this.units.get(unitId);
    if (!state) return EMPTY_OATH_STATE;
    return {
      meter: state.meter,
      lit: state.lit,
      quiet: state.quiet,
      times: state.times,
      burned: state.burned,
      longest: state.longest,
      now: state.now,
    };
  }

  /** True while `unitId` has a Lit Oath (haste + bounty active). */
  isLit(unitId: number): boolean {
    return this.units.get(unitId)?.lit ?? false;
  }

  /** True while `unitId` carries an active Lit Oath Bounty. */
  hasBounty(unitId: number): boolean {
    return this.isLit(unitId);
  }

  /** Cooldown recovery multiplier for `unitId`: 1.12x while Lit, 1.0x otherwise. */
  cooldownScale(unitId: number): number {
    return this.isLit(unitId) ? OATH_LIT_COOLDOWN_HASTE : 1;
  }

  /** Lists all unit IDs currently carrying a Lit Oath Bounty, sorted ascending. */
  litUnitIds(): number[] {
    const out: number[] = [];
    for (const [id, state] of this.units) {
      if (state.lit) out.push(id);
    }
    out.sort((a, b) => a - b);
    return out;
  }

  /** Records damage dealt to an enemy hero. */
  recordDamage(unitId: number, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.addHeat(unitId, amount * OATH_RULES.damage);
  }

  /** Records healing delivered to an ally. */
  recordHeal(unitId: number, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.addHeat(unitId, amount * OATH_RULES.healing);
  }

  /** Records damage absorbed by a shield this hero granted. */
  recordShield(unitId: number, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.addHeat(unitId, amount * OATH_RULES.shielded);
  }

  /** Records an enemy hero defeat credited to `unitId`. */
  recordDefeat(unitId: number, count = 1): void {
    if (!Number.isFinite(count) || count <= 0) return;
    this.addHeat(unitId, count * OATH_RULES.defeat);
  }

  /** Records an assist credited to `unitId`. */
  recordAssist(unitId: number, count = 1): void {
    if (!Number.isFinite(count) || count <= 0) return;
    this.addHeat(unitId, count * OATH_RULES.assist);
  }

  /** Records time spent holding or contesting an objective. */
  recordObjective(unitId: number, dt = DT, contested = false): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const rate = contested ? OATH_RULES.contested : OATH_RULES.objective;
    this.addHeat(unitId, rate * dt);
  }

  /**
   * Records a hero falling: reduces heat to `keptOnFall` (25% embers), extinguishes
   * a Lit Oath, and returns the claimed Bounty when an opposing killer felled a Lit hero.
   */
  recordFall(unitId: number, killerId: number | null = null): OathBountyClaim | null {
    const state = this.ensure(unitId);
    const wasLit = state.lit;
    state.meter *= OATH_RULES.keptOnFall;
    state.quiet = 0;
    state.now = 0;
    state.gainedThisTick = false;

    if (!wasLit) return null;

    state.lit = false;
    this.pendingEvents.push({ type: 'out', unitId, fell: true });

    if (killerId !== null && killerId !== unitId) {
      const claim: OathBountyClaim = {
        victimId: unitId,
        killerId,
        ultCharge: OATH_BOUNTY_ULT,
        bonusScore: OATH_BOUNTY_SCORE,
      };
      this.pendingEvents.push({ type: 'bounty', claim });
      return claim;
    }

    return null;
  }

  /**
   * Advances all tracked units by `dt` seconds (defaults to `1 / 60`).
   * Applies quiet delay and exponential cooling, updates Lit streak timers,
   * extinguishes Oaths that cool below `outBelow`, and returns all events
   * accumulated since the last `stepTick`.
   */
  stepTick(dt = DT): OathRuleEvent[] {
    const events = this.pendingEvents;
    this.pendingEvents = [];

    if (!Number.isFinite(dt) || dt <= 0) return events;

    const unitIds = [...this.units.keys()].sort((a, b) => a - b);
    for (const unitId of unitIds) {
      const state = this.units.get(unitId)!;
      if (state.gainedThisTick) {
        state.gainedThisTick = false;
        state.quiet = 0;
      } else {
        state.quiet += dt;
        if (state.quiet > OATH_RULES.quiet && state.meter > 0) {
          state.meter *= Math.exp(-OATH_RULES.cool * dt);
          if (state.meter < 1e-6) state.meter = 0;
        }
      }

      if (state.lit) {
        state.now += dt;
        state.burned += dt;
        if (state.now > state.longest) state.longest = state.now;
        if (state.meter < OATH_RULES.outBelow) {
          state.lit = false;
          state.now = 0;
          events.push({ type: 'out', unitId, fell: false });
        }
      }
    }

    return events;
  }

  /** Produces a compact wire-friendly snapshot of all tracked units. */
  packSnapshot(): OathPackedSnapshot {
    return packOathSnapshot(this.units);
  }

  /** Restores unit meter/lit/times state from a packed snapshot. */
  loadSnapshot(snapshot: Readonly<OathPackedSnapshot>): void {
    this.units.clear();
    this.pendingEvents = [];
    for (const entry of unpackOathSnapshot(snapshot)) {
      this.units.set(entry.unitId, {
        meter: entry.meter,
        lit: entry.lit,
        quiet: 0,
        times: entry.times,
        burned: 0,
        longest: 0,
        now: 0,
        gainedThisTick: false,
      });
    }
  }

  /** Removes one unit from tracking. */
  remove(unitId: number): void {
    this.units.delete(unitId);
  }

  /** Clears all tracked Oath states for a fresh match. */
  reset(): void {
    this.units.clear();
    this.pendingEvents = [];
  }

  private ensure(unitId: number): InternalOathState {
    let state = this.units.get(unitId);
    if (!state) {
      state = blankInternal();
      this.units.set(unitId, state);
    }
    return state;
  }

  private addHeat(unitId: number, gain: number): void {
    if (gain <= 0) return;
    const state = this.ensure(unitId);
    state.meter = Math.min(OATH_RULES.full, state.meter + gain);
    state.quiet = 0;
    state.gainedThisTick = true;

    if (!state.lit && state.meter >= OATH_RULES.full) {
      state.lit = true;
      state.now = 0;
      const again = state.times > 0;
      state.times++;
      this.pendingEvents.push({ type: 'lit', unitId, again });
    }
  }
}
