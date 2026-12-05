// Emotes: which there are, how often a player may make one, what each plays on a hero's body, how the wheel
// picks one, and how far back the camera stands for the line-up at the end of a match.

import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../src/sim/data';
import { EMOTES, EMOTE_IDS, EmoteLimiter, isEmoteId } from '../src/sim/emotes';
import { emoteMove, emoteName, victoryPose } from '../src/client/emotes/emotes';
import { emotePick } from '../src/client/emotes/wheel';
import { EMOTE_MOVES, HELD_MOVES, LOOPED_MOVES, SIGNATURES } from '../src/client/render/emoteMoves';
import { LINE, lineDistance } from '../src/client/menu/stage';

describe('emoting', () => {
  it('lets a couple through at once, then one each time the wait comes round', () => {
    const limit = new EmoteLimiter();
    const through = Array.from({ length: EMOTES.burst + 2 }, () => limit.allow(5));
    expect(through).toEqual([...new Array(EMOTES.burst).fill(true), false, false]);
    expect(limit.allow(5 + EMOTES.refill * 0.5)).toBe(false);
    expect(limit.allow(5 + EMOTES.refill * 1.01)).toBe(true);
  });

  it('knows its emotes and nothing else', () => {
    for (const id of EMOTE_IDS) expect(isEmoteId(id)).toBe(true);
    expect(isEmoteId('sing')).toBe(false);
    expect(isEmoteId(2)).toBe(false);
    expect(isEmoteId(null)).toBe(false);
  });

  it('plays a move every hero has for each emote, held or looped as the move is', () => {
    for (const hero of HERO_IDS) {
      for (const id of EMOTE_IDS) {
        const [move, how] = emoteMove(hero, id);
        // Cheer is the shared clip that raises the weapon; every other emote is a move made in code.
        if (id === 'cheer') expect(move).toBe('victory');
        else expect(EMOTE_MOVES[move], `${hero} ${id}`).toBeDefined();
        expect(how).toBe(HELD_MOVES.has(move) ? 'hold' : LOOPED_MOVES.has(move) ? 'loop' : 'once');
        expect(emoteName(hero, id).length).toBeGreaterThan(0);
      }
      expect(emoteName(hero, 'own')).toBe(SIGNATURES[hero].name);
      expect(EMOTE_MOVES[victoryPose(hero)]).toBeDefined();
    }
    // Each hero's own gesture has a name of its own.
    expect(new Set(HERO_IDS.map((h) => SIGNATURES[h].name)).size).toBe(HERO_IDS.length);
  });
});

describe('the emote wheel', () => {
  it('picks nothing near the middle, and the emote round the ring the pointer leans to', () => {
    expect(emotePick(0, 0)).toBeNull();
    expect(emotePick(10, -10)).toBeNull();
    // Clockwise from the top, as the wheel draws them; y grows downwards.
    const step = (Math.PI * 2) / EMOTE_IDS.length;
    EMOTE_IDS.forEach((id, i) => {
      const a = -Math.PI / 2 + i * step;
      expect(emotePick(Math.cos(a) * 80, Math.sin(a) * 80)).toBe(id);
      // Anywhere within its wedge.
      const b = a + step * 0.45;
      expect(emotePick(Math.cos(b) * 80, Math.sin(b) * 80)).toBe(id);
    });
  });
});

describe('the line-up at the end of a match', () => {
  it('stands everyone apart, the first at the point and the rest a pair at a time further back', () => {
    expect(LINE[0]).toEqual([0, 0]);
    for (let i = 1; i < LINE.length; i += 2) {
      expect(LINE[i]![0]).toBeCloseTo(-LINE[i + 1]![0]);
      expect(LINE[i]![1]).toBe(LINE[i + 1]![1]);
      expect(LINE[i]![1]).toBeGreaterThan(LINE[i - 1]![1]);
    }
    for (let i = 0; i < LINE.length; i++)
      for (let j = i + 1; j < LINE.length; j++) expect(Math.hypot(LINE[i]![0] - LINE[j]![0], LINE[i]![1] - LINE[j]![1])).toBeGreaterThan(1);
  });

  it('stands the camera back far enough to fit the line-up, and no nearer or further than it should', () => {
    const fov = 38, aspect = 16 / 9, room = 0.3, halfSpan = 3;
    const d = lineDistance(halfSpan, room, aspect, fov);
    // Seen from there, the line-up reaches no further than the room it has.
    const across = halfSpan / d / (2 * Math.tan(((fov / 2) * Math.PI) / 180) * aspect);
    expect(across).toBeLessThanOrEqual(room + 1e-9);
    // A wider screen lets it stand nearer, but never so near that the heroes' heads are cut off.
    expect(lineDistance(halfSpan, room, 32 / 9, fov)).toBeLessThan(d);
    expect(lineDistance(0.5, 0.5, 5, fov)).toBeGreaterThan(5);
    expect(lineDistance(10, 0.05, 1, fov)).toBeLessThanOrEqual(11);
  });
});
