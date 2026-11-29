# Hero assets: how to use them

All files are glTF binary, packed for the web: Meshopt compression (geometry and animation), WebP textures.
The loader needs a Meshopt decoder (`GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` in three.js).

Space: metres, Y up, the model faces +Z, origin on the ground under the middle of the body.
Materials: one base-colour texture (1024 x 1024), metallic 0, roughness 1. No normal or roughness maps.

| File | Triangles | Size | Notes |
| --- | --- | --- | --- |
| `ysolde/ysolde.glb` | 20,000 | 315 KB | Skinned, 23 bones, at most 4 weights a vertex. 2.10 m to the top of the hat, eyes at 1.62 m, hat brim 1.06 m across |
| `ysolde/staff.glb` | 5,000 | 101 KB | 2.0 m long, origin at its foot. Nodes `grip` (0.85 m up) and `tip` (the flame, 1.47 m up) |
| `shared/anims.glb` | none | 200 KB | 21 clips on the shared skeleton, no mesh |
| `../props/dummy.glb` | 8,000 | 157 KB | 1.85 m tall, origin at the base, static |

## The shared skeleton

Every human-shaped hero carries the same 23 bones, with the same names, hierarchy and rest orientations
(the skeleton of the Quaternius Universal Animation Library, without fingers). Rest pose is a T-pose.

```
root
  pelvis
    spine_01 > spine_02 > spine_03
      neck_01 > Head
      clavicle_l > upperarm_l > lowerarm_l > hand_l > (node) hand_l_attach
      clavicle_r > upperarm_r > lowerarm_r > hand_r > (node) hand_r_attach
    thigh_l > calf_l > foot_l > ball_l
    thigh_r > calf_r > foot_r > ball_r
```

Only the bone positions differ between heroes (their proportions). That is why one clip file serves all of
them: a clip stores bone rotations, which are the same for everyone.

The node that holds the skeleton (`ysolde_rig`) carries two numbers in `extras` (three.js: `userData`):
`hip_height` (metres from the ground to the pelvis bone, 0.7782 for Ysolde) and `height`.

## Playing a clip on a hero

Clips are in place (no root motion), 30 frames a second, and start at time 0. Tracks are named by bone, so
they bind to any hero by name. One adjustment is needed per hero: the pelvis position track is in the
library's proportions, so multiply its values by `hero.hip_height / ref_hip_height`. `ref_hip_height`
(0.9167) is in the `extras` of the node `hero_rig` in `anims.glb`.

```js
const k = hero.userData.hip_height / 0.9167;            // read both numbers from the files
const clip = source.clone();
for (const track of clip.tracks) {
  if (track.name === 'pelvis.position') track.values = track.values.map(v => v * k);
}
mixer.clipAction(clip).play();
```

| Clip | Length | Plays | Bones | Made from (library clip) |
| --- | --- | --- | --- | --- |
| `idle` | 2.50 s | loop | all | Idle_Loop |
| `run_fwd` | 0.93 s | loop | all | Jog_Fwd_Loop |
| `run_back` | 0.93 s | loop | all | Jog_Fwd_Loop, played backwards |
| `strafe_l` | 0.93 s | loop | all | Jog_Fwd_Loop, hips turned 62 degrees left, chest kept forward |
| `strafe_r` | 0.93 s | loop | all | Jog_Fwd_Loop, hips turned 62 degrees right, chest kept forward |
| `jump` | 1.33 s | once | all | Jump_Start |
| `fall` | 2.50 s | loop | all | Jump_Loop |
| `land` | 1.27 s | once | all | Jump_Land |
| `cast_primary` | 0.90 s | once | all | Spell_Simple_Enter (sped up) + Shoot + Exit (sped up); the left hand casts, release at about 0.27 s |
| `cast_ability` | 1.00 s | once | all | Punch_Cross |
| `cast_ult` | 1.53 s | once | all | Sword_Attack |
| `hit` | 0.33 s | once | all | Hit_Chest |
| `death` | 2.40 s | once | all | Death01 (ends lying on the back) |
| `victory` | 2.00 s | once | all | Idle_Loop with the right arm thrown up |
| `walk` | 1.33 s | loop | all | Walk_Loop |
| `sprint` | 0.67 s | loop | all | Sprint_Loop |
| `roll` | 1.47 s | once | all | Roll |
| `spell_ready` | 2.10 s | loop | all | Spell_Simple_Idle_Loop |
| `dance` | 1.00 s | loop | all | Dance_Loop |
| `hold_staff` | 1.67 s | loop | right arm only | Sword_Idle |
| `staff_fire` | 0.40 s | once | right arm only | Sword_Idle pose with a forward thrust |

The first fourteen are the set the game asked for; the rest are extras.

### Arm-only clips

`hold_staff` and `staff_fire` carry tracks for `clavicle_r`, `upperarm_r`, `lowerarm_r` and `hand_r` only.
They are meant to sit on top of a full-body clip for a hero who carries something in the right hand: remove
those four bones' tracks from the full-body clip, then play both.

```js
const armed = new Set(holdClip.tracks.map(t => t.name));
const body = runClip.clone();
body.tracks = body.tracks.filter(t => !armed.has(t.name));
mixer.clipAction(body).play();
mixer.clipAction(holdClip).play();
```

Without it, Ysolde's staff swings with her arm when she runs.

## Putting a prop in a hand

`hand_r_attach` and `hand_l_attach` sit in the palm. Their local +Y is the way a gripped shaft points (out of
the thumb side of the fist). A prop's `grip` node marks where the hand closes. To hold the staff:

```js
const staff = staffGltf.scene;
staff.position.copy(staff.getObjectByName('grip').position).multiplyScalar(-1);
hero.getObjectByName('hand_r_attach').add(staff);
```

`tip` is where a bolt should leave the staff: read its world position each time one is fired.

## Known limits

- The hands are single blocks: no finger bones, so a held prop passes through a closed fist or sits against
  an open palm.
- Skin weights are automatic. Expect some stretching at the shoulders and where the coat meets the legs in
  wide poses.
- Heroes are chunkier than the mannequin the clips were made on. Arms and legs are bound a few degrees wider
  than the clips ask for (14 and 5 degrees for Ysolde) so hands clear the coat; hands can still brush the
  body in some poses.
- The face is painted in the texture: no eye, jaw or brow movement.
- The free part of the animation library has no true strafes or backward run; the derived ones are stand-ins.
