// Whole matches played over a pretend internet: a real match server, real
// player games, and links with a chosen delay and unevenness. These are the
// promises online play makes about how the game feels.

import { beforeAll, describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, BODY, type Build, HERO_IDS, type HeroId, PYROMANCER, SHAMAN, cleanBuild, formsOf } from '../../src/sim/data';
import { isServerDecided } from '../../src/sim/net/events';
import { BTN, type SimEvent, type Unit } from '../../src/sim/types';
import { initPhysics } from '../../src/sim/physics';
import { type LinkOptions, type TestPlayer, TestNet, lookAt } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const distance = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Stands a player's hero somewhere on the server, as a test set-up. */
const place = (net: TestNet, p: TestPlayer, x: number, z: number): void => {
  const u = net.unitOf(p);
  u.pos = { x, y: 0.2, z };
  u.vel = { x: 0, y: 0, z: 0 };
};

const aimAt = (net: TestNet, p: TestPlayer, target: Unit): void => {
  const u = net.unitOf(p);
  const look = lookAt({ x: u.pos.x, y: u.pos.y + BODY.eyeHeight, z: u.pos.z }, { x: target.pos.x, y: target.pos.y + 1, z: target.pos.z });
  p.input = { ...p.input, yaw: look.yaw, pitch: look.pitch };
};

const hold = (net: TestNet, p: TestPlayer, buttons: number, seconds: number, extra: Partial<TestPlayer['input']> = {}): void => {
  p.input = { ...p.input, buttons, ...extra };
  net.run(seconds);
};

const bump = (counts: Map<string, number>, key: string): void => {
  counts.set(key, (counts.get(key) ?? 0) + 1);
};

/** Counts what a hero's own actions really produced on the server, by kind. */
const watchServer = (net: TestNet, unit: number): Map<string, number> => {
  const truth = new Map<string, number>();
  const take = net.match.sim.takeEvents.bind(net.match.sim);
  net.match.sim.takeEvents = () => {
    const out = take();
    for (const e of out) {
      const type = (e.ev as SimEvent).type;
      if (e.cause === unit && !isServerDecided(type)) bump(truth, type);
    }
    return out;
  };
  return truth;
};

/**
 * Plays every button of a hero over a link, and checks that the player's own game showed each thing
 * the moment it was done and never had to be pulled back into line with the server.
 */
const playsInStep = async (hero: HeroId, latencyMs: number, jitterMs: number, build?: Partial<Build>): Promise<void> => {
  const net = new TestNet();
  const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, hero, build);
  const me = net.unitOf(ann).id;
  if (build) expect(net.unitOf(ann).hero!.build).toEqual(cleanBuild(hero, build));
  const truth = watchServer(net, me);
  const shown = new Map<string, number>();
  let predicted = 0;
  ann.onFrame = () => {
    for (const e of ann.client.drainEvents()) {
      if (e.cause !== me || isServerDecided(e.ev.type)) continue;
      bump(shown, e.ev.type);
      if (e.predicted) predicted++;
    }
  };

  net.run(1);
  hold(net, ann, 0, 0.5, { moveZ: 1 });
  hold(net, ann, BTN.FIRE, 1);
  hold(net, ann, BTN.ALT, 1.2);
  hold(net, ann, 0, 0.3);
  hold(net, ann, BTN.Q, 0.1);
  hold(net, ann, 0, 1);
  hold(net, ann, BTN.F, 0.1);
  hold(net, ann, BTN.JUMP, 0.1);
  hold(net, ann, 0, 1.2, { moveZ: 0 });
  net.unitOf(ann).hero!.ult = 100;
  net.run(0.3);
  hold(net, ann, BTN.ULT, 0.1);
  hold(net, ann, 0, 0.3);
  hold(net, ann, BTN.FIRE, 0.2);
  hold(net, ann, 0, 3, { moveX: 1 });
  hold(net, ann, 0, 1.5, { moveX: 0 });

  const stats = ann.client.stats;
  // Never once pulled back to a different place.
  expect(stats.corrections).toBe(0);
  expect(distance(ann.client.me.pos, net.unitOf(ann).pos)).toBeLessThan(0.005);
  expect(ann.client.me.hp).toBe(net.unitOf(ann).hp);
  expect(ann.player.lateInputs).toBe(0);
  // Every cast, shot and jump was shown exactly once: none missing, none doubled.
  expect([...shown].sort()).toEqual([...truth].sort());
  // And nearly all of them the instant the button went down, not when the server replied.
  const total = [...shown.values()].reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(5);
  expect(predicted / total).toBeGreaterThan(0.6);
};

describe('your own hero answers at once and stays in step with the server', () => {
  for (const hero of HERO_IDS) {
    for (const [latencyMs, jitterMs] of [[0, 0], [90, 12]] as const) {
      it(`${hero} at ${latencyMs} ms`, () => playsInStep(hero, latencyMs, jitterMs));
    }
  }
});

describe('and does so whichever form each button carries', () => {
  for (const hero of HERO_IDS) {
    // The second form of every button together, then the third, and so on for as many as any button has.
    const most = Math.max(...ABILITY_SLOTS.map((slot) => formsOf(hero, slot).length));
    for (let n = 1; n < most; n++) {
      const build: Partial<Build> = {};
      for (const slot of ABILITY_SLOTS) if (formsOf(hero, slot).length > n) build[slot] = n;
      const names = ABILITY_SLOTS.filter((slot) => build[slot] !== undefined).map((slot) => formsOf(hero, slot)[n]).join(', ');
      for (const [latencyMs, jitterMs] of [[0, 0], [90, 12]] as const) {
        it(`${hero} with ${names} at ${latencyMs} ms`, () => playsInStep(hero, latencyMs, jitterMs, build));
      }
    }
  }
});

describe('timing', () => {
  for (const [latencyMs, jitterMs] of [[0, 0], [80, 10], [150, 20], [250, 40]] as const) {
    it(`is right from the first step at ${latencyMs} ms`, async () => {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs, jitterMs });
      ann.input = { ...ann.input, moveZ: 1, moveX: 0.5 };
      net.run(3);
      expect(ann.player.lateInputs).toBe(0);
      expect(ann.client.stats.corrections).toBe(0);
      expect(ann.player.starvedTicks).toBeLessThanOrEqual(3);
      net.run(8);
      // Settled: inputs reach the server a little before they are needed, not long before.
      expect(ann.client.stats.inputMarginMs).toBeGreaterThan(0);
      expect(ann.client.stats.inputMarginMs).toBeLessThan(45);
      expect(distance(ann.client.me.pos, net.unitOf(ann).pos)).toBeLessThan(latencyMs / 1000 * 8 + 0.5);
    });
  }

  for (const fps of [30, 59, 60, 61, 75, 144]) {
    it(`never leaves the server guessing at ${fps} frames a second`, async () => {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 6 }, fps);
      ann.input = { ...ann.input, moveZ: 1 };
      net.run(10);
      const starved = ann.player.starvedTicks;
      const late = ann.player.lateInputs;
      const rollbacks = ann.client.stats.rollbacks;
      net.run(20);
      expect(ann.player.starvedTicks - starved).toBe(0);
      expect(ann.player.lateInputs - late).toBe(0);
      expect(ann.client.stats.rollbacks - rollbacks).toBe(0);
      expect(Math.abs(ann.client.stats.tickSpeed - 1)).toBeLessThan(0.011);
    });
  }

  it('gets back to normal after the game freezes for a moment', async () => {
    for (const freezeMs of [150, 600]) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 });
      ann.input = { ...ann.input, moveX: 1 };
      net.run(4);
      const usual = ann.client.stats.pendingInputs;
      ann.frozenUntil = net.time + freezeMs;
      net.run(freezeMs / 1000 + 4);
      const late = ann.player.lateInputs;
      const rollbacks = ann.client.stats.rollbacks;
      net.run(4);
      // No extra delay left behind, and nothing still going wrong.
      expect(ann.client.stats.pendingInputs).toBeLessThanOrEqual(usual + 1);
      expect(ann.player.lateInputs - late).toBe(0);
      expect(ann.client.stats.rollbacks - rollbacks).toBe(0);
      ann.input = { ...ann.input, moveX: 0 };
      net.run(1.5);
      expect(distance(ann.client.me.pos, net.unitOf(ann).pos)).toBeLessThan(0.005);
    }
  });
});

describe('other players', () => {
  it('are drawn smoothly and where they really were', async () => {
    for (const [latencyMs, jitterMs, fps] of [[60, 0, 60], [80, 25, 144], [150, 60, 60]] as const) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs, jitterMs }, fps);
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 });
      const bobId = net.unitOf(bob).id;
      net.run(1);
      bob.input = { ...bob.input, moveX: 1 };
      net.run(1);

      // Bob runs in a straight line at a steady speed; Ann should see just that.
      let last: { x: number; z: number } | null = null;
      let lastAt = net.time;
      const speeds: number[] = [];
      ann.onFrame = () => {
        const now = ann.drawnUnit(bobId)!;
        const dt = (net.time - lastAt) / 1000;
        if (last && dt > 0) speeds.push(Math.hypot(now.x - last.x, now.z - last.z) / dt);
        last = now;
        lastAt = net.time;
      };
      net.run(1.5);
      const real = Math.hypot(net.unitOf(bob).vel.x, net.unitOf(bob).vel.z);
      expect(real).toBeGreaterThan(3);
      const slowest = Math.min(...speeds), fastest = Math.max(...speeds);
      // The pretend clock moves in whole milliseconds, which alone makes a frame's speed read a few percent off.
      expect(slowest, `${latencyMs} ms`).toBeGreaterThan(real * 0.8);
      expect(fastest, `${latencyMs} ms`).toBeLessThan(real * 1.2);
      // Drawn a moment in the past, but not far in the past.
      expect(ann.client.stats.viewDelayMs).toBeLessThan(60 + jitterMs * 2.5);
    }
  });

  it('glide on through hiccups in the link: when the word from the server stops for a moment, they slow, never stop dead and jump', async () => {
    // Wi-Fi that pauses now and then, a link that loses messages (the connection sends a lost one again, and all
    // behind it wait), and a poor phone link with both: each holds up everything from the server for a tenth of a
    // second or more, now and then.
    const links = [
      { latencyMs: 60, jitterMs: 8, stalls: { everyMs: 1500, ms: 220 } },
      { latencyMs: 80, jitterMs: 10, loss: 0.03 },
      { latencyMs: 120, jitterMs: 30, loss: 0.01, stalls: { everyMs: 3000, ms: 300 } },
    ];
    for (const link of links) {
      const net = new TestNet();
      const ann = await net.join('Ann', link);
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 });
      const bobId = net.unitOf(bob).id;
      net.run(1);
      // Bob runs back and forth along a line, about a tenth of a metre a frame.
      let frames = 0, stops = 0, biggest = 0;
      let last: { x: number; z: number } | null = null;
      ann.onFrame = () => {
        const now = ann.drawnUnit(bobId)!;
        if (last) {
          const moved = Math.hypot(now.x - last.x, now.z - last.z);
          frames++;
          biggest = Math.max(biggest, moved);
          if (moved < 0.005 && Math.hypot(net.unitOf(bob).vel.x, net.unitOf(bob).vel.z) > 3) stops++;
        }
        last = now;
      };
      for (let leg = 0; leg < 8; leg++) {
        bob.input = { ...bob.input, moveX: leg % 2 === 0 ? 1 : -1 };
        net.run(1.2);
      }
      const what = JSON.stringify(link);
      expect(frames, what).toBeGreaterThan(500);
      // Before, he stopped dead while the word was held up, and jumped half a metre or more when it came. Now no
      // frame moves him much more than his run does.
      expect(biggest, what).toBeLessThan(0.25);
      expect(stops, what).toBeLessThan(frames * 0.03);
    }
  });

  it('are solid where you saw them: you are stopped by the body on your screen, and not pulled back', async () => {
    for (const strafing of [false, true]) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 20 }, 60);
      const bob = await net.join('Bob', { latencyMs: 60, jitterMs: 10, team: 1 });
      const a = net.unitOf(ann), b = net.unitOf(bob);
      expect(a.team).not.toBe(b.team);
      place(net, ann, 0, 8);
      place(net, bob, 0.2, 2);
      net.run(1.5);
      const before = ann.client.stats.corrections;
      let seen = before, worst = 0, nearest = Infinity;
      ann.onFrame = () => {
        nearest = Math.min(nearest, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
        if (ann.client.stats.corrections !== seen) {
          seen = ann.client.stats.corrections;
          worst = Math.max(worst, ann.client.stats.lastCorrection);
        }
      };
      // Ann runs straight at Bob, who stands still or steps from side to side across her path.
      ann.input = { ...ann.input, moveZ: 1, yaw: 0 };
      for (let i = 0; i < 20; i++) {
        if (strafing) bob.input = { ...bob.input, moveX: i % 2 ? 1 : -1 };
        net.run(i === 0 ? 0.1 : 0.2);
      }
      // She got round him in the end, and never went through.
      expect(a.pos.z).toBeLessThan(b.pos.z - 4);
      if (!strafing) {
        expect(nearest).toBeGreaterThan(BODY.radius * 2 - 0.01);
        expect(ann.client.stats.corrections - before).toBe(0);
      } else {
        // He moves between what she sees and what is true, so a nudge now and then; never a jerk back.
        expect(worst).toBeLessThan(0.15);
      }
    }
  });

  it("stop you at an enemy's totem as on your screen, planted long before or just in front of you", async () => {
    const reach = BODY.radius + SHAMAN.graniteTotem.radius;
    // Along open, level ground in the yard: Ann runs east along z = 7, at a totem planted at x = 2.
    const spot = { x: 2, y: 0, z: 7 };
    for (const late of [false, true]) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 20 }, 60);
      const bob = await net.join('Bob', { latencyMs: 60, jitterMs: 10, team: 1 }, 60, 'shaman');
      const a = net.unitOf(ann), b = net.unitOf(bob);
      place(net, ann, late ? -8 : -4, spot.z);
      place(net, bob, 8, spot.z);
      net.run(1);
      // Bob plants a Granite Totem in Ann's path: before she sets off, or just as she gets to the spot.
      const look = lookAt({ x: b.pos.x, y: b.pos.y + BODY.eyeHeight, z: b.pos.z }, spot);
      bob.input = { ...bob.input, yaw: look.yaw, pitch: look.pitch };
      const plant = (): void => hold(net, bob, BTN.Q, 0.1);
      if (!late) {
        plant();
        hold(net, bob, 0, 0.5);
      }
      const before = ann.client.stats.corrections;
      ann.input = { ...ann.input, moveZ: 1, yaw: -Math.PI / 2 };
      for (let i = 0; i < 300 && late && b.hero!.cooldown.q === 0; i++) {
        net.run(1 / 60);
        if (a.pos.x > spot.x - reach - 0.6) plant();
      }
      hold(net, bob, 0, 1.5);
      const totem = net.match.sim.units.find((u) => u.summon?.kind === 'graniteTotem');
      expect(totem, late ? 'late' : 'early').toBeTruthy();
      expect(Math.hypot(totem!.pos.x - spot.x, totem!.pos.z - spot.z)).toBeLessThan(0.1);
      const gap = Math.hypot(a.pos.x - totem!.pos.x, a.pos.z - totem!.pos.z);
      const mine = ann.client.me.pos;
      if (!late) {
        // Held at the totem, on the near side, where her own game showed her.
        expect(a.pos.x).toBeLessThan(totem!.pos.x);
        expect(gap).toBeGreaterThan(reach - 0.02);
        expect(gap).toBeLessThan(reach + 0.1);
        expect(Math.hypot(mine.x - a.pos.x, mine.z - a.pos.z)).toBeLessThan(0.05);
      }
      // Planted on top of her before she could see it, she walks on out of it, as her own game showed her.
      else expect(a.pos.x).toBeGreaterThan(totem!.pos.x + reach);
      expect(ann.client.stats.corrections - before).toBe(0);
    }
  });

  it('are hit where you saw them, however slow your connection', async () => {
    const trial = async (latencyMs: number, lagCompensation: boolean): Promise<{ lances: number; seen: number; confirmed: number }> => {
      const net = new TestNet({ lagCompensation, practice: true });
      // Ann carries the Scorchlance, the second form of her right mouse.
      const ann = await net.join('Ann', { latencyMs, jitterMs: latencyMs / 6 }, 60, 'pyromancer', { alt: 1 });
      const bob = await net.join('Bob', { latencyMs: 30, team: 1 });
      const target = net.unitOf(bob);
      place(net, ann, 0, 20);
      place(net, bob, 0, 9);
      target.maxHp = target.hp = 1e9;
      net.run(1);
      let lances = 0, seen = 0, confirmed = 0;
      ann.onFrame = () => {
        // Ann keeps her aim on Bob exactly as her screen shows him.
        const shownBob = ann.client.world.unit(target.id);
        const me = ann.client.me;
        if (shownBob) {
          const look = lookAt({ x: me.pos.x, y: me.pos.y + BODY.eyeHeight, z: me.pos.z }, { x: shownBob.pos.x, y: shownBob.pos.y + 1, z: shownBob.pos.z });
          ann.input = { ...ann.input, yaw: look.yaw, pitch: look.pitch };
        }
        for (const e of ann.client.drainEvents()) {
          if (e.predicted && e.ev.type === 'beam') {
            lances++;
            seen += e.ev.hits;
          }
          if (!e.predicted && e.ev.type === 'damage' && e.ev.target === target.id && e.ev.ability === 'flameLance') confirmed++;
        }
      };
      // Charge the lance fully, let go, wait for it to be ready again; six times over.
      const L = PYROMANCER.flameLance;
      const charge = Math.ceil((L.chargeTime + 0.3) * 10);
      const cycle = Math.ceil((L.chargeTime + L.cooldown + 0.8) * 10);
      for (let step = 0; step < cycle * 6; step++) {
        // Bob runs side to side, changing direction every 0.8 seconds.
        bob.input = { ...bob.input, moveX: Math.floor(step / 8) % 2 === 0 ? 1 : -1 };
        ann.input = { ...ann.input, buttons: step % cycle < charge ? BTN.ALT : 0 };
        net.run(0.1);
      }
      net.run(1);
      return { lances, seen, confirmed };
    };

    for (const latencyMs of [0, 120]) {
      const fair = await trial(latencyMs, true);
      expect(fair.lances, `${latencyMs} ms`).toBeGreaterThanOrEqual(4);
      expect(fair.seen, `${latencyMs} ms`).toBeGreaterThanOrEqual(fair.lances - 1);
      // What the player saw land is what the server counted.
      expect(fair.confirmed, `${latencyMs} ms`).toBe(fair.seen);
    }
    // Without it, a slow connection misses a moving target it was aimed straight at.
    const unfair = await trial(120, false);
    expect(unfair.confirmed).toBeLessThan(unfair.seen);
  });
  it('are hit by your quick shots where you saw them, up close on a slow link: every hit you see counts', async () => {
    // The shaman's and necromancer's bolts are quick enough to land the moment they are seen to, so any
    // difference between the server's picture and the player's shows as a hit seen and not counted.
    for (const hero of ['shaman', 'necromancer', 'rogue'] as const) {
      for (const latencyMs of [40, 150]) {
        const net = new TestNet({ practice: true });
        const ann = await net.join('Ann', { latencyMs, jitterMs: latencyMs / 6 }, 60, hero);
        const bob = await net.join('Bob', { latencyMs: 30, team: 1 }, 60, 'warrior');
        const target = net.unitOf(bob);
        place(net, ann, 0, 14);
        place(net, bob, 0, 6);
        target.maxHp = target.hp = 1e9;
        net.run(1);
        let seen = 0, counted = 0;
        ann.onFrame = () => {
          // Ann keeps her aim on Bob exactly as her screen shows him.
          const shownBob = ann.client.world.unit(target.id);
          const me = ann.client.me;
          if (shownBob) {
            const look = lookAt({ x: me.pos.x, y: me.pos.y + BODY.eyeHeight, z: me.pos.z }, { x: shownBob.pos.x, y: shownBob.pos.y + 1, z: shownBob.pos.z });
            ann.input = { ...ann.input, yaw: look.yaw, pitch: look.pitch };
          }
          for (const e of ann.client.drainEvents()) {
            if (e.predicted && e.ev.type === 'impact' && e.ev.hitUnit === target.id) seen++;
            if (!e.predicted && e.ev.type === 'damage' && e.ev.target === target.id && e.ev.source === net.unitOf(ann).id) counted++;
          }
        };
        // Bob runs side to side; Ann holds the trigger down.
        for (let step = 0; step < 40; step++) {
          bob.input = { ...bob.input, moveX: Math.floor(step / 7) % 2 === 0 ? 1 : -1 };
          ann.input = { ...ann.input, buttons: BTN.FIRE };
          net.run(0.1);
        }
        ann.input = { ...ann.input, buttons: 0 };
        net.run(1.5);
        expect(seen, `${hero} ${latencyMs} ms`).toBeGreaterThanOrEqual(5);
        expect(counted, `${hero} ${latencyMs} ms`).toBe(seen);
      }
    }
  });

  it('knock you about smoothly on your own screen: a knock heard of late is caught up with, never jumped', async () => {
    for (const latencyMs of [80, 200]) {
      for (const push of [9, 16]) {
        const net = new TestNet();
        const ann = await net.join('Ann', { latencyMs, jitterMs: latencyMs / 6 }, 60);
        const u = net.unitOf(ann);
        place(net, ann, 0, 10);
        net.run(2);
        const drawn: { t: number; x: number; z: number }[] = [];
        ann.onFrame = () => {
          const d = ann.drawn();
          drawn.push({ t: net.time, x: d.x, z: d.z });
        };
        // Someone knocks her south.
        net.match.sim.knock(u, { x: 0, y: 5, z: push });
        net.run(1.2);
        let fastest = 0;
        for (let i = 1; i < drawn.length; i++) {
          const a = drawn[i - 1]!, b = drawn[i]!;
          fastest = Math.max(fastest, Math.hypot(b.x - a.x, b.z - a.z) / ((b.t - a.t) / 1000));
        }
        // Never jumped, and never yanked at much more than twice the speed of the knock. (Caught up with in
        // a tenth of a second, it was three times that at 200 ms, and a 16 m/s knock was a jump of 4 m.)
        expect(fastest, `${latencyMs} ms, ${push} m/s`).toBeLessThan(push * 2.5);
        // And drawn where she really is once it is over.
        const end = drawn[drawn.length - 1]!;
        expect(Math.hypot(end.x - ann.client.me.pos.x, end.z - ann.client.me.pos.z)).toBeLessThan(0.05);
      }
    }
  });
});

describe('a felled hero', () => {
  it('drops to the ground and lies there, on your own screen as on everyone else\'s, however slow the link', async () => {
    for (const latencyMs of [40, 160]) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs, jitterMs: latencyMs / 8 }, 60);
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60);
      place(net, ann, 0, 10);
      place(net, bob, 6, 10);
      net.run(1);
      const u = net.unitOf(ann);
      // She jumps, and is felled near the top of it, a metre and more up.
      ann.input = { ...ann.input, buttons: BTN.JUMP };
      for (let i = 0; i < 120 && !(u.pos.y > 1 && u.vel.y < 1.5); i++) net.run(1 / 60);
      ann.input = { ...ann.input, buttons: 0 };
      expect(u.pos.y, `${latencyMs} ms`).toBeGreaterThan(1);
      net.match.sim.damage(u, 99999, net.unitOf(bob), 'test', net.match.sim.center(u));
      expect(u.alive).toBe(false);
      let highest = 0;
      ann.onFrame = () => {
        const d = ann.drawn();
        if (!ann.client.me.alive) highest = Math.max(highest, d.y);
      };
      net.run(1.5);
      // On the ground everywhere: the server, her own screen, and Bob's.
      expect(u.pos.y, `${latencyMs} ms`).toBeLessThan(0.1);
      expect(ann.drawn().y, `${latencyMs} ms`).toBeLessThan(0.1);
      expect(bob.client.world.unit(u.id)!.pos.y, `${latencyMs} ms`).toBeLessThan(0.1);
      // And drawn where she lies, having come down from no higher than she was.
      expect(distance(ann.drawn(), u.pos), `${latencyMs} ms`).toBeLessThan(0.05);
      expect(highest, `${latencyMs} ms`).toBeLessThan(2);
    }
  });
});

describe('things a hero makes', () => {
  it('a shield goes up at once, is drawn once, and follows the server as it is hit', async () => {
    for (const latencyMs of [0, 160]) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs, jitterMs: latencyMs / 8 }, 60, 'warrior');
      const bob = await net.join('Bob', { latencyMs, jitterMs: latencyMs / 8, team: 1 }, 60, 'pyromancer');
      place(net, ann, 0, 0);
      place(net, bob, 0, -12);
      net.run(0.5);
      aimAt(net, ann, net.unitOf(bob));
      aimAt(net, bob, net.unitOf(ann));
      net.run(0.5);
      const me = net.unitOf(ann).id;
      const counts = new Map<string, number>();
      let doubled = 0;
      ann.onFrame = () => {
        for (const e of ann.client.drainEvents()) bump(counts, e.ev.type);
        if (ann.client.world.barriers.filter((b) => b.owner === me).length > 1) doubled++;
      };

      ann.input = { ...ann.input, buttons: BTN.ALT };
      net.run(0.05);
      // Up on Ann's screen within three frames, long before a slow server could have answered.
      expect(ann.client.world.barriers.length, `${latencyMs} ms`).toBe(1);
      if (latencyMs > 100) expect(net.match.sim.barriers.length).toBe(0);
      net.run(0.5);
      expect(net.match.sim.barriers.length).toBe(1);

      hold(net, bob, BTN.FIRE, 2);
      const theirs = net.match.sim.barriers[0];
      const mine = ann.client.world.barriers[0];
      expect(theirs && mine).toBeTruthy();
      hold(net, bob, 0, 0.6);
      expect(ann.client.world.barriers[0]!.hp).toBe(net.match.sim.barriers[0]!.hp);
      expect(net.match.sim.barriers[0]!.hp).toBeLessThan(net.match.sim.barriers[0]!.maxHp);
      expect(net.unitOf(ann).hp).toBe(net.unitOf(ann).maxHp);

      ann.input = { ...ann.input, buttons: 0 };
      net.run(0.8);
      expect(ann.client.world.barriers.length).toBe(0);
      expect(net.match.sim.barriers.length).toBe(0);
      expect(doubled).toBe(0);
      expect(counts.get('barrier')).toBe(1);
      expect(counts.get('barrierEnd')).toBe(1);
      expect(counts.get('barrierHit') ?? 0).toBeGreaterThan(1);
    }
  });

  it('a wall stops an enemy\'s shots on their own screen too', async () => {
    const net = new TestNet();
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 10 }, 60, 'templar');
    const bob = await net.join('Bob', { latencyMs: 80, jitterMs: 10, team: 1 }, 60, 'pyromancer');
    place(net, ann, 0, 0);
    place(net, bob, 0, -14);
    net.run(0.6);
    aimAt(net, ann, net.unitOf(bob));
    aimAt(net, bob, net.unitOf(ann));
    net.run(0.4);
    hold(net, ann, BTN.ALT, 0.1);
    hold(net, ann, 0, 0.6);
    const wall = net.match.sim.barriers[0]!;
    expect(wall).toBeTruthy();
    expect(bob.client.world.barriers.length).toBe(1);

    const impacts: number[] = [];
    bob.onFrame = () => {
      for (const e of bob.client.drainEvents()) if (e.predicted && e.ev.type === 'impact') impacts.push(e.ev.pos.z);
    };
    const rollbacks = bob.client.stats.rollbacks;
    hold(net, bob, BTN.FIRE, 1.5);
    hold(net, bob, 0, 1);
    expect(impacts.length).toBeGreaterThanOrEqual(2);
    // Each of Bob's bolts burst at the wall on his own screen, not on Ann behind it.
    for (const z of impacts) expect(Math.abs(z - wall.pos.z)).toBeLessThan(1);
    expect(net.unitOf(ann).hp).toBe(net.unitOf(ann).maxHp);
    expect(bob.client.stats.rollbacks - rollbacks).toBe(0);
  });

  it('a summoned unit appears at once and hands over to the server\'s without a flicker', async () => {
    for (const hero of ['shaman', 'necromancer'] as const) {
      for (const latencyMs of [0, 200]) {
        const net = new TestNet();
        const ann = await net.join('Ann', { latencyMs, jitterMs: latencyMs / 8 }, 60, hero);
        const bob = await net.join('Bob', { latencyMs: 40, team: 1 }, 60, 'pyromancer');
        place(net, ann, 0, 4);
        place(net, bob, 0, -10);
        net.run(0.6);
        aimAt(net, ann, net.unitOf(bob));
        net.unitOf(ann).hero!.ult = 100;
        net.run(0.4);

        const tracked = new Map<number, { missing: number; doubled: number; biggestStep: number; last: { x: number; y: number; z: number } | null; ended: boolean }>();
        let firstSeenAt = -1;
        ann.onFrame = () => {
          for (const e of ann.client.drainEvents()) {
            if (e.ev.type === 'summon' && !tracked.has(e.ev.unit)) {
              tracked.set(e.ev.unit, { missing: 0, doubled: 0, biggestStep: 0, last: null, ended: false });
              if (firstSeenAt < 0) firstSeenAt = net.time;
            }
            if (e.ev.type === 'summonEnd') {
              const t = tracked.get(e.ev.unit);
              if (t) t.ended = true;
            }
          }
          for (const [id, t] of tracked) {
            if (t.ended) continue;
            const found = ann.client.world.units.filter((u) => u.id === id);
            if (found.length === 0) t.missing++;
            if (found.length > 1) t.doubled++;
            if (found.length > 0) {
              const p = found[0]!.pos;
              if (t.last) t.biggestStep = Math.max(t.biggestStep, distance(p, t.last));
              t.last = { ...p };
            }
          }
        };

        const pressedAt = net.time;
        hold(net, ann, BTN.Q, 0.1);
        hold(net, ann, 0, 1);
        hold(net, ann, BTN.ULT, 0.1);
        hold(net, ann, 0, 3);

        const label = `${hero} at ${latencyMs} ms`;
        expect(tracked.size, label).toBeGreaterThanOrEqual(2);
        expect(firstSeenAt - pressedAt, label).toBeLessThan(60);
        for (const t of tracked.values()) {
          expect(t.missing, label).toBe(0);
          expect(t.doubled, label).toBe(0);
          if (hero === 'shaman') expect(t.biggestStep, label).toBeLessThan(0.05); // A totem stays where it was put.
        }
        const ids = (units: readonly Unit[]): number[] => units.filter((u) => u.summon).map((u) => u.id).sort();
        net.run(0.5);
        expect(ids(ann.client.world.units), label).toEqual(ids(net.match.sim.units));
      }
    }
  });
});

describe('a busy match', () => {
  it('stays small on the wire and quick to run with ten heroes fighting', async () => {
    const net = new TestNet({ idleBots: false });
    const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 10 });
    ann.onFrame = () => {
      ann.client.drainEvents();
      ann.client.drainFeedback();
    };
    ann.input = { ...ann.input, moveZ: 1, buttons: BTN.FIRE };
    net.run(2);
    const bytes = net.match.bytesOut;
    net.run(20);
    const perSecond = (net.match.bytesOut - bytes) / 20;
    // Comfortable even on a poor home connection.
    expect(perSecond).toBeLessThan(40000);
    expect(net.match.tickCostMs).toBeLessThan(8);
    expect(ann.player.lateInputs).toBe(0);
    expect(ann.client.world.units.length).toBeGreaterThanOrEqual(10);
    expect(ann.client.stats.stalled).toBe(false);
  });
});

describe('changing hero or team in the room', () => {
  it('gives the player their new hero at the gate over a slow link, and their game follows it at once', async () => {
    const net = new TestNet();
    const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 15 }, 60, 'warrior');
    net.run(1);
    const was = net.unitOf(ann).id;
    ann.client.pick({ hero: 'pyromancer', body: null, build: { alt: 1 } });
    net.run(1);
    expect(net.unitOf(ann).id).not.toBe(was);
    expect(net.unitOf(ann).hero!.heroId).toBe('pyromancer');
    expect(ann.client.me.id).toBe(net.unitOf(ann).id);
    expect(ann.client.me.hero!.heroId).toBe('pyromancer');
    expect(ann.client.me.hero!.build).toEqual(cleanBuild('pyromancer', { alt: 1 }));
    expect(ann.client.waiting).toBeNull();
    // Off with the new hero, in step with the server.
    const corrections = ann.client.stats.corrections;
    ann.input = { ...ann.input, moveZ: 1, moveX: 0.3 };
    net.run(2);
    expect(ann.client.stats.corrections).toBe(corrections);
    expect(distance(ann.client.me.pos, net.unitOf(ann).pos)).toBeLessThan(1.5);
  });

  it('shows everyone the title a player wears, and another one put on at once out in the field', async () => {
    const net = new TestNet();
    const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 15, title: 2 }, 60, 'warrior');
    const bob = await net.join('Bob', { latencyMs: 80, jitterMs: 10 }, 60, 'rogue');
    net.run(0.5);
    const titleOf = (p: TestPlayer, name: string): number | undefined => p.client.roster.find((s) => s.name === name)?.title;
    expect(titleOf(bob, 'Ann')).toBe(2);
    expect(titleOf(ann, 'Bob')).toBeUndefined();
    place(net, ann, 0, 0);
    const unit = net.unitOf(ann).id;
    const build = net.unitOf(ann).hero!.build;
    ann.client.pick({ hero: 'warrior', body: ann.player.seat.body, build, team: ann.player.seat.team, title: 0 });
    net.run(0.5);
    expect(titleOf(bob, 'Ann')).toBe(0);
    expect(net.unitOf(ann).id).toBe(unit);
    expect(ann.client.waiting).toBeNull();
  });

  it('moves the player to the other team, and their game takes up the new seat', async () => {
    const net = new TestNet();
    const ann = await net.join('Ann', { latencyMs: 80, jitterMs: 10 }, 60, 'warrior');
    net.run(0.5);
    const team = net.unitOf(ann).team;
    ann.client.pick({ hero: 'warrior', body: null, team: 1 - team });
    net.run(1);
    expect(ann.player.seat.team).toBe(1 - team);
    expect(ann.client.seat).toBe(ann.player.seat.index);
    expect(ann.client.me.id).toBe(net.unitOf(ann).id);
    expect(ann.client.me.team).toBe(1 - team);
    expect(ann.client.roster.find((s) => s.seat === ann.client.seat)).toMatchObject({ name: 'Ann', team: 1 - team, bot: false });
    ann.input = { ...ann.input, moveZ: -1 };
    const corrections = ann.client.stats.corrections;
    net.run(2);
    expect(ann.client.stats.corrections).toBe(corrections);
  });
});

describe('keeping the link', () => {
  it('moves to a fresh connection before the host cuts the old one, and nobody can tell', async () => {
    // The server's host ends every connection after an hour. Here the game moves every three seconds instead, while
    // Ann and Bob run back and forth. What Ann sees around each move is set against what she sees the rest of the time.
    const links: LinkOptions[] = [{ latencyMs: 60, jitterMs: 8 }, { latencyMs: 140, jitterMs: 30 }, { latencyMs: 100, jitterMs: 15, loss: 0.01 }];
    for (const link of links) {
      const what = JSON.stringify(link);
      const net = new TestNet();
      const ann = await net.join('Ann', { ...link, renewAfterMs: 3000 });
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 });
      const bobId = net.unitOf(bob).id;
      net.run(1);
      const seat = ann.player.seat;
      const near = { frames: 0, bob: 0, own: 0, starved: 0 };
      const away = { frames: 0, bob: 0, own: 0, starved: 0 };
      let covered = 0, renewals = 0, settledAt = -Infinity, starved = ann.player.starvedTicks;
      let lastBob: { x: number; z: number } | null = null, lastOwn: { x: number; z: number } | null = null;
      ann.onFrame = () => {
        const b = ann.drawnUnit(bobId)!, own = ann.drawn();
        // A move under way, or just made: from opening the fresh connection to half a second after taking it up.
        if (ann.client.stats.renewals !== renewals) {
          renewals = ann.client.stats.renewals;
          settledAt = net.time + 500;
        }
        const moving = ann.connections > renewals + 1 || net.time < settledAt;
        const tally = moving ? near : away;
        if (lastBob && lastOwn) {
          tally.frames++;
          tally.bob = Math.max(tally.bob, Math.hypot(b.x - lastBob.x, b.z - lastBob.z));
          tally.own = Math.max(tally.own, Math.hypot(own.x - lastOwn.x, own.z - lastOwn.z));
        }
        tally.starved += ann.player.starvedTicks - starved;
        starved = ann.player.starvedTicks;
        lastBob = b;
        lastOwn = own;
        // A bot steps into a seat whose player has gone.
        if (seat.player === null) covered++;
      };
      for (let leg = 0; leg < 10; leg++) {
        ann.input = { ...ann.input, moveX: leg % 2 ? -1 : 1 };
        bob.input = { ...bob.input, moveZ: leg % 2 ? 1 : -1 };
        net.run(1.5);
      }
      expect(ann.client.stats.renewals, what).toBeGreaterThanOrEqual(4);
      // One more may be on its way as the run ends.
      expect(ann.connections - ann.client.stats.renewals, what).toBeOneOf([1, 2]);
      expect(ann.client.dropped, what).toBe(false);
      expect(ann.player.seat.player, what).toBe(ann.player);
      // The seat was never left to a bot, not for a moment, and no input went missing on the way.
      expect(covered, what).toBe(0);
      expect(near.frames, what).toBeGreaterThan(150);
      // On a link that loses messages, inputs held up behind a lost one come too late now and then, moving or not.
      expect(near.starved / near.frames, what).toBeLessThanOrEqual(away.starved / away.frames);
      // Her own hero and Bob move no less smoothly around a move than at any other time.
      expect(near.own, what).toBeLessThanOrEqual(Math.max(0.12, away.own * 1.05));
      expect(near.bob, what).toBeLessThanOrEqual(Math.max(0.12, away.bob * 1.05));
    }
  });

  it('stays on its connection when a fresh one is turned away, and does not try again where the room is unknown', async () => {
    for (const refusal of ['room-not-found', 'server-full'] as const) {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs: 60, jitterMs: 8, renewAfterMs: 2000 });
      // The server now turns away anyone coming back to a seat, as a server freshly updated would, not knowing the room.
      const join = net.match.join.bind(net.match);
      net.match.join = (conn, hello) => (hello.key ? refusal : join(conn, hello));
      ann.input = { ...ann.input, moveX: 1 };
      net.run(3);
      expect(ann.connections, refusal).toBe(2);
      expect(ann.client.stats.renewals, refusal).toBe(0);
      expect(ann.client.dropped, refusal).toBe(false);
      const tick = ann.client.stats.serverTick;
      net.run(70);
      // Still playing over the first connection.
      expect(ann.client.stats.serverTick, refusal).toBeGreaterThan(tick + 60 * 60);
      expect(ann.player.seat.player, refusal).toBe(ann.player);
      // A room the server does not know will not be known later either. Anything else is worth another try.
      if (refusal === 'room-not-found') expect(ann.connections, refusal).toBe(2);
      else expect(ann.connections, refusal).toBeGreaterThan(2);
    }
  });
});
