// Every form of every ability, used online. A player's own game runs their hero ahead of the server with the
// same rules, in a world where everyone else is a stand-in: seen, aimed at and hit, but with none of the private
// state a hero has on the server. A rule that reaches for that state works in every offline test and on the
// server, and breaks only in the player's own game online (as the druid's Reeling Vine did, on every catch).
// So here each hero presses every button of each of their three builds at an enemy and beside a hurt team mate,
// over a link with some delay, and nothing may fail in anyone's game or leave a number that is not a number.

import { beforeAll, describe, expect, it } from 'vitest';
import { ABILITY_SLOTS, BODY, HERO_IDS, type HeroId, formsOf } from '../../src/sim/data';
import { initPhysics } from '../../src/sim/physics';
import { BTN, type Unit } from '../../src/sim/types';
import { TestNet, type TestPlayer, lookAt } from './harness';

beforeAll(async () => {
  await initPhysics();
});

const place = (net: TestNet, p: TestPlayer, x: number, z: number): void => {
  const u = net.unitOf(p);
  u.pos = { x, y: 0.2, z };
  u.vel = { x: 0, y: 0, z: 0 };
};

/** Every number in what a game holds for a unit, down a few levels, that is not a number at all. */
const notNumbers = (path: string, value: unknown, out: string[], depth = 0): void => {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) out.push(path);
    return;
  }
  if (!value || typeof value !== 'object' || depth > 3 || ArrayBuffer.isView(value)) return;
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (key !== 'mover') notNumbers(`${path}.${key}`, inner, out, depth + 1);
  }
};

const sound = (net: TestNet, players: TestPlayer[], when: string): void => {
  const bad: string[] = [];
  for (const u of net.match.sim.units) notNumbers(`server unit ${u.id}`, u, bad);
  for (const p of players) {
    notNumbers(`${p.player.name}'s own hero`, p.client.me, bad);
    for (const u of p.client.world.units) notNumbers(`${p.player.name}'s view of unit ${u.id}`, u, bad);
    const at = p.drawn();
    expect(Number.isFinite(at.x + at.y + at.z), `${when}: where ${p.player.name} is drawn`).toBe(true);
  }
  expect(bad, when).toEqual([]);
};

const BUTTONS: [string, number][] = [['alt', BTN.ALT], ['q', BTN.Q], ['f', BTN.F], ['primary', BTN.FIRE], ['ult', BTN.ULT]];

/** One hero with one build: every button, at an enemy `gap` metres in front, with a hurt friend at their side. */
const pressEverything = async (hero: HeroId, form: number, gap: number): Promise<void> => {
  const build = Object.fromEntries(ABILITY_SLOTS.map((slot) => [slot, Math.min(form, formsOf(hero, slot).length - 1)]));
  const names = ABILITY_SLOTS.map((slot) => formsOf(hero, slot)[build[slot]!]).join(', ');
  const net = new TestNet({ practice: true });
  const ann = await net.join('Ann', { latencyMs: 120, jitterMs: 20 }, 60, hero, build);
  const foe = await net.join('Foe', { latencyMs: 40, jitterMs: 5, team: 1 }, 60, 'warrior');
  const pal = await net.join('Pal', { latencyMs: 40, jitterMs: 5, team: 0 }, 60, 'cleric');
  const players = [ann, foe, pal];
  place(net, ann, 0, 16);
  place(net, foe, 0, 16 - gap);
  place(net, pal, 2.5, 15);
  const a = net.unitOf(ann), f = net.unitOf(foe), friend = net.unitOf(pal);
  friend.hp = friend.maxHp * 0.4;
  const aim = (at: Unit): void => {
    const look = lookAt({ x: a.pos.x, y: a.pos.y + BODY.eyeHeight, z: a.pos.z }, { x: at.pos.x, y: at.pos.y + 1, z: at.pos.z });
    ann.input = { ...ann.input, yaw: look.yaw, pitch: look.pitch };
  };
  net.run(0.8);
  for (const [slot, button] of BUTTONS) {
    const when = `${hero} (${names}) pressing ${slot} at ${gap} m`;
    // The enemy is kept alive and near, and the ultimate ready, whatever the last button did to either.
    f.hp = f.maxHp;
    if (!f.alive || Math.hypot(f.pos.x - a.pos.x, f.pos.z - a.pos.z) > gap + 6) place(net, foe, a.pos.x, a.pos.z - gap);
    if (slot === 'ult') {
      a.hero!.ult = 100;
      net.run(0.4);
    }
    aim(f);
    // A tap, then a second: a form that is aimed first and then placed needs both. Then the same at the friend.
    for (const at of [f, f, friend]) {
      aim(at);
      ann.input = { ...ann.input, buttons: button };
      net.run(0.2);
      ann.input = { ...ann.input, buttons: 0 };
      net.run(0.3);
      // What is aimed and then placed is placed with the primary button.
      if (a.hero!.targeting) {
        ann.input = { ...ann.input, buttons: BTN.FIRE };
        net.run(0.1);
        ann.input = { ...ann.input, buttons: 0 };
        net.run(0.2);
      }
    }
    sound(net, players, when);
    expect((ann.client as unknown as { closed: boolean }).closed, when).toBe(false);
  }
  // And when all of it has run its course.
  net.run(2);
  sound(net, players, `${hero} (${names}) after it all`);
  net.match.dispose();
};

describe('every form of every ability, used online', () => {
  for (const hero of HERO_IDS) {
    it(`${hero}: all three builds, at an enemy near and far and beside a hurt friend, break nobody's game`, async () => {
      for (let form = 0; form < 3; form++) {
        await pressEverything(hero, form, 2.5);
        await pressEverything(hero, form, 9);
      }
    });
  }
});
