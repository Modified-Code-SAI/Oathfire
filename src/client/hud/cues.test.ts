import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Unit } from '../../sim/types';
import { Denials, FIRST_BEAT, HARM_FROM, HUD_MIDDLE, HUD_SIZES, HUD_SMALLEST, HUD_WIDE, type HudSize, type HudWidth, LOW_HEALTH, type Readiness, SECOND_BEAT, WAY_AIM, WAY_BOX, bearingTo, countAt, declutter, formName, hudInset, hudScale, lowHealthAt, lowHealthGlow, lowHealthRate, paintingFor, recapOf, wayGives } from './cues';

describe('how big the display is drawn', () => {
  const size = (width: number, height: number, chosen: HudSize, fit: HudWidth = '16:9'): number => hudScale(width, height, chosen, fit).size;

  it('is drawn as made on a 1080 screen at the middle size, and larger or smaller as chosen', () => {
    expect(hudScale(1920, 1080, 'medium', '16:9')).toEqual({ size: 1, words: 1, lines: 3 });
    expect(size(1920, 1080, 'small')).toBe(0.85);
    expect(size(1920, 1080, 'large')).toBe(1.15);
    expect(size(1920, 1080, 'larger')).toBe(1.3);
  });

  it('keeps the words in the middle at their size whatever size is chosen', () => {
    for (const chosen of HUD_SIZES) expect(hudScale(1920, 1080, chosen, '16:9').words).toBe(1);
  });

  it('grows with a taller screen, so it takes the same share of it', () => {
    expect(size(2560, 1440, 'medium')).toBeCloseTo(1440 / 1080, 2);
    expect(hudScale(3840, 2160, 'medium', '16:9')).toEqual({ size: 2, words: 2, lines: 3 });
    // Austin's screen: 5120 by 1440 at a scale of 1.25, which the page sees as 4096 by 1152.
    expect(size(4096, 1152, 'medium')).toBe(1.07);
    expect(size(4096, 1152, 'larger')).toBe(1.39);
  });

  it('never grows past the room the screen has, across or below the words in the middle', () => {
    for (const [width, height] of [[1280, 720], [1366, 768], [1536, 864], [1600, 900], [1920, 1080], [2560, 1080], [4096, 1152], [3440, 1440], [1280, 1024]] as const) {
      for (const fit of ['16:9', '21:9', 'full'] as const) {
        const frame = width - 2 * hudInset(width, height, fit);
        for (const chosen of HUD_SIZES) {
          const s = hudScale(width, height, chosen, fit);
          expect(s.size).toBeGreaterThanOrEqual(HUD_SMALLEST);
          expect(s.size * HUD_WIDE).toBeLessThanOrEqual(frame + 6);
          expect(HUD_MIDDLE.words * s.words + HUD_MIDDLE.ultimate * s.size).toBeLessThanOrEqual(height / 2 + 2);
        }
      }
    }
  });

  it('is as wide as what stands along the bottom: the health plate with its portrait, the ultimate, the buttons', () => {
    // Read from the style sheets, so that this width follows them. The plate grew by the portrait's width when the
    // oath's medal was put beside it, and the width did not: in a window narrow for its height (half a monitor, say)
    // the ultimate's dial stood over the end of the health bar and its numbers.
    const css = ['./hud.css', '../oath/medal.css'].map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n');
    const px = (rule: RegExp): number => Number(rule.exec(css)?.[1] ?? Number.NaN);
    const plate = px(/^\.plate \{[^}]*left: calc\((\d+)px/m) + px(/^\.plate\.sworn \{ padding-left: (\d+)px/m) + px(/^\.plate \{[^}]*width: (\d+)px/m);
    const dial = px(/^\.ult \{[^}]*width: (\d+)px/m);
    const buttons = px(/^\.kit \{[^}]*right: calc\((\d+)px/m) + 4 * px(/^\.tile \{\s*[^}]*width: (\d+)px/m) + 3 * px(/^\.kit \{[^}]*gap: (\d+)px/m);
    expect(plate).toBe(540);
    expect(dial).toBe(104);
    expect(buttons).toBe(334);
    // A little clear between each and the dial in the middle.
    expect(HUD_WIDE / 2).toBeGreaterThanOrEqual(plate + dial / 2 + 12);
    expect(HUD_WIDE / 2).toBeGreaterThanOrEqual(buttons + dial / 2 + 12);
  });

  it('shrinks to fit a short screen, and goes no larger there whatever is chosen', () => {
    const medium = hudScale(1280, 720, 'medium', '16:9');
    expect(medium.size).toBeLessThan(1);
    expect(medium.words).toBeLessThan(1);
    expect(medium.lines).toBe(2);
    expect(size(1280, 720, 'larger')).toBe(medium.size);
    expect(size(1280, 720, 'small')).toBeLessThanOrEqual(medium.size);
  });

  it('shows two lines of subtitles rather than three where a third would reach the middle', () => {
    expect(hudScale(1920, 1080, 'medium', '16:9').lines).toBe(3);
    expect(hudScale(1920, 1080, 'larger', '16:9').lines).toBe(2);
  });

  it('is never larger for a smaller size chosen', () => {
    for (const [width, height] of [[1280, 720], [1600, 900], [1920, 1080], [4096, 1152], [3840, 2160]] as const) {
      const scales = HUD_SIZES.map((chosen) => size(width, height, chosen));
      for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeGreaterThanOrEqual(scales[i - 1]!);
    }
  });
});

describe('where the display sits on a wide screen', () => {
  it('fills a 16:9 screen, or a narrower one, whatever the setting', () => {
    for (const fit of ['16:9', '21:9', 'full'] as const) {
      expect(hudInset(1920, 1080, fit)).toBe(0);
      expect(hudInset(1280, 1024, fit)).toBe(0);
    }
  });

  it('keeps to the middle 16:9 of a 32:9 screen: a quarter of the width in from each side', () => {
    // Austin's screen: 5120 by 1440 at a scale of 1.25, which the page sees as 4096 by 1152.
    expect(hudInset(4096, 1152, '16:9')).toBe(1024);
    expect(hudInset(4096, 1152, '21:9')).toBe(665);
    expect(hudInset(4096, 1152, 'full')).toBe(0);
  });

  it('brings a 21:9 screen in only when asked to keep to 16:9', () => {
    expect(hudInset(3440, 1440, '16:9')).toBe(440);
    expect(hudInset(3440, 1440, '21:9')).toBe(0);
    expect(hudInset(2560, 1080, '21:9')).toBe(0);
  });
});

describe('the arcs that point to whoever hurt the player', () => {
  it('points ahead, right, left and behind for a player facing along -z', () => {
    expect(bearingTo(0, -10, 0, 0, 0)).toBeCloseTo(0);
    expect(bearingTo(10, 0, 0, 0, 0)).toBeCloseTo(Math.PI / 2);
    expect(bearingTo(-10, 0, 0, 0, 0)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(bearingTo(0, 10, 0, 0, 0))).toBeCloseTo(Math.PI);
  });

  it('swings round as the player turns toward the attacker, and points ahead once they face them', () => {
    // An attacker to the right. Yaw grows to the left, so turning right is a falling yaw.
    const before = bearingTo(10, 0, 0, 0, 0);
    const halfway = bearingTo(10, 0, 0, 0, -Math.PI / 4);
    const facing = bearingTo(10, 0, 0, 0, -Math.PI / 2);
    expect(halfway).toBeLessThan(before);
    expect(halfway).toBeGreaterThan(0);
    expect(facing).toBeCloseTo(0);
  });

  it('measures from where the player stands, not from the middle of the map', () => {
    expect(bearingTo(20, -5, 20, 5, 0)).toBeCloseTo(0);
  });
});

describe('the low-health warning', () => {
  it('stays dark while health is above the line, and while the hero is down', () => {
    for (let t = 0; t < 3; t += 0.05) {
      expect(lowHealthGlow(1, t)).toBe(0);
      expect(lowHealthGlow(LOW_HEALTH, t)).toBe(0);
      expect(lowHealthGlow(0, t)).toBe(0);
    }
  });

  it('beats between a floor that never goes away and a peak, never past full', () => {
    const glows = Array.from({ length: 200 }, (_, i) => lowHealthGlow(0.2, i / 100));
    expect(Math.min(...glows)).toBeGreaterThan(0.2);
    expect(Math.max(...glows)).toBeLessThanOrEqual(1);
    expect(Math.max(...glows) - Math.min(...glows)).toBeGreaterThan(0.3);
  });

  it('beats harder and faster the lower health goes', () => {
    const peaks = (share: number): { top: number; beats: number } => {
      let top = 0, beats = 0, rising = false, last = 0;
      for (let i = 0; i < 1000; i++) {
        const g = lowHealthGlow(share, i / 200);
        top = Math.max(top, g);
        if (g < last && rising) beats++;
        rising = g > last;
        last = g;
      }
      return { top, beats };
    };
    const edge = peaks(0.3), near = peaks(0.05);
    expect(near.top).toBeGreaterThan(edge.top);
    expect(near.beats).toBeGreaterThan(edge.beats);
  });
});

const ready = (more: Partial<Readiness> = {}): Readiness => ({
  alive: true,
  cooldown: { alt: 0, q: 0, f: 0 },
  chargesMax: { alt: 1, q: 1, f: 1 },
  charges: { alt: 1, q: 1, f: 1 },
  ult: 40,
  stance: '',
  timed: false,
  targeting: false,
  ...more,
});

describe('a button pressed before it is ready', () => {
  it('is told off a moment later when the rules did nothing with it', () => {
    const d = new Denials();
    d.press('q', ready({ cooldown: { alt: 0, q: 4, f: 0 } }));
    expect(d.update(0.05)).toEqual([]);
    expect(d.update(0.05)).toEqual(['q']);
    expect(d.update(0.5)).toEqual([]);
  });

  it('is not told off when the rules answered it: a second step, a stance let go', () => {
    const d = new Denials();
    d.press('f', ready({ cooldown: { alt: 0, q: 0, f: 6 } }));
    d.answered('f');
    expect(d.update(0.2)).toEqual([]);
  });

  it('is never told off when it was ready, nearly ready, or one of several uses was in hand', () => {
    const d = new Denials();
    d.press('q', ready());
    d.press('f', ready({ cooldown: { alt: 0, q: 0, f: 0.1 } }));
    d.press('alt', ready({ cooldown: { alt: 5, q: 0, f: 0 }, chargesMax: { alt: 3, q: 1, f: 1 }, charges: { alt: 1, q: 1, f: 1 } }));
    expect(d.update(0.5)).toEqual([]);
  });

  it('tells off the ultimate pressed before it is full, but not once full, nor in a borrowed shape', () => {
    const d = new Denials();
    d.press('ult', ready({ ult: 99 }));
    expect(d.update(0.2)).toEqual(['ult']);
    d.press('ult', ready({ ult: 100 }));
    d.press('ult', ready({ ult: 20, stance: 'bear' }));
    expect(d.update(0.2)).toEqual([]);
  });

  it('says nothing while the hero is down, choosing where to call their ultimate, or on a clock', () => {
    const d = new Denials();
    d.press('q', ready({ alive: false, cooldown: { alt: 0, q: 4, f: 0 } }));
    d.press('alt', ready({ targeting: true, cooldown: { alt: 4, q: 0, f: 0 } }));
    d.press('f', ready({ timed: true, cooldown: { alt: 0, q: 0, f: 4 } }));
    expect(d.update(0.5)).toEqual([]);
  });

  it('gives a press online longer to be answered', () => {
    const d = new Denials();
    d.press('q', ready({ cooldown: { alt: 0, q: 4, f: 0 } }), 0.3);
    expect(d.update(0.2)).toEqual([]);
    expect(d.update(0.15)).toEqual(['q']);
  });
});

describe('the painting shown for the blow that felled a hero', () => {
  it('is the ability itself when it is one a button carries', () => {
    expect(paintingFor('cinderBolt')).toBe('cinderBolt');
    expect(paintingFor('returningAxe')).toBe('returningAxe');
  });

  it('is the ability it came from for harm named apart: a bleed, a splash, a thrall', () => {
    expect(paintingFor('bleed')).toBe('barbedKnives');
    expect(paintingFor('cinderBurst')).toBe('cinderBolt');
    expect(paintingFor('thrall')).toBe('raiseThralls');
    for (const [, from] of Object.entries(HARM_FROM)) {
      expect(paintingFor(from), from).toBe(from);
      expect(existsSync(`public/assets/icons/${from}.webp`), from).toBe(true);
    }
  });

  it('is none for harm that comes from no ability', () => {
    expect(paintingFor('fall')).toBeNull();
    expect(paintingFor('test')).toBeNull();
  });
});

describe('the marks for who stands at the objective', () => {
  const hero = (team: number, x: number, more: Partial<Unit> = {}): Unit =>
    ({ id: Math.random(), team, alive: true, removed: false, hero: {}, pos: { x, y: 0, z: 0 }, ...more }) as unknown as Unit;

  it('counts the living heroes of each side within reach, from the player’s side of it', () => {
    const units = [hero(0, 1), hero(0, 2), hero(1, -1), hero(1, 9), hero(0, 3, { alive: false })];
    expect(countAt(units, { x: 0, y: 0, z: 0 }, 4.5, 0, () => false)).toEqual([2, 1]);
    expect(countAt(units, { x: 0, y: 0, z: 0 }, 4.5, 1, () => false)).toEqual([1, 2]);
  });

  it('leaves out summons, heroes on another level, and a hidden foe, but never a hidden friend', () => {
    const summon = { ...hero(1, 0), hero: undefined } as Unit;
    const above = hero(1, 0, { pos: { x: 0, y: 6, z: 0 } } as Partial<Unit>);
    const hiddenFoe = hero(1, 1);
    const hiddenFriend = hero(0, 1);
    const hidden = (u: Unit): boolean => u === hiddenFoe || u === hiddenFriend;
    expect(countAt([summon, above, hiddenFoe, hiddenFriend], { x: 0, y: 0, z: 0 }, 4.5, 0, hidden)).toEqual([1, 0]);
  });
});

describe('names over heads in a crowd', () => {
  const box = (x: number, y: number) => ({ x, y, half: 45, up: 22, down: 8 });

  it('leaves tags that do not touch where they are', () => {
    expect(declutter([box(100, 300), box(400, 300), box(100, 100)], 60)).toEqual([0, 0, 0]);
  });

  it('lifts a later tag just clear above an earlier one it would cover', () => {
    const [a, b] = declutter([box(500, 300), box(520, 305)], 60);
    expect(a).toBe(0);
    // Its bottom (305 + 8 - lift) sits 2 px above the first one's top (300 - 22).
    expect(b).toBe(305 + 8 - (300 - 22) + 2);
  });

  it('stacks three heads in a huddle one above another', () => {
    const lifts = declutter([box(500, 300), box(505, 300), box(495, 300)], 100);
    expect(lifts[0]).toBe(0);
    expect(lifts[1]).toBe(32);
    expect(lifts[2]).toBe(64);
  });

  it('gives up on a tag that would have to climb too far, so it can drop its name instead', () => {
    expect(declutter([box(500, 300), box(505, 300), box(495, 300)], 40)).toEqual([0, 32, -1]);
  });
});

describe('the objective\'s mark stepping out of the fight\'s way', () => {
  const tag = (x: number, y: number) => ({ x, y, half: 45, up: 22, down: 8 });

  it('stays bright away from the crosshair with no tag under it', () => {
    expect(wayGives({ x: 400, y: 300 }, 1920, 1080, [tag(1200, 600)])).toBe(false);
  });

  it('steps back by the crosshair, however wide the screen', () => {
    expect(wayGives({ x: 960 + 1080 * WAY_AIM - 2, y: 540 }, 1920, 1080, [])).toBe(true);
    expect(wayGives({ x: 960 + 1080 * WAY_AIM + 2, y: 540 }, 1920, 1080, [])).toBe(false);
    expect(wayGives({ x: 2048, y: 576 + 1152 * WAY_AIM - 2 }, 4096, 1152, [])).toBe(true);
  });

  it('steps back over a hero\'s name and health, and its distance under it counts too', () => {
    // The tag sits just under the diamond, where the distance is written.
    expect(wayGives({ x: 400, y: 300 }, 1920, 1080, [tag(410, 300 + WAY_BOX.down + 10)])).toBe(true);
    // Just past the tag's side, or well below the distance, it is clear.
    expect(wayGives({ x: 400, y: 300 }, 1920, 1080, [tag(400 + 45 + WAY_BOX.half + 1, 300)])).toBe(false);
    expect(wayGives({ x: 400, y: 300 }, 1920, 1080, [tag(400, 300 + WAY_BOX.down + 22 + 1)])).toBe(false);
  });
});

describe('the account of what brought the player down', () => {
  const at = 100;
  it('adds up each foe\u2019s harm in the last moments, most first, naming the ability that did most', () => {
    const recap = recapOf([
      { by: 7, ability: 'hurledAxe', amount: 120, at: 95 },
      { by: 7, ability: 'bullRush', amount: 60, at: 96 },
      { by: 7, ability: 'hurledAxe', amount: 120, at: 99 },
      { by: 9, ability: 'cinderBolt', amount: 400, at: 98 },
      { by: 4, ability: 'bleed', amount: 30, at: 97 },
    ], at);
    expect(recap).toEqual([
      { by: 9, total: 400, ability: 'cinderBolt' },
      { by: 7, total: 300, ability: 'hurledAxe' },
      { by: 4, total: 30, ability: 'bleed' },
    ]);
  });

  it('forgets harm from long before, and keeps to the few who did most', () => {
    const recap = recapOf([
      { by: 1, ability: 'a', amount: 999, at: 80 },
      { by: 2, ability: 'a', amount: 10, at: 99 },
      { by: 3, ability: 'a', amount: 20, at: 99 },
      { by: 4, ability: 'a', amount: 30, at: 99 },
      { by: 5, ability: 'a', amount: 40, at: 99 },
    ], at);
    expect(recap.map((r) => r.by)).toEqual([5, 4, 3]);
  });

  it('names a painted ability as the game does, and nothing for one no hero carries', () => {
    expect(formName('returningAxe')).toBe('Returning Axe');
    expect(formName('cinderBolt').length).toBeGreaterThan(0);
    expect(formName('test')).toBe('');
  });
});

describe('the heartbeat at low health', () => {
  it('beats only while health is low, faster the lower it goes', () => {
    expect(lowHealthRate(1)).toBe(0);
    expect(lowHealthRate(LOW_HEALTH)).toBe(0);
    expect(lowHealthRate(0)).toBe(0);
    expect(lowHealthRate(LOW_HEALTH * 0.99)).toBeCloseTo(1, 1);
    expect(lowHealthRate(0.01)).toBeGreaterThan(1.8);
    expect(lowHealthRate(0.1)).toBeGreaterThan(lowHealthRate(0.3));
  });

  it('is heard with the red: the first knock as it comes to its height, the second while it is still falling', () => {
    const at = (phase: number): number => lowHealthAt(0.2, phase);
    const steps = Array.from({ length: 100 }, (_, i) => i / 100);
    const top = steps.reduce((a, b) => (at(b) > at(a) ? b : a));
    expect(Math.abs(top - FIRST_BEAT)).toBeLessThan(0.05);
    expect(SECOND_BEAT).toBeGreaterThan(top);
    expect(at(SECOND_BEAT)).toBeGreaterThan(at(0.9));
  });

  it('glows the same through the clock as through its own place in the beat', () => {
    for (const t of [0.1, 0.77, 3.3]) expect(lowHealthGlow(0.2, t)).toBeCloseTo(lowHealthAt(0.2, (t * lowHealthRate(0.2)) % 1));
  });
});
