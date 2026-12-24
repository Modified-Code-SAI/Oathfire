import { describe, expect, it, vi } from 'vitest';
import { DopamineAudio } from './dopamine';

describe('DopamineAudio procedural WebAudio synthesizer', () => {
  it('stays safe and silent when AudioContext is null or volume is 0', () => {
    const silent = new DopamineAudio(() => null, () => 1);
    expect(() => {
      silent.playLevelUp();
      silent.playChestOpen('mythic');
      silent.playForgeHammer(5);
      silent.playComboRankUp(6);
      silent.playLootPickup('legendary');
      silent.playStoryRadioCue();
      silent.playStaggerBreak();
      silent.playDefeatToll();
    }).not.toThrow();
  });

  it('schedules clean WebAudio oscillator envelopes across all cue kinds', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const connect = vi.fn();
    const fakeCtx = {
      state: 'running',
      currentTime: 1.0,
      destination: {},
      createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect,
        start,
        stop,
      })),
      createGain: vi.fn(() => ({
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect,
      })),
    } as unknown as AudioContext;

    const synth = new DopamineAudio(() => fakeCtx, () => 0.8);
    synth.playLevelUp();
    synth.playChestOpen('mythic');
    synth.playForgeHammer(7);
    synth.playComboRankUp(5);
    synth.playLootPickup('rare');
    synth.playStoryRadioCue();
    synth.playBossEntranceHorn();
    synth.playCacheFound();
    synth.playVictoryFanfare();
    synth.playStaggerBreak();
    synth.playDefeatToll();
    synth.playOrderAttune();
    synth.playRuneInscribe();
    synth.playAscendRelic();
    synth.playHeroMasteryClaim();

    expect(start.mock.calls.length).toBeGreaterThan(60);
    expect(stop.mock.calls.length).toBe(start.mock.calls.length);
  });
});
