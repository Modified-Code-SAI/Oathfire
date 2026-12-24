import { describe, expect, it } from 'vitest';
import { HERO_IDS, HERO_NAMES } from '../../sim/data';
import { pointsFor } from '../../sim/mastery';
import { renderCodexArticleHtml } from './codex';
import {
  CODEX_ENTRIES,
  CODEX_TABS,
  type CodexKeeper,
  CodexStore,
  entriesForTab,
  entryById,
  isChronicleUnlocked,
} from './lore';

const memoryKeeper = (): CodexKeeper => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
};

describe('Oathfire Codex lore coverage', () => {
  it('defines all 4 required Codex tabs with complete non-empty lore entries', () => {
    expect(CODEX_TABS.map((t) => t.id)).toEqual(['factions', 'heroes', 'realms', 'ashenCrown']);

    // Factions: Sunsworn Keepers vs Cinderbound Pact.
    const factions = entriesForTab('factions');
    expect(factions).toHaveLength(2);
    expect(factions.map((e) => e.title)).toEqual(['The Sunsworn Keepers', 'The Cinderbound Pact']);

    // Heroes: all 8 heroes + male/female twin lore & role lore.
    const heroes = entriesForTab('heroes');
    expect(heroes).toHaveLength(HERO_IDS.length);
    for (const id of HERO_IDS) {
      const entry = entryById(`hero-${id}`);
      expect(entry, id).not.toBeNull();
      const twinText = `${entry!.body.join(' ')} ${entry!.meta.map((m) => m.value).join(' ')}`;
      expect(twinText).toContain(HERO_NAMES[id].male);
      expect(twinText).toContain(HERO_NAMES[id].female);
    }

    // Realms: all 5 PvP realms + The Ashen Crucible.
    const realms = entriesForTab('realms');
    expect(realms.map((r) => r.title)).toEqual([
      'Vowbridge',
      'Bellgarth',
      'Harrowmill',
      'Fanewood',
      'Hewnhollow',
      'The Ashen Crucible',
    ]);

    // The Ashen Crown: Sovereign 3 phases, 4 mobs, Oath Detonation tactics, Hearth Forge & Mythic+ Vault guides.
    const crown = entriesForTab('ashenCrown');
    expect(crown).toHaveLength(5);
    const crownText = crown.map((e) => `${e.title} ${e.body.join(' ')}`).join(' ');
    expect(crownText).toContain('Malrik, The Ashen Sovereign');
    expect(crownText).toContain('Hearth Forge');
    expect(crownText).toContain('Mythic+ Keystones');
    expect(crownText).toContain('Sovereign Weekly Vault');
    expect(crownText).toContain('Phase I');
    expect(crownText).toContain('Phase II');
    expect(crownText).toContain('Phase III');
    for (const mob of ['Cinder Thrall', 'Ashguard Bulwark', 'Pyre Warden', 'Oath Hound']) {
      expect(crownText).toContain(mob);
    }
    for (const tactic of ['Solar Overload', 'Shatter Ward', 'Soul Rend', 'Cinder Bloom', 'Oathstep']) {
      expect(crownText).toContain(tactic);
    }
  });

  it('keeps all core lore readable at 0 progress while tracking Mastery & Raid Chronicle Seals cleanly', () => {
    const store = new CodexStore(memoryKeeper());

    // Brand-new player can read every single core lore entry without locks.
    for (const entry of CODEX_ENTRIES) {
      const st = store.statusOf(entry.id, {});
      expect(st.coreReadable).toBe(true);
      expect(st.read).toBe(false);
      expect(st.hasBadge).toBe(true);
    }
    expect(store.totalBadgeCount({})).toBe(CODEX_ENTRIES.length);

    // Mark Warrior read before Mastery Level 3 -> badge clears.
    store.markRead('hero-warrior', {});
    expect(store.statusOf('hero-warrior', {}).read).toBe(true);
    expect(store.statusOf('hero-warrior', {}).chronicleUnlocked).toBe(false);
    expect(store.statusOf('hero-warrior', {}).hasBadge).toBe(false);

    // Reach Mastery Level 3 on Warrior -> Chronicle Seal unlocks and raises fresh badge without re-locking core lore!
    const progressWithMastery = { heroMasteryPoints: { warrior: pointsFor(3) } };
    expect(store.statusOf('hero-warrior', progressWithMastery)).toMatchObject({
      coreReadable: true,
      read: true,
      chronicleUnlocked: true,
      hasBadge: true,
    });

    // Re-opening after unlock clears the fresh Chronicle Seal badge.
    store.markRead('hero-warrior', progressWithMastery);
    expect(store.statusOf('hero-warrior', progressWithMastery).hasBadge).toBe(false);

    // Raid clear unlocks Sovereign & Pact chronicles; PvPvE clear unlocks Tactics chronicle.
    expect(isChronicleUnlocked(entryById('crown-sovereign')!.chronicle.rule, { raidCoopClears: 1 })).toBe(true);
    expect(isChronicleUnlocked(entryById('crown-synergy')!.chronicle.rule, { raidCoopClears: 1 })).toBe(false);
    expect(isChronicleUnlocked(entryById('crown-synergy')!.chronicle.rule, { raidPvpveClears: 1 })).toBe(true);
  });

  it('persists read & seen-chronicle badges across reloads and renders safe article markup', () => {
    const keeper = memoryKeeper();
    const progress = { raidCoopClears: 1, highestBossPhase: 2 as const };
    const first = new CodexStore(keeper);
    first.markRead('crown-sovereign', progress);
    first.markRead('realm-crucible', progress);

    const reloaded = new CodexStore(keeper);
    expect(reloaded.statusOf('crown-sovereign', progress)).toMatchObject({
      read: true,
      chronicleUnlocked: true,
      hasBadge: false,
    });
    const crucibleHtml = renderCodexArticleHtml(entryById('realm-crucible')!, true);
    expect(crucibleHtml).toContain('codex-realm-banner');
    expect(crucibleHtml).toContain('assets/maps/crucible.webp');
    expect(reloaded.statusOf('realm-crucible', progress).chronicleUnlocked).toBe(true);

    const entry = entryById('crown-sovereign')!;
    const lockedHtml = renderCodexArticleHtml(entry, false);
    expect(lockedHtml).toContain('Malrik, The Ashen Sovereign');
    expect(lockedHtml).toContain('codex-chronicle locked');
    expect(lockedHtml).not.toContain(entry.chronicle.text);

    const unlockedHtml = renderCodexArticleHtml(entry, true);
    expect(unlockedHtml).toContain('SEAL UNLOCKED');
    expect(unlockedHtml).toContain(entry.chronicle.text);
  });
});
