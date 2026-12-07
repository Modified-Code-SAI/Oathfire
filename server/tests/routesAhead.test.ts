// The bots' route maps, built ahead of need a little at a time, so that opening the first room on a map does not
// stop every other room's clock for the second it takes to build one in a single go.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAPS, SKIRMISH_YARD } from '../../src/sim/net/arena';
import { PROTOCOL_VERSION } from '../../src/sim/net/protocol';
import { MapCollision, initPhysics } from '../../src/sim/physics';
import { YARD } from '../../src/sim/maps/yard';
import { type BakedRoutes, NavGrid, bakeRoutes, loadRoutes, mapStamp, navAhead, navBuilt, navFor } from '../../src/sim/bots/nav';
import { Lobby } from '../lobby';
import { Match } from '../match';

beforeAll(async () => {
  await initPhysics();
});

/** Everything a route map holds that a route depends on. */
const print = (nav: NavGrid): string => JSON.stringify([nav.nodes, nav.reachable, [...nav.lifts.values()]]);

describe('a route map built a little at a time', () => {
  it('comes out the same as one built in a single go', () => {
    const collision = new MapCollision(YARD);
    const whole = NavGrid.build(collision, YARD);
    const steps = NavGrid.steps(collision, YARD);
    let turns = 0;
    let step = steps.next();
    for (; !step.done; step = steps.next()) turns++;
    expect(turns).toBeGreaterThan(1000);
    expect(print(step.value)).toBe(print(whole));
    collision.dispose();
  });

  it('is built ahead for a few milliseconds at a time, one map after another', () => {
    // A clock that moves a millisecond each time it is read: every call does a couple of points and leaves off.
    let clock = 0;
    const now = (): number => clock++;
    const maps = [YARD, SKIRMISH_YARD];
    let calls = 0;
    while (!navAhead([YARD], 3, now)) calls++;
    expect(calls).toBeGreaterThan(500);
    expect(navBuilt(YARD)).toBe(true);
    expect(navBuilt(SKIRMISH_YARD)).toBe(false);

    const collision = new MapCollision(YARD);
    expect(print(navFor(YARD, collision))).toBe(print(NavGrid.build(collision, YARD)));
    collision.dispose();

    // A room that needs the next one before it is done has it finished there and then, the same as ever.
    for (let i = 0; i < 50; i++) expect(navAhead(maps, 3, now)).toBe(false);
    expect(navBuilt(SKIRMISH_YARD)).toBe(false);
    const yard = new MapCollision(SKIRMISH_YARD);
    const finished = navFor(SKIRMISH_YARD, yard);
    expect(navBuilt(SKIRMISH_YARD)).toBe(true);
    expect(print(finished)).toBe(print(NavGrid.build(yard, SKIRMISH_YARD)));
    yard.dispose();
    expect(navAhead(maps, 3, now)).toBe(true);
  });

  it('is offered for every map a room with bots can be opened on', () => {
    const maps = new Lobby({ match: { mapId: SKIRMISH_YARD.id } }).botMaps.map((m) => m.id);
    expect(maps[0]).toBe(SKIRMISH_YARD.id);
    for (const map of Object.values(MAPS)) if (map.objective) expect(maps).toContain(map.id);
    expect(new Set(maps).size).toBe(maps.length);
  });
});

describe('a room with no bots in it', () => {
  it('never builds a route map, which nobody there would use', () => {
    const map = MAPS.vowbridge!;
    expect(navBuilt(map)).toBe(false);
    const room = new Match({ code: 'AAAAA', mapId: map.id, bots: false });
    room.join({ send: () => {}, close: () => {}, backlog: 0 }, { t: 'hello', v: PROTOCOL_VERSION, name: 'Ann', hero: 'templar', body: null, room: null });
    for (let i = 0; i < 30; i++) room.step();
    expect(navBuilt(map)).toBe(false);
    room.dispose();

    // With bots playing, the first of them to look for its way has it built.
    const busy = new Match({ code: 'BBBBB', mapId: map.id });
    expect(navBuilt(map)).toBe(false);
    busy.step();
    expect(navBuilt(map)).toBe(true);
    busy.dispose();
  });
});

describe('route maps worked out when the server is built', () => {
  // A yard of its own, under a name no other test builds a route map for.
  const yard = { ...YARD, id: 'baked-yard' };

  it('are read back the same as they were worked out, and a room on the map never works one out', () => {
    const baked = JSON.parse(JSON.stringify(bakeRoutes([yard]))) as BakedRoutes;
    expect(navBuilt(yard)).toBe(false);
    expect(loadRoutes(baked, { [yard.id]: yard })).toEqual({ loaded: [yard.id], stale: [] });
    expect(navBuilt(yard)).toBe(true);

    const collision = new MapCollision(yard);
    const fresh = NavGrid.build(collision, yard);
    const read = navFor(yard, collision);
    expect(print(read)).toBe(print(fresh));
    // The points looked at round the map, which finding the nearest node goes by, too.
    expect(JSON.stringify(read.toBaked('x'))).toBe(JSON.stringify(fresh.toBaked('x')));
    const far = fresh.reachable.at(-1)!;
    expect(read.path(fresh.reachable[0]!, far)).toEqual(fresh.path(fresh.reachable[0]!, far));
    collision.dispose();
  });

  it('are left unused for a map changed since, which has its route map worked out as before', () => {
    const before = { ...YARD, id: 'changed-yard' };
    const baked = bakeRoutes([before]);
    const after = { ...before, killY: before.killY - 1 };
    expect(mapStamp(after)).not.toBe(mapStamp(before));
    expect(loadRoutes(baked, { [after.id]: after })).toEqual({ loaded: [], stale: [after.id] });
    expect(navBuilt(after)).toBe(false);
    expect(() => loadRoutes({ format: 99, maps: {} }, MAPS)).toThrow(/route maps/);
  });

  it('are worked out by the Dockerfile into the file the server reads', () => {
    const docker = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8');
    const written = /server\/bake\.ts\s+(\S+)/.exec(docker)?.[1];
    expect(written).toBeTruthy();
    expect(/ENV ROUTES_FILE=(\S+)/.exec(docker)?.[1]).toBe(written);
  });
});
