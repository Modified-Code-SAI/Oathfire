// Campaign Tactical Pause Dossier mounted inside `menu.pauseRoom` beside the core Pause Card.
// Lets players inspect their active Chapter Boss, Mythic+ Affixes, Equipped Relics, Set Bonuses,
// Live Combat Stats, and Quick-Restart the chapter in 1 click without returning to the War Table.

import { BOONS, type BoonId } from '../../sim/boons';
import {
  type CampaignDifficulty,
  type CampaignPowerProfile,
  RARITY_SPECS,
  RELIC_INSCRIPTIONS,
  RELIC_SETS,
  RELIC_SLOTS,
  RELIC_SLOT_LABELS,
  chapterById,
  equippedRelicMap,
  evaluateParMedal,
  mythicEscalationFor,
} from '../../sim/campaign';
import type { CampaignSave } from '../../sim/campaign/save';

export interface CampaignPauseSnapshot {
  readonly chapterId: string;
  readonly difficulty: CampaignDifficulty;
  readonly mythicKey: number;
  readonly bossRush: boolean;
  readonly elapsedSec: number;
  readonly kills: number;
  readonly damageDealt?: number;
  readonly detonations?: number;
  readonly staggers?: number;
  readonly sealsBroken: number;
  readonly sealsTotal: number;
  readonly peakComboRank: string;
  readonly phoenixUsed: boolean;
  readonly draftedBoons?: readonly BoonId[];
  readonly power: CampaignPowerProfile;
  readonly save: CampaignSave;
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SHORT_SLOT: Record<string, string> = {
  weapon: 'Weapon',
  mantle: 'Mantle',
  signet: 'Signet',
  talisman: 'Talisman',
  crown: 'Crown',
};

const PAUSE_BOSS_INTEL: Readonly<Record<string, string>> = {
  warlord: 'Oathstep the red cleave arc & punish exposed Chest Core.',
  kilnHerald: 'Break line-of-sight on Solar Lance wind-up & stagger during descent.',
  inquisitor: 'Trigger Elemental Detonations to shatter Choir Aegis.',
  forgemaster: 'Leap clear of seismic rings & punish anvil slam recovery.',
  blightstalker: 'Time Oathstep on lunge telegraphs for Barrier burst.',
  revenant: 'Shatter exposed Heartwood Core during vine channel.',
  sentinel: 'Circle under orbital sweeps & focus Chest Reactor to stagger.',
  sovereign: 'Duck behind pillars on Solar Beam & save Detonations for Aegis.',
};

const fmtClock = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
};

export class CampaignPausePanel {
  readonly el: HTMLElement;

  constructor(parent: HTMLElement, private readonly onRestart: () => void) {
    this.el = document.createElement('aside');
    this.el.className = 'cmp-pause-panel hidden';
    this.el.setAttribute('aria-label', 'Campaign Loadout and Encounter Dossier');
    parent.appendChild(this.el);
  }

  hide(): void {
    this.el.classList.add('hidden');
  }

  show(snap: CampaignPauseSnapshot): void {
    const ch = chapterById(snap.chapterId);
    const equipped = equippedRelicMap(snap.save);
    const mythic = snap.difficulty === 'mythic' ? mythicEscalationFor(snap.mythicKey, ch.index) : null;
    const effectiveParSec = snap.bossRush ? Math.max(45, Math.round(ch.starParSec * 0.35)) : ch.starParSec;
    const parPace = evaluateParMedal(Math.max(1, snap.elapsedSec), effectiveParSec);
    const rushPb = snap.save.chapters[ch.id]?.bestBossRushSec ?? null;
    const diffLabel =
      snap.difficulty === 'mythic' && snap.mythicKey > 0
        ? `Mythic +${snap.mythicKey}`
        : snap.difficulty.toUpperCase();
    const phoenixLabel =
      snap.power.cheatDeathHpRatio > 0
        ? snap.phoenixUsed
          ? 'Spent'
          : 'Ready'
        : 'Locked';

    const setsHtml =
      snap.power.activeSets.length > 0 || (snap.draftedBoons && snap.draftedBoons.length > 0)
        ? `<div class="cpp-sets">${(snap.draftedBoons ?? [])
            .map((bid) => {
              const b = BOONS[bid];
              return b
                ? `<span class="cpp-set-pill" style="--set-c:#d292ff" title="${esc(b.blurb)}"><b>&#10022; ${esc(b.name)}</b> ${esc(b.blurb)}</span>`
                : '';
            })
            .join('')}${snap.power.activeSets
            .map((s) => {
              const def = RELIC_SETS[s.setId];
              return `<span class="cpp-set-pill" style="--set-c:${def.accent}"><b>${esc(def.name)} (${Math.min(4, s.count)}/4)</b> ${esc(s.fourPiece ? def.fourPieceLabel : def.twoPieceLabel)}</span>`;
            })
            .join('')}</div>`
        : '';

    const affixesHtml =
      mythic && mythic.affixes.length > 0
        ? `<div class="cpp-affixes">${mythic.affixes
            .map((a) => `<span class="cpp-affix" style="border-color:${esc(a.accent)}" title="${esc(a.tagline)}">${esc(a.name)}</span>`)
            .join('')}</div>`
        : '';

    const relicsHtml = RELIC_SLOTS.map((slot) => {
      const item = equipped[slot];
      const slotLbl = SHORT_SLOT[slot] ?? RELIC_SLOT_LABELS[slot];
      if (!item) {
        return `<div class="cpp-relic empty"><span>${esc(slotLbl)}</span><em>Empty</em></div>`;
      }
      const rSpec = RARITY_SPECS[item.rarity];
      const runeDef = item.inscription ? RELIC_INSCRIPTIONS[item.inscription] : null;
      return `<div class="cpp-relic" style="--rar:${rSpec.color}">
        <span>${esc(slotLbl)}</span>
        <b>${esc(item.name)}${item.upgradeLevel > 0 ? ` +${item.upgradeLevel}` : ''}${runeDef ? ` <i style="color:${runeDef.accent};font-style:normal">&middot; &#5855; ${esc(runeDef.shortName)}</i>` : ''}</b>
        ${item.passiveName ? `<em>${esc(item.passiveName)}</em>` : ''}
      </div>`;
    }).join('');

    const bossIntel = PAUSE_BOSS_INTEL[ch.boss.archetype];
    this.el.innerHTML = `
      <div class="cpp-head">
        <div>
          <span class="cpp-eyebrow">Act ${ch.act} &middot; ${esc(ch.realmName)} &middot; ${esc(diffLabel)}${snap.bossRush ? ' &middot; Boss Rush' : ''}</span>
          <h3>${esc(ch.boss.name)}</h3>
          <small>${esc(ch.boss.title)}</small>
        </div>
        <span class="cpp-pwr">PWR ${snap.power.powerScore}</span>
      </div>
      ${bossIntel ? `<div class="cpp-tactic"><b>Counter-Intel:</b> ${esc(bossIntel)}</div>` : ''}
      ${affixesHtml}
      <div class="cpp-telemetry">
        <span>Time <b>${fmtClock(snap.elapsedSec)}</b><small>/${fmtClock(effectiveParSec)}</small>${parPace ? ` <em class="par-medal ${parPace}">&#9733; ${parPace.toUpperCase()}</em>` : ''}</span>
        ${snap.bossRush && rushPb ? `<span>Rush PB <b>${fmtClock(rushPb)}</b></span>` : `<span>Seals <b>${snap.sealsBroken}/${snap.sealsTotal}</b></span>`}
        ${snap.damageDealt && snap.damageDealt > 0 ? `<span>Damage <b>${snap.damageDealt.toLocaleString()}</b></span>` : `<span>Slain <b>${snap.kills}</b></span>`}
        <span>Peak <b>${esc(snap.peakComboRank)}</b>${snap.staggers ? ` <small>&middot; ${snap.staggers} Brk</small>` : ''}</span>
      </div>
      <div class="cpp-stats">
        <div><span>Damage</span><b>${Math.round(snap.power.damageMult * 100)}%</b></div>
        <div><span>Bonus HP</span><b>+${snap.power.maxHpBonus}</b></div>
        <div><span>Armor DR</span><b>${Math.round(snap.power.damageReduction * 100)}%</b></div>
        <div><span>PRD Crit</span><b>${Math.round(snap.power.critChance * 100)}%</b></div>
        <div><span>Haste</span><b>${Math.round(snap.power.cooldownRate * 100)}%</b></div>
        <div><span>Phoenix</span><b class="${phoenixLabel === 'Ready' ? 'ready' : ''}">${phoenixLabel}</b></div>
      </div>
      ${setsHtml}
      <div class="cpp-relics">${relicsHtml}</div>
      <button type="button" class="cpp-restart" data-cpp-restart="true">Restart Chapter</button>
    `;

    this.el.querySelector<HTMLButtonElement>('[data-cpp-restart]')?.addEventListener('click', () => {
      this.onRestart();
    });
    this.el.classList.remove('hidden');
  }
}
