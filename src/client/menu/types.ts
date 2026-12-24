// What the menu and the game (main.ts) say to each other: the menu's views and pages, what it asks of the game, and
// what the game hands it to show about a match, a pause or a map being raised.

import type { AbilitySlot, Body, HeroId } from '../../sim/data';
import type { BestStat } from '../../sim/career';
import type { GauntletChange } from '../../sim/gauntlet';
import type { SeasonChange } from '../../sim/season';
import type { Earned } from '../builds/store';
import type { ChallengeNews } from '../challenges/store';
import type { ResultRow } from '../hud/hud';
import type { LadderChange } from '../ladder/ladder';
import type { MatchedChange } from '../match/matched';
import type { Game, Settings } from '../settings';

export type MenuPage = 'campaign' | 'forge' | 'play' | 'heroes' | 'trials' | 'challenges' | 'career' | 'settings';
export type MenuView = 'title' | 'pages' | 'pause' | 'summary' | 'loading' | 'closed';

/** Tactile UI & HUD foley cue kinds (wired to `audio.uiSound` in Wave 2 / M4). */
export type UiSoundKind =
  | 'hover'
  | 'click'
  | 'tab'
  | 'hero-select'
  | 'equip'
  | 'queue'
  | 'ability-ready'
  | 'cooldown-denied'
  | 'unlock';

export interface MenuCallbacks {
  /** The big button: play what the menu shows, or go back to what is under way if it is the same. */
  onPlay(): void;
  /** Back into the sitting under way, just as it is, whatever the menu now shows. */
  onResume(): void;
  /** Out of the sitting under way, to the menu, with nothing under way. */
  onLeave(): void;
  onSettings(settings: Settings, changed: keyof Settings): void;
  onSoundTest(): void;
  /** The player picked a different mode, hero, version, build or bot strength, or typed a room code. The choice is already kept. */
  onChoice(): void;
  /** The player put on another title, or took one off, on the Heroes page. The choice is already kept. */
  onTitle?(): void;
  /** In a room of friends: the player asked for the room's next match to be played for `game`, on `map` for an objective mode. */
  onNext?(game: Game, map: string | null): void;
  /** A sound for the menu: pointing at something, pressing it, picking a hero, or a new rank on the ladder. */
  onUi?(what: 'hover' | 'press' | 'pick' | 'rank'): void;
  /** M4 tactile UI foley hook: hover, click, tab switch, hero select, equip, queue, or unlock. */
  onUiSound?(kind: UiSoundKind): void;
  /** The player hovered or focused an ability row/form on the Heroes page: triggers a 3D Stage preview flourish. */
  onPreviewAbility?(slot: AbilitySlot | number): void;
  /** The player pressed Sign in or Sign out, or is about to ('ready': the pointer came onto the button). */
  onAccount?(what: 'in' | 'out' | 'ready'): void;
  /** The hero behind the menu was dragged round, by this many radians. */
  onSpin?(by: number): void;
  /**
   * The guided first match: 'play' it (the menu has already chosen what it plays), 'skip' the offer of it, or
   * 'hide' the guide in the match under way.
   */
  onGuide?(what: 'play' | 'skip' | 'hide'): void;
  /**
   * A hero's trial (src/client/trials/): 'start' it from the Trials page or 'again' from its result or the pause,
   * 'stay' in the practice yard once it is done, or see 'list' of every trial.
   */
  onTrial?(what: 'start' | 'again' | 'stay' | 'list', hero: HeroId): void;
  /** The menu-only Codex drawer opened or closed. */
  onCodex?(open: boolean): void;
  /** Called whenever a dynamic Campaign or Hearth Forge menu page is shown so it can render live state. */
  onRenderPage?(page: MenuPage, container: HTMLElement): void;
  /** Opens the Hearth Forge page directly on a specific sub-tab (e.g. 'forge' or 'chronicle'). */
  onOpenForge?(subTab?: 'forge' | 'talents' | 'chronicle'): void;
  /** Opens the in-spawn Tactical Item Store overlay directly from the pause menu. */
  onOpenStore?(): void;
  /** Opens the in-spawn Quick Champion Swap overlay directly from the pause menu. */
  onOpenSwap?(): void;
}

/** How the Play page offers the guided first match: a banner to someone new, a small link to anyone else. */
export type GuideOffer = 'banner' | 'link';

/** How a match went, for the summary. */
export interface MatchResult {
  outcome: 'won' | 'lost' | 'draw';
  ours: number;
  theirs: number;
  rows: ResultRow[];
  /** What was played, such as "Ember Run on Vowbridge". */
  title: string;
  /** The hero the player played it as. */
  hero: HeroId;
  body: Body;
  /** A line under the score, such as when the next match starts. */
  note?: string;
  /** What the big button says. "Play again" if left out. */
  again?: string;
  /** What the match was worth toward the hero's next form, if anything. */
  earned?: Earned;
  /** What the match did toward the day's and the week's challenges. */
  challenges?: readonly ChallengeNews[];
  /** The counts that beat the player's best: over every hero, and as this hero only. */
  bests?: { ever: readonly BestStat[]; hero: readonly BestStat[] };
  /** How long the player's oath burned in the match, all told and at the longest, in seconds, and how many times it caught. */
  oath?: { burned: number; longest: number; times: number };
  /** What a ranked match did to the player's place on the ladder. */
  ladder?: LadderChange;
  /** What a bout of the Gauntlet did to the run. */
  gauntlet?: GauntletChange;
  /** Where a match left bots that match the player, and where the next starts them. */
  matched?: MatchedChange;
  /** What the match did on the season's track. */
  season?: SeasonChange;
}

/** What the pause says about the sitting under way. */
export interface PauseInfo {
  /** "Paused", or "Menu" online, where the match goes on. */
  title: string;
  /** What is being played and how it stands, such as "Ember Run on Vowbridge, 2 to 1". */
  line: string;
  /** What leaving is called: "Leave match", "Leave room", "Leave the yard". */
  leave: string;
  /**
   * What leaving costs, where it costs something, such as "The match ends here, and nothing from it counts.":
   * then the first press says so and only a second press leaves. Without it one press leaves.
   */
  cost?: string;
}

/** Optional right-anchored Chronicles Campaign Boss Briefing Dossier rendered on Chapter loading screens. */
export interface LoadingBriefing {
  archetype: string;
  archetypeLabel: string;
  accentHex: string;
  playerPower: number;
  recommendedPower: number;
  readinessLabel: string;
  readinessCls: 'dominant' | 'ready' | 'challenging' | 'perilous';
  orderLabel?: string;
  orderAccent?: string;
  trophyName?: string;
  trophyRarityLabel?: string;
  trophyColor?: string;
  trophyOwned?: boolean;
  parText: string;
  bestText: string;
}

/** What a loading screen shows while a map is raised or a server answers. */
export interface LoadingInfo {
  /** The map's id, for its picture, or '' for none. */
  map: string;
  /** The map's name, or the place: "Vowbridge", "Practice yard". */
  name: string;
  /** What will be played there: "Ember Run", "Online match". */
  kind: string;
  /** What is happening: "Raising the map", "Finding your room". */
  step: string;
  /** Optional Campaign Boss subtitle line shown beneath the Chapter title. */
  boss?: string;
  /** Optional Campaign Boss vow / lore quote shown on the Chapter loading screen. */
  quote?: string;
  /** Optional Chapter-specific tactical boss tip overriding the random general tip. */
  tip?: string;
  /** Optional right-anchored Boss Briefing & Power Readiness dossier card for Chronicles chapters. */
  briefing?: LoadingBriefing;
}
