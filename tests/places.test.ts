// The named places of the match maps: every spot a hero can walk to has a name, each name stands for ground a hero
// can reach, the two ends of a map mirror each other with the right team's names, and the places the objectives
// use (the shrine, the Stronghold rings, the fires) are called what a player expects.

import { beforeAll, describe, expect, it } from 'vitest';
import { NavGrid } from '../src/sim/bots/nav';
import { MATCH_MAPS } from '../src/sim/maps';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { type Place, PLACE_REACH, acrossEnds, bothEnds, placeAt, placeTitle, placeWords } from '../src/sim/places';

beforeAll(async () => {
  await initPhysics();
});

/** Places only reached by a climb or a pull-up the bots' walk does not take, so the walk never stands on them. */
const CLIMBED: Record<string, string[]> = { fanewood: ['Great Rock'] };

describe('placeAt', () => {
  const places: Place[] = [
    ...acrossEnds([{ name: 'Gallery', x: [-10, 10], z: [0, 2], y: [-6, -1] }]),
    ...acrossEnds([{ name: 'Shrine Court', x: [-10, 10], z: [0, 11] }]),
    ...bothEnds([{ name: 'Ridge', x: [-5, 5], z: [11, 34] }]),
  ];

  it('finds the first place that holds a point, at its height', () => {
    expect(placeAt(places, 0, -4.5, 1)!.name).toBe('Gallery');
    expect(placeAt(places, 0, 0, 1)!.name).toBe('Shrine Court');
    expect(placeAt(places, 0, 0, -1)!.name).toBe('Shrine Court');
  });

  it('mirrors a place written for the south end into the north, for the other team', () => {
    expect(placeAt(places, 2, 0, 20)).toMatchObject({ name: 'Ridge', team: 0 });
    expect(placeAt(places, 2, 0, -20)).toMatchObject({ name: 'Ridge', team: 1, z: [-34, -11] });
  });

  it('names a point just off a place by the nearest one, and nothing further out', () => {
    expect(placeAt(places, 5 + PLACE_REACH - 0.5, 0, 20)!.name).toBe('Ridge');
    expect(placeAt(places, 5 + PLACE_REACH + 0.5, 0, 20)).toBeNull();
    expect(placeAt(undefined, 0, 0, 0)).toBeNull();
  });

  it('calls a team end place ours or theirs, and a middle one by its name', () => {
    const ridge = placeAt(places, 0, 0, 20)!;
    expect(placeTitle(ridge, 0)).toBe('Our Ridge');
    expect(placeTitle(ridge, 1)).toBe('Their Ridge');
    expect(placeWords(ridge, 1)).toBe('their Ridge');
    const gallery = placeAt(places, 0, -4.5, 1)!;
    expect(placeTitle(gallery, 0)).toBe('Gallery');
    expect(placeWords(gallery, 0)).toBe('the Gallery');
  });
});

describe.each(Object.values(MATCH_MAPS).map((map) => [map.id, map] as const))('%s', (id, map) => {
  const places = map.places!;

  it('names every spot a hero can walk to, and every place holds some of them', () => {
    const nav = NavGrid.build(new MapCollision(map), map);
    const walked = nav.nodes.filter((n) => n.reached);
    expect(walked.length).toBeGreaterThan(1000);
    const unnamed = walked.filter((n) => !placeAt(places, n.x, n.y, n.z));
    expect(unnamed.map((n) => `${n.x},${n.y},${n.z}`)).toEqual([]);
    const held = new Set(walked.map((n) => placeAt(places, n.x, n.y, n.z)!));
    const empty = places.filter((p) => !held.has(p) && !(CLIMBED[id] ?? []).includes(p.name)).map((p) => placeTitle(p, 0));
    expect(empty).toEqual([]);
  });

  it('gives each place one name at each end, and the same names at both ends', () => {
    const titles = (team: 0 | 1): string[] => [...new Set(places.filter((p) => p.team === team).map((p) => p.name))].sort();
    expect(titles(0).length).toBeGreaterThan(4);
    expect(titles(1)).toEqual(titles(0));
    // A name is either a team's or nobody's, never both.
    const middle = new Set(places.filter((p) => p.team === undefined).map((p) => p.name));
    for (const name of titles(0)) expect(middle.has(name)).toBe(false);
    // Each team's gate is called that.
    for (const spawn of map.spawns) expect(placeAt(places, spawn.pos.x, spawn.pos.y, spawn.pos.z)).toMatchObject({ name: 'Gate', team: spawn.team });
  });

  it("calls the shrine's place nobody's, and each side ring and home fire its own team's", () => {
    const objective = map.objective!;
    const at = (p: { x: number; y: number; z: number }): Place => placeAt(places, p.x, p.y, p.z)!;
    expect(at(objective.point.pos).team).toBeUndefined();
    const [middle, ...sides] = objective.holds;
    expect(at(middle!.pos).team).toBeUndefined();
    for (const hold of sides) {
      // Team 0 starts at the south end, where z is positive.
      expect(at(hold.pos).team).toBe(hold.pos.z > 0 ? 0 : 1);
      // Both ends' rings are in places of the same name.
      expect(at(hold.pos).name).toBe(at(sides[0]!.pos).name);
    }
  });
});
