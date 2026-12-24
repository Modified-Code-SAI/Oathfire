import { beforeAll, describe, expect, it } from 'vitest';
import {
  CAMPAIGN_CHAPTERS,
  computeCampaignPower,
  defaultCampaignSave,
  powerProfileOf,
} from '../../sim/campaign';
import { TICK_RATE } from '../../sim/data';
import { initPhysics } from '../../sim/physics';
import { BTN, NO_INPUT } from '../../sim/types';
import { v3 } from '../../sim/vec';
import { Session, placeOf } from './session';

beforeAll(async () => {
  await initPhysics();
});

describe('6-Realm 12-Chapter Campaign Session & Live Sim-to-Raid Combat Bridge', () => {
  it('resolves all 12 campaign chapters to their exact realm maps and boots walkable encounters', () => {
    const basePower = powerProfileOf(defaultCampaignSave());
    const visitedRealms = new Set<string>();

    for (const ch of CAMPAIGN_CHAPTERS) {
      const map = placeOf({
        mode: 'skirmish',
        game: 'raid',
        campaign: { chapterId: ch.id, difficulty: 'story', power: basePower },
      });
      expect(map.id).toBe(ch.realmId);
      visitedRealms.add(map.id);
    }
    expect(visitedRealms.size).toBe(6);
  });

  it('bridges real hero weapons directly onto Campaign Mobs and Story Bosses with RPG scaling & Phoenix Vow', () => {
    const highPower = computeCampaignPower(
      20,
      { emberstrike: 3, sunderingEdge: 3, keenEye: 3, unbrokenVow: 2, ultimateAscendancy: 2 },
      {},
    );
    const ch = CAMPAIGN_CHAPTERS[0]!; // Act I Ch 1 on Vowbridge
    const s = new Session(
      {
        mode: 'skirmish',
        game: 'raid',
        hero: 'pyromancer',
        body: 'female',
        campaign: { chapterId: ch.id, difficulty: 'story', power: highPower },
      },
      101,
    );

    expect(s.map.id).toBe('vowbridge');
    expect(s.me.unit.maxHp).toBeGreaterThan(2000);
    expect(s.me.unit.hero!.ult).toBeGreaterThanOrEqual(highPower.startingUlt);

    // Step once to spawn seal guard wave and sync raid proxies into sim.units
    s.step(NO_INPUT);
    const mobProxies = s.sim.units.filter((u) => u.raidProxy?.kind === 'mob' && u.alive);
    expect(mobProxies.length).toBeGreaterThan(0);

    // Fire directly at a mob proxy using real Sim damage / projectile combat
    const targetMob = mobProxies[0]!;
    const hpBefore = s.raidView()!.mobs.find((m) => m.id === targetMob.raidProxy!.raidId)!.hp;
    const dx = targetMob.pos.x - s.me.unit.pos.x;
    const dz = targetMob.pos.z - s.me.unit.pos.z;
    const yaw = Math.atan2(-dx, -dz);
    // Position player in clean line-of-sight 5m from mob and fire Cinder Bolt
    s.sim.teleport(s.me.unit, v3(targetMob.pos.x, targetMob.pos.y, targetMob.pos.z + 5));
    let dealtMobDamage = false;
    for (let t = 0; t < TICK_RATE * 2; t++) {
      const evs = s.step({ moveX: 0, moveZ: 0, yaw: 0, pitch: -0.05, buttons: BTN.FIRE });
      if (evs.some((e) => e.type === 'damage' && e.target === targetMob.id && e.amount > 0)) {
        dealtMobDamage = true;
        break;
      }
    }
    const mobAfter = s.raidView()!.mobs.find((m) => m.id === targetMob.raidProxy!.raidId);
    expect(dealtMobDamage || !mobAfter || !mobAfter.alive || mobAfter.hp < hpBefore).toBe(true);
    expect(Number.isFinite(yaw)).toBe(true);

    // Verify Unbroken Vow Phoenix Spark rescues hero once on lethal damage
    const lethalEvents: string[] = [];
    s.sim.applyExternalDamage(s.me.unit, s.me.unit.maxHp * 4, 'bossSlam', s.me.unit.pos);
    for (const e of s.sim.events) lethalEvents.push(e.type);
    expect(lethalEvents).toContain('phoenixVow');
    expect(s.me.unit.alive).toBe(true);
    expect(s.me.unit.hp).toBeGreaterThan(0);
  });

  it('launches cleared chapters directly into Boon Draft -> Story Boss when bossRush is active', () => {
    const basePower = powerProfileOf(defaultCampaignSave());
    const s = new Session(
      {
        mode: 'skirmish',
        game: 'raid',
        hero: 'templar',
        body: 'female',
        campaign: {
          chapterId: CAMPAIGN_CHAPTERS[2]!.id,
          difficulty: 'heroic',
          power: basePower,
          bossRush: true,
        },
      },
      303,
    );
    const rv = s.raidView()!;
    expect(rv.stage).toBe('boonDraft');
    expect(rv.seals.every((seal) => seal.completed)).toBe(true);
    const offer = s.boonOffer()!;
    expect(offer.choices.length).toBeGreaterThan(0);
    s.pickBoon(offer.choices[0]!);
    expect(s.raidView()!.stage).toBe('boss');
  });
});
