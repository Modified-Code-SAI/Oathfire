// Faults and notes, written where Google Cloud gathers them.
//
// On Google Cloud Run, a line the server writes as JSON is read as a log entry, and one marked as a reported error
// is gathered into the project's list of errors (Error Reporting), grouped by where in the code it happened. That
// list emails a new kind of fault, or one marked fixed that comes back, to whoever turned its notices on. The
// server's own faults go there (a room that broke, a player's connection that broke, the server stopping), and so
// do the faults players' pages send (src/sim/net/notes.ts), under a name of their own. How smoothly a match ran is
// written as a plain entry, to be counted later. Anywhere else (a computer working on the game, the tests) each is
// one plain line in the log.

import { RULES_MARK } from '../src/sim/net/protocol';
import type { FaultNote, RanNote } from '../src/sim/net/notes';

/** Marks a log entry as an error for Error Reporting. */
const REPORTED = 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent';

/** What went wrong, with its stack: the stack is how Error Reporting groups faults. */
const stackOf = (error: unknown): string => (error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : `Error: ${String(error)}`);

export interface Reports {
  /** One of the server's own faults: `what` says what it was doing. */
  serverFault(what: string, error: unknown): void;
  /** A fault a player's page sent. */
  pageFault(note: FaultNote): void;
  /** How a match ran on a player's computer. */
  ran(note: RanNote): void;
}

/**
 * Reports written as Google Cloud reads them: `entry` is given each one as an object, and whether it is an error.
 * The server's own build is named by the mark of its rules.
 */
export const cloudReports = (entry: (fields: Record<string, unknown>, error: boolean) => void): Reports => ({
  serverFault(what, error) {
    entry({ severity: 'ERROR', '@type': REPORTED, message: stackOf(error), what, serviceContext: { service: 'oathfire-match', version: RULES_MARK || 'dev' } }, true);
  },
  pageFault(note) {
    // A browser's stack mostly begins with the fault's own words. Where it does not, they go first.
    const message = note.stack.includes(note.message) ? note.stack : `${note.message}\n${note.stack}`;
    entry({
      severity: 'ERROR',
      '@type': REPORTED,
      message,
      serviceContext: { service: 'oathfire-page', version: note.build || 'unknown' },
      context: { httpRequest: { userAgent: note.browser } },
      page: { where: note.where, quality: note.quality, mode: note.mode, seconds: note.seconds },
    }, true);
  },
  ran(note) {
    const { t: _t, ...ran } = note;
    entry({ severity: 'INFO', message: 'How a match ran', ran, 'logging.googleapis.com/labels': { note: 'ran' } }, false);
  },
});

/** Reports as plain lines in the log, for a server anywhere but Google Cloud. */
export const plainReports = (log: (line: string) => void): Reports => ({
  serverFault: (what, error) => log(`${what}: ${stackOf(error)}`),
  pageFault: (note) => log(`A player's page broke (${note.where}, ${note.mode}, ${note.quality}): ${note.message}`),
  ran: (note) => log(`A match ran at ${note.fps} frames a second (${note.quality}, ${note.gpu || 'graphics card unknown'})`),
});

/** Reports for where the server is running: as Google Cloud reads them there, and as plain lines elsewhere. */
export const reportsHere = (log: (line: string) => void): Reports =>
  process.env.K_SERVICE
    ? cloudReports((fields, error) => (error ? process.stderr : process.stdout).write(`${JSON.stringify(fields)}\n`))
    : plainReports(log);

/**
 * How many notes are taken in, from one address and from everyone: a page sends a handful at most, so anything
 * more is a fault repeating itself or someone sending them on purpose, and is turned away.
 */
export const NOTE_ALLOWANCE = { perAddress: 6, everyone: 60, windowMs: 60_000, addressesKept: 10_000 } as const;

/** Counts the notes taken in over the last minute, from each address and from everyone. */
export class NoteAllowance {
  private windowStart = -Infinity;
  private total = 0;
  private readonly byAddress = new Map<string, number>();

  /** Whether a note from `address` at `now` (milliseconds) is taken in; counts it if so. */
  take(address: string, now: number): boolean {
    if (now - this.windowStart >= NOTE_ALLOWANCE.windowMs) {
      this.windowStart = now;
      this.total = 0;
      this.byAddress.clear();
    }
    const mine = this.byAddress.get(address) ?? 0;
    if (mine >= NOTE_ALLOWANCE.perAddress || this.total >= NOTE_ALLOWANCE.everyone) return false;
    if (this.byAddress.size >= NOTE_ALLOWANCE.addressesKept && mine === 0) return false;
    this.byAddress.set(address, mine + 1);
    this.total++;
    return true;
  }
}
