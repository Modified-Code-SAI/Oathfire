# Hero assets: how to use them

All files are glTF binary, packed for the web: Meshopt compression (geometry and animation), WebP textures.
The loader needs a Meshopt decoder (`GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` in three.js).

Space: metres, Y up, the model faces +Z, origin on the ground under the pelvis.
Materials: one base-colour texture per file, metallic 0, roughness 1. No normal or roughness maps.

## Layout

```
heroes/<class>/male.glb      one hero
heroes/<class>/female.glb    the same class, other version (same kit, same colour)
heroes/<class>/<weapon>.glb  weapons, shared by both versions of the class
heroes/<class>/arms_male.glb, arms_female.glb   that hero's two arms alone, for the first-person view
heroes/shared/anims.glb      24 animation clips for every hero
heroes/necromancer/thrall.glb, giant.glb          the skeletons the necromancer raises
heroes/druid/cat.glb, bear.glb                    the druid's two beast forms, with their own clips
heroes/druid/paws_cat.glb, paws_bear.glb          the forms' front legs alone, for the first-person view
heroes/druid/fp_cat.glb, fp_bear.glb              the forms' paws made for the first-person view, with their own clips
heroes/shaman/totem_water.glb, totem_stone.glb, totem_storm.glb   the shaman's three totems
props/                       world props: two training dummies, weapon rack, stall, cart, well, statue (see props/README.md)
```

`<class>` is one of `warrior`, `templar`, `pyromancer`, `necromancer`, `rogue`, `druid`, `cleric`, `shaman`.

## Inside a hero file

| Node | What |
| --- | --- |
| `<class>_<male or female>_rig` | Holds the skeleton. `extras` (three.js: `userData`): `hip_height`, `height` in metres |
| `<class>_<male or female>` | The full mesh: about 29,500 triangles, skinned, at most 4 weights a vertex |
| `<class>_<male or female>_lod1` | A lighter copy: 11,000 triangles, same skeleton, same material and texture |
| `hand_r_attach`, `hand_l_attach` | Empty nodes in the palms, children of the hand bones |

Both meshes are in the scene: **show one and hide the other**. The texture is 2048 x 2048.
Every hero is scaled so the eyes sit at 1.62 m; horns, antlers and helmets rise above the 1.8 m capsule.

| Class | Version | Name | Hip height | Top | File |
| --- | --- | --- | --- | --- | --- |
| warrior | male | Ragnor Warbrand | 0.906 | 1.86 | 719 KB |
| warrior | female | Ragnhild Warbrand | 0.916 | 1.87 | 705 KB |
| templar | male | Iskren Sunbrand | 0.913 | 1.89 | 784 KB |
| templar | female | Iskra Sunbrand | 0.971 | 1.80 | 774 KB |
| pyromancer | male | Sorvan Cinderwrath | 0.881 | 1.78 | 710 KB |
| pyromancer | female | Sorcha Cinderwrath | 0.943 | 1.83 | 653 KB |
| necromancer | male | Malrik Gravecall | 0.911 | 1.86 | 714 KB |
| necromancer | female | Malys Gravecall | 1.021 | 1.94 | 735 KB |
| rogue | male | Kesh Nightfang | 0.950 | 1.86 | 618 KB |
| rogue | female | Kessa Nightfang | 0.945 | 1.84 | 595 KB |
| druid | male | Ulvar Thornhide | 0.918 | 1.96 | 823 KB |
| druid | female | Ulva Thornhide | 0.930 | 1.93 | 767 KB |
| cleric | male | Marek Graveward | 0.883 | 1.80 | 722 KB |
| cleric | female | Maren Graveward | 0.981 | 1.83 | 702 KB |
| shaman | male | Vokar Stormrend | 0.888 | 1.80 | 658 KB |
| shaman | female | Vokara Stormrend | 0.923 | 1.89 | 738 KB |

Read `hip_height` from the file rather than from this table.

## The shared skeleton

Every hero carries the same 23 bones, with the same names, hierarchy and rest orientations (the skeleton of
the Quaternius Universal Animation Library, without fingers). Rest pose is a T-pose. Note the capital H in
`Head`.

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
| `hold_staff` | 2.00 s | loop | right arm only | Made for this game: upper arm hanging, forearm level, so a gripped shaft stands upright |
| `staff_fire` | 0.40 s | once | right arm only | Made for this game: a forward thrust from the `hold_staff` pose, peak at about 0.09 s |
| `hold_shield` | pose | loop | left arm only | Made for this game: shield lowered at the left side, its face turned outward |
| `raise_shield` | 0.23 s | once | left arm only | Made for this game: from the lowered pose to the raised one; play it backwards to lower |
| `shield_up` | pose | loop | left arm only | Made for this game: shield raised square in front of the body, top at chin height |

The first fourteen are the set the game asked for; the rest are extras.

### Arm-only clips

`hold_staff` and `staff_fire` carry tracks for `clavicle_r`, `upperarm_r`, `lowerarm_r` and `hand_r` only;
the three shield clips carry the same four bones of the left arm. They sit on top of a full-body clip for a
hero who carries something: remove those bones' tracks from the full-body clip, then play both.
`hold_staff` suits every one-handed weapon here (mace, sceptre, fork, axe, knife), not only staffs.

```js
const armed = new Set(holdClip.tracks.map(t => t.name));
const body = runClip.clone();
body.tracks = body.tracks.filter(t => !armed.has(t.name));
mixer.clipAction(body).play();
mixer.clipAction(holdClip).play();
```

Without the layer the right arm follows the body clip and a held staff swings about like a club. The
left hand stays free, so `cast_primary` (a left-hand cast) works together with `hold_staff`.

## Putting a weapon in a hand

A weapon file holds one mesh and two empty nodes: `grip` (where the hand closes) and `tip` (where a bolt
should leave it; read its world position each time one is fired). To hold a weapon:

```js
const weapon = weaponGltf.scene;
weapon.position.copy(weapon.getObjectByName('grip').position).multiplyScalar(-1);
hero.getObjectByName('hand_r_attach').add(weapon);
```

Weapons are authored for that call: with `hold_staff` playing, a shaft stands upright beside the hero, a
flat head (fork, winged sceptre, skull) faces forward, and an axe or knife leads with its edge. The attach
node's local +Y runs along a gripped shaft (out of the thumb side of the fist). Grips are 3.5 to 5 cm
thick, sized to the heroes' hands.

| File | What | Length | Size | Triangles | `grip` | `tip` |
| --- | --- | --- | --- | --- | --- | --- |
| `warrior/axe.glb` | Twin-bladed throwing axe | 0.80 m | 80 KB | 4,000 | 0.18 m up | 0.60 m up (between the blades) |
| `warrior/shield.glb` | Tower shield, 0.73 m wide | 1.35 m | 115 KB | 5,000 | middle of the back | top edge |
| `templar/mace.glb` | Sunburst mace | 1.00 m | 171 KB | 5,000 | 0.18 m up | 0.85 m up (the head) |
| `pyromancer/staff.glb` | Flame-fork staff | 1.90 m | 140 KB | 6,000 | 0.46 m up | 1.77 m up (the fork) |
| `necromancer/scepter.glb` | Skull-topped bone sceptre | 1.20 m | 176 KB | 5,000 | 0.30 m up | 1.08 m up (the skull) |
| `rogue/knife.glb` | Throwing knife; use one in each hand | 0.45 m | 109 KB | 2,500 | 0.10 m up | 0.44 m up (the point) |
| `druid/staff.glb` | Short thornwood staff | 1.35 m | 158 KB | 5,000 | 0.27 m up | 1.01 m up (the crystal) |
| `cleric/scepter.glb` | Winged silver sceptre | 1.25 m | 170 KB | 5,000 | 0.56 m up | 1.10 m up (the crystal) |
| `shaman/fork.glb` | Two-pronged storm fork | 1.15 m | 135 KB | 5,000 | 0.29 m up | 0.98 m up (between the prongs) |

Each weapon's crisp, painted side is its front (+Z in its own file); backs are plainer.

### The warrior's shield

The shield goes on the left arm with the same call, on `hand_l_attach`. Its `grip` node sits just behind
the middle of its back, so the forearm lies against it. Three left-arm clips pose it: `hold_shield`
(lowered at the side, face outward), `raise_shield` (0.23 s, lowered to raised; play it backwards to
lower) and `shield_up` (raised square in front, top at chin height). Layer them like the staff clips.

### The rogue's knives

One model for both hands: attach a second copy on `hand_l_attach`. There is no left-hand hold clip, so the
left knife follows the body clip.

## First-person arms

`heroes/<class>/arms_male.glb` and `arms_female.glb` hold that hero's two arms for the first-person view:
the forearms and half the upper arms cut from the body model, and a fist on each wrist that was built for
a close view. They are 62 to 95 KB each.

| Node | What |
| --- | --- |
| `<class>_<male or female>_arms_rig` | Holds the skeleton. `extras`: `shoulder_height`, the height of this file's origin on the body, in metres |
| `arm_l`, `arm_r` | Two skinned meshes on the one skeleton, 3,900 to 5,550 triangles each (3,400 of them the fist). No lighter copy |
| `spine_03` | The root bone here; the two arm chains hang from it. Leave it at rest |
| `clavicle_*`, `upperarm_*`, `lowerarm_*`, `hand_*` | The same names, rest pose and proportions as in the hero's body file |
| `hand_r_attach`, `hand_l_attach` | The same attach nodes: weapons go on with the same call |

Space: metres at real scale, facing +Z like the body, **origin at the midpoint between the two shoulder
joints**. The eyes are at 1.62 m on every hero, so they sit `1.62 - shoulder_height` above the origin and
about 0.07 m in front of it.

**There is no texture in these files.** The arms keep the body's texture coordinates (`TEXCOORD_0`) and
their material carries the body material's name (`<class>_<male or female>_mat`), white, metallic 0,
roughness 1. Give that material the body's texture:

```js
const sheet = bodyMesh.material.map;                       // from male.glb or female.glb
arms.traverse(o => { if (o.isSkinnedMesh) { o.material.map = sheet; o.material.needsUpdate = true; } });
```

Clips bind by bone name, as on the body. Keep only the tracks of the eight arm bones (drop `spine_03` and
everything else, or the arms turn away from the camera and the mixer warns about missing bones):

```js
const ARM = /^(clavicle|upperarm|lowerarm|hand)_[lr]\./;
const forArms = clip.clone();
forArms.tracks = forArms.tracks.filter(t => ARM.test(t.name));
```

`hold_staff`, `staff_fire`, `hold_shield`, `raise_shield` and `shield_up` play unchanged, and a full-body
clip filtered this way (for example `cast_primary` for the left hand) plays under them once the bones the
arm-only clip drives are removed from it, as shown in "Arm-only clips".

Seen from the true eye position, only the hands and the weapon show at the edges of the view. The check
pictures were taken with the camera 0.30 m behind and 0.16 m above the arms' origin, looking 14 degrees
down, with a horizontal field of view of 80 degrees; treat that as a starting offset for a view model.

### The fists

The hands of the body models are lumps meant for a view from a few metres away, so each arm ends at the
wrist and carries a fist made from scratch: four fingers and a thumb closed round a shaft.

- The fist has the proportions of a real hand: finger bones of 4.4, 2.6 and 2.2 cm (index), fingers about
  2 cm thick, a palm 10 cm long and 8.4 cm across the knuckles with both pads at its heel, a thumb that
  lies on the shaft above the index finger. The bones have fixed lengths, so the fingers reach about half
  way round a 4 cm grip and the heel of the hand closes it from the other side; on a thinner grip they
  reach further, and with nothing in the hand the tips fold into the palm. Men's hands are 1.02 to 1.12
  times this size, women's 0.94 to 1.04.
- It wears what the hero wears: a gauntlet with a plate on the back of the hand, a knuckle guard and a
  flared cuff (both warriors, the male templar, pyromancer and necromancer), a glove with a soft cuff (the
  female pyromancer and necromancer, both rogues), or nothing (everyone else).

- A fist stands on its hand's attach node, closed round the attach node's +Y axis. A weapon put on with
  the usual call therefore sits in the grip. Sliding a weapon along its own shaft (as the first-person
  staff is) keeps it in the grip.
- The right fist is closed to the thickness of the class weapon's grip: warrior 4.3 cm, templar 4.7,
  pyromancer 4.2 (measured 0.8 m above the staff's `grip` node, where the first-person view holds it),
  necromancer 3.8, rogue 3.2, druid 4.0, cleric 5.2, shaman 4.1. The left fist is closed tight (2.5 cm),
  except the rogue's, which holds the second knife.
- A fist follows its hand bone alone. There are no finger bones and no open hand: a cast from the left
  hand is a closed fist thrust forward.
- A fist has one colour. All its texture coordinates point at a single spot of the body's sheet that has
  the colour of the old hand (skin, glove or gauntlet), so binding the body's sheet colours it too.
- The folds between the fingers are shaded with a vertex colour (`COLOR_0`; white on the rest of the arm).
  `GLTFLoader` turns `vertexColors` on for the file's own material, so set the texture on that material
  as shown above. If the arms are given the body's material instead, only this shading is lost.

### What is still rough

The forearms and upper arms are still the body's own surface: a soft texture at this range, and flat
facets where a pauldron, a coat or a fused hand was cut away. A wrist of plain colour joins the fist to
the cuff. On five heroes one arm tore too badly when it was cut free, so it is the mirror image of the
other arm, texture included: the right arm of `pyromancer/arms_male`, `rogue/arms_male`,
`rogue/arms_female` and `cleric/arms_female`, and the left arm of `shaman/arms_female`.

## Kit extras

### The necromancer's skeletons

`necromancer/thrall.glb` and `necromancer/giant.glb` are built exactly like hero bodies: a rig node
(`necromancer_thrall_rig`, `necromancer_giant_rig`) with `hip_height` and `height` in its `extras`, the full
mesh, a lighter copy with the suffix `_lod1`, and the 23 shared bones. Every clip in `shared/anims.glb` plays
on them with the same pelvis scaling as a hero. They have no attach nodes and carry nothing.

| File | Stands | `hip_height` | Triangles (full / `_lod1`) | Texture | Size |
| --- | --- | --- | --- | --- | --- |
| `thrall.glb` | 1.6 m | 0.746 | 13,300 / 5,000 | 1024 | 367 KB |
| `giant.glb` | 3.6 m | 1.853 | 18,800 / 11,000 | 2048 | 790 KB |

Both are bent forward by build: their spines keep that curve while a clip plays, because the clips only add
rotations. Clips that suit them: `idle`, `run_fwd` for the thrall and `walk` for the slower giant,
`cast_ability` for the thrall's claw, `cast_ult` for the giant's smash, `hit`, `death`.

### The druid's beast forms

`druid/cat.glb` (Dire Cat) and `druid/bear.glb` (Elderbear) each hold a rig node (`druid_cat_rig`,
`druid_bear_rig`), the full mesh (`druid_cat`, `druid_bear`), a lighter copy with the suffix `_lod1`, and
**their own clips inside the file** (`gltf.animations`). Origin on the ground under the middle of the body,
facing +Z, like a hero, so a form can stand in for the hero's model where it is.

| File | Size of the animal | Triangles (full / `_lod1`) | Texture | File |
| --- | --- | --- | --- | --- |
| `cat.glb` | 1.15 m at the shoulder, 1.3 m to the ears, 2.1 m long with the tail | 17,900 / 9,000 | 2048 | 656 KB |
| `bear.glb` | 2.2 m at the shoulder, 2.3 m at the rump, 3.56 m long, 1.4 m wide | 20,000 / 11,000 | 2048 | 608 KB |

`extras` on the rig node: `height`, `length`, `shoulder_height` (metres) and `run_speed` (below).

The two share one four-legged skeleton by name (the cat has four tail bones more):

```
pelvis                                     (hips; moves the whole body)
  spine_01 > spine_02 > neck_01 > Head
    spine_02 > clavicle_l > upperarm_l > lowerarm_l > hand_l      front leg: shoulder blade to paw
    spine_02 > clavicle_r > ...
  thigh_l > calf_l > foot_l > ball_l                               hind leg: hip to toes
  thigh_r > ...
  tail_01 > tail_02 > tail_03 > tail_04                            cat only
```

The bones differ in position and rest pose between the two files, so a clip belongs to its own file.

| Clip | Cat | Bear | Plays | What |
| --- | --- | --- | --- | --- |
| `idle` | 3.00 s | 3.60 s | loop | Stands square, breathes, looks about; the cat's tail sways |
| `run` | 0.40 s | 0.70 s | loop | A gallop, in place. The feet match a ground speed of `run_speed` (cat 7.1 m/s, bear 5.4 m/s): scale the clip's speed by actual speed / `run_speed` |
| `attack` | 0.33 s | 0.60 s | once | A swipe of the right front paw; it lands at about 58 % of the clip (0.19 s, 0.35 s) |
| `jump` | 0.40 s | | once | Cat only, for the pounce: crouch, spring; ends stretched in the air, so hold the last frame while airborne |
| `hit` | 0.30 s | 0.33 s | once | A flinch |
| `death` | 1.30 s | 1.80 s | once | Falls onto its right side and lies there |

All clips are 30 frames a second and start at time 0. They carry a rotation track for every bone and a
position track for `pelvis`; no scaling is needed.

Known limits: paws are held flat but not locked to the ground, so they slide a little; there is no turn,
no strafe and no backward clip (the run plays for every direction); the cat's whiskers were removed (the
generator had built them as thick ribbons); each animal was made from one side-view painting, so the far
side is its mirror in colour and the bear's face came out paler than in the painting.

#### First-person paws

`druid/paws_cat.glb` (69 KB) and `druid/paws_bear.glb` (103 KB) hold each form's two front legs, laid out
like the heroes' first-person arms so that the same code can load both:

| Node | What |
| --- | --- |
| `druid_cat_arms_rig`, `druid_bear_arms_rig` | Holds the skeleton. `extras`: `shoulder_height` (0.80 and 1.25), the height of this file's origin on the animal |
| `arm_l`, `arm_r` | Two skinned meshes: each front leg from the middle of its upper bone down to the paw, closed where it was cut. Cat 1,800 to 1,900 triangles each, bear 2,900 to 3,100 |
| `spine_02` | The root bone here. Leave it at rest |
| `clavicle_*`, `upperarm_*`, `lowerarm_*`, `hand_*` | The front-leg bones, with the names, rest pose and proportions they have in the form's body file |

Origin at the midpoint between the two shoulder joints, real scale, facing +Z. No texture inside: the legs
keep the body's texture coordinates and the material carries the body material's name (`druid_cat_mat`,
`druid_bear_mat`), so bind the map of `cat.glb` or `bear.glb` exactly as for the heroes' arms. There are no
attach nodes and no vertex colours.

Three clips are inside each file, 30 frames a second from time 0, with rotations of the eight leg bones only
(the body's own movement is left out, so a clip shows what the legs do as seen from the shoulders):

| Clip | Cat | Bear | From |
| --- | --- | --- | --- |
| `strike` | 0.33 s | 0.60 s | The body's `attack`: the right paw swipes, landing at about 58 % |
| `run` | 0.40 s | 0.70 s | The body's `run`, a loop |
| `idle` | 3.00 s | 3.60 s | The body's `idle`: both legs standing, a loop |

The legs hang below the shoulders, so from an eye at the head they are out of view until `strike` or `run`
lifts a paw. They are the body's own surface, made to be seen from a few metres away: soft at arm's length.

#### First-person paws made for the eye (`fp_cat.glb`, `fp_bear.glb`)

`druid/fp_cat.glb` (291 KB) and `druid/fp_bear.glb` (493 KB) are the two forms' paws for the first-person
view. They are not cut from the animals: each paw was painted on its own (top and underside), modelled from
that painting and posed for this view, the way the heroes' `fp_male.glb` and `fp_female.glb` arms are made,
and they follow those files' conventions. They replace `paws_cat.glb` and `paws_bear.glb`, which stay in
place until the game has switched over.

The file is in the eye's own space. The node `fp_root` is the eye: **+X right, +Y up, looking down -Z**,
metres at real scale, exactly a three.js camera's own axes. Add the file's scene to the view scene at the
origin with no offset, tilt or scale, and play clips; put sway, bob and landing on `fp_root` as small
offsets. Every clip was made and checked through a lens of **54 degrees top to bottom** (near 0.01; the
number is also in `fp_root`'s extras as `lens`).

| Node | What |
| --- | --- |
| `fp_root` | The eye, and the holder of the skeleton. `extras` (three.js: `userData`): `clips`, `lens` |
| `arm_r`, `arm_l` | Two skinned meshes, 10,000 triangles each: one foreleg from behind the shoulder to the claws. The left is the right mirrored. They share one material and one 2048 x 2048 texture (cat 107 KB, bear 246 KB as WebP); metallic 0, roughness 1; no vertex colours |
| `upperarm_*`, `lowerarm_*`, `hand_*`, `toes_*` | Four bones a leg (`_r`, `_l`): shoulder to elbow, elbow to wrist, the paw, and all the toes and claws together |
| `claws_r`, `claws_l` | Empty nodes at the tips of each paw's middle claws, children of the `toes` bones: where a slash starts |

Bone axes: Y runs along the bone and Z points toward the pads, so a positive turn about X curls a paw toward
the ground. The files are packed like the bodies (Meshopt, WebP, quantised positions), so they need the same
loader set-up. Set `frustumCulled = false` on the two meshes: the legs reach from behind the eye.

Six clips are inside each file, 30 frames a second from time 0. Every clip keys every bone, and the
one-shots end on the pose `idle` starts from, so they can be cut to `idle` without a blend.

| Clip | Cat | Bear | What |
| --- | --- | --- | --- |
| `idle` | 4.80 s, loop | 4.80 s, loop | Both paws held up into the bottom of the view, claws toward the crosshair, the weight shifting from one to the other |
| `run` | 0.40 s, loop | 0.70 s, loop | The paws reach and pull in turn. The reaching paw's claws rise to about a fifth of the half height below the crosshair's level, well to one side of it |
| `strike` | 0.33 s | 0.53 s | The right paw: up to just under the crosshair with its claws bared, then a rake straight down, then back to rest. The other paw dips out of the way |
| `strike_l` | 0.33 s | 0.53 s | The same with the left paw, for strikes that alternate |
| `hit` | 0.33 s | 0.33 s | Both paws flinch back and down |
| `equip` | 0.33 s | 0.33 s | Both paws come up into view from below, for the change into the form |

`fp_root.userData.clips[name]` holds, for each clip: `length` (seconds), `loop`, `arms` (`"r"`, `"l"` or
`"both"`: which leg acts), and where it applies:

- `fire` on the strikes: the moment the paw is at its hit pose, 0.07 s for the cat and 0.08 s for the bear.
  The game's rules strike on the press, so a strike has no wind-up: play it from time 0 on the press.
- `pace` on `run`: the ground speed in metres a second at which the clip plays at its own rate, 8.6 for the
  cat and 6.3 for the bear (the druid's 6.6 times each form's `moveSpeed` in `data.ts`). Play it at
  `speed / pace`.

The strikes are shorter than the forms' intervals (0.36 s and 0.6 s), so a held attack can restart the clip
on every blow, alternating `strike` and `strike_l`.

Checked in three.js at 16:9, 16:10 and 21:9: no open end of a leg comes into the picture in any clip. Measured
on the claw tips, as fractions of the picture's half height and half width at 16:9: in `idle` they stay 0.30
or more below the crosshair's level and 0.30 or more to its side; in `run` 0.20 or more below and 0.21 or more
to the side, so the middle tenth of the picture stays clear in both; in a strike they cross the middle 0.14
(cat) and 0.15 (bear) below the crosshair and come no higher.

The fur is painted light enough to be read without help: the cat's is a slate grey around (82, 86, 91) and
the bear's a brown around (106, 84, 66) in the 0 to 255 scale of the texture, so the brightening that
`paws_*.glb` needed is not needed here. The green markings are painted in the same texture; to make them glow, use
the texture as the emissive map too, at a low strength.

What is still rough: the toes of a paw move together on one bone, and the claws do not slide out. The sides
of each leg are painted from the top picture turned a quarter round, with the green markings left out, so a
marking stops where the side begins. The generator built a ball of a heel under the cat's wrist; it is
scaled flat, which leaves the pads' relief there shallow. Behind the shoulder each leg is a plain sleeve in
one fur colour, out of the picture at the three screen shapes above. The clips are first versions made from
pictures of this view; they have not been seen in the game yet.

### The shaman's totems

Static props: `shaman/totem_water.glb` (Wellspring, 1.5 m), `shaman/totem_stone.glb` (Granite, 1.5 m) and
`shaman/totem_storm.glb` (Thunderhead, 2.4 m). Origin on the ground at the centre, 5,000 to 6,000
triangles, one 1024 texture, about 160 to 180 KB each. They fit the radii in the game's data (0.35,
0.35, 0.5 m).

| Node | What |
| --- | --- |
| `totem_water` (or `totem_stone`, `totem_storm`) | The root of the totem, with its textured mesh below it |
| `crown` | An empty node at 0.85 of the height, where the game's data says the power comes from |
| `team_band` | A separate mesh: two plain hoops round the totem, in their own untextured material `team_tint` (light grey). Colour it per team: `scene.getObjectByName('team_band').material.color.set(teamColour)` |

The totems were made from one front-view painting each: their backs are plain.

## Known limits

- Each hero was made from one front-view painting. Fronts are crisp; backs are plainer, softer and partly
  invented by the generator. Third-person views from behind will show it.
- Hands are single blocks: no finger bones. A held weapon passes through a closed fist.
- The first-person forearms are cut from these same bodies, so they show the soft texture at a much closer
  range; their fists are purpose-built and plain-coloured. See "First-person arms".
- Long capes, coat tails, tabards and hair are part of the body mesh and follow the pelvis, spine or head.
  They do not swing, and they can pass through a leg in a wide stride.
- Where a hand rested on a hip or a coat in the painting, the two surfaces were fused. The fused faces were
  cut away, which leaves small holes that the arm covers in most poses.
- Skin weights are automatic. Expect some stretching at the shoulders under big pauldrons.
- Faces are painted in the texture: no eye, jaw or brow movement.
- The free part of the animation library has no true strafes or backward run; the derived ones are stand-ins.
- The two versions of a class are separate paintings of one design, not one model with two bodies, so their
  armour differs in detail.
