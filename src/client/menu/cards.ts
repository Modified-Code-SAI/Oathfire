// What the menu calls the things a player chooses between, and the small marks it draws beside them: the maps, what
// a match is played for, the sizes of duel, the bot settings and the three ways to play.

import { given } from '../../sim/data';
import { DUEL, type DuelSize, isObjective, isRaidGame } from '../../sim/net/arena';
import type { Difficulty, Game, Mode } from '../settings';
import { esc } from '../text';

/** A small mark, drawn in a box 48 by 48. */
export const svg = (body: string, cls = ''): string => `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;

/** Inline painted SVG art for The Ashen Crucible so map cards and loading screens render crisply with zero 404s. */
const CRUCIBLE_ART_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 160'%3E" +
  "%3Cdefs%3E%3ClinearGradient id='sky' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0' stop-color='%231c0d14'/%3E%3Cstop offset='.55' stop-color='%23591f16'/%3E%3Cstop offset='1' stop-color='%23ff7a2a'/%3E%3C/linearGradient%3E" +
  "%3CradialGradient id='glow' cx='50%25' cy='85%25' r='55%25'%3E%3Cstop offset='0' stop-color='%23ffe082' stop-opacity='.95'/%3E%3Cstop offset='.5' stop-color='%23ff6a22' stop-opacity='.55'/%3E%3Cstop offset='1' stop-color='%23140a08' stop-opacity='0'/%3E%3C/radialGradient%3E%3C/defs%3E" +
  "%3Crect width='320' height='160' fill='url(%23sky)'/%3E%3Crect width='320' height='160' fill='url(%23glow)'/%3E" +
  "%3Cpath d='M0 160V92l34-18 18 12V46l24-14 14 16v42l22-6V32l48-20 48 20v52l22 6V48l14-16 24 14v40l18-12 34 18v68z' fill='%23160f0d'/%3E" +
  "%3Cpath d='M138 118l22-56 22 56z' fill='%23ff9e42' opacity='.72'/%3E%3Crect y='136' width='320' height='24' fill='%23ff6a22' opacity='.82'/%3E%3Cpath d='M0 144q40-6 80 0t80 0 80 0 80 0v16H0z' fill='%23ffe082' opacity='.55'/%3E%3C/svg%3E";

export interface MapCard {
  id: string;
  name: string;
  line: string;
  /** True for raid-only sanctuary maps (The Ashen Crucible). */
  raid?: boolean;
}

/** The maps an objective or raid match can be played on, as the menu shows them. Each has a small picture in assets/maps. */
export const MAP_CARDS: ReadonlyArray<MapCard> = [
  { id: 'vowbridge', name: 'Vowbridge', line: 'A town on a great stone bridge.' },
  { id: 'bellgarth', name: 'Bellgarth', line: 'An abbey on a vine hill.' },
  { id: 'harrowmill', name: 'Harrowmill', line: 'A mill among the wheat.' },
  { id: 'fanewood', name: 'Fanewood', line: 'An old temple in a beech wood.' },
  { id: 'hewnhollow', name: 'Hewnhollow', line: 'A stone quarry cut deep into the land.' },
  { id: 'crucible', name: 'The Ashen Crucible', line: 'A volcanic sanctuary ringed by magma, seat of the Ashen Sovereign.', raid: true },
];
/** What a match is played for and where, in a few words: "Ember Run on Vowbridge", "Skirmish", "Duel", "Siege of the Ashen Crown · The Ashen Crucible". */
export const whereText = (game: Game, map: string): string => {
  if (!GAME_CARDS[game]) return GAME_CARDS.skirmish.name;
  if (isRaidGame(game)) {
    const place = MAP_CARDS.find((m) => m.id === (map || 'crucible'))?.name ?? 'The Ashen Crucible';
    return `${GAME_CARDS[game].name} · ${place}`;
  }
  if (!isObjective(game)) return GAME_CARDS[game].name;
  return `${GAME_CARDS[game].name} on ${MAP_CARDS.find((m) => m.id === map)?.name ?? map}`;
};
export const mapPicture = (id: string): string => (id === 'crucible' ? CRUCIBLE_ART_SVG : `${import.meta.env.BASE_URL}assets/maps/${id}.webp`);
/** A wide picture of a map, drawn by the game, for the screen shown while it is raised. */
export const loadingPicture = (id: string): string => (id === 'crucible' ? CRUCIBLE_ART_SVG : `${import.meta.env.BASE_URL}assets/maps/${id}-wide.webp`);

/** What can be played for in a match against bots or online, as the menu names and tells them. */
export const GAME_CARDS: Readonly<Record<Game, { name: string; line: string }>> = {
  emberRun: { name: 'Ember Run', line: 'Light the shrine, then push its fire to their gate. First to four.' },
  stronghold: { name: 'Stronghold', line: 'Hold the lit ring. It moves, so nobody can dig in.' },
  signalFires: { name: 'Signal Fires', line: 'Light and hold three fires at once. Hold all three to score twice as fast.' },
  skirmish: { name: 'Skirmish', line: 'No objective, in the Proving Yard. First to fifty defeats.' },
  duel: { name: 'Duel', line: `One against one, or two against two, in the Proving Yard. First to ${DUEL.target[1]} defeats, or ${DUEL.target[2]} two against two.` },
  freeplay: { name: 'Free play', line: 'The practice yard with friends: dummies, no score, no clock. Change hero anywhere, and try any form.' },
  raid: { name: 'Siege of the Ashen Crown', line: '1–5P Co-op Raid in The Ashen Crucible. Break two seals, draft Oath Boons, and topple Malrik.' },
  raidPvPvE: { name: 'Crownfall (3v3vBoss)', line: 'Two 3-hero squads race Crucible seals for Crown Relics, contest Malrik, and hold Extraction.' },
};

/** A duel by its size, as the menu names it: "1v1 Duel", "2v2 Duel". */
export const duelName = (size: number): string => `${size}v${size} Duel`;

/** The two sizes of duel, as the menu offers them. */
export const DUEL_CARDS: Readonly<Record<DuelSize, { name: string; line: string }>> = {
  1: { name: '1v1', line: 'You against one' },
  2: { name: '2v2', line: 'You and a team mate against two' },
};

/** The bot settings, as the menu names and tells them. */
export const LEVELS: Readonly<Record<Difficulty, { name: string; line: string }>> = {
  superEasy: { name: 'Super easy', line: 'Their bots aim loosely, pause between shots and are slow with abilities. For learning a hero.' },
  easy: { name: 'Easy', line: 'Their bots are slow to react, often miss, and hold their fire now and then.' },
  normal: { name: 'Normal', line: 'A fair fight for someone who knows their hero.' },
  tough: { name: 'Tough', line: 'Quick, steady bots that pick their targets and dodge.' },
  hard: { name: 'Hard', line: 'Sharp bots that finish off the hurt and get out of trouble.' },
  extreme: { name: 'Extreme', line: 'Their bots at their very best, and your team mates a step behind.' },
};

/** A bot setting's name, as the menu shows it. */
export const levelName = (level: Difficulty): string => LEVELS[level].name;
/** Said under the bot settings online, where they set how well a room's bots play. */
export const ONLINE_LEVELS = 'Online, this is for bots facing a team of people. With people on both teams, every bot plays as a team mate does.';

/** Marks for the three ways to play: crossed blades, a shield of many, and a practice dummy. */
export const MODE_MARKS: Record<Mode, string> = {
  skirmish: svg('<path d="M9 7l22 22M39 7L17 29" stroke="#ffd98a" stroke-width="4" stroke-linecap="round"/><path d="M12 34l5-5M36 34l-5-5M8 38l6-6M40 38l-6-6" stroke="#ff9d42" stroke-width="4" stroke-linecap="round"/>'),
  online: svg('<circle cx="24" cy="24" r="16" fill="none" stroke="#bfe6ff" stroke-width="3.2"/><path d="M8 24h32M24 8c-7 8-7 24 0 32M24 8c7 8 7 24 0 32" fill="none" stroke="#bfe6ff" stroke-width="2.6"/>'),
  practice: svg('<circle cx="24" cy="12" r="6" fill="#e8c79c"/><path d="M24 18v22M12 24h24M16 44h16" stroke="#e8c79c" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="28" r="5" fill="none" stroke="#ff7a2a" stroke-width="2.6"/>'),
};

/** Google's mark, which their sign-in buttons carry. */
export const GOOGLE_MARK = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

/** A hero's given name. */
export const shortName = (name: string): string => esc(given(name));
