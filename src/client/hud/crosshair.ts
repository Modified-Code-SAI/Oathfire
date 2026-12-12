// The mark in the middle of the screen, as the player likes it: its shape, colour and size. The display and the
// Settings page's picture of it both take these from the page itself (`data-cross` and two CSS variables on it),
// so a change shows everywhere at once.

export type Crosshair = 'ring' | 'cross' | 'dot';
export type CrossColor = 'cream' | 'green' | 'cyan' | 'yellow' | 'pink';

/** The four strokes of the crosshair shaped as a cross, round the middle of an 80 by 80 box. */
const CROSS_LINES = 'M40 27.5v8M40 44.5v8M27.5 40h8M44.5 40h8';

/** The crosshair's marks in an 80 by 80 box, every shape's at once: the page's `data-cross` says which show (hud.css). */
export const CROSS_MARKS = `<circle class="mend-ring" cx="40" cy="40" r="15"/><circle class="ring-shadow" cx="40" cy="40" r="9"/><circle class="ring" cx="40" cy="40" r="9"/><path class="lines-shadow" d="${CROSS_LINES}"/><path class="lines" d="${CROSS_LINES}"/><circle class="dot" cx="40" cy="40" r="2.1"/>`;

/** Reactive crosshair bloom tuning: additive kick per shot and exponential recovery per second. */
export const CROSS_BLOOM = {
  kick: 0.45,
  max: 1.35,
  decay: 7.5,
  ringBase: 9,
  ringSpread: 4.5,
  lineSpread: 0.34,
} as const;

/** Adds shot bloom to the crosshair, clamped so rapid fire never obscures the target. */
export const addCrossBloom = (current: number, kick: number = CROSS_BLOOM.kick): number =>
  Math.min(CROSS_BLOOM.max, Math.max(0, current) + Math.max(0, kick));

/** Smoothly decays reactive crosshair bloom over `dt` seconds. */
export const stepCrossBloom = (current: number, dt: number): number => {
  if (current <= 0.001) return 0;
  const next = current * Math.exp(-Math.max(0, dt) * CROSS_BLOOM.decay);
  return next < 0.005 ? 0 : next;
};

/** Ring radius in SVG units for the current bloom level. */
export const crossRadius = (bloom: number): number => CROSS_BLOOM.ringBase + Math.max(0, bloom) * CROSS_BLOOM.ringSpread;

/** Cross line scale factor for the current bloom level. */
export const crossLineScale = (bloom: number): number => 1 + Math.max(0, bloom) * CROSS_BLOOM.lineSpread;

/** Each shape, as the Settings page names it. */
export const CROSSHAIR_NAMES: Readonly<Record<Crosshair, string>> = { ring: 'Ring and dot', cross: 'Cross', dot: 'Dot' };
export const CROSSHAIRS = Object.keys(CROSSHAIR_NAMES) as Crosshair[];

/** Each colour, with its name. None is red, which the enemy and the marks of hurt are shown in. */
export const CROSS_TONES: Readonly<Record<CrossColor, [name: string, color: string]>> = {
  cream: ['Cream', '#fff6e0'],
  green: ['Green', '#7dff6a'],
  cyan: ['Cyan', '#5cf2ff'],
  yellow: ['Yellow', '#fff03a'],
  pink: ['Pink', '#ff6fe3'],
};
export const CROSS_COLORS = Object.keys(CROSS_TONES) as CrossColor[];

/** Shows the crosshair as chosen, on the display and anywhere else it is drawn. */
export const showCrosshair = (choice: { crosshair: Crosshair; crossColor: CrossColor; crossSize: number }): void => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.cross = choice.crosshair;
  root.style.setProperty('--cross', (CROSS_TONES[choice.crossColor] ?? CROSS_TONES.cream)[1]);
  root.style.setProperty('--cross-size', `${choice.crossSize / 100}`);
};
