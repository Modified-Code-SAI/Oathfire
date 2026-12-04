// Bellgarth's three barrels at the foot of the hill north of the press house stand against it: a gap behind them
// just wider than a body held a hero who dropped into it, with no walk out.
import { beforeAll, describe, expect, it } from 'vitest';
import { ABBEY as BELLGARTH } from '../src/sim/maps/abbey';
import { initPhysics } from '../src/sim/physics';
import { v3 } from '../src/sim/vec';
import { Match } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

describe('the barrels at the foot of the hill', () => {
  for (const side of [1, -1]) {
    it(`hold nobody behind them, on the ${side > 0 ? 'south' : 'north'} side`, () => {
      // Dropped from the hilltop at the hill's foot behind each barrel, a hero can always walk away.
      for (const x of [-13.6, -13.2, -12.8, -12.6, -12.4, -12.0]) {
        const m = new Match(BELLGARTH);
        const u = m.add('warrior', 0, BELLGARTH.spawns[0]!.pos.x, BELLGARTH.spawns[0]!.pos.z);
        m.ready();
        const at = v3(x, 6.3, side * 14.45);
        u.pos = { ...at }; u.prevPos = { ...at }; u.vel = v3();
        m.run(1.5);
        const landed = { ...u.pos };
        let out = 0;
        for (let k = 0; k < 8; k++) {
          u.pos = { ...landed }; u.prevPos = { ...landed }; u.vel = v3();
          m.face(u, (k / 8) * Math.PI * 2);
          m.hold(u, { moveZ: 1 });
          m.run(1);
          m.hold(u, {});
          if (Math.hypot(u.pos.x - landed.x, u.pos.z - landed.z) > 0.6) out++;
        }
        expect(out, `dropped at x ${x}, landed at ${landed.x.toFixed(2)},${landed.y.toFixed(2)},${landed.z.toFixed(2)}`).toBeGreaterThan(1);
      }
    });
  }
});
