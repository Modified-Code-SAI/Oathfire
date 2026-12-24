// Procedural WebAudio Dopamine Reward & Juice Synthesizer for Oathfire Campaign.
// Generates zero-latency harmonic level-up fanfares, rarity-scaled chest explosions,
// forge anvil hammer strikes, ascending pentatonic combo rank stings, and crystal loot chimes.
// Strictly uses the shared AudioContext & respects master volume; safe no-op in headless/Node.

import type { RelicRarity } from '../../sim/campaign/relics';

const PENTATONIC_HZ = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

export class DopamineAudio {
  constructor(
    private readonly getContext: () => BaseAudioContext | null,
    private readonly getVolume: () => number,
  ) {}

  private ready(): { ctx: BaseAudioContext; vol: number } | null {
    const ctx = this.getContext();
    const vol = Math.max(0, Math.min(1, this.getVolume()));
    if (!ctx || vol <= 0.002 || ctx.state === 'closed') return null;
    if (ctx.state === 'suspended' && 'resume' in ctx && typeof (ctx as AudioContext).resume === 'function') {
      void (ctx as AudioContext).resume().catch(() => {});
    }
    return { ctx, vol };
  }

  private tone(
    ctx: BaseAudioContext,
    freq: number,
    startOffset: number,
    dur: number,
    gainPeak: number,
    type: OscillatorType = 'triangle',
    endFreq?: number,
  ): void {
    const now = ctx.currentTime + Math.max(0, startOffset);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + Math.max(0.02, dur));
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, gainPeak), now + Math.min(0.025, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.04, dur));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  /** Warm golden brass + shimmering bell arpeggio + sub bloom for Campaign Level-Up! */
  playLevelUp(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.24;
    // Sub foundation fifth (D3 + A3)
    this.tone(ctx, 146.83, 0, 0.95, v * 0.85, 'sine', 146.83);
    this.tone(ctx, 220.0, 0.04, 0.9, v * 0.55, 'triangle');
    // Ascending heroic arpeggio (D4 -> F#4 -> A4 -> D5 -> F#5)
    const notes = [293.66, 369.99, 440.0, 587.33, 739.99];
    notes.forEach((hz, i) => {
      this.tone(ctx, hz, i * 0.075, 0.55 + i * 0.08, v * 0.65, 'triangle');
      this.tone(ctx, hz * 2, i * 0.075 + 0.015, 0.42, v * 0.24, 'sine');
    });
  }

  /** Rarity-scaled Reliquary Chest explosion fanfare (Common -> Mythic). */
  playChestOpen(rarity: RelicRarity): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.26;

    // Tactile lock crack + sub burst
    this.tone(ctx, 110, 0, 0.36, v * 0.9, 'sine', 48);
    if (rarity === 'common' || rarity === 'uncommon') {
      this.tone(ctx, 440, 0.04, 0.34, v * 0.5, 'triangle');
      this.tone(ctx, 554.37, 0.12, 0.45, v * 0.55, 'triangle');
      return;
    }
    if (rarity === 'rare') {
      [392, 493.88, 587.33, 783.99].forEach((hz, i) => this.tone(ctx, hz, i * 0.06, 0.52, v * 0.58, 'triangle'));
      return;
    }
    if (rarity === 'epic') {
      [329.63, 415.3, 493.88, 659.25, 830.61].forEach((hz, i) => {
        this.tone(ctx, hz, i * 0.065, 0.65, v * 0.62, 'triangle');
        this.tone(ctx, hz * 1.5, i * 0.065 + 0.02, 0.42, v * 0.22, 'sine');
      });
      return;
    }
    // Legendary & Mythic: massive golden anvil shimmer + choral fifth chord + heroic cascade!
    this.tone(ctx, 146.83, 0, 1.35, v * 0.9, 'sine', 146.83);
    this.tone(ctx, 220.0, 0.02, 1.25, v * 0.55, 'sawtooth');
    const fanfare = rarity === 'mythic' ? [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66] : [293.66, 369.99, 440, 587.33, 739.99, 880];
    fanfare.forEach((hz, i) => {
      this.tone(ctx, hz, 0.04 + i * 0.07, 0.85, v * 0.65, 'triangle');
      this.tone(ctx, hz * 2, 0.06 + i * 0.07, 0.55, v * 0.25, 'sine');
    });
  }

  /** Metallic Hearth Forge anvil ring pitched upward with relic upgrade level (+1..+10). */
  playForgeHammer(upgradeLevel = 1): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.24;
    const lift = 1 + Math.min(10, Math.max(0, upgradeLevel)) * 0.055;
    this.tone(ctx, 180 * lift, 0, 0.14, v * 0.85, 'triangle', 75);
    this.tone(ctx, 820 * lift, 0.005, 0.45, v * 0.55, 'sine');
    this.tone(ctx, 1480 * lift, 0.008, 0.34, v * 0.35, 'sine');
    this.tone(ctx, 587.33 * lift, 0.09, 0.38, v * 0.45, 'triangle');
  }

  /** Resonant golden cathedral anvil strike + soaring fifth harmonic bell shimmer on Masterwork (+10) completion! */
  playMasterworkForge(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.28;
    this.tone(ctx, 146.83, 0, 0.95, v * 0.9, 'triangle', 98);
    this.tone(ctx, 1046.5, 0.006, 0.55, v * 0.48, 'sine');
    [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66].forEach((hz, i) => {
      this.tone(ctx, hz, 0.05 + i * 0.055, 0.78, v * 0.56, 'triangle');
      this.tone(ctx, hz * 2, 0.065 + i * 0.055, 0.48, v * 0.2, 'sine');
    });
  }

  /** Ascending pentatonic sting as Style & Combo Rank rises (C -> OATHBOUND). */
  playComboRankUp(rankIndex: number): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.2;
    const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 2, rankIndex));
    const base = PENTATONIC_HZ[idx]!;
    const high = PENTATONIC_HZ[idx + 1]!;
    this.tone(ctx, base, 0, 0.24, v * 0.65, 'triangle');
    this.tone(ctx, high, 0.055, 0.34, v * 0.72, 'triangle');
    this.tone(ctx, high * 2, 0.07, 0.26, v * 0.25, 'sine');
  }

  /** Bright crystal pickup chime pitched by dropped rarity. */
  playLootPickup(rarity: RelicRarity): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.16;
    const map: Record<RelicRarity, number> = {
      common: 523.25,
      uncommon: 587.33,
      rare: 659.25,
      epic: 783.99,
      legendary: 880.0,
      mythic: 1046.5,
    };
    const hz = map[rarity];
    this.tone(ctx, hz, 0, 0.18, v * 0.65, 'sine');
    this.tone(ctx, hz * 1.5, 0.045, 0.24, v * 0.48, 'triangle');
  }

  /** Subtle warm two-note horn whisper announcing a diegetic story transmission. */
  playStoryRadioCue(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.11;
    this.tone(ctx, 293.66, 0, 0.22, v * 0.6, 'sine');
    this.tone(ctx, 440.0, 0.09, 0.28, v * 0.45, 'triangle');
  }

  /** Deep ominous bronze war-horn + anvil shockwave heralding a Story Boss entrance. */
  playBossEntranceHorn(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.28;
    // Deep sub-brass fifth (D2 + A2) + metallic clang
    this.tone(ctx, 73.42, 0, 1.45, v * 0.92, 'sawtooth', 68.0);
    this.tone(ctx, 110.0, 0.05, 1.38, v * 0.62, 'triangle', 104.0);
    this.tone(ctx, 146.83, 0.14, 1.25, v * 0.54, 'sawtooth');
    this.tone(ctx, 520, 0, 0.28, v * 0.45, 'triangle', 240);
  }

  /** Shimmering golden harp-arpeggio when cracking open a hidden Oath Cache mid-mission! */
  playCacheFound(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.22;
    [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((hz, i) => {
      this.tone(ctx, hz, i * 0.055, 0.46, v * 0.6, 'sine');
      this.tone(ctx, hz * 0.5, i * 0.055, 0.35, v * 0.32, 'triangle');
    });
  }

  /** Triumphant D-major heroic victory fanfare on Campaign Chapter Clear! */
  playVictoryFanfare(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.26;
    // Warm sub foundation chord (D3 + A3)
    this.tone(ctx, 146.83, 0, 1.65, v * 0.85, 'sine');
    this.tone(ctx, 220.0, 0.04, 1.55, v * 0.52, 'triangle');
    // Triumphant brass melody: D4 -> A4 -> B4 -> A4 -> D5 -> F#5
    const seq: ReadonlyArray<[number, number, number]> = [
      [293.66, 0.0, 0.28],
      [440.0, 0.16, 0.28],
      [493.88, 0.32, 0.24],
      [440.0, 0.48, 0.28],
      [587.33, 0.66, 0.95],
      [739.99, 0.72, 0.9],
    ];
    for (const [hz, at, dur] of seq) {
      this.tone(ctx, hz, at, dur, v * 0.65, 'triangle');
      this.tone(ctx, hz * 2, at + 0.02, dur * 0.75, v * 0.22, 'sine');
    }
  }

  /** Visceral bronze-anvil shatter + sub-bass boom + golden resonance when breaking a Boss's Stagger posture! */
  playStaggerBreak(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.3;
    // Sub impact boom
    this.tone(ctx, 128, 0, 0.42, v * 1.0, 'sine', 42);
    // Metallic shield-shatter crack
    this.tone(ctx, 740, 0, 0.14, v * 0.52, 'sawtooth', 260);
    this.tone(ctx, 1180, 0.02, 0.18, v * 0.42, 'triangle', 520);
    // Ascending heroic punish chime (D5 -> A5 -> D6)
    this.tone(ctx, 587.33, 0.05, 0.42, v * 0.55, 'sine');
    this.tone(ctx, 880.0, 0.11, 0.48, v * 0.58, 'sine');
    this.tone(ctx, 1174.66, 0.17, 0.62, v * 0.64, 'triangle');
  }

  private lastCritAt = 0;

  /** Somber yet resolute abbey bronze-bell toll on Campaign Defeat / Retry Ceremony. */
  playDefeatToll(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.24;
    this.tone(ctx, 146.83, 0, 1.5, v * 0.85, 'sine', 138.59);
    this.tone(ctx, 220.0, 0.02, 1.35, v * 0.48, 'triangle', 207.65);
    this.tone(ctx, 293.66, 0.28, 1.15, v * 0.42, 'sine', 261.63);
  }

  /** Dramatic slow-motion Boss Execution sub-drop + crystalline crown shatter + heroic fifth. */
  playBossExecution(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.34;
    // Cinematic sub-bass time-dilation drop
    this.tone(ctx, 130.81, 0, 0.92, v * 1.0, 'sine', 36.71);
    this.tone(ctx, 196.0, 0.02, 0.65, v * 0.52, 'sawtooth', 73.42);
    // Crystalline crown shatter shimmer
    this.tone(ctx, 1318.5, 0.01, 0.28, v * 0.38, 'triangle', 659.25);
    this.tone(ctx, 1760.0, 0.04, 0.34, v * 0.3, 'sine', 880.0);
    // Resonant victory brass bloom as slow-mo lifts
    this.tone(ctx, 293.66, 0.22, 0.88, v * 0.56, 'triangle');
    this.tone(ctx, 440.0, 0.28, 0.84, v * 0.52, 'triangle');
    this.tone(ctx, 587.33, 0.36, 0.92, v * 0.48, 'sine');
  }

  /** Escalating obsidian war-brass & furnace surge heralding Boss Phase II / Phase III. */
  playBossPhaseShift(phase: 2 | 3): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * (phase === 3 ? 0.32 : 0.27);
    const root = phase === 3 ? 65.41 : 73.42; // C2 for Eclipse, D2 for Shattered Furnace
    this.tone(ctx, root, 0, 1.55, v * 0.95, 'sawtooth', root * 0.92);
    this.tone(ctx, root * 1.5, 0.06, 1.4, v * 0.62, 'triangle');
    this.tone(ctx, root * (phase === 3 ? 2.828 : 2.0), 0.14, 1.1, v * 0.48, 'sawtooth'); // tritone for Eclipse!
    this.tone(ctx, phase === 3 ? 880 : 659.25, 0.04, 0.48, v * 0.36, 'sine', phase === 3 ? 440 : 329.63);
  }

  /** Crystalline harmonic fifth + warm bronze resonance when re-attuning a Relic's Sacred Order. */
  playOrderAttune(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.22;
    this.tone(ctx, 220, 0, 0.42, v * 0.65, 'triangle');
    [440, 659.25, 880, 1318.5].forEach((hz, i) => {
      this.tone(ctx, hz, i * 0.055, 0.52, v * 0.48, 'sine');
    });
  }

  /** Crisp obsidian chisel-spark + resonant runic triad when etching a Hearth Rune Inscription onto a Relic. */
  playRuneInscribe(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.23;
    // Sharp metallic chisel etch transient
    this.tone(ctx, 1680, 0, 0.09, v * 0.42, 'triangle', 920);
    this.tone(ctx, 240, 0.01, 0.26, v * 0.72, 'sine', 165);
    // Crystalline runic lock-in triad (E4 -> B4 -> F#5 -> B5)
    [329.63, 493.88, 739.99, 987.77].forEach((hz, i) => {
      this.tone(ctx, hz, 0.03 + i * 0.048, 0.48, v * 0.5, 'sine');
      this.tone(ctx, hz * 1.5, 0.045 + i * 0.048, 0.3, v * 0.2, 'triangle');
    });
  }

  /** Crisp, throttled steel-crystal harmonic ping on Campaign/Raid Crit & Weakpoint hits. */
  playCritPing(weakpoint: boolean): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastCritAt < 75) return;
    const r = this.ready();
    if (!r) return;
    this.lastCritAt = nowMs;
    const { ctx, vol } = r;
    const v = vol * (weakpoint ? 0.16 : 0.11);
    const root = weakpoint ? 1174.66 : 880.0;
    this.tone(ctx, root, 0, 0.085, v * 0.72, 'triangle', root * 1.18);
    if (weakpoint) {
      this.tone(ctx, root * 1.5, 0.018, 0.12, v * 0.5, 'sine');
    }
  }

  /** Distinct micro-harmonic audio cues for Awakened Sacred Order / Talent combat procs. */
  playOrderProc(kind: 'execute' | 'ward' | 'ignition'): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.18;
    if (kind === 'execute') {
      // Resonant crimson-steel execution guillotine chord
      this.tone(ctx, 196.0, 0, 0.24, v * 0.9, 'sawtooth', 146.83);
      this.tone(ctx, 783.99, 0.012, 0.22, v * 0.65, 'triangle', 1174.66);
    } else if (kind === 'ward') {
      // Bright crystalline aegis shimmer (Sunsworn / Steadfast Oathstep)
      this.tone(ctx, 587.33, 0, 0.24, v * 0.58, 'sine');
      this.tone(ctx, 880.0, 0.035, 0.28, v * 0.55, 'triangle');
      this.tone(ctx, 1318.5, 0.07, 0.32, v * 0.36, 'sine');
    } else {
      // Brisk flame-snap cooldown surge (Cinderbound / Chain Ignition)
      this.tone(ctx, 440.0, 0, 0.16, v * 0.56, 'triangle', 659.25);
      this.tone(ctx, 880.0, 0.04, 0.22, v * 0.48, 'sine', 1046.5);
    }
  }

  /** Heroic brass-chime chord when claiming a Company Hero Mastery Trophy Reliquary. */
  playHeroMasteryClaim(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.24;
    this.tone(ctx, 196.0, 0, 0.72, v * 0.8, 'sine');
    [392.0, 493.88, 587.33, 783.99, 987.77].forEach((hz, i) => {
      this.tone(ctx, hz, i * 0.055, 0.55, v * 0.54, 'triangle');
      this.tone(ctx, hz * 2, i * 0.055 + 0.015, 0.36, v * 0.2, 'sine');
    });
  }

  /** Radiant crystalline anvil transmutation cascade when Ascending a Relic's Rarity tier at the Hearth Forge. */
  playAscendRelic(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, vol } = r;
    const v = vol * 0.28;
    this.tone(ctx, 146.83, 0, 1.05, v * 0.9, 'sine');
    this.tone(ctx, 220.0, 0.02, 0.95, v * 0.52, 'triangle');
    [293.66, 369.99, 440.0, 587.33, 739.99, 880.0, 1174.66].forEach((hz, i) => {
      this.tone(ctx, hz, 0.03 + i * 0.05, 0.72, v * 0.55, 'triangle');
      this.tone(ctx, hz * 2, 0.05 + i * 0.05, 0.48, v * 0.22, 'sine');
    });
  }
}
