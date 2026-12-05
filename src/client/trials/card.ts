// A trial's card: on the left of the screen while a hero's trial is played in the practice yard, in the place and
// the look of the guided match's card. The trial's name and its clock at the top, the four tasks in order with
// their keys, the one under way saying in full what to do and how far it has got, and the medals still in reach
// at the bottom. Before the first move it says that the clock waits for one.

import { type HudSize, type HudWidth, hudInset, hudScale } from '../hud/cues';
import type { Keys } from '../keys';
import '../guide/guide.css';
import './trials.css';
import { keyOf, medalHtml } from './marks';
import { MEDAL_NAMES, type Medal, type Trial, type TrialRun, showTime } from './trials';

/** Seconds a finished card stays up before it fades. */
export const TRIAL_LINGER = 9;

/** How far a task has got, in words: "2 of 3", "2 of 3 at once", "1,240 of 2,000". */
export const progressWords = (trial: Trial, step: number, progress: number): string => {
  const s = trial.steps[step];
  if (!s || s.kind === 'reach') return '';
  const n = (x: number): string => Math.floor(x).toLocaleString('en-US');
  if (s.amount !== undefined) return `${n(progress)} of ${n(s.amount)}`;
  const goal = s.count ?? 1;
  if (goal <= 1) return '';
  return s.within !== undefined && s.within <= 1 ? `${n(progress)} of ${goal} at once` : `${n(progress)} of ${goal}`;
};

export class TrialCard {
  readonly el: HTMLDivElement;
  private readonly list: HTMLOListElement;
  private readonly clock: HTMLElement;
  private readonly name: HTMLElement;
  private readonly medals: HTMLElement;
  private readonly end: HTMLElement;
  private lines: HTMLLIElement[] = [];
  private trial: Trial | null = null;
  private shown = false;
  /** Seconds left before a finished card goes, or -1 while it is not finished. */
  private leaving = -1;
  private fitFor = '';
  /** What was last drawn, so that a frame that changes nothing touches nothing. */
  private drawn = { step: -1, clock: '', progress: '', medal: '', waiting: false };

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'guide trial hidden';
    this.el.innerHTML = `
      <div class="g-head"><b class="tr-name"></b><span class="tr-clock"></span></div>
      <ol class="g-list"></ol>
      <p class="tr-wait">The clock starts when you move.</p>
      <div class="tr-medals"></div>
      <p class="g-end tr-end"></p>`;
    root.appendChild(this.el);
    this.list = this.el.querySelector('.g-list')!;
    this.clock = this.el.querySelector('.tr-clock')!;
    this.name = this.el.querySelector('.tr-name')!;
    this.medals = this.el.querySelector('.tr-medals')!;
    this.end = this.el.querySelector('.tr-end')!;
  }

  /** Puts up a fresh card for a trial, with the keys the player has. */
  start(trial: Trial, keys: Keys): void {
    this.trial = trial;
    this.name.textContent = trial.name;
    this.list.innerHTML = '';
    this.lines = trial.steps.map((step) => {
      const li = document.createElement('li');
      li.innerHTML = `<i class="g-box"></i><span class="g-label">${step.label}</span>${keyOf(keys, step.slot)}<p class="g-text">${step.text}</p><div class="tr-bar"><i></i><span></span></div>`;
      this.list.appendChild(li);
      return li;
    });
    this.medals.innerHTML = (['gold', 'silver', 'bronze'] as const)
      .map((m) => `<span class="tr-m" data-medal="${m}">${medalHtml(m)}<b>${MEDAL_NAMES[m]}</b><em>${m === 'bronze' ? 'Finish' : showTime(trial[m])}</em></span>`)
      .join('');
    this.leaving = -1;
    this.drawn = { step: -1, clock: '', progress: '', medal: '', waiting: false };
    this.el.classList.remove('finished', 'gold', 'silver', 'bronze');
    this.show();
  }

  /** Draws the run as it stands. Cheap to call every frame. */
  draw(run: TrialRun, waiting: boolean): void {
    if (!this.trial) return;
    const d = this.drawn;
    if (run.step !== d.step) {
      this.lines.forEach((li, i) => {
        li.classList.toggle('done', i < run.step);
        li.classList.toggle('now', i === run.step);
      });
      // A task just done pops gold, as the guide's do.
      const just = this.lines[run.step - 1];
      if (just && d.step >= 0) {
        just.classList.remove('just');
        void just.offsetWidth;
        just.classList.add('just');
      }
      d.step = run.step;
      d.progress = '';
    }
    const clock = showTime(run.time);
    if (clock !== d.clock) this.clock.textContent = d.clock = clock;
    if (waiting !== d.waiting) this.el.classList.toggle('waiting', (d.waiting = waiting));
    const li = this.lines[run.step];
    if (li) {
      const words = progressWords(this.trial, run.step, run.progress);
      if (words !== d.progress) {
        d.progress = words;
        li.classList.toggle('counted', words !== '');
        (li.querySelector('.tr-bar i') as HTMLElement).style.transform = `scaleX(${run.goal > 0 ? Math.min(1, run.progress / run.goal).toFixed(3) : 0})`;
        li.querySelector('.tr-bar span')!.textContent = words;
      }
    }
    // The medal still in reach is lit; those already out of reach are dimmed.
    const medal = run.done ? (run.medal ?? 'bronze') : run.time <= this.trial.gold ? 'gold' : run.time <= this.trial.silver ? 'silver' : 'bronze';
    if (medal !== d.medal) {
      d.medal = medal;
      const order = ['gold', 'silver', 'bronze'];
      for (const chip of this.medals.querySelectorAll<HTMLElement>('.tr-m')) {
        const at = order.indexOf(chip.dataset.medal!);
        chip.classList.toggle('lit', chip.dataset.medal === medal);
        chip.classList.toggle('gone', at < order.indexOf(medal));
      }
    }
  }

  /** The last task is done: the card says what it earned, and whether it beat the best, and fades after a while. */
  finish(medal: Medal, seconds: number, best: boolean): void {
    this.end.innerHTML = `${medalHtml(medal)}<span>${MEDAL_NAMES[medal]} in ${showTime(seconds)}${best ? '. A new best!' : ''}</span>`;
    this.el.classList.add('finished', medal);
    this.leaving = TRIAL_LINGER;
  }

  /** Shows the card during play, or hides it while the menu is up. */
  setShown(on: boolean): void {
    this.shown = on;
    this.show();
  }

  /**
   * Keeps the card within the middle of a very wide screen, and draws it at the display's size, as the rest of the
   * display is kept (hud.ts fit). Cheap each frame.
   */
  fit(width: number, height: number, hudWidth: HudWidth, hudSize: HudSize): void {
    const key = `${width}x${height}:${hudWidth}:${hudSize}`;
    if (key === this.fitFor) return;
    this.fitFor = key;
    const { size } = hudScale(width, height, hudSize, hudWidth);
    this.el.style.zoom = `${size}`;
    this.el.style.setProperty('--inset', `${(hudInset(width, height, hudWidth) / size).toFixed(2)}px`);
  }

  /** Counts down a finished card. True on the frame it has gone. */
  update(dt: number): boolean {
    if (this.leaving < 0 || !this.shown) return false;
    this.leaving -= dt;
    if (this.leaving > 0) return false;
    this.stop();
    return true;
  }

  /** Takes the card away. */
  stop(): void {
    this.trial = null;
    this.leaving = -1;
    this.show();
  }

  /** True while the card has a trial to show. */
  get on(): boolean {
    return this.trial !== null;
  }

  private show(): void {
    this.el.classList.toggle('hidden', !(this.trial && this.shown));
  }
}
