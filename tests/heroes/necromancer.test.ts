import { beforeAll, describe, expect, it } from 'vitest';
import { NECROMANCER as N } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN } from '../../src/sim/types';
import { v3 } from '../../src/sim/vec';
import { Match } from '../helpers';

beforeAll(async () => {
  await initPhysics();
});

const duel = (distance = 10) => {
  const m = new Match();
  const nec = m.add('necromancer', 0, 0, distance);
  const foe = m.add('warrior', 1, 0, 0);
  m.ready();
  m.look(nec, foe);
  m.look(foe, nec);
  return { m, nec, foe };
};

describe('Marrow Lance', () => {
  it('passes through one enemy and hits the next, each once', () => {
    const { m, nec, foe } = duel(10);
    const behind = m.add('pyromancer', 1, 0, -4);
    m.run(0.3);
    m.clear();
    m.tap(nec, BTN.FIRE);
    m.run(0.4);
    expect(m.damageTo(foe, 'marrowLance')).toBe(N.marrowLance.damage);
    expect(m.damageTo(behind, 'marrowLance')).toBe(N.marrowLance.damage);
    expect(m.count('fire')).toBe(1);
  });

  it('keeps its rhythm', () => {
    const { m, nec, foe } = duel(10);
    m.run(N.marrowLance.interval * 2 + 0.05, [[nec, { buttons: BTN.FIRE }]]);
    m.run(0.3);
    expect(m.count('fire')).toBe(3);
    expect(m.damageTo(foe, 'marrowLance')).toBe(N.marrowLance.damage * 3);
  });
});

describe('Withering Grasp', () => {
  const G = N.witheringGrasp;

  it('drains an enemy in front and gives most of it back as health', () => {
    const { m, nec, foe } = duel(10);
    m.sim.damage(nec, 1200, foe, 'test', nec.pos);
    m.run(2);
    m.clear();
    m.run(1.05, [[nec, { buttons: BTN.ALT }]]);
    expect(m.count('channelStart')).toBe(1);
    const drained = m.damageTo(foe, 'witheringGrasp');
    expect(drained).toBe(G.damage * 5);
    expect(m.healingTo(nec, 'witheringGrasp')).toBe(Math.round(G.damage * G.healShare) * 5);
    // Letting go ends it and starts the cooldown.
    m.run(0.1);
    expect(m.count('channelEnd')).toBe(1);
    expect(nec.hero!.cooldown.alt).toBeGreaterThan(0);
  });

  it('runs out by itself, and cannot be started again straight away', () => {
    const { m, nec, foe } = duel(10);
    m.run(G.maxDuration + 1.5, [[nec, { buttons: BTN.ALT }]]);
    expect(m.count('channelStart')).toBe(1);
    expect(m.count('channelEnd')).toBe(1);
    expect(m.damageTo(foe, 'witheringGrasp')).toBe(G.damage * (G.maxDuration / G.interval));
  });

  it('slows the necromancer while it lasts, and stops firing', () => {
    const { m, nec } = duel(10);
    m.run(0.8, [[nec, { buttons: BTN.ALT | BTN.FIRE, moveX: 1 }]]);
    expect(m.speed(nec)).toBeCloseTo(N.moveSpeed * G.moveSpeedWhileDraining, 1);
    expect(m.count('fire')).toBe(0);
  });

  it('needs an enemy in reach, and costs nothing without one', () => {
    const { m, nec } = duel(G.range + 6);
    m.run(0.5, [[nec, { buttons: BTN.ALT }]]);
    expect(m.count('channelStart')).toBe(0);
    expect(nec.hero!.cooldown.alt).toBe(0);
  });

  it('breaks when the enemy gets too far away', () => {
    const { m, nec, foe } = duel(10);
    m.hold(nec, { buttons: BTN.ALT });
    m.run(0.5);
    expect(m.count('channelStart')).toBe(1);
    m.place(foe, 0, 10 - G.breakRange - 4);
    m.run(0.1);
    expect(m.count('channelEnd')).toBe(1);
  });

  it('breaks when the enemy gets behind cover', () => {
    const m = new Match();
    const nec = m.add('necromancer', 0, 6, 0);
    const foe = m.add('warrior', 1, 10, 0);
    m.ready();
    m.look(nec, foe);
    m.hold(nec, { buttons: BTN.ALT });
    m.run(0.5);
    expect(m.count('channelStart')).toBe(1);
    m.place(foe, 15, 0); // Behind the cover wall.
    m.run(0.1);
    expect(m.count('channelEnd')).toBe(1);
  });
});

describe('Raise Thralls', () => {
  const R = N.raiseThralls;

  it('raises a pair that run down the enemy in view and claw at them', () => {
    const { m, nec, foe } = duel(12);
    m.tap(nec, BTN.Q);
    expect(m.summons('thrall').length).toBe(R.count);
    expect(m.count('summon')).toBe(R.count);
    expect(nec.hero!.cooldown.q).toBeGreaterThan(0);
    for (const t of m.summons('thrall')) {
      expect(t.team).toBe(nec.team);
      expect(t.hp).toBe(R.hp);
    }
    m.run(4);
    for (const t of m.summons('thrall')) {
      expect(Math.hypot(t.pos.x - foe.pos.x, t.pos.z - foe.pos.z)).toBeLessThan(2.2);
    }
    const dealt = m.damageTo(foe, 'thrall');
    expect(dealt).toBeGreaterThanOrEqual(R.damage * 4);
    expect(dealt % R.damage).toBe(0);
  });

  it('crumble when their time is up', () => {
    const { m, nec } = duel(12);
    m.tap(nec, BTN.Q);
    m.run(R.duration + 0.2);
    expect(m.summons('thrall').length).toBe(0);
    expect(m.of('summonEnd').filter((e) => e.reason === 'expired').length).toBe(R.count);
    expect(m.sim.units.filter((u) => u.summon).length).toBe(0);
  });

  it('can be cut down', () => {
    const { m, nec, foe } = duel(12);
    m.tap(nec, BTN.Q);
    const [first] = m.summons('thrall');
    expect(m.sim.damage(first!, R.hp, foe, 'test', first!.pos)).toBe(R.hp);
    m.run(0.1);
    expect(m.summons('thrall').length).toBe(R.count - 1);
    expect(m.flush().of('summonEnd').filter((e) => e.reason === 'defeated').length).toBe(1);
  });

  it('with nobody in view, they wait, then go for whoever comes close', () => {
    const m = new Match();
    const nec = m.add('necromancer', 0, 0, 12);
    m.ready();
    m.tap(nec, BTN.Q);
    m.run(0.5);
    const [first] = m.summons('thrall');
    const z = first!.pos.z;
    m.run(0.5);
    expect(first!.pos.z).toBeCloseTo(z, 1);
    const foe = m.add('pyromancer', 1, 0, 4);
    m.run(2.5);
    expect(m.damageTo(foe, 'thrall')).toBeGreaterThan(0);
  });
});

describe('Gravewalk', () => {
  const W = N.gravewalk;

  it('makes the necromancer untouchable and quick, and unable to attack', () => {
    const { m, nec, foe } = duel(10);
    m.tap(nec, BTN.F);
    expect(nec.hero!.stance).toBe('mist');
    expect(nec.hero!.cooldown.f).toBeGreaterThan(0);
    expect(m.sim.damage(nec, 500, foe, 'test', nec.pos)).toBe(0);
    m.run(0.8, [[nec, { buttons: BTN.FIRE | BTN.ALT, moveX: 1 }]]);
    expect(m.speed(nec)).toBeCloseTo(N.moveSpeed * W.moveSpeed, 1);
    expect(m.count('fire')).toBe(0);
    expect(m.count('channelStart')).toBe(0);
    m.run(W.duration - 0.8 + 0.1);
    expect(nec.hero!.stance).toBe('');
    expect(m.sim.damage(nec, 500, foe, 'test', nec.pos)).toBe(500);
  });

  it('lets shots pass straight through', () => {
    const { m, nec, foe } = duel(10);
    const pyro = m.add('pyromancer', 1, 1, 0);
    m.run(0.3);
    m.look(pyro, nec);
    m.tap(nec, BTN.F);
    m.tap(pyro, BTN.FIRE);
    m.run(0.6);
    expect(m.damageTo(nec)).toBe(0);
    expect(foe.alive).toBe(true);
  });

  it('slips a root', () => {
    const { m, nec } = duel(10);
    m.sim.applyRoot(nec, 3, 'test');
    expect(m.sim.isFrozen(nec)).toBe(true);
    m.tap(nec, BTN.F);
    expect(m.sim.isFrozen(nec)).toBe(false);
  });
});

describe('Ossuary Giant', () => {
  const G = N.ossuaryGiant;

  it('does nothing until the ultimate is charged', () => {
    const { m, nec } = duel(14);
    m.tap(nec, BTN.ULT);
    expect(m.summons('ossuaryGiant').length).toBe(0);
  });

  it('rises ahead, marches forward, pauses to smash nearby enemies, and moves onward', () => {
    const { m, nec, foe } = duel(14);
    m.charge(nec);
    m.tap(nec, BTN.ULT);
    expect(nec.hero!.ult).toBeLessThan(0.1);
    const [giant] = m.summons('ossuaryGiant');
    expect(giant).toBeDefined();
    expect(giant!.hp).toBe(G.hp);
    expect(giant!.pos.z).toBeCloseTo(14 - G.spawnAhead, 0);
    // Give the foe plenty of HP so it survives multiple smashes and we can verify the giant resumes marching past.
    foe.maxHp = foe.hp = 5000;
    const startZ = giant!.pos.z;
    m.run(5.5);
    // It should have struck the nearby enemy at least engageStrikes times and then marched onward past z = 0.
    const dealt = m.damageTo(foe, 'ossuaryGiant');
    expect(dealt).toBeGreaterThanOrEqual(G.edgeDamage * G.engageStrikes);
    expect(giant!.pos.z).toBeLessThan(foe.pos.z - 1);
    expect(startZ - giant!.pos.z).toBeGreaterThan(G.speed * 3);
    // Its damage does not refill the ultimate that made it (only ~2.3% passive fill over 5.5 s).
    expect(nec.hero!.ult).toBeLessThan(3);
    m.run(G.duration - 5.5 + 0.2);
    expect(m.summons('ossuaryGiant').length).toBe(0);
    expect(m.of('summonEnd').some((e) => e.reason === 'expired')).toBe(true);
  });

  it('climbs over medium-height obstacles in its path without getting stuck', () => {
    const base = new Match().sim.map;
    const map = {
      ...base,
      pieces: [
        ...base.pieces,
        // A 1.2 m tall wide low wall across the giant's path at z = 6: too high to auto-step, climbable for a 3.6 m giant.
        { shape: 'box' as const, pos: v3(0, 0.6, 6), half: v3(6, 0.6, 1.0), rot: { x: 0, y: 0, z: 0, w: 1 }, surface: 'stone' as const, style: 'lowwall' as const },
      ],
    };
    const m = new Match(map);
    const nec = m.add('necromancer', 0, 0, 14);
    m.ready();
    m.face(nec, 0);
    m.charge(nec);
    m.tap(nec, BTN.ULT);
    const [giant] = m.summons('ossuaryGiant');
    expect(giant).toBeDefined();
    let maxY = 0;
    for (let i = 0; i < 240; i++) {
      m.ticks(1);
      if (giant!.pos.y > maxY) maxY = giant!.pos.y;
    }
    expect(maxY).toBeGreaterThan(1.0);
    // Should have climbed over and moved well past the obstacle at z = 6.
    expect(giant!.pos.z).toBeLessThan(3);
  });

  it('steers around tall pillars/obstacles and resumes marching forward', () => {
    const base = new Match().sim.map;
    const map = {
      ...base,
      pieces: [
        ...base.pieces,
        // A 4.5 m tall pillar directly in the giant's path at z = 6: too tall to climb, must detour around it.
        { shape: 'box' as const, pos: v3(0, 2.25, 6), half: v3(1.1, 2.25, 1.1), rot: { x: 0, y: 0, z: 0, w: 1 }, surface: 'stone' as const, style: 'pillar' as const },
      ],
    };
    const m = new Match(map);
    const nec = m.add('necromancer', 0, 0, 14);
    m.ready();
    m.face(nec, 0);
    m.charge(nec);
    m.tap(nec, BTN.ULT);
    const [giant] = m.summons('ossuaryGiant');
    expect(giant).toBeDefined();
    m.run(5);
    // Should have navigated around the pillar and advanced past it toward -z.
    expect(giant!.pos.z).toBeLessThan(2);
  });

  it('stays inside perimeter walls', () => {
    const m = new Match();
    const nec = m.add('necromancer', 0, 0, -24);
    m.ready();
    m.charge(nec);
    m.tap(nec, BTN.ULT);
    const [giant] = m.summons('ossuaryGiant');
    m.run(4);
    expect(giant!.pos.z).toBeGreaterThan(-30);
    expect(giant!.pos.z).toBeLessThan(-28.5);
  });

  it('can be brought down', () => {
    const { m, nec, foe } = duel(14);
    m.charge(nec);
    m.tap(nec, BTN.ULT);
    const [giant] = m.summons('ossuaryGiant');
    m.sim.damage(giant!, G.hp, foe, 'test', giant!.pos);
    m.run(0.1);
    expect(m.summons('ossuaryGiant').length).toBe(0);
    expect(m.flush().of('summonEnd').some((e) => e.reason === 'defeated')).toBe(true);
  });
});
