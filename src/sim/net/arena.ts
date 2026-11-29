// Where online matches are played for now.
//
// The real match map arrives with the capture-and-escort mode. Until then
// online play borrows the walls and cover of the Proving Yard, takes out the
// straw dummies and gives each team its own end to start from.

import type { MapDef, SpawnPoint } from '../map';
import { YARD } from '../maps/yard';
import { v3 } from '../vec';

export const SEATS_PER_TEAM = 5;
export const TEAM_COUNT = 2;

const row = (z: number, yaw: number): SpawnPoint[] =>
  [0, -4, 4, -8, 8].map((x) => ({ pos: v3(x, 0, z), yaw }));

export const SKIRMISH_YARD: MapDef = {
  ...YARD,
  id: 'proving-yard-skirmish',
  name: 'The Proving Yard',
  dummies: [],
  // Team 0 starts at the south wall looking north, team 1 at the north wall looking south.
  spawns: [...row(20, 0), ...row(-29, Math.PI)],
};

export const MAPS: Record<string, MapDef> = {
  [YARD.id]: YARD,
  [SKIRMISH_YARD.id]: SKIRMISH_YARD,
};

export const DEFAULT_MAP = SKIRMISH_YARD.id;

/** Which of a map's spawn points a seat uses. The first half of the list is team 0's. */
export const spawnIndexFor = (map: MapDef, team: number, slot: number): number => {
  const perTeam = Math.max(1, Math.floor(map.spawns.length / TEAM_COUNT));
  return (Math.min(team, TEAM_COUNT - 1) * perTeam + (slot % perTeam)) % map.spawns.length;
};
