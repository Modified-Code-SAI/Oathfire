// Browser-persisted Campaign progression store wrapping pure deterministic `src/sim/campaign`.

import {
  BOUNTY_BY_ID,
  type BossRushSummary,
  type BountyMetric,
  CAMPAIGN_CHAPTERS,
  type CampaignDifficulty,
  type CampaignPowerProfile,
  type CampaignSave,
  type ChapterClearOutcome,
  type ChestOpenResult,
  type ChestTier,
  type HeroMasteryView,
  type LevelProgress,
  MAX_MYTHIC_KEY,
  type OathDeedStatus,
  type PendingChest,
  RELIC_SLOTS,
  type RelicInscriptionId,
  type RelicSetId,
  STAR_MILESTONES,
  type TalentId,
  type TalentPresetId,
  type WeeklyVaultView,
  applyBuildLoadout,
  applyTalentPreset,
  ascendRelicRarity,
  bestRelicInSlot,
  bossRushSummaryOf,
  claimHeroMasteryMilestone,
  claimOathBounty,
  claimOathDeed,
  claimStarMilestone,
  claimWeeklyVaultSeal,
  claimableHeroMasteryOf,
  claimableWeeklyVaultCount,
  cleanCampaignSave,
  clearBuildLoadout,
  craftChestAtForge,
  dailyPactContractForDay,
  defaultCampaignSave,
  equipRelic,
  evaluateOathDeeds,
  heroMasteryOf,
  inscribeRelicRune,
  investTalent,
  levelFromXp,
  mythicRatingOf,
  powerProfileOf,
  rarityIndex,
  recordBountyProgress,
  reforgeRelicOrder,
  respecTalents,
  sagaCompletionOf,
  salvageRelicItem,
  saveBuildLoadout,
  settleChapterVictory,
  spentTalentPoints,
  temperRelic,
  temperRelicMax,
  toggleRelicLock,
  totalCampaignStars,
  totalTalentPointsForLevel,
  unsealPendingChest,
  weeklyVaultOf,
} from '../../sim/campaign';
import type { ComboRank } from '../../sim/campaign/combo';

export interface CampaignKeeper {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'oathfire.campaign.v1';

const storageKeyFor = (uid: string | null): string => (uid ? `${STORAGE_KEY}@${uid}` : STORAGE_KEY);

export class CampaignStore {
  private storageKey: string;
  private state: CampaignSave;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly keeper: CampaignKeeper | null, initialUid: string | null = null) {
    this.storageKey = storageKeyFor(initialUid);
    this.state = this.load(this.storageKey);
  }

  private load(key: string): CampaignSave {
    try {
      const raw = this.keeper?.getItem(key);
      if (!raw) return defaultCampaignSave();
      return cleanCampaignSave(JSON.parse(raw));
    } catch {
      return defaultCampaignSave();
    }
  }

  /**
   * Switches active campaign storage scope when signing in/out of an account.
   * On first sign-in with an empty account slot, seamlessly adopts any earned guest campaign progress.
   */
  setAccount(uid: string | null): void {
    const nextKey = storageKeyFor(uid);
    if (nextKey === this.storageKey) return;
    const prevState = this.state;
    this.storageKey = nextKey;
    const existingRaw = this.keeper?.getItem(nextKey) ?? null;
    if (existingRaw) {
      this.state = this.load(nextKey);
      for (const fn of this.listeners) fn();
      return;
    }
    // If signing into a fresh account while guest had progress, carry guest progress into the account slot cleanly.
    if (uid && (prevState.xp > 0 || prevState.bossesSlain > 0 || totalCampaignStars(prevState) > 0)) {
      this.commit(cleanCampaignSave(prevState));
    } else {
      this.state = defaultCampaignSave();
      for (const fn of this.listeners) fn();
    }
  }

  private commit(next: CampaignSave): void {
    this.state = next;
    try {
      this.keeper?.setItem(this.storageKey, JSON.stringify(next));
    } catch {
      // Storage unavailable (private tab); keep live in memory.
    }
    for (const fn of this.listeners) fn();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get(): CampaignSave {
    return this.state;
  }

  level(): LevelProgress {
    return levelFromXp(this.state.xp);
  }

  power(heroId?: string): CampaignPowerProfile {
    return powerProfileOf(this.state, heroId);
  }

  stars(): number {
    return totalCampaignStars(this.state);
  }

  saga() {
    return sagaCompletionOf(this.state);
  }

  mythicRating() {
    return mythicRatingOf(this.state);
  }

  dailyContract(dayIndex = Math.floor(Date.now() / 86_400_000)) {
    const unlockedCount = Math.max(1, CAMPAIGN_CHAPTERS.filter((c) => this.state.chapters[c.id]?.unlocked).length);
    const contract = dailyPactContractForDay(dayIndex, unlockedCount);
    const chapter = CAMPAIGN_CHAPTERS[contract.chapterIndex - 1] ?? CAMPAIGN_CHAPTERS[0]!;
    const completed = this.state.lastContractDay >= dayIndex;
    const activeStreak =
      completed || (this.state.lastContractDay > 0 && dayIndex === this.state.lastContractDay + 1)
        ? this.state.contractStreak
        : 0;
    const nextStreakIfCleared = completed ? activeStreak : activeStreak + 1;
    const effectiveChestTier = nextStreakIfCleared >= 3 ? 'mythic' : contract.bonusChestTier;
    return {
      contract,
      chapter,
      completed,
      streak: activeStreak,
      nextStreakIfCleared,
      effectiveChestTier,
    };
  }

  heroMastery(heroId: string): HeroMasteryView {
    return heroMasteryOf(this.state, heroId);
  }

  hasProgress(): boolean {
    return this.state.xp > 0 || this.state.bossesSlain > 0 || this.stars() > 0;
  }

  /** Serializes the player's current Campaign Save into portable backup JSON. */
  exportJson(): string {
    return JSON.stringify(this.state, null, 2);
  }

  /** Safely imports & sanitizes a backed-up Campaign Save JSON string (returns false if invalid). */
  importJson(raw: string): boolean {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.xp !== 'number' || typeof obj.shards !== 'number') return false;
      const cleaned = cleanCampaignSave(parsed);
      this.commit(cleaned);
      return true;
    } catch {
      return false;
    }
  }

  selectChapter(chapterId: string, difficulty?: CampaignDifficulty, mythicKey?: number): void {
    const next = cleanCampaignSave(this.state);
    if (next.chapters[chapterId]) next.lastChapterId = chapterId;
    if (difficulty) next.lastDifficulty = difficulty;
    if (mythicKey !== undefined) {
      next.selectedMythicKey = Math.max(0, Math.min(Math.min(MAX_MYTHIC_KEY, next.mythicKeyUnlocked), Math.floor(mythicKey)));
    }
    this.commit(next);
  }

  recordBounty(metric: BountyMetric, delta = 1): string[] {
    const { save, newlyCompleted } = recordBountyProgress(this.state, metric, delta);
    if (save !== this.state) this.commit(save);
    return newlyCompleted;
  }

  claimBounty(templateId: string): { claimed: boolean; leveledUp: boolean; newLevel: number } {
    const res = claimOathBounty(this.state, templateId);
    if (res.claimed) this.commit(res.save);
    return { claimed: res.claimed, leveledUp: res.leveledUp, newLevel: res.newLevel };
  }

  settleVictory(opts: {
    chapterId: string;
    difficulty: CampaignDifficulty;
    elapsedSec: number;
    falls: number;
    kills: number;
    peakComboRank: ComboRank;
    peakComboCount: number;
    seed?: number;
    heroId?: string;
    bossRush?: boolean;
  }): ChapterClearOutcome {
    const seed = opts.seed ?? ((Date.now() ^ (this.state.nextUid * 7919)) >>> 0);
    const dayIndex = Math.floor(Date.now() / 86_400_000);
    const { save, outcome } = settleChapterVictory(this.state, { ...opts, seed, dayIndex });
    this.commit(save);
    return outcome;
  }

  /** Grants mid-battle 3D loot drops (Ember Shards, Sunfire Ore, small XP) immediately. */
  awardFieldDrop(
    shards: number,
    ore: number,
    xp = 0,
  ): { leveledUp: boolean; newLevel: number; ascended: boolean; ascensionRank: number } {
    const before = levelFromXp(this.state.xp);
    const next = cleanCampaignSave(this.state);
    next.shards += Math.max(0, Math.floor(shards));
    next.ore += Math.max(0, Math.floor(ore));
    next.xp += Math.max(0, Math.floor(xp));
    const after = levelFromXp(next.xp);
    this.commit(next);
    return {
      leveledUp: after.level > before.level,
      newLevel: after.level,
      ascended: after.ascensionRank > before.ascensionRank,
      ascensionRank: after.ascensionRank,
    };
  }

  openChest(chestId: string): ChestOpenResult | null {
    const { save, result } = unsealPendingChest(this.state, chestId);
    if (result) this.commit(save);
    return result;
  }

  invest(id: TalentId): boolean {
    const before = this.state.talents[id] ?? 0;
    const next = investTalent(this.state, id);
    if ((next.talents[id] ?? 0) > before) {
      this.commit(next);
      return true;
    }
    return false;
  }

  respec(): void {
    this.commit(respecTalents(this.state));
  }

  applyTalentPreset(presetId: TalentPresetId): number {
    const res = applyTalentPreset(this.state, presetId);
    if (res.spent > 0) this.commit(res.save);
    return res.spent;
  }

  saveLoadout(slotIndex: number, customName?: string): void {
    this.commit(saveBuildLoadout(this.state, slotIndex, customName));
  }

  applyLoadout(slotIndex: number): boolean {
    const res = applyBuildLoadout(this.state, slotIndex);
    if (res.applied) this.commit(res.save);
    return res.applied;
  }

  clearLoadout(slotIndex: number): void {
    this.commit(clearBuildLoadout(this.state, slotIndex));
  }

  equip(uid: string): void {
    this.commit(equipRelic(this.state, uid));
  }

  temper(uid: string): boolean {
    const { save, ok } = temperRelic(this.state, uid);
    if (ok) {
      const { save: withBounty } = recordBountyProgress(save, 'relicsTempered', 1);
      this.commit(withBounty);
    }
    return ok;
  }

  temperMax(uid: string): { steps: number; newLevel: number } {
    const { save, steps, newLevel } = temperRelicMax(this.state, uid);
    if (steps > 0) {
      const { save: withBounty } = recordBountyProgress(save, 'relicsTempered', steps);
      this.commit(withBounty);
    }
    return { steps, newLevel };
  }

  reforgeOrder(uid: string, targetSetId: RelicSetId): boolean {
    const { save, ok } = reforgeRelicOrder(this.state, uid, targetSetId);
    if (ok) {
      const { save: withBounty } = recordBountyProgress(save, 'relicsTempered', 1);
      this.commit(withBounty);
    }
    return ok;
  }

  inscribeRune(uid: string, runeId: RelicInscriptionId): boolean {
    const { save, ok } = inscribeRelicRune(this.state, uid, runeId);
    if (ok) {
      const { save: withBounty } = recordBountyProgress(save, 'relicsTempered', 1);
      this.commit(withBounty);
    }
    return ok;
  }

  ascendRelic(uid: string): boolean {
    const { save, ok } = ascendRelicRarity(this.state, uid);
    if (ok) {
      const { save: withBounty } = recordBountyProgress(save, 'relicsTempered', 1);
      this.commit(withBounty);
    }
    return ok;
  }

  toggleLock(uid: string): boolean {
    const { save, locked } = toggleRelicLock(this.state, uid);
    if (save !== this.state) this.commit(save);
    return locked;
  }

  salvage(uid: string): { shards: number; ore: number } {
    const { save, shards, ore } = salvageRelicItem(this.state, uid);
    if (shards > 0 || ore > 0) this.commit(save);
    return { shards, ore };
  }

  craftChest(tier: ChestTier): PendingChest | null {
    const { save, chest } = craftChestAtForge(this.state, tier, (Date.now() >>> 0) || 17);
    if (chest) this.commit(save);
    return chest;
  }

  claimMilestone(id: string): boolean {
    const { save, claimed } = claimStarMilestone(this.state, id);
    if (claimed) this.commit(save);
    return claimed;
  }

  weeklyVault(): WeeklyVaultView {
    return weeklyVaultOf(this.state);
  }

  bossRushSummary(): BossRushSummary {
    return bossRushSummaryOf(this.state);
  }

  claimWeeklyVault(sealIndex: number): boolean {
    const { save, claimed } = claimWeeklyVaultSeal(this.state, sealIndex);
    if (claimed) this.commit(save);
    return claimed;
  }

  deeds(): OathDeedStatus[] {
    return evaluateOathDeeds(this.state);
  }

  claimDeed(id: string): boolean {
    const { save, claimed } = claimOathDeed(this.state, id);
    if (claimed) this.commit(save);
    return claimed;
  }

  claimHeroMastery(heroId: string, rankRequired: 5 | 10): boolean {
    const { save, claimed } = claimHeroMasteryMilestone(this.state, heroId, rankRequired);
    if (claimed) this.commit(save);
    return claimed;
  }

  claimAllHeroMastery(heroIds: readonly string[]): number {
    let cur = this.state;
    let count = 0;
    for (const item of claimableHeroMasteryOf(cur, heroIds)) {
      const res = claimHeroMasteryMilestone(cur, item.heroId, item.milestone.rankRequired);
      if (res.claimed) {
        cur = res.save;
        count++;
      }
    }
    if (count > 0) this.commit(cur);
    return count;
  }

  /** Claims every ready Oath Deed triumph in one dopamine sweep. */
  claimAllDeeds(): number {
    let cur = this.state;
    let count = 0;
    for (const d of evaluateOathDeeds(cur)) {
      if (!d.ready) continue;
      const res = claimOathDeed(cur, d.def.id);
      if (res.claimed) {
        cur = res.save;
        count++;
      }
    }
    if (count > 0) this.commit(cur);
    return count;
  }

  /** Claims every ready Oath Bounty, Star Milestone, and Weekly Vault Seal in a single dopamine sweep. */
  claimAllReady(): { bounties: number; milestones: number; vaultSeals: number; leveledUp: boolean; newLevel: number } {
    let cur = this.state;
    const beforeLv = levelFromXp(cur.xp).level;
    let bounties = 0;
    let milestones = 0;
    let vaultSeals = 0;

    for (const b of [...cur.bounties]) {
      const tpl = BOUNTY_BY_ID[b.templateId];
      if (tpl && !b.claimed && b.progress >= tpl.target) {
        const res = claimOathBounty(cur, b.templateId);
        if (res.claimed) {
          cur = res.save;
          bounties++;
        }
      }
    }

    const stars = totalCampaignStars(cur);
    for (const ms of STAR_MILESTONES) {
      if (stars >= ms.starsRequired && !cur.claimedMilestones.includes(ms.id)) {
        const res = claimStarMilestone(cur, ms.id);
        if (res.claimed) {
          cur = res.save;
          milestones++;
        }
      }
    }

    const vault = weeklyVaultOf(cur);
    for (const seal of vault.seals) {
      if (seal.ready) {
        const res = claimWeeklyVaultSeal(cur, seal.def.index, vault.week);
        if (res.claimed) {
          cur = res.save;
          vaultSeals++;
        }
      }
    }

    if (bounties > 0 || milestones > 0 || vaultSeals > 0) this.commit(cur);
    const afterLv = levelFromXp(cur.xp).level;
    return { bounties, milestones, vaultSeals, leveledUp: afterLv > beforeLv, newLevel: afterLv };
  }

  /** Equips the strongest Relic across all 5 gear slots in a single click; returns number of slots upgraded. */
  autoEquipBest(): number {
    let cur = this.state;
    let upgraded = 0;
    for (const slot of RELIC_SLOTS) {
      const best = bestRelicInSlot(cur, slot);
      if (best && cur.equipped[slot] !== best.uid) {
        cur = equipRelic(cur, best.uid);
        upgraded++;
      }
    }
    if (upgraded > 0) this.commit(cur);
    return upgraded;
  }

  /** Melts all unequipped, unlocked relics at or below `maxRarity` into Ember Shards & Sunfire Ore in one stroke. */
  salvageLowRarity(maxRarity: 'common' | 'uncommon' | 'rare' = 'common'): { count: number; shards: number; ore: number } {
    const cap = rarityIndex(maxRarity);
    const equippedIds = new Set(Object.values(this.state.equipped).filter(Boolean));
    const targets = this.state.inventory.filter(
      (item) => !equippedIds.has(item.uid) && !item.locked && rarityIndex(item.rarity) <= cap,
    );
    let cur = this.state;
    let totalShards = 0;
    let totalOre = 0;
    let count = 0;
    for (const item of targets) {
      const res = salvageRelicItem(cur, item.uid);
      if (res.shards > 0 || res.ore > 0) {
        cur = res.save;
        totalShards += res.shards;
        totalOre += res.ore;
        count++;
      }
    }
    if (count > 0) this.commit(cur);
    return { count, shards: totalShards, ore: totalOre };
  }

  /** Computes actionable notification badge counts for the top Campaign & Forge nav tabs. */
  badgeCounts(): { campaign: number; forge: number } {
    const s = this.state;
    const stars = totalCampaignStars(s);
    const readyBounties = s.bounties.filter((b) => {
      const t = BOUNTY_BY_ID[b.templateId];
      return t !== undefined && !b.claimed && b.progress >= t.target;
    }).length;
    const readyMilestones = STAR_MILESTONES.filter(
      (ms) => stars >= ms.starsRequired && !s.claimedMilestones.includes(ms.id),
    ).length;
    const readyVault = claimableWeeklyVaultCount(s);
    const campaign = s.unopenedChests.length + readyBounties + readyMilestones + readyVault;

    const lv = levelFromXp(s.xp).level;
    const freeTalents = Math.max(0, totalTalentPointsForLevel(lv) - spentTalentPoints(s.talents));
    let betterGear = 0;
    for (const slot of RELIC_SLOTS) {
      const best = bestRelicInSlot(s, slot);
      if (!best) continue;
      const curUid = s.equipped[slot];
      if (!curUid) {
        betterGear++;
        continue;
      }
      const curItem = s.inventory.find((i) => i.uid === curUid);
      if (curItem && rarityIndex(best.rarity) > rarityIndex(curItem.rarity)) betterGear++;
    }
    const readyDeeds = evaluateOathDeeds(s).filter((d) => d.ready).length;
    const readyMastery = claimableHeroMasteryOf(s, Object.keys(s.heroMastery)).length;
    return { campaign, forge: freeTalents + betterGear + readyDeeds + readyMastery };
  }
}
