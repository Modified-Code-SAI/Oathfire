// The clips of the heroes' abilities on the Heroes page: one for every form of every button, each kept small,
// and none on disk that the game does not know of.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, HERO_IDS, formsOf } from '../../sim/data';
import { CLIPPED, clipCaption, clipOf } from './preview';

const DIR = 'public/assets/clips';

describe('the ability clips', () => {
  it('cover every form of every button of every hero', () => {
    for (const hero of HERO_IDS) for (const slot of ABILITY_SLOTS) for (const form of formsOf(hero, slot)) expect(CLIPPED.has(form), `${hero} ${slot} ${form}`).toBe(true);
    expect(CLIPPED.size).toBe(HERO_IDS.length * ABILITY_SLOTS.length * 3);
  });

  it('name only forms the heroes have', () => {
    const forms = new Set(HERO_IDS.flatMap((hero) => ABILITY_SLOTS.flatMap((slot) => formsOf(hero, slot))));
    for (const form of CLIPPED) expect(forms.has(form), form).toBe(true);
  });

  it('are each on disk, small, and the only clips there', () => {
    for (const form of CLIPPED) {
      const file = `${DIR}/${form}.webm`;
      expect(existsSync(file), file).toBe(true);
      // A few seconds at 640 x 360: anything much bigger was cut or packed wrongly.
      expect(statSync(file).size, file).toBeLessThan(400 * 1024);
    }
    const files = readdirSync(DIR).filter((f) => f.endsWith('.webm'));
    expect(files.map((f) => f.replace(/\.webm$/, '')).sort()).toEqual([...CLIPPED].sort());
  });

  it('are found by form, and a form not filmed has none', () => {
    expect(clipOf('cinderBolt')).toMatch(/assets\/clips\/cinderBolt\.webm$/);
    expect(clipOf('sparkFan')).toMatch(/assets\/clips\/sparkFan\.webm$/);
    expect(clipOf('notAForm')).toBeNull();
  });

  it('are captioned with the key and the name of the form shown', () => {
    expect(clipCaption('pyromancer', 'frostRing', '<kbd>Q</kbd>')).toBe('<span class="k"><kbd>Q</kbd></span><b>Frost Ring</b>');
    expect(clipCaption('pyromancer', 'rimewall', '<kbd>Q</kbd>')).toContain('Rimewall');
  });
});
