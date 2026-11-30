# World props: how to use them

Static props made in the heroes' own pipeline, so the world matches the heroes. All files are glTF binary
packed like the heroes: Meshopt compression, one 1024 WebP texture, metallic 0, roughness 1. The loader needs
a Meshopt decoder (`GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` in three.js).

Space: metres, Y up, the front faces +Z, origin on the ground at the centre of the footprint. Textures are
in flat neutral light: the game lights the props itself.

What faces +Z: the dummies' chests, the rack's shield, the stall's counter, the cart's shafts, the side of the
well its picture showed (winch handle to the viewer's right), the knight's face.

| File | What | Size (width x depth x height) | Triangles | File |
| --- | --- | --- | --- | --- |
| `dummy.glb` | Straw training dummy: post, crossbar, sack body and head, straps, a painted target | 1.24 x 0.92 x 1.87 m | 7,200 | 261 KB |
| `dummy_tough.glb` | The same on a thicker post, with a dented iron breastplate and an old helm | 1.39 x 1.02 x 2.07 m | 8,500 | 252 KB |
| `weapon_rack.glb` | Weapon stand: a round shield and two spears on a timber frame | 2.00 x 0.48 x 1.90 m | 9,000 | 358 KB |
| `market_stall.glb` | Timber stall with a faded striped awning, apples on the counter, crates | 2.92 x 2.00 x 2.31 m | 10,000 | 383 KB |
| `hay_cart.glb` | Two-wheeled cart with a load of hay, its shafts resting on the ground | 2.19 x 3.18 x 1.50 m | 10,100 | 389 KB |
| `well.glb` | Round stone well with a thatched timber roof, a winch and a bucket | 2.00 x 1.86 x 2.35 m | 10,000 | 431 KB |
| `statue_knight.glb` | Weathered stone knight with a sword, on a plinth | 1.21 x 1.12 x 3.20 m | 11,000 | 394 KB |

## Nodes

Every prop is one named empty node on the ground at the centre, with the mesh as its child (the packer
moves a mesh node to the middle of its mesh; the named parent stays put, so place and turn the parent).

| File | Nodes |
| --- | --- |
| `dummy.glb`, `dummy_tough.glb` | `post` (stands still; `extras`: `height`, `joint_height`) with child `post_mesh`, and `body` with child `body_mesh` |
| the other five | `<file name>` (`extras`: `size` as [width, depth, height]) with child `<file name>_mesh` |

### The training dummies

`dummy.glb` replaces the earlier doll. Both dummies are in two parts so that the upper part can rock when it
is hit:

- `post`: the cross foot, its braces and the post. It does not move.
- `body`: the sack torso and head, the crossbar with its sleeves, the straps, and on the plain dummy the
  painted target. Its origin is where the body sits on the post (`joint_height`: 0.84 m on `dummy.glb`,
  0.93 m on `dummy_tough.glb`). Rock it by rotating the node `body` about X or Z:

```js
const body = dummy.getObjectByName('body');
body.rotation.x = 0.12 * Math.sin(t * 14) * Math.exp(-t * 5);   // a knock that dies away
```

The two nodes share one material and one texture. `dummy_tough.glb` wears a dented iron breastplate and an
old kettle helm instead of the target, on a thicker post.

## How they were made

The two dummies were built by hand in Blender (the picture model would not draw a training dummy): lathed
sacks, boxes and tubes, covered with flat material swatches painted by Stable Diffusion XL (burlap, wood,
leather, straw, iron) and baked into one texture in flat light with a little soft shade in the hollows.

The other five went the heroes' route: an approved concept painting, a shape from Hunyuan3D-2, the painting
projected back on with its studio light evened out, then levelled, squared up, sized and thinned in Blender.

## Known limits

- The five generated props were each made from one painting: the side the painting shows is crisp. On the
  rack, the cart and the well the far side repeats the near side in mirror image; on the stall and the statue
  it is plain (the statue's back is bare grey stone).
- Thin parts (spear shafts, wheel spokes, the well's rope) came out thicker and lumpier than painted. The
  cart's shafts were added by hand, because its painting had none.
- Sizes follow each model's own proportions: the stall is 2.3 m tall and the well 2.35 m, a little under the
  2.6 m and 3 m first asked for. Scale the named node if a prop should be bigger.
- None has collision shapes or lighter copies; the sizes in the table are the bounding boxes.
