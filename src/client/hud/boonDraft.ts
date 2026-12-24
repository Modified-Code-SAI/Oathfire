// Crisp 3-card translucent gold/obsidian Oath Boon Draft modal overlay.
//
// Supports keyboard 1 / 2 / 3 (and ArrowLeft/Right + Enter), click/tap, and gamepad D-pad/stick + A pick.
// Displays crisp inline SVG icon glyph, Cinzel boon title, and concise 1-line mechanical effect.

import './boonDraft.css';
import { esc } from '../text';

export type BoonGlyphKind =
  | 'flame'
  | 'shield'
  | 'blade'
  | 'echo'
  | 'boot'
  | 'crown'
  | 'storm'
  | 'fang'
  | 'wind'
  | 'sun'
  | 'anvil'
  | 'oath';

export interface BoonCard {
  id: string;
  /** Display title (or `name` if passed directly from sim BoonDef). */
  title?: string;
  name?: string;
  /** Concise 1-line mechanical effect (or `description` / `blurb` fallback). */
  effect?: string;
  description?: string;
  blurb?: string;
  /** Glyph key or BoonId. */
  icon?: BoonGlyphKind | string;
  accent?: string;
  tag?: string;
  /** Optional scannable numeric stat badges (auto-populated for all 12 Oath Boons). */
  stats?: readonly string[];
  /** Optional buildcraft synergy highlight (e.g. matching active Sacred Relic Order). */
  synergy?: { readonly label: string; readonly accent: string };
}

export interface NormalizedBoonCard {
  id: string;
  title: string;
  effect: string;
  glyph: BoonGlyphKind;
  accent: string;
  tag: string;
  stats: readonly string[];
  synergy?: { readonly label: string; readonly accent: string };
}

export interface BoonDraftGamepadInput {
  left?: boolean;
  right?: boolean;
  confirm?: boolean;
}

export interface BoonDraftOpenOptions {
  heading?: string;
  kicker?: string;
  subtitle?: string;
  /** Optional countdown seconds before automatically confirming the highlighted card. */
  timeoutSec?: number;
}

const BOON_ID_DEFAULTS: Readonly<Record<string, { glyph: BoonGlyphKind; accent: string; tag: string; stats: readonly string[] }>> = {
  pyreHaste: { glyph: 'flame', accent: '#ff8a3a', tag: 'HASTE', stats: ['+18% Haste', '+6% DMG'] },
  aegisWard: { glyph: 'shield', accent: '#7fd8ff', tag: 'WARD', stats: ['+450 HP', '+220 Barrier'] },
  sunderStrike: { glyph: 'anvil', accent: '#ffd36e', tag: 'STAGGER', stats: ['+12% DMG', '+25% Stagger'] },
  cinderEcho: { glyph: 'echo', accent: '#ff9d42', tag: 'COMBO', stats: ['+20% CD Refund', '+8% DMG'] },
  ironStep: { glyph: 'boot', accent: '#c9d4e4', tag: 'OATHSTEP', stats: ['+350 Barrier', '+8% Speed'] },
  executionersVow: { glyph: 'blade', accent: '#ff6e54', tag: 'EXECUTE', stats: ['+20% DMG', '+10% Stagger'] },
  stormConduit: { glyph: 'storm', accent: '#78b8ff', tag: 'STORM', stats: ['+14% Haste', '+15% Refund', '+5% Speed'] },
  vowLeech: { glyph: 'fang', accent: '#7ce892', tag: 'LEECH', stats: ['+12% Leech', '+250 HP'] },
  galeStride: { glyph: 'wind', accent: '#9ae6d4', tag: 'SPEED', stats: ['+16% Speed', '+10% Haste'] },
  radiantAegis: { glyph: 'sun', accent: '#ffe6a3', tag: 'RADIANCE', stats: ['+350 HP', '+260 Barrier', '+5% Leech'] },
  ashbreaker: { glyph: 'crown', accent: '#ffcf7a', tag: 'BOSS', stats: ['+35% Stagger', '+12% Refund', '+5% DMG'] },
  oathsurge: { glyph: 'oath', accent: '#ffb84d', tag: 'OATH', stats: ['+10% DMG', '+12% Stagger', '+12% Haste', '+6% Leech'] },
};

/** Crisp inline SVG glyphs for all 12 Oath Boons (zero external assets). */
export const BOON_GLYPHS: Readonly<Record<BoonGlyphKind, string>> = {
  flame:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3c3.4 6.2 10 10.2 9.4 17.6C25 26 21 29 16 29S7 26 6.6 20.6C6.1 14.8 10.8 12.6 12.2 8c1.5 2.7 2.5 4.8 2.8 7 1.8-3.4 2.2-8 1-12z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  shield:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l11 4v9c0 6.8-4.5 11.2-11 13.5C9.5 27.2 5 22.8 5 16V7z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 7.5v17M9.5 13h13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  blade:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M25 5L11 19l-4 8 8-4L29 9z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 15l7 7" stroke="#ffe6a3" stroke-width="2.4" stroke-linecap="round"/></svg>',
  echo:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="4" fill="currentColor"/><circle cx="16" cy="16" r="8.5" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3"/><circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.72"/></svg>',
  boot:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M11 6h7v10l7 3v5H8V18l3-3z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 11h5M3 15h4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  crown:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 23L6.5 9l6 6L16 6l3.5 9 6-6L28 23z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/><rect x="5" y="24" width="22" height="3" rx="1" fill="currentColor"/></svg>',
  storm:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M18 3L7 17h8l-2 12 12-15h-8z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  fang:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 6c0 9 3 16 8 21 5-5 8-12 8-21-3.2 4.5-6 6-8 6s-4.8-1.5-8-6z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  wind:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 12h16a4 4 0 1 0-4-4M4 18h20a3.5 3.5 0 1 1-3.5 3.5M6 24h9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>',
  sun:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="6" fill="currentColor"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M6.8 6.8l2.8 2.8M22.4 22.4l2.8 2.8M25.2 6.8l-2.8 2.8M9.6 22.4l-2.8 2.8" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/></svg>',
  anvil:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10h22v4c-2.5 2-4.5 2.5-6 3l2 7H9l2-7c-2.5-.8-4.5-2.2-6-4z" fill="currentColor" stroke="#140e0a" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  oath:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,3 27,16 16,29 5,16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/><polygon points="16,9 21.5,16 16,23 10.5,16" fill="currentColor"/></svg>',
};

const isGlyphKind = (v: string | undefined): v is BoonGlyphKind =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(BOON_GLYPHS, v);

/** Resolves an inline SVG glyph string for a boon ID or explicit icon kind. */
export const boonGlyphSvg = (idOrIcon: string): string => {
  if (isGlyphKind(idOrIcon)) return BOON_GLYPHS[idOrIcon];
  const mapped = BOON_ID_DEFAULTS[idOrIcon]?.glyph;
  return BOON_GLYPHS[mapped ?? 'oath'];
};

/** Normalizes up to 3 boon choices into concise display cards for the draft modal. */
export const normalizeDraftChoices = (choices: readonly BoonCard[]): NormalizedBoonCard[] =>
  choices.slice(0, 3).map((c) => {
    const preset = BOON_ID_DEFAULTS[c.id];
    const glyph: BoonGlyphKind = isGlyphKind(c.icon) ? c.icon : (preset?.glyph ?? 'oath');
    return {
      id: c.id,
      title: (c.title ?? c.name ?? c.id).trim(),
      effect: (c.effect ?? c.description ?? c.blurb ?? '').trim(),
      glyph,
      accent: c.accent ?? preset?.accent ?? '#ffe6a3',
      tag: (c.tag ?? preset?.tag ?? 'BOON').toUpperCase(),
      stats: c.stats ?? preset?.stats ?? [],
      synergy: c.synergy,
    };
  });

/**
 * Translucent gold/obsidian 3-card Oath Boon Draft modal.
 * Accepts keyboard `1`/`2`/`3`, click/tap, or gamepad navigation via `stepGamepad()`.
 */
export class BoonDraftView {
  readonly dialog: HTMLDialogElement;
  private readonly kickerEl: HTMLSpanElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly timerWrap: HTMLDivElement;
  private readonly timerBar: HTMLElement;
  private readonly cardsEl: HTMLDivElement;

  private cards: NormalizedBoonCard[] = [];
  private cardButtons: HTMLButtonElement[] = [];
  private selectedIdx = 0;
  private onPick: ((boonId: string, index: number) => void) | null = null;
  private timeoutTotal = 0;
  private timeoutLeft = 0;
  private readonly keyHandler: (e: KeyboardEvent) => void;

  constructor(parent: HTMLElement) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'boon-draft';
    this.dialog.setAttribute('aria-labelledby', 'boon-draft-title');
    this.dialog.setAttribute('closedby', 'none');

    const head = document.createElement('header');
    head.className = 'boon-head';

    this.kickerEl = document.createElement('span');
    this.kickerEl.className = 'boon-kicker';
    this.kickerEl.textContent = 'OATH DAIS';

    this.titleEl = document.createElement('h1');
    this.titleEl.id = 'boon-draft-title';
    this.titleEl.textContent = 'CHOOSE AN OATH BOON';

    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'boon-subtitle hidden';

    this.timerWrap = document.createElement('div');
    this.timerWrap.className = 'boon-timer hidden';
    this.timerBar = document.createElement('i');
    this.timerWrap.appendChild(this.timerBar);

    head.append(this.kickerEl, this.titleEl, this.subtitleEl, this.timerWrap);

    this.cardsEl = document.createElement('div');
    this.cardsEl.className = 'boon-cards';

    const foot = document.createElement('div');
    foot.className = 'boon-foot';
    foot.textContent = 'PRESS 1 · 2 · 3 OR CLICK TO CLAIM';

    this.dialog.append(head, this.cardsEl, foot);
    parent.appendChild(this.dialog);

    // Prevent accidental Escape dismissal while a mandatory boon pick is active.
    this.dialog.addEventListener('cancel', (e) => {
      if (this.cards.length > 0 && this.onPick) e.preventDefault();
    });

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.isOpen || this.cards.length === 0) return;
      const digit =
        e.key === '1' || e.code === 'Digit1' || e.code === 'Numpad1'
          ? 0
          : e.key === '2' || e.code === 'Digit2' || e.code === 'Numpad2'
            ? 1
            : e.key === '3' || e.code === 'Digit3' || e.code === 'Numpad3'
              ? 2
              : -1;
      if (digit >= 0 && digit < this.cards.length) {
        e.preventDefault();
        e.stopPropagation();
        this.pick(digit);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.highlight((this.selectedIdx - 1 + this.cards.length) % this.cards.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.highlight((this.selectedIdx + 1) % this.cards.length);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.pick(this.selectedIdx);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.keyHandler, { capture: true });
    }
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  get highlightedIndex(): number {
    return this.selectedIdx;
  }

  /** Opens the 3-card Oath Boon Draft modal with the provided choices. */
  open(
    choices: readonly BoonCard[],
    onPick: (boonId: string, index: number) => void,
    options: BoonDraftOpenOptions = {},
  ): void {
    this.cards = normalizeDraftChoices(choices);
    if (this.cards.length === 0) return;
    this.onPick = onPick;
    this.selectedIdx = Math.min(1, this.cards.length - 1);

    this.kickerEl.textContent = (options.kicker ?? 'OATH DAIS').toUpperCase();
    this.titleEl.textContent = (options.heading ?? 'CHOOSE AN OATH BOON').toUpperCase();
    if (options.subtitle) {
      this.subtitleEl.textContent = options.subtitle;
      this.subtitleEl.classList.remove('hidden');
    } else {
      this.subtitleEl.textContent = '';
      this.subtitleEl.classList.add('hidden');
    }

    const timeout = options.timeoutSec ?? 0;
    this.timeoutTotal = timeout > 0 ? timeout : 0;
    this.timeoutLeft = this.timeoutTotal;
    this.timerWrap.classList.toggle('hidden', this.timeoutTotal <= 0);
    this.timerBar.style.transform = 'scaleX(1)';

    this.cardsEl.innerHTML = '';
    this.cardButtons = this.cards.map((card, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `boon-card${card.synergy ? ' has-synergy' : ''}`;
      btn.style.setProperty('--boon-accent', card.accent);
      btn.style.setProperty('--bi', String(i));
      if (card.synergy) btn.style.setProperty('--syn-accent', card.synergy.accent);
      btn.setAttribute('aria-label', `${card.title}: ${card.effect}. Press ${i + 1} to select.`);
      const statsHtml =
        card.stats.length > 0
          ? `<span class="boon-stats">${card.stats.map((s) => `<i class="boon-stat-chip">${esc(s)}</i>`).join('')}</span>`
          : '';
      const synHtml = card.synergy
        ? `<span class="boon-synergy">&#9733; ${esc(card.synergy.label)}</span>`
        : '';
      btn.innerHTML =
        `<span class="boon-key" aria-hidden="true">${i + 1}</span>` +
        `<span class="boon-tag" aria-hidden="true">${esc(card.tag)}</span>` +
        `<span class="boon-glyph">${BOON_GLYPHS[card.glyph]}</span>` +
        `<span class="boon-title">${esc(card.title)}</span>` +
        synHtml +
        statsHtml +
        `<span class="boon-effect">${esc(card.effect)}</span>`;
      btn.addEventListener('mouseenter', () => this.highlight(i, false));
      btn.addEventListener('click', () => this.pick(i));
      this.cardsEl.appendChild(btn);
      return btn;
    });

    if (!this.dialog.open) {
      if (typeof this.dialog.showModal === 'function') {
        try {
          this.dialog.showModal();
        } catch {
          this.dialog.setAttribute('open', '');
        }
      } else {
        this.dialog.setAttribute('open', '');
      }
    }
    this.highlight(this.selectedIdx, true);
  }

  /** Moves the active highlight (keyboard or gamepad) to card `index`. */
  highlight(index: number, focus = true): void {
    if (this.cards.length === 0) return;
    this.selectedIdx = Math.max(0, Math.min(this.cards.length - 1, index));
    this.cardButtons.forEach((btn, i) => {
      const on = i === this.selectedIdx;
      btn.classList.toggle('selected', on);
      if (on && focus) btn.focus();
    });
  }

  /** Advances gamepad D-pad/stick & confirm button inputs during the draft. */
  stepGamepad(input: BoonDraftGamepadInput): void {
    if (!this.isOpen || this.cards.length === 0) return;
    if (input.left) this.highlight((this.selectedIdx - 1 + this.cards.length) % this.cards.length);
    else if (input.right) this.highlight((this.selectedIdx + 1) % this.cards.length);
    if (input.confirm) this.pick(this.selectedIdx);
  }

  /** Advances optional auto-pick timer by `dt` seconds. */
  update(dt: number): void {
    if (!this.isOpen || this.timeoutTotal <= 0) return;
    this.timeoutLeft = Math.max(0, this.timeoutLeft - Math.max(0, dt));
    this.timerBar.style.transform = `scaleX(${(this.timeoutLeft / this.timeoutTotal).toFixed(4)})`;
    if (this.timeoutLeft <= 0) this.pick(this.selectedIdx);
  }

  /** Confirms card `index` and closes the draft modal cleanly. */
  pick(index: number): boolean {
    const card = this.cards[index];
    const cb = this.onPick;
    if (!card || !cb) return false;
    this.close();
    cb(card.id, index);
    return true;
  }

  close(): void {
    this.onPick = null;
    this.cards = [];
    this.timeoutTotal = 0;
    this.timeoutLeft = 0;
    if (this.dialog.open) {
      if (typeof this.dialog.close === 'function') this.dialog.close();
      else this.dialog.removeAttribute('open');
    }
  }

  dispose(): void {
    this.close();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.keyHandler, { capture: true });
    }
    this.dialog.remove();
  }
}
