// The guide's card: the list of things to try in the guided first match, on the left of the screen during play.
// Each goal is a line with its key at the end; the one the card points to also says in full what to do. A
// line ticked off pops gold. Once all are done the card says so, lingers a while, and goes.

import { SideCard } from '../hud/sideCard';
import type { Goal, GoalId } from './guide';
import './guide.css';

/** Seconds the card stays up once every goal is done, before it fades away. */
const LINGER = 7;

export class GuideCard extends SideCard {
  private readonly list: HTMLOListElement;
  private readonly count: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly tipEl: HTMLElement;
  private readonly lines = new Map<GoalId, HTMLLIElement>();
  private goals: readonly Goal[] = [];
  /** True while there is a guide to show; the card is on screen only while it is, and play is going on. */
  private active = false;
  /** A goal the card points to ahead of its turn, while something is said under it: the ultimate once it is ready. */
  private pinned: GoalId | null = null;
  private lastTip: string | null = null;

  constructor(root: HTMLElement) {
    super(
      root,
      'guide',
      `
      <div class="g-head"><b>Your first match</b><span class="g-count"></span></div>
      <div class="g-bar" aria-hidden="true"><i class="g-fill"></i></div>
      <ol class="g-list"></ol>
      <p class="g-tip" hidden></p>
      <p class="g-end">You know it all. Now win the match!</p>`,
    );
    this.list = this.el.querySelector('.g-list')!;
    this.count = this.el.querySelector('.g-count')!;
    this.fill = this.el.querySelector('.g-fill')!;
    this.tipEl = this.el.querySelector('.g-tip')!;
  }

  /** Puts up a fresh list. */
  start(goals: readonly Goal[]): void {
    this.goals = goals;
    this.lines.clear();
    this.list.innerHTML = '';
    for (const goal of goals) {
      const li = document.createElement('li');
      li.dataset.goal = goal.id;
      li.innerHTML = `<span class="g-burst" aria-hidden="true"></span><i class="g-box"></i><span class="g-label">${goal.label}</span>${goal.key ? `<kbd>${goal.key}</kbd>` : '<span></span>'}<p class="g-text">${goal.text}</p>`;
      li.classList.toggle('done', goal.done);
      this.list.appendChild(li);
      this.lines.set(goal.id, li);
    }
    this.active = true;
    this.pinned = null;
    this.leaving = -1;
    this.tip(null);
    this.el.classList.remove('finished', 'gone', 'g-flash');
    this.point();
    this.show();
  }

  /** Ticks off the goals just done, each with a tactile gold burst, and points at the next. */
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
    if (ids.length > 0) {
      this.el.classList.remove('g-flash');
      void this.el.offsetWidth;
      this.el.classList.add('g-flash');
    }
    this.point();
    if (this.goals.length > 0 && this.goals.every((g) => g.done) && this.leaving < 0) {
      this.tip(null);
      this.leaving = LINGER;
      this.el.classList.add('finished');
    }
  }

  /** Shows or hides a gentle footer tip (e.g., Over-the-Shoulder camera toggle hint). Cheap to call every frame. */
  tip(html: string | null): void {
    if (html === this.lastTip) return;
    this.lastTip = html;
    if (html === null) {
      this.tipEl.hidden = true;
      this.tipEl.classList.remove('show');
      this.tipEl.innerHTML = '';
    } else {
      this.tipEl.innerHTML = html;
      this.tipEl.hidden = false;
      this.tipEl.classList.add('show');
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

  /** Takes the card away for good. */
  stop(): void {
    this.active = false;
    this.leaving = -1;
    this.tip(null);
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
    this.fill.style.width = `${this.goals.length > 0 ? Math.round((done / this.goals.length) * 100) : 0}%`;
  }
}
