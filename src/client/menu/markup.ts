// The menu as it is first put on the page: the frame of every view, with nothing chosen and nothing filled in.
// menu.ts finds its parts by their class names, fills them and listens to them.

import { HERO_DATA, HERO_IDS, type HeroId, ROLE_NAMES } from '../../sim/data';
import { HERO_COLORS, ROLE_MARKS } from '../hud/icons';
import { DIFFICULTIES, type Game, type Mode } from '../settings';
import { DUEL_CARDS, GAME_CARDS, LEVELS, MAP_CARDS, MODE_MARKS, mapPicture, svg } from './cards';
import { hintAttrs } from './hints';
import { SETTINGS_MARKUP } from './settingsPanel';

const heroButton = (id: HeroId): string => {
  const hero = HERO_DATA[id];
  return `<button type="button" class="hero" data-hero="${id}" style="--hero:${HERO_COLORS[id][0]};--chars:${hero.archetype.length}"${hintAttrs(`${hero.archetype}, ${ROLE_NAMES[hero.role]}`)}><img class="face" alt="" draggable="false">${svg(ROLE_MARKS[hero.role], 'role')}<b>${hero.archetype}</b></button>`;
};
const modeButton = (mode: Mode, name: string, line: string, soon = false): string =>
  `<button type="button" data-mode="${mode}"${soon ? ' class="soon" disabled' : ''}>${MODE_MARKS[mode]}<b>${name}</b><span>${line}</span>${soon ? '<i>Soon</i>' : ''}</button>`;

export const menuMarkup = (): string => `
      <img class="m-backdrop" alt="" draggable="false">
      <div class="m-veil"></div>
      <section class="m-title">
        <div class="t-mark">
          <h1>Oathfire</h1>
          <p>Eight heroes &middot; five against five</p>
        </div>
        <div class="t-foot">
          <div class="t-actions">
            <button type="button" class="t-start" disabled>Loading</button>
            <button type="button" class="t-quick hidden" disabled>Quick Match</button>
          </div>
          <div class="t-load"><i></i></div>
          <p class="t-step"></p>
          <p class="t-tip"></p>
        </div>
      </section>
      <header class="m-top">
        <button type="button" class="m-back"${hintAttrs('Back to the match (Esc)', false)}>&lsaquo; Back</button>
        <div class="m-brand">Oathfire</div>
        <nav class="m-tabs">
          <button type="button" data-page="play">Play</button>
          <button type="button" data-page="heroes">Heroes</button>
          <button type="button" data-page="trials">Trials</button>
          <button type="button" data-page="challenges">Season</button>
          <button type="button" data-page="career">Career</button>
          <button type="button" data-page="settings">Settings</button>
        </nav>
        <div class="account hidden">
          <div class="a-row"><span class="a-who"></span><button type="button" class="a-btn"></button></div>
          <p class="a-line"></p>
        </div>
      </header>
      <section class="m-page" data-page="play">
        <div class="m-guide hidden">
          <p><b>New to Oathfire?</b> Play a guided first match: Ember Run on Vowbridge against easy bots, with a list of things to try, from your first steps to your ultimate.</p>
          <div><button type="button" class="mg-go">Play the guided match</button><button type="button" class="mg-no">No thanks</button></div>
        </div>
        <h2 class="m-h">Choose how to play</h2>
        <div class="modes">
          ${modeButton('skirmish', 'Match against bots', 'Five against five, or a duel of one or two a side, with a bot in every seat but yours.')}
          ${modeButton('online', 'Online match', 'Five against five with real players. Opens when the game server is switched on.', true)}
          ${modeButton('practice', 'Practice yard', 'Dummies to hit and hurt friends to heal, with no one shooting back.')}
        </div>
        <button type="button" class="mg-again hidden">Play the guided first match &rsaquo;</button>
        <div class="m-sub rank-block">
          <div class="rank-kind"><button type="button" data-ranked="off"><b>Casual</b><i>Objective, map and bots</i></button><button type="button" data-ranked="on"><b>Ranked ladder</b><i>Bronze to Champion</i></button><button type="button" data-ranked="gauntlet"><b>Gauntlet</b><i>Beat bot after bot</i></button></div>
        </div>
        <div class="m-sub ladder-block hidden"></div>
        <div class="m-sub gauntlet-block hidden"></div>
        <div class="m-sub games-block">
          <h3>Objective</h3>
          <div class="games">${(Object.keys(GAME_CARDS) as Game[]).map((g) => `<button type="button" data-game="${g}">${GAME_CARDS[g].name}</button>`).join('')}</div>
          <div class="duel-size hidden">${([1, 2] as const).map((n) => `<button type="button" data-duel="${n}"><b>${DUEL_CARDS[n].name}</b><i>${DUEL_CARDS[n].line}</i></button>`).join('')}</div>
          <p class="g-line"></p>
        </div>
        <div class="m-sub maps-block">
          <h3>Map<em class="mp-line"></em></h3>
          <div class="maps" style="--maps:${MAP_CARDS.length}">${MAP_CARDS.map((m) => `<button type="button" data-map="${m.id}"><img alt="" draggable="false" src="${mapPicture(m.id)}"><b>${m.name}</b></button>`).join('')}</div>
        </div>
        <div class="m-sub levels-block">
          <h3><span class="l-head">Bots</span><button type="button" class="l-match" aria-pressed="false"${hintAttrs('Bots that ease off or sharpen as you play, so matches stay close', false)}><i></i>Match me</button></h3>
          <div class="levels">${DIFFICULTIES.map((d) => `<button type="button" data-difficulty="${d}">${LEVELS[d].name}</button>`).join('')}</div>
          <p class="l-line"></p>
        </div>
        <div class="m-sub online hidden">
          <div class="o-kind"><button type="button" data-kind="quick"><b>Quick play</b><i>Play with whoever is online</i></button><button type="button" data-kind="private"><b>Private room</b><i>Host friends: a match, a duel or free play</i></button></div>
          <div class="o-bots"><span>Bots</span><button type="button" data-bots="on"><b>Fill empty seats</b><i>Bots play every seat nobody does</i></button><button type="button" data-bots="off"><b>No bots</b><i>Only the people in the room</i></button></div>
          <label>Your name<input type="text" class="o-name" maxlength="16" placeholder="Player" autocomplete="off" spellcheck="false"></label>
          <label>Room code<input type="text" class="o-room" maxlength="5" placeholder="New room" autocomplete="off" spellcheck="false"></label>
          <p class="o-line"></p>
          <div class="o-share hidden"><button type="button" class="o-invite">Copy invite link</button><span class="o-copied"></span></div>
          <div class="o-next hidden"><p class="o-next-line"></p><button type="button" class="o-next-pick"></button></div>
          <div class="o-teams hidden"><span>Play on</span><button type="button" data-team="0"><b>Team 1</b><i></i></button><button type="button" data-team="1"><b>Team 2</b><i></i></button></div>
        </div>
        <div class="m-sub practice-block hidden">
          <p>Dummies stand about the Proving Yard to be hit, some tougher than others, and three hurt friends with blue sashes stand by the start to be healed and shielded. Every form of every ability can be tried here, earned or not.</p>
          <button type="button" class="p-trials">Each hero has a trial here too: four tasks against the clock &rsaquo;</button>
        </div>
      </section>
      <section class="m-page" data-page="heroes">
        <div class="heroes">${HERO_IDS.map(heroButton).join('')}</div>
        <div class="chosen">
          <div><p class="h-role"></p><h2 class="h-name"></h2><p class="h-title"></p></div>
          <div class="bodies"><button type="button" data-body="female"></button><button type="button" data-body="male"></button></div>
        </div>
        <p class="h-line"></p>
        <div class="controls"></div>
        <p class="moves"></p>
      </section>
      <section class="m-page" data-page="trials"></section>
      <section class="m-page" data-page="challenges"></section>
      <section class="m-page" data-page="career"></section>
      <section class="m-page" data-page="settings">
        <h2 class="m-h">Settings</h2>
        ${SETTINGS_MARKUP}
      </section>
      <div class="m-dock">
        <button type="button" class="m-chal"${hintAttrs('The season’s track, today’s challenges and this week’s', false)}></button>
        <button type="button" class="m-who"${hintAttrs('Choose a hero', false)}><img alt="" draggable="false"><span><b></b><i></i></span><em>Change</em></button>
        <p class="m-what"></p>
        <button type="button" class="play" disabled>Loading&hellip;</button>
        <p class="foot"></p>
      </div>
      <section class="m-pause">
        <div class="p-card">
          <h2 class="p-title">Paused</h2>
          <p class="p-line"></p>
          <button type="button" class="play p-resume">Resume</button>
          <button type="button" class="p-btn" data-go="heroes">Change hero</button>
          <button type="button" class="p-btn" data-go="settings">Settings</button>
          <button type="button" class="p-btn p-guide hidden">Hide the guide</button>
          <button type="button" class="p-btn p-trial hidden">Start the trial again</button>
          <button type="button" class="p-btn p-leave">Leave match</button>
          <p class="p-cost" aria-live="polite"></p>
          <p class="moves"></p>
        </div>
      </section>
      <section class="m-summary"></section>
      <section class="m-plays"></section>
      <section class="m-loading">
        <img class="l-pic" alt="" draggable="false">
        <div class="l-text">
          <p class="l-kind"></p>
          <h2 class="l-name"></h2>
          <div class="l-bar"><i></i></div>
          <p class="l-step"></p>
          <p class="l-tip"></p>
        </div>
      </section>`;
