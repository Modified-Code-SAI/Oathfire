// One glyph for each of the forty abilities, drawn in a 48 x 48 box.
// Simple original shapes in each hero's own two colours, so the row of five
// tells you at a glance whose kit you are holding.

import { HERO_DATA, type AbilitySlot, type HeroId } from '../../sim/data';

const INK = '#140e0a';
const STEEL = '#cfcad8';
const WOOD = '#8a5a34';
const BONE = '#efe8d2';

/** Each hero's deep colour and light colour. */
export const HERO_COLORS: Record<HeroId, [string, string]> = {
  warrior: ['#e0662a', '#ffe0a0'],
  templar: ['#f2b632', '#fff3c4'],
  pyromancer: ['#ff7a2a', '#ffd98a'],
  necromancer: ['#58c66a', '#d8ffd0'],
  rogue: ['#9a5ce6', '#e6d4ff'],
  druid: ['#6fb53a', '#e4f7a8'],
  cleric: ['#3fcdb8', '#e8fff6'],
  shaman: ['#4f8df0', '#d6e8ff'],
};

const edge = `stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"`;
const p = (d: string, fill: string, more = ''): string => `<path d="${d}" fill="${fill}" ${edge} ${more}/>`;
/** A line drawn in colour over a wider line of ink, so it reads on any background. */
const line = (d: string, color: string, width = 3.4): string =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width + 3.4}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (cx: number, cy: number, r: number, fill: string, ry = r): string => `<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${ry}" fill="${fill}" ${edge}/>`;
const turned = (degrees: number, body: string): string => `<g transform="rotate(${degrees} 24 24)">${body}</g>`;

const chevrons = (a: string, b: string): string =>
  p('M5 9h9l12 15-12 15H5l12-15z', b) + p('M22 9h9l12 15-12 15h-9l12-15z', a);
const shield = (a: string, b: string): string =>
  p('M24 4l16 5v13c0 11-7 18-16 22-9-4-16-11-16-22V9z', a) + p('M24 10l10 3v9c0 8-4 12-10 15z', b);
const ring = (a: string): string =>
  `<circle cx="24" cy="24" r="17" fill="none" stroke="${INK}" stroke-width="7.4"/><circle cx="24" cy="24" r="17" fill="none" stroke="${a}" stroke-width="4"/>`;
const blade = (fill: string, wide = 5): string => p(`M24 3l${wide} 24h-${wide * 2}z`, fill);
const skull = (b: string, eyes: string): string =>
  p('M24 6c-10 0-16 7-16 15 0 6 3 9 6 11v8h20v-8c3-2 6-5 6-11 0-8-6-15-16-15z', b) +
  dot(17, 22, 4, eyes) + dot(31, 22, 4, eyes) + p('M24 27l-2.4 5h4.8z', INK) +
  `<path d="M19 35v5M24 35v5M29 35v5" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`;
const paw = (a: string, b: string): string =>
  p('M24 24c7 0 12 6 12 12 0 5-5 6-12 6s-12-1-12-6c0-6 5-12 12-12z', a) +
  dot(9, 21, 4.4, b, 5.6) + dot(18.5, 12, 4.4, b, 5.8) + dot(29.5, 12, 4.4, b, 5.8) + dot(39, 21, 4.4, b, 5.6);
const totem = (a: string, b: string, emblem: string): string =>
  p('M15 5h18v11H15z', a) + p('M11 16h26v12H11z', WOOD) + p('M15 28h18v15H15z', a) +
  dot(19.5, 10.5, 2, INK) + dot(28.5, 10.5, 2, INK) + p('M17 22h14', 'none') + p('M20 33h8v5h-8z', b) + emblem;

/** The glyphs, by the name the book of numbers gives each ability. */
const GLYPHS: Record<string, (a: string, b: string) => string> = {
  // Warrior.
  hurledAxe: (a) => p('M11 40l4 4 21-25-4-4z', WOOD) + p('M25 10c6-6 14-6 19-1-5 3-7 8-6 14-6 1-11-1-15-5z', STEEL) + p('M38 12c-3 3-4 7-3 10', 'none', `stroke="${a}"`),
  raiseShield: (a, b) => shield(a, b),
  rallyingRoar: (a, b) => p('M5 18h7l9-8v28l-9-8H5z', b) + line('M27 17a10 10 0 0 1 0 14', a) + line('M33 11a19 19 0 0 1 0 26', a) + line('M39 6a27 27 0 0 1 0 36', a, 2.8),
  bullRush: (a, b) => chevrons(a, b),
  avalanche: (a, b) => p('M17 3h14v16h8L24 35 9 19h8z', a) + line('M4 43h40', b, 2.6) + line('M12 42l-5-7M36 42l5-7', b, 2.2),
  // Templar.
  sunhammer: (a, b) => p('M22 21l5-3 14 23-5 3z', WOOD) + p('M8 11l15-8 7 13-15 8z', a) + p('M12 12l8-4 3 6-8 4z', b),
  lightwall: (a, b) => p('M6 7h10v35H6z', b) + p('M19 7h10v35H19z', a) + p('M32 7h10v35H32z', b) + line('M4 43h40', b, 2.4),
  sunward: (a, b) => ring(a) + [0, 45, 90, 135, 180, 225, 270, 315].map((t) => turned(t, p('M24 13l2.6 6h-5.2z', b))).join('') + dot(24, 24, 4.2, b),
  radiantStep: (a, b) => chevrons(a, b),
  aegis: (a, b) => p('M5 38a19 19 0 0 1 38 0z', a) + p('M12 36a12 12 0 0 1 12-12', 'none', `stroke="${b}" stroke-width="3"`) + line('M3 39h42', b, 2.6),
  // Pyromancer.
  cinderBolt: (a, b) => p('M25 4c5 9 14 15 14 26a15 15 0 0 1-30 0c0-8 6-12 8-20 3 3 5 3 8-6z', a) + `<path d="M24 23c3 4 6 6 6 10a6 6 0 0 1-12 0c0-4 4-6 6-10z" fill="${b}"/>`,
  flameLance: (a, b) => p('M5 43l6-12 20-20 6 6-20 20z', a) + p('M28 6l15-2-2 15z', b) + `<path d="M9 20l4 2M26 37l2 4M6 30l3 1" stroke="${b}" stroke-width="1.8" stroke-linecap="round"/>`,
  frostRing: () => `<g ${edge} fill="#d4f4ff">${[0, 60, 120, 180, 240, 300].map((t) => `<path d="M24 1l5 9h-10z" transform="rotate(${t} 24 24)"/>`).join('')}</g><circle cx="24" cy="24" r="12" fill="none" stroke="${INK}" stroke-width="7"/><circle cx="24" cy="24" r="12" fill="none" stroke="#7fd8ff" stroke-width="4"/><circle cx="24" cy="24" r="3.5" fill="#d4f4ff" stroke="${INK}" stroke-width="2"/>`,
  emberstep: (a, b) => chevrons(a, b),
  cinderfall: (a, b) => p('M44 3L8 22l17 17z', a) + `<path d="M38 9L17 23l8 8z" fill="${b}"/><circle cx="16" cy="32" r="11" fill="#b8402a" stroke="${INK}" stroke-width="1.8"/><circle cx="13" cy="29" r="3" fill="${a}"/><circle cx="20" cy="36" r="2" fill="#7c2a1e"/>`,
  // Necromancer.
  marrowLance: (a) => p('M42 4L31 31 6 44 17 19z', BONE) + p('M42 4L24 24 6 44', 'none', `stroke="${a}"`),
  witheringGrasp: (a, b) => line('M33 16c-10-1-1 12-14 14', a) + dot(36, 12, 7, b) + dot(13, 35, 9, a) + dot(13, 35, 3.4, b),
  raiseThralls: (a) => skull(BONE, a),
  gravewalk: (a, b) => line('M5 13c6-7 12 7 19 0s13 7 19 0', b) + line('M5 24c6-7 12 7 19 0s13 7 19 0', a) + line('M5 35c6-7 12 7 19 0s13 7 19 0', b),
  ossuaryGiant: (a) => p('M9 14L3 2l12 6z', a) + p('M39 14l6-12-12 6z', a) + skull(BONE, '#7a5cc8'),
  // Rogue.
  throwingKnives: (a) => p('M40 4c2 9-4 20-15 28l-6-6C27 15 31 8 40 4z', STEEL) + p('M13 22l13 13-3 3-13-13z', a) + p('M14 30l4 4-8 10-6-6z', WOOD),
  venomFan: () => turned(-34, blade('#7fd13a')) + turned(34, blade('#7fd13a')) + blade('#c8f58a') + dot(24, 37, 6, '#3f8f1e'),
  nightshroud: (a, b) => p('M31 3a21 21 0 1 0 14 30A17 17 0 0 1 31 3z', a) + dot(36, 12, 1.8, b) + dot(41, 21, 1.4, b),
  duskstep: (a, b) => chevrons(a, b),
  killingMark: (a, b) => p('M24 3l21 21-21 21L3 24z', a) + p('M10 24q14-13 28 0-14 13-28 0z', b) + dot(24, 24, 2.6, INK, 6),
  // Druid.
  thornVolley: (a, b) => turned(-30, blade(a, 3.4)) + turned(30, blade(a, 3.4)) + blade(b, 3.4) + dot(24, 37, 5, WOOD),
  brambleHide: (a, b) => shield(WOOD, '#a9743f') + p('M24 12c8 5 9 14 0 22-9-8-8-17 0-22z', a) + `<path d="M24 15v17" stroke="${b}" stroke-width="1.8" stroke-linecap="round"/>`,
  snaringRoots: (a) => p('M8 43c0-10 1-18 6-24 0 9 1 17 4 24z', WOOD) + p('M19 43c0-15 2-26 8-35-1 13 0 25 4 35z', a) + p('M32 43c0-8 2-14 7-19-1 7 0 13 2 19z', WOOD) + line('M4 43h40', '#a9743f', 2.4),
  direCat: (a, b) => paw(a, b),
  elderbear: (a) => paw(WOOD, '#a9743f') + [[9, 14], [18.5, 4.5], [29.5, 4.5], [39, 14]].map(([x, y]) => p(`M${x! - 2.2} ${y! + 3}l2.2-6 2.2 6z`, a)).join(''),
  // Cleric.
  rebuke: (a, b) => p('M24 2l6 16 16 6-16 6-6 16-6-16-16-6 16-6z', b) + p('M24 13l3 8 8 3-8 3-3 8-3-8-8-3 8-3z', a),
  mendingLight: (a, b) => p('M18 5h12v13h13v12H30v13H18V30H5V18h13z', b) + p('M21 9h6v12h12v6H27v12h-6V27H9v-6h12z', a, 'stroke="none"'),
  vigil: (a, b) => ring(a) + p('M21 13h6v8h8v6h-8v8h-6v-8h-8v-6h8z', b),
  wingedVow: (a, b) => p('M5 31c4-15 17-25 38-27-2 6-6 9-10 11 4 0 6 1 8 2-4 5-9 7-14 8 3 1 4 2 5 3-9 6-19 7-27 3z', b) + p('M9 30c6-2 13-7 19-14M13 34c6-1 12-4 17-8', 'none', `stroke="${a}"`),
  chorusOfDawn: (a, b) => [0, 45, 90, 135, 180, 225, 270, 315].map((t) => turned(t, p('M24 2l4 10h-8z', b))).join('') + dot(24, 24, 10, a) + dot(24, 24, 4.5, b),
  // Shaman.
  skyfork: (a, b) => p('M29 2L10 25h10l-5 21 23-27H27z', b) + p('M29 2L18 22', 'none', `stroke="${a}"`),
  wellspringTotem: (a, b) => totem('#3fcdb8', b, p('M40 4c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z', '#8ff0e0')),
  graniteTotem: (a, b) => totem('#d99a3a', b, p('M40 5l6 7-6 9-6-9z', '#ffd98a')),
  galeleap: (a, b) => turned(-90, chevrons(a, b)),
  thunderhead: (a, b) => totem(a, b, p('M42 2l-8 11h5l-3 9 10-12h-5z', '#fff3a8')),
};

/** The drawing for one ability, ready to put in a 48 x 48 viewBox. */
export const abilityIcon = (hero: HeroId, slot: AbilitySlot): string => {
  const [a, b] = HERO_COLORS[hero];
  const glyph = GLYPHS[HERO_DATA[hero].slots[slot]];
  return glyph ? glyph(a, b) : chevrons(a, b);
};

/** A small mark for each of the four roles. */
export const ROLE_MARKS = {
  bulwark: p('M24 5l15 5v12c0 10-6 17-15 21-9-4-15-11-15-21V10z', '#b9c4d6'),
  striker: p('M24 3l7 14 15 2-11 11 3 15-14-7-14 7 3-15L2 19l15-2z', '#ffb05a'),
  prowler: p('M40 4c2 10-5 22-17 30l-6-6C24 16 30 8 40 4z', '#c9a8ff') + p('M13 26l9 9-9 9-8-1-1-8z', '#8a5ce0'),
  mender: p('M18 5h12v13h13v12H30v13H18V30H5V18h13z', '#8ff0d0'),
} as const;
