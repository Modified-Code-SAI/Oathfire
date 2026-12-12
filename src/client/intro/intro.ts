// The opening of a match against bots: a few seconds between pressing Play and taking control, in which the camera
// sweeps over the map with its name and mode written across it, comes down in front of the player's team at their
// gate while both teams' portraits are up, swings round the player to over their shoulder, and dives into their own
// eye as play begins. The rules wait
// meanwhile: nobody moves and the match clock does not run. Any key skips it, and the camera goes straight to
// the eye. The shots are in shots.ts, the writing in overlay.ts; main.ts starts it and gives it the camera.

import * as THREE from 'three';
import { type IntroInfo, IntroOverlay } from './overlay';
import { INTRO_LENGTH, type Plan, TIMES, freshShot, shotAt } from './shots';

/** Seconds a skipped opening takes to reach the eye. */
const SKIP_DIVE = 0.4;
/** Seconds after it starts before a key skips it, so the press that started the match does not. */
const SKIP_AFTER = 0.45;

/** The moments in an opening that are heard: the sweep starting, both teams up, and play beginning. */
export type Beat = 'sweep' | 'versus' | 'go';

/** Where the player's eye is and which way it looks: where the dive ends. */
export interface Eye {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** The upright field of view the game plays at, in degrees. */
  fov: number;
}

/** Smoothstep curve for the final camera dive into OTS (`mid`) or FPS (`eye`) so arrival has zero snap. */
export const diveEase = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

export class MatchIntro {
  readonly overlay: IntroOverlay;
  private plan: Plan | null = null;
  /** Seconds since it started. */
  private time = 0;
  /** Seconds into a skip's dive to the eye, or -1 while not skipped. */
  private skipped = -1;
  private readonly shot = freshShot();
  /** Where the camera was when the dive or a skip began, to go from there to the eye. */
  private readonly fromAt = new THREE.Vector3();
  private readonly fromTurn = new THREE.Quaternion();
  private fromFov = 50;
  /** Where the camera was last put before the dive, for a skip to start from. */
  private readonly lastAt = new THREE.Vector3();
  private readonly lastTurn = new THREE.Quaternion();
  private lastFov = 50;
  private diving = false;
  private readonly look = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly eyeTurn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private heard = new Set<Beat>();
  /** Said at each beat as it comes. */
  onBeat: (beat: Beat) => void = () => {};

  constructor(root: HTMLElement) {
    this.overlay = new IntroOverlay(root);
  }

  /** True while an opening is under way. */
  get active(): boolean {
    return this.plan !== null;
  }

  /** Seconds since it started. */
  get elapsed(): number {
    return this.time;
  }

  /** How far the camera has come into the dive, from 0 to 1. */
  get dive(): number {
    return this.skipped >= 0 ? Math.min(1, this.skipped / SKIP_DIVE) : this.shot.dive;
  }

  /** Starts an opening along `plan`, with `info` written over it. */
  start(plan: Plan, info: IntroInfo): void {
    this.plan = plan;
    this.time = 0;
    this.skipped = -1;
    this.diving = false;
    this.heard.clear();
    shotAt(plan, 0, this.shot);
    this.overlay.fill(info);
    // The overlay's first state is drawn before it is shown, so its bands slide in rather than appear.
    void this.overlay.el.offsetWidth;
    this.overlay.stage('show', true);
  }

  /** Skips to the eye, quickly. Does nothing in its first moment, or once it is already on its way there. */
  skip(): boolean {
    if (!this.plan || this.time < SKIP_AFTER || this.skipped >= 0 || this.shot.part === 'dive') return false;
    this.skipped = 0;
    this.overlay.stage('leaving', true);
    return true;
  }

  /** Ends it at once, with no dive: the menu has come up over it. */
  stop(): void {
    this.plan = null;
    this.overlay.hide();
  }

  /** Puts the opening at `t` seconds, for pictures. */
  seek(t: number): void {
    if (!this.plan) return;
    this.time = Math.max(0, t);
    shotAt(this.plan, this.time, this.shot);
    this.stageAt(this.time);
  }

  /**
   * Moves the opening on by `dt` and stands `camera` where it is. Returns the upright field of view the camera
   * should have, or null once the camera is in the player's eye and play can begin.
   */
  update(dt: number, camera: THREE.Camera, eye: Eye): number | null {
    const plan = this.plan;
    if (!plan) return null;
    this.time += dt;
    // The eye the dive ends in.
    this.euler.set(eye.pitch, eye.yaw, 0);
    this.eyeTurn.setFromEuler(this.euler);
    if (this.skipped >= 0) {
      // A skip dives from wherever the camera was last put.
      if (!this.diving) {
        this.diving = true;
        this.fromAt.copy(this.lastAt);
        this.fromTurn.copy(this.lastTurn);
        this.fromFov = this.lastFov;
      }
      this.skipped += dt;
      const u = Math.min(1, this.skipped / SKIP_DIVE);
      return this.toward(camera, eye, diveEase(u), u >= 1);
    }
    const shot = shotAt(plan, this.time, this.shot);
    this.stageAt(this.time);
    if (shot.part === 'sweep' || shot.part === 'line') {
      this.stand(camera, shot.eye, shot.look);
      this.lastAt.copy(camera.position);
      this.lastTurn.copy(camera.quaternion);
      this.lastFov = shot.fov;
      return shot.fov;
    }
    if (!this.diving) {
      // The dive starts from where the line-up left the camera.
      this.diving = true;
      this.stand(camera, shot.eye, shot.look);
      this.fromAt.copy(camera.position);
      this.fromTurn.copy(camera.quaternion);
      this.fromFov = shot.fov;
    }
    return this.toward(camera, eye, diveEase(shot.dive), shot.part === 'done');
  }

  /** Stands the camera at `at` looking at `look`. */
  private stand(camera: THREE.Camera, at: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }): void {
    camera.position.set(at.x, at.y, at.z);
    this.look.set(look.x, look.y, look.z);
    this.m.lookAt(camera.position, this.look, this.up);
    camera.quaternion.setFromRotationMatrix(this.m);
    camera.updateMatrixWorld();
  }

  /** `k` of the way from where the dive began to the eye; done once it is there. */
  private toward(camera: THREE.Camera, eye: Eye, k: number, done: boolean): number | null {
    camera.position.set(
      this.fromAt.x + (eye.x - this.fromAt.x) * k,
      this.fromAt.y + (eye.y - this.fromAt.y) * k,
      this.fromAt.z + (eye.z - this.fromAt.z) * k,
    );
    camera.quaternion.slerpQuaternions(this.fromTurn, this.eyeTurn, k);
    camera.updateMatrixWorld();
    if (!done) return this.fromFov + (eye.fov - this.fromFov) * k;
    this.plan = null;
    this.overlay.hide();
    this.beat('go');
    return null;
  }

  /** What the overlay shows at `t` seconds, and the beats that have come by then. */
  private stageAt(t: number): void {
    const o = this.overlay;
    o.stage('titled', t > 0.35 && t < TIMES.sweep - 0.55);
    o.stage('versus', t > TIMES.sweep + 0.1 && t < INTRO_LENGTH);
    o.stage('leaving', t > TIMES.sweep + TIMES.line - 0.2);
    if (t > 0.05) this.beat('sweep');
    if (t > TIMES.sweep + 0.1) this.beat('versus');
  }

  private beat(beat: Beat): void {
    if (this.heard.has(beat)) return;
    this.heard.add(beat);
    this.onBeat(beat);
  }
}
