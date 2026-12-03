// The mark in the middle of the screen, as the player likes it: its shape, colour and size. The display and the
// Settings page's picture of it both take these from the page itself (`data-cross` and two CSS variables on it),
// so a change shows everywhere at once.

export type Crosshair = 'ring' | 'cross' | 'dot';
export type CrossColor = 'cream' | 'green' | 'cyan' | 'yellow' | 'pink';

/** The four strokes of the crosshair shaped as a cross, round the middle of an 80 by 80 box. */
const CROSS_LINES = 'M40 27.5v8M40 44.5v8M27.5 40h8M44.5 40h8';

/** The crosshair's marks in an 80 by 80 box, every shape's at once: the page's `data-cross` says which show (hud.css). */
export const CROSS_MARKS = `<circle class="ring-shadow" cx="40" cy="40" r="9"/><circle class="ring" cx="40" cy="40" r="9"/><path class="lines-shadow" d="${CROSS_LINES}"/><path class="lines" d="${CROSS_LINES}"/><circle class="dot" cx="40" cy="40" r="2.1"/>`;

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
