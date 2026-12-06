// The match announcer: a voice over the whole match that calls its big moments. The opening of each mode and
// each round, the turns of the objective (the shrine lit, the cart home or held, a forward camp, the ring
// taken, a fire lit or put out), overtime, a change of lead, a team close to victory, the last minute, the
// player's own runs of defeats, and the result. Every line is written here, and is a recording in
// `public/assets/voice/announcer/<line>.mp3`, made with the same voice maker as the heroes' lines (there are
// no actors), credited in `public/assets/ART-CREDITS.md`.
//
// The announcer never talks over itself. A line asked for while another is being said waits its turn, unless
// it has gone stale by then (a run of defeats called seconds late is worse than none), and a more important
// line takes the place of a waiting one. Lines that could come often, such as the ring changing hands, have a
// rest after each time they are said. Nothing here makes a sound: `Announcer` decides what is said and when,
// and the audio says it (audio.ts `announce`).

import type { ObjectiveEvent, ObjectiveView } from '../../sim/modes/types';

/** How a line is said: called out over the fight, or told plainly. The voice maker is set a little differently for each. */
export type Delivery = 'call' | 'tell';

/** Every line the announcer says, its words and how it is said. */
export const ANNOUNCER_LINES = {
  // The opening of each mode, and of each round after the first.
  'open.skirmish': { text: 'The skirmish begins. Fight!', how: 'call' },
  // The last word of the skirmish's opening, cut from the same recording.
  'open.duel': { text: 'Fight!', how: 'call' },
  'open.emberRun': { text: 'Ember Run. Light the shrine!', how: 'call' },
  'open.stronghold': { text: 'Stronghold. Take the ring, and hold it!', how: 'call' },
  'open.signalFires': { text: 'Signal Fires. Light all three!', how: 'call' },
  'open.elimination': { text: 'Elimination. One life each. Fight!', how: 'call' },
  round: { text: 'Next round. To the shrine!', how: 'call' },
  // Elimination's rounds: each one after the first, who took it, and a side down to its last hero.
  'round.fight': { text: 'Next round. Fight!', how: 'call' },
  'roundWon.ours': { text: 'Your team takes the round!', how: 'call' },
  'roundWon.theirs': { text: 'The enemy takes the round.', how: 'tell' },
  roundLevel: { text: 'Nobody takes the round.', how: 'tell' },
  'last.you': { text: 'You are the last one standing!', how: 'call' },
  'last.ours': { text: 'Your team has one hero left!', how: 'call' },
  'last.theirs': { text: 'One enemy left!', how: 'call' },
  // Ember Run.
  'shrine.ours': { text: 'Your team has lit the shrine. Push the cart!', how: 'call' },
  'shrine.theirs': { text: 'The enemy has lit the shrine. Stop that cart!', how: 'call' },
  'cartHome.ours': { text: 'Your cart has reached their gate!', how: 'call' },
  'cartHome.theirs': { text: 'The enemy cart has reached your gate.', how: 'tell' },
  'cartHeld.ours': { text: 'The cart is held!', how: 'call' },
  'cartHeld.theirs': { text: 'Time is up. The enemy held the cart.', how: 'tell' },
  'camp.ours': { text: 'Your forward camp is set up.', how: 'tell' },
  'camp.theirs': { text: 'The enemy has a forward camp.', how: 'tell' },
  'campLost.ours': { text: 'Your forward camp is lost!', how: 'call' },
  'campLost.theirs': { text: 'The enemy camp is struck.', how: 'tell' },
  overtime: { text: 'Overtime!', how: 'call' },
  // Stronghold.
  'ring.ours': { text: 'Your team has taken the ring!', how: 'call' },
  'ring.theirs': { text: 'The enemy has taken the ring!', how: 'call' },
  ringMoved: { text: 'The ring is moving!', how: 'call' },
  // Signal Fires: each fire by where it stands for the player, near their gate, in the middle, or near the enemy's.
  'fire.ours.near': { text: 'The near fire is yours!', how: 'call' },
  'fire.ours.middle': { text: 'The middle fire is yours!', how: 'call' },
  'fire.ours.far': { text: 'The far fire is yours!', how: 'call' },
  'fire.theirs.near': { text: 'The enemy has lit the near fire!', how: 'call' },
  'fire.theirs.middle': { text: 'The enemy has lit the middle fire!', how: 'call' },
  'fire.theirs.far': { text: 'The enemy has lit the far fire!', how: 'call' },
  'fireOut.near': { text: 'Your near fire is out!', how: 'call' },
  'fireOut.middle': { text: 'Your middle fire is out!', how: 'call' },
  'fireOut.far': { text: 'Your far fire is out!', how: 'call' },
  'blaze.ours': { text: 'Blaze! All three fires are yours!', how: 'call' },
  'blaze.theirs': { text: 'The enemy holds all three fires!', how: 'call' },
  // Any match.
  'lead.ours': { text: 'Your team takes the lead!', how: 'call' },
  'lead.theirs': { text: 'The enemy takes the lead!', how: 'call' },
  'close.ours': { text: 'Your team is close to victory!', how: 'call' },
  'close.theirs': { text: 'The enemy is close to victory!', how: 'call' },
  oneMinute: { text: 'One minute remaining.', how: 'tell' },
  // The player's own runs of defeats, named as the screen names them (hud/impact.ts).
  streak2: { text: 'Double defeat!', how: 'call' },
  streak3: { text: 'Triple defeat!', how: 'call' },
  streak4: { text: 'Fourfold defeat!', how: 'call' },
  streak5: { text: 'A rout!', how: 'call' },
  // Oaths alight (oath/oath.ts): the player's own catching fire, an enemy's, and the player putting one out.
  'oath.mine': { text: 'Your oath burns!', how: 'call' },
  'oath.again': { text: 'Your oath burns again!', how: 'call' },
  'oath.foe': { text: "An enemy's oath burns. Bring them down!", how: 'call' },
  'oath.broken': { text: 'Oath broken!', how: 'call' },
  // The result.
  victory: { text: 'Victory!', how: 'call' },
  defeat: { text: 'Defeat.', how: 'tell' },
  draw: { text: 'A draw!', how: 'call' },
} as const satisfies Record<string, { text: string; how: Delivery }>;

export type AnnouncerLine = keyof typeof ANNOUNCER_LINES;

export const ANNOUNCER_IDS = Object.keys(ANNOUNCER_LINES) as AnnouncerLine[];

/** Where a line's recording is, under the game's assets. */
export const announcerPath = (line: AnnouncerLine): string => `voice/announcer/${line}.mp3`;

/** How much each kind of line matters: a more important one takes the place of a less important one waiting. */
// An enemy's oath catching fire weighs less than the player's own, so it never takes the place of theirs.
const WEIGHT = { result: 5, open: 4, turn: 3, streak: 3, oath: 3, foeOath: 2, state: 2 } as const;

/** What kind each line is, for its weight. */
const kindOf = (line: AnnouncerLine): keyof typeof WEIGHT => {
  if (line === 'victory' || line === 'defeat' || line === 'draw') return 'result';
  if (line.startsWith('open.') || line === 'round' || line === 'round.fight') return 'open';
  if (line.startsWith('streak')) return 'streak';
  if (line === 'oath.foe') return 'foeOath';
  if (line.startsWith('oath.')) return 'oath';
  if (line.startsWith('lead.') || line.startsWith('close.') || line === 'oneMinute') return 'state';
  return 'turn';
};

export const ANNOUNCER = {
  /** Seconds a waiting line may wait before it is dropped: a run of defeats goes stale first. */
  stale: { result: 8, open: 4, turn: 4, streak: 1.6, oath: 2.5, foeOath: 2.5, state: 5 },
  /**
   * Seconds after a line before it may be said again, for those that can come often: by the family a line is in
   * (the word before its first dot), or by the line itself. An enemy's oath catches fire often enough among ten
   * heroes that it is called at most once a minute.
   */
  rest: { ring: 12, lead: 25, fire: 6, 'oath.foe': 60 } as Record<string, number>,
  /** Seconds of quiet left after each line, so that two do not run into one another. */
  gap: 0.35,
  /** How many points short of the target a team is "close to victory": a tenth of the target, and at least one. */
  closeShare: 0.1,
  /** A change of lead is called only once either team has this share of the target, so the first blows are not. */
  leadFrom: 0.06,
} as const;

/** The rest a line has after it is said, its own or its family's, and what it is kept under; or 0. */
const restOf = (line: AnnouncerLine): [string, number] => {
  if (ANNOUNCER.rest[line] !== undefined) return [line, ANNOUNCER.rest[line]!];
  const family = line.split('.')[0]!;
  const rest = ANNOUNCER.rest[family] ?? 0;
  return [family, rest];
};

/**
 * Decides what the announcer says and when. `say` says a line and returns how many seconds it lasts; or 0 if
 * it cannot be said (the announcer is turned off, or there is no sound), and the line is let go; or less than
 * 0 if it cannot be said yet (its recording is still on its way), and the line waits for it, until it is stale.
 * Time is in seconds, given to each call.
 */
export class Announcer {
  private busyUntil = 0;
  private waiting: { line: AnnouncerLine; asked: number } | null = null;
  private readonly rested = new Map<string, number>();

  constructor(private readonly say: (line: AnnouncerLine) => number) {}

  /** Asks for a line. It is said now if nothing is being said, or waits its turn. */
  ask(line: AnnouncerLine, now: number): void {
    const [family, rest] = restOf(line);
    if (rest > 0 && now < (this.rested.get(family) ?? -Infinity)) return;
    const w = this.waiting;
    if (now >= this.busyUntil && !w) {
      if (this.speak(line, now)) this.waiting = { line, asked: now };
      return;
    }
    if (!w || WEIGHT[kindOf(line)] >= WEIGHT[kindOf(w.line)]) this.waiting = { line, asked: now };
  }

  /** Once a frame: a waiting line is said once the one before it is done, unless it has gone stale. */
  update(now: number): void {
    const w = this.waiting;
    if (!w || now < this.busyUntil) return;
    if (now - w.asked > ANNOUNCER.stale[kindOf(w.line)]) this.waiting = null;
    else if (!this.speak(w.line, now)) this.waiting = null;
  }

  /** Forgets everything waiting and being said: a new match. */
  reset(): void {
    this.busyUntil = 0;
    this.waiting = null;
    this.rested.clear();
  }

  /** Says a line now if it can be. True if it cannot be said yet, and should wait. */
  private speak(line: AnnouncerLine, now: number): boolean {
    const seconds = this.say(line);
    if (seconds < 0) return true;
    if (seconds === 0) return false;
    this.busyUntil = now + seconds + ANNOUNCER.gap;
    const [family, rest] = restOf(line);
    if (rest > 0) this.rested.set(family, now + rest);
    return false;
  }
}

/** Where a signal fire stands for the player, as `fireName` in main.ts tells it. */
export type FirePlace = 'near' | 'middle' | 'far';

/**
 * The line for a turn of an objective match, from the player's side, or null for one the announcer lets pass.
 * `mine` is the player's team, and `place` says where a signal fire stands for them.
 */
export const newsLine = (news: ObjectiveEvent, view: Pick<ObjectiveView, 'mode'>, mine: number, place: (index: number) => FirePlace, standing = false): AnnouncerLine | null => {
  const ours = 'team' in news && news.team === mine;
  const side = ours ? 'ours' : 'theirs';
  switch (news.type) {
    case 'roundStart':
      return news.round === 1 ? `open.${view.mode}` : view.mode === 'emberRun' ? 'round' : view.mode === 'elimination' ? 'round.fight' : null;
    case 'roundWon':
      return `roundWon.${side}`;
    case 'roundLevel':
      return 'roundLevel';
    case 'lastStanding':
      // The player's own side down to one: told to them as theirs to win, if it is them.
      return ours ? (standing ? 'last.you' : 'last.ours') : 'last.theirs';
    case 'ringTaken':
      return view.mode === 'emberRun' ? `shrine.${side}` : view.mode === 'stronghold' ? `ring.${side}` : null;
    case 'cartHome':
      return `cartHome.${side}`;
    case 'cartHeld':
      return `cartHeld.${side}`;
    case 'campOpen':
      return `camp.${side}`;
    case 'campClosed':
      return `campLost.${side}`;
    case 'overtime':
    case 'suddenDeath':
      return 'overtime';
    case 'ringMoved':
      return 'ringMoved';
    case 'fireLit':
      return `fire.${side}.${place(news.index)}`;
    case 'fireOut':
      // Only the player's own fire going out is called; putting out theirs is told by the lighting that follows.
      return ours ? `fireOut.${place(news.index)}` : null;
    case 'blaze':
      return `blaze.${side}`;
    default:
      return null;
  }
};

/** What the announcer watches of a match each frame: the score, the target and the time left. */
export interface MatchState {
  /** The player's team. */
  mine: number;
  score: readonly number[];
  target: number;
  /** Seconds left in the match. */
  left: number;
  /** True where a change of lead is worth calling: not in Ember Run, whose points the turns already call. */
  leads: boolean;
}

/**
 * Watches the state of a match for the lines nothing else tells of: a change of lead, a team close to victory
 * (once each), and the last minute (once). Make a new one for each match.
 */
export class MatchWatch {
  private leader = -1;
  private readonly close = new Set<number>();
  private lastLeft = Infinity;

  /** The lines the match now calls for, given its state this frame. */
  step(s: MatchState): AnnouncerLine[] {
    const out: AnnouncerLine[] = [];
    const [a = 0, b = 0] = s.score;
    const leader = a > b ? 0 : b > a ? 1 : -1;
    // The first lead once past the first blows is called, and after that each time the lead changes hands.
    if (s.leads && leader !== -1 && Math.max(a, b) >= Math.max(1, s.target * ANNOUNCER.leadFrom)) {
      if (leader !== this.leader) out.push(leader === s.mine ? 'lead.ours' : 'lead.theirs');
      this.leader = leader;
    }
    const margin = Math.max(1, Math.ceil(s.target * ANNOUNCER.closeShare));
    for (const team of [0, 1]) {
      const score = s.score[team] ?? 0;
      if (s.target > 1 && score < s.target && score >= s.target - margin && !this.close.has(team)) {
        this.close.add(team);
        out.push(team === s.mine ? 'close.ours' : 'close.theirs');
      }
    }
    if (this.lastLeft > 60 && s.left <= 60 && s.left > 50) out.push('oneMinute');
    this.lastLeft = s.left;
    return out;
  }
}

/** The line for the player's run of defeats, or null for none. */
export const streakLine = (n: number): AnnouncerLine | null => (n < 2 ? null : n === 2 ? 'streak2' : n === 3 ? 'streak3' : n === 4 ? 'streak4' : 'streak5');
