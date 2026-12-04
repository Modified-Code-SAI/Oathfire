// Rope lifts: which one, if any, a hero standing somewhere could take hold of with a jump. The rules use it to
// start a ride, the display to tell the player a jump will take them up, and the bots to find the way up.

import { LIFT } from './data';
import type { MapDef } from './map';
import type { V3 } from './vec';

/** The index of the rope lift whose rope a hero standing at `pos` is close enough to take hold of, or -1. */
export const liftAt = (map: MapDef, pos: V3): number => {
  const lifts = map.lifts;
  if (!lifts) return -1;
  for (let i = 0; i < lifts.length; i++) {
    const { foot } = lifts[i]!;
    if (Math.abs(pos.y - foot.y) <= LIFT.rise && Math.hypot(pos.x - foot.x, pos.z - foot.z) <= LIFT.reach) return i;
  }
  return -1;
};
