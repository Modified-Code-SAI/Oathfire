// The picture quality stepping down by itself.
//
// Until a player chooses a picture quality themselves, the game watches how many frames a second it is drawing in
// play, and where they come slowly for a few seconds on end it takes one step down: Ultra to High, High to Medium,
// Medium to Low, and from Low to Lowest, which draws half the dots and stretches them over the screen.
//
// The last step is taken less readily than the others. The steps above it cost nothing a player would miss in a
// fight, so they are taken as soon as play is less than smooth. Lowest is a softer picture, so it is taken only
// where Low is truly struggling: well under 30 frames a second, which is also under a screen or a browser that
// holds the game to 30, where a lighter picture would draw no more frames and only look worse.

import { type Quality, lighter } from './settings';

export const AUTO = {
  /** Frames a second under which Ultra, High and Medium are judged to be struggling. */
  slow: 42,
  /** Frames a second under which Low is: clear of a screen held to 30. */
  struggling: 25,
  /** Seconds of slow frames, less half of any good ones between, before a step down. */
  patience: 3,
  /** Seconds of play at the start that are not judged, while the world is still arriving. */
  settle: 6,
  /** Seconds after a step down that are not judged, while the lighter picture is built. */
  rest: 5,
} as const;

export class AutoQuality {
  private slowTime = 0;
  private grace: number = AUTO.settle;

  /**
   * Called with each count of frames in play: `fps` is the frames a second drawn over the last `over` seconds, at
   * `quality`. Returns the lighter quality to step down to now, or null to stay.
   */
  judge(quality: Quality, fps: number, over: number): Quality | null {
    const next = lighter(quality);
    if (!next) return null;
    if (this.grace > 0) {
      this.grace -= over;
      return null;
    }
    const slow = fps < (lighter(next) ? AUTO.slow : AUTO.struggling);
    this.slowTime = slow ? this.slowTime + over : Math.max(0, this.slowTime - over * 0.5);
    if (this.slowTime < AUTO.patience) return null;
    this.slowTime = 0;
    this.grace = AUTO.rest;
    return next;
  }
}
