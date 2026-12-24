// Interactive Dopamine-Hit Reliquary Chest Unsealing Ceremony Overlay.
// Shakes, cracks, bursts with rarity light rays, plays harmonic WebAudio cues, and presents
// clickable Relic Cards with 1-click Equip, Salvage, and Open Next Chest controls.

import './campaign.css';
import {
  type ChestOpenResult,
  PITY_RULES,
  RARITY_SPECS,
  RELIC_SETS,
  RELIC_SLOT_LABELS,
  type RelicItem,
  type RelicRarity,
  type RelicSlot,
  equippedRelicMap,
  rarityIndex,
  relicScoreOf,
  relicStatsAtLevel,
  salvageYield,
} from '../../sim/campaign';
import { esc } from '../text';
import type { CampaignStore } from './store';

const TIER_GLOW: Record<string, { main: string; metal: string; trim: string }> = {
  iron: { main: '#ffae44', metal: '#3c3438', trim: '#c9a054' },
  gilded: { main: '#ffd254', metal: '#5a3c22', trim: '#ffe082' },
  sovereign: { main: '#c57aff', metal: '#2e203d', trim: '#e0a8ff' },
  mythic: { main: '#ff5268', metal: '#3d1620', trim: '#ffcf6e' },
};

const renderReliquarySvg = (tier: string): string => {
  const pal = TIER_GLOW[tier] ?? TIER_GLOW.iron!;
  return `<svg viewBox="0 0 220 165" aria-hidden="true">
    <defs>
      <linearGradient id="rqLid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${pal.trim}" stop-opacity="0.45"/>
        <stop offset="35%" stop-color="${pal.metal}"/>
        <stop offset="100%" stop-color="#140f16"/>
      </linearGradient>
      <linearGradient id="rqTrim" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff4cf"/>
        <stop offset="50%" stop-color="${pal.trim}"/>
        <stop offset="100%" stop-color="#7c521c"/>
      </linearGradient>
      <radialGradient id="rqCore" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fff7d8"/>
        <stop offset="45%" stop-color="${pal.main}"/>
        <stop offset="100%" stop-color="${pal.main}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <!-- Ground shadow -->
    <ellipse cx="110" cy="148" rx="76" ry="11" fill="#060409" opacity="0.72"/>
    <!-- Vaulted Reliquary Lid -->
    <path d="M36 74 L48 34 C72 22 148 22 172 34 L184 74 Z" fill="url(#rqLid)" stroke="url(#rqTrim)" stroke-width="3"/>
    <!-- Reliquary Base Body -->
    <path d="M32 76 L188 76 L178 140 L42 140 Z" fill="#1b141c" stroke="url(#rqTrim)" stroke-width="3"/>
    <!-- Gothic corner straps -->
    <path d="M58 29 L52 140 M162 29 L168 140" stroke="url(#rqTrim)" stroke-width="6" stroke-linecap="round"/>
    <path d="M34 76 L186 76" stroke="url(#rqTrim)" stroke-width="5"/>
    <!-- Glowing seam crack under the lid -->
    <rect x="44" y="73" width="132" height="5" rx="2" fill="${pal.main}" opacity="0.85"/>
    <!-- Ornate Central Oath Seal Lock -->
    <circle cx="110" cy="84" r="34" fill="url(#rqCore)" opacity="0.55"/>
    <polygon points="110,56 132,76 124,106 96,106 88,76" fill="#18111b" stroke="url(#rqTrim)" stroke-width="3"/>
    <polygon points="110,66 121,82 110,98 99,82" fill="${pal.main}" stroke="#fff4cf" stroke-width="1.4"/>
    <!-- Crown filigree studs -->
    <circle cx="55" cy="52" r="3" fill="#fff4cf"/>
    <circle cx="165" cy="52" r="3" fill="#fff4cf"/>
    <circle cx="52" cy="118" r="3" fill="#fff4cf"/>
    <circle cx="168" cy="118" r="3" fill="#fff4cf"/>
  </svg>`;
};

const renderSlotEmblemSvg = (slot: RelicSlot, color: string): string => {
  const paths: Record<RelicSlot, string> = {
    weapon: `<path d="M19 3L11 11L9 9L7 11L9 13L4 18L6 20L11 15L13 17L15 15L13 13L21 5V3H19Z" fill="${color}"/>`,
    mantle: `<path d="M12 3L5 6L3 19L12 21L21 19L19 6L12 3ZM12 6.5L15.5 8.5L14.5 16.5L12 17.5L9.5 16.5L8.5 8.5L12 6.5Z" fill="${color}"/>`,
    signet: `<circle cx="12" cy="13" r="6.2" fill="none" stroke="${color}" stroke-width="2.6"/><polygon points="12,3 15.5,7 12,10 8.5,7" fill="#fff4cf" stroke="${color}" stroke-width="1.2"/>`,
    talisman: `<polygon points="12,2.5 19.5,12 12,21.5 4.5,12" fill="none" stroke="${color}" stroke-width="2.2"/><circle cx="12" cy="12" r="3.4" fill="${color}"/>`,
    crown: `<path d="M3 17L5 7L9.5 11.5L12 5L14.5 11.5L19 7L21 17H3ZM4 19H20V21H4V19Z" fill="${color}"/>`,
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[slot]}</svg>`;
};

export interface ChestModalCallbacks {
  onSound?: (kind: 'chest-shake' | 'chest-open' | 'equip' | 'salvage', rarity?: RelicRarity) => void;
  onClosed?: () => void;
}

const statLine = (item: RelicItem): string => {
  const s = relicStatsAtLevel(item);
  const out: string[] = [];
  if (s.power > 0) out.push(`+${Math.round(s.power * 100)}% Power`);
  if (s.maxHp > 0) out.push(`+${s.maxHp} Max HP`);
  if (s.armor > 0) out.push(`+${s.armor} Armor`);
  if (s.stagger > 0) out.push(`+${Math.round(s.stagger * 100)}% Stagger`);
  if (s.critChance > 0) out.push(`+${Math.round(s.critChance * 100)}% Crit`);
  if (s.critMult > 0) out.push(`+${Math.round(s.critMult * 100)}% Crit Dmg`);
  if (s.cooldownRate > 0) out.push(`+${Math.round(s.cooldownRate * 100)}% Haste`);
  if (s.lifesteal > 0) out.push(`+${Math.round(s.lifesteal * 100)}% Leech`);
  return out.join(' · ');
};

const lootDiffHtml = (candidate: RelicItem, equipped: RelicItem): string => {
  const a = relicStatsAtLevel(candidate);
  const b = relicStatsAtLevel(equipped);
  const rows: Array<[string, number, boolean]> = [
    ['Power', Math.round((a.power - b.power) * 100), true],
    ['HP', Math.round(a.maxHp - b.maxHp), false],
    ['Armor', Math.round(a.armor - b.armor), false],
    ['Stagger', Math.round((a.stagger - b.stagger) * 100), true],
    ['Crit', Math.round((a.critChance - b.critChance) * 100), true],
    ['Haste', Math.round((a.cooldownRate - b.cooldownRate) * 100), true],
    ['Leech', Math.round((a.lifesteal - b.lifesteal) * 100), true],
  ];
  const chips: string[] = [];
  for (const [label, delta, pct] of rows) {
    if (delta === 0) continue;
    chips.push(`<span class="${delta > 0 ? 'rd-pos' : 'rd-neg'}">${delta > 0 ? '+' : ''}${delta}${pct ? '%' : ''} ${label}</span>`);
  }
  return chips.length > 0 ? `<div class="relic-diff">vs Equipped: ${chips.slice(0, 3).join(' &middot; ')}</div>` : '';
};

export class ReliquaryChestModal {
  readonly el: HTMLDivElement;
  private revealTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly store: CampaignStore,
    private readonly cb: ChestModalCallbacks = {},
  ) {
    this.el = document.createElement('div');
    this.el.className = 'chest-modal hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'Reliquary Unsealing');
    root.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      } else if (e.key === 'Enter' || e.key === ' ') {
        const primary = this.el.querySelector<HTMLButtonElement>('[data-unseal]:not(:disabled), [data-next-chest]:not(:disabled)');
        if (primary) {
          e.preventDefault();
          e.stopPropagation();
          primary.click();
        }
      } else if ((e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const eqAll = this.el.querySelector<HTMLButtonElement>('[data-equip-upgrades]:not(:disabled)');
        if (eqAll) {
          e.preventDefault();
          e.stopPropagation();
          eqAll.click();
        }
      } else if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const salAll = this.el.querySelector<HTMLButtonElement>('[data-salvage-downgrades]:not(:disabled)');
        if (salAll) {
          e.preventDefault();
          e.stopPropagation();
          salAll.click();
        }
      }
    });
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden');
  }

  show(): void {
    const chests = this.store.get().unopenedChests;
    if (chests.length === 0) {
      this.close();
      return;
    }
    this.el.classList.remove('hidden');
    this.renderSealed(chests[0]!.id, chests[0]!.label, chests[0]!.tier, chests.length);
  }

  close(): void {
    window.clearTimeout(this.revealTimer);
    this.el.classList.add('hidden');
    this.el.innerHTML = '';
    this.cb.onClosed?.();
  }

  private renderPityStrip(): string {
    const p = this.store.get().pity;
    const legHot = p.legendaryMisses >= PITY_RULES.legendarySoftStart;
    const mytHot = p.mythicMisses >= PITY_RULES.mythicSoftStart;
    return `<div class="chest-pity" aria-label="Guaranteed Reliquary Pity Progress">
      <span class="${legHot ? 'hot' : ''}">Legendary Guarantee <b>${p.legendaryMisses}/${PITY_RULES.legendaryHardCap}</b>${legHot ? ' · Boosted!' : ''}</span>
      <i>&middot;</i>
      <span class="${mytHot ? 'hot mythic' : ''}">Mythic Guarantee <b>${p.mythicMisses}/${PITY_RULES.mythicHardCap}</b>${mytHot ? ' · Boosted!' : ''}</span>
    </div>`;
  }

  private renderSealed(chestId: string, label: string, tier: string, remaining: number): void {
    const glow = (TIER_GLOW[tier] ?? TIER_GLOW.iron!).main;
    this.el.innerHTML = `
      <div class="chest-stage" style="--tier-glow:${glow};border-color:${glow}">
        <p class="war-act" style="color:${glow}">${esc(tier.toUpperCase())} RELIQUARY &middot; ${remaining} WAITING</p>
        <h2 class="war-ch-title" style="margin:0;text-transform:uppercase">${esc(label)}</h2>
        <div class="chest-crest" data-crest="true">${renderReliquarySvg(tier)}</div>
        <p class="relic-meta" style="margin:0;max-width:30em">Break the Hearth seal to claim guaranteed Campaign Relics, Ember Shards, and Sunfire Ore.</p>
        ${this.renderPityStrip()}
        <div class="cmp-victory-actions">
          <button type="button" class="war-launch" style="width:auto;padding:0.55em 2.2em" data-unseal="true">Unseal Reliquary</button>
          ${remaining >= 2 ? `<button type="button" class="mini-btn cmp-claim-all" data-unseal-all="true">Unseal All (${remaining})</button>` : ''}
          <button type="button" class="mini-btn ghost" data-close="true">Close</button>
        </div>
      </div>`;

    this.el.querySelector<HTMLButtonElement>('[data-close]')?.addEventListener('click', () => this.close());
    this.el.querySelector<HTMLButtonElement>('[data-unseal-all]')?.addEventListener('click', () => this.openAllRemaining());
    this.el.querySelector<HTMLButtonElement>('[data-unseal]')?.addEventListener('click', () => {
      const crest = this.el.querySelector<HTMLElement>('[data-crest]');
      const btn = this.el.querySelector<HTMLButtonElement>('[data-unseal]');
      if (btn) btn.disabled = true;
      crest?.classList.add('shaking');
      this.cb.onSound?.('chest-shake');

      const reduced = document.documentElement.dataset.reducedMotion === 'on';
      const delay = reduced ? 40 : 520;
      this.revealTimer = window.setTimeout(() => {
        const result = this.store.openChest(chestId);
        if (!result) {
          this.close();
          return;
        }
        this.cb.onSound?.('chest-open', result.highestRarity);
        this.renderRevealed(label, result);
      }, delay);
    });
  }

  /** Rapid-fire unseals every queued Reliquary Chest in one sweeping dopamine burst! */
  private openAllRemaining(): void {
    const queue = [...this.store.get().unopenedChests];
    if (queue.length === 0) return this.close();
    const allItems: RelicItem[] = [];
    let bonusShards = 0;
    let bonusOre = 0;
    let highestRarity: RelicRarity = 'common';
    let opened = 0;
    for (const c of queue) {
      const r = this.store.openChest(c.id);
      if (!r) continue;
      opened++;
      bonusShards += r.bonusShards;
      bonusOre += r.bonusOre;
      allItems.push(...r.items);
      if (rarityIndex(r.highestRarity) > rarityIndex(highestRarity)) highestRarity = r.highestRarity;
    }
    if (opened === 0) return this.close();
    allItems.sort((a, b) => rarityIndex(b.rarity) - rarityIndex(a.rarity) || relicScoreOf(b) - relicScoreOf(a));
    const shown = allItems.slice(0, 6);
    const overflow = Math.max(0, allItems.length - shown.length);
    this.cb.onSound?.('chest-open', highestRarity);
    this.renderRevealed(
      `${opened} Reliquar${opened === 1 ? 'y' : 'ies'} Unsealed${overflow > 0 ? ` (+${overflow} sent to Vault)` : ''}`,
      {
        items: shown,
        bonusShards,
        bonusOre,
        highestRarity,
        nextUidCounter: this.store.get().nextUid,
      },
    );
  }

  private renderRevealed(label: string, res: ChestOpenResult): void {
    const save = this.store.get();
    const eqMap = equippedRelicMap(save);
    const more = save.unopenedChests.length;
    const topSpec = RARITY_SPECS[res.highestRarity];
    const upgrades = res.items.filter((item) => {
      const cur = eqMap[item.slot];
      return !cur || relicScoreOf(item) > relicScoreOf(cur);
    });
    const downgrades = res.items.filter((item) => {
      const cur = eqMap[item.slot];
      return Boolean(cur) && !item.locked && save.equipped[item.slot] !== item.uid && relicScoreOf(item) <= relicScoreOf(cur!);
    });
    const isHaul = res.items.length > 3;
    const isHighRarity = res.highestRarity === 'epic' || res.highestRarity === 'legendary' || res.highestRarity === 'mythic';

    this.el.innerHTML = `
      <div class="chest-stage${isHaul ? ' haul' : ''}${isHighRarity ? ` rar-${res.highestRarity}` : ''}" style="--tier-glow:${topSpec.color};border-color:${topSpec.color}">
        ${isHighRarity ? '<div class="chest-burst" aria-hidden="true"></div>' : ''}
        ${
          isHighRarity &&
          document.documentElement.dataset.reducedMotion !== 'on' &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            ? (() => {
                const n = res.highestRarity === 'mythic' ? 24 : 18;
                return `<span class="forge-spark-layer chest-sparks" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
                  const ang = ((i + ((i % 3) - 1) * 0.14) / n) * Math.PI * 2;
                  const dist = 120 + (i % 5) * 38;
                  const dx = (Math.cos(ang) * dist).toFixed(1);
                  const dy = (Math.sin(ang) * dist * 0.72 - 22).toFixed(1);
                  const sz = (3.4 + (i % 3) * 1.6).toFixed(1);
                  return `<i class="forge-spark" style="--sx:${dx}px;--sy:${dy}px;--sc:${topSpec.color};--sd:${(i % 5) * 30}ms;width:${sz}px;height:${sz}px"></i>`;
                }).join('')}</span>`;
              })()
            : ''
        }
        <p class="war-act" style="color:${topSpec.color}">${esc(topSpec.label.toUpperCase())} DISCOVERY &middot; ${esc(label)}</p>
        <div class="cmp-currencies" style="justify-content:center">
          <span class="cmp-pill">Ember Shards <b>+${res.bonusShards}</b></span>
          <span class="cmp-pill">Sunfire Ore <b>+${res.bonusOre}</b></span>
        </div>
        <div class="chest-loot-grid">
          ${res.items
            .map((item, idx) => {
              const rSpec = RARITY_SPECS[item.rarity];
              const equipped = save.equipped[item.slot] === item.uid;
              const curInSlot = eqMap[item.slot];
              let deltaHtml = '';
              if (!equipped) {
                if (!curInSlot) deltaHtml = `<span class="cmp-delta new">NEW SLOT &#9650;</span>`;
                else {
                  const diff = relicScoreOf(item) - relicScoreOf(curInSlot);
                  if (diff > 0) deltaHtml = `<span class="cmp-delta up">+${diff} PWR &#9650;</span>`;
                  else if (diff < 0) deltaHtml = `<span class="cmp-delta down">${diff} PWR &#9660;</span>`;
                  else deltaHtml = `<span class="cmp-delta eq">= EVEN</span>`;
                }
              }
              const setSynergyHtml = (() => {
                if (!item.setId) return '';
                const sdef = RELIC_SETS[item.setId];
                const eqCount = Object.entries(eqMap).filter(
                  ([sl, eq]) => sl !== item.slot && eq?.setId === item.setId,
                ).length;
                const proj = eqCount + 1;
                const tag =
                  proj >= 4
                    ? ' · Completes 4/4 AWAKENED!'
                    : proj === 2
                      ? ' · Activates 2/4!'
                      : ` (${proj}/4)`;
                return `<div class="relic-meta" style="color:${sdef.accent}">Order: ${esc(sdef.name)}<b>${tag}</b></div>`;
              })();
              const isLocked = Boolean(item.locked);
              const isBossTrophy = item.templateId.startsWith('relic_');
              return `<div class="loot-card${isLocked ? ' locked' : ''}${isBossTrophy ? ' boss-trophy' : ''}" style="--rar:${rSpec.color};animation-delay:${idx * 90}ms">
                <div class="loot-head">
                  <div class="loot-emblem">${renderSlotEmblemSvg(item.slot, rSpec.color)}</div>
                  <div>
                    <div class="loot-rar">${esc(rSpec.label)} &middot; ${esc(RELIC_SLOT_LABELS[item.slot])}${isBossTrophy ? ' <span class="boss-trophy-tag">&#9733; BOSS TROPHY</span>' : ''} ${deltaHtml}</div>
                    <h3 class="loot-title">${esc(item.name)}</h3>
                  </div>
                </div>
                ${setSynergyHtml}
                ${item.passiveName ? `<div class="relic-meta" style="color:#ffe6a3">Passive: ${esc(item.passiveName)}</div>` : ''}
                <div class="relic-stats">${esc(statLine(item))}</div>
                ${!isHaul && !equipped && curInSlot ? lootDiffHtml(item, curInSlot) : ''}
                <p class="loot-lore">${esc(item.lore)}</p>
                <div class="relic-btns" style="margin-top:0.35em">
                  <button type="button" class="mini-btn ghost lock-btn${isLocked ? ' on' : ''}" data-loot-lock="${esc(item.uid)}" aria-pressed="${isLocked}" title="${isLocked ? 'Unlock Relic' : 'Favorite-Lock Relic (protects from Salvage)'}">${isLocked ? '&#128274;' : '&#128275;'}</button>
                  <button type="button" class="mini-btn" data-loot-equip="${esc(item.uid)}"${equipped ? ' disabled' : ''}>${equipped ? 'Equipped' : 'Equip Now'}</button>
                  ${
                    equipped
                      ? ''
                      : (() => {
                          const y = salvageYield(item);
                          return `<button type="button" class="mini-btn ghost" data-loot-salvage="${esc(item.uid)}"${isLocked ? ' disabled' : ''} title="Salvage into ${y.shards} Shards & ${y.ore} Ore">Salvage (+${y.shards}S/+${y.ore}O)</button>`;
                        })()
                  }
                </div>
              </div>`;
            })
            .join('')}
        </div>
        ${this.renderPityStrip()}
        <div class="cmp-victory-actions">
          ${upgrades.length > 0 ? `<button type="button" class="mini-btn cmp-claim-all" data-equip-upgrades="true" title="Shortcut: Press E">Equip All Upgrades (${upgrades.length}) [E]</button>` : ''}
          ${downgrades.length > 0 ? `<button type="button" class="mini-btn ghost" data-salvage-downgrades="true" title="Shortcut: Press S">Salvage Downgrades (${downgrades.length}) [S]</button>` : ''}
          ${more > 0 ? `<button type="button" class="war-launch" style="width:auto;padding:0.52em 1.8em" data-next-chest="true">Unseal Next (${more})</button>` : ''}
          ${more >= 2 ? `<button type="button" class="mini-btn" data-unseal-all="true">Unseal All (${more})</button>` : ''}
          <button type="button" class="mini-btn ghost" data-close="true">${more > 0 ? 'Keep for Later' : 'Claim & Continue'}</button>
        </div>
      </div>`;

    const syncActionBtns = (): void => {
      const liveSave = this.store.get();
      const liveEqMap = equippedRelicMap(liveSave);
      const liveEqUids = new Set(Object.values(liveSave.equipped).filter(Boolean));
      const dBtn = this.el.querySelector<HTMLButtonElement>('[data-salvage-downgrades]');
      if (dBtn) {
        const remainingDown = downgrades.filter((it) => {
          if (liveEqUids.has(it.uid)) return false;
          const found = liveSave.inventory.find((x) => x.uid === it.uid);
          return Boolean(found) && !found!.locked;
        }).length;
        dBtn.disabled = remainingDown === 0;
        dBtn.textContent = remainingDown > 0 ? `Salvage Downgrades (${remainingDown})` : 'No Unlocked Downgrades';
      }
      const uBtn = this.el.querySelector<HTMLButtonElement>('[data-equip-upgrades]');
      if (uBtn) {
        const remainingUp = upgrades.filter((it) => {
          if (liveEqUids.has(it.uid)) return false;
          const found = liveSave.inventory.find((x) => x.uid === it.uid);
          if (!found) return false;
          const cur = liveEqMap[it.slot];
          return !cur || relicScoreOf(found) > relicScoreOf(cur);
        }).length;
        uBtn.disabled = remainingUp === 0;
        uBtn.textContent = remainingUp > 0 ? `Equip All Upgrades (${remainingUp})` : 'Upgrades Equipped';
      }
    };

    this.el.querySelectorAll<HTMLButtonElement>('[data-loot-lock]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.lootLock!;
        const locked = this.store.toggleLock(uid);
        this.cb.onSound?.('equip');
        btn.classList.toggle('on', locked);
        btn.setAttribute('aria-pressed', String(locked));
        btn.innerHTML = locked ? '&#128274;' : '&#128275;';
        btn.closest('.loot-card')?.classList.toggle('locked', locked);
        const sal = this.el.querySelector<HTMLButtonElement>(`[data-loot-salvage="${CSS.escape(uid)}"]`);
        if (sal) sal.disabled = locked;
        syncActionBtns();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-loot-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.lootEquip!;
        this.store.equip(uid);
        this.cb.onSound?.('equip');
        btn.disabled = true;
        btn.textContent = 'Equipped';
        const sal = this.el.querySelector<HTMLButtonElement>(`[data-loot-salvage="${CSS.escape(uid)}"]`);
        if (sal) sal.remove();
        syncActionBtns();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-loot-salvage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.lootSalvage!;
        const res = this.store.salvage(uid);
        if (res.shards > 0 || res.ore > 0) {
          this.cb.onSound?.('salvage');
          btn.disabled = true;
          btn.textContent = `Salvaged +${res.shards}S`;
          const eq = this.el.querySelector<HTMLButtonElement>(`[data-loot-equip="${CSS.escape(uid)}"]`);
          if (eq) {
            eq.disabled = true;
            eq.textContent = 'Salvaged';
          }
          btn.closest('.loot-card')?.classList.add('salvaged');
          syncActionBtns();
        }
      });
    });

    this.el.querySelector<HTMLButtonElement>('[data-equip-upgrades]')?.addEventListener('click', (e) => {
      if (this.store.autoEquipBest() > 0) this.cb.onSound?.('equip');
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      b.textContent = 'Upgrades Equipped';
      const nowEq = this.store.get().equipped;
      this.el.querySelectorAll<HTMLButtonElement>('[data-loot-equip]').forEach((eb) => {
        const uid = eb.dataset.lootEquip!;
        if (Object.values(nowEq).includes(uid)) {
          eb.disabled = true;
          eb.textContent = 'Equipped';
          this.el.querySelector<HTMLButtonElement>(`[data-loot-salvage="${CSS.escape(uid)}"]`)?.remove();
        }
      });
    });

    this.el.querySelector<HTMLButtonElement>('[data-salvage-downgrades]')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const curEq = this.store.get().equipped;
      let totalS = 0;
      let count = 0;
      for (const item of downgrades) {
        if (Object.values(curEq).includes(item.uid)) continue;
        const liveItem = this.store.get().inventory.find((x) => x.uid === item.uid);
        if (!liveItem || liveItem.locked) continue;
        const r = this.store.salvage(item.uid);
        if (r.shards > 0 || r.ore > 0) {
          totalS += r.shards;
          count++;
          const sb = this.el.querySelector<HTMLButtonElement>(`[data-loot-salvage="${CSS.escape(item.uid)}"]`);
          if (sb) {
            sb.disabled = true;
            sb.textContent = `Salvaged +${r.shards}S`;
          }
          const eb = this.el.querySelector<HTMLButtonElement>(`[data-loot-equip="${CSS.escape(item.uid)}"]`);
          if (eb) {
            eb.disabled = true;
            eb.textContent = 'Salvaged';
          }
          sb?.closest('.loot-card')?.classList.add('salvaged');
        }
      }
      if (count > 0) this.cb.onSound?.('salvage');
      btn.disabled = true;
      btn.textContent = count > 0 ? `Salvaged ${count} (+${totalS}S)` : 'None Salvaged';
    });

    this.el.querySelector<HTMLButtonElement>('[data-next-chest]')?.addEventListener('click', () => this.show());
    this.el.querySelector<HTMLButtonElement>('[data-unseal-all]')?.addEventListener('click', () => this.openAllRemaining());
    this.el.querySelector<HTMLButtonElement>('[data-close]')?.addEventListener('click', () => this.close());
  }
}
