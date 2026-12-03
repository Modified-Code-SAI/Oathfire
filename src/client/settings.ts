// Player settings, remembered in the browser between visits.

import { type Body, HERO_IDS, type HeroId } from '../sim/data';
import type { ObjectiveMode } from '../sim/modes/types';
import { SYNCED_SETTINGS, type SyncedSetting, type SyncedSettings } from '../sim/progress';
import { HUD_WIDTHS, type HudWidth } from './hud/cues';

export type Quality = 'low' | 'medium' | 'high';
/** What can be played: the yard of dummies, a match against bots, or a match on a server with other people. */
export type Mode = 'practice' | 'skirmish' | 'online';
/** What a match against bots is played for: one of the objective modes, or a plain count of defeats. */
export type Game = ObjectiveMode | 'skirmish';
export const GAMES: readonly Game[] = ['emberRun', 'stronghold', 'skirmish'];
/** How well the bots on the other team play. */
export type Difficulty = 'easy' | 'normal' | 'hard';
/** Online without a room code: Quick play, in a room with other people, or a private room of one's own. */
export type RoomKind = 'quick' | 'private';

export interface Settings {
  /** Mouse speed, 1 to 100. See radiansPerCount for what the number means. */
  sensitivity: number;
  /** Horizontal field of view in degrees on a 16:9 screen. */
  fov: number;
  /** Master volume, 0 to 1. */
  volume: number;
  /** How loud the music is, 0 to 1, under the master volume. */
  music: number;
  quality: Quality;
  /** True until the player picks a quality themselves; lets the game step down if frames are slow. */
  autoQuality: boolean;
  invertY: boolean;
  showFps: boolean;
  /**
   * How far across a screen wider than 16:9 the display spreads: health, buttons and the list of defeats kept
   * to the middle 16:9 or 21:9 of it, or out at the very edges. Kept on this computer only, as it goes with the screen.
   */
  hudWidth: HudWidth;
  /** What the player last chose to play, and as whom. */
  mode: Mode;
  /** In a match against bots: what is played for, and on which map (by its id) when the game has a choice of them. */
  game: Game;
  map: string;
  hero: HeroId;
  body: Body;
  difficulty: Difficulty;
  /** The name other players see in an online match. Empty until the player types one. */
  name: string;
  /** Online, with no room code typed: Quick play, or a private room for friends. */
  roomKind: RoomKind;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 45,
  fov: 103,
  volume: 0.7,
  music: 0.6,
  quality: 'high',
  autoQuality: true,
  invertY: false,
  showFps: false,
  hudWidth: '16:9',
  mode: 'skirmish',
  game: 'emberRun',
  map: 'vowbridge',
  hero: 'pyromancer',
  body: 'female',
  difficulty: 'normal',
  name: '',
  roomKind: 'quick',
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
  if (typeof settings.music !== 'number' || !(settings.music >= 0 && settings.music <= 1)) settings.music = DEFAULT_SETTINGS.music;
  if (!HERO_IDS.includes(settings.hero)) settings.hero = DEFAULT_SETTINGS.hero;
  if (settings.body !== 'male' && settings.body !== 'female') settings.body = DEFAULT_SETTINGS.body;
  if (!['easy', 'normal', 'hard'].includes(settings.difficulty)) settings.difficulty = DEFAULT_SETTINGS.difficulty;
  if (!HUD_WIDTHS.includes(settings.hudWidth)) settings.hudWidth = DEFAULT_SETTINGS.hudWidth;
  return settings;
};

/** The settings that follow a signed-in player to any computer, as their account keeps them. */
export const syncedOf = (settings: Settings): SyncedSettings => {
  const synced: SyncedSettings = {};
  for (const key of SYNCED_SETTINGS) synced[key] = settings[key];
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
    let ok: boolean;
    switch (key) {
      case 'sensitivity': ok = within(value, 1, 100); break;
      case 'fov': ok = within(value, 80, 110); break;
      case 'volume': case 'music': ok = within(value, 0, 1); break;
      case 'invertY': case 'showFps': ok = typeof value === 'boolean'; break;
      case 'difficulty': ok = value === 'easy' || value === 'normal' || value === 'hard'; break;
      case 'name': ok = typeof value === 'string' && value.length <= 16; break;
    }
    if (!ok || settings[key] === value) continue;
    (settings as unknown as Record<string, unknown>)[key] = value;
    changed.push(key);
  }
  return changed;
};

export const loadSettings = (): Settings => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sound({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) });
    const old = localStorage.getItem(OLD_KEY);
    if (!old) return { ...DEFAULT_SETTINGS };
    // Keep the turning speed the player had already chosen. Anyone who had pushed the old
    // slider to its end wanted more than it could give, so they start from the new default.
    const parsed = JSON.parse(old) as Partial<Settings>;
    const settings = { ...DEFAULT_SETTINGS, ...parsed };
    if (typeof parsed.sensitivity === 'number') {
      settings.sensitivity = parsed.sensitivity >= 100 ? DEFAULT_SETTINGS.sensitivity : clampSpeed(parsed.sensitivity * OLD_SPEED_STEP);
    }
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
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

export interface QualityProfile {
  pixelRatioCap: number;
  msaa: number;
  shadowMap: number;
  /** Radius of the painterly filter in pixels. 0 turns it off. */
  painterly: number;
  bloom: boolean;
  /** Share of the grass that is drawn. */
  grass: number;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  low: { pixelRatioCap: 1, msaa: 0, shadowMap: 1024, painterly: 0, bloom: false, grass: 0.4 },
  medium: { pixelRatioCap: 1.25, msaa: 2, shadowMap: 2048, painterly: 2, bloom: true, grass: 0.7 },
  high: { pixelRatioCap: 1.75, msaa: 4, shadowMap: 4096, painterly: 3, bloom: true, grass: 1 },
};
