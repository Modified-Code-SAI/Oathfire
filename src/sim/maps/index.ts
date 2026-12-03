// The maps built for the objective modes, by id.

import type { MapDef } from '../map';
import { ABBEY } from './abbey';
import { BRIDGE } from './bridge';
import { HAMLET } from './hamlet';
import { TEMPLE } from './temple';

export const MATCH_MAPS: Record<string, MapDef> = {
  [BRIDGE.id]: BRIDGE,
  [ABBEY.id]: ABBEY,
  [HAMLET.id]: HAMLET,
  [TEMPLE.id]: TEMPLE,
};
