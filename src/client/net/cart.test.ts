// The fire cart as a player's game stands it: exactly where the server said for the ticks it told of, and on
// as it was going for the ticks the player has run ahead to.

import { describe, expect, it } from 'vitest';
import { MATCH_MAPS } from '../../sim/maps';
import { AXLE, Road } from '../../sim/modes';
import { ObjectiveSender, cartOnRoad, readObjective } from '../../sim/net/objective';
import type { ObjectiveView } from '../../sim/modes';
import type { Plain } from '../../sim/net/state';
import { CartTrack, samePose } from './cart';

const def = MATCH_MAPS.harrowmill!.objective!;
const road = new Road(def.tracks[1]);
const at = (along: number) => ({ ...road.at(along), pitch: road.tilt(along, AXLE) });

describe('the cart track', () => {
  it('stands the cart exactly where the server said, tick by tick', () => {
    const track = new CartTrack(def);
    expect(track.poseAt(10)).toBeNull();
    track.record(10, { team: 1, along: 2 });
    track.record(11, { team: 1, along: 2.015 });
    track.record(13, { team: 1, along: 2.045 });
    expect(samePose(track.poseAt(10), at(2))).toBe(true);
    expect(samePose(track.poseAt(11), at(2.015))).toBe(true);
    // A tick the server sent nothing for: as it last said.
    expect(samePose(track.poseAt(12), at(2.015))).toBe(true);
    expect(samePose(track.poseAt(13), at(2.045))).toBe(true);
  });

  it('carries it on at its pace past the newest word, no further than the end of its road', () => {
    const track = new CartTrack(def);
    track.record(20, { team: 1, along: 5 });
    track.record(21, { team: 1, along: 5.02 });
    const ahead = track.poseAt(26)!;
    expect(ahead.pos.x).toBeCloseTo(at(5.12).pos.x, 9);
    expect(ahead.pos.z).toBeCloseTo(at(5.12).pos.z, 9);
    expect(samePose(track.poseAt(100000), at(road.length))).toBe(true);
    // Standing still, it stays.
    track.record(22, { team: 1, along: 5.02 });
    expect(samePose(track.poseAt(40), at(5.02))).toBe(true);
  });

  it('has no cart while it is put away, and none before it came out', () => {
    const track = new CartTrack(def);
    track.record(1, null);
    track.record(2, { team: 1, along: 0 });
    track.record(3, null);
    expect(track.poseAt(1)).toBeNull();
    expect(track.poseAt(2)).not.toBeNull();
    expect(track.poseAt(3)).toBeNull();
    expect(track.poseAt(9)).toBeNull();
  });
});

describe('the objective on the wire', () => {
  const view = (cart: ObjectiveView['cart']): ObjectiveView => ({
    mode: 'emberRun',
    phase: cart ? 'march' : 'kindle',
    score: [1, 0],
    target: 4,
    ring: { pos: def.point.pos, radius: def.point.radius, owner: 0, progress: 1, leader: 0, contested: false, inside: [2, 0] },
    cart,
    clock: 100,
    overtime: false,
    matchClock: 2000,
    winner: null,
  });

  it('comes back together as it was sent', () => {
    const sender = new ObjectiveSender();
    const spot = at(3);
    const cart = { pos: spot.pos, yaw: spot.yaw, pitch: spot.pitch, team: 1, along: 3, length: road.length, pushers: 2, blocked: false, rolling: 1 as const };
    const sent = view(cart);
    const entries = sender.entries(sent) as unknown as Plain[];
    expect(readObjective(entries)).toEqual(sent);
    expect(cartOnRoad(entries)).toEqual({ team: 1, along: 3 });
    // Shown where the player's own game stands it, if it says.
    const there = at(3.2);
    expect(readObjective(entries, there)!.cart).toMatchObject({ pos: there.pos, along: 3 });
  });

  it('gives each outing of the cart an entry of its own, so it is not glided from where the last one stood', () => {
    const sender = new ObjectiveSender();
    const first = { ...at(0), team: 0, along: 0, length: 50, pushers: 0, blocked: false, rolling: 0 as const };
    const one = sender.entries(view(first)).map((e) => e.id);
    const again = sender.entries(view(first)).map((e) => e.id);
    expect(again).toEqual(one);
    expect(sender.entries(view(null)).length).toBe(1);
    const next = sender.entries(view({ ...first, team: 1 })).map((e) => e.id);
    expect(next[0]).toBe(one[0]);
    expect(next[1]).not.toBe(one[1]);
  });
});
