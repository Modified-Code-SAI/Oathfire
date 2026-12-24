// Paladins-inspired In-Spawn Tactical Item Store overlay (Key I).
// Custom 24x24 currentColor geometric SVGs (zero OS emojis), 4 categories x 2 items, Tier I-III.

import './itemStoreUi.css';
import {
  ITEMS,
  ITEM_CATEGORIES,
  ITEM_CATEGORY_META,
  ITEM_IDS,
  ITEM_STORE,
  type ItemCategory,
  type ItemId,
  type ItemLevels,
  nextItemCost,
  ownedItemCount,
} from '../../sim/itemStore';

export const CREDIT_COIN_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="12 2 20 7 20 17 12 22 4 17 4 7"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/></svg>';

export const ITEM_CATEGORY_SVG: Readonly<Record<ItemCategory, string>> = {
  defense:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3L19 6v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/></svg>',
  utility:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
  healing:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 4v16M4 12h16" stroke-linecap="round"/></svg>',
  offense:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 5L5 19M14 5h5v5M5 14v5h5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export const ITEM_ICON_SVG: Readonly<Record<ItemId, string>> = {
  aegisPlate:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3L20 6.5V12c0 4.8-3.4 8-8 9.5C7.4 20 4 16.8 4 12V6.5L12 3z"/><path d="M12 7v10M8 11h8"/></svg>',
  steadfastWard:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="12 2 21 12 12 22 3 12"/><circle cx="12" cy="12" r="3.5"/></svg>',
  windstrider:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 16h11a3 3 0 1 0-2.6-4.5M3 11h14a2.5 2.5 0 1 0-2.2-3.7M6 20h9" stroke-linecap="round"/></svg>',
  hourglass:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 3h12M6 21h12M7 3v4l5 5-5 5v4M17 3v4l-5 5 5 5v4"/></svg>',
  siphon:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3c4 5 7 8 7 12a7 7 0 1 1-14 0c0-4 3-7 7-12z"/><path d="M12 11v6M9 14h6" stroke-linecap="round"/></svg>',
  vanguardSurge:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.6 7.1 19.2 8 13.7 4 9.8l5.5-.8L12 4z"/></svg>',
  siegebreaker:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3L19 7v5l-7 9-7-9V7l7-4z"/><path d="M9 10l6 6M15 10l-6 6"/></svg>',
  oathbreaker:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v4M12 16v4M4 12h4M16 12h4M8.5 8.5l7 7"/></svg>',
};

export const CATEGORY_COLORS: Readonly<Record<ItemCategory, string>> = {
  defense: '#4ca6ff',
  utility: '#3ad6c4',
  healing: '#3ed69a',
  offense: '#f06449',
};

export interface ItemStoreState {
  credits: number;
  items: ItemLevels | undefined;
  inSpawn: boolean;
}

export interface ItemStoreCallbacks {
  onBuy(item: ItemId): void;
  onClose(): void;
}

export class ItemStoreUi {
  readonly el: HTMLDivElement;
  private open_ = false;
  private lastGridSig = '';
  private state: ItemStoreState = { credits: 0, items: undefined, inSpawn: true };
  private readonly creditsEl: HTMLElement;
  private readonly slotsEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly gridEl: HTMLElement;
  private readonly onKeyBound: (ev: KeyboardEvent) => void;

  constructor(
    root: HTMLElement,
    private readonly callbacks: ItemStoreCallbacks,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'item-store hidden';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Tactical Item Store');
    this.el.innerHTML = `
      <div class="is-frame">
        <div class="is-head">
          <div class="is-title">
            <h2>Tactical Armory</h2>
            <span class="is-status"></span>
          </div>
          <div class="is-wallet">
            <span class="is-credits">${CREDIT_COIN_SVG}<b>0</b></span>
            <span class="is-slots">Slots <b>0/${ITEM_STORE.maxSlots}</b></span>
            <button type="button" class="is-close">Close [I]</button>
          </div>
        </div>
        <div class="is-grid"></div>
        <p class="is-note">
          <span>Press <b>1&ndash;8</b> or click an item to purchase / upgrade (Tier I&ndash;III). Max ${ITEM_STORE.maxSlots} items per match.</span>
          <span>Earn Credits from objectives, eliminations, assists, and role play.</span>
        </p>
      </div>`;
    root.appendChild(this.el);

    this.creditsEl = this.el.querySelector('.is-credits b')!;
    this.slotsEl = this.el.querySelector('.is-slots b')!;
    this.statusEl = this.el.querySelector('.is-status')!;
    this.gridEl = this.el.querySelector('.is-grid')!;

    this.el.querySelector('.is-close')!.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (ev) => {
      if (ev.target === this.el) this.close();
    });
    this.gridEl.addEventListener('click', (ev) => {
      const btn = (ev.target as Element | null)?.closest<HTMLButtonElement>('[data-item]');
      if (!btn || btn.disabled) return;
      this.callbacks.onBuy(btn.dataset.item as ItemId);
    });

    this.onKeyBound = (ev: KeyboardEvent) => {
      if (!this.open_ || ev.repeat) return;
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        return;
      }
      const m = /^Digit([1-8])$/.exec(ev.code);
      if (m) {
        const idx = Number(m[1]) - 1;
        const id = ITEM_IDS[idx];
        const cost = id ? nextItemCost(id, this.state.items) : null;
        if (id && this.state.inSpawn && cost !== null && this.state.credits >= cost) {
          ev.preventDefault();
          ev.stopPropagation();
          this.callbacks.onBuy(id);
        }
      }
    };
    window.addEventListener('keydown', this.onKeyBound, true);
  }

  get isOpen(): boolean {
    return this.open_;
  }

  open(state: ItemStoreState): void {
    this.open_ = true;
    this.lastGridSig = '';
    this.el.classList.remove('hidden');
    this.sync(state);
  }

  close(): void {
    if (!this.open_) return;
    this.open_ = false;
    this.lastGridSig = '';
    this.el.classList.add('hidden');
    this.callbacks.onClose();
  }

  sync(state: ItemStoreState): void {
    this.state = state;
    if (!this.open_) return;
    this.creditsEl.textContent = `${Math.floor(state.credits)} CR`;
    const slots = ownedItemCount(state.items);
    this.slotsEl.textContent = `${slots}/${ITEM_STORE.maxSlots}`;
    this.statusEl.textContent = state.inSpawn ? 'In Spawn · Ready to Buy' : 'Return to Spawn to Purchase';
    this.statusEl.classList.toggle('locked', !state.inSpawn);

    // Only rebuild button DOM when spawn eligibility, owned tiers, or affordability changes (never 60Hz thrash).
    const sig =
      `${state.inSpawn ? 1 : 0}|` +
      ITEM_IDS.map((id) => {
        const tier = state.items?.[id] ?? 0;
        const cost = nextItemCost(id, state.items);
        const canBuy = state.inSpawn && cost !== null && state.credits >= cost ? 1 : 0;
        return `${tier}${canBuy}`;
      }).join('');
    if (sig === this.lastGridSig) return;
    this.lastGridSig = sig;

    let keyIndex = 0;
    this.gridEl.innerHTML = ITEM_CATEGORIES.map((cat) => {
      const catItems = ITEM_IDS.filter((id) => ITEMS[id].category === cat);
      const cards = catItems
        .map((id) => {
          keyIndex++;
          const def = ITEMS[id];
          const tier = state.items?.[id] ?? 0;
          const nextCost = nextItemCost(id, state.items);
          const canBuy = state.inSpawn && nextCost !== null && state.credits >= nextCost;
          const maxed = tier >= ITEM_STORE.maxTier;
          const pips = [1, 2, 3].map((n) => `<i class="${tier >= n ? 'lit' : ''}"></i>`).join('');
          const desc =
            tier > 0 && !maxed
              ? `<b>${def.tierLabels[tier - 1]}</b> &rarr; <b>${def.tierLabels[tier]}</b> &middot; ${def.summary}`
              : tier > 0
                ? `<b>${def.tierLabels[tier - 1]}</b> &middot; ${def.summary}`
                : `<b>${def.tierLabels[0]}</b> &middot; ${def.summary}`;
          const costLabel = maxed ? 'MAXED' : nextCost === null ? 'SLOTS FULL' : `${nextCost} CR`;
          const cls = ['is-card', tier > 0 ? 'owned' : '', canBuy ? 'can-buy' : '', maxed ? 'maxed' : ''].filter(Boolean).join(' ');
          return `<button type="button" class="${cls}" data-item="${id}" ${!canBuy ? 'disabled' : ''}>
            <span class="is-hotkey">${keyIndex}</span>
            <div class="is-card-top">
              <span class="is-icon">${ITEM_ICON_SVG[id]}</span>
              <span class="is-name">${def.name}</span>
            </div>
            <p class="is-desc">${desc}</p>
            <div class="is-foot">
              <span class="is-pips">${pips}</span>
              <span class="is-cost">${costLabel}</span>
            </div>
          </button>`;
        })
        .join('');
      return `<div class="is-col" data-cat="${cat}">
        <div class="is-col-head">${ITEM_CATEGORY_SVG[cat]}<span>${ITEM_CATEGORY_META[cat].label}</span></div>
        ${cards}
      </div>`;
    }).join('');
  }
}
