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
import { CALL_LINES, CRY_TAKES, type CryKind, type LineKind, callTakesOf, linePath, linesFor, takesOf } from './voices';

beforeAll(async () => {
  await initPhysics();
});

const BODIES: readonly Body[] = ['male', 'female'];

describe('the voices', () => {
  it('have every line and every cry on disk, for both versions of every hero', () => {
    for (const hero of HERO_IDS) {
      for (const body of BODIES) {
        for (const [kind, takes] of takesOf(hero)) {
          for (let n = 0; n < takes; n++) {
            const file = `public/assets/${linePath(hero, body, kind, n)}`;
            expect(existsSync(file), file).toBe(true);
          }
        }
      }
    }
  });

  it('have every team call on disk, for both versions of every hero, each in the hero\'s own words', () => {
    for (const hero of HERO_IDS) {
      expect(callTakesOf(hero).map(([kind]) => kind).sort()).toEqual(Object.keys(CALL_LINES.warrior).sort());
      for (const body of BODIES) {
        for (const [kind] of callTakesOf(hero)) {
          const file = `public/assets/${linePath(hero, body, kind, 0)}`;
          expect(existsSync(file), file).toBe(true);
        }
      }
    }
    expect(linesFor('rogue', 'heal')).toEqual([0]);
  });

  it('may use any take of a cry', () => {
    for (const kind of Object.keys(CRY_TAKES) as CryKind[]) expect(linesFor('druid', kind)).toEqual([...Array(CRY_TAKES[kind]).keys()]);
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
    const spoken: Array<{ speaker: number; kind: LineKind; at: unknown; form?: string; side?: string }> = [];
    const cries: Array<{ speaker: number; kind: CryKind; at: unknown; tick: number; alive: boolean; stance: string }> = [];
    let session: Session | null = null;
    const audio = new Proxy({}, {
      get: (_, name: string) => (...args: unknown[]) => {
        if (name === 'speak') spoken.push({ speaker: args[0] as number, kind: args[3] as LineKind, at: args[4], form: (args[5] as { form?: string })?.form, side: (args[5] as { side?: string })?.side });
        if (name === 'cry') {
          const u = session!.sim.unit(args[0] as number)!;
          cries.push({ speaker: u.id, kind: args[3] as CryKind, at: args[4], tick: session!.sim.tick, alive: u.alive, stance: u.hero!.stance });
        }
        return true;
      },
    }) as unknown as GameAudio;
    session = new Session({ mode: 'skirmish', hero: 'warrior', body: 'female' }, 3);
    // The player's idle hero stands in the middle of the yard, where the fighting is, rather than at home behind the screen.
    const mine = session.me.unit;
    mine.pos = { ...mine.pos, z: -4 };
    mine.prevPos = { ...mine.pos };
    const director = new SoundDirector(audio);
    const ctx = { sim: session.sim, me: session.me.unit };
    let ultsUsed = 0;
    const meters = new Map<number, number>();
    for (let i = 0; i < TICK_RATE * 90 && !session.over; i++) {
      const events = session.step(NO_INPUT);
      for (const u of session.sim.units) {
        if (!u.hero) continue;
        const before = meters.get(u.id) ?? 0;
        // A full meter emptied at once is an ultimate used. Not always to nothing: one that strikes on the tick it
        // is used (Starfall Ride) wins a little back from its own blow at once.
        if (before >= 100 && u.hero.ult < 50 && u.alive) ultsUsed++;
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
    // Each call and last word says whose side the speaker is on, for the subtitles.
    for (const s of spoken.filter((s) => s.kind === 'ult' || s.kind === 'fall')) {
      const u = session.sim.unit(s.speaker)!;
      expect(s.side).toBe(u.id === session.me.unit.id ? 'own' : session.sim.isEnemy(session.me.unit, u) ? 'enemy' : 'ally');
    }
    expect(spoken.some((s) => s.side === 'enemy')).toBe(true);
    // The player's own "ready" is theirs alone, and has no place.
    for (const s of spoken.filter((s) => s.kind === 'ready')) {
      expect(s.speaker).toBe(session.me.unit.id);
      expect(s.at).toBeNull();
    }
    // Heroes cry out when hurt and grunt with effort, only in their own shape and in plain sight, and never in a rush of cries.
    expect(cries.some((c) => c.kind === 'hurt')).toBe(true);
    expect(cries.some((c) => c.kind === 'effort')).toBe(true);
    for (const c of cries) {
      expect(c.alive).toBe(true);
      expect(['', 'shield']).toContain(c.stance);
      expect(c.at === null).toBe(c.speaker === session.me.unit.id);
    }
    const bySpeaker = new Map<number, number[]>();
    for (const c of cries) bySpeaker.set(c.speaker, [...(bySpeaker.get(c.speaker) ?? []), c.tick]);
    for (const ticks of bySpeaker.values()) ticks.slice(1).forEach((t, i) => expect(t - ticks[i]!).toBeGreaterThanOrEqual(0.4 * TICK_RATE - 1));
  });
});
