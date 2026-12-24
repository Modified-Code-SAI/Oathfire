// Fast In-Spawn Champion & Talent Swap overlay (Key H).
// Lets players switch Champions, body variant, and Ability Talents cleanly in Bot Matches, Online Rooms, or Practice Yard.

import './championOverlay.css';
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
import { ROLE_MARKS, facePicture } from './icons';
import type { Mode } from '../settings';
import { esc } from '../text';

const ROLE_ORDER: readonly Role[] = ['bulwark', 'striker', 'prowler', 'mender'];
const ROLE_LABELS: Readonly<Record<Role, string>> = {
  bulwark: 'Frontline',
  striker: 'Damage',
  prowler: 'Flank',
  mender: 'Support',
};
const SLOT_LABELS: Readonly<Record<AbilitySlot, string>> = {
  primary: 'Weapon',
  alt: 'Alt-Fire',
  q: 'Ability Q',
  f: 'Movement F',
  ult: 'Ultimate E',
};

const roleSvg = (role: Role): string => `<svg viewBox="0 0 48 48" aria-hidden="true">${ROLE_MARKS[role]}</svg>`;

export interface ChampionOverlayCallbacks {
  onSwap(hero: HeroId, body: Body): void;
  onClose(): void;
}

export class ChampionOverlay {
  readonly el: HTMLDivElement;
  private open_ = false;
  private pickedHero: HeroId = 'pyromancer';
  private pickedBody: Body = 'female';
  private mode: Mode = 'skirmish';
  private inSpawn = true;
  private readonly rolesEl: HTMLElement;
  private readonly talentsEl: HTMLElement;
  private readonly confirmBtn: HTMLButtonElement;
  private readonly onKeyBound: (ev: KeyboardEvent) => void;

  constructor(
    root: HTMLElement,
    private readonly builds: Builds,
    private readonly callbacks: ChampionOverlayCallbacks,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'champ-swap hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Swap Champion');
    this.el.innerHTML = `
      <div class="cs-frame">
        <div class="cs-head">
          <h2>Swap Champion &amp; Talents</h2>
          <button type="button" class="cs-cancel cs-top-close">Close [H]</button>
        </div>
        <div class="cs-roles"></div>
        <div class="cs-talents"></div>
        <div class="cs-actions">
          <button type="button" class="cs-cancel cs-bot-cancel">Cancel</button>
          <button type="button" class="cs-confirm">Swap Champion</button>
        </div>
      </div>`;
    root.appendChild(this.el);

    this.rolesEl = this.el.querySelector('.cs-roles')!;
    this.talentsEl = this.el.querySelector('.cs-talents')!;
    this.confirmBtn = this.el.querySelector<HTMLButtonElement>('.cs-confirm')!;

    this.el.addEventListener('click', (ev) => {
      if (ev.target === this.el) {
        this.close();
        return;
      }
      const target = ev.target as Element;
      if (target.closest('.cs-cancel')) {
        this.close();
        return;
      }
      const heroBtn = target.closest<HTMLButtonElement>('[data-swap-hero]');
      if (heroBtn) {
        this.pickedHero = heroBtn.dataset.swapHero as HeroId;
        this.render();
        return;
      }
      const bodyBtn = target.closest<HTMLButtonElement>('[data-swap-body]');
      if (bodyBtn) {
        this.pickedBody = bodyBtn.dataset.swapBody === 'male' ? 'male' : 'female';
        this.render();
        return;
      }
      const formBtn = target.closest<HTMLButtonElement>('[data-swap-form]');
      if (formBtn && !formBtn.disabled) {
        const slot = formBtn.dataset.swapSlot as AbilitySlot;
        const form = formBtn.dataset.swapForm!;
        this.builds.choose(this.pickedHero, slot, form);
        this.render();
        return;
      }
      if (target.closest('.cs-confirm')) {
        const h = this.pickedHero;
        const b = this.pickedBody;
        this.open_ = false;
        this.el.classList.add('hidden');
        this.callbacks.onSwap(h, b);
      }
    });

    this.onKeyBound = (ev: KeyboardEvent) => {
      if (!this.open_ || ev.repeat) return;
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
      } else if (ev.code === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        this.confirmBtn.click();
      }
    };
    window.addEventListener('keydown', this.onKeyBound, true);
  }

  get isOpen(): boolean {
    return this.open_;
  }

  open(currentHero: HeroId, currentBody: Body, mode: Mode, inSpawn: boolean): void {
    this.pickedHero = currentHero;
    this.pickedBody = currentBody;
    this.mode = mode;
    this.inSpawn = inSpawn;
    this.open_ = true;
    this.el.classList.remove('hidden');
    this.render();
  }

  close(): void {
    if (!this.open_) return;
    this.open_ = false;
    this.el.classList.add('hidden');
    this.callbacks.onClose();
  }

  private render(): void {
    this.rolesEl.innerHTML = ROLE_ORDER.map((role) => {
      const heroes = HERO_IDS.filter((id) => HERO_DATA[id].role === role);
      const cards = heroes
        .map((id) => {
          const data = HERO_DATA[id];
          const on = id === this.pickedHero;
          return `<button type="button" class="cs-hero-btn${on ? ' on' : ''}" data-swap-hero="${id}">
            <img alt="" draggable="false" src="${facePicture(id, this.pickedBody)}">
            <div><b>${esc(data.archetype)}</b><span>${esc(heroName(id, this.pickedBody))}</span></div>
          </button>`;
        })
        .join('');
      return `<div class="cs-role-col" data-role="${role}">
        <div class="cs-role-title">${roleSvg(role)}<span>${ROLE_LABELS[role]}</span></div>
        ${cards}
      </div>`;
    }).join('');

    const h = this.pickedHero;
    const formsMode: Mode = this.mode === 'practice' ? 'practice' : 'skirmish';
    const slotsHtml = ABILITY_SLOTS.map((slot) => {
      const forms = formsOf(h, slot);
      const carried = this.builds.carried(h, slot, formsMode);
      const btns = forms
        .map((f) => {
          const unlocked = this.mode === 'practice' || this.builds.has(h, f);
          const on = f === carried;
          return `<button type="button" class="cs-form-btn${on ? ' on' : ''}" data-swap-slot="${slot}" data-swap-form="${f}" ${!unlocked ? 'disabled' : ''}>${esc(formText(h, f).name)}</button>`;
        })
        .join('');
      return `<div class="cs-slot"><span class="cs-slot-label">${SLOT_LABELS[slot]}</span>${btns}</div>`;
    }).join('');

    this.talentsEl.innerHTML = `
      <div class="cs-talents-head">
        <strong>${esc(HERO_DATA[h].archetype)} · ${esc(heroName(h, this.pickedBody))}</strong>
        <div class="cs-bodies">
          <button type="button" class="cs-body-btn${this.pickedBody === 'female' ? ' on' : ''}" data-swap-body="female">${esc(HERO_NAMES[h].female.split(' ')[0]!)}</button>
          <button type="button" class="cs-body-btn${this.pickedBody === 'male' ? ' on' : ''}" data-swap-body="male">${esc(HERO_NAMES[h].male.split(' ')[0]!)}</button>
        </div>
      </div>
      <div class="cs-talent-row">${slotsHtml}</div>`;

    this.confirmBtn.textContent = this.inSpawn ? 'Swap Champion Now' : 'Queue Swap at Next Spawn';
  }
}
