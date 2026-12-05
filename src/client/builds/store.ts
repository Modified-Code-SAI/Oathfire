// What a player has made of each hero: the form chosen for each button, the forms earned so far,
// how far along the next one is, the hero's mastery and the title worn. Kept in the browser, like the settings, and for a player who
// has signed in, with their account as well (src/client/account/).
//
// Every form of a button is built to the same strength, so earning one gives a player another
// way to play and never more power. The standard forms are everyone's from the start. The rest
// are earned by playing matches as that hero. Any of them can be tried in the practice yard.

import { ABILITY_SLOTS, type AbilitySlot, type Build, HERO_IDS, type HeroId, STANDARD_BUILD, formsOf } from '../../sim/data';
import { BEST_STATS, type BestStat, type Career, type RecentMatch, cleanCareer, cleanRecent, emptyCareer, mergeRecent, withMatch } from '../../sim/career';
import { type MasteryLevel, masteryOf, titleEarned, titlesAt } from '../../sim/mastery';
import { FORM_COST, type HeroProgress, MOST_POINTS, type Progress, betterTime, cleanTrialTime } from '../../sim/progress';
import type { Mode } from '../settings';

/**
 * How forms are earned. A match against bots is usually won in three to four minutes, which is worth 50 to 60,
 * so the first form comes after two matches and another after about every two more.
 */
export const EARNING = {
  /** Points that earn one form. */
  cost: FORM_COST,
  /** Points for each minute of a match played as the hero. */
  perMinute: 10,
  /** Points for seeing a match through to its end. */
  finish: 20,
} as const;

/** What is kept for one hero. */
interface Kept {
  /** The form chosen for each button, by name. A button left out carries its standard form. */
  chosen: Partial<Record<AbilitySlot, string>>;
  /** Forms earned, by name. */
  earned: string[];
  /** Points toward the next form. */
  points: number;
  /** Forms earned and not yet chosen: each one unlocks any locked form of this hero. */
  picks: number;
  /** Every point earned as this hero, forms or not (src/sim/mastery.ts). */
  mastery: number;
  /** The title worn, by its place in the hero's titles, or -1 for none. */
  title: number;
  /** What the hero's matches add up to (src/sim/career.ts), or undefined before the first. */
  career?: Career;
  /** The hero's last few matches, newest first. */
  recent: RecentMatch[];
  /** The best time in the hero's trial, in seconds, or undefined before one is finished. */
  trial?: number;
}

/** Where the builds are kept. The browser's own storage fits; a test can hand in anything shaped like it. */
export interface Keeper {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** What a match was worth toward the next form, and to the hero's mastery. */
export interface Earned {
  /** Points gained toward forms: none once every form is earned. */
  points: number;
  /** New forms the player may now choose. */
  picks: number;
  /** The hero's mastery points before the match and after it. */
  mastery: { from: number; to: number };
}

const KEY = 'oathfire.builds.v1';

/** Where this browser keeps its copy of a signed-in player's builds, apart from those played without signing in. */
export const accountKey = (uid: string): string => `${KEY}@${uid}`;

const fresh = (): Kept => ({ chosen: {}, earned: [], points: 0, picks: 0, mastery: 0, title: -1, recent: [] });

/** Every point a hero's forms have taken, are waiting on, and have toward the next: the least their mastery can be. */
const formPoints = (k: Pick<Kept, 'earned' | 'picks' | 'points'>): number => (k.earned.length + k.picks) * FORM_COST + k.points;

/**
 * Forms that changed places when the standard abilities were reworked. Two forms that had to be
 * earned became the standard ones under new names, and the old standard ones took their places.
 * A player who had earned the old form keeps both: the new standard one is everyone's, and what
 * they earned now counts for the form that moved. A button they had set to it stays set to it.
 */
const MOVED: Partial<Record<HeroId, { earned: Record<string, string>; chosen: Record<string, string> }>> = {
  pyromancer: { earned: { searingSweep: 'flameLance' }, chosen: { searingSweep: 'kilnbreath' } },
  cleric: { earned: { spokenVow: 'wingedVow' }, chosen: { spokenVow: 'shieldingVow' } },
};

/** One hero's builds as an account keeps them. */
const toProgress = (k: Kept): HeroProgress => ({
  earned: [...k.earned],
  total: formPoints(k),
  chosen: { ...k.chosen },
  mastery: Math.max(k.mastery, formPoints(k)),
  title: k.title,
  ...(k.career ? { career: k.career } : {}),
  ...(k.recent.length ? { recent: [...k.recent] } : {}),
  ...(k.trial !== undefined ? { trial: k.trial } : {}),
});

/** One hero's builds from an account. Every FORM_COST of points is a form: earned, or waiting to be chosen. */
const fromProgress = (h: HeroProgress): Kept => {
  const forms = Math.floor(h.total / FORM_COST);
  return {
    chosen: { ...h.chosen },
    earned: [...h.earned],
    points: h.total - forms * FORM_COST,
    picks: Math.max(0, forms - h.earned.length),
    mastery: Math.max(h.mastery ?? 0, h.total),
    title: h.title ?? -1,
    career: h.career,
    recent: [...(h.recent ?? [])],
    trial: h.trial,
  };
};

export class Builds {
  private readonly kept = new Map<HeroId, Kept>();
  /** Called whenever the player changes something, after it is kept. A signed-in player's account listens here. */
  onChange: (() => void) | null = null;

  /**
   * @param keeper where to remember things between visits, or null to forget them.
   * @param open true to treat every form as earned, for looking the game over. Nothing is saved differently.
   * @param key the name they are kept under: the builds played without signing in, or a signed-in player's.
   */
  constructor(
    private readonly keeper: Keeper | null,
    readonly open = false,
    private key = KEY,
  ) {
    this.load();
  }

  /** The name the builds are kept under. */
  get keptAs(): string {
    return this.key;
  }

  /** Puts away the builds in hand and takes up those kept under another name: on signing in or out. */
  switchTo(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.kept.clear();
    this.load();
  }

  /** Every hero's builds, as an account keeps them. */
  forAccount(): Progress['heroes'] {
    const heroes: Progress['heroes'] = {};
    for (const [hero, k] of this.kept) {
      // A hero only looked at in the menu has nothing worth keeping.
      if (k.earned.length > 0 || k.points > 0 || k.picks > 0 || k.mastery > 0 || k.career || k.trial !== undefined || Object.keys(k.chosen).length > 0) heroes[hero] = toProgress(k);
    }
    return heroes;
  }

  /** Takes every hero's builds from an account, in place of those in hand, and keeps them. */
  fromAccount(heroes: Progress['heroes']): void {
    this.kept.clear();
    for (const hero of HERO_IDS) {
      const h = heroes[hero];
      if (h) this.kept.set(hero, fromProgress(h));
    }
    this.save(false);
  }

  private load(): void {
    const keeper = this.keeper;
    try {
      const raw = keeper?.getItem(this.key);
      const read = raw ? (JSON.parse(raw) as Partial<Record<HeroId, Partial<Kept>>>) : {};
      for (const hero of HERO_IDS) {
        const k = read[hero];
        if (!k || typeof k !== 'object') continue;
        const moved = MOVED[hero];
        // Only a name, and only for a button there is: anything else kept there would be handed on to the account.
        const chosen: Kept['chosen'] = {};
        if (k.chosen && typeof k.chosen === 'object') {
          for (const slot of ABILITY_SLOTS) {
            const name: unknown = (k.chosen as Record<string, unknown>)[slot];
            if (typeof name === 'string') chosen[slot] = name;
          }
        }
        const earned = Array.isArray(k.earned) ? k.earned.filter((x) => typeof x === 'string') : [];
        if (moved) {
          for (const slot of ABILITY_SLOTS) {
            const name = chosen[slot];
            if (typeof name === 'string' && moved.chosen[name]) chosen[slot] = moved.chosen[name];
          }
        }
        const kept: Kept = {
          chosen,
          earned: [...new Set(earned.map((name) => moved?.earned[name] ?? name))],
          points: typeof k.points === 'number' && Number.isFinite(k.points) && k.points > 0 ? Math.min(k.points, MOST_POINTS) : 0,
          picks: typeof k.picks === 'number' && Number.isFinite(k.picks) && k.picks > 0 ? Math.min(Math.floor(k.picks), MOST_POINTS) : 0,
          mastery: 0,
          title: -1,
          career: cleanCareer(k.career),
          recent: cleanRecent(k.recent),
          trial: cleanTrialTime(k.trial),
        };
        // Builds kept before mastery have none: what was earned toward forms counts.
        kept.mastery = Math.max(formPoints(kept), typeof k.mastery === 'number' && Number.isFinite(k.mastery) ? Math.min(Math.floor(k.mastery), MOST_POINTS) : 0);
        if (typeof k.title === 'number' && titleEarned(kept.mastery, k.title)) kept.title = k.title;
        this.kept.set(hero, kept);
      }
    } catch {
      // Nothing readable was kept. Everyone starts with the standard forms.
    }
  }

  private of(hero: HeroId): Kept {
    let k = this.kept.get(hero);
    if (!k) this.kept.set(hero, (k = fresh()));
    return k;
  }

  /** @param changed false when the builds came from the account, which then need not be told. */
  private save(changed = true): void {
    try {
      this.keeper?.setItem(this.key, JSON.stringify(Object.fromEntries(this.kept)));
    } catch {
      // Private windows may refuse storage. The builds then last until the page is closed.
    }
    if (changed) this.onChange?.();
  }

  /** True if a hero has any button with more than one form. */
  hasForms(hero: HeroId): boolean {
    return ABILITY_SLOTS.some((slot) => formsOf(hero, slot).length > 1);
  }

  /** True if the player may carry this form into a match. */
  has(hero: HeroId, form: string): boolean {
    if (this.open) return true;
    return ABILITY_SLOTS.some((slot) => formsOf(hero, slot)[0] === form) || this.of(hero).earned.includes(form);
  }

  /** The forms of a hero still to be earned. */
  locked(hero: HeroId): string[] {
    return ABILITY_SLOTS.flatMap((slot) => formsOf(hero, slot).filter((form) => !this.has(hero, form)));
  }

  /** The form the player chose for a button, earned or not. */
  chosen(hero: HeroId, slot: AbilitySlot): string {
    const forms = formsOf(hero, slot);
    const name = this.of(hero).chosen[slot];
    return name !== undefined && forms.includes(name) ? name : forms[0]!;
  }

  /** The form a button will carry: the one chosen, or in a match the standard one if that is not earned yet. */
  carried(hero: HeroId, slot: AbilitySlot, mode: Mode): string {
    const name = this.chosen(hero, slot);
    return mode === 'practice' || this.has(hero, name) ? name : formsOf(hero, slot)[0]!;
  }

  /** The build to play with. The practice yard lets anything be tried. */
  buildFor(hero: HeroId, mode: Mode): Build {
    const build: Build = { ...STANDARD_BUILD };
    for (const slot of ABILITY_SLOTS) build[slot] = Math.max(0, formsOf(hero, slot).indexOf(this.carried(hero, slot, mode)));
    return build;
  }

  /** Chooses a form for one button. */
  choose(hero: HeroId, slot: AbilitySlot, form: string): void {
    if (!formsOf(hero, slot).includes(form)) return;
    this.of(hero).chosen[slot] = form;
    this.save();
  }

  /** Forms the player has earned and not yet chosen. */
  picks(hero: HeroId): number {
    return this.open ? 0 : Math.min(this.of(hero).picks, this.locked(hero).length);
  }

  /** How far along the next form is, 0 to 1. */
  progress(hero: HeroId): number {
    return Math.min(1, this.of(hero).points / EARNING.cost);
  }

  /** Points toward the next form. */
  points(hero: HeroId): number {
    return this.of(hero).points;
  }

  /** Spends a pick on a locked form and puts it on its button. False if there was no pick, or nothing to unlock. */
  unlock(hero: HeroId, form: string): boolean {
    const slot = ABILITY_SLOTS.find((s) => formsOf(hero, s).includes(form));
    if (!slot || this.picks(hero) < 1 || this.has(hero, form)) return false;
    const k = this.of(hero);
    k.picks--;
    k.earned.push(form);
    k.chosen[slot] = form;
    this.save();
    return true;
  }

  /** Every point earned as a hero: their mastery. */
  mastery(hero: HeroId): number {
    return this.of(hero).mastery;
  }

  /** The level a hero's mastery has reached. */
  level(hero: HeroId): MasteryLevel {
    return masteryOf(this.of(hero).mastery);
  }

  /** How many of a hero's titles their mastery has earned. */
  titles(hero: HeroId): number {
    return titlesAt(this.level(hero).level);
  }

  /** The title worn as a hero, by its place in their titles, or -1 for none. */
  title(hero: HeroId): number {
    return this.of(hero).title;
  }

  /** Wears one of a hero's titles, or none with -1. False if that title is not earned yet. */
  wear(hero: HeroId, title: number): boolean {
    const k = this.of(hero);
    if (!titleEarned(k.mastery, title)) return false;
    k.title = title;
    this.save();
    return true;
  }

  /** What a hero's matches add up to, or undefined before the first. */
  career(hero: HeroId): Career | undefined {
    return this.kept.get(hero)?.career;
  }

  /** A hero's last few matches, newest first. */
  recent(hero: HeroId): readonly RecentMatch[] {
    return this.kept.get(hero)?.recent ?? [];
  }

  /** The last few matches of every hero together, newest first, each with the hero it was played as. */
  allRecent(keep = 20): Array<RecentMatch & { hero: HeroId }> {
    const all = [...this.kept].flatMap(([hero, k]) => k.recent.map((m) => ({ ...m, hero })));
    return all.sort((a, b) => b.at - a.at).slice(0, keep);
  }

  /**
   * Adds a match played to its end to the hero's career. Says which of the hero's own bests it beat, and which
   * it beat over every hero: none for a first match, which has nothing to beat.
   */
  record(hero: HeroId, match: RecentMatch): { hero: BestStat[]; ever: BestStat[] } {
    const k = this.of(hero);
    const played = [...this.kept.values()].some((x) => (x.career?.matches ?? 0) > 0);
    const ever = played ? BEST_STATS.filter((s) => match.stats[s] > 0 && [...this.kept.values()].every((x) => match.stats[s] > (x.career?.best[s] ?? 0))) : [];
    const { career, beaten } = withMatch(k.career ?? emptyCareer(), match);
    k.career = career;
    k.recent = mergeRecent([match], k.recent);
    this.save();
    return { hero: beaten, ever };
  }

  /** The best time in a hero's trial, in seconds, or undefined before one is finished. */
  trialBest(hero: HeroId): number | undefined {
    return this.kept.get(hero)?.trial;
  }

  /** Keeps a finished trial's time if it beats the best. Says what the best was before. */
  trialDone(hero: HeroId, seconds: number): { before: number | undefined; best: boolean } {
    const time = cleanTrialTime(seconds);
    const k = this.of(hero);
    const before = k.trial;
    if (time === undefined) return { before, best: false };
    const best = before === undefined || time < before;
    if (best) {
      k.trial = betterTime(before, time);
      this.save();
    }
    return { before, best };
  }

  /**
   * Counts a match played as a hero toward their next form and their mastery. A title the match earns is worn
   * at once, unless the player chose to wear an older one.
   * @param seconds how long the match ran.
   * @param finished true if it was played to its end.
   * @param bonus points the challenges it finished pay (src/client/challenges/), counted like the match's own.
   */
  matchEnded(hero: HeroId, seconds: number, finished: boolean, bonus = 0): Earned {
    const k = this.of(hero);
    const gained = Math.round((Math.max(0, seconds) / 60) * EARNING.perMinute) + (finished ? EARNING.finish : 0) + Math.max(0, Math.round(bonus));
    const from = k.mastery;
    k.mastery += gained;
    const before = titlesAt(masteryOf(from).level), after = titlesAt(masteryOf(k.mastery).level);
    if (after > before && k.title === before - 1) k.title = after - 1;
    const mastery = { from, to: k.mastery };
    // Forms left to earn, beyond those already waiting to be chosen.
    let left = this.open ? 0 : this.locked(hero).length - k.picks;
    if (left <= 0) {
      if (gained > 0) this.save();
      return { points: 0, picks: 0, mastery };
    }
    const points = gained;
    k.points += points;
    let picks = 0;
    while (k.points >= EARNING.cost && left > 0) {
      k.points -= EARNING.cost;
      k.picks++;
      picks++;
      left--;
    }
    if (left === 0) k.points = 0;
    this.save();
    return { points, picks, mastery };
  }
}

/** The browser's storage, or null where it is not allowed. */
export const browserKeeper = (): Keeper | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
