// A player's progress as their account keeps it: for each hero, the forms earned, every point earned
// toward forms, and the form chosen for each button; and the settings that follow a person from one
// computer to another. The browser keeps the same things its own way (src/client/builds/store.ts); this
// is the shape they take on the way to and from the account, and the rule for putting two together.
//
// The match server reads it too, to know which forms a signed-in player has really earned.

import { ABILITY_SLOTS, type AbilitySlot, HERO_IDS, type HeroId, formsOf } from './data';

/** Points that earn one form. The browser's store counts in the same points. */
export const FORM_COST = 100;

/** One hero's progress. */
export interface HeroProgress {
  /** Forms earned, by name. */
  earned: string[];
  /**
   * Every point ever earned as this hero toward forms. Every FORM_COST of it is a form, earned or waiting
   * to be chosen; what is over is progress toward the next. Kept as one growing number, rather than forms
   * waiting and points left, so that two copies can be put together without a form being earned twice.
   */
  total: number;
  /** The form chosen for each button, by name. A button left out carries its standard form. */
  chosen: Partial<Record<AbilitySlot, string>>;
}

/** The settings an account carries, by name. Only those in SYNCED_SETTINGS are kept. */
export type SyncedSettings = Record<string, number | boolean | string>;

export interface Progress {
  heroes: Partial<Record<HeroId, HeroProgress>>;
  settings: SyncedSettings;
}

/**
 * The settings that are about the person rather than the computer. Picture quality is left with each
 * computer, since a laptop and a desktop want different ones.
 */
export const SYNCED_SETTINGS = [
  'sensitivity', 'fov', 'volume', 'music', 'invertY', 'showFps', 'difficulty', 'name',
  'effects', 'voices', 'heartbeat', 'keys', 'shake', 'flashes', 'crosshair', 'crossColor', 'crossSize', 'foeColor',
] as const;
export type SyncedSetting = (typeof SYNCED_SETTINGS)[number];

export const emptyProgress = (): Progress => ({ heroes: {}, settings: {} });

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Reads whatever an account sent back, keeping only what is understood. */
export const cleanProgress = (raw: unknown): Progress => {
  const progress = emptyProgress();
  if (!isObject(raw)) return progress;
  const heroes = isObject(raw.heroes) ? raw.heroes : {};
  for (const hero of HERO_IDS) {
    const h = heroes[hero];
    if (!isObject(h)) continue;
    const chosen: HeroProgress['chosen'] = {};
    if (isObject(h.chosen)) {
      for (const slot of ABILITY_SLOTS) {
        const name = h.chosen[slot];
        if (typeof name === 'string' && formsOf(hero, slot).includes(name)) chosen[slot] = name;
      }
    }
    const earned = Array.isArray(h.earned) ? [...new Set(h.earned.filter((x): x is string => typeof x === 'string' && x.length < 64))] : [];
    const total = typeof h.total === 'number' && Number.isFinite(h.total) && h.total > 0 ? Math.floor(h.total) : 0;
    progress.heroes[hero] = { earned, total, chosen };
  }
  if (isObject(raw.settings)) {
    for (const key of SYNCED_SETTINGS) {
      const value = raw.settings[key];
      if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') progress.settings[key] = value;
    }
  }
  return progress;
};

/**
 * Puts two copies of one player's progress together without losing what either holds: a form earned in
 * either is earned, and the larger count of points stands, but never less than the forms earned are worth,
 * so a form earned on another computer is not taken back. Where they differ on a choice (the form on a
 * button, a setting) `mine` wins.
 */
export const mergeProgress = (mine: Progress, theirs: Progress): Progress => {
  const out = emptyProgress();
  for (const hero of HERO_IDS) {
    const a = mine.heroes[hero], b = theirs.heroes[hero];
    if (!a && !b) continue;
    const earned = [...new Set([...(a?.earned ?? []), ...(b?.earned ?? [])])];
    const total = Math.max(a?.total ?? 0, b?.total ?? 0, earned.length * FORM_COST);
    out.heroes[hero] = { earned, total, chosen: { ...b?.chosen, ...a?.chosen } };
  }
  out.settings = { ...theirs.settings, ...mine.settings };
  return out;
};

/** True if two copies hold the same progress and settings. */
export const sameProgress = (a: Progress, b: Progress): boolean => JSON.stringify(cleanProgress(a)) === JSON.stringify(cleanProgress(b));

/**
 * The build a player may carry into a match: each button keeps the form asked for if it is the standard
 * one or one the player has earned, and otherwise carries the standard form.
 */
export const earnedBuild = (
  progress: Progress,
  hero: HeroId,
  asked: Partial<Record<AbilitySlot, number>> | null | undefined,
): Partial<Record<AbilitySlot, number>> => {
  const earned = new Set(progress.heroes[hero]?.earned ?? []);
  const build: Partial<Record<AbilitySlot, number>> = {};
  for (const slot of ABILITY_SLOTS) {
    const index = asked?.[slot];
    if (index === undefined) continue;
    const name = formsOf(hero, slot)[index];
    build[slot] = index === 0 || (name !== undefined && earned.has(name)) ? index : 0;
  }
  return build;
};
