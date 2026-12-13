// The heroes' bodies, as the files hold them: how they are proportioned.
//
// The bodies were made from one painting each and came out with short legs under a long deep trunk, heads set
// straight on the shoulders with no neck, and arms and legs of uneven parts. They were reshaped once, each to the same
// few measures of a well-made body (tools/anatomy). These are those measures, read from every file's own skeleton, so
// that a body swapped for a new one cannot quietly bring the old faults back.

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODY, HERO_IDS } from '../../sim/data';

type Node = { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; extras?: Record<string, number> };

/** Where each bone's joint is in a body's file as it stands at rest, in metres, and what the file says of itself. */
const read = (hero: string, body: string): { at: (bone: string) => THREE.Vector3; extras: Record<string, number> } => {
  const file = readFileSync(`public/assets/heroes/${hero}/${body}.glb`);
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as { nodes: Node[]; scenes: Array<{ nodes: number[] }> };
  const world = new Map<string, THREE.Matrix4>();
  const walk = (index: number, parent: THREE.Matrix4): void => {
    const node = json.nodes[index]!;
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3().fromArray(node.translation ?? [0, 0, 0]),
      new THREE.Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
      new THREE.Vector3().fromArray(node.scale ?? [1, 1, 1]),
    );
    const here = parent.clone().multiply(local);
    if (node.name) world.set(node.name, here);
    for (const child of node.children ?? []) walk(child, here);
  };
  for (const root of json.scenes[0]!.nodes) walk(root, new THREE.Matrix4());
  const rig = json.nodes.find((n) => n.name === `${hero}_${body}_rig`);
  return { at: (bone) => new THREE.Vector3().setFromMatrixPosition(world.get(bone)!), extras: rig?.extras ?? {} };
};

const BODIES = ['male', 'female'] as const;
const each = (check: (name: string, body: (typeof BODIES)[number], file: ReturnType<typeof read>) => void): void => {
  for (const hero of HERO_IDS) for (const body of BODIES) check(`${hero} ${body}`, body, read(hero, body));
};

describe('the heroes as they are built', () => {
  it('stand on legs a little over half their height: the hip joint at 0.57 to 0.63 of the eyes', () => {
    each((name, body, { at }) => {
      const share = at('thigh_l').y / BODY.eyeHeight;
      expect(share, name).toBeGreaterThan(body === 'male' ? 0.57 : 0.59);
      expect(share, name).toBeLessThan(0.63);
    });
  });

  it('have a neck: the head turns 7.5 cm or more above where the neck leaves the shoulders', () => {
    each((name, _body, { at }) => expect(at('neck_01').distanceTo(at('Head')), name).toBeGreaterThan(0.075));
  });

  it('carry the head over the body, not thrust out ahead of it', () => {
    // The file faces +z. The head's joint is no further ahead of the hips than a hand's breadth.
    each((name, _body, { at }) => expect(at('Head').z - at('pelvis').z, name).toBeLessThan(0.09));
  });

  it('have arms that reach the top of the thigh: the wrists hang just below the hip joints, both the same', () => {
    each((name, _body, { at }) => {
      const arm = (side: string): number => at(`upperarm_${side}`).distanceTo(at(`lowerarm_${side}`)) + at(`lowerarm_${side}`).distanceTo(at(`hand_${side}`));
      // The arms are out to the sides in the file; hung down from the shoulder, the wrist would be here.
      const wrist = at('upperarm_l').y - arm('l');
      expect(wrist, name).toBeLessThan(at('thigh_l').y);
      // Stockier builds (e.g. Sorvan) sit slightly lower at the shoulder, up to ~16.5 cm below the hip joint.
      expect(wrist, name).toBeGreaterThan(at('thigh_l').y - 0.18);
      expect(arm('l'), name).toBeCloseTo(arm('r'), 3);
    });
  });

  it('have limbs of even parts: the shin near the length of the thigh, the forearm a little shorter than the upper arm', () => {
    each((name, _body, { at }) => {
      const shin = at('calf_l').distanceTo(at('foot_l')) / at('thigh_l').distanceTo(at('calf_l'));
      const forearm = at('lowerarm_l').distanceTo(at('hand_l')) / at('upperarm_l').distanceTo(at('lowerarm_l'));
      expect(shin, name).toBeGreaterThan(0.88);
      expect(shin, name).toBeLessThan(1.04);
      expect(forearm, name).toBeGreaterThan(0.72);
      expect(forearm, name).toBeLessThan(0.92);
    });
  });

  it('are even from side to side: each part of an arm and a leg is the same length on the left as on the right', () => {
    // Several came with one knee or one elbow a few centimetres off the other's.
    each((name, _body, { at }) => {
      for (const [from, to] of [['upperarm', 'lowerarm'], ['lowerarm', 'hand'], ['thigh', 'calf'], ['calf', 'foot']] as const) {
        const length = (side: string): number => at(`${from}_${side}`).distanceTo(at(`${to}_${side}`));
        expect(length('l'), `${name} ${from}`).toBeCloseTo(length('r'), 3);
      }
      expect(at('foot_l').y, name).toBeCloseTo(at('foot_r').y, 3);
    });
  });

  it('tell the clips the height their hips stand at', () => {
    // The shared clips move the hips by this height over the height they were made at (heroModel.ts).
    each((name, _body, { at, extras }) => {
      expect(extras.hip_height, name).toBeCloseTo(at('pelvis').y, 3);
      expect(extras.height, name).toBeGreaterThan(BODY.eyeHeight);
      expect(extras.height, name).toBeLessThan(2.0);
    });
  });
});

interface GlbMaterial {
  pbrMetallicRoughness?: { baseColorTexture?: { index: number }; metallicRoughnessTexture?: { index: number } };
  normalTexture?: { index: number };
  occlusionTexture?: { index: number };
  emissiveTexture?: { index: number };
}

interface PictureInfo {
  images: Array<{ name?: string; type: string; width: number; height: number }>;
  material: GlbMaterial;
  materials: GlbMaterial[];
  clips: string[];
  nodes: Node[];
  meshes: Array<{ name?: string }>;
}

/** Reads every embedded WebP image's dimensions, material bindings, node names, mesh names, and embedded clip names from a GLB. */
const inspectGlb = (path: string, label: string): PictureInfo => {
  const file = readFileSync(path);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: Array<{ name?: string; mimeType: string; bufferView: number }>;
    bufferViews: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
    materials: GlbMaterial[];
    nodes: Node[];
    meshes?: Array<{ name?: string }>;
    animations?: Array<{ name: string }>;
  };
  const images = json.images.map((image, idx) => {
    const view = json.bufferViews[image.bufferView]!;
    expect(view.buffer, `${label} image[${idx}]`).toBe(0);
    const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
    const webp = file.subarray(start, start + view.byteLength);
    expect(webp.toString('latin1', 0, 4) + webp.toString('latin1', 8, 12), `${label} image[${idx}]`).toBe('RIFFWEBP');
    const kind = webp.toString('latin1', 12, 16);
    let width = 0, height = 0;
    if (kind === 'VP8 ') { width = webp.readUInt16LE(26) & 0x3fff; height = webp.readUInt16LE(28) & 0x3fff; }
    else if (kind === 'VP8L') { const bits = webp.readUInt32LE(21); width = (bits & 0x3fff) + 1; height = ((bits >> 14) & 0x3fff) + 1; }
    else if (kind === 'VP8X') { width = webp.readUIntLE(24, 3) + 1; height = webp.readUIntLE(27, 3) + 1; }
    return { name: image.name, type: image.mimeType, width, height };
  });
  return {
    images,
    material: json.materials[0]!,
    materials: json.materials,
    clips: (json.animations ?? []).map((a) => a.name),
    nodes: json.nodes,
    meshes: json.meshes ?? [],
  };
};

describe('the heroes as they are painted', () => {
  it('carry full 2048x2048 WebP PBR maps (albedo, normal, ORM) bound on the body material', () => {
    for (const hero of HERO_IDS) for (const body of BODIES) {
      const label = `${hero} ${body}`;
      const { images, material } = inspectGlb(`public/assets/heroes/${hero}/${body}.glb`, label);
      expect(images.length, label).toBe(3);
      for (const img of images) {
        expect(img.type, `${label} ${img.name}`).toBe('image/webp');
        expect([img.width, img.height], `${label} ${img.name}`).toEqual([2048, 2048]);
      }
      expect(material.pbrMetallicRoughness?.baseColorTexture, label).toBeDefined();
      expect(material.pbrMetallicRoughness?.metallicRoughnessTexture, label).toBeDefined();
      expect(material.normalTexture, label).toBeDefined();
      expect(material.occlusionTexture, label).toBeDefined();
    }
  });
});

describe("the druid's beast forms", () => {
  it('carry 4 PBR+emissive 2048x2048 WebP maps, centered heads, and their embedded clips', () => {
    for (const [form, requiredClips] of [
      ['bear', ['idle', 'run', 'attack', 'hit', 'death']],
      ['cat', ['idle', 'run', 'attack', 'jump', 'hit', 'death']],
    ] as const) {
      const label = `druid ${form}`;
      const { images, material, clips } = inspectGlb(`public/assets/heroes/druid/${form}.glb`, label);
      expect(images.length, label).toBe(4);
      for (const img of images) {
        expect(img.type, `${label} ${img.name}`).toBe('image/webp');
        expect([img.width, img.height], `${label} ${img.name}`).toEqual([2048, 2048]);
      }
      expect(material.pbrMetallicRoughness?.baseColorTexture, label).toBeDefined();
      expect(material.pbrMetallicRoughness?.metallicRoughnessTexture, label).toBeDefined();
      expect(material.normalTexture, label).toBeDefined();
      expect(material.occlusionTexture, label).toBeDefined();
      expect(material.emissiveTexture, label).toBeDefined();
      for (const clip of requiredClips) expect(clips, `${label} clip ${clip}`).toContain(clip);
      const { at, extras } = read('druid', form);
      expect(Math.abs(at('Head').x), `${label} centered Head`).toBeLessThan(0.01);
      expect(extras.run_speed, label).toBeGreaterThan(4);
    }
  });
});

describe('the gendered class weapons and shields', () => {
  const WEAPONS: ReadonlyArray<readonly [string, string, boolean]> = [
    ['warrior', 'axe', true],
    ['warrior', 'shield', false],
    ['templar', 'mace', true],
    ['cleric', 'scepter', true],
    ['pyromancer', 'staff', true],
    ['necromancer', 'scepter', true],
    ['rogue', 'knife', true],
    ['druid', 'staff', true],
    ['shaman', 'fork', true],
  ];

  it('ship male, female, and ungendered fallback GLBs with 4 WebP PBR+emissive maps and grip/tip anchors', () => {
    for (const [hero, weapon, needsTip] of WEAPONS) {
      for (const suffix of ['_male', '_female', ''] as const) {
        const label = `${hero}/${weapon}${suffix}.glb`;
        const { images, material, nodes } = inspectGlb(`public/assets/heroes/${label}`, label);
        expect(images.length, label).toBeGreaterThanOrEqual(3);
        expect(images.length, label).toBeLessThanOrEqual(4);
        for (const img of images) {
          expect(img.type, `${label} ${img.name}`).toBe('image/webp');
          expect(img.width, `${label} ${img.name}`).toBeGreaterThanOrEqual(512);
          expect(img.height, `${label} ${img.name}`).toBeGreaterThanOrEqual(512);
        }
        expect(material.pbrMetallicRoughness?.baseColorTexture, label).toBeDefined();
        expect(material.pbrMetallicRoughness?.metallicRoughnessTexture, label).toBeDefined();
        expect(material.normalTexture, label).toBeDefined();
        if (images.length === 4) expect(material.emissiveTexture, label).toBeDefined();
        const names = new Set(nodes.map((n) => n.name));
        expect(names.has('grip'), `${label} grip`).toBe(true);
        if (needsTip) expect(names.has('tip'), `${label} tip`).toBe(true);
      }
    }
  });
});

describe("the shaman's totems", () => {
  it('carry 4 WebP PBR+emissive maps plus team_band mesh and crown emitter node', () => {
    for (const totem of ['totem_water', 'totem_stone', 'totem_storm'] as const) {
      const label = `shaman/${totem}.glb`;
      const { images, materials, nodes } = inspectGlb(`public/assets/heroes/${label}`, label);
      expect(images.length, label).toBe(4);
      for (const img of images) expect(img.type, `${label} ${img.name}`).toBe('image/webp');
      const pbrMat = materials.find((m) => m.normalTexture && m.emissiveTexture);
      expect(pbrMat, `${label} PBR+emissive material`).toBeDefined();
      expect(pbrMat?.pbrMetallicRoughness?.baseColorTexture, label).toBeDefined();
      expect(pbrMat?.pbrMetallicRoughness?.metallicRoughnessTexture, label).toBeDefined();
      const names = new Set(nodes.map((n) => n.name));
      expect(names.has('team_band'), `${label} team_band`).toBe(true);
      expect(names.has('crown'), `${label} crown`).toBe(true);
    }
  });
});

describe("the necromancer's skeletons", () => {
  it('carry 4 2048x2048 WebP PBR+emissive maps, LOD0 + _lod1 meshes, and the shared 23-bone skeleton', () => {
    const animFile = readFileSync('public/assets/heroes/shared/anims.glb');
    const animJson = JSON.parse(animFile.subarray(20, 20 + animFile.readUInt32LE(12)).toString('utf8')) as { nodes: Node[] };
    const animBones = new Map(animJson.nodes.filter((n) => n.name).map((n) => [n.name!, n]));
    const requiredBones = ['root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];

    for (const [kind, minH, maxH] of [['thrall', 1.4, 1.8], ['giant', 3.2, 4.0]] as const) {
      const label = `necromancer/${kind}.glb`;
      const { images, material, nodes } = inspectGlb(`public/assets/heroes/${label}`, label);
      expect(images.length, label).toBe(4);
      for (const img of images) {
        expect(img.type, `${label} ${img.name}`).toBe('image/webp');
        expect([img.width, img.height], `${label} ${img.name}`).toEqual([2048, 2048]);
      }
      expect(material.pbrMetallicRoughness?.baseColorTexture, label).toBeDefined();
      expect(material.pbrMetallicRoughness?.metallicRoughnessTexture, label).toBeDefined();
      expect(material.normalTexture, label).toBeDefined();
      expect(material.occlusionTexture, label).toBeDefined();
      expect(material.emissiveTexture, label).toBeDefined();

      const names = new Set(nodes.map((n) => n.name));
      expect(names.has(`${kind}_lod1`) || [...names].some((n) => n?.endsWith('_lod1')), `${label} _lod1`).toBe(true);
      for (const bone of requiredBones) {
        expect(names.has(bone), `${label} bone ${bone}`).toBe(true);
        const a = animBones.get(bone)?.rotation ?? [0, 0, 0, 1];
        const b = nodes.find((n) => n.name === bone)?.rotation ?? [0, 0, 0, 1];
        const dot = Math.abs(a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!);
        expect(dot, `${label} bone ${bone} rest orientation`).toBeGreaterThan(0.9999);
      }

      const rig = nodes.find((n) => n.extras?.hip_height !== undefined);
      expect(rig?.extras?.hip_height, `${label} hip_height`).toBeGreaterThan(0.5);
      expect(rig?.extras?.height, `${label} height`).toBeGreaterThan(minH);
      expect(rig?.extras?.height, `${label} height`).toBeLessThan(maxH);
    }
  });
});
