// Each map's own sound: the air over it, what sits in it and goes on sounding (a river under the bridge, the fire
// bowls, crickets in the grass), what is heard now and then (the windmill's sails coming round, a creak of timber, the
// abbey bell), and how its stone, timber or trees throw a sound back.
//
// The loops are recordings given away free (CC0 or in the public domain), cut to loop without a seam, in
// `public/assets/ambience/<name>.mp3`, and credited in `public/assets/ART-CREDITS.md`. They are fetched only when a map
// that uses them is entered. Where each sound sits is worked out from the map's own pieces wherever it can be (the fire
// bowls, the windmill, the bell tower, the trees), so a map that moves a piece moves its sound with it.

import type { MapDef } from '../../sim/map';
import type { ObjectiveView } from '../../sim/modes/types';
import { BRIDGE_WATER } from '../../sim/maps/bridge';
import { fireBowlsOf } from '../../sim/maps/shapes';
import type { V3 } from '../../sim/vec';
import type { SoundName } from './recipes';

/** The loops, by file name. */
export type LoopName = 'air' | 'river' | 'fire' | 'crickets' | 'rolling';
export const LOOP_NAMES: readonly LoopName[] = ['air', 'river', 'fire', 'crickets', 'rolling'];

/** A looped recording kept sounding: the air all round, or one thing in the world. */
export interface Spot {
  /** Names it from one frame to the next, so it goes on rather than starting again. */
  id: string;
  loop: LoopName;
  /** Where it is; null for all round. */
  at: V3 | null;
  /** How loud it is at its source, or all round. */
  gain: number;
  /** Metres from it at which it is half as loud. */
  reach: number;
}

/**
 * How a place throws sound back: an echo `length` seconds long that dies away by `decay` (higher is quicker), the
 * first walls' reflections as [seconds, level] pairs, how much of it comes back (`wet`), and how dark it is, from 0
 * (as bright as the sound) to 1 (only its low half comes back).
 */
export interface Room {
  length: number;
  decay: number;
  early: ReadonlyArray<readonly [number, number]>;
  wet: number;
  dark: number;
}

/** A map's own sound. Gains are at the source; each loop's file is cut to about the same loudness. */
export interface Place {
  /** The air all round, and how loud. */
  air: LoopName;
  airGain: number;
  room: Room;
  /** Crickets in the grass all round, and how loud; left out where there are none. */
  crickets?: number;
  /** A river below, along both sides of a bridge: the water's level, how far out from the middle line each side's open
   * water lies (x), and how far along it runs (z). */
  river?: { y: number; sides: readonly [number, number]; along: number };
  /** The abbey bell: seconds between tolls (least, most). Rung from the top of a 'belltower' piece. */
  bell?: readonly [number, number];
  /** A creak of timber from a tree near by now and then: seconds between them (least, most). */
  creaks?: readonly [number, number];
}

/**
 * Indoors: under a roof with walls close round, a sound comes straight back off them, close and quick, and the open
 * air outside is heard only through the doors. A roof within `roof` metres above the ear counts, and an upright wall
 * within `walls` metres along each of eight ways round, looked for a little upward (`tilt`, the rise per metre) so a
 * crate, a hay bale or a low wall is looked over; a ceiling met first is not a wall, so the space under a granary on
 * legs or a shed with open sides stays mostly outside. A place begins to count as inside when `closed` of the eight
 * ways are walled, and is wholly inside at `full` (a passage under an arch, open only ahead and behind, is three
 * quarters walled). The measure is taken every `every` seconds and eased over `ease`, so going through a door is heard
 * as a change, not a click. Wholly inside, the open air and the crickets fall to `air` of their level.
 */
export const ROOMS = { roof: 8, walls: 12, tilt: 0.2, closed: 0.3, full: 0.75, every: 0.15, ease: 0.35, air: 0.4 } as const;

/** How far along a ray the map first stops it within `max`, and the way the face it meets looks, or null if nothing does. `dir` is unit length. */
export type Cast = (from: V3, dir: V3, max: number) => { distance: number; normal: V3 } | null;

const UP: V3 = { x: 0, y: 1, z: 0 };
const ROUND: readonly V3[] = Array.from({ length: 8 }, (_, i) => {
  const flat = 1 / Math.hypot(1, ROOMS.tilt);
  return { x: Math.cos((i * Math.PI) / 4) * flat, y: ROOMS.tilt * flat, z: Math.sin((i * Math.PI) / 4) * flat };
});

/**
 * How far inside a room an ear is, from 0 (in the open, or under a roof with open sides) to 1 (roofed and walled round);
 * null when the ear is in something solid, a head through a beam for a moment, which says nothing either way.
 */
export const enclosure = (ear: V3, cast: Cast): number | null => {
  const roof = cast(ear, UP, ROOMS.roof);
  if (roof === null) return 0;
  if (roof.distance < 1e-3) return null;
  let walled = 0;
  for (const way of ROUND) {
    // A wall stands upright: a ceiling the ray meets first, or the top of a crate, is not one.
    const face = cast(ear, way, ROOMS.walls);
    if (face && Math.abs(face.normal.y) < 0.5) walled++;
  }
  return Math.max(0, Math.min(1, (walled / ROUND.length - ROOMS.closed) / (ROOMS.full - ROOMS.closed)));
};

/** The stone yard the game began with: walls on every side close by. */
const YARD_ROOM: Room = { length: 1.7, decay: 6.2, early: [[0.033, 0.7], [0.049, -0.55], [0.074, 0.4], [0.101, -0.25]], wet: 0.5, dark: 0 };

export const PLACES: Readonly<Record<string, Place>> = {
  // The practice yard: the stone yard's echo, the open air.
  'proving-yard': { air: 'air', airGain: 0.11, room: YARD_ROOM, crickets: 0.05 },
  // Vowbridge: a stone street between tall houses, over a river. Close walls either side throw back quick, bright
  // reflections; under it all, the river.
  vowbridge: {
    air: 'air', airGain: 0.09,
    room: { length: 1.5, decay: 5.6, early: [[0.021, 0.62], [0.038, -0.5], [0.057, 0.42], [0.079, -0.3], [0.104, 0.18]], wet: 0.55, dark: 0.1 },
    // Just past the river walk's rail on the one side and the old wall on the other.
    river: { y: BRIDGE_WATER, sides: [-17.5, 17.5], along: 63 },
  },
  // Bellgarth: an abbey of stone on a hilltop, its court walled about and its hall arcaded. The longest, fullest echo,
  // and the bell in its tower.
  bellgarth: {
    air: 'air', airGain: 0.1,
    room: { length: 2.4, decay: 4.6, early: [[0.029, 0.6], [0.046, -0.5], [0.068, 0.45], [0.093, -0.35], [0.121, 0.25], [0.152, -0.15]], wet: 0.62, dark: 0.15 },
    bell: [55, 95],
  },
  // Harrowmill: a mill and its farms among the wheat. Little throws sound back in the open but a barn wall far off;
  // crickets in the wheat, and the mill's sails coming round.
  harrowmill: {
    air: 'air', airGain: 0.12,
    room: { length: 1.1, decay: 7.6, early: [[0.058, 0.45], [0.097, -0.25]], wet: 0.36, dark: 0.2 },
    crickets: 0.1,
    creaks: [14, 30],
  },
  // Fanewood: a ruined temple in a wood. The trees soak up the bright part of an echo and scatter the rest; birds,
  // crickets and the creak of a trunk.
  fanewood: {
    air: 'air', airGain: 0.13,
    room: { length: 1.9, decay: 5.4, early: [[0.041, 0.35], [0.063, -0.3], [0.087, 0.25], [0.118, -0.2]], wet: 0.48, dark: 0.45 },
    crickets: 0.07,
    creaks: [9, 22],
  },
  // Hewnhollow: a stone quarry. Its bare cut faces close either side of the pits throw back a quick, hard, bright
  // echo; crickets in the turf up on the land, and the crane's timbers creaking now and then.
  hewnhollow: {
    air: 'air', airGain: 0.1,
    room: { length: 1.8, decay: 5, early: [[0.024, 0.66], [0.041, -0.55], [0.061, 0.46], [0.084, -0.34], [0.112, 0.22]], wet: 0.6, dark: 0.05 },
    crickets: 0.05,
    creaks: [16, 34],
  },
};

/** The place a map is, by its id, or the yard's for a map with none of its own. */
export const placeOf = (id: string): Place => PLACES[id] ?? PLACES['proving-yard']!;

/** The fire bowls: how many of the nearest are heard, how far off at most, and how loud. */
export const FIRES = { most: 2, far: 18, gain: 0.55, reach: 2.2 } as const;
/** The river under Vowbridge, each side. */
export const RIVER = { gain: 0.8, reach: 10 } as const;
/**
 * The windmill: its sails turn at `turn` radians a second (as drawn, see realWorld.ts), and each of the four passing the
 * bottom of its round pushes a low swish of air; `reach` is how far it carries.
 */
export const MILL = { turn: 0.5, sails: 4, hub: { x: 3.7, y: 13.4, z: 0 }, reach: 45, gain: 0.8 } as const;
/**
 * The objective's great fires: the shrine's once lit, the fire cart's, and Signal Fires' three, each heard from its
 * flame (`cart` above the cart's feet, `cresset` above its ring's ground where nothing stands to hold it).
 */
export const BLAZE = { gain: 1, reach: 3.5, cart: 2.3, cresset: 3.5 } as const;
/** The fire cart's wheels on the road while it rolls, and its timbers creaking now and then (seconds, least and most). */
export const CART = { gain: 0.7, reach: 5, wheels: 0.5, creaks: [1.2, 2.8] as const } as const;

/** A sound heard once, now: a toll, a swish, a creak. */
export interface Moment {
  name: SoundName;
  at: V3 | null;
  gain: number;
}

/** Where a map's sounds sit, worked out once from its pieces. */
interface Layout {
  id: string;
  place: Place;
  bowls: V3[];
  /** The shrine's fire bowl, which burns only while the objective says it is lit. */
  shrines: V3[];
  mills: V3[];
  bells: V3[];
  trees: V3[];
}

const layOut = (map: MapDef): Layout => {
  const bowls: V3[] = [], shrines: V3[] = [], mills: V3[] = [], bells: V3[] = [], trees: V3[] = [];
  for (const piece of map.pieces) {
    // The shrine's fire burns only while the shrine is lit, so it is heard apart from the bowls (see `blazes`).
    for (const b of fireBowlsOf(piece)) (piece.style === 'shrine' ? shrines : bowls).push({ x: b.x, y: b.y + 0.3, z: b.z });
    const half = piece.shape === 'cylinder' ? piece.halfHeight : piece.half.y;
    if (piece.style === 'mill') mills.push({ x: piece.pos.x + MILL.hub.x, y: piece.pos.y - half + MILL.hub.y, z: piece.pos.z + MILL.hub.z });
    if (piece.style === 'belltower') bells.push({ x: piece.pos.x, y: piece.pos.y + half - 2, z: piece.pos.z });
    if (piece.style === 'tree') trees.push({ x: piece.pos.x, y: piece.pos.y + half + 2, z: piece.pos.z });
  }
  return { id: map.id, place: placeOf(map.id), bowls, shrines, mills, bells, trees };
};

/**
 * How high each of the objective's great fires burns, from 0 (out) to 1, as it is drawn: the shrine in Ember Run
 * smoulders as a team lights it and burns once it is lit, and stands lit in Stronghold; Signal Fires' fires burn by
 * how far they are lit, and a fire that is nobody's smoulders low. With no objective the shrine is cold.
 */
const blazes = (goal: ObjectiveView | null, shrines: readonly V3[], out: Array<[V3, number]>): void => {
  out.length = 0;
  if (!goal) return;
  const cart = goal.cart;
  if (cart) out.push([{ x: cart.pos.x, y: cart.pos.y + BLAZE.cart, z: cart.pos.z }, 1]);
  if (goal.fires) {
    for (const fire of goal.fires) {
      // In a shrine standing in its ring, or in a cresset hung over it.
      const shrine = shrines.find((b) => Math.hypot(b.x - fire.pos.x, b.z - fire.pos.z) < 1.5);
      const lead = fire.owner >= 0 ? fire.owner : fire.leader;
      out.push([shrine ?? { x: fire.pos.x, y: fire.pos.y + BLAZE.cresset, z: fire.pos.z }, lead >= 0 ? 0.3 + 0.7 * fire.progress : 0.3]);
    }
    return;
  }
  const lit = goal.mode === 'emberRun' && goal.phase === 'kindle' ? (goal.ring ? goal.ring.progress * 0.5 : 0) : 1;
  if (lit > 0) for (const b of shrines) out.push([b, lit]);
};

const between = ([least, most]: readonly [number, number], roll: number): number => least + (most - least) * roll;

/**
 * Works out, frame by frame, which of a map's sounds are heard where the player is: the loops to keep going
 * (`around`) and the sounds due now and then (`moments`). Holds no sound itself; the director hands both on.
 */
export class Ambience {
  private layout: Layout | null = null;
  private readonly spots: Spot[] = [];
  private bellIn = 0;
  private creakIn = 0;
  private lastSail = -1;
  private cartCreakIn = 0;
  private readonly fires: Array<[V3, number]> = [];
  /** How far inside a room the ear is, eased (`ROOMS`), the last measure taken, and seconds to the next. */
  private inside = 0;
  private aim = 0;
  private measureIn = 0;
  constructor(private readonly roll: () => number = Math.random) {}

  /** How far inside a room the ear is now, from 0 to 1, as `indoors` last eased it. */
  get within(): number {
    return this.inside;
  }

  /** The place being played, once a map is known. */
  get place(): Place | null {
    return this.layout?.place ?? null;
  }

  /** Takes up `map`, if it is not the one already taken up. True when it changed. */
  enter(map: MapDef): boolean {
    if (this.layout?.id === map.id) return false;
    this.layout = layOut(map);
    const { place } = this.layout;
    // The bells ring soon after the teams are in, and then now and then.
    this.bellIn = place.bell ? between(place.bell, this.roll()) * 0.15 : 0;
    this.creakIn = place.creaks ? between(place.creaks, this.roll()) : 0;
    this.lastSail = -1;
    this.inside = this.aim = this.measureIn = 0;
    return true;
  }

  /**
   * Takes the measure of the room round `ear` every so often (`ROOMS.every`), with `cast` to find the roof and walls,
   * and eases toward it over the `dt` seconds just gone. Returns how far inside the ear is, from 0 to 1.
   */
  indoors(dt: number, ear: V3, cast: Cast | null): number {
    if (!cast || !this.layout) return this.inside;
    this.measureIn -= dt;
    if (this.measureIn <= 0) {
      this.measureIn = ROOMS.every;
      this.aim = enclosure(ear, cast) ?? this.aim;
    }
    this.inside += (this.aim - this.inside) * Math.min(1, dt / ROOMS.ease);
    if (Math.abs(this.aim - this.inside) < 0.002) this.inside = this.aim;
    return this.inside;
  }

  /** The loops to keep sounding for an ear at `ear` (the head, not the feet), with the objective as it stands. */
  around(ear: V3, goal: ObjectiveView | null = null): readonly Spot[] {
    const out = this.spots;
    out.length = 0;
    const layout = this.layout;
    if (!layout) return out;
    const { place } = layout;
    // Indoors, the open air is heard only through the doors.
    const open = 1 - (1 - ROOMS.air) * this.inside;
    out.push({ id: 'air', loop: place.air, at: null, gain: place.airGain * open, reach: 1 });
    if (place.crickets) out.push({ id: 'crickets', loop: 'crickets', at: null, gain: place.crickets * open, reach: 1 });
    if (place.river) {
      // Water far below is heard over whatever stands lower than the eyes, a parapet or a rail, and not through a house.
      // So each side is heard from the open air over its water at the player's own height, which is walled off just
      // where the water is out of earshot, and made as loud as the water's real distance below makes it.
      const { y, sides, along } = place.river;
      const z = Math.max(-along, Math.min(along, ear.z));
      // Half a metre under the ear, so that the lowest line walls are looked for along (WALLED's lifts) runs level.
      const height = ear.y - 0.5;
      sides.forEach((x, i) => {
        const level = Math.hypot(x - ear.x, z - ear.z);
        const below = Math.hypot(level, ear.y - y);
        const gain = (RIVER.gain * (1 + level / RIVER.reach)) / (1 + below / RIVER.reach);
        out.push({ id: `river${i}`, loop: 'river', at: { x, y: height, z }, gain, reach: RIVER.reach });
      });
    }
    // The nearest fire bowls, each by its own name so that it goes on as the player moves about.
    let near: Array<[number, number]> = [];
    layout.bowls.forEach((b, i) => {
      const far = Math.hypot(b.x - ear.x, b.y - ear.y, b.z - ear.z);
      if (far < FIRES.far) near.push([far, i]);
    });
    near = near.sort((a, b) => a[0] - b[0]).slice(0, FIRES.most);
    for (const [, i] of near) out.push({ id: `fire${i}`, loop: 'fire', at: layout.bowls[i]!, gain: FIRES.gain, reach: FIRES.reach });
    // The objective's great fires, each by its place in the list, and the cart's wheels while it rolls.
    blazes(goal, layout.shrines, this.fires);
    this.fires.forEach(([at, high], i) => out.push({ id: `blaze${i}`, loop: 'fire', at, gain: BLAZE.gain * high, reach: BLAZE.reach }));
    // Kept going silent while the cart stands, so that it eases in and out as it starts and stops, however often.
    const cart = goal?.cart;
    if (cart) out.push({ id: 'wheels', loop: 'rolling', at: { x: cart.pos.x, y: cart.pos.y + CART.wheels, z: cart.pos.z }, gain: cart.rolling !== 0 ? CART.gain : 0, reach: CART.reach });
    return out;
  }

  /**
   * The sounds due in the `dt` seconds just gone: a sail of a windmill coming round (timed by `clock`, the clock the
   * sails are drawn turning by), a toll of the bell, a creak of a tree near `ear`.
   */
  moments(dt: number, ear: V3, clock: number, goal: ObjectiveView | null = null): Moment[] {
    const out: Moment[] = [];
    const layout = this.layout;
    if (!layout || dt <= 0) return out;
    const { place } = layout;
    // A sail passes the bottom of its round every quarter turn.
    if (layout.mills.length) {
      const sail = Math.floor((clock * MILL.turn * MILL.sails) / (Math.PI * 2));
      if (this.lastSail >= 0 && sail !== this.lastSail) {
        for (const hub of layout.mills) {
          if (Math.hypot(hub.x - ear.x, hub.z - ear.z) < MILL.reach) out.push({ name: 'ambience.sail', at: hub, gain: MILL.gain });
        }
      }
      this.lastSail = sail;
    }
    if (place.bell && layout.bells.length) {
      this.bellIn -= dt;
      if (this.bellIn <= 0) {
        this.bellIn = between(place.bell, this.roll());
        out.push({ name: 'ambience.toll', at: layout.bells[0]!, gain: 1 });
      }
    }
    if (place.creaks) {
      this.creakIn -= dt;
      if (this.creakIn <= 0) {
        this.creakIn = between(place.creaks, this.roll());
        // From a tree near by, or, where there is none, the mill or a barn somewhere about.
        const near = layout.trees.filter((t) => Math.hypot(t.x - ear.x, t.z - ear.z) < 30);
        const from = near.length ? near[Math.floor(this.roll() * near.length)]! : layout.mills[0];
        if (from) out.push({ name: 'ambience.creak', at: from, gain: 0.6 + this.roll() * 0.4 });
      }
    }
    // The fire cart's timbers, under way.
    const cart = goal?.cart;
    if (cart && cart.rolling !== 0) {
      this.cartCreakIn -= dt;
      if (this.cartCreakIn <= 0) {
        this.cartCreakIn = between(CART.creaks, this.roll());
        out.push({ name: 'cart.creak', at: { x: cart.pos.x, y: cart.pos.y + 1, z: cart.pos.z }, gain: 0.7 + this.roll() * 0.3 });
      }
    } else this.cartCreakIn = CART.creaks[0] * 0.4;
    return out;
  }
}
