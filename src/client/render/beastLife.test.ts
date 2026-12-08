import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type BeastMove, BeastLife } from './beastLife';
import type { Ground } from './footIk';

/**
 * A four-legged body on the beasts' bone names, facing +z in its group as a beast does: hips half a metre up, a back
 * and neck reaching forward to a head, a tail of four links reaching back, and four legs to paws on the ground.
 */
const beast = (): { root: THREE.Group; head: THREE.Object3D; tail: THREE.Object3D[]; paws: Record<string, THREE.Object3D>; legs: Record<string, THREE.Object3D> } => {
  const root = new THREE.Group();
  const bone = (name: string, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const pelvis = bone('pelvis', 0, 0.5, 0, root);
  const spine1 = bone('spine_01', 0, 0, 0.2, pelvis);
  const spine2 = bone('spine_02', 0, 0, 0.2, spine1);
  const neck = bone('neck_01', 0, 0.1, 0.15, spine2);
  const head = bone('Head', 0, 0.05, 0.12, neck);
  bone('nose', 0, 0, 0.15, head);
  const tail: THREE.Object3D[] = [];
  let parent: THREE.Object3D = pelvis;
  for (let i = 1; i <= 4; i++) tail.push((parent = bone(`tail_0${i}`, 0, 0, -0.12, parent)));
  const paws: Record<string, THREE.Object3D> = {}, legs: Record<string, THREE.Object3D> = {};
  for (const [hip, from, z] of [['thigh', pelvis, 0], ['upperarm', spine2, 0]] as const) {
    for (const s of ['l', 'r']) {
      const top = bone(`${hip}_${s}`, s === 'l' ? 0.1 : -0.1, 0, z, from);
      const mid = bone(hip === 'thigh' ? `calf_${s}` : `lowerarm_${s}`, 0, -0.25, 0, top);
      paws[hip === 'thigh' ? `foot_${s}` : `hand_${s}`] = bone(hip === 'thigh' ? `foot_${s}` : `hand_${s}`, 0, -0.25, 0, mid);
      legs[`${hip}_${s}`] = top;
    }
  }
  root.updateMatrixWorld(true);
  return { root, head, tail, paws, legs };
};

/** How each beast's bones stood as made, which the clips here put them back to every frame. */
const made = new WeakMap<THREE.Object3D, Map<THREE.Object3D, THREE.Quaternion>>();

const still: BeastMove = { speed: 0, turn: 0, speeding: 0, look: 0, pitch: 0, grounded: true };
const DT = 1 / 60;

/** Runs the clips (which here put every bone back as made) and the life for `seconds`. */
const run = (life: BeastLife, root: THREE.Object3D, move: BeastMove, seconds: number, each?: () => void): void => {
  let pose = made.get(root);
  if (!pose) {
    made.set(root, (pose = new Map()));
    root.traverse((b) => pose!.set(b, b.quaternion.clone()));
  }
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    root.traverse((b) => { if (b !== root) b.quaternion.copy(pose.get(b)!); });
    each?.();
    life.update(DT, move, (bone, turn) => {
      const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
    });
  }
  root.updateMatrixWorld(true);
};

const at = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());

describe('beast life', () => {
  it('turns the head to where the druid looks, up and down as well as about', () => {
    const { root, head } = beast();
    const life = BeastLife.on(root)!;
    run(life, root, { ...still, look: 0.8 }, 0.2);
    const nose = at(head.getObjectByName('nose')!).sub(at(head));
    // Looking left of where it faces (+z): its left is +x.
    expect(Math.atan2(nose.x, nose.z)).toBeGreaterThan(0.6);
    run(life, root, { ...still, pitch: 0.4 }, 0.2);
    const up = at(head.getObjectByName('nose')!).sub(at(head));
    expect(up.y).toBeGreaterThan(0.04);
  });

  it('banks into a turn at a run, and stands upright at rest', () => {
    const { root, head } = beast();
    const life = BeastLife.on(root)!;
    // A left turn at a run: the back tips to the inside, its left (+x).
    run(life, root, { ...still, speed: 7, turn: 1.5 }, 1);
    expect(life.banked).toBeGreaterThan(0.1);
    expect(at(head).x).toBeGreaterThan(0.05);
    life.rest();
    root.updateMatrixWorld(true);
    expect(Math.abs(at(head).x)).toBeLessThan(1e-6);
  });

  it('swings the tail out behind a turn, then lets it settle, its tip lagging its root', () => {
    const { root, tail } = beast();
    const life = BeastLife.on(root)!;
    const tip = tail.at(-1)!;
    let rootFirst = -1, tipFirst = -1, frame = 0;
    run(life, root, { ...still, speed: 6, turn: 2 }, 0.6, () => {
      frame++;
      const [s0, , , s3] = life.swings;
      if (rootFirst < 0 && Math.abs(s0!) > 0.1) rootFirst = frame;
      if (tipFirst < 0 && Math.abs(s3!) > 0.1) tipFirst = frame;
    });
    // A left turn leaves the tail behind: turned the other way about up, its tip on the inside of the turn, its left.
    expect(life.swings[0]!).toBeLessThan(-0.1);
    expect(tipFirst).toBeGreaterThan(rootFirst);
    expect(at(tip).x).toBeGreaterThan(0.05);
    run(life, root, { ...still, speed: 6 }, 3);
    for (const swing of life.swings) expect(Math.abs(swing)).toBeLessThan(0.03);
  });

  it('tells where each paw comes down in a stride, and none in the air', () => {
    const { root, legs } = beast();
    const life = BeastLife.on(root)!;
    const X = new THREE.Vector3(1, 0, 0);
    const stride = (move: BeastMove): number => {
      let falls = 0;
      for (let i = 0; i < 40; i++) {
        run(life, root, move, DT, () => {
          if (i < 20) legs.thigh_l!.quaternion.setFromAxisAngle(X, -0.9);
        });
        falls += life.footfalls.length;
      }
      return falls;
    };
    run(life, root, { ...still, speed: 5 }, 0.3);
    expect(stride({ ...still, speed: 5 })).toBe(1);
    expect(stride({ ...still, speed: 5, grounded: false })).toBe(0);
  });
  it('lies along a ramp under its paws, nose up it, and level again in the air', () => {
    const { root, head } = beast();
    const life = BeastLife.on(root)!;
    const level = at(head).y;
    // Rising ahead of it (+z), 0.3 in 1.
    const ramp: Ground = (_x, z) => 0.3 * z;
    run(life, root, { ...still, ground: ramp }, 1);
    expect(life.lying.climb).toBeCloseTo(Math.atan(0.3), 2);
    expect(Math.abs(life.lying.lift)).toBeLessThan(0.01);
    expect(at(head).y - level).toBeGreaterThan(0.1);
    run(life, root, { ...still, ground: ramp, grounded: false }, 1);
    expect(Math.abs(life.lying.climb)).toBeLessThan(0.01);
  });

  it('is raised to ground above its footing, and rolls a little with ground sloping across it', () => {
    const { root } = beast();
    const life = BeastLife.on(root)!;
    run(life, root, { ...still, ground: () => 0.2 }, 1);
    expect(life.lying.lift).toBeCloseTo(0.2, 2);
    expect(root.position.y).toBeCloseTo(0.2, 2);
    // Higher to its left (+x): it rolls to its right, less than the ground does.
    run(life, root, { ...still, ground: (x) => 0.2 * x }, 1);
    expect(life.lying.roll).toBeGreaterThan(0.08);
    expect(life.lying.roll).toBeLessThan(Math.atan(0.2));
    life.rest();
    expect(root.position.y).toBe(0);
    expect(life.lying).toEqual({ climb: 0, roll: 0, lift: 0 });
  });

  it('tells where a paw comes down on a ramp, on the ramp', () => {
    const { root, legs, paws } = beast();
    const life = BeastLife.on(root)!;
    const ramp: Ground = (_x, z) => 0.3 * z;
    const move = { ...still, speed: 5, ground: ramp };
    run(life, root, move, 1);
    const X = new THREE.Vector3(1, 0, 0);
    const falls: THREE.Vector3[] = [];
    for (let i = 0; i < 40; i++) {
      run(life, root, move, DT, () => {
        if (i < 20) legs.upperarm_l!.quaternion.setFromAxisAngle(X, -0.9);
      });
      falls.push(...life.footfalls.map((f) => f.clone()));
    }
    expect(falls).toHaveLength(1);
    expect(falls[0]!.distanceTo(at(paws.hand_l!).setY(0.3 * at(paws.hand_l!).z))).toBeLessThan(0.03);
  });
});
