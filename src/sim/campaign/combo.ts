// Oathfire Campaign Style & Combo Rank Engine (D -> C -> B -> A -> S -> SS -> OATHBOUND)
// and 1-3 Star Mission Rating evaluator. Pure deterministic 60 Hz logic.

export const COMBO_RANKS = ['D', 'C', 'B', 'A', 'S', 'SS', 'OATHBOUND'] as const;
export type ComboRank = (typeof COMBO_RANKS)[number];

export interface ComboRankSpec {
  readonly rank: ComboRank;
  readonly label: string;
  readonly minScore: number;
  readonly rewardMult: number;
  readonly color: string;
}

export const COMBO_RANK_SPECS: readonly ComboRankSpec[] = Object.freeze([
  { rank: 'D', label: 'Dreadless', minScore: 0, rewardMult: 1.0, color: '#bfb5a4' },
  { rank: 'C', label: 'Cindered', minScore: 120, rewardMult: 1.12, color: '#6fd68a' },
  { rank: 'B', label: 'Blazing', minScore: 280, rewardMult: 1.25, color: '#56b4ff' },
  { rank: 'A', label: 'Ascendant', minScore: 520, rewardMult: 1.45, color: '#bd78ff' },
  { rank: 'S', label: 'Sovereign', minScore: 840, rewardMult: 1.75, color: '#ffb844' },
  { rank: 'SS', label: 'Sunsworn', minScore: 1260, rewardMult: 2.1, color: '#ff7a2a' },
  { rank: 'OATHBOUND', label: 'OATHBOUND', minScore: 1800, rewardMult: 2.5, color: '#ff4866' },
]);

export type ComboActionKind =
  | 'hit'
  | 'weakpoint'
  | 'kill'
  | 'detonation'
  | 'oathstep'
  | 'staggerBreak'
  | 'sealBroken'
  | 'bossPhase';

const ACTION_POINTS: Readonly<Record<ComboActionKind, number>> = Object.freeze({
  hit: 14,
  weakpoint: 42,
  kill: 95,
  detonation: 145,
  oathstep: 110,
  staggerBreak: 220,
  sealBroken: 180,
  bossPhase: 240,
});

export interface ComboSnapshot {
  readonly count: number;
  readonly score: number;
  readonly rank: ComboRank;
  readonly spec: ComboRankSpec;
  readonly nextRankMin: number | null;
  readonly rankProgress: number;
  readonly timerSec: number;
  readonly maxTimerSec: number;
  readonly peakRank: ComboRank;
  readonly peakCount: number;
  readonly rewardMult: number;
}

export const rankForScore = (score: number): ComboRankSpec => {
  let chosen = COMBO_RANK_SPECS[0]!;
  for (const spec of COMBO_RANK_SPECS) {
    if (score >= spec.minScore) chosen = spec;
    else break;
  }
  return chosen;
};

export const comboRankIndex = (rank: ComboRank): number => COMBO_RANKS.indexOf(rank);

const MAX_COMBO_TIMER_SEC = 6.5;

export class ComboTracker {
  private count = 0;
  private score = 0;
  private timerSec = 0;
  private peakRank: ComboRank = 'D';
  private peakCount = 0;
  private lastAction: ComboActionKind | null = null;
  private repeatCount = 0;

  reset(): void {
    this.count = 0;
    this.score = 0;
    this.timerSec = 0;
    this.peakRank = 'D';
    this.peakCount = 0;
    this.lastAction = null;
    this.repeatCount = 0;
  }

  /** Registers a combat style event; returns `{ rankedUp, rank }` when crossing into a new tier. */
  record(action: ComboActionKind): { rankedUp: boolean; rank: ComboRank; pointsAdded: number } {
    const prevRank = rankForScore(this.score).rank;
    const base = ACTION_POINTS[action];
    if (action === this.lastAction && action === 'hit') {
      this.repeatCount = Math.min(6, this.repeatCount + 1);
    } else {
      this.repeatCount = 0;
      this.lastAction = action;
    }
    const varietyScale = action === 'hit' ? Math.max(0.45, 1 - this.repeatCount * 0.1) : 1.08;
    const pointsAdded = Math.round(base * varietyScale);
    this.count += 1;
    this.score = Math.min(2600, this.score + pointsAdded);
    this.timerSec = MAX_COMBO_TIMER_SEC;

    const after = rankForScore(this.score);
    if (this.count > this.peakCount) this.peakCount = this.count;
    if (comboRankIndex(after.rank) > comboRankIndex(this.peakRank)) this.peakRank = after.rank;

    return {
      rankedUp: comboRankIndex(after.rank) > comboRankIndex(prevRank),
      rank: after.rank,
      pointsAdded,
    };
  }

  /** Soft penalty on taking heavy damage or falling (drops one tier without wiping momentum completely). */
  onDamaged(fell = false): void {
    if (fell) {
      this.score = Math.floor(this.score * 0.35);
      this.count = Math.floor(this.count * 0.4);
      this.timerSec = Math.min(this.timerSec, 2.5);
      return;
    }
    this.score = Math.max(0, Math.floor(this.score * 0.86));
  }

  step(dt: number): void {
    if (this.timerSec <= 0) return;
    this.timerSec = Math.max(0, this.timerSec - Math.max(0, dt));
    if (this.timerSec === 0) {
      this.score = 0;
      this.count = 0;
      this.lastAction = null;
      this.repeatCount = 0;
    }
  }

  snapshot(): ComboSnapshot {
    const spec = rankForScore(this.score);
    const idx = comboRankIndex(spec.rank);
    const next = COMBO_RANK_SPECS[idx + 1] ?? null;
    const rankProgress = next
      ? Math.max(0, Math.min(1, (this.score - spec.minScore) / Math.max(1, next.minScore - spec.minScore)))
      : 1;
    return {
      count: this.count,
      score: this.score,
      rank: spec.rank,
      spec,
      nextRankMin: next ? next.minScore : null,
      rankProgress,
      timerSec: this.timerSec,
      maxTimerSec: MAX_COMBO_TIMER_SEC,
      peakRank: this.peakRank,
      peakCount: this.peakCount,
      rewardMult: spec.rewardMult,
    };
  }
}

export interface MissionStarEvaluation {
  readonly stars: 1 | 2 | 3;
  readonly reasons: readonly string[];
}

/** Evaluates 1-3 Campaign Stars on victory (1 = Cleared, 2 = <=2 Falls OR >=A Peak Rank, 3 = <=1 Fall AND (Under Par Time OR >=S Rank)). */
export const evaluateMissionStars = (opts: {
  elapsedSec: number;
  parSec: number;
  falls: number;
  peakRank: ComboRank;
}): MissionStarEvaluation => {
  const reasons: string[] = ['Chapter Cleared'];
  let stars: 1 | 2 | 3 = 1;
  const highStyle = comboRankIndex(opts.peakRank) >= comboRankIndex('A');
  const eliteStyle = comboRankIndex(opts.peakRank) >= comboRankIndex('S');
  const fastClear = opts.elapsedSec <= opts.parSec;

  if (opts.falls <= 2 || highStyle) {
    stars = 2;
    reasons.push(opts.falls <= 2 ? `Steadfast (${opts.falls} falls)` : `Style Rank ${opts.peakRank}`);
  }
  if (stars === 2 && opts.falls <= 1 && (fastClear || eliteStyle)) {
    stars = 3;
    reasons.push(fastClear ? `Swift Clear (${Math.round(opts.elapsedSec)}s)` : `Mastery Rank ${opts.peakRank}`);
  }
  return { stars, reasons };
};

export type ParMedal = 'gold' | 'silver' | 'bronze' | null;

/** Evaluates a Speedrun Par Medal against the chapter's star par time (Gold <= 70%, Silver <= 100%, Bronze <= 135%). */
export const evaluateParMedal = (bestTimeSec: number | null, starParSec: number): ParMedal => {
  if (bestTimeSec === null || !Number.isFinite(bestTimeSec) || bestTimeSec <= 0 || starParSec <= 0) return null;
  if (bestTimeSec <= starParSec * 0.7) return 'gold';
  if (bestTimeSec <= starParSec) return 'silver';
  if (bestTimeSec <= starParSec * 1.35) return 'bronze';
  return null;
};
