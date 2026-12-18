// Where online matches are played, and what for.
//
// A room is played for one of the objective modes on a map built for it, or for a plain count of defeats
// in the Proving Yard. Whoever opens a room chooses; friends who join by its code play what it plays.
//
// Someone hosting friends has two more to choose from: a duel, one against one or two against two in the yard,
// and free play, the practice yard with its dummies, where nobody keeps score and anything can be tried. A duel is
// also played against bots, in the browser.
//
// For the plain fight the yard's walls and cover are borrowed: the straw dummies are taken out and each
// team is given its own end to start from. A match against bots, in the browser or filling an online room, has
// walls and cover stood before each end as well (`maps/matchYard.ts`).

import type { MapDef, SpawnPoint } from '../map';
import { MATCH_MAPS } from '../maps';
import { CRUCIBLE } from '../maps/crucible';
import { MATCH_ONLY } from '../maps/matchYard';
import { YARD } from '../maps/yard';
import { PRACTICE_YARD, PROP_PIECES, YARD_PROPS } from '../maps/yardProps';
import type { ObjectiveMode } from '../modes/types';
import { v3 } from '../vec';

export const SEATS_PER_TEAM = 5;
export const TEAM_COUNT = 2;

/** A team's row of five starting places across the yard at `z`, every one looking along `yaw`. */
export const row = (team: number, z: number, yaw: number): SpawnPoint[] =>
  [0, -4, 4, -8, 8].map((x) => ({ pos: v3(x, 0, z), yaw, team }));

export const SKIRMISH_YARD: MapDef = {
  ...YARD,
  id: 'proving-yard-skirmish',
  name: 'The Proving Yard',
  dummies: [],
  // Team 0 starts at the south wall looking north, team 1 at the north wall looking south.
  spawns: [...row(0, 20, 0), ...row(1, -29, Math.PI)],
};

/** The yard a match against bots is fought in: the plain fight's yard, with the match's walls and cover and the yard's props. */
export const MATCH_YARD: MapDef = {
  ...SKIRMISH_YARD,
  id: 'proving-yard-match',
  pieces: [...SKIRMISH_YARD.pieces, ...MATCH_ONLY, ...PROP_PIECES],
  props: YARD_PROPS,
};

/**
 * Free play with friends online: the practice yard as it is played here, with its dummies and props, and each
 * team given an end to start from. Team 1 starts at the south end, where practice starts; team 2 at the north,
 * clear of the hay cart, the arch and the long-range dummies, looking back down the yard. Nothing is stood up
 * that the practice yard does not have.
 */
export const FREEPLAY_YARD: MapDef = {
  ...PRACTICE_YARD,
  id: 'proving-yard-free',
  spawns: [...row(0, 20, 0), ...row(1, -24, Math.PI)],
};

/** Every map a match can be played on, by id. The server and a player's game each find the map by its id. */
export const MAPS: Record<string, MapDef> = {
  [YARD.id]: YARD,
  [SKIRMISH_YARD.id]: SKIRMISH_YARD,
  ...MATCH_MAPS,
  [CRUCIBLE.id]: CRUCIBLE,
  [MATCH_YARD.id]: MATCH_YARD,
  [FREEPLAY_YARD.id]: FREEPLAY_YARD,
};

export const DEFAULT_MAP = SKIRMISH_YARD.id;
/** The sanctuary map Raid rooms play on by default. */
export const DEFAULT_RAID_MAP = CRUCIBLE.id;

/** Raid room modes: Siege of the Ashen Crown (1-5P Co-op) and Crownfall (3v3vBoss PvPvE). */
export type RaidGame = 'raid' | 'raidPvPvE';
export const RAID_GAMES: readonly RaidGame[] = ['raid', 'raidPvPvE'];

/**
 * What a room is played for: an objective mode, `skirmish` for a plain count of defeats, `duel` for one against
 * one or two against two, `freeplay` for the practice yard with friends, or a Raid (`raid` / `raidPvPvE`).
 */
export type RoomGame = ObjectiveMode | 'skirmish' | 'duel' | 'freeplay' | RaidGame;
export const ROOM_GAMES: readonly RoomGame[] = [
  'emberRun',
  'stronghold',
  'signalFires',
  'skirmish',
  'duel',
  'freeplay',
  'raid',
  'raidPvPvE',
];
/** What only a room of one's own is played for, with friends who are given its code. Quick play never opens one. */
export const HOSTED_GAMES: readonly RoomGame[] = ['duel', 'freeplay'];
/** True for a Raid mode (`raid` Co-op 1-5 or `raidPvPvE` 3v3vBoss Crownfall). */
export const isRaidGame = (game: RoomGame): game is RaidGame => game === 'raid' || game === 'raidPvPvE';
/** True for an objective mode, played on a map built for it, which whoever opens the room picks. */
export const isObjective = (game: RoomGame): game is ObjectiveMode =>
  game !== 'skirmish' && !HOSTED_GAMES.includes(game) && !isRaidGame(game);

/** How many heroes each side of a duel has: one against one, or two against two. */
export type DuelSize = 1 | 2;
/** A duel's size from what was asked for: two against two only if asked for with 2, otherwise one against one. */
export const duelSize = (asked: unknown): DuelSize => (asked === 2 ? 2 : 1);

/**
 * How a duel is won, in the Proving Yard: one against one, or two against two. Each seat is a person, or a bot if
 * whoever set it up asked for bots in the seats nobody plays.
 */
export const DUEL = {
  /** The first side to defeat the other this many times wins: more in two against two, where defeats come twice as fast. */
  target: { 1: 10, 2: 15 } as Readonly<Record<DuelSize, number>>,
  /** If neither gets there, the side ahead when the time runs out wins. */
  minutes: 10,
} as const;
/** The map an objective room is played on when its opener did not say, or named one that is not known. */
export const FIRST_MATCH_MAP = 'vowbridge';

export interface RoomChoice {
  game: RoomGame;
  map: string | null;
  /** Raid seat count per team (5 for Co-op raid on team 0; 3 per side for 3v3vBoss PvPvE). */
  perSide?: number;
  /** True for single-team Co-op Raid (`raid`). */
  coop?: boolean;
}

/**
 * What a new room is played for, and on which of the maps built for the objective or raid modes, from what its
 * opener asked. Anything not known becomes the plain fight. The plain fight, a duel and free play have no map to choose.
 */
export const roomChoice = (game: unknown, map: unknown): RoomChoice => {
  const chosen = ROOM_GAMES.includes(game as RoomGame) ? (game as RoomGame) : 'skirmish';
  if (chosen === 'raid') return { game: 'raid', map: DEFAULT_RAID_MAP, perSide: 5, coop: true };
  if (chosen === 'raidPvPvE') return { game: 'raidPvPvE', map: DEFAULT_RAID_MAP, perSide: 3, coop: false };
  // The plain fight, a duel and free play are each played in their own yard.
  if (!isObjective(chosen)) return { game: chosen, map: null };
  const known = typeof map === 'string' && Object.hasOwn(MATCH_MAPS, map) && MATCH_MAPS[map]!.objective !== undefined;
  return { game: chosen, map: known ? map : FIRST_MATCH_MAP };
};

/**
 * What a room of friends can move on to for its next match: anything a room of five a side is played for, plus Raids.
 * A duel is not among them, having seats for only one or two a side; a duel room can move on to any of these.
 */
export const NEXT_GAMES: readonly RoomGame[] = [
  'emberRun',
  'stronghold',
  'signalFires',
  'skirmish',
  'freeplay',
  'raid',
  'raidPvPvE',
];

/** The objective maps in the order Quick play takes them in turn. */
const MAP_TURN: readonly string[] = Object.values(MATCH_MAPS)
  .filter((m) => m.objective !== undefined)
  .map((m) => m.id);

/** The map a Quick play room played for an objective mode moves on to after a match on `map`: the next one in turn. */
export const nextInTurn = (map: string): string => {
  const at = MAP_TURN.indexOf(map);
  return MAP_TURN[(at + 1) % MAP_TURN.length] ?? FIRST_MATCH_MAP;
};

/**
 * How well the bots in a room play, easiest first: the same settings as a match against bots in the browser, whose
 * skill is set out in `src/sim/bots/levels.ts`. Whoever opens a room chooses; in a room of friends anyone in it can
 * change it as they play. The bots on a side with nobody on it play at the setting; with people on a side, its bots
 * play as team mates do, so that with people on both sides neither has sharper bots.
 */
export const BOT_LEVELS = ['superEasy', 'easy', 'normal', 'tough', 'hard', 'extreme'] as const;
export type BotLevelId = (typeof BOT_LEVELS)[number];
/** True for one of the bot settings. */
export const isBotLevel = (value: unknown): value is BotLevelId => (BOT_LEVELS as readonly unknown[]).includes(value);
