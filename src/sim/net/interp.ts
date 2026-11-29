// How a position between two ticks is worked out. A player's game uses this to
// draw other players smoothly, and the match server uses the very same rule to
// work out where a player saw their target, so the two always agree.

import type { V3 } from '../vec';

/**
 * A unit that moves further than this in one tick did not walk there: it
 * blinked or came back to life somewhere else. Nothing that runs, falls or
 * dashes covers this much ground in a sixtieth of a second.
 */
export const TELEPORT_DISTANCE = 1.5;

export const isTeleport = (a: V3, b: V3): boolean => {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  return dx * dx + dy * dy + dz * dz > TELEPORT_DISTANCE * TELEPORT_DISTANCE;
};

/**
 * Where a unit is `t` of the way (0 to 1) from tick position `a` to the next
 * tick's position `b`. Across a teleport it stays at `a` until the tick turns.
 */
export const blendUnitPos = (a: V3, b: V3, t: number, out: V3): V3 => {
  if (t <= 0 || isTeleport(a, b)) {
    out.x = a.x;
    out.y = a.y;
    out.z = a.z;
  } else {
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
  }
  return out;
};

/** The shortest way round from angle `a` to angle `b`, `t` of the way. */
export const blendAngle = (a: number, b: number, t: number): number => {
  const turn = Math.PI * 2;
  let d = (b - a) % turn;
  if (d > Math.PI) d -= turn;
  else if (d < -Math.PI) d += turn;
  return a + d * t;
};
