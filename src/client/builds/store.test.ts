import { describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, HERO_IDS, STANDARD_BUILD, formsOf } from '../../sim/data';
import { Builds, EARNING, type Keeper, accountKey } from './store';

/** A stand-in for the browser's storage. */
const shelf = (): Keeper & { held: Map<string, string> } => {
  const held = new Map<string, string>();
  return { held, getItem: (key) => held.get(key) ?? null, setItem: (key, value) => void held.set(key, value) };
};

/** A match against bots, as long as they usually run. */
const MATCH = 4 * 60;
/** How many forms the warrior has beyond his standard five. */
const TO_EARN = ABILITY_SLOTS.reduce((n, slot) => n + formsOf('warrior', slot).length - 1, 0);

describe('a player\'s builds', () => {
  it('start as the standard forms, with nothing else earned', () => {
    const b = new Builds(shelf());
    for (const hero of HERO_IDS) {
      expect(b.buildFor(hero, 'skirmish')).toEqual(STANDARD_BUILD);
      expect(b.buildFor(hero, 'practice')).toEqual(STANDARD_BUILD);
      for (const slot of ABILITY_SLOTS) expect(b.has(hero, formsOf(hero, slot)[0]!)).toBe(true);
    }
    expect(b.locked('pyromancer')).toEqual(ABILITY_SLOTS.flatMap((slot) => formsOf('pyromancer', slot).slice(1)));
    expect(b.locked('pyromancer')).toContain('emberRain');
    expect(b.has('pyromancer', 'sparkFan')).toBe(false);
    expect(b.picks('pyromancer')).toBe(0);
  });

  it('let any form be tried in the practice yard, and fall back to the standard one in a match', () => {
    const b = new Builds(shelf());
    b.choose('pyromancer', 'primary', 'sparkFan');
    expect(b.chosen('pyromancer', 'primary')).toBe('sparkFan');
    expect(b.buildFor('pyromancer', 'practice').primary).toBe(1);
    expect(b.buildFor('pyromancer', 'skirmish').primary).toBe(0);
    expect(b.carried('pyromancer', 'primary', 'skirmish')).toBe('cinderBolt');
    // A form that is not this button's is not taken.
    b.choose('pyromancer', 'primary', 'emberRain');
    expect(b.chosen('pyromancer', 'primary')).toBe('sparkFan');
  });

  it('earn the first form in two matches, and count no more than is left to earn', () => {
    const b = new Builds(shelf());
    const first = b.matchEnded('warrior', MATCH, true);
    expect(first).toEqual({ points: MATCH / 60 * EARNING.perMinute + EARNING.finish, picks: 0, mastery: { from: 0, to: 60 } });
    expect(b.picks('warrior')).toBe(0);
    expect(b.progress('warrior')).toBeCloseTo(0.6);
    expect(b.matchEnded('warrior', MATCH, true).picks).toBe(1);
    expect(b.picks('warrior')).toBe(1);
    expect(b.points('warrior')).toBe(20);
    // Another hero's progress is their own.
    expect(b.progress('pyromancer')).toBe(0);

    // A great deal of play earns each form once and then stops.
    for (let i = 0; i < 80; i++) b.matchEnded('warrior', MATCH, true);
    expect(b.picks('warrior')).toBe(TO_EARN);
    expect(b.points('warrior')).toBe(0);
    expect(b.matchEnded('warrior', MATCH, true)).toMatchObject({ points: 0, picks: 0 });
  });

  it('give less for a match left early, and nothing to a hero with no forms to earn', () => {
    const b = new Builds(shelf());
    expect(b.matchEnded('pyromancer', 150, false)).toEqual({ points: 25, picks: 0, mastery: { from: 0, to: 25 } });
    const plain = HERO_IDS.find((hero) => !b.hasForms(hero));
    if (plain) expect(b.matchEnded(plain, MATCH, true)).toMatchObject({ points: 0, picks: 0 });
  });

  it('spend a pick on the form the player chooses, and put it on its button', () => {
    const b = new Builds(shelf());
    expect(b.unlock('warrior', 'dreadRoar')).toBe(false);
    b.matchEnded('warrior', MATCH, true);
    b.matchEnded('warrior', MATCH, true);
    expect(b.unlock('warrior', 'hurledAxe')).toBe(false);
    expect(b.unlock('warrior', 'sparkFan')).toBe(false);
    expect(b.unlock('warrior', 'dreadRoar')).toBe(true);
    expect(b.has('warrior', 'dreadRoar')).toBe(true);
    expect(b.picks('warrior')).toBe(0);
    expect(b.buildFor('warrior', 'skirmish')).toEqual({ ...STANDARD_BUILD, q: 1 });
    expect(b.unlock('warrior', 'riftcleave')).toBe(false);
    expect(b.locked('warrior')).not.toContain('dreadRoar');
  });

  it('are remembered between visits', () => {
    const kept = shelf();
    const b = new Builds(kept);
    b.matchEnded('pyromancer', MATCH, true);
    b.matchEnded('pyromancer', MATCH, true);
    b.unlock('pyromancer', 'emberRain');
    b.choose('pyromancer', 'q', 'thrownRing');

    const again = new Builds(kept);
    expect(again.has('pyromancer', 'emberRain')).toBe(true);
    expect(again.buildFor('pyromancer', 'skirmish')).toEqual({ ...STANDARD_BUILD, ult: 1 });
    expect(again.buildFor('pyromancer', 'practice')).toEqual({ ...STANDARD_BUILD, q: 1, ult: 1 });
    expect(again.points('pyromancer')).toBe(20);
  });

  it('carry over what was earned before the standard abilities were reworked', () => {
    const kept = shelf();
    // Saved when Scorchlance and Winged Vow were the standard forms, and the sweep and the spoken vow were earned.
    kept.setItem('oathfire.builds.v1', JSON.stringify({
      pyromancer: { chosen: { alt: 'searingSweep' }, earned: ['searingSweep', 'sparkFan'], points: 30, picks: 0 },
      cleric: { chosen: { f: 'spokenVow' }, earned: ['spokenVow'], points: 0, picks: 1 },
      templar: { chosen: { f: 'radiantStep' }, earned: [], points: 0, picks: 0 },
    }));
    const b = new Builds(kept);
    // The held flame is now the standard form and still on its button. What was earned counts for the lance.
    expect(b.carried('pyromancer', 'alt', 'skirmish')).toBe('kilnbreath');
    expect(b.has('pyromancer', 'flameLance')).toBe(true);
    expect(b.has('pyromancer', 'sparkFan')).toBe(true);
    expect(b.has('pyromancer', 'ricochetLance')).toBe(false);
    expect(b.points('pyromancer')).toBe(30);
    expect(b.carried('cleric', 'f', 'skirmish')).toBe('shieldingVow');
    expect(b.has('cleric', 'wingedVow')).toBe(true);
    expect(b.picks('cleric')).toBe(1);
    // A form that is gone gives way to the standard one.
    expect(b.carried('templar', 'f', 'skirmish')).toBe('radiantRebuff');
  });

  it('survive storage that is missing, refuses, or holds nonsense', () => {
    expect(new Builds(null).buildFor('warrior', 'skirmish')).toEqual(STANDARD_BUILD);
    const broken = shelf();
    broken.held.set('oathfire.builds.v1', '{"warrior":{"chosen":7,"earned":"all","points":-4,"picks":"x"},"nobody":{}}');
    const b = new Builds(broken);
    expect(b.buildFor('warrior', 'practice')).toEqual(STANDARD_BUILD);
    expect(b.locked('warrior')).toHaveLength(TO_EARN);
    const refusing: Keeper = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    const c = new Builds(refusing);
    c.choose('warrior', 'q', 'dreadRoar');
    expect(c.chosen('warrior', 'q')).toBe('dreadRoar');
    // A form the game no longer has is forgotten rather than carried.
    const old = shelf();
    old.held.set('oathfire.builds.v1', '{"pyromancer":{"chosen":{"primary":"splinterBolt"},"earned":["splinterBolt"],"points":0,"picks":0}}');
    expect(new Builds(old).buildFor('pyromancer', 'practice')).toEqual(STANDARD_BUILD);
  });

  it('can be opened whole for a look, without changing what is kept', () => {
    const kept = shelf();
    const b = new Builds(kept, true);
    expect(b.locked('warrior')).toEqual([]);
    b.choose('warrior', 'ult', 'riftcleave');
    expect(b.buildFor('warrior', 'skirmish').ult).toBe(1);
    // Mastery still counts.
    expect(b.matchEnded('warrior', MATCH, true)).toEqual({ points: 0, picks: 0, mastery: { from: 0, to: 60 } });
    // Seen without the switch, the choice is still there and the form is still to be earned.
    const plain = new Builds(kept);
    expect(plain.chosen('warrior', 'ult')).toBe('riftcleave');
    expect(plain.buildFor('warrior', 'skirmish').ult).toBe(0);
  });

  it('go to an account and come back the same, and an account\'s copy is kept apart from the rest', () => {
    const kept = shelf();
    const b = new Builds(kept);
    for (let i = 0; i < 4; i++) b.matchEnded('warrior', MATCH, true);
    b.unlock('warrior', 'returningAxe');
    b.choose('warrior', 'q', 'dreadRoar');
    const sent = b.forAccount();
    // One form earned, one more waiting to be chosen, and 40 toward the next.
    // Four matches are 240 mastery points: level 3, which wears the first title.
    expect(sent.warrior).toEqual({ earned: ['returningAxe'], total: 240, chosen: { primary: 'returningAxe', q: 'dreadRoar' }, mastery: 240, title: 0 });
    // A hero only looked at is not sent.
    b.progress('cleric');
    expect(Object.keys(sent)).toEqual(['warrior']);

    b.switchTo(accountKey('ann'));
    expect(b.points('warrior')).toBe(0);
    b.fromAccount(sent);
    expect(b.picks('warrior')).toBe(1);
    expect(b.points('warrior')).toBe(40);
    expect(b.has('warrior', 'returningAxe')).toBe(true);
    expect(b.forAccount()).toEqual(sent);
    expect(kept.held.has(accountKey('ann'))).toBe(true);
    // Taking builds from the account is not a change for the account to be told of; a choice is.
    let told = 0;
    b.onChange = () => told++;
    b.fromAccount(sent);
    expect(told).toBe(0);
    b.choose('warrior', 'q', 'marchingRoar');
    expect(told).toBe(1);
    b.switchTo('oathfire.builds.v1');
    expect(b.chosen('warrior', 'q')).toBe('dreadRoar');
  });

  it('count every match toward mastery, after the last form too, and wear each new title unless an older one was chosen', () => {
    const kept = shelf();
    const b = new Builds(kept);
    expect(b.level('warrior')).toEqual({ level: 1, into: 0, need: 100 });
    expect(b.title('warrior')).toBe(-1);
    // A title not earned cannot be worn.
    expect(b.wear('warrior', 0)).toBe(false);
    for (let i = 0; i < 4; i++) b.matchEnded('warrior', MATCH, true);
    // 240 points: 100 to level 2, 110 to level 3, 30 into level 3. Level 3 earns the first title, worn at once.
    expect(b.level('warrior')).toEqual({ level: 3, into: 30, need: 120 });
    expect(b.titles('warrior')).toBe(1);
    expect(b.title('warrior')).toBe(0);
    // Long after every form is earned, mastery still climbs, and the next title takes the place of the first.
    for (let i = 0; i < 80; i++) b.matchEnded('warrior', MATCH, true);
    expect(b.picks('warrior')).toBe(TO_EARN);
    expect(b.mastery('warrior')).toBe(84 * 60);
    expect(b.level('warrior').level).toBe(24);
    expect(b.titles('warrior')).toBe(3);
    expect(b.title('warrior')).toBe(2);
    // An older title chosen by hand stays on when a new one is earned.
    expect(b.wear('warrior', 0)).toBe(true);
    for (let i = 0; i < 5; i++) b.matchEnded('warrior', MATCH, true);
    expect(b.titles('warrior')).toBe(4);
    expect(b.title('warrior')).toBe(0);
    // So does wearing none.
    expect(b.wear('warrior', -1)).toBe(true);
    expect(b.wear('warrior', 4)).toBe(false);
    expect(new Builds(kept).title('warrior')).toBe(-1);
    expect(new Builds(kept).mastery('warrior')).toBe(89 * 60);
  });

  it('count what was earned toward forms before mastery as mastery', () => {
    const kept = shelf();
    kept.setItem('oathfire.builds.v1', JSON.stringify({ pyromancer: { chosen: {}, earned: ['sparkFan', 'emberRain'], points: 30, picks: 1 } }));
    const b = new Builds(kept);
    expect(b.mastery('pyromancer')).toBe(330);
    expect(b.level('pyromancer').level).toBe(4);
    // Nothing is worn until the player wears it or earns the next title.
    expect(b.title('pyromancer')).toBe(-1);
    expect(b.wear('pyromancer', 0)).toBe(true);
    // A title kept that the mastery has not earned is not worn.
    kept.setItem('oathfire.builds.v1', JSON.stringify({ cleric: { chosen: {}, earned: [], points: 10, picks: 0, mastery: 50, title: 2 } }));
    expect(new Builds(kept).title('cleric')).toBe(-1);
  });

  it('make sense of a save that claims numbers beyond all sense, at once', () => {
    // Text kept in the browser can say anything. Points past what a number can hold came out as a count without
    // end, and mastery far past what a level costs kept the game counting levels for ever.
    const kept = shelf();
    kept.setItem('oathfire.builds.v1', '{"warrior":{"chosen":{"primary":1e999,"alt":null,"q":{"a":1},"f":["x"],"ult":"standingOath","extra":7},"earned":["x",5,null],"points":1e308,"picks":1e308,"mastery":1e300,"title":3},"druid":{"points":1e999,"picks":1e999,"mastery":1e999}}');
    const started = Date.now();
    const b = new Builds(kept);
    for (const hero of ['warrior', 'druid'] as const) {
      for (const n of [b.mastery(hero), b.points(hero), b.picks(hero), b.progress(hero), b.level(hero).level, b.level(hero).into, b.titles(hero)]) expect(Number.isFinite(n)).toBe(true);
      expect(b.buildFor(hero, 'skirmish')).toEqual(STANDARD_BUILD);
      b.matchEnded(hero, MATCH, true);
      expect(Number.isFinite(b.mastery(hero))).toBe(true);
    }
    // What goes on to the account is names and numbers, and only for the buttons there are.
    const sent = b.forAccount().warrior!;
    expect(Object.keys(sent.chosen)).toEqual(['ult']);
    expect(JSON.parse(JSON.stringify(sent))).toEqual(sent);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('keep the best time in each hero\'s trial, between visits and through an account', () => {
    const kept = shelf();
    const b = new Builds(kept);
    expect(b.trialBest('rogue')).toBeUndefined();
    expect(b.trialDone('rogue', 31.26)).toEqual({ before: undefined, best: true });
    expect(b.trialDone('rogue', 40)).toEqual({ before: 31.3, best: false });
    expect(b.trialDone('rogue', 22.04)).toEqual({ before: 31.3, best: true });
    expect(b.trialBest('rogue')).toBe(22);
    // A time no trial could take is not kept.
    expect(b.trialDone('rogue', Number.NaN).best).toBe(false);
    expect(new Builds(kept).trialBest('rogue')).toBe(22);
    expect(new Builds(kept).trialBest('cleric')).toBeUndefined();
    // A hero with nothing but a trial time still goes to the account, and comes back with it.
    const there = new Builds(shelf());
    there.fromAccount(b.forAccount());
    expect(there.trialBest('rogue')).toBe(22);
    expect(b.forAccount().rogue?.trial).toBe(22);
  });
});
