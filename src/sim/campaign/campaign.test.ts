import { describe, expect, it } from 'vitest';
import { MATCH_MAPS, RAID_MAPS } from '../maps';
import {
  ASCENSION_XP_STEP,
  CAMPAIGN_ACTS,
  CAMPAIGN_CHAPTERS,
  COMBO_RANKS,
  ComboTracker,
  HERO_MASTERY_MILESTONES,
  INSCRIBE_RELIC_COST,
  MAX_CAMPAIGN_LEVEL,
  PITY_RULES,
  REFORGE_ORDER_COST,
  RELIC_INSCRIPTIONS,
  RELIC_TEMPLATE_BY_ID,
  RELIC_TEMPLATES,
  STAR_MILESTONES,
  TALENT_IDS,
  TALENT_PRESETS,
  applyBuildLoadout,
  applyTalentPreset,
  armorMitigation,
  ascendRelicCost,
  ascendRelicRarity,
  awardCampaignXp,
  bossRushSummaryOf,
  buildTalentPresetRanks,
  campaignLayoutFor,
  canInvestTalent,
  claimHeroMasteryMilestone,
  claimStarMilestone,
  claimWeeklyVaultSeal,
  claimableHeroMasteryOf,
  claimableWeeklyVaultCount,
  cleanCampaignSave,
  clearBuildLoadout,
  computeCampaignPower,
  craftChestAtForge,
  dailyPactContractForDay,
  defaultCampaignSave,
  equipRelic,
  evaluateMissionStars,
  evaluateParMedal,
  forgeUpgradeCost,
  heroMasteryOf,
  inscribeRelicRune,
  instantiateRelic,
  investTalent,
  levelFromXp,
  mythicRatingOf,
  openReliquaryChest,
  powerProfileOf,
  reforgeRelicOrder,
  relicScoreOf,
  respecTalents,
  sagaCompletionOf,
  salvageRelicItem,
  saveBuildLoadout,
  settleChapterVictory,
  stepPrdProc,
  temperRelic,
  temperRelicMax,
  toggleRelicLock,
  totalCampaignStars,
  totalXpForLevel,
  unsealPendingChest,
  vaultWeekForDay,
  weeklyVaultOf,
  xpForLevel,
} from './index';

const ALL_MAPS = { ...MATCH_MAPS, ...RAID_MAPS };

describe('Oathfire 6-Act / 12-Chapter Campaign Registry', () => {
  it('defines 6 acts and 12 sequential chapters spanning all 6 realms with valid boss trophy relics', () => {
    expect(CAMPAIGN_ACTS).toHaveLength(6);
    expect(CAMPAIGN_CHAPTERS).toHaveLength(12);
    const realms = new Set<string>();
    for (let i = 0; i < CAMPAIGN_CHAPTERS.length; i++) {
      const ch = CAMPAIGN_CHAPTERS[i]!;
      expect(ch.index).toBe(i + 1);
      expect(ALL_MAPS[ch.realmId]).toBeDefined();
      expect(RELIC_TEMPLATE_BY_ID[ch.boss.trophyRelicTemplateId]).toBeDefined();
      expect(ch.briefing.length).toBeGreaterThanOrEqual(2);
      expect(ch.rewards.xp).toBeGreaterThan(0);
      realms.add(ch.realmId);
    }
    expect(realms.size).toBe(6);
  });

  it('places both Oath Seals and the Boss Throne clear of solid masonry across all 6 realms', () => {
    for (const realmId of ['vowbridge', 'bellgarth', 'harrowmill', 'fanewood', 'hewnhollow', 'crucible'] as const) {
      const map = ALL_MAPS[realmId]!;
      const layout = campaignLayoutFor(map);
      for (const spot of [layout.sealWest, layout.sealEast, layout.bossThrone]) {
        for (const p of map.pieces) {
          if (p.shape === 'box') {
            const minY = p.pos.y - p.half.y;
            const maxY = p.pos.y + p.half.y;
            if (maxY <= spot.y + 0.35 || minY >= spot.y + 4.2) continue;
            const inside = Math.abs(spot.x - p.pos.x) < p.half.x + 1.0 && Math.abs(spot.z - p.pos.z) < p.half.z + 1.0;
            expect(inside, `${realmId} spot (${spot.x},${spot.z}) clipped box (${p.pos.x},${p.pos.z})`).toBe(false);
          } else if (p.shape === 'cylinder') {
            const minY = p.pos.y - p.halfHeight;
            const maxY = p.pos.y + p.halfHeight;
            if (maxY <= spot.y + 0.35 || minY >= spot.y + 4.2) continue;
            const inside = Math.hypot(spot.x - p.pos.x, spot.z - p.pos.z) < p.radius + 1.0;
            expect(inside, `${realmId} spot (${spot.x},${spot.z}) clipped cylinder (${p.pos.x},${p.pos.z})`).toBe(false);
          }
        }
      }
    }
  });
});

describe('Polynomial XP, Hyperbolic EHP, PRD Crit & Oath Talent Constellation', () => {
  it('follows monotonic polynomial XP curve up to Lv 50 and awards 1 talent point per level', () => {
    let prev = 0;
    for (let lv = 1; lv <= MAX_CAMPAIGN_LEVEL; lv++) {
      const need = xpForLevel(lv);
      expect(need).toBeGreaterThan(prev);
      prev = need;
    }
    const lv1 = levelFromXp(0);
    expect(lv1.level).toBe(1);
    const award = awardCampaignXp(0, xpForLevel(1) + 40);
    expect(award.prevLevel).toBe(1);
    expect(award.newLevel).toBe(2);
    expect(award.talentPointsGained).toBe(1);
    expect(award.after.intoLevel).toBe(40);
  });

  it('computes exact linear EHP hyperbolic armor mitigation without ever reaching 100%', () => {
    expect(armorMitigation(0)).toBe(0);
    expect(armorMitigation(100)).toBeCloseTo(0.5, 5);
    expect(armorMitigation(200)).toBeCloseTo(2 / 3, 5);
    expect(armorMitigation(300)).toBeCloseTo(0.75, 5);
    expect(armorMitigation(100_000)).toBeLessThan(1);
  });

  it('converges PRD crit rate cleanly across 10,000 strikes with bounded max drought', () => {
    let seed = 424242;
    const rng = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const state = { attempts: 0 };
    let crits = 0;
    let maxStreak = 0;
    let streak = 0;
    for (let i = 0; i < 10_000; i++) {
      if (stepPrdProc(state, 0.25, rng())) {
        crits++;
        if (streak > maxStreak) maxStreak = streak;
        streak = 0;
      } else {
        streak++;
      }
    }
    const rate = crits / 10_000;
    expect(rate).toBeGreaterThan(0.23);
    expect(rate).toBeLessThan(0.27);
    expect(maxStreak).toBeLessThanOrEqual(12);
  });

  it('enforces talent prerequisites, 4-bucket power caps, and 2pc/4pc Set Bonuses', () => {
    expect(TALENT_IDS).toHaveLength(12);
    expect(canInvestTalent(1, {}, 'emberstrike')).toBe(false);
    expect(canInvestTalent(2, {}, 'emberstrike')).toBe(true);
    expect(canInvestTalent(2, {}, 'sunderingEdge')).toBe(false);
    expect(canInvestTalent(3, { emberstrike: 1 }, 'sunderingEdge')).toBe(true);

    const basePower = computeCampaignPower(1, {}, {});
    const setItems = RELIC_TEMPLATES.filter((t) => t.setId === 'cinderbound').slice(0, 4);
    const equipped = {
      weapon: instantiateRelic(setItems[0]!, 'legendary', 'u1', 0.5),
      mantle: instantiateRelic(RELIC_TEMPLATE_BY_ID['mantle_quarry_hide']!, 'legendary', 'u2', 0.5),
      signet: instantiateRelic(RELIC_TEMPLATE_BY_ID['signet_kiln_spark']!, 'legendary', 'u3', 0.5),
      crown: instantiateRelic(RELIC_TEMPLATE_BY_ID['crown_cinder_laurel']!, 'legendary', 'u4', 0.5),
    };
    const loaded = computeCampaignPower(25, { emberstrike: 3, sunderingEdge: 3, keenEye: 3 }, equipped);
    expect(loaded.powerScore).toBeGreaterThan(basePower.powerScore * 2);
    expect(loaded.damageMult).toBeLessThanOrEqual(3.0);
    expect(loaded.activeSets.some((s) => s.setId === 'cinderbound' && s.twoPiece && s.fourPiece)).toBe(true);
  });
});

describe('10,000-Roll Monte Carlo Loot, Soft+Hard Pity & Hearth Forge Economy', () => {
  it('enforces strict Legendary/Mythic Hard Pity ceilings and zero empty chests across 5,000 chests', () => {
    const pity = { legendaryMisses: 0, mythicMisses: 0 };
    let maxLegMiss = 0;
    let maxMythMiss = 0;
    let totalItems = 0;
    let legendaries = 0;
    let mythics = 0;
    let uid = 1;

    for (let i = 0; i < 5_000; i++) {
      const res = openReliquaryChest({
        tier: i % 4 === 0 ? 'sovereign' : i % 2 === 0 ? 'gilded' : 'iron',
        seed: 9001 + i * 37,
        pity,
        uidCounter: uid,
      });
      uid = res.nextUidCounter;
      expect(res.items.length).toBeGreaterThanOrEqual(2);
      expect(Number.isFinite(res.bonusShards)).toBe(true);
      if (pity.legendaryMisses > maxLegMiss) maxLegMiss = pity.legendaryMisses;
      if (pity.mythicMisses > maxMythMiss) maxMythMiss = pity.mythicMisses;
      for (const item of res.items) {
        totalItems++;
        if (item.rarity === 'legendary') legendaries++;
        if (item.rarity === 'mythic') mythics++;
      }
    }

    expect(totalItems).toBeGreaterThanOrEqual(10_000);
    expect(maxLegMiss).toBeLessThan(PITY_RULES.legendaryHardCap);
    expect(maxMythMiss).toBeLessThan(PITY_RULES.mythicHardCap);
    expect(legendaries).toBeGreaterThan(400);
    expect(mythics).toBeGreaterThan(200);
  });

  it('supports forging (+0 -> +10), salvaging, crafting chests, and full 12-chapter clear progression', () => {
    let save = defaultCampaignSave();
    expect(save.unopenedChests).toHaveLength(1);

    // Open starter chest
    const opened = unsealPendingChest(save, save.unopenedChests[0]!.id);
    save = opened.save;
    expect(opened.result).not.toBeNull();
    expect(save.inventory.length).toBeGreaterThanOrEqual(3);

    // Play through all 12 chapters sequentially
    for (let i = 0; i < CAMPAIGN_CHAPTERS.length; i++) {
      const ch = CAMPAIGN_CHAPTERS[i]!;
      expect(save.chapters[ch.id]!.unlocked).toBe(true);
      const settled = settleChapterVictory(save, {
        chapterId: ch.id,
        difficulty: i >= 10 ? 'heroic' : 'story',
        elapsedSec: ch.starParSec - 30,
        falls: 0,
        kills: 18 + i * 3,
        peakComboRank: 'S',
        peakComboCount: 35,
        seed: 700 + i * 19,
        heroId: 'pyromancer',
      });
      save = settled.save;
      expect(settled.outcome.stars).toBe(3);
      expect(settled.outcome.firstClear).toBe(true);
    }

    expect(totalCampaignStars(save)).toBe(36);
    expect(levelFromXp(save.xp).level).toBeGreaterThanOrEqual(10);
    const pyroMastery = heroMasteryOf(save, 'pyromancer');
    expect(pyroMastery.clears).toBe(12);
    expect(pyroMastery.rank).toBeGreaterThanOrEqual(5);
    expect(pyroMastery.powerBonusPct).toBe((pyroMastery.rank - 1) * 2);
    expect(heroMasteryOf(save, 'templar').rank).toBe(1);
    expect(powerProfileOf(save, 'pyromancer').powerScore).toBeGreaterThan(powerProfileOf(save, 'templar').powerScore);
    expect(powerProfileOf(save, 'pyromancer').maxHpBonus).toBeGreaterThan(powerProfileOf(save, 'templar').maxHpBonus);
    expect(relicScoreOf(save.inventory[0]!)).toBeGreaterThan(0);

    // Claim Star Milestones
    for (const ms of STAR_MILESTONES) {
      const res = claimStarMilestone(save, ms.id);
      expect(res.claimed).toBe(true);
      save = res.save;
    }

    // Invest talents & respec
    save = investTalent(save, 'emberstrike');
    save = investTalent(save, 'sunderingEdge');
    expect(save.talents.emberstrike).toBe(1);
    expect(save.talents.sunderingEdge).toBe(1);

    // Forge temper equipped weapon
    const weaponUid = save.equipped.weapon!;
    const beforeCost = forgeUpgradeCost(save.inventory.find((i) => i.uid === weaponUid)!);
    expect(beforeCost).not.toBeNull();
    const tempered = temperRelic(save, weaponUid);
    expect(tempered.ok).toBe(true);
    save = tempered.save;
    expect(save.inventory.find((i) => i.uid === weaponUid)!.upgradeLevel).toBe(1);

    // Bulk Temper Max advances multiple levels in one strike and Saga Completion reflects 36★ + Sovereign victory
    const bulk = temperRelicMax(save, weaponUid);
    expect(bulk.steps).toBeGreaterThanOrEqual(2);
    save = bulk.save;
    expect(save.inventory.find((i) => i.uid === weaponUid)!.upgradeLevel).toBe(bulk.newLevel);
    const saga = sagaCompletionOf(save);
    expect(saga.sovereignSlain).toBe(true);
    expect(saga.stars).toBe(36);
    expect(saga.percent).toBeGreaterThanOrEqual(75);

    // Per-chapter Mythic+ Key clear tracking & aggregate Mythic Rating
    save.mythicKeyUnlocked = 12;
    save.selectedMythicKey = 12;
    const mythicRun = settleChapterVictory(save, {
      chapterId: 'ch12_ashen_sovereign',
      difficulty: 'mythic',
      elapsedSec: 185,
      falls: 0,
      kills: 40,
      peakComboRank: 'SS',
      peakComboCount: 30,
      seed: 9911,
      heroId: 'templar',
    });
    expect(mythicRun.outcome.newChapterMythicRecord).toBe(12);
    expect(mythicRun.save.chapters['ch12_ashen_sovereign']?.bestMythicKey).toBe(12);
    const mRating = mythicRatingOf(mythicRun.save);
    expect(mRating.rating).toBe(100 + 12 * 125);
    expect(mRating.chaptersTimed).toBe(1);
    expect(mRating.bestKey).toBe(12);
    expect(mRating.title).toBe('Ember Challenger');
    expect(cleanCampaignSave(JSON.parse(JSON.stringify(mythicRun.save))).chapters['ch12_ashen_sovereign']?.bestMythicKey).toBe(12);

    // Daily Rotating Sovereign Pact Contract awards bonus XP/Shards + extra Reliquary once per day
    const day = 20500;
    const contract = dailyPactContractForDay(day, 12);
    const targetCh = CAMPAIGN_CHAPTERS[contract.chapterIndex - 1]!;
    const chestsBefore = mythicRun.save.unopenedChests.length;
    const contractRun = settleChapterVictory(mythicRun.save, {
      chapterId: targetCh.id,
      difficulty: 'heroic',
      elapsedSec: 160,
      falls: 0,
      kills: 20,
      peakComboRank: 'S',
      peakComboCount: 22,
      seed: 4411,
      dayIndex: day,
    });
    expect(contractRun.outcome.dailyContractCompleted).toBe(true);
    expect(contractRun.save.lastContractDay).toBe(day);
    expect(contractRun.save.unopenedChests.length).toBe(chestsBefore + 2);
    // Second clear same day does not double-claim the Daily Pact Contract
    const repeatRun = settleChapterVictory(contractRun.save, {
      chapterId: targetCh.id,
      difficulty: 'heroic',
      elapsedSec: 160,
      falls: 0,
      kills: 20,
      peakComboRank: 'S',
      peakComboCount: 22,
      seed: 4412,
      dayIndex: day,
    });
    expect(repeatRun.outcome.dailyContractCompleted).toBe(false);

    // Sacred Order Attunement (Reforge Relic Set Order) + persistence round-trip
    const origSet = save.inventory.find((i) => i.uid === weaponUid)!.setId;
    const targetSet = origSet === 'sovereign' ? 'sunsworn' : 'sovereign';
    const shardsBeforeReforge = save.shards;
    const reforged = reforgeRelicOrder(save, weaponUid, targetSet);
    expect(reforged.ok).toBe(true);
    save = reforged.save;
    expect(save.shards).toBe(shardsBeforeReforge - REFORGE_ORDER_COST.shards);
    expect(save.inventory.find((i) => i.uid === weaponUid)!.setId).toBe(targetSet);
    expect(cleanCampaignSave(JSON.parse(JSON.stringify(save))).inventory.find((i) => i.uid === weaponUid)!.setId).toBe(targetSet);

    // Craft chest & salvage unequipped item
    const crafted = craftChestAtForge(save, 'gilded', 1234);
    expect(crafted.chest).not.toBeNull();
    save = crafted.save;

    const unequipped = save.inventory.find((i) => save.equipped[i.slot] !== i.uid)!;
    // Locking a relic protects it from salvage and survives serialization round-trips
    const lockedRes = toggleRelicLock(save, unequipped.uid);
    expect(lockedRes.locked).toBe(true);
    save = lockedRes.save;
    const blockedSalv = salvageRelicItem(save, unequipped.uid);
    expect(blockedSalv.shards).toBe(0);
    expect(cleanCampaignSave(JSON.parse(JSON.stringify(save))).inventory.find((i) => i.uid === unequipped.uid)?.locked).toBe(true);
    const unlockedRes = toggleRelicLock(save, unequipped.uid);
    expect(unlockedRes.locked).toBe(false);
    save = unlockedRes.save;

    const salv = salvageRelicItem(save, unequipped.uid);
    expect(salv.shards).toBeGreaterThan(0);
    save = salv.save;

    // Equip another item and verify clean round-trip serialization
    save = equipRelic(save, weaponUid);
    const roundTrip = cleanCampaignSave(JSON.parse(JSON.stringify(save)));
    expect(totalCampaignStars(roundTrip)).toBe(36);
    expect(powerProfileOf(roundTrip).powerScore).toBe(powerProfileOf(save).powerScore);

    // Save Build Loadout I (Flame talents + weapon), swap to Stone talents, save Loadout II, then swap back to I!
    save = saveBuildLoadout(save, 0, 'Flame DPS');
    expect(save.loadouts[0]?.name).toBe('Flame DPS');
    expect(save.activeLoadout).toBe(0);

    save = respecTalents(save);
    save = investTalent(save, 'temperedPlate');
    save = saveBuildLoadout(save, 1, 'Bastion');
    expect(save.talents.temperedPlate).toBe(1);
    expect(save.talents.emberstrike).toBeUndefined();

    const restored = applyBuildLoadout(save, 0);
    expect(restored.applied).toBe(true);
    save = restored.save;
    expect(save.talents.emberstrike).toBe(1);
    expect(save.talents.temperedPlate).toBeUndefined();
    expect(save.activeLoadout).toBe(0);

    // Round-trip serialization preserves loadouts & clearBuildLoadout cleans slot cleanly
    const roundTrip2 = cleanCampaignSave(JSON.parse(JSON.stringify(save)));
    expect(roundTrip2.loadouts[0]?.name).toBe('Flame DPS');
    expect(roundTrip2.loadouts[1]?.name).toBe('Bastion');
    const cleared = clearBuildLoadout(roundTrip2, 0);
    expect(cleared.loadouts[0]).toBeNull();
    expect(cleared.activeLoadout).toBeNull();

    save = respecTalents(save);
    expect(save.talents.emberstrike).toBeUndefined();
  });
});

describe('Combo & Style Rank Engine + Star Evaluator', () => {
  it('escalates from D through OATHBOUND on varied combat actions and decays smoothly', () => {
    const combo = new ComboTracker();
    expect(combo.snapshot().rank).toBe('D');
    combo.record('detonation');
    combo.record('oathstep');
    combo.record('staggerBreak');
    combo.record('bossPhase');
    for (let i = 0; i < 12; i++) combo.record('kill');
    const snap = combo.snapshot();
    expect(snap.rank).toBe('OATHBOUND');
    expect(snap.rewardMult).toBe(2.5);
    expect(COMBO_RANKS).toContain(snap.peakRank);

    combo.onDamaged(true);
    expect(combo.snapshot().score).toBeLessThan(snap.score);

    expect(evaluateParMedal(null, 300)).toBeNull();
    expect(evaluateParMedal(180, 300)).toBe('gold');
    expect(evaluateParMedal(270, 300)).toBe('silver');
    expect(evaluateParMedal(380, 300)).toBe('bronze');
    expect(evaluateParMedal(500, 300)).toBeNull();
    combo.step(10);
    expect(combo.snapshot().rank).toBe('D');
    expect(combo.snapshot().peakRank).toBe('OATHBOUND');

    const stars3 = evaluateMissionStars({ elapsedSec: 200, parSec: 260, falls: 0, peakRank: 'S' });
    expect(stars3.stars).toBe(3);
    const stars1 = evaluateMissionStars({ elapsedSec: 500, parSec: 260, falls: 5, peakRank: 'C' });
    expect(stars1.stars).toBe(1);

    // Sovereign Ascension Paragon scaling past Level 50
    const capXp = totalXpForLevel(MAX_CAMPAIGN_LEVEL);
    const ascProg = levelFromXp(capXp + ASCENSION_XP_STEP * 3 + 4500);
    expect(ascProg.level).toBe(MAX_CAMPAIGN_LEVEL);
    expect(ascProg.maxLevel).toBe(true);
    expect(ascProg.ascensionRank).toBe(3);
    expect(ascProg.ascensionIntoRank).toBe(4500);
    const basePwr = computeCampaignPower(MAX_CAMPAIGN_LEVEL, {}, {}, 1, 0);
    const ascPwr = computeCampaignPower(MAX_CAMPAIGN_LEVEL, {}, {}, 1, 5);
    expect(ascPwr.ascensionRank).toBe(5);
    expect(ascPwr.powerScore).toBeGreaterThan(basePwr.powerScore);
    expect(ascPwr.maxHpBonus).toBe(basePwr.maxHpBonus + 125);
    expect(ascPwr.shardBonus).toBeCloseTo(0.1, 4);
  });

  it('tracks Boss Rush PB separately from Full Chapter PB and awards Hero Mastery Rank 5/10 trophies once', () => {
    let save = defaultCampaignSave();
    const chId = CAMPAIGN_CHAPTERS[0]!.id;
    // Full Chapter clear sets bestTimeSec (210s) and leaves bestBossRushSec null
    const full = settleChapterVictory(save, {
      chapterId: chId,
      difficulty: 'story',
      elapsedSec: 210,
      falls: 0,
      kills: 20,
      peakComboRank: 'S',
      peakComboCount: 30,
      seed: 11,
      heroId: 'pyromancer',
    });
    save = full.save;
    expect(save.chapters[chId]!.bestTimeSec).toBe(210);
    expect(save.chapters[chId]!.bestBossRushSec).toBeNull();
    expect(full.outcome.newBossRushPb).toBe(false);

    // Boss Rush clear sets bestBossRushSec (38s) without corrupting full-chapter bestTimeSec (210s)
    const rush = settleChapterVictory(save, {
      chapterId: chId,
      difficulty: 'heroic',
      elapsedSec: 38,
      falls: 0,
      kills: 1,
      peakComboRank: 'SS',
      peakComboCount: 24,
      seed: 22,
      heroId: 'pyromancer',
      bossRush: true,
    });
    save = rush.save;
    expect(save.chapters[chId]!.bestTimeSec).toBe(210);
    expect(save.chapters[chId]!.bestBossRushSec).toBe(38);
    expect(rush.outcome.newBossRushPb).toBe(true);

    // Hero Mastery Rank 5 & 10 Trophy Milestone claiming + duplicate claim protection
    expect(HERO_MASTERY_MILESTONES).toHaveLength(2);
    save.heroMastery['pyromancer'] = { xp: 14000, clears: 12 };
    expect(heroMasteryOf(save, 'pyromancer').rank).toBe(10);
    expect(claimableHeroMasteryOf(save, ['pyromancer', 'warrior'])).toHaveLength(2);

    const chestsBefore = save.unopenedChests.length;
    const c5 = claimHeroMasteryMilestone(save, 'pyromancer', 5);
    expect(c5.claimed).toBe(true);
    save = c5.save;
    expect(save.unopenedChests.length).toBe(chestsBefore + 1);
    expect(claimHeroMasteryMilestone(save, 'pyromancer', 5).claimed).toBe(false);

    const c10 = claimHeroMasteryMilestone(save, 'pyromancer', 10);
    expect(c10.claimed).toBe(true);
    save = c10.save;
    expect(claimableHeroMasteryOf(save, ['pyromancer'])).toHaveLength(0);

    const rt = cleanCampaignSave(JSON.parse(JSON.stringify(save)));
    expect(rt.chapters[chId]!.bestBossRushSec).toBe(38);
    expect(rt.claimedMasteryMilestones).toEqual(['pyromancer:5', 'pyromancer:10']);

    // Hearth Forge Relic Rarity Ascension (Common -> Uncommon -> Rare -> Epic -> Legendary -> Mythic)
    save.shards = 10000;
    save.ore = 2000;
    save.seals = 50;
    const starter = save.inventory[0]!;
    expect(starter.rarity).toBe('common');
    const scoreBefore = relicScoreOf(starter);
    const costCommon = ascendRelicCost(starter);
    expect(costCommon).not.toBeNull();
    let asc = ascendRelicRarity(save, starter.uid);
    expect(asc.ok).toBe(true);
    expect(asc.newRarity).toBe('uncommon');
    save = asc.save;
    for (const want of ['rare', 'epic', 'legendary', 'mythic'] as const) {
      asc = ascendRelicRarity(save, starter.uid);
      expect(asc.ok).toBe(true);
      expect(asc.newRarity).toBe(want);
      save = asc.save;
    }
    const mythicStarter = save.inventory.find((i) => i.uid === starter.uid)!;
    expect(mythicStarter.rarity).toBe('mythic');
    expect(relicScoreOf(mythicStarter)).toBeGreaterThan(scoreBefore);
    expect(ascendRelicCost(mythicStarter)).toBeNull();
    expect(ascendRelicRarity(save, starter.uid).ok).toBe(false);

    // Daily Rotating Sovereign Pact Contract consecutive streak escalation (Streak 3 -> MYTHIC Bonus Reliquary!)
    let streakSave = defaultCampaignSave();
    for (const c of CAMPAIGN_CHAPTERS) streakSave.chapters[c.id]!.unlocked = true;
    const baseDay = 20500;
    for (let d = 0; d < 3; d++) {
      const dayIdx = baseDay + d;
      const pact = dailyPactContractForDay(dayIdx, CAMPAIGN_CHAPTERS.length);
      const targetCh = CAMPAIGN_CHAPTERS[pact.chapterIndex - 1]!;
      const res = settleChapterVictory(streakSave, {
        chapterId: targetCh.id,
        difficulty: 'story',
        elapsedSec: 180,
        falls: 0,
        kills: 15,
        peakComboRank: 'S',
        peakComboCount: 20,
        seed: 500 + d,
        dayIndex: dayIdx,
      });
      streakSave = res.save;
      expect(res.outcome.dailyContractCompleted).toBe(true);
      expect(res.outcome.contractStreakAfter).toBe(d + 1);
    }
    expect(streakSave.contractStreak).toBe(3);
    expect(streakSave.unopenedChests[streakSave.unopenedChests.length - 1]?.tier).toBe('mythic');
    const rtStreak = cleanCampaignSave(JSON.parse(JSON.stringify(streakSave)));
    expect(rtStreak.contractStreak).toBe(3);

    // Sovereign Weekly Vault (3 / 6 / 10 weekly clears, Mythic+ tier upgrades, claim scaling & Monday rollover)
    let vSave = defaultCampaignSave();
    vSave.mythicKeyUnlocked = 12;
    vSave.selectedMythicKey = 10;
    const wkDay = 20510;
    const wk = vaultWeekForDay(wkDay);
    for (let run = 1; run <= 6; run++) {
      const res = settleChapterVictory(vSave, {
        chapterId: 'ch01_vowbridge_span',
        difficulty: run === 1 ? 'mythic' : 'story',
        elapsedSec: 120,
        falls: 0,
        kills: 15,
        peakComboRank: 'S',
        peakComboCount: 20,
        seed: 900 + run,
        dayIndex: wkDay,
      });
      vSave = res.save;
      if (run === 3 || run === 6) expect(res.outcome.weeklyVaultSealReady).toBe(true);
    }
    const vView = weeklyVaultOf(vSave, wk);
    expect(vView.runs).toBe(6);
    expect(vView.bestKey).toBe(10);
    expect(vView.keyBonusPct).toBe(100);
    expect(vView.readyCount).toBe(2);
    // Seal I upgraded Gilded -> Sovereign (M+5+), Seal II upgraded Sovereign -> Mythic (M+10+)
    expect(vView.seals[0]!.effectiveTier).toBe('sovereign');
    expect(vView.seals[0]!.upgraded).toBe(true);
    expect(vView.seals[1]!.effectiveTier).toBe('mythic');
    expect(vView.seals[1]!.upgraded).toBe(true);
    expect(claimableWeeklyVaultCount(vSave, wk)).toBe(2);

    const shardsPre = vSave.shards;
    const chestsPre = vSave.unopenedChests.length;
    const cVault = claimWeeklyVaultSeal(vSave, 1, wk);
    expect(cVault.claimed).toBe(true);
    expect(cVault.tier).toBe('mythic');
    vSave = cVault.save;
    expect(vSave.shards).toBe(shardsPre + 1500);
    expect(vSave.unopenedChests.length).toBe(chestsPre + 1);
    expect(vSave.unopenedChests[vSave.unopenedChests.length - 1]?.tier).toBe('mythic');
    expect(claimWeeklyVaultSeal(vSave, 1, wk).claimed).toBe(false);
    const rtVault = cleanCampaignSave(JSON.parse(JSON.stringify(vSave)));
    expect(rtVault.weeklyVaultRuns).toBe(6);
    expect(rtVault.weeklyVaultBestKey).toBe(10);
    expect(rtVault.claimedVaultSeals).toEqual([1]);
    const nextWkView = weeklyVaultOf(rtVault, wk + 1);
    expect(nextWkView.runs).toBe(0);
    expect(nextWkView.readyCount).toBe(0);

    // Aggregate All-12 Boss Rush Speedrun Split summary
    let rushSave = defaultCampaignSave();
    expect(bossRushSummaryOf(rushSave)).toEqual({ rushedCount: 0, totalChapters: 12, totalSec: 0, allComplete: false });
    for (let i = 0; i < CAMPAIGN_CHAPTERS.length; i++) {
      rushSave.chapters[CAMPAIGN_CHAPTERS[i]!.id]!.bestBossRushSec = 35 + i;
    }
    const rushSum = bossRushSummaryOf(rushSave);
    expect(rushSum.rushedCount).toBe(12);
    expect(rushSum.allComplete).toBe(true);
    expect(rushSum.totalSec).toBe(12 * 35 + (11 * 12) / 2);

    // Hearth Forge Runic Inscriptions (etching, stat scaling, preservation across Ascension & JSON round-trip)
    let rSave = defaultCampaignSave();
    rSave.shards = 2500;
    rSave.ore = 400;
    rSave.seals = 20;
    const targetUid = rSave.inventory[0]!.uid;
    const pwrPre = powerProfileOf(rSave).powerScore;
    const etched = inscribeRelicRune(rSave, targetUid, 'sunfire');
    expect(etched.ok).toBe(true);
    rSave = etched.save;
    expect(rSave.shards).toBe(2500 - INSCRIBE_RELIC_COST.shards);
    expect(rSave.inventory[0]!.inscription).toBe('sunfire');
    expect(powerProfileOf(rSave).powerScore).toBeGreaterThan(pwrPre);
    // Re-etching identical rune rejected cleanly
    expect(inscribeRelicRune(rSave, targetUid, 'sunfire').ok).toBe(false);
    // Ascending rarity preserves etched Rune cleanly!
    const ascEtched = ascendRelicRarity(rSave, targetUid);
    expect(ascEtched.ok).toBe(true);
    expect(ascEtched.save.inventory[0]!.inscription).toBe('sunfire');
    const rtRune = cleanCampaignSave(JSON.parse(JSON.stringify(ascEtched.save)));
    expect(rtRune.inventory[0]!.inscription).toBe('sunfire');
    expect(Object.keys(RELIC_INSCRIPTIONS)).toHaveLength(6);

    // 1-Click Oath Constellation Archetype Presets across low-level & Lv 50 saves
    expect(TALENT_PRESETS).toHaveLength(3);
    expect(buildTalentPresetRanks(1, 'pyreSlayer')).toEqual({});
    const lv6Flame = buildTalentPresetRanks(6, 'pyreSlayer');
    // Unlocks Flame Capstone Star fast at Lv 6 (5 points -> 1/1/1/1 down Flame + 2nd rank in Emberstrike)
    expect(lv6Flame.sovereignSlayer).toBe(1);
    expect(lv6Flame.emberstrike).toBe(2);
    const lv50Save = defaultCampaignSave();
    lv50Save.xp = totalXpForLevel(50);
    const appliedBastion = applyTalentPreset(lv50Save, 'bastionImmortal');
    expect(appliedBastion.spent).toBe(36);
    expect(appliedBastion.save.talents.unbrokenVow).toBe(3);
    expect(powerProfileOf(appliedBastion.save).cheatDeathHpRatio).toBeGreaterThan(0.5);
    const appliedTempest = applyTalentPreset(appliedBastion.save, 'tempestWeaver');
    expect(appliedTempest.spent).toBe(36);
    expect(appliedTempest.save.talents.ultimateAscendancy).toBe(3);
  });
});
