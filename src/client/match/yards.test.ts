import { beforeAll, describe, expect, it } from 'vitest';
import { YARD } from '../../sim/maps/yard';
import { PRACTICE_YARD, PROP_PIECES, YARD_PROPS, underProp } from '../../sim/maps/yardProps';
import { FREEPLAY_YARD, MATCH_YARD } from '../../sim/net/arena';
import { MapCollision, initPhysics } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { Session } from './session';

beforeAll(async () => {
  await initPhysics();
});

const at = (x: number, y: number, z: number) => ({ x, y, z });

describe('the props that stand about the yard', () => {
  it('leave every place a hero starts clear, with room to turn', () => {
    for (const map of [PRACTICE_YARD, MATCH_YARD, FREEPLAY_YARD]) {
      for (const spawn of map.spawns) {
        for (let a = 0; a < 8; a++) {
          const x = spawn.pos.x + Math.cos((a / 8) * Math.PI * 2) * 0.9, z = spawn.pos.z + Math.sin((a / 8) * Math.PI * 2) * 0.9;
          expect(underProp(x, z), `${map.id} at ${spawn.pos.x}, ${spawn.pos.z}`).toBe(false);
        }
      }
    }
  });

  it('leave both ends of free play online room to start, clear of the dummies and the yard', () => {
    const sim = new Sim(new MapCollision(FREEPLAY_YARD), FREEPLAY_YARD, { practice: true });
    const heroes = [0, 1].flatMap((team) => [0, 1, 2, 3, 4].map((slot) => sim.addHero('templar', team, slot)));
    const started = heroes.map((h) => ({ ...h.pos }));
    for (const spawn of FREEPLAY_YARD.spawns) {
      for (const dummy of FREEPLAY_YARD.dummies) {
        for (const end of [dummy.pos, dummy.rail?.to ?? dummy.pos]) expect(Math.hypot(end.x - spawn.pos.x, end.z - spawn.pos.z)).toBeGreaterThan(2.5);
      }
    }
    for (let i = 0; i < 30; i++) sim.step(new Map());
    heroes.forEach((h, i) => {
      // Nothing pushed them aside or let them fall: each stands where it started, on the ground.
      expect(Math.hypot(h.pos.x - started[i]!.x, h.pos.z - started[i]!.z), `hero ${i}`).toBeLessThan(0.2);
      expect(Math.abs(h.pos.y)).toBeLessThan(0.05);
    });
  });

  it('stand inside the walls', () => {
    // The walls' inner faces are at 24 east and west, 24 south and 32 north.
    for (const piece of PROP_PIECES) {
      let reachX = 0, reachZ = 0;
      if (piece.shape === 'box') {
        const yaw = 2 * Math.atan2(piece.rot.y, piece.rot.w);
        reachX = Math.abs(piece.half.x * Math.cos(yaw)) + Math.abs(piece.half.z * Math.sin(yaw));
        reachZ = Math.abs(piece.half.x * Math.sin(yaw)) + Math.abs(piece.half.z * Math.cos(yaw));
      } else reachX = reachZ = piece.radius;
      expect(Math.abs(piece.pos.x) + reachX).toBeLessThan(24);
      expect(piece.pos.z + reachZ).toBeLessThan(24);
      expect(piece.pos.z - reachZ).toBeGreaterThan(-32);
    }
    expect(YARD_PROPS.length).toBeGreaterThanOrEqual(7);
  });

  it('are solid in practice and in a match, and open where they look open', () => {
    for (const mode of ['practice', 'skirmish'] as const) {
      const { collision } = new Session({ mode, hero: 'warrior', body: 'male' }, 3).sim;
      // The stall on the east wall: its counter stops a shot, the gap under its awning does not.
      expect(collision.lineOfSight(at(20, 0.6, 11.5), at(23.7, 0.6, 11.5)), mode).toBe(false);
      expect(collision.lineOfSight(at(20, 1.26, 11.5), at(23.5, 1.26, 11.5)), mode).toBe(true);
      // The knight at the north end of the road.
      expect(collision.lineOfSight(at(-2, 1.5, -31.3), at(2, 1.5, -31.3)), mode).toBe(false);
    }
  });

  it('hide no practice target that could be seen from where the player starts', () => {
    const bare = new MapCollision(YARD), dressed = new MapCollision(PRACTICE_YARD);
    const eye = at(YARD.spawns[0]!.pos.x, YARD.spawns[0]!.pos.y + 1.6, YARD.spawns[0]!.pos.z);
    let seen = 0;
    for (const dummy of YARD.dummies) {
      for (const end of [dummy.pos, dummy.rail?.to ?? dummy.pos]) {
        const chest = at(end.x, end.y + 1.2, end.z);
        if (!bare.lineOfSight(eye, chest)) continue;
        seen++;
        expect(dressed.lineOfSight(eye, chest), `the dummy at ${end.x}, ${end.z}`).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(6);
  });
});
