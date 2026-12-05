// The bots' route maps, built ahead of need a little at a time, so that opening the first room on a map does not
// stop every other room's clock for the second it takes to build one in a single go.

import { beforeAll, describe, expect, it } from 'vitest';
import { MAPS, SKIRMISH_YARD } from '../../src/sim/net/arena';
import { PROTOCOL_VERSION } from '../../src/sim/net/protocol';
import { MapCollision, initPhysics } from '../../src/sim/physics';
import { YARD } from '../../src/sim/maps/yard';
import { NavGrid, navAhead, navBuilt, navFor } from '../bots/nav';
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
