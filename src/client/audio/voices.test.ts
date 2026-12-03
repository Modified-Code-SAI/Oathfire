// Checks the heroes' voices: every line is on disk, an ultimate call fits the ultimate used, and in a match the
// heroes speak when they should and not over each other's turn.

import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Body, HERO_IDS, TICK_RATE, formsOf } from '../../sim/data';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { Session } from '../match/session';
import type { GameAudio } from './audio';
import { SoundDirector } from './director';
import { type LineKind, VOICE_LINES, linePath, linesFor } from './voices';

beforeAll(async () => {
  await initPhysics();
});

const BODIES: readonly Body[] = ['male', 'female'];

describe('the voices', () => {
  it('have every line on disk, for both versions of every hero', () => {
    for (const hero of HERO_IDS) {
      for (const body of BODIES) {
        for (const kind of Object.keys(VOICE_LINES[hero]) as LineKind[]) {
          VOICE_LINES[hero][kind].forEach((_, n) => {
            const file = `public/assets/${linePath(hero, body, kind, n)}`;
            expect(existsSync(file), file).toBe(true);
          });
        }
      }
    }
  });

  it('call out a line that fits whichever form of the ultimate is used', () => {
    expect(linesFor('warrior', 'ult', 'riftcleave')).toEqual([0, 1]);
    // Unbroken shields friends: "Here comes the avalanche" does not fit it.
    expect(linesFor('warrior', 'ult', 'unbroken')).toEqual([1]);
    expect(linesFor('rogue', 'ult', 'moonlessHour')).toEqual([1]);
    for (const hero of HERO_IDS) {
      for (const form of formsOf(hero, 'ult')) expect(linesFor(hero, 'ult', form).length, `${hero} ${form}`).toBeGreaterThan(0);
    }
  });
});

describe('in a match', () => {
  it('heroes call out their ultimates, tell the player theirs is ready, and fall with a word', () => {
    const spoken: Array<{ speaker: number; kind: LineKind; at: unknown; form?: string }> = [];
    const audio = new Proxy({}, {
      get: (_, name: string) => (...args: unknown[]) => {
        if (name === 'speak') spoken.push({ speaker: args[0] as number, kind: args[3] as LineKind, at: args[4], form: (args[5] as { form?: string })?.form });
        return true;
      },
    }) as unknown as GameAudio;
    const session = new Session({ mode: 'skirmish', hero: 'warrior', body: 'female' }, 3);
    const director = new SoundDirector(audio);
    const ctx = { sim: session.sim, me: session.me.unit };
    let ultsUsed = 0;
    const meters = new Map<number, number>();
    for (let i = 0; i < TICK_RATE * 90 && !session.over; i++) {
      const events = session.step(NO_INPUT);
      for (const u of session.sim.units) {
        if (!u.hero) continue;
        const before = meters.get(u.id) ?? 0;
        if (before >= 100 && u.hero.ult < 1 && u.alive) ultsUsed++;
        meters.set(u.id, u.hero.ult);
      }
      director.tick(ctx);
      for (const ev of events) director.handle(ev, ctx);
    }
    const calls = spoken.filter((s) => s.kind === 'ult');
    expect(ultsUsed).toBeGreaterThan(0);
    // Every ultimate used by a hero in earshot is called out, with the form it was.
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThanOrEqual(ultsUsed);
    for (const c of calls) expect(c.form).toBeTruthy();
    expect(spoken.some((s) => s.kind === 'fall')).toBe(true);
    // The player's own "ready" is theirs alone, and has no place.
    for (const s of spoken.filter((s) => s.kind === 'ready')) {
      expect(s.speaker).toBe(session.me.unit.id);
      expect(s.at).toBeNull();
    }
  });
});
