// Each team's gatehouse as home ground (`GATE_WARD`, `MapDef.wards`): which ward a place is in, for the rules, the
// bots and the screen alike.

import type { Ward } from './map';
import type { V3 } from './vec';

/** True if `pos` is inside ward `w`. */
export const inWard = (w: Ward, pos: V3): boolean =>
  pos.x >= w.min.x && pos.x <= w.max.x && pos.y >= w.min.y && pos.y <= w.max.y && pos.z >= w.min.z && pos.z <= w.max.z;

/** The ward `pos` is inside, if any. */
export const wardAt = (wards: readonly Ward[] | undefined, pos: V3): Ward | null => {
  if (!wards) return null;
  for (const w of wards) if (inWard(w, pos)) return w;
  return null;
};

/** The other team's ward `pos` is inside, for a hero of `team`, if any: somewhere they cannot stay. */
export const foeWardAt = (wards: readonly Ward[] | undefined, pos: V3, team: number): Ward | null => {
  const w = wardAt(wards, pos);
  return w && w.team !== team ? w : null;
};
