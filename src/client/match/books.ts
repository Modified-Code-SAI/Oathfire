// The books a match against bots is kept in between matches: the ranked ladder, the Gauntlet's run, the bots that
// match the player, and the season's track. Each says what its next match plays, and takes a match down when it is
// played to its end, or given up part way. All four are kept as text in the settings, and so with the account.

import { TICK_RATE } from '../../sim/data';
import { type BoutOutcome, type GauntletChange, type GauntletSave, facing, gauntletFrom, gauntletText, newGauntlet, nextBout, recordBout } from '../../sim/gauntlet';
import { SEASON, type SeasonChange, addPoints, matchPoints, newSeasonSave, seasonAt, seasonFrom, seasonText } from '../../sim/season';
import { WEEKLY } from '../challenges/challenges';
import type { ChallengeNews } from '../challenges/store';
import { type LadderChange, type LadderOutcome, ladderFrom, ladderText, newLadder, nextMatch, recordMatch } from '../ladder/ladder';
import { type Settings, saveSettings } from '../settings';
import { type MatchedChange, matchedAfter, matchedStart, nearestSetting } from './matched';
import { Session, type SessionConfig, type Sitting } from './session';

/** What the books need of the game around them. */
export interface BooksHost {
  /** The sitting under way. */
  readonly session: Sitting;
  /** True once the summary of the match under way has been shown: what it did is in the books already. */
  readonly resultShown: boolean;
  /** A setting the books wrote is kept with the account too. */
  changed(key: keyof Settings): void;
  /** The menu shows the settings again, where it tells what the books hold. */
  showSettings(): void;
}

type Outcome = 'won' | 'lost' | 'draw';

export class Books {
  /** A casual match against bots that match the player, from its start until where it left them is kept, or it is left. */
  private matchedOpen: Session | null = null;
  /** The bout of the Gauntlet under way, from its start until it is on the run, or left. */
  private gauntletOpen: Sitting | null = null;
  /** The ranked match under way, from its start until its result is on the ladder, or it is left. */
  private rankedOpen: Sitting | null = null;

  constructor(
    private readonly settings: Settings,
    private readonly host: BooksHost,
  ) {}

  /** True if the menu asks for a casual match against bots that match the player. */
  matchedChosen(): boolean {
    const { settings } = this;
    return settings.mode === 'skirmish' && settings.matchBots && !settings.ranked && !settings.gauntletOn;
  }

  /** True if the menu asks for a match on the ranked ladder. */
  rankedChosen(): boolean {
    const { settings } = this;
    return settings.mode === 'skirmish' && settings.ranked && !settings.gauntletOn;
  }

  /** True if the menu asks for the Gauntlet's next bout. */
  gauntletChosen(): boolean {
    return this.settings.mode === 'skirmish' && this.settings.gauntletOn;
  }

  /**
   * What the book the menu has chosen says of the next match: the ranked ladder says what is played, where, and
   * against which bots, and so does the Gauntlet; bots that match the player say where they start. Nothing for a
   * match no book has a say in.
   */
  nextMatch(): Partial<SessionConfig> {
    return this.rankedChosen() ? this.rankedMatch() : this.gauntletChosen() ? this.gauntletMatch() : this.matchedChosen() ? this.matchedMatch() : {};
  }

  /** A match is about to begin in place of the one under way: whatever that one owes the books is taken down first. */
  left(): void {
    this.rankedLeft();
    this.gauntletLeft();
    this.matchedLeft();
  }

  /** A match against bots has begun: the books it is played for are opened on it. */
  opened(next: Session, config: SessionConfig): void {
    if (config.ranked) this.rankedOpen = next;
    if (config.gauntlet) this.gauntletOpen = next;
    if (next.matcher) this.matchedOpen = next;
  }

  /** The match under way, played to its end: its bout on the Gauntlet's run, if it was one. */
  boutEnded(outcome: Outcome): GauntletChange | undefined {
    return this.gauntletOpen === this.host.session ? this.boutDone(outcome, false) : undefined;
  }

  /** The match under way, played to its end: where it left bots that match the player, if it was played with them. */
  matchedEnded(outcome: Outcome): MatchedChange | undefined {
    return this.matchedOpen === this.host.session ? this.matchedDone(outcome) : undefined;
  }

  /** The match under way, played to its end: its place on the ladder, if it was ranked. */
  rankedEnded(outcome: Outcome): LadderChange | undefined {
    return this.rankedOpen === this.host.session ? this.rankMatch(outcome, false) : undefined;
  }

  /**
   * Puts a match played to its end on the season's track: points for the minutes played and a win, and for each
   * challenge it finished. Keeps the track with the settings and the account.
   */
  playSeason(seconds: number, won: boolean, news: readonly ChallengeNews[], bout = false): SeasonChange {
    const { settings } = this;
    const finished = news.filter((n) => n.finished);
    const points = matchPoints(seconds, won, bout) + finished.reduce((sum, n) => sum + (WEEKLY.some((w) => w.id === n.challenge.id) ? SEASON.weekly : SEASON.daily), 0);
    const change = addPoints(seasonFrom(settings.season) ?? newSeasonSave(0), seasonAt(new Date()), points);
    settings.season = seasonText(change.after);
    saveSettings(settings);
    this.host.changed('season');
    return change;
  }

  // ------------------------------------------------- bots that match the player

  /** Bots that match the player: where they start, as the last matches left them, and the setting nearest that. */
  private matchedMatch(): Pick<SessionConfig, 'matched' | 'difficulty'> {
    const start = matchedStart(this.settings);
    return { matched: start, difficulty: nearestSetting(start) };
  }

  /**
   * Keeps where a match left the bots that match the player, for the next to start from: where they ended, a little
   * sharper after a win and easier after a loss. A match left early keeps only where they had got to.
   */
  private matchedDone(outcome: Outcome | 'left'): MatchedChange | undefined {
    const { settings } = this;
    const played = this.matchedOpen;
    this.matchedOpen = null;
    if (!played?.matcher) return undefined;
    const target = played.objective ? played.objective.target : played.target;
    const margin = Math.abs(played.score[0] - played.score[1]) / Math.max(1, target);
    const change: MatchedChange = { start: played.matcher.start, ended: played.matcher.level, next: matchedAfter(played.matcher.level, outcome, margin) };
    settings.matched = change.next;
    saveSettings(settings);
    this.host.changed('matched');
    this.host.showSettings();
    return change;
  }

  /** A match with bots that match the player, left before its summary: once a minute has been played, where it got to is kept. */
  private matchedLeft(): void {
    if (!this.matchedOpen || this.matchedOpen !== this.host.session || this.host.resultShown) return;
    if (this.matchedOpen.ticksPlayed < 60 * TICK_RATE) {
      this.matchedOpen = null;
      return;
    }
    this.matchedDone('left');
  }

  // ------------------------------------------------------------- the Gauntlet

  /** What the player has done in the Gauntlet. A run is drawn the first time and kept, as the menu does. */
  private gauntlet(): GauntletSave {
    const kept = gauntletFrom(this.settings.gauntlet);
    if (kept) return kept;
    const made = newGauntlet(Math.floor(Math.random() * 0xffffffff) + 1);
    this.settings.gauntlet = gauntletText(made);
    return made;
  }

  /** The Gauntlet's next bout: one against one in the Proving Yard, against its foe and bots. */
  private gauntletMatch(): Pick<SessionConfig, 'game' | 'duelSize' | 'difficulty' | 'gauntlet'> {
    const b = facing(nextBout(this.gauntlet()), { hero: this.settings.hero, body: this.settings.body });
    return { game: 'duel', duelSize: 1, difficulty: b.level, gauntlet: { bout: b.bout, foe: b.foe, body: b.body } };
  }

  /** Puts a bout on the Gauntlet, and keeps it with the settings and the account. */
  private boutDone(outcome: BoutOutcome, left: boolean): GauntletChange {
    const { settings } = this;
    const { session } = this.host;
    const fought = recordBout(this.gauntlet(), outcome, session.config.hero, left);
    // The foe as they were met: the other version of the player's own hero, if it was theirs.
    const met = session.config.gauntlet;
    const change = met ? { ...fought, bout: { ...fought.bout, body: met.body } } : fought;
    settings.gauntlet = gauntletText(change.after);
    saveSettings(settings);
    this.host.changed('gauntlet');
    this.gauntletOpen = null;
    return change;
  }

  /** A bout given up before its summary, by leaving it or starting another: once fought at all, it ends the run. */
  private gauntletLeft(): void {
    const { session } = this.host;
    if (!this.gauntletOpen || this.gauntletOpen !== session || this.host.resultShown) return;
    const fought = session instanceof Session && session.ticksPlayed > 0;
    if (!fought) {
      this.gauntletOpen = null;
      return;
    }
    const over = session.over && session.winner !== null;
    this.boutDone(!over ? 'lost' : session.winner === -1 ? 'draw' : session.winner === session.me.team ? 'won' : 'lost', !over);
  }

  // --------------------------------------------------------- the ranked ladder

  /** Where the player stands on the ranked ladder. */
  private ladder() {
    return ladderFrom(this.settings.ladder) ?? newLadder();
  }

  /** The next match on the ranked ladder: what is played, where, and against which bots. */
  private rankedMatch(): Pick<SessionConfig, 'game' | 'map' | 'difficulty' | 'ranked'> {
    const { game, map, difficulty } = nextMatch(this.ladder());
    return { game, map, difficulty, ranked: true };
  }

  /** Puts a ranked match on the ladder, and keeps the ladder with the settings and the account. */
  private rankMatch(outcome: LadderOutcome, left: boolean): LadderChange {
    const { settings } = this;
    const change = recordMatch(this.ladder(), outcome, left);
    settings.ladder = ladderText(change.after);
    saveSettings(settings);
    this.host.changed('ladder');
    this.rankedOpen = null;
    return change;
  }

  /**
   * A ranked match given up before its summary: by leaving it, or starting another. Once played at all it counts:
   * as it came out, if it was over already, and as a loss if not.
   */
  private rankedLeft(): void {
    const { session } = this.host;
    if (!this.rankedOpen || this.rankedOpen !== session || this.host.resultShown) return;
    const played = session instanceof Session && session.ticksPlayed > 0;
    if (!played) {
      this.rankedOpen = null;
      return;
    }
    const over = session.over && session.winner !== null;
    this.rankMatch(!over ? 'lost' : session.winner === -1 ? 'draw' : session.winner === session.me.team ? 'won' : 'lost', !over);
  }
}
