// Streamlined High-Fantasy Realm Menu Markup (Paladins-focused 4-Hub Architecture):
// Play (Multiplayer vs Single Player / Training) · Champions · Profile · Settings.

import { HERO_DATA, HERO_IDS, type HeroId, ROLE_NAMES, type Role } from '../../sim/data';
import { HERO_COLORS, ROLE_MARKS } from '../hud/icons';
import { DIFFICULTIES, type Game } from '../settings';
import { DUEL_CARDS, GAME_CARDS, LEVELS, MAP_CARDS, mapPicture, svg } from './cards';
import { hintAttrs } from './hints';
import { SETTINGS_MARKUP } from './settingsPanel';

const ROLE_ORDER: readonly Role[] = ['bulwark', 'striker', 'prowler', 'mender'];
const ROLE_LABELS: Readonly<Record<Role, string>> = {
  bulwark: 'Frontline',
  striker: 'Damage',
  prowler: 'Flank',
  mender: 'Support',
};

const CORE_GAMES: readonly Game[] = ['emberRun', 'stronghold', 'signalFires', 'skirmish', 'duel', 'freeplay'];

const TRACK_ICON = {
  globe:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 0 0 18M12 3a13 13 0 0 1 0 18"/></svg>',
  key:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M17 12v4M20 12v3"/></svg>',
  swords:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 19L19 5M14 5h5v5M5 5l14 14M5 10V5h5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  target:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>',
};

const heroButton = (id: HeroId): string => {
  const hero = HERO_DATA[id];
  return `<button type="button" class="hero" data-hero="${id}" style="--hero:${HERO_COLORS[id][0]};--chars:${hero.archetype.length}"${hintAttrs(`${hero.archetype}, ${ROLE_NAMES[hero.role]}`)}><img class="face" alt="" draggable="false">${svg(ROLE_MARKS[hero.role], 'role')}<b>${hero.archetype}</b></button>`;
};

const roleGroupedHeroes = (): string =>
  `<div class="champ-role-strip heroes">${ROLE_ORDER.map((role) => {
    const ids = HERO_IDS.filter((id) => HERO_DATA[id].role === role);
    return `<div class="champ-role-col" data-role="${role}">
      <div class="champ-role-tag">${svg(ROLE_MARKS[role])}<span>${ROLE_LABELS[role]}</span></div>
      ${ids.map(heroButton).join('')}
    </div>`;
  }).join('')}</div>`;

const PVP_MAPS = MAP_CARDS.filter((m) => !m.raid);

export const menuMarkup = (): string => `
      <img class="m-backdrop" alt="" draggable="false">
      <div class="m-veil"></div>
      <section class="m-title">
        <div class="t-embers" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="t-mark">
          <h1>Oathfire</h1>
          <p>5v5&nbsp;Hero&nbsp;Arena &middot; Siege &middot; Onslaught &middot; Deathmatch</p>
        </div>
        <div class="t-foot">
          <div class="t-actions">
            <button type="button" class="t-start" disabled>Loading</button>
            <button type="button" class="t-quick hidden" disabled>Training</button>
          </div>
          <p class="t-journey hidden" aria-live="polite"></p>
          <div class="t-load"><i></i></div>
          <p class="t-step"></p>
          <p class="t-tip"></p>
        </div>
      </section>
      <header class="m-top">
        <button type="button" class="m-back"${hintAttrs('Back to match (Esc)', false)}>&lsaquo; Back</button>
        <div class="m-brand">Oathfire</div>
        <nav class="m-tabs" aria-label="Main navigation">
          <button type="button" data-page="play">Play</button>
          <button type="button" data-page="heroes">Champions</button>
          <button type="button" data-page="career">Profile</button>
          <button type="button" data-page="settings">Settings</button>
        </nav>
        <div class="account hidden">
          <div class="a-row"><span class="a-who"></span><button type="button" class="a-btn"></button></div>
          <p class="a-line"></p>
        </div>
      </header>
      <section class="m-page hidden" data-page="campaign"></section>
      <section class="m-page hidden" data-page="forge"></section>
      <section class="m-page" data-page="play">
        <div class="m-guide hidden">
          <p><b>First Match?</b> Jump into a quick guided Siege on Vowbridge against Easy bots.</p>
          <div><button type="button" class="mg-go">Play Guided Siege</button><button type="button" class="mg-no">Dismiss</button></div>
        </div>
        <div class="play-tracks" role="group" aria-label="Play Mode">
          <div class="play-track mp">
            <div class="play-track-head"><span>Multiplayer</span><em class="mp-status">Online</em></div>
            <div class="play-track-btns">
              <button type="button" class="track-btn soon" data-track="mp-quick" data-mode="online" disabled>
                ${TRACK_ICON.globe}
                <div><b>Quick Play</b><span>5v5 with live players</span></div>
              </button>
              <button type="button" class="track-btn soon" data-track="mp-custom" disabled>
                ${TRACK_ICON.key}
                <div><b>Custom Room</b><span>Host or join by code</span></div>
              </button>
            </div>
          </div>
          <div class="play-track sp">
            <div class="play-track-head"><span>Single Player</span><em>Offline</em></div>
            <div class="play-track-btns">
              <button type="button" class="track-btn" data-track="sp-bots" data-mode="skirmish">
                ${TRACK_ICON.swords}
                <div><b>Bot Match</b><span>5v5 Siege, Onslaught &amp; TDM</span></div>
              </button>
              <button type="button" class="track-btn" data-track="sp-training" data-mode="practice">
                ${TRACK_ICON.target}
                <div><b>Training Range</b><span>Test kits, items &amp; trials</span></div>
              </button>
            </div>
          </div>
        </div>
        <button type="button" class="mg-again hidden">Play Guided Siege &rsaquo;</button>
        <div class="m-sub games-block">
          <h3>Game Mode</h3>
          <div class="games">${CORE_GAMES.map((g) => `<button type="button" data-game="${g}">${GAME_CARDS[g].name}</button>`).join('')}</div>
          <div class="duel-size hidden">${([1, 2] as const).map((n) => `<button type="button" data-duel="${n}"><b>${DUEL_CARDS[n].name}</b><i>${DUEL_CARDS[n].line}</i></button>`).join('')}</div>
          <p class="g-line"></p>
        </div>
        <div class="m-sub maps-block">
          <h3>Arena<em class="mp-line"></em></h3>
          <div class="maps" style="--maps:${PVP_MAPS.length}">${PVP_MAPS.map((m) => `<button type="button" data-map="${m.id}"><img alt="" draggable="false" src="${mapPicture(m.id)}"><b>${m.name}</b></button>`).join('')}</div>
        </div>
        <div class="m-sub levels-block">
          <h3><span class="l-head">Bot Skill</span><button type="button" class="l-match" aria-pressed="false"${hintAttrs('Automatically adjusts bot skill to match you', false)}><i></i>Adaptive</button></h3>
          <div class="levels">${DIFFICULTIES.map((d) => `<button type="button" data-difficulty="${d}">${LEVELS[d].name}</button>`).join('')}</div>
          <p class="l-line"></p>
        </div>
        <div class="m-sub online hidden">
          <div class="o-kind"><button type="button" data-kind="quick"><b>Quick Play</b><i>Join an active match</i></button><button type="button" data-kind="private"><b>Custom Room</b><i>Host friends by code</i></button></div>
          <div class="o-bots"><span>Fill Empty Seats</span><button type="button" data-bots="on"><b>With Bots</b><i>Keep teams 5v5</i></button><button type="button" data-bots="off"><b>Players Only</b><i>No AI fills</i></button></div>
          <label>Display Name<input type="text" class="o-name" maxlength="16" placeholder="Player" autocomplete="off" spellcheck="false"></label>
          <label>Room Code<input type="text" class="o-room" maxlength="5" placeholder="New room" autocomplete="off" spellcheck="false"></label>
          <p class="o-line"></p>
          <div class="o-share hidden"><button type="button" class="o-invite">Copy Invite Link</button><span class="o-copied"></span></div>
          <div class="o-next hidden"><p class="o-next-line"></p><button type="button" class="o-next-pick"></button></div>
          <div class="o-teams hidden"><span>Team</span><button type="button" data-team="0"><b>Team 1</b><i></i></button><button type="button" data-team="1"><b>Team 2</b><i></i></button></div>
        </div>
        <div class="m-sub practice-block hidden">
          <p>Practice combat, healing, Swift Steed mounts, and Tactical Armory items against training dummies. Every Champion Talent is unlocked here.</p>
          <button type="button" class="p-trials">Champion Trials &rsaquo;</button>
        </div>
        <div class="rank-block hidden"></div>
        <div class="ladder-block hidden"></div>
        <div class="gauntlet-block hidden"></div>
        <div class="raid-block hidden"></div>
      </section>
      <section class="m-page" data-page="heroes">
        ${roleGroupedHeroes()}
        <div class="chosen">
          <div><p class="h-role"></p><h2 class="h-name"></h2><p class="h-title"></p></div>
          <div class="bodies"><button type="button" data-body="female"></button><button type="button" data-body="male"></button></div>
        </div>
        <div class="h-cmp-strip hidden" aria-hidden="true"></div>
        <p class="h-line"></p>
        <div class="controls"></div>
        <p class="moves"></p>
      </section>
      <section class="m-page" data-page="trials"></section>
      <section class="m-page hidden" data-page="challenges"></section>
      <section class="m-page" data-page="career"></section>
      <section class="m-page" data-page="settings">
        <h2 class="m-h">Settings</h2>
        ${SETTINGS_MARKUP}
      </section>
      <div class="m-dock">
        <button type="button" class="m-chal"${hintAttrs('View Profile, Quests & Season Track', false)}></button>
        <button type="button" class="m-who"${hintAttrs('Choose Champion & Talents', false)}><img alt="" draggable="false"><span><b></b><i></i></span><em>Change</em></button>
        <p class="m-what"></p>
        <button type="button" class="play" disabled>Loading&hellip;</button>
        <p class="foot"></p>
      </div>
      <section class="m-pause">
        <div class="p-card">
          <h2 class="p-title">Paused</h2>
          <p class="p-line"></p>
          <button type="button" class="play p-resume">Resume</button>
          <button type="button" class="p-btn p-swap">Swap Champion [H]</button>
          <button type="button" class="p-btn p-store">Item Store [I]</button>
          <button type="button" class="p-btn" data-go="settings">Settings</button>
          <button type="button" class="p-btn p-guide hidden">Hide Guide</button>
          <button type="button" class="p-btn p-trial hidden">Restart Trial</button>
          <button type="button" class="p-btn p-leave">Leave Match</button>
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
