// What each emote is on a hero's body: which move or clip it plays, and whether it plays once, keeps its last
// pose or goes round; and what the wheel calls it. The moves are in render/emoteMoves.ts, the rules of how
// often in sim/emotes.ts.

import type { HeroId } from '../../sim/data';
import type { EmoteId } from '../../sim/emotes';
import { SIGNATURES } from '../render/emoteMoves';

/** How an emote plays: once and let go, kept at its last pose, or round and round. */
export type EmoteHow = 'once' | 'hold' | 'loop';

/** The move (or the shared clip) an emote plays on a hero's body, and how. */
export const emoteMove = (hero: HeroId, id: EmoteId): readonly [string, EmoteHow] => {
  switch (id) {
    case 'cheer':
      return ['victory', 'once'];
    case 'own':
      return [`emote_${hero}`, 'once'];
    case 'sit':
      return ['emote_sit', 'hold'];
    case 'dance':
      return ['emote_dance', 'loop'];
    default:
      return [`emote_${id}`, 'once'];
  }
};

const NAMES: Readonly<Record<Exclude<EmoteId, 'own'>, string>> = { wave: 'Wave', cheer: 'Cheer', dance: 'Dance', sit: 'Sit', bow: 'Bow' };

/** What the wheel calls an emote, for this hero: their own gesture goes by its own name. */
export const emoteName = (hero: HeroId, id: EmoteId): string => (id === 'own' ? SIGNATURES[hero].name : NAMES[id]);

/** The victory pose this hero strikes in the line-up of the winning team. */
export const victoryPose = (hero: HeroId): string => `pose_${hero}`;
