// Small marks shared by a trial's card and the Trials page: a medal, and the key a task is done with.

import type { AbilitySlot } from '../../sim/data';
import { type Action, type Keys, firstKey } from '../keys';
import { MEDAL_NAMES, type Medal } from './trials';

/** The action each of a hero's buttons is pressed with. */
const SLOT_ACTION: Record<AbilitySlot, Action> = { primary: 'fire', alt: 'alt', q: 'q', f: 'f', ult: 'ult' };

/** The markup of a medal: a disc, lit in its metal, or a faint ring for none yet. */
export const medalHtml = (medal: Medal | null, cls = ''): string =>
  `<i class="medal ${medal ?? 'none'}${cls ? ` ${cls}` : ''}" aria-label="${medal ? MEDAL_NAMES[medal] : 'No medal yet'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.2l1.9 4 4.3.5-3.2 2.9.9 4.3-3.9-2.2-3.9 2.2.9-4.3-3.2-2.9 4.3-.5z"/></svg></i>`;

/** The first key of a task's button, for the end of its line, or nothing where any button will do. */
export const keyOf = (keys: Keys, slot: AbilitySlot | null): string => {
  const key = slot ? firstKey(keys, SLOT_ACTION[slot]) : '';
  return key ? `<kbd>${key}</kbd>` : '<span></span>';
};
