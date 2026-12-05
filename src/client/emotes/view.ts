// Where the eye stands to watch the player's own hero emote: in front of them, a little to one side and above,
// looking back at their chest. Looking about turns it round them (input.ts `orbit`).

export const EMOTE_VIEW = {
  /** Metres from the hero's chest, brought nearer where a wall would come between. */
  distance: 3.3,
  /** How high over the hero's feet the eye looks, in metres. */
  aim: 1.05,
  /** How far round from straight in front the eye starts, in radians, and how far above level. */
  aside: 0.45,
  above: 0.14,
} as const;
