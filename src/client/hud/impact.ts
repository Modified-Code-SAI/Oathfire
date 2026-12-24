// The big moments on screen: a burst at the crosshair when the player puts a foe down, the name of a run of
// defeats, and the name of the player's ultimate thrown across the screen when they let it go.
//
// Every movement here is driven from `update(dt)`, not by CSS animations, so that it keeps time with the game
// (and with the play-test robot, whose pictures take seconds each).

import './impact.css';
import { esc } from '../text';

const INK = '#140e0a';

/** What a run of defeats is called, by how many there have been. */
export const streakName = (n: number): string => (n <= 1 ? '' : n === 2 ? 'Double defeat' : n === 3 ? 'Triple defeat' : n === 4 ? 'Fourfold defeat' : 'Rout');

/** The rays of the burst: eight of them, long and short in turn. */
const RAYS = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
  const r0 = 15, r1 = i % 2 ? 27 : 35;
  const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0, x1 = Math.cos(a) * r1, y1 = Math.sin(a) * r1;
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;
}).join('');

/** Cubic ease-out clamped to [0, 1]. */
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

/** Snappy overshoot ease-out for heroic HUD pop-ins. */
export const easeOutBack = (t: number): number => {
  const x = Math.min(1, Math.max(0, t)) - 1;
  const c = 1.70158;
  return 1 + (c + 1) * x * x * x + c * x * x;
};

/** Kind of centered elimination ticker entry. */
export type ElimKind = 'defeat' | 'assist' | 'ult';

/** Pure state for one entry in the centered dt-driven elimination ticker. */
export interface ElimEntry {
  id: number;
  name: string;
  kind: ElimKind;
  /** Damage share percentage (1..100), or 0 when omitted. */
  share: number;
  age: number;
  life: number;
}

export const TICKER_MAX = 4;
export const TICKER_LIFE = 2.6;
const TICKER_ROW_PX = 34;

/** Advances elimination ticker entries by `dt` seconds and trims expired ones. */
export const stepTicker = (entries: readonly ElimEntry[], dt: number): ElimEntry[] => {
  const step = Math.max(0, dt);
  const next: ElimEntry[] = [];
  for (const e of entries) {
    const age = e.age + step;
    if (age < e.life) next.push({ ...e, age });
  }
  return next;
};

/** Pure visual transform/opacity for a ticker entry at stack `index` (0 = newest). */
export const tickerLayout = (entry: Readonly<ElimEntry>, index: number): { opacity: number; y: number; scale: number } => {
  const t = entry.age;
  const remain = entry.life - t;
  const inK = t < 0.16 ? easeOutBack(t / 0.16) : 1;
  const opacity = t < 0.07 ? Math.max(0, t / 0.07) : remain < 0.35 ? Math.max(0, remain / 0.35) : 1;
  const slideIn = t < 0.16 ? (1 - easeOutCubic(t / 0.16)) * 12 : 0;
  const driftOut = remain < 0.35 ? (1 - Math.max(0, remain) / 0.35) * -10 : 0;
  const y = index * TICKER_ROW_PX + slideIn + driftOut;
  const scale = t < 0.16 ? 0.84 + 0.16 * inK : 1;
  return { opacity, y, scale };
};

/** Pure frame state for the kill burst SVG around the crosshair. */
export const burstFrame = (age: number): { opacity: number; scale: number; rotate: number; ringOpacity: number; ringRadius: number } => {
  const b = age / 0.5;
  if (b < 0 || b >= 1) return { opacity: 0, scale: 1, rotate: 0, ringOpacity: 0, ringRadius: 42 };
  const out = easeOutCubic(b * 1.6);
  return {
    opacity: b < 0.55 ? 1 : 1 - (b - 0.55) / 0.45,
    scale: 0.62 + out * 0.6,
    rotate: b * 22,
    ringOpacity: Math.max(0, 1 - b * 1.4),
    ringRadius: 16 + easeOutCubic(b) * 26,
  };
};

/** Pure frame state for the ultimate cast banner. */
export const bannerFrame = (age: number): { opacity: number; scale: number; rise: number; flareScale: number; flareOpacity: number } => {
  if (age < 0 || age >= 1.25) return { opacity: 0, scale: 1, rise: 0, flareScale: 0, flareOpacity: 0 };
  const slam = age < 0.11 ? 1.7 - easeOutCubic(age / 0.11) * 0.7 : 1 + Math.max(0, 0.04 - (age - 0.11) * 0.1);
  const opacity = age < 0.06 ? age / 0.06 : age > 0.85 ? Math.max(0, 1 - (age - 0.85) / 0.4) : 1;
  const rise = age > 0.85 ? (age - 0.85) * 30 : 0;
  const flareScale = easeOutCubic(age / 0.35);
  const flareOpacity = Math.min(1, age / 0.05) * Math.max(0, 1 - Math.max(0, age - 0.4) / 0.6);
  return { opacity, scale: slam, rise, flareScale, flareOpacity };
};

interface TickerRow {
  entry: ElimEntry;
  el: HTMLDivElement;
}

export class ImpactHud {
  private readonly burst: SVGSVGElement;
  private readonly ring: SVGCircleElement;
  private readonly shatter: SVGSVGElement;
  private readonly shatterRing: SVGCircleElement;
  private readonly mendmark: SVGSVGElement;
  private readonly critmark: SVGSVGElement;
  private readonly streakEl: HTMLElement;
  private readonly tickerEl: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly bannerName: HTMLElement;
  private readonly bannerFlare: HTMLElement;
  private burstAge = 9;
  private shatterAge = 9;
  private mendAge = 9;
  private mendSize = 1;
  private critAge = 9;
  private critExecute = false;
  private streakAge = 9;
  private bannerAge = 9;
  private nextElimId = 1;
  private readonly tickerRows: TickerRow[] = [];

  constructor(parent: HTMLElement) {
    const layer = document.createElement('div');
    layer.className = 'impact';
    layer.innerHTML = `
      <svg class="burst" viewBox="-50 -50 100 100" aria-hidden="true">
        <circle class="burst-ring" r="24"/>
        <path class="burst-ink" d="${RAYS}" stroke="${INK}"/>
        <path class="burst-rays" d="${RAYS}"/>
      </svg>
      <svg class="shatter" viewBox="-50 -50 100 100" aria-hidden="true">
        <circle class="shatter-ring" r="18"/>
        <path class="shatter-shards" d="M-12 -12l-9 -7M12 -12l9 -7M-12 12l-9 7M12 12l9 7M0 -16v-10M0 16v10"/>
      </svg>
      <svg class="mendmark" viewBox="-20 -20 40 40" aria-hidden="true">
        <path d="M0 -9V9M-9 0H9" stroke="${INK}" stroke-width="7.5" stroke-linecap="round"/>
        <path d="M0 -9V9M-9 0H9" stroke="#7dff8f" stroke-width="3.4" stroke-linecap="round"/>
      </svg>
      <svg class="critmark" viewBox="-32 -32 64 64" aria-hidden="true">
        <path class="crit-ink" d="M-19 -19L-9 -9M19 -19L9 -9M-19 19L-9 9M19 19L9 9" stroke="${INK}"/>
        <path class="crit-blades" d="M-19 -19L-9 -9M19 -19L9 -9M-19 19L-9 9M19 19L9 9"/>
        <path class="crit-exec-ring" d="M0 -24L4 -20L0 -16L-4 -20ZM24 0L20 4L16 0L20 -4ZM0 24L-4 20L0 16L4 20ZM-24 0L-20 -4L-16 0L-20 4Z"/>
      </svg>
      <div class="elim-ticker"></div>
      <div class="streak outlined"></div>
      <div class="ult-banner"><span class="ult-flare"></span><b class="outlined"></b></div>`;
    parent.appendChild(layer);
    this.burst = layer.querySelector('.burst')!;
    this.ring = layer.querySelector('.burst-ring')!;
    this.shatter = layer.querySelector('.shatter')!;
    this.shatterRing = layer.querySelector('.shatter-ring')!;
    this.mendmark = layer.querySelector('.mendmark')!;
    this.critmark = layer.querySelector('.critmark')!;
    this.tickerEl = layer.querySelector('.elim-ticker')!;
    this.streakEl = layer.querySelector('.streak')!;
    this.banner = layer.querySelector('.ult-banner')!;
    this.bannerName = this.banner.querySelector('b')!;
    this.bannerFlare = this.banner.querySelector('.ult-flare')!;
    this.update(0);
  }

  /**
   * A line under the crosshair, shown as a run's name is: how many friends the player's ultimate reached, or that
   * their waits were wiped. A run's name shown this same moment stays, with this after it.
   */
  tally(text: string): void {
    const shown = this.streakAge < 0.05 ? this.streakEl.textContent : '';
    this.streakEl.textContent = shown ? `${shown} · ${text}` : text;
    this.streakAge = 0;
  }

  /** The player put a foe down. `streak` is how many in a row that makes. */
  defeat(streak: number, victimName?: string): void {
    this.burstAge = 0;
    const name = streakName(streak);
    if (name) {
      this.streakEl.textContent = name;
      this.streakAge = 0;
    }
    if (victimName) this.eliminate(victimName, { streak });
  }

  /** Adds a dt-driven centered elimination/assist ticker line under the crosshair (with optional Credit reward badge). */
  eliminate(name: string, opts: { assist?: boolean; share?: number; ult?: boolean; streak?: number; credits?: number } = {}): void {
    const kind: ElimKind = opts.assist ? 'assist' : opts.ult ? 'ult' : 'defeat';
    const share = opts.share && opts.share > 0 ? Math.min(100, Math.round(opts.share)) : 0;
    const entry: ElimEntry = { id: this.nextElimId++, name, kind, share, age: 0, life: TICKER_LIFE };
    const el = document.createElement('div');
    el.className = `elim-line ${kind}`;
    const verb = kind === 'assist' ? 'Assist' : kind === 'ult' ? 'Ultimate Elimination' : 'Eliminated';
    const badge = share > 0 ? `<em class="elim-share">${share}</em>` : '';
    const crBadge = opts.credits && opts.credits > 0 ? `<em class="elim-cr" style="color:#ffe7a8;font-weight:700;margin-left:6px">+${Math.round(opts.credits)} CR</em>` : '';
    el.innerHTML = `<i class="elim-mark" aria-hidden="true"></i><b>${verb}</b><span>${esc(name)}</span>${badge}${crBadge}`;
    this.tickerEl.prepend(el);
    this.tickerRows.unshift({ entry, el });
    while (this.tickerRows.length > TICKER_MAX) {
      this.tickerRows.pop()!.el.remove();
    }
    if (opts.streak && opts.streak >= 2) {
      const sName = streakName(opts.streak);
      if (sName) {
        this.streakEl.textContent = sName;
        this.streakAge = 0;
      }
    }
  }

  /** An enemy shield or barrier shattered under the player's blow: a crisp cyan shatter ring at the crosshair. */
  shieldBreak(): void {
    this.shatterAge = 0;
  }

  /** The player's own healing landed on someone else: a green plus at the crosshair, larger for a bigger heal. */
  mend(amount: number): void {
    // Quick heals in a row keep the mark up rather than popping it again and again.
    if (this.mendAge > 0.12) this.mendAge = 0;
    this.mendSize = 0.85 + Math.min(0.45, amount / 1200);
  }

  /** Critical / weakpoint hit snap at the center crosshair; blazes crimson-gold on Sovereign Execute strikes. */
  critHit(execute = false): void {
    this.critAge = 0;
    this.critExecute = execute;
    this.critmark.classList.toggle('exec', execute);
  }

  /** The player let their ultimate go: its name across the screen, in the hero's own colours. */
  ultimate(name: string, deep: string, light: string): void {
    this.bannerName.textContent = name;
    this.banner.style.setProperty('--deep', deep);
    this.banner.style.setProperty('--light', light);
    this.bannerAge = 0;
  }

  reset(): void {
    this.burstAge = this.shatterAge = this.streakAge = this.bannerAge = this.mendAge = this.critAge = 9;
    this.critExecute = false;
    this.critmark.classList.remove('exec');
    for (const row of this.tickerRows) row.el.remove();
    this.tickerRows.length = 0;
    this.update(0);
  }

  update(dt: number): void {
    const step = Math.max(0, dt);

    // The burst: rays thrown out from the crosshair and a ring that rides out past them, both gone in half a second.
    this.burstAge += step;
    const bf = burstFrame(this.burstAge);
    if (bf.opacity > 0) {
      this.burst.style.opacity = `${bf.opacity}`;
      this.burst.style.transform = `scale(${bf.scale.toFixed(3)}) rotate(${bf.rotate.toFixed(1)}deg)`;
      this.ring.style.opacity = `${bf.ringOpacity}`;
      this.ring.setAttribute('r', bf.ringRadius.toFixed(1));
    } else this.burst.style.opacity = '0';

    // Shield-break shatter ring at the crosshair.
    this.shatterAge += step;
    const sh = this.shatterAge / 0.36;
    if (sh < 1) {
      const out = easeOutCubic(sh);
      this.shatter.style.opacity = `${sh < 0.45 ? 1 : 1 - (sh - 0.45) / 0.55}`;
      this.shatter.style.transform = `scale(${(0.7 + out * 0.58).toFixed(3)}) rotate(${(-sh * 14).toFixed(1)}deg)`;
      this.shatterRing.setAttribute('r', (14 + out * 24).toFixed(1));
    } else this.shatter.style.opacity = '0';

    // The green plus pops in large, settles, and fades, like the mark for a hit.
    this.mendAge += step;
    const m = this.mendAge / 0.32;
    if (m < 1) {
      const k = m < 0.3 ? 1.5 - (m / 0.3) * 0.5 : 1 - (m - 0.3) * 0.1;
      this.mendmark.style.opacity = `${m < 0.3 ? 1 : 1 - (m - 0.3) / 0.7}`;
      this.mendmark.style.transform = `scale(${(k * this.mendSize).toFixed(3)})`;
    } else this.mendmark.style.opacity = '0';

    // Snappy diagonal X crit / execute hitmarker around the center crosshair.
    this.critAge += step;
    const dur = this.critExecute ? 0.3 : 0.22;
    const c = this.critAge / dur;
    if (c < 1) {
      const k = 1.38 - easeOutCubic(Math.min(1, c * 1.45)) * 0.44;
      this.critmark.style.opacity = `${c < 0.35 ? 1 : Math.max(0, 1 - (c - 0.35) / 0.65)}`;
      this.critmark.style.transform = `scale(${(k * (this.critExecute ? 1.15 : 1)).toFixed(3)})`;
    } else this.critmark.style.opacity = '0';

    // Centered elimination ticker: strictly dt-driven stack with overshoot pop and drift-out.
    for (let i = this.tickerRows.length - 1; i >= 0; i--) {
      const row = this.tickerRows[i]!;
      row.entry.age += step;
      if (row.entry.age >= row.entry.life) {
        row.el.remove();
        this.tickerRows.splice(i, 1);
      }
    }
    for (let i = 0; i < this.tickerRows.length; i++) {
      const row = this.tickerRows[i]!;
      const layout = tickerLayout(row.entry, i);
      row.el.style.opacity = `${layout.opacity.toFixed(3)}`;
      row.el.style.transform = `translate(-50%, ${layout.y.toFixed(1)}px) scale(${layout.scale.toFixed(3)})`;
    }

    // The name of a run of defeats pops in under the crosshair and fades.
    this.streakAge += step;
    const s = this.streakAge;
    if (s < 1.7) {
      const pop = s < 0.12 ? 1.45 - (s / 0.12) * 0.45 : 1;
      this.streakEl.style.opacity = `${s < 0.05 ? s / 0.05 : s > 1.3 ? Math.max(0, 1 - (s - 1.3) / 0.4) : 1}`;
      this.streakEl.style.transform = `translateX(-50%) scale(${pop.toFixed(3)})`;
    } else this.streakEl.style.opacity = '0';

    // The ultimate's name slams in large, holds, and lifts away; a flare of light opens behind it. It sits high and
    // goes quickly, so it never hides the ultimate itself.
    this.bannerAge += step;
    const uf = bannerFrame(this.bannerAge);
    if (uf.opacity > 0) {
      this.banner.style.opacity = `${uf.opacity}`;
      this.bannerName.style.transform = `translateY(${(-uf.rise).toFixed(1)}px) scale(${uf.scale.toFixed(3)})`;
      this.bannerFlare.style.transform = `scaleX(${uf.flareScale.toFixed(3)})`;
      this.bannerFlare.style.opacity = `${uf.flareOpacity}`;
    } else this.banner.style.opacity = '0';
  }
}
