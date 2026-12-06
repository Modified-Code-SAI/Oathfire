// A season's crest as it is drawn: a small shield in the metal earned on the season's track, bronze to ember,
// bearing the mark of the season's theme and its number. Worn beside the name on a player's card.

import './season.css';
import { CREST_TIERS, type ThemeId, crestName, crestOf, themeOf } from '../../sim/season';
import { hintAttrs } from '../menu/hints';

/** The mark of each theme, drawn in a 24 by 24 box. */
export const THEME_MARKS: Readonly<Record<ThemeId, string>> = {
  embers: '<path d="M12 2.5c1.6 4.4 6.3 6.6 6.3 12.1a6.3 6.3 0 0 1-12.6 0c0-3.4 1.9-5 2.9-7.3.5 1.9 1.4 2.9 2.4 2.9 0-2.9-.4-5.3 1-7.7z"/>',
  frost: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.3 4.2 12 6.6l2.7-2.4M9.3 19.8 12 17.4l2.7 2.4" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  storm: '<path d="M14.2 2 5.6 13.4h5.6L9.4 22l9-12.1h-5.7z"/>',
  bloom: '<circle cx="12" cy="6.4" r="3.6"/><circle cx="17.3" cy="10.3" r="3.6"/><circle cx="15.3" cy="16.6" r="3.6"/><circle cx="8.7" cy="16.6" r="3.6"/><circle cx="6.7" cy="10.3" r="3.6"/><circle cx="12" cy="12" r="2.6" fill="#fff3c4"/>',
};

/** Each metal's colours: its rim, and the light along it. */
const METALS: ReadonlyArray<[string, string]> = [
  ['#a8683a', '#f0b27a'],
  ['#9aa3ae', '#f4f7fb'],
  ['#c8962c', '#ffe9a0'],
  ['#ff6a1e', '#ffd36a'],
];

/** A crest, drawn at a size in ems (its height). Empty for none. */
export const crestHtml = (code: number, size = 1): string => {
  if (code < 0) return '';
  const { season, tier } = crestOf(code);
  const theme = themeOf(season);
  const [rim, light] = METALS[Math.min(tier, METALS.length - 1)]!;
  const id = `cg${code}`;
  return `<i class="sn-crest t-${CREST_TIERS[tier]?.id ?? 'bronze'}" style="font-size:${size}em;--rim:${rim};--light:${light};--theme:${theme.colour}" role="img"${hintAttrs(crestName(code))}>
    <svg viewBox="0 0 32 36" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="0.55" stop-color="${rim}"/><stop offset="1" stop-color="${light}"/></linearGradient></defs>
      <path d="M16 1.5 29.5 6.4v10.4c0 9-6.4 15.1-13.5 17.7C8.9 31.9 2.5 25.8 2.5 16.8V6.4z" fill="#1a120c" stroke="url(#${id})" stroke-width="2.4"/>
      <path d="M16 5.2 26.2 9v7.6c0 6.9-4.6 11.6-10.2 13.8-5.6-2.2-10.2-6.9-10.2-13.8V9z" fill="var(--theme)" opacity="0.16"/>
      <g transform="translate(7.5 5) scale(0.71)" fill="var(--theme)" stroke="var(--theme)">${THEME_MARKS[theme.id]}</g>
      <text x="16" y="28.4" text-anchor="middle" font-size="7.4" font-weight="800" fill="${light}" font-family="var(--body, sans-serif)">${season}</text>
    </svg>
  </i>`;
};
