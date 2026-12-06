// How the challenges look: the Challenges page in the menu, the small line on the dock that leads there, and the
// card in a match's summary that says what the match did toward them.

import './challenges.css';
import { ROLE_MARKS } from '../hud/icons';
import { type Challenge, timeLeft } from './challenges';
import type { ChallengeBoard, ChallengeNews, ChallengeView } from './store';

const svg = (body: string): string => `<svg class="ch-mark" viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;
const line = (d: string, colour: string, width = 4): string => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

/** A mark for what a challenge asks. */
const MARKS: Record<string, string> = {
  play: svg(line('M14 42V6', '#e8c79c') + '<path d="M14 7h22l-5 8 5 8H14z" fill="#ff9d42"/>'),
  win: svg('<path d="M14 6h20v10c0 7-4 12-10 12s-10-5-10-12z" fill="#ffd98a"/>' + line('M14 10H7c0 7 3 10 8 10M34 10h7c0 7-3 10-8 10M24 28v8M16 42h16', '#ffd98a', 3.4)),
  fight: svg(line('M9 7l22 22M39 7L17 29', '#ffd98a') + line('M12 34l5-5M36 34l-5-5M8 38l6-6M40 38l-6-6', '#ff9d42')),
  mend: svg(ROLE_MARKS.mender),
  game: svg('<path d="M24 4c3 9 13 13 13 25a13 13 0 0 1-26 0c0-7 4-10 6-15 1 4 3 6 5 6 0-6-1-11 2-16z" fill="#ff8a2a"/><path d="M24 24c2 5 7 7 7 13a7 7 0 0 1-14 0c0-4 3-6 4-9 1 2 2 3 3 3z" fill="#ffd98a"/>'),
  heroes: svg('<circle cx="17" cy="15" r="7" fill="#e8c79c"/><circle cx="32" cy="15" r="7" fill="#c9a8ff"/><path d="M4 40c0-9 6-15 13-15s13 6 13 15z" fill="#e8c79c"/><path d="M22 40c1-9 4-15 10-15 7 0 12 6 12 15z" fill="#c9a8ff"/>'),
};

const markOf = (c: Challenge): string => {
  switch (c.kind) {
    case 'role':
      return svg(ROLE_MARKS[c.role ?? 'bulwark']);
    case 'roles':
      return svg(ROLE_MARKS.bulwark);
    case 'finish':
      return MARKS.play!;
    case 'win':
      return MARKS.win!;
    case 'mend':
      return MARKS.mend!;
    case 'game':
    case 'games':
      return MARKS.game!;
    case 'heroes':
      return MARKS.heroes!;
    default:
      return MARKS.fight!;
  }
};

/** A number as the player reads it: "12,000". */
const num = (n: number): string => Math.round(n).toLocaleString('en-US');

const row = ({ challenge: c, count, done }: ChallengeView): string => `
  <div class="ch-row${done ? ' done' : ''}">
    ${markOf(c)}
    <div class="ch-main">
      <b>${c.words}</b>
      <span class="ch-bar"><i style="transform:scaleX(${(count / c.goal).toFixed(3)})"></i></span>
    </div>
    <span class="ch-n">${done ? 'Done' : `${num(count)} / ${num(c.goal)}`}</span>
    <span class="ch-pay">${done ? '&#10003;' : `+${c.reward}`}</span>
  </div>`;

/** The Challenges page. */
export const challengesPage = (board: ChallengeBoard): string => {
  const doneToday = board.daily.filter((d) => d.done).length;
  return `
    <h2 class="m-h">Challenges</h2>
    <div class="ch-group">
      <h3><span>Today</span><em>${doneToday} of ${board.daily.length} done</em><i>New ones in ${timeLeft(board.dayLeft)}</i></h3>
      ${board.daily.map(row).join('')}
    </div>
    <div class="ch-group week">
      <h3><span>This week</span><i>${timeLeft(board.weekLeft)} left</i></h3>
      ${row(board.weekly)}
    </div>
    <p class="ch-how">Each challenge pays mastery to the hero you finish it with, and season points. Matches against bots and online matches count when you play them to the end. Everyone has the same challenges each day.</p>`;
};

/** The dock's line: the season's step, if given, and how today's challenges stand, leading to the page. */
export const challengesDock = (board: ChallengeBoard, season?: string): string => {
  const pips = board.daily.map((d) => `<i class="${d.done ? 'on' : ''}"></i>`).join('');
  const done = board.daily.every((d) => d.done);
  const today = done ? 'All done today' : `${board.daily.filter((d) => d.done).length} of ${board.daily.length} today`;
  return season
    ? `<b>Season</b><span class="ch-step">${season}</span><span class="ch-pips">${pips}</span><span>${today}</span><em>&rsaquo;</em>`
    : `<b>Challenges</b><span class="ch-pips">${pips}</span><span>${today}</span><em>&rsaquo;</em>`;
};

/** The summary's card: what the match did toward each challenge, and what the finished ones paid. */
export const challengesNews = (news: readonly ChallengeNews[]): string => {
  if (!news.length) return '';
  const rows = news.map(({ challenge: c, from, to, finished }) => `
    <div class="ch-row${finished ? ' done' : ''}">
      ${markOf(c)}
      <div class="ch-main">
        <b>${c.words}</b>
        <span class="ch-bar"><u style="transform:scaleX(${(from / c.goal).toFixed(3)})"></u><i style="transform:scaleX(${(to / c.goal).toFixed(3)})"></i></span>
      </div>
      <span class="ch-n">${finished ? 'Done' : `${num(to)} / ${num(c.goal)}`}</span>
      <span class="ch-pay">${finished ? `+${c.reward} mastery` : ''}</span>
    </div>`);
  return `<div class="r-chal">${rows.join('')}</div>`;
};
