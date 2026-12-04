// Walking onto an enemy's slowing ground online (caltrops, a briar patch, the pale acre, scouring light), past an
// enemy Mire Totem, or by a team mate's Thunderhead. The player's own game slows or speeds up their hero the moment
// it steps in, on the same tick as the server, and the hero is never moved by the server's word: not on stepping
// in, not at each pulse while crossing, not on leaving.

import { beforeAll, describe, expect, it } from 'vitest';
import { SLOWING_GROUND, SPEED_TOTEMS } from '../../src/client/net/predict';
import { DRUID, type HeroId, NECROMANCER, ROGUE, SHAMAN, TEMPLAR } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import type { SummonKind, ZoneKind } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { Match } from '../../tests/helpers';
import { TestNet } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const SLOWING: { kind: ZoneKind; hero: HeroId; radius: number; interval: number }[] = [
  { kind: 'caltrops', hero: 'rogue', ...ROGUE.strewnCaltrops },
  { kind: 'briarPatch', hero: 'druid', ...DRUID.briarPatch },
  { kind: 'paleAcre', hero: 'necromancer', ...NECROMANCER.paleAcre },
  { kind: 'scouringLight', hero: 'templar', ...TEMPLAR.scouringLight },
];

describe('enemy ground that slows', () => {
  for (const [latencyMs, jitterMs] of [
    [110, 25],
    [180, 40],
  ] as const) {
    it(`slows you the moment you step on it, and never pulls you back, on ${latencyMs} ms`, async () => {
      for (const ground of SLOWING) {
        const net = new TestNet();
        const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, 'warrior');
        // The ground's owner is a player too, on a quick link: the server once judged the ground by where they saw Ann.
        const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, ground.hero);
        const a = net.unitOf(ann), b = net.unitOf(bob);
        a.pos = { x: 0, y: 0.2, z: 16 };
        b.pos = { x: 14, y: 0.2, z: -14 };
        ann.input = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
        net.run(1.5);
        const zone = net.match.sim.addZone(b, ground.kind, v3(0, 0, 6), ground.radius, 6, ground.interval);
        net.run(0.3);

        // Ann walks straight across it and out the far side.
        const before = ann.client.stats.corrections;
        let slowed = 0;
        ann.onFrame = () => {
          if (net.unitOf(ann).effects.some((e) => e.kind === 'slow')) slowed++;
        };
        ann.input = { ...ann.input, moveZ: 1 };
        net.run(5);
        const u = net.unitOf(ann);
        expect(u.pos.z, ground.kind).toBeLessThan(6 - ground.radius - 1);
        expect(slowed, ground.kind).toBeGreaterThan(30);
        expect(u.effects.some((e) => e.kind === 'slow'), ground.kind).toBe(false);
        expect(ann.client.stats.corrections - before, ground.kind).toBe(0);
        // When it runs out, Ann's game hears so once, from the server, though it stood in her game too.
        ann.client.drainEvents();
        net.run(1.5);
        const ended = ann.client.drainEvents().filter((e) => e.ev.type === 'zoneEnd' && e.ev.zone === zone.id);
        expect(ended.length, ground.kind).toBe(1);
      }
    });
  }
});

describe('the list of ground that slows, which a player’s game runs for others', () => {
  // Every kind of ground, and the hero who lays it.
  const LAID_BY: Record<ZoneKind, HeroId> = {
    sunward: 'templar',
    aegis: 'templar',
    pilgrimsHalo: 'templar',
    scouringLight: 'templar',
    vigil: 'cleric',
    carriedVigil: 'cleric',
    emberRain: 'pyromancer',
    cinderPatch: 'pyromancer',
    emberTrail: 'pyromancer',
    paleAcre: 'necromancer',
    hemlockCloud: 'rogue',
    caltrops: 'rogue',
    briarPatch: 'druid',
  };

  it('holds every kind that changes how fast anyone in it moves, and no other', () => {
    for (const [kind, hero] of Object.entries(LAID_BY) as [ZoneKind, HeroId][]) {
      const m = new Match();
      const owner = m.add(hero, 0, 0, -10);
      const friend = m.add('warrior', 0, -1, 0);
      const foe = m.add('warrior', 1, 1, 0);
      m.ready();
      m.sim.addZone(owner, kind, v3(0, 0, 0), 3, 2, 0.5);
      m.ticks(2);
      const moves = [friend, foe].some((u) => u.effects.some((e) => e.kind === 'slow' || e.kind === 'haste'));
      expect(moves, kind).toBe(SLOWING_GROUND.has(kind));
    }
  });
});

describe('an enemy Mire Totem', () => {
  for (const [latencyMs, jitterMs] of [
    [110, 25],
    [180, 40],
  ] as const) {
    it(`slows you as you pass it, and never pulls you back, on ${latencyMs} ms`, async () => {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, 'warrior');
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'shaman');
      const a = net.unitOf(ann), b = net.unitOf(bob);
      a.pos = { x: 0, y: 0.2, z: 20 };
      b.pos = { x: 14, y: 0.2, z: -14 };
      ann.input = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
      net.run(1.5);
      const M = SHAMAN.mireTotem;
      const totem = net.match.sim.addSummon(b, 'mireTotem', v3(2.5, 0, 6), 0, {
        hp: M.hp,
        radius: M.radius,
        height: M.height,
        duration: M.duration,
      });
      totem.grounded = true;
      net.run(0.4);

      // Ann walks right past it and on out of its reach.
      const before = ann.client.stats.corrections;
      let slowed = 0;
      ann.onFrame = () => {
        if (net.unitOf(ann).effects.some((e) => e.kind === 'slow')) slowed++;
      };
      ann.input = { ...ann.input, moveZ: 1 };
      net.run(5.5);
      expect(slowed).toBeGreaterThan(120);
      expect(net.unitOf(ann).pos.z).toBeLessThan(6 - M.auraRadius + 2);
      expect(ann.client.stats.corrections - before).toBe(0);
    });
  }
});

describe('a team mate’s Thunderhead', () => {
  for (const [latencyMs, jitterMs] of [
    [110, 25],
    [180, 40],
  ] as const) {
    it(`speeds you up as you pass it, and never jerks you forward, on ${latencyMs} ms`, async () => {
      const net = new TestNet();
      const ann = await net.join('Ann', { latencyMs, jitterMs }, 60, 'warrior');
      const bob = await net.join('Bob', { latencyMs: 40, jitterMs: 5 }, 60, 'shaman');
      const a = net.unitOf(ann), b = net.unitOf(bob);
      a.pos = { x: 0, y: 0.2, z: 22 };
      b.pos = { x: 18, y: 0.2, z: -18 };
      ann.input = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
      net.run(1.5);
      const T = SHAMAN.thunderhead;
      const totem = net.match.sim.addSummon(b, 'thunderheadTotem', v3(2.5, 0, 6), 0, {
        hp: T.hp,
        radius: T.radius,
        height: T.height,
        duration: T.duration,
      });
      totem.grounded = true;
      net.run(0.4);

      const before = ann.client.stats.corrections;
      let hasted = 0;
      ann.onFrame = () => {
        if (net.unitOf(ann).effects.some((e) => e.kind === 'haste')) hasted++;
      };
      ann.input = { ...ann.input, moveZ: 1 };
      net.run(6);
      expect(hasted).toBeGreaterThan(150);
      expect(ann.client.stats.corrections - before).toBe(0);
    });
  }
});

describe('the list of totems that change speed, which a player’s game runs for others', () => {
  const TOTEMS: SummonKind[] = [
    'wellspringTotem',
    'graniteTotem',
    'thunderheadTotem',
    'springTotem',
    'mireTotem',
    'shudderstoneTotem',
    'deepwellTotem',
  ];

  it('holds every totem that changes how fast anyone near it moves, and no other', () => {
    for (const kind of TOTEMS) {
      const m = new Match();
      const owner = m.add('shaman', 0, 0, -10);
      const friend = m.add('warrior', 0, -1.5, 0);
      const foe = m.add('warrior', 1, 1.5, 0);
      m.ready();
      const totem = m.sim.addSummon(owner, kind, v3(0, 0, 2), 0, { hp: 500, radius: 0.35, height: 1.5, duration: 5 });
      totem.grounded = true;
      let moves = false;
      for (let i = 0; i < 90 && !moves; i++) {
        m.ticks(1);
        moves = [friend, foe].some((u) => u.effects.some((e) => e.kind === 'slow' || e.kind === 'haste'));
      }
      expect(moves, kind).toBe(SPEED_TOTEMS.has(kind));
    }
  });
});
