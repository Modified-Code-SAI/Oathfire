import { describe, expect, it } from 'vitest';
import { CampaignStore } from './store';

const makeMemKeeper = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
};

describe('CampaignStore QoL, Badges, Auto-Equip & Batch Salvage', () => {
  it('computes live Campaign & Forge tab badges, auto-equips best gear, and safely salvages unequipped Commons', () => {
    const keeper = makeMemKeeper();
    const store = new CampaignStore(keeper);

    // Fresh save starts with 1 welcome chest -> campaign badge = 1
    expect(store.badgeCounts().campaign).toBe(1);
    expect(store.badgeCounts().forge).toBe(0);

    // Unseal starter chest -> grants new relics; grant level-up XP -> +1 Oath Talent point
    const chestId = store.get().unopenedChests[0]!.id;
    const opened = store.openChest(chestId);
    expect(opened).not.toBeNull();
    store.awardFieldDrop(0, 0, 260); // Lv 2 -> +1 unspent talent point

    const badges = store.badgeCounts();
    expect(badges.forge).toBeGreaterThanOrEqual(1);

    // Auto-equip equips best across all slots without losing items
    const upgraded = store.autoEquipBest();
    expect(upgraded).toBeGreaterThanOrEqual(1);

    // Completing a bounty increments Campaign badge until claimed
    store.recordBounty('sealsBroken', 4);
    expect(store.badgeCounts().campaign).toBeGreaterThanOrEqual(1);
    const claim = store.claimBounty('bty_seals_4');
    expect(claim.claimed).toBe(true);

    // Batch salvage never deletes equipped relics
    const equippedBefore = { ...store.get().equipped };
    const salv = store.salvageLowRarity('common');
    expect(salv.count).toBeGreaterThanOrEqual(0);
    for (const uid of Object.values(equippedBefore)) {
      if (!uid) continue;
      expect(store.get().inventory.some((i) => i.uid === uid)).toBe(true);
    }
  });

  it('claims all ready Bounties & Star Milestones in one stroke and isolates saves per account UID', () => {
    const keeper = makeMemKeeper();
    const store = new CampaignStore(keeper);

    // Earn 3 stars on Ch 1 (unlocks 3★ Star Milestone) + complete a bounty
    store.settleVictory({
      chapterId: 'ch01_vowbridge_span',
      difficulty: 'story',
      elapsedSec: 120,
      falls: 0,
      kills: 20,
      peakComboRank: 'S',
      peakComboCount: 15,
      seed: 42,
    });
    store.recordBounty('sealsBroken', 4);
    const swept = store.claimAllReady();
    expect(swept.bounties).toBeGreaterThanOrEqual(1);
    expect(swept.milestones).toBeGreaterThanOrEqual(1);

    // Switching to a fresh account UID adopts guest progress cleanly without overwriting guest slot
    const guestXp = store.get().xp;
    store.setAccount('player-uid-123');
    expect(store.get().xp).toBe(guestXp);
    store.awardFieldDrop(500, 50, 1000);
    const accountXp = store.get().xp;
    expect(accountXp).toBeGreaterThan(guestXp);

    // Signing out restores original guest slot intact
    store.setAccount(null);
    expect(store.get().xp).toBe(guestXp);

    // Signing back in restores the account's separate higher-XP save
    store.setAccount('player-uid-123');
    expect(store.get().xp).toBe(accountXp);

    // Export / Import JSON round-trips cleanly and rejects corrupted input
    const backup = store.exportJson();
    expect(store.importJson('not valid json')).toBe(false);
    expect(store.importJson('{}')).toBe(false);
    const freshStore = new CampaignStore(makeMemKeeper());
    expect(freshStore.importJson(backup)).toBe(true);
    expect(freshStore.get().xp).toBe(accountXp);
  });
});
