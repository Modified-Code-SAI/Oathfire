// The healing draughts on the match maps' side routes, as they are seen: a flask of green light over a round
// stone set in the ground, turning slowly and bobbing, with a soft glow round it that can be picked out from
// down the walk. When one is drunk the flask bursts into light and is gone, and a ring round the stone's edge
// fills as the next one comes, so anyone passing can see how long it will be.
//
// Nothing here decides anything. It reads the draughts from the world every frame, offline and online alike.

import * as THREE from 'three';
import { DRAUGHT, TICK_RATE } from '../../sim/data';
import type { V3 } from '../../sim/vec';
import type { WorldView } from '../world';
import { Batcher } from './geo';
import { realMaterial } from './real';
import { glowMap } from './viewmodel';

/** The draught itself: bright enough to read in full sun, and green like every other heal in the game. */
const LIQUID = new THREE.Color(0.55, 1.9, 0.42);
const GLOW = new THREE.Color(0.32, 0.95, 0.22);
const RING = new THREE.Color(0.5, 1.45, 0.36);
/** The flask's middle, above the ground. About a hero's hip, so it is seen over low walls and the grass. */
const FLOAT = 0.95;
const BOB = 0.05;
const SPIN = 0.9;
const RING_IN = 0.37;
const RING_OUT = 0.45;
const RING_SEGMENTS = 48;
/** How long a new draught takes to swell into being, and a drunk one's burst to fade, in seconds. */
const SWELL = 0.35;
const BURST = 0.45;

/** A flat band round the stone's edge that can be shown part of the way round, starting at the north. */
const ringGeo = (): THREE.BufferGeometry => {
  const geo = new THREE.BufferGeometry();
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= RING_SEGMENTS; i++) {
    const a = (i / RING_SEGMENTS) * Math.PI * 2;
    const sx = Math.sin(a), sz = -Math.cos(a);
    position.push(sx * RING_IN, 0, sz * RING_IN, sx * RING_OUT, 0, sz * RING_OUT);
    if (i < RING_SEGMENTS) {
      const k = i * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  return geo;
};

/** The flask, made upright with its middle at the origin: a round body, a neck and a stopper. */
const flaskParts = () => {
  const glass = new THREE.SphereGeometry(0.17, 18, 12);
  const neck = new THREE.CylinderGeometry(0.05, 0.065, 0.15, 12).translate(0, 0.2, 0);
  const lip = new THREE.TorusGeometry(0.056, 0.016, 6, 14).rotateX(Math.PI / 2).translate(0, 0.275, 0);
  const stopper = new THREE.CylinderGeometry(0.045, 0.038, 0.09, 10).translate(0, 0.31, 0);
  // The draught fills the body to just below its shoulder.
  const liquid = new THREE.SphereGeometry(0.145, 16, 10, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.72);
  return { glass, neck, lip, stopper, liquid };
};

interface Shown {
  readonly root: THREE.Group;
  readonly flask: THREE.Group;
  readonly halo: THREE.Sprite;
  readonly haloMat: THREE.SpriteMaterial;
  readonly ring: THREE.Mesh;
  readonly ringMat: THREE.MeshBasicMaterial;
  readonly phase: number;
  /** Whether it was standing last frame, and since when (world clock) it has been standing or gone. */
  standing: boolean;
  since: number;
}

export class DraughtVisuals {
  readonly group = new THREE.Group();
  private readonly shown = new Map<number, Shown>();
  private readonly owned: { dispose(): void }[] = [];

  constructor(spots: readonly V3[]) {
    this.group.name = 'draughts';
    if (spots.length === 0) return;

    // The stones they stand over: set flush in the ground, with a brass ring let into each.
    const stone = realMaterial({ set: 'sandstone_blocks_05', size: 1.1, color: 0xeee2cc, relief: 1.3 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.38, metalness: 0.9, vertexColors: true });
    const stones = new Batcher(41);
    for (const s of spots) {
      stones.add('stone', new THREE.CylinderGeometry(0.5, 0.56, 0.14, 20), [s.x, s.y + 0.03, s.z], { vary: 0.06, gradient: [0.8, 1.05] });
      stones.add('brass', new THREE.TorusGeometry(0.47, 0.022, 6, 32).rotateX(Math.PI / 2), [s.x, s.y + 0.1, s.z], {});
    }
    const base = stones.build({ stone, brass }, { receiveShadow: true });
    this.group.add(base);

    const parts = flaskParts();
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xd9f2e2, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.34, depthWrite: false });
    const corkMat = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9, metalness: 0 });
    const liquidMat = new THREE.MeshBasicMaterial({ color: LIQUID, toneMapped: false });
    this.owned.push(stone, brass, glassMat, corkMat, liquidMat, ...Object.values(parts));
    base.traverse((n) => (n as THREE.Mesh).isMesh && this.owned.push((n as THREE.Mesh).geometry));

    spots.forEach((s, i) => {
      const root = new THREE.Group();
      root.position.set(s.x, s.y, s.z);
      const flask = new THREE.Group();
      flask.position.y = FLOAT;
      // The draught is drawn first, then the glass over it.
      const liquid = new THREE.Mesh(parts.liquid, liquidMat);
      const glass = new THREE.Mesh(parts.glass, glassMat);
      glass.renderOrder = 1;
      flask.add(liquid, glass, new THREE.Mesh(parts.neck, glassMat), new THREE.Mesh(parts.lip, glassMat), new THREE.Mesh(parts.stopper, corkMat));
      flask.rotation.z = 0.12;
      const haloMat = new THREE.SpriteMaterial({ map: glowMap(), color: GLOW.clone(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
      const halo = new THREE.Sprite(haloMat);
      halo.position.y = FLOAT;
      halo.scale.setScalar(1.1);
      halo.renderOrder = 3;
      // A flat ring of one colour: drawn in one go, not far faces and then near (see `Effects.flatMat`).
      const ringMat = new THREE.MeshBasicMaterial({ color: RING, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      // Each its own, since each shows its own share of the way round.
      const ring = ringGeo();
      const band = new THREE.Mesh(ring, ringMat);
      band.position.y = 0.105;
      band.renderOrder = 2;
      band.visible = false;
      root.add(flask, halo, band);
      this.group.add(root);
      this.owned.push(haloMat, ringMat, ring);
      this.shown.set(i + 1, { root, flask, halo, haloMat, ring: band, ringMat, phase: i * 1.7, standing: true, since: -Infinity });
    });
  }

  /** Draws the draughts as the world has them. `time` is the world's clock in seconds. */
  update(world: WorldView, time: number): void {
    for (const d of world.draughts) {
      const s = this.shown.get(d.id);
      if (!s) continue;
      const standing = d.back <= world.tick;
      if (standing !== s.standing) {
        s.standing = standing;
        s.since = time;
      }
      const age = time - s.since;
      if (standing) {
        // Swells into being, then bobs and turns, its glow breathing.
        const swell = Math.min(1, age / SWELL);
        const grow = 1 - (1 - swell) * (1 - swell);
        s.flask.visible = true;
        s.flask.scale.setScalar(0.2 + 0.8 * grow);
        s.flask.position.y = FLOAT + Math.sin(time * 1.7 + s.phase) * BOB;
        s.flask.rotation.y = time * SPIN + s.phase;
        s.halo.position.y = s.flask.position.y;
        const breath = 0.82 + 0.18 * Math.sin(time * 2.3 + s.phase);
        s.halo.scale.setScalar((1.05 + 0.5 * (1 - swell)) * breath);
        s.haloMat.opacity = 0.75 * breath;
        s.halo.visible = true;
        s.ring.visible = false;
      } else {
        // Drunk: a burst of light where it was, and the ring filling as the next one comes.
        s.flask.visible = false;
        const burst = age / BURST;
        s.halo.visible = burst < 1;
        if (burst < 1) {
          s.halo.scale.setScalar(1.2 + 1.6 * burst);
          s.haloMat.opacity = 1.1 * (1 - burst) * (1 - burst);
        }
        const left = Math.max(0, d.back - world.tick) / (DRAUGHT.back * TICK_RATE);
        const filled = Math.min(1, Math.max(0, 1 - left));
        s.ring.visible = true;
        s.ring.geometry.setDrawRange(0, Math.round(filled * RING_SEGMENTS) * 6);
        s.ringMat.opacity = 0.45 + 0.4 * filled;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const thing of this.owned) thing.dispose();
    this.owned.length = 0;
    this.shown.clear();
  }
}
