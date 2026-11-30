// The maps built for the objective modes, by id.

import type { MapDef } from '../map';
import { ABBEY } from './abbey';
import { BRIDGE } from './bridge';
import { HAMLET } from './hamlet';

export const MATCH_MAPS: Record<string, MapDef> = {
  [BRIDGE.id]: BRIDGE,
  [ABBEY.id]: ABBEY,
  [HAMLET.id]: HAMLET,
};
