// Interactive 6-Realm / 12-Chapter Campaign War Table UI.

import './campaign.css';
import {
  BOUNTY_BY_ID,
  CAMPAIGN_CHAPTERS,
  CAMPAIGN_DIFFICULTIES,
  type CampaignDifficulty,
  OATH_DEEDS,
  RARITY_SPECS,
  RELIC_SETS,
  RELIC_SLOT_LABELS,
  RELIC_TEMPLATE_BY_ID,
  STAR_MILESTONES,
  chapterById,
  evaluateParMedal,
  mythicEscalationFor,
  rarityIndex,
} from '../../sim/campaign';
import { type Body, HERO_DATA, HERO_DEFAULT_BODY, type HeroId, ROLE_NAMES, heroName } from '../../sim/data';
import { facePicture } from '../hud/icons';
import { mapPicture } from '../menu/cards';
import { esc } from '../text';
import type { CampaignStore } from './store';

const REALM_LABELS: ReadonlyArray<{ name: string; x: number; y: number }> = [
  { name: 'Vowbridge', x: 18, y: 86 },
  { name: 'Bellgarth', x: 38, y: 21 },
  { name: 'Harrowmill', x: 60, y: 44 },
  { name: 'Fanewood', x: 54, y: 94 },
  { name: 'Hewnhollow', x: 76, y: 12 },
  { name: 'Ashen Crucible', x: 84, y: 88 },
];

const BOSS_TACTICS: Readonly<Record<string, { threat: string; counter: string }>> = {
  warlord: {
    threat: 'Molten Cleave & Siege Leap',
    counter: 'Oathstep the red cleave arc & focus Chest Core',
  },
  kilnHerald: {
    threat: 'Solar Lance & Mortar Barrage',
    counter: 'Break line-of-sight on lance wind-up & stagger',
  },
  inquisitor: {
    threat: 'Choir Aegis & Radiant Nova',
    counter: 'Trigger Oath Detonations to shatter corrupted Aegis',
  },
  forgemaster: {
    threat: 'Anvil Shockwaves & Slag Pools',
    counter: 'Leap clear of seismic rings & punish recovery',
  },
  blightstalker: {
    threat: 'Alpha Pounce & Pack Flank',
    counter: 'Time Oathstep on lunge telegraphs for Barrier burst',
  },
  revenant: {
    threat: 'Briar Snare & Heartwood Pulse',
    counter: 'Shatter exposed Heartwood Core during vine channel',
  },
  sentinel: {
    threat: 'Orbital Rune-Sweeps & Ward Beam',
    counter: 'Circle under orbital rings & fill Stagger bar',
  },
  sovereign: {
    threat: '3-Phase Cataclysm, Eclipse Ring & Solar Sweep',
    counter: 'Chain Detonations to crack Aegis & burn Stagger windows',
  },
};

export interface WarMapCallbacks {
  onLaunchChapter: (chapterId: string, difficulty: CampaignDifficulty, bossRush?: boolean) => void;
  onOpenChests: () => void;
  onOpenForge: () => void;
  onMilestoneClaimed?: () => void;
  onWarSound?: (kind: 'select' | 'claim' | 'rush') => void;
  hero?: {
    readonly id: HeroId;
    readonly body: Body;
    readonly onCycle: (step: -1 | 1) => void;
    readonly onCustomize: () => void;
  };
}

const starsText = (n: number): string => '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
const fmtSec = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const recommendedPowerFor = (recLevel: number, diff: CampaignDifficulty, mythicKey: number): number => {
  const diffMult = diff === 'mythic' ? 1.82 : diff === 'heroic' ? 1.38 : 1.0;
  return Math.round((85 + recLevel * 22) * diffMult * (1 + Math.max(0, mythicKey) * 0.14));
};

const powerReadinessOf = (
  playerPower: number,
  recPower: number,
): { label: string; cls: 'dominant' | 'ready' | 'challenging' | 'perilous'; tip: string } => {
  const ratio = playerPower / Math.max(1, recPower);
  if (ratio >= 1.15) {
    return {
      label: 'Dominant',
      cls: 'dominant',
      tip: `Your Power (${playerPower}) towers above this chapter's ${recPower} benchmark — prime for Heroic or Mythic+!`,
    };
  }
  if (ratio >= 0.9) {
    return {
      label: 'Ready',
      cls: 'ready',
      tip: `Your Power (${playerPower}) matches this chapter's ${recPower} benchmark.`,
    };
  }
  if (ratio >= 0.72) {
    return {
      label: 'Challenging',
      cls: 'challenging',
      tip: `Recommended Power ${recPower} (yours: ${playerPower}). Expect fierce boss phases — temper Relics at the Hearth Forge for an edge!`,
    };
  }
  return {
    label: 'Perilous',
    cls: 'perilous',
    tip: `Recommended Power ${recPower} (yours: ${playerPower}). Upgrade Relics or invest Oath Talents at the Hearth Forge first!`,
  };
};

let warKeyState: { container: HTMLElement; store: CampaignStore; cb: WarMapCallbacks } | null = null;
let warKeyBound = false;
let pendingWarChestSpark = false;

/** Spawns golden claim celebration sparks on the War Table Reliquary CTA (respects Reduced Motion). */
const spawnWarSparks = (anchor: HTMLElement | null): void => {
  if (!anchor || typeof document === 'undefined') return;
  if (
    document.documentElement.dataset.reducedMotion === 'on' ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const layer = document.createElement('span');
  layer.className = 'forge-spark-layer';
  layer.setAttribute('aria-hidden', 'true');
  const count = 18;
  for (let i = 0; i < count; i++) {
    const sp = document.createElement('i');
    sp.className = 'forge-spark';
    const ang = ((i + ((i % 3) - 1) * 0.14) / count) * Math.PI * 2;
    const dist = 36 + (i % 4) * 18;
    sp.style.setProperty('--sx', `${(Math.cos(ang) * dist).toFixed(1)}px`);
    sp.style.setProperty('--sy', `${(Math.sin(ang) * dist - 8).toFixed(1)}px`);
    sp.style.setProperty('--sc', i % 3 === 0 ? '#ffe894' : '#ffae44');
    sp.style.setProperty('--sd', `${(i % 4) * 24}ms`);
    const sz = 3.5 + (i % 3) * 1.4;
    sp.style.width = `${sz}px`;
    sp.style.height = `${sz}px`;
    layer.appendChild(sp);
  }
  anchor.appendChild(layer);
  window.setTimeout(() => layer.remove(), 880);
};

const ensureWarKeyListener = (): void => {
  if (warKeyBound || typeof window === 'undefined') return;
  warKeyBound = true;
  window.addEventListener('keydown', (e) => {
    const st = warKeyState;
    if (!st) return;
    if (!st.container.classList.contains('on')) return;
    const menuEl = st.container.closest('.menu');
    if (menuEl && menuEl.getAttribute('data-view') !== 'pages') return;
    if (document.querySelector('.chest-modal:not(.hidden), .cmp-victory:not(.hidden), .codex.open')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const save = st.store.get();
    const unlockedChs = CAMPAIGN_CHAPTERS.filter((c) => save.chapters[c.id]?.unlocked);
    if (unlockedChs.length === 0) return;
    const curIdx = Math.max(0, unlockedChs.findIndex((c) => c.id === save.lastChapterId));
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = unlockedChs[(curIdx + step + unlockedChs.length) % unlockedChs.length]!;
      if (next.id !== save.lastChapterId) {
        e.preventDefault();
        st.store.selectChapter(next.id);
        st.cb.onWarSound?.('select');
        renderWarMapPage(st.container, st.store, st.cb);
      }
    } else if (e.key === '1' || e.key === '2' || e.key === '3') {
      const diff: CampaignDifficulty = e.key === '1' ? 'story' : e.key === '2' ? 'heroic' : 'mythic';
      if (diff !== save.lastDifficulty) {
        e.preventDefault();
        st.store.selectChapter(save.lastChapterId, diff);
        st.cb.onWarSound?.('select');
        renderWarMapPage(st.container, st.store, st.cb);
      }
    } else if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const rec = save.chapters[save.lastChapterId];
      if (rec?.unlocked) {
        e.preventDefault();
        st.cb.onWarSound?.('rush');
        st.cb.onLaunchChapter(save.lastChapterId, save.lastDifficulty, true);
      }
    } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      st.cb.onOpenForge();
    } else if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
      const rec = save.chapters[save.lastChapterId];
      if (rec?.unlocked) {
        e.preventDefault();
        st.cb.onLaunchChapter(save.lastChapterId, save.lastDifficulty, false);
      }
    }
  });
};

export const renderWarMapPage = (
  container: HTMLElement,
  store: CampaignStore,
  cb: WarMapCallbacks,
): void => {
  warKeyState = { container, store, cb };
  ensureWarKeyListener();
  const save = store.get();
  const saga = store.saga();
  const mRating = store.mythicRating();
  const daily = store.dailyContract();
  const vault = store.weeklyVault();
  const clearedChapters = saga.chaptersCleared;
  const completedDeeds = saga.deedsCompleted;
  const lv = store.level();
  const power = store.power(cb.hero?.id);
  const stars = store.stars();
  const selected = chapterById(save.lastChapterId);
  const selectedDiff = save.lastDifficulty;
  const diffSpec = CAMPAIGN_DIFFICULTIES[selectedDiff];
  const mythicKey = selectedDiff === 'mythic' ? save.selectedMythicKey : 0;
  const mythicEsc = mythicEscalationFor(mythicKey, selected.index);
  const selRec = save.chapters[selected.id]!;
  const unlocked = selRec.unlocked;
  const chests = save.unopenedChests.length;
  const readyBounties = save.bounties.filter((b) => {
    const t = BOUNTY_BY_ID[b.templateId];
    return t !== undefined && !b.claimed && b.progress >= t.target;
  }).length;
  const readyMilestones = STAR_MILESTONES.filter(
    (ms) => stars >= ms.starsRequired && !save.claimedMilestones.includes(ms.id),
  ).length;
  const readyTotal = readyBounties + readyMilestones + vault.readyCount;

  const ACTS = [1, 2, 3, 4, 5, 6].map((act) => {
    const chs = CAMPAIGN_CHAPTERS.filter((c) => c.act === act);
    const cleared = chs.filter((c) => (save.chapters[c.id]?.bestStars ?? 0) > 0).length;
    const actStars = chs.reduce((acc, c) => acc + (save.chapters[c.id]?.bestStars ?? 0), 0);
    const unlockedChs = chs.filter((c) => save.chapters[c.id]?.unlocked);
    const jumpCh = unlockedChs[unlockedChs.length - 1] ?? chs[0]!;
    return {
      act,
      roman: ['I', 'II', 'III', 'IV', 'V', 'VI'][act - 1]!,
      realm: chs[0]!.realmName.replace(/^The /, ''),
      cleared,
      total: chs.length,
      actStars,
      unlocked: unlockedChs.length > 0,
      active: selected.act === act,
      jumpId: jumpCh.id,
    };
  });

  const pathCoords = CAMPAIGN_CHAPTERS.map((ch) => `${ch.mapPos[0]},${ch.mapPos[1]}`).join(' ');
  let furthestUnlockedIdx = 0;
  for (let i = 0; i < CAMPAIGN_CHAPTERS.length; i++) {
    if (save.chapters[CAMPAIGN_CHAPTERS[i]!.id]?.unlocked) furthestUnlockedIdx = i;
  }
  const conqueredCoords = CAMPAIGN_CHAPTERS.slice(0, furthestUnlockedIdx + 1)
    .map((ch) => `${ch.mapPos[0]},${ch.mapPos[1]}`)
    .join(' ');
  const recPower = recommendedPowerFor(selected.recommendedLevel, selectedDiff, mythicKey);
  const readiness = powerReadinessOf(power.powerScore, recPower);
  const topSet = power.activeSets.find((st) => st.fourPiece) ?? power.activeSets[0] ?? null;
  const topSetDef = topSet ? RELIC_SETS[topSet.setId] : null;

  container.innerHTML = `
    <div class="cmp-head">
      <div class="cmp-lv-wrap">
        <div class="cmp-lv-seal${lv.maxLevel ? ' ascended' : ''}" title="${lv.maxLevel ? `Sovereign Ascension ★${lv.ascensionRank} (+${Math.min(40, lv.ascensionRank)}% PWR, +${Math.min(40, lv.ascensionRank) * 25} HP, +${Math.min(40, lv.ascensionRank) * 2}% Shards)` : 'Campaign Level'}">${lv.maxLevel && lv.ascensionRank > 0 ? `★${lv.ascensionRank}` : lv.level}</div>
        <div class="cmp-xp-col">
          <div class="cmp-xp-row"><span>${lv.maxLevel ? `Ascension ★${lv.ascensionRank}` : `Campaign Lv ${lv.level}`}</span><em>${lv.maxLevel ? `${lv.ascensionIntoRank.toLocaleString()}/${lv.ascensionNeeded.toLocaleString()} XP` : `${lv.intoLevel}/${lv.neededForNext} XP`}</em></div>
          <div class="cmp-xp-track${lv.maxLevel ? ' ascended' : ''}"><i style="width:${Math.round((lv.maxLevel ? lv.ascensionFraction : lv.fraction) * 100)}%"></i></div>
        </div>
      </div>
      <div class="cmp-currencies">
        <span class="cmp-pill power">Power <b>${power.powerScore}</b></span>
        <span class="cmp-pill">Shards <b>${save.shards.toLocaleString()}</b></span>
        <span class="cmp-pill">Ore <b>${save.ore.toLocaleString()}</b></span>
        <span class="cmp-pill">Seals <b>${save.seals}</b></span>
        <span class="cmp-pill">Stars <b>${stars}/36 ★</b></span>
        ${mRating.rating > 0 ? `<span class="cmp-pill mythic-pill" title="${esc(mRating.title)} · ${mRating.chaptersTimed}/12 Chapters cleared on Mythic+ (Best +${mRating.bestKey})">M+ Rating <b>${mRating.rating.toLocaleString()}</b></span>` : ''}
        ${readyTotal > 0 ? `<button type="button" class="mini-btn cmp-claim-all" data-war-claim-all="true">Claim All Ready (${readyTotal})</button>` : ''}
        <button type="button" class="mini-btn" data-war-forge="true">Hearth Forge &amp; Talents</button>
        <button type="button" class="cmp-chest-cta" data-war-chests="true"${chests === 0 ? ' disabled' : ''}>
          ${chests > 0 ? `Unseal Reliquary (${chests})` : 'No Reliquaries'}
        </button>
      </div>
    </div>

    <div class="war-grid">
      <div class="war-map-card">
        <div class="war-map-title">
          <h2>Chronicles of the Ashen Crown${saga.sovereignSlain ? ` <em class="saga-crown">&#9733; Sovereign Victor</em>` : ''}</h2>
          <span title="Keyboard shortcuts: ←/→ chapter · 1/2/3 difficulty · F Forge · B Boss Rush">Saga ${saga.percent}% &middot; ${clearedChapters}/12 Ch &middot; ${completedDeeds}/${OATH_DEEDS.length} Deeds</span>
        </div>
        <div class="war-acts" aria-label="Campaign Act Progress">
          ${ACTS.map(
            (a) => `<button type="button" class="war-act-pill${a.active ? ' active' : ''}${a.cleared === a.total ? ' done' : ''}${!a.unlocked ? ' locked' : ''}" data-ch="${esc(a.jumpId)}"${!a.unlocked ? ' disabled' : ''} title="Act ${a.roman}: ${esc(a.realm)} (${a.cleared}/${a.total} chapters, ${a.actStars}/6★)">
              <b>Act ${a.roman}</b>
              <span>${esc(a.realm)}</span>
              <em>${a.cleared === a.total ? `✓ ${a.actStars}★` : `${a.cleared}/${a.total}`}</em>
            </button>`,
          ).join('')}
        </div>
        <div class="war-map-stage">
          <svg class="war-map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="warRoad" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stop-color="#f2b632" stop-opacity="0.82"/>
                <stop offset="60%" stop-color="#ff7a2a" stop-opacity="0.88"/>
                <stop offset="100%" stop-color="#ff4866" stop-opacity="0.96"/>
              </linearGradient>
              <linearGradient id="warRiver" x1="0" y1="1" x2="0.8" y2="0.2">
                <stop offset="0%" stop-color="#4e82a8" stop-opacity="0.32"/>
                <stop offset="100%" stop-color="#2a5870" stop-opacity="0.18"/>
              </linearGradient>
            </defs>
            <!-- Cartographic parchment elevation contours -->
            <path d="M-4 72 Q 16 62 28 74 T 56 80 T 88 94" fill="none" stroke="rgba(217,180,90,0.09)" stroke-width="0.45"/>
            <path d="M2 46 Q 26 24 46 38 T 84 22 T 104 34" fill="none" stroke="rgba(217,180,90,0.09)" stroke-width="0.45"/>
            <path d="M18 14 Q 44 6 66 18 T 98 12" fill="none" stroke="rgba(217,180,90,0.07)" stroke-width="0.4"/>
            <!-- Sunlit Vowbridge-to-Fanewood River -->
            <path d="M-2 92 C 14 78, 22 68, 32 72 S 46 92, 58 88 S 68 74, 74 102" fill="none" stroke="url(#warRiver)" stroke-width="3.6" stroke-linecap="round"/>
            <path d="M-2 92 C 14 78, 22 68, 32 72 S 46 92, 58 88 S 68 74, 74 102" fill="none" stroke="rgba(164,218,248,0.22)" stroke-width="0.6" stroke-linecap="round"/>
            <!-- Mountain Peaks framing Bellgarth, Hewnhollow & Ashen Crucible -->
            <g fill="none" stroke="rgba(232,196,132,0.2)" stroke-width="0.55" stroke-linejoin="round">
              <polyline points="22,22 27,13 32,22"/>
              <polyline points="28,24 34,15 40,24"/>
              <polyline points="64,18 70,8 76,18"/>
              <polyline points="73,19 80,9 87,19"/>
              <polyline points="80,58 86,47 92,58"/>
              <polyline points="85,68 92,55 98,68"/>
            </g>
            <!-- Volcanic caldera glow ring around The Ashen Crucible -->
            <circle cx="88" cy="68" r="11" fill="none" stroke="rgba(255,94,42,0.24)" stroke-width="0.5" stroke-dasharray="1.4 1.2"/>
            <!-- Ornate Cartographer's Compass Rose (top-left) -->
            <g transform="translate(9.5,14)" opacity="0.42">
              <circle cx="0" cy="0" r="5.2" fill="none" stroke="#f2c160" stroke-width="0.35"/>
              <polygon points="0,-6.2 1.2,-1.2 0,0 -1.2,-1.2" fill="#ffcf6e"/>
              <polygon points="0,6.2 1.2,1.2 0,0 -1.2,1.2" fill="#a88848"/>
              <polygon points="6.2,0 1.2,1.2 0,0 1.2,-1.2" fill="#a88848"/>
              <polygon points="-6.2,0 -1.2,1.2 0,0 -1.2,-1.2" fill="#a88848"/>
            </g>
            <!-- Campaign March Road: Muted Frontier Ink + Glowing Conquered Golden Path + Active Reticle -->
            <polyline points="${pathCoords}" fill="none" stroke="rgba(13,10,18,0.82)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            <polyline points="${pathCoords}" fill="none" stroke="rgba(217,180,90,0.3)" stroke-width="0.68" stroke-dasharray="1.6 1.5" stroke-linecap="round" stroke-linejoin="round"/>
            ${
              furthestUnlockedIdx > 0
                ? `<polyline points="${conqueredCoords}" fill="none" stroke="rgba(255,184,66,0.34)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
                   <polyline points="${conqueredCoords}" fill="none" stroke="url(#warRoad)" stroke-width="0.96" stroke-linecap="round" stroke-linejoin="round"/>`
                : ''
            }
            <ellipse class="war-reticle" cx="${selected.mapPos[0]}" cy="${selected.mapPos[1]}" rx="4.1" ry="6.56" fill="none" stroke="#ffe07a" stroke-width="0.58" stroke-dasharray="1.8 1.2"/>
          </svg>
          ${REALM_LABELS.map((r) => `<span class="war-realm-tag" style="left:${r.x}%;top:${r.y}%">${esc(r.name)}</span>`).join('')}
          ${CAMPAIGN_CHAPTERS.map((ch) => {
            const rec = save.chapters[ch.id]!;
            const isDaily = !daily.completed && daily.chapter.id === ch.id;
            const cls = [
              'war-node',
              ch.id === selected.id ? 'active' : '',
              rec.bestStars > 0 ? 'cleared' : '',
              isDaily ? 'daily-contract' : '',
              !rec.unlocked ? 'locked' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return `<button type="button" class="${cls}" data-ch="${esc(ch.id)}" style="left:${ch.mapPos[0]}%;top:${ch.mapPos[1]}%" title="Ch ${ch.index}: ${esc(ch.title)} (${esc(ch.realmName)})${rec.bestMythicKey > 0 ? ` · Best Mythic +${rec.bestMythicKey}` : ''}${isDaily ? ' · DAILY PACT CONTRACT (+40% XP, +50% Shards & Bonus Reliquary!)' : ''}" ${!rec.unlocked ? 'disabled' : ''}>
              ${isDaily ? `<span class="war-node-daily">★2×${rec.bestMythicKey > 0 ? ` +${rec.bestMythicKey}` : ''}</span>` : rec.bestMythicKey > 0 ? `<span class="war-node-mkey">+${rec.bestMythicKey}</span>` : ''}
              ${ch.index}
              ${rec.bestStars > 0 ? `<span class="war-node-stars">${starsText(rec.bestStars)}</span>` : ''}
            </button>`;
          }).join('')}
        </div>
        <div class="war-milestones" aria-label="Campaign Star Milestones">
          ${STAR_MILESTONES.map((ms) => {
            const claimed = save.claimedMilestones.includes(ms.id);
            const ready = !claimed && stars >= ms.starsRequired;
            return `<button type="button" class="ms-chip${ready ? ' ready' : claimed ? ' claimed' : ''}" data-ms="${esc(ms.id)}"${ready ? '' : ' disabled'} title="${esc(ms.title)}: +${ms.shards} Shards, +${ms.ore} Ore, ${ms.chestTier} Reliquary">
              <b>${ms.starsRequired}★</b>
              <span>${claimed ? 'Claimed' : ready ? 'Claim!' : esc(ms.title.split(' ')[0]!)}</span>
            </button>`;
          }).join('')}
        </div>

        <div class="daily-contract-bar${daily.completed ? ' done' : ''}" aria-label="Daily Sovereign Pact Contract">
          <div class="dc-copy">
            <b>${daily.completed ? `&#10003; Daily Pact Contract Complete${daily.streak > 0 ? ` &middot; Streak ${daily.streak}` : ''}` : `&#10022; Daily Pact Contract · Ch ${daily.chapter.index}: ${esc(daily.chapter.title)}${daily.streak > 0 ? ` · Streak ${daily.streak} &rarr; ${daily.nextStreakIfCleared}` : ''}`}</b>
            <span>${daily.completed ? `Bonus Reliquary claimed — return tomorrow to extend Streak ${daily.streak + 1} (+${Math.min(60, daily.streak * 10)}% Shards &amp; Ore${daily.streak >= 2 ? ' + MYTHIC Chest' : ''})!` : `+40% XP &middot; +${50 + Math.min(60, daily.streak * 10)}% Shards &middot; Bonus ${daily.effectiveChestTier.toUpperCase()} Reliquary${daily.nextStreakIfCleared >= 3 ? ' (Streak Upgrade!)' : ''}`}</span>
          </div>
          ${!daily.completed && selected.id !== daily.chapter.id ? `<button type="button" class="mini-btn cmp-claim-all" data-ch="${esc(daily.chapter.id)}">Select Ch ${daily.chapter.index} &rsaquo;</button>` : !daily.completed ? `<span class="cmp-pill mw-pill">Selected &#10003;</span>` : ''}
        </div>

        <div class="vault-strip" aria-label="Weekly Sovereign Vault">
          <div class="vault-head">
            <b>&#9813; Sovereign Weekly Vault</b>
            <span>${vault.runs}/10 Weekly Runs${vault.bestKey > 0 ? ` &middot; Best M+${vault.bestKey} (+${vault.keyBonusPct}% Mats)` : ' &middot; Clear M+5/M+10 to upgrade Reliquaries'}</span>
          </div>
          <div class="vault-grid">
            ${vault.seals
              .map(
                (s) => `<button type="button" class="vault-seal${s.ready ? ' ready' : s.claimed ? ' claimed' : ''}${s.upgraded ? ' upgraded' : ''}" data-vault-claim="${s.def.index}"${s.ready ? '' : ' disabled'} title="${esc(s.def.title)} (${s.def.runsRequired} Weekly Runs): +${s.shards} Shards, +${s.ore} Ore, +${s.seals} Seals &amp; ${s.effectiveTier.toUpperCase()} Reliquary${s.upgraded ? ' (Upgraded via Weekly Mythic+!)' : s.def.upgradeKeyAt ? ` · Clear M+${s.def.upgradeKeyAt} this week to upgrade to ${s.def.upgradedTier?.toUpperCase()}` : ''}">
                <div class="vs-top"><b>Seal ${s.def.numeral} &middot; ${Math.min(vault.runs, s.def.runsRequired)}/${s.def.runsRequired}</b><em>${s.effectiveTier.toUpperCase()}${s.upgraded ? ' ▲' : ''}</em></div>
                <div class="vs-bar"><i style="width:${Math.min(100, Math.round((vault.runs / s.def.runsRequired) * 100))}%"></i></div>
                <div class="vs-foot"><span>+${s.shards}S &middot; +${s.ore}O</span><strong>${s.claimed ? 'Claimed ✓' : s.ready ? 'Claim Vault!' : esc(s.def.title)}</strong></div>
              </button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="bounty-strip" aria-label="Active Oath Bounties">
          ${save.bounties
            .map((b) => {
              const tpl = BOUNTY_BY_ID[b.templateId];
              if (!tpl) return '';
              const done = b.progress >= tpl.target;
              const pct = Math.min(100, Math.round((b.progress / Math.max(1, tpl.target)) * 100));
              return `<div class="bounty-card${done ? ' ready' : ''}">
                <div class="bounty-top"><b>${esc(tpl.title)}</b><span>${b.progress}/${tpl.target}</span></div>
                <div class="bounty-desc">${esc(tpl.description)}</div>
                <div class="bounty-bar"><i style="width:${pct}%"></i></div>
                <div class="bounty-foot">
                  <span>+${tpl.shards}S &middot; +${tpl.ore}O${tpl.chestTier ? ` &middot; ${tpl.chestTier.toUpperCase()} Chest` : ''}</span>
                  ${done ? `<button type="button" class="mini-btn" data-bounty-claim="${esc(tpl.id)}">Claim!</button>` : ''}
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </div>

      <aside class="war-brief">
        <div class="war-banner">
          <img src="${mapPicture(selected.realmId)}" alt="" draggable="false">
          <div class="war-banner-meta">
            <p class="war-act">${esc(selected.actTitle)} &middot; Chapter ${selected.index}</p>
            <h2 class="war-ch-title">${esc(selected.title)}</h2>
          </div>
        </div>
        <div class="war-brief-body">
          <div class="war-boss-row">
            <div>
              <b>Boss: ${esc(selected.boss.name)}</b>
              <span>${esc(selected.boss.title)} &middot; ${selected.boss.phases} Phases</span>
              ${(() => {
                const tac = BOSS_TACTICS[selected.boss.archetype];
                return tac
                  ? `<div class="war-boss-tactic"><em>Intel:</em> ${esc(tac.threat)} &middot; <b>${esc(tac.counter)}</b></div>`
                  : '';
              })()}
            </div>
            <div class="war-rec-group">
              <span class="cmp-pill">Rec. Lv <b>${selected.recommendedLevel}</b></span>
              <span class="cmp-pill war-ready ${readiness.cls}" title="${esc(readiness.tip)}">${esc(readiness.label)} <b>Rec ${recPower}</b></span>
            </div>
          </div>

          ${
            selRec.clears > 0
              ? (() => {
                  const medal = evaluateParMedal(selRec.bestTimeSec, selected.starParSec);
                  return `<div class="war-pb-strip" aria-label="Chapter Personal Best Record">
                    <span class="war-pb-stars">${starsText(selRec.bestStars)}</span>
                    <span>PB <b>${selRec.bestTimeSec ? fmtSec(selRec.bestTimeSec) : '—'}</b> <small>(Par ${fmtSec(selected.starParSec)})</small></span>
                    ${medal ? `<em class="par-medal ${medal}" title="Speedrun Par Medal (${medal.toUpperCase()})">&#9733; ${medal.toUpperCase()}</em>` : ''}
                    ${selRec.bestBossRushSec ? `<em class="rush-pb-chip" title="Boss Rush Speedrun Personal Best">&#9889; Rush ${fmtSec(selRec.bestBossRushSec)}</em>` : ''}
                    ${selRec.bestMythicKey > 0 ? `<em class="mkey-chip" title="Highest Mythic+ Key cleared on this chapter">M+${selRec.bestMythicKey}</em>` : ''}
                    <span>Style <b>${esc(selRec.bestComboRank)}</b></span>
                    <span>Clears <b>${selRec.clears}</b></span>
                    ${selRec.clearedDifficulties.length > 0 ? `<span class="war-pb-diffs">${selRec.clearedDifficulties.map((d) => d[0]!.toUpperCase()).join('·')}</span>` : ''}
                  </div>`;
                })()
              : ''
          }

          <div class="war-dialogue">
            ${selected.briefing
              .map(
                (line) =>
                  `<div class="war-line-row">${line.heroId ? `<img class="war-line-face" style="--wl-c:${esc(line.accent)}" src="${facePicture(line.heroId, HERO_DEFAULT_BODY[line.heroId])}" alt="" draggable="false">` : ''}<p class="war-line"><strong style="color:${esc(line.accent)}">${esc(line.speaker)}:</strong> “${esc(line.text)}”</p></div>`,
              )
              .join('')}
          </div>

          <div class="war-diffs" role="radiogroup" aria-label="Mission Difficulty">
            {DIFF_BTNS}
          </div>

          ${
            selectedDiff === 'mythic'
              ? `<div class="mythic-bar">
                  <div class="mythic-key-ctrl">
                    <span>Mythic Key <b>+${save.selectedMythicKey}</b> <small>(Max +${save.mythicKeyUnlocked})</small></span>
                    <div>
                      <button type="button" class="mini-btn ghost" data-mkey="-1"${save.selectedMythicKey <= 0 ? ' disabled' : ''}>&minus;</button>
                      <button type="button" class="mini-btn ghost" data-mkey="1"${save.selectedMythicKey >= save.mythicKeyUnlocked ? ' disabled' : ''}>+</button>
                    </div>
                  </div>
                  ${
                    mythicEsc.affixes.length > 0
                      ? `<div class="mythic-affixes">${mythicEsc.affixes
                          .map((a) => `<span class="cmp-pill" style="border-color:${a.accent}" title="${esc(a.tagline)}"><b style="color:${a.accent}">${esc(a.name)}</b></span>`)
                          .join('')}</div>`
                      : `<span class="relic-meta">Raise Mythic Key (+1..+20) to activate Sovereign Affixes &amp; escalating Mythic loot!</span>`
                  }
                </div>`
              : ''
          }

          <div class="war-rewards">
            <span class="cmp-pill">XP <b>+${Math.round(selected.rewards.xp * diffSpec.xpMult * mythicEsc.rewardMult)}</b></span>
            <span class="cmp-pill">Shards <b>+${Math.round(selected.rewards.shards * diffSpec.shardMult * mythicEsc.rewardMult)}</b></span>
            <span class="cmp-pill">Ore <b>+${Math.round(selected.rewards.ore * diffSpec.oreMult * mythicEsc.rewardMult)}</b></span>
            <span class="cmp-pill">Seals <b>+${selected.rewards.seals + diffSpec.sealBonus + Math.floor(mythicKey / 3)}</b></span>
            <span class="cmp-pill">Drop <b>${esc(selected.rewards.chestTier.toUpperCase())} Reliquary</b></span>
          </div>

          ${(() => {
            const tpl = RELIC_TEMPLATE_BY_ID[selected.boss.trophyRelicTemplateId];
            if (!tpl) return '';
            const ownedCopies = save.inventory.filter((it) => it.templateId === tpl.id);
            const bestOwned = ownedCopies.reduce<(typeof ownedCopies)[number] | null>((best, cur) => {
              if (!best) return cur;
              const rDiff = rarityIndex(cur.rarity) - rarityIndex(best.rarity);
              if (rDiff !== 0) return rDiff > 0 ? cur : best;
              return cur.upgradeLevel > best.upgradeLevel ? cur : best;
            }, null);
            const isEquipped = bestOwned !== null && save.equipped[tpl.slot] === bestOwned.uid;
            const rarSpec = RARITY_SPECS[bestOwned ? bestOwned.rarity : tpl.minRarity];
            const setDef = tpl.setId ? RELIC_SETS[tpl.setId] : null;
            const statusText = isEquipped
              ? `Equipped${bestOwned.upgradeLevel > 0 ? ` +${bestOwned.upgradeLevel}` : ''}`
              : bestOwned
                ? `✓ Owned · ${RARITY_SPECS[bestOwned.rarity].label}${bestOwned.upgradeLevel > 0 ? ` +${bestOwned.upgradeLevel}` : ''}`
                : `${RARITY_SPECS[tpl.minRarity].label}+ Trophy Drop`;
            return `<div class="war-trophy-row${bestOwned ? ' owned' : ''}" style="--wt-c:${rarSpec.color}" title="${esc(tpl.lore)}">
              <span class="wt-badge">&#9733; Trophy</span>
              <b class="wt-name">${esc(tpl.name)}</b>
              <span class="wt-meta">${esc(RELIC_SLOT_LABELS[tpl.slot])}${setDef ? ` &middot; ${esc(setDef.id === 'sovereign' ? 'Sovereign' : setDef.name.split(' ')[0]!)}` : ''}${tpl.passiveName ? ` &middot; <em>${esc(tpl.passiveName)}</em>` : ''}</span>
              <span class="wt-state${isEquipped ? ' eq' : bestOwned ? ' own' : ''}">${esc(statusText)}</span>
            </div>`;
          })()}

          ${
            cb.hero
              ? (() => {
                  const h = HERO_DATA[cb.hero.id];
                  const m = store.heroMastery(cb.hero.id);
                  return `<div class="war-hero-strip">
                    <img src="${facePicture(cb.hero.id, cb.hero.body)}" alt="" draggable="false">
                    <div class="war-hero-info">
                      <b>${esc(heroName(cb.hero.id, cb.hero.body))} <em class="hero-mastery-tag">Rk ${m.rank} ${esc(m.title)}</em></b>
                      <span>${esc(h.archetype)} &middot; ${esc(ROLE_NAMES[h.role])}${m.powerBonusPct > 0 ? ` &middot; +${m.powerBonusPct}% PWR / +${m.hpBonus} HP` : m.clears > 0 ? ` &middot; ${m.clears} Clear${m.clears === 1 ? '' : 's'}` : ''}</span>
                    </div>
                    <button type="button" class="mini-btn ghost" data-hero-step="-1" title="Previous Hero">&lsaquo;</button>
                    <button type="button" class="mini-btn ghost" data-hero-step="1" title="Next Hero">&rsaquo;</button>
                    <button type="button" class="mini-btn" data-hero-custom="true">Heroes</button>
                  </div>`;
                })()
              : ''
          }

          ${
            save.loadouts.some((l) => l !== null) || topSetDef
              ? `<div class="war-loadout-strip" aria-label="Quick Build Loadout Switcher">
                  ${
                    save.loadouts.some((l) => l !== null)
                      ? `<span class="wls-lbl">Build</span>
                        ${save.loadouts
                          .map((l, idx) =>
                            l
                              ? `<button type="button" class="wls-btn${save.activeLoadout === idx ? ' on' : ''}" data-war-loadout="${idx}" title="Equip Loadout ${['I', 'II', 'III'][idx]}: ${esc(l.name)} (PWR ${l.savedPower})">${['I', 'II', 'III'][idx]} &middot; ${esc(l.name)} <b>${l.savedPower}</b></button>`
                              : '',
                          )
                          .join('')}`
                      : topSetDef && topSet
                        ? `<span class="wls-lbl">Order</span><span class="wls-hint">${esc(topSet.fourPiece ? topSetDef.fourPieceLabel : topSetDef.twoPieceLabel)}</span>`
                        : ''
                  }
                  ${
                    topSetDef && topSet
                      ? `<span class="wls-order" style="--wls-c:${esc(topSetDef.accent)}" title="${esc(topSet.fourPiece ? topSetDef.fourPieceLabel : topSetDef.twoPieceLabel)}">&#9733; ${esc(topSet.setId === 'sovereign' ? 'Sovereign' : topSetDef.name.split(' ')[0]!)} ${Math.min(4, topSet.count)}/4</span>`
                      : ''
                  }
                </div>`
              : ''
          }

          <div class="war-launch-row">
            <button type="button" class="war-launch" data-war-launch="true"${!unlocked ? ' disabled' : ''}>
              ${
                selRec.clears > 0
                  ? `Replay Chapter ${selected.index} (${selectedDiff === 'mythic' && mythicKey > 0 ? `Mythic +${mythicKey}` : diffSpec.label})`
                  : `March to Chapter ${selected.index}`
              }
            </button>
            ${
              selRec.clears > 0
                ? `<button type="button" class="war-boss-rush" data-war-rush="true" title="Skip Seals: Draft 1 Oath Boon and confront ${esc(selected.boss.name)} immediately! (Shortcut: B)">Boss Rush &#9889;</button>`
                : ''
            }
          </div>
        </div>
      </aside>
    </div>`.replace(
    '{DIFF_BTNS}',
    (['story', 'heroic', 'mythic'] as const)
      .map((d) => {
        const spec = CAMPAIGN_DIFFICULTIES[d];
        const bonus = d === 'story' ? '1.0x Rewards' : d === 'heroic' ? '+45% Loot' : '+95% + Mythic';
        return `<button type="button" data-diff="${d}" class="${d === selectedDiff ? 'on' : ''}"><b>${esc(spec.label)}</b><i>${bonus}</i></button>`;
      })
      .join(''),
  );

  if (pendingWarChestSpark) {
    pendingWarChestSpark = false;
    spawnWarSparks(container.querySelector<HTMLElement>('[data-war-chests]'));
  }

  container.querySelectorAll<HTMLButtonElement>('[data-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.selectChapter(btn.dataset.ch!);
      cb.onWarSound?.('select');
      renderWarMapPage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.selectChapter(selected.id, btn.dataset.diff as CampaignDifficulty);
      cb.onWarSound?.('select');
      renderWarMapPage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ms]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (store.claimMilestone(btn.dataset.ms!)) {
        pendingWarChestSpark = true;
        cb.onWarSound?.('claim');
        cb.onMilestoneClaimed?.();
        renderWarMapPage(container, store, cb);
      }
    });
  });

  container.querySelector<HTMLButtonElement>('[data-war-launch]')?.addEventListener('click', () => {
    if (unlocked) cb.onLaunchChapter(selected.id, selectedDiff, false);
  });

  container.querySelector<HTMLButtonElement>('[data-war-rush]')?.addEventListener('click', () => {
    if (unlocked && selRec.clears > 0) {
      cb.onWarSound?.('rush');
      cb.onLaunchChapter(selected.id, selectedDiff, true);
    }
  });

  container.querySelector<HTMLButtonElement>('[data-war-chests]')?.addEventListener('click', () => {
    if (store.get().unopenedChests.length > 0) cb.onOpenChests();
  });

  container.querySelector<HTMLButtonElement>('[data-war-forge]')?.addEventListener('click', () => {
    cb.onOpenForge();
  });

  container.querySelector<HTMLButtonElement>('[data-war-claim-all]')?.addEventListener('click', () => {
    const res = store.claimAllReady();
    if (res.bounties > 0 || res.milestones > 0 || res.vaultSeals > 0) {
      pendingWarChestSpark = true;
      cb.onWarSound?.('claim');
      cb.onMilestoneClaimed?.();
      renderWarMapPage(container, store, cb);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-vault-claim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (store.claimWeeklyVault(Number(btn.dataset.vaultClaim))) {
        pendingWarChestSpark = true;
        cb.onWarSound?.('claim');
        cb.onMilestoneClaimed?.();
        renderWarMapPage(container, store, cb);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-hero-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cb.hero?.onCycle(Number(btn.dataset.heroStep) < 0 ? -1 : 1);
      cb.onWarSound?.('select');
      renderWarMapPage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-mkey]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextKey = save.selectedMythicKey + (Number(btn.dataset.mkey) < 0 ? -1 : 1);
      store.selectChapter(selected.id, 'mythic', nextKey);
      cb.onWarSound?.('select');
      renderWarMapPage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bounty-claim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.claimBounty(btn.dataset.bountyClaim!);
      if (res.claimed) {
        pendingWarChestSpark = true;
        cb.onWarSound?.('claim');
        cb.onMilestoneClaimed?.();
        renderWarMapPage(container, store, cb);
      }
    });
  });

  container.querySelector<HTMLButtonElement>('[data-hero-custom]')?.addEventListener('click', () => {
    cb.hero?.onCustomize();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-war-loadout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (store.applyLoadout(Number(btn.dataset.warLoadout))) {
        cb.onWarSound?.('select');
        renderWarMapPage(container, store, cb);
      }
    });
  });
};
