// The colours that tell friend from foe: the glow at the edge of a body, the band round a totem, a barrier, the
// ring and cart of an objective, and everything on the display marked as the enemy's. Friends are always blue.
// The display takes its colours from `data-foe` on the page.
//
// The enemy's colour can be chosen. Measured on pictures of a match with the usual simulations of colour
// blindness: to someone weak in red or green, the red glow sinks into the stone, grass and roofs (a difference
// of 10 to 23 against 50 to 70 for yellow), while yellow stays as far from the friends' blue as red does.
// Purple was tried and dropped: to those same players it is nearly the friends' blue. For blue-yellow colour
// blindness red is already the clearest.

export type FoeColor = 'red' | 'yellow';

type RGB = [number, number, number];

interface FoeTone {
  /** As the Settings page names it. */
  label: string;
  /** The glow at the edge of a foe's body, and a totem's band. */
  rim: number;
  /** The light of a foe's barrier and the edge of their effects, as the effects take it (0 to about 1). */
  fx: RGB;
  /** A foe's ring or cart, and a mark on a foe, bright enough to glow. */
  glow: RGB;
}

export const FOE_TONES: Readonly<Record<FoeColor, FoeTone>> = {
  red: { label: 'Red', rim: 0xff4a36, fx: [1.0, 0.22, 0.14], glow: [1.7, 0.42, 0.3] },
  yellow: { label: 'Yellow (colour blind)', rim: 0xffd21f, fx: [1.0, 0.8, 0.08], glow: [1.7, 1.3, 0.18] },
};

export const FOE_COLORS = Object.keys(FOE_TONES) as FoeColor[];

/** The team colours now in use. The foe's changes with the setting; read it each time, do not keep a copy. */
export const TEAM_COLORS: { friend: number; foe: number } = { friend: 0x5cbcff, foe: FOE_TONES.red.rim };
/** A foe's effects. Changed in place, so a reference to it stays good. */
export const FOE_FX: RGB = [...FOE_TONES.red.fx];
/** A foe's ring, cart or mark. Changed in place, so a reference to it stays good. */
export const FOE_GLOW: RGB = [...FOE_TONES.red.glow];

/** The enemy's colour now in use. */
export let foeColor: FoeColor = 'red';

/** Puts the enemy in `color` from now on, on the display at once and on anything in the world drawn after. */
export const setFoeColor = (color: FoeColor): void => {
  const tone = FOE_TONES[color] ?? FOE_TONES.red;
  foeColor = FOE_TONES[color] ? color : 'red';
  TEAM_COLORS.foe = tone.rim;
  FOE_FX.splice(0, 3, ...tone.fx);
  FOE_GLOW.splice(0, 3, ...tone.glow);
  if (typeof document !== 'undefined') document.documentElement.dataset.foe = foeColor;
};

/** Role/threat classes differentiated by silhouette shape so world reticles, pings, and HUD tags never rely on colour alone. */
export type MarkerRole = 'ally' | 'foe' | 'boss' | 'bounty' | 'hazard';

/** Canonical colorblind-safe silhouette shapes paired with team/threat colours. */
export type MarkerGlyphShape = 'chevron' | 'diamond' | 'crownHex' | 'stripedTri';

export interface MarkerShapeMeta {
  shape: MarkerGlyphShape;
  label: string;
  colorToken: string;
}

/** Shape-differentiated colorblind marker metadata shared by HUD tags, pings, and world reticles. */
export const MARKER_SHAPES: Readonly<Record<MarkerRole, MarkerShapeMeta>> = {
  ally: { shape: 'chevron', label: 'Ally chevron', colorToken: '#6db8ff' },
  foe: { shape: 'diamond', label: 'Enemy diamond', colorToken: 'var(--foe, #ff5a44)' },
  boss: { shape: 'crownHex', label: 'Boss crowned hex', colorToken: '#ffe6a3' },
  bounty: { shape: 'crownHex', label: 'Bounty crowned hex', colorToken: 'var(--foe-top, #ff8d78)' },
  hazard: { shape: 'stripedTri', label: 'Hazard striped triangle', colorToken: 'var(--foe, #ff5a44)' },
};

/** Whether shape-differentiated markers are currently shown on world tags and HUD overlays. */
export let shapeMarkersEnabled = true;

/** Enables or disables shape-differentiated colorblind markers on the document root immediately. */
export const setShapeMarkers = (enabled: boolean): void => {
  shapeMarkersEnabled = Boolean(enabled);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.shapeMarkers = shapeMarkersEnabled ? 'on' : 'off';
  }
};
