// The season track: a free track of rewards climbed by playing, a new one each month. Every match played to its
// end gives season points, by the minutes played and a win, and so does every challenge finished; each 1,200
// points is a step, and each step gives something: a title or a backdrop to wear on the player's card, a crest of
// the season beside their name, or mastery for the hero they played.
//
// A season is a calendar month (by the clock at Greenwich, so it turns at the same moment for everyone), and each
// has a theme of four, in turn: Embers, Frost, Storm, Bloom. A theme's titles and backdrops are its own, so they
// come back a year later; one already earned then gives mastery instead. A season's crest is its own for ever.
//
// What is earned is kept for good: the points of this season, and every reward ever earned, as a line of text in
// the settings that an account carries. The match server reads it too, to check what a signed-in player's card
// shows (src/sim/card.ts).

/** The four themes, in the order the seasons take them. */
export const THEMES = [
  { id: 'embers', name: 'Embers', colour: '#ff8a3a' },
  { id: 'frost', name: 'Frost', colour: '#8fd8ff' },
  { id: 'storm', name: 'Storm', colour: '#b9a6ff' },
  { id: 'bloom', name: 'Bloom', colour: '#ff9ccf' },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];
export type Theme = (typeof THEMES)[number];

/** How the track is climbed. */
export const SEASON = {
  /** Steps on a season's track. */
  steps: 25,
  /** Points to each step. */
  stepPoints: 1200,
  /** Points for each minute of a match played, up to `mostMinutes` of it. */
  perMinute: 20,
  mostMinutes: 15,
  /** Points for a win, and for a bout of the Gauntlet won, which is over in a minute or two. */
  win: 100,
  boutWin: 50,
  /** Points for finishing a day's challenge, and the week's. */
  daily: 300,
  weekly: 1000,
  /** Mastery given instead of a title or backdrop already earned in an earlier season of the same theme. */
  again: 150,
} as const;

/** The titles of each theme, as worn on a card: earned in this order on its track. An id is never changed. */
export const SEASON_TITLES = [
  { id: 'emberheart', theme: 'embers', name: 'Emberheart' },
  { id: 'ashborn', theme: 'embers', name: 'the Ashborn' },
  { id: 'coalkeeper', theme: 'embers', name: 'Keeper of Coals' },
  { id: 'unthawed', theme: 'frost', name: 'the Unthawed' },
  { id: 'frostbound', theme: 'frost', name: 'Frostbound' },
  { id: 'winterwarden', theme: 'frost', name: 'Warden of Winter' },
  { id: 'stormborn', theme: 'storm', name: 'the Stormborn' },
  { id: 'cloudbreaker', theme: 'storm', name: 'Cloudbreaker' },
  { id: 'rainbringer', theme: 'storm', name: 'Bringer of Rain' },
  { id: 'evergreen', theme: 'bloom', name: 'the Evergreen' },
  { id: 'thornheart', theme: 'bloom', name: 'Thornheart' },
  { id: 'bloomsworn', theme: 'bloom', name: 'Bloomsworn' },
] as const satisfies ReadonlyArray<{ id: string; theme: ThemeId; name: string }>;
export type SeasonTitleId = (typeof SEASON_TITLES)[number]['id'];

/** The backdrops of each theme, in the order earned. Their pictures are painted by the game (src/client/card/card.css). */
export const SEASON_BACKDROPS = [
  { id: 'ashfall', theme: 'embers', name: 'Ashfall' },
  { id: 'forge', theme: 'embers', name: 'Forgeglow' },
  { id: 'rime', theme: 'frost', name: 'Rime' },
  { id: 'frostfall', theme: 'frost', name: 'Frostfall' },
  { id: 'stormfront', theme: 'storm', name: 'Stormfront' },
  { id: 'tempest', theme: 'storm', name: 'Tempest' },
  { id: 'petalfall', theme: 'bloom', name: 'Petalfall' },
  { id: 'meadow', theme: 'bloom', name: 'Meadow Dawn' },
] as const satisfies ReadonlyArray<{ id: string; theme: ThemeId; name: string }>;
export type SeasonBackdropId = (typeof SEASON_BACKDROPS)[number]['id'];

/** A season's crest comes in four metals, each from a step of its track. */
export const CREST_TIERS = [
  { id: 'bronze', name: 'Bronze' },
  { id: 'silver', name: 'Silver' },
  { id: 'gold', name: 'Gold' },
  { id: 'ember', name: 'Ember' },
] as const;

/** A step's reward as the track lays it out: the nth title or backdrop of the season's theme, a crest, or mastery. */
type Slot = { kind: 'title'; n: number } | { kind: 'backdrop'; n: number } | { kind: 'crest'; tier: number } | { kind: 'mastery'; points: number };

/** The track, step 1 first. Mastery is the hero's own: a match against bots gives 50 to 60. */
const TRACK: readonly Slot[] = [
  { kind: 'title', n: 0 },
  { kind: 'mastery', points: 60 },
  { kind: 'backdrop', n: 0 },
  { kind: 'mastery', points: 60 },
  { kind: 'crest', tier: 0 },
  { kind: 'mastery', points: 80 },
  { kind: 'mastery', points: 80 },
  { kind: 'title', n: 1 },
  { kind: 'mastery', points: 80 },
  { kind: 'crest', tier: 1 },
  { kind: 'mastery', points: 100 },
  { kind: 'mastery', points: 100 },
  { kind: 'backdrop', n: 1 },
  { kind: 'mastery', points: 100 },
  { kind: 'crest', tier: 2 },
  { kind: 'mastery', points: 120 },
  { kind: 'mastery', points: 120 },
  { kind: 'title', n: 2 },
  { kind: 'mastery', points: 120 },
  { kind: 'mastery', points: 140 },
  { kind: 'mastery', points: 140 },
  { kind: 'mastery', points: 140 },
  { kind: 'mastery', points: 160 },
  { kind: 'mastery', points: 160 },
  { kind: 'crest', tier: 3 },
];

/** A reward of a season's track, made out. */
export type SeasonReward =
  | { kind: 'title'; id: SeasonTitleId; name: string }
  | { kind: 'backdrop'; id: SeasonBackdropId; name: string }
  | { kind: 'crest'; crest: number; name: string }
  | { kind: 'mastery'; points: number; name: string };

/** The season a moment falls in: 1 is December 2026, the first, and each month after is the next. */
export const seasonAt = (when: Date): number => Math.max(1, (when.getUTCFullYear() - 2026) * 12 + when.getUTCMonth() - 10);

/** When a season starts, and when it ends (the next one's start). */
export const seasonStarts = (season: number): Date => new Date(Date.UTC(2026, 10 + season, 1));
export const seasonEnds = (season: number): Date => seasonStarts(season + 1);

export const themeOf = (season: number): Theme => THEMES[(((Math.max(1, Math.floor(season)) - 1) % THEMES.length) + THEMES.length) % THEMES.length]!;

/** A season's name, as the game shows it: "Season of Embers". */
export const seasonName = (season: number): string => `Season of ${themeOf(season).name}`;

/** A crest as one number: its season × 4 + its metal (0 bronze to 3 ember); -1 is none. */
export const crestCode = (season: number, tier: number): number => season * CREST_TIERS.length + tier;
export const crestOf = (code: number): { season: number; tier: number } => ({ season: Math.floor(code / CREST_TIERS.length), tier: code % CREST_TIERS.length });
export const crestName = (code: number): string => {
  const { season, tier } = crestOf(code);
  return `${CREST_TIERS[tier]?.name ?? ''} crest of Season ${season}`;
};
/** The highest crest code a card may claim: far past any season, so a number that is not one is caught. */
export const MOST_CREST = crestCode(999, CREST_TIERS.length - 1);

export const seasonTitleOf = (id: string): (typeof SEASON_TITLES)[number] | undefined => SEASON_TITLES.find((t) => t.id === id);
export const seasonBackdropOf = (id: string): (typeof SEASON_BACKDROPS)[number] | undefined => SEASON_BACKDROPS.find((b) => b.id === id);

/** The reward at a step of a season's track (step 1 first), or null past its end. */
export const rewardAt = (season: number, step: number): SeasonReward | null => {
  const slot = TRACK[step - 1];
  if (!slot) return null;
  const theme = themeOf(season).id;
  switch (slot.kind) {
    case 'title': {
      const t = SEASON_TITLES.filter((x) => x.theme === theme)[slot.n]!;
      return { kind: 'title', id: t.id, name: t.name };
    }
    case 'backdrop': {
      const b = SEASON_BACKDROPS.filter((x) => x.theme === theme)[slot.n]!;
      return { kind: 'backdrop', id: b.id, name: b.name };
    }
    case 'crest':
      return { kind: 'crest', crest: crestCode(season, slot.tier), name: crestName(crestCode(season, slot.tier)) };
    case 'mastery':
      return { kind: 'mastery', points: slot.points, name: `${slot.points} mastery` };
  }
};

/** Every reward of a season's track, step 1 first. */
export const trackOf = (season: number): SeasonReward[] => TRACK.map((_, i) => rewardAt(season, i + 1)!);

/** Where a player stands: the season their points are of, the points, and everything ever earned. */
export interface SeasonSave {
  /** The season `points` were earned in. */
  season: number;
  points: number;
  /** Titles and backdrops earned, by id, in any season. */
  owned: string[];
  /** The best crest of each season earned, by season. */
  crests: Record<number, number>;
}

export const newSeasonSave = (season: number): SeasonSave => ({ season, points: 0, owned: [], crests: {} });

const whole = (x: unknown, most: number): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(Math.floor(x), most) : 0);
const KNOWN = new Set<string>([...SEASON_TITLES.map((t) => t.id), ...SEASON_BACKDROPS.map((b) => b.id)]);
/** The most points a season can hold: the whole track and as much again. */
const MOST_POINTS = SEASON.steps * SEASON.stepPoints * 2;

/** A season save as the settings keep it, if the text is one. An empty line is a player who has not begun. */
export const seasonFrom = (text: unknown): SeasonSave | null => {
  if (typeof text !== 'string' || text.length > 2000) return null;
  if (text === '') return newSeasonSave(0);
  try {
    const o = JSON.parse(text) as unknown;
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return null;
    const r = o as Record<string, unknown>;
    const owned = Array.isArray(r.o) ? [...new Set(r.o.filter((x): x is string => typeof x === 'string' && KNOWN.has(x)))] : [];
    const crests: Record<number, number> = {};
    if (typeof r.k === 'object' && r.k !== null && !Array.isArray(r.k)) {
      for (const [key, tier] of Object.entries(r.k as Record<string, unknown>)) {
        const season = Number(key);
        if (Number.isInteger(season) && season >= 1 && season <= 999 && typeof tier === 'number' && Number.isInteger(tier) && tier >= 0 && tier < CREST_TIERS.length) crests[season] = tier;
      }
    }
    return { season: whole(r.s, 999), points: whole(r.p, MOST_POINTS), owned, crests };
  } catch {
    return null;
  }
};

export const seasonText = (save: SeasonSave): string => JSON.stringify({ s: save.season, p: save.points, o: save.owned, k: save.crests });

/** A save as it stands in a season: one from an earlier season keeps what it earned and starts the track afresh. */
export const seasonNow = (save: SeasonSave, season: number): SeasonSave =>
  save.season === season ? save : { season, points: 0, owned: [...save.owned], crests: { ...save.crests } };

/** The step reached with a count of points (0 before the first). */
export const stepAt = (points: number): number => Math.min(SEASON.steps, Math.floor(Math.max(0, points) / SEASON.stepPoints));

/** Season points for a match played to its end. */
export const matchPoints = (seconds: number, won: boolean, bout = false): number =>
  Math.round(Math.min(SEASON.mostMinutes, Math.max(0, seconds) / 60) * SEASON.perMinute) + (won ? (bout ? SEASON.boutWin : SEASON.win) : 0);

/** A reward as it was given: `again` if it was already earned in an earlier season, and paid mastery instead. */
export interface GivenReward {
  step: number;
  reward: SeasonReward;
  again: boolean;
}

/** What points did to the track: where it stood before and after, the rewards given, and the mastery they pay. */
export interface SeasonChange {
  before: SeasonSave;
  after: SeasonSave;
  gained: number;
  given: GivenReward[];
  mastery: number;
}

/** Adds points in a season, and gives the rewards of every step they reach. */
export const addPoints = (save: SeasonSave, season: number, gained: number): SeasonChange => {
  const before = seasonNow(save, season);
  const add = Math.max(0, Math.round(gained));
  const after: SeasonSave = { ...before, points: Math.min(MOST_POINTS, before.points + add), owned: [...before.owned], crests: { ...before.crests } };
  const given: GivenReward[] = [];
  let mastery = 0;
  for (let step = stepAt(before.points) + 1; step <= stepAt(after.points); step++) {
    const reward = rewardAt(season, step);
    if (!reward) break;
    let again = false;
    if (reward.kind === 'title' || reward.kind === 'backdrop') {
      if (after.owned.includes(reward.id)) {
        again = true;
        mastery += SEASON.again;
      } else after.owned.push(reward.id);
    } else if (reward.kind === 'crest') {
      const { tier } = crestOf(reward.crest);
      after.crests[season] = Math.max(after.crests[season] ?? -1, tier);
    } else mastery += reward.points;
    given.push({ step, reward, again });
  }
  return { before, after, gained: add, given, mastery };
};

/** Two copies of one player's season put together: everything either earned, and the points of the later season, the larger if the same. */
export const mergeSeason = (a: SeasonSave, b: SeasonSave): SeasonSave => {
  const crests: Record<number, number> = { ...b.crests };
  for (const [season, tier] of Object.entries(a.crests)) crests[Number(season)] = Math.max(tier, crests[Number(season)] ?? -1);
  const season = Math.max(a.season, b.season);
  const points = Math.max(a.season === season ? a.points : 0, b.season === season ? b.points : 0);
  return { season, points, owned: [...new Set([...a.owned, ...b.owned])], crests };
};

/** True if a save holds a title or backdrop. */
export const ownsReward = (save: SeasonSave | null, id: string): boolean => !!save && save.owned.includes(id);

/** True if a save holds a crest: its season's best is the same metal or finer. */
export const ownsCrest = (save: SeasonSave | null, code: number): boolean => {
  if (!save || code < 0) return code === -1;
  const { season, tier } = crestOf(code);
  return (save.crests[season] ?? -1) >= tier;
};

/** The crests a save holds, the best of each season, newest first. */
export const crestsHeld = (save: SeasonSave | null): number[] =>
  save ? Object.entries(save.crests).map(([season, tier]) => crestCode(Number(season), tier)).sort((x, y) => y - x) : [];
