// The practice yard's controls (yard.ts): with no cooldowns every ability is ready again at once, for every hero
// and every form, and nothing breaks for casting them over and over; the ultimate stays full; the dummies walk
// side to side on the ground they stand on and go back when told; the sparring partner comes at the player and
// fights, comes back where it starts when defeated, and goes when sent away; and a match is left as it is.

import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_IDS, type HeroId, TICK_RATE, formsOf } from '../../sim/data';
import { initPhysics } from '../../sim/physics';
import { BTN, NO_INPUT } from '../../sim/types';
import { PRACTICE_YARD } from '../../sim/maps/yardProps';
import { Session } from '../match/session';
import { DEFAULT_SETTINGS } from '../settings';
import { seenSight } from '../intro/sight';
import { NO_YARD_RULES, PARTNER_SPOT, type YardRules, cleanYard, strafeFor } from './yard';

beforeAll(async () => {
  await initPhysics();
});

/** The way from where the player starts to the nearer of the two dummies ahead, the one to the right (yaw 0 looks north). */
const AT_DUMMY = -Math.atan2(4, 10);
/** The way to the middle one of the friendly dummies, to the right of where the player starts. */
const AT_FRIEND = -Math.atan2(12.5, 1);

const rules = (r: Partial<YardRules>): YardRules => ({ ...NO_YARD_RULES, ...r });
const yard = (hero: HeroId = 'warrior', build?: Record<string, number>): Session =>
  new Session({ mode: 'practice', hero, body: 'male', ...(build ? { build } : {}) }, 11);

describe('no cooldowns and the ultimate always ready', () => {
  it('lets every hero cast every ability of every form again and again', () => {
    /**
     * One button pressed again and again for ten seconds, looking at the nearest dummy: how many times it was
     * used, seen as the rules spend it, between their tick and the controls'.
     */
    const uses = (hero: HeroId, slot: 'alt' | 'q' | 'f', form: number, on: boolean, yaw: number): number => {
      const s = yard(hero, { [slot]: form });
      if (on) s.setYard(rules({ noCooldowns: true }));
      let used = 0;
      const step = s.sim.step.bind(s.sim);
      s.sim.step = (inputs) => {
        const h = s.me.unit.hero!;
        const before = { cooldown: h.cooldown[slot], charges: h.charges[slot] };
        step(inputs);
        if (h.charges[slot] < before.charges || (h.cooldown[slot] > before.cooldown && h.chargesMax[slot] === 1)) used++;
      };
      const button = { alt: BTN.ALT, q: BTN.Q, f: BTN.F }[slot];
      for (let t = 0; t < TICK_RATE * 10; t++) {
        // Pressed, let go, and then the main attack, which places an ability that is aimed before it is cast.
        s.step({ ...NO_INPUT, yaw, pitch: -0.04, buttons: t % 4 === 0 ? button : t % 4 === 2 ? BTN.FIRE : 0 });
        const u = s.me.unit, h = u.hero!;
        expect(Number.isFinite(u.pos.x) && Number.isFinite(u.pos.y) && Number.isFinite(u.pos.z), `${hero} ${slot} form ${form}`).toBe(true);
        if (on) {
          expect(h.cooldown[slot], `${hero} ${slot} form ${form}`).toBe(0);
          expect(h.charges[slot], `${hero} ${slot} form ${form}`).toBe(h.chargesMax[slot]);
        }
      }
      return used;
    };
    let tried = 0;
    for (const hero of HERO_IDS) {
      for (const slot of ['alt', 'q', 'f'] as const) {
        for (let form = 0; form < formsOf(hero, slot).length; form++) {
          // Aimed at a target dummy, or at a friendly one for an ability that is for friends.
          const aim = [AT_DUMMY, AT_FRIEND].find((yaw) => uses(hero, slot, form, false, yaw) > 0);
          if (aim === undefined) continue;
          tried++;
          // Used again as soon as it is over, so more often than its cooldown allows.
          const free = uses(hero, slot, form, true, aim);
          expect(free, `${hero} ${slot} form ${form}`).toBeGreaterThanOrEqual(2);
          expect(free, `${hero} ${slot} form ${form}`).toBeGreaterThan(uses(hero, slot, form, false, aim));
        }
      }
    }
    // All but a few, such as one that wants a fallen foe or a hurt team mate in reach, were used.
    expect(tried).toBeGreaterThanOrEqual(64);
  });

  it('gives every hero their ultimate again each time it is over, whatever its form', () => {
    for (const hero of HERO_IDS) {
      for (let form = 0; form < formsOf(hero, 'ult').length; form++) {
        const s = yard(hero, { ult: form });
        s.setYard(rules({ ultReady: true }));
        // An ultimate is used when the rules spend the charge: seen between the rules' tick and the controls'.
        let uses = 0;
        const rules_ = s.sim.step.bind(s.sim);
        s.sim.step = (inputs) => {
          const before = s.me.unit.hero!.ult;
          rules_(inputs);
          if (before === 100 && s.me.unit.hero!.ult < 100) uses++;
        };
        for (let t = 0; t < TICK_RATE * 40 && uses < 2; t++) {
          s.step({ ...NO_INPUT, pitch: -0.05, buttons: t % 2 === 0 ? BTN.ULT | BTN.FIRE : 0 });
          const h = s.me.unit.hero!;
          if (!h.ultLocked) expect(h.ult, `${hero} ult form ${form}`).toBe(100);
          expect(Number.isFinite(s.me.unit.pos.x), `${hero} ult form ${form}`).toBe(true);
        }
        expect(uses, `${hero} ult form ${form}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('leaves the cooldowns and the ultimate as they come when the controls are off', () => {
    const s = yard('warrior');
    s.setYard(rules({ noCooldowns: true }));
    s.setYard(NO_YARD_RULES);
    s.step({ ...NO_INPUT, buttons: BTN.Q });
    s.step(NO_INPUT);
    expect(s.me.unit.hero!.cooldown.q).toBeGreaterThan(0);
    expect(s.me.unit.hero!.ult).toBeLessThan(100);
  });

  it('changes nothing in a match against bots', () => {
    const s = new Session({ mode: 'skirmish', hero: 'warrior', body: 'male' }, 3);
    expect(s.setYard(rules({ noCooldowns: true, ultReady: true, strafe: true, partner: 'rogue' }))).toBe(false);
    expect(s.seats).toHaveLength(10);
    expect(s.yard).toEqual(NO_YARD_RULES);
  });
});

describe('dummies walking side to side', () => {
  it('walks each standing target on the ground it stands on, clear of walls, and leaves rails and friends be', () => {
    const sight = seenSight(PRACTICE_YARD.pieces);
    let walking = 0;
    for (const spawn of PRACTICE_YARD.dummies) {
      const way = strafeFor(spawn, PRACTICE_YARD.pieces);
      if (spawn.rail || spawn.friendly) {
        expect(way).toBeNull();
        continue;
      }
      if (!way) continue;
      walking++;
      // Across the way it faces, through where it stands.
      const len = Math.hypot(way.to.x - way.from.x, way.to.z - way.from.z);
      expect(len).toBeGreaterThan(1.2);
      expect(way.from.y).toBe(spawn.pos.y);
      // Ground just under every point of the way, at the height it stands.
      for (let k = 0; k <= 10; k++) {
        const p = { x: way.from.x + ((way.to.x - way.from.x) * k) / 10, y: spawn.pos.y + 0.5, z: way.from.z + ((way.to.z - way.from.z) * k) / 10 };
        expect(sight(p, { x: 0, y: -1, z: 0 }, 1), JSON.stringify(spawn.pos)).toBeCloseTo(0.5, 1);
      }
    }
    // All but perhaps one in a tight spot can walk.
    const standing = PRACTICE_YARD.dummies.filter((d) => !d.rail && !d.friendly).length;
    expect(walking).toBeGreaterThanOrEqual(standing - 1);
  });

  it('sets them walking, and back where they stand when turned off', () => {
    const s = yard();
    s.setYard(rules({ strafe: true }));
    const targets = s.sim.units.filter((u) => u.dummy && !u.dummy.friendly && !u.dummy.spawn.rail);
    const start = targets.map((u) => ({ ...u.pos }));
    for (let t = 0; t < TICK_RATE; t++) s.step(NO_INPUT);
    const moved = targets.filter((u, i) => Math.hypot(u.pos.x - start[i]!.x, u.pos.z - start[i]!.z) > 1);
    expect(moved.length).toBeGreaterThanOrEqual(targets.length - 1);
    s.setYard(NO_YARD_RULES);
    for (const u of targets) expect(u.pos).toEqual(u.dummy!.spawn.pos);
    s.step(NO_INPUT);
    for (const u of targets) expect(u.pos).toEqual(u.dummy!.spawn.pos);
  });
});

describe('the sparring partner', () => {
  it('comes at the player and fights back', () => {
    const s = yard('templar');
    expect(s.setYard(rules({ partner: 'pyromancer' }))).toBe(true);
    const partner = s.partner!;
    expect(partner.team).toBe(1);
    expect(partner.hero).toBe('pyromancer');
    expect(partner.bot).not.toBeNull();
    expect(s.seats).toContain(partner);
    expect(partner.unit.pos).toEqual(PARTNER_SPOT.pos);
    const me = s.me.unit;
    let hurt = 0;
    for (let t = 0; t < TICK_RATE * 30 && hurt === 0; t++) {
      for (const e of s.step(NO_INPUT)) if (e.type === 'damage' && e.target === me.id) hurt++;
    }
    expect(hurt).toBeGreaterThan(0);
  });

  it('comes back at the far end when defeated, and goes when sent away', () => {
    const s = yard('warrior');
    s.setYard(rules({ partner: 'cleric' }));
    const unit = s.partner!.unit;
    s.sim.damage(unit, 99999, s.me.unit, 'test', unit.pos);
    expect(unit.alive).toBe(false);
    for (let t = 0; t < TICK_RATE * 12 && !unit.alive; t++) s.step(NO_INPUT);
    expect(unit.alive).toBe(true);
    expect(Math.hypot(unit.pos.x - PARTNER_SPOT.pos.x, unit.pos.z - PARTNER_SPOT.pos.z)).toBeLessThan(1.5);
    // Another hero in its place, then none.
    expect(s.setYard(rules({ partner: 'rogue' }))).toBe(true);
    expect(s.partner!.hero).toBe('rogue');
    expect(s.sim.units).not.toContain(unit);
    const rogue = s.partner!.unit;
    expect(s.setYard(NO_YARD_RULES)).toBe(true);
    expect(s.partner).toBeNull();
    expect(s.seats).toHaveLength(1);
    expect(s.sim.units).not.toContain(rogue);
    for (let t = 0; t < TICK_RATE; t++) s.step(NO_INPUT);
  });
});

describe('the controls as kept', () => {
  it('are off as the yard comes, and made sound whatever was kept', () => {
    expect(DEFAULT_SETTINGS.yard).toEqual(NO_YARD_RULES);
    expect(cleanYard(undefined)).toEqual(NO_YARD_RULES);
    expect(cleanYard({ noCooldowns: true, ultReady: 'yes', strafe: 1, partner: 'nobody' })).toEqual(rules({ noCooldowns: true }));
    expect(cleanYard({ partner: 'shaman', strafe: true })).toEqual(rules({ partner: 'shaman', strafe: true }));
  });
});
