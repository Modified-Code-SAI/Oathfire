// Where a match against bots is fought: the Proving Yard, with a screen of wall stood up in
// front of each team's end.
//
// Left open, the two ends look straight at each other down the road, and a match is ten heroes
// trading shots from where they stand. The screens hide each end from the other, so a hero comes
// back out of sight and the fight is over the middle of the yard.
//
// The yard's props stand in a match as they do in practice, with their solid shapes.

import { type MapDef, type Piece, box } from '../../sim/map';
import { withParts } from '../../sim/maps/shapes';
import { MAPS, SKIRMISH_YARD } from '../../sim/net/arena';
import { v3 } from '../../sim/vec';
import { PROP_PIECES, YARD_PROPS } from './props';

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

/** The walls that are only stood up for a match, with their merlons. The practice yard is left open. */
export const MATCH_SCREENS: Piece[] = withParts([...screen(17, -1), ...screen(-26, 1)]);

export const MATCH_YARD: MapDef = {
  ...SKIRMISH_YARD,
  id: 'proving-yard-match',
  pieces: [...SKIRMISH_YARD.pieces, ...MATCH_SCREENS, ...PROP_PIECES],
  props: YARD_PROPS,
};

// The match server plays on this yard too. It and the player's game each find a map by its id,
// so the yard is put where both look.
MAPS[MATCH_YARD.id] = MATCH_YARD;
