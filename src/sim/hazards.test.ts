import { describe, expect, it } from 'vitest';
import { ticks } from './data';
import {
  EMBER_SHRINE,
  HAZARD_MAP_IDS,
  HazardSim,
  WATER_SPEED_MULT,
  WATER_STORM_DAMAGE_MULT,
  type HazardUnitView,
} from './hazards';
import { v3 } from './vec';

const unit = (id: number, team: number, x: number, y: number, z: number, alive = true): HazardUnitView => ({
  id,
  team,
  pos: v3(x, y, z),
  alive,
});

describe('map-specific arena hazards across all 5 arena maps plus Crucible', () => {
  it('supports every required arena map ID', () => {
    expect(HAZARD_MAP_IDS).toEqual(['vowbridge', 'bellgarth', 'harrowmill', 'fanewood', 'hewnhollow', 'crucible']);
  });

  it('vowbridge: triggers River Surge radial knockback pulse on bridge mid and spray water', () => {
    const sim = new HazardSim('vowbridge', { periodicWaves: false });
    const units = [
      unit(1, 0, 3, 8, 0), // Inside bridge mid surge
      unit(2, 1, 0, 8, 25), // Safe in market square
    ];

    const wave = sim.triggerHazardWave(100);
    expect(wave?.kind).toBe('riverSurge');
    expect(sim.isInWater(v3(2, 8, 0))).toBe(false);

    // During 2.0s telegraph warning: telegraph exists, not active yet, no damage
    const warn = sim.step(150, units);
    expect(warn.telegraphs).toHaveLength(1);
    expect(warn.telegraphs[0]!.active).toBe(false);
    expect(warn.effects).toHaveLength(0);
    expect(sim.isInWater(v3(2, 8, 0))).toBe(false);

    // At impact tick (100 + 120 = 220): radial knockback hits unit 1 only, spray water activates
    const impact = sim.step(220, units);
    expect(impact.effects).toHaveLength(1);
    expect(impact.effects[0]!.unitId).toBe(1);
    expect(impact.effects[0]!.damage).toBe(40);
    expect(impact.effects[0]!.impulse.x).toBeGreaterThan(10);
    expect(impact.effects[0]!.impulse.y).toBeGreaterThan(4);
    expect(sim.isInWater(v3(2, 8, 0))).toBe(true);
    expect(sim.isInWater(v3(14, 5.6, 0))).toBe(true);

    // Same wave does not double-hit unit 1 on the next tick
    const next = sim.step(221, units);
    expect(next.effects).toHaveLength(0);

    // Spray water recedes after 8.0s
    sim.step(220 + ticks(8.0), units);
    expect(sim.isInWater(v3(2, 8, 0))).toBe(false);
  });

  it('bellgarth: emits periodic Belfry Shockwave across central nave', () => {
    const sim = new HazardSim('bellgarth', { periodicWaves: true });
    const units = [
      unit(1, 0, 4, 6, 3), // Inside central nave
      unit(2, 1, 4, 6, 3, false), // Dead unit ignored
      unit(3, 1, 0, 0, 40), // Far at hillfoot
    ];

    // First periodic wave starts at 35s (tick 2100), impacts after 2.2s (132 ticks -> 2232)
    const start = sim.step(ticks(35), units);
    expect(start.events.some((e) => e.type === 'hazardWave' && e.kind === 'belfryShockwave')).toBe(true);
    expect(start.telegraphs[0]!.impactTick).toBe(ticks(35) + ticks(2.2));

    const hit = sim.step(ticks(35) + ticks(2.2), units);
    expect(hit.effects).toHaveLength(1);
    expect(hit.effects[0]!.unitId).toBe(1);
    expect(hit.effects[0]!.damage).toBe(65);
    expect(hit.effects[0]!.sourceHazard).toBe('belfryShockwave');
    expect(hit.events.some((e) => e.type === 'hazardImpact' && e.hits === 1)).toBe(true);
  });

  it('harrowmill: provides 4 Gale Updraft lift volumes boosted during gale waves', () => {
    const sim = new HazardSim('harrowmill', { periodicWaves: false });
    expect(sim.getUpdrafts()).toHaveLength(4);

    const millSpot = v3(-8.5, 0.5, 6.5);
    const outsideSpot = v3(0, 0.5, 0);

    const baseLift = sim.queryUpdraft(millSpot);
    expect(baseLift).not.toBeNull();
    expect(baseLift!.liftVel).toBe(13.5);
    expect(sim.queryUpdraft(outsideSpot)).toBeNull();

    // Trigger gale wave at tick 100 (1.5s warning -> surge active 190..910)
    sim.triggerHazardWave(100);
    sim.step(150, []);
    expect(sim.queryUpdraft(millSpot)!.liftVel).toBe(13.5);

    sim.step(190, []);
    expect(sim.queryUpdraft(millSpot)!.liftVel).toBeCloseTo(13.5 * 1.25, 5);
    expect(sim.snapshot().galeSurgeActive).toBe(true);

    sim.step(910, []);
    expect(sim.queryUpdraft(millSpot)!.liftVel).toBe(13.5);
    expect(sim.snapshot().galeSurgeActive).toBe(false);
  });

  it('fanewood: enforces 0.84x water drag + 1.2x Storm boost and expands water during Tidal Brook Flood', () => {
    const sim = new HazardSim('fanewood', { periodicWaves: false });

    const westBrook = v3(-16, 0.2, 0);
    const southForecourt = v3(0, 0.2, 16);
    const raisedHall = v3(0, 2.6, 0);

    // Persistent side brooks are wet immediately; forecourt & raised hall are dry
    expect(sim.isInWater(westBrook)).toBe(true);
    expect(sim.waterSpeedMult(westBrook)).toBe(WATER_SPEED_MULT);
    expect(sim.waterStormMult(westBrook)).toBe(WATER_STORM_DAMAGE_MULT);
    expect(sim.isInWater(southForecourt)).toBe(false);
    expect(sim.waterSpeedMult(southForecourt)).toBe(1);
    expect(sim.waterStormMult(southForecourt)).toBe(1);
    expect(sim.isInWater(raisedHall)).toBe(false);

    // Tidal flood expands across forecourts after 2.0s telegraph and recedes after 14.0s
    sim.triggerHazardWave(50);
    sim.step(100, []);
    expect(sim.isInWater(southForecourt)).toBe(false);

    sim.step(170, []);
    expect(sim.isInWater(southForecourt)).toBe(true);
    expect(sim.isInWater(raisedHall)).toBe(false);
    expect(sim.snapshot().floodActive).toBe(true);

    sim.step(170 + ticks(14.0), []);
    expect(sim.isInWater(southForecourt)).toBe(false);
    expect(sim.snapshot().floodActive).toBe(false);
  });

  it('hewnhollow: telegraphs Ash Geyser magma columns dealing burn + upward launch', () => {
    const sim = new HazardSim('hewnhollow', { periodicWaves: false });
    const pitUnit = unit(1, 0, -14, -4.5, 10);
    const safeUnit = unit(2, 1, 0, 0, 20);

    sim.triggerHazardWave(200);
    const warn = sim.step(250, [pitUnit, safeUnit]);
    expect(warn.telegraphs).toHaveLength(6);
    expect(warn.effects).toHaveLength(0);

    const erupt = sim.step(200 + ticks(1.8), [pitUnit, safeUnit]);
    expect(erupt.effects).toHaveLength(1);
    expect(erupt.effects[0]!.unitId).toBe(1);
    expect(erupt.effects[0]!.burn).toBe(true);
    expect(erupt.effects[0]!.damage).toBe(85);
    expect(erupt.effects[0]!.impulse.y).toBe(14.0);
  });

  it('crucible: provides 4 Thermal Updrafts, 4 Perimeter Lava Vents, and supports custom layout overrides', () => {
    const sim = new HazardSim('crucible', { periodicWaves: false });
    expect(sim.getUpdrafts()).toHaveLength(4);
    expect(sim.queryUpdraft(v3(-16, 1, -16))?.liftVel).toBe(15.5);
    expect(sim.queryUpdraft(v3(16, 1, 16))?.liftVel).toBe(15.5);

    const ventVictim = unit(1, 0, -22, 0.5, 0);
    sim.triggerHazardWave(10);
    const hit = sim.step(10 + ticks(2.0), [ventVictim]);
    expect(hit.effects).toHaveLength(1);
    expect(hit.effects[0]!.burn).toBe(true);
    expect(hit.effects[0]!.damage).toBe(95);
    expect(hit.effects[0]!.impulse.y).toBe(13.0);

    // Override vent positions cleanly for Wave 2 CRUCIBLE_LAYOUT wiring
    const custom = new HazardSim('crucible', {
      periodicWaves: false,
      layoutOverride: { ventPositions: [v3(5, 2, 5)] },
    });
    custom.triggerHazardWave(0);
    const customHit = custom.step(ticks(2.0), [unit(9, 0, 5, 2.5, 5)]);
    expect(customHit.effects).toHaveLength(1);
    expect(customHit.effects[0]!.unitId).toBe(9);
  });
});

describe('Ember Surge Shrine escalation and determinism', () => {
  it('spawns at 3:30 and 6:30, respects 35s capture window, grants 45s Ember Boon, and triggers a hazard wave', () => {
    const sim = new HazardSim('bellgarth', { seed: 77, periodicWaves: false });
    const shrinePos = sim.getShrine().pos; // (0, 6, 0)

    // Before 3:30: dormant
    sim.step(EMBER_SHRINE.spawnTicks[0] - 1, []);
    expect(sim.getShrine().status).toBe('dormant');

    // At 3:30 (12600 ticks): opens with 35s window
    const openTick = EMBER_SHRINE.spawnTicks[0];
    const spawnRes = sim.step(openTick, []);
    expect(spawnRes.shrine.status).toBe('open');
    expect(spawnRes.shrine.expireTick).toBe(openTick + ticks(35));
    expect(spawnRes.events).toContainEqual({
      type: 'shrineSpawn',
      pos: shrinePos,
      expireTick: openTick + ticks(35),
      matchPoint: false,
    });

    // Contested when both teams stand on shrine: progress pauses
    const t0 = unit(1, 0, shrinePos.x, shrinePos.y, shrinePos.z);
    const t1 = unit(2, 1, shrinePos.x + 1, shrinePos.y, shrinePos.z);
    const contested = sim.step(openTick + 1, [t0, t1]);
    expect(contested.shrine.contested).toBe(true);
    expect(contested.shrine.progress).toBe(0);

    // Team 0 holds uncontested for 5s (300 ticks) -> captures shrine
    let captureTick = -1;
    let captureEvent: Extract<(typeof spawnRes.events)[number], { type: 'shrineCapture' }> | null = null;
    let triggeredWave = false;
    for (let i = 2; i <= EMBER_SHRINE.captureHoldTicks + 5; i++) {
      const res = sim.step(openTick + i, [t0]);
      for (const evt of res.events) {
        if (evt.type === 'shrineCapture') {
          captureTick = openTick + i;
          captureEvent = evt;
        }
        if (evt.type === 'hazardWave') triggeredWave = true;
      }
      if (captureEvent) break;
    }

    expect(captureEvent).not.toBeNull();
    expect(captureEvent!.team).toBe(0);
    expect(captureEvent!.boonUntilTick).toBe(captureTick + ticks(45));
    expect(triggeredWave).toBe(true);
    expect(sim.getActiveBoon(captureTick)?.team).toBe(0);

    // Ember Boon expires at exact 45s mark
    const boonEnd = sim.step(captureTick + ticks(45), []);
    expect(boonEnd.activeBoon).toBeNull();
    expect(boonEnd.events.some((e) => e.type === 'emberBoonEnd' && e.team === 0)).toBe(true);

    // Second shrine spawns at 6:30 (23400 ticks) and expires uncaptured after 35s
    const secondOpen = EMBER_SHRINE.spawnTicks[1];
    const secondRes = sim.step(secondOpen, []);
    expect(secondRes.shrine.status).toBe('open');
    const expireRes = sim.step(secondOpen + ticks(35), []);
    expect(expireRes.shrine.status).toBe('expired');
    expect(expireRes.events.some((e) => e.type === 'shrineExpire')).toBe(true);
  });

  it('spawns an Ember Surge Shrine immediately on matchPoint and stays strictly deterministic', () => {
    const a = new HazardSim('hewnhollow', { seed: 1234, periodicWaves: true });
    const b = new HazardSim('hewnhollow', { seed: 1234, periodicWaves: true });
    const units = [unit(1, 0, 0, 0, 0), unit(2, 1, -14, -4.5, 10)];

    for (let t = 0; t <= 400; t += 10) {
      const opts = t === 200 ? { matchPoint: true } : undefined;
      a.step(t, units, opts);
      b.step(t, units, opts);
    }

    expect(a.getShrine().status).toBe('open');
    expect(a.snapshot()).toEqual(b.snapshot());
  });
});

describe('Wave 2 Sim hazard physics and MatchCore Raid wiring', () => {
  it('exports RAID_MAPS separately from the 5 PvP MATCH_MAPS and wires Crucible updrafts + MatchCore RaidMode', async () => {
    const [
      { initPhysics, MapCollision },
      { CRUCIBLE, CRUCIBLE_LAYOUT, MATCH_MAPS, RAID_MAPS },
      { Sim },
      { MatchCore },
      { emptyTally },
    ] = await Promise.all([
      import('./physics'),
      import('./maps'),
      import('./sim'),
      import('./matchCore'),
      import('./tally'),
    ]);
    await initPhysics();

    expect(Object.keys(MATCH_MAPS).sort()).toEqual(['bellgarth', 'fanewood', 'harrowmill', 'hewnhollow', 'vowbridge']);
    expect(RAID_MAPS.crucible).toBe(CRUCIBLE);

    // Sim on Crucible auto-enables hazards with CRUCIBLE_LAYOUT thermal updrafts
    const col = new MapCollision(CRUCIBLE);
    const sim = new Sim(col, CRUCIBLE, { practice: false });
    expect(sim.hazardsEnabled).toBe(true);

    const hero = sim.addHero('warrior', 0, 0);
    const updraftPos = CRUCIBLE_LAYOUT.updrafts[0];
    sim.teleport(hero, v3(updraftPos.x, updraftPos.y + 0.2, updraftPos.z));
    for (let i = 0; i < 12; i++) sim.step(new Map());
    expect(hero.vel.y).toBeGreaterThan(10);
    expect(hero.pos.y).toBeGreaterThan(updraftPos.y + 1.5);

    // triggerShrineSurge opens Ember Surge Shrine and emits shrineSurge
    sim.events.length = 0;
    expect(sim.triggerShrineSurge()).toBe(true);
    expect(sim.events.some((e) => e.type === 'shrineSurge' && e.active)).toBe(true);
    expect(sim.getHazardSnapshot().shrine.status).toBe('open');

    // MatchCore Raid wiring: openRaid, raidView, stepRaid, pickRaidBoon
    class RaidBench extends MatchCore<{
      index: number;
      team: number;
      hero: 'warrior';
      body: 'male';
      name: string;
      unit: typeof hero;
      defeats: number;
      assists: number;
      falls: number;
      damage: number;
      healing: number;
      shielded: number;
    }> {
      addSeat(u: typeof hero): void {
        this.seat({ index: this.seats.length, team: u.team, hero: 'warrior', body: 'male', name: 'Hero', unit: u, ...emptyTally() });
      }
    }
    const bench = new RaidBench(sim, CRUCIBLE, col);
    bench.addSeat(hero);
    const raid = bench.openRaid('coop', 1, { seed: 99 });
    expect(bench.raid).toBe(raid);
    expect(bench.raidView()?.stage).toBe('seals');
    expect(bench.stepRaid()).toBeInstanceOf(Array);
  });

  it('applies Fanewood shallow-water 0.84x speed drag and 1.2x Storm boost when hazards are enabled', async () => {
    const [{ initPhysics, MapCollision }, { MATCH_MAPS }, { Sim }] = await Promise.all([
      import('./physics'),
      import('./maps'),
      import('./sim'),
    ]);
    await initPhysics();

    const fanewood = MATCH_MAPS.fanewood!;
    const col = new MapCollision(fanewood);
    const drySim = new Sim(col, fanewood, { practice: false, hazards: false });
    const wetSim = new Sim(col, fanewood, { practice: false, hazards: true });

    const dryHero = drySim.addHero('shaman', 0, 0);
    const wetHero = wetSim.addHero('shaman', 0, 0);
    const foeDry = drySim.addHero('warrior', 1, 0);
    const foeWet = wetSim.addHero('warrior', 1, 0);

    // Place in Fanewood west brook (-16, 0, 0)
    const brook = v3(-16, 0.1, 0);
    drySim.teleport(dryHero, brook);
    wetSim.teleport(wetHero, brook);
    drySim.teleport(foeDry, v3(-16, 0.1, 4));
    wetSim.teleport(foeWet, v3(-16, 0.1, 4));

    const move = { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 };
    for (let i = 0; i < 30; i++) {
      drySim.step(new Map([[dryHero.id, move]]));
      wetSim.step(new Map([[wetHero.id, move]]));
    }
    expect(Math.hypot(wetHero.vel.x, wetHero.vel.z)).toBeLessThan(Math.hypot(dryHero.vel.x, dryHero.vel.z) * 0.9);

    // Storm damage receives 1.2x boost in water
    const dryDmg = drySim.damage(foeDry, 100, dryHero, 'skyfork', foeDry.pos);
    const wetDmg = wetSim.damage(foeWet, 100, wetHero, 'skyfork', foeWet.pos);
    expect(dryDmg).toBe(100);
    expect(wetDmg).toBe(120);
  });
});
