// Extracts a hero's new Stylized AAA PBR arms and sculpted 5-finger hands from their third-person body GLB
// (`heroes/<class>/<male|female>.glb`) and skins them directly onto Oathfire's eye-space first-person arm
// skeleton (`fp_root` -> `upperarm_*` -> `lowerarm_*` -> `hand_*`).
//
// This gives 100% visual parity between first-person and third-person (including proper male/female gauntlets,
// sleeves, skin, and full Albedo + Normal + ORM metallic/roughness shading under the view scene's live sky IBL)
// while keeping every class's handcrafted eye-space FPS ability clips, weapon mounts, and spell origins intact.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { hasPbrMaps, sharpenMaps } from './heroModel';

type Side = 'r' | 'l';
const SIDES: readonly Side[] = ['r', 'l'];

/** Combined arm-bone skin weight required for a vertex/triangle to be included in the extracted arm mesh. */
const ARM_WEIGHT_MIN = 0.5;
/**
 * How far along `upperarm`'s local +Y (from shoulder toward elbow, in metres) vertices are kept. Trimming the
 * first 7 cm near the shoulder keeps heavy pauldrons (Warrior/Templar) out of the 54° FPS lens while keeping
 * upper sleeves running cleanly off the bottom/side edges of the frame.
 */
const SHOULDER_CUT_Y = 0.07;
/** Maximum wrist-to-grip translation shift allowed when aligning the body's palm socket onto the FP socket. */
const MAX_HAND_SHIFT = 0.14;

/** Finds the primary full-detail skinned mesh carrying embedded PBR maps inside a hero body GLTF. */
const findPbrBodyMesh = (bodyScene: THREE.Object3D): THREE.SkinnedMesh | null => {
  let found: THREE.SkinnedMesh | null = null;
  bodyScene.traverse((node) => {
    if (found) return;
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || mesh.name.endsWith('_lod1')) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat && hasPbrMaps(mat)) found = mesh;
  });
  return found;
};

/**
 * Builds one PBR `SkinnedMesh` for `side` extracted from `bodyMesh` and mapped into `fpScene`'s eye-space
 * bind pose, bound directly to `fpScene`'s `[upperarm, lowerarm, hand]` bones.
 */
const extractSideArm = (
  side: Side,
  bodyMesh: THREE.SkinnedMesh,
  bodyScene: THREE.Object3D,
  fpScene: THREE.Object3D,
  holdsWeapon: boolean,
): THREE.SkinnedMesh | null => {
  const names = [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`] as const;
  const fpBones = names.map((n) => fpScene.getObjectByName(n) as THREE.Bone | undefined);
  if (fpBones.some((b) => !b || !b.isBone)) return null;
  const [fpUpper, fpLower, fpHand] = fpBones as [THREE.Bone, THREE.Bone, THREE.Bone];

  const bodyBoneIndices = names.map((n) => bodyMesh.skeleton.bones.findIndex((b) => b.name === n));
  if (bodyBoneIndices.some((i) => i < 0)) return null;
  const [bUpperIdx, bLowerIdx, bHandIdx] = bodyBoneIndices as [number, number, number];
  const bodyBones = bodyBoneIndices.map((i) => bodyMesh.skeleton.bones[i]!);
  const bodyInverses = bodyBoneIndices.map((i) => bodyMesh.skeleton.boneInverses[i]!);
  if (bodyInverses.some((m) => !m)) return null;

  // Segment lengths in both skeletons (metres).
  const pUpperB = bodyBones[0]!.getWorldPosition(new THREE.Vector3());
  const pLowerB = bodyBones[1]!.getWorldPosition(new THREE.Vector3());
  const pHandB = bodyBones[2]!.getWorldPosition(new THREE.Vector3());
  const pUpperF = fpUpper.getWorldPosition(new THREE.Vector3());
  const pLowerF = fpLower.getWorldPosition(new THREE.Vector3());
  const pHandF = fpHand.getWorldPosition(new THREE.Vector3());

  const bodyUpperLen = Math.max(0.05, pUpperB.distanceTo(pLowerB));
  const bodyLowerLen = Math.max(0.05, pLowerB.distanceTo(pHandB));
  const fpUpperLen = Math.max(0.05, pUpperF.distanceTo(pLowerF));
  const fpLowerLen = Math.max(0.05, pLowerF.distanceTo(pHandF));
  const upperScaleY = THREE.MathUtils.clamp(fpUpperLen / bodyUpperLen, 0.75, 1.35);
  const lowerScaleY = THREE.MathUtils.clamp(fpLowerLen / bodyLowerLen, 0.75, 1.35);

  // Exact ±90° roll around local +Y aligns the body T-pose arm axes (thumb +Z, palm ∓X) onto FP arm axes.
  const roll = new THREE.Matrix4().makeRotationY(side === 'r' ? Math.PI / 2 : -Math.PI / 2);

  // Compute palm alignment shift so the sculpted fist seats cleanly on FP's grip socket (or palm socket).
  const handShift = new THREE.Vector3();
  const bodyAttach = bodyScene.getObjectByName(`hand_${side}_attach`);
  const fpTarget =
    (holdsWeapon ? fpScene.getObjectByName(`hand_${side}_attach`) : fpScene.getObjectByName(`palm_${side}`)) ??
    fpScene.getObjectByName(`hand_${side}_attach`) ??
    fpScene.getObjectByName(`palm_${side}`);
  if (bodyAttach && fpTarget) {
    const bodyAttachLocal = bodyAttach.position.clone().applyMatrix4(roll);
    const fpTargetWorld = fpTarget.getWorldPosition(new THREE.Vector3());
    const fpTargetLocal = fpTargetWorld.applyMatrix4(fpHand.matrixWorld.clone().invert());
    handShift.subVectors(fpTargetLocal, bodyAttachLocal);
    if (handShift.length() > MAX_HAND_SHIFT) handShift.setLength(MAX_HAND_SHIFT);
  }

  const bindMatrix = bodyMesh.bindMatrix;
  const toBodyLocal = bodyInverses.map((inv) => inv.clone().multiply(bindMatrix));
  const fpWorld = [fpUpper.matrixWorld.clone(), fpLower.matrixWorld.clone(), fpHand.matrixWorld.clone()];
  const fpInverses = fpWorld.map((m) => m.clone().invert());

  // Local-to-FP matrices for upperarm and hand; lowerarm interpolates the wrist shift smoothly along its length.
  const upperToFp = fpWorld[0]!.clone().multiply(roll).multiply(new THREE.Matrix4().makeScale(1, upperScaleY, 1));
  const lowerBase = fpWorld[1]!.clone().multiply(roll).multiply(new THREE.Matrix4().makeScale(1, lowerScaleY, 1));
  const handToFp = fpWorld[2]!.clone().multiply(new THREE.Matrix4().makeTranslation(handShift.x, handShift.y, handShift.z)).multiply(roll);

  const upperMat = upperToFp.clone().multiply(toBodyLocal[0]!);
  const lowerMat = lowerBase.clone().multiply(toBodyLocal[1]!);
  const handMat = handToFp.clone().multiply(toBodyLocal[2]!);

  const upperNormalMat = new THREE.Matrix3().getNormalMatrix(upperMat);
  const lowerNormalMat = new THREE.Matrix3().getNormalMatrix(lowerMat);
  const handNormalMat = new THREE.Matrix3().getNormalMatrix(handMat);
  const fpLowerRot = new THREE.Matrix3().setFromMatrix4(fpWorld[1]!);

  const srcGeo = bodyMesh.geometry;
  const srcPos = srcGeo.attributes.position as THREE.BufferAttribute;
  const srcNorm = srcGeo.attributes.normal as THREE.BufferAttribute | undefined;
  const srcUv = srcGeo.attributes.uv as THREE.BufferAttribute | undefined;
  const srcSkinIdx = srcGeo.attributes.skinIndex as THREE.BufferAttribute | undefined;
  const srcSkinW = srcGeo.attributes.skinWeight as THREE.BufferAttribute | undefined;
  const srcIndex = srcGeo.index;
  if (!srcPos || !srcSkinIdx || !srcSkinW) return null;

  // Classify every vertex: compute weights on [upperarm, lowerarm, hand] and shoulder cutoff eligibility.
  const vCount = srcPos.count;
  const keepVert = new Uint8Array(vCount);
  const wUpper = new Float32Array(vCount);
  const wLower = new Float32Array(vCount);
  const wHand = new Float32Array(vCount);
  const v = new THREE.Vector3();
  const vLocal = new THREE.Vector3();

  for (let i = 0; i < vCount; i++) {
    let wu = 0, wl = 0, wh = 0;
    for (let k = 0; k < 4; k++) {
      const bi = srcSkinIdx.getComponent(i, k);
      const w = srcSkinW.getComponent(i, k);
      if (w <= 0) continue;
      if (bi === bUpperIdx) wu += w;
      else if (bi === bLowerIdx) wl += w;
      else if (bi === bHandIdx) wh += w;
    }
    const sum = wu + wl + wh;
    if (sum < ARM_WEIGHT_MIN) continue;

    // Trim upper-shoulder / pauldron vertices near the shoulder joint so bulky armour never clips into the FPS lens.
    if (wu > wl + wh) {
      v.fromBufferAttribute(srcPos, i).applyMatrix4(toBodyLocal[0]!);
      if (v.y < SHOULDER_CUT_Y) continue;
    }

    keepVert[i] = 1;
    wUpper[i] = wu / sum;
    wLower[i] = wl / sum;
    wHand[i] = wh / sum;
  }

  // Collect kept triangles and remap vertex indices into a compact geometry.
  const remap = new Int32Array(vCount).fill(-1);
  const keptVerts: number[] = [];
  const newIndices: number[] = [];

  const triCount = srcIndex ? srcIndex.count / 3 : Math.floor(vCount / 3);
  for (let t = 0; t < triCount; t++) {
    const a = srcIndex ? srcIndex.getX(t * 3) : t * 3;
    const b = srcIndex ? srcIndex.getX(t * 3 + 1) : t * 3 + 1;
    const c = srcIndex ? srcIndex.getX(t * 3 + 2) : t * 3 + 2;
    if (!keepVert[a] || !keepVert[b] || !keepVert[c]) continue;
    for (const orig of [a, b, c]) {
      let next = remap[orig]!;
      if (next < 0) {
        next = keptVerts.length;
        remap[orig] = next;
        keptVerts.push(orig);
      }
      newIndices.push(next);
    }
  }
  if (!newIndices.length) return null;

  const outCount = keptVerts.length;
  const outPos = new Float32Array(outCount * 3);
  const outNorm = srcNorm ? new Float32Array(outCount * 3) : null;
  const outUv = srcUv ? new Float32Array(outCount * 2) : null;
  const outSkinIdx = new Uint16Array(outCount * 4);
  const outSkinW = new Float32Array(outCount * 4);

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const pOut = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const nOut = new THREE.Vector3();
  const shiftWorld = new THREE.Vector3();

  for (let i = 0; i < outCount; i++) {
    const orig = keptVerts[i]!;
    const wu = wUpper[orig]!;
    const wl = wLower[orig]!;
    const wh = wHand[orig]!;

    v.fromBufferAttribute(srcPos, orig);
    pOut.set(0, 0, 0);
    if (wu > 0) pOut.addScaledVector(p0.copy(v).applyMatrix4(upperMat), wu);
    if (wl > 0) {
      p1.copy(v).applyMatrix4(lowerMat);
      // Smoothly ramp the wrist-to-grip offset along the forearm (0 at elbow -> 1 at wrist) for a seamless joint.
      vLocal.copy(v).applyMatrix4(toBodyLocal[1]!);
      const along = THREE.MathUtils.clamp(vLocal.y / bodyLowerLen, 0, 1);
      if (along > 0 && handShift.lengthSq() > 0) {
        shiftWorld.copy(handShift).multiplyScalar(along).applyMatrix3(fpLowerRot);
        p1.add(shiftWorld);
      }
      pOut.addScaledVector(p1, wl);
    }
    if (wh > 0) pOut.addScaledVector(p2.copy(v).applyMatrix4(handMat), wh);
    pOut.toArray(outPos, i * 3);

    if (srcNorm && outNorm) {
      v.fromBufferAttribute(srcNorm, orig);
      nOut.set(0, 0, 0);
      if (wu > 0) nOut.addScaledVector(n0.copy(v).applyMatrix3(upperNormalMat).normalize(), wu);
      if (wl > 0) nOut.addScaledVector(n1.copy(v).applyMatrix3(lowerNormalMat).normalize(), wl);
      if (wh > 0) nOut.addScaledVector(n2.copy(v).applyMatrix3(handNormalMat).normalize(), wh);
      if (nOut.lengthSq() > 1e-8) nOut.normalize();
      else nOut.set(0, 1, 0);
      nOut.toArray(outNorm, i * 3);
    }

    if (srcUv && outUv) {
      outUv[i * 2] = srcUv.getX(orig);
      outUv[i * 2 + 1] = srcUv.getY(orig);
    }

    outSkinIdx[i * 4] = 0;
    outSkinIdx[i * 4 + 1] = 1;
    outSkinIdx[i * 4 + 2] = 2;
    outSkinIdx[i * 4 + 3] = 0;
    outSkinW[i * 4] = wu;
    outSkinW[i * 4 + 1] = wl;
    outSkinW[i * 4 + 2] = wh;
    outSkinW[i * 4 + 3] = 0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (outNorm) geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  if (outUv) geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(outSkinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(outSkinW, 4));
  geo.setIndex(newIndices);
  geo.computeBoundingSphere();

  const mat = (bodyMesh.material as THREE.MeshStandardMaterial).clone();
  sharpenMaps(mat);
  const armMesh = new THREE.SkinnedMesh(geo, mat);
  armMesh.name = `pbr_arm_${side}`;
  armMesh.frustumCulled = false;
  armMesh.castShadow = false;
  armMesh.receiveShadow = false;
  // Textures are owned by the cached body GLTF; prevent FpArms.dispose() from freeing them out from under third-person heroes.
  armMesh.userData.sharedTextures = true;
  armMesh.bind(new THREE.Skeleton([fpUpper, fpLower, fpHand], fpInverses), new THREE.Matrix4());
  return armMesh;
};

/**
 * Replaces the legacy `arm_r`/`arm_l` meshes in `fpScene` with PBR arm/hand meshes extracted from `bodyGltf`,
 * skinning them onto `fpScene`'s existing `upperarm`/`lowerarm`/`hand` bones so all handcrafted FPS clips play
 * unchanged. Returns `true` when PBR arms were grafted, or `false` to leave legacy arms untouched.
 */
export const graftPbrBodyArms = (fpScene: THREE.Group, bodyGltf: GLTF): boolean => {
  const bodyMesh = findPbrBodyMesh(bodyGltf.scene);
  if (!bodyMesh) return false;

  fpScene.updateMatrixWorld(true);
  bodyGltf.scene.updateMatrixWorld(true);

  const root = fpScene.getObjectByName('fp_root');
  const weapons = (root?.userData.weapon ?? {}) as Partial<Record<Side, unknown>>;

  const created: THREE.SkinnedMesh[] = [];
  for (const side of SIDES) {
    const mesh = extractSideArm(side, bodyMesh, bodyGltf.scene, fpScene, Boolean(weapons[side]));
    if (!mesh) {
      for (const m of created) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        m.skeleton.dispose();
      }
      return false;
    }
    created.push(mesh);
  }

  // Hide and remove legacy single-texture arm meshes, preserving bones, weapons, and sockets.
  const legacy: THREE.SkinnedMesh[] = [];
  fpScene.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) legacy.push(mesh);
  });
  for (const old of legacy) {
    old.visible = false;
    old.parent?.remove(old);
  }
  for (const mesh of created) fpScene.add(mesh);
  return true;
};
