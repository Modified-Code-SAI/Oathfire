// Signing in and out, and what happens to a player's progress and settings when they do.

import { describe, expect, it } from 'vitest';
import { formsOf } from '../../sim/data';
import { type Progress, emptyProgress } from '../../sim/progress';
import { Builds, type Keeper, accountKey } from '../builds/store';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { Account, type AccountView } from './account';
import { type SignedIn, SignInError, type Signer } from './signer';

const [, sparkFan, lingeringCinder] = formsOf('pyromancer', 'primary') as [string, string, string];
const [, returningAxe] = formsOf('warrior', 'primary') as [string, string];
const MATCH = 4 * 60;
const ANN: SignedIn = { uid: 'ann-uid', name: 'Ann' };

/** A stand-in for the browser's storage. */
const shelf = (): Keeper & { held: Map<string, string> } => {
  const held = new Map<string, string>();
  return { held, getItem: (k) => held.get(k) ?? null, setItem: (k, v) => void held.set(k, v), removeItem: (k) => void held.delete(k) };
};

/** A stand-in for Firebase, where whoever signs in is Ann unless a test says otherwise. */
const fakeSigner = (start: SignedIn | null = null) => {
  let who = start;
  let watcher: (w: SignedIn | null) => void = () => {};
  const signer: Signer & { refuse: SignInError | null; tell(w: SignedIn | null): void } = {
    refuse: null,
    async signIn() {
      if (signer.refuse) throw signer.refuse;
      who = ANN;
      return ANN;
    },
    async signOut() {
      who = null;
    },
    token: async () => (who ? `token-of-${who.uid}` : null),
    watch(cb) {
      watcher = cb;
      queueMicrotask(() => cb(who));
    },
    tell(w) {
      who = w;
      watcher(w);
    },
  };
  return signer;
};

/** A stand-in for Firestore: saves by account, opened only with that account's token. */
const cloud = () => {
  const saves = new Map<string, Progress>();
  let down = false;
  let reads = 0, writes = 0;
  return {
    saves,
    get reads() { return reads; },
    get writes() { return writes; },
    set down(v: boolean) { down = v; },
    read: async (uid: string, token: string) => {
      reads++;
      if (down || token !== `token-of-${uid}`) throw new Error('refused');
      return saves.has(uid) ? structuredClone(saves.get(uid)!) : null;
    },
    write: async (uid: string, token: string, p: Progress) => {
      writes++;
      if (down || token !== `token-of-${uid}`) throw new Error('refused');
      saves.set(uid, structuredClone(p));
    },
  };
};

/** Timers a test runs by hand. */
const clock = () => {
  const timers = new Set<() => void>();
  return {
    setTimer: (fn: () => void) => {
      timers.add(fn);
      return fn;
    },
    clearTimer: (h: unknown) => void timers.delete(h as () => void),
    run() {
      const due = [...timers];
      timers.clear();
      for (const fn of due) fn();
    },
  };
};

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const setUp = (o: { keeper?: Keeper; signer?: ReturnType<typeof fakeSigner>; db?: ReturnType<typeof cloud>; settings?: Settings; builds?: Builds } = {}) => {
  const keeper = o.keeper ?? shelf();
  const signer = o.signer ?? fakeSigner();
  const db = o.db ?? cloud();
  const settings = o.settings ?? { ...DEFAULT_SETTINGS };
  const builds = o.builds ?? new Builds(keeper);
  const timers = clock();
  const views: AccountView[] = [];
  const changedSettings: string[] = [];
  let drawn = 0;
  const account = new Account({
    signer: async () => signer,
    read: db.read,
    write: db.write,
    builds,
    settings,
    keeper,
    onSettings: (changed) => changedSettings.push(...changed),
    onBuilds: () => drawn++,
    onView: (v) => views.push(v),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  return { keeper, signer, db, settings, builds, timers, views, changedSettings, account, get drawn() { return drawn; } };
};

describe('signing in', () => {
  it('puts what was played here without an account into it, and saves it', async () => {
    const t = setUp();
    // Two matches as the pyromancer earn a form, which is chosen.
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.matchEnded('pyromancer', MATCH, true);
    expect(t.builds.unlock('pyromancer', sparkFan)).toBe(true);
    t.settings.sensitivity = 12;

    await t.account.signIn();
    expect(t.account.signedIn).toEqual(ANN);
    expect(t.builds.has('pyromancer', sparkFan)).toBe(true);
    const saved = t.db.saves.get(ANN.uid)!;
    expect(saved.heroes.pyromancer!.earned).toEqual([sparkFan]);
    expect(saved.heroes.pyromancer!.chosen.primary).toBe(sparkFan);
    expect(saved.settings.sensitivity).toBe(12);
    // Picture quality stays with this computer.
    expect(saved.settings.quality).toBeUndefined();
    expect(t.views.at(-1)).toMatchObject({ state: 'in', name: 'Ann', warn: false });
  });

  it('brings in what the account holds from another computer, keeping what was earned here too', async () => {
    const db = cloud();
    db.saves.set(ANN.uid, {
      heroes: { warrior: { earned: [returningAxe], total: 130, chosen: { primary: returningAxe } }, pyromancer: { earned: [lingeringCinder], total: 100, chosen: { primary: lingeringCinder } } },
      settings: { sensitivity: 70, volume: 0.3, name: 'Annie' },
    });
    const t = setUp({ db });
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.unlock('pyromancer', sparkFan);
    t.settings.sensitivity = 12;

    await t.account.signIn();
    expect(t.builds.has('warrior', returningAxe)).toBe(true);
    expect(t.builds.has('pyromancer', sparkFan)).toBe(true);
    expect(t.builds.has('pyromancer', lingeringCinder)).toBe(true);
    // What the account chose wins: it is the newest choice, made on whichever computer.
    expect(t.builds.chosen('pyromancer', 'primary')).toBe(lingeringCinder);
    expect(t.settings.sensitivity).toBe(70);
    expect(t.settings.name).toBe('Annie');
    expect(t.changedSettings.sort()).toEqual(['name', 'sensitivity', 'volume']);
    // The warrior's 30 points toward a next form came along.
    expect(t.builds.points('warrior')).toBe(30);
    expect(t.db.saves.get(ANN.uid)!.heroes.pyromancer!.earned.sort()).toEqual([lingeringCinder, sparkFan].sort());
  });

  it('says plainly why it did not finish, and stays out', async () => {
    const t = setUp();
    t.signer.refuse = new SignInError('Your browser blocked the Google sign-in window.');
    await t.account.signIn();
    expect(t.account.signedIn).toBeNull();
    expect(t.views.at(-1)).toMatchObject({ state: 'guest', warn: true, line: 'Your browser blocked the Google sign-in window.' });
    // Closing the window is not a problem worth a word.
    t.signer.refuse = new SignInError('', true);
    await t.account.signIn();
    expect(t.views.at(-1)).toMatchObject({ state: 'guest', warn: false });
  });

  it('keeps playing on what is here when the account cannot be reached', async () => {
    const db = cloud();
    db.down = true;
    const t = setUp({ db });
    t.builds.matchEnded('druid', MATCH, true);
    await t.account.signIn();
    expect(t.account.signedIn).toEqual(ANN);
    expect(t.views.at(-1)).toMatchObject({ state: 'in', warn: true });
    // It comes back: the next change is saved, with everything.
    db.down = false;
    t.builds.matchEnded('druid', MATCH, true);
    t.timers.run();
    await settle();
    expect(t.db.saves.get(ANN.uid)!.heroes.druid!.total).toBe(2 * (MATCH / 60 * 10 + 20));
    expect(t.views.at(-1)).toMatchObject({ state: 'in', warn: false });
  });
});

describe('while signed in', () => {
  it('saves each change a moment after it is made, with whatever another computer saved meanwhile', async () => {
    const t = setUp();
    await t.account.signIn();
    const writes = t.db.writes;
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.settings.fov = 95;
    t.account.settingsChanged('fov');
    t.account.settingsChanged('quality');
    expect(t.views.at(-1)?.line).toContain('Saving');
    // Another computer earned a warrior form in the meantime.
    t.db.saves.get(ANN.uid)!.heroes.warrior = { earned: [returningAxe], total: 100, chosen: {} };
    t.timers.run();
    await settle();
    expect(t.db.writes).toBe(writes + 1);
    const saved = t.db.saves.get(ANN.uid)!;
    expect(saved.heroes.pyromancer!.total).toBe(MATCH / 60 * 10 + 20);
    expect(saved.heroes.warrior!.earned).toEqual([returningAxe]);
    expect(saved.settings.fov).toBe(95);
    expect(t.builds.has('warrior', returningAxe)).toBe(true);
    expect(t.views.at(-1)?.line).toContain('saved to your account');
  });

  it('saves at once what is waiting, before an online match, and hands over a token for the server', async () => {
    const t = setUp();
    await t.account.signIn();
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.unlock('pyromancer', sparkFan);
    await t.account.flush();
    expect(t.db.saves.get(ANN.uid)!.heroes.pyromancer!.earned).toEqual([sparkFan]);
    expect(await t.account.matchToken()).toBe(`token-of-${ANN.uid}`);
  });
});

describe('signing out', () => {
  it('puts this browser back as it was before signing in, and remembers nobody', async () => {
    const t = setUp();
    t.builds.matchEnded('cleric', MATCH, true);
    await t.account.signIn();
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.matchEnded('pyromancer', MATCH, true);
    t.builds.unlock('pyromancer', sparkFan);
    await t.account.signOut();
    expect(t.account.signedIn).toBeNull();
    // What was earned while signed in is the account's, saved before leaving, and not left behind here.
    expect(t.db.saves.get(ANN.uid)!.heroes.pyromancer!.earned).toEqual([sparkFan]);
    expect(t.builds.has('pyromancer', sparkFan)).toBe(false);
    expect(t.builds.points('cleric')).toBe(MATCH / 60 * 10 + 20);
    expect(t.keeper.getItem('oathfire.account.v1')).toBeNull();
    expect(t.views.at(-1)).toMatchObject({ state: 'guest' });
  });
});

describe('coming back', () => {
  it('opens with the account\'s builds at once, then brings in what changed elsewhere', async () => {
    const keeper = shelf();
    const db = cloud();
    {
      const first = setUp({ keeper, db });
      await first.account.signIn();
      first.builds.matchEnded('pyromancer', MATCH, true);
      first.builds.matchEnded('pyromancer', MATCH, true);
      first.builds.unlock('pyromancer', sparkFan);
      await first.account.flush();
    }
    db.saves.get(ANN.uid)!.heroes.warrior = { earned: [returningAxe], total: 100, chosen: {} };

    // The next visit: the page opens with the builds this browser kept for Ann, before Firebase has answered.
    const builds = new Builds(keeper, false, accountKey(ANN.uid));
    expect(builds.has('pyromancer', sparkFan)).toBe(true);
    const t = setUp({ keeper, db, builds, signer: fakeSigner(ANN) });
    t.account.restore();
    expect(t.views.at(-1)).toMatchObject({ state: 'in', name: 'Ann' });
    await settle();
    await settle();
    expect(builds.has('warrior', returningAxe)).toBe(true);
    expect(t.drawn).toBeGreaterThan(0);
  });

  it('goes back to playing without an account if Google no longer has them signed in', async () => {
    const keeper = shelf();
    keeper.setItem('oathfire.account.v1', JSON.stringify(ANN));
    const builds = new Builds(keeper, false, accountKey(ANN.uid));
    const t = setUp({ keeper, builds, signer: fakeSigner(null) });
    t.account.restore();
    await settle();
    await settle();
    expect(t.account.signedIn).toBeNull();
    expect(builds.keptAs).toBe('oathfire.builds.v1');
    expect(t.views.at(-1)).toMatchObject({ state: 'guest' });
  });

  it('does nothing at all for someone who never signed in', () => {
    const t = setUp();
    t.account.restore();
    expect(t.views).toEqual([]);
    expect(t.account.view).toMatchObject({ state: 'guest', warn: false });
    expect(emptyProgress()).toEqual({ heroes: {}, settings: {} });
  });
});
