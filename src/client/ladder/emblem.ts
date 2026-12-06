// A rank's emblem: a shield in the rank's metal with a flame on it, rays about it from Gold up, and a pip below for
// each step climbed within the rank. Champion's shield burns, with a crown of flame over it. Drawn as a small picture
// in markup, so it is as sharp at any size as the page round it.

import type { Rank, Tier } from './ladder';

/** Each rank's colours: the light catching the metal, its body, and its shadow. */
export const TIER_COLORS: Readonly<Record<Tier, readonly [string, string, string]>> = {
  bronze: ['#f2b98a', '#b8703c', '#5a2f16'],
  silver: ['#f4f7fa', '#a9b5c2', '#46525e'],
  gold: ['#fff0b0', '#e2b23e', '#76500e'],
  platinum: ['#d4fff6', '#5ccab6', '#1b5a54'],
  diamond: ['#e0f0ff', '#6eaaff', '#213f8c'],
  champion: ['#fff2c4', '#ff8c2e', '#86190e'],
};

const SHIELD = 'M50 6 L86 18 C86 52 76 78 50 96 C24 78 14 52 14 18 Z';
const INNER = 'M50 15 L78 24.5 C78 51 70 72 50 86.5 C30 72 22 51 22 24.5 Z';
const FLAME = 'M50 30 C55 41 66 46 65 60 C64.4 70 58 76 50 76 C42 76 35.6 70 35 60 C34.6 51 41 47.6 43.4 40 C46 45 47.6 48 48 52 C51 46 51.6 38 50 30 Z';
const CROWN = 'M22 16 C24 4 30 0 29 -10 C36 -3 38 4 39 10 C42 0 45 -8 50 -22 C55 -8 58 0 61 10 C62 4 64 -3 71 -10 C70 0 76 4 78 16 Z';
/** A ray of light round the shields of Gold and up, pointing out from the shield's side. */
const LEAF = 'M0 0 C4 -5 11 -6 16 -3 C11 1 4 2 0 0 Z';
/** Where the rays sit up each side of the shield, and how they lean. */
const LEAVES: ReadonlyArray<readonly [number, number, number]> = [[18, 72, 120], [12, 58, 150], [10, 43, 175], [11, 28, 200]];

let made = 0;

/** The emblem of a rank, `size` pixels wide. */
export const emblem = (rank: Rank, size = 64): string => {
  const id = `rk${made++}`;
  const [light, body, shadow] = TIER_COLORS[rank.tier];
  const champion = rank.tier === 'champion';
  const pips = champion ? '' : [0, 1, 2].map((i) => {
    const x = 50 + (i - 1) * 14;
    return `<path d="M${x - 5} 104 L${x} 99 L${x + 5} 104 L${x} 109 Z" fill="${i <= rank.step ? light : 'rgba(0,0,0,0.45)'}" stroke="${shadow}" stroke-width="1.4"/>`;
  }).join('');
  // Gold and up shine, with a pair of rays more for each rank above Silver.
  const leaves = Math.min(LEAVES.length, Math.max(0, rank.index - 1));
  const laurel = LEAVES.slice(0, leaves).map(([x, y, turn]) =>
    `<path d="${LEAF}" transform="translate(${x} ${y}) rotate(${turn})" fill="${light}" stroke="${shadow}" stroke-width="1"/><path d="${LEAF}" transform="translate(${100 - x} ${y}) scale(-1 1) rotate(${turn})" fill="${light}" stroke="${shadow}" stroke-width="1"/>`).join('');
  const top = champion ? -26 : 0;
  return `<svg class="rank-emblem ${rank.tier}" viewBox="-6 ${top} 112 ${112 - top}" width="${size}" height="${Math.round((size * (112 - top)) / 112)}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}m" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="0.45" stop-color="${body}"/><stop offset="1" stop-color="${shadow}"/></linearGradient>
      <linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8dc"/><stop offset="0.5" stop-color="${champion ? '#ffd060' : light}"/><stop offset="1" stop-color="${champion ? '#ff5a1a' : body}"/></linearGradient>
    </defs>
    ${laurel}
    ${champion ? `<path d="${CROWN}" fill="url(#${id}f)" stroke="${shadow}" stroke-width="2" stroke-linejoin="round"/>` : ''}
    <path d="${SHIELD}" fill="url(#${id}m)" stroke="rgba(12,8,5,0.9)" stroke-width="3" stroke-linejoin="round"/>
    <path d="${INNER}" fill="${shadow}" fill-opacity="0.55" stroke="${light}" stroke-opacity="0.65" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="${FLAME}" fill="url(#${id}f)" stroke="${shadow}" stroke-width="1.6" stroke-linejoin="round"/>
    ${pips}
  </svg>`;
};
