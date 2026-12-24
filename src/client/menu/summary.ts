// How a match went, as the menu's summary draws it: the banner, the player's own counts as tiles, what the match was
// worth (forms, mastery, the ladder, the Gauntlet, challenges, the season), the top plays and both teams' tables.
// menu.ts puts it on the page, fits it to the screen and listens to its buttons.

import { type Body, HERO_DATA, type HeroId, ROLE_NAMES, heroName } from '../../sim/data';
import { masteryOf, titleName, titlesAt } from '../../sim/mastery';
import { TALLY_KEYS } from '../../sim/tally';
import { levelBadge, wornTitle } from '../builds/mastery';
import { type Builds, EARNING, type Earned } from '../builds/store';
import { challengesNews } from '../challenges/view';
import { gauntletNews } from '../gauntlet/view';
import { type ResultRow, TALLY_NAMES, teamTables } from '../hud/hud';
import { HERO_COLORS, facePicture } from '../hud/icons';
import { ladderNews } from '../ladder/view';
import { matchedNews } from '../matched/view';
import { seasonNews } from '../season/view';
import { esc, whole } from '../text';
import { shortName } from './cards';
import { playsList, type topPlays } from './plays';
import type { MatchResult } from './types';

/**
 * What the player did in a match, as tiles: defeats, assists, falls and damage always; healing and shielding only
 * when they did some. A tile is marked when no one in the match did more of it.
 */
const statTiles = (rows: readonly ResultRow[], bests?: MatchResult['bests'], name = ''): string => {
  const me = rows.find((r) => r.you);
  if (!me) return '';
  return TALLY_KEYS.filter((key) => key === 'defeats' || key === 'assists' || key === 'falls' || key === 'damage' || me[key] > 0)
    .map((key) => {
      const top = key !== 'falls' && me[key] > 0 && rows.every((r) => r[key] <= me[key]);
      // A count that beat the player's own best says so before being the best in the match.
      const ever = key !== 'falls' && bests?.ever.includes(key);
      const own = key !== 'falls' && !ever && name && bests?.hero.includes(key);
      const label = ever ? 'New personal best' : own ? `Best as ${name}` : top ? 'Best in the match' : '';
      return `<div class="r-stat${top ? ' top' : ''}${ever || own ? ' pb' : ''}"><b>${whole(me[key])}</b><span>${TALLY_NAMES[key]}</span>${label ? `<i>${esc(label)}</i>` : ''}</div>`;
    })
    .join('');
};

/** Minutes and seconds, as 1:05. */
const clockText = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** How long the player's oath burned in a match (oath/oath.ts), in a line under their counts; nothing if it never caught. */
const oathLine = (oath: MatchResult['oath']): string => {
  if (!oath || oath.times <= 0 || oath.burned < 1) return '';
  const times = oath.times === 1 ? 'once' : oath.times === 2 ? 'twice' : `${oath.times} times`;
  const longest = oath.times > 1 ? `, ${clockText(oath.longest)} at the longest` : '';
  return `<div class="r-oath"><i></i><span>Your oath burned for <b>${clockText(oath.burned)}</b>${longest}. It caught fire ${times}.</span></div>`;
};

/** What the match was worth toward the hero's next form, as a bar, or that a new form is waiting. */
const earnedLine = (builds: Builds, hero: HeroId, body: Body, earned: Earned | undefined): string => {
  if (!earned || builds.open || !builds.hasForms(hero) || builds.locked(hero).length === 0) return '';
  const name = shortName(heroName(hero, body));
  if (builds.picks(hero) > 0) {
    return `<button type="button" class="r-forms r-new"><b>New form earned for ${name}</b><span>Choose it on the Heroes page</span></button>`;
  }
  const plus = earned.points > 0 ? `<em>+${earned.points}</em>` : '';
  const now = builds.progress(hero);
  const was = Math.max(0, (builds.points(hero) - earned.points) / EARNING.cost);
  return `<div class="r-forms"><span>Toward ${name}’s next form</span><span class="b-bar"><i data-from="${was.toFixed(3)}" data-to="${now.toFixed(3)}" style="transform:scaleX(${now.toFixed(3)})"></i></span><span>${builds.points(hero)} / ${EARNING.cost} ${plus}</span></div>`;
};

/**
 * What the match was worth to the hero's mastery: a bar with what was there before and what the match added,
 * and any level or title it reached.
 */
const masteryLine = (builds: Builds, hero: HeroId, body: Body, earned: Earned | undefined): string => {
  if (!earned) return '';
  const { from, to } = earned.mastery;
  if (to <= from) return '';
  const before = masteryOf(from), after = masteryOf(to);
  const name = shortName(heroName(hero, body));
  // The part of the bar that was there before the match, and the part the match filled. A new level starts empty.
  const was = after.level > before.level ? 0 : before.into / after.need;
  const now = after.into / after.need;
  const newTitles = titlesAt(after.level) - titlesAt(before.level);
  const title = newTitles > 0 ? titleName(hero, titlesAt(after.level) - 1) : null;
  const up = after.level > before.level;
  const head = up ? `<b>${name} reached mastery level ${after.level}</b>` : `<span>${name}’s mastery &middot; level ${after.level}</span>`;
  const worn = title && builds.title(hero) === titlesAt(after.level) - 1;
  const earnedTitle = title
    ? `<p class="r-newtitle">New title: <b>${esc(title)}</b>${worn ? ', worn by your name' : '. Wear it on the Heroes page'}</p>`
    : '';
  return `<div class="r-mastery${up ? ' up' : ''}">${levelBadge(after.level)}<div class="r-m-main">${head}<span class="b-bar"><u style="transform:scaleX(${was.toFixed(3)})"></u><i data-from="${was.toFixed(3)}" data-to="${now.toFixed(3)}" style="transform:scaleX(${now.toFixed(3)})"></i></span>${earnedTitle}</div><span class="r-m-n">${after.into} / ${after.need} <em>+${to - from}</em></span></div>`;
};

/**
 * The summary's card for a match. `chosen` is the hero picked in the menu, who the Gauntlet's next bout is told for,
 * and `plays` the match's top plays (plays.ts), which get a tab of their own when there are any.
 */
export const summaryHtml = (result: MatchResult, builds: Builds, chosen: { hero: HeroId; body: Body }, plays: ReturnType<typeof topPlays>): string => {
  const title = result.outcome === 'won' ? 'Victory' : result.outcome === 'lost' ? 'Defeat' : 'A draw';
  const { hero, body } = result;
  const colour = HERO_COLORS[hero][0];
  // Four tiles stand in one row; five or six in two.
  const tiles = (statTiles(result.rows).match(/class="r-stat/g) ?? []).length;
  const short = shortName(heroName(hero, body));
  const myPlay = plays.find((p) => p.row.you);
  const mvpBadge = myPlay ? `<span class="r-mvp">${plays[0] === myPlay ? 'Match MVP' : 'Top Play'}</span>` : '';
  return `
    <div class="r-card ${result.outcome}" style="--hero:${colour}">
      <div class="r-banner">
        <h2>${title}</h2>
        <p class="r-score"><b>${result.ours}</b><span>to</span><b>${result.theirs}</b></p>
        <p class="r-what">${esc(result.title)}</p>
      </div>
      <div class="r-tabs"><button type="button" data-r="you" class="on">Rewards &amp; Progress</button>${plays.length > 0 ? '<button type="button" data-r="plays">Best in Class</button>' : ''}<button type="button" data-r="all">Scoreboard</button></div>
      <div class="r-you">
        <div class="r-hero"><img alt="" draggable="false" src="${facePicture(hero, body)}">${builds.mastery(hero) > 0 ? levelBadge(builds.level(hero).level) : ''}<div><b>${esc(heroName(hero, body))}</b>${wornTitle(builds, hero) ? `<em class="r-title">${esc(wornTitle(builds, hero))}</em>` : ''}<span>${ROLE_NAMES[HERO_DATA[hero].role]}</span></div>${mvpBadge}</div>
        <div class="r-stats" data-n="${tiles}">${statTiles(result.rows, result.bests, short)}</div>
        ${result.ladder ? ladderNews(result.ladder) : ''}
        ${result.gauntlet ? gauntletNews(result.gauntlet, { hero: chosen.hero, body: chosen.body }) : ''}
        ${result.matched ? matchedNews(result.matched) : ''}
        ${oathLine(result.oath)}
        ${earnedLine(builds, hero, body, result.earned)}
        ${masteryLine(builds, hero, body, result.earned)}
        ${challengesNews(result.challenges ?? [])}
        ${result.season ? seasonNews(result.season) : ''}
      </div>
      ${plays.length > 0 ? `<div class="r-plays hidden">${playsList(plays)}</div>` : ''}
      <div class="r-all tally hidden">${teamTables(result.rows)}</div>
      <div class="r-buttons">
        <button type="button" class="play r-again">${esc(result.again ?? 'Play again')}</button>
        <button type="button" class="r-menu">Main menu</button>
      </div>
      ${result.note ? `<p class="r-note">${esc(result.note)}</p>` : ''}
    </div>`;
};
