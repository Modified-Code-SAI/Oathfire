// Hero trials: for each hero, a short run of tasks in the practice yard that shows what their kit is for, timed
// from the first step to the last, with a medal for the time. Bronze for finishing, silver and gold for doing it
// quickly. Every trial is played with the hero's standard abilities, which the tasks are made for.
//
// Nothing here touches the rules. The yard's dummies are put in groups by where they stand, the frame code hands
// the run every event of the rules and where the hero stands, and the run says which task is under way and when
// the last is done. The tasks and the times for each hero are in heroTrials.ts.

import type { AbilitySlot, HeroId } from '../../sim/data';
import type { DummySpawn } from '../../sim/map';
import type { EffectKind, SimEvent } from '../../sim/types';

/** The yard's dummies, by where they stand (sim/maps/yard.ts). */
export type Group =
  /** The two ten metres ahead of the spawn. */
  | 'pair'
  /** The tough one on the dais in the middle. */
  | 'tough'
  /** The three standing close together on the west side, for blows that catch several. */
  | 'cluster'
  /** The two sliding on rails: the slow one east of the dais and the fast one in the north east. */
  | 'slow'
  | 'fast'
  /** The two far off at the north end. */
  | 'far'
  /** The one up on the watch platform in the north east corner. */
  | 'deck'
  /** The one seen through the arch in the north west. */
  | 'arch'
  /** The three friends by the spawn, and the one of them under fire. */
  | 'friends'
  | 'struck'
  /** Any dummy to hit, and not a friend. */
  | 'foes';

/** The groups a dummy belongs to, from where it stands. */
export const groupsOf = (spawn: DummySpawn): Group[] => {
  if (spawn.friendly) return spawn.friendly === 'struck' ? ['friends', 'struck'] : ['friends'];
  const out: Group[] = ['foes'];
  const { x, y, z } = spawn.pos;
  if (spawn.tough) out.push('tough');
  else if (spawn.rail) out.push(spawn.rail.speed < 4.5 ? 'slow' : 'fast');
  else if (y > 2) out.push('deck');
  else if (Math.abs(z - 9) < 1 && Math.abs(Math.abs(x) - 4) < 1) out.push('pair');
  else if (x < -11 && x > -17 && z > -5 && z < 1) out.push('cluster');
  else if (z < -27) out.push('far');
  else if (Math.abs(x + 12) < 1.5 && Math.abs(z + 23) < 1.5) out.push('arch');
  return out;
};

/** Places in the yard to get up to. */
export type Spot = 'dais' | 'deck';

/** Where each spot is: its middle, how far round it counts, and how high a hero's feet must be. */
export const SPOTS: Readonly<Record<Spot, { x: number; z: number; reach: number; above: number }>> = {
  // The dais in the middle of the yard (sim/maps/yard.ts: DAIS_TOP 1.2).
  dais: { x: 0, z: -4, reach: 3.2, above: 1 },
  // The watch platform in the north east corner (DECK_TOP 3.2), up a plank ramp from the south.
  deck: { x: 17, z: -24, reach: 4.6, above: 2.8 },
};

/**
 * One task of a trial.
 * - `harm`: land the abilities named on dummies of the group: `count` hits, or `count` different dummies all
 *   caught within `within` seconds of each other, or `amount` damage in all.
 * - `mend`: the same, with heals, shields and blessings on the friends.
 * - `defeat`: defeat `count` dummies of the group, any way at all.
 * - `reach`: stand on the spot.
 */
export interface TrialStep {
  kind: 'harm' | 'mend' | 'defeat' | 'reach';
  /** A few words for the task's line, naming the ability where there is one: "Bull Rush a dummy". */
  label: string;
  /** What to do, in full, shown under the task under way. */
  text: string;
  /** The button the task is done with, for its key; null where any will do. */
  slot: AbilitySlot | null;
  /** The names the rules give the ability's hits. Any ability counts where this is left out. */
  abilities?: readonly string[];
  group?: Group;
  spot?: Spot;
  count?: number;
  /** Counts different dummies caught within this many seconds of each other, rather than hits. */
  within?: number;
  /** Counts the health taken or given, rather than hits. */
  amount?: number;
  /** The ultimate is filled as the task starts. */
  ult?: boolean;
}

export interface Trial {
  hero: HeroId;
  /** The trial's name. */
  name: string;
  /** One line on what the trial shows of the hero. */
  line: string;
  steps: readonly TrialStep[];
  /** Seconds to finish within for each medal. Bronze is for finishing at all. */
  gold: number;
  silver: number;
}

export type Medal = 'gold' | 'silver' | 'bronze';

/** The medal a time earns in a trial. */
export const medalFor = (trial: Pick<Trial, 'gold' | 'silver'>, seconds: number): Medal =>
  seconds <= trial.gold ? 'gold' : seconds <= trial.silver ? 'silver' : 'bronze';

export const MEDAL_NAMES: Readonly<Record<Medal, string>> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

/** A time as it is shown: 42.3 s, or 1:05.2. */
export const showTime = (seconds: number): string => {
  const tenths = Math.max(0, Math.round(seconds * 10));
  const m = Math.floor(tenths / 600), s = (tenths % 600) / 10;
  return m > 0 ? `${m}:${s.toFixed(1).padStart(4, '0')}` : `${s.toFixed(1)} s`;
};

/** What a run needs to know of the world: the groups of a unit, if it is one of the yard's dummies. */
export interface TrialWorld {
  groupsOf(unit: number): readonly Group[] | null;
}

/** Where the hero stands, for tasks of getting somewhere. */
export interface Feet {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
}

/** A unit caught by an ability at a moment, for tasks that count different dummies caught close together. */
interface Caught {
  unit: number;
  at: number;
}

/** One go at a trial, from the first task to the last. */
export class TrialRun {
  /** The task under way, by its place; `steps.length` once all are done. */
  step = 0;
  /** Seconds since the run began. */
  time = 0;
  /** How far the task under way has got, out of `goal`. */
  progress = 0;
  /** The time each task was done at, in order. */
  readonly splits: number[] = [];
  private caught: Caught[] = [];
  /** Hits already counted for the task under way, by unit and moment, so that one blow seen twice counts once. */
  private seen = new Set<string>();

  constructor(
    readonly trial: Trial,
    private readonly world: TrialWorld,
    private readonly me: number,
  ) {}

  get done(): boolean {
    return this.step >= this.trial.steps.length;
  }

  get current(): TrialStep | null {
    return this.trial.steps[this.step] ?? null;
  }

  /** How much the task under way needs: hits, dummies or health; 1 for getting somewhere. */
  get goal(): number {
    const s = this.current;
    if (!s) return 0;
    if (s.kind === 'reach') return 1;
    return s.amount ?? s.count ?? 1;
  }

  /** The medal earned, once the run is done. */
  get medal(): Medal | null {
    return this.done ? medalFor(this.trial, this.time) : null;
  }

  /** Moves the clock on. Returns nothing; the clock stops once the run is done. */
  tick(dt: number): void {
    if (!this.done) this.time += dt;
  }

  /** Takes in where the hero stands. True if that finished a task. */
  stand(feet: Feet): boolean {
    const s = this.current;
    if (!s || s.kind !== 'reach' || !s.spot) return false;
    const spot = SPOTS[s.spot];
    if (!feet.grounded || feet.y < spot.above || Math.hypot(feet.x - spot.x, feet.z - spot.z) > spot.reach) return false;
    this.progress = 1;
    return this.next();
  }

  /** Takes in one event of the rules. True if that finished a task. */
  see(ev: SimEvent): boolean {
    const s = this.current;
    if (!s || s.kind === 'reach') return false;
    if (s.kind === 'defeat') {
      if (ev.type !== 'death' || !this.inGroup(ev.unit, s.group)) return false;
      this.progress++;
      return this.progress >= this.goal ? this.next() : false;
    }
    const hit = this.hitOf(ev, s.kind);
    if (!hit || !this.inGroup(hit.unit, s.group)) return false;
    if (s.abilities && !s.abilities.includes(hit.ability)) return false;
    if (s.amount !== undefined) {
      this.progress = Math.min(this.goal, this.progress + hit.amount);
    } else {
      const key = `${hit.unit}@${Math.round(this.time * 1000)}`;
      if (this.seen.has(key)) return false;
      this.seen.add(key);
      if (s.within !== undefined) {
        this.caught = this.caught.filter((c) => this.time - c.at <= s.within! && c.unit !== hit.unit);
        this.caught.push({ unit: hit.unit, at: this.time });
        this.progress = Math.max(this.progress, this.caught.length);
      } else {
        this.progress++;
      }
    }
    return this.progress >= this.goal ? this.next() : false;
  }

  private next(): boolean {
    this.splits.push(this.time);
    this.step++;
    this.progress = 0;
    this.caught = [];
    this.seen.clear();
    return true;
  }

  private inGroup(unit: number, group: Group | undefined): boolean {
    const groups = this.world.groupsOf(unit);
    if (!groups) return false;
    return group === undefined || groups.includes(group);
  }

  /**
   * The unit an event lands on, which ability did it and how much, if it is something done to a dummy: harm (a
   * blow, a slow, a freeze) or mending (a heal, a shield, a blessing). The practising hero is alone in the yard,
   * so whatever is done to a dummy was done by them or by something they made.
   */
  private hitOf(ev: SimEvent, kind: 'harm' | 'mend'): { unit: number; ability: string; amount: number } | null {
    if (kind === 'harm') {
      if (ev.type === 'damage' && ev.target !== this.me) return { unit: ev.target, ability: ev.ability, amount: ev.amount };
      if (ev.type === 'frozen' && ev.unit !== this.me) return { unit: ev.unit, ability: ev.ability, amount: 0 };
      if (ev.type === 'effect' && ev.unit !== this.me && ev.source !== ev.unit && HARMS.has(ev.kind)) return { unit: ev.unit, ability: ev.ability, amount: 0 };
      return null;
    }
    if (ev.type === 'heal' && ev.target !== this.me) return { unit: ev.target, ability: ev.ability, amount: ev.amount };
    if (ev.type === 'shield' && ev.target !== this.me) return { unit: ev.target, ability: ev.ability, amount: ev.amount };
    if (ev.type === 'effect' && ev.unit !== this.me && !HARMS.has(ev.kind)) return { unit: ev.unit, ability: ev.ability, amount: 0 };
    return null;
  }
}

/** The lasting effects that harm whoever has them; the rest help. */
const HARMS: ReadonlySet<EffectKind> = new Set<EffectKind>(['slow', 'dot', 'mark', 'brittle']);
