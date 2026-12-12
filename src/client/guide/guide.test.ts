import { describe, expect, it } from 'vitest';
import { Guide, type GuideSight, type GuideSlot, WALK, cameraTipText, goalsFor, guideState, keepGuideState, shouldShowCameraTip, ultReadyText } from './guide';

const NAMES = { primary: 'Cinder Bolt', alt: 'Flame Wave', q: 'Ember Ward', f: 'Blink', ult: 'Cinderfall' };

/** Nothing done: a frame in which the player stood still. */
const still = (more: Partial<GuideSight> = {}): GuideSight => ({ moved: 0, jumped: false, hasty: false, hit: false, used: new Set<GuideSlot>(), inRing: false, atCart: false, ...more });

describe('the goals of a guided match', () => {
  it('fit what is played for', () => {
    expect(goalsFor('emberRun', NAMES).map((g) => g.id)).toEqual(['move', 'jump', 'leave', 'hit', 'alt', 'q', 'f', 'ring', 'cart', 'ult']);
    expect(goalsFor('stronghold', NAMES).map((g) => g.id)).toEqual(['move', 'jump', 'leave', 'hit', 'alt', 'q', 'f', 'ring', 'ult']);
    // A skirmish has no gate to run out of and no objective.
    expect(goalsFor('skirmish', NAMES).map((g) => g.id)).toEqual(['move', 'jump', 'hit', 'alt', 'q', 'f', 'ult']);
  });

  it("name the player's own abilities and the keys they are on", () => {
    const goals = goalsFor('emberRun', NAMES);
    const by = (id: string) => goals.find((g) => g.id === id)!;
    expect(by('move').text).toContain('shoulder');
    expect(by('alt').label).toBe('Flame Wave');
    expect(by('alt').key).toBe('Right mouse');
    expect(by('q').text).toContain('<kbd>Q</kbd>: Ember Ward');
    expect(by('hit').text).toContain('Cinder Bolt');
    expect(by('ult').text).toContain('Cinderfall');
    expect(ultReadyText(NAMES)).toBe('Your ultimate is ready. Press <kbd>E</kbd>: Cinderfall.');
    expect(cameraTipText()).toContain('<kbd>V</kbd>');
    expect(cameraTipText()).toContain('mouse wheel');
    for (const goal of goals) expect(goal.done).toBe(false);
  });

  it('shows the camera toggle tip after basic combat steps and hides it once finished', () => {
    const guide = new Guide('skirmish', NAMES);
    expect(shouldShowCameraTip(guide.goals)).toBe(false);
    guide.see(still({ moved: WALK }));
    expect(shouldShowCameraTip(guide.goals)).toBe(false);
    guide.see(still({ hit: true }));
    expect(shouldShowCameraTip(guide.goals)).toBe(true);
    guide.see(still({ jumped: true, used: new Set<GuideSlot>(['alt', 'q', 'f', 'ult']) }));
    expect(guide.finished).toBe(true);
    expect(shouldShowCameraTip(guide.goals)).toBe(false);
  });
});

describe('the guide', () => {
  it('counts walking up until it is enough', () => {
    const guide = new Guide('skirmish', NAMES);
    expect(guide.see(still({ moved: WALK / 2 }))).toEqual([]);
    expect(guide.current?.id).toBe('move');
    expect(guide.see(still({ moved: WALK / 2 }))).toEqual(['move']);
    expect(guide.current?.id).toBe('jump');
  });

  it('ticks off goals in any order, and points at the first not done', () => {
    const guide = new Guide('emberRun', NAMES);
    expect(guide.see(still({ used: new Set<GuideSlot>(['q', 'ult']), jumped: true }))).toEqual(['jump', 'q', 'ult']);
    expect(guide.current?.id).toBe('move');
    expect(guide.finished).toBe(false);
  });

  it('counts leaving the gate once the run out of it is over', () => {
    const guide = new Guide('emberRun', NAMES);
    // Standing in the gate, not yet running: nothing.
    expect(guide.see(still())).toEqual([]);
    // Running at double speed toward the fight: not yet.
    expect(guide.see(still({ hasty: true }))).toEqual([]);
    // Near the fight, back to the usual pace: done.
    expect(guide.see(still())).toEqual(['leave']);
  });

  it('is finished once everything is done, and has nothing more to point at', () => {
    const guide = new Guide('stronghold', NAMES);
    guide.see(still({ hasty: true }));
    const ticked = guide.see(still({ moved: WALK, jumped: true, hit: true, used: new Set<GuideSlot>(['alt', 'q', 'f', 'ult']), inRing: true }));
    expect(ticked).toEqual(['move', 'jump', 'leave', 'hit', 'alt', 'q', 'f', 'ring', 'ult']);
    expect(guide.finished).toBe(true);
    expect(guide.current).toBeNull();
    // Nothing is ticked twice.
    expect(guide.see(still({ jumped: true }))).toEqual([]);
  });

  it("carries over what was done to a new hero, but not the old hero's buttons", () => {
    const before = new Guide('emberRun', NAMES);
    before.see(still({ moved: 3, hasty: true }));
    before.see(still({ jumped: true, hit: true, inRing: true, used: new Set<GuideSlot>(['alt', 'f']) }));
    const after = new Guide('emberRun', { ...NAMES, alt: 'Frost Lance' });
    after.carry(before);
    expect(after.goals.filter((g) => g.done).map((g) => g.id)).toEqual(['jump', 'leave', 'hit', 'ring']);
    // The walking already done counts toward the rest.
    expect(after.see(still({ moved: WALK - 3 }))).toEqual(['move']);
  });
});

describe('whether the guide has been seen', () => {
  const store = () => {
    const kept = new Map<string, string>();
    return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  };

  it('is new until seen through or turned down', () => {
    const s = store();
    expect(guideState(s)).toBe('new');
    keepGuideState('skipped', s);
    expect(guideState(s)).toBe('skipped');
    keepGuideState('done', s);
    expect(guideState(s)).toBe('done');
  });

  it('does no harm where nothing can be kept', () => {
    expect(guideState(null)).toBe('new');
    expect(() => keepGuideState('done', { setItem: () => { throw new Error('full'); } })).not.toThrow();
    expect(guideState({ getItem: () => 'nonsense' })).toBe('new');
    // Some browsers hand storage over and then refuse every read of it. The game must still start.
    expect(guideState({ getItem: () => { throw new Error('The operation is insecure.'); } })).toBe('new');
  });
});
