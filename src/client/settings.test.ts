// Settings are kept in the browser as text, and text kept for months can come back as anything: cut short, from
// an older game, or written over by something else. Whatever comes back, the game must start with settings it
// can use, and settings that were sound must come back as they were.

import { afterEach, describe, expect, it } from 'vitest';
import { ASSIST_LEVELS } from './aim';
import { CROSS_COLORS, CROSSHAIRS } from './hud/crosshair';
import { HUD_SIZES, HUD_WIDTHS } from './hud/cues';
import { DEFAULT_SETTINGS, type Settings, defaultQualityForDevice, loadSettings, syncedOf, takeSynced } from './settings';
import { FOE_COLORS, MARKER_SHAPES } from './teamColors';

/** A choice other than the default one, so that the default coming back would show. */
const other = <T>(choices: readonly T[], usual: T): T => choices.find((c) => c !== usual)!;

const KEY = 'oathfire.settings.v2';
const withKept = (kept: unknown): Settings => {
  const text = typeof kept === 'string' ? kept : JSON.stringify(kept);
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (key: string) => (key === KEY ? text : null), setItem: () => {} };
  return loadSettings();
};

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('settings read back from the browser', () => {
  it('come back as they were when they were sound', () => {
    const chosen: Settings = {
      ...DEFAULT_SETTINGS,
      sensitivity: 12, fov: 90, volume: 0.25, music: 0, effects: 0.5, voices: 0.75, heartbeat: false, replays: false, subtitles: 'large',
      shake: 0.5, flashes: 0, dynamicCamera: false, crossSize: 140, quality: 'low', autoQuality: false, invertY: true, padLook: 80, rumble: false, showFps: true,
      crosshair: other(CROSSHAIRS, DEFAULT_SETTINGS.crosshair), crossColor: other(CROSS_COLORS, DEFAULT_SETTINGS.crossColor),
      foeColor: other(FOE_COLORS, DEFAULT_SETTINGS.foeColor), aimAssist: other(ASSIST_LEVELS, DEFAULT_SETTINGS.aimAssist),
      hudWidth: other(HUD_WIDTHS, DEFAULT_SETTINGS.hudWidth), hudSize: other(HUD_SIZES, DEFAULT_SETTINGS.hudSize), wideView: '21:9', mode: 'practice',
      game: 'stronghold', map: 'bellgarth', hero: 'druid', body: 'male', difficulty: 'extreme', name: 'Check', roomKind: 'private', roomBots: false, freeBots: true,
    };
    expect(withKept(chosen)).toEqual(chosen);
  });

  it('keep a duel against bots or in a private room, and free play only in a private room', () => {
    const kept = (mode: Settings['mode'], roomKind: Settings['roomKind'], game: Settings['game']): string => withKept({ ...DEFAULT_SETTINGS, mode, roomKind, game }).game;
    expect(kept('skirmish', 'quick', 'duel')).toBe('duel');
    expect(kept('online', 'private', 'duel')).toBe('duel');
    expect(kept('online', 'quick', 'duel')).toBe('skirmish');
    expect(kept('skirmish', 'private', 'freeplay')).toBe('skirmish');
    expect(kept('online', 'private', 'freeplay')).toBe('freeplay');
    expect(withKept({ ...DEFAULT_SETTINGS, duelSize: 2, duelBots: true })).toMatchObject({ duelSize: 2, duelBots: true });
    expect(withKept({ ...DEFAULT_SETTINGS, duelSize: 3 }).duelSize).toBe(1);
  });

  it('keep the view the player plays from, and the over-the-shoulder view last used, on this computer only', () => {
    expect(withKept({ ...DEFAULT_SETTINGS, view: 'far', viewOut: 'far' })).toMatchObject({ view: 'far', viewOut: 'far' });
    expect(withKept({ ...DEFAULT_SETTINGS, view: 'eye', viewOut: 'near' })).toMatchObject({ view: 'eye', viewOut: 'near' });
    // The view key goes from the hero's eyes to a view over their shoulder, never to the eyes again.
    expect(withKept({ ...DEFAULT_SETTINGS, viewOut: 'eye' }).viewOut).toBe(DEFAULT_SETTINGS.viewOut);
    expect(withKept({ ...DEFAULT_SETTINGS, view: 'behind' }).view).toBe('mid');
    // A new player starts in the flagship over-the-shoulder view, and can switch to their hero's eyes anytime.
    expect(DEFAULT_SETTINGS.view).toBe('mid');
    // Not kept with an account: a player may like one view at a desk and another on the sofa.
    expect(Object.keys(syncedOf({ ...DEFAULT_SETTINGS }))).not.toContain('view');
    expect(Object.keys(syncedOf({ ...DEFAULT_SETTINGS }))).not.toContain('viewOut');
    expect(DEFAULT_SETTINGS.dynamicCamera).toBe(true);
    expect(withKept({ ...DEFAULT_SETTINGS, dynamicCamera: false }).dynamicCamera).toBe(false);
    expect(Object.keys(syncedOf({ ...DEFAULT_SETTINGS }))).not.toContain('dynamicCamera');
  });

  it('keep bots that match the player, and where they start, only on the line from Super easy to Extreme', () => {
    expect(withKept({ ...DEFAULT_SETTINGS, matchBots: true, matched: 3.25 })).toMatchObject({ matchBots: true, matched: 3.25 });
    for (const matched of [5.5, -0.5, '2', null]) expect(withKept({ ...DEFAULT_SETTINGS, matched }).matched).toBe(-1);
    const mine = { ...DEFAULT_SETTINGS };
    expect(takeSynced(mine, { matchBots: true, matched: 1.5 })).toEqual(['matchBots', 'matched']);
    expect(mine).toMatchObject({ matchBots: true, matched: 1.5 });
    expect(takeSynced(mine, { matchBots: 'yes', matched: 9 })).toEqual([]);
    expect(syncedOf(mine)).toMatchObject({ matchBots: true, matched: 1.5 });
  });

  it('keeps ultra quality while defaulting to high', () => {
    expect(DEFAULT_SETTINGS.quality).toBe('high');
    expect(withKept({ ...DEFAULT_SETTINGS, quality: 'ultra' }).quality).toBe('ultra');
  });

  it('persists and syncs comfort, accessibility, and touch aim-assist settings cleanly', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      fogRelief: false,
      reducedMotion: false,
      shapeMarkers: true,
      touchAimAssist: true,
    });
    const custom = withKept({
      ...DEFAULT_SETTINGS,
      fogRelief: true,
      reducedMotion: true,
      shapeMarkers: false,
      touchAimAssist: false,
    });
    expect(custom).toMatchObject({
      fogRelief: true,
      reducedMotion: true,
      shapeMarkers: false,
      touchAimAssist: false,
    });

    // fogRelief, reducedMotion, and shapeMarkers sync across accounts; touchAimAssist stays device-local.
    const mine = { ...DEFAULT_SETTINGS };
    expect(takeSynced(mine, { fogRelief: true, reducedMotion: true, shapeMarkers: false })).toEqual([
      'fogRelief',
      'reducedMotion',
      'shapeMarkers',
    ]);
    expect(mine).toMatchObject({ fogRelief: true, reducedMotion: true, shapeMarkers: false });
    expect(syncedOf(mine)).toMatchObject({ fogRelief: true, reducedMotion: true, shapeMarkers: false });
    expect(Object.keys(syncedOf(mine))).not.toContain('touchAimAssist');

    // Non-boolean synced values are rejected safely.
    expect(takeSynced(mine, { fogRelief: 'yes', reducedMotion: 1, shapeMarkers: 0 })).toEqual([]);
  });

  it('chooses smart default picture quality per device class (desktop, tablet, small phone)', () => {
    expect(defaultQualityForDevice(false, 1080)).toBe('high');
    expect(defaultQualityForDevice(false, 1440)).toBe('ultra');
    expect(defaultQualityForDevice(true, 768)).toBe('medium');
    expect(defaultQualityForDevice(true, 700)).toBe('medium');
    expect(defaultQualityForDevice(true, 390)).toBe('low');
    expect(defaultQualityForDevice(true, 0)).toBe('low');
  });

  it('keeps Siege of the Ashen Crown (raid) and Crownfall (raidPvPvE) playable in bots and online rooms', () => {
    expect(withKept({ ...DEFAULT_SETTINGS, mode: 'skirmish', game: 'raid', map: 'crucible' }).game).toBe('raid');
    expect(withKept({ ...DEFAULT_SETTINGS, mode: 'online', roomKind: 'quick', game: 'raidPvPvE', map: 'crucible' }).game).toBe('raidPvPvE');
    expect(MARKER_SHAPES.ally.shape).toBe('chevron');
    expect(MARKER_SHAPES.foe.shape).toBe('diamond');
    expect(MARKER_SHAPES.boss.shape).toBe('crownHex');
    expect(MARKER_SHAPES.hazard.shape).toBe('stripedTri');
  });

  it('are the defaults wherever what was kept is of the wrong kind', () => {
    // Every setting in turn as each kind of thing it should never be.
    const wrong: unknown[] = ['loud', null, {}, [], -1, 1e9, true, 'insane'];
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      for (const value of wrong) {
        const got = withKept({ ...DEFAULT_SETTINGS, [key]: value });
        const kind = typeof DEFAULT_SETTINGS[key];
        // A setting may keep a value of its own kind that is within what it allows (true for a switch, any text for a name).
        if (typeof value === kind && kind !== 'number' && kind !== 'object' && got[key] === value) continue;
        expect(got[key], `${key} kept as ${JSON.stringify(value)}`).toEqual(DEFAULT_SETTINGS[key]);
      }
    }
  });

  it('are numbers the game can use, whatever number was kept', () => {
    for (const value of [NaN, Infinity, -Infinity, -5, 0.5, 5000]) {
      const all: Record<string, unknown> = {};
      for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) if (typeof DEFAULT_SETTINGS[key] === 'number') all[key] = value;
      // Text has no way to write "not a number" or "without end", so those are kept the way they would come back.
      const got = withKept(JSON.stringify({ ...DEFAULT_SETTINGS, ...all }, (_k, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)).replace(/null/g, Number.isFinite(value) ? 'null' : '1e999'));
      expect(got.volume).toBeGreaterThanOrEqual(0);
      expect(got.volume).toBeLessThanOrEqual(1);
      expect(got.sensitivity).toBeGreaterThanOrEqual(1);
      expect(got.sensitivity).toBeLessThanOrEqual(100);
      expect(got.fov).toBeGreaterThanOrEqual(80);
      expect(got.fov).toBeLessThanOrEqual(110);
      for (const key of ['music', 'effects', 'voices', 'shake', 'flashes'] as const) expect(got[key] >= 0 && got[key] <= 1, key).toBe(true);
    }
  });

  it('are the defaults when what was kept is not settings at all', () => {
    for (const text of ['{', 'null', '[]', '0', '"text"', '', 'x'.repeat(5000)]) expect(withKept(text)).toEqual(DEFAULT_SETTINGS);
  });
});
