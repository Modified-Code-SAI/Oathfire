// What an objective mode looks like in the world: the ring that is fought over, and the Emberforge,
// the cart that carries the shrine's fire down the road.
//
// Nothing here decides anything. It reads the mode's own view of itself (`ObjectiveView`) every frame
// and draws it, in the player's colours: blue for their own team, red for the other.

import * as THREE from 'three';
import type { ObjectiveDef } from '../../sim/map';
import type { CartView, ObjectiveView } from '../../sim/modes/types';
import { Batcher, chunkyBox, coneGeo } from './geo';
import { realMaterial } from './real';
import { FOE_GLOW } from '../teamColors';

/** Where the ground is under a spot, looking from about `near`. */
export type GroundAt = (x: number, z: number, near: number) => number;

const FRIEND = new THREE.Color(0.32, 0.72, 1.6);
/** The enemy's colour, made again from the setting each time it is asked for (see teamColors.ts). */
const FOE = new THREE.Color();
const NOBODY = new THREE.Color(1.5, 1.12, 0.5);
const CONTESTED = new THREE.Color(1.9, 1.7, 1.25);

const SEGMENTS = 96;
/** The most studs of light a cart road is marked with, and how far apart the two rows of them run. */
const STUDS = 160;
const STUD_GAUGE = 1.25;
const LIFT = 0.07;

/** A flat band laid on the ground in a circle, following steps and slopes under it. */
class Band {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  private readonly position: THREE.BufferAttribute;

  /** `inner` and `outer` are shares of the ring's radius. */
  constructor(
    private readonly inner: number,
    private readonly outer: number,
    opacity: number,
  ) {
    const geo = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 2 * 3), 3);
    geo.setAttribute('position', this.position);
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      index.push(a, c, b, b, c, d);
    }
    geo.setIndex(index);
    this.material = new THREE.MeshBasicMaterial({ color: NOBODY.clone(), transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Lays the band round a spot. It starts at the north and runs clockwise as seen from above. */
  lay(x: number, y: number, z: number, radius: number, ground: GroundAt): void {
    const p = this.position;
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      const sx = Math.sin(a), sz = -Math.cos(a);
      for (const [k, share] of [[0, this.inner], [1, this.outer]] as const) {
        const px = x + sx * radius * share, pz = z + sz * radius * share;
        p.setXYZ(i * 2 + k, px, ground(px, pz, y) + LIFT, pz);
      }
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }

  /** Shows only the first `share` of the way round. */
  sweep(share: number): void {
    this.mesh.geometry.setDrawRange(0, Math.round(Math.min(1, Math.max(0, share)) * SEGMENTS) * 6);
  }
}

/** The colour a team is shown in to this player. */
const colourOf = (team: number, mine: number): THREE.Color => (team < 0 ? NOBODY : team === mine ? FRIEND : FOE.setRGB(...FOE_GLOW));

const WHEEL = 0.46;

/** The Emberforge: an iron-bound cart with the shrine's fire in a bowl on its bed. Made facing -z, feet at the origin. */
const buildCart = (): { root: THREE.Group; wheels: THREE.Object3D[]; flames: THREE.Mesh[]; pennant: THREE.Mesh; fire: THREE.Vector3 } => {
  const mats = {
    wood: realMaterial({ set: 'weathered_brown_planks', size: 1.1, color: 0xb59a7c, relief: 1.2, objectSpace: true }),
    beam: realMaterial({ set: 'rough_wood', size: 1, color: 0x8a7663, relief: 1.2, objectSpace: true }),
    iron: realMaterial({ set: 'rusty_metal_04', size: 0.9, color: 0x7d7872, metalness: 1, roughness: 0.85, objectSpace: true }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.9, vertexColors: true }),
  };
  const root = new THREE.Group();
  root.name = 'emberforge';
  root.rotation.order = 'YXZ';

  const body = new Batcher(77);
  const bed = WHEEL + 0.2;
  // The bed, its side boards and the frame under it.
  body.add('wood', chunkyBox(1.5, 0.16, 2.5, 0.03), [0, bed, 0], { vary: 0.06 });
  for (const sx of [-1, 1]) {
    body.add('wood', chunkyBox(0.09, 0.34, 2.5, 0.02), [sx * 0.71, bed + 0.24, 0], { vary: 0.08 });
    body.add('beam', chunkyBox(0.14, 0.14, 2.7, 0.02), [sx * 0.5, bed - 0.14, 0], {});
    for (const z of [-1.05, 0, 1.05]) body.add('iron', chunkyBox(0.05, 0.4, 0.09, 0.01), [sx * 0.77, bed + 0.22, z], {});
  }
  for (const sz of [-1, 1]) body.add('wood', chunkyBox(1.5, 0.3, 0.09, 0.02), [0, bed + 0.22, sz * 1.21], { vary: 0.08 });
  // The axles.
  for (const z of [-0.78, 0.78]) body.add('iron', new THREE.CylinderGeometry(0.06, 0.06, 1.86, 8).rotateZ(Math.PI / 2), [0, WHEEL, z], {});
  // The shafts it is pulled by, out in front, with a bar across to push on.
  for (const sx of [-1, 1]) body.add('beam', chunkyBox(0.1, 0.1, 1.5, 0.02), [sx * 0.5, bed - 0.06, -1.95], {}, [0.12, 0, 0]);
  body.add('beam', new THREE.CylinderGeometry(0.05, 0.05, 1.25, 8).rotateZ(Math.PI / 2), [0, bed + 0.03, -2.62], {});
  // The fire bowl on its three iron legs, ringed in brass, on a stone slab so the bed does not burn.
  const bowl = bed + 0.95;
  body.add('iron', chunkyBox(1, 0.1, 1, 0.02), [0, bed + 0.13, 0.05], { tint: 0x9c968f });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    body.add('iron', chunkyBox(0.07, 0.72, 0.07, 0.01), [Math.sin(a) * 0.36, bed + 0.5, 0.05 + Math.cos(a) * 0.36], {}, [Math.cos(a) * 0.22, 0, -Math.sin(a) * 0.22]);
  }
  body.add('iron', new THREE.CylinderGeometry(0.66, 0.34, 0.5, 18), [0, bowl, 0.05], {});
  body.add('brass', new THREE.TorusGeometry(0.66, 0.045, 8, 26).rotateX(Math.PI / 2), [0, bowl + 0.25, 0.05], {});
  // A staff at the back for the colours of whoever is pushing.
  body.add('beam', new THREE.CylinderGeometry(0.035, 0.045, 2.5, 7), [0.6, bed + 1.3, 1.12], {});
  body.add('brass', new THREE.SphereGeometry(0.07, 8, 6), [0.6, bed + 2.58, 1.12], {});
  root.add(body.build(mats));

  // Four wheels, each its own piece so that it can turn.
  const wheels: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) for (const z of [-0.78, 0.78]) {
    const made = new Batcher(5);
    made.add('iron', new THREE.TorusGeometry(WHEEL - 0.04, 0.045, 8, 22).rotateY(Math.PI / 2), [0, 0, 0], {});
    made.add('wood', new THREE.CylinderGeometry(WHEEL - 0.07, WHEEL - 0.07, 0.07, 20).rotateZ(Math.PI / 2), [0, 0, 0], { vary: 0.05 });
    for (let i = 0; i < 2; i++) made.add('beam', chunkyBox(0.1, (WHEEL - 0.06) * 2, 0.11, 0.01), [sx * 0.01, 0, 0], {}, [i * (Math.PI / 2), 0, 0]);
    made.add('iron', new THREE.CylinderGeometry(0.1, 0.1, 0.16, 10).rotateZ(Math.PI / 2), [0, 0, 0], {});
    const wheel = made.build(mats);
    wheel.position.set(sx * 0.9, WHEEL, z);
    root.add(wheel);
    wheels.push(wheel);
  }

  // The fire.
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.15, 0.25), toneMapped: false });
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.4, 0.9), toneMapped: false });
  const flames = [new THREE.Mesh(coneGeo(0.5, 1.5, 11), flameMat), new THREE.Mesh(coneGeo(0.29, 0.95, 9), coreMat)];
  flames[0]!.position.set(0, bowl + 0.75, 0.05);
  flames[1]!.position.set(0, bowl + 0.55, 0.05);
  root.add(...flames);

  // The pennant: a long triangle of cloth in the pushing team's colour.
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.5, 0, 0, -0.25, 1.15], 3));
  cloth.computeVertexNormals();
  const pennant = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }));
  pennant.position.set(0.6, bed + 2.5, 1.14);
  pennant.castShadow = true;
  root.add(pennant);

  return { root, wheels, flames, pennant, fire: new THREE.Vector3(0, bowl + 0.5, 0.05) };
};

export class ObjectiveVisuals {
  readonly group = new THREE.Group();
  /** Where the cart's fire is, for embers to rise from, while the cart is out. The effects layer reads the list each time. */
  private readonly sparks = new THREE.Vector3();
  private sparking = false;

  private readonly edge = new Band(0.955, 1, 0.9);
  private readonly inside = new Band(0, 0.955, 0.1);
  private readonly taking = new Band(0.86, 0.93, 0.95);
  private readonly beam: THREE.Mesh;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private ringAt = new THREE.Vector4(NaN, 0, 0, 0);

  private readonly cart = buildCart();
  private readonly cartAt = new THREE.Vector3();
  private cartShown = false;
  private rolled = 0;
  private pitch = 0;
  private readonly home = new Band(0.8, 1, 0.75);
  private readonly studs: THREE.InstancedMesh;
  private readonly studMat: THREE.MeshBasicMaterial;
  private studsFor = -1;
  /** Where each stud lies and how far along the road it is, from the road's start to its end. */
  private readonly studPlace: THREE.Matrix4[] = [];
  private readonly studAlong: number[] = [];
  /** The first stud still ahead of the cart, as last drawn. */
  private studFirst = -1;
  private readonly tmp = new THREE.Object3D();
  private readonly to = new THREE.Vector3();
  private readonly was = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly colour = new THREE.Color();

  constructor(
    private readonly def: ObjectiveDef,
    private readonly ground: GroundAt,
    /** The list of fires that embers rise from. The cart's is added to it while the cart is out. */
    private readonly flamePoints: THREE.Vector3[],
  ) {
    this.group.name = 'objective';
    // A soft column of light over the ring, so that it can be found from the far end of the map.
    const column = new THREE.CylinderGeometry(0.22, 0.34, 26, 16, 1, true);
    const fade = new Float32Array(column.getAttribute('position').count * 3);
    const cp = column.getAttribute('position');
    for (let i = 0; i < cp.count; i++) {
      const k = Math.pow(1 - (cp.getY(i) + 13) / 26, 1.6);
      fade.set([k, k, k], i * 3);
    }
    column.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    column.translate(0, 13, 0);
    this.beamMat = new THREE.MeshBasicMaterial({ color: NOBODY.clone(), vertexColors: true, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false });
    this.beam = new THREE.Mesh(column, this.beamMat);
    this.beam.renderOrder = 3;
    this.group.add(this.edge.mesh, this.inside.mesh, this.taking.mesh, this.beam);

    this.cart.root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial) mesh.castShadow = mesh.receiveShadow = true;
    });
    this.cart.root.visible = false;
    this.home.mesh.visible = false;
    // Studs of light along the road the cart has still to travel.
    this.studMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.studs = new THREE.InstancedMesh(new THREE.CircleGeometry(0.16, 10).rotateX(-Math.PI / 2), this.studMat, STUDS);
    this.studs.frustumCulled = false;
    this.studs.renderOrder = 2;
    this.studs.visible = false;
    this.group.add(this.cart.root, this.home.mesh, this.studs);
  }

  /** The cart is next drawn where it is, not eased there: the picture has cut to another moment. */
  snap(): void {
    this.cartShown = false;
  }

  /** Draws the mode as it stands. `mine` is the player's team, `dt` the seconds since the last frame, `time` the world's clock. */
  update(view: ObjectiveView, mine: number, dt: number, time: number): void {
    this.showRing(view, mine, time);
    this.showCart(view.cart, mine, dt, time);
  }

  private showRing(view: ObjectiveView, mine: number, time: number): void {
    const ring = view.ring;
    // In Ember Run the ring is only fought over until the shrine is lit.
    const open = ring !== null && (view.mode === 'stronghold' || view.phase === 'kindle');
    this.edge.mesh.visible = this.inside.mesh.visible = this.beam.visible = open;
    this.taking.mesh.visible = open;
    if (!ring || !open) return;
    if (this.ringAt.x !== ring.pos.x || this.ringAt.y !== ring.pos.y || this.ringAt.z !== ring.pos.z || this.ringAt.w !== ring.radius) {
      this.ringAt.set(ring.pos.x, ring.pos.y, ring.pos.z, ring.radius);
      for (const band of [this.edge, this.inside, this.taking]) band.lay(ring.pos.x, ring.pos.y, ring.pos.z, ring.radius, this.ground);
      this.beam.position.set(ring.pos.x, ring.pos.y + 3.4, ring.pos.z);
    }
    const moving = view.mode === 'stronghold' && view.phase === 'rest';
    const pulse = 0.5 + 0.5 * Math.sin(time * 6);
    // The ring itself is the colour of whoever holds it; the band inside it shows how far a taking has gone.
    const holder = view.mode === 'stronghold' ? ring.owner : -1;
    const edge = ring.contested ? this.colour.copy(CONTESTED).multiplyScalar(0.75 + 0.25 * pulse) : this.colour.copy(colourOf(holder, mine));
    this.edge.material.color.copy(edge);
    this.edge.material.opacity = moving ? 0.35 + 0.3 * pulse : 0.9;
    this.inside.material.color.copy(edge);
    this.inside.material.opacity = moving ? 0.04 : ring.contested ? 0.1 + 0.05 * pulse : holder >= 0 ? 0.14 : 0.08;
    this.beamMat.color.copy(edge);
    this.beamMat.opacity = moving ? 0.08 : 0.16;
    const taking = view.mode === 'emberRun' && ring.progress > 0;
    this.taking.mesh.visible = taking;
    if (taking) {
      this.taking.material.color.copy(colourOf(ring.leader, mine));
      this.taking.sweep(ring.progress);
    }
  }

  private showCart(cart: CartView | null, mine: number, dt: number, time: number): void {
    const { root, wheels, flames, pennant, fire } = this.cart;
    root.visible = this.home.mesh.visible = this.studs.visible = cart !== null;
    if (!cart) {
      this.cartShown = false;
      this.spark(false);
      this.studsFor = -1;
      return;
    }
    const road = this.def.tracks[cart.team as 0 | 1];
    if (this.studsFor !== cart.team) this.layRoad(cart.team, road);
    const colour = colourOf(cart.team, mine);

    // The rules move the cart sixty times a second; the eye is led after it smoothly.
    const before = this.was.copy(this.cartAt);
    if (!this.cartShown) this.cartAt.set(cart.pos.x, cart.pos.y, cart.pos.z);
    else this.cartAt.lerp(this.to.set(cart.pos.x, cart.pos.y, cart.pos.z), Math.min(1, dt * 18));
    // How far it rolled this frame along the way it faces, for the wheels and for the lie of the ground.
    const fx = -Math.sin(cart.yaw), fz = -Math.cos(cart.yaw);
    const step = this.cartShown ? (this.cartAt.x - before.x) * fx + (this.cartAt.z - before.z) * fz : 0;
    if (Math.abs(step) > 1e-4) this.rolled += step / WHEEL;
    // It lies as the rules say it does, so that whoever stands on it stands on what is drawn.
    this.pitch = this.cartShown ? this.pitch + (cart.pitch - this.pitch) * Math.min(1, dt * 18) : cart.pitch;
    this.cartShown = true;
    root.position.copy(this.cartAt);
    root.rotation.set(this.pitch, cart.yaw, 0);
    for (const wheel of wheels) wheel.rotation.x = -this.rolled;

    for (let i = 0; i < flames.length; i++) {
      const f = flames[i]!;
      const k = 1 + Math.sin(time * 11 + i * 2.1) * 0.12 + Math.sin(time * 23 + i) * 0.07;
      f.scale.set(1 + Math.sin(time * 7 + i) * 0.08, k, 1 + Math.cos(time * 9 + i) * 0.08);
      f.rotation.y = time * 1.3 + i;
    }
    (pennant.material as THREE.MeshStandardMaterial).color.copy(colour).multiplyScalar(0.55);
    pennant.rotation.y = Math.sin(time * 3.1) * 0.25 + (cart.rolling > 0 ? 0 : 0.2);
    this.sparks.copy(fire).applyMatrix4(this.matrix.compose(root.position, root.quaternion, root.scale));
    this.spark(true);

    // Studs still ahead of the cart glow in its team's colour; the ones it has passed go out.
    this.studMat.color.copy(colour).multiplyScalar(cart.blocked ? 0.45 : 0.8);
    let first = 0;
    while (first < this.studAlong.length && this.studAlong[first]! <= cart.along + 1.6) first++;
    if (first !== this.studFirst) {
      this.studFirst = first;
      for (let i = first; i < this.studPlace.length; i++) this.studs.setMatrixAt(i - first, this.studPlace[i]!);
      this.studs.count = this.studPlace.length - first;
      this.studs.instanceMatrix.needsUpdate = true;
    }
    this.home.material.color.copy(colour);
    this.home.material.opacity = 0.5 + 0.25 * Math.sin(time * 4);
  }

  /** Lays the studs along a team's road, and the ring at its end where the cart is to be brought. */
  private layRoad(team: number, road: readonly { x: number; y: number; z: number }[]): void {
    this.studsFor = team;
    this.studFirst = -1;
    this.studAlong.length = 0;
    this.studPlace.length = 0;
    this.tmp.rotation.set(0, 0, 0);
    this.tmp.scale.setScalar(1);
    let along = 0, next = 2.5;
    for (let i = 0; i + 1 < road.length; i++) {
      const a = road[i]!, b = road[i + 1]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      // Two rows, one either side of where the cart rolls, like the rails of a track.
      const flat = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const sx = (b.z - a.z) / flat, sz = -(b.x - a.x) / flat;
      for (; next < along + length && this.studPlace.length + 2 <= STUDS; next += 2.5) {
        const t = (next - along) / length;
        const y = a.y + (b.y - a.y) * t;
        for (const side of [-STUD_GAUGE, STUD_GAUGE]) {
          const x = a.x + (b.x - a.x) * t + sx * side, z = a.z + (b.z - a.z) * t + sz * side;
          this.tmp.position.set(x, this.ground(x, z, y) + LIFT, z);
          this.tmp.updateMatrix();
          this.studPlace.push(this.tmp.matrix.clone());
          this.studAlong.push(next);
        }
      }
      along += length;
    }
    const end = road[road.length - 1]!;
    this.home.lay(end.x, end.y, end.z, 1.9, this.ground);
  }

  private spark(on: boolean): void {
    if (on === this.sparking) return;
    this.sparking = on;
    const at = this.flamePoints.indexOf(this.sparks);
    if (on && at < 0) this.flamePoints.push(this.sparks);
    else if (!on && at >= 0) this.flamePoints.splice(at, 1);
  }

  dispose(): void {
    this.spark(false);
    this.group.removeFromParent();
    this.group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
  }
}
