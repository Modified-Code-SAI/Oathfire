// A player's progress as their account keeps it: for each hero, the forms earned, every point earned
// toward forms, the form chosen for each button, the hero's mastery, the title worn and their career; and the settings
// that follow a person from one computer to another. The browser keeps the same things its own way
// (src/client/builds/store.ts); this is the shape they take on the way to and from the account, and the
// rule for putting two together.
//
// The match server reads it too, to know which forms and titles a signed-in player has really earned.

import { type Career, type RecentMatch, cleanCareer, cleanRecent, mergeCareer, mergeRecent } from './career';
import { ABILITY_SLOTS, type AbilitySlot, HERO_IDS, type HeroId, formsOf } from './data';
import { titleEarned } from './mastery';
import { gauntletFrom, gauntletText, mergeGauntlet } from './gauntlet';
import { mergeSeason, seasonFrom, seasonText } from './season';
import { isObject, wholeUpTo } from './checks';
import { challengeSaveFrom, challengeSaveText, emptyChallengeSave, mergeChallengeSaves } from './challengeSave';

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
  /**
   * Every point ever earned as this hero, whether forms were left to earn or not: the hero's mastery
   * (src/sim/mastery.ts). Never less than `total`. Saves from before mastery leave it out, and count `total`.
   */
  mastery?: number;
  /** The title worn as this hero, by its place in the hero's titles, or -1 for none. Left out if never chosen. */
  title?: number;
  /** What the hero's matches add up to, and the most done in one (career.ts). Left out before the first match. */
  career?: Career;
  /** The hero's last few matches, newest first. Left out before the first match. */
  recent?: RecentMatch[];
  /** The hero's best time in their trial (src/client/trials/), in seconds to a tenth. Left out before one is finished. */
  trial?: number;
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
  'effects', 'voices', 'announcer', 'heartbeat', 'keys', 'shake', 'flashes', 'crosshair', 'crossColor', 'crossSize', 'foeColor',
  'fogRelief', 'reducedMotion', 'shapeMarkers',
  // Where the player stands on the ranked ladder against bots (src/client/ladder/ladder.ts), as a line of text.
  'ladder',
  // What the player has chosen for their card (src/client/card/choice.ts), as a line of text.
  'card',
  // Where the player stands on the season's track, and every season reward earned (src/sim/season.ts), as a line of text.
  'season',
  // What the player has done in the Gauntlet (src/sim/gauntlet.ts): the run under way and the longest, as a line of text.
  'gauntlet',
  // Bots that match the player (src/client/match/matched.ts): whether they are chosen, and where the next match's start.
  'matchBots', 'matched',
  // Where the player stands on the day's challenges and the week's (src/sim/challengeSave.ts), as a line of text.
  'challenges',
] as const;
export type SyncedSetting = (typeof SYNCED_SETTINGS)[number];

export const emptyProgress = (): Progress => ({ heroes: {}, settings: {} });


/**
 * The most points a save is taken to hold: far more than anyone could play for, and small enough that sums of
 * such counts stay numbers. A save can claim anything, and one that claimed more than a number can hold came out
 * as a count without end.
 */
export const MOST_POINTS = 1e12;

/** A count of points as a whole number, 0 for anything that is not one. */
const whole = (x: unknown): number => wholeUpTo(x, MOST_POINTS);

/** A trial's time as it is kept: seconds to a tenth, or undefined for anything that is not a time a trial could take. */
export const cleanTrialTime = (x: unknown): number | undefined =>
  typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 3600 ? Math.max(0.1, Math.round(x * 10) / 10) : undefined;

/** The better of two best times, either of which may not be there yet. */
export const betterTime = (a: number | undefined, b: number | undefined): number | undefined =>
  a === undefined ? b : b === undefined ? a : Math.min(a, b);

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
    const total = whole(h.total);
    const mastery = Math.max(total, whole(h.mastery));
    const kept: HeroProgress = { earned, total, chosen, mastery };
    // A title is kept only if the hero's mastery has earned it.
    if (typeof h.title === 'number' && titleEarned(mastery, h.title)) kept.title = h.title;
    const career = cleanCareer(h.career);
    if (career) kept.career = career;
    const recent = cleanRecent(h.recent);
    if (recent.length) kept.recent = recent;
    const trial = cleanTrialTime(h.trial);
    if (trial !== undefined) kept.trial = trial;
    progress.heroes[hero] = kept;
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
 * so a form earned on another computer is not taken back. Mastery is the larger too, and so is every count of
 * a career; the recent matches of both are kept, and the better trial time. Where they differ on a choice (the form on a button, the
 * title worn, a setting) `mine` wins.
 */
export const mergeProgress = (mine: Progress, theirs: Progress): Progress => {
  const out = emptyProgress();
  for (const hero of HERO_IDS) {
    const a = mine.heroes[hero], b = theirs.heroes[hero];
    if (!a && !b) continue;
    const earned = [...new Set([...(a?.earned ?? []), ...(b?.earned ?? [])])];
    const total = Math.max(a?.total ?? 0, b?.total ?? 0, earned.length * FORM_COST);
    const mastery = Math.max(a?.mastery ?? 0, b?.mastery ?? 0, total);
    const merged: HeroProgress = { earned, total, chosen: { ...b?.chosen, ...a?.chosen }, mastery };
    const title = a?.title ?? b?.title;
    if (title !== undefined && titleEarned(mastery, title)) merged.title = title;
    const career = mergeCareer(a?.career, b?.career);
    if (career) merged.career = career;
    const recent = mergeRecent(a?.recent ?? [], b?.recent ?? []);
    if (recent.length) merged.recent = recent;
    const trial = betterTime(a?.trial, b?.trial);
    if (trial !== undefined) merged.trial = trial;
    out.heroes[hero] = merged;
  }
  out.settings = { ...theirs.settings, ...mine.settings };
  // A season reward earned on either computer is kept, and so are the season's points of whichever has more.
  const a = seasonFrom(mine.settings.season ?? ''), b = seasonFrom(theirs.settings.season ?? '');
  if (a && b && (mine.settings.season || theirs.settings.season)) out.settings.season = seasonText(mergeSeason(a, b));
  // The Gauntlet's longest run from either computer stands, and the run further on.
  const g = gauntletFrom(String(mine.settings.gauntlet ?? '')), h = gauntletFrom(String(theirs.settings.gauntlet ?? ''));
  if (g || h) out.settings.gauntlet = gauntletText(g && h ? mergeGauntlet(g, h) : (g ?? h)!);
  // The challenges of the same day keep the larger count from either computer; a later day's stand over an earlier's.
  if (mine.settings.challenges || theirs.settings.challenges) {
    const c = challengeSaveFrom(mine.settings.challenges) ?? emptyChallengeSave(), d = challengeSaveFrom(theirs.settings.challenges) ?? emptyChallengeSave();
    out.settings.challenges = challengeSaveText(mergeChallengeSaves(c, d));
  }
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
