// What the player has chosen for their card (src/sim/card.ts), as the settings keep it, and the card those choices
// make from what the player has done: their most played hero, the titles their mastery has earned, the rank they
// stand at on the ladder and the backdrops it has opened. A choice that is no longer earned falls back quietly to
// what is.

import { type BackdropId, type CardInfo, DEFAULT_BACKDROP, backdropEarned, backdropOf, rankAt } from '../../sim/card';
import { type Body, HERO_IDS, type HeroId } from '../../sim/data';
import { cleanTitle } from '../../sim/mastery';
import type { Builds } from '../builds/store';
import { ladderFrom, newLadder } from '../ladder/ladder';
import type { Settings } from '../settings';

/** The title on a card: the one worn as the card's hero, none, or any earned on any hero. */
export type TitleChoice = 'auto' | 'none' | { hero: HeroId; index: number };

export interface CardChoice {
  /** The hero on the card: the one played most, or one chosen. */
  hero: HeroId | 'auto';
  /** As whom a chosen hero is shown. The hero played most is shown as the menu's chosen version. */
  body: Body;
  backdrop: BackdropId;
  title: TitleChoice;
}

export const DEFAULT_CHOICE: CardChoice = { hero: 'auto', body: 'female', backdrop: DEFAULT_BACKDROP, title: 'auto' };

const isHero = (x: unknown): x is HeroId => typeof x === 'string' && (HERO_IDS as readonly string[]).includes(x);

/** The choices as a short line of text, as the settings keep them. */
export const choiceText = (choice: CardChoice): string =>
  JSON.stringify({
    h: choice.hero,
    b: choice.body,
    d: choice.backdrop,
    t: typeof choice.title === 'string' ? choice.title : `${choice.title.hero}:${choice.title.index}`,
  });

/** The choices kept in a line of text; the defaults for an empty line; null for a line that is not one. */
export const choiceFrom = (text: unknown): CardChoice | null => {
  if (text === '') return { ...DEFAULT_CHOICE };
  if (typeof text !== 'string' || text.length > 200) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  let title: TitleChoice = 'auto';
  if (o.t === 'none') title = 'none';
  else if (typeof o.t === 'string' && o.t.includes(':')) {
    const [hero, index] = o.t.split(':');
    const n = cleanTitle(Number(index));
    if (isHero(hero) && n >= 0) title = { hero, index: n };
  }
  return {
    hero: isHero(o.h) ? o.h : 'auto',
    body: o.b === 'male' ? 'male' : 'female',
    backdrop: typeof o.d === 'string' && backdropOf(o.d) ? (o.d as BackdropId) : DEFAULT_BACKDROP,
    title,
  };
};

/** What a card is made from: the player's name and play. */
export interface CardSources {
  name: string;
  /** The hero and version the menu has chosen, for the card of someone who has not finished a match yet. */
  menuHero: HeroId;
  menuBody: Body;
  /** Time played as each hero, in seconds, from their career. */
  seconds(hero: HeroId): number;
  /** Mastery level as each hero. */
  level(hero: HeroId): number;
  /** How many of each hero's titles are earned, and which is worn (-1 for none). */
  titles(hero: HeroId): number;
  worn(hero: HeroId): number;
  /** The ladder: its rating, the highest reached, and how many ranked matches have been played. */
  ladder: { rating: number; peak: number; played: number };
}

/** A card as it is shown: what it carries, with the name on it. */
export interface CardView extends CardInfo {
  name: string;
}

/** The hero played most, by time; the menu's own before any match is finished. */
export const mostPlayed = (src: Pick<CardSources, 'seconds' | 'menuHero'>): HeroId => {
  let best: HeroId = src.menuHero;
  let most = 0;
  for (const hero of HERO_IDS) {
    const s = src.seconds(hero);
    if (s > most) {
      most = s;
      best = hero;
    }
  }
  return best;
};

/** The card the player's choices make from what they have done. */
export const cardOf = (choice: CardChoice, src: CardSources): CardView => {
  const hero = choice.hero === 'auto' ? mostPlayed(src) : choice.hero;
  const body = choice.hero === 'auto' ? src.menuBody : choice.body;
  let titleHero = hero;
  let title = -1;
  if (choice.title === 'auto') title = src.worn(hero);
  else if (choice.title !== 'none' && choice.title.index < src.titles(choice.title.hero)) {
    titleHero = choice.title.hero;
    title = choice.title.index;
  }
  const ranked = src.ladder.played > 0;
  return {
    name: src.name.trim() || 'Player',
    hero,
    body,
    backdrop: backdropEarned(choice.backdrop, ranked ? src.ladder.peak : 0) ? choice.backdrop : DEFAULT_BACKDROP,
    titleHero,
    title,
    rank: ranked ? rankAt(src.ladder.rating) : -1,
    level: Math.max(1, src.level(hero)),
  };
};

/** The card as it goes to a match server: everything but the name, which the hello carries already. */
export const cardInfo = (view: CardView): CardInfo => {
  const { name: _name, ...info } = view;
  return info;
};

/** What a card is made from, as the game keeps it: the settings, and each hero's career and mastery. */
export interface CardKeeping {
  settings: Pick<Settings, 'card' | 'name' | 'hero' | 'body' | 'ladder'>;
  builds: Pick<Builds, 'career' | 'level' | 'titles' | 'title'>;
}

/** Where a card's makings come from in the game. */
export const sourcesOf = ({ settings, builds }: CardKeeping): CardSources => {
  const ladder = ladderFrom(settings.ladder) ?? newLadder();
  return {
    name: settings.name,
    menuHero: settings.hero,
    menuBody: settings.body,
    seconds: (hero) => builds.career(hero)?.seconds ?? 0,
    level: (hero) => builds.level(hero).level,
    titles: (hero) => builds.titles(hero),
    worn: (hero) => builds.title(hero),
    ladder: { rating: ladder.rating, peak: ladder.peak, played: ladder.played },
  };
};

/** The player's own card, as their choices and play make it now. */
export const myCard = (keeping: CardKeeping): CardView => cardOf(choiceFrom(keeping.settings.card) ?? DEFAULT_CHOICE, sourcesOf(keeping));
