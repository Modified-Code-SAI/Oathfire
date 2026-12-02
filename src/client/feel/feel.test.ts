import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { Feel, type FeelContext, Punch, STREAK_GAP, THROWS } from './feel';

const ME = 1, FOE = 2, THRALL = 99;
const at = { x: 0, y: 0, z: 0 };

const setup = () => {
  let shaken = 0;
  const feel = new Feel({ shake: (n) => (shaken += n) });
  const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: (u) => u !== THRALL };
  return { feel, ctx, shaken: () => shaken };
};

const fire = (ability: string): SimEvent => ({ type: 'fire', unit: ME, ability: ability as never, origin: at, dir: at, projectile: 0 });
const hit = (target: number, amount: number, killed = false, ability = 'hurledAxe'): SimEvent => ({ type: 'damage', target, source: ME, amount, absorbed: 0, pos: at, ability, killed });

/** The highest the eye tips over the next half second. */
const peakPitch = (feel: Feel): number => {
  let peak = 0;
  for (let i = 0; i < 30; i++) {
    feel.step(1 / 60);
    peak = Math.max(peak, Math.abs(feel.pitch));
  }
  return peak;
};

describe('Punch', () => {
  it('reaches its peak after one over its rate, then settles home without overshooting', () => {
    const p = new Punch(20);
    p.punch(2);
    let peak = 0, peakAt = 0, low = 0;
    for (let t = 0; t < 1; t += 1 / 240) {
      const x = p.step(1 / 240);
      if (x > peak) [peak, peakAt] = [x, t];
      low = Math.min(low, x);
    }
    expect(peak).toBeCloseTo(2, 1);
    expect(peakAt).toBeCloseTo(1 / 20, 1);
    expect(low).toBeGreaterThanOrEqual(0);
    expect(Math.abs(p.x)).toBeLessThan(0.01);
  });

  it('stays steady through a long frame', () => {
    const p = new Punch(25);
    p.punch(1);
    for (let i = 0; i < 5; i++) expect(Math.abs(p.step(0.1))).toBeLessThan(1.1);
  });
});

describe('Feel', () => {
  it('kicks the eye harder for a heavy axe than for a light knife', () => {
    const axe = setup(), knife = setup();
    axe.feel.handle(fire('hurledAxe'), axe.ctx);
    knife.feel.handle(fire('knife'), knife.ctx);
    const a = peakPitch(axe.feel), k = peakPitch(knife.feel);
    expect(a).toBeGreaterThan(k * 3);
    // About a degree and a half for the axe: plain to see, never enough to lose the target.
    expect(a).toBeGreaterThan(1.2 * (Math.PI / 180));
    expect(a).toBeLessThan(2 * (Math.PI / 180));
  });

  it('has a weight for every shot a hero can throw', () => {
    for (const kind of ['cinderBolt', 'hurledAxe', 'returningAxe', 'sparkFan', 'thrownRing', 'lingeringCinder', 'hatchet', 'noonstar', 'marrowLance', 'knucklebone', 'corpseCandle', 'knife', 'venomBlade', 'barbedKnife', 'hemlockFlask', 'giftBlade', 'thorn', 'longthorn', 'rebuke', 'tithe', 'skyfork']) {
      expect(THROWS[kind], kind).toBeDefined();
    }
  });

  it('counts three darts let go in one instant as one throw', () => {
    const one = setup(), three = setup();
    one.feel.handle(fire('thorn'), one.ctx);
    for (let i = 0; i < 3; i++) three.feel.handle(fire('thorn'), three.ctx);
    expect(peakPitch(three.feel)).toBeCloseTo(peakPitch(one.feel), 6);
  });

  it('ignores shots thrown by anyone else', () => {
    const { feel, ctx } = setup();
    feel.handle({ ...fire('hurledAxe'), unit: FOE } as SimEvent, ctx);
    expect(peakPitch(feel)).toBe(0);
  });

  it('holds the arms still for a moment when a blow lands, and not when it misses', () => {
    const { feel, ctx } = setup();
    feel.handle({ type: 'melee', unit: ME, ability: 'elderbear', hits: 0 }, ctx);
    expect(feel.holding).toBe(false);
    feel.handle({ type: 'melee', unit: ME, ability: 'elderbear', hits: 1 }, ctx);
    // Not until the swing on screen reaches the target...
    expect(feel.holding).toBe(false);
    feel.step(0.06);
    expect(feel.holding).toBe(false);
    // ...and then it stops dead in it.
    feel.step(0.07);
    expect(feel.holding).toBe(true);
    // The arms all but stop while held, then go on at full pace.
    expect(feel.armsDt(1 / 60)).toBeLessThan(0.002);
    let frames = 1;
    while (feel.holding) {
      feel.armsDt(1 / 60);
      frames++;
    }
    expect(frames).toBeGreaterThanOrEqual(5);
    expect(frames).toBeLessThanOrEqual(7);
    expect(feel.armsDt(1 / 60)).toBeCloseTo(1 / 60, 6);
  });

  it('holds a bear\'s swipe longer than a cat\'s rake', () => {
    const bear = setup(), cat = setup();
    bear.feel.handle({ type: 'melee', unit: ME, ability: 'elderbear', hits: 1 }, bear.ctx);
    cat.feel.handle({ type: 'melee', unit: ME, ability: 'direCat', hits: 1 }, cat.ctx);
    bear.feel.step(0.2);
    cat.feel.step(0.2);
    const held = (f: Feel): number => {
      let n = 0;
      while (f.holding) {
        f.armsDt(1 / 240);
        n++;
      }
      return n;
    };
    expect(held(bear.feel)).toBeGreaterThan(held(cat.feel) * 1.5);
  });

  it('counts a run of defeats, each within a few seconds of the last', () => {
    const { feel, ctx } = setup();
    expect(feel.handle(hit(FOE, 500, true), ctx)).toBe(true);
    expect(feel.streak).toBe(1);
    feel.step(1);
    feel.handle(hit(FOE + 10, 500, true), ctx);
    expect(feel.streak).toBe(2);
    feel.step(STREAK_GAP - 0.5);
    feel.handle(hit(FOE + 11, 500, true), ctx);
    expect(feel.streak).toBe(3);
    feel.step(STREAK_GAP + 0.5);
    feel.handle(hit(FOE + 12, 500, true), ctx);
    expect(feel.streak).toBe(1);
  });

  it('does not count a summoned thing, a hit that does not finish, or a defeat by someone else', () => {
    const { feel, ctx } = setup();
    expect(feel.handle(hit(THRALL, 500, true), ctx)).toBe(false);
    expect(feel.handle(hit(FOE, 500, false), ctx)).toBe(false);
    expect(feel.handle({ ...hit(FOE, 500, true), source: FOE + 1 } as SimEvent, ctx)).toBe(false);
    expect(feel.streak).toBe(0);
  });

  it('ends the run when the player falls', () => {
    const { feel, ctx } = setup();
    feel.handle(hit(FOE, 500, true), ctx);
    feel.handle({ type: 'death', unit: ME, pos: at, killer: FOE }, ctx);
    feel.handle(hit(FOE + 1, 500, true), ctx);
    expect(feel.streak).toBe(1);
  });

  it('throws the view wide and shakes it when the ultimate is let go', () => {
    const { feel, shaken } = setup();
    feel.ultimate();
    let widest = 0;
    for (let i = 0; i < 60; i++) {
      feel.step(1 / 60);
      widest = Math.max(widest, feel.fov);
    }
    expect(widest).toBeGreaterThan(6);
    expect(shaken()).toBeGreaterThan(0.2);
    // And it is back to the player's own view within a second and a half.
    for (let i = 0; i < 30; i++) feel.step(1 / 60);
    expect(Math.abs(feel.fov)).toBeLessThan(0.3);
  });

  it('stops dead with a charge that lands, once for all it hits in one instant', () => {
    const { feel, ctx, shaken } = setup();
    feel.handle(hit(FOE, 300, false, 'bullRush'), ctx);
    feel.handle(hit(FOE + 1, 300, false, 'bullRush'), ctx);
    expect(feel.holding).toBe(true);
    expect(shaken()).toBeCloseTo(0.28, 6);
  });

  it('makes the landing of a Killing Mark a moment of its own', () => {
    let lit = 0;
    const feel = new Feel({ shake: () => {}, flash: (_c, n) => (lit = n) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    feel.handle(hit(FOE, 1500, false, 'killingMark'), ctx);
    expect(feel.holding).toBe(true);
    expect(lit).toBeGreaterThan(0.4);
    let tightest = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      tightest = Math.min(tightest, feel.fov);
    }
    expect(tightest).toBeLessThan(-3);
  });

  it('rumbles a held flame a little with each pulse, never enough to spoil the aim', () => {
    const { feel, ctx } = setup();
    let most = 0;
    for (let i = 0; i < 30; i++) {
      if (i % 6 === 0) feel.handle({ type: 'ray', unit: ME, ability: 'kilnbreath', from: at, to: at, hits: 1 }, ctx);
      feel.step(1 / 60);
      most = Math.max(most, Math.abs(feel.pitch), Math.abs(feel.roll));
    }
    expect(most).toBeGreaterThan(0.05 * (Math.PI / 180));
    expect(most).toBeLessThan(0.4 * (Math.PI / 180));
  });

  it('opens the view with a cat\'s pounce, and brings a bear down hard once it has risen into view', () => {
    const cat = setup();
    const shift = (ability: string): SimEvent => ({ type: 'cast', unit: ME, ability: ability as never, pos: at, dir: at, target: null });
    cat.feel.handle({ type: 'stance', unit: ME, stance: 'cat' }, cat.ctx);
    cat.feel.handle(shift('direCat'), cat.ctx);
    let wide = 0;
    for (let i = 0; i < 20; i++) {
      cat.feel.step(1 / 60);
      wide = Math.max(wide, cat.feel.fov);
    }
    expect(wide).toBeGreaterThan(2.5);

    const bear = setup();
    bear.feel.handle({ type: 'stance', unit: ME, stance: 'bear' }, bear.ctx);
    bear.feel.handle(shift('elderbear'), bear.ctx);
    const before = bear.shaken();
    // Nothing much while the hands leave: once the bear's head is up, the eye drops with its weight and the view shakes.
    for (let i = 0; i < 30; i++) bear.feel.step(1 / 60);
    expect(Math.abs(bear.feel.pitch)).toBeLessThan(0.2 * (Math.PI / 180));
    bear.feel.beastUp('bear');
    let dip = 0;
    for (let i = 0; i < 30; i++) {
      bear.feel.step(1 / 60);
      dip = Math.min(dip, bear.feel.pitch);
    }
    expect(dip).toBeLessThan(-1.5 * (Math.PI / 180));
    expect(bear.shaken() - before).toBeGreaterThan(0.25);
  });

  it('lifts the eye on leaving a beast\'s shape, and not on leaving any other stance', () => {
    const druid = setup(), rogue = setup();
    druid.feel.handle({ type: 'stance', unit: ME, stance: 'cat' }, druid.ctx);
    druid.feel.handle({ type: 'stance', unit: ME, stance: '' }, druid.ctx);
    rogue.feel.handle({ type: 'stance', unit: ME, stance: 'veiled' }, rogue.ctx);
    rogue.feel.handle({ type: 'stance', unit: ME, stance: '' }, rogue.ctx);
    expect(peakPitch(druid.feel)).toBeGreaterThan(0.4 * (Math.PI / 180));
    expect(peakPitch(rogue.feel)).toBe(0);
  });

  it('lights a held flame with a push of heat, warms the edges of sight as it pours, and coughs when it runs dry', () => {
    const { feel, ctx } = setup();
    feel.handle({ type: 'channelStart', unit: FOE, ability: 'kilnbreath', target: 0 }, ctx);
    for (let i = 0; i < 30; i++) feel.step(1 / 60);
    // Someone else's flame warms nobody's eyes.
    expect(feel.heat).toBe(0);
    feel.handle({ type: 'channelStart', unit: ME, ability: 'kilnbreath', target: 0 }, ctx);
    let squeeze = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      squeeze = Math.min(squeeze, feel.fov);
    }
    expect(squeeze).toBeLessThan(-0.8);
    expect(feel.heat).toBeGreaterThan(0.1);
    feel.flameOut(true);
    for (let i = 0; i < 30; i++) feel.step(1 / 60);
    expect(feel.heat).toBe(0);

    const dry = setup(), letGo = setup();
    dry.feel.flameOut(true);
    letGo.feel.flameOut(false);
    expect(peakPitch(dry.feel)).toBeGreaterThan(peakPitch(letGo.feel) * 2.5);
    expect(dry.shaken()).toBeGreaterThan(0);
  });
});
