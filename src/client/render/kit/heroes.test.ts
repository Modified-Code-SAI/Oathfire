// Whose effects are in whose file.
//
// Each hero's ability effects are in a file of that hero's own (warrior.ts, templar.ts and so on), so that changing
// one hero's effects means working in that hero's file and no other. The switch in kitFx.ts asks each hero in turn
// to draw an ability that was cast or went off, and the first to say it is theirs draws it. That only holds while
// every file draws its own hero's abilities alone: an ability named in two files would be drawn by whichever was
// asked first, and one named in the wrong file would sit where nobody looks for it.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, HERO_IDS, type HeroId, formsOf } from '../../../sim/data';

/** Whose ability each is, from the rules' own lists. */
const OWNER = new Map<string, HeroId>();
for (const hero of HERO_IDS) for (const slot of ABILITY_SLOTS) for (const form of formsOf(hero, slot)) OWNER.set(form, hero);

/** The abilities a hero's file answers for in one of its two switches: the `case` names inside that method. */
const drawn = (hero: HeroId, method: 'cast' | 'burst'): string[] => {
  const source = readFileSync(fileURLToPath(new URL(`./${hero}.ts`, import.meta.url)), 'utf8');
  const from = source.indexOf(`\n  ${method}(ev: `);
  if (from < 0) return [];
  const body = source.slice(from, source.indexOf('\n  }\n', from));
  return [...body.matchAll(/^ {6}case '(\w+)':/gm)].map((m) => m[1]!);
};

describe("each hero's effects", () => {
  it('are found: every hero has a file that answers for abilities, more than fifty between them', () => {
    // The rest of the 120 are drawn by what they throw or place (a shot, a circle, a wall), not by a cast of their own.
    const all = HERO_IDS.flatMap((hero) => [...drawn(hero, 'cast'), ...drawn(hero, 'burst')]);
    for (const hero of HERO_IDS) expect(drawn(hero, 'cast').length, hero).toBeGreaterThan(0);
    expect(new Set(all).size).toBeGreaterThan(50);
  });

  it.each(HERO_IDS)("the %s's file draws that hero's abilities and no other's", (hero) => {
    for (const method of ['cast', 'burst'] as const) {
      for (const ability of drawn(hero, method)) expect(OWNER.get(ability), `${ability} in ${hero}.ts ${method}()`).toBe(hero);
    }
  });

  it('name no ability twice in one switch, which would leave the second never drawn', () => {
    for (const hero of HERO_IDS) {
      for (const method of ['cast', 'burst'] as const) {
        const names = drawn(hero, method);
        expect(names.filter((n, i) => names.indexOf(n) !== i), `${hero}.ts ${method}()`).toEqual([]);
      }
    }
  });
});
