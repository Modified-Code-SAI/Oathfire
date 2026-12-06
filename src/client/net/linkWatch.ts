// Telling a player online when their connection is the trouble. A player whose screen freezes for a moment, whose
// shots seem to land late, or whose hero is pulled back, cannot tell a poor link from a poor game. A small warning
// in the corner says which it is while it lasts: the server has gone quiet, the link keeps hiccuping, or the round
// trip is long. It says nothing on a sound link, and it does not flicker on and off with every blip.

/** When each warning is given. Times in milliseconds. */
export const LINK_WATCH = {
  /** No word from the server for this long, and everyone else has stopped moving on screen. */
  stallMs: 400,
  /** A gap this long is a hiccup: others on screen catch up with a jump once it ends. */
  hiccupMs: 250,
  /** Hiccups counted over this long. */
  windowMs: 10_000,
  /** This many hiccups in the window, and the link is unsteady. */
  hiccups: 3,
  /** Or this many times in the window the server said inputs came too late to use, each a small pull back. */
  lateReports: 6,
  /** A round trip this long is told, until it is back under `slowClearMs`. */
  slowMs: 150,
  slowClearMs: 120,
  /** A warning stays this long after the trouble has passed, so that it can be read and does not flicker. */
  holdMs: 2500,
} as const;

/** What is wrong with the link, worst first. */
export type LinkTrouble = 'stalled' | 'unsteady' | 'slow';

/** What the game knows of its link, each frame. */
export interface LinkReading {
  /**
   * The shortest of the last few round trips to the server, in milliseconds, or 0 before one is known. A ping held
   * up behind a hiccup is long for the hiccup's sake, not the distance's, and hiccups are told as such.
   */
  pingLowMs: number;
  /** Milliseconds since the server last said anything. */
  quietMs: number;
  /** How many times the server has said inputs came too late to use, since the match began. */
  lateInputs: number;
}

export interface LinkWarning {
  trouble: LinkTrouble;
  /** What the corner says, in a few plain words. */
  text: string;
}

const TEXT: Record<LinkTrouble, string> = {
  stalled: 'Connection stalled',
  unsteady: 'Unsteady connection',
  slow: 'High ping',
};

/** Watches the link from frame to frame and says what, if anything, is worth telling the player. */
export class LinkWatch {
  /** When each recent hiccup happened. */
  private readonly hiccups: number[] = [];
  /** When each recent report of late inputs came. */
  private readonly lates: number[] = [];
  private gap = false;
  private slow = false;
  private lateSeen = -1;
  /** The warning shown, and until when it stays without fresh cause. */
  private shown: LinkTrouble | null = null;
  private until = -Infinity;

  constructor(private readonly settings: { [K in keyof typeof LINK_WATCH]: number } = LINK_WATCH) {}

  /** What to show now, or null for nothing. `now` is in milliseconds. */
  read(now: number, link: LinkReading): LinkWarning | null {
    const w = this.settings;
    if (this.lateSeen < 0) this.lateSeen = link.lateInputs;
    if (link.lateInputs > this.lateSeen) {
      this.lates.push(now);
      this.lateSeen = link.lateInputs;
    }
    const gap = link.quietMs > w.hiccupMs;
    if (gap && !this.gap) this.hiccups.push(now);
    this.gap = gap;
    for (const list of [this.hiccups, this.lates]) while (list.length > 0 && list[0]! < now - w.windowMs) list.shift();
    if (link.pingLowMs > 0) this.slow = link.pingLowMs > (this.slow ? w.slowClearMs : w.slowMs);

    const unsteady = this.hiccups.length >= w.hiccups || this.lates.length >= w.lateReports;
    const trouble: LinkTrouble | null = link.quietMs > w.stallMs ? 'stalled' : unsteady ? 'unsteady' : this.slow ? 'slow' : null;
    // The trouble there is now is told at once. Once it passes, what was told stays a moment longer.
    if (trouble !== null) {
      this.shown = trouble;
      this.until = now + w.holdMs;
    } else if (now >= this.until) this.shown = null;
    if (this.shown === null) return null;
    const text = this.shown === 'slow' && link.pingLowMs > 0 ? `${TEXT.slow} · ${Math.round(link.pingLowMs)} ms` : TEXT[this.shown];
    return { trouble: this.shown, text };
  }
}
