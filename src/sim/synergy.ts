// Elemental Primers, Oath Detonations, and Oathstep perfect-counter rules.
//
// Pure deterministic simulation helpers: no browser, renderer, or physics
// dependencies. Every hero ability and form in `src/sim/data.ts` maps cleanly
// to Primer and/or Detonator roles so solo combos and team synergies share one
// authoritative rule table.

import { type HeroId, ticks } from './data';

export type PrimerKind = 'burn' | 'storm' | 'curse' | 'radiance';

export type DetonatorKind = 'storm' | 'radiance' | 'heavy' | 'burn';

export type DetonationKind = 'solarOverload' | 'shatterWard' | 'soulRend' | 'cinderBloom';

/** How long a Primer lingers on a target before fading (4.5 seconds = 270 ticks). */
export const PRIMER_DURATION_SECONDS = 4.5;
export const PRIMER_DURATION_TICKS = ticks(PRIMER_DURATION_SECONDS);

/** Per-target internal cooldown between Oath Detonations (9.0 seconds = 540 ticks). */
export const DETONATION_ICD_SECONDS = 9.0;
export const DETONATION_ICD_TICKS = ticks(DETONATION_ICD_SECONDS);

/** Active Primer sitting on a unit. */
export interface PrimerState {
  kind: PrimerKind;
  /** Unit id of the hero that applied the primer. */
  source: number;
  /** Team of the hero that applied the primer. */
  team: number;
  /** Last simulation tick on which the primer is still active. */
  untilTick: number;
}

/** Tuning numbers for each of the four deterministic Oath Detonations. */
export interface SolarOverloadSpec {
  readonly kind: 'solarOverload';
  readonly name: string;
  /** AoE blast radius in metres. */
  readonly radius: number;
  /** Instant blast damage. */
  readonly damage: number;
  /** Bonus stagger share (+35%). */
  readonly staggerBonus: number;
  /** Stagger multiplier (1.35x). */
  readonly staggerMult: number;
}

export interface ShatterWardSpec {
  readonly kind: 'shatterWard';
  readonly name: string;
  /** Maximum shield stripped instantly. */
  readonly shieldStrip: number;
  /** Brittle duration in seconds and ticks. */
  readonly brittleDuration: number;
  readonly brittleDurationTicks: number;
  /** Incoming damage multiplier while Brittle. */
  readonly brittleMult: number;
}

export interface SoulRendSpec {
  readonly kind: 'soulRend';
  readonly name: string;
  /** Instant burst damage on the detonated target. */
  readonly damage: number;
  /** Fraction of active cooldowns refunded to the detonating hero (15%). */
  readonly cooldownRefund: number;
  /** Healing pulse granted to nearby allies. */
  readonly healPulse: number;
  /** Radius in metres of the ally healing pulse. */
  readonly healRadius: number;
}

export interface CinderBloomSpec {
  readonly kind: 'cinderBloom';
  readonly name: string;
  /** Expanding burn pulse radius in metres. */
  readonly radius: number;
  /** Total damage over time dealt across the burn duration. */
  readonly dotTotalDamage: number;
  /** Burn duration in seconds and ticks. */
  readonly dotDuration: number;
  readonly dotDurationTicks: number;
  /** Pulse cadence in seconds and ticks. */
  readonly dotInterval: number;
  readonly dotIntervalTicks: number;
  /** Damage per pulse (`dotTotalDamage / (dotDuration / dotInterval)`). */
  readonly dotPulseDamage: number;
}

export type DetonationSpec = SolarOverloadSpec | ShatterWardSpec | SoulRendSpec | CinderBloomSpec;

export const DETONATION_SPECS = {
  solarOverload: {
    kind: 'solarOverload',
    name: 'Solar Overload',
    radius: 5.5,
    damage: 55,
    staggerBonus: 0.35,
    staggerMult: 1.35,
  } satisfies SolarOverloadSpec,
  shatterWard: {
    kind: 'shatterWard',
    name: 'Shatter Ward',
    shieldStrip: 140,
    brittleDuration: 3.0,
    brittleDurationTicks: ticks(3.0),
    brittleMult: 1.2,
  } satisfies ShatterWardSpec,
  soulRend: {
    kind: 'soulRend',
    name: 'Soul Rend',
    damage: 45,
    cooldownRefund: 0.05,
    healPulse: 40,
    healRadius: 8.0,
  } satisfies SoulRendSpec,
  cinderBloom: {
    kind: 'cinderBloom',
    name: 'Cinder Bloom',
    radius: 4.5,
    dotTotalDamage: 45,
    dotDuration: 3.0,
    dotDurationTicks: ticks(3.0),
    dotInterval: 0.5,
    dotIntervalTicks: ticks(0.5),
    dotPulseDamage: 7.5,
  } satisfies CinderBloomSpec,
} as const satisfies Record<DetonationKind, DetonationSpec>;

// --------------------------------------------------------- ability mappings

/**
 * Authoritative mapping from Oathfire ability & emitted event keys to Primer
 * kind across all 8 heroes and their build forms.
 */
export const ABILITY_PRIMERS: Readonly<Record<string, PrimerKind>> = Object.freeze({
  // Pyromancer (burn)
  cinderBolt: 'burn',
  cinderBurst: 'burn',
  sparkFan: 'burn',
  sparkBurst: 'burn',
  lingeringCinder: 'burn',
  cinderPatch: 'burn',
  kilnbreath: 'burn',
  emberstep: 'burn',
  emberTrail: 'burn',
  scorchedExit: 'burn',
  emberRain: 'burn',
  ember: 'burn',

  // Shaman (storm)
  skyfork: 'storm',
  skyforkArc: 'storm',
  stormleash: 'storm',
  boltFromTheBlue: 'storm',
  thunderhead: 'storm',
  thunderheadTotem: 'storm',
  walkingStorm: 'storm',
  squall: 'storm',
  mireTotem: 'storm',

  // Templar (radiance)
  sunhammer: 'radiance',
  noonstar: 'radiance',
  noonstarBurst: 'radiance',
  sunward: 'radiance',
  pilgrimsHalo: 'radiance',
  scouringLight: 'radiance',
  radiantRebuff: 'radiance',

  // Cleric (radiance)
  rebuke: 'radiance',
  reproach: 'radiance',
  tithingLight: 'radiance',
  tithe: 'radiance',
  arrestingLight: 'radiance',
  dirgeOfDusk: 'radiance',

  // Necromancer (curse)
  marrowLance: 'curse',
  corpseCandle: 'curse',
  witheringGrasp: 'curse',
  ribcage: 'curse',
  brittleHex: 'curse',
  coldPassage: 'curse',
  paleAcre: 'curse',

  // Rogue (bleed / venom / mark -> curse)
  barbedKnives: 'curse',
  barbedKnife: 'curse',
  bleed: 'curse',
  venomFan: 'curse',
  venomBlade: 'curse',
  venom: 'curse',
  hemlockFlask: 'curse',
  hemlock: 'curse',
  strewnCaltrops: 'curse',
  caltrops: 'curse',
  partingGift: 'curse',
  giftBlade: 'curse',
  killingMark: 'curse',

  // Druid (thorn / briar / root -> curse)
  thornVolley: 'curse',
  thorn: 'curse',
  whipvine: 'curse',
  longthorn: 'curse',
  snaringRoots: 'curse',
  briarPatch: 'curse',
  bristle: 'curse',
  reelingVine: 'curse',
});

/**
 * Authoritative mapping from Oathfire ability & emitted event keys to Detonator
 * role across all 8 heroes and their build forms.
 */
export const ABILITY_DETONATORS: Readonly<Record<string, DetonatorKind>> = Object.freeze({
  // Warrior (heavy / melee impacts)
  hurledAxe: 'heavy',
  returningAxe: 'heavy',
  bullRush: 'heavy',
  breakthrough: 'heavy',
  vaultingRush: 'heavy',
  avalanche: 'heavy',
  riftcleave: 'heavy',
  dreadRoar: 'heavy',

  // Templar (radiance + heavy mace)
  sunhammer: 'radiance',
  noonstar: 'radiance',
  noonstarBurst: 'radiance',
  scouringLight: 'radiance',
  radiantRebuff: 'radiance',
  tollingMace: 'heavy',

  // Pyromancer (burn detonators)
  cinderBolt: 'burn',
  cinderBurst: 'burn',
  flameLance: 'burn',
  ricochetLance: 'burn',
  scorchedExit: 'burn',
  cinderfall: 'burn',
  starfallRide: 'burn',

  // Necromancer (heavy bone smashes / explosions)
  ossuaryGiant: 'heavy',
  boneThane: 'heavy',
  charnelRush: 'heavy',
  rusher: 'heavy',

  // Rogue (melee / finisher heavy detonators)
  knifework: 'heavy',
  runThrough: 'heavy',
  hundredKnives: 'heavy',
  killingMark: 'heavy',

  // Druid (beast melee detonators)
  direCat: 'heavy',
  stalkingCat: 'heavy',
  boundingCat: 'heavy',
  elderbear: 'heavy',
  denkeeper: 'heavy',
  redmaw: 'heavy',

  // Cleric (radiance detonators)
  rebuke: 'radiance',
  reproach: 'radiance',
  tithingLight: 'radiance',
  tithe: 'radiance',
  arrestingLight: 'radiance',
  dirgeOfDusk: 'radiance',

  // Shaman (storm detonators + earth shudderstone heavy)
  skyfork: 'storm',
  skyforkArc: 'storm',
  boltFromTheBlue: 'storm',
  thunderhead: 'storm',
  thunderheadTotem: 'storm',
  walkingStorm: 'storm',
  squall: 'storm',
  shudderstoneTotem: 'heavy',
});

/** Summary of each hero's primary synergy affinity for UI / bot planning. */
export interface HeroSynergyProfile {
  readonly primers: readonly PrimerKind[];
  readonly detonators: readonly DetonatorKind[];
}

export const HERO_SYNERGY_PROFILES: Readonly<Record<HeroId, HeroSynergyProfile>> = Object.freeze({
  warrior: { primers: [], detonators: ['heavy'] },
  templar: { primers: ['radiance'], detonators: ['radiance', 'heavy'] },
  pyromancer: { primers: ['burn'], detonators: ['burn'] },
  necromancer: { primers: ['curse'], detonators: ['heavy'] },
  rogue: { primers: ['curse'], detonators: ['heavy'] },
  druid: { primers: ['curse'], detonators: ['heavy'] },
  cleric: { primers: ['radiance'], detonators: ['radiance'] },
  shaman: { primers: ['storm'], detonators: ['storm', 'heavy'] },
});

/** Returns the Primer element applied by `ability`, or `null` if none. */
export const primerOfAbility = (ability: string): PrimerKind | null => ABILITY_PRIMERS[ability] ?? null;

/** Returns the Detonator category of `ability`, or `null` if none. */
export const detonatorOfAbility = (ability: string): DetonatorKind | null => ABILITY_DETONATORS[ability] ?? null;

/** Resolves which Oath Detonation occurs when `detonator` hits a target primed with `primer`. */
export const detonationFor = (primer: PrimerKind, detonator: DetonatorKind): DetonationKind | null => {
  if ((primer === 'burn' && detonator === 'storm') || (primer === 'storm' && detonator === 'burn')) {
    return 'solarOverload';
  }
  if ((primer === 'storm' && detonator === 'radiance') || (primer === 'radiance' && detonator === 'storm')) {
    return 'shatterWard';
  }
  if (primer === 'curse' && detonator === 'heavy') {
    return 'soulRend';
  }
  if (primer === 'curse' && detonator === 'burn') {
    return 'cinderBloom';
  }
  return null;
};

// ------------------------------------------------------------- synergy state

/** Mutable per-match state holding active primers and per-target detonation ICDs. */
export interface SynergyState {
  primers: Map<number, PrimerState>;
  icdUntil: Map<number, number>;
}

/** Creates an empty synergy tracking container. */
export const createSynergyState = (): SynergyState => ({
  primers: new Map(),
  icdUntil: new Map(),
});

/** Drops expired primers and expired ICD entries up to `tick`. */
export const pruneSynergyState = (state: SynergyState, tick: number): void => {
  for (const [id, primer] of state.primers) {
    if (tick > primer.untilTick) state.primers.delete(id);
  }
  for (const [id, until] of state.icdUntil) {
    if (tick >= until) state.icdUntil.delete(id);
  }
};

/** Returns the currently active primer on `targetId` at `tick`, or `null`. */
export const activePrimer = (state: Readonly<SynergyState>, targetId: number, tick: number): PrimerState | null => {
  const primer = state.primers.get(targetId);
  if (!primer || tick > primer.untilTick) return null;
  return primer;
};

/** Returns true when `targetId` is not locked out by its 6.0s detonation ICD. */
export const canDetonateTarget = (state: Readonly<SynergyState>, targetId: number, tick: number): boolean => {
  const until = state.icdUntil.get(targetId);
  return until === undefined || tick >= until;
};

export interface SynergyHitInput {
  targetId: number;
  targetTeam: number;
  sourceId: number;
  sourceTeam: number;
  ability: string;
  tick: number;
  /** True when the target is standing in water (enables water + radiance -> shatterWard). */
  inWater?: boolean;
}

export interface DetonationResult {
  kind: DetonationKind;
  targetId: number;
  sourceId: number;
  /** Hero that laid the consumed primer, or `null` if triggered solely by water. */
  primerSourceId: number | null;
  primerKind: PrimerKind;
  detonatorKind: DetonatorKind;
  team: number;
  tick: number;
  /** True when a teammate laid the primer and a different ally detonated it. */
  isTeamCombo: boolean;
  /** True when environmental water acted as the storm primer for Shatter Ward. */
  fromWater: boolean;
  spec: DetonationSpec;
}

export interface SynergyHitResult {
  primerApplied: PrimerState | null;
  detonation: DetonationResult | null;
}

/**
 * Resolves a single combat hit against `state`:
 * 1. Ignores same-team hits.
 * 2. Checks whether the incoming ability's Detonator role reacts with the
 *    target's active Primer (or `inWater` for `shatterWard`) when off ICD.
 * 3. Consumes the primer and records the 6.0s per-target ICD on detonation.
 * 4. Otherwise applies or refreshes the incoming ability's Primer (4.5s).
 */
export const resolveSynergyHit = (state: SynergyState, hit: SynergyHitInput): SynergyHitResult => {
  const { targetId, targetTeam, sourceId, sourceTeam, ability, tick, inWater = false } = hit;
  if (sourceTeam === targetTeam) {
    return { primerApplied: null, detonation: null };
  }

  // Expire stale primer on this target before inspecting it.
  const current = state.primers.get(targetId);
  const existing = current && tick <= current.untilTick ? current : null;
  if (current && !existing) {
    state.primers.delete(targetId);
  }

  const detonator = detonatorOfAbility(ability);
  const primer = primerOfAbility(ability);

  if (detonator && canDetonateTarget(state, targetId, tick)) {
    // Prefer an explicit team-owned primer over environmental water so the priming ally gets credit.
    if (existing && existing.team === sourceTeam) {
      const kind = detonationFor(existing.kind, detonator);
      if (kind) {
        state.primers.delete(targetId);
        state.icdUntil.set(targetId, tick + DETONATION_ICD_TICKS);
        return {
          primerApplied: null,
          detonation: {
            kind,
            targetId,
            sourceId,
            primerSourceId: existing.source,
            primerKind: existing.kind,
            detonatorKind: detonator,
            team: sourceTeam,
            tick,
            isTeamCombo: existing.source !== sourceId,
            fromWater: false,
            spec: DETONATION_SPECS[kind],
          },
        };
      }
    }

    // Environmental water acts as an implicit Storm primer for Radiance detonators.
    if (inWater && detonator === 'radiance') {
      state.icdUntil.set(targetId, tick + DETONATION_ICD_TICKS);
      return {
        primerApplied: null,
        detonation: {
          kind: 'shatterWard',
          targetId,
          sourceId,
          primerSourceId: null,
          primerKind: 'storm',
          detonatorKind: detonator,
          team: sourceTeam,
          tick,
          isTeamCombo: false,
          fromWater: true,
          spec: DETONATION_SPECS.shatterWard,
        },
      };
    }
  }

  if (primer) {
    const applied: PrimerState = {
      kind: primer,
      source: sourceId,
      team: sourceTeam,
      untilTick: tick + PRIMER_DURATION_TICKS,
    };
    state.primers.set(targetId, applied);
    return { primerApplied: applied, detonation: null };
  }

  return { primerApplied: null, detonation: null };
};

// ------------------------------------------------------------------ Oathstep

/** Perfect-Dodge / Guard counter window length (0.22s = 13 ticks at 60 Hz). */
export const OATHSTEP_WINDOW_SECONDS = 0.22;
export const OATHSTEP_WINDOW_TICKS = ticks(OATHSTEP_WINDOW_SECONDS);

/** Cooldown fraction refunded on a successful Oathstep (12% — tactical reward without chaotic reset loops). */
export const OATHSTEP_COOLDOWN_REFUND = 0.12;

/** Stagger multiplier granted to the hero's follow-up counter window (1.25x). */
export const OATHSTEP_STAGGER_BONUS = 1.25;

/** Default duration of the empowered counter-stagger buff after an Oathstep (2.5s). */
export const OATHSTEP_COUNTER_TICKS = ticks(2.5);

/** Real Oathfire guard, shield, dodge, blink, and escape abilities eligible for Oathstep. */
export const OATHSTEP_ABILITIES: ReadonlySet<string> = new Set([
  // Warrior
  'raiseShield',
  'plantedShield',
  'ironhide',
  'vaultingRush',
  // Templar
  'lightwall',
  'daymantle',
  'rollingDawn',
  'steadfastLight',
  'gildedWake',
  // Pyromancer
  'emberstep',
  'scorchedExit',
  'doubleStep',
  // Necromancer
  'gravewalk',
  'barrowSleep',
  'coldPassage',
  // Rogue
  'duskstep',
  'runThrough',
  'partingGift',
  'slipAway',
  // Druid
  'brambleHide',
  'rootfast',
  'direCat',
  'boundingCat',
  // Cleric
  'shieldingVow',
  'wingedVow',
  'loneWing',
  // Shaman
  'galeleap',
  'cloudstride',
]);

export interface OathstepWindow {
  startTick: number;
  untilTick: number;
  ability: string;
  consumed: boolean;
}

export interface OathstepCheckResult {
  triggered: boolean;
  cooldownRefund: number;
  staggerBonus: number;
  counterUntilTick: number;
}

/** True when `ability` is a guard/dodge skill that opens an Oathstep window. */
export const isOathstepAbility = (ability: string): boolean => OATHSTEP_ABILITIES.has(ability);

/** Opens a fresh Oathstep perfect-counter window starting at `tick`. */
export const openOathstepWindow = (tick: number, ability: string): OathstepWindow => ({
  startTick: tick,
  untilTick: tick + OATHSTEP_WINDOW_TICKS,
  ability,
  consumed: false,
});

/** Pure timing test for whether an incoming hit at `hitTick` lands inside an active Oathstep window. */
export const isInOathstepWindow = (startTick: number, hitTick: number): boolean =>
  hitTick >= startTick && hitTick <= startTick + OATHSTEP_WINDOW_TICKS;

/**
 * Pure check for whether an incoming attack at `hitTick` triggers a Perfect
 * Oathstep against `window`. Does not mutate `window`.
 */
export const checkOathstep = (
  window: Readonly<OathstepWindow> | null,
  hitTick: number,
  counterDurationTicks = OATHSTEP_COUNTER_TICKS,
): OathstepCheckResult => {
  if (!window || window.consumed || hitTick < window.startTick || hitTick > window.untilTick) {
    return {
      triggered: false,
      cooldownRefund: 0,
      staggerBonus: 1,
      counterUntilTick: 0,
    };
  }
  return {
    triggered: true,
    cooldownRefund: OATHSTEP_COOLDOWN_REFUND,
    staggerBonus: OATHSTEP_STAGGER_BONUS,
    counterUntilTick: hitTick + counterDurationTicks,
  };
};

/** Returns a consumed copy of `window` once an Oathstep has fired. */
export const consumeOathstepWindow = (window: Readonly<OathstepWindow>): OathstepWindow => ({
  ...window,
  consumed: true,
});

/** Computes remaining cooldown ticks after applying an Oathstep (or detonation) refund share. */
export const refundCooldownTicks = (remainingTicks: number, refundShare = OATHSTEP_COOLDOWN_REFUND): number => {
  if (remainingTicks <= 0 || refundShare <= 0) return Math.max(0, remainingTicks);
  const clamped = refundShare >= 1 ? 1 : refundShare;
  return Math.max(0, Math.round(remainingTicks * (1 - clamped)));
};

/** Applies the Oathstep stagger bonus if the counter buff is still active at `tick`. */
export const applyOathstepStagger = (baseStagger: number, tick: number, counterUntilTick: number): number =>
  tick <= counterUntilTick ? baseStagger * OATHSTEP_STAGGER_BONUS : baseStagger;
