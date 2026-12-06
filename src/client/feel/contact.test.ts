import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { Contact } from './contact';
import { blowOf } from './feel';

const ME = 1, FOE = 7, OTHER = 9;
const at = { x: 0, y: 1, z: 0 };
const hit = (target: number, ability: string, extra: Partial<Extract<SimEvent, { type: 'damage' }>> = {}): SimEvent =>
  ({ type: 'damage', target, source: ME, amount: 300, absorbed: 0, pos: at, ability, killed: false, ...extra }) as SimEvent;
const swing = (ability: string, hits: number, unit = ME): SimEvent => ({ type: 'melee', unit, ability, hits });

/** Steps the queue on frame by frame for so many seconds, writing down what is told and when. */
const runOn = (c: Contact, seconds: number, frame = 1 / 120): { ev: SimEvent; t: number; stopped: number[] }[] => {
  const told: { ev: SimEvent; t: number; stopped: number[] }[] = [];
  for (let t = frame; t <= seconds + 1e-9; t += frame) {
    for (const ev of c.sort([], ME, frame)) told.push({ ev, t, stopped: c.stopped.map((s) => s.unit) });
  }
  return told;
};

describe("the player's own blows", () => {
  it('pass everything else straight through, in order', () => {
    const c = new Contact();
    const events = [hit(FOE, 'cinderBolt'), swing('tollingMace', 0), hit(FOE, 'knifework', { source: OTHER }), swing('knifework', 1, OTHER)];
    expect(c.sort(events, ME, 1 / 60)).toEqual(events);
    expect(runOn(c, 0.5)).toEqual([]);
  });

  it('are told when the mace reaches the foe on screen, and hold the foe as long as the arms', () => {
    const c = new Contact();
    const blow = hit(FOE, 'tollingMace');
    const now = c.sort([blow, swing('tollingMace', 1)], ME, 1 / 60);
    // The swing is told at once; what it did waits.
    expect(now.map((e) => e.type)).toEqual(['melee']);
    const told = runOn(c, 0.3);
    expect(told.length).toBe(1);
    expect(told[0]!.ev).toBe(blow);
    expect(told[0]!.t).toBeCloseTo(blowOf('tollingMace').at, 2);
    expect(told[0]!.stopped).toEqual([FOE]);
  });

  it("wait each by their own weapon: a bear's swipe longer than a knife", () => {
    const when = (ability: string): number => {
      const c = new Contact();
      c.sort([hit(FOE, ability), swing(ability, 1)], ME, 1 / 60);
      return runOn(c, 0.3)[0]!.t;
    };
    expect(when('elderbear')).toBeGreaterThan(when('knifework') + 0.04);
  });

  it('hold back everything the blow did, and only that', () => {
    const c = new Contact();
    const effect: SimEvent = { type: 'effect', unit: FOE, kind: 'dot', ability: 'knifework', source: ME, duration: 3 };
    const shieldHit: SimEvent = { type: 'barrierHit', barrier: 3, source: ME, amount: 200, pos: at, ability: 'knifework', broken: false };
    const bolt = hit(OTHER, 'venomFan');
    const now = c.sort([hit(FOE, 'knifework'), effect, shieldHit, bolt, swing('knifework', 1)], ME, 1 / 60);
    expect(now).toEqual([bolt, swing('knifework', 1)]);
    expect(runOn(c, 0.2).map((t) => t.ev.type)).toEqual(['damage', 'effect', 'barrierHit']);
  });

  it('strike a foe down when the blow lands, with no hold on the fallen', () => {
    const c = new Contact();
    const death: SimEvent = { type: 'death', unit: FOE, pos: at, killer: ME };
    const now = c.sort([hit(FOE, 'tollingMace', { killed: true }), death, swing('tollingMace', 1)], ME, 1 / 60);
    expect(now.map((e) => e.type)).toEqual(['melee']);
    const told = runOn(c, 0.3);
    expect(told.map((t) => t.ev.type)).toEqual(['damage', 'death']);
    expect(told[0]!.t).toBe(told[1]!.t);
    expect(told[0]!.stopped).toEqual([]);
  });

  it('leave a foe struck down by something else to fall at once', () => {
    const c = new Contact();
    const death: SimEvent = { type: 'death', unit: OTHER, pos: at, killer: ME };
    const now = c.sort([hit(OTHER, 'cinderBolt', { killed: true }), death, hit(FOE, 'tollingMace'), swing('tollingMace', 1)], ME, 1 / 60);
    expect(now.map((e) => e.type)).toEqual(['damage', 'death', 'melee']);
  });

  it('tell everything still held back when the match is over', () => {
    const c = new Contact();
    c.sort([hit(FOE, 'tollingMace'), swing('tollingMace', 1)], ME, 1 / 60);
    expect(c.flush().map((e) => e.type)).toEqual(['damage']);
    expect(runOn(c, 0.3)).toEqual([]);
  });
});
