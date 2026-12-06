// The hero chosen in the menu, standing in the world behind it.
//
// While the menu is up the camera leaves the player's eye and stands a few steps in front of a spot picked
// on each map, where the chosen hero waits with their weapon, lit by the map's own evening sun with a light
// of their colour on their edge. The menu's panels sit to the left, so the camera turns a little to put the
// hero right of the middle, wherever the screen's edges fall. Nothing here touches the rules: the hero is a
// body to look at, and the session behind the menu does not know it is there.
//
// When a match ends, the winning team takes the chosen hero's place while the summary is up: they stand in a
// shallow V on the same spot, each strikes their hero's victory pose in turn and holds it, and the camera draws
// back to fit them all in.

import * as THREE from 'three';
import type { Body, HeroId } from '../../sim/data';
import { victoryPose } from '../emotes/emotes';
import { HERO_COLORS } from '../hud/icons';
import { CARRY } from '../render/actors';
import { loadClips, loadFile } from '../render/heroModel';
import { warmShaders } from '../render/keepShaders';
import { Biped } from '../render/rig';

/** Where a hero stands on a map, and from which side the camera looks at them. */
export interface StageSpot {
  /** Where the hero stands: x and z, and about how high the ground there is, for finding it. */
  at: readonly [number, number, number];
  /**
   * Where the point of the line-up's V stands at the end of a match, and the side the camera looks from, where the
   * line-up needs more room than `at` has.
   */
  line?: { at: readonly [number, number, number]; from: number };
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
  // In the yard before the castle wall, by the scarecrow and the banner. The line-up stands nearer the middle of
  // the match yard, clear of the screen wall behind the camera.
  yard: { at: [0.4, 0, 8.6], from: 0.12, line: { at: [2.4, 0, 4.6], from: 0.32 } },
  // In the market square, a step south of the shrine's well, with the houses and the mountains behind.
  vowbridge: { at: [2, 8, 5.5], from: -0.35 },
  // In the cloister's court, beside the empty fire bowl, with the colonnade and the mountains behind.
  bellgarth: { at: [-3, 6, 3], from: -0.4, line: { at: [-0.5, 6, 2], from: -0.1 } },
  // On the threshing floor, with a barn, a cart and the hay bales behind.
  harrowmill: { at: [3, 0, 5], from: -0.6 },
  // In the temple's hall, among the columns, with the shrine and the beech wood behind.
  fanewood: { at: [2.5, 2.6, 5.5], from: -0.35 },
  // On the shrine's court, with the ridge, the pits and the far gate behind.
  hewnhollow: { at: [-3, 0, 6.5], from: -0.35 },
};

/** How the camera frames the hero: how far away it stands, how high its eye is over the hero's feet, and its upright field of view. */
export const FRAMING = { distance: 4.1, eye: 1.28, aim: 1.0, fov: 38 } as const;

/** How far the hero is turned from facing the camera, so they stand three-quarters on. */
const TURN = -0.38;

/** A hero on the line-up at the end of a match. */
export interface Poser {
  hero: HeroId;
  body: Body;
}

/**
 * Where the heroes of a line-up stand, in the order they are given: metres to the camera's right of the spot,
 * and metres further from the camera. The first stands at the point of the V.
 */
export const LINE: ReadonlyArray<readonly [number, number]> = [[0, 0], [-1.15, 0.5], [1.15, 0.5], [-2.3, 1], [2.3, 1], [-3.45, 1.5], [3.45, 1.5]];

/**
 * How the camera frames a line-up: its eye over the heroes' feet, what it looks at, the nearest and furthest it
 * stands, how near it may come where something stands behind it, and how wide its view may then open.
 */
const LINE_FRAMING = { eye: 1.5, aim: 0.95, near: 5.2, far: 11, closest: 2.6, widest: 66 } as const;

/** A point or a way in the world. */
interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Seconds before the first hero of a line-up strikes their pose, and between one hero's and the next's. */
const STRIKE = { first: 0.45, each: 0.22 } as const;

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
export const frameHero = (
  feet: { x: number; y: number; z: number },
  from: number,
  aspect: number,
  across: number,
  out: Shot,
  framing: { distance: number; eye: number; aim: number; fov: number } = FRAMING,
): Shot => {
  const { distance, eye, aim, fov } = framing;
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
  hero: HeroId;
  biped: Biped;
  holder: THREE.Group;
}

/** The heroes of a line-up as they stand: where each one's feet are, and the seconds since they all arrived. */
interface Lined {
  posers: Standing[];
  feet: THREE.Vector3[];
  age: number;
  struck: number;
}

/**
 * The angles, to the right of the middle of the view, of the left and right edges of `room` of the screen's width
 * either side of `across`, on a screen `aspect` times as wide as it is tall with an upright view of `fov` degrees.
 */
const roomAngles = (across: number, room: number, aspect: number, fov: number): [number, number] => {
  const half = Math.tan(((fov / 2) * Math.PI) / 180) * aspect;
  return [Math.atan((2 * (across - room) - 1) * half), Math.atan((2 * (across + room) - 1) * half)];
};

/** How the camera frames a line-up: how far back it stands, how wide it sees, and where over the screen the line-up's middle is drawn. */
export interface LineFit {
  distance: number;
  fov: number;
  across: number;
}

/**
 * How far back the camera stands to fit a line-up reaching `halfSpan` metres either side of its middle into `room`
 * of the screen's width either side of `across`, on a screen `aspect` times as wide as it is tall, and where its
 * middle is then drawn. Worked out by the angles the room takes up, not by its share of the screen: a line-up drawn
 * well off the middle of a wide view is stretched towards the edge, and would run off it.
 */
export const lineFit = (halfSpan: number, across: number, room: number, aspect: number, fov: number = FRAMING.fov): LineFit => {
  const [left, right] = roomAngles(across, room, aspect, fov);
  const spread = Math.max(0.02, (right - left) / 2);
  const distance = Math.min(LINE_FRAMING.far, Math.max(LINE_FRAMING.near, halfSpan / Math.tan(spread)));
  const half = Math.tan(((fov / 2) * Math.PI) / 180) * aspect;
  return { distance, fov, across: (Math.tan((left + right) / 2) / half + 1) / 2 };
};

/** How wide the camera's upright view opens, in degrees, to fit the same line-up into the same room from `distance` metres, and where its middle is then drawn. */
export const lineFitNear = (halfSpan: number, across: number, room: number, aspect: number, distance: number): LineFit => {
  const need = Math.atan(halfSpan / Math.max(0.05, distance));
  let low: number = FRAMING.fov, high: number = LINE_FRAMING.widest;
  const spread = (fov: number): number => {
    const [left, right] = roomAngles(across, room, aspect, fov);
    return (right - left) / 2;
  };
  if (spread(low) < need) {
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (spread(mid) < need) low = mid;
      else high = mid;
    }
    low = high;
  }
  return { ...lineFit(halfSpan, across, room, aspect, low), distance };
};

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
  /** The line-up asked for last, which may still be on its way, and the one standing. */
  private lineWanted = '';
  private lined: Lined | null = null;
  /** How far the camera has drawn back from the one hero to the line-up, from 0 to 1. */
  private wide = 0;
  private readonly middle = new THREE.Vector3();
  private readonly lerped = new THREE.Vector3();
  private readonly framing: { distance: number; eye: number; aim: number; fov: number } = { ...FRAMING };
  /** Where the camera stands from the line-up and how wide it sees, as last worked out while it stood. */
  private lineFar: number = FRAMING.distance;
  private lineFov: number = FRAMING.fov;
  /** Where over the screen the line-up's middle is drawn, a little in from where the menu asks, as the edges of a wide view stretch. */
  private lineAcross = 0.6;
  /** Where the line-up's V has its point on the world shown, and the side the camera looks at it from. */
  private readonly linePoint = new THREE.Vector3();
  private lineFrom = 0;
  /**
   * How far a line from a point goes before something solid stops it, or null if nothing does within `max`. The
   * game gives it, so the camera drawn back for a line-up never stands behind a wall.
   */
  sight: ((from: Vec, dir: Vec, max: number) => number | null) | null = null;
  private groundAt: (x: number, z: number, near: number) => number = (_x, _z, near) => near;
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

  /** The chosen hero, standing alone, strikes their own victory pose once, as they would in a line-up. */
  pose(): void {
    const s = this.standing;
    if (s) s.biped.emote(victoryPose(s.hero), 'once', 0.3);
  }

  /**
   * Puts these heroes on the stage in the chosen hero's place, the first at the point of the V, each striking
   * their victory pose in turn; or takes them away with null, and the chosen hero stands there again.
   */
  lineUp(posers: readonly Poser[] | null): void {
    const list = (posers ?? []).slice(0, LINE.length);
    const key = list.map((p) => `${p.hero}:${p.body}`).join(',');
    if (key === this.lineWanted) return;
    this.lineWanted = key;
    if (!key) {
      this.dropLine();
      return;
    }
    void Promise.all(list.map((p) => this.build(p.hero, p.body))).then((built) => {
      const posersBuilt = built.filter((b): b is Standing => b !== null);
      if (this.lineWanted !== key || !posersBuilt.length) {
        for (const b of posersBuilt) b.biped.dispose();
        return;
      }
      this.dropLine();
      this.lined = { posers: posersBuilt, feet: posersBuilt.map(() => new THREE.Vector3()), age: 0, struck: 0 };
      this.standLine();
      for (const b of posersBuilt) this.group.add(b.holder);
    });
  }

  /** True while a line-up stands on the stage. */
  get lining(): boolean {
    return this.lined !== null;
  }

  private dropLine(): void {
    if (!this.lined) return;
    for (const b of this.lined.posers) {
      this.group.remove(b.holder);
      b.biped.dispose();
    }
    this.lined = null;
  }

  /** Finds where each hero of the line-up stands on the spot, and the middle of them all. */
  private standLine(): void {
    const lined = this.lined;
    if (!lined) return;
    const from = this.lineFrom;
    // The camera's right, and the way away from it, along the ground.
    const rx = Math.cos(from), rz = -Math.sin(from);
    const bx = -Math.sin(from), bz = -Math.cos(from);
    this.middle.set(0, 0, 0);
    lined.feet.forEach((feet, i) => {
      const [right, back] = LINE[i]!;
      const x = this.linePoint.x + rx * right + bx * back, z = this.linePoint.z + rz * right + bz * back;
      feet.set(x, this.groundAt(x, z, this.linePoint.y), z);
      this.middle.add(feet);
    });
    this.middle.divideScalar(lined.feet.length);
  }

  private async build(hero: HeroId, body: Body): Promise<Standing | null> {
    try {
      const carry = CARRY[hero];
      const [file, clips] = await Promise.all([loadFile(`heroes/${hero}/${body}.glb`), loadClips()]);
      const biped = new Biped(file, clips, { light: false, holdRight: carry.holdRight, holdLeft: carry.holdLeft, hero });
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
      return { key: `${hero}:${body}`, hero, biped, holder };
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
    this.groundAt = groundAt;
    this.spot = spot ?? STAGES[world] ?? STAGES.yard!;
    const [x, y, z] = this.spot.at;
    this.feet.set(x, groundAt(x, z, y), z);
    const line = this.spot.line ?? this.spot;
    const [lx, ly, lz] = line.at;
    this.linePoint.set(lx, groundAt(lx, lz, ly), lz);
    this.lineFrom = line.from;
    this.standLine();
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
    const lined = this.lined;
    this.group.visible = shown && (this.standing !== null || lined !== null);
    if (!shown) return null;
    this.time += dt;
    this.across += (across - this.across) * Math.min(1, dt * 5);
    if (!dragging) this.spin *= Math.exp(-dt * 1.6);
    const spot = this.spot;
    // The camera breathes a little, so the picture is never quite still.
    const sway = Math.sin(this.time * 0.37) * 0.035;
    this.wide += ((lined ? 1 : 0) - this.wide) * Math.min(1, dt * 2.2);
    if (this.wide < 0.002) this.wide = 0;
    if (this.standing) {
      const { holder, biped } = this.standing;
      holder.visible = !lined;
      holder.position.copy(this.feet);
      holder.rotation.y = spot.from + TURN + this.spin;
      if (!lined) biped.update(dt);
    }
    if (lined) {
      lined.age += dt;
      // Each strikes their pose in turn, from the point of the V outwards, and holds it.
      while (lined.struck < lined.posers.length && lined.age >= STRIKE.first + lined.struck * STRIKE.each) {
        const poser = lined.posers[lined.struck]!;
        poser.biped.emote(victoryPose(poser.hero), 'hold', 0.3);
        lined.struck++;
      }
      lined.posers.forEach((poser, i) => {
        const feet = lined.feet[i]!;
        poser.holder.position.copy(feet);
        // Each turns to the camera, the one at the point three-quarters on as the chosen hero stands.
        poser.holder.rotation.y = Math.atan2(this.shot.eye.x - feet.x, this.shot.eye.z - feet.z) + (i === 0 ? TURN * 0.6 : 0) + (i === 0 ? this.spin : 0);
        poser.biped.update(dt);
      });
    }
    // The camera stands back from the one hero to the middle of the line-up, far enough to fit them all in the
    // room right of the summary, and nearer with its view opened wider where something stands behind it.
    const framing = this.framing;
    let target: Vec = this.feet;
    if (lined) {
      let reach = 0;
      for (let i = 0; i < lined.posers.length; i++) reach = Math.max(reach, Math.abs(LINE[i]![0]));
      const halfSpan = reach + 0.75;
      const room = Math.max(0.12, 1 - this.across) * 0.92;
      let fit = lineFit(halfSpan, this.across, room, aspect);
      const free = this.sight?.(
        { x: this.middle.x, y: this.middle.y + LINE_FRAMING.eye, z: this.middle.z },
        { x: Math.sin(this.lineFrom), y: 0, z: Math.cos(this.lineFrom) },
        fit.distance + 0.6,
      );
      if (free != null && free - 0.6 < fit.distance) fit = lineFitNear(halfSpan, this.across, room, aspect, Math.max(LINE_FRAMING.closest, free - 0.6));
      this.lineFar = fit.distance;
      this.lineFov = fit.fov;
      this.lineAcross = fit.across;
    }
    const w = this.wide * this.wide * (3 - 2 * this.wide);
    framing.distance = FRAMING.distance + (this.lineFar - FRAMING.distance) * w;
    framing.eye = FRAMING.eye + (LINE_FRAMING.eye - FRAMING.eye) * w;
    framing.aim = FRAMING.aim + (LINE_FRAMING.aim - FRAMING.aim) * w;
    framing.fov = FRAMING.fov + (this.lineFov - FRAMING.fov) * w;
    if (w > 0) target = this.lerped.lerpVectors(this.feet, this.middle, w);
    const from = spot.from + (this.lineFrom - spot.from) * w;
    frameHero(target, from + sway, aspect, this.across + (this.lineAcross - this.across) * w, this.shot, framing);
    camera.position.copy(this.shot.eye);
    camera.position.y += Math.sin(this.time * 0.29 + 1.3) * 0.025;
    this.euler.set(this.shot.pitch, this.shot.yaw, 0);
    camera.quaternion.setFromEuler(this.euler);
    camera.updateMatrixWorld();
    return framing.fov;
  }
}
