// A hero's own arms and weapon, for the first-person view.
//
// The arms come with the hero art (assets/heroes/<class>/arms_<male|female>.glb): two skinned arms that end
// in fists closed round each hand's attach node. Each arm is posed once from a shared clip and then rides one
// of the view's hand rigs as a solid piece, so all the motion stays in the springs that answer the mouse.

import * as THREE from 'three';
import { type Body, loadArmClip, loadModel, loadSheet } from './heroModel';
import { closeDetail } from './real';

export interface Hold {
  /** How far above the weapon's own grip the fist closes, in metres. Held high, the head stays in view. */
  choke: number;
  /** Turn of the weapon in the fist, so its best side faces the eye. */
  spin: number;
  /** Size of the weapon in the view. A head made to read from across a yard fills the screen at arm's length. */
  weaponScale: number;
  /** The angle between the right forearm and the weapon's shaft. A straighter wrist points the weapon ahead. */
  wrist: number;
  /** The way the right forearm runs from the fist. */
  rightArm: THREE.Vector3;
  /** The way the left forearm runs from the fist. */
  leftArm: THREE.Vector3;
  /** Turn of the left fist about its forearm. */
  leftRoll: number;
  /** Where the left fist sits in its hand rig, in metres. */
  leftAt: THREE.Vector3;
}

export interface HeldArms {
  /** The right arm with the weapon in its fist. The fist is at the origin and the weapon's shaft runs up +Y. */
  right: THREE.Group;
  /** The left arm alone, its fist at the origin. */
  left: THREE.Group;
  /** The weapon alone, so it can leave the fist while it is thrown. */
  weapon: THREE.Object3D;
  /** Where the weapon's tip is, in `right`'s own space. Spell effects start here. */
  tip: THREE.Vector3;
  /** Seats both arms again after a change to the hold. Here the forearms' lines are in each arm's own space. */
  seat(hold: Hold): void;
}

/** When the left hand lets go in the shared cast clip, in seconds. */
const CAST_RELEASE = 0.27;

/** Poses a pair of arms from a clip, keeps one of them, and can then bring its fist to the origin. */
const oneArm = (arms: THREE.Group, clip: THREE.AnimationClip | null, at: number, side: 'l' | 'r', sheet: THREE.Texture | null) => {
  arms.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.visible = mesh.name === `arm_${side}`;
    // The fist is always far from where the arm rested, so never cull by the resting bounds.
    mesh.frustumCulled = false;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    // The arms wear the body's sheet; the file's own material keeps the shading in the folds of the fingers.
    mat.map = sheet;
    mat.metalness = 0;
    mat.roughness = 0.56;
    // At arm's length the sheet is flat colour, so the glove gets the grain, wear and creases of leather.
    closeDetail(mat, { grain: 'leather', size: 0.16, strength: 0.3, depth: 2.2, wear: 0.34, crease: 0.55 });
  });
  if (clip) {
    const mixer = new THREE.AnimationMixer(arms);
    mixer.clipAction(clip).play();
    mixer.setTime(at);
  }
  const attach = arms.getObjectByName(`hand_${side}_attach`);
  const hand = arms.getObjectByName(`hand_${side}`);
  const elbow = arms.getObjectByName(`lowerarm_${side}`);
  if (!attach || !hand || !elbow) throw new Error(`arms are missing a bone of the ${side} arm`);
  const posed = hand.quaternion.clone();
  const seated = new THREE.Group();
  seated.matrixAutoUpdate = false;
  seated.add(arms);

  /** Brings the fist to the origin with a gripped shaft along +Y. `forearm` is then the way the forearm leaves it. */
  const toFist = new THREE.Matrix4(), forearm = new THREE.Vector3();
  const base = new THREE.Matrix4(), m = new THREE.Matrix4();
  const v = new THREE.Vector3(), shaft = new THREE.Vector3(), scale = new THREE.Vector3();
  const q = new THREE.Quaternion(), parent = new THREE.Quaternion();
  /** A bone's place within the arms, wherever the arms themselves have been put. */
  const within = (node: THREE.Object3D): THREE.Matrix4 => m.multiplyMatrices(base, node.matrixWorld);
  const settle = (): void => {
    arms.updateMatrixWorld(true);
    base.copy(arms.matrixWorld).invert();
  };
  /** `wrist` is the angle wanted between the forearm and a gripped shaft; leave it out to keep the clip's own. */
  const grip = (wrist?: number): void => {
    hand.quaternion.copy(posed);
    settle();
    if (wrist !== undefined) {
      // Tip the fist at the wrist, in the plane of the forearm and the shaft, until they stand at that angle.
      forearm.setFromMatrixPosition(within(elbow)).sub(v.setFromMatrixPosition(within(hand))).normalize();
      shaft.setFromMatrixColumn(within(attach), 1).normalize();
      const now = forearm.angleTo(shaft);
      const axis = v.crossVectors(forearm, shaft).normalize();
      within(hand.parent!).decompose(scale, parent, scale);
      q.setFromAxisAngle(axis, wrist - now);
      hand.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
      settle();
    }
    toFist.copy(within(attach)).invert();
    forearm.setFromMatrixPosition(within(elbow)).applyMatrix4(toFist).normalize();
  };
  grip();
  return { seated, toFist, forearm, grip };
};

/** Loads a hero's first-person arms and puts their weapon in the right fist. */
export const loadHeldArms = async (classId: string, body: Body, weapon: string, hold: Hold): Promise<HeldArms> => {
  const file = `heroes/${classId}/arms_${body}.glb`;
  const [rightSource, leftSource, held, sheet, holdClip, castClip] = await Promise.all([
    loadModel(file),
    loadModel(file),
    loadModel(`heroes/${classId}/${weapon}.glb`),
    loadSheet(classId, body),
    // One hold suits every one-handed weapon; the left hand is caught at the moment it lets a spell go.
    loadArmClip('hold_staff'),
    loadArmClip('cast_primary'),
  ]);
  const r = oneArm(rightSource, holdClip, 0, 'r', sheet);
  const l = oneArm(leftSource, castClip, CAST_RELEASE, 'l', sheet);

  const grip = held.getObjectByName('grip'), tipNode = held.getObjectByName('tip');
  if (!grip || !tipNode) throw new Error(`${weapon} is missing its grip or tip`);
  held.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.metalness = 0;
    mat.roughness = 0.7;
    // The weapon gets the grain of old wood, and its hot seams glow.
    closeDetail(mat, { grain: 'wood', size: 0.2, strength: 0.5, depth: 2, wear: 0.2, glow: 0.4 });
  });
  const turned = new THREE.Group();
  turned.add(held);

  const right = new THREE.Group(), left = new THREE.Group();
  right.add(r.seated, turned);
  left.add(l.seated);
  const tip = new THREE.Vector3();
  const turn = new THREE.Matrix4(), q = new THREE.Quaternion();

  const seat = (h: Hold): void => {
    // The weapon: its grip on the origin, slid down through the fist, then turned and sized.
    held.position.copy(grip.position).multiplyScalar(-1);
    held.position.y -= h.choke;
    turned.rotation.y = h.spin;
    turned.scale.setScalar(h.weaponScale);
    tip.set(0, (tipNode.position.y - grip.position.y - h.choke) * h.weaponScale, 0);

    // The right arm: the wrist set, then the whole arm turned about the shaft until the forearm runs the way asked.
    r.grip(h.wrist);
    const angle = Math.atan2(h.rightArm.x, h.rightArm.z) - Math.atan2(r.forearm.x, r.forearm.z);
    r.seated.matrix.copy(turn.makeRotationY(angle)).multiply(r.toFist);

    // The left arm has nothing to hold, so the forearm itself is laid along the line asked, then rolled.
    q.setFromUnitVectors(l.forearm, h.leftArm.clone().normalize());
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(h.leftArm.clone().normalize(), h.leftRoll));
    l.seated.matrix.copy(turn.makeRotationFromQuaternion(q)).multiply(l.toFist).premultiply(turn.makeTranslation(h.leftAt.x, h.leftAt.y, h.leftAt.z));
  };
  seat(hold);
  return { right, left, weapon: turned, tip, seat };
};
