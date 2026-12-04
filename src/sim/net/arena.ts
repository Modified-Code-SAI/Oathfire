// Where online matches are played, and what for.
//
// A room is played for one of the objective modes on a map built for it, or for a plain count of defeats
// in the Proving Yard. Whoever opens a room chooses; friends who join by its code play what it plays.
//
// Someone hosting friends has two more to choose from: a duel, one against one in the yard, and free play,
// the practice yard with its dummies, where nobody keeps score and anything can be tried.
//
// For the plain fight the yard's walls and cover are borrowed: the straw dummies are taken out and each
// team is given its own end to start from.

import type { MapDef, SpawnPoint } from '../map';
import { MATCH_MAPS } from '../maps';
import { YARD } from '../maps/yard';
import type { ObjectiveMode } from '../modes/types';
import { v3 } from '../vec';

export const SEATS_PER_TEAM = 5;
export const TEAM_COUNT = 2;

const row = (team: number, z: number, yaw: number): SpawnPoint[] =>
  [0, -4, 4, -8, 8].map((x) => ({ pos: v3(x, 0, z), yaw, team }));

export const SKIRMISH_YARD: MapDef = {
  ...YARD,
  id: 'proving-yard-skirmish',
  name: 'The Proving Yard',
  dummies: [],
  // Team 0 starts at the south wall looking north, team 1 at the north wall looking south.
  spawns: [...row(0, 20, 0), ...row(1, -29, Math.PI)],
};

/** Every map a match can be played on, by id. The server and a player's game each find the map by its id. */
export const MAPS: Record<string, MapDef> = {
  [YARD.id]: YARD,
  [SKIRMISH_YARD.id]: SKIRMISH_YARD,
  ...MATCH_MAPS,
};

export const DEFAULT_MAP = SKIRMISH_YARD.id;

/**
 * What a room is played for: an objective mode, `skirmish` for a plain count of defeats, `duel` for one against
 * one, or `freeplay` for the practice yard with friends.
 */
export type RoomGame = ObjectiveMode | 'skirmish' | 'duel' | 'freeplay';
export const ROOM_GAMES: readonly RoomGame[] = ['emberRun', 'stronghold', 'signalFires', 'skirmish', 'duel', 'freeplay'];
/** What only a room of one's own is played for, with friends who are given its code. Quick play never opens one. */
export const HOSTED_GAMES: readonly RoomGame[] = ['duel', 'freeplay'];
/** True for an objective mode, played on a map built for it, which whoever opens the room picks. */
export const isObjective = (game: RoomGame): game is ObjectiveMode => game !== 'skirmish' && !HOSTED_GAMES.includes(game);

/** How a duel is won: one against one, with no bots, in the Proving Yard. */
export const DUEL = {
  /** The first to defeat the other this many times wins. */
  target: 10,
  /** If neither gets there, the one ahead when the time runs out wins. */
  minutes: 10,
} as const;
/** The map an objective room is played on when its opener did not say, or named one that is not known. */
export const FIRST_MATCH_MAP = 'vowbridge';

/**
 * What a new room is played for, and on which of the maps built for the objective modes, from what its
 * opener asked. Anything not known becomes the plain fight. The plain fight, a duel and free play have no map to choose.
 */
export const roomChoice = (game: unknown, map: unknown): { game: RoomGame; map: string | null } => {
  const chosen = ROOM_GAMES.includes(game as RoomGame) ? (game as RoomGame) : 'skirmish';
  // The plain fight, a duel and free play are each played in their own yard.
  if (!isObjective(chosen)) return { game: chosen, map: null };
  const known = typeof map === 'string' && Object.hasOwn(MATCH_MAPS, map) && MATCH_MAPS[map]!.objective !== undefined;
  return { game: chosen, map: known ? map : FIRST_MATCH_MAP };
};
