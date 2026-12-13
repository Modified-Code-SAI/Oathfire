import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { ARMS_WORN, type ClipFacts, FpArms, bodyFromPaths } from './heldArms';
import { weaponFile } from './heroModel';
import { plantedPaint } from './kit/views';

/** A pair of bare arms in the shape of the art's files: `fp_root`, and a chain of three bones on each side. */
const armsOf = (): FpArms => {
  const scene = new THREE.Group();
  const root = new THREE.Object3D();
  root.name = 'fp_root';
  scene.add(root);
  for (const [side, sign] of [['l', -1], ['r', 1]] as const) {
    let parent: THREE.Object3D = root;
    for (const [name, at] of [['upperarm', [0.2 * sign, -0.4, -0.15]], ['lowerarm', [0.05 * sign, -0.2, -0.2]], ['hand', [0, -0.12, -0.2]]] as const) {
      const bone = new THREE.Bone();
      bone.name = `${name}_${side}`;
      bone.position.set(at[0], at[1], at[2]);
      parent.add(bone);
      parent = bone;
    }
  }
  const turn = (bone: string, angle: number): THREE.QuaternionKeyframeTrack => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle).toArray();
    return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [0, 0, 0, 1, ...q]);
  };
  // Standing sways the arms a little; the held pose swings the left arm up.
  const clips = [
    new THREE.AnimationClip('idle', 1, [turn('upperarm_l', 0.2), turn('upperarm_r', 0.2)]),
    new THREE.AnimationClip('alt_hold', 1, [turn('upperarm_l', 0.9), turn('lowerarm_l', 0.4)]),
  ];
  const facts: Record<string, ClipFacts> = {
    idle: { length: 1, loop: true, arms: 'both' },
    alt_hold: { length: 1, loop: true, arms: 'l' },
  };
  root.userData.clips = facts;
  const make = FpArms as unknown as new (scene: THREE.Group, clips: THREE.AnimationClip[], weapons: never[]) => FpArms;
  return new make(scene, clips, []);
};

const handOf = (arms: FpArms, side: 'l' | 'r'): THREE.Vector3 => {
  arms.scene.updateMatrixWorld(true);
  return arms.scene.getObjectByName(`hand_${side}`)!.getWorldPosition(new THREE.Vector3());
};

describe('first-person arms', () => {
  it('lifts a whole arm by exactly what it is raised by, through every change of pose, without the clips knowing', () => {
    const plain = armsOf(), raised = armsOf();
    const lift = new THREE.Vector3(0.03, 0.14, 0);
    // Raised and lowered while the arms stand, take up a held pose, hold it, and let it go.
    const steps: Array<[string | null, number]> = [[null, 0.1], [null, 0], ['alt_hold', 0.05], ['alt_hold', 0.1], ['alt_hold', 0.3], [null, 0.05], [null, 0.1], [null, 0.4]];
    steps.forEach(([held, k], i) => {
      for (const arms of [plain, raised]) {
        arms.hold(held);
        arms.update(1 / 30, 0, 0);
      }
      raised.raise('l', lift.x * k, lift.y * k, lift.z * k);
      expect(handOf(raised, 'l').sub(handOf(plain, 'l')).distanceTo(lift.clone().multiplyScalar(k)), `step ${i}`).toBeLessThan(1e-6);
      expect(handOf(raised, 'r').distanceTo(handOf(plain, 'r')), `step ${i}`).toBeLessThan(1e-6);
    });
  });

  it('adds nothing to an arm that is never raised', () => {
    const arms = armsOf();
    arms.raise('r', 0, 0, 0);
    expect(arms.scene.getObjectByName('raise_r')).toBeUndefined();
    expect(arms.scene.getObjectByName('upperarm_r')!.parent!.name).toBe('fp_root');
  });
});

describe('arms worn in place of a body\'s own', () => {
  it('names only heroes and arms files that exist', () => {
    for (const [hero, bodies] of Object.entries(ARMS_WORN)) {
      for (const [body, worn] of Object.entries(bodies)) {
        expect(existsSync(`public/assets/heroes/${hero}/fp_${body}.glb`), `${hero} ${body}`).toBe(true);
        expect(existsSync(`public/assets/heroes/${hero}/fp_${worn}.glb`), `${hero} wears ${worn}`).toBe(true);
      }
    }
  });

  it('resolves gendered weapons from bodyPath so ARMS_WORN overrides still equip female weapons', () => {
    expect(bodyFromPaths('heroes/templar/fp_male.glb', 'heroes/templar/female.glb')).toBe('female');
    expect(bodyFromPaths('heroes/necromancer/fp_male.glb', 'heroes/necromancer/female.glb')).toBe('female');
    expect(bodyFromPaths('heroes/warrior/fp_female.glb')).toBe('female');
    expect(bodyFromPaths('heroes/warrior/fp_male.glb')).toBe('male');
    expect(weaponFile('heroes/templar/mace.glb', 'female')).toBe('heroes/templar/mace_female.glb');
    expect(weaponFile('heroes/templar/mace.glb', 'male')).toBe('heroes/templar/mace_male.glb');
    expect(weaponFile('heroes/templar/mace_female.glb', 'female')).toBe('heroes/templar/mace_female.glb');
    expect(weaponFile('heroes/templar/mace.glb')).toBe('heroes/templar/mace.glb');
  });
});

describe('planted shield PBR preservation', () => {
  it('keeps embedded PBR and emissive maps intact instead of overwriting emissiveMap with albedo', () => {
    const albedo = new THREE.Texture();
    const normal = new THREE.Texture();
    const emissive = new THREE.Texture();
    const pbrMat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap: normal,
      emissiveMap: emissive,
      emissive: new THREE.Color(0x00ffff),
      emissiveIntensity: 1.6,
      metalness: 0.85,
      roughness: 0.35,
    });
    const pbrShield = new THREE.Mesh(new THREE.BoxGeometry(), pbrMat);
    const [clonedPbr] = plantedPaint(pbrShield);
    expect(clonedPbr!.transparent).toBe(true);
    expect(clonedPbr!.emissiveMap).toBe(emissive);
    expect(clonedPbr!.emissiveIntensity).toBe(1.6);
    expect(clonedPbr!.metalness).toBe(0.85);
    expect(clonedPbr!.normalMap!.anisotropy).toBe(16);

    const legacyMat = new THREE.MeshStandardMaterial({ map: albedo });
    const legacyShield = new THREE.Mesh(new THREE.BoxGeometry(), legacyMat);
    const [clonedLegacy] = plantedPaint(legacyShield);
    expect(clonedLegacy!.emissiveMap).toBe(albedo);
    expect(clonedLegacy!.emissiveIntensity).toBe(0.18);
  });
});
