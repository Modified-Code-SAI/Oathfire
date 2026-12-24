// Sleek minimal + diegetic Raid HUD overlay and Shape-Differentiated Colorblind Marker SVG helpers.
//
// Adheres strictly to >= 85% open viewport and zero prose clutter:
// - Top-center chamfered Ashen Sovereign Boss Health Bar with 65% & 30% phase notches, Shield overlay,
//   and golden Stagger Break sub-gauge (flashes "STAGGERED" during the 4s 1.65x window).
// - Compact Seal progress diamonds, Co-op Respawn Embers OR Crownfall 3v3vBoss split, and Ember Surge pill.
// - Auto-fading 2-word diegetic combat cues (`SOLAR OVERLOAD`, `SHATTER WARD`, `SOUL REND`, `CINDER BLOOM`,
//   `OATHSTEP`, `BOUNTY LIT`) and first-60-second contextual prompts (`JUMP · SPACE`, `DODGE · SHIFT`, `DETONATE · Q`).

import './raidHud.css';
import { esc } from '../text';

export const BOSS_PHASE_NOTCHES = [0.65, 0.3] as const;
export const CONTEXT_PROMPT_WINDOW_SEC = 60;
export const DIEGETIC_CUE_LIFE_SEC = 1.85;
export const CONTEXT_PROMPT_LIFE_SEC = 3.8;

export type DiegeticCueKind =
  | 'solarOverload'
  | 'shatterWard'
  | 'soulRend'
  | 'cinderBloom'
  | 'oathstep'
  | 'bountyLit';

export interface DiegeticCueDef {
  label: string;
  tone: 'solar' | 'shatter' | 'soul' | 'cinder' | 'oath' | 'bounty';
}

export const DIEGETIC_CUES: Readonly<Record<DiegeticCueKind, DiegeticCueDef>> = {
  solarOverload: { label: 'SOLAR OVERLOAD', tone: 'solar' },
  shatterWard: { label: 'SHATTER WARD', tone: 'shatter' },
  soulRend: { label: 'SOUL REND', tone: 'soul' },
  cinderBloom: { label: 'CINDER BLOOM', tone: 'cinder' },
  oathstep: { label: 'OATHSTEP', tone: 'oath' },
  bountyLit: { label: 'BOUNTY LIT', tone: 'bounty' },
};

export type ContextPromptKind = 'jump' | 'dodge' | 'detonate';

export interface ContextPromptDef {
  action: string;
  key: string;
  label: string;
}

export const CONTEXT_PROMPTS: Readonly<Record<ContextPromptKind, ContextPromptDef>> = {
  jump: { action: 'JUMP', key: 'SPACE', label: 'JUMP · SPACE' },
  dodge: { action: 'DODGE', key: 'SHIFT', label: 'DODGE · SHIFT' },
  detonate: { action: 'DETONATE', key: 'Q', label: 'DETONATE · Q' },
};

// ------------------------------------------- Shape-Differentiated Colorblind Markers

export type MarkerShapeKind = 'ally' | 'foe' | 'boss' | 'bounty' | 'hazard';

export interface MarkerShapeSpec {
  shape: 'chevron' | 'diamond' | 'crownedHex' | 'stripedTriangle';
  defaultColor: string;
  viewBox: string;
  /** Builds the inner SVG geometry using `fill` color and dark ink border for contrast. */
  markup: (fill: string) => string;
}

const INK = '#140e0a';

/**
 * Colorblind-safe shape-differentiated SVG marker primitives:
 * - `ally`: upward chevron (blue)
 * - `foe`: sharp diamond (foe red/yellow token)
 * - `boss` / `bounty`: crowned hexagon (gold / high-value)
 * - `hazard`: diagonally striped caution triangle (readable even in pure grayscale)
 */
export const MARKER_SHAPES: Readonly<Record<MarkerShapeKind, MarkerShapeSpec>> = {
  ally: {
    shape: 'chevron',
    defaultColor: '#6db8ff',
    viewBox: '0 0 24 24',
    markup: (fill) =>
      `<path d="M12 4L21 17L17.4 19.6L12 12L6.6 19.6L3 17Z" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`,
  },
  foe: {
    shape: 'diamond',
    defaultColor: 'var(--foe, #ff5a44)',
    viewBox: '0 0 24 24',
    markup: (fill) =>
      `<polygon points="12,2.5 21.5,12 12,21.5 2.5,12" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` +
      `<polygon points="12,7.5 16.5,12 12,16.5 7.5,12" fill="${INK}" fill-opacity="0.32"/>`,
  },
  boss: {
    shape: 'crownedHex',
    defaultColor: '#ffe6a3',
    viewBox: '0 0 24 24',
    markup: (fill) =>
      `<path d="M5 8.5L7.8 3.5L12 6.8L16.2 3.5L19 8.5Z" fill="#ffcf5c" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<polygon points="12,7.8 19.2,11.6 19.2,18.2 12,22 4.8,18.2 4.8,11.6" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` +
      `<circle cx="12" cy="14.9" r="2.2" fill="${INK}"/>`,
  },
  bounty: {
    shape: 'crownedHex',
    defaultColor: 'var(--foe-top, #ff8d78)',
    viewBox: '0 0 24 24',
    markup: (fill) =>
      `<path d="M5 8.5L7.8 3.5L12 6.8L16.2 3.5L19 8.5Z" fill="#ffe6a3" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<polygon points="12,7.8 19.2,11.6 19.2,18.2 12,22 4.8,18.2 4.8,11.6" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` +
      `<polygon points="12,11.2 15.2,14.9 12,18.6 8.8,14.9" fill="${INK}"/>`,
  },
  hazard: {
    shape: 'stripedTriangle',
    defaultColor: 'var(--foe, #ff5a44)',
    viewBox: '0 0 24 24',
    markup: (fill) =>
      `<polygon points="12,2.5 22,20.5 2,20.5" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` +
      `<path d="M9.4 9.5L15.4 15.5M6.8 14.5L11.8 19.5M12.2 6.5L18.2 12.5" stroke="${INK}" stroke-width="2.1" stroke-linecap="round"/>` +
      `<polygon points="12,2.5 22,20.5 2,20.5" fill="none" stroke="#fff6e0" stroke-width="0.9" stroke-linejoin="round"/>`,
  },
};

export interface MarkerSvgOptions {
  size?: number;
  color?: string;
  className?: string;
  label?: string;
}

/** Renders a crisp colorblind-safe inline `<svg>` marker with distinct silhouette per role/threat. */
export const renderMarkerSvg = (kind: MarkerShapeKind, opts: MarkerSvgOptions = {}): string => {
  const spec = MARKER_SHAPES[kind];
  const fill = esc(opts.color ?? spec.defaultColor);
  const sizeAttr = opts.size ? ` width="${opts.size}" height="${opts.size}"` : '';
  const clsAttr = opts.className ? ` class="${esc(opts.className)}"` : '';
  const a11y = opts.label ? ` role="img" aria-label="${esc(opts.label)}"` : ' aria-hidden="true"';
  return `<svg${clsAttr}${sizeAttr} viewBox="${spec.viewBox}"${a11y}>${spec.markup(fill)}</svg>`;
};

// ------------------------------------------- Pure Raid HUD view-models & math

export interface RaidBossHudState {
  name?: string;
  hp: number;
  maxHp: number;
  shield: number;
  stagger: number;
  staggerMax: number;
  staggered: boolean;
  staggerRemainingSec?: number;
  phase: 1 | 2 | 3;
  alive: boolean;
  invuln?: boolean;
  castingLabel?: string | null;
}

export interface RaidSealHudState {
  progress: number;
  broken: boolean;
}

export interface RaidHudFrame {
  variant: 'coop' | 'pvpve';
  stage: 'seals' | 'boonDraft' | 'boss' | 'extraction' | 'victory' | 'defeat';
  seals: readonly RaidSealHudState[];
  respawnEmbers?: number;
  maxRespawnEmbers?: number;
  squadScore?: { ours: number; theirs: number; bossPct?: number };
  emberSurgeSec?: number | null;
  boss?: RaidBossHudState | null;
}

export interface BossBarMetrics {
  hpRatio: number;
  shieldRatio: number;
  staggerRatio: number;
  hpPct: number;
  staggerPct: number;
  phase: 1 | 2 | 3;
  isStaggered: boolean;
  isExecuteZone: boolean;
  isStaggerHot: boolean;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** Pure Boss bar ratios & clamped percentages for HP, Shield overlay, and Stagger Break sub-gauge. */
export const computeBossBarMetrics = (boss: RaidBossHudState): BossBarMetrics => {
  const maxHp = Number.isFinite(boss.maxHp) && boss.maxHp > 0 ? boss.maxHp : 1;
  const staggerMax = Number.isFinite(boss.staggerMax) && boss.staggerMax > 0 ? boss.staggerMax : 1;
  const hpRatio = clamp01(boss.hp / maxHp);
  const shieldRatio = clamp01(boss.shield / maxHp);
  const staggerRatio = boss.staggered ? 1 : clamp01(boss.stagger / staggerMax);
  return {
    hpRatio,
    shieldRatio,
    staggerRatio,
    hpPct: Math.round(hpRatio * 100),
    staggerPct: Math.round(staggerRatio * 100),
    phase: boss.phase,
    isStaggered: boss.staggered,
    isExecuteZone: hpRatio > 0 && hpRatio <= 0.35,
    isStaggerHot: !boss.staggered && staggerRatio >= 0.78,
  };
};

/** Formats countdown seconds as crisp `M:SS` (e.g. `3:30`, `0:08`). */
export const formatCountdown = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.ceil(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

export interface ActiveCue {
  kind: DiegeticCueKind;
  age: number;
  life: number;
}

/** Pure dt-driven frame layout for an auto-fading 2-word diegetic combat cue. */
export const stepDiegeticCue = (
  cue: ActiveCue | null,
  dt: number,
): { cue: ActiveCue | null; opacity: number; scale: number; rise: number } => {
  if (!cue) return { cue: null, opacity: 0, scale: 1, rise: 0 };
  const age = cue.age + Math.max(0, dt);
  if (age >= cue.life) return { cue: null, opacity: 0, scale: 1, rise: 0 };
  const remain = cue.life - age;
  const opacity = age < 0.08 ? age / 0.08 : remain < 0.36 ? remain / 0.36 : 1;
  const scale = age < 0.12 ? 1.16 - 0.16 * (age / 0.12) : 1;
  const rise = remain < 0.36 ? (1 - remain / 0.36) * -10 : 0;
  return { cue: { ...cue, age }, opacity: clamp01(opacity), scale, rise };
};

export interface ActivePrompt {
  kind: ContextPromptKind;
  action: string;
  key: string;
  age: number;
  life: number;
}

/**
 * Pure dt-driven state for first-60-second 2-word contextual prompts.
 * Auto-expires immediately once `matchElapsedSec > 60` or `age >= life`.
 */
export const stepContextPrompt = (
  prompt: ActivePrompt | null,
  matchElapsedSec: number,
  dt: number,
): { prompt: ActivePrompt | null; opacity: number } => {
  if (!prompt || matchElapsedSec > CONTEXT_PROMPT_WINDOW_SEC) {
    return { prompt: null, opacity: 0 };
  }
  const age = prompt.age + Math.max(0, dt);
  if (age >= prompt.life) return { prompt: null, opacity: 0 };
  const remain = prompt.life - age;
  const opacity = age < 0.14 ? age / 0.14 : remain < 0.4 ? remain / 0.4 : 1;
  return { prompt: { ...prompt, age }, opacity: clamp01(opacity) };
};

/**
 * Estimates maximum Raid HUD viewport footprint fraction (0..1) for a viewport size so tests
 * can assert the strict >= 85% open viewport invariant (coverage <= 0.15).
 */
export const estimateRaidHudCoverage = (viewportWidth: number, viewportHeight: number): number => {
  if (viewportWidth <= 0 || viewportHeight <= 0) return 0;
  const bossW = Math.min(500, Math.max(240, viewportWidth - 48));
  const bossH = 84; // status strip + boss header + HP bar + Stagger sub-gauge
  const cueArea = 250 * 36;
  const promptArea = 176 * 32;
  return (bossW * bossH + cueArea + promptArea) / (viewportWidth * viewportHeight);
};

// ------------------------------------------- DOM Overlay Class

const EMBER_SVG =
  '<svg class="ember-icon" viewBox="0 0 20 24" aria-hidden="true"><path d="M10 1C12.8 6.2 18 9.4 17.6 16c-.3 4.8-3.4 7-7.6 7S2.7 20.8 2.4 16C2.1 11.2 5.6 9.4 6.8 5.4c1.2 2.2 2 3.8 2.2 5.6C10.5 8.2 10.8 4.4 10 1Z" fill="currentColor"/></svg>';

/**
 * Minimal diegetic Raid HUD overlay mounted inside `.hud`.
 * All animations advance via `update(dt)` for frame-accurate pacing.
 */
export class RaidHud {
  readonly el: HTMLDivElement;
  private readonly sealPips: HTMLSpanElement[];
  private readonly sealFillEls: HTMLElement[];
  private readonly embersPill: HTMLDivElement;
  private readonly embersVal: HTMLSpanElement;
  private readonly crownfallPill: HTMLDivElement;
  private readonly cfOurs: HTMLSpanElement;
  private readonly cfBoss: HTMLSpanElement;
  private readonly cfTheirs: HTMLSpanElement;
  private readonly surgePill: HTMLDivElement;
  private readonly surgeVal: HTMLSpanElement;

  private readonly bossWrap: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossHpPctEl: HTMLSpanElement;
  private readonly bossPhaseEl: HTMLSpanElement;
  private readonly bossCastEl: HTMLSpanElement;
  private readonly bossAegisEl: HTMLSpanElement;
  private readonly bossGhostEl: HTMLDivElement;
  private readonly bossFillEl: HTMLDivElement;
  private readonly bossShieldEl: HTMLDivElement;
  private readonly staggerFillEl: HTMLDivElement;
  private readonly staggerBadgeEl: HTMLSpanElement;

  private readonly cueEl: HTMLDivElement;
  private readonly cueTextEl: HTMLSpanElement;
  private readonly promptEl: HTMLDivElement;
  private readonly promptActionEl: HTMLSpanElement;
  private readonly promptKeyEl: HTMLElement;

  private ghostHp = 1;
  private cue: ActiveCue | null = null;
  private prompt: ActivePrompt | null = null;
  private readonly shownPrompts = new Set<ContextPromptKind>();

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'raid-hud hidden';

    const top = document.createElement('div');
    top.className = 'raid-top';

    const strip = document.createElement('div');
    strip.className = 'raid-strip';

    // Seal progress diamonds (2).
    const sealsPill = document.createElement('div');
    sealsPill.className = 'raid-pill';
    sealsPill.innerHTML =
      '<span class="raid-pill-label">SEALS</span>' +
      '<span class="raid-seals">' +
      '<span class="raid-seal-pip"><i></i></span>' +
      '<span class="raid-seal-pip"><i></i></span>' +
      '</span>';
    this.sealPips = [...sealsPill.querySelectorAll<HTMLSpanElement>('.raid-seal-pip')];
    this.sealFillEls = this.sealPips.map((p) => p.querySelector('i') as HTMLElement);

    // Co-op shared Respawn Embers.
    this.embersPill = document.createElement('div');
    this.embersPill.className = 'raid-pill raid-embers';
    this.embersPill.innerHTML = `${EMBER_SVG}<span class="raid-pill-label">EMBERS</span><span class="raid-pill-val">12</span>`;
    this.embersVal = this.embersPill.querySelector('.raid-pill-val') as HTMLSpanElement;

    // PvPvE Crownfall squad score split.
    this.crownfallPill = document.createElement('div');
    this.crownfallPill.className = 'raid-pill raid-crownfall hidden';
    this.crownfallPill.innerHTML =
      '<span class="raid-cf-ours">0</span>' +
      '<span class="raid-cf-boss">CROWN 100%</span>' +
      '<span class="raid-cf-theirs">0</span>';
    this.cfOurs = this.crownfallPill.querySelector('.raid-cf-ours') as HTMLSpanElement;
    this.cfBoss = this.crownfallPill.querySelector('.raid-cf-boss') as HTMLSpanElement;
    this.cfTheirs = this.crownfallPill.querySelector('.raid-cf-theirs') as HTMLSpanElement;

    // Ember Surge countdown pill.
    this.surgePill = document.createElement('div');
    this.surgePill.className = 'raid-pill raid-surge hidden';
    this.surgePill.innerHTML = '<span class="raid-pill-label">SURGE</span><span class="raid-pill-val">3:30</span>';
    this.surgeVal = this.surgePill.querySelector('.raid-pill-val') as HTMLSpanElement;

    strip.append(sealsPill, this.embersPill, this.crownfallPill, this.surgePill);

    // Chamfered Ashen Sovereign Boss bar.
    this.bossWrap = document.createElement('div');
    this.bossWrap.className = 'raid-boss hidden';
    this.bossWrap.innerHTML =
      '<div class="raid-boss-head">' +
      `<span class="raid-boss-id">${renderMarkerSvg('boss', { className: 'raid-boss-marker' })}<span class="raid-boss-name">ASHEN SOVEREIGN</span></span>` +
      '<span class="raid-boss-right"><span class="raid-boss-cast"></span><span class="raid-boss-aegis"></span><span class="raid-boss-pct">100%</span><span class="raid-boss-phase">I</span></span>' +
      '</div>' +
      '<div class="raid-boss-frame"><div class="raid-boss-bar">' +
      '<div class="raid-boss-ghost"></div>' +
      '<div class="raid-boss-fill"></div>' +
      '<div class="raid-boss-shield"></div>' +
      '<span class="raid-notch raid-notch-65" aria-hidden="true"></span>' +
      '<span class="raid-notch raid-notch-exec" aria-hidden="true"></span>' +
      '<span class="raid-notch raid-notch-30" aria-hidden="true"></span>' +
      '</div></div>' +
      '<div class="raid-stagger-row">' +
      '<div class="raid-stagger-fill"></div>' +
      '<span class="raid-stagger-badge">STAGGERED · 1.65×</span>' +
      '</div>';

    this.bossNameEl = this.bossWrap.querySelector('.raid-boss-name') as HTMLSpanElement;
    this.bossHpPctEl = this.bossWrap.querySelector('.raid-boss-pct') as HTMLSpanElement;
    this.bossPhaseEl = this.bossWrap.querySelector('.raid-boss-phase') as HTMLSpanElement;
    this.bossCastEl = this.bossWrap.querySelector('.raid-boss-cast') as HTMLSpanElement;
    this.bossAegisEl = this.bossWrap.querySelector('.raid-boss-aegis') as HTMLSpanElement;
    this.bossGhostEl = this.bossWrap.querySelector('.raid-boss-ghost') as HTMLDivElement;
    this.bossFillEl = this.bossWrap.querySelector('.raid-boss-fill') as HTMLDivElement;
    this.bossShieldEl = this.bossWrap.querySelector('.raid-boss-shield') as HTMLDivElement;
    this.staggerFillEl = this.bossWrap.querySelector('.raid-stagger-fill') as HTMLDivElement;
    this.staggerBadgeEl = this.bossWrap.querySelector('.raid-stagger-badge') as HTMLSpanElement;

    top.append(strip, this.bossWrap);

    // Auto-fading 2-word diegetic combat cue.
    this.cueEl = document.createElement('div');
    this.cueEl.className = 'raid-cue';
    this.cueEl.setAttribute('aria-live', 'polite');
    this.cueEl.innerHTML = '<span class="raid-cue-dot" aria-hidden="true"></span><span class="raid-cue-text"></span>';
    this.cueTextEl = this.cueEl.querySelector('.raid-cue-text') as HTMLSpanElement;

    // Auto-fading 2-word first-60-second contextual prompt.
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'raid-prompt';
    this.promptEl.innerHTML = '<span class="raid-prompt-action"></span><kbd></kbd>';
    this.promptActionEl = this.promptEl.querySelector('.raid-prompt-action') as HTMLSpanElement;
    this.promptKeyEl = this.promptEl.querySelector('kbd') as HTMLElement;

    this.el.append(top, this.cueEl, this.promptEl);
    parent.appendChild(this.el);
  }

  setVisible(visible: boolean): void {
    this.el.classList.toggle('hidden', !visible);
  }

  /** Renders live Raid state (Seals, Embers / Crownfall split, Ember Surge, Boss HP/Shield/Stagger). */
  setFrame(frame: RaidHudFrame | null): void {
    if (!frame) {
      this.setVisible(false);
      return;
    }
    this.setVisible(true);

    // 2 Seal diamond pips.
    for (let i = 0; i < this.sealPips.length; i++) {
      const seal = frame.seals[i];
      const pip = this.sealPips[i]!;
      const fill = this.sealFillEls[i]!;
      const broken = Boolean(seal?.broken);
      const prog = broken ? 1 : clamp01(seal?.progress ?? 0);
      pip.classList.toggle('broken', broken);
      fill.style.transform = `scaleY(${prog.toFixed(3)})`;
    }

    // Co-op shared Respawn Embers vs PvPvE Crownfall squad split.
    const isPvpve = frame.variant === 'pvpve';
    this.embersPill.classList.toggle('hidden', isPvpve);
    this.crownfallPill.classList.toggle('hidden', !isPvpve);

    if (isPvpve && frame.squadScore) {
      this.cfOurs.textContent = String(Math.max(0, Math.round(frame.squadScore.ours)));
      this.cfTheirs.textContent = String(Math.max(0, Math.round(frame.squadScore.theirs)));
      const pct = frame.squadScore.bossPct ?? (frame.boss ? computeBossBarMetrics(frame.boss).hpPct : 100);
      this.cfBoss.textContent = `CROWN ${pct}%`;
    } else if (!isPvpve) {
      const embers = Math.max(0, Math.round(frame.respawnEmbers ?? 0));
      this.embersVal.textContent = String(embers);
      this.embersPill.classList.toggle('low', embers <= 3);
    }

    // Ember Surge countdown pill.
    if (frame.emberSurgeSec === null || frame.emberSurgeSec === undefined) {
      this.surgePill.classList.add('hidden');
    } else {
      this.surgePill.classList.remove('hidden');
      const live = frame.emberSurgeSec <= 0;
      this.surgePill.classList.toggle('active', live);
      this.surgeVal.textContent = live ? 'LIVE' : formatCountdown(frame.emberSurgeSec);
    }

    // Boss health bar + 65%/30% notches + Shield + Stagger Break sub-gauge.
    const boss = frame.boss;
    const showBoss = Boolean(boss && boss.alive && frame.stage !== 'seals');
    this.bossWrap.classList.toggle('hidden', !showBoss);
    if (showBoss && boss) {
      const m = computeBossBarMetrics(boss);
      this.bossNameEl.textContent = (boss.name ?? 'ASHEN SOVEREIGN').toUpperCase();
      this.bossHpPctEl.textContent = m.isExecuteZone ? `EXECUTE ${m.hpPct}%` : `${m.hpPct}%`;
      this.bossHpPctEl.classList.toggle('execute', m.isExecuteZone);
      this.bossPhaseEl.textContent = m.phase === 1 ? 'PHASE I' : m.phase === 2 ? 'PHASE II' : 'PHASE III';
      this.bossCastEl.textContent = boss.castingLabel ? boss.castingLabel.toUpperCase() : '';
      const hasShield = boss.shield > 0;
      this.bossAegisEl.textContent = hasShield ? `AEGIS ${Math.round(boss.shield).toLocaleString()}` : '';
      this.bossWrap.classList.toggle('aegis', hasShield);
      this.bossWrap.classList.toggle('invuln', Boolean(boss.invuln));
      this.bossWrap.classList.toggle('staggered', m.isStaggered);
      this.bossWrap.classList.toggle('execute', m.isExecuteZone);
      this.bossWrap.classList.toggle('stagger-hot', m.isStaggerHot);

      if (m.hpRatio > this.ghostHp) this.ghostHp = m.hpRatio;
      this.bossFillEl.style.transform = `scaleX(${m.hpRatio.toFixed(4)})`;
      this.bossGhostEl.style.transform = `scaleX(${this.ghostHp.toFixed(4)})`;
      this.bossShieldEl.style.transform = `scaleX(${m.shieldRatio.toFixed(4)})`;
      this.staggerFillEl.style.transform = `scaleX(${m.staggerRatio.toFixed(4)})`;
      this.staggerBadgeEl.textContent =
        boss.staggerRemainingSec && boss.staggerRemainingSec > 0
          ? `STAGGERED ${boss.staggerRemainingSec.toFixed(1)}S`
          : 'STAGGERED · 1.65×';
    }
  }

  /** Triggers an auto-fading 2-word diegetic combat cue (`SOLAR OVERLOAD`, `OATHSTEP`, etc.). */
  showCue(kind: DiegeticCueKind): void {
    const def = DIEGETIC_CUES[kind];
    this.cue = { kind, age: 0, life: DIEGETIC_CUE_LIFE_SEC };
    this.cueEl.dataset.tone = def.tone;
    this.cueTextEl.textContent = def.label;
  }

  /**
   * Triggers a 2-word contextual prompt during the first 60 seconds of a match.
   * Silently ignored past 60s or if that prompt has already been shown this match.
   */
  showPrompt(kind: ContextPromptKind, matchElapsedSec: number, customKey?: string): boolean {
    if (matchElapsedSec > CONTEXT_PROMPT_WINDOW_SEC || this.shownPrompts.has(kind)) return false;
    const def = CONTEXT_PROMPTS[kind];
    this.shownPrompts.add(kind);
    const key = (customKey ?? def.key).toUpperCase();
    this.prompt = { kind, action: def.action, key, age: 0, life: CONTEXT_PROMPT_LIFE_SEC };
    this.promptActionEl.textContent = def.action;
    this.promptKeyEl.textContent = key;
    return true;
  }

  /** Dismisses an active contextual prompt immediately once the player performs the action. */
  dismissPrompt(kind?: ContextPromptKind): void {
    if (!this.prompt) return;
    if (kind && this.prompt.kind !== kind) return;
    this.prompt = null;
    this.promptEl.style.opacity = '0';
  }

  /** Advances trailing ghost health drain and auto-fading cues/prompts by `dt` seconds. */
  update(dt: number, matchElapsedSec = 0): void {
    const step = Math.max(0, dt);

    // Smooth trailing boss damage ghost bar.
    const currentScale = Number.parseFloat(this.bossFillEl.style.transform.replace(/^scaleX\((.+)\)$/, '$1'));
    const targetHp = Number.isFinite(currentScale) ? currentScale : 1;
    if (this.ghostHp > targetHp) {
      this.ghostHp = Math.max(targetHp, this.ghostHp - step * 0.42);
      this.bossGhostEl.style.transform = `scaleX(${this.ghostHp.toFixed(4)})`;
    }

    // Diegetic 2-word cue fade.
    const cueFrame = stepDiegeticCue(this.cue, step);
    this.cue = cueFrame.cue;
    this.cueEl.style.opacity = cueFrame.opacity.toFixed(3);
    this.cueEl.style.transform = `translate3d(-50%, ${cueFrame.rise.toFixed(1)}px, 0) scale(${cueFrame.scale.toFixed(3)})`;

    // First-60s contextual prompt fade.
    const promptFrame = stepContextPrompt(this.prompt, matchElapsedSec, step);
    this.prompt = promptFrame.prompt;
    this.promptEl.style.opacity = promptFrame.opacity.toFixed(3);
  }

  /** Resets per-match state (ghost bar, cues, and first-60s prompt history). */
  reset(): void {
    this.ghostHp = 1;
    this.cue = null;
    this.prompt = null;
    this.shownPrompts.clear();
    this.cueEl.style.opacity = '0';
    this.promptEl.style.opacity = '0';
  }

  dispose(): void {
    this.reset();
    this.el.remove();
  }
}
