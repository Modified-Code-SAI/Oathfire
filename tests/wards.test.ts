// Each team's gatehouse as home ground (`GATE_WARD`): on every match map, a team's starting places are inside its
// own ward and nothing anyone has to fight over is inside either; a team's own heroes mend there, and the other
// team's burn and fall, unless they cannot be hurt just then.

import { beforeAll, describe, expect, it } from 'vitest';
import { GATE_WARD, MATCH } from '../src/sim/data';
import { MATCH_MAPS } from '../src/sim/maps';
import { campOn, Road } from '../src/sim/modes';
import { initPhysics } from '../src/sim/physics';
import { foeWardAt, inWard, wardAt } from '../src/sim/wards';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

describe('the gatehouses as home ground', () => {
  for (const map of Object.values(MATCH_MAPS)) {
    it(`covers each team's own starting places, and nothing to fight over, on ${map.name}`, () => {
      const wards = map.wards!;
      expect(wards.map((w) => w.team).sort()).toEqual([0, 1]);
      for (const spawn of map.spawns) expect(wardAt(wards, spawn.pos)?.team, `${map.name} start ${spawn.pos.x},${spawn.pos.z}`).toBe(spawn.team);
      const def = map.objective!;
      const free = [def.point.pos, ...def.holds.map((h) => h.pos), ...def.tracks.flat(), ...(map.draughts ?? []), ...(map.lifts ?? []).flatMap((l) => [l.foot, l.head])];
      for (const team of [0, 1] as const) free.push(...campOn(new Road(def.tracks[team]), 5).map((s) => s.pos));
      for (const p of free) expect(wardAt(wards, p), `${map.name} ${p.x},${p.y},${p.z}`).toBeNull();
      // The cart comes home outside the gate: its end, and a pusher at its reach beyond it, are not in the ward.
      for (const road of def.tracks) {
        const end = road.at(-1)!;
        for (const w of wards) expect(Math.abs(end.z - w.face)).toBeGreaterThan(1.9);
      }
      // The two are mirror images, as the maps are.
      const [a, b] = wards;
      expect(a!.min.x).toBe(b!.min.x);
      expect(a!.max.z).toBeCloseTo(-b!.min.z, 6);
      expect(a!.face).toBeCloseTo(-b!.face, 6);
      // The way out is outside, in front of the gate.
      for (const w of wards) expect(inWard(w, w.door)).toBe(false);
    });
  }

  it("mends a team's own hurt heroes, quickly", () => {
    const map = MATCH_MAPS.vowbridge!;
    const m = new Match(map);
    const spawn = map.spawns.find((s) => s.team === 0)!;
    const u = m.add('warrior', 0, spawn.pos.x, spawn.pos.z);
    m.place(u, spawn.pos.x, spawn.pos.z, spawn.pos.y + 0.02);
    m.run(0.2);
    u.hp = Math.round(u.maxHp * 0.1);
    m.run(1);
    const share = (u.hp / u.maxHp) - 0.1;
    expect(share).toBeGreaterThan(GATE_WARD.mend * 0.8);
    expect(share).toBeLessThan(GATE_WARD.mend * 1.3);
    m.run(2.5);
    expect(u.hp).toBe(u.maxHp);
    // Quietly: nothing for the scoreboard to count as healing.
    expect(m.count('heal')).toBe(0);
  });

  it("burns the other team's heroes after a moment, and they fall in under two and a half seconds", () => {
    const map = MATCH_MAPS.harrowmill!;
    const m = new Match(map);
    const spawn = map.spawns.find((s) => s.team === 1)!;
    const foe = m.add('templar', 0, spawn.pos.x, spawn.pos.z);
    m.place(foe, spawn.pos.x, spawn.pos.z, spawn.pos.y + 0.02);
    expect(foeWardAt(map.wards, foe.pos, foe.team)?.team).toBe(1);
    // A moment to step back out, unhurt.
    m.run(GATE_WARD.grace - 0.02);
    expect(foe.hp).toBe(foe.maxHp);
    m.run(1);
    expect(foe.alive).toBe(true);
    expect(foe.hp / foe.maxHp).toBeLessThan(1 - GATE_WARD.burn * 0.7);
    m.run(2.5 - GATE_WARD.grace - 1);
    expect(foe.alive).toBe(false);
    const death = m.of('death').find((e) => e.unit === foe.id)!;
    expect(death.killer).toBeNull();
  });

  it('credits a burn that fells a hero to whoever hurt them last', () => {
    const map = MATCH_MAPS.fanewood!;
    const m = new Match(map);
    const spawn = map.spawns.find((s) => s.team === 0)!;
    const intruder = m.add('rogue', 1, spawn.pos.x, spawn.pos.z);
    const keeper = m.add('warrior', 0, spawn.pos.x + 3, spawn.pos.z);
    m.place(intruder, spawn.pos.x, spawn.pos.z, spawn.pos.y + 0.02);
    m.place(keeper, spawn.pos.x + 3, spawn.pos.z, spawn.pos.y + 0.02);
    m.run(0.1);
    m.sim.damage(intruder, 10, keeper, 'test', intruder.pos);
    m.run(2.5);
    expect(intruder.alive).toBe(false);
    expect(m.of('death').find((e) => e.unit === intruder.id)!.killer).toBe(keeper.id);
  });

  it('lets a hero thrown in step back out unhurt', () => {
    const map = MATCH_MAPS.fanewood!;
    const m = new Match(map);
    const foe = map.wards!.find((w) => w.team === 1)!;
    const u = m.add('warrior', 0, foe.door.x, foe.face - foe.out * 1.5);
    m.place(u, foe.door.x, foe.face - foe.out * 1.5, foe.floor + 0.02);
    m.run(0.3);
    m.place(u, foe.door.x, foe.door.z, foe.floor + 0.02);
    m.run(1);
    expect(u.hp).toBe(u.maxHp);
    // Going back in, the grace starts over: it is for stepping out, not for coming and going.
    m.place(u, foe.door.x, foe.face - foe.out * 1.5, foe.floor + 0.02);
    m.run(GATE_WARD.grace + 0.3);
    expect(u.hp).toBeLessThan(u.maxHp);
  });

  it('leaves alone a hero who cannot be hurt just then, as one just come back', () => {
    const map = MATCH_MAPS.bellgarth!;
    const m = new Match(map);
    const spawn = map.spawns.find((s) => s.team === 1)!;
    const foe = m.add('warrior', 0, spawn.pos.x, spawn.pos.z);
    m.place(foe, spawn.pos.x, spawn.pos.z, spawn.pos.y + 0.02);
    m.sim.addEffect(foe, 'immune', foe, 'test', 1);
    m.run(0.9);
    expect(foe.hp).toBe(foe.maxHp);
    m.run(MATCH.spawnProtection);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });

  it('does nothing on a map without gatehouses', () => {
    const m = new Match();
    const u = m.add('warrior', 0, 0, 0);
    m.run(0.1);
    u.hp = 10;
    m.run(1);
    expect(u.hp).toBe(10);
  });
});
