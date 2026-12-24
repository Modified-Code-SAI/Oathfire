// Live In-Game Campaign HUD Layer:
// - Right-side Kinetic Style & Combo Rank (D -> C -> B -> A -> S -> SS -> OATHBOUND)
// - Bottom-left Campaign Level, Power Score & glowing XP bar
// - Non-blocking Diegetic Story Transmission radio queue (>=2.0s throttle, subtitles ON by default)
// - Floating Field Loot Pickup toasts & Mid-Battle Level-Up burst banner
// - Post-Chapter Victory Celebration & Story Epilogue overlay with Star Rating & Chest Launch

import './campaign.css';
import {
  CAMPAIGN_CHAPTERS,
  type ChapterClearOutcome,
  type ComboRank,
  type ComboSnapshot,
  RARITY_SPECS,
  type RelicRarity,
  type StoryDialogueLine,
  chapterById,
  evaluateParMedal,
  nextChapterAfter,
} from '../../sim/campaign';
import { HERO_DEFAULT_BODY, HERO_IDS, type HeroId, heroName } from '../../sim/data';
import { facePicture } from '../hud/icons';
import { esc } from '../text';

const BOSS_SIGIL_SVG = `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M5 26L8 12L14 18L18 7L22 18L28 12L31 26H5ZM7 29H29V32H7V29Z" fill="currentColor"/><circle cx="18" cy="18" r="2.6" fill="#fff6df"/></svg>`;

const celebrationSparksHtml = (color: string, count = 22): string => {
  if (
    typeof document === 'undefined' ||
    document.documentElement.dataset.reducedMotion === 'on' ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return '';
  }
  return `<span class="forge-spark-layer victory-sparks" aria-hidden="true">${Array.from({ length: count }, (_, i) => {
    const ang = ((i + ((i % 3) - 1) * 0.14) / count) * Math.PI * 2;
    const dist = 130 + (i % 5) * 42;
    const dx = (Math.cos(ang) * dist).toFixed(1);
    const dy = (Math.sin(ang) * dist * 0.68 - 28).toFixed(1);
    const sz = (3.6 + (i % 3) * 1.5).toFixed(1);
    return `<i class="forge-spark" style="--sx:${dx}px;--sy:${dy}px;--sc:${color};--sd:${(i % 5) * 32}ms;width:${sz}px;height:${sz}px"></i>`;
  }).join('')}</span>`;
};

const RADIO_MIN_GAP_SEC = 2.0;
const RADIO_SHOW_SEC = 5.4;

export interface CampaignVictoryActions {
  onOpenChest: () => void;
  onNextChapter: (chapterId: string) => void;
  onBossRushChain?: (chapterId: string) => void;
  onReplayBossRush?: (chapterId: string) => void;
  onPushMythicKey?: (chapterId: string, nextKey: number) => void;
  onHearthForge?: () => void;
  onWarTable: () => void;
}

export interface CampaignWaypointMarker {
  readonly id: string;
  readonly label: string;
  readonly distM: number;
  readonly x: number;
  readonly y: number;
  readonly kind: 'seal' | 'boss' | 'cache';
  readonly offscreen: boolean;
}

export interface CampaignBuffPill {
  readonly label: string;
  readonly accent: string;
  readonly spent?: boolean;
}

export interface CampaignDefeatActions {
  onRetry: () => void;
  onForge: () => void;
  onWarTable: () => void;
}

export class CampaignHudOverlay {
  readonly el: HTMLDivElement;
  readonly victoryEl: HTMLDivElement;

  private readonly comboEl: HTMLElement;
  private readonly comboRankEl: HTMLElement;
  private readonly comboSubEl: HTMLElement;
  private readonly comboBarEl: HTMLElement;
  private readonly xpWrapEl: HTMLElement;
  private readonly xpLevelEl: HTMLElement;
  private readonly xpPowerEl: HTMLElement;
  private readonly xpBarEl: HTMLElement;
  private readonly radioEl: HTMLElement;
  private readonly radioAvatarEl: HTMLElement;
  private readonly radioSpeakerEl: HTMLElement;
  private readonly radioRoleEl: HTMLElement;
  private readonly radioBodyEl: HTMLElement;
  private readonly toastsEl: HTMLElement;
  private readonly levelupEl: HTMLElement;
  private readonly levelupTitleEl: HTMLElement;
  private readonly levelupSubEl: HTMLElement;
  private readonly bossIntroEl: HTMLElement;
  private readonly bossIntroNameEl: HTMLElement;
  private readonly bossIntroTitleEl: HTMLElement;
  private readonly bossIntroLineEl: HTMLElement;
  private readonly staggerEl: HTMLElement;
  private readonly staggerTitleEl: HTMLElement;
  private readonly staggerSubEl: HTMLElement;
  private readonly questEl: HTMLElement;
  private readonly questHeadEl: HTMLElement;
  private readonly questPaceEl: HTMLElement;
  private readonly questPrimaryEl: HTMLElement;
  private readonly questCacheEl: HTMLElement;
  private readonly questBountyEl: HTMLElement;
  private readonly questAffixEl: HTMLElement;
  private readonly styleGlowEl: HTMLElement;
  private readonly waypointsEl: HTMLElement;
  private readonly buffsEl: HTMLElement;
  private readonly popupsEl: HTMLElement;
  private readonly waypointNodes = new Map<string, HTMLDivElement>();
  private readonly popups: Array<{ el: HTMLElement; age: number }> = [];
  private popupSeq = 0;
  private lastQuestKey = '';
  private lastBuffsKey = '';

  private lastRank: ComboRank = 'D';
  private popTimer = 0;
  private levelupTimer = 0;
  private bossIntroTimer = 0;
  private staggerTimer = 0;
  private readonly radioQueue: StoryDialogueLine[] = [];
  private radioActiveSec = 0;
  private radioCooldownSec = 0;
  private readonly toasts: Array<{ el: HTMLElement; age: number }> = [];
  private victoryKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'cmp-hud hidden';
    this.el.innerHTML = `
      <div class="cmp-style-glow" aria-hidden="true"></div>
      <div class="cmp-waypoints" aria-hidden="true"></div>
      <div class="cmp-popups" aria-hidden="true"></div>
      <div class="cmp-radio" aria-live="polite">
        <div class="cr-avatar" aria-hidden="true"></div>
        <div class="cr-content">
          <div class="cmp-radio-head"><b class="cr-spk"></b><span class="cr-role"></span></div>
          <p class="cmp-radio-body"></p>
        </div>
      </div>
      <div class="cmp-combo">
        <div class="cmp-combo-rank">D</div>
        <div class="cmp-combo-sub">0 HITS &middot; &times;1.00</div>
        <div class="cmp-combo-bar"><i></i></div>
      </div>
      <div class="cmp-hud-xp">
        <b class="cx-lv">LV 1</b>
        <div class="cmp-hud-xp-bar"><i></i></div>
        <span class="cx-pow">PWR 100</span>
      </div>
      <div class="cmp-loot-toasts"></div>
      <div class="cmp-levelup" aria-live="polite">
        <b>LEVEL UP!</b>
        <span>+1 OATH TALENT POINT</span>
      </div>
      <div class="cmp-boss-intro" aria-live="polite">
        <div class="cbi-rule"></div>
        <span class="cbi-title"></span>
        <b class="cbi-name"></b>
        <em class="cbi-line"></em>
        <div class="cbi-rule"></div>
      </div>
      <div class="cmp-stagger-break" aria-live="assertive">
        <b>GUARD SHATTERED!</b>
        <span>1.65&times; BURST WINDOW &middot; UNLEASH EVERYTHING</span>
      </div>
      <aside class="cmp-quest hidden" aria-label="Campaign Objective Tracker">
        <div class="cq-head"></div>
        <div class="cq-pace hidden"></div>
        <div class="cq-affixes hidden"></div>
        <div class="cq-line cq-main"></div>
        <div class="cq-line cq-cache"></div>
        <div class="cq-line cq-bounty"></div>
      </aside>
      <div class="cmp-buffs" aria-label="Active Campaign Bonuses"></div>`;
    root.appendChild(this.el);

    this.victoryEl = document.createElement('div');
    this.victoryEl.className = 'cmp-victory hidden';
    root.appendChild(this.victoryEl);

    this.comboEl = this.el.querySelector('.cmp-combo')!;
    this.comboRankEl = this.el.querySelector('.cmp-combo-rank')!;
    this.comboSubEl = this.el.querySelector('.cmp-combo-sub')!;
    this.comboBarEl = this.el.querySelector('.cmp-combo-bar i')!;
    this.xpWrapEl = this.el.querySelector('.cmp-hud-xp')!;
    this.xpLevelEl = this.el.querySelector('.cx-lv')!;
    this.xpPowerEl = this.el.querySelector('.cx-pow')!;
    this.xpBarEl = this.el.querySelector('.cmp-hud-xp-bar i')!;
    this.radioEl = this.el.querySelector('.cmp-radio')!;
    this.radioAvatarEl = this.el.querySelector('.cr-avatar')!;
    this.radioSpeakerEl = this.el.querySelector('.cr-spk')!;
    this.radioRoleEl = this.el.querySelector('.cr-role')!;
    this.radioBodyEl = this.el.querySelector('.cmp-radio-body')!;
    this.toastsEl = this.el.querySelector('.cmp-loot-toasts')!;
    this.levelupEl = this.el.querySelector('.cmp-levelup')!;
    this.levelupTitleEl = this.levelupEl.querySelector('b')!;
    this.levelupSubEl = this.levelupEl.querySelector('span')!;
    this.bossIntroEl = this.el.querySelector('.cmp-boss-intro')!;
    this.bossIntroNameEl = this.bossIntroEl.querySelector('.cbi-name')!;
    this.bossIntroTitleEl = this.bossIntroEl.querySelector('.cbi-title')!;
    this.bossIntroLineEl = this.bossIntroEl.querySelector('.cbi-line')!;
    this.staggerEl = this.el.querySelector('.cmp-stagger-break')!;
    this.staggerTitleEl = this.staggerEl.querySelector('b')!;
    this.staggerSubEl = this.staggerEl.querySelector('span')!;
    this.questEl = this.el.querySelector('.cmp-quest')!;
    this.questHeadEl = this.questEl.querySelector('.cq-head')!;
    this.questPaceEl = this.questEl.querySelector('.cq-pace')!;
    this.questPrimaryEl = this.questEl.querySelector('.cq-main')!;
    this.questCacheEl = this.questEl.querySelector('.cq-cache')!;
    this.questBountyEl = this.questEl.querySelector('.cq-bounty')!;
    this.questAffixEl = this.questEl.querySelector('.cq-affixes')!;
    this.styleGlowEl = this.el.querySelector('.cmp-style-glow')!;
    this.waypointsEl = this.el.querySelector('.cmp-waypoints')!;
    this.buffsEl = this.el.querySelector('.cmp-buffs')!;
    this.popupsEl = this.el.querySelector('.cmp-popups')!;
  }

  setVisible(on: boolean): void {
    this.el.classList.toggle('hidden', !on);
  }

  /** Shows the top-left Campaign Level/Power strip strictly during Chronicles Campaign chapters (hidden in standard Raid). */
  setShowXp(show: boolean): void {
    this.xpWrapEl.classList.toggle('hidden', !show);
  }

  reset(): void {
    this.lastRank = 'D';
    this.popTimer = 0;
    this.levelupTimer = 0;
    this.bossIntroTimer = 0;
    this.staggerTimer = 0;
    this.radioQueue.length = 0;
    this.radioActiveSec = 0;
    this.radioCooldownSec = 0;
    this.comboEl.classList.remove('on', 'pop');
    this.radioEl.classList.remove('on');
    this.levelupEl.classList.remove('on');
    this.bossIntroEl.classList.remove('on');
    this.staggerEl.classList.remove('on');
    this.questEl.classList.add('hidden');
    this.styleGlowEl.removeAttribute('data-tier');
    for (const node of this.waypointNodes.values()) node.remove();
    this.waypointNodes.clear();
    this.buffsEl.innerHTML = '';
    this.lastQuestKey = '';
    this.lastBuffsKey = '';
    for (const t of this.toasts) t.el.remove();
    this.toasts.length = 0;
    for (const p of this.popups) p.el.remove();
    this.popups.length = 0;
    this.hideVictory();
  }

  /** Spawns a lightweight 3D-projected floating combat impact callout (PRD Crit, Weakpoint, Execute, Order Proc). */
  spawnHitPopup(
    x: number,
    y: number,
    text: string,
    kind: 'crit' | 'weakpoint' | 'stagger' | 'execute' | 'ward' = 'crit',
  ): void {
    const el = document.createElement('div');
    el.className = `cmp-pop ${kind}`;
    const jitterX = (((this.popupSeq++ * 37) % 5) - 2) * 14;
    el.style.left = `${Math.round(x + jitterX)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.textContent = text;
    this.popupsEl.appendChild(el);
    this.popups.push({ el, age: 0 });
    while (this.popups.length > 8) {
      this.popups.shift()?.el.remove();
    }
  }

  setProgress(level: number, xpFraction: number, powerScore: number, ascensionRank = 0): void {
    this.xpWrapEl.classList.toggle('ascended', ascensionRank > 0);
    this.xpLevelEl.textContent = ascensionRank > 0 ? `LV ${level} · ASC ★${ascensionRank}` : `LV ${level}`;
    this.xpPowerEl.textContent = `PWR ${powerScore}`;
    this.xpBarEl.style.width = `${Math.round(Math.max(0, Math.min(1, xpFraction)) * 100)}%`;
  }

  /** Updates the compact top-right diegetic Campaign Objective, Live Speedrun Pace, Hidden Cache, Mythic+ Affixes & Bounty Tracker. */
  setObjective(
    info: {
      header: string;
      primary: string;
      primaryDone?: boolean;
      cachesFound: number;
      cachesTotal: number;
      bountyText?: string;
      bountyReady?: boolean;
      affixes?: ReadonlyArray<{ name: string; accent: string }>;
      elapsedSec?: number;
      parSec?: number;
      pbSec?: number | null;
      bossRush?: boolean;
    } | null,
  ): void {
    if (!info) {
      if (this.lastQuestKey !== '') {
        this.questEl.classList.add('hidden');
        this.lastQuestKey = '';
      }
      return;
    }
    const secWhole = info.elapsedSec !== undefined ? Math.max(0, Math.floor(info.elapsedSec)) : -1;
    const affixKey = (info.affixes ?? []).map((a) => a.name).join(',');
    const key = `${info.header}|${secWhole}/${info.parSec ?? 0}/${info.pbSec ?? ''}|${info.primary}|${info.primaryDone ? 1 : 0}|${info.cachesFound}/${info.cachesTotal}|${info.bountyText ?? ''}|${info.bountyReady ? 1 : 0}|${affixKey}`;
    if (key === this.lastQuestKey) return;
    this.lastQuestKey = key;
    this.questEl.classList.remove('hidden');
    this.questEl.classList.toggle('mythic', Boolean(info.affixes && info.affixes.length > 0));
    this.questHeadEl.textContent = info.header;
    if (secWhole >= 0 && info.parSec && info.parSec > 0) {
      const fmt = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (info.bossRush && info.pbSec && info.pbSec > 0) {
        const ahead = secWhole <= info.pbSec;
        this.questPaceEl.innerHTML = `<span class="cqp-clock">${fmt(secWhole)} <small>/ PB ${fmt(info.pbSec)}</small></span><em class="cqp-split ${ahead ? 'ahead' : 'behind'}">${ahead ? '&#9889; PB PACE' : `+${secWhole - info.pbSec}s`}</em>`;
      } else {
        const medal = evaluateParMedal(Math.max(1, secWhole), info.parSec);
        this.questPaceEl.innerHTML = `<span class="cqp-clock">${fmt(secWhole)} <small>/ ${fmt(info.parSec)}</small></span>${medal ? `<em class="par-medal ${medal}">&#9733; ${medal.toUpperCase()}</em>` : `<em class="cqp-split behind">OVER PAR</em>`}`;
      }
      this.questPaceEl.classList.remove('hidden');
    } else {
      this.questPaceEl.innerHTML = '';
      this.questPaceEl.classList.add('hidden');
    }
    if (info.affixes && info.affixes.length > 0) {
      this.questAffixEl.innerHTML = info.affixes
        .map((a) => `<span class="cq-affix" style="--af-c:${esc(a.accent)}">&#9889; ${esc(a.name)}</span>`)
        .join('');
      this.questAffixEl.classList.remove('hidden');
    } else {
      this.questAffixEl.innerHTML = '';
      this.questAffixEl.classList.add('hidden');
    }
    this.questPrimaryEl.textContent = `${info.primaryDone ? '✓' : '◆'} ${info.primary}`;
    this.questPrimaryEl.classList.toggle('done', Boolean(info.primaryDone));
    if (info.cachesTotal > 0) {
      const cachesDone = info.cachesFound >= info.cachesTotal;
      this.questCacheEl.textContent = `${cachesDone ? '✓' : '◇'} Oath Caches (${info.cachesFound}/${info.cachesTotal})`;
      this.questCacheEl.classList.toggle('done', cachesDone);
      this.questCacheEl.classList.remove('hidden');
    } else {
      this.questCacheEl.classList.add('hidden');
    }
    if (info.bountyText) {
      this.questBountyEl.textContent = `${info.bountyReady ? '★' : '◈'} ${info.bountyText}`;
      this.questBountyEl.classList.toggle('ready', Boolean(info.bountyReady));
      this.questBountyEl.classList.remove('hidden');
    } else {
      this.questBountyEl.classList.add('hidden');
    }
  }

  /** Updates screen-projected 3D-to-2D diegetic objective compass diamonds for active Seals & Boss. */
  updateWaypoints(markers: readonly CampaignWaypointMarker[]): void {
    this.waypointsEl.style.opacity = this.bossIntroTimer > 0 ? '0' : '1';
    const activeIds = new Set<string>();
    for (const m of markers) {
      activeIds.add(m.id);
      let node = this.waypointNodes.get(m.id);
      if (!node) {
        node = document.createElement('div');
        node.className = `cmp-wp ${m.kind}`;
        node.innerHTML = `<i class="cwp-gem"></i><span class="cwp-txt"></span>`;
        this.waypointsEl.appendChild(node);
        this.waypointNodes.set(m.id, node);
      }
      node.className = `cmp-wp ${m.kind}${m.offscreen ? ' edge' : ''}`;
      node.style.transform = `translate(${Math.round(m.x)}px, ${Math.round(m.y)}px)`;
      const fade =
        m.kind === 'cache'
          ? m.distM < 4.5
            ? Math.max(0, (m.distM - 2) / 2.5)
            : 1
          : m.distM < 9
            ? Math.max(0, (m.distM - 4) / 5)
            : 1;
      node.style.opacity = fade.toFixed(2);
      const txt = node.querySelector('.cwp-txt')!;
      const label = `${m.label} · ${Math.round(m.distM)}m`;
      if (txt.textContent !== label) txt.textContent = label;
    }
    for (const [id, node] of this.waypointNodes) {
      if (!activeIds.has(id)) {
        node.remove();
        this.waypointNodes.delete(id);
      }
    }
  }

  /** Renders active Campaign RPG buff pills (Phoenix Vow, Relic Set Aura, Mythic+ tier) above the Hero Bar. */
  setBuffs(pills: readonly CampaignBuffPill[]): void {
    const key = pills.map((p) => `${p.label}|${p.accent}|${p.spent ? 1 : 0}`).join(';');
    if (key === this.lastBuffsKey) return;
    this.lastBuffsKey = key;
    if (pills.length === 0) {
      this.buffsEl.innerHTML = '';
      return;
    }
    this.buffsEl.innerHTML = pills
      .map(
        (p) =>
          `<span class="cmp-buff${p.spent ? ' spent' : ''}" style="--bf:${esc(p.accent)}">${esc(p.label)}</span>`,
      )
      .join('');
  }

  setCombo(snap: ComboSnapshot): void {
    const active = snap.count > 0 && snap.timerSec > 0;
    this.comboEl.classList.toggle('on', active);
    if (!active) {
      this.styleGlowEl.removeAttribute('data-tier');
      return;
    }
    const tier = snap.rank === 'OATHBOUND' ? 'oathbound' : snap.rank === 'SS' ? 'ss' : snap.rank === 'S' ? 's' : '';
    if (tier) this.styleGlowEl.dataset.tier = tier;
    else this.styleGlowEl.removeAttribute('data-tier');
    this.comboEl.style.setProperty('--cr', snap.spec.color);
    this.comboRankEl.textContent = snap.rank;
    this.comboSubEl.textContent = `${snap.count} ${snap.count === 1 ? 'HIT' : 'HITS'} · ×${snap.rewardMult.toFixed(2)}`;
    const pct = Math.max(0, Math.min(100, (snap.timerSec / snap.maxTimerSec) * 100));
    this.comboBarEl.style.width = `${pct.toFixed(1)}%`;
    if (snap.rank !== this.lastRank) {
      this.lastRank = snap.rank;
      this.comboEl.classList.remove('pop');
      void this.comboEl.offsetWidth;
      this.comboEl.classList.add('pop');
      this.popTimer = 0.36;
    }
  }

  queueTransmission(line: StoryDialogueLine, priority = false): void {
    if (priority) {
      this.radioQueue.unshift(line);
      if (this.radioActiveSec > 0.6) this.radioActiveSec = 0.25;
      return;
    }
    if (this.radioQueue.length >= 3) this.radioQueue.shift();
    this.radioQueue.push(line);
  }

  /** Immediately presents a high-impact narrative transmission (e.g. Boss Phase shift or Final Words on defeat). */
  showImmediateTransmission(line: StoryDialogueLine): void {
    this.radioQueue.length = 0;
    this.radioCooldownSec = 0;
    this.radioEl.style.setProperty('--spk', line.accent);
    this.radioAvatarEl.classList.toggle('boss', !line.heroId);
    if (line.heroId) {
      this.radioAvatarEl.innerHTML = `<img src="${facePicture(line.heroId, HERO_DEFAULT_BODY[line.heroId])}" alt="" draggable="false">`;
    } else {
      this.radioAvatarEl.innerHTML = BOSS_SIGIL_SVG;
    }
    this.radioSpeakerEl.textContent = line.speaker;
    this.radioRoleEl.textContent = line.role;
    this.radioBodyEl.textContent = line.text;
    this.radioEl.classList.add('on');
    this.radioActiveSec = RADIO_SHOW_SEC;
  }

  showLootToast(text: string, rarity: RelicRarity = 'rare'): void {
    const pill = document.createElement('div');
    pill.className = 'cmp-loot-pill';
    pill.style.setProperty('--rar', RARITY_SPECS[rarity].color);
    pill.textContent = text;
    this.toastsEl.appendChild(pill);
    this.toasts.push({ el: pill, age: 0 });
    while (this.toasts.length > 4) {
      const oldest = this.toasts.shift();
      oldest?.el.remove();
    }
  }

  showLevelUp(newLevel: number, points = 1): void {
    this.levelupTitleEl.textContent = `LEVEL ${newLevel} REACHED!`;
    this.levelupSubEl.textContent = `+${points} OATH TALENT POINT${points > 1 ? 'S' : ''} · POWER INCREASED`;
    this.levelupEl.classList.add('on');
    this.levelupTimer = 3.4;
  }

  showAscensionUp(ascensionRank: number): void {
    this.levelupTitleEl.textContent = `ASCENSION ★${ascensionRank} REACHED!`;
    this.levelupSubEl.textContent = `SOVEREIGN PARAGON · +1% POWER · +25 HP · +2% SHARD LUCK`;
    this.levelupEl.classList.add('on');
    this.levelupTimer = 3.8;
  }

  /** Dramatic non-blocking Souls/Hades-style Boss Entrance Title Card on Boss arrival. */
  showBossEntrance(name: string, title: string, entranceLine: string, accentHex = 0xff7b28): void {
    this.bossIntroEl.style.setProperty('--bi-accent', `#${accentHex.toString(16).padStart(6, '0')}`);
    this.bossIntroTitleEl.textContent = title.toUpperCase();
    this.bossIntroNameEl.textContent = name.toUpperCase();
    this.bossIntroLineEl.textContent = `“${entranceLine}”`;
    this.bossIntroEl.classList.add('on');
    this.bossIntroTimer = 3.4;
  }

  /** Immediately clears any active Boss Entrance Title Card (e.g. on swift Boss defeat). */
  dismissBossEntrance(): void {
    this.bossIntroTimer = 0;
    this.bossIntroEl.classList.remove('on');
  }

  /** Visceral golden shockwave impact callout when breaking a Boss's Stagger posture or Oath Aegis! */
  showStaggerBreak(
    headline = 'GUARD SHATTERED!',
    subline = '1.65× BURST WINDOW · UNLEASH EVERYTHING',
    accentHex = 0xffcf54,
  ): void {
    this.dismissBossEntrance();
    this.staggerEl.style.setProperty('--sb-accent', `#${accentHex.toString(16).padStart(6, '0')}`);
    this.staggerTitleEl.textContent = headline.toUpperCase();
    this.staggerSubEl.textContent = subline.toUpperCase();
    this.staggerEl.classList.remove('on');
    void this.staggerEl.offsetWidth;
    this.staggerEl.classList.add('on');
    this.staggerTimer = 2.45;
  }

  update(dt: number): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (this.popTimer > 0) {
      this.popTimer -= safeDt;
      if (this.popTimer <= 0) this.comboEl.classList.remove('pop');
    }
    if (this.levelupTimer > 0) {
      this.levelupTimer -= safeDt;
      if (this.levelupTimer <= 0) this.levelupEl.classList.remove('on');
    }
    if (this.bossIntroTimer > 0) {
      this.bossIntroTimer -= safeDt;
      if (this.bossIntroTimer <= 0) this.bossIntroEl.classList.remove('on');
    }
    if (this.staggerTimer > 0) {
      this.staggerTimer -= safeDt;
      if (this.staggerTimer <= 0) this.staggerEl.classList.remove('on');
    }
    if (this.radioActiveSec > 0) {
      this.radioActiveSec -= safeDt;
      if (this.radioActiveSec <= 0) {
        this.radioEl.classList.remove('on');
        this.radioCooldownSec = RADIO_MIN_GAP_SEC;
      }
    } else if (this.radioCooldownSec > 0) {
      this.radioCooldownSec -= safeDt;
    } else if (this.radioQueue.length > 0) {
      const next = this.radioQueue.shift()!;
      this.radioEl.style.setProperty('--spk', next.accent);
      this.radioAvatarEl.classList.toggle('boss', !next.heroId);
      if (next.heroId) {
        this.radioAvatarEl.innerHTML = `<img src="${facePicture(next.heroId, HERO_DEFAULT_BODY[next.heroId])}" alt="" draggable="false">`;
      } else {
        this.radioAvatarEl.innerHTML = BOSS_SIGIL_SVG;
      }
      this.radioSpeakerEl.textContent = next.speaker;
      this.radioRoleEl.textContent = next.role;
      this.radioBodyEl.textContent = next.text;
      this.radioEl.classList.add('on');
      this.radioActiveSec = RADIO_SHOW_SEC;
    }

    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i]!;
      t.age += safeDt;
      if (t.age >= 2.8) {
        t.el.remove();
        this.toasts.splice(i, 1);
      }
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i]!;
      p.age += safeDt;
      if (p.age >= 0.88) {
        p.el.remove();
        this.popups.splice(i, 1);
      }
    }
  }

  showVictory(
    outcome: ChapterClearOutcome,
    actions: CampaignVictoryActions,
    report?: {
      elapsedSec?: number;
      kills?: number;
      damageDealt?: number;
      detonations?: number;
      staggers?: number;
      oathsteps?: number;
      peakComboRank?: string;
      mythicKey?: number;
      mythicKeyUnlockedAfter?: number | null;
      heroMasteryAfter?: { heroName: string; rank: number; title: string; leveledUp: boolean } | null;
      bossRush?: boolean;
    },
  ): void {
    const ch = chapterById(outcome.chapterId);
    const nextCh = nextChapterAfter(ch.id);
    const starsHtml = [1, 2, 3]
      .map((n) => `<span class="v-star${n <= outcome.stars ? ' lit' : ''}" style="--si:${n - 1}">${n <= outcome.stars ? '★' : '☆'}</span>`)
      .join('');
    const mins = report?.elapsedSec !== undefined ? Math.floor(report.elapsedSec / 60) : null;
    const secs = report?.elapsedSec !== undefined ? Math.floor(report.elapsedSec % 60) : null;
    const timeTxt = mins !== null && secs !== null ? `${mins}:${secs < 10 ? '0' : ''}${secs}` : null;
    const milestones: string[] = [];
    const effectivePar = report?.bossRush ? Math.max(45, Math.round(ch.starParSec * 0.35)) : ch.starParSec;
    const parDeltaSec = report?.elapsedSec !== undefined ? Math.round(report.elapsedSec) - effectivePar : null;
    const fmtDelta = (d: number): string => {
      const a = Math.abs(d);
      const m = Math.floor(a / 60);
      const s = a % 60;
      return `${d <= 0 ? '-' : '+'}${m}:${s < 10 ? '0' : ''}${s}`;
    };
    const avgDps =
      report?.damageDealt && report.damageDealt > 0 && report.elapsedSec && report.elapsedSec > 0
        ? Math.round(report.damageDealt / report.elapsedSec)
        : null;
    const parMedal = report?.elapsedSec !== undefined ? evaluateParMedal(report.elapsedSec, effectivePar) : null;
    if (outcome.newBossRushPb && timeTxt) {
      milestones.push(`<span class="v-badge gold">&#9889; New Boss Rush PB &middot; ${timeTxt}!</span>`);
    } else if (parMedal) {
      milestones.push(`<span class="v-badge ${parMedal === 'gold' ? 'gold' : 'ember'}">&#9733; ${parMedal.toUpperCase()} PAR SPEEDRUN!</span>`);
    }
    if (outcome.xpAward.ascensionsGained > 0) {
      milestones.push(`<span class="v-badge mythic">&#9733; Sovereign Ascension &rarr; ★${outcome.xpAward.newAscensionRank}</span>`);
    }
    if (outcome.newChapterMythicRecord) {
      milestones.push(`<span class="v-badge mythic">&#9889; New Chapter Record &middot; Mythic +${outcome.newChapterMythicRecord}!</span>`);
    }
    if (outcome.dailyContractCompleted) {
      milestones.push(
        `<span class="v-badge gold">&#10022; Daily Pact Complete${outcome.contractStreakAfter > 1 ? ` · Streak ${outcome.contractStreakAfter}` : ''} &middot; Bonus ${outcome.contractStreakAfter >= 3 ? 'MYTHIC ' : ''}Reliquary!</span>`,
      );
    }
    if (outcome.weeklyVaultSealReady) {
      milestones.push('<span class="v-badge mythic">&#9813; Sovereign Weekly Vault Seal Ready!</span>');
    }
    if (outcome.firstClear) milestones.push('<span class="v-badge gold">&#9733; First Clear Bonus &middot; Guaranteed Boss Trophy</span>');
    if (outcome.unlockedNextChapterId) {
      const unlockedCh = chapterById(outcome.unlockedNextChapterId);
      milestones.push(`<span class="v-badge ember">&#10022; Chapter ${unlockedCh.index} Unlocked: ${esc(unlockedCh.title)}</span>`);
    }
    if (report?.mythicKeyUnlockedAfter) {
      milestones.push(`<span class="v-badge mythic">&#9889; Mythic+ Key Upgraded &rarr; +${report.mythicKeyUnlockedAfter}</span>`);
    }
    if (report?.heroMasteryAfter?.leveledUp) {
      const hm = report.heroMasteryAfter;
      milestones.push(`<span class="v-badge gold">&#9650; ${esc(hm.heroName)} Mastery Rk ${hm.rank} &middot; ${esc(hm.title)}</span>`);
    }

    const isFinale = ch.id === 'ch12_ashen_sovereign';
    const finaleCrestHtml = isFinale
      ? `<div class="v-finale-crest" aria-hidden="true"><svg viewBox="0 0 64 42"><path d="M6 34L12 10L24 22L32 4L40 22L52 10L58 34H6ZM10 37H54V41H10V37Z" fill="url(#fcGold)"/><defs><linearGradient id="fcGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff8dc"/><stop offset="55%" stop-color="#f5c04e"/><stop offset="100%" stop-color="#b85d1a"/></linearGradient></defs></svg></div>`
      : '';

    this.victoryEl.innerHTML = `
      <div class="cmp-victory-card${isFinale ? ' finale' : ''}">
        ${isFinale || outcome.stars >= 3 ? celebrationSparksHtml(isFinale ? '#ffd466' : '#ffae44', isFinale ? 26 : 18) : ''}
        ${finaleCrestHtml}
        <p class="war-act">${isFinale ? `CHRONICLES CONCLUDED &middot; SOVEREIGN VICTOR &middot; ${esc(outcome.difficulty.toUpperCase())}${report?.mythicKey ? ` +${report.mythicKey}` : ''}` : `${esc(ch.actTitle)} &middot; ${esc(outcome.difficulty.toUpperCase())}${report?.mythicKey ? ` +${report.mythicKey}` : ''} VICTORY`}</p>
        <h2 class="war-ch-title" style="margin:0;font-size:1.85em">${esc(ch.title)}</h2>
        <div class="cmp-stars" aria-label="${outcome.stars} of 3 Stars">${starsHtml}</div>
        ${milestones.length > 0 ? `<div class="v-milestones">${milestones.join('')}</div>` : ''}
        <div class="war-rewards" style="justify-content:center">
          ${outcome.starReasons.map((r) => `<span class="cmp-pill"><b>✓</b> ${esc(r)}</span>`).join('')}
        </div>
        ${
          report
            ? `<div class="war-rewards" style="justify-content:center">
                ${timeTxt ? `<span class="cmp-pill">Clear Time <b>${timeTxt}</b>${parDeltaSec !== null ? ` <em class="${parDeltaSec <= 0 ? 'v-par-ahead' : 'v-par-behind'}">(${fmtDelta(parDeltaSec)} vs Par)</em>` : ''}</span>` : ''}
                ${report.damageDealt && report.damageDealt > 0 ? `<span class="cmp-pill power">Damage <b>${report.damageDealt.toLocaleString()}</b>${avgDps ? ` <small>&middot; ${avgDps.toLocaleString()} DPS</small>` : ''}</span>` : ''}
                ${report.peakComboRank ? `<span class="cmp-pill">Peak Style <b>${esc(report.peakComboRank)}</b></span>` : ''}
                ${report.staggers && report.staggers > 0 ? `<span class="cmp-pill">Staggers <b>${report.staggers}</b></span>` : ''}
                ${report.detonations && report.detonations > 0 ? `<span class="cmp-pill">Detonations <b>${report.detonations}</b></span>` : ''}
                ${report.oathsteps && report.oathsteps > 0 ? `<span class="cmp-pill">Oathsteps <b>${report.oathsteps}</b></span>` : ''}
                ${report.kills !== undefined && report.kills > 0 ? `<span class="cmp-pill">Vanguard Slain <b>${report.kills}</b></span>` : ''}
              </div>`
            : ''
        }
        <p class="war-line" style="max-width:38em;font-style:italic;color:#dfd4c2">“${esc(ch.epilogue)}”</p>
        ${
          isFinale
            ? `<div class="v-endgame-banner"><b>&#9733; Endless Endgame Open</b><span>Push Mythic+ Keys (+1&ndash;+20) across all 12 Chapters, ascend past Level 50 into Sovereign Ascension, and conquer rotating Daily Pact Contracts!</span></div>`
            : ''
        }
        <div class="cmp-currencies" style="justify-content:center">
          <span class="cmp-pill power">XP <b>+${outcome.xpAward.xpAdded}</b>${outcome.xpAward.levelsGained > 0 ? ` (LV ${outcome.xpAward.newLevel}!)` : ''}</span>
          <span class="cmp-pill">Shards <b>+${outcome.shardsGained}</b></span>
          <span class="cmp-pill">Ore <b>+${outcome.oreGained}</b></span>
          <span class="cmp-pill">Seals <b>+${outcome.sealsGained}</b></span>
        </div>
        <div class="cmp-victory-actions">
          <button type="button" class="cmp-chest-cta" data-v-chest="true">Unseal ${esc(outcome.chestAwarded.label)} <kbd class="v-kbd">U</kbd></button>
          ${
            report?.mythicKeyUnlockedAfter && actions.onPushMythicKey
              ? `<button type="button" class="war-launch" style="width:auto;padding:0.52em 1.4em;font-size:1.02em" data-v-push-key="${report.mythicKeyUnlockedAfter}">&#9889; Push Mythic +${report.mythicKeyUnlockedAfter} <kbd class="v-kbd">↵</kbd></button>`
              : report?.bossRush && nextCh && actions.onBossRushChain
                ? `<button type="button" class="war-launch" style="width:auto;padding:0.52em 1.4em;font-size:1.02em" data-v-rush-next="${esc(nextCh.id)}">&#9889; Boss Rush Ch ${nextCh.index} &rsaquo; <kbd class="v-kbd">↵</kbd></button>`
                : nextCh
                  ? `<button type="button" class="war-launch" style="width:auto;padding:0.52em 1.5em;font-size:1.05em" data-v-next="${esc(nextCh.id)}">Next: Ch ${nextCh.index} &rsaquo; <kbd class="v-kbd">↵</kbd></button>`
                  : ''
          }
          ${report?.bossRush && actions.onReplayBossRush ? `<button type="button" class="mini-btn" data-v-rush-retry="true" title="Immediately rerun this Boss Rush for a faster speedrun PB">&#9889; Retry PB</button>` : ''}
          ${actions.onHearthForge ? `<button type="button" class="mini-btn" data-v-forge="true">Hearth Forge <kbd class="v-kbd">F</kbd></button>` : ''}
          <button type="button" class="mini-btn ghost" data-v-map="true">War Table <kbd class="v-kbd">Esc</kbd></button>
        </div>
      </div>`;

    this.unbindVictoryKeys();
    this.victoryEl.classList.remove('hidden');
    const chestBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-v-chest]');
    const primaryBtn =
      this.victoryEl.querySelector<HTMLButtonElement>('[data-v-push-key]') ??
      this.victoryEl.querySelector<HTMLButtonElement>('[data-v-rush-next]') ??
      this.victoryEl.querySelector<HTMLButtonElement>('[data-v-next]');
    const forgeBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-v-forge]');
    const mapBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-v-map]');
    chestBtn?.addEventListener('click', () => actions.onOpenChest());
    this.victoryEl.querySelector<HTMLButtonElement>('[data-v-push-key]')?.addEventListener('click', (e) => {
      const k = Number((e.currentTarget as HTMLButtonElement).dataset.vPushKey);
      this.hideVictory();
      actions.onPushMythicKey?.(ch.id, k);
    });
    this.victoryEl.querySelector<HTMLButtonElement>('[data-v-rush-next]')?.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLButtonElement).dataset.vRushNext!;
      this.hideVictory();
      actions.onBossRushChain?.(id);
    });
    this.victoryEl.querySelector<HTMLButtonElement>('[data-v-rush-retry]')?.addEventListener('click', () => {
      this.hideVictory();
      actions.onReplayBossRush?.(ch.id);
    });
    this.victoryEl.querySelector<HTMLButtonElement>('[data-v-next]')?.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLButtonElement).dataset.vNext!;
      this.hideVictory();
      actions.onNextChapter(id);
    });
    forgeBtn?.addEventListener('click', () => {
      this.hideVictory();
      actions.onHearthForge?.();
    });
    mapBtn?.addEventListener('click', () => {
      this.hideVictory();
      actions.onWarTable();
    });
    this.bindVictoryKeys((e) => {
      if (e.key === 'u' || e.key === 'U' || e.key === ' ') {
        e.preventDefault();
        chestBtn?.click();
      } else if (e.key === 'Enter' && primaryBtn) {
        e.preventDefault();
        primaryBtn.click();
      } else if ((e.key === 'f' || e.key === 'F') && forgeBtn) {
        e.preventDefault();
        forgeBtn.click();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        mapBtn?.click();
      }
    });
  }

  /** Replayable Grand 6-Act Saga Finale Plaque unlocked once Malrik, The Ashen Sovereign falls in Chapter 12. */
  showSagaFinale(
    summary: {
      level: number;
      ascensionRank: number;
      stars: number;
      sagaPercent: number;
      bossesSlain: number;
      mythicRating: number;
      mythicTitle: string;
      trophiesOwned?: number;
      heroRanks?: ReadonlyArray<{ heroId: HeroId; rank: number; clears: number; title: string }>;
      actStars?: readonly number[];
    },
    onClose: () => void,
  ): void {
    const ch12 = chapterById('ch12_ashen_sovereign');
    const rankMap = new Map((summary.heroRanks ?? []).map((r) => [r.heroId, r]));
    let mvpId: HeroId | null = null;
    let mvpScore = 0;
    for (const r of summary.heroRanks ?? []) {
      const sc = r.rank * 100 + r.clears;
      if (sc > mvpScore) {
        mvpScore = sc;
        mvpId = r.heroId;
      }
    }
    const keepersHtml = `<div class="finale-keepers" aria-label="The Eight Keepers Roll of Honor">
      ${HERO_IDS.map((hid) => {
        const info = rankMap.get(hid);
        const isMvp = mvpId === hid && (info?.clears ?? 0) > 0;
        const body = HERO_DEFAULT_BODY[hid];
        return `<div class="fk-card${isMvp ? ' mvp' : ''}${(info?.clears ?? 0) > 0 ? ' active' : ''}" title="${esc(heroName(hid, body))}${info ? ` · Rk ${info.rank} ${info.title} (${info.clears} clears)` : ''}">
          ${isMvp ? '<span class="fk-crown">&#9733; MVP</span>' : ''}
          <img src="${facePicture(hid, body)}" alt="${esc(heroName(hid, body))}" draggable="false">
          <span>Rk ${info?.rank ?? 1}</span>
        </div>`;
      }).join('')}
    </div>`;
    const realmNames = ['Vowbridge', 'Bellgarth', 'Harrowmill', 'Fanewood', 'Hewnhollow', 'Ashen Crucible'] as const;
    const romans = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;
    const realmsHtml = `<div class="finale-realms" aria-label="Six Realms Conquered">
      ${realmNames
        .map((rName, idx) => {
          const st = summary.actStars?.[idx] ?? 6;
          return `<span class="fr-medal${st >= 6 ? ' full' : ''}"><b>Act ${romans[idx]}</b><i>${esc(rName)}</i><em>${st}/6&#9733;</em></span>`;
        })
        .join('')}
    </div>`;

    this.victoryEl.innerHTML = `
      <div class="cmp-victory-card finale finale-hall">
        ${celebrationSparksHtml('#ffd466', 26)}
        <div class="v-finale-crest" aria-hidden="true"><svg viewBox="0 0 64 42"><path d="M6 34L12 10L24 22L32 4L40 22L52 10L58 34H6ZM10 37H54V41H10V37Z" fill="url(#fcGold2)"/><defs><linearGradient id="fcGold2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff8dc"/><stop offset="55%" stop-color="#f5c04e"/><stop offset="100%" stop-color="#b85d1a"/></linearGradient></defs></svg></div>
        <p class="war-act">CHRONICLES OF THE ASHEN CROWN &middot; GRAND FINALE</p>
        <h2 class="war-ch-title" style="margin:0;font-size:1.95em">SOVEREIGN VICTOR</h2>
        <p class="war-line" style="max-width:44em;font-style:italic;color:#efe3c8">“${esc(ch12.epilogue)}”</p>
        ${keepersHtml}
        ${realmsHtml}
        <div class="cmp-currencies" style="justify-content:center">
          <span class="cmp-pill power">${summary.ascensionRank > 0 ? `Lv ${summary.level} · Asc ★${summary.ascensionRank}` : `Campaign Lv ${summary.level}`}</span>
          <span class="cmp-pill">Saga <b>${summary.sagaPercent}%</b></span>
          <span class="cmp-pill">Stars <b>${summary.stars}/36 ★</b></span>
          <span class="cmp-pill">Bosses Slain <b>${summary.bossesSlain}</b></span>
          ${summary.trophiesOwned !== undefined ? `<span class="cmp-pill">Trophies <b>${summary.trophiesOwned}/${CAMPAIGN_CHAPTERS.length}</b></span>` : ''}
          ${summary.mythicRating > 0 ? `<span class="cmp-pill mythic-pill">${esc(summary.mythicTitle)} <b>${summary.mythicRating.toLocaleString()}</b></span>` : ''}
        </div>
        <div class="v-endgame-banner"><b>&#9733; The Hearth Burns On</b><span>Thank you for conquering Oathfire: Chronicles of the Ashen Crown. Return to the War Table to chase Mythic +20 across all 12 Bosses, Masterwork +10 Relics, and Sovereign Ascension!</span></div>
        <div class="cmp-victory-actions">
          <button type="button" class="war-launch" style="width:auto;padding:0.52em 2em" data-finale-close="true">Return to Chronicle <kbd class="v-kbd">Esc</kbd></button>
        </div>
      </div>`;
    this.unbindVictoryKeys();
    this.victoryEl.classList.remove('hidden');
    const closeBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-finale-close]');
    const doClose = (): void => {
      this.hideVictory();
      onClose();
    };
    closeBtn?.addEventListener('click', doClose);
    this.bindVictoryKeys((e) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        doClose();
      }
    });
  }

  /** Motivating AAA Defeat & Tactical Retry Ceremony with Effort Consolation XP/Shards & instant Forge/Retry CTAs. */
  showDefeat(
    opts: {
      chapterId: string;
      difficulty: string;
      mythicKey?: number;
      elapsedSec: number;
      kills: number;
      damageDealt?: number;
      staggers?: number;
      bossHpPct?: number | null;
      consolationXp: number;
      consolationShards: number;
      leveledUp?: boolean;
      newLevel?: number;
    },
    actions: CampaignDefeatActions,
  ): void {
    const ch = chapterById(opts.chapterId);
    const mins = Math.floor(opts.elapsedSec / 60);
    const secs = Math.floor(opts.elapsedSec % 60);
    const timeTxt = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    const tipByArchetype: Record<string, string> = {
      warlord: 'Flank past the Siege Shield or pair Storm + Burn to shatter Stagger posture for 1.65× burst.',
      kilnHerald: 'Dodge ground flame telegraphs with Oathstep and punish during aerial descent recovery.',
      inquisitor: 'Save an Elemental Detonation for the Oath Aegis shield, then focus the choir weakpoint.',
      forgemaster: 'Break Stagger during Cataclysm Nova wind-up to interrupt the arena blast and expose the furnace core.',
      blightstalker: 'Sidestep straight-line lunges and stack Cinderbound or Sunsworn 2pc bonuses at the Hearth Forge.',
      revenant: 'Focus the glowing Heartwood spirit core between Caelum’s bark ribs and interrupt Eclipse casts with Stagger bursts.',
      sentinel: 'Break the floating Automaton’s solar core during Crater Slam wind-up and flank its orbiting aegis shield.',
      sovereign: 'Duck behind Sanctum pillars during Solar Beam and save Detonations to crack the Ashen Aegis.',
    };
    const tip = tipByArchetype[ch.boss.archetype] ?? 'Temper your Weapon Crest or invest Oath Talents at the Hearth Forge to raise Power.';

    this.victoryEl.innerHTML = `
      <div class="cmp-victory-card cmp-defeat-card">
        <p class="war-act" style="color:#ff8674">${esc(ch.actTitle)} &middot; ${esc(opts.difficulty.toUpperCase())}${opts.mythicKey ? ` +${opts.mythicKey}` : ''} &middot; THE HEARTH FALTERS</p>
        <h2 class="war-ch-title" style="margin:0;font-size:1.85em">${esc(ch.title)}</h2>
        <div class="war-rewards" style="justify-content:center">
          <span class="cmp-pill">Foe <b>${esc(ch.boss.name)}</b></span>
          ${opts.bossHpPct !== undefined && opts.bossHpPct !== null ? `<span class="cmp-pill${opts.bossHpPct <= 25 ? ' v-boss-close' : ''}">Boss HP <b>${opts.bossHpPct}%${opts.bossHpPct <= 25 ? ' · So Close!' : ''}</b></span>` : ''}
          <span class="cmp-pill">Time Survived <b>${timeTxt}</b></span>
          ${opts.damageDealt && opts.damageDealt > 0 ? `<span class="cmp-pill power">Damage <b>${opts.damageDealt.toLocaleString()}</b></span>` : ''}
          ${opts.staggers && opts.staggers > 0 ? `<span class="cmp-pill">Staggers <b>${opts.staggers}</b></span>` : ''}
          <span class="cmp-pill">Vanguard Slain <b>${opts.kills}</b></span>
        </div>
        <p class="war-line" style="max-width:38em;color:#f2d8c8"><strong>Tactical Counsel:</strong> ${esc(tip)}</p>
        <div class="cmp-currencies" style="justify-content:center">
          <span class="cmp-pill power">Effort XP <b>+${opts.consolationXp}</b>${opts.leveledUp && opts.newLevel ? ` (LV ${opts.newLevel}!)` : ''}</span>
          <span class="cmp-pill">Salvaged Shards <b>+${opts.consolationShards}</b></span>
        </div>
        <div class="cmp-victory-actions">
          <button type="button" class="war-launch" style="width:auto;padding:0.54em 1.6em;font-size:1.05em" data-d-retry="true">Retry Chapter ${ch.index} <kbd class="v-kbd">↵</kbd></button>
          <button type="button" class="cmp-chest-cta" data-d-forge="true">Upgrade at Hearth Forge <kbd class="v-kbd">F</kbd></button>
          <button type="button" class="mini-btn ghost" data-d-map="true">War Table <kbd class="v-kbd">Esc</kbd></button>
        </div>
      </div>`;

    this.unbindVictoryKeys();
    this.victoryEl.classList.remove('hidden');
    const retryBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-d-retry]');
    const forgeBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-d-forge]');
    const mapBtn = this.victoryEl.querySelector<HTMLButtonElement>('[data-d-map]');
    retryBtn?.addEventListener('click', () => {
      this.hideVictory();
      actions.onRetry();
    });
    forgeBtn?.addEventListener('click', () => {
      this.hideVictory();
      actions.onForge();
    });
    mapBtn?.addEventListener('click', () => {
      this.hideVictory();
      actions.onWarTable();
    });
    this.bindVictoryKeys((e) => {
      if (e.key === 'Enter' || e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        retryBtn?.click();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        forgeBtn?.click();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        mapBtn?.click();
      }
    });
  }

  private bindVictoryKeys(handler: (e: KeyboardEvent) => void): void {
    if (typeof window === 'undefined') return;
    this.unbindVictoryKeys();
    this.victoryKeyHandler = (e: KeyboardEvent) => {
      if (this.victoryEl.classList.contains('hidden')) return;
      if (document.querySelector('.chest-modal:not(.hidden), .codex.open')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      handler(e);
    };
    window.addEventListener('keydown', this.victoryKeyHandler);
  }

  private unbindVictoryKeys(): void {
    if (this.victoryKeyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.victoryKeyHandler);
    }
    this.victoryKeyHandler = null;
  }

  hideVictory(): void {
    this.unbindVictoryKeys();
    this.victoryEl.classList.add('hidden');
    this.victoryEl.innerHTML = '';
  }
}
