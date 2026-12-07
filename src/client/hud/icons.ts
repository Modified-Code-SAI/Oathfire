// The pictures and marks the display and the menu share: each hero's two colours, the painted picture of each
// ability, each hero's portrait, and a small mark for each role.

import { type AbilitySlot, type Body, type Build, type HeroId, STANDARD_BUILD, formOf } from '../../sim/data';

const INK = '#140e0a';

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

/**
 * The painted picture of an ability: `assets/icons/<name>.webp`, named as the book of numbers names the
 * ability. They were painted to show what each one does; `public/assets/icons/README.md` says how.
 */
export const pictureOf = (ability: string): string => `${import.meta.env.BASE_URL}assets/icons/${ability}.webp`;

const PORTRAITS = `${import.meta.env.BASE_URL}assets/portraits/`;
/** A hero's painted face, square, for lists and the dock. */
export const facePicture = (hero: HeroId, body: Body): string => `${PORTRAITS}${hero}_${body}_face.webp`;
/** A hero's painted portrait, tall, as the menu shows them while the game loads. */
export const tallPicture = (hero: HeroId, body: Body): string => `${PORTRAITS}${hero}_${body}.webp`;

/** The picture of the ability a hero has on one of their five buttons: the standard form, or the one a build puts there. */
export const abilityPicture = (hero: HeroId, slot: AbilitySlot, build: Readonly<Build> = STANDARD_BUILD): string => pictureOf(formOf(hero, slot, build));

/** Points a picture at a file, leaving it alone if it shows that one already. */
export const show = (image: HTMLImageElement, file: string): void => {
  if (image.getAttribute('src') !== file) image.src = file;
};

/** A small mark for each of the four roles. */
export const ROLE_MARKS = {
  bulwark: p('M24 5l15 5v12c0 10-6 17-15 21-9-4-15-11-15-21V10z', '#b9c4d6'),
  striker: p('M24 3l7 14 15 2-11 11 3 15-14-7-14 7 3-15L2 19l15-2z', '#ffb05a'),
  prowler: p('M40 4c2 10-5 22-17 30l-6-6C24 16 30 8 40 4z', '#c9a8ff') + p('M13 26l9 9-9 9-8-1-1-8z', '#8a5ce0'),
  mender: p('M18 5h12v13h13v12H30v13H18V30H5V18h13z', '#8ff0d0'),
} as const;
