// The guide's card: the list of things to try in the guided first match, on the left of the screen during play.
// Each goal is a line with its key at the end; the one the card points to also says in full what to do. A
// line ticked off pops gold. Once all are done the card says so, lingers a while, and goes.

import { type HudSize, type HudWidth, hudInset, hudScale } from '../hud/cues';
import type { Goal, GoalId } from './guide';
import './guide.css';

/** Seconds the card stays up once every goal is done, before it fades away. */
export const LINGER = 7;

export class GuideCard {
  readonly el: HTMLDivElement;
  private readonly list: HTMLOListElement;
  private readonly count: HTMLElement;
  private readonly lines = new Map<GoalId, HTMLLIElement>();
  private goals: readonly Goal[] = [];
  /** True while there is a guide to show; the card is on screen only while it is, and play is going on. */
  private active = false;
  private shown = false;
  /** A goal the card points to ahead of its turn, while something is said under it: the ultimate once it is ready. */
  private pinned: GoalId | null = null;
  /** Seconds left before a finished card goes, or -1 while it is not finished. */
  private leaving = -1;
  private fitFor = '';

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'guide hidden';
    this.el.innerHTML = `
      <div class="g-head"><b>Your first match</b><span class="g-count"></span></div>
      <ol class="g-list"></ol>
      <p class="g-end">You know it all. Now win the match!</p>`;
    root.appendChild(this.el);
    this.list = this.el.querySelector('.g-list')!;
    this.count = this.el.querySelector('.g-count')!;
  }

  /** Puts up a fresh list. */
  start(goals: readonly Goal[]): void {
    this.goals = goals;
    this.lines.clear();
    this.list.innerHTML = '';
    for (const goal of goals) {
      const li = document.createElement('li');
      li.dataset.goal = goal.id;
      li.innerHTML = `<i class="g-box"></i><span class="g-label">${goal.label}</span>${goal.key ? `<kbd>${goal.key}</kbd>` : '<span></span>'}<p class="g-text">${goal.text}</p>`;
      li.classList.toggle('done', goal.done);
      this.list.appendChild(li);
      this.lines.set(goal.id, li);
    }
    this.active = true;
    this.pinned = null;
    this.leaving = -1;
    this.el.classList.remove('finished', 'gone');
    this.point();
    this.show();
  }

  /** Ticks off the goals just done, each with a pop, and points at the next. */
  ticked(ids: readonly GoalId[]): void {
    for (const id of ids) {
      const li = this.lines.get(id);
      if (!li) continue;
      li.classList.add('done');
      // Played again from the start, so a second tick in a row pops as well.
      li.classList.remove('just');
      void li.offsetWidth;
      li.classList.add('just');
    }
    this.point();
    if (this.goals.length > 0 && this.goals.every((g) => g.done) && this.leaving < 0) {
      this.leaving = LINGER;
      this.el.classList.add('finished');
    }
  }

  /**
   * Says something else under a goal's line in place of its usual words, and points the card at it ahead of its
   * turn; or puts its words back with null. Cheap to call every frame.
   */
  say(id: GoalId, text: string | null): void {
    const li = this.lines.get(id);
    const goal = this.goals.find((g) => g.id === id);
    if (!li || !goal) return;
    const pinned = text !== null && !goal.done;
    if (pinned === (this.pinned === id) && li.classList.contains('ready') === pinned) return;
    li.querySelector('.g-text')!.innerHTML = pinned ? text : goal.text;
    li.classList.toggle('ready', pinned);
    this.pinned = pinned ? id : this.pinned === id ? null : this.pinned;
    this.point();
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

  /** Counts down a finished card. True on the frame it has gone, for the guide to be put away. */
  update(dt: number): boolean {
    if (this.leaving < 0 || !this.shown) return false;
    this.leaving -= dt;
    if (this.leaving > 0) return false;
    this.stop();
    return true;
  }

  /** Takes the card away for good. */
  stop(): void {
    this.active = false;
    this.leaving = -1;
    this.show();
  }

  /** True while the card has a guide to show. */
  get on(): boolean {
    return this.active;
  }

  private point(): void {
    const pinned = this.goals.find((g) => g.id === this.pinned && !g.done);
    const next = pinned ?? this.goals.find((g) => !g.done);
    for (const [id, li] of this.lines) li.classList.toggle('now', id === next?.id);
    const done = this.goals.filter((g) => g.done).length;
    this.count.textContent = `${done} of ${this.goals.length}`;
  }

  private show(): void {
    this.el.classList.toggle('hidden', !(this.active && this.shown));
  }
}
