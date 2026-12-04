// Straw training dummies. Each one leans away from a hit, flashes, ices over
// when rooted, bursts into straw when defeated and pops back in on return.
// Enemies always carry a red outline, as the art rules require.
//
// The friendly dummies, there to be healed, carry the friends' blue outline instead, wear a blue sash over
// the target on their chest and a bandage round their head, and the one under fire has arrows in it.
//
// Beside the hero models they are the modelled dummies that came with the world props
// (assets/props/dummy.glb and dummy_tough.glb): a post that stands still and a body that rocks on it.
// In the painted looks they are the storybook doll, built here.

import * as THREE from 'three';
import type { WorldView } from '../world';
import type { FriendlyDummy } from '../../sim/map';
import type { Unit } from '../../sim/types';
import { Batcher, blobGeo, chunkyBox, coneGeo, cylinderGeo, flat } from './geo';
import { loadFile } from './heroModel';
import { crystalGeo, iceMaterial } from './ice';
import { paintMaterial } from './paint';
import { realMaterial } from './real';

const OUTLINE_VERT = /* glsl */ `
uniform float thickness;
void main() {
  vec3 p = position + normalize(normal) * thickness;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;
const OUTLINE_FRAG = /* glsl */ `
uniform vec3 tint;
void main() { gl_FragColor = vec4(tint, 1.0); }
`;

/** Any material that can flash when hit. */
type Glowing = THREE.MeshToonMaterial | THREE.MeshStandardMaterial;

/** The lines round a dummy: a foe's red, or a friend's blue, each bright enough to glow. */
const FOE_LINE = new THREE.Color(1.15, 0.1, 0.06);
const FRIEND_LINE = new THREE.Color(0.22, 0.8, 1.7);
/** The storybook doll's bolder lines. */
const FOE_LINE_PAINTED = new THREE.Color(1.9, 0.16, 0.1);
const FRIEND_LINE_PAINTED = new THREE.Color(0.35, 1.25, 2.6);

const outlineMaterial = (thickness: number, tint: THREE.Color): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  vertexShader: OUTLINE_VERT,
  fragmentShader: OUTLINE_FRAG,
  side: THREE.BackSide,
  uniforms: { thickness: { value: thickness }, tint: { value: tint } },
  toneMapped: false,
});

interface DummyView {
  unit: Unit;
  root: THREE.Group;
  /** The part that leans when hit. */
  body: THREE.Object3D;
  ice: THREE.Group;
  materials: Glowing[];
  /** The body's size when it is whole. */
  base: number;
  /** -1 where the body was made facing the other way from its root, so that it still leans away from a hit. */
  turn: number;
  lean: THREE.Vector2;
  leanVel: THREE.Vector2;
  flash: number;
  frost: number;
  /** Whether the hold on it is ice. Roots, ribs and light hold without frosting it. */
  icy: boolean;
  /** 0 when gone, 1 when fully present. */
  presence: number;
  popTime: number;
  /** Health and shield last frame, for a friend under fire to flinch as each blow takes some off. */
  whole: number;
  /** A soft glow, 1 the moment a heal or a shield reaches a friend, fading. */
  mend: number;
}

/** Where a friend's sash, bandage and arrows go: in metres from its feet, the dummy facing down its -Z. */
interface FriendFit {
  headY: number;
  /** The head's height from its middle; across, it is `wide` times that. */
  headR: number;
  chestY: number;
  /** The height of the middle of the target painted on the chest. */
  markY: number;
  /** Half the chest's width and half its depth. */
  chestX: number;
  chestZ: number;
  /** How much wider than round the head is, as the modelled dummy is widened. */
  wide: number;
}

/**
 * What a friendly dummy wears, made to sit on it: a sash in the friends' blue from shoulder to hip, a patch of
 * the same over the target on its chest, a bandage round its head, and for the one under fire three arrows.
 */
const dressFriend = (kind: FriendlyDummy, fit: FriendFit, real: boolean): THREE.Group => {
  const mats: Record<string, Glowing> = real
    ? {
      sash: realMaterial({ set: 'hessian_380', size: 0.3, color: 0x3f86d8, objectSpace: true }),
      linen: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
      wood: realMaterial({ set: 'rough_wood', size: 0.6, color: 0xc49a6c, objectSpace: true }),
      feather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
    }
    : {
      sash: paintMaterial({ paint: 'cloth', scale: 1.5, objectSpace: true }),
      linen: paintMaterial({ paint: 'cloth', scale: 1.5, objectSpace: true }),
      wood: paintMaterial({ paint: 'wood', scale: 1.1, objectSpace: true }),
      feather: paintMaterial({ paint: 'cloth', scale: 1.5, objectSpace: true }),
    };
  const b = new Batcher(9);
  const BLUE = { tint: real ? 0xffffff : 0x3f86d8 };
  const WHITE = { tint: 0xf4ecdc };
  // The sash: a band round the chest from the right shoulder to the left hip, flattened against it.
  const sash = new THREE.TorusGeometry(1, 0.07, 6, 40).rotateX(Math.PI / 2);
  b.add('sash', sash, [0, fit.chestY + 0.02, 0], BLUE, [0, 0, 0.62], [fit.chestX * 1.04, 1, fit.chestZ * 1.1]);
  // A round patch over the target, with a pale cross stitched on it.
  const front = -fit.chestZ * 1.02 - 0.03;
  b.add('sash', flat(new THREE.CylinderGeometry(0.17, 0.17, 0.035, 22).rotateX(Math.PI / 2)), [0, fit.markY, front], BLUE);
  b.add('linen', chunkyBox(0.2, 0.06, 0.03, 0.01), [0, fit.markY, front - 0.022], WHITE);
  b.add('linen', chunkyBox(0.06, 0.2, 0.03, 0.01), [0, fit.markY, front - 0.022], WHITE);
  // A bandage round the head, a little askew, with its loose ends hanging at the side.
  const round = fit.headR * fit.wide * 1.05;
  const band = new THREE.TorusGeometry(1, 0.1, 6, 36).rotateX(Math.PI / 2);
  b.add('linen', band, [0, fit.headY + fit.headR * 0.12, 0], WHITE, [0.08, 0, -0.2], [round, 0.32, round]);
  for (const [dz, r] of [[0.03, 0.3], [-0.03, 0.65]] as const) {
    b.add('linen', chunkyBox(0.06, 0.18, 0.02, 0.008), [round * 0.97, fit.headY - fit.headR * 0.05 - 0.07, dz], WHITE, [0, 0, r]);
  }
  if (kind === 'struck') {
    // Arrows that have found it, in the chest, the shoulder and the head, each sticking out the way it came.
    const arrow = (at: [number, number, number], out: [number, number, number]): void => {
      const way = new THREE.Vector3(...out).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), way);
      const p = (d: number): [number, number, number] => [at[0] + way.x * d, at[1] + way.y * d, at[2] + way.z * d];
      b.add('wood', flat(new THREE.CylinderGeometry(0.014, 0.014, 0.52, 6).rotateX(Math.PI / 2)), p(0.2), {}, q);
      for (const turn of [0, Math.PI / 2]) {
        const vane = new THREE.PlaneGeometry(0.06, 0.14).rotateX(Math.PI / 2).rotateZ(turn);
        b.add('feather', vane, p(0.4), { tint: 0xf2ece0 }, q);
      }
    };
    arrow([fit.chestX * 0.35, fit.chestY + 0.1, -fit.chestZ * 0.9], [0.35, 0.15, -1]);
    arrow([-fit.chestX * 0.75, fit.chestY + 0.2, -fit.chestZ * 0.5], [-0.6, 0.3, -0.8]);
    arrow([fit.headR * fit.wide * 0.45, fit.headY + fit.headR * 0.3, -fit.headR * fit.wide * 0.8], [0.4, 0.35, -0.85]);
  }
  const group = b.build(mats);
  group.name = 'friend';
  return group;
};

/**
 * Puts a friend's dress on the part of it that rocks, so that it leans with it. It is made in the stand's own
 * metres and moved across with the transforms between, whatever size the model was made at.
 */
const dressOn = (root: THREE.Group, body: THREE.Object3D, dress: THREE.Group): void => {
  const yaw = root.rotation.y;
  root.rotation.y = 0;
  root.position.set(0, 0, 0);
  root.add(dress);
  root.updateMatrixWorld(true);
  body.attach(dress);
  root.rotation.y = yaw;
  root.updateMatrixWorld(true);
};

/** Measures the modelled dummy's rocking part, standing at its feet, to fit a friend's dress to it. */
const fitOf = (root: THREE.Group, body: THREE.Object3D): FriendFit => {
  const yaw = root.rotation.y;
  root.rotation.y = 0;
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  body.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && mesh.name !== 'outline') box.expandByObject(mesh, true);
  });
  root.rotation.y = yaw;
  root.updateMatrixWorld(true);
  const tall = box.max.y - box.min.y;
  // The sack is a small round head over a round body like a barrel, with arms out to its sides, so its depth
  // is the barrel's and its width the arms'.
  const chestZ = (box.max.z - box.min.z) / 2;
  return {
    headY: box.max.y - tall * 0.15,
    headR: tall * 0.15,
    chestY: box.min.y + tall * 0.38,
    markY: box.min.y + tall * 0.36,
    chestX: chestZ * 1.1,
    chestZ,
    wide: GIRTH,
  };
};

/** The painted doll's measurements (`buildDummy`). */
const DOLL_FIT: FriendFit = { headY: 1.74, headR: 0.25, chestY: 1.14, markY: 1.16, chestX: 0.38, chestZ: 0.31, wide: 1 };

/** The crystals that close around a rooted dummy's foot: the same crystal the Frost Ring grows. */
const buildIce = (): THREE.Group => {
  const ice = new THREE.Group();
  const iceMat = iceMaterial();
  const crystal = crystalGeo();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const shard = new THREE.Mesh(crystal, iceMat);
    const wide = 0.85 + (i % 3) * 0.22;
    shard.position.set(Math.cos(a) * 0.46, -0.03, Math.sin(a) * 0.46);
    shard.rotation.set(Math.sin(a) * 0.3, a, -Math.cos(a) * 0.3);
    shard.scale.set(wide, 0.7 + (i % 4) * 0.22, wide);
    shard.castShadow = true;
    ice.add(shard);
  }
  ice.visible = false;
  return ice;
};

/**
 * How much wider than it was made a modelled dummy stands. Its sack was made slim, and the rules count a
 * hit a good way out from the post: widened, what looks like a hit is one.
 */
const GIRTH = 1.3;
/** How high the trolley under a dummy on a rail carries it, in metres. */
const TROLLEY = 0.2;

/**
 * A modelled dummy, in the parts that are ready at once: the trolley of one that rides a rail, and the
 * ice. `alongX` says the rail runs past the dummy's shoulders and not out in front of it, which is the way
 * the trolley's wheels must roll.
 */
const buildStand = (onRail: boolean, alongX: boolean): { root: THREE.Group; ice: THREE.Group; materials: Glowing[] } => {
  const root = new THREE.Group();
  const ice = buildIce();
  root.add(ice);
  if (!onRail) return { root, ice, materials: [] };
  const mats: Record<string, Glowing> = {
    wood: realMaterial({ set: 'rough_wood', size: 0.9, color: 0xa39280, objectSpace: true }),
    metal: realMaterial({ set: 'rusty_metal_04', size: 0.8, color: 0x8f8c86, metalness: 1, roughness: 0.8, objectSpace: true }),
  };
  const trolley = new Batcher(5);
  // A flat bed that the dummy's cross foot is let into, on four small iron wheels.
  trolley.add('wood', chunkyBox(1.34, 0.13, 1.34, 0.03), [0, TROLLEY - 0.065, 0], { vary: 0.05 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const wheel = new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12);
    trolley.add('metal', alongX ? wheel.rotateX(Math.PI / 2) : wheel.rotateZ(Math.PI / 2), [sx * (alongX ? 0.45 : 0.36), 0.1, sz * (alongX ? 0.36 : 0.45)], {});
  }
  root.add(trolley.build(mats));
  return { root, ice, materials: Object.values(mats) };
};

/**
 * Stands a modelled dummy on its root once its file has arrived, sized to the space the rules give it.
 * Returns the part that rocks and the materials that flash.
 */
const standModel = (root: THREE.Group, file: THREE.Group, height: number, onRail: boolean, line = FOE_LINE): { body: THREE.Object3D; materials: Glowing[] } => {
  const model = file.clone();
  const post = model.getObjectByName('post');
  const body = model.getObjectByName('body');
  if (!post || !body) throw new Error('a training dummy is missing its post or its body');
  const made = (post.userData as { height?: number }).height ?? 1.87;
  const lift = onRail ? TROLLEY : 0;
  // Each dummy flashes on its own, so each has its own copy of the one material. The picture is shared.
  let mat: THREE.MeshStandardMaterial | null = null;
  const outline = line;
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mat ??= (mesh.material as THREE.MeshStandardMaterial).clone();
    mesh.material = mat;
    mesh.castShadow = mesh.receiveShadow = true;
    // Widened about the post. Done on the mesh and not on the part that rocks, so a lean does not skew it.
    mesh.scale.x *= GIRTH;
    mesh.scale.z *= GIRTH;
    mesh.position.x *= GIRTH;
    mesh.position.z *= GIRTH;
  });
  // The outline is a shell of the body, pushed outward and drawn inside-out: a fine red line round it.
  for (const mesh of [...body.children] as THREE.Mesh[]) {
    if (!mesh.isMesh) continue;
    const shell = new THREE.Mesh(mesh.geometry, outlineMaterial(0.006 / mesh.scale.y, outline));
    shell.name = 'outline';
    mesh.add(shell);
  }
  // The model's chest faces its +Z; the rules' dummy faces its -Z.
  const turned = new THREE.Group();
  turned.rotation.y = Math.PI;
  turned.position.y = lift;
  turned.scale.setScalar((height - lift) / made);
  turned.add(model);
  root.add(turned);
  return { body, materials: mat ? [mat] : [] };
};

/**
 * The painted storybook doll, or with `real` the same doll in photographed sacking, timber and straw. The
 * modelled dummies have taken the real one's place; it is kept for the day a file fails to arrive.
 */
const buildDummy = (tough: boolean, onRail: boolean, real: boolean, friend = false): { root: THREE.Group; body: THREE.Group; ice: THREE.Group; materials: Glowing[] } => {
  const mats: Record<string, Glowing> = real
    ? {
      wood: realMaterial({ set: 'rough_wood', size: 0.9, color: 0xa39280, objectSpace: true }),
      burlap: realMaterial({ set: 'hessian_380', size: 0.42, color: 0xcdbd9f, relief: 1.6, objectSpace: true }),
      hay: realMaterial({ set: 'thatch_roof_angled', size: 0.5, objectSpace: true }),
      cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
      metal: realMaterial({ set: 'rusty_metal_04', size: 0.8, color: 0x8f8c86, metalness: 1, roughness: 0.8, objectSpace: true }),
    }
    : {
      wood: paintMaterial({ paint: 'wood', scale: 1.1, objectSpace: true }),
      burlap: paintMaterial({ paint: 'burlap', scale: 1.4, objectSpace: true }),
      hay: paintMaterial({ paint: 'hay', scale: 1.8, objectSpace: true }),
      cloth: paintMaterial({ paint: 'cloth', scale: 1.5, objectSpace: true }),
      metal: paintMaterial({ paint: 'metal', scale: 1.5, objectSpace: true }),
    };
  /** A lump of sack: faceted for the painted doll, smooth for the real one. */
  const sack = (radius: number, seed: number): THREE.BufferGeometry => (real ? new THREE.SphereGeometry(radius, 22, 16) : blobGeo(radius, 2, 0.07, seed));
  const stand = new Batcher(5);
  const b = new Batcher(6);
  const DARK = { tint: 0x8a7468 };

  // The stand stays put; everything on the pole leans.
  if (onRail) {
    stand.add('wood', chunkyBox(0.95, 0.16, 0.7, 0.04), [0, 0.2, 0], { vary: 0.05 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      stand.add('wood', flat(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 10).rotateZ(Math.PI / 2)), [sx * 0.36, 0.13, sz * 0.36], DARK);
    }
  } else {
    stand.add('wood', chunkyBox(1.0, 0.1, 0.16, 0.03), [0, 0.05, 0], DARK);
    stand.add('wood', chunkyBox(0.16, 0.1, 1.0, 0.03), [0, 0.05, 0], DARK);
  }

  b.add('wood', cylinderGeo(0.06, 0.075, 1.25, 8), [0, 0.7, 0], DARK);
  b.add('wood', flat(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 8).rotateZ(Math.PI / 2)), [0, 1.42, 0], DARK);
  // Sack body and head.
  b.add('burlap', sack(0.37, 11), [0, 1.14, 0], { gradient: [0.8, 1.08] }, undefined, [1, 1.28, 0.82]);
  b.add('burlap', sack(0.25, 12), [0, 1.74, 0], { gradient: [0.86, 1.1] }, undefined, [1, 0.95, 0.95]);
  b.add('wood', flat(new THREE.TorusGeometry(0.2, 0.025, 6, 14).rotateX(Math.PI / 2)), [0, 1.53, 0], { tint: 0x6b4a3a });
  b.add('wood', flat(new THREE.TorusGeometry(0.33, 0.025, 6, 16).rotateX(Math.PI / 2)), [0, 0.86, 0], { tint: 0x6b4a3a }, undefined, [1, 1, 0.82]);
  // Straw hands and a straw fringe under the sack.
  for (const sx of [-1, 1]) {
    b.add('hay', flat(new THREE.ConeGeometry(0.13, 0.34, 7).rotateZ(sx * Math.PI / 2)), [sx * 0.86, 1.42, 0], { gradient: [0.9, 1.1] });
    b.add('burlap', chunkyBox(0.34, 0.16, 0.16, 0.05), [sx * 0.52, 1.42, 0], { gradient: [0.85, 1.05] });
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    b.add('hay', coneGeo(0.07, 0.3, 5), [Math.cos(a) * 0.2, 0.62, Math.sin(a) * 0.16], {}, [Math.PI + Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5]);
  }
  // A face stitched on the front of the painted doll. The dummy faces down its own -Z.
  if (!real) {
    const eye = (x: number): void => {
      for (const r of [-0.7, 0.7]) b.add('wood', chunkyBox(0.1, 0.022, 0.02, 0.008), [x, 1.78, -0.232], { tint: 0x3a2a2a }, [0, 0, r]);
    };
    eye(-0.09);
    eye(0.09);
    b.add('wood', chunkyBox(0.16, 0.02, 0.02, 0.008), [0, 1.66, -0.228], { tint: 0x3a2a2a });
    for (const x of [-0.05, 0, 0.05]) b.add('wood', chunkyBox(0.016, 0.06, 0.02, 0.006), [x, 1.66, -0.229], { tint: 0x3a2a2a });
  }
  // A painted target on the chest.
  const disc = (r: number, z: number, tint: number): void => {
    b.add('cloth', flat(new THREE.CylinderGeometry(r, r, 0.03, 20).rotateX(Math.PI / 2)), [0, 1.16, z], { tint });
  };
  const pale = real ? 0xd6ccb6 : 0xf4ead8, red = real ? 0x8f2a1c : 0xd9412c;
  disc(0.27, -0.3, pale);
  disc(0.19, -0.312, red);
  disc(0.11, -0.324, pale);
  disc(0.05, -0.336, red);

  if (tough) {
    // A dented pot helmet and a round shield mark the tough one.
    b.add('metal', flat(new THREE.SphereGeometry(0.28, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2)), [0, 1.8, 0], { tint: 0xb9c0d6 });
    b.add('metal', flat(new THREE.TorusGeometry(0.28, 0.03, 6, 16).rotateX(Math.PI / 2)), [0, 1.8, 0], { tint: 0x8d93a8 });
    b.add('metal', coneGeo(0.05, 0.16, 6), [0, 2.12, 0], { tint: 0xe9c468 });
    b.add('wood', flat(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 16).rotateZ(Math.PI / 2)), [-0.82, 1.3, -0.05], { tint: 0xd8b98c });
    b.add('metal', flat(new THREE.TorusGeometry(0.36, 0.035, 6, 18).rotateY(Math.PI / 2)), [-0.82, 1.3, -0.05], { tint: 0x8d93a8 });
    b.add('metal', blobGeo(0.09, 1, 0.03, 4), [-0.87, 1.3, -0.05], { tint: 0xe9c468 });
  } else if (real) {
    // The sack's mouth, gathered and tied, with straw poking out of it.
    b.add('burlap', new THREE.CylinderGeometry(0.05, 0.12, 0.14, 12), [0, 2.0, 0], {});
    b.add('wood', new THREE.TorusGeometry(0.075, 0.016, 6, 14).rotateX(Math.PI / 2), [0, 1.99, 0], { tint: 0x6b4a3a });
    b.add('hay', new THREE.ConeGeometry(0.1, 0.2, 9).rotateX(Math.PI), [0, 2.14, 0], {});
  } else {
    b.add('hay', flat(new THREE.ConeGeometry(0.34, 0.3, 12)), [0, 2.0, 0], { gradient: [0.85, 1.1] });
    b.add('hay', flat(new THREE.CylinderGeometry(0.44, 0.46, 0.03, 14)), [0, 1.87, 0], { gradient: [0.9, 1.05] });
  }

  const root = new THREE.Group();
  const standGroup = stand.build(mats);
  const body = b.build(mats);
  // The outline is one shell made of every body part, pushed outward and drawn inside-out.
  // A fine line on the real dummy; the bold storybook line on the painted one.
  const outlineMat = real ? outlineMaterial(0.006, friend ? FRIEND_LINE : FOE_LINE) : outlineMaterial(0.026, friend ? FRIEND_LINE_PAINTED : FOE_LINE_PAINTED);
  for (const mesh of [...body.children] as THREE.Mesh[]) {
    const shell = new THREE.Mesh(mesh.geometry, outlineMat);
    shell.name = 'outline';
    body.add(shell);
  }

  const ice = buildIce();
  root.add(standGroup, body, ice);
  if (tough) body.scale.setScalar(1.22);
  return { root, body, ice, materials: Object.values(mats) };
};

export class DummyVisuals {
  private readonly views = new Map<number, DummyView>();
  private readonly tmp = new THREE.Vector3();
  private warmFrames = 4;
  private gone = false;
  /** Settles once every dummy's model is standing, or the doll has been stood in its place. */
  readonly ready: Promise<void>;

  /** `real` stands the modelled dummies, to go with the hero models; otherwise the painted doll. */
  constructor(private readonly scene: THREE.Scene, sim: WorldView, real = false) {
    const arriving: Promise<void>[] = [];
    for (const unit of sim.units) {
      if (!unit.dummy) continue;
      const tough = unit.dummy.tough;
      const rail = unit.dummy.spawn.rail;
      const friendly = unit.dummy.friendly;
      const line = friendly ? FRIEND_LINE : FOE_LINE;
      const view = (built: { root: THREE.Group; body: THREE.Object3D; ice: THREE.Group; materials: Glowing[] }, base: number, turn: number): DummyView => {
        built.root.rotation.y = unit.yaw;
        scene.add(built.root);
        const v: DummyView = { unit, ...built, base, turn, lean: new THREE.Vector2(), leanVel: new THREE.Vector2(), flash: 0, frost: 0, icy: false, presence: 1, popTime: 1, whole: unit.hp + unit.shield, mend: 0 };
        this.views.set(unit.id, v);
        return v;
      };
      /** The doll, painted or real, dressed as a friend if it is one. */
      const doll = (photographed: boolean): void => {
        const v = view(buildDummy(tough, rail !== undefined, photographed, !!friendly), tough ? 1.22 : 1, 1);
        if (friendly) dressOn(v.root, v.body, dressFriend(friendly, DOLL_FIT, photographed));
      };
      if (!real) {
        doll(false);
        continue;
      }
      // Which way the rail runs as the dummy sees it: past its shoulders, or out in front of it.
      const railX = rail ? rail.to.x - unit.dummy.spawn.pos.x : 0, railZ = rail ? rail.to.z - unit.dummy.spawn.pos.z : 0;
      const sideways = Math.abs(railX * Math.cos(unit.yaw) - railZ * Math.sin(unit.yaw));
      const ahead = Math.abs(railX * Math.sin(unit.yaw) + railZ * Math.cos(unit.yaw));
      const stand = buildStand(rail !== undefined, sideways > ahead);
      // Nothing rocks until the model is here.
      const v = view({ ...stand, body: new THREE.Group() }, 1, -1);
      arriving.push(loadFile(`props/${tough ? 'dummy_tough' : 'dummy'}.glb`).then((file) => {
        if (this.gone) return;
        const stood = standModel(v.root, file.scene, unit.height, rail !== undefined, line);
        v.body = stood.body;
        v.materials = [...v.materials, ...stood.materials];
        if (friendly) dressOn(v.root, v.body, dressFriend(friendly, fitOf(v.root, v.body), true));
      }).catch((error: unknown) => {
        console.warn('Oathfire: a training dummy did not load, so the plain one stands in.', error);
        if (this.gone) return;
        scene.remove(v.root);
        doll(true);
      }));
    }
    this.ready = Promise.all(arriving).then(() => undefined);
  }

  /** A hit pushes the dummy back along the direction the damage travelled. */
  onDamage(unitId: number, amount: number, fromX: number, fromZ: number): void {
    const v = this.views.get(unitId);
    if (!v) return;
    const dx = v.unit.pos.x - fromX, dz = v.unit.pos.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    const kick = Math.min(5.5, 1.6 + amount / 260);
    // Into the dummy's own frame, so the lean is right whichever way it faces.
    const c = Math.cos(-v.unit.yaw), s = Math.sin(-v.unit.yaw);
    const lx = (dx / d) * c + (dz / d) * s, lz = -(dx / d) * s + (dz / d) * c;
    v.leanVel.x += lz * kick;
    v.leanVel.y += -lx * kick;
    v.flash = 1;
  }

  /** A heal or a shield has reached a friendly dummy: it glows a moment and stands up a little straighter. */
  onMend(unitId: number): void {
    const v = this.views.get(unitId);
    if (!v || !v.unit.dummy?.friendly) return;
    v.mend = 1;
    v.leanVel.multiplyScalar(0.5);
  }

  /** A dummy has been held in place. Only frost puts ice on it: roots, ribs and light are drawn by the spell that sent them. */
  onHeld(unitId: number, icy: boolean): void {
    const v = this.views.get(unitId);
    if (v) v.icy = icy;
  }

  onDeath(unitId: number): void {
    const v = this.views.get(unitId);
    if (v) v.presence = Math.min(v.presence, 0.999);
  }

  onRespawn(unitId: number): void {
    const v = this.views.get(unitId);
    if (!v) return;
    v.popTime = 0;
    v.lean.set(0, 0);
    v.leanVel.set(0, 3);
  }

  /** World position above a dummy's head, for its health bar. */
  headPosition(unitId: number, alpha: number, out: THREE.Vector3): THREE.Vector3 | null {
    const v = this.views.get(unitId);
    if (!v) return null;
    const u = v.unit;
    return out.set(
      u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha,
      u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha + u.height + 0.42,
      u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha,
    );
  }

  update(sim: WorldView, alpha: number, dt: number): void {
    if (this.warmFrames > 0) this.warmFrames--;
    for (const v of this.views.values()) {
      // Online the match swaps a unit's object for a newer one with each picture, so it is looked up afresh.
      const u = sim.unit(v.unit.id) ?? v.unit;
      v.unit = u;
      v.root.position.set(
        u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha,
        u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha,
        u.prevPos.z + (u.pos.z - u.prevPos.z) * alpha,
      );

      // Presence: shrink away when defeated, bounce back in on return.
      if (!u.alive) v.presence = Math.max(0, v.presence - dt * 7);
      else if (v.popTime < 1) {
        v.popTime = Math.min(1, v.popTime + dt * 2.6);
        const t = v.popTime;
        v.presence = 1 + Math.sin(t * Math.PI * 2.5) * (1 - t) * 0.28 - Math.pow(1 - t, 3);
      } else v.presence = 1;
      v.root.visible = v.presence > 0.02;
      v.body.scale.setScalar(v.base * Math.max(0.001, v.presence));

      // A friend under fire flinches a little each time a blow it is taking comes off its health or its shield.
      const whole = u.hp + u.shield;
      if (whole < v.whole - 0.5 && u.alive && u.dummy?.friendly === 'struck') {
        const a = Math.random() * Math.PI * 2;
        v.leanVel.x += Math.cos(a) * 1.1;
        v.leanVel.y += Math.sin(a) * 1.1;
      }
      v.whole = whole;

      // A damped spring pulls the lean back to upright.
      const stiffness = 90, damping = 9;
      v.leanVel.x += (-v.lean.x * stiffness - v.leanVel.x * damping) * dt;
      v.leanVel.y += (-v.lean.y * stiffness - v.leanVel.y * damping) * dt;
      v.lean.x = THREE.MathUtils.clamp(v.lean.x + v.leanVel.x * dt, -0.6, 0.6);
      v.lean.y = THREE.MathUtils.clamp(v.lean.y + v.leanVel.y * dt, -0.6, 0.6);
      v.body.rotation.set(v.lean.x * v.turn, 0, v.lean.y * v.turn);

      v.flash = Math.max(0, v.flash - dt * 7);
      v.mend = Math.max(0, v.mend - dt * 2.2);
      const frozen = sim.isFrozen(u) && u.alive && v.icy;
      v.frost += ((frozen ? 1 : 0) - v.frost) * Math.min(1, dt * 10);
      // Shown (tiny) for the first few frames so the ice shader is built before it is needed.
      v.ice.visible = v.frost > 0.03 || this.warmFrames > 0;
      v.ice.scale.set(1, Math.max(0.01, v.frost), 1);
      const f = v.flash * v.flash;
      // A friend just healed glows a soft green.
      const g = v.mend * v.mend * 0.16;
      for (const m of v.materials) {
        m.emissive.setRGB(f * 1.1 + v.frost * 0.1 + g * 0.3, f * 0.95 + v.frost * 0.3 + g, f * 0.8 + v.frost * 0.6 + g * 0.4);
      }
    }
  }

  /**
   * Takes every dummy out of the world, and lets go of the shapes made for each one alone: its dress, its trolley,
   * the painted doll (all of them built by a `Batcher`). The modelled sack is one file shared by every dummy, and stays.
   */
  dispose(): void {
    this.gone = true;
    for (const v of this.views.values()) {
      this.scene.remove(v.root);
      v.root.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh && mesh.name.startsWith('batch:')) mesh.geometry.dispose();
      });
    }
    this.views.clear();
  }

  /** Where straw should burst from when a dummy is defeated. */
  center(unitId: number): THREE.Vector3 | null {
    const v = this.views.get(unitId);
    return v ? this.tmp.set(v.unit.pos.x, v.unit.pos.y + v.unit.height * 0.6, v.unit.pos.z) : null;
  }
}
