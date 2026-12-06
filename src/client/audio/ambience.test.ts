// Checks where each map's own sounds are heard from: the air, the river under Vowbridge, the fire bowls, the windmill's
// sails, the abbey bells and the creaking trees.

import { describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../../sim/maps/index';
import { YARD } from '../../sim/maps/yard';
import type { V3 } from '../../sim/vec';
import type { CartView, ObjectiveView, RingView } from '../../sim/modes/types';
import { Ambience, BLAZE, CART, FIRES, MILL, PLACES, RIVER, placeOf } from './ambience';
import { RECIPES } from './recipes';

const maps = [...Object.values(MATCH_MAPS), YARD];
const at = (x: number, y: number, z: number): V3 => ({ x, y, z });

describe('a map\'s own sound', () => {
  it('is set out for every map, with the air all round and an echo of its own', () => {
    for (const map of maps) {
      expect(PLACES[map.id], map.id).toBeDefined();
      const ambience = new Ambience(() => 0.5);
      expect(ambience.enter(map)).toBe(true);
      expect(ambience.enter(map)).toBe(false);
      const spots = ambience.around(at(0, 2, 0));
      expect(spots.find((s) => s.id === 'air')).toMatchObject({ at: null });
    }
    // Every map's echo differs from the next, and a map with no place of its own gets the yard's.
    const rooms = new Set(Object.values(PLACES).map((p) => p.room));
    expect(rooms.size).toBe(Object.keys(PLACES).length);
    expect(placeOf('nowhere')).toBe(PLACES['proving-yard']);
  });

  it('hears the river under Vowbridge from both sides, level with the player along it, and not past its banks', () => {
    const ambience = new Ambience(() => 0.5);
    ambience.enter(MATCH_MAPS.vowbridge!);
    const river = ambience.around(at(3, 8, 20)).filter((s) => s.loop === 'river');
    expect(river).toHaveLength(2);
    expect(river.map((s) => Math.sign(s.at!.x))).toEqual([-1, 1]);
    for (const s of river) expect(s.at!.z).toBe(20);
    const far = ambience.around(at(0, 8, 300)).filter((s) => s.loop === 'river');
    for (const s of far) expect(s.at!.z).toBe(PLACES.vowbridge!.river!.along);
    // Heard level with the eyes, so a parapet or the walk's rail does not wall it off, and louder down on the river walk
    // than up on the street.
    for (const s of river) expect(s.at!.y).toBeCloseTo(8 - 0.5);
    const east = (x: number, y: number): number => {
      const s = ambience.around(at(x, y, 20)).find((s) => s.loop === 'river' && s.at!.x > 0)!;
      return s.gain / (1 + Math.abs(s.at!.x - x) / RIVER.reach);
    };
    expect(east(14, 7.2)).toBeGreaterThan(east(8, 9.6) * 1.2);
    // No other map has a river.
    const harrowmill = new Ambience();
    harrowmill.enter(MATCH_MAPS.harrowmill!);
    expect(harrowmill.around(at(0, 2, 0)).some((s) => s.loop === 'river')).toBe(false);
  });

  it('hears only the nearest fire bowls, each by its own name, and never the shrine\'s fire, which burns only while held', () => {
    const ambience = new Ambience();
    ambience.enter(MATCH_MAPS.vowbridge!);
    // Beside the bowls on the square's corner.
    const fires = ambience.around(at(-6.5, 10, 5)).filter((s) => s.loop === 'fire');
    expect(fires.length).toBeGreaterThan(0);
    expect(fires.length).toBeLessThanOrEqual(FIRES.most);
    expect(fires[0]!.at).toMatchObject({ x: -6.5, z: 5.5 });
    expect(new Set(fires.map((s) => s.id)).size).toBe(fires.length);
    // Harrowmill's only bowl is its shrine's.
    const harrowmill = new Ambience();
    harrowmill.enter(MATCH_MAPS.harrowmill!);
    expect(harrowmill.around(at(0, 1, 1)).some((s) => s.loop === 'fire')).toBe(false);
    // Far from every bowl, none is heard.
    expect(ambience.around(at(0, 8, 60)).some((s) => s.loop === 'fire')).toBe(false);
  });

  it('hears the windmill\'s sails come round four times a turn, from its hub, near enough to it', () => {
    const ambience = new Ambience();
    ambience.enter(MATCH_MAPS.harrowmill!);
    const turn = (Math.PI * 2) / MILL.turn;
    let swishes = 0, clock = 0;
    const dt = 1 / 60;
    while (clock < turn * 2) {
      clock += dt;
      for (const m of ambience.moments(dt, at(0, 1, 0), clock)) if (m.name === 'ambience.sail') {
        swishes++;
        expect(m.at!.y).toBeGreaterThan(10);
      }
    }
    expect(swishes).toBeGreaterThanOrEqual(MILL.sails * 2 - 1);
    expect(swishes).toBeLessThanOrEqual(MILL.sails * 2);
    // Out at the far gate it is not heard.
    let heard = 0;
    for (let t = 0; t < turn; t += dt) heard += ambience.moments(dt, at(0, 1, 60), clock + t).filter((m) => m.name === 'ambience.sail').length;
    expect(heard).toBe(0);
  });

  it('rings the abbey bells from the top of the tower now and then, and only at Bellgarth', () => {
    const tolls = (id: string): Array<{ t: number; at: V3 | null }> => {
      const ambience = new Ambience(() => 0.5);
      ambience.enter(MATCH_MAPS[id]!);
      const out: Array<{ t: number; at: V3 | null }> = [];
      for (let t = 0; t < 600; t += 0.1) for (const m of ambience.moments(0.1, at(0, 7, 20), t)) if (m.name === 'ambience.toll') out.push({ t, at: m.at });
      return out;
    };
    const bellgarth = tolls('bellgarth');
    const [least, most] = PLACES.bellgarth!.bell!;
    expect(bellgarth.length).toBeGreaterThanOrEqual(Math.floor(600 / most));
    expect(bellgarth.length).toBeLessThanOrEqual(Math.ceil(600 / least) + 1);
    expect(bellgarth[0]!.at!.y).toBeGreaterThan(15);
    for (const id of ['vowbridge', 'harrowmill', 'fanewood']) expect(tolls(id)).toEqual([]);
  });

  it('creaks a tree near by now and then in the wood', () => {
    const ambience = new Ambience(() => 0.3);
    ambience.enter(MATCH_MAPS.fanewood!);
    const creaks = [];
    for (let t = 0; t < 120; t += 0.1) creaks.push(...ambience.moments(0.1, at(15, 2, 12), t).filter((m) => m.name === 'ambience.creak'));
    expect(creaks.length).toBeGreaterThan(3);
    for (const c of creaks) expect(Math.hypot(c.at!.x - 15, c.at!.z - 12)).toBeLessThan(30);
  });

  it('has a sound for every moment it asks for', () => {
    for (const name of ['ambience.sail', 'ambience.toll', 'ambience.creak', 'cart.creak'] as const) expect(RECIPES[name]).toBeDefined();
  });
});

describe('the objective heard in the world', () => {
  const ring = (o: Partial<RingView> = {}): RingView => ({ pos: at(0, 8, 0), radius: 6, owner: -1, progress: 0, leader: -1, contested: false, inside: [0, 0], ...o });
  const cart = (o: Partial<CartView> = {}): CartView => ({ pos: at(0, 8, -12), yaw: 0, pitch: 0, team: 0, along: 10, length: 50, pushers: 1, blocked: false, rolling: 1, ...o });
  const goal = (o: Partial<ObjectiveView>): ObjectiveView => ({ mode: 'emberRun', phase: 'kindle', score: [0, 0], target: 3, ring: null, cart: null, clock: -1, overtime: false, matchClock: 1000, winner: null, ...o });
  const vowbridge = (): Ambience => {
    const ambience = new Ambience(() => 0.5);
    ambience.enter(MATCH_MAPS.vowbridge!);
    return ambience;
  };
  const blazes = (spots: readonly { id: string }[]): string[] => spots.filter((s) => s.id.startsWith('blaze')).map((s) => s.id);

  it('hears the shrine\'s fire only once it is lit, smouldering as a team lights it', () => {
    const ambience = vowbridge();
    const ear = at(0, 9.6, 6);
    expect(blazes(ambience.around(ear))).toEqual([]);
    expect(blazes(ambience.around(ear, goal({ ring: ring() })))).toEqual([]);
    const lighting = ambience.around(ear, goal({ ring: ring({ progress: 0.6, leader: 0 }) })).find((s) => s.id === 'blaze0')!;
    expect(lighting.gain).toBeCloseTo(BLAZE.gain * 0.3);
    expect(lighting.at).toMatchObject({ x: 0, z: 0 });
    const lit = ambience.around(ear, goal({ phase: 'march', cart: cart({ rolling: 0 }) })).filter((s) => s.loop === 'fire' && s.id.startsWith('blaze'));
    // The cart's fire and the shrine's, both burning full.
    expect(lit).toHaveLength(2);
    for (const s of lit) expect(s.gain).toBe(BLAZE.gain);
  });

  it('hears the fire cart\'s wheels while it rolls, either way, eased silent while it stands', () => {
    const ambience = vowbridge();
    const ear = at(0, 9.6, -6);
    const wheels = (rolling: -1 | 0 | 1) => ambience.around(ear, goal({ phase: 'march', cart: cart({ rolling }) })).find((s) => s.id === 'wheels')!;
    expect(wheels(1)).toMatchObject({ loop: 'rolling', gain: CART.gain, at: { x: 0, z: -12 } });
    expect(wheels(-1).gain).toBe(CART.gain);
    expect(wheels(0).gain).toBe(0);
    expect(ambience.around(ear, goal({ ring: ring() })).some((s) => s.id === 'wheels')).toBe(false);
    // And its timbers creak now and then while it rolls, from the cart.
    const creaks = (rolling: -1 | 0 | 1): number => {
      let heard = 0;
      for (let t = 0; t < 30; t += 0.1) heard += ambience.moments(0.1, ear, t, goal({ phase: 'march', cart: cart({ rolling }) })).filter((m) => m.name === 'cart.creak').length;
      return heard;
    };
    expect(creaks(0)).toBe(0);
    const rolling = creaks(1);
    expect(rolling).toBeGreaterThanOrEqual(Math.floor(30 / CART.creaks[1]));
    expect(rolling).toBeLessThanOrEqual(Math.ceil(30 / CART.creaks[0]) + 1);
  });

  it('hears each signal fire by how high it burns, a fire that is nobody\'s smouldering low, in the shrine where one stands', () => {
    const ambience = vowbridge();
    const fires = [ring({ owner: 0, progress: 1 }), ring({ pos: at(0, 8, 30), leader: 1, progress: 0.5 }), ring({ pos: at(0, 8, -30) })];
    const spots = ambience.around(at(0, 9.6, 0), goal({ mode: 'signalFires', phase: 'hold', fires }));
    const gains = ['blaze0', 'blaze1', 'blaze2'].map((id) => spots.find((s) => s.id === id)!);
    expect(gains.map((s) => s.gain)).toEqual([BLAZE.gain, BLAZE.gain * 0.65, BLAZE.gain * 0.3].map((g) => expect.closeTo(g)));
    // The middle fire burns in the shrine's bowl; the others in cressets hung over their rings.
    expect(gains[0]!.at!.y).toBeCloseTo(9.8);
    expect(gains[1]!.at!.y).toBeCloseTo(8 + BLAZE.cresset);
  });
});
