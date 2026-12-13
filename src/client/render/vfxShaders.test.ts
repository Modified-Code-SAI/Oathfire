import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LightningArc, jaggedPath, lightningMaterial } from './lightning';
import { RibbonTrail, ribbonMaterial } from './ribbon';
import { ShardParticles, StreakParticles, shardMaterial, streakMaterial } from './streaks';
import {
  AegisDome,
  DOME_HITS,
  ZONE_STYLE,
  createBasaltSlabGeo,
  createBoneRibGeo,
  createBoneSpearGeo,
  createCaltropGeo,
  createFlaskGeo,
  createHammerHeadGeo,
  createPrismBoltGeo,
  createShockTorusGeo,
  createSlashGeo,
  createThornGeo,
  createWingGeo,
  energyBeamMaterial,
  keptAegisDomeMaterial,
  shieldPaneMaterial,
  shockRingMaterial,
  slashMaterial,
  zoneSurfaceMaterial,
} from './vfxShaders';

const fakeCompile = (mat: THREE.MeshBasicMaterial) => {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>',
  };
  mat.onBeforeCompile(shader as never, null as never);
  return shader;
};

describe('AAA VFX shaders and keepShaders invariants', () => {
  it('assigns stable customProgramCacheKeys and patches GLSL cleanly for all onBeforeCompile spell shaders', () => {
    const slash = slashMaterial([1, 0.6, 0.2], [1, 0.9, 0.6]);
    expect(slash.material.customProgramCacheKey()).toBe('vfx-slash');
    const slashShader = fakeCompile(slash.material);
    expect(slashShader.vertexShader).toContain('vSlashUv');
    expect(slashShader.fragmentShader).toContain('slashAge');
    slash.material.dispose();

    const beam = energyBeamMaterial([1, 0.5, 0.1], [1, 0.9, 0.6]);
    expect(beam.material.customProgramCacheKey()).toBe('vfx-energy-beam');
    const beamShader = fakeCompile(beam.material);
    expect(beamShader.vertexShader).toContain('vEbAxis');
    expect(beamShader.fragmentShader).toContain('ebTwist');
    beam.material.dispose();

    const shock = shockRingMaterial([0.4, 0.8, 1.0], [1, 1, 1]);
    expect(shock.material.customProgramCacheKey()).toBe('vfx-shock-ring');
    const shockShader = fakeCompile(shock.material);
    expect(shockShader.vertexShader).toContain('vSrNormal');
    expect(shockShader.fragmentShader).toContain('srAge');
    shock.material.dispose();

    for (const style of Object.values(ZONE_STYLE)) {
      const zone = zoneSurfaceMaterial([0.4, 0.8, 0.4], [0.9, 1, 0.8], [1, 0.4, 0.2], style, false);
      expect(zone.material.customProgramCacheKey()).toBe('vfx-zone-surface');
      const zoneShader = fakeCompile(zone.material);
      expect(zoneShader.fragmentShader).toContain('zStyle');
      zone.material.dispose();
    }

    const pane = shieldPaneMaterial([0.6, 0.8, 1.0]);
    expect(pane.material.customProgramCacheKey()).toBe('vfx-shield-pane');
    const paneShader = fakeCompile(pane.material);
    expect(paneShader.fragmentShader).toContain('paneStruck');
    pane.material.dispose();
  });

  it('keeps singleton ShaderMaterials marked userData.shared = true', () => {
    expect(keptAegisDomeMaterial().userData.shared).toBe(true);
    expect(ribbonMaterial().userData.shared).toBe(true);
    expect(lightningMaterial().userData.shared).toBe(true);
    expect(streakMaterial().userData.shared).toBe(true);
    expect(shardMaterial().userData.shared).toBe(true);
  });

  it('tracks AegisDome 3D impact ripples cleanly across DOME_HITS slots and expires them', () => {
    const dome = new AegisDome([1, 0.8, 0.3], [1, 0.95, 0.7]);
    const dir = new THREE.Vector3(1, 0.2, 0).normalize();
    for (let i = 0; i < DOME_HITS + 2; i++) {
      dome.struck(dir, 0.9);
    }
    dome.frame(1.0, 0.4, 0.5, 1.0, 0.1);
    const weights = dome.material.uniforms.domeHitWeights!.value as Float32Array;
    expect(weights.some((w) => w > 0)).toBe(true);
    dome.frame(2.0, 0.4, 0.0, 0.5, 1.0);
    expect(weights.every((w) => w === 0)).toBe(true);
    dome.material.dispose();
  });

  it('produces valid non-empty 3D geometries for all sculpted spell assets', () => {
    const geos = [
      createSlashGeo(),
      createShockTorusGeo(),
      createBoneRibGeo(),
      createBasaltSlabGeo(),
      createBoneSpearGeo(),
      createThornGeo(),
      createPrismBoltGeo(),
      createCaltropGeo(),
      createWingGeo(),
      createFlaskGeo(),
      createHammerHeadGeo(),
    ];
    for (const g of geos) {
      const pos = g.getAttribute('position');
      expect(pos.count).toBeGreaterThan(6);
      g.dispose();
    }
  });
});

describe('StreakParticles, ShardParticles, RibbonTrail, and LightningArc', () => {
  it('spawns, updates, expires, and resets StreakParticles and ShardParticles with zero reallocations', () => {
    const streaks = new StreakParticles(32);
    const shards = new ShardParticles(32);
    expect(streaks.activeCount).toBe(0);
    expect(shards.activeCount).toBe(0);

    for (let i = 0; i < 40; i++) {
      streaks.spawn({
        pos: new THREE.Vector3(i, 1, 0),
        vel: new THREE.Vector3(0, 5, 0),
        life: 0.5,
        width: 0.06,
        color: [1, 0.8, 0.2],
      });
      shards.spawn({
        pos: new THREE.Vector3(i, 1, 0),
        vel: new THREE.Vector3(1, 4, 0),
        life: 0.5,
        size: [0.15, 0.04],
        color: [0.7, 0.9, 1],
      });
    }
    expect(streaks.activeCount).toBe(32);
    expect(shards.activeCount).toBe(32);

    streaks.update(0.25);
    shards.update(0.25);
    expect(streaks.mesh.count).toBe(32);
    expect(shards.mesh.count).toBe(32);

    streaks.update(0.3);
    shards.update(0.3);
    expect(streaks.activeCount).toBe(0);
    expect(shards.activeCount).toBe(0);

    streaks.spawn({ pos: new THREE.Vector3(), vel: new THREE.Vector3(1, 0, 0), life: 1, width: 0.05, color: [1, 1, 1] });
    streaks.reset();
    expect(streaks.activeCount).toBe(0);
    shards.reset();
    expect(shards.activeCount).toBe(0);
  });

  it('builds and fades RibbonTrail geometry smoothly and cleans up on dispose', () => {
    const ribbon = new RibbonTrail(0.3, 0.2, [1, 0.9, 0.5], [1, 0.3, 0.1], 0.9, 12);
    expect(ribbon.mesh.visible).toBe(false);
    ribbon.step(new THREE.Vector3(0, 1, 0), 0.016);
    expect(ribbon.pointCount).toBe(1);
    ribbon.step(new THREE.Vector3(0, 1, 1), 0.016);
    ribbon.step(new THREE.Vector3(0, 1, 2), 0.016);
    expect(ribbon.mesh.visible).toBe(true);
    expect(ribbon.pointCount).toBe(3);

    // Fade out past maxAge
    ribbon.step(null, 0.4);
    expect(ribbon.pointCount).toBe(0);
    expect(ribbon.mesh.visible).toBe(false);
    ribbon.dispose();
  });

  it('builds branching LightningArc ribbons from jagged paths and updates alpha', () => {
    const from = new THREE.Vector3(0, 10, 0);
    const to = new THREE.Vector3(0, 0, 0);
    const arc = new LightningArc(8);
    const count = jaggedPath(
      arc,
      from,
      to,
      1.2,
      (lo, hi) => (lo + hi) * 0.5,
      (out) => out.set(1, 0, 0),
    );
    expect(count).toBe(9);
    expect(arc.points[0]!.distanceTo(from)).toBeLessThan(1e-5);
    expect(arc.points[count - 1]!.distanceTo(to)).toBeLessThan(1e-5);

    arc.commit(count, 0.12, [0.5, 0.8, 1], 0.95);
    expect(arc.mesh.visible).toBe(true);
    arc.setAlpha(0.5);
    arc.dispose();
  });
});
