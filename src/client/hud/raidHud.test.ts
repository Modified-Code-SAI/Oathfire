import { describe, expect, it } from 'vitest';
import { BOON_GLYPHS, boonGlyphSvg, normalizeDraftChoices } from './boonDraft';
import { tagMarkerKind } from './hud';
import {
  BOSS_PHASE_NOTCHES,
  CONTEXT_PROMPTS,
  CONTEXT_PROMPT_LIFE_SEC,
  CONTEXT_PROMPT_WINDOW_SEC,
  DIEGETIC_CUES,
  DIEGETIC_CUE_LIFE_SEC,
  MARKER_SHAPES,
  computeBossBarMetrics,
  estimateRaidHudCoverage,
  formatCountdown,
  renderMarkerSvg,
  stepContextPrompt,
  stepDiegeticCue,
} from './raidHud';

describe('RaidHud boss health, shield, stagger break, and viewport discipline', () => {
  it('places boss phase notches at 65% and 30% and computes clamped HP/Shield/Stagger metrics', () => {
    expect(BOSS_PHASE_NOTCHES).toEqual([0.65, 0.3]);

    const p1 = computeBossBarMetrics({
      hp: 6500,
      maxHp: 10000,
      shield: 1500,
      stagger: 45,
      staggerMax: 100,
      staggered: false,
      phase: 1,
      alive: true,
    });
    expect(p1.hpRatio).toBeCloseTo(0.65, 5);
    expect(p1.shieldRatio).toBeCloseTo(0.15, 5);
    expect(p1.staggerRatio).toBeCloseTo(0.45, 5);
    expect(p1.hpPct).toBe(65);
    expect(p1.isStaggered).toBe(false);
    expect(p1.isExecuteZone).toBe(false);
    expect(p1.isStaggerHot).toBe(false);

    // Near-break stagger (>= 78%) & Execute Range (<= 35%) flags activate crisply.
    const execHot = computeBossBarMetrics({
      hp: 3200,
      maxHp: 10000,
      shield: 0,
      stagger: 84,
      staggerMax: 100,
      staggered: false,
      phase: 2,
      alive: true,
    });
    expect(execHot.isExecuteZone).toBe(true);
    expect(execHot.isStaggerHot).toBe(true);
    expect(execHot.isStaggered).toBe(false);

    // During staggered 4s window, stagger bar pins full and flags isStaggered.
    const staggered = computeBossBarMetrics({
      hp: 2800,
      maxHp: 10000,
      shield: 0,
      stagger: 10,
      staggerMax: 100,
      staggered: true,
      phase: 3,
      alive: true,
    });
    expect(staggered.isStaggered).toBe(true);
    expect(staggered.staggerRatio).toBe(1);
    expect(staggered.phase).toBe(3);

    // Guards against invalid/NaN values cleanly.
    const bad = computeBossBarMetrics({
      hp: Number.NaN,
      maxHp: 0,
      shield: -50,
      stagger: 999,
      staggerMax: 100,
      staggered: false,
      phase: 1,
      alive: true,
    });
    expect(bad.hpRatio).toBe(0);
    expect(bad.shieldRatio).toBe(0);
    expect(bad.staggerRatio).toBe(1);
  });

  it('keeps Raid HUD strictly <= 15% coverage (>= 85% open viewport) across desktop & tablet viewports', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1280, 720],
      [1024, 768],
      [1366, 768],
    ] as const) {
      const coverage = estimateRaidHudCoverage(w, h);
      expect(coverage, `${w}x${h}`).toBeLessThanOrEqual(0.15);
    }
  });

  it('formats Ember Surge & Collapse countdowns cleanly', () => {
    expect(formatCountdown(210)).toBe('3:30');
    expect(formatCountdown(8.1)).toBe('0:09');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-5)).toBe('0:00');
    expect(formatCountdown(Number.NaN)).toBe('0:00');
  });
});

describe('Diegetic 2-word combat cues, first-60s prompts, and colorblind MARKER_SHAPES', () => {
  it('defines crisp 2-word (or 1-word) zero-prose diegetic combat cues and fades them automatically', () => {
    expect(Object.values(DIEGETIC_CUES).map((c) => c.label)).toEqual([
      'SOLAR OVERLOAD',
      'SHATTER WARD',
      'SOUL REND',
      'CINDER BLOOM',
      'OATHSTEP',
      'BOUNTY LIT',
    ]);
    for (const def of Object.values(DIEGETIC_CUES)) {
      expect(def.label.split(/\s+/).length).toBeLessThanOrEqual(2);
    }

    let state = stepDiegeticCue({ kind: 'solarOverload', age: 0, life: DIEGETIC_CUE_LIFE_SEC }, 0.04);
    expect(state.opacity).toBeGreaterThan(0);
    expect(state.scale).toBeGreaterThan(1);

    state = stepDiegeticCue(state.cue, 0.5);
    expect(state.opacity).toBe(1);

    state = stepDiegeticCue(state.cue, DIEGETIC_CUE_LIFE_SEC);
    expect(state.cue).toBeNull();
    expect(state.opacity).toBe(0);
  });

  it('enforces the first-60-second window and crisp 2-word prompts for JUMP/DODGE/DETONATE', () => {
    expect(CONTEXT_PROMPTS.jump.label).toBe('JUMP · SPACE');
    expect(CONTEXT_PROMPTS.dodge.label).toBe('DODGE · SHIFT');
    expect(CONTEXT_PROMPTS.detonate.label).toBe('DETONATE · Q');

    const active = { kind: 'dodge' as const, action: 'DODGE', key: 'SHIFT', age: 0, life: CONTEXT_PROMPT_LIFE_SEC };
    const early = stepContextPrompt(active, 15, 0.5);
    expect(early.prompt).not.toBeNull();
    expect(early.opacity).toBe(1);

    // Auto-fades out past prompt life.
    const expired = stepContextPrompt(early.prompt, 20, CONTEXT_PROMPT_LIFE_SEC);
    expect(expired.prompt).toBeNull();
    expect(expired.opacity).toBe(0);

    // Immediately hidden once match exceeds 60s.
    const late = stepContextPrompt(active, CONTEXT_PROMPT_WINDOW_SEC + 1, 0.1);
    expect(late.prompt).toBeNull();
    expect(late.opacity).toBe(0);
  });

  it('provides distinct colorblind-safe SVG silhouettes for ally, foe, boss/bounty, and hazard markers', () => {
    expect(MARKER_SHAPES.ally.shape).toBe('chevron');
    expect(MARKER_SHAPES.foe.shape).toBe('diamond');
    expect(MARKER_SHAPES.boss.shape).toBe('crownedHex');
    expect(MARKER_SHAPES.bounty.shape).toBe('crownedHex');
    expect(MARKER_SHAPES.hazard.shape).toBe('stripedTriangle');

    for (const kind of ['ally', 'foe', 'boss', 'bounty', 'hazard'] as const) {
      const svg = renderMarkerSvg(kind, { size: 24, label: `${kind} marker` });
      expect(svg).toContain('<svg');
      expect(svg).toContain('role="img"');
      expect(svg).toContain(`aria-label="${kind} marker"`);
    }
    // Hazard marker must contain diagonal stripes for monochrome readability.
    expect(renderMarkerSvg('hazard')).toContain('<path');
    expect(renderMarkerSvg('foe')).toContain('var(--foe');

    // HUD world tag marker resolution: ally chevron, foe diamond, boss/bounty crowned hex.
    expect(tagMarkerKind({ side: 'friend' })).toBe('ally');
    expect(tagMarkerKind({ side: 'foe' })).toBe('foe');
    expect(tagMarkerKind({ side: 'foe', burning: true })).toBe('bounty');
    expect(tagMarkerKind({ side: 'foe', bounty: true })).toBe('bounty');
    expect(tagMarkerKind({ side: 'foe', boss: true })).toBe('boss');
    expect(tagMarkerKind({})).toBeNull();
  });
});

describe('Oath Boon Draft pure card normalization and SVG glyphs', () => {
  it('maps all 12 canonical Oath Boons to crisp SVG glyphs and caps draft choices to 3 concise cards', () => {
    const ids = [
      'pyreHaste',
      'aegisWard',
      'sunderStrike',
      'cinderEcho',
      'ironStep',
      'executionersVow',
      'stormConduit',
      'vowLeech',
      'galeStride',
      'radiantAegis',
      'ashbreaker',
      'oathsurge',
    ];
    for (const id of ids) {
      const svg = boonGlyphSvg(id);
      expect(svg, id).toContain('<svg');
      expect(svg, id).toContain('aria-hidden="true"');
    }
    expect(Object.keys(BOON_GLYPHS).length).toBe(12);

    const normalized = normalizeDraftChoices([
      { id: 'pyreHaste', title: 'Pyre Haste', effect: '+18% cooldown recovery' },
      { id: 'sunderStrike', name: 'Sunder Strike', description: '+30% Stagger damage' },
      { id: 'vowLeech', title: 'Vow Leech', blurb: 'Heal 8% of ability damage dealt' },
      { id: 'oathsurge', title: 'Extra Ignored', effect: 'Should be trimmed to 3' },
    ]);
    expect(normalized).toHaveLength(3);
    expect(normalized[0]).toMatchObject({ id: 'pyreHaste', title: 'Pyre Haste', glyph: 'flame', tag: 'HASTE' });
    expect(normalized[1]).toMatchObject({ id: 'sunderStrike', title: 'Sunder Strike', glyph: 'anvil', tag: 'STAGGER' });
    expect(normalized[2]).toMatchObject({ id: 'vowLeech', title: 'Vow Leech', glyph: 'fang', tag: 'LEECH' });
  });
});
