// Verification of pure Raid Bot Brain helpers (`telegraphDangerAt`, `evadeTelegraphDir`,
// `chooseRaidTarget`) across all 4 telegraph shapes, Seals, Cataclysm Nova stagger interrupts,
// Stagger Break weakpoint focus, Primed Detonator priority, and PvPvE Extraction.

import { describe, expect, it } from 'vitest';
import { CRUCIBLE_LAYOUT } from '../maps/crucible';
import { RaidMode } from '../raid/raidMode';
import type { Telegraph } from '../raid/types';
import { flatLen, v3 } from '../vec';
import { chooseRaidTarget, evadeTelegraphDir, telegraphDangerAt } from './raidBrain';

const mkTel = (partial: Partial<Telegraph>): Telegraph => ({
  id: 1,
  sourceId: 9000,
  kind: 'test',
  shape: 'circle',
  pos: v3(0, 0.8, 0),
  yaw: 0,
  radius: 6,
  progress: 0.6,
  remainingTicks: 30,
  durationTicks: 60,
  active: false,
  severity: 'high',
  ...partial,
});

describe('telegraphDangerAt & evadeTelegraphDir', () => {
  it('scores circle, ring, cone, and line telegraphs accurately including vertical clearance', () => {
    const circle = mkTel({ shape: 'circle', pos: v3(0, 0.8, 0), radius: 5 });
    expect(telegraphDangerAt(v3(0, 0.8, 2), [circle])).toBeGreaterThan(0);
    expect(telegraphDangerAt(v3(0, 0.8, 6.5), [circle])).toBe(0);

    const ring = mkTel({ shape: 'ring', pos: v3(0, 0.8, 0), innerRadius: 2.0, radius: 9.5 });
    expect(telegraphDangerAt(v3(0, 0.8, 0.5), [ring])).toBe(0); // Safe inside inner eye
    expect(telegraphDangerAt(v3(0, 0.8, 5.5), [ring])).toBeGreaterThan(0); // Inside ring band
    expect(telegraphDangerAt(v3(0, 0.8, 11), [ring])).toBe(0); // Safe outside outer radius

    // Cone facing south (+Z -> yaw = PI), 140 deg span
    const cone = mkTel({
      shape: 'cone',
      pos: v3(0, 0.8, 0),
      yaw: Math.PI,
      radius: 7.5,
      angle: (140 * Math.PI) / 180,
    });
    expect(telegraphDangerAt(v3(0, 0.8, 4), [cone])).toBeGreaterThan(0);
    expect(telegraphDangerAt(v3(0, 0.8, -4), [cone])).toBe(0);

    // Line (Solar Beam facing -Z -> yaw = 0, length 18, width 1.6)
    const beam = mkTel({
      shape: 'line',
      pos: v3(0, 0.8, 0),
      yaw: 0,
      radius: 18,
      width: 1.6,
      active: true,
    });
    expect(telegraphDangerAt(v3(0.3, 0.8, -8), [beam])).toBeGreaterThan(0);
    expect(telegraphDangerAt(v3(3.0, 0.8, -8), [beam])).toBe(0);
    // High above the beam on an updraft / Upper Gallery is safe!
    expect(telegraphDangerAt(v3(0.3, 4.5, -8), [beam])).toBe(0);
  });

  it('returns null when safe and computes a unit escape vector stepping out of boss cones, rings, and lines', () => {
    const cone = mkTel({
      shape: 'cone',
      pos: v3(0, 0.8, 0),
      yaw: Math.PI,
      radius: 7.5,
      angle: (140 * Math.PI) / 180,
    });
    expect(evadeTelegraphDir(v3(0, 0.8, -5), [cone])).toBeNull();

    // Standing inside the right half of the cleave cone -> evade steps out into safety!
    const posInCone = v3(3.0, 0.8, 4.0);
    const coneDir = evadeTelegraphDir(posInCone, [cone])!;
    expect(coneDir).not.toBeNull();
    expect(coneDir.y).toBe(0);
    expect(flatLen(coneDir.x, coneDir.z)).toBeCloseTo(1, 4);
    const afterCone = v3(posInCone.x + coneDir.x * 4.5, posInCone.y, posInCone.z + coneDir.z * 4.5);
    expect(telegraphDangerAt(afterCone, [cone])).toBeLessThan(telegraphDangerAt(posInCone, [cone]));

    // Standing inside Crater Slam ring -> evade steps out to lower/zero danger!
    const ring = mkTel({ shape: 'ring', pos: v3(0, 0.8, 0), innerRadius: 2.0, radius: 9.5 });
    const posInRing = v3(7.5, 0.8, 0);
    const ringDir = evadeTelegraphDir(posInRing, [ring])!;
    expect(ringDir.x).toBeGreaterThan(0.5);
    const afterRing = v3(posInRing.x + ringDir.x * 3.0, posInRing.y, posInRing.z + ringDir.z * 3.0);
    expect(telegraphDangerAt(afterRing, [ring])).toBe(0);

    // Standing inside a Solar Beam line -> evade sidesteps perpendicular to the beam!
    const beam = mkTel({ shape: 'line', pos: v3(0, 0.8, 0), yaw: 0, radius: 18, width: 1.6, active: true });
    const posInBeam = v3(0.4, 0.8, -7);
    const beamDir = evadeTelegraphDir(posInBeam, [beam])!;
    expect(Math.abs(beamDir.x)).toBeGreaterThan(0.7);
    const afterBeam = v3(posInBeam.x + beamDir.x * 2.5, posInBeam.y, posInBeam.z + beamDir.z * 2.5);
    expect(telegraphDangerAt(afterBeam, [beam])).toBe(0);
  });
});

describe('chooseRaidTarget tactical priorities', () => {
  it('focuses active Oath Seals during the seals stage and moves to Boon Dais during boonDraft', () => {
    const raid = new RaidMode({ variant: 'coop', humanCount: 3 });
    const view = raid.getView();

    const nearWest = chooseRaidTarget(v3(-20, 0, 10), 0, view);
    expect(nearWest?.kind).toBe('seal');
    expect(nearWest?.pos.x).toBeCloseTo(CRUCIBLE_LAYOUT.sealWest.x, 1);

    // Complete West Seal -> bot must pivot to East Seal!
    view.seals[0]!.completed = true;
    const pivotEast = chooseRaidTarget(v3(-20, 0, 10), 0, view);
    expect(pivotEast?.kind).toBe('seal');
    expect(pivotEast?.pos.x).toBeCloseTo(CRUCIBLE_LAYOUT.sealEast.x, 1);

    // Boon Draft stage -> Boon Dais
    view.stage = 'boonDraft';
    const draft = chooseRaidTarget(v3(0, 0, 15), 0, view);
    expect(draft?.kind).toBe('boonDais');
    expect(draft?.pos.z).toBeCloseTo(CRUCIBLE_LAYOUT.boonDais.z, 1);
  });

  it('overrides everything to break Cataclysm Nova Stagger bar and exploits Staggered Break weakpoints', () => {
    const raid = new RaidMode({ variant: 'coop', humanCount: 3 });
    const view = raid.getView();
    view.stage = 'boss';
    view.boss.attack = 'cataclysmNova';
    // Even if a primed mob is nearby, Cataclysm Nova stagger interrupt takes top priority!
    const mob = raid.mobs.spawn('pyreWarden', v3(3, 0.8, 4))!;
    const withMob = { ...view, mobs: [mob] };

    const decision = chooseRaidTarget(v3(0, 0.8, 6), 0, withMob, new Set([mob.id]));
    expect(decision?.kind).toBe('bossStagger');
    expect(decision?.targetId).toBe(view.boss.id);
    expect(decision?.preferDetonator).toBe(true);
    expect(decision?.priority).toBe(100);

    // Once Boss is Staggered, focus Boss weakpoint!
    withMob.boss.attack = 'idle';
    withMob.boss.staggeredTicks = 180;
    const burn = chooseRaidTarget(v3(0, 0.8, 6), 0, withMob, new Set([mob.id]));
    expect(burn?.kind).toBe('bossWeakpoint');
    expect(burn?.targetId).toBe(view.boss.id);
  });

  it('prioritizes Detonators on Primed targets and Boss Oath Aegis shields, and contests Extraction in PvPvE', () => {
    const raid = new RaidMode({ variant: 'pvpve', humanCount: 6 });
    const mobA = raid.mobs.spawn('cinderThrall', v3(4, 0.8, 5))!;
    const mobB = raid.mobs.spawn('ashguardBulwark', v3(-5, 0.8, 6))!;
    const view = raid.getView();
    view.stage = 'boss';

    // Primed mobB should be prioritized with preferDetonator === true!
    const detMob = chooseRaidTarget(v3(0, 0.8, 5), 0, view, [mobB.id]);
    expect(detMob?.kind).toBe('mob');
    expect(detMob?.targetId).toBe(mobB.id);
    expect(detMob?.preferDetonator).toBe(true);

    // Primed Boss takes priority with preferDetonator === true!
    const detBoss = chooseRaidTarget(v3(0, 0.8, 5), 0, view, new Set([view.boss.id]));
    expect(detBoss?.kind).toBe('boss');
    expect(detBoss?.targetId).toBe(view.boss.id);
    expect(detBoss?.preferDetonator).toBe(true);

    // Boss Oath Aegis shield with no primed targets still flags preferDetonator === true!
    view.boss.shield = 2000;
    const breakAegis = chooseRaidTarget(v3(0, 0.8, 12), 0, { ...view, mobs: [mobA] });
    expect(breakAegis?.kind).toBe('boss');
    expect(breakAegis?.preferDetonator).toBe(true);

    // Extraction stage -> focus Extraction Beacon!
    view.stage = 'extraction';
    view.extraction.active = true;
    const ext = chooseRaidTarget(v3(0, 0.8, 15), 1, view);
    expect(ext?.kind).toBe('extraction');
    expect(ext?.pos).toEqual(view.extraction.pos);

    // Completed raid returns null.
    view.stage = 'victory';
    expect(chooseRaidTarget(v3(0, 0.8, 0), 0, view)).toBeNull();
  });
});
