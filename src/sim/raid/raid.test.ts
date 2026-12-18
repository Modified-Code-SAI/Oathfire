// Comprehensive deterministic tests for Oathfire's Raid simulation:
// - Malrik, The Ashen Sovereign 3-phase FSM, weakpoints, Pillar/Updraft Solar Beam cover,
//   Oath Aegis Detonation break, and Cataclysm Nova Stagger Break interrupt
// - 4 Crucible mob archetypes & hard concurrent cap of 16
// - Full Co-op Siege of the Ashen Crown clear, team wipe defeat, collapse timeout, and 1-5 scaling
// - PvPvE Crownfall 3v3vBoss seal race, Crown Relic DPS buffs, boss contest, and 15 s Extraction

import { describe, expect, it } from 'vitest';
import { ticks } from '../data';
import { CRUCIBLE_LAYOUT } from '../maps/crucible';
import { v3 } from '../vec';
import {
  BOSS_ATTACKS,
  BOSS_TUNING,
  BossController,
  bossScalingFor,
  isBlockedByPillar,
  isWeakpointHit,
} from './boss';
import {
  HOUND_LUNGE,
  MAX_CONCURRENT_MOBS,
  MobManager,
  THRALL_POP,
  WARDEN_MORTAR,
  isBulwarkShieldBlocking,
} from './mobs';
import { RAID_TUNING, RaidMode } from './raidMode';
import type { RaidEvent, RaidHeroInput } from './types';

const makeHero = (
  id: number,
  seatIndex: number,
  team: number,
  x: number,
  y: number,
  z: number,
  alive = true,
): RaidHeroInput => ({
  id,
  seatIndex,
  team,
  pos: v3(x, y, z),
  alive,
});

describe('Boss scaling & weakpoints (Malrik, The Ashen Sovereign)', () => {
  it('scales boss HP, damage, and stagger strictly monotonically for 1..5 humans and supports PvPvE 3v3', () => {
    const scales = [1, 2, 3, 4, 5].map((n) => bossScalingFor('coop', n));
    for (let i = 1; i < scales.length; i++) {
      expect(scales[i]!.maxHp).toBeGreaterThan(scales[i - 1]!.maxHp);
      expect(scales[i]!.damageMult).toBeGreaterThan(scales[i - 1]!.damageMult);
      expect(scales[i]!.staggerMax).toBeGreaterThan(scales[i - 1]!.staggerMax);
    }
    const pvpve = bossScalingFor('pvpve', 6);
    expect(pvpve.maxHp).toBeGreaterThan(scales[0]!.maxHp);
    expect(pvpve.staggerMax).toBeGreaterThan(scales[0]!.staggerMax);
  });

  it('grants 1.5x damage and 1.8x stagger on Crown/Chest Core weakpoint hits', () => {
    const boss = new BossController({ variant: 'coop', humanCount: 1 });
    const wp = boss.state.weakpointPos;
    expect(isWeakpointHit(boss.state, wp)).toBe(true);
    expect(isWeakpointHit(boss.state, v3(wp.x + 3, wp.y, wp.z))).toBe(false);

    const bodyRes = boss.applyDamage({ amount: 200, stagger: 100, hitPos: v3(0, 0.8, 0) });
    expect(bodyRes.weakpoint).toBe(false);
    expect(bodyRes.damageDealt).toBe(200);
    expect(bodyRes.staggerAdded).toBe(100);

    const wpRes = boss.applyDamage({ amount: 200, stagger: 100, hitPos: wp });
    expect(wpRes.weakpoint).toBe(true);
    expect(wpRes.damageDealt).toBe(Math.round(200 * BOSS_TUNING.weakpointDamageMult));
    expect(wpRes.staggerAdded).toBe(Math.round(100 * BOSS_TUNING.weakpointStaggerMult));
  });

  it('telegraphs and executes Phase 1 Greatsword Cleave (140 deg cone) and Leaping Crater Slam (ring + knockback)', () => {
    const boss = new BossController({ variant: 'coop', humanCount: 1 });
    const heroInFront = makeHero(1, 0, 0, 0, CRUCIBLE_LAYOUT.throneY, 5.0);
    const heroBehind = makeHero(2, 1, 0, 0, CRUCIBLE_LAYOUT.throneY, -5.0);

    const startEvents: RaidEvent[] = [];
    boss.forceAttack('cleave', heroInFront.pos, startEvents);
    expect(startEvents.some((e) => e.type === 'bossAttackStart' && e.attack === 'cleave')).toBe(true);

    // Mid-windup should expose a 140-degree cone telegraph.
    boss.step([heroInFront, heroBehind], 1);
    const tels = boss.getTelegraphs();
    expect(tels).toHaveLength(1);
    expect(tels[0]!.shape).toBe('cone');
    expect(tels[0]!.angle).toBeCloseTo((140 * Math.PI) / 180, 4);

    // Advance through 1.1 s windup -> hits hero in front, misses hero behind.
    const impacts: RaidEvent[] = [];
    for (let t = 2; t <= BOSS_ATTACKS.cleave.windupTicks + 2; t++) {
      impacts.push(...boss.step([heroInFront, heroBehind], t));
    }
    const cleaveImpact = impacts.find((e) => e.type === 'bossAttackImpact' && e.attack === 'cleave');
    expect(cleaveImpact).toBeDefined();
    if (cleaveImpact?.type === 'bossAttackImpact') {
      expect(cleaveImpact.hitUnitIds).toContain(1);
      expect(cleaveImpact.hitUnitIds).not.toContain(2);
    }

    // Crater Slam ring telegraph + knockback.
    boss.forceAttack('craterSlam', v3(0, CRUCIBLE_LAYOUT.throneY, 4));
    boss.step([heroInFront], 100);
    const slamTel = boss.getTelegraphs()[0]!;
    expect(slamTel.shape).toBe('ring');
    expect(slamTel.innerRadius).toBeGreaterThan(0);

    const ringHero = makeHero(3, 2, 0, 0, CRUCIBLE_LAYOUT.throneY, 4 + 5.0);
    const slamEvents: RaidEvent[] = [];
    for (let t = 101; t <= 101 + BOSS_ATTACKS.craterSlam.windupTicks + 2; t++) {
      slamEvents.push(...boss.step([ringHero], t));
    }
    const slamHit = slamEvents.find((e) => e.type === 'heroHit' && e.attack === 'craterSlam');
    expect(slamHit).toBeDefined();
    if (slamHit?.type === 'heroHit') {
      expect(Math.hypot(slamHit.knockback.x, slamHit.knockback.z)).toBeGreaterThan(10);
    }
  });

  it('blocks Phase 2 Solar Beam behind Sanctum pillars and above via Thermal Updraft height', () => {
    const boss = new BossController({ variant: 'coop', humanCount: 1 });
    const y = CRUCIBLE_LAYOUT.throneY;
    // Pillar sits at (8.5, 8.5) with half-size 1.1; place one hero directly behind it at (11.5, 11.5),
    // one hero exposed on the same diagonal in front at (5.0, 5.0), and one hero high on an updraft!
    expect(isBlockedByPillar(v3(0, y, 0), v3(11.5, y, 11.5), CRUCIBLE_LAYOUT.sanctumPillars)).toBe(true);
    expect(isBlockedByPillar(v3(0, y, 0), v3(5.0, y, 5.0), CRUCIBLE_LAYOUT.sanctumPillars)).toBe(false);

    const exposed = makeHero(1, 0, 0, 5.0, y, 5.0);
    const behindPillar = makeHero(2, 1, 0, 11.5, y, 11.5);
    const onUpdraft = makeHero(3, 2, 0, 5.0, y + 4.0, 5.0);

    boss.forceAttack('solarBeam', v3(5.0, y, 5.0));
    const hits = new Set<number>();
    for (let t = 1; t <= BOSS_ATTACKS.solarBeam.totalTicks + 2; t++) {
      for (const ev of boss.step([exposed, behindPillar, onUpdraft], t)) {
        if (ev.type === 'heroHit' && ev.attack === 'solarBeam') hits.add(ev.unitId);
      }
    }
    expect(hits.has(1)).toBe(true);
    expect(hits.has(2)).toBe(false);
    expect(hits.has(3)).toBe(false);
  });

  it('shatters Phase 2 Oath Aegis faster with Oath Detonations and interrupts Phase 3 Cataclysm Nova via Stagger Break (1.65x)', () => {
    const boss = new BossController({ variant: 'coop', humanCount: 1 });
    // Grant Oath Aegis shield
    boss.state.shield = 1200;
    const normalHit = boss.applyDamage({ amount: 200, isDetonation: false });
    expect(normalHit.shieldDamage).toBe(100); // 0.5x on normal shots

    const events: RaidEvent[] = [];
    const detHit = boss.applyDamage({ amount: 400, isDetonation: true, sourceUnitId: 7 }, events);
    expect(detHit.shieldBroken).toBe(true);
    expect(events.some((e) => e.type === 'bossAegisBroken' && e.byUnitId === 7)).toBe(true);

    // Phase 3 Cataclysm Nova interrupted by filling Stagger Bar to 100%
    boss.forceAttack('cataclysmNova', v3(0, CRUCIBLE_LAYOUT.throneY, 5));
    expect(boss.state.attack).toBe('cataclysmNova');
    boss.step([makeHero(1, 0, 0, 0, CRUCIBLE_LAYOUT.throneY, 5)], 1);
    expect(boss.getTelegraphs()[0]!.kind).toBe('cataclysmNova');

    const breakEvents: RaidEvent[] = [];
    const staggerRes = boss.applyDamage(
      { amount: 200, stagger: boss.state.staggerMax, sourceUnitId: 1 },
      breakEvents,
    );
    expect(staggerRes.staggered).toBe(true);
    expect(boss.state.attack).toBe('idle');
    expect(boss.state.staggeredTicks).toBe(BOSS_TUNING.staggerBreakTicks);
    expect(
      breakEvents.some(
        (e) => e.type === 'bossStaggerBreak' && e.interruptedAttack === 'cataclysmNova',
      ),
    ).toBe(true);

    // During 4.0 s Staggered Break, boss takes 1.65x damage!
    const vulnRes = boss.applyDamage({ amount: 1000, stagger: 0 });
    expect(vulnRes.damageDealt).toBe(Math.round(1000 * BOSS_TUNING.staggerBreakDamageMult));
  });
});

describe('Crucible Mob Archetypes & 16-mob hard cap', () => {
  it('enforces the hard cap of 16 concurrent living mobs and frees slots on defeat', () => {
    const mgr = new MobManager();
    for (let i = 0; i < 20; i++) {
      mgr.spawn('cinderThrall', v3(i, 0, 0));
    }
    expect(mgr.livingCount()).toBe(MAX_CONCURRENT_MOBS);
    expect(mgr.spawn('oathHound', v3(0, 0, 5))).toBeNull();

    const firstId = mgr.getMobs()[0]!.id;
    mgr.applyDamage(firstId, { amount: 9999 });
    expect(mgr.livingCount()).toBe(MAX_CONCURRENT_MOBS - 1);
    expect(mgr.spawn('oathHound', v3(0, 0, 5))).not.toBeNull();
    expect(mgr.livingCount()).toBe(MAX_CONCURRENT_MOBS);
  });

  it('Cinder Thrall emits a small telegraphed ember pop on death that damages nearby heroes', () => {
    const mgr = new MobManager();
    const thrall = mgr.spawn('cinderThrall', v3(0, 0, 0))!;
    const hero = makeHero(1, 0, 0, 1.5, 0, 0);

    const res = mgr.applyDamage(thrall.id, { amount: 5000, sourceUnitId: 1 });
    expect(res.killed).toBe(true);

    const tels = mgr.getTelegraphs();
    expect(tels).toHaveLength(1);
    expect(tels[0]!.kind).toBe('thrallPop');
    expect(tels[0]!.shape).toBe('circle');

    const events: RaidEvent[] = [];
    for (let t = 1; t <= THRALL_POP.durationTicks + 1; t++) {
      events.push(...mgr.step([hero], t));
    }
    expect(events.some((e) => e.type === 'heroHit' && e.attack === 'thrallPop' && e.unitId === 1)).toBe(true);
  });

  it('Ashguard Bulwark blocks frontal shots within ±65 deg, takes full flank damage, and shatters on Detonation', () => {
    const mgr = new MobManager();
    // yaw = 0 faces down -Z
    const bulwark = mgr.spawn('ashguardBulwark', v3(0, 0, 0), 0)!;

    // Directly in front (-Z, angle 0 deg) -> blocked!
    expect(isBulwarkShieldBlocking(bulwark, v3(0, 0, -5))).toBe(true);
    // At 55 deg off front -> still inside ±65 deg, blocked!
    expect(isBulwarkShieldBlocking(bulwark, v3(Math.sin((55 * Math.PI) / 180) * 5, 0, -Math.cos((55 * Math.PI) / 180) * 5))).toBe(true);
    // At 80 deg flank -> outside ±65 deg, NOT blocked!
    expect(isBulwarkShieldBlocking(bulwark, v3(Math.sin((80 * Math.PI) / 180) * 5, 0, -Math.cos((80 * Math.PI) / 180) * 5))).toBe(false);
    // Directly behind (+Z) -> NOT blocked!
    expect(isBulwarkShieldBlocking(bulwark, v3(0, 0, 5))).toBe(false);

    const frontShot = mgr.applyDamage(bulwark.id, { amount: 200, sourcePos: v3(0, 0, -6) });
    expect(frontShot.blocked).toBe(true);
    expect(frontShot.damageDealt).toBe(0);
    expect(bulwark.hp).toBe(bulwark.maxHp);

    const flankShot = mgr.applyDamage(bulwark.id, { amount: 200, sourcePos: v3(0, 0, 6) });
    expect(flankShot.blocked).toBe(false);
    expect(flankShot.damageDealt).toBe(200);

    // Detonation shatters frontal shield and staggers Bulwark!
    const detShot = mgr.applyDamage(bulwark.id, { amount: 200, sourcePos: v3(0, 0, -6), isDetonation: true });
    expect(detShot.shieldBroken).toBe(true);
    expect(detShot.staggered).toBe(true);
    expect(bulwark.shield).toBe(0);
    expect(isBulwarkShieldBlocking(bulwark, v3(0, 0, -5))).toBe(false);
  });

  it('Pyre Warden casts telegraphed mortar circles and Oath Hound executes 0.65 s crouch-lunge line telegraphs', () => {
    const mgr = new MobManager();
    mgr.spawn('pyreWarden', v3(0, 0, -14), Math.PI);
    mgr.spawn('oathHound', v3(6, 0, 0), Math.PI / 2);
    const hero = makeHero(1, 0, 0, 0, 0, 0);

    let sawMortar = false;
    let sawLunge = false;
    const events: RaidEvent[] = [];

    for (let t = 1; t <= ticks(3.0); t++) {
      events.push(...mgr.step([hero], t));
      for (const tel of mgr.getTelegraphs()) {
        if (tel.kind === 'wardenMortar' && tel.shape === 'circle') {
          sawMortar = true;
          expect(tel.durationTicks).toBe(WARDEN_MORTAR.durationTicks);
        }
        if (tel.kind === 'houndLunge' && tel.shape === 'line') {
          sawLunge = true;
          expect(tel.durationTicks).toBe(HOUND_LUNGE.crouchTicks);
        }
      }
    }

    expect(sawMortar).toBe(true);
    expect(sawLunge).toBe(true);
    expect(events.some((e) => e.type === 'heroHit' && e.attack === 'wardenMortar')).toBe(true);
    expect(events.some((e) => e.type === 'heroHit' && e.attack === 'houndLunge')).toBe(true);
  });
});

describe('RaidMode — Co-op Siege of the Ashen Crown', () => {
  it('completes a full Co-op clear: Seals -> Boon Draft -> Phase 1 -> Stagger Break -> Phase 2 -> Phase 3 -> Cataclysm Interrupt -> Victory', () => {
    const raid = new RaidMode({ variant: 'coop', humanCount: 3, seed: 42 });
    let tick = 0;

    // Stage 1: Seals (3 heroes split across West and East seals)
    const heroes: RaidHeroInput[] = [
      makeHero(1, 0, 0, CRUCIBLE_LAYOUT.sealWest.x, 0, CRUCIBLE_LAYOUT.sealWest.z),
      makeHero(2, 1, 0, CRUCIBLE_LAYOUT.sealWest.x + 1, 0, CRUCIBLE_LAYOUT.sealWest.z),
      makeHero(3, 2, 0, CRUCIBLE_LAYOUT.sealEast.x, 0, CRUCIBLE_LAYOUT.sealEast.z),
    ];

    const stageHistory: string[] = [raid.getView().stage];
    const collect = (evs: RaidEvent[]): void => {
      for (const e of evs) {
        if (e.type === 'stageChange') stageHistory.push(e.to);
      }
    };

    for (let i = 0; i < RAID_TUNING.sealCaptureTicks + 20 && raid.getView().stage === 'seals'; i++) {
      collect(raid.step(heroes, ++tick));
    }
    expect(raid.getView().stage).toBe('boonDraft');
    expect(raid.getView().seals.every((s) => s.completed)).toBe(true);
    expect(raid.getView().boonChoices).toHaveLength(3);

    // Stage 2: Boon Draft — all 3 seats pick boons -> immediate transition to boss!
    const choices = raid.getView().boonChoices;
    expect(raid.pickBoon(0, choices[0]!)).toBe(true);
    expect(raid.pickBoon(1, choices[1]!)).toBe(true);
    expect(raid.pickBoon(2, choices[2]!)).toBe(true);
    expect(raid.getView().stage).toBe('boss');
    collect(raid.step(heroes, ++tick));

    // Move heroes onto the Sanctum Throne to fight Malrik.
    heroes[0]!.pos = v3(0, CRUCIBLE_LAYOUT.throneY, 6);
    heroes[1]!.pos = v3(-3, CRUCIBLE_LAYOUT.throneY, 6);
    heroes[2]!.pos = v3(3, CRUCIBLE_LAYOUT.throneY, 6);

    // Phase 1: trigger Stagger Break before 65%
    const maxHp = raid.getBoss().maxHp;
    const p1Break = raid.applyDamageToBoss({
      amount: Math.round(maxHp * 0.12),
      stagger: raid.getBoss().staggerMax,
      sourceUnitId: 1,
      sourceTeam: 0,
      hitPos: raid.getBoss().weakpointPos,
    });
    expect(p1Break.weakpoint).toBe(true);
    expect(p1Break.staggered).toBe(true);
    expect(raid.getBoss().staggeredTicks).toBe(BOSS_TUNING.staggerBreakTicks);

    // Push cleanly into Phase 2 (<= 65% HP, landing around ~57% HP during 1.65x Stagger Break)
    raid.applyDamageToBoss({
      amount: Math.round(maxHp * 0.15),
      sourceUnitId: 2,
      sourceTeam: 0,
    });
    expect(raid.getBoss().phase).toBe(2);
    expect(raid.getBoss().invulnTicks).toBeGreaterThan(0);

    // Wait out Phase 2 invuln leap to center
    const invuln = raid.getBoss().invulnTicks;
    for (let i = 0; i <= invuln + 2; i++) collect(raid.step(heroes, ++tick));
    expect(raid.getBoss().invulnTicks).toBe(0);

    // Drop past 48% HP (triggers Phase 2 second mob wave) then cleanly into Phase 3 (~22% HP)
    raid.applyDamageToBoss({
      amount: Math.round(maxHp * 0.15),
      sourceUnitId: 2,
      sourceTeam: 0,
    });
    expect(raid.getBoss().phase).toBe(2);
    raid.applyDamageToBoss({
      amount: Math.round(maxHp * 0.20),
      sourceUnitId: 3,
      sourceTeam: 0,
    });
    expect(raid.getBoss().alive).toBe(true);
    expect(raid.getBoss().phase).toBe(3);
    const p3Invuln = raid.getBoss().invulnTicks;
    for (let i = 0; i <= p3Invuln + 2; i++) collect(raid.step(heroes, ++tick));

    // Start Phase 3 Cataclysm Nova and interrupt it with Stagger Bar!
    raid.boss.forceAttack('cataclysmNova', heroes[0]!.pos);
    collect(raid.step(heroes, ++tick));
    expect(raid.getBoss().attack).toBe('cataclysmNova');

    const interruptRes = raid.applyDamageToBoss({
      amount: 300,
      stagger: raid.getBoss().staggerMax,
      sourceUnitId: 1,
      sourceTeam: 0,
      isDetonation: true,
    });
    expect(interruptRes.staggered).toBe(true);
    expect(raid.getBoss().attack).toBe('idle');

    // Finish Malrik during Staggered Break -> Victory!
    const killRes = raid.applyDamageToBoss({
      amount: raid.getBoss().hp + 5000,
      sourceUnitId: 1,
      sourceTeam: 0,
    });
    expect(killRes.killed).toBe(true);
    const finalEvents = raid.step(heroes, ++tick);
    collect(finalEvents);

    const view = raid.getView();
    expect(view.stage).toBe('victory');
    expect(view.winner).toBe(0);
    expect(stageHistory).toEqual(['seals', 'boonDraft', 'boss', 'victory']);
    expect(finalEvents.some((e) => e.type === 'raidEnded' && e.outcome === 'victory')).toBe(true);
  });

  it('triggers Co-op defeat on team wipe after exhausting 12 shared Respawn Embers and on 12-min collapse timeout', () => {
    // 1. Team wipe with 12 shared Respawn Embers
    const raid = new RaidMode({ variant: 'coop', humanCount: 2 });
    expect(raid.getView().respawnEmbers).toBe(12);
    const heroes = [makeHero(1, 0, 0, 0, 0, 30, true), makeHero(2, 1, 0, 2, 0, 30, true)];
    let tick = 0;
    raid.step(heroes, ++tick);

    // 6 dual falls consume all 12 shared embers
    for (let cycle = 0; cycle < 6; cycle++) {
      heroes[0]!.alive = false;
      heroes[1]!.alive = false;
      raid.step(heroes, ++tick);
      if (cycle < 5) {
        // Respawn while embers remain
        expect(raid.getView().stage).toBe('seals');
        heroes[0]!.alive = true;
        heroes[1]!.alive = true;
        raid.step(heroes, ++tick);
      }
    }
    expect(raid.getView().respawnEmbers).toBe(0);
    expect(raid.getView().stage).toBe('defeat');
    expect(raid.getView().winner).toBe(-1);

    // 2. Collapse timer defeat
    const timed = new RaidMode({ variant: 'coop', humanCount: 1, clockTicks: 5 });
    const solo = [makeHero(1, 0, 0, 0, 0, 30, true)];
    let endEv: RaidEvent | undefined;
    for (let t = 1; t <= 6; t++) {
      const evs = timed.step(solo, t);
      endEv = evs.find((e) => e.type === 'raidEnded') ?? endEv;
    }
    expect(timed.getView().stage).toBe('defeat');
    expect(endEv).toMatchObject({ type: 'raidEnded', outcome: 'defeat', reason: 'collapse' });
  });
});

describe('RaidMode — PvPvE Crownfall (3v3vBoss)', () => {
  it('awards Crown Relic DPS buffs for Seals, tracks team boss scoring, and resolves 15 s Extraction Beacon victory', () => {
    const raid = new RaidMode({ variant: 'pvpve', humanCount: 6, seed: 99 });
    let tick = 0;

    // Team 0 captures West Seal, Team 1 captures East Seal (then verify Crown Relic buffs!)
    const team0 = [
      makeHero(1, 0, 0, CRUCIBLE_LAYOUT.sealWest.x, 0, CRUCIBLE_LAYOUT.sealWest.z),
      makeHero(2, 1, 0, CRUCIBLE_LAYOUT.sealWest.x + 1, 0, CRUCIBLE_LAYOUT.sealWest.z),
      makeHero(3, 2, 0, CRUCIBLE_LAYOUT.sealEast.x + 20, 0, 0),
    ];
    const team1 = [
      makeHero(4, 3, 1, CRUCIBLE_LAYOUT.sealEast.x, 0, CRUCIBLE_LAYOUT.sealEast.z),
      makeHero(5, 4, 1, CRUCIBLE_LAYOUT.sealEast.x - 1, 0, CRUCIBLE_LAYOUT.sealEast.z),
      makeHero(6, 5, 1, CRUCIBLE_LAYOUT.sealWest.x - 20, 0, 0),
    ];
    const all = [...team0, ...team1];

    // Wait for both seals to complete
    for (let i = 0; i < RAID_TUNING.sealCaptureTicks + 20 && raid.getView().stage === 'seals'; i++) {
      raid.step(all, ++tick);
    }
    expect(raid.getView().stage).toBe('boonDraft');
    expect(raid.getView().crownRelicMult[0]).toBeCloseTo(1.15, 3);
    expect(raid.getView().crownRelicMult[1]).toBeCloseTo(1.15, 3);
    expect(raid.getView().teamScore[0]).toBe(RAID_TUNING.sealScoreBonus);
    expect(raid.getView().teamScore[1]).toBe(RAID_TUNING.sealScoreBonus);

    // Let boonDraft timer auto-advance to boss stage
    for (let i = 0; i <= RAID_TUNING.boonDraftPvpveTicks + 2 && raid.getView().stage === 'boonDraft'; i++) {
      raid.step(all, ++tick);
    }
    expect(raid.getView().stage).toBe('boss');

    // Team 0 hits Boss for 1000 base -> boosted by 1.15x Crown Relic = 1150!
    const hit0 = raid.applyDamageToBoss({ amount: 1000, sourceUnitId: 1, sourceTeam: 0 });
    expect(hit0.damageDealt).toBe(1150);
    expect(raid.getView().bossDamageByTeam[0]).toBe(1150);

    // Kill Boss through Phase 2 & 3 -> transitions to Extraction stage (not instant victory!)
    raid.boss.state.invulnTicks = 0;
    raid.boss.state.hp = 500;
    raid.boss.state.shield = 0;
    const finish = raid.applyDamageToBoss({ amount: 1000, sourceUnitId: 4, sourceTeam: 1 });
    expect(finish.killed).toBe(true);
    expect(raid.getView().stage).toBe('extraction');
    expect(raid.getView().extraction.active).toBe(true);

    // Contest the beacon first (both teams inside -> progress stays 0 and contested === true)
    team0[0]!.pos = v3(0, CRUCIBLE_LAYOUT.throneY, 0);
    team1[0]!.pos = v3(1, CRUCIBLE_LAYOUT.throneY, 0);
    for (let i = 0; i < 60; i++) raid.step(all, ++tick);
    expect(raid.getView().extraction.contested).toBe(true);
    expect(raid.getView().extraction.progress).toBe(0);

    // Team 1 clears Team 0 off the beacon and holds for 15 seconds (900 ticks) -> Team 1 wins!
    team0[0]!.pos = v3(0, CRUCIBLE_LAYOUT.throneY, 20);
    for (let i = 0; i < RAID_TUNING.extractionHoldTicks + 5 && raid.getView().stage === 'extraction'; i++) {
      raid.step(all, ++tick);
    }
    const endView = raid.getView();
    expect(endView.stage).toBe('victory');
    expect(endView.winner).toBe(1);
    expect(endView.teamScore[1]).toBeGreaterThan(endView.teamScore[0]);
  });
});
