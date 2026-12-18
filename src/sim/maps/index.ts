// The maps built for the objective modes, by id.

import type { MapDef } from '../map';
import { ABBEY } from './abbey';
import { BRIDGE } from './bridge';
import { CRUCIBLE } from './crucible';
import { HAMLET } from './hamlet';
import { QUARRY } from './quarry';
import { TEMPLE } from './temple';

export const MATCH_MAPS: Record<string, MapDef> = {
  [BRIDGE.id]: BRIDGE,
  [ABBEY.id]: ABBEY,
  [HAMLET.id]: HAMLET,
  [TEMPLE.id]: TEMPLE,
  [QUARRY.id]: QUARRY,
};

/** Maps built for Siege of the Ashen Crown (Co-op Raid) and Crownfall (3v3vBoss PvPvE). */
export const RAID_MAPS: Record<string, MapDef> = {
  [CRUCIBLE.id]: CRUCIBLE,
};

export { CRUCIBLE, CRUCIBLE_LAYOUT, CRUCIBLE_LAVA_Y, type CrucibleLayout, type CruciblePillarCover } from './crucible';
