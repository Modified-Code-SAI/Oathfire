// A player's progress as their account keeps it, and how it travels to and from Firestore.

import { describe, expect, it } from 'vitest';
import { formsOf } from '../src/sim/data';
import { type Fetch, SaveError, fromValue, progressOf, readSave, saveAddress, saveFields, toValue, writeSave } from '../src/sim/net/firestore';
import { FORM_COST, MOST_POINTS, type Progress, cleanProgress, earnedBuild, emptyProgress, mergeProgress, sameProgress } from '../src/sim/progress';

const [cinderBolt, sparkFan, lingeringCinder] = formsOf('pyromancer', 'primary') as [string, string, string];
const [, returningAxe] = formsOf('warrior', 'primary') as [string, string];
const frostRing = formsOf('pyromancer', 'q')[0]!;
const thirdQ = formsOf('pyromancer', 'q')[2]!;

const progress = (p: Partial<Progress> = {}): Progress => ({ ...emptyProgress(), ...p });

describe('putting two copies of progress together', () => {
  it('keeps the better trial time of the two, and drops one that is not a time', () => {
    const here = progress({ heroes: { druid: { earned: [], total: 0, chosen: {}, trial: 31.4 }, cleric: { earned: [], total: 0, chosen: {}, trial: 18 } } });
    const there = progress({ heroes: { druid: { earned: [], total: 0, chosen: {}, trial: 27.9 }, rogue: { earned: [], total: 0, chosen: {}, trial: 24.2 } } });
    const merged = mergeProgress(here, there);
    expect([merged.heroes.druid!.trial, merged.heroes.cleric!.trial, merged.heroes.rogue!.trial]).toEqual([27.9, 18, 24.2]);
    expect(mergeProgress(progress({ heroes: { druid: { earned: [], total: 0, chosen: {} } } }), progress()).heroes.druid!.trial).toBeUndefined();
    const read = cleanProgress({ heroes: { druid: { trial: 'fast' }, rogue: { trial: -3 }, cleric: { trial: 21.26 } } });
    expect([read.heroes.druid!.trial, read.heroes.rogue!.trial, read.heroes.cleric!.trial]).toEqual([undefined, undefined, 21.3]);
  });

  it('keeps every form earned in either, and the larger count of points', () => {
    const here = progress({ heroes: { pyromancer: { earned: [sparkFan], total: 150, chosen: { primary: sparkFan } } } });
    const there = progress({ heroes: { pyromancer: { earned: [thirdQ], total: 120, chosen: { q: thirdQ } }, warrior: { earned: [returningAxe], total: 100, chosen: {} } } });
    const merged = mergeProgress(here, there);
    expect(merged.heroes.pyromancer!.earned.sort()).toEqual([sparkFan, thirdQ].sort());
    // Two forms are worth 200: earned on two computers, neither is taken back.
    expect(merged.heroes.pyromancer!.total).toBe(2 * FORM_COST);
    expect(merged.heroes.pyromancer!.chosen).toEqual({ primary: sparkFan, q: thirdQ });
    expect(merged.heroes.warrior!.earned).toEqual([returningAxe]);
  });

  it('lets the first copy win where the two chose differently', () => {
    const mine = progress({ heroes: { pyromancer: { earned: [sparkFan, lingeringCinder], total: 200, chosen: { primary: lingeringCinder } } }, settings: { sensitivity: 20, name: 'Ann' } });
    const theirs = progress({ heroes: { pyromancer: { earned: [sparkFan], total: 260, chosen: { primary: sparkFan } } }, settings: { sensitivity: 70, fov: 100 } });
    const merged = mergeProgress(mine, theirs);
    expect(merged.heroes.pyromancer!.chosen.primary).toBe(lingeringCinder);
    expect(merged.heroes.pyromancer!.total).toBe(260);
    expect(merged.settings).toEqual({ sensitivity: 20, fov: 100, name: 'Ann' });
  });

  it('comes out the same however many times it is done', () => {
    const a = progress({ heroes: { pyromancer: { earned: [sparkFan], total: 180, chosen: {} } } });
    const b = progress({ heroes: { pyromancer: { earned: [lingeringCinder], total: 90, chosen: {} } } });
    const once = mergeProgress(a, b);
    expect(sameProgress(mergeProgress(once, b), once)).toBe(true);
    expect(sameProgress(mergeProgress(once, a), once)).toBe(true);
  });
});

describe('reading progress that came back from an account', () => {
  it('keeps only what it understands', () => {
    const read = cleanProgress({
      heroes: {
        pyromancer: { earned: [sparkFan, sparkFan, 7], total: 130.6, chosen: { primary: sparkFan, q: 'notAForm', f: 3 } },
        nobody: { earned: ['x'], total: 900 },
        warrior: 'nonsense',
      },
      settings: { sensitivity: 30, quality: 'high', name: 'Bo', invertY: true, fov: { x: 1 } },
      extra: true,
    });
    // A save from before mastery counts the points toward forms as mastery.
    expect(read.heroes).toEqual({ pyromancer: { earned: [sparkFan], total: 130, chosen: { primary: sparkFan }, mastery: 130 } });
    // Picture quality belongs to each computer and is not carried.
    expect(read.settings).toEqual({ sensitivity: 30, name: 'Bo', invertY: true });
    expect(cleanProgress(null)).toEqual(emptyProgress());
  });
});

describe('mastery and titles in an account', () => {
  it('keeps the larger mastery, never less than the points toward forms, and a title only once it is earned', () => {
    const here = progress({ heroes: { warrior: { earned: [], total: 60, chosen: {}, mastery: 400, title: 0 } } });
    const there = progress({ heroes: { warrior: { earned: [returningAxe], total: 300, chosen: {}, mastery: 900, title: 1 } } });
    const merged = mergeProgress(here, there);
    expect(merged.heroes.warrior!.mastery).toBe(900);
    // The title worn here wins, as any choice made here does.
    expect(merged.heroes.warrior!.title).toBe(0);
    // A save from before mastery counts what it has toward forms.
    expect(mergeProgress(progress({ heroes: { warrior: { earned: [], total: 250, chosen: {} } } }), emptyProgress()).heroes.warrior!.mastery).toBe(250);
    // Taking a title off is a choice too, and is kept.
    expect(mergeProgress(progress({ heroes: { warrior: { earned: [], total: 0, chosen: {}, mastery: 900, title: -1 } } }), there).heroes.warrior!.title).toBe(-1);
    // 400 points is level 4: the first title is earned, the second (level 8) is not, so it is dropped.
    expect(cleanProgress({ heroes: { warrior: { earned: [], total: 0, chosen: {}, mastery: 400, title: 1 } } }).heroes.warrior).toEqual({ earned: [], total: 0, chosen: {}, mastery: 400 });
    expect(cleanProgress({ heroes: { warrior: { earned: [], total: 0, chosen: {}, mastery: 400, title: 0 } } }).heroes.warrior!.title).toBe(0);
    expect(cleanProgress({ heroes: { warrior: { earned: [], total: 0, chosen: {}, mastery: 400, title: 0.5 } } }).heroes.warrior!.title).toBeUndefined();
    expect(cleanProgress({ heroes: { warrior: { earned: [], total: 0, chosen: {}, mastery: -3, title: 'x' } } }).heroes.warrior).toEqual({ earned: [], total: 0, chosen: {}, mastery: 0 });
    // A save that claims points beyond all sense is read at once, as the most a save may hold.
    expect(cleanProgress({ heroes: { warrior: { earned: [], total: 1e300, chosen: {}, mastery: Number.MAX_VALUE, title: 3 } } }).heroes.warrior).toEqual({ earned: [], total: MOST_POINTS, chosen: {}, mastery: MOST_POINTS, title: 3 });
  });
});

describe('the build a signed-in player may carry', () => {
  it('keeps standard and earned forms, and puts the standard one where a form is not earned', () => {
    const save = progress({ heroes: { pyromancer: { earned: [sparkFan], total: 100, chosen: {} } } });
    expect(earnedBuild(save, 'pyromancer', { primary: 1, q: 2, f: 0 })).toEqual({ primary: 1, q: 0, f: 0 });
    expect(earnedBuild(save, 'pyromancer', { primary: 2 })).toEqual({ primary: 0 });
    // A number that names no form is the standard one either way.
    expect(earnedBuild(save, 'pyromancer', { primary: 40 })).toEqual({ primary: 0 });
    expect(earnedBuild(emptyProgress(), 'pyromancer', null)).toEqual({});
    expect(formsOf('pyromancer', 'primary')[0]).toBe(cinderBolt);
    expect(frostRing).toBeTruthy();
  });
});

describe('a save in Firestore', () => {
  it('goes there and back unchanged', () => {
    const p = progress({
      heroes: { pyromancer: { earned: [sparkFan], total: 230, chosen: { primary: sparkFan }, mastery: 1240, title: 1 }, warrior: { earned: [], total: 40, chosen: {}, mastery: 40 } },
      settings: { sensitivity: 45, volume: 0.7, invertY: false, name: 'Ann' },
    });
    const fields = saveFields(p, new Date('2026-12-01T00:00:00Z'));
    expect(fields.saved).toEqual({ timestampValue: '2026-12-01T00:00:00.000Z' });
    expect(fields.v).toEqual({ integerValue: '1' });
    // Whole numbers go as whole numbers, which Firestore sends back as text.
    expect(toValue(230)).toEqual({ integerValue: '230' });
    expect(toValue(0.7)).toEqual({ doubleValue: 0.7 });
    expect(progressOf(JSON.parse(JSON.stringify({ fields })))).toEqual(p);
    // An empty list or map comes back from Firestore with nothing in it at all.
    expect(fromValue({ arrayValue: {} })).toEqual([]);
    expect(fromValue({ mapValue: {} })).toEqual({});
  });

  /** A pretend Firestore holding one save, which only its owner's token opens. */
  const firestore = (owner: string, token: string): { fetch: Fetch; doc: { fields?: unknown } | null; calls: string[] } => {
    const state = { doc: null as { fields?: unknown } | null, calls: [] as string[] };
    const fetch: Fetch = async (url, init) => {
      state.calls.push(`${init?.method} ${url}`);
      const reply = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body });
      if (url !== saveAddress(owner) || init?.headers?.authorization !== `Bearer ${token}`) return reply(403, { error: { code: 403 } });
      if (init?.method === 'PATCH') {
        state.doc = JSON.parse(init.body!) as { fields?: unknown };
        return reply(200, state.doc);
      }
      return state.doc ? reply(200, state.doc) : reply(404, { error: { code: 404 } });
    };
    return Object.assign(state, { fetch });
  };

  it('is read and written with the player\'s own token, and refused to anyone else', async () => {
    const db = firestore('uid-1', 'good');
    expect(await readSave('uid-1', 'good', { fetch: db.fetch })).toBeNull();
    const p = progress({ heroes: { pyromancer: { earned: [sparkFan], total: 100, chosen: {}, mastery: 100 } } });
    await writeSave('uid-1', 'good', p, { fetch: db.fetch });
    expect(db.calls.at(-1)).toBe(`PATCH ${saveAddress('uid-1')}`);
    expect(await readSave('uid-1', 'good', { fetch: db.fetch })).toEqual(p);
    await expect(readSave('uid-2', 'good', { fetch: db.fetch })).rejects.toBeInstanceOf(SaveError);
    await expect(writeSave('uid-1', 'bad', p, { fetch: db.fetch })).rejects.toMatchObject({ status: 403 });
  });

  it('gives up with a SaveError when Firestore cannot be reached', async () => {
    const down: Fetch = () => Promise.reject(new Error('offline'));
    await expect(readSave('uid-1', 'good', { fetch: down })).rejects.toMatchObject({ status: 0 });
  });
});
