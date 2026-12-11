// Packs a plain hero .glb for the web as the hero files were packed when they were made: quantized (positions to
// 14 bits, normals to 8 as octahedral pairs, picture coordinates to 12, weights to 8), Meshopt, the picture left as
// it is. gltfpack is not used: it renames the mesh nodes and adds a transform to the picture's coordinates.
// usage: node pack.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const [inp, out] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: +(process.env.NORMAL_BITS || 8), quantizeTexcoord: 12, quantizeWeight: 8 }));
await io.write(out, doc);
