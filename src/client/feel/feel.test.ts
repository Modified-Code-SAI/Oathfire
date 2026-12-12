import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../sim/types';
import { BARRIER_SHATTER_LIGHT, DAWN_RUSH, DRAIN, DUSKFALL, EARTHLIGHT, Feel, type FeelContext, FROSTLIGHT, HALLOW, LEAFLIGHT, MEND, MENDLIGHT, MORNLIGHT, HEAT, IRONLIGHT, Punch, STEELLIGHT, SPRINGLIGHT, STORMLIGHT, STREAK_GAP, STRUCK, THROWS, VEIL, WaysBack, HERO_LIGHT, heroOfAbility } from './feel';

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

  it('snatches the view in when a lance of the player\'s goes through a second body, harder for each after', () => {
    const lance = (projectile: number, tick: number): SimEvent => ({ type: 'fire', unit: ME, ability: 'marrowLance', origin: at, dir: at, projectile });
    const through = (projectile: number, hitUnit: number | null): SimEvent => ({ type: 'impact', kind: 'marrowLance', pos: at, normal: at, hitUnit, projectile });
    const squeeze = (feel: Feel): number => {
      let low = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        low = Math.min(low, feel.fov);
      }
      return low;
    };
    const one = setup(), two = setup(), three = setup();
    for (const s of [one, two, three]) {
      s.feel.handle(lance(7, 10), s.ctx);
      for (let i = 0; i < 30; i++) s.feel.step(1 / 60);
    }
    one.feel.handle(through(7, FOE), one.ctx);
    two.feel.handle(through(7, FOE), two.ctx);
    two.feel.handle(through(7, 3), two.ctx);
    three.feel.handle(through(7, FOE), three.ctx);
    three.feel.handle(through(7, 3), three.ctx);
    three.feel.handle(through(7, 4), three.ctx);
    // Through one body is only a hit; through two it is felt, and through three more so.
    expect(squeeze(one.feel)).toBe(0);
    const twice = squeeze(two.feel);
    expect(twice).toBeLessThan(-0.6);
    expect(squeeze(three.feel)).toBeLessThan(twice * 1.5);
    expect(two.shaken()).toBeGreaterThan(0);
    // Someone else's lance, and a lance that stops in a wall, are not the player's to feel.
    const other = setup();
    other.feel.handle({ ...lance(8, 10), unit: FOE } as SimEvent, other.ctx);
    other.feel.handle(through(8, 3), other.ctx);
    other.feel.handle(through(8, 4), other.ctx);
    expect(squeeze(other.feel)).toBe(0);
  });

  it('leans in as a drain takes hold, glows at the edges as it drinks, swells with each draught, and darkens the drained', () => {
    const { feel, ctx } = setup();
    feel.handle({ type: 'channelStart', unit: FOE, ability: 'witheringGrasp', target: ME }, ctx);
    for (let i = 0; i < 30; i++) feel.step(1 / 60);
    expect(feel.drink).toBe(0);
    feel.handle({ type: 'channelStart', unit: ME, ability: 'witheringGrasp', target: FOE }, ctx);
    let squeeze = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      squeeze = Math.min(squeeze, feel.fov);
    }
    expect(squeeze).toBeLessThan(-0.6);
    const held = feel.drink;
    expect(held).toBeGreaterThan(0.08);
    feel.handle(hit(FOE, 75, false, 'witheringGrasp'), ctx);
    feel.step(1 / 60);
    expect(feel.drink).toBeGreaterThan(held + 0.05);
    for (let i = 0; i < 60; i++) feel.step(1 / 60);
    // Drawn dry: a great swell.
    feel.handle(hit(FOE, 75, true, 'witheringGrasp'), ctx);
    feel.step(1 / 60);
    expect(feel.drink).toBeGreaterThan(held + 0.2);
    feel.handle({ type: 'channelEnd', unit: ME, ability: 'witheringGrasp' }, ctx);
    for (let i = 0; i < 90; i++) feel.step(1 / 60);
    expect(feel.drink).toBeLessThan(0.01);

    // The one drained: the edges of their sight darken with each draught taken from them, and clear again.
    const victim = setup();
    victim.feel.handle({ type: 'damage', target: ME, source: FOE, amount: 75, absorbed: 0, pos: at, ability: 'witheringGrasp', killed: false }, victim.ctx);
    victim.feel.step(1 / 60);
    expect(victim.feel.drained).toBeGreaterThan(0.15);
    for (let i = 0; i < 120; i++) victim.feel.step(1 / 60);
    expect(victim.feel.drained).toBe(0);
  });

  it('gives the player a breath of relief and a warm glow when a friend\'s chorus reaches them, as its light arrives', () => {
    const chorus = (unit: number, x: number): SimEvent => ({ type: 'burst', unit, ability: 'chorusOfDawn', pos: { x, y: 0, z: 0 }, radius: 45, hits: 3 });
    const flashes: number[] = [];
    const feel = new Feel({ shake: () => {}, flash: (color, amount) => flashes.push(amount) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    // A chorus that did not reach the player (no cleanse of theirs this tick) is not theirs to feel.
    feel.handle(chorus(FOE, 3), ctx);
    for (let i = 0; i < 30; i++) feel.step(1 / 60);
    expect(flashes).toHaveLength(0);
    // Reached from 18 metres off: nothing at once, then the view opens and the edges warm when it arrives.
    feel.handle({ type: 'cleanse', unit: ME }, ctx);
    feel.handle(chorus(FOE, 18), ctx);
    feel.step(1 / 60);
    expect(flashes).toHaveLength(0);
    let widest = 0;
    for (let i = 0; i < 40; i++) {
      feel.step(1 / 60);
      widest = Math.max(widest, feel.fov);
    }
    expect(flashes).toHaveLength(1);
    expect(widest).toBeGreaterThan(1.5);
    // The player's own chorus is told by the ultimate's own moment, not this.
    const own = new Feel({ shake: () => {}, flash: (color, amount) => flashes.push(amount) });
    own.handle({ type: 'cleanse', unit: ME }, ctx);
    own.handle(chorus(ME, 0), ctx);
    for (let i = 0; i < 40; i++) own.step(1 / 60);
    expect(flashes).toHaveLength(1);
  });

  it('knows a step through space that goes back to where the same hero last stepped from', () => {
    const ways = new WaysBack();
    const a = { x: 0, y: 0, z: 17 }, b = { x: 0, y: 0.12, z: 3 }, c = { x: 4, y: 0.12, z: 3 };
    expect(ways.step(ME, a, b)).toBe(false);
    // Another hero landing on the spot is not her going back.
    expect(ways.step(FOE, c, a)).toBe(false);
    expect(ways.step(ME, b, a)).toBe(true);
    // Once back, the way is spent: stepping out again and landing near is a new step.
    expect(ways.step(ME, a, c)).toBe(false);
    expect(ways.step(ME, c, { x: 0.2, y: 0, z: 17 })).toBe(false);
  });

  it('leans after a Duskstep going out, and snatches the eye in with a flash of dusk on the way back', () => {
    const flashes: Array<[number, number]> = [];
    let shaken = 0;
    const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    const a = { x: 0, y: 0, z: 17 }, b = { x: 0, y: 0.12, z: 3 };
    feel.handle({ type: 'teleport', unit: ME, from: a, to: b }, ctx);
    expect(feel.steppedBack).toBe(false);
    let lowest = 0;
    for (let i = 0; i < 20; i++) {
      feel.step(1 / 60);
      lowest = Math.min(lowest, feel.pitch);
      // Going out, the view is thrown wide elsewhere; here it is never drawn in.
      expect(feel.fov).toBeGreaterThanOrEqual(0);
    }
    expect(lowest).toBeLessThan(-0.3 * (Math.PI / 180));
    expect(flashes).toHaveLength(0);
    for (let i = 0; i < 60; i++) feel.step(1 / 60);

    // A foe's step back is not the player's.
    feel.handle({ type: 'teleport', unit: FOE, from: b, to: a }, ctx);
    expect(feel.steppedBack).toBe(false);
    feel.handle({ type: 'teleport', unit: ME, from: b, to: a }, ctx);
    expect(feel.steppedBack).toBe(true);
    let tightest = 0, rolled = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      tightest = Math.min(tightest, feel.fov);
      rolled = Math.max(rolled, Math.abs(feel.roll));
    }
    expect(tightest).toBeLessThan(-2.5);
    expect(rolled).toBeGreaterThan(1 * (Math.PI / 180));
    expect(flashes).toEqual([[VEIL, expect.closeTo(0.6, 2)]]);
    expect(shaken).toBeGreaterThan(0.08);
  });

  it('tears the shroud away with a blow struck out of it, and only thins it when it runs out', () => {
    const veil = (stance: string): SimEvent => ({ type: 'stance', unit: ME, stance });
    const run = (struck: boolean) => {
      const flashes: number[] = [];
      const feel = new Feel({ shake: () => {}, flash: (_c, amount) => flashes.push(amount) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      feel.handle(veil('veiled'), ctx);
      ctx.tick = 200;
      if (struck) feel.handle(fire('knife'), ctx);
      feel.handle(veil(''), ctx);
      let tightest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        tightest = Math.min(tightest, feel.fov);
      }
      return { flashes, tightest };
    };
    const ambush = run(true), lifted = run(false);
    expect(ambush.flashes).toHaveLength(1);
    expect(ambush.flashes[0]).toBeGreaterThan(0.45);
    expect(ambush.tightest).toBeLessThan(-1.2);
    expect(lifted.flashes).toHaveLength(1);
    expect(lifted.flashes[0]).toBeLessThan(0.3);
    expect(lifted.tightest).toBeGreaterThan(-0.2);
    // Leaving any other stance is not leaving the shroud.
    const flashes: number[] = [];
    const feel = new Feel({ shake: () => {}, flash: (_c, amount) => flashes.push(amount) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    feel.handle(veil('shield'), ctx);
    feel.handle(fire('knife'), ctx);
    feel.handle(veil(''), ctx);
    expect(flashes).toHaveLength(0);
  });

  it('dips the eye as her own wall of light goes in, harder for a great one, and jolts it when that wall is broken', () => {
    const wall = (barrier: number, kind: string, owner = ME): SimEvent => ({ type: 'barrier', barrier, kind: kind as never, owner, team: 0, pos: at, yaw: 0, halfWidth: 3.5, halfHeight: 2, duration: 6 });
    const end = (barrier: number, reason: 'broken' | 'expired'): SimEvent => ({ type: 'barrierEnd', barrier, kind: 'lightwall', reason });
    const run = (events: SimEvent[]) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      for (const ev of events) feel.handle(ev, ctx);
      let lowest = 0, tightest = 0, rolled = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
        rolled = Math.max(rolled, Math.abs(feel.roll));
      }
      return { flashes, shaken, lowest, tightest, rolled };
    };
    const light = run([wall(5, 'lightwall')]), great = run([wall(5, 'curtainOfDay')]);
    expect(light.lowest).toBeLessThan(-0.5 * (Math.PI / 180));
    expect(great.lowest).toBeLessThan(light.lowest);
    expect(great.shaken).toBeGreaterThan(light.shaken);
    expect(light.flashes).toEqual([[HALLOW, expect.closeTo(0.2, 2)]]);
    // A foe's wall, or a warrior's shield, is not hers.
    expect(run([wall(5, 'lightwall', FOE)]).shaken).toBe(0);
    expect(run([wall(5, 'towerShield')]).shaken).toBe(0);
    // Broken in front of her: the view snatched in, rolled, and a flash of its light. Run out, nothing more.
    const broken = run([wall(5, 'lightwall'), end(5, 'broken')]);
    const gone = run([wall(5, 'lightwall'), end(5, 'expired')]);
    expect(broken.tightest).toBeLessThan(-1.2);
    expect(broken.rolled).toBeGreaterThan(0.6 * (Math.PI / 180));
    expect(broken.flashes).toHaveLength(2);
    expect(gone.flashes).toHaveLength(1);
    expect(gone.tightest).toBe(0);
    // A foe's wall broken is not felt as hers.
    expect(run([wall(6, 'lightwall', FOE), end(6, 'broken')]).tightest).toBe(0);
  });

  it('glints at the edges of sight when a blow cannot hurt the player, once for a spray of them', () => {
    const flashes: Array<[number, number]> = [];
    const feel = new Feel({ shake: () => {}, flash: (color, amount) => flashes.push([color, amount]) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    const turned = (target: number): SimEvent => ({ type: 'immune', target, source: FOE, pos: at, ability: 'cinderBolt' });
    feel.handle(turned(ME), ctx);
    feel.handle(turned(ME), ctx);
    ctx.tick = 13;
    feel.handle(turned(ME), ctx);
    feel.handle(turned(FOE), ctx);
    expect(flashes).toEqual([[HALLOW, expect.closeTo(0.18, 2)]]);
    ctx.tick = 30;
    feel.handle(turned(ME), ctx);
    expect(flashes).toHaveLength(2);
  });

  it('snatches the view in a little more for each jump of the player\'s own Skyfork', () => {
    const fork = (unit: number): SimEvent => ({ type: 'arc', unit, ability: 'skyfork', from: at, to: at });
    const tightest = (events: SimEvent[]) => {
      const { feel, ctx } = setup();
      for (const ev of events) feel.handle(ev, ctx);
      let low = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        low = Math.min(low, feel.fov);
      }
      return low;
    };
    const one = tightest([fork(ME)]), two = tightest([fork(ME), fork(ME)]);
    expect(one).toBeLessThan(-0.4);
    expect(two).toBeLessThan(one - 0.5);
    expect(tightest([fork(FOE), fork(FOE)])).toBe(0);
  });

  it('jolts the eye with each crack of the player\'s own Stormleash, as with a held beam, and never for a foe\'s', () => {
    const crack = (unit: number): SimEvent => ({ type: 'arc', unit, ability: 'stormleash', from: at, to: at });
    const most = (unit: number) => {
      const { feel, ctx } = setup();
      let top = 0;
      for (let i = 0; i < 36; i++) {
        if (i % 12 === 0) feel.handle(crack(unit), ctx);
        feel.step(1 / 60);
        top = Math.max(top, Math.abs(feel.pitch), Math.abs(feel.roll));
      }
      return top;
    };
    expect(most(ME)).toBeGreaterThan(0.2 * (Math.PI / 180));
    expect(most(ME)).toBeLessThan(0.6 * (Math.PI / 180));
    expect(most(FOE)).toBe(0);
  });

  it('braces the druid as bark closes over him, the view drawn in and green at the edges', () => {
    const flashes: Array<[number, number]> = [];
    let shaken = 0;
    const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    feel.handle({ type: 'cast', unit: ME, ability: 'brambleHide', pos: at, dir: at, target: null }, ctx);
    let lowest = 0, tightest = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      lowest = Math.min(lowest, feel.pitch);
      tightest = Math.min(tightest, feel.fov);
    }
    expect(lowest).toBeLessThan(-0.3 * (Math.PI / 180));
    expect(tightest).toBeLessThan(-0.8);
    expect(shaken).toBeGreaterThan(0);
    expect(flashes).toHaveLength(1);
  });

  it('draws the view in by a flicker when a light shot of the player\'s lands, a little more for a harder one', () => {
    const tightest = (events: Array<[SimEvent, number]>) => {
      const { feel, ctx } = setup();
      for (const [ev, tick] of events) feel.handle(ev, { ...ctx, tick });
      let low = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        low = Math.min(low, feel.fov);
      }
      return low;
    };
    const thorn = tightest([[hit(FOE, 95, false, 'thornVolley'), 10]]);
    const knife = tightest([[hit(FOE, 185, false, 'throwingKnives'), 10]]);
    const axe = tightest([[hit(FOE, 520), 10]]);
    expect(thorn).toBeLessThan(-0.2);
    expect(knife).toBeLessThan(thorn);
    // Lighter than the catch of breath a heavy one gives.
    expect(axe).toBeLessThan(knife - 0.2);
    // A spray landing in one instant is one flicker; the next one a few ticks on is another.
    expect(tightest([[hit(FOE, 180, false, 'sparkFan'), 10], [hit(FOE, 180, false, 'sparkFan'), 10]])).toBeCloseTo(tightest([[hit(FOE, 180, false, 'sparkFan'), 10]]), 6);
    expect(tightest([[hit(FOE, 180, false, 'sparkFan'), 10], [hit(FOE, 180, false, 'sparkFan'), 16]])).toBeLessThan(tightest([[hit(FOE, 180, false, 'sparkFan'), 10]]) - 0.05);
    // The rogue's poisoned throws land the same way; the poison after them does not.
    expect(tightest([[hit(FOE, 110, false, 'venomFan'), 10]])).toBeLessThan(-0.2);
    expect(tightest([[hit(FOE, 35, false, 'venom'), 10]])).toBe(0);
    // The ground left burning is not the bolt landing, and a bleed is not a shot.
    expect(tightest([[hit(FOE, 60, false, 'lingeringCinder'), 10]])).toBe(0);
    expect(tightest([[hit(FOE, 340, false, 'lingeringCinder'), 10]])).toBeLessThan(-0.3);
    expect(tightest([[hit(FOE, 40, false, 'bleed'), 10]])).toBe(0);
    // Someone else's.
    expect(tightest([[{ ...hit(FOE, 95, false, 'thornVolley'), source: FOE } as SimEvent, 10]])).toBe(0);
  });

  it('throws the eye up on a Galeleap, and comes down with weight on its landing only', () => {
    const { feel, ctx, shaken } = setup();
    const land: SimEvent = { type: 'land', unit: ME, speed: 14 };
    // An ordinary landing is the arms' and the camera's own business, not the leap's.
    feel.handle(land, ctx);
    expect(shaken()).toBe(0);
    feel.handle({ type: 'cast', unit: ME, ability: 'galeleap', pos: at, dir: at, target: null }, ctx);
    let highest = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      highest = Math.max(highest, feel.pitch);
    }
    expect(highest).toBeGreaterThan(1 * (Math.PI / 180));
    const before = shaken();
    feel.handle(land, ctx);
    let lowest = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      lowest = Math.min(lowest, feel.pitch);
    }
    expect(lowest).toBeLessThan(-0.8 * (Math.PI / 180));
    expect(shaken() - before).toBeGreaterThan(0.05);
    // Once only.
    const after = shaken();
    feel.handle(land, ctx);
    expect(shaken()).toBe(after);
  });

  it('cracks a Thunderhead coming down over everyone near it, harder close by', () => {
    const felt = (z: number) => {
      const flashes: number[] = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => color === STORMLIGHT && flashes.push(amount) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      feel.handle({ type: 'summon', unit: 40, kind: 'thunderheadTotem', owner: FOE, team: 1, pos: { x: 0, y: 0, z }, duration: 8 }, ctx);
      return { shaken, flash: flashes[0] ?? 0 };
    };
    const close = felt(4), far = felt(30), beyond = felt(60);
    expect(close.shaken).toBeGreaterThan(far.shaken * 2);
    expect(close.flash).toBeGreaterThan(0.3);
    expect(beyond.shaken).toBe(0);
    expect(beyond.flash).toBe(0);
  });

  it('takes each blow on the warrior\'s own shield in the arm, a heavy one more, and jolts when it breaks', () => {
    const raised = (barrier: number, owner = ME): SimEvent => ({ type: 'barrier', barrier, kind: 'towerShield', owner, team: 0, pos: at, yaw: 0, halfWidth: 1.25, halfHeight: 1.3, duration: 0 });
    const blow = (barrier: number, amount: number, broken = false): SimEvent => ({ type: 'barrierHit', barrier, source: FOE, amount, pos: at, ability: 'cinderBolt', broken });
    const end = (barrier: number, reason: 'broken' | 'dropped'): SimEvent => ({ type: 'barrierEnd', barrier, kind: 'towerShield', reason });
    const run = (events: SimEvent[]) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      for (const ev of events) feel.handle(ev, ctx);
      let lowest = 0, tightest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
      }
      return { flashes, shaken, lowest, tightest };
    };
    // Raised: the eye settles a little behind it, without a shake.
    const up = run([raised(4)]);
    expect(up.lowest).toBeLessThan(-0.2 * (Math.PI / 180));
    expect(up.tightest).toBeLessThan(-0.4);
    expect(up.shaken).toBe(0);
    expect(run([raised(4, FOE)]).lowest).toBe(0);
    const light = run([raised(4), blow(4, 120)]), heavy = run([raised(4), blow(4, 600)]);
    expect(light.lowest).toBeLessThan(up.lowest);
    expect(heavy.lowest).toBeLessThan(light.lowest);
    expect(heavy.shaken).toBeGreaterThan(light.shaken);
    // Someone else's shield, or the player's own once lowered, is not felt.
    expect(run([raised(4, FOE), blow(4, 600)]).shaken).toBe(0);
    expect(run([raised(4), end(4, 'dropped'), blow(4, 600)]).shaken).toBe(0);
    // Broken: the view snatched in, and iron at the edges of sight. Lowered, nothing.
    const broken = run([raised(4), blow(4, 300, true), end(4, 'broken')]);
    expect(broken.tightest).toBeLessThan(-1.2);
    expect(broken.flashes).toEqual([[IRONLIGHT, expect.closeTo(0.3, 2)]]);
    expect(run([raised(4), end(4, 'dropped')]).flashes).toHaveLength(0);
  });

  it('throws the eye up on an Avalanche, and brings it down hard on landing', () => {
    const run = (events: SimEvent[]) => {
      const flashes: Array<[number, number]> = [];
      const feel = new Feel({ shake: () => {}, flash: (color, amount) => flashes.push([color, amount]) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      for (const ev of events) feel.handle(ev, ctx);
      let highest = 0, lowest = 0, tightest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        highest = Math.max(highest, feel.pitch);
        lowest = Math.min(lowest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
      }
      return { flashes, highest, lowest, tightest };
    };
    const up = run([{ type: 'cast', unit: ME, ability: 'avalanche', pos: at, dir: at, target: null }]);
    expect(up.highest).toBeGreaterThan(1.2 * (Math.PI / 180));
    const slam = (unit: number): SimEvent => ({ type: 'burst', unit, ability: 'avalanche', pos: at, radius: 6.5, hits: 2 });
    const down = run([slam(ME)]);
    expect(down.lowest).toBeLessThan(-1.4 * (Math.PI / 180));
    expect(down.tightest).toBeLessThan(-1.8);
    expect(down.flashes).toEqual([[IRONLIGHT, expect.closeTo(0.32, 2)]]);
    expect(run([slam(FOE)]).tightest).toBe(0);
  });

  it('feels the warrior\'s own roar in the chest, and glints when a friend\'s roar steels the player', () => {
    const flashes: Array<[number, number]> = [];
    let shaken = 0;
    const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
    const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
    const roar = (unit: number): SimEvent => ({ type: 'burst', unit, ability: 'rallyingRoar', pos: at, radius: 10, hits: 0 });
    const steeled = (source: number): SimEvent => ({ type: 'effect', unit: ME, kind: 'guard', ability: 'rallyingRoar', source, duration: 4 });
    feel.handle(roar(ME), ctx);
    feel.handle(steeled(ME), ctx);
    expect(shaken).toBeGreaterThan(0.1);
    expect(flashes).toEqual([[STEELLIGHT, expect.closeTo(0.24, 2)]]);
    // A friend's roar is not the player's own shout, only the steel of it.
    feel.handle(roar(3), ctx);
    feel.handle(steeled(3), ctx);
    expect(flashes).toEqual([[STEELLIGHT, expect.closeTo(0.24, 2)], [STEELLIGHT, expect.closeTo(0.2, 2)]]);
  });

  it('snatches the view in and throws it aside when the player is run into by a charge', () => {
    const { feel, ctx } = setup();
    feel.handle({ type: 'damage', target: ME, source: FOE, amount: 400, absorbed: 0, pos: at, ability: 'bullRush', killed: false }, ctx);
    let tightest = 0, rolled = 0;
    for (let i = 0; i < 30; i++) {
      feel.step(1 / 60);
      tightest = Math.min(tightest, feel.fov);
      rolled = Math.max(rolled, Math.abs(feel.roll));
    }
    expect(tightest).toBeLessThan(-1.2);
    expect(rolled).toBeGreaterThan(0.8 * (Math.PI / 180));
  });

  describe('the alternate ultimates that strike', () => {
    /** Runs events through a fresh feel and watches it settle for half a second. */
    const run = (events: SimEvent[], where = at) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      const ctx: FeelContext = { me: ME, tick: 10, at: where, mine: (u) => u === ME, counts: () => true };
      for (const ev of events) feel.handle(ev, ctx);
      let lowest = 0, tightest = 0, rolled = 0, drink = 0, drained = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
        rolled = Math.max(rolled, Math.abs(feel.roll));
        drink = Math.max(drink, feel.drink);
        drained = Math.max(drained, feel.drained);
      }
      return { flashes, shaken, lowest, tightest, rolled, drink, drained };
    };
    const cast = (ability: string, unit = ME): SimEvent => ({ type: 'cast', unit, ability, pos: at, dir: at, target: null });
    const burst = (ability: string, hits: number, unit = ME): SimEvent => ({ type: 'burst', unit, ability, pos: at, radius: 9, hits });

    it('raises the eye with the Riftcleave\'s axe, brings it down as the ground breaks, and is felt near the line', () => {
      const swing = run([cast('riftcleave')]);
      expect(swing.lowest).toBe(0);
      expect(swing.shaken).toBe(0);
      expect(run([cast('riftcleave', FOE)]).shaken).toBe(0);
      const call = (unit: number): SimEvent => ({ type: 'strikeCall', unit, strike: 7, kind: 'riftcleave', pos: at, radius: 1.7, delay: 0.55, yaw: 0, length: 20 });
      const land = (hits: number): SimEvent => ({ type: 'strikeLand', strike: 7, kind: 'riftcleave', pos: at, radius: 1.7, yaw: 0, length: 20, hits });
      // The player's own, catching two: a jolt, and broken earth at the edges of sight.
      const own = run([call(ME), land(2)]);
      expect(own.lowest).toBeLessThan(-1.3 * (Math.PI / 180));
      expect(own.tightest).toBeLessThan(-1.5);
      expect(own.flashes).toEqual([[EARTHLIGHT, expect.closeTo(0.3, 2)]]);
      // Catching nobody, the axe still goes into the ground, without the light.
      const missed = run([call(ME), land(0)]);
      expect(missed.lowest).toBeLessThan(-1.3 * (Math.PI / 180));
      expect(missed.flashes).toHaveLength(0);
      // A foe's, felt by the nearest point of its line: beside its far end as much as beside its start.
      const beside = run([call(FOE), land(1)], { x: 3, y: 0, z: -18 });
      const away = run([call(FOE), land(1)], { x: 20, y: 0, z: -10 });
      expect(beside.shaken).toBeGreaterThan(away.shaken * 2);
      expect(beside.flashes).toHaveLength(0);
      expect(run([call(FOE), land(1)], { x: 40, y: 0, z: 0 }).shaken).toBe(0);
    });

    it('feels each coal of an Ember Rain where it lands, by distance', () => {
      const coal = (z: number, hits = 1): SimEvent => ({ type: 'strikeLand', strike: 3, kind: 'ember', pos: { x: 0, y: 0, z }, radius: 3, yaw: 0, length: 0, hits });
      const close = run([coal(3)]), far = run([coal(14)]);
      expect(close.shaken).toBeGreaterThan(far.shaken * 2);
      expect(close.tightest).toBeLessThan(0);
      expect(run([coal(3, 0)]).tightest).toBe(0);
      expect(run([coal(30)]).shaken).toBe(0);
    });

    it('whips the eye round with Hundred Knives, snatching it in more for each foe struck', () => {
      const none = run([burst('hundredKnives', 0)]), one = run([burst('hundredKnives', 1)]), three = run([burst('hundredKnives', 3)]);
      expect(none.rolled).toBeGreaterThan(1.8 * (Math.PI / 180));
      expect(none.tightest).toBe(0);
      expect(three.tightest).toBeLessThan(one.tightest);
      expect(three.flashes).toEqual([[VEIL, expect.closeTo(0.3, 2)]]);
      expect(run([burst('hundredKnives', 3, FOE)]).rolled).toBe(0);
    });

    it('tolls the Dirge of Dusk heavier for each foe struck, and lets dusk fall on a player it strikes', () => {
      const one = run([burst('dirgeOfDusk', 1)]), four = run([burst('dirgeOfDusk', 4)]);
      expect(four.tightest).toBeLessThan(one.tightest);
      expect(one.flashes).toEqual([[DUSKFALL, expect.closeTo(0.34, 2)]]);
      const struck = run([{ type: 'damage', target: ME, source: FOE, amount: 850, absorbed: 0, pos: at, ability: 'dirgeOfDusk', killed: false }]);
      expect(struck.flashes).toEqual([[DUSKFALL, expect.closeTo(0.34, 2)]]);
      expect(struck.tightest).toBeLessThan(-0.9);
    });

    it('heaves the ground as the Bonetide comes up, and swells the green with each draught of the player\'s Pale Acre', () => {
      const tide = run([cast('bonetide')]);
      expect(tide.lowest).toBeLessThan(-0.8 * (Math.PI / 180));
      expect(tide.flashes).toEqual([[DRAIN, expect.closeTo(0.3, 2)]]);
      const draught = (target: number, source: number): SimEvent => ({ type: 'damage', target, source, amount: 110, absorbed: 0, pos: at, ability: 'paleAcre', killed: false });
      const one = run([draught(FOE, ME)]), three = run([draught(FOE, ME), draught(4, ME), draught(5, ME)]);
      expect(one.drink).toBeGreaterThan(0.03);
      expect(three.drink).toBeGreaterThan(one.drink * 2);
      // Standing on a foe's: the player's own edges darken.
      expect(run([draught(ME, FOE)]).drained).toBeGreaterThan(0.2);
      expect(one.drained).toBe(0);
    });
  });
  describe('the alternate ultimates that guard and heal', () => {
    const FRIEND = 3;
    /** Runs events, each at its own tick, through a fresh feel and watches it settle for half a second. */
    const run = (events: Array<[SimEvent, number]>) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      for (const [ev, tick] of events) feel.handle(ev, { me: ME, tick, at, mine: (u) => u === ME, counts: () => true });
      let lowest = 0, highest = 0, tightest = 0, widest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        highest = Math.max(highest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
        widest = Math.max(widest, feel.fov);
      }
      return { flashes, shaken, lowest, highest, tightest, widest };
    };
    const now = (ev: SimEvent): [SimEvent, number] => [ev, 10];
    const cast = (ability: string, unit = ME): [SimEvent, number] => now({ type: 'cast', unit, ability, pos: at, dir: at, target: null });
    const burst = (ability: string, unit = ME): [SimEvent, number] => now({ type: 'burst', unit, ability, pos: at, radius: 10, hits: 2 });
    const effect = (kind: string, ability: string, source: number, duration = 5): [SimEvent, number] => now({ type: 'effect', unit: ME, kind: kind as never, ability, source, duration });
    const ended = (kind: string, ability: string, tick: number): [SimEvent, number] => [{ type: 'effectEnd', unit: ME, kind: kind as never, ability }, tick];

    it('rallies the warrior with Unbroken, and lifts each friend it reaches', () => {
      const own = run([burst('unbroken')]);
      expect(own.tightest).toBeLessThan(-1.2);
      expect(own.highest).toBeGreaterThan(0.3 * (Math.PI / 180));
      expect(own.flashes).toEqual([[HALLOW, expect.closeTo(0.3, 2)]]);
      expect(run([burst('unbroken', FOE)]).flashes).toHaveLength(0);
      // His own steadiness is told by the shout, not again; a friend's is felt.
      expect(run([effect('steady', 'unbroken', ME)]).flashes).toHaveLength(0);
      expect(run([effect('steady', 'unbroken', FRIEND)]).flashes).toEqual([[HALLOW, expect.closeTo(0.24, 2)]]);
    });

    it('crowns the templar with Suncrowned and stirs the shaman with the Walking Storm, opening the view', () => {
      const crown = run([cast('suncrowned')]);
      expect(crown.widest).toBeGreaterThan(2);
      expect(crown.highest).toBeGreaterThan(0.4 * (Math.PI / 180));
      expect(crown.flashes).toEqual([[HALLOW, expect.closeTo(0.4, 2)]]);
      const storm = run([cast('walkingStorm')]);
      expect(storm.widest).toBeGreaterThan(1.8);
      expect(storm.flashes).toEqual([[STORMLIGHT, expect.closeTo(0.36, 2)]]);
      expect(run([cast('suncrowned', FOE)]).widest).toBe(0);
      // Each crack of his storm that finds a foe, sharper for more; one that finds no one is not felt.
      const strike = (hits: number): [SimEvent, number] => now({ type: 'burst', unit: ME, ability: 'walkingStorm', pos: at, radius: 8, hits });
      expect(run([strike(0)]).shaken).toBe(0);
      expect(run([strike(3)]).tightest).toBeLessThan(run([strike(1)]).tightest);
      expect(run([strike(1)]).shaken).toBeGreaterThan(0);
    });

    it('draws the view in as the Moonless Hour falls, and tells a friend it hides whether a blow or the hour ended it', () => {
      const own = run([burst('moonlessHour')]);
      expect(own.tightest).toBeLessThan(-1.8);
      expect(own.flashes).toEqual([[VEIL, expect.closeTo(0.42, 2)]]);
      // Her own dusk is her shroud, felt as the shroud is: nothing more here.
      expect(run([effect('stealth', 'moonlessHour', ME), ended('stealth', 'moonlessHour', 40)]).flashes).toHaveLength(0);
      // A friend hidden: a glint of it, then out with a blow long before the five seconds, or as it runs out.
      const hidden = run([effect('stealth', 'moonlessHour', FRIEND)]);
      expect(hidden.flashes).toEqual([[VEIL, expect.closeTo(0.28, 2)]]);
      const struck = run([effect('stealth', 'moonlessHour', FRIEND), ended('stealth', 'moonlessHour', 70)]);
      expect(struck.flashes[1]).toEqual([VEIL, expect.closeTo(0.55, 2)]);
      expect(struck.lowest).toBeLessThan(0);
      const faded = run([effect('stealth', 'moonlessHour', FRIEND), ended('stealth', 'moonlessHour', 10 + 300)]);
      expect(faded.flashes[1]).toEqual([VEIL, expect.closeTo(0.22, 2)]);
    });

    it('lifts the cleric with her Anoint, and whoever it lands on', () => {
      expect(run([cast('anoint')]).flashes).toEqual([[DAWN_RUSH, expect.closeTo(0.24, 2)]]);
      const anointed = run([effect('hot', 'anoint', FRIEND, 6)]);
      expect(anointed.widest).toBeGreaterThan(2);
      expect(anointed.flashes).toEqual([[DAWN_RUSH, expect.closeTo(0.5, 2)]]);
    });

    it('drives the shaman\'s Deepwell Totem into the ground with spring water at the edges of sight', () => {
      const totem = (owner: number): [SimEvent, number] => now({ type: 'summon', unit: 50, kind: 'deepwellTotem', owner, team: 0, pos: at, duration: 8 });
      const own = run([totem(ME)]);
      expect(own.lowest).toBeLessThan(-0.6 * (Math.PI / 180));
      expect(own.flashes).toEqual([[SPRINGLIGHT, expect.closeTo(0.26, 2)]]);
      expect(run([totem(FRIEND)]).flashes).toHaveLength(0);
    });
  });
  describe('the alternate forms of the F button', () => {
    const FRIEND = 3;
    const run = (events: Array<[SimEvent, number]>, where = at) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      for (const [ev, tick] of events) feel.handle(ev, { me: ME, tick, at: where, mine: (u) => u === ME, counts: () => true });
      let lowest = 0, highest = 0, tightest = 0, widest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        highest = Math.max(highest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
        widest = Math.max(widest, feel.fov);
      }
      return { flashes, shaken, lowest, highest, tightest, widest };
    };
    const now = (ev: SimEvent, tick = 10): [SimEvent, number] => [ev, tick];
    const cast = (ability: string, unit = ME): [SimEvent, number] => now({ type: 'cast', unit, ability, pos: at, dir: at, target: null });
    const deg = Math.PI / 180;

    it('throws the eye up with the leaps and flights, and leans it into the dashes', () => {
      for (const leap of ['vaultingRush', 'wingedVow', 'loneWing', 'cloudstride']) {
        const r = run([cast(leap)]);
        expect(r.highest, leap).toBeGreaterThan(0.6 * deg);
        expect(r.widest, leap).toBeGreaterThan(2);
      }
      for (const dash of ['gildedWake', 'coldPassage', 'runThrough']) {
        const r = run([cast(dash)]);
        expect(r.lowest, dash).toBeLessThan(-0.3 * deg);
        expect(r.widest, dash).toBeGreaterThan(2.5);
      }
      // A leap straight back draws the view out after it; Steadfast Light and Barrow Sleep draw it in.
      expect(run([cast('partingGift')]).widest).toBeGreaterThan(0.8);
      expect(run([cast('steadfastLight')]).tightest).toBeLessThan(-1);
      const barrow = run([cast('barrowSleep')]);
      expect(barrow.lowest).toBeLessThan(-1.4 * deg);
      expect(barrow.flashes).toEqual([[0xc9a56a, expect.closeTo(0.3, 2)]]);
      expect(run([cast('runThrough', FOE)]).widest).toBe(0);
    });

    it('brings the warrior down heavily from a Vaulting Rush, more so among foes', () => {
      const down = (hits: number): [SimEvent, number] => now({ type: 'burst', unit: ME, ability: 'vaultingRush', pos: at, radius: 3, hits });
      const none = run([down(0)]), three = run([down(3)]);
      expect(none.lowest).toBeLessThan(-0.9 * deg);
      expect(none.flashes).toHaveLength(0);
      expect(three.tightest).toBeLessThan(none.tightest);
      expect(three.shaken).toBeGreaterThan(none.shaken);
      expect(three.flashes).toEqual([[EARTHLIGHT, expect.closeTo(0.22, 2)]]);
    });

    it('feels each foe cut by Run Through, passed through by Cold Passage, or thrown back by a Squall', () => {
      for (const ability of ['runThrough', 'coldPassage', 'squall']) {
        const r = run([now({ type: 'damage', target: FOE, source: ME, amount: 120, absorbed: 0, pos: at, ability, killed: false })]);
        expect(r.shaken, ability).toBeGreaterThan(0.05);
        expect(r.tightest, ability).toBeLessThan(-1.5);
        // On the wrong end of a foe's.
        const struck = run([now({ type: 'damage', target: ME, source: FOE, amount: 120, absorbed: 0, pos: at, ability, killed: false })]);
        expect(struck.tightest, ability).toBeLessThan(-0.5);
      }
    });

    it('raises the necromancer out of his Barrow Sleep, and lands the cleric under her wing\'s shield', () => {
      const risen = run([[{ type: 'effectEnd', unit: ME, kind: 'phased', ability: 'barrowSleep' }, 130]]);
      expect(risen.highest).toBeGreaterThan(0.8 * deg);
      expect(risen.widest).toBeGreaterThan(1.5);
      expect(run([[{ type: 'effectEnd', unit: ME, kind: 'phased', ability: 'coldPassage' }, 30]]).highest).toBe(0);
      const shield = (ability: string, source = ME): [SimEvent, number] => now({ type: 'shield', target: ME, source, amount: 300, duration: 3, ability });
      expect(run([shield('loneWing')]).flashes).toEqual([[DAWN_RUSH, expect.closeTo(0.24, 2)]]);
      expect(run([shield('wingedVow')]).lowest).toBeLessThan(-0.4 * deg);
      expect(run([shield('wingedVow', FRIEND)]).flashes).toHaveLength(0);
      expect(run([shield('ironhide')]).flashes).toHaveLength(0);
    });

    it('feels the landings of a Cloudstride while it lasts, and a friend\'s Gilded Wake', () => {
      const stride: [SimEvent, number] = now({ type: 'effect', unit: ME, kind: 'haste', ability: 'cloudstride', source: ME, duration: 4 });
      const land = (tick: number, speed = 9): [SimEvent, number] => [{ type: 'land', unit: ME, speed }, tick];
      expect(run([stride, land(100)]).lowest).toBeLessThan(-0.8 * deg);
      expect(run([stride, land(100, 4)]).lowest).toBeGreaterThan(run([stride, land(100, 9)]).lowest);
      // Once it has run out, a landing is only a landing.
      expect(run([stride, land(10 + 300)]).lowest).toBe(0);
      const sped = run([now({ type: 'effect', unit: ME, kind: 'haste', ability: 'gildedWake', source: FRIEND, duration: 3 })]);
      expect(sped.widest).toBeGreaterThan(1);
      expect(sped.flashes).toEqual([[HALLOW, expect.closeTo(0.2, 2)]]);
      expect(run([now({ type: 'effect', unit: ME, kind: 'haste', ability: 'gildedWake', source: ME, duration: 3 })]).flashes).toHaveLength(0);
    });

    it('feels the fire a Scorched Exit leaves behind by distance, lit for her when it catches someone', () => {
      const call: [SimEvent, number] = now({ type: 'strikeCall', unit: ME, strike: 4, kind: 'scorchedExit', pos: { x: 0, y: 0, z: 6 }, radius: 2.5, delay: 0.5, yaw: 0, length: 0 });
      const burst = (hits: number): [SimEvent, number] => now({ type: 'strikeLand', strike: 4, kind: 'scorchedExit', pos: { x: 0, y: 0, z: 6 }, radius: 2.5, yaw: 0, length: 0, hits }, 40);
      const caught = run([call, burst(2)]);
      expect(caught.shaken).toBeGreaterThan(0);
      expect(caught.flashes).toEqual([[HEAT, expect.closeTo(0.2, 2)]]);
      expect(run([call, burst(0)]).flashes).toHaveLength(0);
      expect(run([burst(1)], { x: 0, y: 0, z: 30 }).shaken).toBe(0);
    });
  });

  describe('the forms of the Q button', () => {
    const run = (events: SimEvent[], where = at) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      for (const ev of events) feel.handle(ev, { me: ME, tick: 10, at: where, mine: (u) => u === ME, counts: () => true });
      let lowest = 0, tightest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
      }
      return { flashes, shaken, lowest, tightest };
    };
    const deg = Math.PI / 180;
    const far = { x: 0, y: 0, z: 30 };
    const near = { x: 0, y: 0, z: 4 };

    it('presses the eye down as the templar or the cleric lays a circle, lit in its own light', () => {
      const zone = (kind: string, owner = ME): SimEvent => ({ type: 'zone', zone: 3, kind: kind as never, owner, team: 0, pos: at, radius: 4, duration: 5 });
      for (const kind of ['sunward', 'pilgrimsHalo', 'scouringLight', 'vigil', 'carriedVigil']) {
        const r = run([zone(kind)]);
        expect(r.lowest, kind).toBeLessThan(-0.2 * deg);
        expect(r.tightest, kind).toBeLessThan(-0.3);
        expect(r.flashes, kind).toHaveLength(1);
      }
      // The circle that burns lands harder than the ones that heal.
      expect(run([zone('scouringLight')]).shaken).toBeGreaterThan(run([zone('sunward')]).shaken);
      expect(run([zone('sunward', FOE)]).flashes).toHaveLength(0);
      expect(run([zone('emberRain')]).flashes).toHaveLength(0);
    });

    it('feels the player\'s own ring of frost harder for each foe it freezes, and anyone else\'s by distance', () => {
      const ring = (hits: number, unit = ME, pos = at): SimEvent => ({ type: 'frostRing', unit, pos, radius: 4, hits });
      const none = run([ring(0)]), three = run([ring(3)]);
      expect(none.tightest).toBeLessThan(-1);
      expect(three.tightest).toBeLessThan(none.tightest);
      expect(three.flashes).toEqual([[FROSTLIGHT, expect.closeTo(0.28, 2)]]);
      // A foe's ring close by is felt, though not lit; far off, not at all.
      const foes = run([ring(1, FOE, near)]);
      expect(foes.shaken).toBeGreaterThan(0);
      expect(foes.flashes).toHaveLength(0);
      expect(run([ring(1, FOE, far)]).shaken).toBe(0);
    });

    it('raises a Rimewall in frost, and breaks it in frost', () => {
      const wall: SimEvent = { type: 'barrier', barrier: 8, kind: 'rimewall', owner: ME, team: 0, pos: at, yaw: 0, halfWidth: 2, halfHeight: 1.2, duration: 6 };
      const raised = run([wall]);
      expect(raised.lowest).toBeLessThan(-0.3 * deg);
      expect(raised.flashes).toEqual([[FROSTLIGHT, expect.closeTo(0.22, 2)]]);
      const broken = run([wall, { type: 'barrierEnd', barrier: 8, kind: 'rimewall', reason: 'broken' }]);
      expect(broken.flashes[1]).toEqual([FROSTLIGHT, expect.closeTo(0.42, 2)]);
    });

    it('drives the shaman\'s totems into the ground, and feels a Shudderstone\'s shudder by distance', () => {
      const plant = (kind: string, owner = ME): SimEvent => ({ type: 'summon', unit: 40, kind: kind as never, owner, team: 0, pos: at, duration: 8 });
      for (const kind of ['graniteTotem', 'mireTotem', 'shudderstoneTotem', 'wellspringTotem']) {
        const r = run([plant(kind)]);
        expect(r.lowest, kind).toBeLessThan(-0.2 * deg);
        expect(r.flashes, kind).toHaveLength(1);
      }
      expect(run([plant('graniteTotem', FOE)]).flashes).toHaveLength(0);
      const shudder = (hits: number): SimEvent => ({ type: 'burst', unit: 40, ability: 'shudderstoneTotem', pos: near, radius: 5, hits });
      const struck = run([shudder(2)]);
      expect(struck.shaken).toBeGreaterThan(0);
      expect(struck.tightest).toBeLessThan(0);
      expect(run([shudder(0)]).tightest).toBe(0);
      expect(run([shudder(2)], far).shaken).toBe(0);
    });

    it('brings the cleric\'s Arresting Light down harder for each foe it holds', () => {
      const call: SimEvent = { type: 'strikeCall', unit: ME, strike: 6, kind: 'arrestingLight', pos: near, radius: 3, delay: 0.6, yaw: 0, length: 0 };
      const land = (hits: number): SimEvent => ({ type: 'strikeLand', strike: 6, kind: 'arrestingLight', pos: near, radius: 3, yaw: 0, length: 0, hits });
      const empty = run([call, land(0)]), held = run([call, land(2)]);
      expect(empty.tightest).toBeLessThan(-0.5);
      expect(empty.flashes).toHaveLength(0);
      expect(held.tightest).toBeLessThan(empty.tightest);
      expect(held.flashes).toEqual([[MORNLIGHT, expect.closeTo(0.26, 2)]]);
      // Another cleric's is not hers to feel.
      expect(run([{ ...call, unit: FOE } as SimEvent, land(2)]).shaken).toBe(0);
    });
    it('raises the dead with the eye, sinks the rogue into her shroud, and sets her blood up', () => {
      const cast = (ability: string, unit = ME): SimEvent => ({ type: 'cast', unit, ability, pos: at, dir: at, target: null });
      for (const raise of ['raiseThralls', 'charnelRush', 'boneThane']) {
        const r = run([cast(raise)]);
        expect(r.shaken, raise).toBeGreaterThan(0.05);
        expect(r.flashes, raise).toHaveLength(1);
      }
      expect(run([cast('boneThane')]).tightest).toBeLessThan(-1);
      // The one great thane comes up heaviest.
      expect(run([cast('boneThane')]).shaken).toBeGreaterThan(run([cast('raiseThralls')]).shaken);
      expect(run([cast('nightshroud')]).lowest).toBeLessThan(-0.2 * deg);
      expect(run([cast('slipAway')]).tightest).toBe(0);
      expect(run([cast('bloodUp')]).flashes).toEqual([[0xff5a4a, expect.closeTo(0.3, 2)]]);
      expect(run([cast('bloodUp', FOE)]).flashes).toHaveLength(0);
    });

    it('grips with the druid\'s roots by how many they hold, lays his briars, and hauls the one his vine catches', () => {
      const call = (unit: number): SimEvent => ({ type: 'strikeCall', unit, strike: 9, kind: 'snaringRoots', pos: at, radius: 1, delay: 0.4, yaw: 0, length: 14 });
      const land = (hits: number): SimEvent => ({ type: 'strikeLand', strike: 9, kind: 'snaringRoots', pos: at, radius: 1, yaw: 0, length: 14, hits });
      const sent = run([call(ME), land(0)]), held = run([call(ME), land(2)]);
      expect(sent.lowest).toBeLessThan(-0.2 * deg);
      expect(sent.flashes).toHaveLength(0);
      expect(held.tightest).toBeLessThan(-1);
      expect(held.flashes).toEqual([[LEAFLIGHT, expect.closeTo(0.24, 2)]]);
      expect(run([call(FOE), land(2)]).shaken).toBe(0);
      const briars: SimEvent = { type: 'zone', zone: 4, kind: 'briarPatch', owner: ME, team: 0, pos: at, radius: 3, duration: 5 };
      expect(run([briars]).flashes).toEqual([[LEAFLIGHT, expect.closeTo(0.2, 2)]]);
      // Pulling, and being pulled.
      const vine = (unit: number, target: number): SimEvent => ({ type: 'cast', unit, ability: 'reelingVine', pos: at, dir: at, target });
      expect(run([vine(ME, FOE)]).tightest).toBeLessThan(-1.5);
      const hauled = run([vine(FOE, ME)]);
      expect(hauled.shaken).toBeGreaterThan(0.15);
      expect(hauled.tightest).toBeLessThan(-2);
      expect(run([vine(FOE, 7)]).shaken).toBe(0);
    });
  });

  describe('the forms of right mouse', () => {
    const run = (events: SimEvent[], where = at) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      for (const ev of events) feel.handle(ev, { me: ME, tick: 10, at: where, mine: (u) => u === ME, counts: () => true });
      let lowest = 0, highest = 0, tightest = 0;
      for (let i = 0; i < 30; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        highest = Math.max(highest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
      }
      return { flashes, shaken, lowest, highest, tightest };
    };
    const deg = Math.PI / 180;
    const cast = (ability: string, unit = ME, target: number | null = null): SimEvent => ({ type: 'cast', unit, ability, pos: at, dir: at, target });

    it('gives each a weight of its own as the player casts it', () => {
      for (const ability of ['ironhide', 'daymantle', 'ribcage', 'brittleHex', 'bristle', 'keptFlame', 'suddenRain', 'twinSprings']) {
        const r = run([cast(ability)]);
        expect(r.flashes, ability).toHaveLength(1);
        expect(run([cast(ability, FOE)]).flashes, ability).toHaveLength(0);
      }
      expect(run([cast('ironhide')]).lowest).toBeLessThan(-0.3 * deg);
      expect(run([cast('ironhide')]).shaken).toBeGreaterThan(run([cast('daymantle')]).shaken);
      // Bristle snatches the view in for each foe it throws back.
      const thrown = (hits: number): SimEvent => ({ type: 'burst', unit: ME, ability: 'bristle', pos: at, radius: 3, hits });
      expect(run([thrown(2)]).tightest).toBeLessThan(run([thrown(0)]).tightest);
    });

    it('plants the warrior\'s shield in steel and strews the rogue\'s caltrops', () => {
      const shield: SimEvent = { type: 'barrier', barrier: 12, kind: 'plantedShield', owner: ME, team: 0, pos: at, yaw: 0, halfWidth: 1, halfHeight: 1, duration: 8 };
      const planted = run([shield]);
      expect(planted.lowest).toBeLessThan(-0.4 * deg);
      expect(planted.flashes).toEqual([[STEELLIGHT, expect.closeTo(0.18, 2)]]);
      expect(run([shield, { type: 'barrierEnd', barrier: 12, kind: 'plantedShield', reason: 'broken' }]).flashes[1]).toEqual([STEELLIGHT, expect.closeTo(0.42, 2)]);
      const strewn: SimEvent = { type: 'zone', zone: 6, kind: 'caltrops', owner: ME, team: 0, pos: at, radius: 2, duration: 6 };
      expect(run([strewn]).flashes).toHaveLength(1);
    });

    it('roots the druid fast and lets him up, and lands the charged lance harder on whoever it finds', () => {
      const rooted = run([{ type: 'channelStart', unit: ME, ability: 'rootfast', target: 0 }]);
      expect(rooted.lowest).toBeLessThan(-0.4 * deg);
      expect(rooted.flashes).toEqual([[LEAFLIGHT, expect.closeTo(0.24, 2)]]);
      expect(run([{ type: 'channelEnd', unit: ME, ability: 'rootfast' }]).highest).toBeGreaterThan(0.2 * deg);
      const beam = (hits: number): SimEvent => ({ type: 'beam', unit: ME, from: at, to: at, charge: 0.5, hits });
      expect(run([beam(2)]).tightest).toBeLessThan(run([beam(0)]).tightest);
      expect(run([beam(1)]).flashes).toEqual([[HEAT, expect.closeTo(0.16, 2)]]);
      expect(run([beam(0)]).flashes).toHaveLength(0);
    });

    it('calls down the shaman\'s Bolt from the Blue, and feels anyone else\'s by distance', () => {
      const call = (unit: number): SimEvent => ({ type: 'strikeCall', unit, strike: 30, kind: 'boltFromTheBlue', pos: at, radius: 1.5, delay: 0.5, yaw: 0, length: 0 });
      const land = (hits: number, pos = at): SimEvent => ({ type: 'strikeLand', strike: 30, kind: 'boltFromTheBlue', pos, radius: 1.5, yaw: 0, length: 0, hits });
      expect(run([call(ME)]).highest).toBeGreaterThan(0.1 * deg);
      const struck = run([call(ME), land(2)]), missed = run([call(ME), land(0)]);
      expect(struck.tightest).toBeLessThan(missed.tightest);
      expect(struck.flashes).toEqual([[STORMLIGHT, expect.closeTo(0.14, 2)]]);
      expect(missed.flashes).toHaveLength(0);
      expect(run([call(FOE), land(1, { x: 0, y: 0, z: 4 })]).shaken).toBeGreaterThan(0);
      expect(run([call(FOE), land(1, { x: 0, y: 0, z: 60 })]).shaken).toBe(0);
    });

    it('feels a friend\'s gifts and a foe\'s cage and hex on the player', () => {
      const FRIEND = 3;
      expect(run([{ type: 'shield', target: ME, source: FRIEND, amount: 200, duration: 4, ability: 'daymantle' }]).flashes).toEqual([[HALLOW, expect.closeTo(0.2, 2)]]);
      expect(run([{ type: 'shield', target: ME, source: ME, amount: 200, duration: 4, ability: 'daymantle' }]).flashes).toHaveLength(0);
      expect(run([{ type: 'effect', unit: ME, kind: 'hot', ability: 'keptFlame', source: FRIEND, duration: 6 }]).flashes).toEqual([[MORNLIGHT, expect.closeTo(0.2, 2)]]);
      expect(run([{ type: 'heal', target: ME, source: FRIEND, amount: 150, ability: 'suddenRain' }]).flashes).toEqual([[SPRINGLIGHT, expect.closeTo(0.2, 2)]]);
      expect(run([{ type: 'heal', target: ME, source: ME, amount: 150, ability: 'suddenRain' }]).flashes).toHaveLength(0);
      const caged = run([cast('ribcage', FOE, ME)]);
      expect(caged.shaken).toBeGreaterThan(0.1);
      expect(caged.flashes).toEqual([[DRAIN, expect.closeTo(0.24, 2)]]);
      expect(run([cast('brittleHex', FOE, ME)]).tightest).toBeLessThan(-0.5);
      expect(run([cast('ribcage', FOE, FRIEND)]).shaken).toBe(0);
    });
  });

  describe('struck by a foe', () => {
    /** Runs events through a fresh feel, each at its own tick, and watches it for `frames` sixtieths of a second. */
    const run = (events: Array<[number, SimEvent]>, frames = 30) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      for (const [tick, ev] of events) feel.handle(ev, { me: ME, tick, at, mine: (u) => u === ME, counts: () => true });
      let lowest = 0, highest = 0, tightest = 0, left = 0, right = 0;
      const rolls: number[] = [];
      for (let i = 0; i < frames; i++) {
        feel.step(1 / 60);
        lowest = Math.min(lowest, feel.pitch);
        highest = Math.max(highest, feel.pitch);
        tightest = Math.min(tightest, feel.fov);
        left = Math.min(left, feel.roll);
        right = Math.max(right, feel.roll);
        rolls.push(feel.roll);
      }
      return { flashes, shaken, lowest, highest, tightest, rolled: Math.max(right, -left), left, right, rolls, feel };
    };
    const deg = Math.PI / 180;
    const blow = (ability: string, amount = 600, target = ME, source = FOE, absorbed = 0): SimEvent => ({ type: 'damage', target, source, amount, absorbed, pos: at, ability, killed: false });

    it('feels each great blow of a foe as that blow, in its own colour, and adds no shake of its own', () => {
      for (const [ability, struck] of Object.entries(STRUCK)) {
        const r = run([[10, blow(ability)]]);
        expect(r.rolled + Math.abs(r.tightest) + r.highest - r.lowest, ability).toBeGreaterThan(0.3 * deg);
        expect(r.shaken, ability).toBe(0);
        expect(r.flashes, ability).toEqual(struck.glow > 0 ? [[struck.color, expect.closeTo(struck.glow, 3)]] : []);
        // The same blow on a friend is not felt as being struck.
        expect(run([[10, blow(ability, 600, 3)]]).flashes, ability).toHaveLength(0);
      }
    });

    it('presses the eye down under a meteor and throws it up when the ground breaks underfoot', () => {
      expect(run([[10, blow('cinderfall', 1500)]]).lowest).toBeLessThan(-0.6 * deg);
      expect(run([[10, blow('riftcleave', 750)]]).highest).toBeGreaterThan(0.6 * deg);
      expect(run([[10, blow('boltFromTheBlue', 470)]]).flashes).toEqual([[STORMLIGHT, expect.closeTo(0.3, 2)]]);
      expect(run([[10, blow('killingMark', 1500)]]).flashes).toEqual([[VEIL, expect.closeTo(0.4, 2)]]);
    });

    it('feels a blow mostly taken on a shield the less', () => {
      const bare = run([[10, blow('ossuaryGiant', 600)]]), shielded = run([[10, blow('ossuaryGiant', 600, ME, FOE, 540)]]);
      expect(shielded.tightest).toBeGreaterThan(bare.tightest * 0.5);
      expect(shielded.flashes[0]![1]).toBeLessThan(bare.flashes[0]![1] * 0.5);
      // A blow wholly turned aside is nothing to feel.
      expect(run([[10, blow('ossuaryGiant', 0)]]).flashes).toHaveLength(0);
    });

    it('feels a rain of coals or knives once, not once for each', () => {
      const one = run([[10, blow('emberRain', 300)]]);
      const rain = run([[10, blow('emberRain', 300)], [12, blow('emberRain', 300)], [15, blow('emberRain', 300)]]);
      expect(rain.flashes).toHaveLength(1);
      expect(rain.tightest).toBeCloseTo(one.tightest, 3);
      // A fifth of a second on, the next is felt again.
      expect(run([[10, blow('emberRain', 300)], [22, blow('emberRain', 300)]]).flashes).toHaveLength(2);
    });

    it('feels the cold, the roots and the light that hold the player fast, each in its own colour', () => {
      const held = (ability: string, unit = ME): SimEvent => ({ type: 'frozen', unit, duration: 1.5, ability });
      expect(run([[10, held('frostRing')]]).flashes).toEqual([[FROSTLIGHT, expect.closeTo(0.42, 2)]]);
      expect(run([[10, held('snaringRoots')]]).flashes).toEqual([[LEAFLIGHT, expect.closeTo(0.34, 2)]]);
      expect(run([[10, held('arrestingLight')]]).flashes).toEqual([[MORNLIGHT, expect.closeTo(0.36, 2)]]);
      expect(run([[10, held('snaringRoots')]]).lowest).toBeLessThan(run([[10, held('frostRing')]]).lowest);
      expect(run([[10, held('frostRing')]]).tightest).toBeLessThan(-0.8);
      // Ribs are felt as they are cast round the player; a foe held fast is not the player held.
      expect(run([[10, held('ribcage')]]).flashes).toHaveLength(0);
      expect(run([[10, held('frostRing', FOE)]]).tightest).toBe(0);
    });

    it('sways the stunned player\'s eye from side to side until the stun lets go', () => {
      const stun = (unit = ME): SimEvent => ({ type: 'stun', unit, duration: 1.2 });
      const r = run([[10, stun()]], 66);
      expect(r.left).toBeLessThan(-0.8 * deg);
      expect(r.right).toBeGreaterThan(0.8 * deg);
      expect(r.lowest).toBeLessThan(-0.3 * deg);
      expect(r.tightest).toBeLessThan(-0.8);
      // Let go, it is still again.
      for (let i = 0; i < 30; i++) r.feel.step(1 / 60);
      expect(Math.abs(r.feel.roll)).toBeLessThan(0.01 * deg);
      expect(Math.abs(r.feel.pitch)).toBeLessThan(0.01 * deg);
      // Someone else stunned, or the player fallen, is no sway.
      expect(run([[10, stun(FOE)]], 66).rolled).toBe(0);
      const fallen = run([[10, stun()], [11, { type: 'death', unit: ME, pos: at, killer: FOE }]], 66);
      expect(fallen.rolled).toBeLessThan(0.05 * deg);
    });
  });

  describe('a foe felled, and the ultimate coming ready', () => {
    const run = (events: SimEvent[], frames = 30) => {
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({ shake: (n) => (shaken += n), flash: (color, amount) => flashes.push([color, amount]) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: (u) => u !== THRALL };
      let defeats = 0;
      for (const ev of events) if (feel.handle(ev, ctx)) defeats++;
      let tightest = 0, highest = 0, widest = 0, held = 0;
      for (let i = 0; i < frames; i++) {
        if (feel.holding) held += 1 / 60;
        feel.armsDt(1 / 60);
        feel.step(1 / 60);
        tightest = Math.min(tightest, feel.fov);
        widest = Math.max(widest, feel.fov);
        highest = Math.max(highest, feel.pitch);
      }
      return { flashes, shaken, defeats, tightest, widest, highest, held, feel };
    };
    const deg = Math.PI / 180;
    const cast = (ability: string, unit = ME): SimEvent => ({ type: 'cast', unit, ability, pos: at, dir: at, target: null });
    const fell = (ability: string, target = FOE): SimEvent => ({ type: 'damage', target, source: ME, amount: 500, absorbed: 0, pos: at, ability, killed: true });

    it('knows whose every ability is', () => {
      expect(heroOfAbility('avalanche')).toBe('warrior');
      expect(heroOfAbility('sunhammer')).toBe('templar');
      expect(heroOfAbility('cinderfall')).toBe('pyromancer');
      expect(heroOfAbility('marrowLance')).toBe('necromancer');
      expect(heroOfAbility('killingMark')).toBe('rogue');
      expect(heroOfAbility('snaringRoots')).toBe('druid');
      expect(heroOfAbility('dirgeOfDusk')).toBe('cleric');
      expect(heroOfAbility('skyfork')).toBe('shaman');
      expect(heroOfAbility('forms')).toBeUndefined();
    });

    it('lights a foe felled by the player in the hero\'s own colour, and stops the arms on it', () => {
      const felled = run([fell('flameLance')]);
      expect(felled.defeats).toBe(1);
      expect(felled.flashes).toEqual([[HERO_LIGHT.pyromancer, expect.closeTo(0.42, 2)]]);
      expect(felled.held).toBeGreaterThan(0.05);
      expect(felled.tightest).toBeLessThan(-1.2);
      // A blow the book does not name is the hero the player's own casts have shown them to be.
      expect(run([cast('dirgeOfDusk'), fell('thrall-blow')]).flashes).toEqual([[HERO_LIGHT.cleric, expect.closeTo(0.42, 2)]]);
      // A summoned thing felled is no defeat, and has no light.
      expect(run([fell('flameLance', THRALL)]).flashes).toHaveLength(0);
    });

    it('makes each defeat in a run heavier than the last', () => {
      const one = run([fell('hurledAxe')]), three = run([fell('hurledAxe', FOE), fell('hurledAxe', 3), fell('hurledAxe', 4)]);
      expect(three.defeats).toBe(3);
      expect(three.feel.streak).toBe(3);
      expect(three.tightest).toBeLessThan(one.tightest);
      expect(three.held).toBeGreaterThan(one.held);
      expect(three.flashes.at(-1)![1]).toBeGreaterThan(one.flashes[0]![1]);
    });

    it('opens the view and lights the hero\'s colour as their ultimate comes ready', () => {
      const ready = run([cast('skyfork'), { type: 'ultReady', unit: ME }]);
      expect(ready.highest).toBeGreaterThan(0.15 * deg);
      expect(ready.widest).toBeGreaterThan(0.5);
      expect(ready.flashes).toEqual([[HERO_LIGHT.shaman, expect.closeTo(0.4, 2)]]);
      expect(run([cast('skyfork'), { type: 'ultReady', unit: FOE }]).flashes).toHaveLength(0);
      // Someone else's casts do not change who the player is.
      expect(run([cast('skyfork'), cast('avalanche', FOE), { type: 'ultReady', unit: ME }]).flashes).toEqual([[HERO_LIGHT.shaman, expect.closeTo(0.4, 2)]]);
    });
  });
});

describe('health given back to the player', () => {
  const FRIEND = 3;
  const FRAME = 1 / 60;
  const heal = (amount: number, ability: string, source = FRIEND, target = ME): SimEvent => ({ type: 'heal', target, source, amount, ability });
  /** Heals at the given seconds, frame by frame for so long, writing down the glow each frame and the highest the eye goes. */
  const run = (heals: Array<[number, SimEvent]>, seconds = 2) => {
    const levels: number[] = [], colors: number[] = [];
    let flashes = 0;
    const feel = new Feel({
      shake: () => {},
      flash: (color, amount) => {
        flashes++;
        const k = levels.length - 1;
        if (amount >= levels[k]!) [levels[k], colors[k]] = [amount, color];
      },
    });
    const ctx: FeelContext = { me: ME, tick: 0, at, mine: (u) => u === ME, counts: () => true };
    let highest = 0, next = 0;
    for (let t = 0; t < seconds; t += FRAME) {
      levels.push(0);
      colors.push(0);
      while (next < heals.length && heals[next]![0] <= t + 1e-9) feel.handle(heals[next++]![1], ctx);
      feel.step(FRAME);
      highest = Math.max(highest, feel.pitch);
    }
    /** The height of each glow, and when. */
    const peaks = levels.flatMap((l, i) => (l > (levels[i - 1] ?? 0) && l >= (levels[i + 1] ?? 0) ? [{ at: i * FRAME, level: l, color: colors[i] }] : []));
    /** When each glow began to come up. */
    const l = (i: number): number => levels[i] ?? 0;
    const starts = levels.flatMap((_, i) => (l(i) > l(i - 1) && !(l(i - 1) > l(i - 2)) ? [i * FRAME] : []));
    /** How long the screen glowed, all told. */
    const lit = levels.filter((v) => v > 0).length * FRAME;
    return { levels, peaks, starts, lit, flashes, highest };
  };

  it("glows in the healer's colour: a friend's Mending Light clearly and lingering, with a lift; a draught green", () => {
    const mended = run([[0, heal(620, 'mendingLight')]]);
    expect(mended.peaks).toHaveLength(1);
    expect(mended.peaks[0]!.color).toBe(HERO_LIGHT.cleric);
    expect(mended.peaks[0]!.level).toBeCloseTo(Math.min(MEND.most, MEND.glow + 620 * MEND.per), 2);
    // It comes up over a few frames rather than at once, and is still seen more than half a second on.
    expect(mended.peaks[0]!.at).toBeGreaterThan(0.05);
    expect(mended.lit).toBeGreaterThan(0.6);
    expect(mended.highest).toBeGreaterThan(0.1 * (Math.PI / 180));
    expect(run([[0, heal(140, 'wellspringTotem')]]).peaks[0]!.color).toBe(HERO_LIGHT.shaman);
    expect(run([[0, heal(300, 'draught', ME)]]).peaks[0]!.color).toBe(MENDLIGHT);
    // A small heal glows softly and briefly, with no lift.
    const soft = run([[0, heal(90, 'vigil')]]);
    expect(soft.peaks[0]!.level).toBeLessThan(mended.peaks[0]!.level * 0.6);
    expect(soft.lit).toBeLessThan(mended.lit);
    expect(soft.highest).toBe(0);
  });

  it('comes and goes smoothly, and then stops', () => {
    const { levels } = run([[0, heal(620, 'mendingLight')]], 3);
    for (let i = 1; i < levels.length; i++) expect(Math.abs(levels[i]! - levels[i - 1]!)).toBeLessThan(0.1);
    expect(levels.slice(-60).every((l) => l === 0)).toBe(true);
  });

  it('breathes in time with a steady mending, never faster than its gap', () => {
    // Standing in a friend's Vigil: 90 every half second for two seconds.
    const pulses: Array<[number, SimEvent]> = [0, 0.5, 1, 1.5].map((s) => [s, heal(90, 'vigil')]);
    const breaths = run(pulses);
    expect(breaths.peaks).toHaveLength(4);
    expect(breaths.starts).toHaveLength(4);
    for (let i = 1; i < 4; i++) expect(breaths.starts[i]! - breaths.starts[i - 1]!).toBeGreaterThanOrEqual(MEND.gap - 1e-6);
    // A quick run of heals is gathered into one glow, told when the gap is up.
    const quick = run([[0, heal(90, 'vigil')], [0.1, heal(90, 'wellspringTotem')], [0.2, heal(90, 'vigil')]]);
    expect(quick.peaks).toHaveLength(2);
    expect(quick.starts[1]! - quick.starts[0]!).toBeGreaterThanOrEqual(MEND.gap - 1e-6);
    expect(quick.peaks[1]!.level).toBeGreaterThan(quick.peaks[0]!.level);
  });

  it('waits for enough to tell, and lets a trickle fade', () => {
    expect(run([[0, heal(20, 'vigil')]]).flashes).toBe(0);
    expect(run([[0, heal(30, 'vigil')], [0.1, heal(30, 'vigil')]]).peaks).toHaveLength(1);
    expect(run([[0, heal(30, 'vigil')], [1.9, heal(30, 'vigil')]], 2.5).flashes).toBe(0);
  });

  it('leaves alone what is told some other way, and heals of anyone else', () => {
    for (const ability of ['witheringGrasp', 'paleAcre', 'chorusOfDawn']) expect(run([[0, heal(400, ability, ME)]]).flashes, ability).toBe(0);
    // The Sudden Rain has its own glint, once.
    expect(run([[0, heal(850, 'suddenRain')]]).flashes).toBe(1);
    for (const ability of ['brambleHide', 'slipAway', 'barrowSleep', 'rootfast']) expect(run([[0, heal(110, ability, ME)]]).flashes, ability).toBe(0);
    expect(run([[0, heal(620, 'mendingLight', ME, FRIEND)]]).flashes).toBe(0);
  });
});

describe('3rd-person combat impulses, local visual hitstop and surges', () => {
  const stepPeak = (feel: Feel, frames = 90) => {
    let maxBack = 0, minBack = 0, maxSide = 0, maxRoll = 0, maxUlt = 0, maxFov = 0, minFov = 0;
    for (let i = 0; i < frames; i++) {
      feel.step(1 / 60);
      maxBack = Math.max(maxBack, feel.shoulderBack);
      minBack = Math.min(minBack, feel.shoulderBack);
      maxSide = Math.max(maxSide, Math.abs(feel.shoulderSide));
      maxRoll = Math.max(maxRoll, Math.abs(feel.shoulderRoll));
      maxUlt = Math.max(maxUlt, feel.ultZoom);
      maxFov = Math.max(maxFov, feel.fov);
      minFov = Math.min(minFov, feel.fov);
    }
    return { maxBack, minBack, maxSide, maxRoll, maxUlt, maxFov, minFov };
  };

  it('drives shoulderBack, shoulderSide and shoulderRoll for weapon fire, melee contact, teleport and shield block, and resets cleanly', () => {
    const axe = setup();
    axe.feel.handle(fire('hurledAxe'), axe.ctx);
    const axePeak = stepPeak(axe.feel);

    const knife = setup();
    knife.feel.handle(fire('knife'), knife.ctx);
    const knifePeak = stepPeak(knife.feel);

    expect(axePeak.maxBack).toBeGreaterThan(knifePeak.maxBack);
    expect(axePeak.maxSide).toBeGreaterThan(0);
    expect(axePeak.maxRoll).toBeGreaterThan(0);

    // Melee contact punches shoulderBack inward (< 0).
    const hitMelee = setup();
    hitMelee.feel.handle({ type: 'melee', unit: ME, ability: 'elderbear', hits: 1 }, hitMelee.ctx);
    const meleePeak = stepPeak(hitMelee.feel);
    expect(meleePeak.minBack).toBeLessThan(-0.08);
    expect(meleePeak.maxRoll).toBeGreaterThan(0);

    // Teleport pulls back on step-out and punches in on step-back.
    const tp = setup();
    tp.feel.handle({ type: 'teleport', unit: ME, from: { x: 0, y: 0, z: 0 }, to: { x: 8, y: 0, z: 0 } }, tp.ctx);
    expect(stepPeak(tp.feel).maxBack).toBeGreaterThan(0.25);

    // Own tower shield block recoils shoulderBack positively.
    const block = setup();
    block.feel.handle({ type: 'barrier', barrier: 42, owner: ME, team: 0, kind: 'towerShield', pos: at, yaw: 0, halfWidth: 1, halfHeight: 1, duration: 5 }, block.ctx);
    block.feel.handle({ type: 'barrierHit', barrier: 42, source: FOE, pos: at, amount: 350, ability: 'hurledAxe', broken: false }, block.ctx);
    expect(stepPeak(block.feel).maxBack).toBeGreaterThan(0.1);

    // reset() zeroes every 3rd-person output immediately.
    block.feel.handle(fire('hurledAxe'), block.ctx);
    block.feel.step(1 / 60);
    block.feel.reset();
    expect(block.feel.shoulderBack).toBe(0);
    expect(block.feel.shoulderSide).toBe(0);
    expect(block.feel.shoulderUp).toBe(0);
    expect(block.feel.shoulderRoll).toBe(0);
    expect(block.feel.ultZoom).toBe(0);
  });

  it('drives ultZoom and invokes shock hook on ultimate(), then settles cleanly to 0', () => {
    const shocks: number[] = [];
    const feel = new Feel({ shake: () => {}, shock: (s) => shocks.push(s) });
    feel.ultimate();
    const peak = stepPeak(feel, 180);
    expect(peak.maxUlt).toBeGreaterThan(0.7);
    expect(shocks).toHaveLength(1);
    expect(shocks[0]).toBeGreaterThan(0.5);
    expect(Math.abs(feel.ultZoom)).toBeLessThan(0.01);
  });

  it('fires hooks.hitstop on melee contact, heavy ult impacts, kill confirms and barrier breaks, but not on missed swings', () => {
    const run = (events: SimEvent[]) => {
      const stops: number[] = [];
      const feel = new Feel({ shake: () => {}, hitstop: (s) => stops.push(s) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: (u) => u !== THRALL };
      for (const ev of events) feel.handle(ev, ctx);
      for (let i = 0; i < 30; i++) feel.step(1 / 60);
      return stops;
    };

    const bearHit = run([{ type: 'melee', unit: ME, ability: 'elderbear', hits: 1 }]);
    expect(bearHit).toHaveLength(1);
    expect(bearHit[0]).toBeGreaterThanOrEqual(0.03);
    expect(bearHit[0]).toBeLessThanOrEqual(0.09);

    const miss = run([{ type: 'melee', unit: ME, ability: 'elderbear', hits: 0 }]);
    expect(miss).toHaveLength(0);

    const avalancheHit = run([{ type: 'burst', unit: ME, ability: 'avalanche', pos: at, radius: 5, hits: 2 }]);
    expect(avalancheHit).toHaveLength(1);
    expect(avalancheHit[0]).toBeGreaterThanOrEqual(0.035);
    expect(avalancheHit[0]).toBeLessThanOrEqual(0.055);

    const killStop = run([hit(FOE, 500, true, 'flameLance')]);
    expect(killStop).toHaveLength(1);
    expect(killStop[0]).toBeGreaterThanOrEqual(0.05);
    expect(killStop[0]).toBeLessThanOrEqual(0.09);
  });

  it('fires a crisp barrier-break surge only when the player shatters an enemy barrier', () => {
    const testBreak = (events: SimEvent[]) => {
      const stops: number[] = [];
      const shocks: number[] = [];
      const flashes: Array<[number, number]> = [];
      let shaken = 0;
      const feel = new Feel({
        shake: (n) => (shaken += n),
        flash: (c, a) => flashes.push([c, a]),
        hitstop: (s) => stops.push(s),
        shock: (s) => shocks.push(s),
      });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      for (const ev of events) feel.handle(ev, ctx);
      const peak = stepPeak(feel);
      return { stops, shocks, flashes, shaken, peak };
    };

    // Shattering an enemy barrier triggers full surge.
    const enemyBreak = testBreak([{ type: 'barrierHit', barrier: 77, source: ME, pos: at, amount: 400, ability: 'hurledAxe', broken: true }]);
    expect(enemyBreak.stops).toEqual([expect.closeTo(0.045, 3)]);
    expect(enemyBreak.flashes).toEqual([[BARRIER_SHATTER_LIGHT, expect.closeTo(0.36, 2)]]);
    expect(enemyBreak.shocks[0]).toBeGreaterThan(0.4);
    expect(enemyBreak.shaken).toBeGreaterThan(0.1);
    expect(enemyBreak.peak.maxFov).toBeGreaterThan(0.5);
    expect(enemyBreak.peak.minBack).toBeLessThan(-0.12);

    // Non-breaking hit, enemy's break, or player's own barrier do NOT trigger enemy-barrier-break surge.
    expect(testBreak([{ type: 'barrierHit', barrier: 77, source: ME, pos: at, amount: 400, ability: 'hurledAxe', broken: false }]).stops).toHaveLength(0);
    expect(testBreak([{ type: 'barrierHit', barrier: 77, source: FOE, pos: at, amount: 400, ability: 'hurledAxe', broken: true }]).stops).toHaveLength(0);
    expect(testBreak([
      { type: 'barrier', barrier: 77, owner: ME, team: 0, kind: 'lightwall', pos: at, yaw: 0, halfWidth: 1.5, halfHeight: 1.5, duration: 5 },
      { type: 'barrierHit', barrier: 77, source: ME, pos: at, amount: 500, ability: 'hurledAxe', broken: true },
    ]).stops).toHaveLength(0);
  });

  it('drives an escalating 3rd-person kill-confirm surge on streaks', () => {
    const runKills = (count: number) => {
      const stops: number[] = [];
      const shocks: number[] = [];
      const feel = new Feel({ shake: () => {}, hitstop: (s) => stops.push(s), shock: (s) => shocks.push(s) });
      const ctx: FeelContext = { me: ME, tick: 10, at, mine: (u) => u === ME, counts: () => true };
      for (let i = 0; i < count; i++) feel.handle(hit(FOE + i, 500, true, 'flameLance'), ctx);
      const peak = stepPeak(feel);
      return { stops, shocks, peak };
    };
    const one = runKills(1);
    const three = runKills(3);
    expect(one.stops).toHaveLength(1);
    expect(one.shocks[0]).toBeGreaterThan(0.3);
    expect(one.peak.minBack).toBeLessThan(-0.1);
    expect(one.peak.maxRoll).toBeGreaterThan(0);
    expect(three.shocks.at(-1)!).toBeGreaterThan(one.shocks[0]!);
    expect(three.stops.at(-1)!).toBeGreaterThan(one.stops[0]!);
    expect(three.peak.minBack).toBeLessThan(one.peak.minBack);
  });

  it('ignores non-finite and negative dt in step() without poisoning spring state', () => {
    const { feel, ctx } = setup();
    feel.handle({ type: 'cast', unit: ME, ability: 'dash', pos: at, dir: { x: 0, y: 0, z: 1 }, target: null }, ctx);
    feel.step(1 / 60);
    feel.step(Number.NaN);
    feel.step(-0.1);
    feel.step(1 / 60);
    expect(Number.isFinite(feel.shoulderBack)).toBe(true);
    expect(Number.isFinite(feel.fov)).toBe(true);
    expect(Number.isFinite(feel.pitch)).toBe(true);
    expect(Number.isFinite(feel.roll)).toBe(true);
  });
});
