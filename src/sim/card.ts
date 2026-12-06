// A player's card: the banner that stands for a person wherever others see them. It carries their name, a title
// they have earned, their rank on the ranked ladder, and the hero they like best, shown standing on a backdrop of
// their choosing, in a frame as fine as their mastery of that hero.
//
// The card travels to a match server with the hello and back to everyone in the room with the roster, so this is
// where its shape and its checks live: the server cleans whatever a game sends, and for a player signed in with
// Google, brings it down to what their save says they have earned, as it does their forms and titles.

import { type Body, HERO_IDS, type HeroId } from './data';
import { masteryOf, titleEarned } from './mastery';
import type { Progress } from './progress';

/** The ladder's ranks with their steps, as one number: rank × 3 + step, so 0 is Bronze III and 14 Diamond I. */
export const CHAMPION_RANK = 15;
/** Points to a step on the ladder (src/client/ladder/ladder.ts LADDER.step), the rank a rating stands at being its hundreds. */
const STEP_POINTS = 100;

/** The rank, as one number, that a ladder rating stands at. */
export const rankAt = (rating: number): number => Math.min(CHAMPION_RANK, Math.max(0, Math.floor(rating / STEP_POINTS)));

/**
 * What a card can stand on. The match maps, as the game draws them, and the colours of the card's hero, are
 * there from the start; the rest are earned by climbing the ranked ladder (`rank`: the rank, as one number, first
 * reached), and are kept once earned.
 */
export const BACKDROPS = [
  { id: 'bellgarth', name: 'Bellgarth', rank: -1 },
  { id: 'vowbridge', name: 'Vowbridge', rank: -1 },
  { id: 'harrowmill', name: 'Harrowmill', rank: -1 },
  { id: 'fanewood', name: 'Fanewood', rank: -1 },
  { id: 'hewnhollow', name: 'Hewnhollow', rank: -1 },
  { id: 'colours', name: 'Hero colours', rank: -1 },
  { id: 'gilded', name: 'Gilded', rank: 6 },
  { id: 'starlit', name: 'Starlit', rank: 12 },
  { id: 'oathfire', name: 'Oathfire', rank: CHAMPION_RANK },
] as const;
export type BackdropId = (typeof BACKDROPS)[number]['id'];
export const DEFAULT_BACKDROP: BackdropId = 'bellgarth';

export const backdropOf = (id: string): (typeof BACKDROPS)[number] | undefined => BACKDROPS.find((b) => b.id === id);

/** True if a ladder that has once reached `peak` (a rating) has earned the backdrop. */
export const backdropEarned = (id: BackdropId, peak: number): boolean => {
  const backdrop = backdropOf(id);
  return !!backdrop && (backdrop.rank < 0 || rankAt(peak) >= backdrop.rank);
};

/** A card as it goes to a match server and comes back to the others in the room. */
export interface CardInfo {
  /** The hero on the card, and as whom. */
  hero: HeroId;
  body: Body;
  backdrop: BackdropId;
  /** The title on the card: whose title it is, and its place in their titles; -1 for none. */
  titleHero: HeroId;
  title: number;
  /** The player's rank on the ladder, as one number (`rankAt`), or -1 before their first ranked match. */
  rank: number;
  /** The player's mastery level as the card's hero, which sets its frame. */
  level: number;
}

const isHero = (x: unknown): x is HeroId => typeof x === 'string' && (HERO_IDS as readonly string[]).includes(x);
const whole = (x: unknown, low: number, high: number, otherwise: number): number =>
  typeof x === 'number' && Number.isInteger(x) && x >= low && x <= high ? x : otherwise;
/** The highest mastery level a card can claim: far past anything played for, so a number that is not one is caught. */
const MOST_LEVEL = 999;

/** A card as sent by anyone, cut down to one the game can show; null if it is not a card at all. */
export const cleanCard = (raw: unknown): CardInfo | null => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!isHero(o.hero)) return null;
  const titleHero = isHero(o.titleHero) ? o.titleHero : o.hero;
  return {
    hero: o.hero,
    body: o.body === 'male' ? 'male' : 'female',
    backdrop: typeof o.backdrop === 'string' && backdropOf(o.backdrop) ? (o.backdrop as BackdropId) : DEFAULT_BACKDROP,
    titleHero,
    title: whole(o.title, -1, 3, -1),
    rank: whole(o.rank, -1, CHAMPION_RANK, -1),
    level: whole(o.level, 1, MOST_LEVEL, 1),
  };
};

/** The rating and the highest rating ever reached on the ladder that a save's settings keep, as a line of text. */
export const ladderPoints = (text: unknown): { rating: number; peak: number } => {
  if (typeof text !== 'string' || text === '' || text.length > 400) return { rating: -1, peak: -1 };
  try {
    const o = JSON.parse(text) as Record<string, unknown> | null;
    const points = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
    if (!o || typeof o !== 'object' || typeof o.r !== 'number') return { rating: -1, peak: -1 };
    const rating = points(o.r);
    return { rating, peak: Math.max(rating, points(o.p)) };
  } catch {
    return { rating: -1, peak: -1 };
  }
};

/**
 * A card brought down to what a save has earned: a rank no higher than the save's ladder stands at, a backdrop
 * its ladder has reached, a title its mastery of that hero has earned, and a level no higher than its mastery.
 */
export const earnedCard = (card: CardInfo, save: Progress): CardInfo => {
  const ladder = ladderPoints(save.settings.ladder);
  const points = (hero: HeroId): number => {
    const kept = save.heroes[hero];
    return kept?.mastery ?? kept?.total ?? 0;
  };
  return {
    ...card,
    rank: ladder.rating < 0 ? -1 : Math.min(card.rank, rankAt(ladder.rating)),
    backdrop: backdropEarned(card.backdrop, Math.max(0, ladder.peak)) ? card.backdrop : DEFAULT_BACKDROP,
    title: titleEarned(points(card.titleHero), card.title) ? card.title : -1,
    level: Math.min(card.level, masteryOf(points(card.hero)).level),
  };
};

/** True if two cards say the same. */
export const sameCard = (a: CardInfo | null | undefined, b: CardInfo | null | undefined): boolean =>
  a === b || (!!a && !!b && a.hero === b.hero && a.body === b.body && a.backdrop === b.backdrop && a.titleHero === b.titleHero && a.title === b.title && a.rank === b.rank && a.level === b.level);
