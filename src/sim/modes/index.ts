// The objective modes, and how one is made for a map.

import type { MapDef } from '../map';
import type { Sim } from '../sim';
import { EmberRun } from './emberRun';
import { SignalFires } from './signalFires';
import { Stronghold } from './stronghold';
import type { Objective, ObjectiveMode } from './types';

export { AXLE, CART_SOLID, EMBER_RUN, EmberRun, campOn } from './emberRun';
export { HOME_RUN, arriveHome, giveHomeRun, running, startHomeRun, stepHomeRun } from './homeRun';
export { Road } from './road';
export { SIGNAL_FIRES, SignalFires, homeFires } from './signalFires';
export { STRONGHOLD, Stronghold } from './stronghold';
export type { CartView, Objective, ObjectiveEvent, ObjectiveMode, ObjectiveView, Phase, RingView } from './types';
export { RAID_BOON_POOL, RAID_TUNING, RaidMode, type RaidModeOptions, pickDeterministicBoons } from '../raid/raidMode';
export type {
  BossAttackKind,
  BossPhase,
  BossState,
  MobKind,
  MobState,
  RaidDamageInput,
  RaidDamageResult,
  RaidEvent,
  RaidExtractionState,
  RaidHeroInput,
  RaidSeal,
  RaidSnapshot,
  RaidStage,
  RaidVariant,
  Telegraph,
  TelegraphSeverity,
  TelegraphShape,
} from '../raid/types';

/**
 * The mode's rules for a match on `sim`. The map must be one built for objectives. `coin` is 0 or 1, for anything
 * the mode settles by a toss. `before` is the rules of the match played before this one on the same world, if
 * there was one: what it put in the world (the cart) is used again rather than made afresh.
 */
export const makeObjective = (mode: ObjectiveMode, sim: Sim, map: MapDef, coin = 0, before?: Objective): Objective => {
  if (!map.objective) throw new Error(`The map "${map.name}" has no shrine or cart road, so ${mode} cannot be played on it`);
  // A forward camp from a match before this one on the same world is struck.
  sim.setCamp(0, null);
  sim.setCamp(1, null);
  if (mode === 'emberRun') return new EmberRun(sim, map.objective, before instanceof EmberRun ? before.solid : undefined);
  if (mode === 'signalFires') return new SignalFires(sim, map.objective);
  return new Stronghold(sim, map.objective, coin);
};
