// Watching a team mate while down. Once the player's hero has fallen, and the replay of it is over (or was
// skipped, or replays are off), the camera goes over the shoulder of a living team mate until the hero is back:
// the one nearest where the player fell, first. The main attack and the second ability step on to the next team
// mate and back; jump goes back to the player's own view and out again. A watched team mate who falls is kept
// a moment as they go down, and then the camera moves on to another, or back to the player's own view if none
// are left standing.
//
// This decides only whom to watch: main.ts puts the camera there (replay/shoulder.ts) and the display says who
// it is (tag.ts). Only the player's own team is ever watched, so nothing is seen that their team could not see.

export const WATCH = {
  /** Seconds after a fall before the camera goes to a team mate, when no replay of it is shown first. */
  after: 2.2,
  /** Seconds a replay that has just ended is given to hand the screen over, so the two do not cut into each other. */
  handOver: 0.15,
  /** Seconds that must be left before the hero is back for the camera to go to a team mate at all. */
  least: 1.6,
  /** Seconds the camera stays on a watched team mate who has fallen before it moves on. */
  linger: 1.5,
} as const;

/** One of the player's team mates, as the watching needs them. */
export interface Mate {
  /** Their unit's id, which is what is watched. */
  id: number;
  alive: boolean;
  x: number;
  z: number;
}

/** What the watching is told each frame. */
export interface WatchScene {
  /** True while the player's own hero is down, in a match where there is a team to watch. */
  down: boolean;
  /** True while a replay holds the screen or is about to. */
  replay: boolean;
  /** Seconds until the player's hero is back, or -1 for out until the round is over (Elimination). */
  backIn: number;
  /** The player's team mates, in the order of their seats; never the player themselves. */
  mates: readonly Mate[];
  /** Where the player fell. */
  fell: { x: number; z: number };
}

/**
 * The team mate to watch: `step` 0 keeps `current` while they stand, or else takes the living mate nearest `near`;
 * 1 and -1 go on to the next living mate in seat order, or back, round the end. Null when none is standing.
 */
export const pickMate = (mates: readonly Mate[], current: number | null, step: -1 | 0 | 1, near: { x: number; z: number }): number | null => {
  const at = current === null ? -1 : mates.findIndex((m) => m.id === current);
  if (step === 0) {
    if (at >= 0 && mates[at]!.alive) return current;
    let best: Mate | null = null, bestGap = Infinity;
    for (const m of mates) {
      if (!m.alive) continue;
      const gap = Math.hypot(m.x - near.x, m.z - near.z);
      if (gap < bestGap) {
        best = m;
        bestGap = gap;
      }
    }
    return best?.id ?? null;
  }
  const n = mates.length;
  // From no one, a step forward starts at the first seat and a step back at the last.
  const from = at >= 0 ? at : step > 0 ? -1 : n;
  for (let i = 1; i <= n; i++) {
    const m = mates[(((from + step * i) % n) + n) % n]!;
    if (m.alive) return m.id;
  }
  return null;
};

export class Watch {
  /** The unit watched, or null for the player's own view. */
  private target: number | null = null;
  /** Seconds the player has been down. */
  private downFor = 0;
  /** Seconds since a replay last held the screen while the player was down; -1 if none has. */
  private sinceReplay = -1;
  /** Seconds the watched team mate has been down. */
  private mateDownFor = 0;
  /** True once the player has asked for their own view, until they ask to watch again or are back. */
  private own = false;
  /** A step asked for by the player, taken at the next update. */
  private asked: -1 | 0 | 1 = 0;
  /** True when the unit watched changed at the last update: the camera goes straight there. */
  cut = false;

  /** The unit watched, or null while the camera is the player's own. */
  get watching(): number | null {
    return this.target;
  }

  /** True while the player could watch a team mate: the camera is theirs only because they asked for it. */
  get ownByChoice(): boolean {
    return this.own && this.target === null;
  }

  /** On to the next team mate (1), or back to the one before (-1). */
  step(dir: -1 | 1): void {
    this.asked = dir;
    this.own = false;
  }

  /** Back to the player's own view, or out to a team mate again. */
  toggle(): void {
    this.own = !this.own;
    this.asked = 0;
  }

  /** Forgets everything: the player is back, or the sitting changed. */
  reset(): void {
    if (this.target !== null) this.cut = true;
    this.target = null;
    this.downFor = 0;
    this.sinceReplay = -1;
    this.mateDownFor = 0;
    this.own = false;
    this.asked = 0;
  }

  /** Moves on by `dt` seconds. Returns the unit to watch, or null for the player's own view. */
  update(dt: number, s: WatchScene): number | null {
    this.cut = false;
    if (!s.down) {
      this.reset();
      return null;
    }
    this.downFor += dt;
    if (s.replay) {
      // The replay has the screen: whatever was watched gives way to it, and is taken up again after.
      this.sinceReplay = 0;
      this.drop();
      return null;
    }
    if (this.sinceReplay >= 0) this.sinceReplay += dt;
    const ready = this.sinceReplay >= 0 ? this.sinceReplay >= WATCH.handOver : this.downFor >= WATCH.after;
    // Not when the hero is about to be back anyway: a glimpse of someone else just before the eye comes home is no help.
    if (!ready || this.own || (this.target === null && s.backIn >= 0 && s.backIn < WATCH.least)) {
      this.asked = 0;
      this.drop();
      return null;
    }
    const was = this.target;
    let next = this.target;
    if (this.asked !== 0) {
      next = pickMate(s.mates, next, this.asked, s.fell);
      this.asked = 0;
    } else if (next === null) next = pickMate(s.mates, null, 0, s.fell);
    else {
      const mate = s.mates.find((m) => m.id === next);
      if (!mate) next = pickMate(s.mates, null, 0, s.fell);
      else if (!mate.alive) {
        // Kept a moment as they go down, and then on to whoever is left.
        this.mateDownFor += dt;
        if (this.mateDownFor >= WATCH.linger) next = pickMate(s.mates, next, 1, s.fell);
      }
    }
    if (next !== was) {
      this.mateDownFor = 0;
      this.cut = true;
    }
    this.target = next;
    return next;
  }

  private drop(): void {
    if (this.target !== null) this.cut = true;
    this.target = null;
    this.mateDownFor = 0;
  }
}
