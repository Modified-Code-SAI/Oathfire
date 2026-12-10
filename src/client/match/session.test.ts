import { beforeAll, describe, expect, it } from 'vitest';
import { BOT_SKILLS } from '../../sim/bots/levels';
import { DUEL_TUNING, HERO_DATA, TICK_RATE, heroName } from '../../sim/data';
import { DUEL, MATCH_YARD } from '../../sim/net/arena';
import { GAUNTLET } from '../../sim/gauntlet';
import { initPhysics } from '../../sim/physics';
import { NO_INPUT } from '../../sim/types';
import { navAhead, navBuilt, navFor } from '../../sim/bots/nav';
import { MATCH_MAPS } from '../../sim/maps';
import { FIRST_MAP, SKIRMISH, Session, type SessionConfig, placeOf } from './session';

beforeAll(async () => {
  await initPhysics();
});

describe('a match against bots', () => {
  it('seats the player and nine bots, two teams of five, with no hero twice on a team', () => {
    const s = new Session({ mode: 'skirmish', hero: 'druid', body: 'female' }, 7);
    expect(s.seats).toHaveLength(10);
    expect(s.me.hero).toBe('druid');
    expect(s.me.body).toBe('female');
    expect(s.me.bot).toBeNull();
    expect(s.seats.filter((x) => x.bot).length).toBe(9);
    for (const team of [0, 1]) {
      const heroes = s.seats.filter((x) => x.team === team).map((x) => x.hero);
      expect(heroes).toHaveLength(5);
      expect(new Set(heroes).size).toBe(5);
    }
    expect(new Set(s.seats.map((x) => x.name)).size).toBe(10);
  });

  it('seats the player with the build they chose, and gives each bot a build of its own', () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male', build: { primary: 1, ult: 1 } }, 7);
    expect(s.me.unit.hero!.build).toEqual({ primary: 1, alt: 0, q: 0, f: 0, ult: 1 });
    // The same seed seats the same heroes whatever the player carries, and rolls the same builds for the bots.
    const plain = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 7);
    expect(plain.me.unit.hero!.build).toEqual({ primary: 0, alt: 0, q: 0, f: 0, ult: 0 });
    expect(plain.seats.map((x) => `${x.hero} ${x.body}`)).toEqual(s.seats.map((x) => `${x.hero} ${x.body}`));
    expect(plain.seats.slice(1).map((x) => x.unit.hero!.build)).toEqual(s.seats.slice(1).map((x) => x.unit.hero!.build));
    // Across a few matches, some bot somewhere carries something other than the standard forms.
    let other = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const match = new Session({ mode: 'skirmish', hero: 'cleric', body: 'female' }, seed);
      for (const seat of match.seats) if (seat.bot && Object.values(seat.unit.hero!.build).some((n) => n > 0)) other++;
    }
    expect(other).toBeGreaterThan(0);
    // In the practice yard the player's build is carried too.
    const yard = new Session({ mode: 'practice', hero: 'pyromancer', body: 'female', build: { q: 1 } }, 1);
    expect(yard.me.unit.hero!.build.q).toBe(1);
  });

  it('hides each end of the yard from the other', () => {
    const s = new Session({ mode: 'skirmish', hero: 'rogue', body: 'male' }, 5);
    const eye = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y + 1.6, z: p.z });
    const ends = [0, 1].map((team) => MATCH_YARD.spawns.filter((x) => x.team === team));
    expect(ends[0]).toHaveLength(5);
    expect(ends[1]).toHaveLength(5);
    for (const a of ends[0]!) {
      for (const b of ends[1]!) expect(s.sim.collision.lineOfSight(eye(a.pos), eye(b.pos))).toBe(false);
    }
  });

  it('gives the north end the cover the south end has, turned about the middle of the yard', () => {
    const cover = MATCH_YARD.pieces.filter((p) => p.style === 'crate' || p.style === 'barrel' || p.style === 'haybale');
    const north = cover.filter((p) => p.pos.z < -4);
    expect(north.length).toBeGreaterThanOrEqual(7);
    for (const p of north) {
      const twin = cover.find((o) => o.style === p.style && Math.abs(o.pos.x + p.pos.x) < 1e-6 && Math.abs(o.pos.z - (-8 - p.pos.z)) < 1e-6 && o.pos.y === p.pos.y);
      expect(twin, `the ${p.style} at ${p.pos.x}, ${p.pos.z}`).toBeDefined();
      // Out of the way of the north team's start.
      for (const spawn of MATCH_YARD.spawns) expect(Math.hypot(p.pos.x - spawn.pos.x, p.pos.z - spawn.pos.z), `the ${p.style} at ${p.pos.x}, ${p.pos.z}`).toBeGreaterThan(5);
    }
  });

  it('is fought by the bots and keeps the score', () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 11);
    let damage = 0;
    for (let i = 0; i < TICK_RATE * 90 && !s.over; i++) {
      for (const ev of s.step(NO_INPUT)) if (ev.type === 'damage') damage += ev.amount;
    }
    expect(damage).toBeGreaterThan(5000);
    const falls = s.seats.reduce((n, x) => n + x.falls, 0);
    expect(s.score[0] + s.score[1]).toBe(falls);
    expect(falls).toBeGreaterThan(0);
  });

  it('ends with a winner when a team reaches the target', () => {
    const s = new Session({ mode: 'skirmish', hero: 'cleric', body: 'female' }, 3);
    let ticks = 0;
    while (!s.over && ticks < SKIRMISH.minutes * 60 * TICK_RATE + 10) {
      s.step(NO_INPUT);
      ticks++;
    }
    expect(s.over).toBe(true);
    expect(s.step(NO_INPUT)).toEqual([]);
    console.log(`match over after ${(ticks / TICK_RATE).toFixed(0)} s, score ${s.score.join(' to ')}, winner ${s.winner}`);
  });

  it('gives the other team a better match the harder the setting', () => {
    // The player's seat stands still, so each match is the bots' own. Two minutes of each, on the same four seeds:
    // with the bots rolling their own builds, two matches were too few to tell the settings apart every time.
    const share = (difficulty: 'easy' | 'hard'): number => {
      let ours = 0, theirs = 0;
      for (const seed of [3, 7, 11, 13]) {
        const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male', difficulty }, seed);
        for (let i = 0; i < TICK_RATE * 120 && !s.over; i++) s.step(NO_INPUT);
        ours += s.score[0];
        theirs += s.score[1];
      }
      return theirs / (ours + theirs);
    };
    const easy = share('easy'), hard = share('hard');
    expect(hard).toBeGreaterThan(easy + 0.1);
  }, 90_000);

  it("has six settings, each with the other team as sharp as the one below or sharper, and the player's own team no sharper", () => {
    const order = ['superEasy', 'easy', 'normal', 'tough', 'hard', 'extreme'] as const;
    expect(Object.keys(SKIRMISH.levels)).toEqual([...order]);
    const held = (ease: { aim?: number; react?: number; trigger?: number; abilities?: number } | undefined) => ({
      aim: ease?.aim ?? 1, react: ease?.react ?? 0, trigger: ease?.trigger ?? 1, abilities: ease?.abilities ?? 0,
    });
    for (let i = 1; i < order.length; i++) {
      const lower = SKIRMISH.levels[order[i - 1]!], upper = SKIRMISH.levels[order[i]!];
      const a = held('ease' in lower.foes ? lower.foes.ease : undefined), b = held('ease' in upper.foes ? upper.foes.ease : undefined);
      expect(upper.foes.skill, order[i]).toBeGreaterThanOrEqual(lower.foes.skill);
      expect(b.aim, order[i]).toBeLessThanOrEqual(a.aim);
      expect(b.react, order[i]).toBeLessThanOrEqual(a.react);
      expect(b.trigger, order[i]).toBeGreaterThanOrEqual(a.trigger);
      expect(b.abilities, order[i]).toBeLessThanOrEqual(a.abilities);
      expect(upper.friends.skill, order[i]).toBeLessThanOrEqual(lower.friends.skill);
    }
    // Tough and Hard are what Normal and Hard were before there were six.
    expect(SKIRMISH.levels.tough).toEqual({ friends: { skill: 0.45 }, foes: { skill: 0.35 } });
    expect(SKIRMISH.levels.hard).toEqual({ friends: { skill: 0.4 }, foes: { skill: 0.75 } });
  });

  it('keeps practice as it was: one hero, the yard and its dummies', () => {
    const s = new Session({ mode: 'practice', hero: 'pyromancer', body: 'female' });
    expect(s.seats).toHaveLength(1);
    expect(s.sim.units.some((u) => u.dummy)).toBe(true);
    s.step(NO_INPUT);
    expect(s.over).toBe(false);
  });
});

describe('calls in a match against bots', () => {
  it("are taken by the bots on the player's team, and one says a moment later that it is on its way", () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 5);
    const mates = s.seats.filter((x) => x.bot && x.team === s.me.team);
    for (let i = 0; i < 10; i++) s.step(NO_INPUT);
    s.teamCall(s.me, 'group');
    expect(mates.every((x) => x.bot!.asked === 'group')).toBe(true);
    expect(s.seats.filter((x) => x.bot && x.team !== s.me.team).every((x) => x.bot!.asked === null)).toBe(true);
    expect(s.takeReplies()).toEqual([]);
    for (let i = 0; i < TICK_RATE; i++) s.step(NO_INPUT);
    const replies = s.takeReplies();
    expect(replies.map((r) => r.call)).toEqual(['omw']);
    expect(mates).toContain(replies[0]!.seat);
    expect(s.takeReplies()).toEqual([]);
  });
});

describe('changing hero in a match against bots', () => {
  const STANDARD = { primary: 0, alt: 0, q: 0, f: 0, ult: 0 };
  /** Runs the match on with the player standing still. */
  const run = (s: Session, ticks: number): string[] => {
    const seen: string[] = [];
    for (let i = 0; i < ticks; i++) for (const ev of s.step(NO_INPUT)) if (ev.type === 'respawn' && ev.unit === s.me.unit.id) seen.push('respawn');
    return seen;
  };

  it('changes at once at the gate, keeping the seat and its tally', () => {
    const s = new Session({ mode: 'skirmish', hero: 'pyromancer', body: 'female', game: 'emberRun', map: 'vowbridge' }, 3);
    run(s, 5);
    const was = s.me.unit;
    s.me.defeats = 2;
    expect(s.pick({ hero: 'templar', body: 'male', build: { ...STANDARD, q: 1 } })).toBe('now');
    expect(s.me.unit).not.toBe(was);
    expect(s.me.hero).toBe('templar');
    expect(s.me.unit.hero!.heroId).toBe('templar');
    expect(s.me.unit.hero!.build.q).toBe(1);
    expect(s.me.name).toBe(heroName('templar', 'male'));
    expect(s.me.defeats).toBe(2);
    expect(s.config.hero).toBe('templar');
    expect(s.wanted).toBeNull();
    // The old hero has left the world; the new one is in it, and is told as coming back, so it runs out of the gate.
    expect(s.sim.units).not.toContain(was);
    expect(s.sim.units).toContain(s.me.unit);
    expect(s.seatOf(s.me.unit.id)).toBe(s.me);
    expect(s.seatOf(was.id)).toBeUndefined();
    expect(run(s, 1)).toEqual(['respawn']);
  });

  it('waits until the player is back at the gate, and can be called off', () => {
    const s = new Session({ mode: 'skirmish', hero: 'pyromancer', body: 'female', game: 'emberRun', map: 'vowbridge' }, 3);
    run(s, 5);
    const gate = { ...s.me.unit.pos };
    // Out in the middle of the map.
    s.me.unit.pos = { x: 0, y: s.me.unit.pos.y, z: 0 };
    expect(s.pick({ hero: 'rogue', body: 'female', build: STANDARD })).toBe('waiting');
    expect(s.wanted?.hero).toBe('rogue');
    expect(s.me.hero).toBe('pyromancer');
    run(s, 3);
    expect(s.me.hero).toBe('pyromancer');
    // Asking for the hero already played calls it off.
    expect(s.pick({ hero: 'pyromancer', body: 'female', build: STANDARD })).toBe('same');
    expect(s.wanted).toBeNull();
    // Asked again, it is made once the player stands at the gate.
    s.pick({ hero: 'rogue', body: 'female', build: STANDARD });
    s.me.unit.pos = gate;
    s.me.unit.prevPos = { ...gate };
    run(s, 1);
    expect(s.me.hero).toBe('rogue');
    expect(s.wanted).toBeNull();
  });

  it('waits while the hero is down, and is made as they come back at the gate', () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 5);
    run(s, 5);
    const unit = s.me.unit;
    unit.pos = { x: 0, y: unit.pos.y, z: 0 };
    unit.alive = false;
    unit.respawnTick = s.sim.tick + 30;
    expect(s.pick({ hero: 'cleric', body: 'female', build: STANDARD })).toBe('waiting');
    run(s, 10);
    expect(s.me.hero).toBe('warrior');
    run(s, 60);
    expect(s.me.hero).toBe('cleric');
    expect(s.me.unit.alive).toBe(true);
  });
});

describe('a duel against bots', () => {
  it('plays the heroes\' duel numbers, and a match of teams their own', () => {
    const duel = new Session({ mode: 'skirmish', game: 'duel', hero: 'warrior', body: 'male' }, 4);
    const bout = new Session({ mode: 'skirmish', game: 'duel', hero: 'warrior', body: 'male', gauntlet: { bout: 1, foe: 'cleric', body: 'female' } }, 4);
    const team = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 4);
    const yard = new Session({ mode: 'practice', hero: 'warrior', body: 'male' }, 4);
    const health = Math.round(HERO_DATA.warrior.maxHp * DUEL_TUNING.health.warrior);
    expect(duel.me.unit.maxHp).toBe(health);
    expect(bout.me.unit.maxHp).toBe(health);
    expect(team.me.unit.maxHp).toBe(HERO_DATA.warrior.maxHp);
    expect(yard.me.unit.maxHp).toBe(HERO_DATA.warrior.maxHp);
  });

  it('is the player against one bot in the yard, played to its own count and clock', () => {
    const s = new Session({ mode: 'skirmish', game: 'duel', hero: 'rogue', body: 'male' }, 4);
    expect(s.game).toBe('duel');
    expect(s.map.id).toBe(MATCH_YARD.id);
    expect(s.seats).toHaveLength(2);
    expect(s.me.hero).toBe('rogue');
    expect(s.seats[1]!.team).toBe(1);
    expect(s.seats[1]!.bot).not.toBeNull();
    expect(s.target).toBe(DUEL.target[1]);
    expect(s.ticksLeft).toBe(DUEL.minutes * 60 * TICK_RATE);
  });

  it('is two against two when asked, the player with a bot beside them, to a larger count', () => {
    const s = new Session({ mode: 'skirmish', game: 'duel', duelSize: 2, hero: 'cleric', body: 'female' }, 4);
    expect(s.seats).toHaveLength(4);
    expect(s.seats.filter((x) => x.team === s.me.team)).toHaveLength(2);
    expect(s.seats.filter((x) => x.bot).length).toBe(3);
    expect(s.target).toBe(DUEL.target[2]);
    // Two against two plays the duel's pair shares too; one against one and the Gauntlet do not.
    expect(s.sim.options).toMatchObject({ duel: true, pairs: true });
    expect(new Session({ mode: 'skirmish', game: 'duel', hero: 'cleric', body: 'female' }, 4).sim.options).toMatchObject({ duel: true, pairs: false });
    const bout = new Session({ mode: 'skirmish', game: 'duel', duelSize: 2, hero: 'warrior', body: 'male', gauntlet: { bout: 5, foe: 'cleric', body: 'female' } }, 3);
    expect(bout.sim.options).toMatchObject({ duel: true, pairs: false });
  });

  it('never puts two Menders on one side, and its bots are any heroes', () => {
    const lone = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = new Session({ mode: 'skirmish', game: 'duel', duelSize: 2, hero: 'cleric', body: 'female' }, seed);
      for (const team of [0, 1]) {
        const roles = s.seats.filter((x) => x.team === team).map((x) => HERO_DATA[x.hero].role);
        expect(roles.filter((r) => r === 'mender').length).toBeLessThan(2);
      }
      lone.add(new Session({ mode: 'skirmish', game: 'duel', hero: 'warrior', body: 'male' }, seed).seats[1]!.hero);
    }
    expect(lone.size).toBeGreaterThan(4);
  });

  it('is won by the first side to its count', () => {
    const s = new Session({ mode: 'skirmish', game: 'duel', hero: 'pyromancer', body: 'female' }, 2);
    const foe = s.seats[1]!;
    foe.bot = null;
    for (let i = 0; i < DUEL.target[1] && s.winner === null; i++) {
      for (let n = 0; n < TICK_RATE * 12 && (!foe.unit.alive || s.sim.isImmune(foe.unit)); n++) s.step(NO_INPUT);
      s.sim.damage(foe.unit, 1e6, s.me.unit, 'cinderBolt', foe.unit.pos);
      s.step(NO_INPUT);
    }
    expect(s.score[s.me.team]).toBe(DUEL.target[1]);
    expect(s.winner).toBe(s.me.team);
  });

  it('plays each foe bot as tough as its hero\'s bot should be at the setting, and the player\'s team mates as they are', () => {
    const was = { ...DUEL_TUNING.bots };
    for (const hero of Object.keys(was)) delete DUEL_TUNING.bots[hero as keyof typeof was];
    // Only the cleric's bot moved, a whole setting down at Tough.
    DUEL_TUNING.bots.cleric = { tough: -1 };
    try {
      const worldOf = (seat: { bot: unknown }): { skill: number; ease?: unknown } => (seat.bot as { world: { skill: number; ease?: unknown } }).world;
      const bout = new Session({ mode: 'skirmish', game: 'duel', difficulty: 'tough', hero: 'warrior', body: 'male', gauntlet: { bout: 5, foe: 'cleric', body: 'female' } }, 3);
      expect(worldOf(bout.seats[1]!)).toMatchObject(BOT_SKILLS.normal.foes);
      const other = new Session({ mode: 'skirmish', game: 'duel', difficulty: 'tough', hero: 'warrior', body: 'male', gauntlet: { bout: 5, foe: 'druid', body: 'female' } }, 3);
      expect(worldOf(other.seats[1]!).skill).toBe(BOT_SKILLS.tough.foes.skill);
      expect(worldOf(other.seats[1]!).ease).toBeUndefined();
      // Two against two: the player's team mate plays as team mates do, each foe as its own hero's bot.
      const pair = new Session({ mode: 'skirmish', game: 'duel', duelSize: 2, difficulty: 'tough', hero: 'warrior', body: 'male' }, 4);
      for (const seat of pair.seats.filter((x) => x.bot)) {
        const expected = seat.team === pair.me.team ? BOT_SKILLS.tough.friends.skill : seat.hero === 'cleric' ? BOT_SKILLS.normal.foes.skill : BOT_SKILLS.tough.foes.skill;
        expect(worldOf(seat).skill, seat.hero).toBe(expected);
      }
      // A match of teams plays the setting, whoever the hero.
      const team = new Session({ mode: 'skirmish', difficulty: 'tough', hero: 'warrior', body: 'male' }, 3);
      for (const seat of team.seats.filter((x) => x.bot && x.team !== team.me.team)) expect(worldOf(seat).skill).toBe(BOT_SKILLS.tough.foes.skill);
    } finally {
      delete DUEL_TUNING.bots.cleric;
      Object.assign(DUEL_TUNING.bots, was);
    }
  });

  it('is a bout of the Gauntlet against the hero it names, to the Gauntlet\'s count and clock', () => {
    const s = new Session({ mode: 'skirmish', game: 'duel', difficulty: 'tough', hero: 'warrior', body: 'male', gauntlet: { bout: 5, foe: 'cleric', body: 'female' } }, 3);
    expect(s.seats).toHaveLength(2);
    expect(s.seats[1]!.hero).toBe('cleric');
    expect(s.seats[1]!.body).toBe('female');
    expect(s.target).toBe(GAUNTLET.target);
    expect(s.ticksLeft).toBe(GAUNTLET.minutes * 60 * TICK_RATE);
    // A foe of the player's own hero is the other version, so the two never share a name.
    const twin = new Session({ mode: 'skirmish', game: 'duel', hero: 'warrior', body: 'male', gauntlet: { bout: 1, foe: 'warrior', body: 'male' } }, 3);
    expect(twin.seats[1]!.body).toBe('female');
  });

  it('is a skirmish when free play is asked for, which is only played online', () => {
    expect(new Session({ mode: 'skirmish', game: 'freeplay', hero: 'rogue', body: 'male' }, 1).game).toBe('skirmish');
  });
});

describe("the bots' routes worked out in the menu (main.ts routesAhead)", () => {
  it('are for the map the match chosen there is played on', () => {
    const configs: Array<Pick<SessionConfig, 'mode' | 'game' | 'map'>> = [
      { mode: 'practice' },
      { mode: 'skirmish' },
      { mode: 'skirmish', game: 'skirmish', map: 'hewnhollow' },
      { mode: 'skirmish', game: 'duel' },
      { mode: 'skirmish', game: 'freeplay' },
      { mode: 'skirmish', game: 'emberRun', map: 'hewnhollow' },
      { mode: 'skirmish', game: 'stronghold' },
      { mode: 'skirmish', game: 'signalFires', map: 'nowhere' },
    ];
    for (const config of configs) {
      const map = placeOf(config);
      expect(new Session({ ...config, hero: 'shaman', body: 'female' }, 3).map, JSON.stringify(config)).toBe(map);
    }
    expect(placeOf({ mode: 'skirmish', game: 'emberRun', map: 'hewnhollow' })).toBe(MATCH_MAPS.hewnhollow);
    expect(placeOf({ mode: 'skirmish', game: 'signalFires', map: 'nowhere' })).toBe(MATCH_MAPS[FIRST_MAP]);
    expect(placeOf({ mode: 'skirmish', game: 'duel' })).toBe(MATCH_YARD);
  });

  it('are the ones the match then plays with, rather than being worked out again', () => {
    const config = { mode: 'skirmish', game: 'stronghold', map: 'harrowmill' } as const;
    const map = placeOf(config);
    // A slice at a time, as the menu works them out, until done.
    let slices = 0;
    while (!navAhead([map], 2)) slices++;
    expect(slices).toBeGreaterThan(1);
    expect(navBuilt(map)).toBe(true);
    const ahead = navFor(map, null as never);
    const match = new Session({ ...config, hero: 'warrior', body: 'male' }, 5);
    // Every bot of the match finds its way with the very route map the menu worked out.
    const brains = match.seats.filter((s) => s.bot).map((s) => (s.bot as unknown as { world: { nav: unknown } }).world.nav);
    expect(brains).toHaveLength(9);
    for (const nav of brains) expect(nav).toBe(ahead);
  });
});
