import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DROP_MOST, Feet, type Ground, LEVEL, REACH_DOWN, SETTLE, TURN_STEP, TurnSteps } from './footIk';

/**
 * A body's lower half on the shared skeleton's names, standing in a group as a hero's does: hips a metre up, legs a
 * fifth of a metre apart, knees a little bent forward (+z), ankles 0.1 up when the legs are straight.
 */
interface Leg {
  thigh: THREE.Bone;
  calf: THREE.Bone;
  foot: THREE.Bone;
}

const body = (): { group: THREE.Group; root: THREE.Group; bones: THREE.Object3D[]; l: Leg; r: Leg } => {
  const group = new THREE.Group();
  const root = new THREE.Group();
  group.add(root);
  const bone = (name: string, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const pelvis = bone('pelvis', 0, 1, 0, root);
  bone('spine_01', 0, 0.15, 0, pelvis);
  const leg = (s: 'l' | 'r'): Leg => {
    const thigh = bone(`thigh_${s}`, s === 'l' ? 0.1 : -0.1, 0, 0, pelvis);
    const calf = bone(`calf_${s}`, 0, -0.45, 0, thigh);
    const foot = bone(`foot_${s}`, 0, -0.45, 0, calf);
    return { thigh, calf, foot };
  };
  const l = leg('l'), r = leg('r');
  return { group, root, bones: [pelvis, l.thigh, l.calf, l.foot, r.thigh, r.calf, r.foot], l, r };
};

/** What a clip does each frame: puts the legs back in its own pose, a little bent at the knee. */
const pose = (bones: THREE.Object3D[]): void => {
  for (const b of bones) {
    b.quaternion.identity();
    b.parent?.getObjectByName('spine_01')?.quaternion.identity();
    if (b.name.startsWith('thigh')) b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.15);
    if (b.name.startsWith('calf')) b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.3);
    if (b.name.startsWith('foot')) b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.15);
  }
};

/** Turns a bone by a turn about the world's axes, as a body does. */
const turnBone = (bone: THREE.Object3D, turn: THREE.Quaternion): void => {
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
};

/** Ground stepping down to the body's left (+x) by `step` past x = 0, flat on either side. */
const stepped = (step: number): Ground => (x, _z, _near, normal) => {
  normal.set(0, 1, 0);
  return x > 0 ? -step : 0;
};

/** Ground sloping up toward +z at `angle`, through the body's feet. */
const sloped = (angle: number): Ground => (_x, z, _near, normal) => {
  normal.set(0, Math.cos(angle), -Math.sin(angle));
  return z * Math.tan(angle);
};

const at = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());
const turnOf = (o: THREE.Object3D): THREE.Quaternion => o.getWorldQuaternion(new THREE.Quaternion());

/** Runs the clips and the feet for a second, the clips first each frame as a body does. */
const settle = (feet: Feet, bones: THREE.Object3D[], seconds = 1, hip = 0): void => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    pose(bones);
    feet.update(1 / 60, turnBone, hip);
  }
};

const bodyOnFeet = (): ReturnType<typeof body> & { feet: Feet; clipAnkles: [THREE.Vector3, THREE.Vector3] } => {
  const b = body();
  pose(b.bones);
  b.group.updateMatrixWorld(true);
  const feet = Feet.on(b.root)!;
  pose(b.bones);
  b.group.updateMatrixWorld(true);
  const clipAnkles: [THREE.Vector3, THREE.Vector3] = [at(b.l.foot), at(b.r.foot)];
  return { ...b, feet, clipAnkles };
};

describe('feet on the ground', () => {
  it('needs both legs', () => {
    const { root, r } = body();
    r.foot.removeFromParent();
    expect(Feet.on(root)).toBeNull();
  });

  it('leaves a body on flat ground as the clips have it', () => {
    const { root, bones, feet, clipAnkles, l, r } = bodyOnFeet();
    feet.standOn(stepped(0), true);
    settle(feet, bones);
    expect(root.position.y).toBeCloseTo(0, 6);
    expect(at(l.foot).distanceTo(clipAnkles[0])).toBeLessThan(1e-4);
    expect(at(r.foot).distanceTo(clipAnkles[1])).toBeLessThan(1e-4);
  });

  it('lowers the body onto a step down and bends the upper leg, its foot kept as it was turned', () => {
    const { root, bones, feet, clipAnkles, l, r } = bodyOnFeet();
    const footTurn = turnOf(r.foot);
    feet.standOn(stepped(0.2), true);
    settle(feet, bones);
    expect(feet.holding).toBeGreaterThan(0.99);
    expect(root.position.y).toBeCloseTo(-0.2, 2);
    // The left foot goes down with the body, onto the lower ground.
    expect(at(l.foot).y).toBeCloseTo(clipAnkles[0].y - 0.2, 2);
    // The right stays on the upper ground: its knee bends further, forward.
    const ankle = at(r.foot);
    expect(ankle.y).toBeCloseTo(clipAnkles[1].y, 2);
    expect(Math.hypot(ankle.x - clipAnkles[1].x, ankle.z - clipAnkles[1].z)).toBeLessThan(0.01);
    expect(at(r.calf).z).toBeGreaterThan(0.1);
    expect(turnOf(r.foot).angleTo(footTurn)).toBeLessThan(1e-3);
  });

  it('works the same in a turned and scaled body', () => {
    const { group, root, bones, feet } = bodyOnFeet();
    group.rotation.y = 1.1;
    group.scale.setScalar(2);
    group.position.set(3, 5, -2);
    group.updateMatrixWorld(true);
    feet.standOn((x, z, near, normal) => {
      normal.set(0, 1, 0);
      // The step under the body's own left foot, wherever the body is turned.
      const local = group.worldToLocal(new THREE.Vector3(x, near, z));
      return near + (local.x > 0 ? -0.2 : 0);
    }, true);
    settle(feet, bones);
    expect(feet.drop).toBeCloseTo(-0.2, 2);
    expect(root.position.y).toBeCloseTo(-0.1, 2);
  });

  it('lowers the body only so far, and the foot over a deeper step reaches down', () => {
    const { root, bones, feet, clipAnkles, l, r } = bodyOnFeet();
    feet.standOn(stepped(0.4), true);
    settle(feet, bones);
    expect(root.position.y).toBeCloseTo(-DROP_MOST, 2);
    expect(at(l.foot).y).toBeLessThan(clipAnkles[0].y - DROP_MOST - 0.005);
    expect(at(r.foot).y).toBeCloseTo(clipAnkles[1].y, 2);
  });

  it('leaves a foot over a drop deeper than a step as it is', () => {
    const { root, bones, feet, clipAnkles, l } = bodyOnFeet();
    feet.standOn(stepped(2), true);
    settle(feet, bones);
    expect(root.position.y).toBeCloseTo(0, 6);
    expect(at(l.foot).distanceTo(clipAnkles[0])).toBeLessThan(1e-4);
  });

  it('lays a planted foot along a slope, no further than it can turn', () => {
    const { bones, feet, l } = bodyOnFeet();
    const flat = turnOf(l.foot);
    feet.standOn(sloped(0.2), true);
    settle(feet, bones);
    expect(turnOf(l.foot).angleTo(flat)).toBeCloseTo(0.2, 2);
    const { bones: steep, feet: steepFeet, l: steepLeft } = bodyOnFeet();
    steepFeet.standOn(sloped(0.6), true);
    settle(steepFeet, steep);
    expect(turnOf(steepLeft.foot).angleTo(flat)).toBeCloseTo((25 * Math.PI) / 180, 2);
  });

  it('lets go in the air and stands on the ground again on landing, easing both ways', () => {
    const { root, bones, feet } = bodyOnFeet();
    feet.standOn(stepped(0.2), true);
    settle(feet, bones);
    feet.standOn(stepped(0.2), false);
    pose(bones);
    feet.update(1 / 60, turnBone);
    expect(root.position.y).toBeLessThan(-0.15);
    settle(feet, bones);
    expect(feet.holding).toBe(0);
    expect(root.position.y).toBe(0);
    feet.standOn(stepped(0.2), true);
    settle(feet, bones, 0.05);
    expect(root.position.y).toBeLessThan(-0.01);
    expect(root.position.y).toBeGreaterThan(-0.15);
  });
});

describe('resting on one leg', () => {
  it('moves the body over the right leg and raises its hip, the left knee easing, both feet where they were', () => {
    const { group, root, bones, feet, clipAnkles, l, r } = bodyOnFeet();
    group.rotation.y = 0.7;
    group.updateMatrixWorld(true);
    pose(bones);
    const ankles = [at(l.foot), at(r.foot)];
    const hips = [at(l.thigh), at(r.thigh)];
    const kneeAngle = (leg: { thigh: THREE.Object3D; calf: THREE.Object3D; foot: THREE.Object3D }): number => {
      const knee = at(leg.calf);
      return at(leg.thigh).sub(knee).angleTo(at(leg.foot).sub(knee));
    };
    const leftKnee = kneeAngle(l), rightKnee = kneeAngle(r);
    feet.standOn(LEVEL, true);
    const roll = 5 * (Math.PI / 180);
    settle(feet, bones, 1, roll);
    // Over the right leg: the middle of the hips is nearer the right foot than before.
    const middle = (a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 => a.clone().add(b).multiplyScalar(0.5).setY(0);
    const before = middle(hips[0]!, hips[1]!), after = middle(at(l.thigh), at(r.thigh));
    expect(after.distanceTo(ankles[1]!.clone().setY(0))).toBeLessThan(before.distanceTo(ankles[1]!.clone().setY(0)) - 0.015);
    // The right hip is higher than the left.
    expect(at(r.thigh).y - at(l.thigh).y).toBeGreaterThan(0.012);
    // Both feet stay where the clip put them.
    expect(at(l.foot).distanceTo(ankles[0]!)).toBeLessThan(2e-3);
    expect(at(r.foot).distanceTo(ankles[1]!)).toBeLessThan(2e-3);
    // The left knee bends more, the right straightens.
    expect(kneeAngle(l)).toBeLessThan(leftKnee - 0.05);
    expect(kneeAngle(r)).toBeGreaterThan(rightKnee);
    void clipAnkles;
    void root;
  });

  it('stands square again with the weight on both feet, the body back where it stood', () => {
    const { root, bones, feet, l } = bodyOnFeet();
    feet.standOn(LEVEL, true);
    settle(feet, bones, 0.5, 0.08);
    settle(feet, bones, 0.1, 0);
    expect(root.position.x).toBe(0);
    expect(root.position.z).toBe(0);
    expect(root.position.y).toBeCloseTo(0, 6);
    pose(bones);
    expect(l.thigh.quaternion.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.15))).toBeLessThan(1e-6);
  });

  it('does not shift a body whose feet are off the ground', () => {
    const { root, bones, feet } = bodyOnFeet();
    settle(feet, bones, 1, 0.08);
    expect(root.position.x).toBe(0);
    expect(root.position.y).toBe(0);
  });
});

describe('footfalls', () => {
  const X = new THREE.Vector3(1, 0, 0);
  /** A clip's stride: the left foot lifted for `up` frames out of `frames`, then set down again. */
  const stride = (feet: Feet, bones: THREE.Object3D[], left: { thigh: THREE.Object3D; calf: THREE.Object3D }, frames = 40, up = 20): THREE.Vector3[] => {
    const falls: THREE.Vector3[] = [];
    for (let i = 0; i < frames; i++) {
      pose(bones);
      if (i < up) {
        left.thigh.quaternion.setFromAxisAngle(X, -0.6);
        left.calf.quaternion.setFromAxisAngle(X, 1.0);
      }
      feet.update(1 / 60, turnBone);
      falls.push(...feet.footfalls.map((f) => f.clone()));
    }
    return falls;
  };

  it('tells where a foot comes down out of a stride, on its own ground', () => {
    const { bones, feet, l } = bodyOnFeet();
    feet.standOn(stepped(0.2), true);
    settle(feet, bones, 0.5);
    expect(feet.footfalls).toHaveLength(0);
    const falls = stride(feet, bones, l);
    expect(falls).toHaveLength(1);
    // Down on the lower ground on the left, a little ahead of the ankle, under the foot.
    expect(falls[0]!.y).toBeCloseTo(-0.2, 2);
    expect(falls[0]!.x).toBeCloseTo(0.1, 1);
    expect(falls[0]!.z).toBeGreaterThan(0.03);
  });

  /**
   * A running clip: each leg bent `low` (0 stands at rest) to `high` and back every `frames`, the two half a stride
   * apart, so the foot comes down short of its rest.
   */
  const run = (feet: Feet, b: { bones: THREE.Object3D[]; l: Leg; r: Leg }, low: number, high: number, frames = 24, strides = 4): number => {
    let falls = 0;
    for (let i = 0; i < frames * strides; i++) {
      pose(b.bones);
      [b.l, b.r].forEach((leg, n) => {
        const k = low + ((high - low) * (1 - Math.cos((2 * Math.PI * (i + n * frames * 0.5)) / frames))) / 2;
        leg.thigh.quaternion.setFromAxisAngle(X, -0.15 - 0.6 * k);
        leg.calf.quaternion.setFromAxisAngle(X, 0.3 + k);
      });
      feet.update(1 / 60, turnBone);
      falls += feet.footfalls.length;
    }
    return falls;
  };

  it('tells of each foot coming down in a run, though the clip never sets it at rest', () => {
    const b = bodyOnFeet();
    b.feet.standOn(stepped(0), true);
    settle(b.feet, b.bones, 0.5);
    // Four strides of each leg; the left starts down, so its first is not a coming down.
    expect(run(b.feet, b, 0.3, 1)).toBe(7);
  });

  it('tells of none for a shuffle in place', () => {
    const b = bodyOnFeet();
    b.feet.standOn(stepped(0), true);
    settle(b.feet, b.bones, 0.5);
    expect(run(b.feet, b, 0, 0.3)).toBe(0);
  });

  it('tells of none while the feet stand still, or are off the ground', () => {
    const { bones, feet, l } = bodyOnFeet();
    feet.standOn(stepped(0), true);
    settle(feet, bones, 3, 0.08);
    expect(feet.footfalls).toHaveLength(0);
    feet.standOn(stepped(0), false);
    settle(feet, bones, 1);
    expect(stride(feet, bones, l)).toHaveLength(0);
  });
});

describe('stepping round, turning on the spot', () => {
  const DT = 1 / 60;
  const still: [number, number] = [0, 0];

  it('steps with the foot on the side of the turn first, then the other, on in turn while the turn lasts', () => {
    for (const left of [true, false]) {
      const steps = new TurnSteps();
      const order: number[] = [];
      let highest = 0;
      for (let t = 0; t < 1; t += DT) {
        const landed = steps.step(DT, true, left, [0.2, 0.2]);
        if (landed >= 0) order.push(landed);
        highest = Math.max(highest, steps.liftOf(0), steps.liftOf(1));
        // Never both feet in the air.
        expect(steps.liftOf(0) > 0 && steps.liftOf(1) > 0).toBe(false);
      }
      expect(order.slice(0, 4)).toEqual(left ? [0, 1, 0, 1] : [1, 0, 1, 0]);
      expect(highest).toBeGreaterThan(TURN_STEP.lift * 0.95);
    }
  });

  it('once the turn is over, steps each foot still out of place into it, lower for a short step, then stands', () => {
    const steps = new TurnSteps();
    steps.step(DT, true, true, still);
    expect(steps.swing).toBe(0);
    const off: [number, number] = [0.2, TURN_STEP.full / 2];
    const landed: number[] = [];
    let highest = 0;
    for (let t = 0; t < 1 && steps.active; t += DT) {
      const k = steps.step(DT, false, true, off);
      if (steps.swing === 1) highest = Math.max(highest, steps.liftOf(1));
      if (k >= 0) {
        landed.push(k);
        off[k] = 0;
      }
    }
    expect(landed).toEqual([0, 1]);
    expect(highest).toBeCloseTo(TURN_STEP.lift / 2, 2);
    expect(steps.active).toBe(false);
  });

  it('takes no step for a foot already in place', () => {
    const steps = new TurnSteps();
    steps.step(DT, true, false, still);
    for (let t = 0; t < 1 && steps.active; t += DT) steps.step(DT, false, false, still);
    expect(steps.active).toBe(false);
    expect(steps.swing).toBe(-1);
  });

  /** Turns the body by `by` radians at the rate the feet turn, the feet stepping, then lets them stand for `after` seconds. */
  const turnBody = (b: ReturnType<typeof bodyOnFeet>, by: number, after: number, each?: () => void): void => {
    const rate = 5.5;
    let turned = 0;
    for (let t = 0; t < 2; t += DT) {
      const turning = turned < Math.abs(by) - 1e-6;
      if (turning) {
        const step = Math.min(rate * DT, Math.abs(by) - turned);
        turned += step;
        b.group.rotation.y += Math.sign(by) * step;
      }
      b.feet.turning(turning, by > 0, true);
      pose(b.bones);
      b.feet.update(DT, turnBone);
      each?.();
      if (!turning && t > Math.abs(by) / rate + after) break;
    }
  };

  it('keeps the trailing foot where it stood while the leading foot steps round, and stands square once done', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, true);
    settle(b.feet, b.bones);
    const rightAt = at(b.r.foot);
    let rightMoved = 0, leftHighest = 0;
    turnBody(b, 0.95, 0, () => {
      // The right foot is still: until the left has come down, it has not moved.
      if (b.feet.steps.swing === 0) {
        rightMoved = Math.max(rightMoved, at(b.r.foot).distanceTo(rightAt));
        leftHighest = Math.max(leftHighest, at(b.l.foot).y - rightAt.y);
      }
    });
    expect(rightMoved).toBeLessThan(1e-3);
    expect(leftHighest).toBeGreaterThan(TURN_STEP.lift * 0.8);
    // Both feet then stand where the clip has them under the turned body.
    turnBody(b, 0, 1);
    expect(b.feet.steps.active).toBe(false);
    pose(b.bones);
    b.group.updateMatrixWorld(true);
    const clipL = at(b.l.foot), clipR = at(b.r.foot);
    b.feet.update(DT, turnBone);
    expect(at(b.l.foot).distanceTo(clipL)).toBeLessThan(1e-3);
    expect(at(b.r.foot).distanceTo(clipR)).toBeLessThan(1e-3);
  });

  it('keeps a standing foot pointing the way it did', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, true);
    settle(b.feet, b.bones);
    const was = turnOf(b.r.foot);
    let most = 0;
    turnBody(b, 0.95, 0, () => {
      if (b.feet.steps.swing === 0) most = Math.max(most, turnOf(b.r.foot).angleTo(was));
    });
    expect(most).toBeLessThan(1e-3);
  });

  it('gives the turn up when the body moves off, easing the feet back to the clips', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, true);
    settle(b.feet, b.bones);
    turnBody(b, 0.5, -0.5);
    expect(b.feet.steps.active).toBe(true);
    let gap = Infinity;
    for (let t = 0; t < 0.5; t += DT) {
      b.feet.turning(false, false, false);
      pose(b.bones);
      b.group.updateMatrixWorld(true);
      const clip = at(b.r.foot);
      b.feet.update(DT, turnBone);
      gap = at(b.r.foot).distanceTo(clip);
    }
    expect(b.feet.steps.active).toBe(false);
    expect(gap).toBeLessThan(1e-3);
  });
});

describe('coming to a stop out of a run', () => {
  const DT = 1 / 60;

  it('steps the foot it is told first, then the other, then stands', () => {
    for (const first of [0, 1]) {
      const steps = new TurnSteps();
      steps.settle(first);
      const off: [number, number] = [0.3, 0.3];
      const landed: number[] = [];
      for (let t = 0; t < 1 && steps.active; t += DT) {
        const k = steps.step(DT, false, false, off);
        expect(steps.liftOf(0) > 0 && steps.liftOf(1) > 0).toBe(false);
        if (k >= 0) {
          landed.push(k);
          off[k] = 0;
        }
      }
      expect(landed).toEqual([first, 1 - first]);
      expect(steps.active).toBe(false);
    }
  });

  /** A run's long stride: the left leg swung forward, the right back, the left foot a little higher. */
  const stride = (b: ReturnType<typeof bodyOnFeet>): void => {
    pose(b.bones);
    b.l.thigh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.6);
    b.r.thigh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.45);
  };

  it('holds the feet where the stride left them, within reach, and steps them one by one into the stance', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, true);
    for (let t = 0; t < 1; t += DT) {
      b.feet.turning(false, false, false);
      stride(b);
      b.feet.update(DT, turnBone);
    }
    // Stopped: the clips go over to standing at once here, the feet stay and step.
    b.feet.turning(false, false, true);
    b.feet.settle();
    let first = -1, heldMoved = 0, held: THREE.Vector3 | null = null;
    for (let t = 0; t < 1; t += DT) {
      b.feet.turning(false, false, true);
      pose(b.bones);
      b.feet.update(DT, turnBone);
      const swing = b.feet.steps.swing;
      if (first < 0 && swing >= 0) first = swing;
      if (swing === first) {
        // The other foot stands where it was held until the first comes down, no further out than it can reach.
        const other = first === 0 ? b.r.foot : b.l.foot;
        held ??= at(other);
        heldMoved = Math.max(heldMoved, at(other).distanceTo(held));
        expect(Math.hypot(held.x, held.z)).toBeLessThan(SETTLE.reach + 0.02);
      }
    }
    expect(first).toBe(0);
    expect(heldMoved).toBeLessThan(1e-3);
    expect(b.feet.steps.active).toBe(false);
    // Both feet then stand where the clip has them.
    pose(b.bones);
    b.group.updateMatrixWorld(true);
    const clipL = at(b.l.foot), clipR = at(b.r.foot);
    b.feet.update(DT, turnBone);
    expect(at(b.l.foot).distanceTo(clipL)).toBeLessThan(1e-3);
    expect(at(b.r.foot).distanceTo(clipR)).toBeLessThan(1e-3);
  });

  it('is given up if the body moves off again', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, true);
    settle(b.feet, b.bones);
    b.feet.turning(false, false, true);
    b.feet.settle();
    b.feet.update(DT, turnBone);
    b.feet.turning(false, false, false);
    b.feet.update(DT, turnBone);
    expect(b.feet.steps.active).toBe(false);
  });
});

describe('reaching down for the ground in the air', () => {
  /** What a jump's clip does: the knees drawn up in front, the shins folded back under them. */
  const tuck = (bones: THREE.Object3D[]): void => {
    pose(bones);
    for (const b of bones) {
      if (b.name.startsWith('thigh')) b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.0);
      if (b.name.startsWith('calf')) b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.8);
    }
  };
  const fly = (feet: Feet, bones: THREE.Object3D[], seconds: number, share: number): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      tuck(bones);
      feet.reachDown(share);
      feet.update(1 / 60, turnBone);
    }
  };
  /** How far each ankle is under its hip, and ahead of it, in metres. */
  const under = (b: ReturnType<typeof bodyOnFeet>): Array<{ down: number; ahead: number }> =>
    [b.l, b.r].map((leg) => ({ down: at(leg.thigh).y - at(leg.foot).y, ahead: at(leg.foot).z - at(leg.thigh).z }));

  it('leaves the legs tucked as the clips have them while not reaching', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, false);
    fly(b.feet, b.bones, 1.5, 0);
    for (const leg of under(b)) expect(leg.down).toBeLessThan(0.6);
  });

  it('straightens the legs to reach down under the hips, a little ahead', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, false);
    fly(b.feet, b.bones, 1.5, 1);
    expect(b.feet.holding).toBe(0);
    for (const leg of under(b)) {
      expect(leg.down).toBeCloseTo(0.9 * REACH_DOWN.straight, 2);
      expect(leg.ahead).toBeGreaterThan(0.9 * REACH_DOWN.ahead * 0.5);
      expect(leg.ahead).toBeLessThan(0.9 * REACH_DOWN.ahead * 2);
    }
    // Half of it, about half way.
    fly(b.feet, b.bones, 0.1, 0.5);
    for (const leg of under(b)) expect(leg.down).toBeGreaterThan(0.55);
    for (const leg of under(b)) expect(leg.down).toBeLessThan(0.8);
  });

  it('reaches already while the feet are still easing off the ground', () => {
    const b = bodyOnFeet();
    b.feet.standOn(LEVEL, true);
    settle(b.feet, b.bones);
    b.feet.standOn(LEVEL, false);
    fly(b.feet, b.bones, 0.1, 1);
    expect(b.feet.holding).toBeGreaterThan(0.2);
    for (const leg of under(b)) expect(leg.down).toBeCloseTo(0.9 * REACH_DOWN.straight, 2);
  });
});

describe('putting the body into a blow', () => {
  /** Where a foot points, flat: its bone's own +z in the world. */
  const pointing = (o: THREE.Object3D): THREE.Vector3 => new THREE.Vector3(0, 0, 1).applyQuaternion(turnOf(o)).setY(0).normalize();

  it('lowers the hips, moves them forward and turns them, both feet standing where and as they stood', () => {
    const { group, bones, feet, l, r } = bodyOnFeet();
    group.rotation.y = 0.7;
    group.updateMatrixWorld(true);
    pose(bones);
    const ankles = [at(l.foot), at(r.foot)], ways = [pointing(l.foot), pointing(r.foot)];
    const pelvis = group.getObjectByName('pelvis')!;
    const hipsAt = at(pelvis), hipsWay = new THREE.Vector3(1, 0, 0).applyQuaternion(turnOf(pelvis));
    feet.standOn(LEVEL, true);
    settle(feet, bones);
    feet.lunge(0.07, 0.12, 0.3);
    settle(feet, bones, 0.05);
    const moved = at(pelvis).sub(hipsAt);
    expect(moved.y).toBeCloseTo(-0.07, 3);
    // Forward is the way the body faces: +z turned with the group.
    const ahead = new THREE.Vector3(Math.sin(0.7), 0, Math.cos(0.7));
    expect(moved.dot(ahead)).toBeCloseTo(0.12, 3);
    // Turned to the left: about the up line, by the turn asked for.
    const way = new THREE.Vector3(1, 0, 0).applyQuaternion(turnOf(pelvis));
    expect(Math.atan2(hipsWay.clone().cross(way).y, hipsWay.dot(way))).toBeCloseTo(0.3, 3);
    expect(at(l.foot).distanceTo(ankles[0]!)).toBeLessThan(2e-3);
    expect(at(r.foot).distanceTo(ankles[1]!)).toBeLessThan(2e-3);
    expect(pointing(l.foot).angleTo(ways[0]!)).toBeLessThan(0.06);
    expect(pointing(r.foot).angleTo(ways[1]!)).toBeLessThan(0.06);
  });

  it('stands as it did once the blow is over', () => {
    const { root, bones, feet } = bodyOnFeet();
    feet.standOn(LEVEL, true);
    settle(feet, bones);
    feet.lunge(0.07, 0.12, -0.3);
    settle(feet, bones, 0.1);
    feet.lunge(0, 0, 0);
    settle(feet, bones, 0.05);
    expect(root.position.x).toBe(0);
    expect(root.position.z).toBe(0);
    expect(root.position.y).toBeCloseTo(0, 6);
  });

  it('rocks the hips across the ground and down from a heavy blow, both feet where they stood', () => {
    const { group, bones, feet, l, r } = bodyOnFeet();
    group.rotation.y = -1.1;
    group.updateMatrixWorld(true);
    pose(bones);
    const ankles = [at(l.foot), at(r.foot)];
    const pelvis = group.getObjectByName('pelvis')!;
    const hipsAt = at(pelvis);
    feet.standOn(LEVEL, true);
    settle(feet, bones);
    feet.rock(0.05, -0.03, 0.02);
    settle(feet, bones, 0.05);
    const moved = at(pelvis).sub(hipsAt);
    expect(moved.x).toBeCloseTo(0.05, 3);
    expect(moved.z).toBeCloseTo(-0.03, 3);
    expect(moved.y).toBeCloseTo(-0.02, 3);
    expect(at(l.foot).distanceTo(ankles[0]!)).toBeLessThan(2e-3);
    expect(at(r.foot).distanceTo(ankles[1]!)).toBeLessThan(2e-3);
  });

  it('puts nothing into it in the air', () => {
    const { root, bones, feet } = bodyOnFeet();
    feet.lunge(0.07, 0.12, 0.3);
    feet.rock(0.05, 0.05, 0.02);
    settle(feet, bones);
    expect(root.position.x).toBe(0);
    expect(root.position.y).toBe(0);
    expect(root.position.z).toBe(0);
  });
});
