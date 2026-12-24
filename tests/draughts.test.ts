// The healing draughts on the match maps' side routes: what one does for a hurt hero who reaches it, how soon
// another stands in its place, that nobody is given the credit for it, and where each one stands on each map.

import { beforeAll, describe, expect, it } from 'vitest';
import { NavGrid } from '../src/sim/bots/nav';
import { DRAUGHT, DRAUGHT_ABILITY } from '../src/sim/data';
import type { MapDef } from '../src/sim/map';
import { MATCH_MAPS } from '../src/sim/maps';
import { underProps } from '../src/sim/maps/props';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { type Counted, Scorekeeper, emptyTally } from '../src/sim/tally';
import { v3 } from '../src/sim/vec';
import { ARENA } from './arena';
import { Match, seconds } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const SPOT = v3(6, 0, 4);
const WITH_ONE: MapDef = { ...ARENA, draughts: [SPOT] };
const DOWN = v3(0, -1, 0);

/** A match on the test arena with one draught, and a hero standing well away from it with `share` of their health. */
const bench = (share: number) => {
  const m = new Match(WITH_ONE);
  const hero = m.add('warrior', 0, -6, 4);
  m.ready();
  hero.hp = Math.round(hero.maxHp * share);
  return { m, hero, draught: m.sim.draughts[0]! };
};

describe('a healing draught', () => {
  it('gives a hurt hero who reaches it back two fifths of their health at once, and another stands there 15 s later', () => {
    const { m, hero, draught } = bench(0.3);
    const before = hero.hp;
    m.run(0.5);
    expect(hero.hp).toBe(before);
    m.place(hero, SPOT.x + 0.4, SPOT.z);
    m.ticks(2);
    const healed = Math.round(hero.maxHp * DRAUGHT.heal);
    expect(hero.hp).toBe(before + healed);
    expect(m.healingTo(hero, DRAUGHT_ABILITY)).toBe(healed);
    expect(m.of('heal').filter((e) => e.ability === DRAUGHT_ABILITY)).toHaveLength(1);
    expect(draught.back).toBeGreaterThan(m.sim.tick);

    // Still hurt and still standing there, but there is nothing left to drink until the next one stands.
    hero.hp = Math.round(hero.maxHp * 0.3);
    m.clear();
    m.ticks(seconds(DRAUGHT.back) - 10);
    expect(m.healingTo(hero, DRAUGHT_ABILITY)).toBe(0);
    // Keep hero wounded right before the draught reappears (Paladins OOC regen heals idle heroes after 5s).
    hero.hp = Math.round(hero.maxHp * 0.3);
    hero.lastDamagedTick = m.sim.tick;
    m.ticks(12);
    expect(m.healingTo(hero, DRAUGHT_ABILITY)).toBe(healed);
  });

  it('is left standing for someone who needs it, and never heals past full', () => {
    const { m, hero, draught } = bench(1);
    m.place(hero, SPOT.x, SPOT.z);
    m.run(0.5);
    expect(m.healingTo(hero)).toBe(0);
    expect(draught.back).toBeLessThanOrEqual(m.sim.tick);

    hero.hp = hero.maxHp - 20;
    m.ticks(2);
    expect(hero.hp).toBe(hero.maxHp);
    expect(m.healingTo(hero, DRAUGHT_ABILITY)).toBe(20);
  });

  it('is drunk by whichever hurt hero, of either team, is nearer, and not by one on a ledge above it', () => {
    const { m, hero } = bench(0.5);
    const foe = m.add('rogue', 1, 12, 12);
    m.ready();
    foe.hp = Math.round(foe.maxHp * 0.5);
    hero.hp = Math.round(hero.maxHp * 0.5);
    m.place(hero, SPOT.x - 0.8, SPOT.z);
    m.place(foe, SPOT.x + 0.3, SPOT.z, 0.02);
    m.ticks(2);
    expect(m.healingTo(foe, DRAUGHT_ABILITY)).toBeGreaterThan(0);
    expect(m.healingTo(hero, DRAUGHT_ABILITY)).toBe(0);

    // Up on the ledge in the corner, right over a draught, is too far above it to drink.
    const high = new Match({ ...ARENA, draughts: [v3(-20, 0, 20)] });
    const climber = high.add('cleric', 0, -20, 20);
    high.place(climber, -20, 20, 2.02);
    high.ready();
    climber.hp = Math.round(climber.maxHp * 0.4);
    high.run(1);
    expect(high.healingTo(climber, DRAUGHT_ABILITY)).toBe(0);
  });

  it('counts as nobody\'s healing on the scoreboard', () => {
    const seat: Counted & { name: string } = { name: 'Ann', team: 0, ...emptyTally() };
    const keeper = new Scorekeeper(
      (unit) => (unit === 1 ? seat : undefined),
      (unit) => (unit === 1 ? seat : undefined),
    );
    keeper.take([{ type: 'heal', target: 1, source: 1, amount: 300, ability: DRAUGHT_ABILITY }], 0);
    expect(seat.healing).toBe(0);
    keeper.take([{ type: 'heal', target: 1, source: 1, amount: 300, ability: 'mendingLight' }], 0);
    expect(seat.healing).toBe(300);
  });
});

describe('the draughts on the match maps', () => {
  const maps = Object.values(MATCH_MAPS);

  it('stand two on each half of every match map, the one half the mirror image of the other', () => {
    for (const map of maps) {
      const spots = map.draughts ?? [];
      expect(spots, map.id).toHaveLength(4);
      for (const spot of spots) {
        expect(spots.some((o) => o.x === spot.x && o.y === spot.y && o.z === -spot.z), `${map.id}: ${spot.x}, ${spot.z}`).toBe(true);
      }
    }
  });

  it('stand on the ways round, on open ground a hero can reach, clear of the cart\'s road and every start', () => {
    for (const map of maps) {
      const collision = new MapCollision(map);
      const nav = NavGrid.build(collision, map);
      for (const spot of map.draughts ?? []) {
        const where = `${map.id}: the draught at ${spot.x}, ${spot.z}`;
        // Off the middle road, out to one side.
        expect(Math.abs(spot.x), where).toBeGreaterThan(9);
        // On the ground, with room round it for a hero's body and nothing in the way of walking onto it.
        const hit = collision.raycast(v3(spot.x, spot.y + 2, spot.z), DOWN, 4);
        expect(hit && 2 - hit.distance, where).toBeCloseTo(0, 1);
        for (let a = 0; a < 8; a++) {
          const x = spot.x + Math.cos((a / 8) * Math.PI * 2) * 0.9, z = spot.z + Math.sin((a / 8) * Math.PI * 2) * 0.9;
          expect(underProps(map.props ?? [], x, z), where).toBe(false);
          expect(collision.lineOfSight(v3(spot.x, spot.y + 1, spot.z), v3(x, spot.y + 1, z)), where).toBe(true);
        }
        // Somewhere the walk from the starts reaches.
        const node = nav.nodes[nav.nearest(spot)];
        expect(node?.reached, where).toBe(true);
        expect(Math.hypot(node!.x - spot.x, node!.z - spot.z), where).toBeLessThan(1.5);
        expect(Math.abs(node!.y - spot.y), where).toBeLessThan(0.3);
        // Not where the cart rolls or a team starts.
        for (const track of map.objective!.tracks) {
          for (let i = 1; i < track.length; i++) {
            const a = track[i - 1]!, b = track[i]!;
            for (let t = 0; t <= 1; t += 0.05) {
              expect(Math.hypot(a.x + (b.x - a.x) * t - spot.x, a.z + (b.z - a.z) * t - spot.z), where).toBeGreaterThan(4);
            }
          }
        }
        for (const start of map.spawns) expect(Math.hypot(start.pos.x - spot.x, start.pos.z - spot.z), where).toBeGreaterThan(15);
      }
      collision.dispose();
    }
  }, 60_000);
});
