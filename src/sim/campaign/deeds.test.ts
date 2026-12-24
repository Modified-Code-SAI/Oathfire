import { describe, expect, it } from 'vitest';
import {
  OATH_DEEDS,
  claimOathDeed,
  cleanCampaignSave,
  defaultCampaignSave,
  evaluateOathDeeds,
  settleChapterVictory,
} from './index';

describe('Oath Deeds & Campaign Triumphs', () => {
  it('defines 17 unique deeds, unlocks them deterministically from save progress, and awards bounded payouts once', () => {
    expect(OATH_DEEDS).toHaveLength(17);
    const ids = new Set(OATH_DEEDS.map((d) => d.id));
    expect(ids.size).toBe(17);

    let save = defaultCampaignSave();
    expect(evaluateOathDeeds(save).every((d) => !d.ready)).toBe(true);

    // Clear Ch 1 with high combo -> unlocks First Spark & Incandescent Fury!
    save = settleChapterVictory(save, {
      chapterId: 'ch01_vowbridge_span',
      difficulty: 'story',
      elapsedSec: 110,
      falls: 0,
      kills: 24,
      peakComboRank: 'OATHBOUND',
      peakComboCount: 28,
      seed: 101,
      heroId: 'pyromancer',
    }).save;

    const statuses = evaluateOathDeeds(save);
    const firstSpark = statuses.find((d) => d.def.id === 'deed_first_spark')!;
    const fury = statuses.find((d) => d.def.id === 'deed_oathbound_combo')!;
    expect(firstSpark.ready).toBe(true);
    expect(fury.ready).toBe(true);

    const shardsBefore = save.shards;
    const claimed = claimOathDeed(save, 'deed_first_spark');
    expect(claimed.claimed).toBe(true);
    expect(claimed.save.shards).toBe(shardsBefore + firstSpark.def.shards);

    // Double claim rejected cleanly
    const again = claimOathDeed(claimed.save, 'deed_first_spark');
    expect(again.claimed).toBe(false);

    // Survives JSON save sanitization cleanly
    const cleaned = cleanCampaignSave(JSON.parse(JSON.stringify(claimed.save)));
    expect(cleaned.claimedDeeds).toContain('deed_first_spark');
  });
});
