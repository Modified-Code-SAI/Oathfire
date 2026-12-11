// Unpacks a packed hero file (Meshopt, quantized) to a plain .glb Blender can read. usage: node unpack.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [inp, out] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
await doc.transform(dequantize());
for (const ext of doc.getRoot().listExtensionsUsed()) { if (ext instanceof EXTMeshoptCompression || ext instanceof KHRMeshQuantization) ext.dispose(); }
await io.write(out, doc);
const root = doc.getRoot();
console.log(inp, 'meshes', root.listMeshes().map(m => m.getName() + ':' + m.listPrimitives().map(p => p.getAttribute('POSITION').getCount() + 'v/' + p.getIndices().getCount()/3 + 't').join(',')).join(' '), 'skins', root.listSkins().length, 'joints', root.listSkins()[0]?.listJoints().length, 'tex', root.listTextures().map(t => t.getMimeType() + ' ' + t.getSize()).join(','), 'ext', root.listExtensionsUsed().map(e => e.extensionName).join(','));
