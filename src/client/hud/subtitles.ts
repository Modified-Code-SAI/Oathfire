// Subtitles: what heroes say, written low in the middle of the screen as they say it. Each line carries the
// speaker's name in their side's colour (the player's own in gold, friends in blue, enemies in the enemy's
// colour), so an enemy's ultimate call reads as a warning even with the sound down. A line shows from the
// moment it is heard until a little after it ends; at most three are shown, the oldest giving way.
//
// Team calls are left out: the calls list (calls/view.ts) already writes each one with the caller's name.
//
// The match announcer's lines are written too, under the name "Announcer" in plain parchment.
//
// The lines come from the game's sound (audio.ts `onSaid` and `onAnnounced`), so only what the player actually
// hears is written.

import './subtitles.css';
import { heroName } from '../../sim/data';
import type { SaidLine } from '../audio/audio';
import { isCallLine } from '../audio/voices';
import type { SubtitleSize } from '../settings';

export const SUBTITLE = {
  /** The most lines on the screen at once. */
  lines: 3,
  /** Seconds a line stays after it has been said, and the least it is shown for. */
  linger: 1.2,
  least: 2.4,
  /** Seconds it takes to fade away. */
  fade: 0.35,
};

/** Makes a piece of text safe to put inside markup. */
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A line as it is written: the speaker's first name, then the words. */
export const subtitleHtml = (line: Pick<SaidLine, 'hero' | 'body' | 'text' | 'side'>): string =>
  `<p class="sub ${line.side}"><b>${esc(heroName(line.hero, line.body).split(' ')[0]!)}</b><span>${esc(line.text)}</span></p>`;

/** The announcer's line as it is written. */
export const announcerHtml = (text: string): string => `<p class="sub announcer"><b>Announcer</b><span>${esc(text)}</span></p>`;

/** Whether a line is written at all: calls are written elsewhere, and nothing is with subtitles off. */
export const subtitled = (line: Pick<SaidLine, 'kind'>, size: SubtitleSize): boolean => size !== 'off' && !isCallLine(line.kind);

export class Subtitles {
  private readonly root: HTMLElement;
  private readonly shown: HTMLElement[] = [];
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(hud: HTMLElement, private size: SubtitleSize) {
    hud.insertAdjacentHTML('beforeend', '<div class="subs" aria-live="polite"></div>');
    this.root = hud.querySelector(':scope > .subs')!;
    this.setSize(size);
  }

  setSize(size: SubtitleSize): void {
    this.size = size;
    this.root.dataset.size = size;
    if (size === 'off') this.clear();
  }

  /** Writes a line heard just now, from the moment it starts. */
  add(line: SaidLine): void {
    if (!subtitled(line, this.size)) return;
    this.show(subtitleHtml(line), line.delay, line.duration);
  }

  /** Writes a line the announcer says, from now. */
  announce(text: string, duration: number): void {
    if (this.size === 'off') return;
    this.show(announcerHtml(text), 0, duration);
  }

  private show(html: string, delay: number, duration: number): void {
    const after = (seconds: number, fn: () => void): void => {
      const t = setTimeout(() => {
        this.timers.delete(t);
        fn();
      }, Math.max(0, seconds * 1000));
      this.timers.add(t);
    };
    after(delay, () => {
      this.root.insertAdjacentHTML('beforeend', html);
      const el = this.root.lastElementChild as HTMLElement;
      this.shown.push(el);
      while (this.shown.length > SUBTITLE.lines) this.shown.shift()!.remove();
      after(Math.max(SUBTITLE.least, duration + SUBTITLE.linger), () => {
        el.classList.add('going');
        after(SUBTITLE.fade, () => {
          el.remove();
          const i = this.shown.indexOf(el);
          if (i >= 0) this.shown.splice(i, 1);
        });
      });
    });
  }

  /** Takes every line away at once, as a match ends. */
  clear(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const el of this.shown) el.remove();
    this.shown.length = 0;
  }
}
