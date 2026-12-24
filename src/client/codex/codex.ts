// Zero-interruption menu-only Codex drawer (`CodexView`).
//
// Uses native `<dialog>` for accessible modal drawer semantics (Esc dismissal, focus return,
// backdrop) with a 4-tab ARIA tablist (Factions, Heroes, Realms, The Ashen Crown), Cinzel
// display headings, Alegreya Sans body copy, and non-blocking Mastery / Raid Chronicle badges.

import './codex.css';
import { HERO_DEFAULT_BODY } from '../../sim/data';
import { facePicture } from '../hud/icons';
import { mapPicture } from '../menu/cards';
import { esc } from '../text';
import {
  CODEX_TABS,
  type CodexEntry,
  type CodexProgress,
  CodexStore,
  type CodexTabId,
  entriesForTab,
  entryById,
} from './lore';

export interface CodexViewOptions {
  store?: CodexStore;
  progress?: CodexProgress;
  onBadgeChange?: (totalUnread: number) => void;
  onClose?: () => void;
}

const CLOSE_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

/** Pure HTML renderer for a single Codex article (safe for unit tests and DOM updates). */
export const renderCodexArticleHtml = (entry: CodexEntry, chronicleUnlocked: boolean): string => {
  const accentStyle = entry.accent ? ` style="--item-accent:${esc(entry.accent)}"` : '';
  const metaHtml = entry.meta
    .map(
      (m) =>
        `<div class="codex-meta-cell"><dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd></div>`,
    )
    .join('');
  const paragraphs = entry.body.map((p) => `<p>${esc(p)}</p>`).join('');
  const sealState = chronicleUnlocked ? 'SEAL UNLOCKED' : 'CHRONICLE SEAL';
  const sealBody = chronicleUnlocked
    ? esc(entry.chronicle.text)
    : `Unlocks field note: ${esc(entry.chronicle.requirementLabel)}.`;

  const faceHtml = entry.heroId
    ? `<img class="codex-hero-face" src="${facePicture(entry.heroId, HERO_DEFAULT_BODY[entry.heroId])}" alt="" draggable="false">`
    : '';
  const bannerHtml = entry.realmId
    ? `<figure class="codex-realm-banner"><img src="${mapPicture(entry.realmId)}" alt="" draggable="false"></figure>`
    : '';

  return (
    `<article class="codex-article"${accentStyle}>` +
    bannerHtml +
    `<header class="codex-article-head${entry.heroId ? ' with-face' : ''}">` +
    faceHtml +
    `<div><span class="codex-article-sub">${esc(entry.subtitle)}</span>` +
    `<h2>${esc(entry.title)}</h2></div>` +
    `</header>` +
    `<p class="codex-lead">${esc(entry.summary)}</p>` +
    `<dl class="codex-meta">${metaHtml}</dl>` +
    `<div class="codex-copy">${paragraphs}</div>` +
    `<section class="codex-chronicle${chronicleUnlocked ? '' : ' locked'}">` +
    `<div class="codex-chronicle-head">` +
    `<h3>${esc(entry.chronicle.title)}</h3>` +
    `<span class="codex-chronicle-state">${sealState}</span>` +
    `</div>` +
    `<p>${sealBody}</p>` +
    `</section>` +
    `</article>`
  );
};

/**
 * Menu-only Oathfire Codex drawer. Opens over the menu with zero match interruption,
 * supports keyboard tabbing (ArrowLeft/ArrowRight/Home/End + Esc), light-dismiss backdrop,
 * and live Mastery / Raid clear badge updates.
 */
export class CodexView {
  readonly dialog: HTMLDialogElement;
  readonly store: CodexStore;
  private progress: CodexProgress;
  private readonly onBadgeChange?: (totalUnread: number) => void;
  private readonly onClose?: () => void;

  private activeTab: CodexTabId = 'factions';
  private readonly selectedByTab = new Map<CodexTabId, string>();
  private readonly tabButtons = new Map<CodexTabId, HTMLButtonElement>();
  private readonly tabBadges = new Map<CodexTabId, HTMLSpanElement>();
  private readonly panels = new Map<CodexTabId, HTMLDivElement>();
  private readonly lists = new Map<CodexTabId, HTMLDivElement>();
  private readonly readers = new Map<CodexTabId, HTMLDivElement>();
  private readonly sealsEl: HTMLSpanElement;
  private readonly markAllBtn: HTMLButtonElement;
  private readonly cleanups: Array<() => void> = [];

  constructor(parent: HTMLElement, options: CodexViewOptions = {}) {
    this.store = options.store ?? new CodexStore();
    this.progress = options.progress ?? {};
    this.onBadgeChange = options.onBadgeChange;
    this.onClose = options.onClose;

    for (const tab of CODEX_TABS) {
      const first = entriesForTab(tab.id)[0];
      if (first) this.selectedByTab.set(tab.id, first.id);
    }

    this.dialog = document.createElement('dialog');
    this.dialog.className = 'codex-drawer';
    this.dialog.setAttribute('aria-labelledby', 'codex-drawer-title');
    this.dialog.setAttribute('closedby', 'any');

    const head = document.createElement('header');
    head.className = 'codex-head';
    head.innerHTML =
      '<div class="codex-title-wrap">' +
      '<span class="codex-kicker">Oathfire Archive</span>' +
      '<h1 id="codex-drawer-title">The Codex</h1>' +
      '</div>';

    const headRight = document.createElement('div');
    headRight.className = 'codex-head-right';

    this.sealsEl = document.createElement('span');
    this.sealsEl.className = 'codex-seals';

    this.markAllBtn = document.createElement('button');
    this.markAllBtn.type = 'button';
    this.markAllBtn.className = 'codex-mark-all';
    this.markAllBtn.dataset.codexMarkAll = 'true';
    this.markAllBtn.textContent = 'Mark All Read';
    this.markAllBtn.addEventListener('click', () => {
      if (this.store.markAllRead(this.progress) > 0) {
        this.renderAll();
        this.onBadgeChange?.(this.unreadBadgeCount());
      }
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'codex-close';
    closeBtn.setAttribute('aria-label', 'Close Codex');
    closeBtn.innerHTML = CLOSE_SVG;
    closeBtn.addEventListener('click', () => this.close());

    headRight.append(this.markAllBtn, this.sealsEl, closeBtn);
    head.appendChild(headRight);

    const tablist = document.createElement('div');
    tablist.className = 'codex-tablist';
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Codex chapters');

    const panelsWrap = document.createElement('div');
    panelsWrap.className = 'codex-panels';

    for (const tab of CODEX_TABS) {
      const isInitial = tab.id === this.activeTab;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `codex-tab-${tab.id}`;
      btn.className = 'codex-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isInitial));
      btn.tabIndex = isInitial ? 0 : -1;

      const labelSpan = document.createElement('span');
      labelSpan.textContent = tab.label;

      const badge = document.createElement('span');
      badge.className = 'codex-badge';
      badge.setAttribute('aria-hidden', 'true');

      btn.append(labelSpan, badge);
      btn.addEventListener('click', () => this.selectTab(tab.id));
      btn.addEventListener('keydown', (e) => this.handleTabKey(e, tab.id));

      this.tabButtons.set(tab.id, btn);
      this.tabBadges.set(tab.id, badge);
      tablist.appendChild(btn);

      const panel = document.createElement('div');
      panel.className = 'codex-panel';
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', btn.id);
      if (!isInitial) panel.hidden = true;

      const layout = document.createElement('div');
      layout.className = 'codex-layout';

      const list = document.createElement('div');
      list.className = 'codex-list';
      list.setAttribute('role', 'navigation');
      list.setAttribute('aria-label', `${tab.label} entries`);

      const reader = document.createElement('div');
      reader.className = 'codex-reader';

      layout.append(list, reader);
      panel.appendChild(layout);
      panelsWrap.appendChild(panel);

      this.panels.set(tab.id, panel);
      this.lists.set(tab.id, list);
      this.readers.set(tab.id, reader);
    }

    this.dialog.append(head, tablist, panelsWrap);
    parent.appendChild(this.dialog);

    this.bindLightDismissFallback();
    this.dialog.addEventListener('close', () => {
      this.onClose?.();
    });

    this.renderAll();
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  get currentTab(): CodexTabId {
    return this.activeTab;
  }

  /** Total unread entries + unseen Chronicle Seals for placing a menu badge dot. */
  unreadBadgeCount(): number {
    return this.store.totalBadgeCount(this.progress);
  }

  /** Updates Hero Mastery & Raid Clear progress and refreshes Chronicle Seal badges live. */
  setProgress(progress: CodexProgress): void {
    this.progress = progress;
    this.renderAll();
    this.onBadgeChange?.(this.unreadBadgeCount());
  }

  /** Opens the Codex drawer, optionally jumping directly to a tab or specific entry ID. */
  open(tab?: CodexTabId, entryId?: string): void {
    if (entryId) {
      const target = entryById(entryId);
      if (target) {
        this.activeTab = target.tab;
        this.selectedByTab.set(target.tab, target.id);
      }
    } else if (tab) {
      this.activeTab = tab;
    }

    const activeId = this.selectedByTab.get(this.activeTab);
    if (activeId) this.store.markRead(activeId, this.progress);

    this.renderAll();
    this.onBadgeChange?.(this.unreadBadgeCount());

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
    this.tabButtons.get(this.activeTab)?.focus();
  }

  close(): void {
    if (!this.dialog.open) return;
    if (typeof this.dialog.close === 'function') this.dialog.close();
    else {
      this.dialog.removeAttribute('open');
      this.onClose?.();
    }
  }

  toggle(tab?: CodexTabId): void {
    if (this.isOpen) this.close();
    else this.open(tab);
  }

  selectTab(tab: CodexTabId): void {
    this.activeTab = tab;
    const activeId = this.selectedByTab.get(tab) ?? entriesForTab(tab)[0]?.id;
    if (activeId) {
      this.selectedByTab.set(tab, activeId);
      if (this.isOpen) this.store.markRead(activeId, this.progress);
    }
    this.renderAll();
    this.onBadgeChange?.(this.unreadBadgeCount());
    const tabBtn = this.tabButtons.get(tab);
    tabBtn?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  selectEntry(entryId: string): void {
    const entry = entryById(entryId);
    if (!entry) return;
    this.activeTab = entry.tab;
    this.selectedByTab.set(entry.tab, entry.id);
    if (this.isOpen) this.store.markRead(entry.id, this.progress);
    this.renderAll();
    this.onBadgeChange?.(this.unreadBadgeCount());
  }

  dispose(): void {
    for (const off of this.cleanups) off();
    this.cleanups.length = 0;
    if (this.dialog.open && typeof this.dialog.close === 'function') this.dialog.close();
    this.dialog.remove();
  }

  private handleTabKey(e: KeyboardEvent, tab: CodexTabId): void {
    const idx = CODEX_TABS.findIndex((t) => t.id === tab);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % CODEX_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + CODEX_TABS.length) % CODEX_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = CODEX_TABS.length - 1;
    else return;

    e.preventDefault();
    const nextTab = CODEX_TABS[nextIdx]!.id;
    this.selectTab(nextTab);
    this.tabButtons.get(nextTab)?.focus();
  }

  private renderAll(): void {
    const seals = this.store.chronicleSummary(this.progress);
    this.sealsEl.textContent = `SEALS ${seals.unlocked} / ${seals.total}`;
    const totalUnread = this.unreadBadgeCount();
    this.markAllBtn.hidden = totalUnread === 0;

    for (const tab of CODEX_TABS) {
      const selected = tab.id === this.activeTab;
      const btn = this.tabButtons.get(tab.id)!;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected ? 0 : -1;

      const badgeCount = this.store.badgeCountForTab(tab.id, this.progress);
      this.tabBadges.get(tab.id)!.textContent = badgeCount > 0 ? String(badgeCount) : '';

      const panel = this.panels.get(tab.id)!;
      panel.hidden = !selected;

      if (selected) this.renderTabContents(tab.id);
    }
  }

  private renderTabContents(tab: CodexTabId): void {
    const entries = entriesForTab(tab);
    const activeId = this.selectedByTab.get(tab) ?? entries[0]?.id ?? '';
    const list = this.lists.get(tab)!;
    list.innerHTML = '';

    for (const entry of entries) {
      const status = this.store.statusOf(entry.id, this.progress);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `codex-nav-item${entry.id === activeId ? ' on' : ''}`;
      if (entry.accent) btn.style.setProperty('--item-accent', entry.accent);
      if (entry.id === activeId) btn.setAttribute('aria-current', 'true');

      const indicator = status.hasBadge
        ? '<span class="codex-dot" aria-label="Unread"></span>'
        : `<span class="codex-seal-pip${status.chronicleUnlocked ? ' lit' : ''}" aria-hidden="true"></span>`;

      btn.innerHTML =
        `<span class="codex-nav-row"><span class="codex-nav-title">${esc(entry.title)}</span>${indicator}</span>` +
        `<span class="codex-nav-sub">${esc(entry.subtitle)}</span>`;

      btn.addEventListener('click', () => this.selectEntry(entry.id));
      list.appendChild(btn);
    }

    const active = entries.find((e) => e.id === activeId) ?? entries[0];
    const reader = this.readers.get(tab)!;
    if (active) {
      const status = this.store.statusOf(active.id, this.progress);
      reader.innerHTML = renderCodexArticleHtml(active, status.chronicleUnlocked);
    } else {
      reader.innerHTML = '';
    }
  }

  /** Progressive light-dismiss fallback for browsers without native `<dialog closedby="any">`. */
  private bindLightDismissFallback(): void {
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent): boolean => {
      const r = this.dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (ev: Event): void => {
      pressedOutside = isOutside(ev as PointerEvent);
    };
    const onUp = (ev: Event): void => {
      if (pressedOutside && isOutside(ev as PointerEvent)) this.close();
      pressedOutside = false;
    };
    this.dialog.addEventListener('pointerdown', onDown);
    this.dialog.addEventListener('pointerup', onUp);
    this.cleanups.push(() => {
      this.dialog.removeEventListener('pointerdown', onDown);
      this.dialog.removeEventListener('pointerup', onUp);
    });
  }
}
