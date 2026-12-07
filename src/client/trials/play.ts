// A hero's trial as it is played in the practice yard: four tasks against the clock, with the hero's standard
// abilities. The run (trials.ts) is handed every event of the rules and where the hero stands; this fills the
// ultimate for a task that asks for it, and shows the card during play (card.ts) and the result at the end.

import { DT, type HeroId, STANDARD_BUILD } from '../../sim/data';
import type { InputCmd, SimEvent } from '../../sim/types';
import type { GameAudio } from '../audio/audio';
import type { Music } from '../audio/music';
import type { Builds } from '../builds/store';
import type { Hud } from '../hud/hud';
import type { Now } from '../match/now';
import type { SessionConfig, Sitting } from '../match/session';
import type { Menu } from '../menu/menu';
import type { Stage } from '../menu/stage';
import { type Settings, saveSettings } from '../settings';
import type { TrialCard } from './card';
import { TRIALS } from './heroTrials';
import { type Group, MEDAL_NAMES, TrialRun, groupsOf, medalFor, showTime } from './trials';
import type { TrialResult } from './view';

/** Seconds after an ultimate is spent on a task it did not finish before it is filled again, so a miss is not the end. */
const ULT_AGAIN = 5;
/** Seconds from the last task done to the result coming up. */
const RESULT_AFTER = 1.8;

/** A trial under way: its run, its hero, the sitting it is played in, and whether its clock has started. */
export interface TrialUnderWay {
  run: TrialRun;
  hero: HeroId;
  sitting: Sitting;
  started: boolean;
  /** When the ultimate was spent on a task that asks for it, on the run's clock, or null. */
  ultSpent: number | null;
}

/** What the trials need of the game around them. */
export interface TrialHost {
  readonly settings: Settings;
  readonly audio: Pick<GameAudio, 'start' | 'play'>;
  readonly music: Pick<Music, 'start'>;
  readonly menu: Pick<Menu, 'showBuilds' | 'setTrialOn' | 'trialResult' | 'go'>;
  readonly card: Pick<TrialCard, 'start' | 'stop' | 'draw' | 'finish' | 'fit' | 'update'>;
  readonly hud: Pick<Hud, 'herald'>;
  readonly stage: Pick<Stage, 'lineUp' | 'pose' | 'cheer'>;
  readonly builds: Pick<Builds, 'trialDone'>;
  /** The size of the picture, for the card to keep clear of the display. */
  readonly gfx: { readonly width: number; readonly height: number };
  /** What the menu has chosen to play. */
  chosen(): SessionConfig;
  /** Starts a practice yard for `config` with none of the player's yard controls on, and calls `then` once it stands. */
  beginPlain(config: SessionConfig, then: () => void): void;
  /** The menu's main button says what it now does. */
  showAction(): void;
  /** Into play. */
  go(): void;
  /** Back into the sitting under the menu. */
  resume(): void;
  /** Out of play, to the menu. */
  toMenu(): void;
}

export class TrialPlay {
  private trial: TrialUnderWay | null = null;
  /** A finished trial's result, waiting to come up, and the seconds left until it does. */
  private owed: { result: TrialResult; sitting: Sitting; in: number } | null = null;

  constructor(
    private readonly now: Now,
    private readonly host: TrialHost,
  ) {}

  /** The trial under way, or null. */
  get current(): TrialUnderWay | null {
    return this.trial;
  }

  /** The trial under way in the sitting being played, or null. */
  get here(): TrialUnderWay | null {
    return this.trial && this.trial.sitting === this.now.session ? this.trial : null;
  }

  /** The menu's buttons for a trial: start it, run it again, go on with it, or back to the list. */
  asked(what: 'start' | 'again' | 'stay' | 'list', id: HeroId): void {
    if (what === 'start' || what === 'again') return this.start(id);
    if (what === 'stay') return this.host.resume();
    this.host.menu.go('trials');
  }

  /** Starts a hero's trial: a fresh practice yard, the hero with their standard abilities, and the card up. */
  private start(id: HeroId): void {
    const { host, now } = this;
    host.audio.start();
    host.music.start();
    host.settings.mode = 'practice';
    host.settings.hero = id;
    saveSettings(host.settings);
    host.menu.showBuilds();
    const config: SessionConfig = { ...host.chosen(), mode: 'practice', hero: id, build: { ...STANDARD_BUILD }, room: '', team: null };
    host.beginPlain(config, () => {
      const groups = new Map<number, Group[]>();
      for (const u of now.sim.units) if (u.dummy) groups.set(u.id, groupsOf(u.dummy.spawn));
      const run = new TrialRun(TRIALS[id], { groupsOf: (unit) => groups.get(unit) ?? null }, now.hero.id);
      this.trial = { run, hero: id, sitting: now.session, started: false, ultSpent: null };
      if (run.current?.ult) now.heroState.ult = 100;
      host.card.start(TRIALS[id], host.settings.keys);
      host.card.draw(run, true);
      host.menu.setTrialOn(id);
      host.showAction();
      host.go();
    });
  }

  /** Puts away the trial under way, its card and any result still to come. */
  private drop(): void {
    this.trial = null;
    this.owed = null;
    this.host.card.stop();
    this.host.menu.setTrialOn(null);
  }

  /** A new sitting is taken up. A trial goes with the sitting it was played in. */
  sittingChanges(next: Sitting): void {
    if (this.trial && this.trial.sitting !== next) this.drop();
  }

  /** Each tick of the rules: what the player did toward the task under way. The clock starts at their first move. */
  stepped(cmd: InputCmd, events: readonly SimEvent[]): void {
    const t = this.here;
    const { running, hero, heroState } = this.now;
    if (!t || !running || t.run.done) return;
    if (!t.started && (cmd.moveX !== 0 || cmd.moveZ !== 0 || cmd.buttons !== 0)) t.started = true;
    if (!t.started) return;
    const step = t.run.step;
    t.run.tick(DT);
    for (const ev of events) t.run.see(ev);
    t.run.stand({ x: hero.pos.x, y: hero.pos.y, z: hero.pos.z, grounded: hero.grounded });
    if (t.run.step !== step) {
      if (t.run.done) return this.finish(t);
      this.host.audio.play('ui.tick');
      if (t.run.current?.ult) heroState.ult = 100;
      t.ultSpent = null;
    }
    // An ultimate spent without finishing its task comes back a few seconds later.
    if (t.run.current?.ult && hero.alive && heroState.ult < 100) {
      t.ultSpent ??= t.run.time;
      if (t.run.time - t.ultSpent > ULT_AGAIN) {
        heroState.ult = 100;
        t.ultSpent = null;
      }
    } else t.ultSpent = null;
  }

  /** The last task is done: the time is kept if it is the best, the card says what it earned, and the result follows. */
  private finish(t: TrialUnderWay): void {
    const { host } = this;
    const seconds = t.run.time;
    const medal = t.run.medal ?? 'bronze';
    const { before, best } = host.builds.trialDone(t.hero, seconds);
    host.audio.play('ui.done');
    host.card.draw(t.run, false);
    host.card.finish(medal, seconds, best && before !== undefined);
    host.hud.herald(MEDAL_NAMES[medal], `${TRIALS[t.hero].name} in ${showTime(seconds)}`, 'friend');
    host.menu.setTrialOn(null);
    this.trial = null;
    this.owed = { result: { hero: t.hero, body: this.now.session.config.body, seconds, splits: [...t.run.splits], before, best }, sitting: t.sitting, in: RESULT_AFTER };
  }

  /** Each frame: the card drawn as the run stands, and a finished trial's result put up once its moment has passed. */
  watch(dt: number): void {
    const { host } = this;
    const t = this.here;
    if (t) host.card.draw(t.run, !t.started);
    host.card.fit(host.gfx.width, host.gfx.height, host.settings.hudWidth, host.settings.hudSize);
    host.card.update(dt);
    if (!this.owed) return;
    if (this.owed.sitting !== this.now.session) {
      this.owed = null;
      return;
    }
    if (!this.now.running) return;
    this.owed.in -= dt;
    if (this.owed.in > 0) return;
    const { result } = this.owed;
    this.owed = null;
    host.menu.trialResult(result);
    // The hero stands behind the result: for a gold, striking their victory pose, and for a silver, cheering.
    const medal = medalFor(TRIALS[result.hero], result.seconds);
    host.stage.lineUp(null);
    if (medal === 'gold') host.stage.pose();
    else if (medal === 'silver') host.stage.cheer();
    host.toMenu();
  }
}
