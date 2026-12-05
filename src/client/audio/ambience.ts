// Each map's own sound: the air over it, what sits in it and goes on sounding (a river under the bridge, the fire
// bowls, crickets in the grass), what is heard now and then (the windmill's sails coming round, a creak of timber, the
// abbey bell), and how its stone, timber or trees throw a sound back.
//
// The loops are recordings given away free (CC0 or in the public domain), cut to loop without a seam, in
// `public/assets/ambience/<name>.mp3`, and credited in `public/assets/ART-CREDITS.md`. They are fetched only when a map
// that uses them is entered. Where each sound sits is worked out from the map's own pieces wherever it can be (the fire
// bowls, the windmill, the bell tower, the trees), so a map that moves a piece moves its sound with it.

import type { MapDef } from '../../sim/map';
import { BRIDGE_WATER } from '../../sim/maps/bridge';
import { fireBowlsOf } from '../../sim/maps/shapes';
import type { V3 } from '../../sim/vec';
import type { SoundName } from './recipes';

/** The loops, by file name. */
export type LoopName = 'air' | 'river' | 'fire' | 'crickets';
export const LOOP_NAMES: readonly LoopName[] = ['air', 'river', 'fire', 'crickets'];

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
  mills: V3[];
  bells: V3[];
  trees: V3[];
}

const layOut = (map: MapDef): Layout => {
  const bowls: V3[] = [], mills: V3[] = [], bells: V3[] = [], trees: V3[] = [];
  for (const piece of map.pieces) {
    // The shrine's fire burns only while the shrine is held, so it is not heard as a bowl.
    if (piece.style !== 'shrine') for (const b of fireBowlsOf(piece)) bowls.push({ x: b.x, y: b.y + 0.3, z: b.z });
    const half = piece.shape === 'cylinder' ? piece.halfHeight : piece.half.y;
    if (piece.style === 'mill') mills.push({ x: piece.pos.x + MILL.hub.x, y: piece.pos.y - half + MILL.hub.y, z: piece.pos.z + MILL.hub.z });
    if (piece.style === 'belltower') bells.push({ x: piece.pos.x, y: piece.pos.y + half - 2, z: piece.pos.z });
    if (piece.style === 'tree') trees.push({ x: piece.pos.x, y: piece.pos.y + half + 2, z: piece.pos.z });
  }
  return { id: map.id, place: placeOf(map.id), bowls, mills, bells, trees };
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
  constructor(private readonly roll: () => number = Math.random) {}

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
    return true;
  }

  /** The loops to keep sounding for an ear at `ear` (the head, not the feet). */
  around(ear: V3): readonly Spot[] {
    const out = this.spots;
    out.length = 0;
    const layout = this.layout;
    if (!layout) return out;
    const { place } = layout;
    out.push({ id: 'air', loop: place.air, at: null, gain: place.airGain, reach: 1 });
    if (place.crickets) out.push({ id: 'crickets', loop: 'crickets', at: null, gain: place.crickets, reach: 1 });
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
    return out;
  }

  /**
   * The sounds due in the `dt` seconds just gone: a sail of a windmill coming round (timed by `clock`, the clock the
   * sails are drawn turning by), a toll of the bell, a creak of a tree near `ear`.
   */
  moments(dt: number, ear: V3, clock: number): Moment[] {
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
    return out;
  }
}
