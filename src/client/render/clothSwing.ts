// Cloth that swings: the skirts, tabards, robes, coat tails and the lower part of the capes on the heroes' bodies.
//
// Each body was shaped from one painting as a single skin on the shared 23-bone skeleton, so what hangs below the
// belt is held by the hips and the spine as if it were plate: it never swings, and a stride puts a knee through it.
// Nothing is added to the files. What hangs is found from the body itself: skin held by the hips and spine (not a
// leg) below the belt hangs free, the more the further down it is. Then, as the body is drawn:
//   - it swings as a pendulum hung from the hips: it trails behind a running body, lags a start, a stop and a turn
//     and swings past, floats up as the body falls, and is lifted a little at the hem as it swings;
//   - it twists about the body after a quick turn;
//   - it is pushed off the legs, so a knee or a shin coming forward carries the cloth in front of it instead of
//     passing through it. A piece only moves as far as it already stood off the leg in the shape it was made in;
//   - it hangs from the hips, not from the chest or the shoulders: a cape held by the upper back and a shoulder
//     followed every lean of the chest and every shrug, so it stood out behind a hero at rest, lifted its tail out
//     level behind one aiming down and went through the legs of one aiming up. From the hips down, what the upper
//     back, the shoulders or the neck held is held by the hips instead (`HANG`).
// The springs run here, on each body; the shape is moved on the graphics card, as the bones move it.

import * as THREE from 'three';

/**
 * The upper back, the shoulders and the neck: skin they hold below the hips can only be a cape or a robe hung from
 * them, and it hangs from the hips instead. Not the waist (spine_01), which holds the body's own skin at the belt.
 */
export const CHEST = ['spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01'];
/** Bones that hold the body itself, not a leg or an arm: skin held by them below the belt hangs free. */
const TORSO = new Set(['root', 'pelvis', 'spine_01', ...CHEST]);
const LEGS = ['l', 'r'].flatMap((s) => [`thigh_${s}`, `calf_${s}`, `foot_${s}`]);

/**
 * Where cloth starts to hang free, as a share of the height from the ankle to the hips: a little below the belt,
 * so the seat and the top of the thighs stay as they were made.
 */
export const HANG_FROM = 0.86;
/** The most a piece swings, as a share of its own drop below the hips, for the very hem. */
const MOST = 1.2;

/**
 * Hanging from the hips, as shares of the height from the ankle to the hips: what the chest held starts to hang from
 * the hips a little above them (`from`) and hangs wholly from them below `full`, so a cape bends where it leaves the
 * back rather than folding at a line.
 */
export const HANG = { from: 1.05, full: 0.8 };

/** How much of what the chest holds at `u` (a share of the height from the ankle to the hips) hangs from the hips. */
export const hangShare = (u: number): number => {
  const t = Math.max(0, Math.min(1, (HANG.from - u) / (HANG.from - HANG.full)));
  return t * t * (3 - 2 * t);
};

/**
 * Which bones of a skeleton cloth hangs from: the hips' index, and the chest bones' (`CHEST`) as bits of a mask.
 * Null for a skeleton without hips.
 */
export const hangBones = (bones: readonly THREE.Object3D[]): { hips: number; chest: number } | null => {
  const hips = bones.findIndex((b) => b.name === 'pelvis');
  if (hips < 0) return null;
  let chest = 0;
  bones.forEach((b, i) => {
    if (i < 31 && CHEST.includes(b.name)) chest |= 1 << i;
  });
  return { hips, chest };
};

/** Speeds and weights of the swing. */
const SWING = {
  /** Swings a second, and how quickly a swing dies away (1 stops it dead, with no swing back). */
  hz: 1.25,
  damping: 0.32,
  /** How far the cloth trails behind a body for each metre a second it goes, per metre it hangs. */
  drag: 0.055,
  /**
   * How much of a start's, a stop's or a quick turn's jolt it takes, against a free pendulum (1): across the
   * ground, up and down (a jump, a landing, a step), and about the body.
   */
  throw: 0.35,
  throwUp: 0.1,
  turnThrow: 0.15,
  /** How far it floats up per metre a second of fall, per metre it hangs, and the most; and over how long a fall is felt, in seconds. */
  float: 0.05,
  floatMost: 0.32,
  fallTime: 0.25,
  /** The most it swings, per metre it hangs (about 30 degrees), and the most it twists, in radians. */
  most: 0.5,
  twistMost: 0.3,
  /** How far it twists behind a turning body for each radian a second of the turn. */
  twistDrag: 0.02,
};

/** The most a leg is taken to be across, from the bone to its skin, in metres: a robe drawn as the leg is not leg. */
const LEG_MOST = 0.15;

/** What a body's shape tells the swing, found once for each shape and kept for every copy of it. */
export interface ClothShape {
  /** How many corners hang free. */
  loose: number;
  /** The drop from the hips to the ankles, in metres. */
  drop: number;
  /** How far the skin of each leg stands off its bone, in the mesh's own units: left thigh, left shin, right thigh, right shin. */
  legs: THREE.Vector4;
}

const shapes = new WeakMap<THREE.BufferGeometry, ClothShape>();

const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();

/** How far `p` is from the segment `a` to `b`. */
export const segmentDistance = (p: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3): number => {
  const ab = c.subVectors(to, from);
  const t = Math.max(0, Math.min(1, v.subVectors(p, from).dot(ab) / Math.max(1e-12, ab.lengthSq())));
  return v.copy(from).addScaledVector(ab, t).distanceTo(p);
};

/** Where a bone stands in a mesh's own space as it now is. */
const inMesh = (bone: THREE.Object3D, out: THREE.Vector3, unworld: THREE.Matrix4): THREE.Vector3 =>
  out.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(unworld);

/**
 * Finds what hangs free on a body standing as it was made (its bones at rest, their places worked out), and gives
 * its shape an attribute `cloth`: how freely each corner swings (0 for none), and how far it stood off the nearest
 * leg. Done once for each shape, whichever body it is worn by. Returns null for a shape with no legs or nothing loose.
 */
export const findCloth = (mesh: THREE.SkinnedMesh): ClothShape | null => {
  const geometry = mesh.geometry;
  const known = shapes.get(geometry);
  if (known) return known.loose > 0 ? known : null;
  const bones = mesh.skeleton.bones;
  const byName = new Map(bones.map((bone, i) => [bone.name, i]));
  const pelvis = byName.get('pelvis');
  if (pelvis === undefined || LEGS.some((n) => !byName.has(n))) return null;
  const unworld = mesh.matrixWorld.clone().invert();
  // Up and a metre, in the mesh's own space.
  const up = new THREE.Vector3(0, 1, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(unworld));
  const metre = up.length();
  up.normalize();
  const at = (name: string): THREE.Vector3 => inMesh(bones[byName.get(name)!]!, new THREE.Vector3(), unworld);
  const hips = at('pelvis').dot(up);
  const ankles = (at('foot_l').dot(up) + at('foot_r').dot(up)) / 2;
  const span = hips - ankles;
  if (span <= 0) return null;
  // The legs: hip, knee and ankle each side.
  const joints = LEGS.map(at);
  const segments: Array<[THREE.Vector3, THREE.Vector3]> = [[joints[0]!, joints[1]!], [joints[1]!, joints[2]!], [joints[3]!, joints[4]!], [joints[4]!, joints[5]!]];
  const legBone = [byName.get('thigh_l')!, byName.get('calf_l')!, byName.get('thigh_r')!, byName.get('calf_r')!];
  const torso = new Set([...TORSO].map((n) => byName.get(n)).filter((i): i is number => i !== undefined));
  const hangers = new Set(CHEST.map((n) => byName.get(n)).filter((i): i is number => i !== undefined));

  const position = geometry.attributes.position as THREE.BufferAttribute;
  // Each bone's move from where the shape was bound to where it stands now, into the mesh's own space: as
  // three skins a corner, done once a bone here rather than once a corner.
  const moves = bones.map((bone, i) => new THREE.Matrix4().multiplyMatrices(mesh.bindMatrixInverse, bone.matrixWorld).multiply(mesh.skeleton.boneInverses[i]!).multiply(mesh.bindMatrix));
  const skinIndex = geometry.attributes.skinIndex as THREE.BufferAttribute, skinWeight = geometry.attributes.skinWeight as THREE.BufferAttribute;
  const count = position.count;
  // Each corner: how freely it swings, how far it stood off the nearest leg, and how much of it hangs from the hips.
  const cloth = new Float32Array(count * 3);
  const spread: number[][] = [[], [], [], []];
  let loose = 0;
  for (let i = 0; i < count; i++) {
    b.fromBufferAttribute(position, i);
    a.set(0, 0, 0);
    let held = 0, chest = 0;
    const leg = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const bone = skinIndex.getComponent(i, k), w = skinWeight.getComponent(i, k);
      if (w === 0) continue;
      a.addScaledVector(c.copy(b).applyMatrix4(moves[bone]!), w);
      if (torso.has(bone)) held += w;
      if (hangers.has(bone)) chest += w;
      const l = legBone.indexOf(bone);
      if (l >= 0) leg[l] = leg[l]! + w;
    }
    // How far each leg's own skin stands off its bone.
    for (let l = 0; l < 4; l++) if (leg[l]! > 0.6) spread[l]!.push(segmentDistance(a, segments[l]![0], segments[l]![1]));
    const u = (a.dot(up) - ankles) / span;
    if (chest > 0) cloth[i * 3 + 2] = hangShare(u);
    const free = held * Math.min(MOST, Math.max(0, (HANG_FROM - u) / HANG_FROM));
    if (free <= 0) continue;
    let clear = Infinity;
    for (const [from, to] of segments) clear = Math.min(clear, segmentDistance(a, from, to));
    cloth[i * 3] = free;
    cloth[i * 3 + 1] = clear;
    loose++;
  }
  // Most of a leg's skin lies within this of its bone: a little armour or a fold further out is let through.
  const across = (list: number[]): number => {
    if (!list.length) return 0.08 * metre;
    list.sort((x, y) => x - y);
    return Math.min(LEG_MOST * metre, list[Math.floor(list.length * 0.8)]!);
  };
  const shape: ClothShape = { loose, drop: span / metre, legs: new THREE.Vector4(...spread.map(across)) };
  shapes.set(geometry, shape);
  if (loose > 0) geometry.setAttribute('cloth', new THREE.BufferAttribute(cloth, 3));
  return loose > 0 ? shape : null;
};

const HEAD = /* glsl */ `
attribute vec3 cloth;
uniform vec3 clothSwing;
uniform vec3 clothLift;
uniform float clothTwist;
uniform vec3 clothAxis;
uniform vec3 clothUp;
uniform vec3 clothLeg[6];
uniform vec4 clothLegs;
uniform float clothHips;
uniform int clothChest;
bool clothOnChest( float i ) {
	int b = int( i + 0.5 );
	return b < 31 && ( ( clothChest >> b ) & 1 ) == 1;
}
vec3 clothOff( vec3 p, vec3 a, vec3 b, float r ) {
	vec3 ab = b - a;
	float t = clamp( dot( p - a, ab ) / max( dot( ab, ab ), 1e-8 ), 0.0, 1.0 );
	vec3 d = p - ( a + ab * t );
	float len = length( d );
	return len < r && len > 1e-6 ? d * ( ( r - len ) / len ) : vec3( 0.0 );
}`;

const MOVE = /* glsl */ `
#ifdef USE_SKINNING
	if ( cloth.z > 0.0 ) {
		// Held by the hips where the upper back, a shoulder or the neck held it.
		mat4 clothHipsMat = getBoneMatrix( clothHips );
		vec4 hung = vec4( 0.0 );
		hung += ( clothOnChest( skinIndex.x ) ? clothHipsMat : boneMatX ) * skinVertex * skinWeight.x;
		hung += ( clothOnChest( skinIndex.y ) ? clothHipsMat : boneMatY ) * skinVertex * skinWeight.y;
		hung += ( clothOnChest( skinIndex.z ) ? clothHipsMat : boneMatZ ) * skinVertex * skinWeight.z;
		hung += ( clothOnChest( skinIndex.w ) ? clothHipsMat : boneMatW ) * skinVertex * skinWeight.w;
		transformed = mix( transformed, ( bindMatrixInverse * hung ).xyz, cloth.z );
	}
#endif
	if ( cloth.x > 0.0 ) {
		vec3 arm = transformed - clothAxis;
		arm -= clothUp * dot( arm, clothUp );
		transformed += cloth.x * ( clothSwing + clothLift + clothTwist * cross( clothUp, arm ) );
		// Off the legs, but never further than it stood off them as it was made; cloth just below the belt is let be.
		float r = cloth.y;
		vec3 off = clothOff( transformed, clothLeg[0], clothLeg[1], min( clothLegs.x, r ) );
		off += clothOff( transformed, clothLeg[1], clothLeg[2], min( clothLegs.y, r ) );
		off += clothOff( transformed, clothLeg[3], clothLeg[4], min( clothLegs.z, r ) );
		off += clothOff( transformed, clothLeg[4], clothLeg[5], min( clothLegs.w, r ) );
		transformed += off * smoothstep( 0.0, 0.12, cloth.x );
	}`;

type Uniforms = {
  clothSwing: { value: THREE.Vector3 };
  clothLift: { value: THREE.Vector3 };
  clothTwist: { value: number };
  clothAxis: { value: THREE.Vector3 };
  clothUp: { value: THREE.Vector3 };
  clothLeg: { value: THREE.Vector3[] };
  clothLegs: { value: THREE.Vector4 };
};
/** The bones one mesh's cloth hangs from (`hangBones`), as its own skeleton numbers them. */
type HangUniforms = { clothHips: { value: number }; clothChest: { value: number } };


/** Gives a material the swing: the cloth on a mesh wearing it moves with `uniforms`. */
const wearCloth = (mat: THREE.Material, uniforms: Uniforms & HangUniforms): void => {
  const before = mat.onBeforeCompile;
  const beforeKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer);
    if (!shader.vertexShader.includes('#include <skinning_vertex>')) throw new Error('three has changed its shaders; see clothSwing.ts');
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', () => `#include <common>\n${HEAD}`)
      .replace('#include <skinning_vertex>', () => `#include <skinning_vertex>\n${MOVE}`);
  };
  mat.customProgramCacheKey = () => `${beforeKey()}-cloth`;
  mat.needsUpdate = true;
};

/** A mesh's cast shadow, moved as its cloth is. */
const clothDepth = (uniforms: Uniforms & HangUniforms): THREE.MeshDepthMaterial => {
  const depth = new THREE.MeshDepthMaterial();
  wearCloth(depth, uniforms);
  return depth;
};

const ahead = new THREE.Vector3(), now = new THREE.Vector3(), speed = new THREE.Vector3(), push = new THREE.Vector3(), across = new THREE.Vector3();
const m3 = new THREE.Matrix3(), unworld = new THREE.Matrix4();

/** The swing of one body's cloth. Made only for a body with something loose. */
export class Cloth {
  /** The swing, per metre the cloth hangs, in the world: across the ground. */
  readonly swing = new THREE.Vector3();
  private readonly swingSpeed = new THREE.Vector3();
  /** How far it floats up, per metre it hangs, and how quickly. */
  lift = 0;
  private liftSpeed = 0;
  /** How far it has twisted behind the body about the up line, in radians, and how quickly. */
  twist = 0;
  private twistSpeed = 0;

  private readonly uniforms: Uniforms = {
    clothSwing: { value: new THREE.Vector3() },
    clothLift: { value: new THREE.Vector3() },
    clothTwist: { value: 0 },
    clothAxis: { value: new THREE.Vector3() },
    clothUp: { value: new THREE.Vector3(0, 1, 0) },
    clothLeg: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
    clothLegs: { value: new THREE.Vector4() },
  };
  private readonly root: THREE.Object3D;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly pelvis: THREE.Object3D;
  private readonly legs: THREE.Object3D[];
  private readonly drop: number;
  private readonly depths: THREE.MeshDepthMaterial[] = [];
  private readonly last = new THREE.Vector3();
  private readonly lastSpeed = new THREE.Vector3();
  private lastYaw = 0;
  private lastTurn = 0;
  /** How fast the hips have been going down, smoothed, so that a fall lifts the cloth and a step does not. */
  private fall = 0;
  private started = false;

  /**
   * Finds the loose cloth on every skinned mesh under `root` (standing at rest) and has it swing. Null for a body
   * with nothing loose. All the meshes hang from the one skeleton and move together.
   */
  static on(root: THREE.Object3D): Cloth | null {
    root.updateMatrixWorld(true);
    const found: Array<[THREE.SkinnedMesh, ClothShape]> = [];
    root.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const shape = findCloth(mesh);
      if (shape) found.push([mesh, shape]);
    });
    if (!found.length) return null;
    return new Cloth(root, found);
  }

  private constructor(root: THREE.Object3D, found: Array<[THREE.SkinnedMesh, ClothShape]>) {
    const [mesh, shape] = found[0]!;
    this.root = root;
    this.mesh = mesh;
    this.drop = shape.drop;
    const bone = (name: string): THREE.Object3D => mesh.skeleton.bones.find((b) => b.name === name)!;
    this.pelvis = bone('pelvis');
    this.legs = LEGS.map(bone);
    this.uniforms.clothLegs.value.copy(shape.legs);
    for (const [each] of found) {
      // Each mesh numbers the bones its own way; one with no hips hangs nothing from them.
      const hang = hangBones(each.skeleton.bones) ?? { hips: 0, chest: 0 };
      const uniforms = { ...this.uniforms, clothHips: { value: hang.hips }, clothChest: { value: hang.chest } };
      for (const mat of Array.isArray(each.material) ? each.material : [each.material]) wearCloth(mat, uniforms);
      // Its shadow swings with it, unless three is left to shape the shadow to holes in the picture.
      if (each.customDepthMaterial) {
        const depth = clothDepth(uniforms);
        this.depths.push(depth);
        each.customDepthMaterial = depth;
      }
    }
  }

  /**
   * Moves the swing on by `dt` seconds. Call after the bones have been posed for the frame: the body's world places
   * are worked out here from its parents down.
   */
  update(dt: number): void {
    this.root.updateWorldMatrix(true, true);
    const hips = now.setFromMatrixPosition(this.pelvis.matrixWorld);
    // Which way the hips face, from the line between the two hip joints.
    across.setFromMatrixPosition(this.legs[0]!.matrixWorld).sub(c.setFromMatrixPosition(this.legs[3]!.matrixWorld));
    const yaw = Math.atan2(across.x, across.z);
    if (dt <= 0) {
      // Time stands still (a pause): the cloth stays as it is.
    } else if (!this.started || hips.distanceToSquared(this.last) > 4) {
      // Placed afresh (a new body, or one put back at its gate): it hangs still.
      this.started = true;
      this.last.copy(hips);
      this.lastSpeed.set(0, 0, 0);
      this.lastYaw = yaw;
      this.lastTurn = 0;
      this.fall = 0;
      this.swing.set(0, 0, 0);
      this.swingSpeed.set(0, 0, 0);
      this.lift = this.liftSpeed = this.twist = this.twistSpeed = 0;
    } else {
      speed.subVectors(hips, this.last).divideScalar(dt);
      if (speed.length() > 15) speed.setLength(15);
      // The jolt: how much the speed changed since the last frame.
      push.subVectors(speed, this.lastSpeed);
      if (push.length() > 8) push.setLength(8);
      this.last.copy(hips);
      this.lastSpeed.copy(speed);
      let turn = yaw - this.lastYaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
      turn = Math.max(-12, Math.min(12, turn));
      const turnPush = turn - this.lastTurn;
      this.lastYaw = yaw;
      this.lastTurn = turn;
      this.fall += (Math.max(0, -speed.y) - this.fall) * (1 - Math.exp(-dt / SWING.fallTime));
      this.step(dt, speed, push, turn, turnPush);
    }
    this.place();
  }

  /** The springs, in small steps so that a slow frame is as steady as a quick one. */
  private step(dt: number, speed: THREE.Vector3, push: THREE.Vector3, turn: number, turnPush: number): void {
    // Swing speeds in metres (or radians) a second per metre hung; a jolt in metres a second (radians a second for a turn).
    const w = 2 * Math.PI * SWING.hz, k = w * w, damp = 2 * SWING.damping * w;
    ahead.set(-speed.x * SWING.drag, 0, -speed.z * SWING.drag);
    const floatTo = Math.min(SWING.floatMost, this.fall * SWING.float);
    const twistTo = -turn * SWING.twistDrag;
    // A jolt throws the cloth the other way at once: left behind by a start, flung on by a stop.
    this.swingSpeed.x -= push.x * SWING.throw;
    this.swingSpeed.z -= push.z * SWING.throw;
    this.liftSpeed -= push.y * SWING.throwUp;
    this.twistSpeed -= turnPush * SWING.turnThrow;
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      // Across the ground: toward where the way it goes and the air would hang it, thrown back by a start or a stop.
      this.swingSpeed.x += (k * (ahead.x - this.swing.x) - damp * this.swingSpeed.x) * h;
      this.swingSpeed.z += (k * (ahead.z - this.swing.z) - damp * this.swingSpeed.z) * h;
      this.swing.x += this.swingSpeed.x * h;
      this.swing.z += this.swingSpeed.z * h;
      // Up as the body falls, and dropped as it lands; it hangs no lower than it was made.
      this.liftSpeed += (k * (floatTo - this.lift) - damp * this.liftSpeed) * h;
      this.lift = Math.max(0, this.lift + this.liftSpeed * h);
      if (this.lift === 0 && this.liftSpeed < 0) this.liftSpeed = 0;
      this.twistSpeed += (k * (twistTo - this.twist) - damp * this.twistSpeed) * h;
      this.twist += this.twistSpeed * h;
    }
    const size = Math.hypot(this.swing.x, this.swing.z);
    if (size > SWING.most) {
      this.swing.multiplyScalar(SWING.most / size);
      this.swingSpeed.multiplyScalar(0.5);
    }
    this.twist = Math.max(-SWING.twistMost, Math.min(SWING.twistMost, this.twist));
  }

  /** Hands the swing and the legs to the graphics card, in the mesh's own space. */
  private place(): void {
    const mesh = this.mesh, u = this.uniforms;
    unworld.copy(mesh.matrixWorld).invert();
    m3.setFromMatrix4(unworld);
    // A piece hanging the whole drop moves by the swing times the drop; a pendulum's hem rises as it swings out.
    const drop = this.drop;
    u.clothSwing.value.set(this.swing.x * drop, 0, this.swing.z * drop).applyMatrix3(m3);
    const rise = this.lift + (this.swing.x * this.swing.x + this.swing.z * this.swing.z) / 2;
    u.clothLift.value.set(0, rise * drop, 0).applyMatrix3(m3);
    u.clothUp.value.set(0, 1, 0).applyMatrix3(m3).normalize();
    u.clothTwist.value = this.twist;
    inMesh(this.pelvis, u.clothAxis.value, unworld);
    for (let i = 0; i < 6; i++) inMesh(this.legs[i]!, u.clothLeg.value[i]!, unworld);
  }

  dispose(): void {
    for (const depth of this.depths) depth.dispose();
  }
}
