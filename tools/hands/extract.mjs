// Makes the small hand files every hero body wears in the world (`heroes/<class>/hands_<body>.glb`).
//
// The bodies' own hands were shaped as single blocks with no finger bones: a weapon stands beside them, or
// passes through a closed lump. Each hero's first-person arms (`fp_<body>.glb`) have a far better hand: painted
// from that hero, with fifteen finger bones, and posed closed round that hero's weapon at its true thickness.
// This cuts the hand and a little of the wrist out of both first-person arms, keeps its finger bones, lightens
// it to a few thousand triangles, crops its picture to the hand alone and keeps the poses the game wants, read
// from the arms' own clips:
//   hold_r, hold_l   each hand at rest in the class's `idle`: closed round the weapon where it holds one
//   cast_l           the left hand at the moment a spell leaves it, from the class's first left-palm clip
// Nothing is made up: every shape, colour and pose is the first-person hand's own.
//
// Run from a folder where `@gltf-transform/core`, `@gltf-transform/extensions`, `meshoptimizer` and `sharp`
// are installed:  node <repo>/tools/hands/extract.mjs <repo>/public/assets/heroes
// It writes the sixteen files beside the arms they come from.

import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { join } from 'node:path';

const ROOT = process.argv[2];
if (!ROOT) throw new Error('usage: node extract.mjs <public/assets/heroes>');
const CLASSES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((i) => `${f}_0${i}`));
/** How far back up the forearm the cut runs, in metres from the wrist: enough of a cuff to close over the body's own wrist. */
const CUFF = 0.04;
/** Triangles kept for each hand. Seen from a few metres off, at most a body's own height on screen. */
const TRIANGLES = 1800;
/** The longer side of the cropped picture, in dots. */
const PICTURE = 512;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// Small 4x4 helpers, column-major as glTF stores them.
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const invert = (m) => {
  // A rigid matrix with uniform scale: the inverse of the upper 3x3 is its transpose over the scale squared.
  const s2 = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
  const o = new Array(16).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c] / s2;
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  o[15] = 1;
  return o;
};
const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
/** Translation and rotation of a rigid matrix. */
const decompose = (m) => {
  const t = [m[12], m[13], m[14]];
  const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  const n = Math.hypot(...q);
  return { t, q: q.map((v) => v / n) };
};
const slerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb = d < 0 ? b.map((v) => -v) : b;
  d = Math.abs(d);
  if (d > 0.9995) {
    const o = a.map((v, i) => v + (bb[i] - v) * t);
    const n = Math.hypot(...o);
    return o.map((v) => v / n);
  }
  const th = Math.acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => v * wa + bb[i] * wb);
};

/** The rotation of bone `name` `time` seconds into the clip `clip` of a first-person file, in the bone's own space. */
const sample = (doc, clip, name, time) => {
  const anim = doc.getRoot().listAnimations().find((a) => a.getName() === clip);
  if (!anim) return null;
  const channel = anim.listChannels().find((c) => c.getTargetNode()?.getName() === name && c.getTargetPath() === 'rotation');
  if (!channel) return null;
  const sampler = channel.getSampler();
  const input = sampler.getInput().getArray(), output = sampler.getOutput();
  const at = (i) => output.getElement(i, []);
  if (time <= input[0]) return at(0);
  for (let i = 1; i < input.length; i++) {
    if (time <= input[i]) return slerp(at(i - 1), at(i), (time - input[i - 1]) / (input[i] - input[i - 1]));
  }
  return at(input.length - 1);
};

const round = (q) => q.map((v) => Math.round(v * 10000) / 10000);

const make = async (cls, body) => {
  const source = await io.read(join(ROOT, cls, `fp_${body}.glb`));
  const root = source.getRoot();
  const byName = (name) => root.listNodes().find((n) => n.getName() === name);
  const facts = byName('fp_root').getExtras().clips;
  /** Where each bone stands in the file's resting pose, which is the pose its arms were bound in. */
  const world = (node) => Array.from(node.getWorldMatrix());

  // The new file: one skeleton of two hands, and one mesh made of both.
  const doc = new Document();
  doc.createBuffer();
  const scene = doc.createScene('hands');
  const top = doc.createNode('hands');
  scene.addChild(top);
  const newJoints = [];
  const newIbm = [];
  /** By side: each old bone's name to its new joint's index. */
  const remap = { r: new Map(), l: new Map() };
  const poses = {};

  for (const side of ['r', 'l']) {
    const hand = byName(`hand_${side}`);
    const { t, q } = decompose(world(hand));
    const newHand = doc.createNode(`hand_${side}`).setTranslation(t).setRotation(q);
    top.addChild(newHand);
    remap[side].set(hand.getName(), newJoints.length);
    newJoints.push(newHand);
    newIbm.push(...invert(world(hand)));
    // Fingers, and the places a weapon or a spell is put, as they stand in the hand.
    const add = (old, parentNew) => {
      const node = doc.createNode(old.getName()).setTranslation(old.getTranslation()).setRotation(old.getRotation());
      parentNew.addChild(node);
      if (FINGERS.some((f) => old.getName() === `${f}_${side}`)) {
        remap[side].set(old.getName(), newJoints.length);
        newJoints.push(node);
        newIbm.push(...invert(world(old)));
      }
      for (const child of old.listChildren()) add(child, node);
    };
    for (const child of hand.listChildren()) add(child, newHand);

    const fingers = FINGERS.map((f) => `${f}_${side}`);
    const pose = (clip, time) => Object.fromEntries(fingers.map((f) => [f, round(sample(source, clip, f, time) ?? byName(f).getRotation())]));
    poses[`hold_${side}`] = pose('idle', 0);
    if (side === 'l') {
      const palm = ['alt', 'q', 'alt_start'].find((c) => facts[c]?.from === 'palm_l');
      poses.cast_l = palm ? pose(palm, facts[palm].fire ?? 0.08) : poses.hold_l;
      poses.cast_from = palm ?? 'idle';
    }
  }

  // Cut each arm at the wrist, keep the hand and a cuff, and lighten what is kept.
  const positions = [], normals = [], uvs = [], jointsOut = [], weightsOut = [];
  const indices = [];
  for (const side of ['r', 'l']) {
    const armNode = byName(`arm_${side}`);
    const prim = armNode.getMesh().listPrimitives()[0];
    const armSkin = armNode.getSkin();
    const armJoints = armSkin.listJoints();
    const armIbm = armSkin.getInverseBindMatrices();
    const ibmOf = (node) => armIbm.getElement(armJoints.indexOf(node), []);
    const hand = byName(`hand_${side}`);
    // The file packs positions into a small cube and moves that packing into the bind matrices: undone here, so
    // the hand is in metres. The same for every bone of a pose bound at rest.
    const unpack = mul(world(hand), ibmOf(hand));
    const finger = byName(`middle_02_${side}`), check = mul(world(finger), ibmOf(finger));
    if (check.some((v, i) => Math.abs(v - unpack[i]) > 1e-4)) throw new Error(`${cls} ${body}: arm not bound at rest`);
    // As numbers, whatever the file packed them as. Positions are packed into a cube with the scale moved
    // into the bones' bind matrices, which are kept as they are, so they stay in that space.
    const floats = (name) => {
      const a = prim.getAttribute(name), size = a.getElementSize(), out = new Float32Array(a.getCount() * size), el = [];
      for (let i = 0; i < a.getCount(); i++) out.set(a.getElement(i, el), i * size);
      return out;
    };
    const packed = floats('POSITION'), N = floats('NORMAL'), T = floats('TEXCOORD_0');
    const P = new Float32Array(packed.length);
    for (let v = 0; v < packed.length; v += 3) P.set(apply(unpack, [packed[v], packed[v + 1], packed[v + 2]]), v);
    const J = prim.getAttribute('JOINTS_0').getArray(), Wt = floats('WEIGHTS_0');
    const I = prim.getIndices().getArray();
    const handBind = invert(world(hand));
    const count = P.length / 3;
    const keep = new Uint8Array(count);
    for (let v = 0; v < count; v++) keep[v] = apply(handBind, [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]])[1] >= -CUFF ? 1 : 0;
    const kept = [];
    for (let i = 0; i < I.length; i += 3) if (keep[I[i]] && keep[I[i + 1]] && keep[I[i + 2]]) kept.push(I[i], I[i + 1], I[i + 2]);
    // Lighten: welded by position so the seams between painted islands do not split.
    const idx = new Uint32Array(kept);
    const pos = new Float32Array(P);
    const target = Math.min(idx.length, TRIANGLES * 3);
    const [simple] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.02, ['LockBorder']);
    const used = new Map();
    const base = positions.length / 3;
    for (const v of simple) {
      if (!used.has(v)) {
        used.set(v, base + used.size);
        positions.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
        normals.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
        uvs.push(T[v * 2], T[v * 2 + 1]);
        // Weights onto the new joints, merged where several old bones now mean the hand, renormalised.
        const w = new Map();
        for (let k = 0; k < 4; k++) {
          const weight = Wt[v * 4 + k];
          if (weight <= 0) continue;
          // Every bone that is not the hand or a finger (the forearm, for the cuff) follows the hand.
          const name = armJoints[J[v * 4 + k]].getName();
          const to = remap[side].get(name) ?? remap[side].get(`hand_${side}`);
          w.set(to, (w.get(to) ?? 0) + weight);
        }
        const list = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = list.reduce((s, [, x]) => s + x, 0) || 1;
        for (let k = 0; k < 4; k++) {
          jointsOut.push(list[k]?.[0] ?? 0);
          weightsOut.push(list[k] ? list[k][1] / sum : 0);
        }
      }
      indices.push(used.get(v));
    }
  }

  // Crop the picture to what the hands use.
  let u0 = 1, v0 = 1, u1 = 0, v1 = 0;
  for (let i = 0; i < uvs.length; i += 2) {
    u0 = Math.min(u0, uvs[i]);
    u1 = Math.max(u1, uvs[i]);
    v0 = Math.min(v0, uvs[i + 1]);
    v1 = Math.max(v1, uvs[i + 1]);
  }
  const image = root.listTextures()[0].getImage();
  const meta = await sharp(Buffer.from(image)).metadata();
  const pad = 6 / meta.width;
  u0 = Math.max(0, u0 - pad); v0 = Math.max(0, v0 - pad); u1 = Math.min(1, u1 + pad); v1 = Math.min(1, v1 + pad);
  const left = Math.floor(u0 * meta.width), topPx = Math.floor(v0 * meta.height);
  const width = Math.ceil(u1 * meta.width) - left, height = Math.ceil(v1 * meta.height) - topPx;
  const scale = Math.min(1, PICTURE / Math.max(width, height));
  const out = await sharp(Buffer.from(image))
    .extract({ left, top: topPx, width, height })
    .resize(Math.round(width * scale), Math.round(height * scale))
    .webp({ quality: 88 })
    .toBuffer();
  for (let i = 0; i < uvs.length; i += 2) {
    uvs[i] = (uvs[i] * meta.width - left) / width;
    uvs[i + 1] = (uvs[i + 1] * meta.height - topPx) / height;
  }

  const texture = doc.createTexture('hands').setImage(new Uint8Array(out)).setMimeType('image/webp');
  const material = doc.createMaterial('hands').setBaseColorTexture(texture).setMetallicFactor(0).setRoughnessFactor(1);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(normals)))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uvs)))
    .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(new Uint8Array(jointsOut)))
    .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(weightsOut)))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(indices)))
    .setMaterial(material);
  const meshNode = doc.createNode('hands_mesh').setMesh(doc.createMesh('hands').addPrimitive(prim));
  const newSkin = doc.createSkin('hands');
  for (const j of newJoints) newSkin.addJoint(j);
  newSkin.setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(new Float32Array(newIbm)));
  meshNode.setSkin(newSkin);
  top.addChild(meshNode);
  top.setExtras({ poses, made_from: `fp_${body}.glb` });

  doc.createExtension(EXTTextureWebP).setRequired(true);
  const file = join(ROOT, cls, `hands_${body}.glb`);
  await io.write(file, doc);
  console.log(cls, body, `${indices.length / 3} triangles, ${positions.length / 3} vertices, picture ${Math.round(width * scale)}x${Math.round(height * scale)}, cast from ${poses.cast_from}`);
};

for (const cls of CLASSES) for (const body of ['male', 'female']) await make(cls, body);
