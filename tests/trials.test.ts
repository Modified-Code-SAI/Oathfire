// Hero trials (src/client/trials): every trial can be finished with the hero's own buttons in the practice yard,
// each task counts what it says and nothing else, and the medal times are fair: a run played here, with a sure
// aim and the walking between tasks timed at the hero's pace, finishes inside gold.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_DATA, HERO_IDS, type HeroId, TICK_RATE } from '../src/sim/data';
import { YARD } from '../src/sim/maps/yard';
import { initPhysics } from '../src/sim/physics';
import { BTN, type Unit } from '../src/sim/types';
import { type V3, v3 } from '../src/sim/vec';
import { TRIALS } from '../src/client/trials/heroTrials';
import { type Group, SPOTS, type Trial, TrialRun, groupsOf, medalFor, showTime } from '../src/client/trials/trials';
import { type Cmd, Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

/** A player with a sure aim playing a trial in the practice yard. */
class Expert {
  readonly m = new Match(YARD, true);
  readonly me: Unit;
  readonly run: TrialRun;
  /** Seconds spent walking between tasks, which the player is moved over rather than walked. */
  walked = 0;
  private readonly groups = new Map<number, Group[]>();

  constructor(readonly trial: Trial) {
    this.me = this.m.add(trial.hero, 0, 0, 19);
    this.m.ready();
    for (const u of this.m.sim.units) if (u.dummy) this.groups.set(u.id, groupsOf(u.dummy.spawn));
    this.run = new TrialRun(trial, { groupsOf: (id) => this.groups.get(id) ?? null }, this.me.id);
    if (trial.steps[0]?.ult) this.m.charge(this.me);
  }

  /** The dummies of a group still standing. */
  of(group: Group): Unit[] {
    return this.m.sim.units.filter((u) => u.alive && this.groups.get(u.id)?.includes(group));
  }

  /** Moves to a place, counting the time it would take to walk there. */
  go(x: number, z: number): void {
    this.walked += Math.hypot(x - this.me.pos.x, z - this.me.pos.z) / HERO_DATA[this.trial.hero].moveSpeed;
    this.m.place(this.me, x, z, this.me.pos.y + 0.02);
    this.m.run(0.1);
  }

  aim(at: Unit | V3): void {
    this.m.look(this.me, at);
  }

  /** Plays on with these keys down until the task under way is done or `seconds` have gone by. */
  hold(cmd: Cmd, seconds: number, aimAt?: () => Unit | V3 | undefined): boolean {
    const step = this.run.step;
    for (let i = 0; i < seconds * TICK_RATE && this.run.step === step; i++) {
      const at = aimAt?.();
      if (at) this.aim(at);
      this.tick(cmd);
    }
    return this.run.step !== step;
  }

  /** Presses keys for one moment, then plays on for `after` seconds or until the task is done. */
  tap(buttons: number, after = 0.5, cmd: Cmd = {}): boolean {
    const step = this.run.step;
    this.tick({ ...cmd, buttons });
    for (let i = 0; i < after * TICK_RATE && this.run.step === step; i++) this.tick(cmd);
    return this.run.step !== step;
  }

  /** Clicks once every `gap` seconds, aiming as it goes, until the task under way is done or `seconds` have gone by. */
  click(buttons: number, seconds: number, gap: number, aimAt?: () => Unit | V3 | undefined): boolean {
    const step = this.run.step;
    const every = Math.max(1, Math.round(gap * TICK_RATE));
    for (let i = 0; i < seconds * TICK_RATE && this.run.step === step; i++) {
      const at = aimAt?.();
      if (at) this.aim(at);
      this.tick(i % every === 0 ? { buttons } : {});
    }
    return this.run.step !== step;
  }

  /** Runs up the plank ramp onto the watch platform, from its foot. */
  climb(seconds = 8): boolean {
    return this.hold({ moveZ: 1 }, seconds, () => v3(SPOTS.deck.x, this.me.pos.y + 1.6, SPOTS.deck.z));
  }

  tick(cmd: Cmd = {}): void {
    const from = this.m.events.length;
    this.m.ticks(1, [[this.me, cmd]]);
    for (const ev of this.m.events.slice(from)) this.see(ev);
    this.run.tick(1 / TICK_RATE);
    this.after(this.run.stand({ ...this.me.pos, grounded: this.me.grounded }));
  }

  private see(ev: Parameters<TrialRun['see']>[0]): void {
    this.after(this.run.see(ev));
  }

  /** When each task was done, for the log. */
  readonly marks: string[] = [];

  private after(advanced: boolean): void {
    if (!advanced) return;
    this.marks.push(`${this.trial.steps[this.run.step - 1]!.label}@${this.run.time.toFixed(1)}`);
    if (this.run.current?.ult) this.m.charge(this.me);
  }

  /** The whole time, the walking included. */
  get time(): number {
    return this.run.time + this.walked;
  }
}

const near = (units: Unit[], from: V3): Unit | undefined =>
  [...units].sort((a, b) => Math.hypot(a.pos.x - from.x, a.pos.z - from.z) - Math.hypot(b.pos.x - from.x, b.pos.z - from.z))[0];

/** The middle of a group. */
const middle = (units: Unit[]): V3 => v3(units.reduce((s, u) => s + u.pos.x, 0) / units.length, 0, units.reduce((s, u) => s + u.pos.z, 0) / units.length);

/** Each hero's run, task by task. A task that is not done stops the run where it is, and the test says which. */
const PLAYS: Readonly<Record<HeroId, (e: Expert) => void>> = {
  warrior: (e) => {
    e.go(-4, 13);
    e.aim(e.of('pair')[0]!);
    e.tap(BTN.F, 1.5);
    const slow = () => e.of('slow')[0];
    e.go(8, 8);
    e.hold({ buttons: BTN.FIRE }, 12, () => { const s = slow(); return s ? v3(s.pos.x + 0.6, s.pos.y + 1.6, s.pos.z) : undefined; });
    e.go(-4, 12);
    e.hold({ buttons: BTN.FIRE }, 40, () => near(e.of('pair'), e.me.pos));
    const c = middle(e.of('cluster'));
    e.go(c.x + 6, c.z + 6);
    e.aim(v3(c.x, 0, c.z));
    e.tap(BTN.ULT, 0.2);
    e.tap(BTN.FIRE, 3);
  },
  templar: (e) => {
    e.go(0, 6);
    e.click(BTN.FIRE, 15, 0.3, () => e.of('tough')[0]);
    const c = middle(e.of('cluster'));
    e.go(c.x + 0.5, c.z + 0.5);
    e.tap(BTN.Q, 6);
    e.go(c.x + 2.2, c.z + 1.8);
    e.aim(v3(c.x, 1, c.z));
    e.tap(BTN.F, 1);
    e.go(10.5, 18);
    e.aim(e.of('friends')[1]!);
    e.tap(BTN.ULT, 2);
  },
  pyromancer: (e) => {
    const slow = () => e.of('slow')[0];
    e.go(8, 8);
    e.hold({ buttons: BTN.FIRE }, 12, () => { const s = slow(); return s ? v3(s.pos.x, s.pos.y + 0.5, s.pos.z) : undefined; });
    const c = middle(e.of('cluster'));
    e.go(c.x, c.z + 0.3);
    e.tap(BTN.Q, 1);
    e.go(c.x + 7, c.z + 7);
    e.aim(v3(c.x, 0, c.z));
    e.tap(BTN.ULT, 0.3);
    e.tap(BTN.FIRE, 5);
    e.go(c.x + 2.5, c.z + 2.5);
    e.hold({ buttons: BTN.ALT }, 30, () => near(e.of('cluster'), e.me.pos));
  },
  necromancer: (e) => {
    const cl = e.of('cluster');
    // Stand in line with two of them.
    const [a, b] = cl;
    const dx = b!.pos.x - a!.pos.x, dz = b!.pos.z - a!.pos.z, d = Math.hypot(dx, dz);
    e.go(a!.pos.x - (dx / d) * 6, a!.pos.z - (dz / d) * 6);
    e.hold({ buttons: BTN.FIRE }, 5, () => b);
    e.go(0, 6);
    e.aim(e.of('tough')[0]!);
    e.tap(BTN.Q, 12);
    e.hold({ buttons: BTN.ALT }, 20, () => e.of('tough')[0]);
    const c = middle(e.of('cluster'));
    e.go(c.x + 9, c.z);
    e.aim(v3(c.x, 1, c.z));
    e.tap(BTN.ULT, 15);
  },
  rogue: (e) => {
    const c = middle(e.of('cluster'));
    e.go(c.x + 5, c.z + 5);
    e.aim(v3(c.x, 1, c.z));
    e.tap(BTN.ALT, 1.5);
    e.go(17, -4);
    e.aim(v3(17, 4.8, -21));
    e.tap(BTN.F, 0.3);
    e.climb();
    e.hold({ buttons: BTN.FIRE }, 30, () => e.of('deck')[0]);
    e.go(0, -18);
    e.aim(e.of('far')[0]!);
    e.tap(BTN.ULT, 0.3);
    e.hold({ buttons: BTN.FIRE }, 5, () => e.of('far')[0]);
  },
  druid: (e) => {
    const cl = e.of('cluster');
    const c = middle(cl);
    e.go(c.x + 7, c.z);
    e.aim(v3(c.x - 1, 0, c.z));
    e.tap(BTN.Q, 2);
    e.go(17, -3);
    e.aim(v3(SPOTS.deck.x, 1.6, SPOTS.deck.z));
    e.tap(BTN.F, 0.2);
    e.climb();
    e.hold({ buttons: BTN.FIRE, moveZ: 0.3 }, 30, () => e.of('deck')[0]);
    const c2 = middle(e.of('cluster'));
    e.go(c2.x + 1.8, c2.z + 1.8);
    e.aim(v3(c2.x, 1, c2.z));
    e.tap(BTN.ULT, 0.8);
    e.hold({ buttons: BTN.FIRE }, 4, () => v3(c2.x, 1, c2.z));
  },
  cleric: (e) => {
    const friends = e.of('friends');
    const f = middle(friends);
    e.go(7, 17);
    e.aim(v3(f.x, 0, f.z));
    e.tap(BTN.Q, 3);
    e.hold({ buttons: BTN.ALT }, 20, () => [...e.of('friends')].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]);
    e.aim(e.of('struck')[0]!);
    e.tap(BTN.F, 1);
    e.aim(v3(f.x, 1, f.z));
    e.tap(BTN.ULT, 1);
  },
  shaman: (e) => {
    const f = middle(e.of('friends'));
    e.go(7, 17);
    e.aim(v3(f.x, 0, f.z));
    e.tap(BTN.ALT, 4);
    e.aim(v3(f.x + 0.8, 0, f.z - 1.2));
    e.tap(BTN.Q, 4);
    const cl = e.of('cluster');
    e.go(cl[0]!.pos.x + 7, cl[0]!.pos.z + 3);
    e.hold({ buttons: BTN.FIRE }, 5, () => cl[0]);
    const c = middle(e.of('cluster'));
    e.go(c.x + 6, c.z + 4);
    e.aim(v3(c.x, 0, c.z));
    e.tap(BTN.ULT, 8);
  },
};

describe('hero trials', () => {
  it('has a trial for every hero, each of four tasks with words for the card', () => {
    for (const hero of HERO_IDS) {
      const trial = TRIALS[hero];
      expect(trial.hero).toBe(hero);
      expect(trial.steps.length).toBe(4);
      for (const step of trial.steps) {
        expect(step.label.length).toBeLessThanOrEqual(22);
        expect(step.text.length).toBeGreaterThan(20);
        if (step.kind === 'reach') expect(step.spot).toBeDefined();
        else expect(step.group).toBeDefined();
      }
      expect(trial.gold).toBeGreaterThan(0);
      expect(trial.silver).toBeGreaterThan(trial.gold);
    }
  });

  it('puts every dummy of the yard in the group it stands in', () => {
    const count = (g: Group) => YARD.dummies.filter((d) => groupsOf(d).includes(g)).length;
    expect([count('pair'), count('tough'), count('cluster'), count('slow'), count('fast'), count('far'), count('deck'), count('arch'), count('friends'), count('struck')]).toEqual([2, 1, 3, 1, 1, 2, 1, 1, 3, 1]);
  });

  it('counts only what the task under way names, one blow once, and different dummies close together', () => {
    // Units 1 and 2 stand as the pair, 3 to 5 as the cluster, 9 is the hero.
    const groups = new Map<number, Group[]>([[1, ['foes', 'pair']], [2, ['foes', 'pair']], [3, ['foes', 'cluster']], [4, ['foes', 'cluster']], [5, ['foes', 'cluster']]]);
    const world = { groupsOf: (id: number) => groups.get(id) ?? null };
    const at = v3(0, 0, 0);
    const blow = (target: number, ability: string) => ({ type: 'damage', target, source: 9, amount: 100, absorbed: 0, pos: at, ability, killed: false }) as const;
    const run = new TrialRun(TRIALS.warrior, world, 9);
    expect([run.see(blow(1, 'hurledAxe')), run.see(blow(3, 'bullRush')), run.see(blow(9, 'bullRush'))]).toEqual([false, false, false]);
    expect(run.see(blow(2, 'bullRush'))).toBe(true);
    expect(run.current?.label).toBe('Axe the slow mover');
    // A defeat counts in its own group, whatever felled it.
    run.step = 2;
    expect(run.see({ type: 'death', unit: 3, pos: at, killer: 9 })).toBe(false);
    expect(run.see({ type: 'death', unit: 1, pos: at, killer: null })).toBe(true);

    const pyro = new TrialRun(TRIALS.pyromancer, world, 9);
    pyro.step = 1;
    const freeze = (unit: number) => ({ type: 'frozen', unit, duration: 2, ability: 'frostRing' }) as const;
    // Three frozen far apart in time are not three at once; the same one seen twice at a moment is one.
    pyro.see(freeze(3));
    pyro.see(freeze(3));
    expect(pyro.progress).toBe(1);
    pyro.tick(0.4);
    pyro.see(freeze(4));
    pyro.tick(0.4);
    expect(pyro.see(freeze(5))).toBe(false);
    expect(pyro.progress).toBe(2);
    pyro.tick(1);
    for (const unit of [3, 4]) pyro.see(freeze(unit));
    expect(pyro.see(freeze(5))).toBe(true);
    expect(pyro.current?.label).toBe('Cinderfall the three');
  });

  it('gives medals by time, and shows times as they are read', () => {
    const t = { gold: 30, silver: 45 };
    expect([medalFor(t, 29), medalFor(t, 30), medalFor(t, 44), medalFor(t, 200)]).toEqual(['gold', 'gold', 'silver', 'bronze']);
    expect(showTime(42.34)).toBe('42.3 s');
    expect(showTime(65.24)).toBe('1:05.2');
  });

  for (const hero of HERO_IDS) {
    it(`${hero}: can be played through with the hero's own buttons, inside the time for gold`, () => {
      const e = new Expert(TRIALS[hero]);
      PLAYS[hero](e);
      const left = e.run.current;
      expect(left, `${hero} stopped at "${left?.label}" with ${e.run.progress} of ${e.run.goal}, after ${e.marks.join(', ')}`).toBeNull();
      // Gold leaves a player a few seconds a task over this run to read, turn and miss, and no more than that.
      expect(e.time + 8).toBeLessThanOrEqual(TRIALS[hero].gold);
      expect(TRIALS[hero].gold).toBeLessThanOrEqual(e.time + 20);
    });
  }
});
