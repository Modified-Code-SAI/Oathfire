// The guided first match: a short list of things to do in a real match against easy bots, each ticked off
// as the player does it. Nothing here touches the rules: the frame code tells the guide what the player did
// (`see`), and the card (card.ts) shows the list.
//
// The goals can be done in any order. The one the card points to is the first not yet done, so a player who
// does nothing is led down the list, and one who does everything at once sees it all ticked.

import { DEFAULT_KEYS, type Keys, firstKey, keysHtml, shownPad } from '../keys';
import type { Game } from '../settings';

export type GoalId = 'move' | 'jump' | 'leave' | 'hit' | 'alt' | 'q' | 'f' | 'ring' | 'cart' | 'ult';

/** The ability buttons a goal asks the player to press. */
export type GuideSlot = 'alt' | 'q' | 'f' | 'ult';

export interface Goal {
  id: GoalId;
  /** A few words for the goal's line on the card: "Jump", "Flame Wave". */
  label: string;
  /** The key the goal is done with, shown at the end of its line, or '' for none. */
  key: string;
  /** What to do, in full, shown under the line of the goal the card points to. Keys are wrapped in <kbd>. */
  text: string;
  done: boolean;
}

/** What the player did since the last look, as the frame code saw it. */
export interface GuideSight {
  /** Metres walked or run on the ground. */
  moved: number;
  jumped: boolean;
  /** True while they run at double speed out of their gate, toward the fight. */
  hasty: boolean;
  /** Their blow landed on an enemy hero. */
  hit: boolean;
  /** Abilities they used. */
  used: ReadonlySet<GuideSlot>;
  /** Standing in the objective's ring. */
  inRing: boolean;
  /** Beside their own team's cart while it rolls toward the enemy gate. */
  atCart: boolean;
}

/** The names of the player's abilities, by the button they are on, for the card to name. */
export type GuideNames = Readonly<Record<'primary' | GuideSlot, string>>;

/** How far a player walks before moving counts as learnt. */
export const WALK = 8;

/** The first key of an action, by name, for the end of a goal's line, or its controller button while one is in use. */
const first = (keys: Keys, action: keyof Keys): string => firstKey(keys, action);

/** The goals for a match of `game`, naming the player's own abilities and the keys they have put them on. */
export const goalsFor = (game: Game, names: GuideNames, keys: Keys = DEFAULT_KEYS): Goal[] => {
  const k = (action: keyof Keys): string => keysHtml(keys, action);
  const moves = (['forward', 'left', 'back', 'right'] as const).map((action) => first(keys, action));
  const goals: Array<[GoalId, string, string, string]> = [
    shownPad()
      ? ['move', 'Move and look', '', "Move with the left stick and look round over your hero's shoulder with the right stick."]
      : ['move', 'Move and look', moves.join(''), `Move with ${k('forward')} ${k('left')} ${k('back')} ${k('right')} and look round over your hero's shoulder with the mouse.`],
    ['jump', 'Jump', first(keys, 'jump'), `Jump with ${k('jump')}.`],
  ];
  if (game !== 'skirmish') goals.push(['leave', 'Leave your gate', '', 'Head out toward the fight. You run at double speed until you are near it.']);
  goals.push(
    ['hit', 'Hit an enemy', first(keys, 'fire'), `Hit an enemy hero with ${k('fire')}: ${names.primary}.`],
    ['alt', names.alt, first(keys, 'alt'), `Use ${k('alt')}: ${names.alt}.`],
    ['q', names.q, first(keys, 'q'), `Use ${k('q')}: ${names.q}.`],
    ['f', names.f, first(keys, 'f'), `Use ${k('f')}: ${names.f}.`],
  );
  if (game === 'emberRun') {
    goals.push(['ring', 'Light the shrine', '', 'Stand in the ring round the shrine with your team to light it.']);
    goals.push(['cart', 'Push the cart', '', 'Once your team lights the shrine, walk beside your fire cart to push it to the enemy gate.']);
  } else if (game === 'stronghold') {
    goals.push(['ring', 'Hold the ring', '', 'Stand in the lit ring with your team to take it and hold it.']);
  } else if (game === 'signalFires') {
    goals.push(['ring', 'Light a fire', '', 'Stand in the ring round one of the three fires until it burns in your colour. It keeps scoring after you leave.']);
  }
  goals.push(['ult', names.ult, first(keys, 'ult'), `Your ultimate fills as you fight. When the ring round ${k('ult')} is full, press ${k('ult')}: ${names.ult}.`]);
  return goals.map(([id, label, key, text]) => ({ id, label, key, text, done: false }));
};

/** What the card says of the ultimate once it is full, for the first time the player has one to use. */
export const ultReadyText = (names: GuideNames, keys: Keys = DEFAULT_KEYS): string => `Your ultimate is ready. Press ${keysHtml(keys, 'ult')}: ${names.ult}.`;

/** Gentle camera perspective tip shown after basic combat steps, celebrating Over-the-Shoulder while noting the toggle. */
export const cameraTipText = (keys: Keys = DEFAULT_KEYS): string =>
  shownPad()
    ? `Over-the-Shoulder view: press ${keysHtml(keys, 'camera')} any time to switch to First-Person.`
    : `Over-the-Shoulder view: press ${keysHtml(keys, 'camera')} or roll the mouse wheel any time to switch views.`;

const COMBAT_GOALS: ReadonlySet<GoalId> = new Set<GoalId>(['hit', 'alt', 'q', 'f']);

/** True once the player has cleared basic movement/combat steps and has not yet finished every goal. */
export const shouldShowCameraTip = (goals: readonly Goal[]): boolean => {
  if (goals.length === 0 || goals.every((g) => g.done)) return false;
  let doneCount = 0;
  let moved = false;
  let hit = false;
  let combatDone = false;
  for (const g of goals) {
    if (!g.done) continue;
    doneCount++;
    if (g.id === 'move') moved = true;
    if (g.id === 'hit') hit = true;
    if (COMBAT_GOALS.has(g.id)) combatDone = true;
  }
  return (moved && hit) || (combatDone && doneCount >= 3);
};

/** The goals about the hero's own buttons, which change with the hero. */
const SLOT_GOALS: ReadonlySet<GoalId> = new Set<GoalId>(['alt', 'q', 'f', 'ult']);

export class Guide {
  readonly goals: Goal[];
  private walked = 0;
  /** True once the player has been seen running out of their gate. */
  private ran = false;

  constructor(game: Game, names: GuideNames, keys: Keys = DEFAULT_KEYS) {
    this.goals = goalsFor(game, names, keys);
  }

  /** The goal the card points to: the first not done yet, or null once all are. */
  get current(): Goal | null {
    return this.goals.find((g) => !g.done) ?? null;
  }

  get finished(): boolean {
    return this.goals.every((g) => g.done);
  }

  /**
   * Takes over what was done in another guide for the same player, as when they change hero mid-match. The
   * goals about the hero's own buttons start again, as the buttons are new.
   */
  carry(from: Guide): void {
    for (const goal of this.goals) {
      if (SLOT_GOALS.has(goal.id)) continue;
      if (from.goals.some((g) => g.id === goal.id && g.done)) goal.done = true;
    }
    this.walked = Math.max(this.walked, from.walked);
    this.ran ||= from.ran;
  }

  /** Takes in what the player did. Returns the goals this ticked off, in the list's order. */
  see(s: GuideSight): GoalId[] {
    this.walked += s.moved;
    if (s.hasty) this.ran = true;
    const met: Record<GoalId, boolean> = {
      move: this.walked >= WALK,
      jump: s.jumped,
      // Out of the gate: seen running, and now near enough the fight to run at the usual pace.
      leave: this.ran && !s.hasty,
      hit: s.hit,
      alt: s.used.has('alt'),
      q: s.used.has('q'),
      f: s.used.has('f'),
      ring: s.inRing,
      cart: s.atCart,
      ult: s.used.has('ult'),
    };
    const ticked: GoalId[] = [];
    for (const goal of this.goals) {
      if (goal.done || !met[goal.id]) continue;
      goal.done = true;
      ticked.push(goal.id);
    }
    return ticked;
  }
}

/** Whether the guide has been seen through or turned down, kept in this browser. */
export type GuideState = 'new' | 'done' | 'skipped';

const KEY = 'oathfire.guide.v1';

export const guideState = (store: Pick<Storage, 'getItem'> | null = safeStorage()): GuideState => {
  try {
    const kept = store?.getItem(KEY);
    return kept === 'done' || kept === 'skipped' ? kept : 'new';
  } catch {
    // A browser that will not let its storage be read (some do, with cookies blocked) is a browser new to the guide.
    return 'new';
  }
};

export const keepGuideState = (state: Exclude<GuideState, 'new'>, store: Pick<Storage, 'setItem'> | null = safeStorage()): void => {
  try {
    store?.setItem(KEY, state);
  } catch {
    // A browser that keeps nothing offers the guide again next time, which does no harm.
  }
};

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
