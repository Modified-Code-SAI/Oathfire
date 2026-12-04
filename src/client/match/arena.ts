// Where a match against bots is fought: the Proving Yard, with a screen of wall stood up in
// front of each team's end.
//
// Left open, the two ends look straight at each other down the road, and a match is ten heroes
// trading shots from where they stand. The screens hide each end from the other, so a hero comes
// back out of sight and the fight is over the middle of the yard.
//
// The yard was built for practice, which starts at the south end, so its crates, barrels and bales stand before
// that end. In a match that left the north end bare, and with both teams of bots playing equally well the north
// lost three matches in four. A match stands the same cover before the north end, turned about the yard's middle,
// except where something there already does its work; with it the two ends won about as often as each other.
//
// The yard's props stand in a match as they do in practice, with their solid shapes.

import { type MapDef, type Piece, type SpawnPoint, box, cylinder } from '../../sim/map';
import { withParts } from '../../sim/maps/shapes';
import { MAPS, SKIRMISH_YARD } from '../../sim/net/arena';
import { v3 } from '../../sim/vec';
import { PRACTICE_YARD, PROP_PIECES, YARD_PROPS } from './props';

const HEIGHT = 3;
const HALF_THICK = 0.5;

/**
 * One end's screen: a wall each side of the road, and a third stood forward across the gap
 * between them. `z` is the line of the side walls and `out` is which way the yard's middle lies.
 */
const screen = (z: number, out: 1 | -1): Piece[] => [
  box(v3(-7, HEIGHT / 2, z), v3(4, HEIGHT / 2, HALF_THICK), 'stone', 'wall'),
  box(v3(7, HEIGHT / 2, z), v3(4, HEIGHT / 2, HALF_THICK), 'stone', 'wall'),
  box(v3(0, HEIGHT / 2, z + out * 3.1), v3(4.5, HEIGHT / 2, HALF_THICK), 'stone', 'wall'),
];

/**
 * The cover before the north end, each piece where its twin before the south end stands turned about the
 * yard's middle (0, -4). The south's low wall has the hay cart for its twin, its well and the bale on its west
 * flank have the watch platform and its ramp.
 */
const NORTH_COVER: Piece[] = [
  box(v3(7, 0.6, -18), v3(0.6, 0.6, 0.6), 'wood', 'crate'),
  box(v3(8.3, 0.6, -18.3), v3(0.6, 0.6, 0.6), 'wood', 'crate'),
  box(v3(7.6, 1.8, -18.1), v3(0.6, 0.6, 0.6), 'wood', 'crate'),
  cylinder(v3(-11.6, 0.6, -20.2), 0.6, 0.48, 'wood', 'barrel'),
  cylinder(v3(-12.5, 0.6, -19.4), 0.6, 0.48, 'wood', 'barrel'),
  box(v3(2.4, 0.4, -20.6), v3(0.85, 0.4, 0.5), 'hay', 'haybale'),
  box(v3(-6.4, 0.4, -15.6), v3(0.85, 0.4, 0.5), 'hay', 'haybale'),
];

/** The walls and cover that are only stood up for a match, with the walls' merlons. The practice yard is left open. */
export const MATCH_ONLY: Piece[] = withParts([...screen(17, -1), ...screen(-26, 1), ...NORTH_COVER]);

export const MATCH_YARD: MapDef = {
  ...SKIRMISH_YARD,
  id: 'proving-yard-match',
  pieces: [...SKIRMISH_YARD.pieces, ...MATCH_ONLY, ...PROP_PIECES],
  props: YARD_PROPS,
};

/** A team's row of five starting places across the yard at `z`, every one looking along `yaw`. */
const row = (team: number, z: number, yaw: number): SpawnPoint[] => [0, -4, 4, -8, 8].map((x) => ({ pos: v3(x, 0, z), yaw, team }));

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

// The match server plays on these yards too. It and the player's game each find a map by its id,
// so the yards are put where both look.
MAPS[MATCH_YARD.id] = MATCH_YARD;
MAPS[FREEPLAY_YARD.id] = FREEPLAY_YARD;
