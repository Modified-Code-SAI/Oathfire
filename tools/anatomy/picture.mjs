// Gives a plain hero .glb another picture in place of its own, and notes on the file what was done to the picture.
// The picture is a .webp file, or another hero .glb (packed or plain) whose picture is taken.
// usage: node picture.mjs in.glb <picture.webp | other.glb> out.glb [note]
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [inp, pic, out, note] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const one = (doc, file) => {
  const all = doc.getRoot().listTextures();
  if (all.length !== 1) throw new Error(`${file}: expected one picture, found ${all.length}`);
  return all[0];
};
const doc = await io.read(inp);
let image = readFileSync(pic), type = 'image/webp';
if (pic.endsWith('.glb')) { const from = one(await io.read(pic), pic); image = from.getImage(); type = from.getMimeType(); }
one(doc, inp).setImage(image).setMimeType(type);
if (note) { const asset = doc.getRoot().getAsset(); asset.extras = { ...(asset.extras || {}), repainted: note }; }
await io.write(out, doc);
