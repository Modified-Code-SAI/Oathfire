// Player settings, remembered in the browser between visits.

export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  /** Mouse sensitivity, 1 to 100. */
  sensitivity: number;
  /** Horizontal field of view in degrees on a 16:9 screen. */
  fov: number;
  /** Master volume, 0 to 1. */
  volume: number;
  quality: Quality;
  /** True until the player picks a quality themselves; lets the game step down if frames are slow. */
  autoQuality: boolean;
  invertY: boolean;
  showFps: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 30,
  fov: 103,
  volume: 0.7,
  quality: 'high',
  autoQuality: true,
  invertY: false,
  showFps: false,
};

const KEY = 'oathfire.settings.v1';

export const loadSettings = (): Settings => {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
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

/** Radians of turn per mouse count at a given sensitivity. 30 is about 27 cm for a full turn at 800 DPI. */
export const radiansPerCount = (sensitivity: number): number => sensitivity * 0.0000246;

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
}

export const QUALITY: Record<Quality, QualityProfile> = {
  low: { pixelRatioCap: 1, msaa: 0, shadowMap: 1024, painterly: 0, bloom: false },
  medium: { pixelRatioCap: 1.25, msaa: 2, shadowMap: 2048, painterly: 2, bloom: true },
  high: { pixelRatioCap: 1.75, msaa: 4, shadowMap: 4096, painterly: 3, bloom: true },
};
