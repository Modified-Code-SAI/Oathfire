// Signal Fires in the world: three rings on the ground, and over each a fire that burns in the colour of the
// team it burns for: in an iron cresset that hangs in the air over its ring, or, where something already
// stands in the middle of the ring to hold a fire (the shrine), in that.
//
// Nothing here decides anything: each frame it reads the fires as the mode shows them (`ObjectiveView.fires`)
// and draws them, in the player's colours.

import * as THREE from 'three';
import type { RingView } from '../../sim/modes/types';
import { SHRINE_BOWL } from '../../sim/maps/shapes';
import { Flames } from './flame';
import { bowlGeo, bowlParts, charMaterial, fuelGeo } from './braziers';
import { Batcher, chunkyBox } from './geo';
import { Band, CONTESTED, type GroundAt, colourOf, lightColumn } from './rings';
import { realMaterial } from './real';

/** How high over the ground in its ring a cresset hangs: the bottom of its bowl, above the head of anyone in the ring. */
const HOVER = 3;
/** How big the cresset is drawn, as a share of the size it is made at. */
const CRESSET_SIZE = 0.8;
/** Something standing this high in the middle of a ring is a place for its fire: the shrine's bowl. */
const STANDS = 1;
/** The flame's colour while a fire is nobody's: a dull red smoulder. */
const SMOULDER = new THREE.Color(1.5, 0.48, 0.12);
const SMOULDER_CORE = new THREE.Color(2.2, 1.1, 0.35);
/** The heart of a lit flame, toward white. */
const HEART = new THREE.Color(2.8, 2.6, 2.2);

let shared: { iron: THREE.Material; brass: THREE.Material; char: THREE.Material } | null = null;
const materials = (): { iron: THREE.Material; brass: THREE.Material; char: THREE.Material } =>
  (shared ??= {
    iron: realMaterial({ set: 'rusty_metal_04', size: 0.9, color: 0x6f6a64, metalness: 1, roughness: 0.8, objectSpace: true }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.9, vertexColors: true }),
    char: charMaterial(1),
  });

/** The cresset's bowl, as it is made: its lip, and where its coals lie (see braziers.ts). */
const CRESSET_BOWL = bowlParts(0.62, 0.26, 0.42, false);
/** The shrine's bowl (see `SHRINE_BOWL` in shapes.ts): how far down inside its lip its coals lie. */
const SHRINE_COALS = SHRINE_BOWL.height - bowlParts(SHRINE_BOWL.rim, SHRINE_BOWL.foot, SHRINE_BOWL.height).coals.y;

/** An iron cresset: a bowl, a cage of bars curving out from its rim, a ring round their tops, and a brass drop beneath. Its bowl's bottom is at the origin. */
const buildCresset = (): THREE.Group => {
  const made = new Batcher(31);
  const { lip, coals } = CRESSET_BOWL;
  made.add('iron', bowlGeo(0.62, 0.26, 0.42, 20, false), [0, 0, 0], { gradient: [0.65, 1.05] });
  made.add('brass', new THREE.TorusGeometry(lip.radius, lip.tube * 1.15, 8, 28).rotateX(Math.PI / 2), [0, lip.y, 0], {});
  made.add('char', fuelGeo(coals.radius, 3, 11), [0, coals.y, 0], {});
  made.add('brass', new THREE.TorusGeometry(0.27, 0.04, 8, 18).rotateX(Math.PI / 2), [0, 0.02, 0], {});
  const bars = 8;
  for (let i = 0; i < bars; i++) {
    const a = (i / bars) * Math.PI * 2;
    // Each bar leans outward, away from the middle.
    made.add('iron', chunkyBox(0.06, 0.95, 0.06, 0.01), [Math.sin(a) * 0.75, 0.82, Math.cos(a) * 0.75], {}, [Math.cos(a) * 0.24, 0, -Math.sin(a) * 0.24]);
    // A little curl of iron at its top.
    made.add('iron', new THREE.SphereGeometry(0.06, 6, 5), [Math.sin(a) * 0.87, 1.28, Math.cos(a) * 0.87], {});
  }
  made.add('iron', new THREE.TorusGeometry(0.87, 0.035, 6, 30).rotateX(Math.PI / 2), [0, 1.22, 0], {});
  made.add('iron', new THREE.CylinderGeometry(0.26, 0.1, 0.16, 14), [0, -0.08, 0], {});
  made.add('brass', new THREE.SphereGeometry(0.08, 8, 6), [0, -0.2, 0], {});
  const group = made.build(materials());
  group.scale.setScalar(CRESSET_SIZE);
  return group;
};

/** One fire: its ring on the ground, its column of light, and its cresset. */
class Fire {
  readonly group = new THREE.Group();
  private readonly edge = new Band(0.94, 1, 0.9);
  private readonly inside = new Band(0, 0.955, 0.1);
  private readonly burn = new Band(0.86, 0.93, 0.95);
  private readonly column = lightColumn();
  private readonly cresset = buildCresset();
  /** A ring of the fire's colour turning slowly under a hanging cresset: what holds it up. */
  private readonly halo: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;
  /** True where the fire burns in something that stands in its ring, not in a cresset. */
  private inBowl = false;
  /** Its fire, drawn about its own origin: moved and scaled to where it burns each frame. */
  private readonly flames: Flames;
  private readonly tip = new THREE.Color();
  private readonly body = new THREE.Color();
  private readonly heart = new THREE.Color();
  /** Where its embers rise from, while it is lit. */
  readonly sparks = new THREE.Vector3();
  private readonly colour = new THREE.Color();
  /** How tall the flame stands as drawn, chasing how high the fire burns. */
  private shown = 0;
  private readonly at = new THREE.Vector4(NaN, 0, 0, 0);
  private hover = 0;

  constructor(private readonly phase: number) {
    // Its coals fit inside the cresset's bowl, and inside the shrine's, which it is drawn bigger in.
    this.flames = new Flames([{ x: 0, y: 0, z: 0, width: 1.1, height: 1.9, bed: CRESSET_BOWL.coals.radius }], undefined, 17 + Math.round(phase * 10));
    this.flames.mesh.renderOrder = 4;
    this.haloMat = new THREE.MeshBasicMaterial({ color: SMOULDER.clone(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 6, 48).rotateX(Math.PI / 2), this.haloMat);
    this.halo.renderOrder = 4;
    this.cresset.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
    });
    this.group.add(this.edge.mesh, this.inside.mesh, this.burn.mesh, this.column.mesh, this.cresset, this.halo, this.flames.mesh);
  }

  /** Puts the fire where the mode has it. Only does any work when it has moved, which is never once it is laid. */
  place(fire: RingView, ground: GroundAt): void {
    const { pos, radius } = fire;
    if (this.at.x === pos.x && this.at.y === pos.y && this.at.z === pos.z && this.at.w === radius) return;
    this.at.set(pos.x, pos.y, pos.z, radius);
    for (const band of [this.edge, this.inside, this.burn]) band.lay(pos.x, pos.y, pos.z, radius, ground);
    // The shrine in the middle ring holds that fire in its own bowl; elsewhere the cresset hangs over the ring.
    const top = ground(pos.x, pos.z, pos.y + 4);
    this.inBowl = top - pos.y > STANDS;
    this.hover = this.inBowl ? top - 0.15 : pos.y + HOVER;
    this.cresset.visible = this.halo.visible = !this.inBowl;
    this.column.mesh.position.set(pos.x, pos.y + 3.4, pos.z);
  }

  /** Draws the fire as it stands this frame. */
  update(fire: RingView, mine: number, dt: number, time: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(time * 6 + this.phase);
    const owned = fire.owner >= 0;
    // The ring is the colour of whoever holds the fire; the band inside it shows how high it burns.
    const edge = fire.contested ? this.colour.copy(CONTESTED).multiplyScalar(0.75 + 0.25 * pulse) : this.colour.copy(colourOf(fire.owner, mine));
    this.edge.material.color.copy(edge);
    this.inside.material.color.copy(edge);
    this.inside.material.opacity = fire.contested ? 0.1 + 0.05 * pulse : owned ? 0.14 : 0.08;
    const lead = owned ? fire.owner : fire.leader;
    const burning = fire.progress > 0 && lead >= 0 && !(owned && fire.progress >= 1);
    this.burn.mesh.visible = burning;
    if (burning) {
      this.burn.material.color.copy(colourOf(lead, mine));
      this.burn.material.opacity = owned ? 0.6 + 0.35 * pulse : 0.95;
      this.burn.sweep(fire.progress);
    }
    this.column.material.color.copy(edge);
    this.column.material.opacity = owned ? 0.2 : 0.09;

    // The flame stands as high as the fire burns, in the colour of its team; a fire that is nobody's smoulders.
    const height = owned || lead >= 0 ? 0.3 + 0.7 * fire.progress : 0.3;
    this.shown += (height - this.shown) * Math.min(1, dt * 8);
    // A fire being lit is already in its team's colour, dimmer while it is low.
    const share = owned ? 1 : lead >= 0 ? fire.progress : 0;
    if (lead >= 0) {
      this.body.copy(colourOf(lead, mine)).multiplyScalar(0.8 + 0.65 * share);
      this.heart.copy(colourOf(lead, mine)).lerp(HEART, 0.35 + 0.4 * share);
    } else {
      this.body.copy(SMOULDER);
      this.heart.copy(SMOULDER_CORE);
    }
    this.tip.copy(this.body).multiplyScalar(0.4);
    this.flames.colours(this.tip, this.body, this.heart);

    const x = this.at.x, z = this.at.z;
    let base = this.hover;
    // Flames in the shrine's wide bowl are drawn bigger than in a cresset.
    let size = 1.3;
    if (!this.inBowl) {
      base += Math.sin(time * 1.3 + this.phase) * 0.1;
      size = CRESSET_SIZE;
      this.cresset.position.set(x, base, z);
      this.cresset.rotation.y = time * 0.35 + this.phase;
      this.halo.position.set(x, base - 0.28, z);
      this.halo.rotation.y = -time * 0.6;
      this.halo.scale.setScalar(1 + 0.05 * pulse);
      this.haloMat.color.copy(this.body);
      this.haloMat.opacity = 0.25 + 0.35 * share;
    }
    // Its coals lie on the top of the cresset's bowl, or of the shrine's; its flame stands as high as the fire burns.
    const s = this.shown;
    this.flames.mesh.position.set(x, this.inBowl ? base + 0.15 - SHRINE_COALS : base + CRESSET_BOWL.coals.y * CRESSET_SIZE, z);
    this.flames.mesh.scale.setScalar(size);
    // Even a smoulder shows a low flame over the rim.
    this.flames.size(0.6 + 0.4 * s, 0.25 + 0.75 * s);
    this.sparks.set(x, base + (0.6 + s * 0.6) * size, z);
  }

  dispose(): void {
    // The cresset's iron and brass are shared by every fire, and kept for the next match.
    this.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    this.flames.material.dispose();
    for (const m of [this.haloMat, this.edge.material, this.inside.material, this.burn.material, this.column.material]) m.dispose();
  }
}

/** All the fires of a match of Signal Fires. */
export class FireVisuals {
  readonly group = new THREE.Group();
  private fires: Fire[] = [];
  private readonly lit = new Set<Fire>();

  constructor(
    private readonly ground: GroundAt,
    /** The list of fires that embers rise from. Each lit fire's is added to it. */
    private readonly flamePoints: THREE.Vector3[],
  ) {
    this.group.name = 'signal-fires';
  }

  /** Draws `fires`, or hides everything when there are none. */
  update(fires: readonly RingView[] | null | undefined, mine: number, dt: number, time: number): void {
    this.group.visible = !!fires;
    if (!fires) {
      for (const fire of this.lit) this.spark(fire, false);
      return;
    }
    while (this.fires.length < fires.length) {
      const fire = new Fire(this.fires.length * 2.3);
      this.fires.push(fire);
      this.group.add(fire.group);
    }
    for (let i = 0; i < this.fires.length; i++) {
      const fire = this.fires[i]!;
      const view = fires[i];
      fire.group.visible = view !== undefined;
      if (!view) {
        this.spark(fire, false);
        continue;
      }
      fire.place(view, this.ground);
      fire.update(view, mine, dt, time);
      this.spark(fire, view.owner >= 0);
    }
  }

  private spark(fire: Fire, on: boolean): void {
    if (on === this.lit.has(fire)) return;
    const at = this.flamePoints.indexOf(fire.sparks);
    if (on) {
      this.lit.add(fire);
      if (at < 0) this.flamePoints.push(fire.sparks);
    } else {
      this.lit.delete(fire);
      if (at >= 0) this.flamePoints.splice(at, 1);
    }
  }

  dispose(): void {
    for (const fire of [...this.lit]) this.spark(fire, false);
    for (const fire of this.fires) fire.dispose();
    this.group.removeFromParent();
  }
}

