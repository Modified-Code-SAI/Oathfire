// The heroes' voices: a few spoken lines for each hero, as a man and as a woman. They are recordings in
// `public/assets/voice/<hero>/<body>/<kind>-<n>.mp3`, made with a voice maker that runs on a computer (there
// are no actors), and credited in `public/assets/ART-CREDITS.md`.
//
// A hero speaks when they use their ultimate (everyone near hears it: the genre's warning that something
// big is coming), when their ultimate is ready and when they defeat someone (only they hear those), and
// when they fall. The lines are fetched for a hero the first time one is seen, so a match only loads the
// voices of the heroes in it.

import type { Body, HeroId } from '../../sim/data';

/** What a line is said for. */
export type LineKind = 'ult' | 'ready' | 'defeat' | 'fall';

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

/** Where one line's recording is, under the game's assets. */
export const linePath = (hero: HeroId, body: Body, kind: LineKind, n: number): string => `voice/${hero}/${body}/${kind}-${n + 1}.mp3`;

/** The lines a hero may say for this, as numbers into `VOICE_LINES`. `form` is the ultimate's form, for an ultimate call. */
export const linesFor = (hero: HeroId, kind: LineKind, form?: string): number[] => {
  const lines = VOICE_LINES[hero][kind];
  const fit = lines.map((line, n) => (!line.forms || !form || line.forms.includes(form) ? n : -1)).filter((n) => n >= 0);
  return fit.length ? fit : lines.map((_, n) => n);
};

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
    const voice = `${hero}/${body}`;
    if (this.asked.has(voice) || typeof fetch !== 'function') return;
    this.asked.add(voice);
    for (const kind of Object.keys(VOICE_LINES[hero]) as LineKind[]) {
      const key = `${voice}/${kind}`;
      const said = new Array<AudioBuffer | null>(VOICE_LINES[hero][kind].length).fill(null);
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
  pick(hero: HeroId, body: Body, kind: LineKind, form?: string): AudioBuffer | null {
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
}
