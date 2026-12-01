// Bots and rooftops. Bots never walk up onto a roof, but a leap, a teleport or a blast can put one there,
// and then it comes back down to the fight instead of standing on the roof for the rest of the match.

import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_RATE } from '../../sim/data';
import { MATCH_MAPS } from '../../sim/maps';
import { type PitchedRoof, roofOf } from '../../sim/maps/shapes';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { v3 } from '../../sim/vec';
import { Session } from './session';

beforeAll(async () => {
  await initPhysics();
});

describe('a bot carried up onto a roof', () => {
  it('finds its way down, without falling off the map', () => {
    for (const id of Object.keys(MATCH_MAPS)) {
      const s = new Session({ mode: 'skirmish', game: 'emberRun', map: id, hero: 'warrior', body: 'male' }, 7);
      const roofs = s.map.pieces.map(roofOf).filter((r): r is PitchedRoof => r !== null);
      // The other team stays at home, so that nobody is defeated in a fight while coming down.
      for (const seat of s.seats) if (seat.team !== s.me.team) seat.bot = null;
      // Each roof in turn, each with a bot of the player's team put on its ridge.
      const bots = s.seats.filter((seat) => seat.bot && seat.team === s.me.team);
      for (const [i, roof] of roofs.entries()) {
        const seat = bots[i % bots.length]!;
        const u = seat.unit;
        if (!u.alive) continue;
        const ridge = roof.eave + roof.rise;
        u.pos = v3(roof.x, ridge + 0.3, roof.z);
        u.prevPos = { ...u.pos };
        u.vel = v3();
        u.grounded = false;
        let down = false, fell = false;
        for (let t = 0; t < TICK_RATE * 12 && !down; t++) {
          for (const ev of s.step(NO_INPUT)) if (ev.type === 'death' && ev.unit === u.id) fell = true;
          if (fell) break;
          down = u.grounded && u.pos.y < roof.wallTop - 1;
        }
        expect(fell, `${id}: bot on the roof at ${roof.x}, ${roof.z}`).toBe(false);
        expect(down, `${id}: bot on the roof at ${roof.x}, ${roof.z}`).toBe(true);
      }
    }
  });

  it('comes down to fight an enemy in sight below, even where a fall from the bridge is the end of a hero', () => {
    const s = new Session({ mode: 'skirmish', game: 'emberRun', map: 'vowbridge', hero: 'warrior', body: 'male' }, 11);
    const roof = s.map.pieces.map(roofOf).find((r): r is PitchedRoof => r !== null && r.x < 0 && r.z > 0)!;
    for (const seat of s.seats) if (seat.team !== s.me.team || seat === s.me) seat.bot = null;
    const foe = s.seats.find((seat) => seat.team !== s.me.team)!.unit;
    // The enemy stands in the street beside the house, in plain sight of its roof.
    foe.pos = v3(0, 8, roof.z);
    foe.prevPos = { ...foe.pos };
    for (const seat of s.seats.filter((x) => x.bot)) {
      const u = seat.unit;
      u.pos = v3(roof.x, roof.eave + roof.rise + 0.3, roof.z);
      u.prevPos = { ...u.pos };
      u.vel = v3();
      u.grounded = false;
      let down = false;
      for (let t = 0; t < TICK_RATE * 10 && !down; t++) {
        s.step(NO_INPUT);
        foe.hp = foe.maxHp;
        down = u.grounded && u.pos.y < roof.wallTop - 1;
      }
      expect(u.alive, seat.hero).toBe(true);
      expect(down, seat.hero).toBe(true);
      // Out of the way of the next.
      u.pos = v3(0, 8, 40);
      u.prevPos = { ...u.pos };
    }
  });
});
