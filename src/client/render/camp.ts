// Ember Run's forward camp: where the pushing team's fallen come back once their cart is halfway down the road.
//
// A banner in the team's colour on a staff, planted on the cart's road by the shrine when the camp opens, with a
// faint ring on the ground round the places they come back at. Nothing here decides anything: it draws the view.

import * as THREE from 'three';
import type { ObjectiveDef } from '../../sim/map';
import { EMBER_RUN, Road } from '../../sim/modes';
import type { ObjectiveView } from '../../sim/modes/types';
import { Batcher, chunkyBox } from './geo';
import { realMaterial } from './real';
import { Band, type GroundAt, colourOf } from './rings';

/** How tall the staff stands, how wide the banner hangs from its crossbar, and how far down it hangs. */
const STAFF = 3.9, WIDE = 1, DROP = 1.8;
/** The banner's cloth, in vertices across and down. */
const ACROSS = 6, DOWN = 9;
/** Seconds the banner takes to rise when the camp opens, and to go when it is struck. */
const RISE = 0.55, FALL = 0.4;

export class CampVisuals {
  readonly group = new THREE.Group();
  private readonly staff = new THREE.Group();
  private readonly cloth: THREE.Mesh;
  private readonly clothAt: THREE.BufferAttribute;
  private readonly clothMat: THREE.MeshStandardMaterial;
  private readonly ring = new Band(0.9, 1, 0.5);
  /** The team whose camp is drawn, or -1. It stays drawn while the banner goes. */
  private team = -1;
  /** 0 to 1: how far the banner has risen. */
  private up = 0;

  constructor(
    private readonly def: ObjectiveDef,
    private readonly ground: GroundAt,
  ) {
    this.group.name = 'camp';
    const mats = {
      beam: realMaterial({ set: 'rough_wood', size: 1, color: 0x8a7663, relief: 1.2, objectSpace: true }),
      iron: realMaterial({ set: 'rusty_metal_04', size: 0.9, color: 0x7d7872, metalness: 1, roughness: 0.85, objectSpace: true }),
      brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.9, vertexColors: true }),
    };
    const made = new Batcher(8);
    made.add('beam', new THREE.CylinderGeometry(0.05, 0.065, STAFF, 8), [0, STAFF / 2, 0], {});
    made.add('beam', new THREE.CylinderGeometry(0.035, 0.035, WIDE + 0.24, 7).rotateZ(Math.PI / 2), [0, STAFF - 0.22, 0], {});
    made.add('brass', new THREE.SphereGeometry(0.085, 10, 8), [0, STAFF + 0.06, 0], {});
    for (const sx of [-1, 1]) made.add('brass', new THREE.SphereGeometry(0.045, 8, 6), [sx * (WIDE / 2 + 0.13), STAFF - 0.22, 0], {});
    // Three iron feet it is driven in on, so that it reads as planted, not stuck in the road.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      made.add('iron', chunkyBox(0.06, 0.06, 0.55, 0.01), [Math.sin(a) * 0.2, 0.13, Math.cos(a) * 0.2], {}, [0.5, a, 0]);
    }
    this.staff.add(made.build(mats));

    const geo = new THREE.PlaneGeometry(WIDE, DROP, ACROSS - 1, DOWN - 1);
    geo.translate(0, -DROP / 2, 0);
    this.clothAt = geo.getAttribute('position') as THREE.BufferAttribute;
    this.clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide });
    this.cloth = new THREE.Mesh(geo, this.clothMat);
    this.cloth.position.set(0, STAFF - 0.26, 0.04);
    this.cloth.castShadow = true;
    this.staff.add(this.cloth);
    this.staff.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && mesh !== this.cloth) mesh.castShadow = mesh.receiveShadow = true;
    });
    this.group.add(this.staff, this.ring.mesh);
    this.group.visible = false;
  }

  /** Draws the camp as the view has it. `mine` is the player's team, `dt` the seconds since the last frame. */
  update(view: ObjectiveView, mine: number, dt: number, time: number): void {
    // A camp for a team with no road is no camp: nothing to plant a banner on.
    const camp = view.camp && this.def.tracks[view.camp.team as 0 | 1] ? view.camp : null;
    if (camp && camp.team !== this.team) this.plant(camp.team);
    this.up = camp ? Math.min(1, this.up + dt / RISE) : Math.max(0, this.up - dt / FALL);
    if (this.up <= 0) {
      this.group.visible = false;
      this.team = -1;
      return;
    }
    this.group.visible = true;
    // It springs up, a little past upright and back, and sinks away again.
    const k = camp ? 1 - Math.pow(1 - this.up, 3) * Math.cos(this.up * 5) : this.up;
    this.staff.scale.set(1, Math.max(0.001, k), 1);
    const colour = colourOf(this.team, mine);
    this.clothMat.color.copy(colour).multiplyScalar(0.55);
    this.ring.material.color.copy(colour);
    this.ring.material.opacity = (0.32 + 0.1 * Math.sin(time * 2.4)) * Math.min(1, this.up * 2);
    this.wave(time);
  }

  /** Stands the banner where a team's camp is, on the road its cart took, just behind where they come back. */
  private plant(team: number): void {
    this.team = team;
    this.up = 0;
    const road = new Road(this.def.tracks[team as 0 | 1]);
    const at = road.at(EMBER_RUN.campFrom - 1.1);
    const y = this.ground(at.pos.x, at.pos.z, at.pos.y);
    this.staff.position.set(at.pos.x, y, at.pos.z);
    // The crossbar spans the road, so that the banner is seen whole from the shrine and from down the road.
    this.staff.rotation.set(0, at.yaw, 0);
    const middle = road.at(EMBER_RUN.campFrom + EMBER_RUN.campRow);
    this.ring.lay(middle.pos.x, middle.pos.y, middle.pos.z, EMBER_RUN.campRow + EMBER_RUN.campAbreast / 2 + 0.6, this.ground);
  }

  /** The cloth stirs in the wind: a ripple running out from the crossbar, more at its free end. */
  private wave(time: number): void {
    const p = this.clothAt;
    for (let j = 0; j < DOWN; j++) {
      const down = j / (DOWN - 1);
      for (let i = 0; i < ACROSS; i++) {
        const across = i / (ACROSS - 1);
        const n = j * ACROSS + i;
        const sway = Math.sin(time * 2.3 - down * 3.2 + across * 1.4) * 0.09 * down + Math.sin(time * 4.1 + across * 5) * 0.025 * down;
        p.setZ(n, sway);
      }
    }
    p.needsUpdate = true;
    this.cloth.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
  }
}
