// When replays are shown, and of what: the few seconds before the player fell, seen over the shoulder of
// whoever brought them down, a moment after they fall; and the moment of the match, at its end, before the
// summary. Ties the recording (tape.ts), the judging of play (moments.ts), the showing (theatre.ts) and the
// words over it (overlay.ts) to the game.

import type * as THREE from 'three';
import { TICK_RATE, ticks } from '../../sim/data';
import type { ObjectiveView } from '../../sim/modes';
import type { SimEvent } from '../../sim/types';
import type { Sitting } from '../match/session';
import type { WorldView } from '../world';
import { type Credit, Judge, MOMENTS, type Moment, momentWords } from './moments';
import { type Billed, ReplayOverlay } from './overlay';
import { type Clip, type Cutting, Frames, Tape } from './tape';
import { Theatre, type TheatreHost } from './theatre';

export const REPLAYS = {
  /** Seconds after the player falls before the replay of it starts: long enough to feel the fall itself. */
  delay: 0.9,
  /** Seconds of play shown before the fall, and after it. */
  before: 2.8,
  after: 0.7,
  /** Seconds after the end of a match before its moment is shown. */
  highlightDelay: 1.6,
} as const;

/** Frames of room for the longest moment of the match, and for a defeat. */
const MOMENT_ROOM = Math.ceil((MOMENTS.longest + MOMENTS.lead + MOMENTS.tail) * TICK_RATE) + 2;
const DEFEAT_ROOM = Math.ceil((REPLAYS.before + REPLAYS.after) * TICK_RATE) + 2;

type Wait =
  | { kind: 'defeat'; in: number; fell: number; follow: number; hero: number; victim: number; who: Billed; ability: string | null }
  | { kind: 'highlight'; in: number; moment: Moment; clip: Clip; done: () => void };

export class Replays {
  readonly tape = new Tape();
  readonly judge = new Judge(TICK_RATE);
  readonly theatre: Theatre;
  private readonly overlay: ReplayOverlay;
  private sitting: Sitting | null = null;
  /** The best moment so far, with the stretch of play it was. */
  private best: { moment: Moment; clip: Clip } | null = null;
  /** A better moment whose stretch is being cut, and the stretch before a fall. */
  private cutting: { moment: Moment; cut: Cutting } | null = null;
  private fall: Cutting | null = null;
  /**
   * Room for the stretches cut, made once so that no tick of play pays to make it: two for moments (the best,
   * and the one that may beat it) and one for a defeat.
   */
  private readonly rooms = [new Frames(MOMENT_ROOM), new Frames(MOMENT_ROOM)];
  private readonly defeatRoom = new Frames(DEFEAT_ROOM);
  private wait: Wait | null = null;
  /** True while recording: in a match, never in the practice yard. */
  private recording = false;
  /** True while the match's play is judged: not once it is over. */
  private judging = false;

  constructor(
    host: TheatreHost,
    ui: HTMLElement,
    /** Whether the player wants replays, read each time one might start. */
    private readonly wanted: () => boolean,
    /** The key that skips a replay, as the player has it. */
    private readonly skipKey: () => string,
    /** What skipping the replay of a fall goes on to: a team mate to watch, or just the player's own view. */
    private readonly skipWord: () => string = () => 'Skip',
  ) {
    this.theatre = new Theatre(host);
    this.overlay = new ReplayOverlay(ui);
  }

  /** True while a replay holds the screen. */
  get showing(): boolean {
    return this.theatre.playing;
  }

  /** True while a replay is on screen or about to be. */
  get busy(): boolean {
    return this.theatre.state !== 'idle' || this.wait !== null;
  }

  /** The moment of the match so far, for the play-test robot. */
  get moment(): Moment | null {
    return this.best?.moment ?? null;
  }

  /** Takes up a new sitting of play. */
  begin(sitting: Sitting): void {
    this.stop();
    this.sitting = sitting;
    this.recording = sitting.mode !== 'practice';
    this.tape.reset();
    this.newMatch();
  }

  /** A new match began in the same online room: its moments are its own. */
  newMatch(): void {
    this.stop();
    this.judge.reset();
    this.best = null;
    if (this.cutting) this.tape.drop(this.cutting.cut);
    this.cutting = null;
    this.judging = true;
  }

  /** Keeps one tick of the match: called for every tick the rules run here, or once a frame online. */
  record(world: WorldView, events: readonly SimEvent[], objective: ObjectiveView | null): void {
    const sitting = this.sitting;
    if (!this.recording || !sitting) return;
    this.tape.take(world, events, objective, sitting);
    if (this.judging) {
      const better = this.judge.see(events, world.tick, (id) => this.credit(id), (id) => sitting.seatOf(id) !== undefined);
      // The newest is the best; cutting its stretch starts now, while all of it is still kept.
      const moment = better.at(-1);
      if (moment) this.keep(moment);
    }
    if (this.cutting?.cut.done) this.settle();
  }

  private credit(unit: number | null): Credit | undefined {
    const sitting = this.sitting;
    const seat = sitting?.creditTo(unit);
    return seat ? { seat: seat.index, team: seat.team, unit: seat.unit.id, mine: seat === sitting!.me } : undefined;
  }

  /** Starts cutting the stretch of a better moment, into the room the best so far is not in. */
  private keep(moment: Moment): void {
    if (this.cutting) this.tape.drop(this.cutting.cut);
    const room = this.rooms[0] === this.best?.clip.frames ? this.rooms[1]! : this.rooms[0]!;
    this.cutting = { moment, cut: this.tape.begin(moment.from, moment.to, room) };
  }

  /** A better moment's stretch is cut: it is the best so far. */
  private settle(): void {
    const c = this.cutting;
    this.cutting = null;
    if (!c) return;
    this.tape.finish(c.cut);
    const clip = c.cut.clip;
    if (clip.length > 0 && clip.cast.has(c.moment.unit)) this.best = { moment: c.moment, clip };
  }

  /**
   * The player has fallen. Unless they brought themselves down, the moments before are shown again shortly,
   * over the shoulder of the one who did it.
   */
  fallen(death: Extract<SimEvent, { type: 'death' }>, ability: string | null): void {
    const sitting = this.sitting;
    if (!this.recording || !sitting || !this.wanted() || death.killer === null) return;
    const by = sitting.creditTo(death.killer);
    if (!by || by === sitting.me || by.team === sitting.me.team) return;
    this.stop();
    const fell = this.tape.tick;
    this.fall = this.tape.begin(fell - ticks(REPLAYS.before), fell + ticks(REPLAYS.after), this.defeatRoom);
    this.wait = {
      kind: 'defeat',
      in: REPLAYS.delay,
      fell,
      // Whatever struck the blow is followed: a skeleton, if a skeleton struck it, or else the hero it belongs to.
      follow: death.killer,
      hero: by.unit.id,
      victim: death.unit,
      who: { name: by.name, hero: by.hero, body: by.body, side: 'foe', card: by.card ?? null },
      ability,
    };
  }

  /**
   * The match is over. If it had a moment worth showing, it is shown, and `done` is called after; otherwise
   * `done` is called at once. Returns true if a moment is to be shown.
   */
  matchOver(done: () => void): boolean {
    this.stop();
    if (this.recording && this.judging) {
      this.judging = false;
      // The play is over, so the last of the cutting can be done at once.
      const last = this.judge.close();
      if (last) this.keep(last);
      this.settle();
    }
    const best = this.best;
    if (!best || !this.wanted() || !this.sitting) {
      done();
      return false;
    }
    this.wait = { kind: 'highlight', in: REPLAYS.highlightDelay, moment: best.moment, clip: best.clip, done };
    return true;
  }

  /** Stops any replay, on screen or waiting. A moment of the match being shown says it is done. */
  stop(): void {
    const w = this.wait;
    this.wait = null;
    if (this.fall) this.tape.drop(this.fall);
    this.fall = null;
    if (w?.kind === 'highlight') w.done();
    this.theatre.stop();
    this.overlay.hide();
  }

  /** The player asked to skip what is on screen. */
  skip(): void {
    if (this.busy) this.stop();
  }

  /** Optional callback fired when a POTG highlight splash intro card begins (e.g. for audio sting). */
  onHighlightSplash: (() => void) | null = null;

  /**
   * Runs one drawn frame: starts a replay whose time has come, and draws the one on screen. Returns true while a
   * replay holds the screen, after it has put the camera where it looks from.
   */
  frame(dt: number, time: number, camera: THREE.PerspectiveCamera, viewportHeight: number): boolean {
    const w = this.wait;
    if (w) {
      w.in -= dt;
      if (w.in <= 0) {
        this.wait = null;
        if (w.kind === 'defeat') this.showDefeat(w);
        else this.showMoment(w);
      }
    }
    if (!this.theatre.playing) return false;
    const on = this.theatre.update(dt, time, camera, viewportHeight);
    if (on) this.overlay.progress(this.theatre.progress, this.theatre.shownFor, this.theatre.slowAmount);
    return on;
  }

  private showDefeat(w: Extract<Wait, { kind: 'defeat' }>): void {
    const cut = this.fall;
    this.fall = null;
    if (!cut) return;
    this.tape.finish(cut);
    const clip = cut.clip;
    const follow = clip.cast.has(w.follow) ? w.follow : w.hero;
    if (clip.length === 0 || !clip.cast.has(follow)) return;
    this.play(clip, follow, w.fell, w.victim, 'defeat', () => this.overlay.show({ kind: 'defeat', who: w.who, ability: w.ability, skip: this.skipKey(), skipWord: this.skipWord() }));
  }

  private showMoment(w: Extract<Wait, { kind: 'highlight' }>): void {
    const sitting = this.sitting!;
    const m = w.moment;
    const who = w.clip.who.get(m.unit);
    if (!who) return w.done();
    const side: Billed['side'] = m.mine ? 'own' : who.team === sitting.me.team ? 'friend' : 'foe';
    this.play(
      w.clip, m.unit, m.peak, m.victim, 'highlight',
      () => {
        this.overlay.show({ kind: 'highlight', who: { name: who.name, hero: who.hero, body: who.body, side }, words: momentWords(m), skip: this.skipKey() });
        this.onHighlightSplash?.();
      },
      w.done,
    );
  }

  private play(clip: Clip, follow: number, focus: number, victim: number | null, kind: 'defeat' | 'highlight', bill: () => void, done?: () => void): void {
    const sitting = this.sitting!;
    // Seen through the eyes of the one followed: their side are the friends, and the player's own may be the foe.
    const team = clip.cast.get(follow)?.team ?? sitting.me.team;
    const shown = this.theatre.load({ kind, clip, map: sitting.map, collision: sitting.world.collision, follow, team, focus, victim });
    // Told once, however it ends: played through, skipped, or cut short by a return to play.
    this.theatre.onEnd = () => {
      this.overlay.hide();
      done?.();
    };
    void shown.then(() => {
      // Skipped, or overtaken by something else, while the bodies were made.
      if (this.theatre.state !== 'loading' || this.sitting !== sitting) return;
      this.theatre.start();
      bill();
    });
  }
}
