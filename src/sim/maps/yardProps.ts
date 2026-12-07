// The things that stand about the Proving Yard: weapon racks, market stalls, a hay cart, a well and
// two stone knights, and where each one stands. Their solid shapes are made by `props.ts`.
// The practice yard and the match both wear them. They are part of the rules, as the match server plays on these
// yards too, so they live with the rules and not with the player's game.

import type { MapDef } from '../map';
import { type PropSpot, propPieces, underProps } from './props';
import { YARD } from './yard';

export type { PropSpot };

const WALL = 23.6;

/**
 * A knight at each end of the road, with a weapon rack either side of it. Two stalls along the east
 * wall, which the evening sun lights. The well and the cart stand out in the open, where they are cover:
 * the well before the south end and the cart before the north, each clear of the west wall's long shadow.
 * Everything with a plain back stands with that back to a wall.
 */
export const YARD_PROPS: PropSpot[] = [
  { kind: 'statue_knight', x: 0, z: 23.3, yaw: Math.PI },
  { kind: 'weapon_rack', x: -9, z: WALL, yaw: Math.PI },
  { kind: 'weapon_rack', x: 9, z: WALL, yaw: Math.PI },
  { kind: 'statue_knight', x: 0, z: -31.3, yaw: 0 },
  { kind: 'weapon_rack', x: -9, z: -31.6, yaw: 0 },
  { kind: 'weapon_rack', x: 9, z: -31.6, yaw: 0 },
  { kind: 'market_stall', x: 22.85, z: 11.5, yaw: -Math.PI / 2 },
  { kind: 'market_stall', x: 22.85, z: -12, yaw: -Math.PI / 2 },
  { kind: 'well', x: -12.5, z: 13.5, yaw: 1.2 },
  { kind: 'hay_cart', x: -6.5, z: -19.5, yaw: -2 },
];

/** The solid shapes of every prop in the yard. */
export const PROP_PIECES = propPieces(YARD_PROPS);

/** True where a prop stands, so that nothing is grown or scattered there. */
export const underProp = (x: number, z: number): boolean => underProps(YARD_PROPS, x, z);

/** The practice yard as it is played: the yard the rules know, with the props stood in it. */
export const PRACTICE_YARD: MapDef = {
  ...YARD,
  id: 'proving-yard-practice',
  pieces: [...YARD.pieces, ...PROP_PIECES],
  props: YARD_PROPS,
};
