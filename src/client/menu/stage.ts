// The hero chosen in the menu, standing in the world behind it.
//
// While the menu is up the camera leaves the player's eye and stands a few steps in front of a spot picked
// on each map, where the chosen hero waits with their weapon, lit by the map's own evening sun with a light
// of their colour on their edge. The menu's panels sit to the left, so the camera turns a little to put the
// hero right of the middle, wherever the screen's edges fall. Nothing here touches the rules: the hero is a
// body to look at, and the session behind the menu does not know it is there.

import * as THREE from 'three';
import type { Body, HeroId } from '../../sim/data';
import { HERO_COLORS } from '../hud/icons';
import { CARRY } from '../render/actors';
import { loadClips, loadFile } from '../render/heroModel';
import { warmShaders } from '../render/keepShaders';
import { Biped } from '../render/rig';

/** Where a hero stands on a map, and from which side the camera looks at them. */
export interface StageSpot {
  /** Where the hero stands: x and z, and about how high the ground there is, for finding it. */
  at: readonly [number, number, number];
  /** Which way from the hero the camera stands, as a turn from south (+z) in radians: a quarter turn is west. */
  from: number;
}

/**
 * Each world's spot, by the name its world goes by (a match map's id, or `yard`). The camera stands to the south
 * of the hero, with the evening sun behind it, so the hero is lit from the front. Each spot was chosen from
 * pictures: in the sun, with something worth seeing behind. The objective's ring and beam are put away while
 * the hero stands there (main.ts), so a spot may be inside the ring.
 */
export const STAGES: Readonly<Record<string, StageSpot>> = {
  // In the yard before the castle wall, by the scarecrow and the banner.
  yard: { at: [0.4, 0, 8.6], from: 0.12 },
  // In the market square, a step south of the shrine's well, with the houses and the mountains behind.
  vowbridge: { at: [2, 8, 5.5], from: -0.35 },
  // In the cloister's court, beside the empty fire bowl, with the colonnade and the mountains behind.
  bellgarth: { at: [-3, 6, 3], from: -0.4 },
  // On the threshing floor, with a barn, a cart and the hay bales behind.
  harrowmill: { at: [3, 0, 5], from: -0.6 },
  // In the temple's hall, among the columns, with the shrine and the beech wood behind.
  fanewood: { at: [2.5, 2.6, 5.5], from: -0.35 },
};

/** How the camera frames the hero: how far away it stands, how high its eye is over the hero's feet, and its upright field of view. */
export const FRAMING = { distance: 4.1, eye: 1.28, aim: 1.0, fov: 38 } as const;

/** How far the hero is turned from facing the camera, so they stand three-quarters on. */
const TURN = -0.38;

export interface Shot {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
}

/**
 * Where the camera stands and which way it looks to show a hero whose feet are at `feet`, seen from the side
 * `from`, so that they come out `across` of the way over a screen `aspect` times as wide as it is tall.
 * Yaw 0 looks north (-z) and turns to the left as it grows, as the game's own camera does.
 */
export const frameHero = (feet: { x: number; y: number; z: number }, from: number, aspect: number, across: number, out: Shot): Shot => {
  const { distance, eye, aim, fov } = FRAMING;
  out.eye.set(feet.x + Math.sin(from) * distance, feet.y + eye, feet.z + Math.cos(from) * distance);
  const dx = feet.x - out.eye.x, dz = feet.z - out.eye.z;
  const toHero = Math.atan2(-dx, -dz);
  // Turning left by this much puts what was straight ahead `across` of the way over the screen.
  const half = Math.tan(((fov / 2) * Math.PI) / 180);
  out.yaw = toHero + Math.atan((2 * across - 1) * half * aspect);
  out.pitch = Math.atan2(feet.y + aim - out.eye.y, Math.hypot(dx, dz));
  return out;
};

interface Standing {
  key: string;
  biped: Biped;
  holder: THREE.Group;
}

export class Stage {
  /** Everything the stage puts in the world. Hidden while the menu is down. */
  readonly group = new THREE.Group();
  private standing: Standing | null = null;
  /** The hero asked for last, which may still be on its way. */
  private wanted = '';
  /** The world's name the hero stands in, the spot they stand on there, and where their feet are. */
  private placedIn = '';
  private spot: StageSpot = STAGES.yard!;
  private readonly feet = new THREE.Vector3();
  private readonly shot: Shot = { eye: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  /** A turn the player gave the hero by dragging, which eases back to nothing. */
  private spin = 0;
  private time = 0;
  /** How far over the screen the hero is drawn, gliding to where the menu wants them. */
  private across = 0.6;
  /** Settles once the first hero has arrived. */
  ready: Promise<void> = Promise.resolve();

  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    this.group.name = 'menu-stage';
    scene.add(this.group);
  }

  /** Stands this hero on the stage. A hero changed to strikes a pose as they arrive; the first one just stands. */
  show(hero: HeroId, body: Body, pose = true): void {
    const key = `${hero}:${body}`;
    if (key === this.wanted) return;
    this.wanted = key;
    this.ready = this.build(hero, body).then((built) => {
      if (!built) return;
      if (this.wanted !== key) {
        built.biped.dispose();
        return;
      }
      const before = this.standing;
      this.standing = built;
      this.group.add(built.holder);
      if (before) {
        this.group.remove(before.holder);
        before.biped.dispose();
        if (pose) built.biped.shot('victory', true, 1.15);
      }
    });
  }

  /** Raises the hero's weapon in triumph, as a match is won. */
  cheer(): void {
    this.standing?.biped.shot('victory', true, 1);
  }

  private async build(hero: HeroId, body: Body): Promise<Standing | null> {
    try {
      const carry = CARRY[hero];
      const [file, clips] = await Promise.all([loadFile(`heroes/${hero}/${body}.glb`), loadClips()]);
      const biped = new Biped(file, clips, { light: false, holdRight: carry.holdRight, holdLeft: carry.holdLeft });
      const arm = async (hand: THREE.Object3D | undefined, item: string | undefined): Promise<void> => {
        if (!hand || !item) return;
        const weapon = (await loadFile(`heroes/${hero}/${item}.glb`)).scene.clone(true);
        const grip = weapon.getObjectByName('grip');
        if (grip) weapon.position.copy(grip.position).multiplyScalar(-1);
        weapon.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          mat.metalness = 0;
          mat.roughness = 0.7;
        });
        hand.add(weapon);
      };
      await Promise.all([arm(biped.node('hand_r_attach'), carry.right), arm(biped.node('hand_l_attach'), carry.left)]);
      // A light of the hero's own colour on their edge, which lifts them off the world behind.
      biped.skin.setRim(HERO_COLORS[hero][1], 0.55);
      const holder = new THREE.Group();
      holder.add(biped.root);
      await warmShaders(holder);
      return { key: `${hero}:${body}`, biped, holder };
    } catch (error) {
      console.warn('The hero for the menu could not be loaded.', error);
      return null;
    }
  }

  /**
   * Puts the stage in a world, by that world's name. `groundAt` says how high the ground is under a point,
   * starting from a guess. A world with no spot of its own uses the yard's; `spot` stands the hero somewhere else.
   */
  place(world: string, groundAt: (x: number, z: number, near: number) => number, spot?: StageSpot): void {
    if (world === this.placedIn && !spot) return;
    this.placedIn = world;
    this.spot = spot ?? STAGES[world] ?? STAGES.yard!;
    const [x, y, z] = this.spot.at;
    this.feet.set(x, groundAt(x, z, y), z);
  }

  /** Turns the hero by a drag across the screen, in radians. */
  turn(by: number): void {
    this.spin = Math.max(-2.6, Math.min(2.6, this.spin + by));
  }

  /**
   * Shows or hides the stage. Shown, it moves the hero on by `dt` and stands `camera` where it frames them,
   * `across` of the way over a screen `aspect` times as wide as it is tall. Returns the upright field of view
   * the camera should have, or null when hidden.
   */
  update(shown: boolean, dt: number, camera: THREE.Camera, aspect: number, across: number, dragging: boolean): number | null {
    this.group.visible = shown && this.standing !== null;
    if (!shown) return null;
    this.time += dt;
    this.across += (across - this.across) * Math.min(1, dt * 5);
    if (!dragging) this.spin *= Math.exp(-dt * 1.6);
    const spot = this.spot;
    if (this.standing) {
      const { holder, biped } = this.standing;
      holder.position.copy(this.feet);
      holder.rotation.y = spot.from + TURN + this.spin;
      biped.update(dt);
    }
    // The camera breathes a little, so the picture is never quite still.
    const sway = Math.sin(this.time * 0.37) * 0.035;
    frameHero(this.feet, spot.from + sway, aspect, this.across, this.shot);
    camera.position.copy(this.shot.eye);
    camera.position.y += Math.sin(this.time * 0.29 + 1.3) * 0.025;
    this.euler.set(this.shot.pitch, this.shot.yaw, 0);
    camera.quaternion.setFromEuler(this.euler);
    camera.updateMatrixWorld();
    return FRAMING.fov;
  }
}
