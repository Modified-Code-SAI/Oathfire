// Player settings, remembered in the browser between visits.

import { type Body, HERO_IDS, type HeroId } from '../sim/data';
import { BOT_LEVELS, type BotLevelId, type DuelSize, HOSTED_GAMES, ROOM_GAMES, type RoomGame } from '../sim/net/arena';
import { SYNCED_SETTINGS, type SyncedSetting, type SyncedSettings } from '../sim/progress';
import { HUD_SIZES, HUD_WIDTHS, type HudSize, type HudWidth } from './hud/cues';
import { NO_YARD_RULES, type YardRules, cleanYard } from './practice/yard';
import { isObject } from '../sim/checks';

/** How big subtitles are written (hud/subtitles.ts), or not at all. */
const SUBTITLE_SIZES = ['off', 'small', 'medium', 'large'] as const;
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number];
import { ASSIST_LEVELS, type AssistLevel } from './aim';
import { CROSS_COLORS, CROSSHAIRS, type CrossColor, type Crosshair } from './hud/crosshair';
import { type Keys, defaultKeys, keysFromText, keysText, soundKeys } from './keys';
import { FOE_COLORS, type FoeColor } from './teamColors';
import { choiceFrom } from './card/choice';
import { seasonFrom } from '../sim/season';
import { challengeSaveFrom } from '../sim/challengeSave';
import { type GauntletSave, gauntletFrom, gauntletText, newGauntlet } from '../sim/gauntlet';
import { ladderFrom } from './ladder/ladder';
import { matchedFrom } from './match/matched';
import { type View, isView } from './view/shoulderView';

export type Quality = 'lowest' | 'low' | 'medium' | 'high' | 'ultra';
/** The picture qualities, lightest first. */
export const QUALITIES: readonly Quality[] = ['lowest', 'low', 'medium', 'high', 'ultra'];
/** True for the name of a picture quality. */
export const isQuality = (name: unknown): name is Quality => QUALITIES.includes(name as Quality);
/** The next lighter picture quality, or null from the lightest. */
export const lighter = (quality: Quality): Quality | null => QUALITIES[QUALITIES.indexOf(quality) - 1] ?? null;

/**
 * Smart default picture quality for the visitor's device:
 * - Desktop (`!isTouch`): keeps `'high'` (or `'ultra'` on >= 1440p displays).
 * - Tablet (`isTouch && minDim >= 700`): defaults to `'medium'`.
 * - Small phone (`isTouch && minDim < 700`): defaults to `'low'`.
 */
export const defaultQualityForDevice = (isTouch: boolean, minDim: number): Quality => {
  const safeMin = Number.isFinite(minDim) && minDim > 0 ? minDim : 0;
  if (!isTouch) return safeMin >= 1440 ? 'ultra' : 'high';
  return safeMin >= 700 ? 'medium' : 'low';
};

/** How far to the sides a screen wider than 16:9 sees: all its width allows, or as far as a 21:9 or 16:9 screen would. */
export type WideView = 'all' | '21:9' | '16:9';
/** The wide views as the Settings page names them, and the widest shape of screen each shows in full. */
export const WIDE_VIEWS: ReadonlyArray<{ id: WideView; name: string; widest: number }> = [
  { id: 'all', name: 'All the screen allows', widest: Infinity },
  { id: '21:9', name: 'As wide as 21:9', widest: 21 / 9 },
  { id: '16:9', name: 'As wide as 16:9', widest: 16 / 9 },
];
/** The widest shape of screen a wide view shows in full, as width over height. */
export const widestOf = (view: WideView): number => (WIDE_VIEWS.find((v) => v.id === view) ?? WIDE_VIEWS[0]!).widest;
/** What can be played: the yard of dummies, a match against bots, or a match on a server with other people. */
export type Mode = 'practice' | 'skirmish' | 'online';
/**
 * What a match is played for: one of the objective modes, or a plain count of defeats. A private room online can
 * also be a duel or free play (`HOSTED`), which Quick play is not. A duel is also played against bots; free play is not.
 */
export type Game = RoomGame;
export const GAMES: readonly Game[] = ROOM_GAMES;
/** What only a private room is played for online: Quick play never opens one. */
export const HOSTED: readonly Game[] = HOSTED_GAMES;
/** What is only ever played online, in a private room: free play with friends. */
export const ONLINE_ONLY: readonly Game[] = ['freeplay'];
/** True if `game` can be played the way `settings` would play it: free play only in a private room, a duel not by Quick play. */
export const playable = (game: Game, settings: Pick<Settings, 'mode' | 'roomKind'>): boolean => {
  const privateRoom = settings.mode === 'online' && settings.roomKind === 'private';
  if (ONLINE_ONLY.includes(game)) return privateRoom;
  if (HOSTED.includes(game)) return privateRoom || settings.mode === 'skirmish';
  return true;
};
/** How well the bots on the other team play, easiest first: the same settings online, for a room's bots. */
export const DIFFICULTIES = BOT_LEVELS;
export type Difficulty = BotLevelId;
/** Online without a room code: Quick play, in a room with other people, or a private room of one's own. */
type RoomKind = 'quick' | 'private';

export interface Settings {
  /** Mouse speed, 1 to 100. See radiansPerCount for what the number means. */
  sensitivity: number;
  /** Horizontal field of view in degrees on a 16:9 screen. */
  fov: number;
  /** Master volume, 0 to 1. */
  volume: number;
  /** How loud the music is, 0 to 1, under the master volume. */
  music: number;
  /** How loud everything but the music is, 0 to 1, under the master volume. */
  effects: number;
  /** How loud the heroes' voices are, 0 to 1, under the effects. */
  voices: number;
  /** How loud the match announcer is, 0 (off) to 1, under the effects. */
  announcer: number;
  /** The player's heart is heard while their health is low. */
  heartbeat: boolean;
  /** The moments before the player falls are shown again over the shoulder of whoever brought them down, and the moment of the match at its end. */
  replays: boolean;
  /** A match against bots opens with a sweep over the map and both teams lined up: see intro/intro.ts. */
  intro: boolean;
  /** The practice yard's controls, as the player last left them: see practice/yard.ts. */
  yard: YardRules;
  /** What heroes say is written on the screen as they say it, at this size, or not at all: see hud/subtitles.ts. */
  subtitles: SubtitleSize;
  /** Which key or mouse button does what: see keys.ts. */
  keys: Keys;
  /** How much the view shakes at a blow or a blast, 0 (not at all) to 1 (as the game comes). */
  shake: number;
  /** How strongly the edges of sight light up at a sudden flash, 0 to 1. Tints that last, telling a state, are kept. */
  flashes: number;
  /** The mark in the middle of the screen: its shape, colour, and size in percent. */
  crosshair: Crosshair;
  crossColor: CrossColor;
  crossSize: number;
  /** The colour the enemy is shown in. Friends are always blue. */
  foeColor: FoeColor;
  /** Fog / Darkness Relief: caps fog density and lifts ambient & dark-armor visibility in Eclipse/twilight. */
  fogRelief: boolean;
  /** Reduced Motion: suppresses screen shockwave distortion and dampens UI animations. */
  reducedMotion: boolean;
  /** Shape-Differentiated Markers: shows ally chevron, foe diamond, boss/bounty crowned hex, and hazard striped triangle. */
  shapeMarkers: boolean;
  /** Gentle touch drag-look aim assist on tablets and phones. */
  touchAimAssist: boolean;
  quality: Quality;
  /** True until the player picks a quality themselves; lets the game step down if frames are slow. */
  autoQuality: boolean;
  invertY: boolean;
  /**
   * Where the player sees the match from: their hero's own eyes, or over the hero's shoulder from one of three
   * distances (view/shoulderView.ts). The mouse wheel changes it in play. Kept on this computer only.
   */
  view: View;
  /** The over-the-shoulder view last used, which the view key goes to from the hero's eyes. */
  viewOut: View;
  /** Action-driven camera pulls and framing shifts in over-the-shoulder view. Kept on this computer only. */
  dynamicCamera: boolean;
  /** How fast a controller's right stick turns the view, 1 to 100: see input.ts padTurnRate. Kept on this computer only, with the controller. */
  padLook: number;
  /** How much a controller's aim is helped (aim.ts). Kept on this computer only. */
  aimAssist: AssistLevel;
  /** The controller shakes at blows, blasts and hits. Kept on this computer only. */
  rumble: boolean;
  showFps: boolean;
  /**
   * The page sends the match server a short note when something breaks, and of how smoothly each match ran
   * (notes/notes.ts): never a name or an account. Kept on this computer only.
   */
  sendNotes: boolean;
  /**
   * How far across a screen wider than 16:9 the display spreads: health, buttons and the list of defeats kept
   * to the middle 16:9 or 21:9 of it, or out at the very edges. Kept on this computer only, as it goes with the screen.
   */
  hudWidth: HudWidth;
  /** How big health, the buttons, the score and the messages are drawn in a match. Kept on this computer only, as it goes with the screen. */
  hudSize: HudSize;
  /** How far to the sides a screen wider than 16:9 sees. Kept on this computer only, as it goes with the screen. */
  wideView: WideView;
  /** What the player last chose to play, and as whom. */
  mode: Mode;
  /** In a match against bots: what is played for, and on which map (by its id) when the game has a choice of them. */
  game: Game;
  map: string;
  hero: HeroId;
  body: Body;
  difficulty: Difficulty;
  /**
   * In a casual match against bots: true for bots that match the player (match/matched.ts), eased or sharpened as
   * matches go, in place of the `difficulty` setting.
   */
  matchBots: boolean;
  /**
   * Bots that match the player: where on the line from Super easy (0) to Extreme (5) the next match's bots start,
   * as the last matches left them; -1 before the first, when they start at the `difficulty` setting.
   */
  matched: number;
  /** In a match against bots: true for the ranked ladder, which chooses the objective, map and bots itself. */
  ranked: boolean;
  /** Where the player stands on the ranked ladder, as a line of text (ladder/ladder.ts). Empty before the first ranked match. */
  ladder: string;
  /** The name other players see in an online match. Empty until the player types one. */
  name: string;
  /** What the player has chosen for their card (card/choice.ts), as a line of text. Empty for the defaults. */
  card: string;
  /** Where the player stands on the season's track and every season reward earned (sim/season.ts), as a line of text. */
  season: string;
  /** In a match against bots: true for the Gauntlet, bout after bout one against one, which chooses the foe and bots itself. */
  gauntletOn: boolean;
  /** What the player has done in the Gauntlet (sim/gauntlet.ts), as a line of text. Empty before it is first chosen. */
  gauntlet: string;
  /** Where the player stands on the day's challenges and the week's (sim/challengeSave.ts), as a line of text. Empty before the first. */
  challenges: string;
  /** Online, with no room code typed: Quick play, or a private room for friends. */
  roomKind: RoomKind;
  /** A private room online: true for bots in the seats nobody plays, false for people only. Free play has its own. */
  roomBots: boolean;
  /** Free play online: true to have bots in the seats nobody plays. */
  freeBots: boolean;
  /** A duel: one against one, or two against two. */
  duelSize: DuelSize;
  /** A duel online: true to have bots in the seats nobody plays, false for people only. */
  duelBots: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 45,
  fov: 103,
  volume: 0.7,
  music: 0.6,
  effects: 1,
  voices: 1,
  announcer: 1,
  heartbeat: true,
  replays: true,
  intro: true,
  yard: { ...NO_YARD_RULES },
  subtitles: 'medium',
  keys: defaultKeys(),
  shake: 1,
  flashes: 1,
  crosshair: 'ring',
  crossColor: 'cream',
  crossSize: 100,
  foeColor: 'red',
  fogRelief: false,
  reducedMotion: false,
  shapeMarkers: true,
  touchAimAssist: true,
  quality: 'high',
  autoQuality: true,
  invertY: false,
  view: 'mid',
  viewOut: 'mid',
  dynamicCamera: true,
  padLook: 50,
  aimAssist: 'gentle',
  rumble: true,
  showFps: false,
  sendNotes: true,
  hudWidth: '16:9',
  hudSize: 'medium',
  wideView: 'all',
  mode: 'skirmish',
  game: 'emberRun',
  map: 'vowbridge',
  hero: 'pyromancer',
  body: 'female',
  difficulty: 'normal',
  matchBots: false,
  matched: -1,
  ranked: false,
  ladder: '',
  name: '',
  card: '',
  season: '',
  gauntletOn: false,
  gauntlet: '',
  challenges: '',
  roomKind: 'quick',
  roomBots: true,
  freeBots: false,
  duelSize: 1,
  duelBots: false,
};

const KEY = 'oathfire.settings.v2';
/** Settings saved before the mouse speed scale was widened. Read once, then left alone. */
const OLD_KEY = 'oathfire.settings.v1';
/** One step of the old mouse speed scale, in steps of the new one. */
const OLD_SPEED_STEP = 0.0000246 / 0.00006;

const clampSpeed = (value: number): number => Math.max(1, Math.min(100, Math.round(value)));

/** Puts back the default for any choice of play that is not one the game knows. */
const sound = (settings: Settings): Settings => {
  if (settings.mode !== 'practice' && settings.mode !== 'skirmish' && settings.mode !== 'online') settings.mode = DEFAULT_SETTINGS.mode;
  if (!GAMES.includes(settings.game)) settings.game = DEFAULT_SETTINGS.game;
  if (typeof settings.map !== 'string') settings.map = DEFAULT_SETTINGS.map;
  if (typeof settings.name !== 'string') settings.name = '';
  if (settings.roomKind !== 'quick' && settings.roomKind !== 'private') settings.roomKind = DEFAULT_SETTINGS.roomKind;
  // Free play is only ever a private room online, and a duel is a private room or a match against bots.
  if (!playable(settings.game, settings)) settings.game = 'skirmish';
  if (typeof settings.roomBots !== 'boolean') settings.roomBots = DEFAULT_SETTINGS.roomBots;
  if (typeof settings.freeBots !== 'boolean') settings.freeBots = DEFAULT_SETTINGS.freeBots;
  if (settings.duelSize !== 1 && settings.duelSize !== 2) settings.duelSize = DEFAULT_SETTINGS.duelSize;
  if (typeof settings.duelBots !== 'boolean') settings.duelBots = DEFAULT_SETTINGS.duelBots;
  const share = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
  // The oldest settings of all. A volume that is not a number stops the sound from starting and the music from
  // playing a frame; a mouse speed or field of view that is not one leaves nothing to look at.
  if (typeof settings.sensitivity !== 'number' || !(settings.sensitivity >= 1 && settings.sensitivity <= 100)) settings.sensitivity = DEFAULT_SETTINGS.sensitivity;
  if (typeof settings.fov !== 'number' || !(settings.fov >= 80 && settings.fov <= 110)) settings.fov = DEFAULT_SETTINGS.fov;
  if (!share(settings.volume)) settings.volume = DEFAULT_SETTINGS.volume;
  if (!isQuality(settings.quality)) settings.quality = DEFAULT_SETTINGS.quality;
  if (typeof settings.autoQuality !== 'boolean') settings.autoQuality = DEFAULT_SETTINGS.autoQuality;
  if (typeof settings.invertY !== 'boolean') settings.invertY = DEFAULT_SETTINGS.invertY;
  if (!isView(settings.view)) settings.view = DEFAULT_SETTINGS.view;
  if (!isView(settings.viewOut) || settings.viewOut === 'eye') settings.viewOut = DEFAULT_SETTINGS.viewOut;
  if (typeof settings.dynamicCamera !== 'boolean') settings.dynamicCamera = DEFAULT_SETTINGS.dynamicCamera;
  if (typeof settings.showFps !== 'boolean') settings.showFps = DEFAULT_SETTINGS.showFps;
  if (typeof settings.sendNotes !== 'boolean') settings.sendNotes = DEFAULT_SETTINGS.sendNotes;
  if (!share(settings.music)) settings.music = DEFAULT_SETTINGS.music;
  if (!share(settings.effects)) settings.effects = DEFAULT_SETTINGS.effects;
  if (!share(settings.voices)) settings.voices = DEFAULT_SETTINGS.voices;
  if (!share(settings.announcer)) settings.announcer = DEFAULT_SETTINGS.announcer;
  if (!share(settings.shake)) settings.shake = DEFAULT_SETTINGS.shake;
  if (!share(settings.flashes)) settings.flashes = DEFAULT_SETTINGS.flashes;
  settings.keys = soundKeys(settings.keys);
  if (!CROSSHAIRS.includes(settings.crosshair)) settings.crosshair = DEFAULT_SETTINGS.crosshair;
  if (!CROSS_COLORS.includes(settings.crossColor)) settings.crossColor = DEFAULT_SETTINGS.crossColor;
  if (typeof settings.crossSize !== 'number' || !(settings.crossSize >= 50 && settings.crossSize <= 150)) settings.crossSize = DEFAULT_SETTINGS.crossSize;
  if (!FOE_COLORS.includes(settings.foeColor)) settings.foeColor = DEFAULT_SETTINGS.foeColor;
  if (typeof settings.fogRelief !== 'boolean') settings.fogRelief = DEFAULT_SETTINGS.fogRelief;
  if (typeof settings.reducedMotion !== 'boolean') settings.reducedMotion = DEFAULT_SETTINGS.reducedMotion;
  if (typeof settings.shapeMarkers !== 'boolean') settings.shapeMarkers = DEFAULT_SETTINGS.shapeMarkers;
  if (typeof settings.touchAimAssist !== 'boolean') settings.touchAimAssist = DEFAULT_SETTINGS.touchAimAssist;
  if (typeof settings.heartbeat !== 'boolean') settings.heartbeat = DEFAULT_SETTINGS.heartbeat;
  if (typeof settings.replays !== 'boolean') settings.replays = DEFAULT_SETTINGS.replays;
  if (typeof settings.intro !== 'boolean') settings.intro = DEFAULT_SETTINGS.intro;
  settings.yard = cleanYard(settings.yard);
  if (!SUBTITLE_SIZES.includes(settings.subtitles)) settings.subtitles = DEFAULT_SETTINGS.subtitles;
  if (!WIDE_VIEWS.some((view) => view.id === settings.wideView)) settings.wideView = DEFAULT_SETTINGS.wideView;
  if (!HERO_IDS.includes(settings.hero)) settings.hero = DEFAULT_SETTINGS.hero;
  if (settings.body !== 'male' && settings.body !== 'female') settings.body = DEFAULT_SETTINGS.body;
  if (!DIFFICULTIES.includes(settings.difficulty)) settings.difficulty = DEFAULT_SETTINGS.difficulty;
  if (typeof settings.matchBots !== 'boolean') settings.matchBots = DEFAULT_SETTINGS.matchBots;
  if (settings.matched !== -1 && matchedFrom(settings.matched) === null) settings.matched = DEFAULT_SETTINGS.matched;
  if (typeof settings.ranked !== 'boolean') settings.ranked = DEFAULT_SETTINGS.ranked;
  if (ladderFrom(settings.ladder) === null) settings.ladder = DEFAULT_SETTINGS.ladder;
  if (choiceFrom(settings.card) === null) settings.card = DEFAULT_SETTINGS.card;
  if (seasonFrom(settings.season) === null) settings.season = DEFAULT_SETTINGS.season;
  if (typeof settings.gauntletOn !== 'boolean') settings.gauntletOn = DEFAULT_SETTINGS.gauntletOn;
  if (typeof settings.gauntlet !== 'string' || (settings.gauntlet !== '' && gauntletFrom(settings.gauntlet) === null)) settings.gauntlet = DEFAULT_SETTINGS.gauntlet;
  if (challengeSaveFrom(settings.challenges) === null) settings.challenges = DEFAULT_SETTINGS.challenges;
  if (!HUD_WIDTHS.includes(settings.hudWidth)) settings.hudWidth = DEFAULT_SETTINGS.hudWidth;
  if (!HUD_SIZES.includes(settings.hudSize)) settings.hudSize = DEFAULT_SETTINGS.hudSize;
  if (typeof settings.padLook !== 'number' || !(settings.padLook >= 1 && settings.padLook <= 100)) settings.padLook = DEFAULT_SETTINGS.padLook;
  if (!ASSIST_LEVELS.includes(settings.aimAssist)) settings.aimAssist = DEFAULT_SETTINGS.aimAssist;
  if (typeof settings.rumble !== 'boolean') settings.rumble = DEFAULT_SETTINGS.rumble;
  return settings;
};

/**
 * What the player has done in the Gauntlet, as the settings keep it. The first time, a run is drawn and kept, so
 * that the foes the menu shows are the ones the match then fights.
 */
export const keptGauntlet = (settings: Pick<Settings, 'gauntlet'>): GauntletSave => {
  const kept = gauntletFrom(settings.gauntlet);
  if (kept) return kept;
  const made = newGauntlet(Math.floor(Math.random() * 0xffffffff) + 1);
  settings.gauntlet = gauntletText(made);
  return made;
};

/** The settings that follow a signed-in player to any computer, as their account keeps them. */
export const syncedOf = (settings: Settings): SyncedSettings => {
  const synced: SyncedSettings = {};
  // The keys go as one line of text, as an account keeps only plain values.
  for (const key of SYNCED_SETTINGS) synced[key] = key === 'keys' ? keysText(settings.keys) : settings[key];
  return synced;
};

/**
 * Takes in the settings an account carries, leaving out any that are not sound.
 * @returns the names of those that changed.
 */
export const takeSynced = (settings: Settings, synced: SyncedSettings): SyncedSetting[] => {
  const changed: SyncedSetting[] = [];
  const within = (value: unknown, low: number, high: number): value is number => typeof value === 'number' && value >= low && value <= high;
  for (const key of SYNCED_SETTINGS) {
    const value = synced[key];
    if (key === 'keys') {
      if (typeof value !== 'string' || value === keysText(settings.keys)) continue;
      settings.keys = keysFromText(value);
      changed.push(key);
      continue;
    }
    let ok: boolean;
    switch (key) {
      case 'sensitivity': ok = within(value, 1, 100); break;
      case 'fov': ok = within(value, 80, 110); break;
      case 'volume': case 'music': case 'effects': case 'voices': case 'announcer': case 'shake': case 'flashes': ok = within(value, 0, 1); break;
      case 'crossSize': ok = within(value, 50, 150); break;
      case 'invertY': case 'showFps': case 'heartbeat': case 'matchBots':
      case 'fogRelief': case 'reducedMotion': case 'shapeMarkers':
        ok = typeof value === 'boolean';
        break;
      case 'matched': ok = value === -1 || matchedFrom(value) !== null; break;
      case 'difficulty': ok = (DIFFICULTIES as readonly unknown[]).includes(value); break;
      case 'name': ok = typeof value === 'string' && value.length <= 16; break;
      case 'ladder': ok = ladderFrom(value) !== null; break;
      case 'card': ok = choiceFrom(value) !== null; break;
      case 'season': ok = seasonFrom(value) !== null; break;
      case 'gauntlet': ok = typeof value === 'string' && gauntletFrom(value) !== null; break;
      case 'challenges': ok = challengeSaveFrom(value) !== null; break;
      case 'crosshair': ok = (CROSSHAIRS as readonly unknown[]).includes(value); break;
      case 'crossColor': ok = (CROSS_COLORS as readonly unknown[]).includes(value); break;
      case 'foeColor': ok = (FOE_COLORS as readonly unknown[]).includes(value); break;
    }
    if (!ok || settings[key] === value) continue;
    (settings as unknown as Record<string, unknown>)[key] = value;
    changed.push(key);
  }
  return changed;
};

/** What was kept, if it is settings at all: text that reads as a list or a word is not, and none of it is taken. */
const kept = (text: string): Partial<Settings> => {
  const read: unknown = JSON.parse(text);
  return isObject(read) ? (read as Partial<Settings>) : {};
};

export const loadSettings = (): Settings => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sound({ ...DEFAULT_SETTINGS, ...kept(raw) });
    const old = localStorage.getItem(OLD_KEY);
    if (!old) return sound({ ...DEFAULT_SETTINGS });
    // Keep the turning speed the player had already chosen. Anyone who had pushed the old
    // slider to its end wanted more than it could give, so they start from the new default.
    const parsed = kept(old);
    const settings = sound({ ...DEFAULT_SETTINGS, ...parsed });
    if (typeof parsed.sensitivity === 'number') {
      settings.sensitivity = parsed.sensitivity >= 100 ? DEFAULT_SETTINGS.sensitivity : clampSpeed(parsed.sensitivity * OLD_SPEED_STEP);
    }
    return settings;
  } catch {
    return sound({ ...DEFAULT_SETTINGS });
  }
};

export const saveSettings = (settings: Settings): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private windows may refuse storage. The game still works with defaults.
  }
};

/**
 * Radians of turn per mouse count at a given mouse speed. At the default of 45 a full turn
 * takes about 7 cm of mouse travel at 800 DPI; 12 gives the 27 cm that practised players like.
 */
export const radiansPerCount = (sensitivity: number): number => sensitivity * 0.00006;

/** Vertical field of view in degrees for the camera, from the 16:9 horizontal setting. */
export const verticalFov = (horizontalFov: number): number =>
  (2 * Math.atan(Math.tan((horizontalFov * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI;

/**
 * The vertical field of view in degrees for a screen `aspect` wide (width over height). A wider screen sees more
 * to the sides at the same height, up to `widest`; past that it sees no more to the sides, and less up and down.
 */
export const fittedFov = (vertical: number, aspect: number, widest: number): number =>
  aspect <= widest ? vertical : (2 * Math.atan(Math.tan((vertical * Math.PI) / 360) * (widest / aspect)) * 180) / Math.PI;

export interface QualityProfile {
  /**
   * The most dots drawn to each of the page's own, each way. A screen with finer dots than that has the picture
   * stretched over it. Under 1, fewer are drawn than even a plain screen has: 0.7 is half as many in all.
   */
  pixelRatioCap: number;
  msaa: number;
  shadowMap: number;
  bloom: boolean;
  /** Share of the grass that is drawn. */
  grass: number;
  /** Dynamic spell point-lights pre-allocated in the scene (0 disables). */
  spellLights: number;
  /** Maximum active persistent battle decals (0 disables). */
  decals: number;
  /** Multiplier on transient VFX spark/mote counts. */
  particles: number;
  /** Screen-space contact shadow / AO pass & subtle heat/impact post-FX (Ultra). */
  ultraPost: boolean;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  // For a computer that Low is still too much for: half the dots of Low, and less grass. A softer picture.
  lowest: { pixelRatioCap: 0.7, msaa: 0, shadowMap: 1024, bloom: false, grass: 0.25, spellLights: 0, decals: 0, particles: 0.45, ultraPost: false },
  low: { pixelRatioCap: 1, msaa: 0, shadowMap: 1024, bloom: false, grass: 0.4, spellLights: 0, decals: 0, particles: 0.65, ultraPost: false },
  medium: { pixelRatioCap: 1.25, msaa: 2, shadowMap: 2048, bloom: true, grass: 0.7, spellLights: 2, decals: 12, particles: 0.85, ultraPost: false },
  high: { pixelRatioCap: 1.75, msaa: 4, shadowMap: 4096, bloom: true, grass: 1, spellLights: 4, decals: 18, particles: 1.0, ultraPost: false },
  ultra: { pixelRatioCap: 2.0, msaa: 4, shadowMap: 4096, bloom: true, grass: 1.25, spellLights: 4, decals: 24, particles: 1.25, ultraPost: true },
};
