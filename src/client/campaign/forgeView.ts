// Hearth Forge (5-Slot Relic Equipment, +0..+10 Tempering, Salvage, Chest Crafting, Pity Tracker)
// & 12-Node Oath Talent Constellation UI.

import './campaign.css';
import {
  CAMPAIGN_CHAPTERS,
  CRAFT_CHEST_COSTS,
  type ChestTier,
  HERO_MASTERY_MILESTONES,
  INSCRIBE_RELIC_COST,
  MAX_INVENTORY_ITEMS,
  PITY_RULES,
  RARITY_SPECS,
  REFORGE_ORDER_COST,
  RELIC_INSCRIPTION_IDS,
  RELIC_INSCRIPTIONS,
  RELIC_SET_IDS,
  RELIC_SETS,
  RELIC_SLOTS,
  RELIC_SLOT_LABELS,
  RELIC_TEMPLATE_BY_ID,
  type RelicInscriptionId,
  type RelicItem,
  type RelicSetId,
  type RelicSlot,
  TALENT_LIST,
  TALENT_PRESETS,
  type TalentId,
  type TalentPath,
  type TalentPresetId,
  ascendRelicCost,
  canInvestTalent,
  claimableHeroMasteryOf,
  equippedRelicMap,
  evaluateParMedal,
  forgeUpgradeCost,
  heroMasteryMilestoneKey,
  nextRelicRarity,
  rarityIndex,
  relicScoreOf,
  relicStatsAtLevel,
  salvageYield,
  spentTalentPoints,
  temperRelicMax,
  totalCampaignStars,
  totalTalentPointsForLevel,
} from '../../sim/campaign';
import { HERO_DATA, HERO_DEFAULT_BODY, HERO_IDS, heroName } from '../../sim/data';
import { facePicture } from '../hud/icons';
import { esc } from '../text';
import type { CampaignStore } from './store';

export interface ForgeCallbacks {
  onOpenChests: () => void;
  onForgeSound?: (kind: 'temper' | 'masterwork' | 'attune' | 'inscribe' | 'ascend' | 'equip' | 'salvage' | 'talent' | 'craft' | 'mastery') => void;
  onBossRush?: (chapterId: string) => void;
  onViewFinale?: () => void;
}

const formatRelicStats = (item: RelicItem): string => {
  const s = relicStatsAtLevel(item);
  const parts: string[] = [];
  if (s.power > 0) parts.push(`+${Math.round(s.power * 100)}% Power`);
  if (s.maxHp > 0) parts.push(`+${s.maxHp} HP`);
  if (s.armor > 0) parts.push(`+${s.armor} Armor`);
  if (s.stagger > 0) parts.push(`+${Math.round(s.stagger * 100)}% Stagger`);
  if (s.critChance > 0) parts.push(`+${Math.round(s.critChance * 100)}% Crit`);
  if (s.critMult > 0) parts.push(`+${Math.round(s.critMult * 100)}% Crit Dmg`);
  if (s.cooldownRate > 0) parts.push(`+${Math.round(s.cooldownRate * 100)}% Haste`);
  if (s.moveSpeed > 0) parts.push(`+${Math.round(s.moveSpeed * 100)}% Speed`);
  if (s.lifesteal > 0) parts.push(`+${Math.round(s.lifesteal * 100)}% Leech`);
  if (s.shardBonus > 0) parts.push(`+${Math.round(s.shardBonus * 100)}% Shards`);
  return parts.join(' · ') || 'Base Relic';
};

/** Renders concise green/coral per-stat deltas comparing a Vault Relic against the currently equipped Relic in that slot. */
const formatRelicDiffHtml = (candidate: RelicItem, equipped: RelicItem): string => {
  const a = relicStatsAtLevel(candidate);
  const b = relicStatsAtLevel(equipped);
  const rows: Array<[string, number, boolean]> = [
    ['Power', Math.round((a.power - b.power) * 100), true],
    ['HP', Math.round(a.maxHp - b.maxHp), false],
    ['Armor', Math.round(a.armor - b.armor), false],
    ['Stagger', Math.round((a.stagger - b.stagger) * 100), true],
    ['Crit', Math.round((a.critChance - b.critChance) * 100), true],
    ['Crit Dmg', Math.round((a.critMult - b.critMult) * 100), true],
    ['Haste', Math.round((a.cooldownRate - b.cooldownRate) * 100), true],
    ['Speed', Math.round((a.moveSpeed - b.moveSpeed) * 100), true],
    ['Leech', Math.round((a.lifesteal - b.lifesteal) * 100), true],
    ['Shards', Math.round((a.shardBonus - b.shardBonus) * 100), true],
  ];
  const chips: string[] = [];
  for (const [label, delta, pct] of rows) {
    if (delta === 0) continue;
    const sign = delta > 0 ? '+' : '';
    const unit = pct ? '%' : '';
    chips.push(`<span class="${delta > 0 ? 'rd-pos' : 'rd-neg'}">${sign}${delta}${unit} ${label}</span>`);
  }
  return chips.length > 0 ? `<div class="relic-diff">vs Equipped: ${chips.slice(0, 4).join(' &middot; ')}</div>` : '';
};

let activeSubTab: 'forge' | 'talents' | 'chronicle' = 'forge';

/** Switches the Hearth Forge sub-tab programmatically (e.g. jumping straight to Chronicle Trophy claims). */
export const setForgeSubTab = (tab: 'forge' | 'talents' | 'chronicle'): void => {
  activeSubTab = tab;
};
let vaultSlotFilter: 'all' | RelicSlot = 'all';
let vaultOrderFilter: RelicSetId | null = null;
let vaultSearchQuery = '';
let vaultUpgradesOnly = false;
let vaultSortMode: 'power' | 'rarity' | 'set' = 'power';
let salvageTierThreshold: 'common' | 'uncommon' | 'rare' = 'uncommon';
let bestiaryFilter: 'all' | 'stars' | 'gold' | 'mythic20' | 'trophy' = 'all';
let justTemperedUid: string | null = null;
let lastPowerDelta: { delta: number; seq: number } = { delta: 0, seq: 0 };
let pendingForgeBurst: { uid: string; color: string; count: number } | null = null;
let pendingTalentBurst: { id: TalentId; color: string; count: number } | null = null;
let attuneOpenUid: string | null = null;
let inscribeOpenUid: string | null = null;

/** Spawns a pure CSS GPU-composited radial anvil spark burst from an element (skipped under Reduced Motion). */
const spawnAnvilSparks = (anchor: HTMLElement | null, color: string, count = 16): void => {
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
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const sp = document.createElement('i');
    sp.className = 'forge-spark';
    const ang = ((i + ((i % 3) - 1) * 0.16) / count) * Math.PI * 2;
    const dist = 34 + (i % 5) * 18;
    const dx = Math.cos(ang) * dist;
    const dy = Math.sin(ang) * dist - 12;
    const size = 3 + (i % 3) * 1.4;
    sp.style.setProperty('--sx', `${dx.toFixed(1)}px`);
    sp.style.setProperty('--sy', `${dy.toFixed(1)}px`);
    sp.style.setProperty('--sc', color);
    sp.style.setProperty('--sd', `${(i % 4) * 28}ms`);
    sp.style.width = `${size}px`;
    sp.style.height = `${size}px`;
    frag.appendChild(sp);
  }
  layer.appendChild(frag);
  anchor.appendChild(layer);
  window.setTimeout(() => layer.remove(), 760);
};
const expandedChronicles = new Set<string>();
let forgeKeyState: { container: HTMLElement; store: CampaignStore; cb: ForgeCallbacks } | null = null;
let forgeKeyBound = false;

const ensureForgeKeyListener = (): void => {
  if (forgeKeyBound || typeof window === 'undefined') return;
  forgeKeyBound = true;
  window.addEventListener('keydown', (e) => {
    const st = forgeKeyState;
    if (!st || !st.container.classList.contains('on')) return;
    const menuEl = st.container.closest('.menu');
    if (menuEl && menuEl.getAttribute('data-view') !== 'pages') return;
    if (document.querySelector('.chest-modal:not(.hidden), .cmp-victory:not(.hidden), .codex.open')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const nextTab = e.key === '1' ? 'forge' : e.key === '2' ? 'talents' : 'chronicle';
      if (nextTab !== activeSubTab) {
        e.preventDefault();
        activeSubTab = nextTab;
        renderForgePage(st.container, st.store, st.cb);
      }
    } else if (e.key === 'Escape' && (attuneOpenUid !== null || inscribeOpenUid !== null)) {
      e.preventDefault();
      attuneOpenUid = null;
      inscribeOpenUid = null;
      renderForgePage(st.container, st.store, st.cb);
    }
  });
};

const ARCHETYPE_LABELS: Record<string, string> = {
  warlord: 'Siege Warlord',
  kilnHerald: 'Flame Seraph',
  inquisitor: 'Choir Inquisitor',
  forgemaster: 'Slag Forgemaster',
  blightstalker: 'Alpha Wolf-Behemoth',
  revenant: 'Elder Root-Warden',
  sentinel: 'Sanctum Automaton',
  sovereign: 'Ashen Colossus',
};

export const renderForgePage = (
  container: HTMLElement,
  store: CampaignStore,
  cb: ForgeCallbacks,
): void => {
  forgeKeyState = { container, store, cb };
  ensureForgeKeyListener();
  const save = store.get();
  const lv = store.level();
  const power = store.power();
  const equipped = equippedRelicMap(save);
  const totalPts = totalTalentPointsForLevel(lv.level);
  const spentPts = spentTalentPoints(save.talents);
  const availPts = Math.max(0, totalPts - spentPts);
  const chests = save.unopenedChests.length;
  const deedList = store.deeds();
  const readyDeeds = deedList.filter((d) => d.ready).length;
  const readyMasteryList = claimableHeroMasteryOf(save, HERO_IDS);
  const readyMastery = readyMasteryList.length;
  const readyChronicle = readyDeeds + readyMastery;

  const upgradeCount = save.inventory.filter((i) => {
    if (save.equipped[i.slot] === i.uid) return false;
    const cur = equipped[i.slot];
    return !cur || relicScoreOf(i) > relicScoreOf(cur);
  }).length;

  const searchNeedle = vaultSearchQuery.trim().toLowerCase();
  const sortedVault = [...save.inventory]
    .filter((i) => vaultSlotFilter === 'all' || i.slot === vaultSlotFilter)
    .filter((i) => vaultOrderFilter === null || i.setId === vaultOrderFilter)
    .filter((i) => {
      if (!searchNeedle) return true;
      const setName = i.setId ? RELIC_SETS[i.setId].name : '';
      const runeDef = i.inscription ? RELIC_INSCRIPTIONS[i.inscription] : null;
      const hay = [
        i.name,
        i.passiveName ?? '',
        RARITY_SPECS[i.rarity].label,
        RELIC_SLOT_LABELS[i.slot],
        setName,
        runeDef ? `${runeDef.name} ${runeDef.summary}` : '',
        formatRelicStats(i),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(searchNeedle);
    })
    .filter((i) => {
      if (!vaultUpgradesOnly) return true;
      if (save.equipped[i.slot] === i.uid) return false;
      const cur = equipped[i.slot];
      return !cur || relicScoreOf(i) > relicScoreOf(cur);
    })
    .sort((a, b) => {
      const eqDiff = (save.equipped[b.slot] === b.uid ? 1 : 0) - (save.equipped[a.slot] === a.uid ? 1 : 0);
      if (eqDiff !== 0) return eqDiff;
      if (vaultSortMode === 'rarity') {
        return (
          rarityIndex(b.rarity) - rarityIndex(a.rarity) ||
          relicScoreOf(b) - relicScoreOf(a) ||
          b.upgradeLevel - a.upgradeLevel
        );
      }
      if (vaultSortMode === 'set') {
        const sa = a.setId ?? 'zzzz';
        const sb = b.setId ?? 'zzzz';
        return sa.localeCompare(sb) || relicScoreOf(b) - relicScoreOf(a) || rarityIndex(b.rarity) - rarityIndex(a.rarity);
      }
      return (
        relicScoreOf(b) - relicScoreOf(a) ||
        rarityIndex(b.rarity) - rarityIndex(a.rarity) ||
        b.upgradeLevel - a.upgradeLevel
      );
    });

  const salvageCap = rarityIndex(salvageTierThreshold);
  const batchSalvageCount = save.inventory.filter(
    (i) => save.equipped[i.slot] !== i.uid && !i.locked && rarityIndex(i.rarity) <= salvageCap,
  ).length;
  const salvageLabel = salvageTierThreshold === 'common' ? 'Common' : salvageTierThreshold === 'uncommon' ? '≤ Uncommon' : '≤ Rare';

  const SHORT_SLOT: Record<RelicSlot, string> = {
    weapon: 'Weapon',
    mantle: 'Mantle',
    signet: 'Signet',
    talisman: 'Talisman',
    crown: 'Crown',
  };

  const renderForgeTab = (): string => `
    <div class="forge-layout">
      <div class="forge-card">
        <h3>Equipped Oath Relics &amp; Stats</h3>
        <div class="armory-bar" aria-label="Buildcraft Loadout Armory">
          ${[0, 1, 2]
            .map((idx) => {
              const roman = ['I', 'II', 'III'][idx]!;
              const preset = save.loadouts[idx];
              const isActive = save.activeLoadout === idx && preset !== null;
              return `<div class="armory-slot${isActive ? ' active' : ''}${preset ? '' : ' empty'}">
                <button type="button" class="armory-equip" data-loadout-apply="${idx}"${preset ? '' : ' disabled'} title="${preset ? `Equip ${esc(preset.name)} Relics & Talents` : 'Save your current build here first'}">
                  <em>${roman}</em>
                  <span>${preset ? esc(preset.name) : 'Empty Slot'}</span>
                  ${preset ? `<b>${preset.savedPower}</b>` : ''}
                </button>
                <button type="button" class="armory-save" data-loadout-save="${idx}" title="Save current Equipped Relics & Talents into Loadout ${roman}">Save</button>
                ${preset ? `<button type="button" class="armory-clear" data-loadout-clear="${idx}" title="Clear Loadout ${roman}" aria-label="Clear Loadout ${roman}">&times;</button>` : ''}
              </div>`;
            })
            .join('')}
        </div>
        <div class="stat-strip">
          <div class="stat-cell" title="Total PvE Damage Multiplier from Campaign Level, Oath Talents, Equipped Relics, Hearth Runes, Set Orders &amp; Ascension (Ult Charge +${Math.round((power.ultChargeRate - 1) * 100)}%)"><span>Power</span><b>${Math.round(power.damageMult * 100)}%</b></div>
          <div class="stat-cell" title="Flat Bonus Max HP added to your Hero in Campaign &amp; Raid encounters${power.shieldOnOathstep > 0 ? ` · Oathstep Barrier +${power.shieldOnOathstep}` : ''}"><span>Bonus HP</span><b>+${power.maxHpBonus}</b></div>
          <div class="stat-cell" title="Hyperbolic EHP Armor Mitigation: armor / (armor + 100) — scales smoothly with zero cliff"><span>Armor DR</span><b>${Math.round(power.damageReduction * 100)}%</b></div>
          <div class="stat-cell" title="Pseudo-Random Distribution (PRD) Critical Strike Chance dealing ${power.critMult.toFixed(2)}× Critical Damage"><span>PRD Crit</span><b>${Math.round(power.critChance * 100)}%</b></div>
          <div class="stat-cell" title="Boss &amp; Vanguard Posture Break Multiplier — fill Boss Stagger bars faster to open 1.65× burst windows"><span>Stagger</span><b>${Math.round(power.staggerMult * 100)}%</b></div>
          <div class="stat-cell" title="Ability Cooldown Recharge Speed (${Math.round(power.cooldownRate * 100)}%) · Move Speed +${Math.round((power.moveSpeedMult - 1) * 100)}%"><span>Haste</span><b>${Math.round(power.cooldownRate * 100)}%</b></div>
          <div class="stat-cell" title="Life Leech restoring HP on every hit dealt to Vanguard &amp; Story Bosses"><span>Leech</span><b>${Math.round(power.lifesteal * 100)}%</b></div>
          <div class="stat-cell" title="Bonus Ember Shards earned from clears &amp; field drops · Reliquary Rarity Luck +${Math.round(power.rarityLuck * 100)}%"><span>Shard Luck</span><b>+${Math.round(power.shardBonus * 100)}%</b></div>
        </div>

        ${
          power.activeSets.length > 0
            ? `<div class="war-rewards">${power.activeSets
                .map((s) => {
                  const def = RELIC_SETS[s.setId];
                  return `<span class="cmp-pill" style="border-color:${def.accent}"><b>${esc(def.name)} (${s.count}/4)</b> ${s.fourPiece ? esc(def.fourPieceLabel) : esc(def.twoPieceLabel)}</span>`;
                })
                .join('')}</div>`
            : `<p class="relic-meta" style="margin:0">Equip 2 or 4 Relics from the same Order (Sunsworn, Cinderbound, Nightfang, Sovereign) to awaken Set Bonuses.</p>`
        }

        <div class="slot-list">
          ${RELIC_SLOTS.map((slot) => {
            const item = equipped[slot];
            if (!item) {
              return `<div class="relic-row" style="--rar:#6c6258">
                <div><div class="relic-name">${esc(RELIC_SLOT_LABELS[slot])}</div><div class="relic-meta">Empty Slot &mdash; Unseal Reliquaries to claim gear</div></div>
              </div>`;
            }
            const rSpec = RARITY_SPECS[item.rarity];
            const cost = forgeUpgradeCost(item);
            const canAfford =
              cost !== null &&
              save.shards >= cost.shards &&
              save.ore >= cost.ore &&
              save.seals >= cost.seals;
            const nextPreview = cost
              ? formatRelicStats({ ...item, upgradeLevel: item.upgradeLevel + 1 })
              : null;
            const curScore = relicScoreOf(item);
            const nextScoreDelta = cost
              ? Math.max(1, relicScoreOf({ ...item, upgradeLevel: item.upgradeLevel + 1 }) - curScore)
              : 0;
            const canReforge =
              save.shards >= REFORGE_ORDER_COST.shards &&
              save.ore >= REFORGE_ORDER_COST.ore &&
              save.seals >= REFORGE_ORDER_COST.seals;
            const attuneOpen = attuneOpenUid === item.uid;
            const inscribeOpen = inscribeOpenUid === item.uid;
            const runeDef = item.inscription ? RELIC_INSCRIPTIONS[item.inscription] : null;
            const canInscribe =
              save.shards >= INSCRIBE_RELIC_COST.shards &&
              save.ore >= INSCRIBE_RELIC_COST.ore &&
              save.seals >= INSCRIBE_RELIC_COST.seals;
            const isMasterwork = cost === null;
            const maxPlan = canAfford ? temperRelicMax(save, item.uid) : null;
            const nextRar = nextRelicRarity(item.rarity);
            const ascCost = ascendRelicCost(item);
            const ascScoreDelta = nextRar
              ? Math.max(1, relicScoreOf({ ...item, rarity: nextRar }) - curScore)
              : 0;
            const canAscend =
              ascCost !== null &&
              save.shards >= ascCost.shards &&
              save.ore >= ascCost.ore &&
              save.seals >= ascCost.seals;
            return `<div class="relic-row${justTemperedUid === item.uid ? ' forge-flash' : ''}${isMasterwork ? ' masterwork' : ''}" data-eq-uid="${esc(item.uid)}" style="--rar:${rSpec.color}" title="${esc(item.lore)}">
              <div>
                <div class="relic-name">${isMasterwork ? '<span class="mw-star" title="Masterwork Relic">&#9733;</span> ' : ''}${esc(item.name)}${item.upgradeLevel > 0 ? ` +${item.upgradeLevel}` : ''}${item.passiveName ? ` <em class="relic-passive">${esc(item.passiveName)}</em>` : ''}${runeDef ? ` <em class="rune-tag" style="--rn-c:${runeDef.accent}" title="${esc(runeDef.name)}: ${esc(runeDef.summary)}">&#5855; ${esc(runeDef.shortName)}</em>` : ''}</div>
                <div class="relic-meta">${esc(RELIC_SLOT_LABELS[slot])} &middot; ${esc(rSpec.label)}${item.setId ? ` &middot; ${esc(RELIC_SETS[item.setId].name)}` : ''}${isMasterwork ? ' &middot; MASTERWORK' : ''}</div>
                <div class="relic-stats">${esc(formatRelicStats(item))}</div>
                ${nextPreview ? `<div class="relic-next">Next +${item.upgradeLevel + 1}: ${esc(nextPreview)} <b class="forge-gain">+${nextScoreDelta} PWR</b></div>` : ''}
              </div>
              <div class="relic-btns">
                <button type="button" class="mini-btn ghost${inscribeOpen ? ' on' : ''}" data-inscribe-toggle="${esc(item.uid)}" title="Etch a Hearth Rune Inscription onto this Relic (${INSCRIBE_RELIC_COST.shards}S/${INSCRIBE_RELIC_COST.ore}O/${INSCRIBE_RELIC_COST.seals}C)">${runeDef ? 'Rune' : 'Inscribe'}</button>
                <button type="button" class="mini-btn ghost${attuneOpen ? ' on' : ''}" data-attune-toggle="${esc(item.uid)}" title="Reforge this Relic's Sacred Order set affinity (${REFORGE_ORDER_COST.shards}S/${REFORGE_ORDER_COST.ore}O/${REFORGE_ORDER_COST.seals}C)">Attune</button>
                ${
                  nextRar && ascCost
                    ? `<button type="button" class="mini-btn ascend-btn" style="--asc-c:${RARITY_SPECS[nextRar].color}" data-ascend="${esc(item.uid)}"${canAscend ? '' : ' disabled'} title="Transmute Rarity to ${esc(RARITY_SPECS[nextRar].label)} (+${ascScoreDelta} PWR · Cost: ${ascCost.shards}S/${ascCost.ore}O${ascCost.seals ? `/${ascCost.seals}C` : ''}) — preserves Temper, Order & Rune!">&#9650; ${esc(RARITY_SPECS[nextRar].label)} <small>(+${ascScoreDelta})</small></button>`
                    : ''
                }
                ${
                  cost
                    ? `<button type="button" class="mini-btn" data-temper="${esc(item.uid)}"${canAfford ? '' : ' disabled'} title="Cost: ${cost.shards} Shards, ${cost.ore} Ore${cost.seals > 0 ? `, ${cost.seals} Seals` : ''}">Temper +1 (${cost.shards}S/${cost.ore}O${cost.seals ? `/${cost.seals}C` : ''})</button>${
                        maxPlan && maxPlan.steps >= 2
                          ? `<button type="button" class="mini-btn cmp-claim-all" data-temper-max="${esc(item.uid)}" title="Temper ${maxPlan.steps} times straight to +${maxPlan.newLevel}">Max &rarr; +${maxPlan.newLevel}</button>`
                          : ''
                      }`
                    : `<span class="cmp-pill mw-pill">&#9733; Masterwork +${item.upgradeLevel}</span>`
                }
              </div>
              ${
                inscribeOpen
                  ? `<div class="attune-bar rune-bar" role="group" aria-label="Etch Hearth Rune Inscription">
                      <span class="attune-lbl">Hearth Rune (${INSCRIBE_RELIC_COST.shards}S/${INSCRIBE_RELIC_COST.ore}O/${INSCRIBE_RELIC_COST.seals}C):</span>
                      ${RELIC_INSCRIPTION_IDS.map((rid) => {
                        const rdef = RELIC_INSCRIPTIONS[rid];
                        const isCur = item.inscription === rid;
                        return `<button type="button" class="attune-chip rune-chip${isCur ? ' on' : ''}" style="--at-c:${rdef.accent}" data-inscribe-uid="${esc(item.uid)}" data-inscribe-rune="${rid}"${isCur || !canInscribe ? ' disabled' : ''} title="${esc(rdef.name)}: ${esc(rdef.summary)}">${isCur ? '✓ ' : '&#5855; '}<b>${esc(rdef.shortName)}</b> <small>${esc(rdef.summary)}</small></button>`;
                      }).join('')}
                    </div>`
                  : ''
              }
              ${
                attuneOpen
                  ? `<div class="attune-bar" role="group" aria-label="Attune Sacred Order">
                      <span class="attune-lbl">Attune Order (${REFORGE_ORDER_COST.shards}S/${REFORGE_ORDER_COST.ore}O/${REFORGE_ORDER_COST.seals}C):</span>
                      ${RELIC_SET_IDS.map((sid) => {
                        const sdef = RELIC_SETS[sid];
                        const shortLabel = sid === 'sovereign' ? 'Sovereign' : sdef.name.split(' ')[0]!;
                        const isCur = item.setId === sid;
                        return `<button type="button" class="attune-chip${isCur ? ' on' : ''}" style="--at-c:${sdef.accent}" data-reforge-uid="${esc(item.uid)}" data-reforge-set="${sid}"${isCur || !canReforge ? ' disabled' : ''}>${isCur ? '✓ ' : ''}${esc(shortLabel)}</button>`;
                      }).join('')}
                    </div>`
                  : ''
              }
            </div>`;
          }).join('')}
        </div>
      </div>

      <div class="forge-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5em;flex-wrap:wrap">
          <h3 style="margin:0;display:flex;align-items:center;gap:0.45em;flex-wrap:wrap">Relic Vault <span class="vault-cap${save.inventory.length >= MAX_INVENTORY_ITEMS ? ' full' : save.inventory.length >= Math.floor(MAX_INVENTORY_ITEMS * 0.8) ? ' warn' : ''}" title="Vault capacity (${save.inventory.length} of ${MAX_INVENTORY_ITEMS} Relics stored — salvage surplus Relics when nearing capacity)">${save.inventory.length}/${MAX_INVENTORY_ITEMS}</span> &amp; Forge Anvil</h3>
          <div class="relic-btns">
            <button type="button" class="mini-btn" data-auto-equip="true" title="Equip your strongest Relic in every slot">Auto-Equip Best</button>
            <div class="salvage-tier" role="group" aria-label="Auto-Salvage Rarity Threshold">
              <button type="button" data-salvage-tier="common" class="${salvageTierThreshold === 'common' ? 'on' : ''}" title="Batch salvage Common relics only">C</button>
              <button type="button" data-salvage-tier="uncommon" class="${salvageTierThreshold === 'uncommon' ? 'on' : ''}" title="Batch salvage Common & Uncommon relics">U</button>
              <button type="button" data-salvage-tier="rare" class="${salvageTierThreshold === 'rare' ? 'on' : ''}" title="Batch salvage Common, Uncommon & Rare relics">R</button>
            </div>
            <button type="button" class="mini-btn ghost" data-salvage-batch="${salvageTierThreshold}"${batchSalvageCount === 0 ? ' disabled' : ''} title="Salvage all unequipped, unlocked ${salvageLabel} relics for Shards & Ore">Salvage ${salvageLabel} (${batchSalvageCount})</button>
          </div>
        </div>
        <div class="vault-search-row">
          <input type="search" class="vault-search-input" data-vsearch="true" value="${esc(vaultSearchQuery)}" placeholder="Search relics, passives, sets, runes, or stats (e.g. Crit, Leech, Sovereign)…" aria-label="Search Relic Vault">
          ${vaultSearchQuery ? `<button type="button" class="mini-btn ghost vault-search-clear" data-vsearch-clear="true" title="Clear search">&times; Clear</button>` : ''}
          ${searchNeedle || vaultSlotFilter !== 'all' || vaultOrderFilter !== null || vaultUpgradesOnly ? `<span class="vault-match-pill">${sortedVault.length} shown</span>` : ''}
        </div>
        <div class="vault-toolbar">
          <div class="vault-filters" role="tablist" aria-label="Filter Relics by Slot">
            <button type="button" data-vfilter="all" class="${vaultSlotFilter === 'all' ? 'on' : ''}">All (${save.inventory.length})</button>
            ${RELIC_SLOTS.map((slot) => {
              const cnt = save.inventory.filter((i) => i.slot === slot).length;
              return `<button type="button" data-vfilter="${slot}" class="${vaultSlotFilter === slot ? 'on' : ''}">${SHORT_SLOT[slot]} (${cnt})</button>`;
            }).join('')}
          </div>
          <div class="vault-sort" role="group" aria-label="Sort Relics">
            <button type="button" data-vupgrades="true" class="${vaultUpgradesOnly ? 'on' : ''}" title="Show only Relics stronger than what you currently have equipped">&#9650; Upgrades (${upgradeCount})</button>
            ${vaultOrderFilter ? `<button type="button" data-clear-order="true" class="on" title="Clear Sacred Order filter">${esc(vaultOrderFilter === 'sovereign' ? 'Sovereign' : RELIC_SETS[vaultOrderFilter].name.split(' ')[0]!)} &times;</button>` : ''}
            <span>Sort</span>
            <button type="button" data-vsort="power" class="${vaultSortMode === 'power' ? 'on' : ''}">Power</button>
            <button type="button" data-vsort="rarity" class="${vaultSortMode === 'rarity' ? 'on' : ''}">Rarity</button>
            <button type="button" data-vsort="set" class="${vaultSortMode === 'set' ? 'on' : ''}">Order</button>
          </div>
        </div>
        <div class="vault-list">
          ${
            sortedVault.length > 0
              ? sortedVault
                  .map((item) => {
                    const rSpec = RARITY_SPECS[item.rarity];
                    const isEq = save.equipped[item.slot] === item.uid;
                    const isLocked = Boolean(item.locked);
                    const y = salvageYield(item);
                    const curInSlot = equipped[item.slot];
                    let deltaHtml = '';
                    if (!isEq) {
                      if (!curInSlot) {
                        deltaHtml = `<span class="cmp-delta new">NEW SLOT &#9650;</span>`;
                      } else {
                        const diff = relicScoreOf(item) - relicScoreOf(curInSlot);
                        if (diff > 0) deltaHtml = `<span class="cmp-delta up">+${diff} PWR &#9650;</span>`;
                        else if (diff < 0) deltaHtml = `<span class="cmp-delta down">${diff} PWR &#9660;</span>`;
                        else deltaHtml = `<span class="cmp-delta eq">= EVEN</span>`;
                      }
                    }
                    const diffStatsHtml = !isEq && curInSlot ? formatRelicDiffHtml(item, curInSlot) : '';
                    const vRune = item.inscription ? RELIC_INSCRIPTIONS[item.inscription] : null;
                    return `<div class="relic-row${justTemperedUid === item.uid ? ' forge-flash' : ''}${isLocked ? ' locked' : ''}" style="--rar:${rSpec.color}" title="${esc(item.lore)}">
                      <div>
                        <div class="relic-name">${isLocked ? '<span class="lock-mark" title="Protected from Salvage">&#128274;</span> ' : ''}${esc(item.name)}${item.upgradeLevel > 0 ? ` +${item.upgradeLevel}` : ''}${item.passiveName ? ` <em class="relic-passive">${esc(item.passiveName)}</em>` : ''}${vRune ? ` <em class="rune-tag" style="--rn-c:${vRune.accent}" title="${esc(vRune.name)}: ${esc(vRune.summary)}">&#5855; ${esc(vRune.shortName)}</em>` : ''} ${deltaHtml}</div>
                        <div class="relic-meta">${esc(RELIC_SLOT_LABELS[item.slot])} &middot; ${esc(rSpec.label)}${item.setId ? ` &middot; ${esc(RELIC_SETS[item.setId].name)}` : ''}${isEq ? ' &middot; EQUIPPED' : isLocked ? ' &middot; PROTECTED' : ''}</div>
                        <div class="relic-stats">${esc(formatRelicStats(item))}</div>
                        ${diffStatsHtml}
                      </div>
                      <div class="relic-btns">
                        <button type="button" class="mini-btn ghost lock-btn${isLocked ? ' on' : ''}" data-lock="${esc(item.uid)}" aria-pressed="${isLocked}" title="${isLocked ? 'Unlock Relic (allow Salvage)' : 'Lock Relic (protect from Salvage)'}">${isLocked ? '&#128274;' : '&#128275;'}</button>
                        ${isEq ? `<span class="cmp-pill">Equipped</span>` : `<button type="button" class="mini-btn" data-equip="${esc(item.uid)}">Equip</button>${isLocked ? `<span class="cmp-pill locked-pill">Saved</span>` : `<button type="button" class="mini-btn ghost" data-salvage="${esc(item.uid)}" title="Salvage for +${y.shards} Shards, +${y.ore} Ore">Salvage (+${y.shards}S)</button>`}`}
                      </div>
                    </div>`;
                  })
                  .join('')
              : searchNeedle || vaultSlotFilter !== 'all' || vaultOrderFilter !== null || vaultUpgradesOnly
                ? `<div class="vault-empty-row"><span class="relic-meta">No Relics match the current filter${searchNeedle ? ` (“${esc(vaultSearchQuery.trim())}”)` : ''}.</span><button type="button" class="mini-btn ghost" data-vreset-filters="true">Reset Vault Filters</button></div>`
                : `<p class="relic-meta" style="margin:0.4em 0">No Relics in your Vault yet — unseal Reliquaries or forge chests below!</p>`
          }
        </div>

        <h3>Forge Reliquary Chests</h3>
        <div class="craft-row">
          {CRAFT_BTNS}
        </div>
        <div class="pity-bar">
          <span>Legendary Pity: <b>${save.pity.legendaryMisses}/${PITY_RULES.legendaryHardCap}</b></span>
          <span>Mythic Pity: <b>${save.pity.mythicMisses}/${PITY_RULES.mythicHardCap}</b></span>
        </div>

        <h3 style="margin-top:0.45em">Sacred Relic Orders (2pc / 4pc Aura Sets &middot; Click to Filter Vault)</h3>
        <div class="set-codex">
          ${(['sunsworn', 'cinderbound', 'nightfang', 'sovereign'] as const)
            .map((setId) => {
              const def = RELIC_SETS[setId];
              const count = Object.values(equipped).filter((item) => item?.setId === setId).length;
              const owned = save.inventory.filter((item) => item.setId === setId).length;
              const active = count >= 2;
              const filtered = vaultOrderFilter === setId;
              return `<button type="button" class="set-card set-filter-btn${active ? ' active' : ''}${filtered ? ' filtered' : ''}" style="--set-c:${def.accent}" data-set-filter="${setId}" title="Click to filter Relic Vault by ${esc(def.name)} (${owned} owned)">
                <div class="set-head"><b>${esc(def.name)}</b><span>${Math.min(4, count)}/4${count >= 4 ? ' AWAKENED' : active ? ' ACTIVE' : ''} &middot; ${owned} owned</span></div>
                <div class="set-line${count >= 2 ? ' on' : ''}"><em>2pc:</em> ${esc(def.twoPieceLabel)}</div>
                <div class="set-line${count >= 4 ? ' on' : ''}"><em>4pc:</em> ${esc(def.fourPieceLabel)}</div>
              </button>`;
            })
            .join('')}
        </div>
      </div>
    </div>`.replace(
    '{CRAFT_BTNS}',
    (['iron', 'gilded', 'sovereign', 'mythic'] as const)
      .map((tier) => {
        const c = CRAFT_CHEST_COSTS[tier];
        const ok = save.shards >= c.shards && save.ore >= c.ore && save.seals >= c.seals;
        return `<button type="button" class="mini-btn" data-craft="${tier}"${ok ? '' : ' disabled'}>${tier.toUpperCase()}<br><small>${c.shards}S${c.ore ? ` ${c.ore}O` : ''}${c.seals ? ` ${c.seals}C` : ''}</small></button>`;
      })
      .join(''),
  );

  const renderTalentsTab = (): string => {
    const paths: ReadonlyArray<{ id: TalentPath; title: string; subtitle: string; color: string; icon: string }> = [
      { id: 'flame', title: 'Path of Flame', subtitle: 'Power, Stagger & Execution', color: '#ff8c42', icon: '&#128293;' },
      { id: 'stone', title: 'Path of Stone', subtitle: 'Armor EHP, Leech & Phoenix Vow', color: '#f2c160', icon: '&#128737;' },
      { id: 'wind', title: 'Path of Wind', subtitle: 'Haste, PRD Crit & Relic Luck', color: '#56c2ff', icon: '&#10022;' },
    ];
    const tierRomans = ['I', 'II', 'III', 'CAPSTONE'] as const;
    const r = (id: TalentId): number => Math.floor(save.talents[id] ?? 0);
    const tPwr = r('emberstrike') * 7 + r('chainIgnition') * 5;
    const tStag = r('sunderingEdge') * 14;
    const tCrit = r('sovereignSlayer') * 5 + r('keenEye') * 6;
    const tHp = r('temperedPlate') * 180 + r('hearthMending') * 120 + r('unbrokenVow') * 200;
    const tArm = r('temperedPlate') * 16 + r('steadfastOathstep') * 10;
    const tHaste = r('galeCadence') * 7;
    const tVow = r('unbrokenVow') > 0 ? 20 + r('unbrokenVow') * 15 : 0;
    const summaryPills: string[] = [];
    if (tPwr > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#ff8c42">Power <b>+${tPwr}%</b></span>`);
    if (tStag > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#ff8c42">Stagger <b>+${tStag}%</b></span>`);
    if (tHp > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#f2c160">HP <b>+${tHp}</b></span>`);
    if (tArm > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#f2c160">Armor <b>+${tArm}</b></span>`);
    if (tVow > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#f2c160">Phoenix Vow <b>${tVow}% HP</b></span>`);
    if (tHaste > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#56c2ff">Haste <b>+${tHaste}%</b></span>`);
    if (tCrit > 0) summaryPills.push(`<span class="cmp-pill" style="border-color:#56c2ff">Crit <b>+${tCrit}%</b></span>`);
    return `
      <div class="cmp-head" style="margin-bottom:0.6em">
        <div class="cmp-currencies">
          <span class="cmp-pill power">Available Oath Points: <b>${availPts}</b> (Spent ${spentPts}/${totalPts})</span>
          <span class="relic-meta">Click to ignite (+1) or <b>Shift+Click</b> to max a Star. Earn +1 Oath Point every Campaign Level.</span>
        </div>
        <div class="talent-presets" role="group" aria-label="1-Click Oath Archetype Builds">
          <span class="tp-lbl">Quick Build</span>
          ${TALENT_PRESETS.map(
            (pr) => `<button type="button" class="mini-btn tp-btn" style="--tp-c:${pr.accent}" data-talent-preset="${pr.id}"${totalPts === 0 ? ' disabled' : ''} title="Auto-allocate all ${totalPts} Oath Points for ${esc(pr.name)}: ${esc(pr.tagline)}">${esc(pr.name)}</button>`,
          ).join('')}
          <button type="button" class="mini-btn ghost" data-respec="true"${spentPts === 0 ? ' disabled' : ''}>Free Respec</button>
        </div>
      </div>
      ${summaryPills.length > 0 ? `<div class="talent-summary-strip" aria-label="Active Talent Bonuses">${summaryPills.join('')}</div>` : ''}
      <div class="talent-grid">
        ${paths
          .map((p) => {
            const nodes = TALENT_LIST.filter((t) => t.path === p.id);
            const pathSpent = nodes.reduce((acc, t) => acc + Math.floor(save.talents[t.id] ?? 0), 0);
            const pathMax = nodes.reduce((acc, t) => acc + t.maxRank, 0);
            return `<div class="talent-col ${p.id}" style="--tp:${p.color}">
              <div class="talent-col-head">
                <div>
                  <h3>${esc(p.title)}</h3>
                  <span class="relic-meta">${esc(p.subtitle)}</span>
                </div>
                <span class="talent-col-pts"><b>${pathSpent}</b>/${pathMax}</span>
              </div>
              <div class="talent-spine">
                ${nodes
                  .map((t, idx) => {
                    const cur = Math.floor(save.talents[t.id] ?? 0);
                    const canBuy = canInvestTalent(lv.level, save.talents, t.id);
                    const prevNode = idx > 0 ? nodes[idx - 1] : null;
                    const prevLit = prevNode ? Math.floor(save.talents[prevNode.id] ?? 0) > 0 : false;
                    const isCapstone = idx === nodes.length - 1;
                    const isMaxed = cur >= t.maxRank;
                    const isLocked = !canBuy && cur === 0 && !isMaxed;
                    const cls = [
                      'talent-node',
                      cur > 0 ? 'invested' : '',
                      isMaxed ? 'maxed' : '',
                      isCapstone ? 'capstone' : '',
                      canBuy && cur === 0 ? 'ready' : '',
                      isLocked ? 'locked' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    const pipsHtml = Array.from({ length: t.maxRank }, (_, pi) =>
                      `<i class="t-pip${pi < cur ? ' on' : ''}"></i>`,
                    ).join('');
                    const linkHtml =
                      idx > 0
                        ? `<div class="talent-link${prevLit || cur > 0 ? ' lit' : ''}" aria-hidden="true"><span></span></div>`
                        : '';
                    const stateTag = isMaxed
                      ? `<span class="talent-max-tag">&#9733; MAXED</span>`
                      : isLocked && prevNode
                        ? `<span class="talent-lock-tag">&#128274; Req ${esc(prevNode.name)}</span>`
                        : '';
                    return `${linkHtml}<button type="button" class="${cls}" data-talent="${t.id}" data-talent-color="${p.color}"${canBuy ? '' : ' disabled'} title="${canBuy ? 'Click to invest +1 rank (Shift+Click to max)' : isMaxed ? 'Mastered Star (Max Rank)' : prevNode ? `Invest in ${prevNode.name} first` : 'Requires Available Oath Points'}">
                      <div class="talent-top">
                        <span class="talent-tier">${isCapstone ? '&#9733; CAPSTONE' : `TIER ${tierRomans[idx] ?? idx + 1}`} ${stateTag}</span>
                        <span class="talent-pips-row" aria-label="${cur} of ${t.maxRank} ranks">${pipsHtml}<em>${cur}/${t.maxRank}</em></span>
                      </div>
                      <div class="talent-name">${esc(t.name)}</div>
                      <div class="talent-per">${esc(t.perRankLabel)}</div>
                      <div class="talent-desc">${esc(t.summary)}</div>
                    </button>`;
                  })
                  .join('')}
              </div>
            </div>`;
          })
          .join('')}
      </div>`;
  };

  const renderChronicleTab = (): string => {
    const stars = totalCampaignStars(save);
    return `
      <div class="cmp-head" style="margin-bottom:0.75em">
        <div class="cmp-currencies">
          <span class="cmp-pill power">Campaign Stars <b>${stars}/36 ★</b></span>
          <span class="cmp-pill">Bosses Slain <b>${save.bossesSlain}</b></span>
          <span class="cmp-pill">Vanguard Slain <b>${save.totalKills.toLocaleString()}</b></span>
          <span class="cmp-pill">Peak Combo <b>${save.highestCombo} Hits</b></span>
          <span class="cmp-pill">Bounties <b>${save.bountiesCompleted}</b></span>
          <span class="cmp-pill">Mythic Key <b>+${save.mythicKeyUnlocked}</b></span>
          ${(() => {
            const mr = store.mythicRating();
            return mr.rating > 0
              ? `<span class="cmp-pill mythic-pill" title="${esc(mr.title)} · ${mr.chaptersTimed}/12 Chapters cleared on Mythic+">M+ Rating <b>${mr.rating.toLocaleString()}</b> (${esc(mr.title)})</span>`
              : '';
          })()}
        </div>
        <div class="relic-btns">
          ${store.saga().sovereignSlain && cb.onViewFinale ? `<button type="button" class="mini-btn cmp-claim-all" data-view-finale="true" title="View the 6-Act Chronicles Grand Finale Plaque">&#9733; Saga Finale</button>` : ''}
          <button type="button" class="mini-btn ghost" data-save-export="true" title="Copy your Campaign Save JSON backup to clipboard">Copy Save Backup</button>
          <button type="button" class="mini-btn ghost" data-save-import="true" title="Restore a backed-up Campaign Save JSON string">Restore Backup</button>
        </div>
      </div>
      <div class="chronicle-sec-row">
        <h3 class="chronicle-sec-title" style="margin:0">Company Hero Mastery Hall (8 Heroes &middot; ${save.claimedMasteryMilestones.length}/${HERO_IDS.length * HERO_MASTERY_MILESTONES.length} Trophies)</h3>
        ${readyMastery >= 2 ? `<button type="button" class="mini-btn cmp-claim-all" data-claim-all-mastery="true">Claim All Trophies (${readyMastery})</button>` : ''}
      </div>
      <div class="mastery-hall">
        ${HERO_IDS.map((hid) => {
          const h = HERO_DATA[hid];
          const m = store.heroMastery(hid);
          const pct = Math.round(m.fraction * 100);
          const claimable = HERO_MASTERY_MILESTONES.find(
            (ms) => m.rank >= ms.rankRequired && !save.claimedMasteryMilestones.includes(heroMasteryMilestoneKey(hid, ms.rankRequired)),
          );
          const nextMs = HERO_MASTERY_MILESTONES.find(
            (ms) => !save.claimedMasteryMilestones.includes(heroMasteryMilestoneKey(hid, ms.rankRequired)),
          );
          const trophyHtml = claimable
            ? `<button type="button" class="mini-btn cmp-claim-all mc-claim" data-claim-mastery="${esc(hid)}" data-claim-rank="${claimable.rankRequired}" title="+${claimable.shards} Shards, +${claimable.ore} Ore, +${claimable.seals} Seals &amp; ${claimable.chestTier.toUpperCase()} Reliquary">Claim Rk ${claimable.rankRequired} &#9733;</button>`
            : nextMs
              ? `<span class="mc-trophy">Rk ${nextMs.rankRequired}: ${nextMs.chestTier.toUpperCase()}</span>`
              : `<span class="mc-trophy done">&#9733; Mastered</span>`;
          return `<div class="mastery-card${claimable ? ' ready' : m.clears > 0 ? ' sworn' : ''}">
            <img src="${facePicture(hid, HERO_DEFAULT_BODY[hid])}" alt="" draggable="false">
            <div class="mc-info">
              <div class="mc-top"><b>${esc(heroName(hid, HERO_DEFAULT_BODY[hid]))}</b><span>Rk ${m.rank} &middot; ${esc(m.title)}</span></div>
              <div class="mc-bar"><i style="width:${pct}%"></i></div>
              <div class="mc-foot"><span>${m.powerBonusPct > 0 ? `+${m.powerBonusPct}% PWR · +${m.hpBonus} HP` : esc(h.archetype)}</span>${trophyHtml}</div>
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="chronicle-sec-row" style="margin-top:0.85em">
        <h3 class="chronicle-sec-title" style="margin:0">Oath Deeds &amp; Triumphs (${deedList.filter((d) => d.completed).length}/${deedList.length})</h3>
        ${readyDeeds >= 2 ? `<button type="button" class="mini-btn cmp-claim-all" data-claim-all-deeds="true">Claim All Ready (${readyDeeds})</button>` : ''}
      </div>
      <div class="deeds-grid">
        ${deedList
          .map((st) => {
            const pct = Math.min(100, Math.round((st.progress / Math.max(1, st.def.target)) * 100));
            const parts = [`${st.def.shards}S`, `${st.def.ore}O`];
            if (st.def.seals) parts.push(`${st.def.seals}C`);
            if (st.def.chestTier) parts.push(`${st.def.chestTier.toUpperCase()} Chest`);
            return `<div class="deed-card${st.ready ? ' ready' : st.claimed ? ' claimed' : ''}" style="--dd-c:${st.def.accent}">
              <div class="dd-top"><b>${esc(st.def.title)}</b><span>${st.progress}/${st.def.target}</span></div>
              <div class="dd-desc">${esc(st.def.description)}</div>
              <div class="bounty-bar"><i style="width:${pct}%"></i></div>
              <div class="dd-foot">
                <span>${parts.join(' · ')}</span>
                ${st.ready ? `<button type="button" class="mini-btn cmp-claim-all" data-claim-deed="${esc(st.def.id)}">Claim!</button>` : st.claimed ? `<em class="dd-done">&#10003; Claimed</em>` : ''}
              </div>
            </div>`;
          })
          .join('')}
      </div>
      ${(() => {
        const ownedTemplates = new Set(save.inventory.map((it) => it.templateId));
        const trophiesOwned = CAMPAIGN_CHAPTERS.filter((ch) => ownedTemplates.has(ch.boss.trophyRelicTemplateId)).length;
        const needTrophy = CAMPAIGN_CHAPTERS.length - trophiesOwned;
        const needStars = CAMPAIGN_CHAPTERS.filter((ch) => (save.chapters[ch.id]?.bestStars ?? 0) < 3).length;
        const needGold = CAMPAIGN_CHAPTERS.filter((ch) => {
          const rec = save.chapters[ch.id]!;
          return rec.clears === 0 || evaluateParMedal(rec.bestTimeSec, ch.starParSec) !== 'gold';
        }).length;
        const needM20 = CAMPAIGN_CHAPTERS.filter((ch) => (save.chapters[ch.id]?.bestMythicKey ?? 0) < 20).length;
        const filteredChapters = CAMPAIGN_CHAPTERS.filter((ch) => {
          const rec = save.chapters[ch.id]!;
          if (bestiaryFilter === 'stars') return rec.bestStars < 3;
          if (bestiaryFilter === 'gold') return rec.clears === 0 || evaluateParMedal(rec.bestTimeSec, ch.starParSec) !== 'gold';
          if (bestiaryFilter === 'mythic20') return rec.bestMythicKey < 20;
          if (bestiaryFilter === 'trophy') return !ownedTemplates.has(ch.boss.trophyRelicTemplateId);
          return true;
        });
        const rush = store.bossRushSummary();
        const rushFmt = `${Math.floor(rush.totalSec / 60)}:${String(rush.totalSec % 60).padStart(2, '0')}`;
        const rushBadge =
          rush.rushedCount > 0
            ? `<em class="rush-pb-chip" title="Aggregate Boss Rush Speedrun Split across ${rush.rushedCount} of 12 Story Bosses">${rush.allComplete ? '&#9733; ALL-12 RUSH' : `&#9889; RUSH ${rush.rushedCount}/12`} &middot; ${rushFmt}</em>`
            : '';
        const trophyBadge = `<em class="bd-trophy-total${trophiesOwned >= CAMPAIGN_CHAPTERS.length ? ' all' : ''}" title="Unique Story Boss Signature Relic Trophies currently held in your Vault">&#9733; Trophies ${trophiesOwned}/${CAMPAIGN_CHAPTERS.length}</em>`;
        return `<div class="chronicle-sec-row" style="margin-top:0.85em">
        <div style="display:flex;align-items:center;gap:0.55em;flex-wrap:wrap"><h3 class="chronicle-sec-title" style="margin:0">Story Boss Bestiary (${filteredChapters.length}/12 Encounters)</h3>${trophyBadge}${rushBadge}</div>
        <div class="vault-filters" role="tablist" aria-label="Filter Bestiary by Mastery Goal">
          <button type="button" data-bfilter="all" class="${bestiaryFilter === 'all' ? 'on' : ''}">All (12)</button>
          <button type="button" data-bfilter="trophy" class="${bestiaryFilter === 'trophy' ? 'on' : ''}">Needs Trophy (${needTrophy})</button>
          <button type="button" data-bfilter="stars" class="${bestiaryFilter === 'stars' ? 'on' : ''}">Needs 3★ (${needStars})</button>
          <button type="button" data-bfilter="gold" class="${bestiaryFilter === 'gold' ? 'on' : ''}">Needs Gold Par (${needGold})</button>
          <button type="button" data-bfilter="mythic20" class="${bestiaryFilter === 'mythic20' ? 'on' : ''}">Needs M+20 (${needM20})</button>
        </div>
      </div>
      <div class="chronicle-grid">
        ${
          filteredChapters.length === 0
            ? `<p class="relic-meta" style="grid-column:1/-1;margin:0.4em 0">&#9733; Every encounter in this Mastery category is 100% conquered — Sovereign Perfection!</p>`
            : filteredChapters.map((ch) => {
          const rec = save.chapters[ch.id]!;
          const trophy = RELIC_TEMPLATE_BY_ID[ch.boss.trophyRelicTemplateId];
          const hasTrophy = ownedTemplates.has(ch.boss.trophyRelicTemplateId);
          const trophyCol = trophy ? RARITY_SPECS[trophy.minRarity].color : '#ffe6a3';
          const accent = `#${ch.boss.accentHex.toString(16).padStart(6, '0')}`;
          const starsTxt = '★'.repeat(rec.bestStars) + '☆'.repeat(3 - rec.bestStars);
          const medal = rec.clears > 0 ? evaluateParMedal(rec.bestTimeSec, ch.starParSec) : null;
          return `<article class="boss-dossier${rec.clears > 0 ? ' slain' : ''}" style="--bd-accent:${accent}">
            <div class="bd-head">
              <div>
                <span class="bd-act">Ch ${ch.index} &middot; ${esc(ch.realmName)} &middot; ${esc(ARCHETYPE_LABELS[ch.boss.archetype] ?? ch.boss.archetype)}</span>
                <h4>${esc(ch.boss.name)}</h4>
                <small>${esc(ch.boss.title)}</small>
              </div>
              <div class="bd-stars"><span>${starsTxt}</span><div class="bd-badges">${medal ? `<em class="par-medal ${medal}">&#9733; ${medal.toUpperCase()}</em>` : ''}${rec.bestMythicKey > 0 ? `<em class="mkey-chip">M+${rec.bestMythicKey}</em>` : ''}</div></div>
            </div>
            ${
              expandedChronicles.has(ch.id)
                ? `<div class="bd-chronicle">
                    ${ch.briefing
                      .map(
                        (line) =>
                          `<div class="bd-ch-line">${line.heroId ? `<img class="bd-ch-face" style="--wl-c:${esc(line.accent)}" src="${facePicture(line.heroId, HERO_DEFAULT_BODY[line.heroId])}" alt="" draggable="false">` : ''}<span><b style="color:${esc(line.accent)}">${esc(line.speaker)}:</b> &ldquo;${esc(line.text)}&rdquo;</span></div>`,
                      )
                      .join('')}
                    <div><b>Boss Vow:</b> &ldquo;${esc(ch.boss.entranceLine)}&rdquo;</div>
                    ${rec.clears > 0 ? `<div><b>Final Words:</b> &ldquo;${esc(ch.boss.defeatLine)}&rdquo;</div>` : ''}
                    <div><b>Epilogue:</b> ${rec.clears > 0 ? esc(ch.epilogue) : '<em>Vanquish this Sovereign Guardian to unseal the chapter epilogue.</em>'}</div>
                  </div>`
                : `<p class="bd-quote">“${esc(rec.clears > 0 ? ch.epilogue : ch.boss.entranceLine)}”</p>`
            }
            <div class="bd-foot">
              <div class="bd-foot-meta">
                <span>Trophy: <b style="color:${trophyCol}">${esc(trophy?.name ?? 'Relic Trophy')}</b> <em class="bd-trophy-flag${hasTrophy ? ' own' : ''}">${hasTrophy ? '&#10003; Owned' : '◇ Hunt'}</em></span>
                <span>${rec.clears > 0 ? `${rec.clears} Clear${rec.clears > 1 ? 's' : ''} · Best ${rec.bestComboRank}${rec.bestTimeSec ? ` · ${rec.bestTimeSec}s` : ''}${rec.bestBossRushSec ? ` · <em class="rush-pb-chip" title="Boss Rush Speedrun Personal Best">&#9889; ${rec.bestBossRushSec}s</em>` : ''}` : rec.unlocked ? 'Active Hunt' : 'Locked'}</span>
              </div>
              <span class="bd-actions">${rec.unlocked || rec.clears > 0 ? `<button type="button" class="mini-btn ghost" data-chronicle-toggle="${esc(ch.id)}">${expandedChronicles.has(ch.id) ? 'Hide &#9652;' : 'Lore &#9662;'}</button>` : ''}${rec.clears > 0 && cb.onBossRush ? `<button type="button" class="mini-btn" data-bestiary-rush="${esc(ch.id)}" title="Launch instant Boss Rush rematch against ${esc(ch.boss.name)}">Rematch &#9889;</button>` : ''}</span>
            </div>
          </article>`;
        }).join('')
        }
      </div>`;
      })()}`;
  };

  container.innerHTML = `
    <div class="cmp-head">
      <div class="cmp-lv-wrap">
        <div class="cmp-lv-seal${lv.maxLevel ? ' ascended' : ''}" title="${lv.maxLevel ? `Sovereign Ascension ★${lv.ascensionRank}` : 'Campaign Level'}">${lv.maxLevel && lv.ascensionRank > 0 ? `★${lv.ascensionRank}` : lv.level}</div>
        <div class="cmp-xp-col">
          <div class="cmp-xp-row"><span>Hearth Forge${lv.maxLevel && lv.ascensionRank > 0 ? ` · Asc ★${lv.ascensionRank}` : ''}</span><em>Power ${power.powerScore.toLocaleString()}${lastPowerDelta.delta !== 0 ? ` <b class="forge-pwr-delta ${lastPowerDelta.delta > 0 ? 'up' : 'down'}" data-delta-seq="${lastPowerDelta.seq}">${lastPowerDelta.delta > 0 ? `+${lastPowerDelta.delta}` : lastPowerDelta.delta} PWR</b>` : ''}</em></div>
          <div class="cmp-xp-track${lv.maxLevel ? ' ascended' : ''}"><i style="width:${Math.round((lv.maxLevel ? lv.ascensionFraction : lv.fraction) * 100)}%"></i></div>
        </div>
      </div>
      <div class="cmp-currencies">
        ${(() => {
          const eqItems = Object.values(equipped).filter((x): x is RelicItem => Boolean(x));
          const mwCount = eqItems.filter((x) => forgeUpgradeCost(x) === null).length;
          const runeCount = eqItems.filter((x) => Boolean(x.inscription)).length;
          return `<span class="cmp-pill" title="Masterwork Equipped Relics (tempered to max tier)">&#9733; Masterwork <b>${mwCount}/5</b></span>
          <span class="cmp-pill" title="Equipped Relics etched with permanent Hearth Runes">&#5855; Runes <b>${runeCount}/5</b></span>`;
        })()}
        <span class="cmp-pill">Shards <b>${save.shards.toLocaleString()}</b></span>
        <span class="cmp-pill">Ore <b>${save.ore.toLocaleString()}</b></span>
        <span class="cmp-pill">Seals <b>${save.seals}</b></span>
        <button type="button" class="cmp-chest-cta" data-forge-chests="true"${chests === 0 ? ' disabled' : ''}>
          ${chests > 0 ? `Unseal Reliquary (${chests})` : 'No Reliquaries'}
        </button>
      </div>
    </div>

    <div class="forge-subtabs">
      <button type="button" data-subtab="forge" class="${activeSubTab === 'forge' ? 'on' : ''}">Hearth Forge &amp; Relics</button>
      <button type="button" data-subtab="talents" class="${activeSubTab === 'talents' ? 'on' : ''}">Oath Talent Constellation${availPts > 0 ? ` (+${availPts})` : ''}</button>
      <button type="button" data-subtab="chronicle" class="${activeSubTab === 'chronicle' ? 'on' : ''}">Bestiary &amp; Chronicle${readyChronicle > 0 ? ` (+${readyChronicle})` : ''}</button>
    </div>

    ${activeSubTab === 'forge' ? renderForgeTab() : activeSubTab === 'talents' ? renderTalentsTab() : renderChronicleTab()}`;

  if (pendingForgeBurst) {
    const burst = pendingForgeBurst;
    pendingForgeBurst = null;
    const targetRow = container.querySelector<HTMLElement>(`[data-eq-uid="${CSS.escape(burst.uid)}"]`);
    spawnAnvilSparks(targetRow, burst.color, burst.count);
  }
  if (pendingTalentBurst) {
    const tb = pendingTalentBurst;
    pendingTalentBurst = null;
    const targetNode = container.querySelector<HTMLElement>(`[data-talent="${CSS.escape(tb.id)}"]`);
    spawnAnvilSparks(targetNode, tb.color, tb.count);
  }
  const rerenderWithPowerDelta = (beforePower: number): void => {
    const afterPower = store.power().powerScore;
    const diff = afterPower - beforePower;
    lastPowerDelta = diff !== 0 ? { delta: diff, seq: lastPowerDelta.seq + 1 } : { delta: 0, seq: lastPowerDelta.seq };
    renderForgePage(container, store, cb);
  };

  container.querySelectorAll<HTMLButtonElement>('[data-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSubTab = btn.dataset.subtab as 'forge' | 'talents' | 'chronicle';
      renderForgePage(container, store, cb);
    });
  });

  container.querySelector<HTMLInputElement>('[data-vsearch]')?.addEventListener('input', (e) => {
    const inp = e.currentTarget as HTMLInputElement;
    const selStart = inp.selectionStart ?? inp.value.length;
    const selEnd = inp.selectionEnd ?? inp.value.length;
    vaultSearchQuery = inp.value;
    renderForgePage(container, store, cb);
    const nextInp = container.querySelector<HTMLInputElement>('[data-vsearch]');
    if (nextInp) {
      nextInp.focus();
      try { nextInp.setSelectionRange(selStart, selEnd); } catch { /* ignore unsupported input types */ }
    }
  });

  container.querySelector<HTMLInputElement>('[data-vsearch]')?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (vaultSearchQuery) {
        vaultSearchQuery = '';
        renderForgePage(container, store, cb);
      } else {
        (e.currentTarget as HTMLInputElement).blur();
      }
    }
  });

  container.querySelector<HTMLButtonElement>('[data-vsearch-clear]')?.addEventListener('click', () => {
    vaultSearchQuery = '';
    renderForgePage(container, store, cb);
    container.querySelector<HTMLInputElement>('[data-vsearch]')?.focus();
  });

  container.querySelector<HTMLButtonElement>('[data-vreset-filters]')?.addEventListener('click', () => {
    vaultSearchQuery = '';
    vaultSlotFilter = 'all';
    vaultOrderFilter = null;
    vaultUpgradesOnly = false;
    renderForgePage(container, store, cb);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-vfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vaultSlotFilter = btn.dataset.vfilter as 'all' | RelicSlot;
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      bestiaryFilter = btn.dataset.bfilter as 'all' | 'stars' | 'gold' | 'mythic20' | 'trophy';
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-vsort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vaultSortMode = btn.dataset.vsort as 'power' | 'rarity' | 'set';
      renderForgePage(container, store, cb);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-vupgrades]')?.addEventListener('click', () => {
    vaultUpgradesOnly = !vaultUpgradesOnly;
    renderForgePage(container, store, cb);
  });

  container.querySelector<HTMLButtonElement>('[data-clear-order]')?.addEventListener('click', () => {
    vaultOrderFilter = null;
    renderForgePage(container, store, cb);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-set-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.setFilter as RelicSetId;
      vaultOrderFilter = vaultOrderFilter === sid ? null : sid;
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-lock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.toggleLock(btn.dataset.lock!);
      cb.onForgeSound?.('equip');
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-chronicle-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.chronicleToggle!;
      if (expandedChronicles.has(id)) expandedChronicles.delete(id);
      else expandedChronicles.add(id);
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-loadout-save]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.saveLoadout(Number(btn.dataset.loadoutSave));
      cb.onForgeSound?.('temper');
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-loadout-apply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const before = store.power().powerScore;
      if (store.applyLoadout(Number(btn.dataset.loadoutApply))) {
        cb.onForgeSound?.('equip');
        rerenderWithPowerDelta(before);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-loadout-clear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.clearLoadout(Number(btn.dataset.loadoutClear));
      cb.onForgeSound?.('salvage');
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const before = store.power().powerScore;
      const uid = btn.dataset.equip!;
      store.equip(uid);
      cb.onForgeSound?.('equip');
      const item = store.get().inventory.find((i) => i.uid === uid);
      if (item && store.power().powerScore > before) {
        pendingForgeBurst = { uid, color: RARITY_SPECS[item.rarity].color, count: 14 };
      }
      rerenderWithPowerDelta(before);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-attune-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.attuneToggle!;
      inscribeOpenUid = null;
      attuneOpenUid = attuneOpenUid === uid ? null : uid;
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-inscribe-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.inscribeToggle!;
      attuneOpenUid = null;
      inscribeOpenUid = inscribeOpenUid === uid ? null : uid;
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-inscribe-uid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.inscribeUid!;
      const runeId = btn.dataset.inscribeRune as RelicInscriptionId;
      const before = store.power().powerScore;
      if (store.inscribeRune(uid, runeId)) {
        justTemperedUid = uid;
        inscribeOpenUid = null;
        pendingForgeBurst = { uid, color: RELIC_INSCRIPTIONS[runeId].accent, count: 18 };
        cb.onForgeSound?.('inscribe');
        rerenderWithPowerDelta(before);
        justTemperedUid = null;
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-reforge-uid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.reforgeUid!;
      const setId = btn.dataset.reforgeSet as RelicSetId;
      const before = store.power().powerScore;
      if (store.reforgeOrder(uid, setId)) {
        justTemperedUid = uid;
        attuneOpenUid = null;
        pendingForgeBurst = { uid, color: RELIC_SETS[setId].accent, count: 18 };
        cb.onForgeSound?.('attune');
        rerenderWithPowerDelta(before);
        justTemperedUid = null;
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ascend]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.ascend!;
      const before = store.power().powerScore;
      if (store.ascendRelic(uid)) {
        justTemperedUid = uid;
        const updated = store.get().inventory.find((i) => i.uid === uid);
        pendingForgeBurst = { uid, color: updated ? RARITY_SPECS[updated.rarity].color : '#ff5268', count: 24 };
        cb.onForgeSound?.('ascend');
        rerenderWithPowerDelta(before);
        justTemperedUid = null;
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-temper]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.temper!;
      const before = store.power().powerScore;
      if (store.temper(uid)) {
        justTemperedUid = uid;
        const updated = store.get().inventory.find((i) => i.uid === uid);
        const isMw = Boolean(updated && forgeUpgradeCost(updated) === null);
        pendingForgeBurst = { uid, color: isMw ? '#ffe894' : '#ffae44', count: isMw ? 24 : 14 };
        cb.onForgeSound?.(isMw ? 'masterwork' : 'temper');
        rerenderWithPowerDelta(before);
        justTemperedUid = null;
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-temper-max]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.temperMax!;
      const before = store.power().powerScore;
      if (store.temperMax(uid).steps > 0) {
        justTemperedUid = uid;
        const updated = store.get().inventory.find((i) => i.uid === uid);
        const isMw = Boolean(updated && forgeUpgradeCost(updated) === null);
        pendingForgeBurst = { uid, color: isMw ? '#ffe894' : '#ffae44', count: isMw ? 24 : 18 };
        cb.onForgeSound?.(isMw ? 'masterwork' : 'temper');
        rerenderWithPowerDelta(before);
        justTemperedUid = null;
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-salvage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.salvage(btn.dataset.salvage!);
      cb.onForgeSound?.('salvage');
      renderForgePage(container, store, cb);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-craft]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chest = store.craftChest(btn.dataset.craft as ChestTier);
      if (chest) {
        cb.onForgeSound?.('craft');
        cb.onOpenChests();
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-talent]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const tid = btn.dataset.talent as TalentId;
      const color = btn.dataset.talentColor ?? '#ffcf6e';
      const before = store.power().powerScore;
      let invested = 0;
      if (e.shiftKey) {
        while (store.invest(tid)) invested++;
      } else if (store.invest(tid)) {
        invested = 1;
      }
      if (invested > 0) {
        const isCapstone = btn.classList.contains('capstone');
        pendingTalentBurst = { id: tid, color, count: isCapstone || invested > 1 ? 22 : 14 };
        cb.onForgeSound?.(isCapstone ? 'mastery' : 'talent');
        rerenderWithPowerDelta(before);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-talent-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const before = store.power().powerScore;
      const presetId = btn.dataset.talentPreset as TalentPresetId;
      if (store.applyTalentPreset(presetId) > 0) {
        cb.onForgeSound?.('mastery');
        rerenderWithPowerDelta(before);
      }
    });
  });

  container.querySelector<HTMLButtonElement>('[data-respec]')?.addEventListener('click', () => {
    const before = store.power().powerScore;
    store.respec();
    cb.onForgeSound?.('salvage');
    rerenderWithPowerDelta(before);
  });

  container.querySelector<HTMLButtonElement>('[data-forge-chests]')?.addEventListener('click', () => {
    if (store.get().unopenedChests.length > 0) cb.onOpenChests();
  });

  container.querySelector<HTMLButtonElement>('[data-auto-equip]')?.addEventListener('click', () => {
    const before = store.power().powerScore;
    if (store.autoEquipBest() > 0) {
      cb.onForgeSound?.('equip');
      rerenderWithPowerDelta(before);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-salvage-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      salvageTierThreshold = btn.dataset.salvageTier as 'common' | 'uncommon' | 'rare';
      renderForgePage(container, store, cb);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-salvage-batch]')?.addEventListener('click', (e) => {
    const raw = (e.currentTarget as HTMLButtonElement).dataset.salvageBatch;
    const tier: 'common' | 'uncommon' | 'rare' =
      raw === 'rare' ? 'rare' : raw === 'uncommon' ? 'uncommon' : 'common';
    const res = store.salvageLowRarity(tier);
    if (res.count > 0) {
      cb.onForgeSound?.('salvage');
      renderForgePage(container, store, cb);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-claim-deed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (store.claimDeed(btn.dataset.claimDeed!)) {
        cb.onForgeSound?.('craft');
        renderForgePage(container, store, cb);
      }
    });
  });

  container.querySelector<HTMLButtonElement>('[data-claim-all-deeds]')?.addEventListener('click', () => {
    if (store.claimAllDeeds() > 0) {
      cb.onForgeSound?.('craft');
      renderForgePage(container, store, cb);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-claim-mastery]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hid = btn.dataset.claimMastery!;
      const rk = Number(btn.dataset.claimRank) === 10 ? 10 : 5;
      if (store.claimHeroMastery(hid, rk)) {
        cb.onForgeSound?.('mastery');
        renderForgePage(container, store, cb);
      }
    });
  });

  container.querySelector<HTMLButtonElement>('[data-claim-all-mastery]')?.addEventListener('click', () => {
    if (store.claimAllHeroMastery(HERO_IDS) > 0) {
      cb.onForgeSound?.('mastery');
      renderForgePage(container, store, cb);
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bestiary-rush]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cb.onForgeSound?.('craft');
      cb.onBossRush?.(btn.dataset.bestiaryRush!);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-view-finale]')?.addEventListener('click', () => {
    cb.onForgeSound?.('masterwork');
    cb.onViewFinale?.();
  });

  container.querySelector<HTMLButtonElement>('[data-save-export]')?.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const json = store.exportJson();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(json);
    }
    cb.onForgeSound?.('equip');
    btn.textContent = 'Backup Copied!';
    window.setTimeout(() => {
      btn.textContent = 'Copy Save Backup';
    }, 1800);
  });

  container.querySelector<HTMLButtonElement>('[data-save-import]')?.addEventListener('click', () => {
    const raw = window.prompt('Paste your backed-up Oathfire Campaign Save JSON:');
    if (!raw) return;
    if (store.importJson(raw)) {
      cb.onForgeSound?.('temper');
      renderForgePage(container, store, cb);
    } else {
      window.alert('That text did not look like a valid Oathfire Campaign Save.');
    }
  });
};
