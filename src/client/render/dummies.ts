// Straw training dummies. Each one leans away from a hit, flashes, ices over
// when rooted, bursts into straw when defeated and pops back in on return.
// Enemies always carry a red outline, as the art rules require.

import * as THREE from 'three';
import type { Sim } from '../../sim/sim';
import type { Unit } from '../../sim/types';
import { Batcher, blobGeo, chunkyBox, coneGeo, cylinderGeo, flat } from './geo';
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
  body: THREE.Group;
  ice: THREE.Group;
  materials: Glowing[];
  lean: THREE.Vector2;
  leanVel: THREE.Vector2;
  flash: number;
  frost: number;
  /** 0 when gone, 1 when fully present. */
  presence: number;
  popTime: number;
}

/**
 * A straw dummy. `real` builds it from photographed sacking, timber and straw, to stand beside the hero
 * models; otherwise it is the painted storybook doll.
 */
const buildDummy = (tough: boolean, onRail: boolean, real: boolean): { root: THREE.Group; body: THREE.Group; ice: THREE.Group; materials: Glowing[] } => {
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
  const outlineMat = real ? outlineMaterial(0.006, new THREE.Color(1.15, 0.1, 0.06)) : outlineMaterial(0.026, new THREE.Color(1.9, 0.16, 0.1));
  for (const mesh of [...body.children] as THREE.Mesh[]) {
    const shell = new THREE.Mesh(mesh.geometry, outlineMat);
    shell.name = 'outline';
    body.add(shell);
  }

  const ice = new THREE.Group();
  // The same crystal the Frost Ring grows, closed around the dummy's foot.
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

  root.add(standGroup, body, ice);
  if (tough) body.scale.setScalar(1.22);
  return { root, body, ice, materials: Object.values(mats) };
};

export class DummyVisuals {
  private readonly views = new Map<number, DummyView>();
  private readonly tmp = new THREE.Vector3();
  private warmFrames = 4;

  constructor(private readonly scene: THREE.Scene, sim: Sim, real = false) {
    for (const unit of sim.units) {
      if (!unit.dummy) continue;
      const built = buildDummy(unit.dummy.tough, unit.dummy.spawn.rail !== undefined, real);
      built.root.rotation.y = unit.yaw;
      scene.add(built.root);
      this.views.set(unit.id, {
        unit,
        ...built,
        lean: new THREE.Vector2(),
        leanVel: new THREE.Vector2(),
        flash: 0,
        frost: 0,
        presence: 1,
        popTime: 1,
      });
    }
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

  update(sim: Sim, alpha: number, dt: number): void {
    if (this.warmFrames > 0) this.warmFrames--;
    for (const v of this.views.values()) {
      const u = v.unit;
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
      const base = u.dummy!.tough ? 1.22 : 1;
      v.root.visible = v.presence > 0.02;
      v.body.scale.setScalar(base * Math.max(0.001, v.presence));

      // A damped spring pulls the lean back to upright.
      const stiffness = 90, damping = 9;
      v.leanVel.x += (-v.lean.x * stiffness - v.leanVel.x * damping) * dt;
      v.leanVel.y += (-v.lean.y * stiffness - v.leanVel.y * damping) * dt;
      v.lean.x = THREE.MathUtils.clamp(v.lean.x + v.leanVel.x * dt, -0.6, 0.6);
      v.lean.y = THREE.MathUtils.clamp(v.lean.y + v.leanVel.y * dt, -0.6, 0.6);
      v.body.rotation.set(v.lean.x, 0, v.lean.y);

      v.flash = Math.max(0, v.flash - dt * 7);
      const frozen = sim.isFrozen(u) && u.alive;
      v.frost += ((frozen ? 1 : 0) - v.frost) * Math.min(1, dt * 10);
      // Shown (tiny) for the first few frames so the ice shader is built before it is needed.
      v.ice.visible = v.frost > 0.03 || this.warmFrames > 0;
      v.ice.scale.set(1, Math.max(0.01, v.frost), 1);
      const f = v.flash * v.flash;
      for (const m of v.materials) {
        m.emissive.setRGB(f * 1.1 + v.frost * 0.1, f * 0.95 + v.frost * 0.3, f * 0.8 + v.frost * 0.6);
      }
    }
  }

  /** Takes every dummy out of the world. */
  dispose(): void {
    for (const v of this.views.values()) this.scene.remove(v.root);
    this.views.clear();
  }

  /** Where straw should burst from when a dummy is defeated. */
  center(unitId: number): THREE.Vector3 | null {
    const v = this.views.get(unitId);
    return v ? this.tmp.set(v.unit.pos.x, v.unit.pos.y + v.unit.height * 0.6, v.unit.pos.z) : null;
  }
}
