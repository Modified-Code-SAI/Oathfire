import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { HERO_IDS, TICK_RATE, formsOf } from '../../sim/data';
import { DEFAULT_MAP, MAPS } from '../../sim/net/arena';
import { MapCollision, initPhysics } from '../../sim/physics';
import { Sim } from '../../sim/sim';
import { BTN, type InputCmd, type SimEvent } from '../../sim/types';
import { CAST_MOVES, CAST_MOVE_KEYS, castOf } from './castMoves';
import { movesFor } from './moves';

/**
 * Abilities that keep a move of their own rather than one of these: the shield raised and held, the staff's held
 * flame and charged lance, things thrown from the hand as the main weapon is (a ring, a fan of knives, a flask),
 * the hold of a channel, and the druid's beast shapes.
 */
const OWN_MOVE = new Set([
  'raiseShield',
  'kilnbreath', 'flameLance', 'ricochetLance',
  'thrownRing', 'venomFan', 'hemlockFlask', 'partingGift',
  'witheringGrasp', 'rootfast',
  'direCat', 'stalkingCat', 'boundingCat', 'elderbear', 'denkeeper', 'redmaw',
]);

const BUTTON = { alt: BTN.ALT, q: BTN.Q, f: BTN.F, ult: BTN.ULT } as const;

/** The events of the first half second after a hero presses a button with a friend and a foe in front of them. */
const pressed = (collision: MapCollision, hero: (typeof HERO_IDS)[number], slot: keyof typeof BUTTON, form: number): { me: number; events: SimEvent[] } => {
  const map = MAPS[DEFAULT_MAP]!;
  const sim = new Sim(collision, map, { practice: false });
  const me = sim.addHero(hero, 0, 0, { build: { [slot]: form } });
  const friend = sim.addHero('warrior', 0, 1);
  const foe = sim.addHero('warrior', 1, 0);
  friend.pos = { x: me.pos.x + 1.5, y: me.pos.y, z: me.pos.z - 3 };
  friend.prevPos = { ...friend.pos };
  friend.hp = friend.maxHp / 2;
  foe.pos = { x: me.pos.x, y: me.pos.y, z: me.pos.z - 7 };
  foe.prevPos = { ...foe.pos };
  const events: SimEvent[] = [];
  for (let t = 0; t < TICK_RATE * 0.5; t++) {
    me.hero!.ult = 100;
    // A blessing goes to the friend; everything else at the foe.
    const at = hero === 'cleric' && (slot === 'alt' || slot === 'f') ? friend : foe;
    const dx = at.pos.x - me.pos.x, dz = at.pos.z - me.pos.z;
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(at.pos.y + 1.1 - (me.pos.y + 1.62), Math.hypot(dx, dz));
    // Held for three ticks; a left click a little later places an ultimate that marks a spot first.
    const buttons = (t < 3 ? BUTTON[slot] : 0) | (t >= 10 && t < 12 ? BTN.FIRE : 0);
    sim.step(new Map<number, InputCmd>([[me.id, { moveX: 0, moveZ: 0, yaw, pitch, buttons }]]));
    events.push(...sim.events.splice(0));
  }
  return { me: me.id, events };
};

describe('a move of the body for every ability', () => {
  let collision: MapCollision;
  beforeAll(async () => {
    await initPhysics();
    collision = new MapCollision(MAPS[DEFAULT_MAP]!);
  });

  it('starts every move at rest and ends it there, from the waist up, with keys in order', () => {
    for (const [name, move] of Object.entries(CAST_MOVE_KEYS)) {
      expect(move.whole, name).toBeFalsy();
      expect(move.keys[0]!.at, name).toBe(0);
      expect(move.keys.at(-1)!.pose, name).toEqual({});
      for (let i = 1; i < move.keys.length; i++) expect(move.keys[i]!.at, name).toBeGreaterThan(move.keys[i - 1]!.at);
    }
  });

  it('names only moves there are, at a pace near their own, and uses every move', () => {
    const used = new Set<string>();
    for (const [ability, [move, speed]] of Object.entries(CAST_MOVES)) {
      expect(CAST_MOVE_KEYS[move], ability).toBeDefined();
      expect(speed, ability).toBeGreaterThan(0.6);
      expect(speed, ability).toBeLessThan(1.6);
      used.add(move);
    }
    expect([...used].sort()).toEqual(Object.keys(CAST_MOVE_KEYS).sort());
  });

  it('shows a move for every right-mouse, Q, F and ultimate form of every hero, or keeps the move it had', () => {
    const missing: string[] = [];
    for (const hero of HERO_IDS) {
      for (const slot of ['alt', 'q', 'f', 'ult'] as const) {
        formsOf(hero, slot).forEach((form, i) => {
          if (OWN_MOVE.has(form)) return;
          const { me, events } = pressed(collision, hero, slot, i);
          if (!events.some((ev) => castOf(ev, me) !== null)) missing.push(`${hero} ${slot} ${form}`);
        });
      }
    }
    expect(missing).toEqual([]);
  });

  it('reads the moment the warrior\'s leap comes down as its own blow, and leaves others\' events and the main weapon alone', () => {
    const pos = { x: 0, y: 0, z: 0 };
    expect(castOf({ type: 'cast', unit: 1, ability: 'avalanche', pos, dir: pos, target: null }, 1)).toBe('avalanche');
    expect(castOf({ type: 'burst', unit: 1, ability: 'avalanche', pos, radius: 4, hits: 0 }, 1)).toBe('avalancheLands');
    expect(CAST_MOVES.avalanche![0]).not.toBe(CAST_MOVES.avalancheLands![0]);
    // Someone else's.
    expect(castOf({ type: 'cast', unit: 2, ability: 'avalanche', pos, dir: pos, target: null }, 1)).toBeNull();
    expect(castOf({ type: 'zone', zone: 9, kind: 'sunward', owner: 2, team: 0, pos, radius: 3, duration: 4 }, 1)).toBeNull();
    // The hammer of light keeps its arm held up to the sky; a trail of embers left by a step is no cast.
    expect(castOf({ type: 'strikeCall', unit: 1, strike: 3, kind: 'sunhammer', pos, radius: 1, delay: 0.5, yaw: 0, length: 0 }, 1)).toBeNull();
    expect(castOf({ type: 'zone', zone: 9, kind: 'emberTrail', owner: 1, team: 0, pos, radius: 1, duration: 2 }, 1)).toBeNull();
    expect(castOf({ type: 'fire', unit: 1, ability: 'hurledAxe', origin: pos, dir: pos, projectile: 4 }, 1)).toBeNull();
  });

  it('gives every hero\'s body the ability moves, and a raised skeleton none', () => {
    const body = skeleton(), shared = { scene: new THREE.Group(), animations: [new THREE.AnimationClip('idle', 1, [])] } as unknown as GLTF;
    const hero = movesFor(body, shared, ['idle'], 1, 'shaman').map((c) => c.name);
    for (const name of Object.keys(CAST_MOVE_KEYS)) expect(hero).toContain(name);
    expect(movesFor(body, shared, ['idle']).some((c) => c.name.startsWith('ab_'))).toBe(false);
  });
});

/** A bare skeleton with the shared bone names. */
const skeleton = (): GLTF => {
  const scene = new THREE.Group();
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z = 0): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const pelvis = bone('pelvis', scene, 0, 1);
  const s1 = bone('spine_01', pelvis, 0, 0.1);
  const s2 = bone('spine_02', s1, 0, 0.15);
  const s3 = bone('spine_03', s2, 0, 0.15);
  const neck = bone('neck_01', s3, 0, 0.2);
  bone('Head', neck, 0, 0.1);
  for (const [side, sign] of [['r', -1], ['l', 1]] as const) {
    const thigh = bone(`thigh_${side}`, pelvis, 0.1 * sign, -0.05);
    const calf = bone(`calf_${side}`, thigh, 0, -0.45);
    bone(`foot_${side}`, calf, 0, -0.42);
    const clavicle = bone(`clavicle_${side}`, s3, 0.05 * sign, 0.15);
    const upper = bone(`upperarm_${side}`, clavicle, 0.15 * sign, 0);
    const lower = bone(`lowerarm_${side}`, upper, 0.28 * sign, 0);
    const hand = bone(`hand_${side}`, lower, 0.25 * sign, 0);
    bone(`hand_${side}_attach`, hand, 0.05 * sign, 0);
  }
  return { scene, animations: [] } as unknown as GLTF;
};
