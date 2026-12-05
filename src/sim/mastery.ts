// Mastery: how much a player has played each hero, as levels that keep climbing with every match, long after
// the last form is earned. The level puts a frame round the hero's face (bronze, silver, gold, then ember),
// and at some levels earns a title the player can wear by their name while playing that hero.
//
// Mastery is counted in the points matches already give toward forms (src/client/builds/store.ts), so it
// says how much a hero has been played and nothing else. It gives no strength.
//
// The match server reads it too, to know which titles a signed-in player has really earned.

import type { HeroId } from './data';

/** What each level costs: the first is quick, each after it a little more, up to a most. */
export const MASTERY = {
  /** Points from level 1 to level 2. A match against bots is worth 50 to 60. */
  first: 100,
  /** How much more each level costs than the one before. */
  step: 10,
  /** The most a level ever costs, reached at level 21. */
  most: 300,
} as const;

/** Points from `level` to the next. */
export const levelCost = (level: number): number => Math.min(MASTERY.most, MASTERY.first + MASTERY.step * (Math.max(1, level) - 1));

/** Where a count of mastery points stands. */
export interface MasteryLevel {
  /** From 1, with no end. */
  level: number;
  /** Points into this level. */
  into: number;
  /** Points this level takes to finish. */
  need: number;
}

/** The level a count of mastery points has reached. */
export const masteryOf = (points: number): MasteryLevel => {
  let level = 1;
  let left = Number.isFinite(points) ? Math.max(0, Math.floor(points)) : 0;
  // The first levels each cost more than the last, and are climbed one at a time.
  while (levelCost(level) < MASTERY.most && left >= levelCost(level)) {
    left -= levelCost(level);
    level++;
  }
  // From there every level costs the same, so the rest is one division. Counted a level at a time, a save that
  // claimed a count of points beyond all sense kept whoever read it counting for ever: the player's own game,
  // and the match server, which reads a signed-in player's save to see which title they may wear.
  if (levelCost(level) >= MASTERY.most && left >= MASTERY.most) {
    level += Math.floor(left / MASTERY.most);
    left %= MASTERY.most;
  }
  return { level, into: left, need: levelCost(level) };
};

/** The points that reach a level. */
export const pointsFor = (level: number): number => {
  let points = 0;
  for (let l = 1; l < level; l++) points += levelCost(l);
  return points;
};

export type Tier = 'bronze' | 'silver' | 'gold' | 'ember';

/** The frames, each from the level it starts at. Every title after the first comes with a new frame. */
export const TIERS: ReadonlyArray<{ id: Tier; name: string; from: number }> = [
  { id: 'bronze', name: 'Bronze', from: 1 },
  { id: 'silver', name: 'Silver', from: 8 },
  { id: 'gold', name: 'Gold', from: 15 },
  { id: 'ember', name: 'Ember', from: 25 },
];

/** The frame a level has earned. */
export const tierOf = (level: number): (typeof TIERS)[number] => {
  let tier = TIERS[0]!;
  for (const t of TIERS) if (level >= t.from) tier = t;
  return tier;
};

/** The levels that earn each of a hero's titles, in order. */
export const TITLE_LEVELS = [3, 8, 15, 25] as const;

/**
 * Each hero's titles, earned in order at TITLE_LEVELS. They fit both versions of the hero, and are named for the
 * hero's own abilities. A title is kept by its place in this list, so a title may be renamed but not moved.
 */
export const TITLES: Readonly<Record<HeroId, readonly [string, string, string, string]>> = {
  warrior: ['the Steadfast', 'Shield of the Line', 'Bull of the Pass', 'the Avalanche'],
  templar: ['the Sunlit', 'Wall of Light', 'Hammer of Noon', 'the Unfading Sun'],
  pyromancer: ['the Kindled', 'Kiln-Hearted', 'Sower of Ash', 'the Falling Sky'],
  necromancer: ['the Pale', 'Marrow-Reader', 'Keeper of Thralls', 'Hand of the Ossuary'],
  rogue: ['the Quiet', 'Duskwalker', 'the Unseen Knife', 'the Final Mark'],
  druid: ['the Rooted', 'Bramble-Skinned', 'Prowler of the Pines', 'the Elder Bear'],
  cleric: ['the Mending', 'Keeper of Vows', 'the Wakeful', 'Voice of the Dawn'],
  shaman: ['Gale-Rider', 'Totem-Carver', 'Fork of the Sky', 'the Thunderhead'],
};

/** How many of a hero's titles a level has earned. */
export const titlesAt = (level: number): number => TITLE_LEVELS.filter((at) => level >= at).length;

/** A title's name, or null if there is no such title. */
export const titleName = (hero: HeroId, index: number): string | null => TITLES[hero]?.[index] ?? null;

/** A title as sent over the wire: its place in a hero's titles if it is one, and otherwise -1, for none. */
export const cleanTitle = (raw: unknown): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < TITLE_LEVELS.length ? raw : -1;

/** True if `index` names a title that mastery points have earned for a hero. -1, for none, is always allowed. */
export const titleEarned = (points: number, index: number): boolean =>
  index === -1 || (Number.isInteger(index) && index >= 0 && index < titlesAt(masteryOf(points).level));
