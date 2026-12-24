// The menu's own small rules: the tips shown while waiting, how the camera frames the hero behind the menu,
// and where that hero stands on each map.

import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PRACTICE_YARD } from '../../sim/maps/yardProps';
import { MATCH_YARD } from '../../sim/net/arena';
import type { MapDef } from '../../sim/map';
import { MATCH_MAPS } from '../../sim/maps';
import { MapCollision, initPhysics } from '../../sim/physics';
import { v3 } from '../../sim/vec';
import { GAME_CARDS, MAP_CARDS, mapPicture, whereText } from './cards';
import { menuMarkup } from './markup';
import { SETTINGS_MARKUP } from './settingsPanel';
import { FRAMING, LINE, STAGES, type Shot, Stage, flourishClip, frameHero, stepSpin } from './stage';
import { TIPS, TipDeck } from './tips';

beforeAll(async () => {
  await initPhysics();
});

/** A random source that always gives the same run of numbers. */
const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
};

describe('the tips', () => {
  it('are short enough to read in the seven seconds each is shown', () => {
    for (const tip of TIPS) {
      expect(tip.length, tip).toBeLessThanOrEqual(130);
      expect(tip.endsWith('.'), tip).toBe(true);
    }
    expect(new Set(TIPS).size).toBe(TIPS.length);
  });

  it('come round each once before any comes again, and never the same twice in a row', () => {
    for (const seed of [1, 7, 42, 1234]) {
      const deck = new TipDeck(seeded(seed));
      let last = '';
      for (let round = 0; round < 6; round++) {
        const seen = new Set<string>();
        for (let i = 0; i < TIPS.length; i++) {
          const tip = deck.next();
          expect(tip).not.toBe(last);
          seen.add(tip);
          last = tip;
        }
        expect(seen.size).toBe(TIPS.length);
      }
    }
  });
});

describe('framing the hero behind the menu', () => {
  const shot = (): Shot => ({ eye: new THREE.Vector3(), yaw: 0, pitch: 0 });
  /** Where on the screen, from 0 at the left to 1 at the right, a point in the world is drawn. */
  const across = (s: Shot, aspect: number, point: THREE.Vector3): number => {
    const camera = new THREE.PerspectiveCamera(FRAMING.fov, aspect, 0.1, 100);
    camera.position.copy(s.eye);
    camera.quaternion.setFromEuler(new THREE.Euler(s.pitch, s.yaw, 0, 'YXZ'));
    camera.updateMatrixWorld();
    const p = point.clone().project(camera);
    return (p.x + 1) / 2;
  };

  it('stands the camera the set distance off, on the side asked for, at the height of a face', () => {
    const feet = { x: 3, y: 2, z: -5 };
    const s = frameHero(feet, 0, 16 / 9, 0.5, shot());
    expect(s.eye.x).toBeCloseTo(3);
    expect(s.eye.z).toBeCloseTo(-5 + FRAMING.distance);
    expect(s.eye.y).toBeCloseTo(2 + FRAMING.eye);
    const west = frameHero(feet, Math.PI / 2, 16 / 9, 0.5, shot());
    expect(west.eye.x).toBeCloseTo(3 + FRAMING.distance);
  });

  it('puts the hero where the menu asks, on any shape of screen', () => {
    const feet = new THREE.Vector3(0.6, 0, 40);
    for (const aspect of [4 / 3, 16 / 9, 2560 / 720, 5120 / 1440]) {
      for (const want of [0.5, 0.6, 0.64, 0.72]) {
        for (const from of [0, 0.12, -0.3]) {
          const s = frameHero(feet, from, aspect, want, shot());
          const chest = feet.clone().add(new THREE.Vector3(0, FRAMING.aim, 0));
          expect(across(s, aspect, chest)).toBeCloseTo(want, 2);
        }
      }
    }
  });

  it('keeps the whole hero, head to feet, inside the picture', () => {
    const feet = new THREE.Vector3(0, 0, 0);
    const s = frameHero(feet, 0.12, 16 / 9, 0.64, shot());
    const camera = new THREE.PerspectiveCamera(FRAMING.fov, 16 / 9, 0.1, 100);
    camera.position.copy(s.eye);
    camera.quaternion.setFromEuler(new THREE.Euler(s.pitch, s.yaw, 0, 'YXZ'));
    camera.updateMatrixWorld();
    const head = new THREE.Vector3(0, 2.05, 0).project(camera);
    const toes = new THREE.Vector3(0, 0, 0).project(camera);
    expect(head.y).toBeLessThan(0.95);
    expect(toes.y).toBeGreaterThan(-0.95);
  });
});

describe('where the hero stands behind the menu', () => {
  const DOWN = v3(0, -1, 0);
  const groundUnder = (collision: MapCollision, x: number, z: number, near: number): number | null => {
    const hit = collision.raycast(v3(x, near + 2.5, z), DOWN, 9);
    return hit && hit.distance > 0.01 ? near + 2.5 - hit.distance : null;
  };
  const worlds: Array<[string, MapDef[]]> = [
    ['yard', [PRACTICE_YARD, MATCH_YARD]],
    ...Object.entries(MATCH_MAPS).map(([id, map]): [string, MapDef[]] => [id, [map]]),
  ];

  it('has a spot on every world the menu can show', () => {
    for (const [id] of worlds) expect(STAGES[id], id).toBeDefined();
  });

  for (const [id, maps] of worlds) {
    it(`on ${id}, is open ground the camera can see from where it stands`, () => {
      const spot = STAGES[id]!;
      const [x, near, z] = spot.at;
      for (const map of maps) {
        const collision = new MapCollision(map);
        const ground = groundUnder(collision, x, z, near);
        expect(ground, `${map.id}: no ground under the spot`).not.toBeNull();
        expect(Math.abs(ground! - near), `${map.id}: the ground is not near the height given`).toBeLessThan(1.5);
        // Room to stand, a little space around them, and nothing over their head.
        for (const [dx, dz] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]] as const) {
          const there = groundUnder(collision, x + dx, z + dz, ground!);
          expect(there, `${map.id}: no ground beside the spot`).not.toBeNull();
          expect(Math.abs(there! - ground!), `${map.id}: the ground beside the spot is not level`).toBeLessThan(0.35);
        }
        const feet = { x, y: ground!, z };
        const s = frameHero(feet, spot.from, 16 / 9, 0.6, { eye: new THREE.Vector3(), yaw: 0, pitch: 0 });
        const eye = v3(s.eye.x, s.eye.y, s.eye.z);
        for (const h of [0.3, 1.0, 1.8]) {
          expect(collision.lineOfSight(eye, v3(x, ground! + h, z)), `${map.id}: the camera cannot see the hero at ${h} m`).toBe(true);
        }
        // The camera itself stands in the open, not inside a wall.
        expect(groundUnder(collision, s.eye.x, s.eye.z, ground!), `${map.id}: the camera stands over no ground`).not.toBeNull();
        expect(collision.lineOfSight(v3(s.eye.x, ground! + 3.5, s.eye.z), eye), `${map.id}: something is over the camera`).toBe(true);
      }
    });
  }

  // The winning team lines up there at the end of a match, which is never played in the practice yard.
  for (const [id, maps] of worlds) {
    it(`on ${id}, has room for the line-up of five, all of them in sight of the camera drawn back`, () => {
      const spot = STAGES[id]!;
      const line = spot.line ?? spot;
      const [px, near, pz] = line.at;
      const map = maps.at(-1)!;
      const collision = new MapCollision(map);
      const ground = groundUnder(collision, px, pz, near);
      expect(ground, `${map.id}: no ground under the line-up`).not.toBeNull();
      const rx = Math.cos(line.from), rz = -Math.sin(line.from), bx = -Math.sin(line.from), bz = -Math.cos(line.from);
      const feet = LINE.slice(0, 5).map(([right, back]) => {
        const x = px + rx * right + bx * back, z = pz + rz * right + bz * back;
        const y = groundUnder(collision, x, z, ground!);
        expect(y, `${map.id}: no ground under a hero of the line-up`).not.toBeNull();
        expect(Math.abs(y! - ground!), `${map.id}: the line-up stands on uneven ground`).toBeLessThan(0.45);
        return v3(x, y!, z);
      });
      const middle = v3(feet.reduce((a, f) => a + f.x, 0) / 5, feet.reduce((a, f) => a + f.y, 0) / 5, feet.reduce((a, f) => a + f.z, 0) / 5);
      // As near as the camera comes on a wide screen, and as far as it goes on an ordinary one.
      for (const distance of [5.2, 9.5]) {
        const eye = v3(middle.x + Math.sin(line.from) * distance, middle.y + 1.5, middle.z + Math.cos(line.from) * distance);
        expect(groundUnder(collision, eye.x, eye.z, middle.y), `${map.id}: the camera stands over no ground at ${distance} m`).not.toBeNull();
        for (const f of feet) {
          for (const h of [0.25, 1.0, 1.9]) {
            expect(collision.lineOfSight(eye, v3(f.x, f.y + h, f.z)), `${map.id}: the camera at ${distance} m cannot see a hero at ${h} m`).toBe(true);
          }
        }
      }
    });
  }
});

describe('3D hero stage inertia, ability flourishes and light hygiene', () => {
  it('coasts on release with inertia and smoothly settles back to neutral', () => {
    const start = stepSpin(0.4, 3.0, 1 / 60, false);
    expect(start.spin).toBeGreaterThan(0.4);
    expect(start.spinVel).toBeLessThan(3.0);

    let spin = start.spin;
    let vel = start.spinVel;
    for (let i = 0; i < 360; i++) {
      const next = stepSpin(spin, vel, 1 / 60, false);
      spin = next.spin;
      vel = next.spinVel;
    }
    expect(Math.abs(spin)).toBeLessThan(0.02);
    expect(vel).toBe(0);
  });

  it('maps both AbilitySlot names and numeric slot indices to showcase clips', () => {
    expect(flourishClip('warrior', 'primary')).toBe('swing_down');
    expect(flourishClip('warrior', 0)).toBe('swing_down');
    expect(flourishClip('pyromancer', 'primary')).toBe('cast_primary');
    expect(flourishClip('pyromancer', 1)).toBe('throw_over');
    expect(flourishClip('cleric', 'ult')).toBe('cast_ult');
    expect(flourishClip('cleric', 4)).toBe('cast_ult');
  });

  it('adds zero Three.js dynamic lights to the scene (keepShaders/darkLights invariant)', () => {
    const scene = new THREE.Scene();
    const stage = new Stage(scene);
    let lights = 0;
    stage.group.traverse((obj) => {
      if ((obj as THREE.Light).isLight) lights++;
    });
    expect(lights).toBe(0);
  });
});

describe('High-Fantasy Realm 4-Hub navigation, Play tracks, legacy Raid cards, and accessibility settings', () => {
  it('keeps raid, raidPvPvE, and crucible cards registered on disk with in-engine crucible photography', () => {
    expect(GAME_CARDS.raid.name).toBe('Boss Siege');
    expect(GAME_CARDS.raidPvPvE.name).toContain('Crownfall');
    const crucible = MAP_CARDS.find((m) => m.id === 'crucible');
    expect(crucible).toBeDefined();
    expect(crucible!.name).toBe('The Ashen Crucible');
    expect(mapPicture('crucible')).toMatch(/assets\/maps\/crucible\.webp$/);
    expect(whereText('raid', 'crucible')).toBe('Boss Siege · The Ashen Crucible');
    expect(whereText('raidPvPvE', 'crucible')).toBe('Crownfall · The Ashen Crucible');
  });

  it('includes 4-Hub Paladins navigation, clear Multiplayer vs Single Player tracks, 4-tab Settings, and 4 accessibility toggles', () => {
    const html = menuMarkup();
    for (const tab of ['play', 'heroes', 'career', 'settings']) {
      expect(html, tab).toContain(`data-page="${tab}"`);
    }
    for (const track of ['mp-quick', 'mp-custom', 'sp-bots', 'sp-training']) {
      expect(html, track).toContain(`data-track="${track}"`);
    }
    for (const stab of ['controls', 'graphics', 'audio', 'interface']) {
      expect(SETTINGS_MARKUP, stab).toContain(`data-stab-btn="${stab}"`);
    }
    for (const key of ['fogRelief', 'reducedMotion', 'shapeMarkers', 'touchAimAssist']) {
      expect(SETTINGS_MARKUP, key).toContain(`data-set="${key}"`);
    }
  });
});
