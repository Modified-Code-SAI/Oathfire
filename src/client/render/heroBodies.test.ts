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
      expect(wrist, name).toBeGreaterThan(at('thigh_l').y - 0.14);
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

/** A body file's one picture: what the file says was done to it since it was made, its kind, and its size in dots. */
const picture = (hero: string, body: string): { note: unknown; type: string; count: number; width: number; height: number } => {
  const file = readFileSync(`public/assets/heroes/${hero}/${body}.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    asset: { extras?: Record<string, unknown> };
    images: Array<{ mimeType: string; bufferView: number }>;
    bufferViews: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  };
  const image = json.images[0]!;
  const view = json.bufferViews[image.bufferView]!;
  expect(view.buffer, `${hero} ${body}`).toBe(0);
  const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
  const webp = file.subarray(start, start + view.byteLength);
  expect(webp.toString('latin1', 0, 4) + webp.toString('latin1', 8, 12), `${hero} ${body}`).toBe('RIFFWEBP');
  // The three ways a .webp says its size.
  const kind = webp.toString('latin1', 12, 16);
  let width = 0, height = 0;
  if (kind === 'VP8 ') { width = webp.readUInt16LE(26) & 0x3fff; height = webp.readUInt16LE(28) & 0x3fff; }
  else if (kind === 'VP8L') { const bits = webp.readUInt32LE(21); width = (bits & 0x3fff) + 1; height = ((bits >> 14) & 0x3fff) + 1; }
  else if (kind === 'VP8X') { width = webp.readUIntLE(24, 3) + 1; height = webp.readUIntLE(27, 3) + 1; }
  return { note: json.asset.extras?.repainted, type: image.mimeType, count: json.images.length, width, height };
};

describe('the heroes as they are painted', () => {
  // The bodies were made from one painting of the front each, and their backs came out as plain colour. The backs and
  // sides were painted once (tools/anatomy/backs.py) and each file says so. A body rebuilt from the file as it was made
  // would lose that painting without a word: this is the word.
  it('have their backs and sides painted, on one picture 2048 dots square', () => {
    for (const hero of HERO_IDS) for (const body of BODIES) {
      const { note, type, count, width, height } = picture(hero, body);
      expect(note, `${hero} ${body}`).toBe('backs and sides painted');
      expect(type, `${hero} ${body}`).toBe('image/webp');
      expect(count, `${hero} ${body}`).toBe(1);
      expect([width, height], `${hero} ${body}`).toEqual([2048, 2048]);
    }
  });
});
