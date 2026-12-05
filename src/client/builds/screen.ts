// The part of the menu where a player makes a hero their own. It draws the list of the hero's five
// abilities, with every form a button can take set side by side: the one carried is ringed, the ones
// still to be earned are greyed and locked. Under the list a strip says how far off the next form is,
// and what the form under the pointer does.
//
// It keeps the player's choices in the store. Whoever shows it gives it the place for the list, the
// pictures and the keys' names, and is told when a choice changes.

import './screen.css';
import { ABILITY_SLOTS, type AbilitySlot, type HeroId, formText, formsOf } from '../../sim/data';
import type { Mode } from '../settings';
import { type Builds, EARNING, type Earned } from './store';

const LOCK =
  '<svg class="b-lock" viewBox="0 0 20 20" aria-hidden="true"><path d="M6.2 9V6.6a3.8 3.8 0 0 1 7.6 0V9" fill="none" stroke="#140e0a" stroke-width="4.2" stroke-linecap="round"/><path d="M6.2 9V6.6a3.8 3.8 0 0 1 7.6 0V9" fill="none" stroke="#d9b45a" stroke-width="1.9" stroke-linecap="round"/><rect x="3.6" y="8.6" width="12.8" height="9" rx="1.8" fill="#d9b45a" stroke="#140e0a" stroke-width="1.2"/><circle cx="10" cy="13" r="1.5" fill="#140e0a"/></svg>';

export interface BuildScreenHost {
  /** Where the list of abilities is drawn. */
  list: HTMLElement;
  /** The picture of a form, by the name the book of numbers gives it. */
  picture(form: string): string;
  /** How the key for a button is written, as markup. */
  key(slot: AbilitySlot): string;
  /** The player changed what a hero carries, or earned something. */
  onChange(): void;
  /** The ability the player is looking at changed: the one under the pointer, in the form pointed at or carried. */
  onLook?(slot: AbilitySlot, form: string): void;
}

export class BuildScreen {
  /** The strip that goes under the list. */
  readonly el: HTMLDivElement;
  private readonly list: HTMLElement;
  private hero: HeroId = 'pyromancer';
  private name = '';
  private mode: Mode = 'skirmish';
  /** The form the note is about while nothing is under the pointer: the last one clicked. */
  private looking = '';
  /** What the last match was worth, shown beside the bar until the hero changes. */
  private gained = 0;
  /** The button whose ability was pointed at last, and the form pointed at on it, if any. */
  private row: { slot: AbilitySlot; form: string } = { slot: 'primary', form: '' };

  constructor(
    private readonly builds: Builds,
    private readonly host: BuildScreenHost,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'builds';
    this.list = host.list;
    this.list.classList.add('b-rows');
    const formAt = (event: Event): HTMLElement | null => (event.target as HTMLElement).closest<HTMLElement>('.b-form');

    this.el.addEventListener('click', (event) => {
      const unlock = (event.target as HTMLElement).closest<HTMLElement>('[data-unlock]');
      if (!unlock || !this.builds.unlock(this.hero, unlock.dataset.unlock!)) return;
      this.gained = 0;
      this.host.onChange();
    });
    this.list.addEventListener('click', (event) => {
      const tile = formAt(event);
      if (!tile) return;
      const form = tile.dataset.form!;
      // A form not yet earned can be carried only into the practice yard. Anywhere else a click is a closer look.
      if (this.builds.has(this.hero, form) || this.mode === 'practice') this.builds.choose(this.hero, tile.dataset.slot as AbilitySlot, form);
      this.looking = form;
      this.host.onChange();
    });
    const look = (event: Event): void => {
      const tile = formAt(event);
      if (tile) this.note(tile.dataset.form!);
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
      if (row) this.lookAt(row.dataset.row as AbilitySlot, tile?.dataset.form ?? '');
    };
    this.list.addEventListener('pointerover', look);
    this.list.addEventListener('focusin', look);
    this.list.addEventListener('pointerleave', () => this.note(this.looking));
    // A form whose picture has not been painted yet borrows its button's standard one.
    this.list.addEventListener(
      'error',
      (event) => {
        const image = event.target;
        if (!(image instanceof HTMLImageElement) || !image.dataset.spare) return;
        image.src = image.dataset.spare;
        delete image.dataset.spare;
      },
      true,
    );
  }

  /**
   * Shows a hero's forms, and which of them would be carried into this kind of play.
   * @param name what to call the hero in the heading.
   */
  show(hero: HeroId, name: string, mode: Mode): void {
    if (hero !== this.hero) {
      this.looking = '';
      this.gained = 0;
      this.row = { slot: 'primary', form: '' };
    }
    this.hero = hero;
    this.name = name;
    this.mode = mode;
    this.render();
  }

  /** Says what the match just played was worth toward the next form. */
  earned(earned: Earned): void {
    this.gained = earned.points;
    this.render();
  }

  /** Draws the list again, as when the keys it names have changed. */
  refresh(): void {
    this.render();
  }

  private render(): void {
    const { builds, hero, mode } = this;
    const many = builds.hasForms(hero);
    this.list.innerHTML = ABILITY_SLOTS.map((slot) => {
      const forms = formsOf(hero, slot);
      const carried = builds.carried(hero, slot, mode);
      const tiles = forms
        .map((form, i) => {
          const locked = !builds.has(hero, form);
          const classes = ['b-form', form === carried ? 'on' : '', locked ? 'locked' : '', form === this.looking ? 'look' : ''].filter(Boolean).join(' ');
          const label = `${formText(hero, form).name}${locked ? ', not earned yet' : ''}`;
          const spare = i > 0 ? ` data-spare="${this.host.picture(forms[0]!)}"` : '';
          const image = `<img src="${this.host.picture(form)}"${spare} alt="" draggable="false">`;
          // A button with only one form has nothing to choose, so its picture is only a picture.
          if (forms.length === 1) return `<span class="b-form on only">${image}</span>`;
          return `<button type="button" class="${classes}" data-slot="${slot}" data-form="${form}" aria-label="${label}" aria-pressed="${form === carried}">${image}${locked ? LOCK : ''}</button>`;
        })
        .join('');
      const text = formText(hero, carried);
      const shown = slot === this.row.slot ? ' clip' : '';
      return `<div class="b-forms" data-row="${slot}">${tiles}</div><span class="k${shown}" data-row="${slot}">${this.host.key(slot)}</span><span data-row="${slot}"><b>${text.name}</b> <span class="d">${text.blurb}</span></span>`;
    }).join('');
    this.lookAt(this.row.slot, this.row.form);
    if (!many) {
      this.el.innerHTML = `<p class="b-none">Other forms for ${this.name}'s abilities are still being made.</p>`;
      return;
    }
    this.el.innerHTML = `<div class="b-head"><h3>Make ${this.name} yours</h3><div class="b-earn">${this.earnLine()}</div></div><p class="b-note"></p>`;
    this.note(this.looking);
  }

  /**
   * Marks the button whose ability is being looked at, and tells whoever shows its clip. A form pointed at is the
   * one shown; pointing at the rest of the row shows the form carried.
   */
  private lookAt(slot: AbilitySlot, form: string): void {
    if (slot !== this.row.slot) {
      for (const key of this.list.querySelectorAll<HTMLElement>('.k[data-row]')) key.classList.toggle('clip', key.dataset.row === slot);
    }
    this.row = { slot, form };
    this.host.onLook?.(slot, form || this.builds.carried(this.hero, slot, this.mode));
  }

  /** How near the next form is, or that one is waiting to be chosen. */
  private earnLine(): string {
    const { builds, hero } = this;
    if (builds.open) return 'Every form is open for this visit';
    if (builds.locked(hero).length === 0) return 'Every form earned';
    const picks = builds.picks(hero);
    if (picks > 0) return `<b class="b-new">New form earned</b>${picks > 1 ? ` <span>${picks} to choose</span>` : ''}`;
    const plus = this.gained > 0 ? ` <em>+${this.gained}</em>` : '';
    return `<span>Next form</span><span class="b-bar"><i style="transform:scaleX(${builds.progress(hero).toFixed(3)})"></i></span><span>${builds.points(hero)} / ${EARNING.cost}${plus}</span>`;
  }

  /** The line under the forms: what one of them does, or how any of this works. */
  private note(form: string): void {
    const el = this.el.querySelector('.b-note');
    if (!el) return;
    const { builds, hero } = this;
    const picks = builds.picks(hero);
    if (!form) {
      if (picks > 0) el.innerHTML = `<em>You have earned a new form.</em> Click a locked one to read it, then unlock the one you want.`;
      else if (builds.locked(hero).length > 0) el.textContent = `Each button has more than one form. Click one to carry it: all are equally strong and play differently. Locked forms are earned by playing matches as ${this.name}, and any of them can be tried in the practice yard.`;
      else el.textContent = 'Each button has more than one form. Click one to carry it: all are equally strong and play differently.';
      return;
    }
    const text = formText(hero, form);
    let more = '';
    if (!builds.has(hero, form)) {
      if (picks > 0) more = ` <button type="button" class="b-unlock" data-unlock="${form}">Unlock ${text.name}</button>`;
      else if (this.mode === 'practice') more = ' <em>Not earned yet. You can try it here in the practice yard.</em>';
      else more = ' <em>Not earned yet. You can try it in the practice yard.</em>';
    }
    el.innerHTML = `<b>${text.name}</b> ${text.blurb}${more}`;
  }
}
