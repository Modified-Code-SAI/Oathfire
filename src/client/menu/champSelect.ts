// Paladins-inspired Pre-Match Champion Select screen rendered over the live 3D staged Champion.

import './champSelect.css';
import {
  ABILITY_SLOTS,
  type AbilitySlot,
  type Body,
  HERO_DATA,
  HERO_IDS,
  HERO_NAMES,
  type HeroId,
  type Role,
  formText,
  formsOf,
  heroName,
} from '../../sim/data';
import type { Builds } from '../builds/store';
import { ROLE_MARKS, facePicture } from '../hud/icons';
import type { Settings } from '../settings';
import { esc } from '../text';

const ROLE_ORDER: readonly Role[] = ['bulwark', 'striker', 'prowler', 'mender'];
const ROLE_LABELS: Readonly<Record<Role, string>> = {
  bulwark: 'Frontline',
  striker: 'Damage',
  prowler: 'Flank',
  mender: 'Support',
};

const roleSvg = (role: Role): string => `<svg viewBox="0 0 48 48" aria-hidden="true">${ROLE_MARKS[role]}</svg>`;

/** Computes a balanced 5-hero squad preview given the player's current pick. */
const previewSquad = (picked: HeroId): HeroId[] => {
  const want: Role[] = ['bulwark', 'striker', 'prowler', 'mender'];
  const squad: HeroId[] = [picked];
  const covered = new Set<Role>([HERO_DATA[picked].role]);
  for (const role of want) {
    if (covered.has(role)) continue;
    const cand = HERO_IDS.find((id) => HERO_DATA[id].role === role && !squad.includes(id));
    if (cand) {
      squad.push(cand);
      covered.add(role);
    }
  }
  for (const id of HERO_IDS) {
    if (squad.length >= 5) break;
    if (!squad.includes(id)) squad.push(id);
  }
  return squad;
};

export interface ChampSelectCallbacks {
  onPick(hero: HeroId, body: Body): void;
  onLockIn(): void;
  onBack(): void;
}

export class ChampSelectLobby {
  readonly el: HTMLDivElement;
  private open_ = false;
  private matchLabel = '';
  private readonly matchTitleEl: HTMLElement;
  private readonly squadEl: HTMLElement;
  private readonly rolesEl: HTMLElement;
  private readonly talentEl: HTMLElement;
  private readonly onKeyBound: (ev: KeyboardEvent) => void;

  constructor(
    root: HTMLElement,
    private readonly settings: Settings,
    private readonly builds: Builds,
    private readonly callbacks: ChampSelectCallbacks,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'champ-select hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Champion Select');
    this.el.innerHTML = `
      <div class="cl-top">
        <div class="cl-match">
          <span class="cl-eyebrow">Champion Select · Choose Your Loadout</span>
          <h2></h2>
        </div>
        <div class="cl-squad"></div>
      </div>
      <div class="cl-body">
        <div class="cl-roles"></div>
        <div class="cl-talent-strip"></div>
      </div>
      <div class="cl-foot">
        <button type="button" class="cl-back">&lsaquo; Back</button>
        <button type="button" class="cl-lock">Lock In &amp; Enter Arena</button>
      </div>`;
    root.appendChild(this.el);

    this.matchTitleEl = this.el.querySelector('.cl-match h2')!;
    this.squadEl = this.el.querySelector('.cl-squad')!;
    this.rolesEl = this.el.querySelector('.cl-roles')!;
    this.talentEl = this.el.querySelector('.cl-talent-strip')!;

    this.el.addEventListener('click', (ev) => {
      const target = ev.target as Element;
      if (target.closest('.cl-back')) {
        this.close();
        this.callbacks.onBack();
        return;
      }
      if (target.closest('.cl-lock')) {
        this.close();
        this.callbacks.onLockIn();
        return;
      }
      const heroBtn = target.closest<HTMLButtonElement>('[data-cl-hero]');
      if (heroBtn) {
        this.settings.hero = heroBtn.dataset.clHero as HeroId;
        this.callbacks.onPick(this.settings.hero, this.settings.body);
        this.render();
        return;
      }
      const bodyBtn = target.closest<HTMLButtonElement>('[data-cl-body]');
      if (bodyBtn) {
        this.settings.body = bodyBtn.dataset.clBody === 'male' ? 'male' : 'female';
        this.callbacks.onPick(this.settings.hero, this.settings.body);
        this.render();
        return;
      }
      const pill = target.closest<HTMLButtonElement>('[data-cl-form]');
      if (pill && !pill.disabled) {
        this.builds.choose(this.settings.hero, pill.dataset.clSlot as AbilitySlot, pill.dataset.clForm!);
        this.callbacks.onPick(this.settings.hero, this.settings.body);
        this.render();
      }
    });

    this.onKeyBound = (ev: KeyboardEvent) => {
      if (!this.open_ || ev.repeat) return;
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        this.callbacks.onBack();
      } else if (ev.code === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        this.callbacks.onLockIn();
      }
    };
    window.addEventListener('keydown', this.onKeyBound, true);
  }

  get isOpen(): boolean {
    return this.open_;
  }

  open(matchLabel: string): void {
    this.matchLabel = matchLabel;
    this.open_ = true;
    this.el.classList.remove('hidden');
    this.render();
  }

  close(): void {
    if (!this.open_) return;
    this.open_ = false;
    this.el.classList.add('hidden');
  }

  private render(): void {
    this.matchTitleEl.textContent = this.matchLabel;
    const picked = this.settings.hero;
    const body = this.settings.body;
    const squad = previewSquad(picked);
    const rolesPresent = new Set(squad.map((id) => HERO_DATA[id].role));
    const missing = !rolesPresent.has('mender')
      ? 'Need Support'
      : !rolesPresent.has('bulwark')
        ? 'Need Frontline'
        : 'Balanced Squad';
    const balanced = missing === 'Balanced Squad';

    this.squadEl.innerHTML =
      squad
        .map((id, i) => {
          const isYou = i === 0;
          return `<div class="cl-slot${isYou ? ' you' : ''}">
            <img alt="" draggable="false" src="${facePicture(id, isYou ? body : 'female')}">
            <div><b>${esc(HERO_DATA[id].archetype)}</b><span>${isYou ? 'You' : ROLE_LABELS[HERO_DATA[id].role]}</span></div>
          </div>`;
        })
        .join('') + `<span class="cl-need${balanced ? ' balanced' : ''}">${missing}</span>`;

    this.rolesEl.innerHTML = ROLE_ORDER.map((role) => {
      const heroes = HERO_IDS.filter((id) => HERO_DATA[id].role === role);
      const cards = heroes
        .map(
          (id) => `<button type="button" class="cl-hero${id === picked ? ' on' : ''}" data-cl-hero="${id}">
            <img alt="" draggable="false" src="${facePicture(id, body)}">
            <b>${esc(HERO_DATA[id].archetype)}</b>
          </button>`,
        )
        .join('');
      return `<div class="cl-role-group" data-role="${role}">
        <div class="cl-role-h">${roleSvg(role)}<span>${ROLE_LABELS[role]}</span></div>
        <div class="cl-cards">${cards}</div>
      </div>`;
    }).join('');

    // Show quick primary & alt Talent pills + hero variant toggle.
    const talentSlots: AbilitySlot[] = ABILITY_SLOTS.filter((slot) => formsOf(picked, slot).length > 1).slice(0, 3);
    const pills = talentSlots
      .flatMap((slot) => {
        const carried = this.builds.carried(picked, slot, 'skirmish');
        return formsOf(picked, slot).map((form) => {
          const unlocked = this.builds.has(picked, form);
          return `<button type="button" class="cl-pill${form === carried ? ' on' : ''}" data-cl-slot="${slot}" data-cl-form="${form}" ${!unlocked ? 'disabled' : ''}>${esc(formText(picked, form).name)}</button>`;
        });
      })
      .join('');

    this.talentEl.innerHTML = `
      <div class="cl-talent-top">
        <strong>${esc(heroName(picked, body))} · ${ROLE_LABELS[HERO_DATA[picked].role]} Talents</strong>
        <div class="cs-bodies">
          <button type="button" class="cs-body-btn${body === 'female' ? ' on' : ''}" data-cl-body="female">${esc(HERO_NAMES[picked].female.split(' ')[0]!)}</button>
          <button type="button" class="cs-body-btn${body === 'male' ? ' on' : ''}" data-cl-body="male">${esc(HERO_NAMES[picked].male.split(' ')[0]!)}</button>
        </div>
      </div>
      <div class="cl-talent-pills">${pills || '<span style="color:var(--parchment-dim);font-size:12px">Standard Realm Loadout equipped</span>'}</div>`;
  }
}
