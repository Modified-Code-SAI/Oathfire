// Browser-persisted Campaign progression store wrapping pure deterministic `src/sim/campaign`.

import {
  BOUNTY_BY_ID,
  type BountyMetric,
  type CampaignDifficulty,
  type CampaignPowerProfile,
  type CampaignSave,
  type ChapterClearOutcome,
  type ChestOpenResult,
  type ChestTier,
  type LevelProgress,
  MAX_MYTHIC_KEY,
  type PendingChest,
  RELIC_SLOTS,
  STAR_MILESTONES,
  type TalentId,
  bestRelicInSlot,
  claimOathBounty,
  claimStarMilestone,
  cleanCampaignSave,
  craftChestAtForge,
  defaultCampaignSave,
  equipRelic,
  investTalent,
  levelFromXp,
  powerProfileOf,
  rarityIndex,
  recordBountyProgress,
  respecTalents,
  salvageRelicItem,
  settleChapterVictory,
  spentTalentPoints,
  temperRelic,
  totalCampaignStars,
  totalTalentPointsForLevel,
  unsealPendingChest,
} from '../../sim/campaign';
import type { ComboRank } from '../../sim/campaign/combo';

export interface CampaignKeeper {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'oathfire.campaign.v1';

export class CampaignStore {
  private state: CampaignSave;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly keeper: CampaignKeeper | null) {
    this.state = this.load();
  }

  private load(): CampaignSave {
    try {
      const raw = this.keeper?.getItem(STORAGE_KEY);
      if (!raw) return defaultCampaignSave();
      return cleanCampaignSave(JSON.parse(raw));
    } catch {
      return defaultCampaignSave();
    }
  }

  private commit(next: CampaignSave): void {
    this.state = next;
    try {
      this.keeper?.setItem(STORAGE_KEY, JSON.stringify(next));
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

  power(): CampaignPowerProfile {
    return powerProfileOf(this.state);
  }

  stars(): number {
    return totalCampaignStars(this.state);
  }

  hasProgress(): boolean {
    return this.state.xp > 0 || this.state.bossesSlain > 0 || this.stars() > 0;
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
  }): ChapterClearOutcome {
    const seed = opts.seed ?? ((Date.now() ^ (this.state.nextUid * 7919)) >>> 0);
    const { save, outcome } = settleChapterVictory(this.state, { ...opts, seed });
    this.commit(save);
    return outcome;
  }

  /** Grants mid-battle 3D loot drops (Ember Shards, Sunfire Ore, small XP) immediately. */
  awardFieldDrop(shards: number, ore: number, xp = 0): { leveledUp: boolean; newLevel: number } {
    const beforeLv = levelFromXp(this.state.xp).level;
    const next = cleanCampaignSave(this.state);
    next.shards += Math.max(0, Math.floor(shards));
    next.ore += Math.max(0, Math.floor(ore));
    next.xp += Math.max(0, Math.floor(xp));
    const afterLv = levelFromXp(next.xp).level;
    this.commit(next);
    return { leveledUp: afterLv > beforeLv, newLevel: afterLv };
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

  /** Melts all unequipped Common (and optionally Uncommon) relics into Ember Shards & Sunfire Ore in one stroke. */
  salvageLowRarity(maxRarity: 'common' | 'uncommon' = 'common'): { count: number; shards: number; ore: number } {
    const cap = rarityIndex(maxRarity);
    const equippedIds = new Set(Object.values(this.state.equipped).filter(Boolean));
    const targets = this.state.inventory.filter((item) => !equippedIds.has(item.uid) && rarityIndex(item.rarity) <= cap);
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
    const campaign = s.unopenedChests.length + readyBounties + readyMilestones;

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
    return { campaign, forge: freeTalents + betterGear };
  }
}
