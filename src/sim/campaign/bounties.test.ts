import { describe, expect, it } from 'vitest';
import {
  ACTIVE_BOUNTY_COUNT,
  BOUNTY_BY_ID,
  MAX_MYTHIC_KEY,
  claimOathBounty,
  cleanCampaignSave,
  defaultCampaignSave,
  mythicEscalationFor,
  recordBountyProgress,
  settleChapterVictory,
} from './index';

describe('Oath Bounties & Endless Mythic+ Escalation (+1..+20)', () => {
  it('scales Mythic+ keys monotonically with 1-2 deterministic Sovereign Affixes', () => {
    const base = mythicEscalationFor(0, 1);
    expect(base.hpMult).toBe(1);
    expect(base.affixes.length).toBe(0);

    const k1 = mythicEscalationFor(1, 1);
    const k5 = mythicEscalationFor(5, 1);
    const k20 = mythicEscalationFor(MAX_MYTHIC_KEY, 1);

    expect(k1.affixes.length).toBe(1);
    expect(k5.affixes.length).toBeGreaterThanOrEqual(1);
    expect(k20.hpMult).toBeGreaterThan(k5.hpMult);
    expect(k20.rewardMult).toBeGreaterThan(k5.rewardMult);
    expect(k5.hpMult).toBeGreaterThan(k1.hpMult);
  });

  it('tracks bounty progress, awards currencies/reliquaries on claim, rotates in a fresh bounty, and unlocks next Mythic key', () => {
    let save = defaultCampaignSave();
    expect(save.bounties.length).toBe(ACTIVE_BOUNTY_COUNT);

    // First default bounty is bty_seals_4 (target 4)
    const firstId = save.bounties[0]!.templateId;
    const tpl = BOUNTY_BY_ID[firstId]!;
    const prog = recordBountyProgress(save, tpl.metric, tpl.target);
    expect(prog.newlyCompleted).toContain(tpl.title);
    save = prog.save;

    const beforeShards = save.shards;
    const claimed = claimOathBounty(save, firstId);
    expect(claimed.claimed).toBe(true);
    expect(claimed.save.shards).toBe(beforeShards + tpl.shards);
    expect(claimed.save.bountiesCompleted).toBe(1);
    expect(claimed.save.bounties[0]!.templateId).not.toBe(firstId);

    // Clearing Mythic +1 unlocks Mythic +2
    claimed.save.selectedMythicKey = 1;
    const cleared = settleChapterVictory(claimed.save, {
      chapterId: 'ch01_vowbridge_span',
      difficulty: 'mythic',
      elapsedSec: 180,
      falls: 0,
      kills: 15,
      peakComboRank: 'S',
      peakComboCount: 16,
      seed: 42,
    });
    expect(cleared.save.mythicKeyUnlocked).toBe(2);

    // Roundtrip sanitization preserves bounties and Mythic key unlock
    const round = cleanCampaignSave(JSON.parse(JSON.stringify(cleared.save)));
    expect(round.mythicKeyUnlocked).toBe(2);
    expect(round.bountiesCompleted).toBe(1);
    expect(round.bounties.length).toBe(ACTIVE_BOUNTY_COUNT);
  });
});
