import { beforeAll, describe, expect, it } from 'vitest';
import { BODY, DUMMY, MOVE, PYROMANCER, TICK_RATE } from '../src/sim/data';
import { YARD } from '../src/sim/maps/yard';
import { MapCollision, initPhysics } from '../src/sim/physics';
import { Sim } from '../src/sim/sim';
import { BTN, type InputCmd, type SimEvent, type Unit } from '../src/sim/types';
import { type V3, v3 } from '../src/sim/vec';

beforeAll(async () => {
  await initPhysics();
});

interface Rig {
  sim: Sim;
  hero: Unit;
  events: SimEvent[];
  /** Runs `seconds` of game time with the given input. */
  run(seconds: number, cmd?: Partial<InputCmd>): void;
  /** Points the hero's view at a world position. */
  lookAt(target: V3): { yaw: number; pitch: number };
}

/** `alt` picks the form on right mouse: 0 is Kilnbreath, the standard one, and 1 the Scorchlance. */
const makeRig = (practice = false, alt = 0): Rig => {
  const sim = new Sim(new MapCollision(YARD), YARD, { practice });
  const hero = sim.addHero('pyromancer', 0, 0, { build: { alt } });
  const events: SimEvent[] = [];
  const view = { yaw: 0, pitch: 0 };
  const rig: Rig = {
    sim,
    hero,
    events,
    run(seconds, cmd = {}) {
      const n = Math.round(seconds * TICK_RATE);
      for (let i = 0; i < n; i++) {
        const full: InputCmd = { moveX: 0, moveZ: 0, buttons: 0, ...view, ...cmd };
        sim.step(new Map([[hero.id, full]]));
        events.push(...sim.events);
        sim.events = [];
      }
    },
    lookAt(target) {
      const eye = sim.eye(hero);
      const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
      view.yaw = Math.atan2(-dx, -dz);
      view.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      return view;
    },
  };
  rig.run(0.5); // Settle onto the ground.
  return rig;
};

const dummyAt = (sim: Sim, x: number, z: number): Unit => {
  const found = sim.units.find((u) => u.dummy && Math.abs(u.dummy.spawn.pos.x - x) < 0.01 && Math.abs(u.dummy.spawn.pos.z - z) < 0.01);
  if (!found) throw new Error(`No dummy at ${x}, ${z}`);
  return found;
};

const damageTo = (events: SimEvent[], unit: Unit): number =>
  events.reduce((sum, e) => (e.type === 'damage' && e.target === unit.id ? sum + e.amount : sum), 0);

describe('movement', () => {
  it('lands on the ground and stands still', () => {
    const { hero } = makeRig();
    expect(hero.grounded).toBe(true);
    expect(hero.pos.y).toBeGreaterThan(-0.01);
    expect(hero.pos.y).toBeLessThan(0.06);
    expect(Math.hypot(hero.vel.x, hero.vel.z)).toBeLessThan(0.01);
  });

  it('walks forward at the hero speed', () => {
    const rig = makeRig();
    const startZ = rig.hero.pos.z;
    rig.run(1, { moveZ: 1 });
    const moved = startZ - rig.hero.pos.z;
    expect(moved).toBeGreaterThan(PYROMANCER.moveSpeed * 0.9);
    expect(moved).toBeLessThan(PYROMANCER.moveSpeed * 1.01);
    expect(Math.abs(rig.hero.pos.x)).toBeLessThan(0.01);
  });

  it('strafes right along +X when facing north', () => {
    const rig = makeRig();
    rig.run(0.5, { moveX: 1 });
    expect(rig.hero.pos.x).toBeGreaterThan(2);
  });

  it('does not move faster on a diagonal', () => {
    const rig = makeRig();
    rig.run(1, { moveX: 1, moveZ: 1 });
    expect(Math.hypot(rig.hero.vel.x, rig.hero.vel.z)).toBeCloseTo(PYROMANCER.moveSpeed, 1);
  });

  it('stops quickly when the keys are released', () => {
    const rig = makeRig();
    rig.run(0.5, { moveZ: 1 });
    rig.run(0.2);
    expect(Math.hypot(rig.hero.vel.x, rig.hero.vel.z)).toBeLessThan(0.01);
  });

  it('jumps to the expected height and lands again', () => {
    const rig = makeRig();
    const groundY = rig.hero.pos.y;
    let peak = 0;
    rig.run(1 / TICK_RATE, { buttons: BTN.JUMP });
    for (let i = 0; i < 90; i++) {
      rig.run(1 / TICK_RATE);
      peak = Math.max(peak, rig.hero.pos.y - groundY);
    }
    const expected = (MOVE.jumpSpeed * MOVE.jumpSpeed) / (2 * MOVE.gravity);
    expect(peak).toBeGreaterThan(expected * 0.9);
    expect(peak).toBeLessThan(expected * 1.05);
    expect(rig.hero.grounded).toBe(true);
    expect(rig.events.some((e) => e.type === 'jump')).toBe(true);
    expect(rig.events.some((e) => e.type === 'land')).toBe(true);
  });

  it('does not jump again while the key is held', () => {
    const rig = makeRig();
    rig.run(3, { buttons: BTN.JUMP });
    expect(rig.events.filter((e) => e.type === 'jump').length).toBe(1);
  });

  it('walks up the ramp onto the dais', () => {
    const rig = makeRig();
    rig.run(3.2, { moveZ: 1 });
    expect(rig.hero.pos.z).toBeLessThan(0.5);
    expect(rig.hero.pos.y).toBeGreaterThan(1.15);
    expect(rig.hero.pos.y).toBeLessThan(1.3);
    expect(rig.hero.grounded).toBe(true);
  });

  it('climbs the stairs on the east side of the dais', () => {
    const rig = makeRig();
    rig.hero.pos = v3(9, 0.05, -4);
    rig.run(0.2);
    rig.run(1.2, { moveZ: 1, yaw: Math.PI / 2 }); // Facing west.
    expect(rig.hero.pos.x).toBeLessThan(5);
    expect(rig.hero.pos.y).toBeGreaterThan(1.15);
  });

  it('is stopped by the yard wall', () => {
    const rig = makeRig();
    rig.run(3, { moveZ: -1 });
    expect(rig.hero.pos.z).toBeLessThan(24 - BODY.radius + 0.05);
    expect(rig.hero.pos.z).toBeGreaterThan(23);
  });

  it('cannot walk through a crate', () => {
    const rig = makeRig();
    rig.hero.pos = v3(-7, 0.05, 14);
    rig.run(0.2);
    rig.run(2, { moveZ: 1 });
    expect(rig.hero.pos.z).toBeGreaterThan(10.6 + BODY.radius - 0.05);
  });
});

describe('Cinder Bolt', () => {
  it('hits a dummy for its direct damage', () => {
    const rig = makeRig();
    const target = dummyAt(rig.sim, 4, 9);
    rig.lookAt(rig.sim.center(target));
    rig.run(1 / TICK_RATE, { buttons: BTN.FIRE });
    rig.run(0.4);
    expect(rig.events.filter((e) => e.type === 'fire').length).toBe(1);
    expect(damageTo(rig.events, target)).toBe(PYROMANCER.cinderBolt.directDamage);
  });

  it('leaves a damaged dummy hurt for a while, then it mends', () => {
    const rig = makeRig();
    const target = dummyAt(rig.sim, 4, 9);
    rig.lookAt(rig.sim.center(target));
    rig.run(1 / TICK_RATE, { buttons: BTN.FIRE });
    rig.run(DUMMY.mendDelay - 0.5);
    expect(target.hp).toBe(DUMMY.standardHp - PYROMANCER.cinderBolt.directDamage);
    rig.run(1);
    expect(target.hp).toBe(DUMMY.standardHp);
    expect(rig.events.filter((e) => e.type === 'mend' && e.unit === target.id).length).toBe(1);
  });

  it('fires at its set rhythm while held', () => {
    const rig = makeRig();
    rig.lookAt(v3(0, 30, -10));
    rig.run(PYROMANCER.cinderBolt.interval * 4 + 0.05, { buttons: BTN.FIRE });
    expect(rig.events.filter((e) => e.type === 'fire').length).toBe(5);
  });

  it('defeats a standard dummy in direct hits, and the dummy comes back', () => {
    const rig = makeRig();
    const target = dummyAt(rig.sim, 4, 9);
    const shots = Math.ceil(DUMMY.standardHp / PYROMANCER.cinderBolt.directDamage);
    rig.lookAt(rig.sim.center(target));
    rig.run(PYROMANCER.cinderBolt.interval * shots + 0.5, { buttons: BTN.FIRE });
    expect(target.alive).toBe(false);
    expect(rig.events.filter((e) => e.type === 'damage' && e.target === target.id).length).toBe(shots);
    rig.run(DUMMY.respawnTime + 0.5);
    expect(target.alive).toBe(true);
    expect(target.hp).toBe(DUMMY.standardHp);
  });

  it('bursts on the ground and splashes nearby dummies', () => {
    const rig = makeRig();
    const a = dummyAt(rig.sim, -14, -1);
    const b = dummyAt(rig.sim, -12.3, -2.7);
    rig.hero.pos = v3(-13, 0.05, 8);
    rig.run(0.2);
    rig.lookAt(v3(-13.2, 0, -1.8)); // The ground between them.
    rig.run(1 / TICK_RATE, { buttons: BTN.FIRE });
    rig.run(0.5);
    const burst = PYROMANCER.cinderBolt;
    for (const d of [a, b]) {
      const dealt = damageTo(rig.events, d);
      expect(dealt).toBeGreaterThanOrEqual(burst.burstDamage * burst.burstEdgeShare);
      expect(dealt).toBeLessThanOrEqual(burst.burstDamage);
    }
  });

  it('is blocked by cover', () => {
    const rig = makeRig();
    const target = dummyAt(rig.sim, -4, 9);
    // Stand behind the crate stack, aiming through it at a dummy.
    rig.hero.pos = v3(-9.4, 0.05, 11);
    rig.run(0.2);
    rig.lookAt(rig.sim.center(target));
    rig.run(1 / TICK_RATE, { buttons: BTN.FIRE });
    rig.run(0.4);
    expect(damageTo(rig.events, target)).toBe(0);
    expect(rig.events.some((e) => e.type === 'impact')).toBe(true);
  });
});

describe('Scorchlance', () => {
  it('pierces every dummy in line at full charge, then goes on cooldown', () => {
    const rig = makeRig(false, 1);
    const near = dummyAt(rig.sim, -12.3, -2.7);
    const far = dummyAt(rig.sim, -12, -23);
    rig.hero.pos = v3(-12.6, 0.05, 15);
    rig.run(0.2);
    rig.lookAt(rig.sim.center(far));
    rig.run(PYROMANCER.flameLance.chargeTime + 0.2, { buttons: BTN.ALT });
    expect(rig.hero.hero!.charging).toBe(true);
    expect(rig.hero.hero!.charge).toBe(1);
    rig.run(1 / TICK_RATE);
    expect(damageTo(rig.events, near)).toBe(PYROMANCER.flameLance.maxDamage);
    expect(damageTo(rig.events, far)).toBe(PYROMANCER.flameLance.maxDamage);
    expect(rig.hero.hero!.cooldown.alt).toBeGreaterThan(0);
    const beam = rig.events.find((e) => e.type === 'beam');
    expect(beam && beam.type === 'beam' && beam.hits).toBe(2);
  });

  it('does less damage on a quick tap and slows the hero while charging', () => {
    const rig = makeRig(false, 1);
    const target = dummyAt(rig.sim, 4, 9);
    rig.lookAt(rig.sim.center(target));
    rig.run(0.5, { buttons: BTN.ALT, moveX: 1 });
    expect(Math.hypot(rig.hero.vel.x, rig.hero.vel.z)).toBeCloseTo(
      PYROMANCER.moveSpeed * PYROMANCER.flameLance.moveSpeedWhileCharging,
      1,
    );
    const rig2 = makeRig(false, 1);
    const target2 = dummyAt(rig2.sim, 4, 9);
    rig2.lookAt(rig2.sim.center(target2));
    rig2.run(0.1, { buttons: BTN.ALT });
    rig2.run(1 / TICK_RATE);
    const dealt = damageTo(rig2.events, target2);
    expect(dealt).toBeGreaterThanOrEqual(PYROMANCER.flameLance.minDamage);
    expect(dealt).toBeLessThan(PYROMANCER.flameLance.maxDamage * 0.5);
  });
});

describe('Frost Ring', () => {
  it('damages and roots nearby dummies, stopping one on its rail', () => {
    const rig = makeRig();
    const mover = dummyAt(rig.sim, 9, 2);
    rig.hero.pos = v3(mover.pos.x + 2, 0.05, 4);
    rig.run(0.1);
    rig.run(1 / TICK_RATE, { buttons: BTN.Q });
    expect(damageTo(rig.events, mover)).toBe(PYROMANCER.frostRing.damage);
    expect(rig.sim.isFrozen(mover)).toBe(true);
    const x = mover.pos.x;
    rig.run(1);
    expect(mover.pos.x).toBe(x);
    rig.run(1);
    expect(rig.sim.isFrozen(mover)).toBe(false);
    expect(mover.pos.x).not.toBe(x);
    expect(rig.hero.hero!.cooldown.q).toBeGreaterThan(0);
  });

  it('gives a shorter root when chained', () => {
    const rig = makeRig();
    const target = dummyAt(rig.sim, 4, 9);
    rig.sim.applyRoot(target, 1.5);
    rig.sim.applyRoot(target, 1.5);
    const frozen = rig.events.concat(rig.sim.events).filter((e) => e.type === 'frozen');
    expect(frozen.length).toBe(2);
    expect(frozen[1]!.type === 'frozen' && frozen[1]!.duration).toBeLessThan(1.5);
  });
});

describe('Emberstep', () => {
  it('teleports the full distance in open ground', () => {
    const rig = makeRig();
    const startZ = rig.hero.pos.z;
    rig.run(1 / TICK_RATE, { buttons: BTN.F });
    const moved = startZ - rig.hero.pos.z;
    expect(moved).toBeGreaterThan(PYROMANCER.emberstep.distance - 0.3);
    expect(moved).toBeLessThan(PYROMANCER.emberstep.distance + 0.2);
    expect(rig.events.some((e) => e.type === 'teleport')).toBe(true);
    rig.run(0.5);
    expect(rig.hero.grounded).toBe(true);
  });

  it('stops at a wall instead of passing through it', () => {
    const rig = makeRig();
    rig.run(1 / TICK_RATE, { buttons: BTN.F, yaw: Math.PI }); // Facing the south wall, 5 m away.
    expect(rig.hero.pos.z).toBeLessThan(24 - BODY.radius + 0.01);
    expect(rig.hero.pos.z).toBeGreaterThan(22.5);
  });

  it('can carry the hero up onto the watch platform', () => {
    const rig = makeRig();
    rig.hero.pos = v3(6, 0.05, -24);
    rig.run(0.2);
    // Facing east, aiming over the deck's west edge from below.
    rig.run(1 / TICK_RATE, { buttons: BTN.F, yaw: -Math.PI / 2, pitch: 0.62 });
    rig.run(1);
    expect(rig.hero.pos.y).toBeGreaterThan(3.1);
    expect(rig.hero.grounded).toBe(true);
  });
});

describe('Cinderfall', () => {
  it('fills from damage, marks a circle, and lands for heavy area damage', () => {
    const rig = makeRig();
    const h = rig.hero.hero!;
    expect(h.ult).toBeLessThan(1);
    rig.run(1 / TICK_RATE, { buttons: BTN.ULT });
    expect(h.targeting).toBe(false); // Not ready yet.

    h.ult = 100;
    const group = [dummyAt(rig.sim, -14, -1), dummyAt(rig.sim, -12.3, -2.7), dummyAt(rig.sim, -15.3, -3.5)];
    rig.hero.pos = v3(-13, 0.05, 12);
    rig.run(0.2);
    rig.lookAt(v3(-13.8, 0, -2.4));
    rig.run(1 / TICK_RATE, { buttons: BTN.ULT });
    expect(h.targeting).toBe(true);
    rig.run(0.2);
    expect(h.targetPos).not.toBeNull();
    expect(Math.hypot(h.targetPos!.x + 13.8, h.targetPos!.z + 2.4)).toBeLessThan(0.3);

    rig.run(1 / TICK_RATE, { buttons: BTN.FIRE });
    expect(h.targeting).toBe(false);
    expect(h.ult).toBeLessThan(1);
    expect(rig.sim.strikes.length).toBe(1);
    expect(rig.events.filter((e) => e.type === 'fire').length).toBe(0); // Confirming does not also shoot.

    rig.run(PYROMANCER.cinderfall.delay + 0.1);
    expect(rig.events.some((e) => e.type === 'meteorImpact')).toBe(true);
    for (const d of group) {
      expect(damageTo(rig.events, d)).toBeGreaterThanOrEqual(PYROMANCER.cinderfall.edgeDamage);
    }
    expect(h.ult).toBeLessThan(1); // The ultimate does not refill itself.
  });

  it('can be cancelled without spending the charge', () => {
    const rig = makeRig();
    const h = rig.hero.hero!;
    h.ult = 100;
    rig.run(1 / TICK_RATE, { buttons: BTN.ULT });
    expect(h.targeting).toBe(true);
    rig.run(0.1);
    rig.run(1 / TICK_RATE, { buttons: BTN.ALT });
    expect(h.targeting).toBe(false);
    expect(h.ult).toBe(100);
    expect(h.charging).toBe(false);
  });

  it('charges from damage dealt', () => {
    const rig = makeRig();
    const target = dummyAt(rig.sim, 4, 9);
    rig.lookAt(rig.sim.center(target));
    rig.run(1.2, { buttons: BTN.FIRE });
    const dealt = damageTo(rig.events, target);
    expect(dealt).toBeGreaterThan(0);
    expect(rig.hero.hero!.ult).toBeGreaterThan((dealt / PYROMANCER.ultDamageToFill) * 100);
  });
});

describe('the rules as a whole', () => {
  it('give identical results for identical input', () => {
    const play = (): string => {
      const rig = makeRig(true);
      const target = dummyAt(rig.sim, 4, 9);
      rig.lookAt(rig.sim.center(target));
      rig.run(1.5, { buttons: BTN.FIRE, moveX: 1 });
      rig.run(0.5, { buttons: BTN.JUMP | BTN.Q, moveZ: 1 });
      rig.run(1, { buttons: BTN.ALT, moveZ: 1, moveX: -1 });
      rig.run(0.5, { buttons: BTN.F });
      return JSON.stringify([
        rig.hero.pos,
        rig.hero.vel,
        rig.hero.hero!.ult,
        rig.sim.units.map((u) => [u.hp, u.pos]),
        rig.events.length,
      ]);
    };
    expect(play()).toBe(play());
  });
});
