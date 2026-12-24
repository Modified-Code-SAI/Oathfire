// Practice Yard Tactical Combat Telemetry & Rolling DPS / HPS Meter.
// Only displayed inside Practice Yard (`mode === 'practice'`) so PvP & Raid HUDs stay untouched.

import './practice.css';

export interface YardDpsSnapshot {
  readonly dps: number;
  readonly peakDps: number;
  readonly totalDamage: number;
  readonly maxHit: number;
  readonly maxHitCrit: boolean;
  readonly hits: number;
  readonly crits: number;
  readonly critPct: number;
  readonly defeated: number;
  readonly hps: number;
  readonly totalHeal: number;
  readonly buckets: readonly number[];
  readonly active: boolean;
}

interface HitSample {
  readonly t: number;
  readonly amount: number;
}

const WINDOW_SEC = 5.0;
const IDLE_FREEZE_SEC = 6.0;
const SPARK_BUCKETS = 12;
const SPARK_STEP_SEC = 0.5;

const fmt = (n: number): string => Math.round(n).toLocaleString();

/** Pure zero-DOM rolling 5s DPS/HPS, Peak DPS, Max Hit, Crit%, and 12-bucket sparkline tracker. */
export class YardDpsTracker {
  private damageSamples: HitSample[] = [];
  private healSamples: HitSample[] = [];
  private firstHitAt = -1;
  private lastEventAt = -1;
  private frozenAt = -1;
  private totalDamage = 0;
  private totalHeal = 0;
  private maxHit = 0;
  private maxHitCrit = false;
  private hits = 0;
  private crits = 0;
  private defeated = 0;
  private peakDps = 0;
  private lastDps = 0;
  private lastHps = 0;
  private lastClock = 0;
  maxFlashTimer = 0;

  reset(): void {
    this.damageSamples = [];
    this.healSamples = [];
    this.firstHitAt = -1;
    this.lastEventAt = -1;
    this.frozenAt = -1;
    this.totalDamage = 0;
    this.totalHeal = 0;
    this.maxHit = 0;
    this.maxHitCrit = false;
    this.hits = 0;
    this.crits = 0;
    this.defeated = 0;
    this.peakDps = 0;
    this.lastDps = 0;
    this.lastHps = 0;
    this.maxFlashTimer = 0;
  }

  recordDamage(amount: number, critOrWeakpoint: boolean, nowSec = this.lastClock): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (this.frozenAt >= 0) {
      this.damageSamples = [];
      this.healSamples = [];
      this.firstHitAt = nowSec;
      this.frozenAt = -1;
    }
    if (this.firstHitAt < 0) this.firstHitAt = nowSec;
    this.lastEventAt = nowSec;
    this.lastClock = Math.max(this.lastClock, nowSec);
    this.damageSamples.push({ t: nowSec, amount });
    this.totalDamage += amount;
    this.hits += 1;
    if (critOrWeakpoint) this.crits += 1;
    if (amount > this.maxHit) {
      this.maxHit = amount;
      this.maxHitCrit = critOrWeakpoint;
      this.maxFlashTimer = 0.65;
    }
    this.recompute(nowSec);
  }

  recordHeal(amount: number, nowSec = this.lastClock): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (this.frozenAt >= 0) {
      this.damageSamples = [];
      this.healSamples = [];
      this.firstHitAt = nowSec;
      this.frozenAt = -1;
    }
    if (this.firstHitAt < 0) this.firstHitAt = nowSec;
    this.lastEventAt = nowSec;
    this.lastClock = Math.max(this.lastClock, nowSec);
    this.healSamples.push({ t: nowSec, amount });
    this.totalHeal += amount;
    this.recompute(nowSec);
  }

  recordDefeat(): void {
    this.defeated += 1;
  }

  tick(nowSec: number): number {
    const dt = Math.max(0, nowSec - this.lastClock);
    this.lastClock = nowSec;
    if (this.maxFlashTimer > 0) this.maxFlashTimer = Math.max(0, this.maxFlashTimer - dt);
    if (this.lastEventAt >= 0 && this.frozenAt < 0) {
      if (nowSec - this.lastEventAt >= IDLE_FREEZE_SEC) this.frozenAt = this.lastEventAt;
      this.recompute(this.frozenAt >= 0 ? this.frozenAt : nowSec);
    }
    return this.frozenAt >= 0 ? this.frozenAt : nowSec;
  }

  snapshot(nowSec = this.lastClock): YardDpsSnapshot {
    const refTime = this.frozenAt >= 0 ? this.frozenAt : nowSec;
    return {
      dps: Math.round(this.lastDps),
      peakDps: Math.round(this.peakDps),
      totalDamage: Math.round(this.totalDamage),
      maxHit: Math.round(this.maxHit),
      maxHitCrit: this.maxHitCrit,
      hits: this.hits,
      crits: this.crits,
      critPct: this.hits > 0 ? Math.round((this.crits / this.hits) * 100) : 0,
      defeated: this.defeated,
      hps: Math.round(this.lastHps),
      totalHeal: Math.round(this.totalHeal),
      buckets: this.computeBuckets(refTime),
      active: this.lastEventAt >= 0 && this.frozenAt < 0,
    };
  }

  private recompute(refSec: number): void {
    const cutoff = refSec - SPARK_BUCKETS * SPARK_STEP_SEC;
    while (this.damageSamples.length > 0 && this.damageSamples[0]!.t < cutoff) this.damageSamples.shift();
    while (this.healSamples.length > 0 && this.healSamples[0]!.t < cutoff) this.healSamples.shift();

    const winStart = refSec - WINDOW_SEC;
    let dmgSum = 0;
    for (let i = 0; i < this.damageSamples.length; i++) {
      const s = this.damageSamples[i]!;
      if (s.t >= winStart) dmgSum += s.amount;
    }
    let healSum = 0;
    for (let i = 0; i < this.healSamples.length; i++) {
      const s = this.healSamples[i]!;
      if (s.t >= winStart) healSum += s.amount;
    }

    const elapsed = this.firstHitAt >= 0 ? Math.max(1.0, Math.min(WINDOW_SEC, refSec - this.firstHitAt)) : 1.0;
    this.lastDps = dmgSum / elapsed;
    this.lastHps = healSum / elapsed;
    if (this.lastDps > this.peakDps) this.peakDps = this.lastDps;
  }

  private computeBuckets(refSec: number): number[] {
    const out = new Array<number>(SPARK_BUCKETS).fill(0);
    if (this.damageSamples.length === 0) return out;
    const start = refSec - SPARK_BUCKETS * SPARK_STEP_SEC;
    for (let i = 0; i < this.damageSamples.length; i++) {
      const s = this.damageSamples[i]!;
      if (s.t < start || s.t > refSec) continue;
      const idx = Math.min(SPARK_BUCKETS - 1, Math.floor((s.t - start) / SPARK_STEP_SEC));
      if (idx >= 0) out[idx] = out[idx]! + s.amount;
    }
    return out;
  }
}

export class YardDpsMeter {
  readonly el: HTMLElement;
  private readonly tracker = new YardDpsTracker();
  private readonly heroEl: HTMLElement;
  private readonly dpsEl: HTMLElement;
  private readonly peakEl: HTMLElement;
  private readonly koEl: HTMLElement;
  private readonly totalEl: HTMLElement;
  private readonly maxHitEl: HTMLElement;
  private readonly critEl: HTMLElement;
  private readonly fourthLabelEl: HTMLElement;
  private readonly fourthValEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly barEls: HTMLElement[] = [];
  private lastRenderKey = '';

  constructor(root: HTMLElement) {
    this.el = document.createElement('aside');
    this.el.className = 'yard-dps hidden';
    this.el.setAttribute('aria-label', 'Practice Yard Combat Telemetry');
    const barsHtml = Array.from({ length: SPARK_BUCKETS }, () => '<i></i>').join('');
    this.el.innerHTML = `
      <header class="yd-head">
        <span class="yd-title">Combat Meter</span>
        <span class="yd-hero"></span>
      </header>
      <div class="yd-main">
        <div class="yd-dps-block">
          <strong class="yd-dps">0</strong>
          <span class="yd-unit">DPS</span>
        </div>
        <div class="yd-meta">
          <span class="yd-peak">Peak <b>0</b></span>
          <span class="yd-ko">KO <b>0</b></span>
        </div>
      </div>
      <div class="yd-spark" aria-hidden="true">${barsHtml}</div>
      <div class="yd-grid">
        <div class="yd-stat"><span>Total</span><b class="yd-total">0</b></div>
        <div class="yd-stat"><span>Max Hit</span><b class="yd-max">0</b></div>
        <div class="yd-stat"><span>Crit %</span><b class="yd-crit">0%</b></div>
        <div class="yd-stat"><span class="yd-fourth-lbl">Hits</span><b class="yd-fourth-val">0</b></div>
      </div>
      <footer class="yd-foot">
        <span class="yd-hint">Strike a dummy to measure DPS</span>
        <button type="button" class="yd-reset" title="Reset Combat Meter (0)">Reset</button>
      </footer>`;
    root.appendChild(this.el);

    this.heroEl = this.el.querySelector('.yd-hero')!;
    this.dpsEl = this.el.querySelector('.yd-dps')!;
    this.peakEl = this.el.querySelector('.yd-peak b')!;
    this.koEl = this.el.querySelector('.yd-ko b')!;
    this.totalEl = this.el.querySelector('.yd-total')!;
    this.maxHitEl = this.el.querySelector('.yd-max')!;
    this.critEl = this.el.querySelector('.yd-crit')!;
    this.fourthLabelEl = this.el.querySelector('.yd-fourth-lbl')!;
    this.fourthValEl = this.el.querySelector('.yd-fourth-val')!;
    this.hintEl = this.el.querySelector('.yd-hint')!;
    this.barEls.push(...this.el.querySelectorAll<HTMLElement>('.yd-spark i'));
    this.el.querySelector('.yd-reset')!.addEventListener('click', () => this.reset());
  }

  reset(): void {
    this.tracker.reset();
    this.lastRenderKey = '';
    this.render(undefined, this.heroEl.textContent ?? '');
  }

  recordDamage(amount: number, critOrWeakpoint: boolean, nowSec?: number): void {
    this.tracker.recordDamage(amount, critOrWeakpoint, nowSec);
  }

  recordHeal(amount: number, nowSec?: number): void {
    this.tracker.recordHeal(amount, nowSec);
  }

  recordDefeat(): void {
    this.tracker.recordDefeat();
  }

  update(nowSec: number, visible: boolean, heroLabel = ''): void {
    const refSec = this.tracker.tick(nowSec);
    this.el.classList.toggle('hidden', !visible);
    if (!visible) return;
    this.render(refSec, heroLabel);
  }

  snapshot(nowSec?: number): YardDpsSnapshot {
    return this.tracker.snapshot(nowSec);
  }

  private render(refSec: number | undefined, heroLabel: string): void {
    const snap = this.tracker.snapshot(refSec);
    const showHps = snap.totalHeal > 0;
    const fourthLbl = showHps ? 'HPS' : 'Hits';
    const fourthVal = showHps ? fmt(snap.hps) : fmt(snap.hits);
    const flash = this.tracker.maxFlashTimer > 0;
    const key = `${heroLabel}|${snap.dps}|${snap.peakDps}|${snap.defeated}|${snap.totalDamage}|${snap.maxHit}|${snap.maxHitCrit ? 1 : 0}|${snap.critPct}|${fourthLbl}|${fourthVal}|${snap.active ? 1 : 0}|${flash ? 1 : 0}|${snap.buckets.map((b) => Math.round(b)).join(',')}`;
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    this.el.classList.toggle('active', snap.active);
    this.el.classList.toggle('has-data', snap.totalDamage > 0 || snap.totalHeal > 0 || snap.defeated > 0);
    this.heroEl.textContent = heroLabel;
    this.dpsEl.textContent = fmt(snap.dps);
    this.peakEl.textContent = fmt(snap.peakDps);
    this.koEl.textContent = fmt(snap.defeated);
    this.totalEl.textContent = fmt(snap.totalDamage);
    this.maxHitEl.textContent = fmt(snap.maxHit);
    this.maxHitEl.classList.toggle('crit', snap.maxHitCrit && snap.maxHit > 0);
    this.maxHitEl.classList.toggle('flash', flash);
    this.critEl.textContent = `${snap.critPct}%`;
    this.fourthLabelEl.textContent = fourthLbl;
    this.fourthValEl.textContent = fourthVal;
    this.fourthValEl.classList.toggle('heal', showHps);
    this.hintEl.innerHTML =
      snap.totalDamage > 0 || snap.totalHeal > 0
        ? (snap.active ? 'Live 5s window &middot; <kbd>0</kbd> Reset' : 'Burst held &middot; <kbd>0</kbd> Reset')
        : 'Strike a dummy to measure DPS';

    const maxBucket = Math.max(1, ...snap.buckets);
    for (let i = 0; i < this.barEls.length; i++) {
      const v = snap.buckets[i] ?? 0;
      const pct = v > 0 ? Math.max(12, Math.round((v / maxBucket) * 100)) : 4;
      const bar = this.barEls[i]!;
      bar.style.height = `${pct}%`;
      bar.classList.toggle('lit', v > 0);
      bar.classList.toggle('hot', v > 0 && v >= maxBucket * 0.78);
    }
  }
}
