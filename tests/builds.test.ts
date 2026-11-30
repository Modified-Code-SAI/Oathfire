// Builds: the form a hero carries on each of their five buttons. A build is
// chosen before the match and fixed for it.

import { beforeAll, describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, HERO_DATA, HERO_IDS, STANDARD_BUILD, abilityText, cleanBuild, formOf, formText, formsOf } from '../src/sim/data';
import { HEROES } from '../src/sim/heroes';
import { SnapshotDecoder, SnapshotEncoder, SnapshotTables } from '../src/sim/net/snapshot';
import { entityLists } from '../src/sim/net/state';
import { ByteReader, ByteWriter } from '../src/sim/net/wire';
import { initPhysics } from '../src/sim/physics';
import { BTN } from '../src/sim/types';
import { Match, seconds } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

describe('a build', () => {
  it('falls back to the standard form for anything missing, unknown or malformed', () => {
    expect(cleanBuild('warrior')).toEqual(STANDARD_BUILD);
    expect(cleanBuild('warrior', null)).toEqual(STANDARD_BUILD);
    expect(cleanBuild('warrior', { primary: 1, ult: 1 })).toEqual({ ...STANDARD_BUILD, primary: 1, ult: 1 });
    expect(cleanBuild('warrior', { primary: 99, alt: -1, q: 1.5, f: '1', ult: Number.NaN })).toEqual(STANDARD_BUILD);
    // What it returns is always a fresh build, never the shared standard one.
    expect(cleanBuild('warrior')).not.toBe(STANDARD_BUILD);
  });

  it('is kept by the hero for the whole match, and a hero given none plays the standard kit', () => {
    const m = new Match();
    const plain = m.add('warrior', 0, 0, 10);
    const built = m.add('warrior', 0, 4, 10, undefined, { q: 1, f: 1 });
    expect(plain.hero!.build).toEqual(STANDARD_BUILD);
    expect(built.hero!.build).toEqual({ ...STANDARD_BUILD, q: 1, f: 1 });
    expect(formOf('warrior', 'q', built.hero!.build)).toBe('dreadRoar');
    expect(formOf('warrior', 'alt', built.hero!.build)).toBe('raiseShield');
  });

  it('sets each wait by the form on that button', () => {
    const m = new Match();
    const plain = m.add('warrior', 0, 0, 10);
    const built = m.add('warrior', 0, 4, 10, undefined, { f: 1 });
    m.ready();
    m.tap(plain, BTN.F);
    m.tap(built, BTN.F);
    expect(plain.hero!.cooldownMax.f).toBe(seconds(HERO_DATA.warrior.bullRush.cooldown));
    expect(built.hero!.cooldownMax.f).toBe(seconds(HERO_DATA.warrior.breakthrough.cooldown));
    expect(built.hero!.cooldown.f).toBeGreaterThan(plain.hero!.cooldown.f);
    // The buttons whose form did not change wait as they always did.
    expect(built.hero!.cooldownMax.q).toBe(plain.hero!.cooldownMax.q);
  });

  it('survives a defeat and the return to the spawn', () => {
    const m = new Match();
    const war = m.add('warrior', 0, 0, 10, undefined, { primary: 1, ult: 1 });
    const foe = m.add('pyromancer', 1, 0, 0);
    m.ready();
    m.sim.damage(war, 99999, foe, 'test', war.pos);
    m.run(12);
    expect(war.alive).toBe(true);
    expect(war.hero!.build).toEqual({ ...STANDARD_BUILD, primary: 1, ult: 1 });
  });

  it('travels in the match state to its own player and to everyone else', () => {
    const m = new Match();
    const mine = m.add('pyromancer', 0, 0, 10, undefined, { alt: 1, ult: 1 });
    const theirs = m.add('warrior', 1, 0, 0, undefined, { primary: 1 });
    m.ready();
    const tables = new SnapshotTables();
    const decoder = new SnapshotDecoder();
    const w = new ByteWriter();
    tables.beginTick();
    new SnapshotEncoder().writeLists(w, tables, entityLists(m.sim, new Set<string>()), mine.id);
    decoder.readLists(new ByteReader(w.finish()));
    const got = (u: typeof mine) => (decoder.items('units').get(u.id) as unknown as typeof mine).hero!.build;
    expect(got(mine)).toEqual(mine.hero!.build);
    expect(got(theirs)).toEqual(theirs.hero!.build);
  });
});

describe('the forms', () => {
  it('start with the standard one on every button of every hero', () => {
    for (const id of HERO_IDS) {
      for (const slot of ABILITY_SLOTS) {
        const forms = formsOf(id, slot);
        expect(forms[0]).toBe(HERO_DATA[id].slots[slot]);
        expect(new Set(forms).size).toBe(forms.length);
        expect(abilityText(id, slot)).toEqual(formText(id, forms[0]!));
      }
    }
  });

  it('each have a name and a one-line description, and no two abilities in the game share a name', () => {
    const names = new Map<string, string>();
    for (const id of HERO_IDS) {
      for (const slot of ABILITY_SLOTS) {
        for (const form of formsOf(id, slot)) {
          const text = formText(id, form);
          expect(text.name.length, `${id} ${form}`).toBeGreaterThan(2);
          expect(text.blurb.length, `${id} ${form}`).toBeGreaterThan(10);
          expect(text.blurb.length, `${id} ${form}`).toBeLessThan(130);
          expect(names.has(text.name), `${text.name} is used twice`).toBe(false);
          names.set(text.name, `${id} ${form}`);
        }
      }
    }
  });

  it('show their own name on the button once a build puts them there', () => {
    expect(abilityText('pyromancer', 'q').name).toBe('Frost Ring');
    expect(abilityText('pyromancer', 'q', { ...STANDARD_BUILD, q: 1 }).name).toBe('Thrown Ring');
    expect(abilityText('warrior', 'ult', { ...STANDARD_BUILD, ult: 1 }).name).toBe('Riftcleave');
    // A number that names no form shows the standard one.
    expect(abilityText('warrior', 'ult', { ...STANDARD_BUILD, ult: 7 }).name).toBe('Avalanche');
  });

  it('have rules for their waits wherever a hero has more than one form on a button with a wait', () => {
    for (const id of HERO_IDS) {
      const waits = (['alt', 'q', 'f'] as const).filter((slot) => formsOf(id, slot).length > 1);
      if (waits.length > 0) expect(HEROES[id].cooldownsFor, id).toBeTypeOf('function');
    }
  });
});
