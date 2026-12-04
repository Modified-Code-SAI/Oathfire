// The heroes' voices: a few spoken lines for each hero, as a man and as a woman, and their cries. They are
// recordings in `public/assets/voice/<hero>/<body>/<kind>-<n>.mp3`, credited in `public/assets/ART-CREDITS.md`.
// The spoken lines were made with a voice maker that runs on a computer (there are no actors). The cries,
// which a voice maker cannot make, are real people's, from recordings given to the public domain.
//
// A hero speaks when they use their ultimate (everyone near hears it: the genre's warning that something
// big is coming), when their ultimate is ready and when they defeat someone (only they hear those), and
// when they fall. They cry out when a hard blow lands on them, and grunt with effort when they throw
// themselves into a charge, a leap or a heavy swing, or haul themselves up a ledge. The voices are fetched
// for a hero the first time one is seen, so a match only loads the voices of the heroes in it.
//
// They also speak to their own team, for the calls of the call wheel and pings (src/sim/calls.ts). Those
// lines are fetched only for the player's own team, since nobody else hears them.

import type { Body, HeroId } from '../../sim/data';

/** What a line is said for. */
export type LineKind = 'ult' | 'ready' | 'defeat' | 'fall';

/** A sound with no words: a cry of pain, or a grunt of effort. */
export type CryKind = 'hurt' | 'effort';

/**
 * What a hero says to their team (src/sim/calls.ts). The ultimate's call is `ready` when it is, and
 * `charging` while it is not.
 */
export type CallLine = 'heal' | 'group' | 'push' | 'hold' | 'back' | 'charging' | 'thanks' | 'hello' | 'omw' | 'enemy' | 'here';

/** Anything a voice says. */
export type Utterance = LineKind | CryKind | CallLine;

/** How many takes of each cry every voice has. */
export const CRY_TAKES: Record<CryKind, number> = { hurt: 3, effort: 3 };

export const isCry = (kind: Utterance): kind is CryKind => kind === 'hurt' || kind === 'effort';

/** Everything one hero's voice says to anyone, and how many takes there are of each. */
export const takesOf = (hero: HeroId): Array<[Utterance, number]> => [
  ...(Object.keys(VOICE_LINES[hero]) as LineKind[]).map((kind): [Utterance, number] => [kind, VOICE_LINES[hero][kind].length]),
  ...(Object.keys(CRY_TAKES) as CryKind[]).map((kind): [Utterance, number] => [kind, CRY_TAKES[kind]]),
];

/** Everything one hero's voice says only to their team: one take of each. */
export const callTakesOf = (hero: HeroId): Array<[Utterance, number]> => (Object.keys(CALL_LINES[hero]) as CallLine[]).map((kind) => [kind, 1]);

export const isCallLine = (kind: Utterance): kind is CallLine => kind in CALL_LINES.warrior;

/**
 * Every line, as said by both versions of each hero. An ultimate call with forms is said only for
 * those forms of the ultimate, as it names what they do; the rest fit every form.
 */
export const VOICE_LINES: Record<HeroId, Record<LineKind, ReadonlyArray<{ text: string; forms?: readonly string[] }>>> = {
  warrior: {
    ult: [{ text: 'Here comes the avalanche!', forms: ['avalanche', 'riftcleave'] }, { text: 'Nothing stands before us!' }],
    ready: [{ text: 'My fury is ready. Say the word.' }],
    defeat: [{ text: 'Stay down.' }, { text: 'Down you go.' }],
    fall: [{ text: 'Hold... the line...' }],
  },
  templar: {
    ult: [{ text: 'Stand in the light!' }, { text: 'The sun is with us!' }],
    ready: [{ text: 'The sun is ready to rise.' }],
    defeat: [{ text: 'Judged.' }, { text: 'The sun sees all.' }],
    fall: [{ text: 'The light... fades...' }],
  },
  pyromancer: {
    ult: [{ text: 'Look up, and burn!' }, { text: 'The sky is falling on you!' }],
    ready: [{ text: 'The sky is mine to drop.' }],
    defeat: [{ text: 'Ashes.' }, { text: 'Burned out.' }],
    fall: [{ text: 'The fire... goes out...' }],
  },
  necromancer: {
    ult: [{ text: 'Rise, and crush them!', forms: ['ossuaryGiant', 'bonetide'] }, { text: 'Death comes for you all!' }],
    ready: [{ text: 'The grave is restless.' }],
    defeat: [{ text: 'Your bones are mine.' }, { text: 'Join the dead.' }],
    fall: [{ text: 'Death... is patient...' }],
  },
  rogue: {
    ult: [{ text: "You're marked. Run.", forms: ['killingMark'] }, { text: 'The night is mine!' }],
    ready: [{ text: 'My blades are ready.' }],
    defeat: [{ text: 'Too slow.' }, { text: 'You never saw me.' }],
    fall: [{ text: 'Into the dark...' }],
  },
  druid: {
    ult: [{ text: 'The bear wakes!' }, { text: "Feel the forest's weight!" }],
    ready: [{ text: 'The great bear is ready.' }],
    defeat: [{ text: 'Back to the soil.' }, { text: 'Rooted out.' }],
    fall: [{ text: 'The forest... remembers...' }],
  },
  cleric: {
    ult: [{ text: 'Hear my prayer!' }, { text: 'Grace be with us!' }],
    ready: [{ text: 'My prayer is ready.' }],
    defeat: [{ text: 'Rest now.' }, { text: 'Forgiven.' }],
    fall: [{ text: 'Keep... the light...' }],
  },
  shaman: {
    ult: [{ text: 'The storm answers me!' }, { text: 'Wind and rain, to me!' }],
    ready: [{ text: 'The storm is gathering.' }],
    defeat: [{ text: 'Struck down.' }, { text: 'Blown away.' }],
    fall: [{ text: 'The wind... dies...' }],
  },
};

/** What each hero says to their team, in their own words. */
export const CALL_LINES: Record<HeroId, Record<CallLine, string>> = {
  warrior: {
    heal: 'I need healing!', group: 'On me! Form up!', push: 'Forward! Push!', hold: 'Hold this ground!', back: 'Fall back! Regroup!',
    charging: 'My fury is building.', thanks: 'My thanks.', hello: 'Well met.', omw: 'On my way!', enemy: 'Enemy here!', here: 'Over here!',
  },
  templar: {
    heal: 'I need healing!', group: 'Gather to me!', push: 'Advance, in the light!', hold: 'Hold the line here!', back: 'Fall back!',
    charging: 'The sun is still rising.', thanks: 'Bless you.', hello: 'Greetings.', omw: "I'm coming!", enemy: 'Enemy sighted!', here: 'Look here!',
  },
  pyromancer: {
    heal: 'Heal me, quickly!', group: 'Stay together!', push: "Let's burn through them!", hold: 'Hold here!', back: 'Back off! Fall back!',
    charging: 'My fire is building.', thanks: 'Thanks!', hello: 'Hello there.', omw: 'On my way!', enemy: 'Enemy, right there!', here: 'Over here!',
  },
  necromancer: {
    heal: 'I need healing.', group: 'Gather, all of you.', push: 'Advance.', hold: 'We hold here.', back: 'Withdraw. Now.',
    charging: 'The grave stirs.', thanks: 'Noted.', hello: 'Greetings.', omw: 'I am coming.', enemy: 'An enemy, there.', here: 'Here.',
  },
  rogue: {
    heal: 'Need a heal!', group: 'Group up!', push: 'Go, go, go!', hold: 'Hold here.', back: 'Pull back!',
    charging: 'My blades are sharpening.', thanks: 'Thanks.', hello: 'Hey.', omw: 'On my way.', enemy: 'Enemy spotted!', here: 'Over here.',
  },
  druid: {
    heal: 'I need healing!', group: 'Gather, pack!', push: 'Charge them down!', hold: 'Stand your ground!', back: 'Fall back!',
    charging: 'The bear is stirring.', thanks: 'Thank you.', hello: 'Peace, friend.', omw: 'I\'m on my way!', enemy: 'Enemy here!', here: 'Over here!',
  },
  cleric: {
    heal: 'I need healing!', group: 'Stay close to me!', push: 'Forward, together!', hold: 'Hold here!', back: 'Fall back!',
    charging: 'My prayer is nearly ready.', thanks: 'Thank you!', hello: 'Hello, friend.', omw: "I'm on my way!", enemy: 'Enemy here!', here: 'Over here!',
  },
  shaman: {
    heal: 'I need healing!', group: 'Group up!', push: 'Strike now!', hold: 'Hold this place!', back: 'Fall back!',
    charging: 'The storm is building.', thanks: 'Thanks, friend.', hello: 'Hail.', omw: 'On my way!', enemy: 'Enemy here!', here: 'Over here!',
  },
};

/** Where one line's recording is, under the game's assets. */
export const linePath = (hero: HeroId, body: Body, kind: Utterance, n: number): string => `voice/${hero}/${body}/${kind}-${n + 1}.mp3`;

/**
 * The takes a hero may use for this, as numbers into `VOICE_LINES` for a line. `form` is the ultimate's
 * form, for an ultimate call. Every take of a cry fits.
 */
export const linesFor = (hero: HeroId, kind: Utterance, form?: string): number[] => {
  if (isCry(kind)) return Array.from({ length: CRY_TAKES[kind] }, (_, n) => n);
  if (isCallLine(kind)) return [0];
  const lines = VOICE_LINES[hero][kind];
  const fit = lines.map((line, n) => (!line.forms || !form || line.forms.includes(form) ? n : -1)).filter((n) => n >= 0);
  return fit.length ? fit : lines.map((_, n) => n);
};

/** The words of the `n`th take of a line, or null for a cry, which has none. Both versions of a hero say the same words. */
export const lineText = (hero: HeroId, kind: Utterance, n: number): string | null =>
  isCry(kind) ? null : isCallLine(kind) ? CALL_LINES[hero][kind] : (VOICE_LINES[hero][kind][n]?.text ?? null);

/** The voices that have been fetched, by hero and body, each line a decoded recording or null if it would not load. */
export class VoiceBank {
  private readonly lines = new Map<string, Array<AudioBuffer | null>>();
  private readonly asked = new Set<string>();
  /** The last line each voice said for each kind, so it says the other one next. */
  private readonly last = new Map<string, number>();

  /**
   * Starts fetching one hero's voice if it has not been asked for. Safe to call every tick. A line that will
   * not load is left out, and the hero says nothing for it.
   */
  want(ctx: BaseAudioContext, hero: HeroId, body: Body, base = `${import.meta.env.BASE_URL}assets/`): void {
    this.load(ctx, hero, body, `${hero}/${body}`, takesOf(hero), base);
  }

  /** Starts fetching what one hero's voice says to their team, if it has not been asked for. Safe to call every tick. */
  wantCalls(ctx: BaseAudioContext, hero: HeroId, body: Body, base = `${import.meta.env.BASE_URL}assets/`): void {
    this.load(ctx, hero, body, `${hero}/${body}/calls`, callTakesOf(hero), base);
  }

  private load(ctx: BaseAudioContext, hero: HeroId, body: Body, ask: string, takes: Array<[Utterance, number]>, base: string): void {
    if (this.asked.has(ask) || typeof fetch !== 'function') return;
    this.asked.add(ask);
    const voice = `${hero}/${body}`;
    for (const [kind, count] of takes) {
      const key = `${voice}/${kind}`;
      const said = new Array<AudioBuffer | null>(count).fill(null);
      this.lines.set(key, said);
      said.forEach((_, n) => {
        void fetch(base + linePath(hero, body, kind, n))
          .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
          .then((bytes) => new Promise<AudioBuffer>((resolve, reject) => {
            const result = ctx.decodeAudioData(bytes, resolve, reject);
            if (result && typeof result.then === 'function') result.then(resolve, reject);
          }))
          .then((buffer) => { said[n] = buffer; })
          .catch(() => {});
      });
    }
  }

  /** A line for this, not the one this voice said last time if there is another, or null if none has loaded. */
  pick(hero: HeroId, body: Body, kind: Utterance, form?: string): AudioBuffer | null {
    const key = `${hero}/${body}/${kind}`;
    const said = this.lines.get(key);
    if (!said) return null;
    const ready = linesFor(hero, kind, form).filter((n) => said[n]);
    if (!ready.length) return null;
    const fresh = ready.filter((n) => n !== this.last.get(key));
    const pool = fresh.length ? fresh : ready;
    const n = pool[Math.floor(Math.random() * pool.length)]!;
    this.last.set(key, n);
    return said[n]!;
  }

  /** Which take of a line was picked last, for its words. */
  lastTake(hero: HeroId, body: Body, kind: Utterance): number | undefined {
    return this.last.get(`${hero}/${body}/${kind}`);
  }
}
