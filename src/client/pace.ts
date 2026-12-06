// How often the game is drawn while a menu is over it.
//
// The browser asks for a new picture every time the screen refreshes: 60 times a second on most screens, 120, 144
// or 240 on fast ones. In play every one of them counts. With the menu up nothing is being played: the title, the
// pages, the pause, the summary and the loading screen show the world behind them, turning slowly or held still.
// Each was drawn all the same: on a 240 Hz screen at 5120 by 1440, where a frame takes a laptop's graphics card about
// 4 ms, that is nearly all of its time, fans and all, for a picture nobody could tell from one drawn 60 times a second.
//
// So with a menu up, only some refreshes are drawn, as many apart as still leave 55 frames a second or more: every
// one on a screen of up to about 110 Hz, every second at 120 or 144 Hz, every third at 165 or 180 Hz, every fourth
// at 240 Hz. Each drawn frame is the same number of refreshes after the one before, so the picture moves on evenly,
// at 55 to about 80 frames a second whatever the screen. Play itself is never held back.

/** The fewest frames a second the menus are drawn at, before more refreshes are skipped. */
export const MENU_FPS = 55;
/** How many of the last gaps between refreshes the screen's rate is judged from. */
const SAMPLES = 21;
const byValue = (a: number, b: number): number => a - b;

export class MenuPacer {
  /** The time from one refresh of the screen to the next, in milliseconds, judged from the last few. */
  refresh = 1000 / 60;
  /** Refreshes from one drawn frame to the next while a menu is up: 1 draws them all. */
  every = 1;
  /** The last gaps between the browser's calls, oldest first. */
  private readonly gaps: number[] = [];
  private readonly sorted: number[] = [];
  /** True once `every` was chosen from the screen's own refreshes, rather than from the guess made before any came. */
  private judged = false;
  private lastCall = -1;
  private lastDrawn = -Infinity;

  /**
   * Called with the browser's time at every refresh. Returns true if this one is to be drawn: always while `paced`
   * is false (in play), and with a menu up once enough refreshes have gone by. A refresh that comes late is drawn
   * all the same, half a refresh being allowed either way for the browser's uneven clock.
   */
  due(now: number, paced: boolean): boolean {
    if (this.lastCall >= 0) {
      const gap = now - this.lastCall;
      // A stall, or a tab coming back from hiding, says nothing about the screen.
      if (gap > 0 && gap < 250) {
        this.gaps.push(gap);
        if (this.gaps.length > SAMPLES) this.gaps.shift();
        this.judge();
      }
    }
    this.lastCall = now;
    if (paced && now - this.lastDrawn < (this.every - 0.5) * this.refresh) return false;
    this.lastDrawn = now;
    return true;
  }

  /**
   * The screen's refresh, as the middle one of the last few gaps (so a slow frame now and then does not count), and
   * how many refreshes apart to draw for it. A screen right on a boundary (165 Hz is three times 55) is judged a
   * hair faster or slower from one moment to the next by the browser's uneven clock, so near one the choice already
   * made is kept: it would otherwise flip back and forth, and the picture's pace with it.
   */
  private judge(): void {
    if (this.gaps.length < 3) return;
    const sorted = this.sorted;
    sorted.length = 0;
    for (const gap of this.gaps) sorted.push(gap);
    sorted.sort(byValue);
    this.refresh = sorted[sorted.length >> 1]!;
    const ratio = 1000 / this.refresh / MENU_FPS;
    const fits = Math.max(1, Math.floor(ratio));
    if (this.judged && Math.abs(fits - this.every) === 1 && Math.abs(ratio / Math.round(ratio) - 1) < 0.08) return;
    this.every = fits;
    this.judged = true;
  }
}
