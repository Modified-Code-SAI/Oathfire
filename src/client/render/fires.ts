// Signal Fires in the world: three rings on the ground, and over each a fire that burns in the colour of the
// team it burns for: in an iron cresset that hangs in the air over its ring, or, where something already
// stands in the middle of the ring to hold a fire (the shrine), in that.
//
// Nothing here decides anything: each frame it reads the fires as the mode shows them (`ObjectiveView.fires`)
// and draws them, in the player's colours.

import * as THREE from 'three';
import type { RingView } from '../../sim/modes/types';
import { Batcher, chunkyBox, coneGeo } from './geo';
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

let shared: { iron: THREE.Material; brass: THREE.Material } | null = null;
const materials = (): { iron: THREE.Material; brass: THREE.Material } =>
  (shared ??= {
    iron: realMaterial({ set: 'rusty_metal_04', size: 0.9, color: 0x6f6a64, metalness: 1, roughness: 0.8, objectSpace: true }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.9, vertexColors: true }),
  });

/** An iron cresset: a bowl, a cage of bars curving out from its rim, a ring round their tops, and a brass drop beneath. Its bowl's bottom is at the origin. */
const buildCresset = (): THREE.Group => {
  const made = new Batcher(31);
  made.add('iron', new THREE.CylinderGeometry(0.62, 0.26, 0.42, 18), [0, 0.21, 0], {});
  made.add('brass', new THREE.TorusGeometry(0.62, 0.05, 8, 28).rotateX(Math.PI / 2), [0, 0.42, 0], {});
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
  private readonly edge = new Band(0.955, 1, 0.9);
  private readonly inside = new Band(0, 0.955, 0.1);
  private readonly burn = new Band(0.86, 0.93, 0.95);
  private readonly column = lightColumn();
  private readonly cresset = buildCresset();
  /** A ring of the fire's colour turning slowly under a hanging cresset: what holds it up. */
  private readonly halo: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;
  /** True where the fire burns in something that stands in its ring, not in a cresset. */
  private inBowl = false;
  private readonly flames: THREE.Mesh[];
  private readonly flameMats: THREE.MeshBasicMaterial[];
  /** Where its embers rise from, while it is lit. */
  readonly sparks = new THREE.Vector3();
  private readonly colour = new THREE.Color();
  /** How tall the flame stands as drawn, chasing how high the fire burns. */
  private shown = 0;
  private readonly at = new THREE.Vector4(NaN, 0, 0, 0);
  private hover = 0;

  constructor(private readonly phase: number) {
    this.flameMats = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: SMOULDER.clone(), toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false }));
    this.flames = [
      new THREE.Mesh(coneGeo(0.46, 1.7, 12), this.flameMats[0]),
      new THREE.Mesh(coneGeo(0.32, 1.05, 10), this.flameMats[1]),
      new THREE.Mesh(coneGeo(0.24, 0.9, 8), this.flameMats[2]),
    ];
    for (const f of this.flames) f.renderOrder = 4;
    this.haloMat = new THREE.MeshBasicMaterial({ color: SMOULDER.clone(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 6, 48).rotateX(Math.PI / 2), this.haloMat);
    this.halo.renderOrder = 4;
    this.cresset.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
    });
    this.group.add(this.edge.mesh, this.inside.mesh, this.burn.mesh, this.column.mesh, this.cresset, this.halo, ...this.flames);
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
      this.flameMats[0]!.color.copy(colourOf(lead, mine)).multiplyScalar(0.8 + 0.65 * share);
      this.flameMats[1]!.color.copy(colourOf(lead, mine)).lerp(HEART, 0.35 + 0.4 * share);
    } else {
      this.flameMats[0]!.color.copy(SMOULDER);
      this.flameMats[1]!.color.copy(SMOULDER_CORE);
    }
    this.flameMats[2]!.color.copy(this.flameMats[0]!.color).lerp(HEART, 0.25);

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
      this.haloMat.color.copy(this.flameMats[0]!.color);
      this.haloMat.opacity = 0.25 + 0.35 * share;
    }
    const s = this.shown;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i]!;
      const flicker = 1 + Math.sin(time * 11 + i * 2.1 + this.phase) * 0.12 + Math.sin(time * 23 + i) * 0.07;
      const tall = [1.7, 1.05, 0.9][i]!;
      const k = s * flicker * size;
      const wide = (0.55 + 0.45 * s) * size;
      f.scale.set(wide + Math.sin(time * 7 + i) * 0.06, k, wide + Math.cos(time * 9 + i) * 0.06);
      // A cone's middle is half its height up: each stands on the bowl's bed.
      const off = (i === 2 ? 0.22 : 0) * size;
      f.position.set(x + Math.sin(time * 2 + i) * off, base + 0.28 * size + (tall * k) / 2, z + Math.cos(time * 2 + i) * off);
      f.rotation.y = time * 1.3 + i;
    }
    this.sparks.set(x, base + (0.6 + s * 0.6) * size, z);
  }

  dispose(): void {
    // The cresset's iron and brass are shared by every fire, and kept for the next match.
    this.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    for (const m of [...this.flameMats, this.haloMat, this.edge.material, this.inside.material, this.burn.material, this.column.material]) m.dispose();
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

