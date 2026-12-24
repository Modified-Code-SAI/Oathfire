import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DECAL_KINDS, Decals, createMapSurfaceProbe, decalMaterial } from './decals';
import { Effects, type Ground } from './fx';

const flatGround: Ground = () => 0;
const steppedGround: Ground = (x) => (x > 5 ? 2 : 0.5);
const UP = { x: 0, y: 1, z: 0 };

const readDecalAttr = (decals: Decals, slot: number): [number, number, number, number] => {
  const attr = decals.mesh.geometry.getAttribute('aDecal') as THREE.InstancedBufferAttribute;
  const arr = attr.array as Float32Array;
  const o = slot * 4;
  return [arr[o]!, arr[o + 1]!, arr[o + 2]!, arr[o + 3]!];
};

const readMatrixPosAndNormal = (decals: Decals, slot: number): { pos: THREE.Vector3; normal: THREE.Vector3 } => {
  const mat = new THREE.Matrix4();
  decals.mesh.getMatrixAt(slot, mat);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  mat.decompose(pos, quat, scale);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
  return { pos, normal };
};

describe('persistent battle decals', () => {
  it('wraps around cleanly as a FIFO ring buffer when spawning past capacity', () => {
    const scene = new THREE.Group();
    const decals = new Decals(scene, flatGround, 16);
    for (let i = 0; i < 25; i++) {
      decals.spawn(i < 16 ? 'scorch' : 'frost', { x: i, y: 0, z: 0 }, UP, 1.2);
    }
    expect(decals.capacity).toBe(16);
    expect(decals.activeCount).toBe(16);
    expect(decals.mesh.count).toBe(16);
    expect(decals.mesh.visible).toBe(true);
    // Slots 0..8 were overwritten by the 9 newest 'frost' spawns (kind 1); slots 9..15 still hold 'scorch' (kind 0).
    for (let i = 0; i < 9; i++) expect(readDecalAttr(decals, i)[0]).toBe(1);
    for (let i = 9; i < 16; i++) expect(readDecalAttr(decals, i)[0]).toBe(0);
    decals.dispose();
  });

  it('enforces capacity tiers 0, 16, 32 and 64 accurately', () => {
    const scene = new THREE.Group();
    const off = new Decals(scene, flatGround, 0);
    off.spawn('scorch', { x: 0, y: 0, z: 0 }, UP, 1.5);
    expect(off.activeCount).toBe(0);
    expect(off.mesh.count).toBe(0);
    expect(off.mesh.visible).toBe(false);
    off.dispose();

    for (const cap of [16, 32, 64]) {
      const d = new Decals(scene, flatGround, cap);
      for (let i = 0; i < cap + 10; i++) d.spawn('scorch', { x: i, y: 0, z: 0 }, UP, 1);
      expect(d.capacity).toBe(cap);
      expect(d.activeCount).toBe(cap);
      expect(d.mesh.count).toBe(cap);
      d.dispose();
    }
  });

  it('compacts newest decals when shrinking capacity and fills newly exposed slots when growing', () => {
    const scene = new THREE.Group();
    const decals = new Decals(scene, flatGround, 32);
    // First 8 scorch, next 16 frost -> shrinking to 16 should keep all 16 newest (frost).
    for (let i = 0; i < 8; i++) decals.spawn('scorch', { x: i, y: 0, z: 0 }, UP, 1);
    for (let i = 0; i < 16; i++) decals.spawn('frost', { x: 10 + i, y: 0, z: 0 }, UP, 1);
    expect(decals.activeCount).toBe(24);

    decals.setCapacity(16);
    expect(decals.capacity).toBe(16);
    expect(decals.activeCount).toBe(16);
    for (let i = 0; i < 16; i++) expect(readDecalAttr(decals, i)[0]).toBe(1);

    // Growing 16 -> 64 preserves existing 16 and fills slots 16..63 before wrapping.
    decals.setCapacity(64);
    expect(decals.capacity).toBe(64);
    expect(decals.activeCount).toBe(16);
    decals.spawn('lightning', { x: 50, y: 0, z: 0 }, UP, 1);
    expect(decals.activeCount).toBe(17);
    expect(readDecalAttr(decals, 0)[0]).toBe(1);
    expect(readDecalAttr(decals, 16)[0]).toBe(2);

    // Shrinking to 0 clears all active decals and hides the mesh; growing back to 32 accepts fresh spawns.
    decals.setCapacity(0);
    expect(decals.activeCount).toBe(0);
    expect(decals.mesh.visible).toBe(false);
    decals.setCapacity(32);
    decals.spawn('gouge', { x: 1, y: 0, z: 1 }, UP, 1);
    expect(decals.activeCount).toBe(1);
    expect(decals.mesh.visible).toBe(true);
    decals.dispose();
  });

  it('holds full opacity for 70% of life, fades smoothly over the final 30%, and expires cleanly', () => {
    const scene = new THREE.Group();
    const decals = new Decals(scene, flatGround, 16);
    decals.spawn('frost', { x: 0, y: 0, z: 0 }, UP, 1.5, 10);

    decals.update(5); // 50% elapsed -> still full alpha
    expect(readDecalAttr(decals, 0)[1]).toBeCloseTo(1, 5);

    decals.update(2); // 70% elapsed -> right at fade start
    expect(readDecalAttr(decals, 0)[1]).toBeCloseTo(1, 5);

    decals.update(1.5); // 85% elapsed -> halfway through final 30%
    const midAlpha = readDecalAttr(decals, 0)[1];
    expect(midAlpha).toBeGreaterThan(0.45);
    expect(midAlpha).toBeLessThan(0.55);

    decals.update(1.6); // expired
    expect(decals.activeCount).toBe(0);
    expect(decals.mesh.count).toBe(0);
    expect(decals.mesh.visible).toBe(false);
    decals.dispose();
  });

  it('cools glowing scorch embers monotonically over 2.2–3.6 s while keeping soot visible', () => {
    const scene = new THREE.Group();
    const decals = new Decals(scene, flatGround, 16);
    decals.spawn('scorch', { x: 0, y: 0, z: 0 }, UP, 1.8);
    expect(readDecalAttr(decals, 0)[2]).toBe(1);

    decals.update(1.2);
    const heatAt12 = readDecalAttr(decals, 0)[2];
    expect(heatAt12).toBeGreaterThan(0.4);
    expect(heatAt12).toBeLessThan(0.75);

    decals.update(1.2); // t = 2.4 s
    const heatAt24 = readDecalAttr(decals, 0)[2];
    expect(heatAt24).toBeLessThan(heatAt12);

    decals.update(1.4); // t = 3.8 s (past max scorch ember cooling range, soot still visible under 4.5 s life)
    const [, alphaAt38, heatAt38] = readDecalAttr(decals, 0);
    expect(heatAt38).toBe(0);
    expect(alphaAt38).toBeGreaterThan(0);
    expect(decals.activeCount).toBe(1);
    decals.dispose();
  });

  it('encodes all 6 DecalKinds with distinct shader kind indices', () => {
    const scene = new THREE.Group();
    const decals = new Decals(scene, flatGround, 16);
    DECAL_KINDS.forEach((kind, idx) => {
      decals.spawn(kind, { x: idx * 2, y: 0, z: 0 }, UP, 1);
      expect(readDecalAttr(decals, idx)[0]).toBe(idx);
    });
    expect(decals.activeCount).toBe(6);
    decals.dispose();
  });

  it('snaps ground decals to terrain height and orients wall/antiparallel/ceiling normals accurately', () => {
    const scene = new THREE.Group();
    const decals = new Decals(scene, steppedGround, 16);

    // Ground decal snaps to steppedGround(8) === 2 plus lift.
    decals.spawn('scorch', { x: 8, y: 2.3, z: 0 }, { x: 0, y: 1, z: 0 }, 1.2);
    const g = readMatrixPosAndNormal(decals, 0);
    expect(g.pos.y).toBeGreaterThan(2.02);
    expect(g.pos.y).toBeLessThan(2.04);
    expect(g.normal.dot(new THREE.Vector3(0, 1, 0))).toBeGreaterThan(0.999);

    // Wall (+X) does NOT snap to ground Y and aligns +Z to +X.
    decals.spawn('gouge', { x: 3, y: 4.5, z: 1 }, { x: 1, y: 0, z: 0 }, 1);
    const wx = readMatrixPosAndNormal(decals, 1);
    expect(wx.pos.y).toBeCloseTo(4.5, 4);
    expect(wx.pos.x).toBeGreaterThan(3.02);
    expect(wx.normal.dot(new THREE.Vector3(1, 0, 0))).toBeGreaterThan(0.999);

    // Antiparallel wall (-Z) aligns +Z cleanly to -Z without NaN.
    decals.spawn('lightning', { x: 1, y: 3.2, z: 5 }, { x: 0, y: 0, z: -1 }, 1);
    const wz = readMatrixPosAndNormal(decals, 2);
    expect(wz.pos.y).toBeCloseTo(3.2, 4);
    expect(wz.pos.z).toBeLessThan(4.98);
    expect(wz.normal.dot(new THREE.Vector3(0, 0, -1))).toBeGreaterThan(0.999);

    // Ceiling (-Y) aligns +Z to -Y.
    decals.spawn('frost', { x: 0, y: 6, z: 0 }, { x: 0, y: -1, z: 0 }, 1);
    const ceil = readMatrixPosAndNormal(decals, 3);
    expect(ceil.pos.y).toBeLessThan(5.98);
    expect(ceil.normal.dot(new THREE.Vector3(0, -1, 0))).toBeGreaterThan(0.999);

    decals.dispose();
  });

  it('shares one keepShaders-compliant singleton ShaderMaterial with polygonOffset and zero buffer reallocations', () => {
    const scene = new THREE.Group();
    const d1 = new Decals(scene, flatGround, 32);
    const d2 = new Decals(scene, flatGround, 16);

    const mat = decalMaterial();
    expect(d1.mesh.material).toBe(mat);
    expect(d2.mesh.material).toBe(mat);
    expect(mat.userData.shared).toBe(true);
    expect(mat.polygonOffset).toBe(true);

    const meshRef = d1.mesh;
    const geoRef = d1.mesh.geometry;
    const matArrRef = d1.mesh.instanceMatrix.array;
    const attrArrRef = (d1.mesh.geometry.getAttribute('aDecal') as THREE.InstancedBufferAttribute).array;

    for (let i = 0; i < 100; i++) {
      d1.spawn(DECAL_KINDS[i % DECAL_KINDS.length]!, { x: i, y: 0, z: 0 }, UP, 1);
      d1.update(0.1);
    }
    for (const cap of [16, 64, 32, 0, 32]) {
      d1.setCapacity(cap);
      d1.spawn('scorch', { x: 0, y: 0, z: 0 }, UP, 1);
    }

    expect(d1.mesh).toBe(meshRef);
    expect(d1.mesh.geometry).toBe(geoRef);
    expect(d1.mesh.instanceMatrix.array).toBe(matArrRef);
    expect((d1.mesh.geometry.getAttribute('aDecal') as THREE.InstancedBufferAttribute).array).toBe(attrArrRef);

    d1.reset();
    expect(d1.activeCount).toBe(0);
    d1.spawn('blight', { x: 0, y: 0, z: 0 }, UP, 1);
    expect(d1.activeCount).toBe(1);

    d1.dispose();
    expect(d1.group.parent).toBeNull();
    // Singleton material remains intact for d2.
    d2.spawn('consecrate', { x: 1, y: 0, z: 1 }, UP, 1);
    expect(d2.activeCount).toBe(1);
    expect(d2.mesh.material).toBe(mat);
    d2.dispose();
  });

  it('rejects mid-air and barrier hits, aligns sloped normals, and clamps decal radius at ledges via createMapSurfaceProbe', () => {
    const scene = new THREE.Group();
    // Mock map geometry: a 10x10 horizontal ledge at y=2 for x in [-5, 5], z in [-5, 5],
    // a 30-degree ramp for x in [10, 20], and a narrow 0.15m beam at x in [30, 30.15].
    const slopeNormal = new THREE.Vector3(-0.5, Math.sqrt(3) / 2, 0).normalize();
    const raycast = (origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number) => {
      // Check horizontal ledge at y = 2 when ray goes downward.
      if (dir.y < -0.5) {
        if (origin.x >= -5 && origin.x <= 5 && origin.z >= -5 && origin.z <= 5 && origin.y >= 2) {
          const dist = (origin.y - 2) / -dir.y;
          if (dist >= 0 && dist <= maxDist) return { distance: dist, normal: { x: 0, y: 1, z: 0 } };
        }
        // 30-degree ramp at x in [10, 20], y = (x - 10) * tan(30°).
        if (origin.x >= 10 && origin.x <= 20 && Math.abs(origin.z) <= 5) {
          const surfY = (origin.x - 10) * Math.tan(Math.PI / 6);
          const dist = (origin.y - surfY) / -dir.y;
          if (dist >= 0 && dist <= maxDist) return { distance: dist, normal: { x: slopeNormal.x, y: slopeNormal.y, z: slopeNormal.z } };
        }
        // Thin 0.15m rail at x in [30, 30.15], y = 2.
        if (origin.x >= 30 && origin.x <= 30.15 && Math.abs(origin.z) <= 5 && origin.y >= 2) {
          const dist = (origin.y - 2) / -dir.y;
          if (dist >= 0 && dist <= maxDist) return { distance: dist, normal: { x: 0, y: 1, z: 0 } };
        }
      }
      // Also support rays cast along -slopeNormal onto the ramp.
      if (dir.x > 0.2 && dir.y < -0.5 && origin.x >= 9 && origin.x <= 21 && Math.abs(origin.z) <= 5) {
        const num = (origin.x - 10) * slopeNormal.x + origin.y * slopeNormal.y;
        const den = -(dir.x * slopeNormal.x + dir.y * slopeNormal.y);
        if (den > 1e-4) {
          const dist = num / den;
          const hx = origin.x + dir.x * dist;
          if (dist >= 0 && dist <= maxDist && hx >= 10 && hx <= 20) {
            return { distance: dist, normal: { x: slopeNormal.x, y: slopeNormal.y, z: slopeNormal.z } };
          }
        }
      }
      return null;
    };

    const barriers = [{ pos: { x: 0, y: 3, z: 0 }, yaw: 0, halfWidth: 2, halfHeight: 1.5 }];
    const probe = createMapSurfaceProbe(raycast, () => barriers);
    const decals = new Decals(scene, flatGround, 16, probe);

    // 1. Mid-air point with no map surface nearby is rejected completely.
    decals.spawn('scorch', { x: 0, y: 10, z: 0 }, UP, 1.5);
    expect(decals.activeCount).toBe(0);

    // 2. Point on an active dynamic barrier is rejected (never leaves mid-air sticker when barrier breaks).
    decals.spawn('scorch', { x: 0, y: 2.02, z: 0 }, UP, 1.0);
    expect(decals.activeCount).toBe(0);

    // 3. Point near ledge edge (x=4.5, 0.5m from x=5 drop-off) clamps radius so it never overhangs!
    decals.spawn('scorch', { x: 4.5, y: 2.0, z: 0 }, UP, 2.2);
    expect(decals.activeCount).toBe(1);
    const edgeMat = new THREE.Matrix4();
    decals.mesh.getMatrixAt(0, edgeMat);
    const edgeScale = new THREE.Vector3();
    edgeMat.decompose(new THREE.Vector3(), new THREE.Quaternion(), edgeScale);
    // Mesh diameter is radius*2 (plane is 2x2? No, PlaneGeometry(1,1) scaled by radius*2 -> radius <= 0.5 => scale.x <= 1.05).
    expect(edgeScale.x / 2).toBeLessThanOrEqual(0.55);
    expect(edgeScale.x / 2).toBeGreaterThanOrEqual(0.22);

    // 4. Point on a 30-degree ramp aligns to the true slope normal instead of sticking out horizontally!
    const rampY = (15 - 10) * Math.tan(Math.PI / 6);
    decals.spawn('frost', { x: 15, y: rampY, z: 0 }, UP, 1.4);
    expect(decals.activeCount).toBe(2);
    const slope = readMatrixPosAndNormal(decals, 1);
    expect(slope.normal.dot(slopeNormal)).toBeGreaterThan(0.99);

    // 5. Surface narrower than 0.22m radius (0.15m rail) is skipped cleanly.
    decals.spawn('gouge', { x: 30.07, y: 2.0, z: 0 }, UP, 1.0);
    expect(decals.activeCount).toBe(2);

    decals.dispose();
  });
});

describe('Effects dynamic spell light pool & quality scaling', () => {
  type LightSlot = { light: THREE.PointLight; life: number; holder: number };
  const lightsOf = (fx: Effects): LightSlot[] => (fx as unknown as { lights: LightSlot[] }).lights;

  it('mutates the shared lights array in place across quality switches so Theatre replay references stay valid', () => {
    const world = new THREE.Group();
    const liveFx = new Effects(world, [], flatGround);
    const replayGroup = new THREE.Group();
    const replayFx = new Effects(replayGroup, [], flatGround, liveFx);

    const sharedArrayRef = lightsOf(liveFx);
    expect(lightsOf(replayFx)).toBe(sharedArrayRef);

    liveFx.setQuality({ spellLights: 4, particles: 1.0 });
    expect(lightsOf(liveFx)).toBe(sharedArrayRef);
    expect(lightsOf(replayFx)).toBe(sharedArrayRef);
    expect(sharedArrayRef).toHaveLength(4);
    expect(replayFx.scaleCount(10)).toBe(10);

    liveFx.setQuality({ spellLights: 2, particles: 0.85 });
    expect(sharedArrayRef).toHaveLength(2);
    expect(replayFx.scaleCount(10)).toBe(9);

    // spellLights: 0 (lowest/low) empties the pool without throwing on flashLight / glowLight / ambientLight.
    liveFx.setQuality({ spellLights: 0, particles: 0.45 });
    expect(sharedArrayRef).toHaveLength(0);
    expect(replayFx.scaleCount(10)).toBe(5);
    expect(() => liveFx.flashLight(new THREE.Vector3(), 0xff8800, 30, 0.2)).not.toThrow();
    expect(() => liveFx.glowLight(5, new THREE.Vector3(), 0xff8800, 12, 0.1)).not.toThrow();
    expect(() => liveFx.ambientLight(10001, new THREE.Vector3(), 0xff8800, 10, 0.08)).not.toThrow();

    // Growing back to 4 restores full pool and ambientLight reserves flash slots.
    liveFx.setQuality({ spellLights: 4, particles: 1.0 });
    expect(sharedArrayRef).toHaveLength(4);
    liveFx.ambientLight(10001, new THREE.Vector3(1, 1, 1), 0xff8800, 10, 0.08);
    liveFx.ambientLight(10002, new THREE.Vector3(2, 1, 1), 0xff8800, 10, 0.08);
    liveFx.ambientLight(10003, new THREE.Vector3(3, 1, 1), 0xff8800, 10, 0.08);
    const heldAmbient = sharedArrayRef.filter((s) => s.holder >= 10000).length;
    expect(heldAmbient).toBe(2); // Half of 4 reserved for flashLight bursts
  });
});
