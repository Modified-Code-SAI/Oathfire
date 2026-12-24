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

const PVP_MAPS = MAP_CARDS.filter((m) => !m.raid);
const CRUCIBLE_CARD = MAP_CARDS.find((m) => m.id === 'crucible') ?? {
  id: 'crucible',
  name: 'The Ashen Crucible',
  line: 'A volcanic sanctuary ringed by magma, seat of the Ashen Sovereign.',
};

export const menuMarkup = (): string => `
      <img class="m-backdrop" alt="" draggable="false">
      <div class="m-veil"></div>
      <section class="m-title">
        <div class="t-embers" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="t-mark">
          <h1>Oathfire</h1>
          <p>6-Act&nbsp;Story&nbsp;Campaign &middot; Eight&nbsp;Heroes<br>Hearth&nbsp;Forge &middot; 5v5&nbsp;&amp;&nbsp;Raids</p>
        </div>
        <div class="t-foot">
          <div class="t-actions">
            <button type="button" class="t-start" disabled>Loading</button>
            <button type="button" class="t-quick hidden" disabled>Quick Match</button>
          </div>
          <p class="t-journey hidden" aria-live="polite"></p>
          <div class="t-load"><i></i></div>
          <p class="t-step"></p>
          <p class="t-tip"></p>
        </div>
      </section>
      <header class="m-top">
        <button type="button" class="m-back"${hintAttrs('Back to the match (Esc)', false)}>&lsaquo; Back</button>
        <div class="m-brand">Oathfire</div>
        <nav class="m-tabs">
          <button type="button" class="m-codex-btn" data-page="campaign">Campaign<em class="m-codex-badge m-cmp-badge" aria-hidden="true"></em></button>
          <button type="button" class="m-codex-btn" data-page="forge">Forge<em class="m-codex-badge m-forge-badge" aria-hidden="true"></em></button>
          <button type="button" data-page="play">Play</button>
          <button type="button" data-page="heroes">Heroes</button>
          <button type="button" data-page="trials">Trials</button>
          <button type="button" data-page="challenges">Season</button>
          <button type="button" data-page="career">Career</button>
          <button type="button" class="m-codex-btn" data-codex-open="true">Codex<em class="m-codex-badge" aria-hidden="true"></em></button>
          <button type="button" data-page="settings">Settings</button>
        </nav>
        <div class="account hidden">
          <div class="a-row"><span class="a-who"></span><button type="button" class="a-btn"></button></div>
          <p class="a-line"></p>
        </div>
      </header>
      <section class="m-page" data-page="campaign"></section>
      <section class="m-page" data-page="forge"></section>
      <section class="m-page" data-page="play">
        <div class="m-guide hidden">
          <p><b>New to Oathfire?</b> Play a guided first match: Ember Run on Vowbridge against easy bots, with a list of things to try, from your first steps to your ultimate.</p>
          <div><button type="button" class="mg-go">Play the guided match</button><button type="button" class="mg-no">No thanks</button></div>
        </div>
        <div class="m-blade" role="navigation" aria-label="Quick launch">
          <button type="button" class="blade-btn blade-raid" data-blade="campaign"><b>Chronicles Campaign</b><span>6 Acts &middot; 12 Chapters &middot; 6 Bosses &middot; Relics &amp; Oath Talents</span><em class="blade-pill">STORY</em></button>
          <button type="button" class="blade-btn" data-blade="pvp5v5"><b>Play 5v5</b><span>Ember Run &middot; Stronghold &middot; Signal Fires &middot; Skirmish</span></button>
          <button type="button" class="blade-btn blade-raid" data-blade="raid"><b>Siege of the Ashen Crown</b><span>1&ndash;5P Co-op Raid &amp; 3v3vBoss Crownfall &middot; Ashen Crucible</span><em class="blade-pill">RAID</em></button>
          <button type="button" class="blade-btn" data-blade="gauntlet"><b>Gauntlet</b><span>Endless 1v1 bouts with mid-run Oath Boon drafts</span><em class="blade-pill boon">BOONS</em></button>
          <button type="button" class="blade-btn" data-blade="private"><b>Private Room / Code</b><span>Host friends or join by 5-character room code</span></button>
          <div class="blade-row">
            <button type="button" class="blade-mini" data-blade="forge"><b>Hearth Forge</b></button>
            <button type="button" class="blade-mini" data-blade="heroes"><b>Heroes</b></button>
            <button type="button" class="blade-mini" data-blade="codex"><b>Codex</b><em class="blade-codex-dot"></em></button>
            <button type="button" class="blade-mini" data-blade="settings"><b>Settings</b></button>
          </div>
        </div>
        <h2 class="m-h">Choose how to play</h2>
        <div class="modes">
          ${modeButton('skirmish', 'Match against bots', '5v5 arenas, Ashen Crown Raid, Gauntlet, or Duels with smart bots.')}
          ${modeButton('online', 'Online match', '5v5, Co-op Raid, or Crownfall with real players. Opens when the match server is on.', true)}
          ${modeButton('practice', 'Practice yard', 'Dummies to hit and hurt friends to heal, with no one shooting back.')}
        </div>
        <button type="button" class="mg-again hidden">Play the guided first match &rsaquo;</button>
        <div class="m-sub rank-block">
          <div class="rank-kind"><button type="button" data-ranked="off"><b>Casual</b><i>Objective, raid &amp; bots</i></button><button type="button" data-ranked="on"><b>Ranked ladder</b><i>Bronze to Champion</i></button><button type="button" data-ranked="gauntlet"><b>Gauntlet</b><i>Roguelite Boons</i></button></div>
        </div>
        <div class="m-sub ladder-block hidden"></div>
        <div class="m-sub gauntlet-block hidden"></div>
        <div class="m-sub games-block">
          <h3>Objective</h3>
          <div class="games">${(Object.keys(GAME_CARDS) as Game[]).map((g) => `<button type="button" data-game="${g}">${GAME_CARDS[g].name}</button>`).join('')}</div>
          <div class="duel-size hidden">${([1, 2] as const).map((n) => `<button type="button" data-duel="${n}"><b>${DUEL_CARDS[n].name}</b><i>${DUEL_CARDS[n].line}</i></button>`).join('')}</div>
          <p class="g-line"></p>
        </div>
        <div class="m-sub raid-block hidden">
          <h3>The Ashen Crucible<em class="mp-line">${CRUCIBLE_CARD.line}</em></h3>
          <div class="raid-card">
            <img alt="" draggable="false" src="${mapPicture(CRUCIBLE_CARD.id)}">
            <div class="raid-variants">
              <button type="button" data-raid-variant="raid"><b>1&ndash;5P Co-op Siege</b><i>Break 2 Seals &middot; Draft Boons &middot; Topple Malrik</i></button>
              <button type="button" data-raid-variant="raidPvPvE"><b>3v3vBoss Crownfall</b><i>Race Seals for Relics &middot; Contest Malrik &middot; Extract</i></button>
            </div>
          </div>
        </div>
        <div class="m-sub maps-block">
          <h3>Map<em class="mp-line"></em></h3>
          <div class="maps" style="--maps:${PVP_MAPS.length}">${PVP_MAPS.map((m) => `<button type="button" data-map="${m.id}"><img alt="" draggable="false" src="${mapPicture(m.id)}"><b>${m.name}</b></button>`).join('')}</div>
        </div>
        <div class="m-sub levels-block">
          <h3><span class="l-head">Bots</span><button type="button" class="l-match" aria-pressed="false"${hintAttrs('Bots that ease off or sharpen as you play, so matches stay close', false)}><i></i>Match me</button></h3>
          <div class="levels">${DIFFICULTIES.map((d) => `<button type="button" data-difficulty="${d}">${LEVELS[d].name}</button>`).join('')}</div>
          <p class="l-line"></p>
        </div>
        <div class="m-sub online hidden">
          <div class="o-kind"><button type="button" data-kind="quick"><b>Quick play</b><i>Play with whoever is online</i></button><button type="button" data-kind="private"><b>Private room</b><i>Host friends: 5v5, Raid, Duel or Free play</i></button></div>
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
        <div class="h-cmp-strip hidden" aria-label="Campaign Hero Mastery"></div>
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
          <p class="l-boss hidden"></p>
          <p class="l-quote hidden"></p>
          <div class="l-bar"><i></i></div>
          <p class="l-step"></p>
          <p class="l-tip"></p>
        </div>
        <aside class="l-card hidden" aria-label="Encounter Briefing"></aside>
      </section>`;
