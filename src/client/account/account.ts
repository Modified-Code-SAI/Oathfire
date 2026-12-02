// A player's account: signing in and out, and keeping their progress and settings with it.
//
// Without signing in, the game keeps everything in the browser, as it always has. Signing in puts what
// this browser holds together with what the account holds (nothing earned on either side is lost) and
// from then on every change is saved to the account as well, a moment after it is made. The browser
// keeps its own copy of the account's builds apart from those played without signing in, so signing
// out puts this browser back as it was, and a page opened while signed in has the player's forms at once.

import { SYNCED_SETTINGS, type Progress, type SyncedSetting, emptyProgress, mergeProgress, sameProgress } from '../../sim/progress';
import { type Builds, type Keeper, accountKey } from '../builds/store';
import { type Settings, saveSettings, syncedOf, takeSynced } from '../settings';
import { type SignedIn, SignInError, type Signer } from './signer';

/** What the menu shows of the account. */
export interface AccountView {
  /** 'guest': a Sign in button. 'busy': signing in or out. 'in': signed in, with a Sign out button. */
  state: 'guest' | 'busy' | 'in';
  /** The first name of whoever is signed in. */
  name: string;
  /** A line about how things stand. */
  line: string;
  /** True if that line is a problem. */
  warn: boolean;
}

/** Where this browser remembers who was signed in, so the page can open with their builds. */
const REMEMBERED = 'oathfire.account.v1';
/** The builds kept for playing without signing in. */
const GUEST_KEY = 'oathfire.builds.v1';
/** How long after a change the account is written, so a run of changes is one write. */
const SAVE_AFTER_MS = 1500;
/** How long joining an online match waits for a save still under way. */
const FLUSH_MS = 4000;

const LINES = {
  guest: 'Sign in to keep your progress on any computer.',
  signingIn: 'Signing in…',
  signingOut: 'Signing out…',
  fetching: 'Fetching your saved progress…',
  saved: 'Your progress is saved to your account.',
  saving: 'Saving to your account…',
  unsaved: 'Could not reach your account just now. Your progress is kept here and saved when it can be.',
} as const;

/** Who this browser last had signed in, if anyone. */
export const rememberedAccount = (keeper: Keeper | null): SignedIn | null => {
  try {
    const raw = keeper?.getItem(REMEMBERED);
    const o = raw ? (JSON.parse(raw) as Partial<SignedIn>) : null;
    return o && typeof o.uid === 'string' && o.uid !== '' ? { uid: o.uid, name: typeof o.name === 'string' ? o.name : '' } : null;
  } catch {
    return null;
  }
};

export interface AccountOptions {
  /** Loads Firebase. Called once, when first needed. */
  signer: () => Promise<Signer>;
  /** The account's save: read (null if it has none yet) and write. */
  read(uid: string, token: string): Promise<Progress | null>;
  write(uid: string, token: string, progress: Progress): Promise<void>;
  builds: Builds;
  settings: Settings;
  keeper: Keeper | null;
  /** Settings the account changed, to be put into effect and shown. */
  onSettings(changed: SyncedSetting[]): void;
  /** The builds changed under the menu, to be drawn again. */
  onBuilds(): void;
  onView(view: AccountView): void;
  /** For tests: timers. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class Account {
  private signer: Signer | null = null;
  private loading: Promise<Signer> | null = null;
  private who: SignedIn | null = null;
  private busy: 'in' | 'out' | null = null;
  private problem = '';
  /** A save waiting to be written, and the one being written. */
  private timer: unknown = null;
  private writing: Promise<void> | null = null;
  private again = false;
  private failed = false;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly o: AccountOptions) {
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    o.builds.onChange = () => this.changed();
  }

  /** Who is signed in, or null. */
  get signedIn(): SignedIn | null {
    return this.who;
  }

  /** What the menu should show. */
  get view(): AccountView {
    const name = this.who?.name ?? '';
    if (this.busy) return { state: 'busy', name, line: this.busy === 'in' ? LINES.signingIn : LINES.signingOut, warn: false };
    if (!this.who) return { state: 'guest', name: '', line: this.problem || LINES.guest, warn: this.problem !== '' };
    if (this.failed) return { state: 'in', name, line: LINES.unsaved, warn: true };
    return { state: 'in', name, line: !this.ready ? LINES.fetching : this.timer || this.writing ? LINES.saving : LINES.saved, warn: false };
  }

  private show(): void {
    this.o.onView(this.view);
  }

  private load(): Promise<Signer> {
    this.loading ??= this.o.signer().then(
      (signer) => {
        this.signer = signer;
        signer.watch((who) => void this.watched(who));
        return signer;
      },
      (error: unknown) => {
        // Fetching Firebase failed (the connection dropped, say). The next try fetches it afresh.
        this.loading = null;
        throw error;
      },
    );
    return this.loading;
  }

  /**
   * Picks up where the last visit left off, if someone was signed in then. Their builds are already in
   * hand (the page opened with them); this finds out whether Google still has them signed in, and brings
   * in anything saved to the account from another computer since.
   */
  restore(): void {
    const remembered = rememberedAccount(this.o.keeper);
    if (!remembered) return;
    this.who = remembered;
    this.show();
    this.load().catch(() => {
      // Firebase could not be fetched. The builds in hand are the player's own; they are saved when it can be.
      this.failed = true;
      this.show();
    });
  }

  /**
   * Fetches Firebase ahead of a press of Sign in. Google's window has to open straight after the press or the
   * browser blocks it, and fetching Firebase then could take too long.
   */
  prepare(): void {
    this.load().catch(() => {
      // Tried again on the press, which says what went wrong.
    });
  }

  /** Opens Google's sign-in window. */
  async signIn(): Promise<void> {
    if (this.busy || this.who) return;
    this.busy = 'in';
    this.problem = '';
    this.show();
    try {
      const signer = await this.load();
      const who = await signer.signIn();
      await this.joined(who, true);
    } catch (error) {
      this.problem = error instanceof SignInError ? error.message : 'Google sign-in could not be loaded. Check the internet connection and try again.';
    } finally {
      this.busy = null;
      this.show();
    }
  }

  async signOut(): Promise<void> {
    if (this.busy || !this.who) return;
    this.busy = 'out';
    this.show();
    // What is waiting to be saved goes first.
    await this.flush();
    try {
      await (await this.load()).signOut();
    } catch {
      // Firebase forgets the sign-in on its own in time. The game stops using it now either way.
    }
    this.left();
    this.busy = null;
    this.show();
  }

  /** Firebase says who is signed in: on opening the page, and whenever it changes. */
  private async watched(who: SignedIn | null): Promise<void> {
    // Signing in through the button is handled there.
    if (this.busy) return;
    if (!who) {
      if (this.who) this.left();
      this.show();
      return;
    }
    if ((this.who?.uid === who.uid && this.ready) || this.joining === who.uid) return;
    await this.joined(who, this.who?.uid !== who.uid);
    this.show();
  }

  /** True once the account's save has been brought in, after which changes are written to it. */
  private ready = false;
  /** The account whose save is being brought in. */
  private joining: string | null = null;

  /**
   * Someone is signed in: take up their builds, bring in their save and write back what this browser adds.
   * @param fresh true when they have just signed in here, so what was played here without signing in joins their account.
   */
  private async joined(who: SignedIn, fresh: boolean): Promise<void> {
    this.joining = who.uid;
    try {
      await this.join(who, fresh);
    } finally {
      this.joining = null;
    }
  }

  private async join(who: SignedIn, fresh: boolean): Promise<void> {
    const { builds, settings } = this.o;
    const guest = fresh && builds.keptAs === GUEST_KEY ? builds.forAccount() : {};
    builds.switchTo(accountKey(who.uid));
    // What was played here without signing in joins the account's copy in this browser straight away, so it
    // is carried even if the account cannot be reached just now.
    if (Object.keys(guest).length > 0) {
      builds.fromAccount(mergeProgress({ heroes: builds.forAccount(), settings: {} }, { heroes: guest, settings: {} }).heroes);
    }
    this.who = who;
    this.ready = false;
    try {
      this.o.keeper?.setItem(REMEMBERED, JSON.stringify(who));
    } catch {
      // Without storage the next visit asks Firebase, which takes a moment longer.
    }
    this.o.onBuilds();
    this.show();
    try {
      const token = await this.token();
      if (!token) throw new Error('no token');
      const saved = await this.o.read(who.uid, token);
      // What the account holds wins on choices (a button's form, a setting): it was made more recently, on
      // whichever computer. What was earned anywhere is kept.
      const here: Progress = { heroes: builds.forAccount(), settings: syncedOf(settings) };
      const merged = mergeProgress(saved ?? emptyProgress(), here);
      this.takeIn(merged);
      this.ready = true;
      this.failed = false;
      if (!saved || !sameProgress(merged, saved)) await this.o.write(who.uid, token, merged);
    } catch {
      // The account could not be reached. Play goes on with what is here; the next change tries again.
      this.ready = true;
      this.failed = true;
    }
  }

  /** Puts progress from the account into the game. */
  private takeIn(progress: Progress): void {
    const { builds, settings } = this.o;
    if (!sameProgress({ heroes: builds.forAccount(), settings: {} }, { heroes: progress.heroes, settings: {} })) {
      builds.fromAccount(progress.heroes);
      this.o.onBuilds();
    }
    const changed = takeSynced(settings, progress.settings);
    if (changed.length > 0) {
      saveSettings(settings);
      this.o.onSettings(changed);
    }
  }

  /** The player signed out, here or elsewhere: this browser goes back to the builds played without signing in. */
  private left(): void {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    this.who = null;
    this.ready = false;
    this.failed = false;
    this.o.builds.switchTo(GUEST_KEY);
    try {
      this.o.keeper?.removeItem?.(REMEMBERED);
    } catch {
      // Nothing to forget.
    }
    this.o.onBuilds();
  }

  private async token(): Promise<string | null> {
    const signer = this.signer ?? (await this.load());
    return signer.token();
  }

  /** A sign-in token for the online match server, so it can check the player's forms. Null when not signed in. */
  async matchToken(): Promise<string | null> {
    if (!this.who || !this.signer) return null;
    try {
      return await this.signer.token();
    } catch {
      return null;
    }
  }

  /** A setting changed: it is saved to the account a moment later, with anything else that changes meanwhile. */
  settingsChanged(key: string): void {
    if ((SYNCED_SETTINGS as readonly string[]).includes(key)) this.changed();
  }

  private changed(): void {
    if (!this.who || this.busy === 'out') return;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.save();
    }, SAVE_AFTER_MS);
    this.show();
  }

  /** Writes the account's save: what is here, put together with whatever another computer saved since. */
  private save(): Promise<void> {
    if (this.writing) {
      this.again = true;
      return this.writing;
    }
    this.writing = (async () => {
      const who = this.who;
      if (!who || !this.ready) return;
      try {
        const token = await this.token();
        if (!token) throw new Error('no token');
        const saved = await this.o.read(who.uid, token);
        if (this.who !== who) return;
        const here: Progress = { heroes: this.o.builds.forAccount(), settings: syncedOf(this.o.settings) };
        // Choices made here win, as they are the newest. Forms earned on another computer meanwhile are taken in.
        const merged = mergeProgress(here, saved ?? emptyProgress());
        this.takeIn(merged);
        if (!saved || !sameProgress(merged, saved)) await this.o.write(who.uid, token, merged);
        this.failed = false;
      } catch {
        this.failed = true;
      }
    })().finally(() => {
      this.writing = null;
      if (this.again) {
        this.again = false;
        void this.save();
      }
      this.show();
    });
    return this.writing;
  }

  /** Writes at once anything waiting to be saved, and waits (a few seconds at most) for it. Before joining an online match. */
  async flush(): Promise<void> {
    if (!this.who) return;
    if (this.timer) {
      this.clearTimer(this.timer);
      this.timer = null;
      void this.save();
    }
    if (!this.writing) return;
    await Promise.race([this.writing, new Promise<void>((resolve) => setTimeout(resolve, FLUSH_MS))]);
  }
}
