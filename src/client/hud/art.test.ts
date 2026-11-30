// The menu and the display ask for pictures by name. A hero or an ability without its picture would show
// as an empty frame, so this checks that every one is in the assets folder.

import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, HERO_DATA, HERO_IDS, formsOf } from '../../sim/data';

const root = 'public/assets';

describe('the pictures the menu and the display ask for', () => {
  it('has a tall picture and a face of every hero, male and female', () => {
    for (const hero of HERO_IDS) {
      for (const body of ['male', 'female']) {
        expect(existsSync(`${root}/portraits/${hero}_${body}.webp`), `${hero}_${body}.webp`).toBe(true);
        expect(existsSync(`${root}/portraits/${hero}_${body}_face.webp`), `${hero}_${body}_face.webp`).toBe(true);
      }
    }
  });

  it('has a painted picture of every ability', () => {
    const names = new Set<string>();
    for (const hero of HERO_IDS) for (const slot of ABILITY_SLOTS) names.add(HERO_DATA[hero].slots[slot]);
    expect(names.size).toBe(40);
    for (const name of names) expect(existsSync(`${root}/icons/${name}.webp`), `${name}.webp`).toBe(true);
  });

  it('has a painted picture of every other form a button can take', () => {
    const forms = new Set<string>();
    for (const hero of HERO_IDS) for (const slot of ABILITY_SLOTS) for (const form of formsOf(hero, slot).slice(1)) forms.add(form);
    expect(forms.size).toBeGreaterThanOrEqual(10);
    for (const name of forms) expect(existsSync(`${root}/icons/${name}.webp`), `${name}.webp`).toBe(true);
  });
});
