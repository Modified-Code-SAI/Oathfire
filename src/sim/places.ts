// The named places of a match map: what players call the parts of it, so that a call or a ping can say where.
//
// A place is one or more boxes on the map, each from west to east, south to north and, where one place stands
// over another, low to high. Places at a team's end of the map belong to that team: the game calls them "our"
// and "their" places, whichever end the player starts at. A map is written for its south half, so its places
// are too, and `bothEnds` makes the north half's from them.

export interface Place {
  /** As shown on screen: "Ridge", "Shrine Court". */
  name: string;
  /** The team whose end of the map it is at, or absent for a place in the middle or running the map's length. */
  team?: 0 | 1;
  x: readonly [number, number];
  z: readonly [number, number];
  /** Heights it covers, for a place with another above or below it. Absent: any height. */
  y?: readonly [number, number];
}

/** A place written for the south half, which is team 0's end. */
export type HalfPlace = Omit<Place, 'team'>;

/** A place at each end of the map: as written, at team 0's (south) end, and its mirror image at team 1's. */
export const bothEnds = (south: readonly HalfPlace[]): Place[] => [
  ...south.map((p): Place => ({ ...p, team: 0 })),
  ...south.map((p): Place => ({ ...p, z: [-p.z[1], -p.z[0]], team: 1 })),
];

/** A place that runs the length of the map, or sits in its middle: written for the south half and mirrored into one. */
export const acrossEnds = (south: readonly HalfPlace[]): Place[] => [
  ...south,
  ...south.map((p): Place => ({ ...p, z: [-p.z[1], -p.z[0]] })),
];

/** How far from the nearest place's edge a point may be and still be called by its name, in metres. */
export const PLACE_REACH = 4;

/** How far the point is outside a place's ground, along the ground, in metres: 0 inside it. */
const outside = (p: Place, x: number, z: number): number =>
  Math.hypot(Math.max(p.x[0] - x, 0, x - p.x[1]), Math.max(p.z[0] - z, 0, z - p.z[1]));

/**
 * The place a point is in: the first of the map's places that holds it, or, if none does, the nearest within
 * `PLACE_REACH` of it at its height (a roof, the top of a wall, the edge of a cliff). Null off the map.
 */
export const placeAt = (places: readonly Place[] | undefined, x: number, y: number, z: number): Place | null => {
  if (!places) return null;
  let near: Place | null = null;
  let nearest = PLACE_REACH;
  for (const p of places) {
    if (p.y && (y < p.y[0] || y > p.y[1])) continue;
    const off = outside(p, x, z);
    if (off === 0) return p;
    if (off < nearest) {
      nearest = off;
      near = p;
    }
  }
  return near;
};

/** A place's name for a player on `team`, as shown on screen: "Our Ridge", "Their Gate", "Shrine Court". */
export const placeTitle = (place: Place, team: number): string =>
  place.team === undefined ? place.name : `${place.team === team ? 'Our' : 'Their'} ${place.name}`;

/** A place's name for a player on `team`, in a sentence: "our Ridge", "their Gate", "the Gallery". */
export const placeWords = (place: Place, team: number): string =>
  `${place.team === undefined ? 'the' : place.team === team ? 'our' : 'their'} ${place.name}`;
