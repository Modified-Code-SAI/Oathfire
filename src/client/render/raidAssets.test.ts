import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_RAID_MOBS,
  RaidActors,
  type RaidBossRenderState,
  type RaidMobKind,
  type RaidMobRenderState,
} from './raidActors';
import {
  RAID_ASSET_KINDS,
  RAID_ASSET_MANIFEST,
  type RaidAssetKind,
  clearRaidAssetCache,
  createProceduralRaidRig,
  isRaidAssetCached,
  isRaidLoaderInitialized,
  loadRaidAsset,
  preloadRaidAssets,
  raidAssetUrl,
  setRaidDracoDecoderPath,
  setRaidGltfLoaderOverride,
} from './raidAssets';

/** Builds a minimal headless GLTF payload with a mesh, bone, and clip (no WebGL required). */
const makeMockGltf = (name: string, height = 2.0): GLTF => {
  const scene = new THREE.Group();
  scene.name = name;
  const geo = new THREE.BoxGeometry(0.8, height, 0.8);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x30333c, emissive: 0xff6a1a, emissiveIntensity: 0.8 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `${name}_mesh`;
  scene.add(mesh);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, height * 0.85, 0);
  scene.add(head);

  const idleTrack = new THREE.QuaternionKeyframeTrack('Head.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);
  const idleClip = new THREE.AnimationClip('Idle', 1, [idleTrack]);
  const attackClip = new THREE.AnimationClip('Attack', 0.8, [idleTrack.clone()]);
  return { scene, animations: [idleClip, attackClip] } as unknown as GLTF;
};

const makeBossState = (overrides: Partial<RaidBossRenderState> = {}): RaidBossRenderState => ({
  id: 9001,
  pos: { x: 0, y: 0, z: 0 },
  prevPos: { x: 0, y: 0, z: 0 },
  yaw: 0,
  hp: 10000,
  maxHp: 10000,
  shield: 0,
  stagger: 0,
  staggerMax: 100,
  staggeredTicks: 0,
  phase: 1,
  attack: 'idle',
  attackTick: 0,
  attackDuration: 60,
  alive: true,
  ...overrides,
});

const makeMobState = (id: number, kind: RaidMobKind, overrides: Partial<RaidMobRenderState> = {}): RaidMobRenderState => ({
  id,
  kind,
  pos: { x: id * 2, y: 0, z: -4 },
  prevPos: { x: id * 2, y: 0, z: -4 },
  yaw: 0.4,
  hp: 400,
  maxHp: 400,
  shield: kind === 'ashguardBulwark' ? 300 : 0,
  staggeredTicks: 0,
  attackTick: 0,
  alive: true,
  ...overrides,
});

afterEach(() => {
  setRaidGltfLoaderOverride(null);
  clearRaidAssetCache();
});

describe('Raid 3D asset manifest & mode-lazy contract', () => {
  it('never initializes loaders or fetches Raid assets at module boot', () => {
    expect(isRaidLoaderInitialized()).toBe(false);
    for (const kind of RAID_ASSET_KINDS) {
      expect(isRaidAssetCached(kind)).toBe(false);
    }
  });

  it('stays in exact 1:1 parity with tools/colab/manifest.json', () => {
    const manifestFile = resolve(process.cwd(), 'tools/colab/manifest.json');
    const disk = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
      drive: { inbox: string; outputs: string };
      assets: Array<{
        id: string;
        kind: RaidAssetKind;
        colabBasename: string;
        assetType: string;
        riggingBackend: string;
        expectedRigged: boolean;
        targetTris: number;
        targetHeight: number;
        maxBytes: number;
        publicUrl: string;
      }>;
    };

    expect(disk.drive.inbox).toBe('1qARBK_Q4iYSH4n1QhoXdO33nkW9rHFJh');
    expect(disk.drive.outputs).toBe('1p2SM1thjXLQKp2XWN-vD8g_7YzoAQrj3');
    expect(disk.assets).toHaveLength(6);

    for (const entry of disk.assets) {
      const clientSpec = RAID_ASSET_MANIFEST[entry.kind];
      expect(clientSpec).toBeDefined();
      expect(clientSpec.id).toBe(entry.id);
      expect(clientSpec.colabBasename).toBe(entry.colabBasename);
      expect(clientSpec.assetType).toBe(entry.assetType);
      expect(clientSpec.riggingBackend).toBe(entry.riggingBackend);
      expect(clientSpec.expectedRigged).toBe(entry.expectedRigged);
      expect(clientSpec.targetTris).toBe(entry.targetTris);
      expect(clientSpec.targetHeight).toBe(entry.targetHeight);
      expect(clientSpec.maxBytes).toBe(entry.maxBytes);
      expect(clientSpec.publicUrl).toBe(entry.publicUrl);
      expect(raidAssetUrl(entry.kind, './')).toBe(`./assets/raid/${entry.id}.glb`);
    }
  });
});

describe('Lazy asset caching & GLB / procedural fallback loading', () => {
  it('falls back cleanly to sculpted procedural rigs when .glb is unavailable and caches the promise', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('404 Not Found');
    });
    setRaidGltfLoaderOverride(fetcher);

    const [a, b] = await Promise.all([loadRaidAsset('ashenSovereign'), loadRaidAsset('ashenSovereign')]);
    const c = await loadRaidAsset('ashenSovereign');

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(expect.stringMatching(/assets\/raid\/ashen_sovereign\.glb$/));
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a.source).toBe('procedural');
    expect(isRaidAssetCached('ashenSovereign')).toBe(true);
    expect(isRaidAssetCached('cinderThrall')).toBe(false);

    const inst = a.createInstance();
    expect(inst.source).toBe('procedural');
    expect(inst.parts.weakpointCore).toBeDefined();
    inst.dispose();
  });

  it('loads and caches GLB models with AnimationMixer and Oathfire Skin when available', async () => {
    setRaidDracoDecoderPath('/custom-draco');
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('pyre_warden.glb')) return makeMockGltf('pyre_warden', 1.95);
      throw new Error('404');
    });
    setRaidGltfLoaderOverride(fetcher);

    const loaded = await loadRaidAsset('pyreWarden');
    expect(loaded.source).toBe('glb');
    expect(loaded.clips).toHaveLength(2);

    const inst1 = loaded.createInstance({ rimColor: 0xff4a36, rimStrength: 1.2 });
    const inst2 = loaded.createInstance();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(inst1.source).toBe('glb');
    expect(inst1.mixer).not.toBeNull();
    expect(inst1.parts.headPivot?.name).toBe('Head');
    expect(inst1.root).not.toBe(inst2.root);
    expect(inst1.skin.materials.length).toBeGreaterThan(0);

    inst1.dispose();
    inst2.dispose();
  });

  it('preloads all 6 assets cleanly on demand and releases cache on clearRaidAssetCache()', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('offline');
    });
    setRaidGltfLoaderOverride(fetcher);

    const all = await preloadRaidAssets();
    expect(all).toHaveLength(6);
    expect(fetcher).toHaveBeenCalledTimes(6);
    for (const kind of RAID_ASSET_KINDS) expect(isRaidAssetCached(kind)).toBe(true);

    clearRaidAssetCache();
    for (const kind of RAID_ASSET_KINDS) expect(isRaidAssetCached(kind)).toBe(false);
  });
});

describe('Sculpted PBR procedural fallback rigs & disposal hygiene', () => {
  it.each(RAID_ASSET_KINDS)('builds grounded multi-part articulated PBR rig for %s', (kind) => {
    const rig = createProceduralRaidRig(kind);
    let meshCount = 0;
    rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshCount++;
    });

    expect(meshCount).toBeGreaterThanOrEqual(12);
    expect(rig.parts.contactShadow).toBeInstanceOf(THREE.Mesh);
    expect(rig.parts.emissiveMaterials.length).toBeGreaterThan(0);
    expect(rig.skin.materials.length).toBeGreaterThan(0);
    expect(rig.skin.materials[0]?.userData.heroRim).toBeDefined();

    // Verify grounded bottom-center pivot (lowest geometry near y = 0) and non-degenerate height
    rig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.root);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.2);
    expect(box.min.y).toBeLessThanOrEqual(0.2);
    const measuredHeight = box.max.y - box.min.y;
    expect(measuredHeight).toBeGreaterThan(RAID_ASSET_MANIFEST[kind].targetHeight * 0.65);

    if (kind === 'ashenSovereign') {
      expect(rig.parts.crownPivot).toBeDefined();
      expect(rig.parts.weaponPivot).toBeDefined();
      expect(rig.parts.weakpointCore).toBeDefined();
      expect(rig.parts.weakpointHalo).toBeDefined();
    } else if (kind === 'ashguardBulwark') {
      expect(rig.parts.shieldPivot).toBeDefined();
      expect(rig.parts.weaponPivot).toBeDefined();
    } else if (kind === 'oathHound') {
      expect(rig.parts.hindLegLeft).toBeDefined();
      expect(rig.parts.hindLegRight).toBeDefined();
      expect(rig.parts.tailPivot).toBeDefined();
    } else if (kind === 'emberShrine') {
      expect(rig.parts.weakpointCore).toBeDefined();
      expect(rig.parts.weakpointHalo).toBeDefined();
      expect(rig.parts.crownPivot).toBeDefined();
    }

    // Disposal detaches cleanly and is idempotent
    const parent = new THREE.Group();
    parent.add(rig.root);
    const matSpies = rig.skin.materials.map((m) => vi.spyOn(m, 'dispose'));
    rig.dispose();
    rig.dispose(); // idempotent second call
    expect(parent.children).toHaveLength(0);
    for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('RaidActors live scene management', () => {
  it('animates Ashen Sovereign phase shifts, attacks, solar beam, and stagger kneel cleanly', () => {
    setRaidGltfLoaderOverride(async () => {
      throw new Error('offline');
    });
    const scene = new THREE.Scene();
    const actors = new RaidActors();
    scene.add(actors.root);

    // Phase 1 idle
    actors.sync({ boss: makeBossState({ phase: 1, attack: 'idle' }) }, 1, 0.05);
    expect(actors.counts.boss).toBe(1);
    const bossGroup = actors.root.getObjectByName('raid_boss_actor')!;
    const bodyPivot = bossGroup.getObjectByName('body_pivot')!;
    const eclipseFlames = bossGroup.getObjectByName('boss_eclipse_crown_flames')!;
    const solarBeam = bossGroup.getObjectByName('boss_solar_beam')!;
    const standingY = bodyPivot.position.y;

    expect(eclipseFlames.visible).toBe(false);
    expect(solarBeam.visible).toBe(false);

    // Phase 2 sweeping solar beam
    actors.sync(
      { boss: makeBossState({ phase: 2, attack: 'solarBeam', attackTick: 25, attackDuration: 90, shield: 1200 }) },
      1,
      0.2,
    );
    expect(solarBeam.visible).toBe(true);

    // Phase 3 Eclipse crown flames + Cataclysm Nova
    actors.sync(
      { boss: makeBossState({ phase: 3, attack: 'cataclysmNova', attackTick: 90, attackDuration: 270 }) },
      1,
      0.2,
    );
    expect(eclipseFlames.visible).toBe(true);
    expect(solarBeam.visible).toBe(false);

    // Stagger Break kneel drops body pivot and preserves valid world weakpoint pos
    for (let i = 0; i < 15; i++) {
      actors.sync({ boss: makeBossState({ phase: 3, staggeredTicks: 240 - i * 4 }) }, 1, 0.05);
    }
    expect(bodyPivot.position.y).toBeLessThan(standingY - 0.5);

    const wp = actors.getBossWeakpointWorldPos();
    expect(wp).not.toBeNull();
    expect(Number.isFinite(wp!.x) && Number.isFinite(wp!.y) && Number.isFinite(wp!.z)).toBe(true);

    actors.hitFlash(9001, 1.0);
    actors.dispose();
    expect(scene.children).toHaveLength(0);
    expect(actors.counts).toEqual({ boss: 0, mobs: 0, shrines: 0, seals: 0 });
  });

  it('caps concurrent mobs at MAX_RAID_MOBS (16) and syncs shrines and seals cleanly', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('cinder_thrall.glb')) return makeMockGltf('cinder_thrall', 1.65);
      throw new Error('pending');
    });
    setRaidGltfLoaderOverride(fetcher);

    const actors = new RaidActors();
    const kinds: RaidMobKind[] = ['cinderThrall', 'ashguardBulwark', 'pyreWarden', 'oathHound'];
    const twentyTwoMobs = Array.from({ length: 22 }, (_, i) => makeMobState(i + 1, kinds[i % kinds.length]!));

    actors.sync(
      {
        mobs: twentyTwoMobs,
        shrines: [{ id: 'shrine_mid', pos: { x: 0, y: 0, z: 12 }, active: true, progress: 0.65, ownerTeam: 0 }],
        seals: [
          { id: 'seal_west', pos: { x: -24, y: 0, z: 0 }, progress: 0.4, contested: true },
          { id: 'seal_east', pos: { x: 24, y: 0, z: 0 }, progress: 1.0, broken: true, ownerTeam: 0 },
        ],
      },
      1,
      0.05,
    );

    expect(actors.counts.mobs).toBe(MAX_RAID_MOBS);
    expect(actors.counts.shrines).toBe(1);
    expect(actors.counts.seals).toBe(2);

    // Wait a microtask for the async GLB hot-swap on cinderThrall, then tick again cleanly
    await new Promise((r) => setTimeout(r, 10));
    actors.sync({ mobs: twentyTwoMobs.slice(0, 4), shrines: [], seals: [] }, 1, 0.05);
    expect(actors.counts).toEqual({ boss: 0, mobs: 4, shrines: 0, seals: 0 });

    actors.dispose();
    expect(actors.counts).toEqual({ boss: 0, mobs: 0, shrines: 0, seals: 0 });
  });
});

describe('The Ashen Crucible RealWorld & RaidOverlay integration', () => {
  it('renders Crucible animated lava moat at y=-2.2, 4 updraft ribbons, and stays strictly mode-lazy at build time', async () => {
    const { CRUCIBLE, CRUCIBLE_LAYOUT } = await import('../../sim/maps/crucible');
    const { moodFor } = await import('./mood');
    const { CRUCIBLE_MOAT_LAVA_Y, buildCrucibleHazards, buildRealWorld } = await import('./realWorld');

    // Direct headless verification of buildCrucibleHazards() (zero DOM required)
    const hazards = buildCrucibleHazards();
    expect(hazards.group.getObjectByName('crucible_lava_moat')?.position.y).toBe(-2.2);
    hazards.update(2.25);
    expect(hazards.lavaMaterial.uniforms.uTime!.value).toBe(2.25);
    hazards.dispose();

    // Full end-to-end buildRealWorld(CRUCIBLE) verification with minimal Node ImageLoader stub
    const prevDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, src: '' }),
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    };
    try {
      const world = buildRealWorld(CRUCIBLE, 2048, moodFor('crucible'));
      // Building the world must NOT trigger any GLB fetch or Draco loader initialization!
      expect(isRaidLoaderInitialized()).toBe(false);
      expect(world.lavaMaterial).not.toBeNull();

      const lavaMesh = world.group.getObjectByName('crucible_lava_moat');
      expect(lavaMesh).toBeDefined();
      expect(lavaMesh!.position.y).toBe(CRUCIBLE_MOAT_LAVA_Y);
      expect(CRUCIBLE_MOAT_LAVA_Y).toBe(-2.2);

      // All 4 thermal updraft ribbons & key sanctuary anchors are present
      for (let i = 0; i < CRUCIBLE_LAYOUT.updrafts.length; i++) {
        const up = world.group.getObjectByName(`crucible_updraft_${i}`);
        expect(up).toBeDefined();
        expect(up!.position.x).toBeCloseTo(CRUCIBLE_LAYOUT.updrafts[i]!.x, 4);
        expect(up!.position.z).toBeCloseTo(CRUCIBLE_LAYOUT.updrafts[i]!.z, 4);
      }
      expect(world.group.getObjectByName('crucible_anchor_seal_west')).toBeDefined();
      expect(world.group.getObjectByName('crucible_anchor_seal_east')).toBeDefined();
      expect(world.group.getObjectByName('crucible_anchor_boon_dais')).toBeDefined();
      expect(world.group.getObjectByName('crucible_anchor_boss_throne')).toBeDefined();

      // Advancing world.update(time) advances the lava surface shader clock cleanly
      world.update(3.5);
      expect(world.lavaMaterial!.uniforms.uTime!.value).toBe(3.5);

      // World texture readiness barrier never hangs even in headless Node environments
      const { whenWorldTexturesReady } = await import('./real');
      await whenWorldTexturesReady(80);

      // Architectural piers must NOT emit triangular river cutwaters poking into Crucible's open lava moat or flumes
      let moatIntrusions = 0;
      let flumeIntrusions = 0;
      world.group.traverse((obj) => {
        if (!('isMesh' in obj) || !(obj as THREE.Mesh).isMesh || !obj.name.startsWith('batch:')) return;
        const pos = (obj as THREE.Mesh).geometry?.getAttribute('position');
        if (!pos) return;
        for (let i = 0; i < pos.count; i++) {
          const x = Math.abs(pos.getX(i));
          const y = pos.getY(i);
          const z = Math.abs(pos.getZ(i));
          if (y > -2.5 && y < 0.2) {
            if (x > 5.0 && x < 14.5 && z > 15.5 && z < 22.5) moatIntrusions++;
            if (x > 11.5 && x < 18.0 && z > 36.5 && z < 45.5) flumeIntrusions++;
          }
        }
      });
      expect(moatIntrusions).toBe(0);
      expect(flumeIntrusions).toBe(0);

      world.disposeRaidVisuals();
    } finally {
      if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });

  it('syncs Raid actors, colorblind-safe telegraphs, dynamic updrafts, and Oath Detonation shockwaves via RaidOverlay', async () => {
    const { RaidOverlay } = await import('./realWorld');
    setRaidGltfLoaderOverride(async () => {
      throw new Error('offline');
    });

    const overlay = new RaidOverlay();
    expect(overlay.counts).toEqual({
      boss: 0,
      mobs: 0,
      shrines: 0,
      seals: 0,
      telegraphs: 0,
      updrafts: 0,
      detonations: 0,
    });

    overlay.sync({
      raid: {
        boss: makeBossState({ phase: 2, attack: 'cleave', attackTick: 20, attackDuration: 66 }),
        mobs: [makeMobState(101, 'ashguardBulwark'), makeMobState(102, 'oathHound')],
        seals: [{ id: 'west', pos: { x: -28, y: 0, z: 0 }, progress: 0.5, contested: true }],
      },
      shrines: [
        {
          status: 'open',
          pos: { x: 0, y: 0, z: 27 },
          radius: 4.5,
          openTick: 100,
          expireTick: 2200,
          capturingTeam: 0,
          progress: 0.6,
          contested: false,
          capturedByTeam: null,
          grantedBoon: null,
          spawnIndex: 1,
        },
      ],
      telegraphs: [
        { id: 1, shape: 'cone', pos: { x: 0, y: 0.8, z: 0 }, yaw: 0.5, radius: 10, angle: 2.44, progress: 0.4, severity: 'high' },
        { id: 2, shape: 'ring', pos: { x: 0, y: 0.8, z: 0 }, radius: 12, innerRadius: 5, progress: 0.7, severity: 'high' },
        { id: 3, shape: 'line', pos: { x: 4, y: 0.8, z: -2 }, yaw: 0, radius: 16, width: 2.2, progress: 0.5, severity: 'medium' },
        { id: 4, shape: 'column', pos: { x: -12, y: 0.8, z: 12 }, radius: 2.4, progress: 0.8, severity: 'medium' },
      ],
      updrafts: [{ id: 'up_1', pos: { x: -14, y: 0, z: 25.5 }, radius: 2.2, height: 6.8, active: true }],
      detonations: [{ kind: 'solarOverload', pos: { x: 2, y: 1, z: 0 }, radius: 5.5, duration: 0.4 }],
      foeColor: 'yellow',
      dt: 0.1,
    });

    expect(overlay.counts).toEqual({
      boss: 1,
      mobs: 2,
      shrines: 1,
      seals: 1,
      telegraphs: 4,
      updrafts: 1,
      detonations: 1,
    });

    // Advance past detonation duration & clear telegraphs -> auto-disposes completed shockwaves & stale decals
    overlay.sync({ raid: null, telegraphs: [], updrafts: [], foeColor: 'yellow', dt: 0.5 });
    expect(overlay.counts.telegraphs).toBe(0);
    expect(overlay.counts.updrafts).toBe(0);
    expect(overlay.counts.detonations).toBe(0);

    // Clearing between matches/retries on cached worlds frees active actors while keeping overlay reusable!
    overlay.clear();
    expect(overlay.counts.boss).toBe(0);
    overlay.sync({
      raid: {
        boss: {
          id: 9001,
          pos: { x: 0, y: 8, z: -6 },
          yaw: 0,
          hp: 5000,
          maxHp: 5000,
          shield: 0,
          stagger: 0,
          staggerMax: 100,
          staggeredTicks: 0,
          phase: 1,
          attack: 'idle',
          attackTick: 0,
          attackDuration: 0,
          alive: true,
        },
        mobs: [],
        seals: [],
        shrines: [],
      },
      dt: 0.05,
    });
    expect(overlay.counts.boss).toBe(1);

    overlay.dispose();
    expect(overlay.counts.boss).toBe(0);
  });

  it('guards WebGL2 fog uniforms on all fogged hazard ShaderMaterials and zero-length groundSegments in realGround', async () => {
    const { keptHazardMaterials, createLavaSurfaceMaterial } = await import('./hazardShaders');
    const { realGround } = await import('./real');

    for (const mat of [createLavaSurfaceMaterial(), ...keptHazardMaterials()]) {
      if (mat.fog) {
        expect(mat.uniforms.fogColor).toBeDefined();
        expect(mat.uniforms.fogNear).toBeDefined();
        expect(mat.uniforms.fogFar).toBeDefined();
        expect(mat.uniforms.fogDensity).toBeDefined();
        expect(mat.uniforms.hazeSun).toBeDefined();
        expect(mat.uniforms.hazeGlow).toBeDefined();
        expect(mat.vertexShader).toContain('#include <fog_pars_vertex>');
        expect(mat.vertexShader).toContain('#include <fog_vertex>');
        expect(mat.fragmentShader).toContain('#include <fog_pars_fragment>');
        expect(mat.fragmentShader).toContain('#include <fog_fragment>');
      }
    }

    const prevDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElementNS: () => ({ addEventListener: () => {}, removeEventListener: () => {}, src: '' }),
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    };
    try {
      const groundMat = realGround({
        field: { set: 'grass', size: 4 },
        path: { set: 'cobblestone', size: 2.5 },
        fringe: { set: 'dirt', size: 3 },
        segments: [],
        widths: [],
      });
      const fakeShader = {
        uniforms: {} as Record<string, unknown>,
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      groundMat.onBeforeCompile(fakeShader as never, {} as never);
      expect(fakeShader.fragmentShader).toContain('#define GROUND_SEGMENTS 0');
      expect(fakeShader.fragmentShader).toContain('#if GROUND_SEGMENTS > 0');
    } finally {
      if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });

  it('enforces GLSL ES 3.00 AS-26 ascending smoothstep(lo, hi, x) safety across all render shaders', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const renderDir = path.resolve(process.cwd(), 'src/client/render');
    const offenders: string[] = [];
    const scanDir = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) scanDir(full);
        else if ((entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) || entry.name.endsWith('.glsl')) {
          const lines = fs.readFileSync(full, 'utf8').split('\n');
          lines.forEach((line, idx) => {
            for (const m of line.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)) {
              if (parseFloat(m[1]!) >= parseFloat(m[2]!)) {
                offenders.push(`${entry.name}:${idx + 1} ${m[0]}`);
              }
            }
          });
        }
      }
    };
    scanDir(renderDir);
    expect(offenders).toEqual([]);
  });

  it('enforces GLSL ES 3.00 AS-26 non-negative pow(max(0.0, ...)) safety on custom fractional pow calls', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const watched = [
      'actors.ts', 'beastHead.ts', 'billow.ts', 'bossArchetypes.ts', 'contactShade.ts',
      'decals.ts', 'flame.ts', 'hazardShaders.ts', 'lightShapes.ts', 'lootDrops.ts',
      'motes.ts', 'raidActors.ts', 'raidAssets.ts', 'realWorld.ts', 'rings.ts',
      'smoke.ts', 'vfxShaders.ts', 'wards.ts',
    ];
    const offenders: string[] = [];
    for (const file of watched) {
      const lines = fs.readFileSync(path.resolve(process.cwd(), 'src/client/render', file), 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (!/\bpow\s*\(/.test(line) || /Math\.pow/.test(line)) return;
        // Skip integer squares `exp(-pow(..., 2.0))` and already-guarded `pow(max/clamp/abs/saturate(...))`
        if (/exp\s*\(\s*-\s*pow\s*\(/.test(line)) return;
        if (/pow\s*\(\s*(max|clamp|abs|saturate)\s*\(/.test(line)) return;
        if (/\bpow\s*\(\s*(crack|fine|y|vBandAt\.x)\s*,/.test(line)) return;
        offenders.push(`${file}:${idx + 1} ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

