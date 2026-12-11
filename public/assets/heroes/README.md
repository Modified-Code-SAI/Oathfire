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
heroes/<class>/fp_male.glb, fp_female.glb       that hero's two arms for the first-person view: finger bones, own texture, every clip
heroes/<class>/hands_male.glb, hands_female.glb  those arms' hands cut off at the wrist, worn on the body (see "Hands with fingers on the bodies")
heroes/shared/anims.glb      24 animation clips for every hero
heroes/necromancer/thrall.glb, giant.glb          the skeletons the necromancer raises
heroes/druid/cat.glb, bear.glb                    the druid's two beast forms, with their own clips
heroes/shaman/totem_water.glb, totem_stone.glb, totem_storm.glb   the shaman's three totems
props/                       world props: two training dummies, weapon rack, stall, cart, well, statue (see props/README.md)
```

`<class>` is one of `warrior`, `templar`, `pyromancer`, `necromancer`, `rogue`, `druid`, `cleric`, `shaman`.

## Inside a hero file

| Node | What |
| --- | --- |
| `<class>_<male or female>_rig` | Holds the skeleton. `extras` (three.js: `userData`): `hip_height`, `height` in metres; `reshaped` once its proportions have been set (see "How the bodies are proportioned"). The file's own `asset.extras.repainted` says its back and sides were painted (see "How the backs were painted") |
| `<class>_<male or female>` | The full mesh: about 29,500 triangles, skinned, at most 4 weights a vertex |
| `<class>_<male or female>_lod1` | A lighter copy: 11,000 triangles, same skeleton, same material and texture |
| `hand_r_attach`, `hand_l_attach` | Empty nodes in the palms, children of the hand bones |

Both meshes are in the scene: **show one and hide the other**. The texture is 2048 x 2048.
Every hero is scaled so the eyes sit at 1.62 m; horns, antlers and helmets rise above the 1.8 m capsule.

| Class | Version | Name | Hip height | Top | File |
| --- | --- | --- | --- | --- | --- |
| warrior | male | Ragnor Warbrand | 0.934 | 1.82 | 719 KB |
| warrior | female | Ragnhild Warbrand | 0.965 | 1.81 | 705 KB |
| templar | male | Iskren Sunbrand | 0.932 | 1.85 | 784 KB |
| templar | female | Iskra Sunbrand | 0.972 | 1.78 | 774 KB |
| pyromancer | male | Sorvan Cinderwrath | 0.936 | 1.72 | 710 KB |
| pyromancer | female | Sorcha Cinderwrath | 0.965 | 1.79 | 654 KB |
| necromancer | male | Malrik Gravecall | 0.936 | 1.82 | 714 KB |
| necromancer | female | Malys Gravecall | 1.001 | 1.93 | 736 KB |
| rogue | male | Kesh Nightfang | 0.933 | 1.83 | 623 KB |
| rogue | female | Kessa Nightfang | 0.963 | 1.79 | 594 KB |
| druid | male | Ulvar Thornhide | 0.933 | 1.93 | 823 KB |
| druid | female | Ulva Thornhide | 0.963 | 1.89 | 767 KB |
| cleric | male | Marek Graveward | 0.936 | 1.75 | 722 KB |
| cleric | female | Maren Graveward | 0.968 | 1.78 | 702 KB |
| shaman | male | Vokar Stormrend | 0.936 | 1.77 | 658 KB |
| shaman | female | Vokara Stormrend | 0.964 | 1.83 | 737 KB |

Read `hip_height` from the file rather than from this table.

## How the bodies are proportioned

The generator knew a figure from one painting, and the bodies came out of it alike in their faults: short legs
under a long trunk as deep as it was wide, a head set straight on the shoulders with almost no neck and thrust
forward of the body, arms that ended at the hip, a shin much shorter than the thigh or a forearm much shorter
than the upper arm, and on several of the women a knee or an elbow some centimetres higher on one side than on
the other. Every body has been reshaped once, to the same few measures of a well-made figure:

| Measure | Men | Women |
| --- | --- | --- |
| Hip joint, as a share of the eyes' height | 0.58 | 0.60 |
| Neck, from where it leaves the shoulders to where the head turns | 8 to 9 cm | 8.5 to 9.5 cm |
| Wrist of a hanging arm, below the hip joint | 8.5 cm | 8 cm |
| Shin, as a share of the thigh | 0.90 to 1.02 | 0.90 to 1.02 |
| Forearm, as a share of the upper arm | 0.74 to 0.90 | 0.74 to 0.90 |
| Left and right | every part of an arm and a leg the same length | the same |

On top of those, chests that were as deep as they were wide were made shallower, heads were drawn back over
the spine and chests brought upright, body by body and judged by eye (`tools/anatomy/specs.py`, `BY_EYE`). A
leg is only ever made longer, never shorter, and by a fifth at most. The eyes are at 1.62 m as before, so a
body whose legs grew is a little smaller everywhere else.

Nothing is modelled anew. The reshaping (`tools/anatomy/reshape.py`) gives each bone a stretch about its own
joint, a turn that the bones it carries share, and a shift; works the joints out again from the hips outward;
and carries every point of the skin with the bones it is bound to, as a pose would, only that the result is
written back as the body's resting shape. Each bone keeps the direction it rests in, so the shared clips fit
as before. Cloth that hangs from the trunk below the hips is drawn down with the legs. Both meshes of a file
are reshaped alike. The first-person arms and the hand files are other files and are as they were.

`src/client/render/heroBodies.test.ts` reads the measures back from every file's skeleton, so a body put in
anew cannot quietly bring the old faults back.

To reshape again (after a change to `specs.py`, or for a body made anew), from the top of the repository:

```
python3 tools/anatomy/all.py <work folder> [class_body ...]
```

The work folder needs `@gltf-transform/core`, `extensions`, `functions` and `meshoptimizer` installed in it,
and Python needs numpy. The tool always starts from the bodies as they were made (the commit named in
`all.py`, or a new file put in the work folder's `made/`) and refuses a file marked `reshaped`: reshaping
twice would stretch a body twice. `measure.py` prints a folder of bodies' measures.

## How the backs were painted

Each body was made from one painting of its front. Its maker had to guess whatever the painting does not show,
and it guessed plain colour: the cleric's back was a smooth grey shell with no line between hair and armour, the
rogue woman's a black shape, the shaman's back carried his chest's muscles. Measured as the local contrast of
the picture's brightness over spans of 17 dots, the backs held 0.18 to 0.44 of what the fronts did, 0.32 for the
middle body (`plainness` in `tools/anatomy/backs.py`).

`tools/anatomy/backs.py` painted them once. Each body is drawn flat-lit from behind, from above and behind,
from the two back quarters and from the two sides, at 400 dots a metre. An open painting model run on the
machine itself (`paint.py`: DreamShaper 8 with LCM-LoRA, eight steps) paints detail over each drawing. It
starts from the drawing, so the colours stay the body's own; a depth guide made from the body (ControlNet 1.1
depth) holds it to the body's own shape; and a line of words per body (`LOOKS`) says what the front painting
shows it wearing. Each painted drawing is laid back on the picture, on the dots it sees squarely, that the
front painting does not cover and no earlier drawing has painted; a later drawing is made of the body as the
earlier ones left it, so it carries their work on round the body. What faces the front and is seen from it stays
as it was painted, and on the head everything round to the ears, so no face was touched.

The model paints a little duller than it is given: over the painted parts a sixth of the colour's strength
(Oklab chroma) was lost on average, and on some bodies half of it where the colour is strongest (the pyromancer
woman's red hair came out auburn, the druids' leaves a paler green). So the last step, `own_colours`, gives every painted part its own colouring
back. The paint's colouring averaged over a few centimetres of the body is moved to what was there before, and
the detail finer than that stays the paint's. Where the paint made another colour of a part, it is left as
painted: the templar's helmet and greaves, which the maker had guessed pale blue, stay the steel and gold the
front shows.

After the painting the backs hold 0.37 to 0.83 of the fronts' local contrast, 0.60 for the middle body, and the
painted parts 0.81 to 1.05 of the colour's strength they had, 0.94 on average. The least is the shaman man's,
whose back now has grey hair and fur over what was painted as his chest.

The painted picture goes in place of the old one with `tools/pictures/swap.py`, which keeps every other byte
of the file: meshes, skeleton and both meshes' reading of the picture are as they were. A painted file says so
in `asset.extras.repainted`; `backs.py` passes such a file over (painting over paint drifts from the body's own
colours), `all.py` keeps a painted picture when it reshapes, and `heroBodies.test.ts` fails if a body turns up
without the note.

To paint a body made anew, from the top of the repository:

```
python3 tools/anatomy/backs.py <work folder> [class_body ...]
```

Python needs numpy, scipy, pillow, torch, diffusers, transformers and peft; the three models (about 3 GB) are
fetched on the first run. A body takes about five minutes on four processor cores, with no graphics card. Add
the body's line to `LOOKS` first, and look at the drawings the tool leaves in the work folder: the model
paints what the words say, and a wrong word paints a wrong back.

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

### Standing tall

The shared clips stoop. Measured against the skeleton at rest (`tools/anatomy/pitch.py`): standing, the chest
is curled 17 degrees forward and the face looks 13 degrees down; walking, 18 and 15; running, 40 and 21;
sprinting, 47 and 23. On the library's slight figure that reads as readiness. On the heroes, broad and heavy
in the shoulder, it read as a hunched back and a hanging head from every side.

`src/client/render/posture.ts` straightens the clips once, as the shared file is loaded (`loadClips`): on
every key of a named clip, the bones of the back and the head are turned back about their own side-to-side
line by a fixed angle (`UPRIGHT`). All of a clip's own movement stays: the breath, the twist of a run, a
cast's reach. Standing comes to 5 degrees at the chest with the face level, a run to 23 degrees with the eyes
up off the ground. Falls, jumps, landings, rolls, blows taken and deaths are bent on purpose and are left as
they are. It costs nothing while the game runs. Each hero's own bearing ("A body standing still") and the
look up or down ("Heads with the aim") lie on top of it as before.

### Running to the side

The file's two sideways runs (`strafe_l`, `strafe_r`) are the run forward with the hips turned 62 degrees toward
the way the hero goes and the chest kept to the front, which is how a person runs sideways. But the legs then ran
where the hips face, 62 degrees off the aim, while the body travels at 90: measured in the game's own body code at
a full run, each planted foot was dragged backward 17 to 33 cm over the ground at every step.

`src/client/render/sideRun.ts` turns each thigh a further 28 degrees or so about the body's upright line on every
key of those two clips (`SIDE_RUN`), as the shared file is loaded. Knee, shin and foot go with the thigh, so the
leg works as it did, only along the way the body goes: the toes point along the run, the planted foot stays where
it was put down, and the feet pass a quarter of a metre apart. Head and chest face the aim, the hips are turned 62
degrees and the feet 90. The step over the ground is now the run forward's own, so the two share its pace
(`CLIP_SPEED` in rig.ts). `sideRun.test.ts` measures the feet on the file itself.

### Running backward

The file's run backward is the run forward played in reverse. The feet come down and push off where a run
backward would have them, but a forward runner kicks the heel up behind and drives the knee high, and in reverse
that reads as a film run the wrong way: the leg flung out level behind the body, the heel at hip height, hanging
there before it drops, and a quarter of a metre of bounce at every step.

`src/client/render/backRun.ts` lays the swing of each leg lower and shorter in that clip, as the shared file is
loaded (`BACK_RUN`): the ankle rises 16 cm above where it stands and no more (low lifts are kept, high ones
flattened toward that), what it travelled back beyond the place it lands is cut to under half, and a third is
taken out of the bounce of the hips. Thigh and shin are found again for every key from where the hip and the ankle
now are, the knee bending the way it bent; the foot keeps its own tilt. Each foot is on the ground when and where
it was, so the pace that keeps a planted foot still is unchanged. Back, arms and the turn of the hips are the
clip's own.

### Going slower than a run

The file has one run, a flying stride of four and a half metres, and heroes are often slower than it: slowed by an
enemy's ground (0.55 to 0.75 of their speed), advancing behind a raised shield (0.65), charging a lance (0.6), in
the middle of a great swing (0.25), or with a controller's stick pushed part-way. They used to play that same run
slowed down. Behind his shield the warrior sprinted in slow motion, five steps in three seconds; and since the
legs were never slowed below 0.55 of their pace, a hero at a walk's speed slid each planted foot 26 to 37 cm over
the ground at every step.

Now the legs are a mix of the run and a walk that goes the same way, played in step
(`src/client/render/walkRun.ts`):

- **The walks.** The file has one walk, straight ahead. `src/client/render/walks.ts` makes three more from it as
  the shared file is loaded: backward (the walk in reverse) and to each side (the hips turned 62 degrees as the
  sideways runs have them, the legs the rest of the way so the feet step straight along it, the back turned the
  other way in three parts so chest, arms and head stay on the aim, and the hips' own sway turned with the legs).
- **The mix by speed** (`runShare`). Up to a brisk walk (1.5 strides a second, about 1.8 m/s) the walk alone, each
  foot down half of the stride. From about 2.4 m/s a jog: at least 35% of it the run, taking 1.15 strides a second
  while more of the run comes into it and the stride grows with the speed. The run alone from about 5.4 m/s,
  which every hero's own speed is above, so a hero at full speed runs exactly as before. Between walk and jog
  the mix crosses over quickly, because a mix with only a little of the run in it has feet that neither stand
  nor leave the ground.
- **The rate of the steps** (`travel`, `strides`). How far a planted foot travels in a stride was measured for
  every tenth of the mix on the sixteen bodies, per metre of leg (`TRAVEL`; the bodies agree to within a few parts
  in a hundred). The legs are played at the rate that covers the hero's real speed with the mix they are in at
  that moment, so the foot stays put through a change of speed as well.
- **In step** (`WALK_STEP`). Each walk is set against its run so that the middle of a walking foot's long time
  on the ground falls on the middle of a running foot's short one.

Measured through the game's own body code, a body really travelling: a planted foot slides 1 to 2 cm a step at
a jog in each of the four directions (it was 6 to 7 cm at the warrior's shield pace) and about 5 cm at a walk, the
walk clip's own unevenness (it was 26 to 37 cm). Behind his shield the warrior takes seven steps in three seconds
in place of five. Footsteps are heard as the feet come down: the sound director spaces them by the same step
length (`stepLength`). `walkRun.test.ts` measures all of it on the hero files, through the rig as well.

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

### Carried, not fixed to the chest

`hold_staff` and `hold_shield` pose an arm against the chest, so on their own whatever the chest did the
weapon did with it. At a run the chest leans 23 degrees and turns a long way to each side with every stride:
every staff, mace and sceptre tipped as far forward, swept across the runner's body and face and out again,
and stabbed at the ground on a landing. The arm itself never moved.

`src/client/render/carry.ts` and `Biped.carry` mend it each frame, from what the clips are doing. The held
upper arm is turned back at the shoulder by 0.8 of what the chest leans beyond how it leans standing, and by
0.7 of what the chest is turned to a side (`CARRY_ARM.upright`, `ahead`), so the shaft stays near upright
beside the body and the forearm keeps pointing the way the hero goes, while the shoulder still goes forward
and back with the stride and takes the hand with it. The arm also keeps a share of the swing the clip gives a
free arm at that moment (`CARRY_ARM.swing` 0.38, the shield arm 0.22), so it pumps a little in step with the
legs. All of it is weighed by how much of the holding pose shows: a swing, a throw or an emote that takes the
arm has none, a raised shield stays square to the chest, and a thrust is steadied but does not swing. The
look up, down or to a side is laid on afterwards, so a staff still points where its bolt will go. A hero
with free hands (the rogue) is untouched. Per body it is two reads of the chest's turn and a few turns of
two bones for each held arm.

### The warrior's shield

The shield goes on the left arm with the same call, on `hand_l_attach`. Its `grip` node sits just behind
the middle of its back, so the forearm lies against it. Three left-arm clips pose it: `hold_shield`
(lowered at the side, face outward), `raise_shield` (0.23 s, lowered to raised; play it backwards to
lower) and `shield_up` (raised square in front, top at chin height). Layer them like the staff clips.

### The rogue's knives

One model for both hands: attach a second copy on `hand_l_attach`. There is no left-hand hold clip, so the
left knife follows the body clip.

## First-person arms with fingers (`fp_male.glb`, `fp_female.glb`)

`heroes/<class>/fp_male.glb` and `fp_female.glb` are each hero's own two arms for the first-person view:
hand, forearm and a plain sleeve behind the elbow, modelled from a painting of that hero's hand, on a
skeleton with finger bones, with every first-person clip of the class inside the file. The game uses them
(`src/client/render/heldArms.ts`); the first version they replaced, `arms_male.glb` and `arms_female.glb`,
is no longer in the repository.

### Space

The file is in the eye's own space. The node `fp_root` is the eye: **+X right, +Y up, looking down -Z**,
metres, exactly a three.js camera's own axes. Add the file's scene to the view scene at the origin and play
clips; put sway, bob, landing and recoil on `fp_root` as small offsets. Every clip was made and checked
through a lens of **54 degrees top to bottom** (near 0.01) at 16:9, 16:10 and 21:9: at those shapes the
sleeves always leave the picture at its bottom or side edge.

```js
const gltf = await loader.loadAsync(`heroes/${cls}/fp_${body}.glb`);   // Meshopt + WebP, as the bodies
const root = gltf.scene.getObjectByName('fp_root');
viewScene.add(gltf.scene);
gltf.scene.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });
const mixer = new THREE.AnimationMixer(gltf.scene);
const clips = Object.fromEntries(gltf.animations.map(c => [c.name, c]));
const facts = root.userData.clips;                                     // see "Clips"
```

### Nodes

| Node | What |
| --- | --- |
| `fp_root` | The skeleton's root, at the eye. `userData`: `clips`, `weapon`, `lens` (54) |
| `arm_r`, `arm_l` | The two skinned meshes (the left is the right mirrored). One material, one 2048 texture inside the file, metallic 0, roughness 1 |
| `upperarm_r`, `lowerarm_r`, `hand_r` (and `_l`) | The arm. The upper arm carries only the sleeve; its position is keyed too (the shoulder follows a long reach) |
| `thumb_01_r` .. `thumb_03_r`, `index_`, `middle_`, `ring_`, `pinky_` `01..03` (and `_l`) | Fifteen finger bones a hand. `_01` of a finger is its knuckle; `thumb_01` is the thumb's bone inside the palm |
| `hand_r_attach`, `hand_l_attach` | Where a held thing goes: origin in the closed hand, local +Y along the gripped shaft toward the weapon's tip |
| `palm_r`, `palm_l` | The middle of the open palm, local +Y pointing out of the palm: where a spell that leaves an open hand starts |

All sixteen files have the same bones with the same names, rest directions and arm lengths; hands differ in
size, so finger bones differ a little in length. Every clip keys every bone.

### Weapons

Weapons stay separate files and go on with the usual call. `fp_root.userData.weapon` says which file goes on
which node and how far up the shaft the hand holds it:

```js
for (const w of Object.values(root.userData.weapon)) {                  // { r: {...}, l: {...} }
  const weapon = (await loader.loadAsync(`heroes/${cls}/${w.file}`)).scene;
  weapon.position.copy(weapon.getObjectByName('grip').position).multiplyScalar(-1);
  weapon.position.y -= w.choke;                                         // metres above the weapon's own grip node
  root.getObjectByName(w.attach).add(weapon);
}
```

Weapons are shown at their true size (scale 1): the fingers are closed to the real thickness of each shaft
at the place it is held, so a scaled weapon would float in the fist. The muzzle is the weapon's own `tip`
node, which now follows the hand through every clip: `tip.getWorldPosition()` in the view scene.

### Clips

The same names in every file, named by slot, at 30 frames a second. `fp_root.userData.clips[name]` holds
the facts the game needs:

| Fact | Meaning |
| --- | --- |
| `length` | Seconds |
| `loop` | true for clips made to repeat |
| `arms` | `r`, `l` or `both`: the arms the clip really moves. Mask by arm to play a right-hand clip over a left-hand one (bone names end in `_r` or `_l`) |
| `fire` | Seconds into the clip at which the thing leaves the hand. The game fires on the press, so every one-shot reaches this pose within 0.08 s; the rest is follow-through |
| `from` | Where the effect should start: `tip` (the right weapon's `tip` node), `tip_l` (the left weapon's), `palm_l`, `palm_r` |
| `gone`, `back` | Thrown weapons: hide the weapon in that hand from `gone` to `back` seconds (the warrior's axe, the rogue's knives). On the druid's `f` and `ult` there is only `gone`: the staff is let go as the beast takes over |

| Clip | In | What |
| --- | --- | --- |
| `idle` | all | 3.2 s loop: breathing, the grip easing and closing |
| `move` | all | One cycle is two steps, made for 6 m/s: play it at speed / 6 |
| `hit` | all | A short flinch |
| `equip` | all | The hands come up into view (spawn, or coming back from cat or bear form) |
| `primary` | all | Shorter than the class's fire interval; may be restarted from any point |
| `alt`, `q`, `f`, `ult` | all | One shot each, except where listed below. Each ends on the idle pose |
| `alt_start`, `alt_hold`, `alt_end` | warrior, pyromancer, necromancer | Held abilities: raise, a loop while held, release. The pyromancer's `alt_end` is the shot itself |
| `ult_aim` | pyromancer | A loop while the circle is being placed; `ult` then starts from it |

One-shots may cross the middle of the picture for a few frames; `idle`, `move` and the held loops keep the
middle tenth clear. The warrior's raised shield stops just under the crosshair.

### What each clip shows

| Class | Clip | Seconds | Arms | `fire` | `from` | What it shows |
| --- | --- | --- | --- | --- | --- | --- |
| warrior | `primary` | 0.57 | r | 0.07 | `tip` | Overhand throw: the axe leaves at the end of the reach, the open hand follows through, drops out of the picture and comes back up with a fresh axe (weapon out of the hand from 0.07 s to 0.34 s) |
| warrior | `alt_start` | 0.20 | l |  |  | The shield comes up from the side to stand square in front, its top edge just under the crosshair |
| warrior | `alt_hold` (loop) | 2.00 | l |  |  | Held there, breathing |
| warrior | `alt_end` | 0.27 | l |  |  | Lowered again |
| warrior | `q` | 0.90 | both | 0.08 | `tip` | Axe thrust up, shield arm flung wide: the roar |
| warrior | `f` | 0.70 | both | 0.00 |  | Shield forward and centred, axe drawn back low, for the length of the charge |
| warrior | `ult` | 1.00 | both | 0.50 | `tip` | Axe raised overhead until 0.42 s, chopped down by 0.50 s (`fire`), held, then back |
| templar | `primary` | 0.33 | r | 0.07 | `tip` | A short chop of the mace head. No longer played for the Sunhammer, which raises the mace instead (see `sky_call` under "How the game uses them"); the other forms of the button still use it |
| templar | `alt` | 0.73 | l | 0.08 | `palm_l` | Left palm pushed out and lifted: the wall rises |
| templar | `q` | 0.73 | l | 0.08 | `palm_l` | Left palm pressed down toward the ground: the blessing |
| templar | `f` | 0.47 | both | 0.00 |  | Mace tucked in for the dash |
| templar | `ult` | 1.00 | both | 0.08 | `tip` | Mace raised high, left hand open beside the head |
| pyromancer | `primary` | 0.43 | r | 0.07 | `tip` | A short forward thrust of the staff head |
| pyromancer | `alt_start` | 0.30 | both |  |  | Staff pulled back and up, left hand rises beside it (0.3 s) |
| pyromancer | `alt_hold` (loop) | 1.00 | both |  |  | The charge, held (the game adds the shake) |
| pyromancer | `alt_end` | 0.63 | both | 0.07 | `tip` | The staff levels and thrusts: the lance |
| pyromancer | `q` | 0.67 | l | 0.08 | `palm_l` | Left palm pushed out, then down |
| pyromancer | `f` | 0.50 | both | 0.00 |  | Staff swept in across the body |
| pyromancer | `ult_aim` (loop) | 1.60 | both |  |  | Staff lifted, left hand pointing at the circle |
| pyromancer | `ult` | 0.80 | both | 0.08 | `tip` | Staff brought down, left fist pulled in |
| necromancer | `primary` | 0.47 | r | 0.07 | `tip` | A jab of the sceptre |
| necromancer | `alt_start` | 0.07 | l | 0.08 | `palm_l` | The left hand reaches forward as a claw |
| necromancer | `alt_hold` (loop) | 0.40 | l |  | `palm_l` | The claw pulls and tightens, once every 0.4 s |
| necromancer | `alt_end` | 0.30 | l |  |  | Claw withdrawn |
| necromancer | `q` | 0.90 | l | 0.08 | `palm_l` | Left hand lifts palm up from low to high, the fingers closing: the dead rise |
| necromancer | `f` | 0.63 | both | 0.00 |  | Arms crossed in front, then swept open |
| necromancer | `ult` | 1.10 | both | 0.08 | `tip` | Sceptre raised, left claw high |
| rogue | `primary` | 0.20 | r | 0.06 | `tip` | A flick of the right knife, then a fresh one drawn (weapon out of the hand from 0.06 s to 0.14 s) |
| rogue | `alt` | 0.60 | l | 0.08 | `tip_l` | The left hand sweeps a fan across and draws a new knife (weapon out of the hand from 0.08 s to 0.42 s) |
| rogue | `q` | 0.67 | both | 0.00 |  | Knives crossed in front, then drawn apart and down |
| rogue | `f` | 0.43 | both | 0.00 |  | Both knives pulled in and levelled |
| rogue | `ult` | 0.83 | both | 0.08 | `tip` | The right knife points at the target |
| druid | `primary` | 0.37 | r | 0.07 | `tip` | A flick of the staff head |
| druid | `alt` | 0.77 | l | 0.08 | `palm_l` | Left fist drawn across the chest: bark |
| druid | `q` | 0.83 | l | 0.08 | `palm_l` | Left palm pressed toward the ground, then lifted as a claw: the roots break out |
| druid | `f` | 0.30 | both | 0.00 |  | Both hands drop forward as claws and leave the picture; the beast takes over (weapon out of the hand from 0.04 s on) |
| druid | `ult` | 0.63 | both | 0.08 |  | Both hands rear up as claws, then drop the same way (weapon out of the hand from 0.04 s on) |
| cleric | `primary` | 0.37 | r | 0.07 | `tip` | The sceptre tips forward |
| cleric | `alt` | 0.67 | l | 0.08 | `palm_l` | Left palm offered up and forward; short enough to repeat every 1.5 s |
| cleric | `q` | 0.93 | both | 0.08 | `tip` | Sceptre lifted to the middle and set down, left palm raised |
| cleric | `f` | 0.70 | both | 0.00 |  | Arms swept back like wings |
| cleric | `ult` | 1.20 | both | 0.08 | `tip` | Sceptre high, left palm lifted to the sky |
| shaman | `primary` | 0.47 | r | 0.07 | `tip` | A thrust of the fork |
| shaman | `alt` | 0.67 | l | 0.08 | `palm_l` | Left palm pushed down ahead: the totem is planted |
| shaman | `q` | 0.77 | l | 0.08 | `palm_l` | Left palm pressed low, then a fist lifted: the stone rises |
| shaman | `f` | 0.63 | both | 0.00 |  | Fork swept back, left hand flung down |
| shaman | `ult` | 1.07 | both | 0.08 | `tip` | Fork raised to the sky with the left hand, then both brought down |

### How the hands hold things

- **A real grip.** In every hold the fingers were closed joint by joint until each touched the shaft at its
  true thickness, the thumb brought across from the other side until it met the shaft or the fingers. The
  shaft lies obliquely across the palm, as it does in a real hand (26 to 36 degrees from square; 54 for the
  shaman's levelled fork).
- **A comfortable wrist.** Each holding hand is turned about its shaft until its own length lies along the
  forearm, then a quarter turn of that toward the eye so that the back of the hand shows. In the resting
  poses the wrists that show are bent less than 50 degrees.
- **The weapon's best side.** `hand_r_attach` and `hand_l_attach` are turned about the shaft so that each
  weapon's painted side faces the eye at rest. No `spin` is needed in the game.
- Where each weapon is held (`choke`, metres above its `grip` node): axe 0, shield 0, mace 0.22, pyromancer's
  staff 0.88, necromancer's sceptre 0.33, knives 0, druid's staff 0.36, cleric's sceptre 0.14, fork 0.20.

### What is in a file

| | |
| --- | --- |
| Size | 470 to 660 KB a file, 8.7 MB for the sixteen |
| Triangles | 12,000 an arm: 11,500 hand and forearm, 500 the plain sleeve behind the elbow. No lighter copy |
| Texture | One 2048 WebP for both arms (the left arm is the right one mirrored and shares it) |
| Bones | 36: three arm bones and fifteen finger bones a side |
| Clips | 9 to 12, every one keying every bone (location, rotation and scale tracks, 108 a clip) |

### How they were made

Each hand started as two paintings of that hero's hand and forearm, the back and the palm, both painted
over a render of one plain open hand so that all sixteen share the same pose and joints. The shape was made
from the first painting (Hunyuan3D-2), both paintings were projected back on, and the hand was skinned to
the shared finger skeleton and straightened into the shared rest pose. The clips are made of poses written
for this game and solved in Blender; nothing is motion capture.

### Known limits

- The thin sides of the fingers and the hand are seen by neither painting; their colour is carried over from
  the nearest edge of the back or the palm and is soft there. That is the thumb's side of a fist, which the
  eye looks along.
- The model was shaped from one view. Palms came out too thick and were pressed back to a real hand's
  thickness; fine relief on the palm side is flatter than on the back.
- Spikes and claws are part of the skin: closed in a fist they pass through each other and through a thick
  shaft a little.
- The clips are first versions. They were checked as stills and film strips through the lens at 16:9, 16:10
  and 21:9, in Blender and in three.js r169, and then in the running game at 16:9 and 21:9 with its springs
  and effects on top (all sixteen, every clip).
- The upper arm is a plain sleeve in one colour that only exists to run out of the picture.

### How the game uses them

`src/client/render/heldArms.ts` (`FpArms`) loads a file, hangs each weapon at true size from
`fp_root.userData.weapon`, and plays the clips: every clip is split into a right-arm and a left-arm half, so a
left-hand cast can play while the right hand goes on with its own. On each arm a one-shot clip wins over a
held pose (`alt_hold`, `ult_aim`), which wins over rest (`idle` blended with `move` by speed); changes ease
from the pose the arm was in. `src/client/render/viewmodel.ts` (`ViewModel.handle`) hears the rules' events
and starts the clip for the button the ability sits on, and puts sway, bob, landing and recoil on `fp_root`.
Spell effects ask `ViewModel.muzzle` where to start: it answers with the clip's `from` node, at its `fire`
pose while the arm is still on its way there. The druid's `f` and `ult` play as the hands leave; the back of
the beast's own head (`cat.glb`, `bear.glb`, under "The druid's beast forms" below) comes up as they finish,
and `equip` brings the hands back.

A hero's build (the form chosen for each button) changes which ability a clip answers to, not the clip: every
form of a button plays that button's clip, so the warrior's Returning Axe and Twin Hatchets both play
`primary`. `ViewModel.setCarried` tells the arms what the hands hold beyond what the clips say: a thrown axe
stays out of the right hand until it is caught, a planted shield is off the left arm, and the hatchets are
the axe drawn smaller about the place it is held. On a Starfall Ride the arms are put away and come back with
`equip`. The warrior's Planted Shield and Ironhide have no clip of their own yet (there is no one-shot `alt`
in the warrior's files), so the hands keep still for them.

One clip is made in code and is in no file. The templar's `sky_call`, played when he calls a Sunhammer down, is
the right-arm half of his own `ult` (the mace thrust straight up) played faster: up by 0.1 s, held to 0.4 s,
down by 0.7 s (`FpArms.retime`, set up in `viewmodel.ts`). Called again while it is still up, as it is at
the hammer's own rhythm, it starts again from just short of the top, so the mace stays raised and pumps once
for each hammer. Others see the same thing on his body: the right arm of the shared `victory` clip from the
moment it is up (`Biped.raise`), with the mace turned in the hand to point at the sky (`pointUp` in
`actors.ts`), because that clip was made for an empty hand.

## Hands with fingers on the bodies (`hands_male.glb`, `hands_female.glb`)

The bodies have no finger bones: each hand is one lump, open beside a staff or closed through a grip. The
first-person arms have far better hands, painted from the same hero with fifteen finger bones a hand. A hands
file is those two hands cut off a few centimetres up the forearm, so the game can wear them on the body.

`tools/hands/extract.mjs` makes them from `fp_<body>.glb` (run it with `@gltf-transform/core`,
`@gltf-transform/extensions`, `meshoptimizer` and `sharp` installed, then pack each file with
`gltfpack -c -kn -ke`). It keeps every face whose corners are all at most 4 cm above the wrist, folds the
forearm's weights into the hand, simplifies each hand to 1,800 triangles and crops the painting to the hand's
part of it (512 px WebP). Each file is about 100 KB.

| Node | What |
| --- | --- |
| `hands` | `extras.poses`: finger turns by bone name: `hold_r`, `hold_l` (each hand as it rests round its weapon, from the `idle` clip), `cast_l` (the left hand open as a spell leaves it, at the `fire` pose of the clip named in `extras.cast_from`). `extras.made_from` names the source file |
| `hand_r`, `hand_l` | The two wrist bones, at the first-person arms' rest pose |
| fingers, `hand_r_attach`, `hand_l_attach`, `palm_r`, `palm_l` | As in the first-person file |

There are fourteen: the women templar and necromancer wear the men's arms in first person (`ARMS_WORN` in
`heldArms.ts`), and their bodies wear the men's hands too.

How the game wears them (`src/client/render/handGraft.ts`, used by `Biped` in `rig.ts`):

- The body's own hand is drawn in to 12% of its size toward the wrist (`knotHands`), inside the new hand's cuff.
- The new hand hangs from the body's `hand_r` or `hand_l`, wrist on wrist, so it follows every clip.
- A hand that holds something is turned so its fist closes round the line the weapon already hangs along on
  the body, then twisted about that line to bend as little from the forearm as it can (`handTurn`). The body's
  `hand_x_attach` is moved into the fist; its turn is kept, so the weapon points where it always did.
- Holding hands keep `hold_r` or `hold_l`. A free hand rests in its `hold` pose, its fingers easing a little
  open and shut, and opens to `cast_l` (mirrored for the right hand) while a cast or shot plays. A hand whose
  weapon was thrown opens until it is caught.

## Cloth that swings

Nothing in the files marks cloth. `src/client/render/clothSwing.ts` finds it on each body as it is loaded: skin
held by the hips, the spine, the shoulders or the neck (not a leg) below the belt hangs free, the more the further
down it is (none 14% of the way from the hips to the ankles, all of it at the ankles). That is the skirts, tabards,
robes, coat tails and the lower part of the capes. Its shape gets an attribute `cloth`: how freely each corner
swings, how far it stood off the nearest leg, and how much of it hangs from the hips (below). Then, as the body is
drawn, it swings as a pendulum hung from the hips (trails behind
a running body, lags a start, a stop and a turn and swings past, floats up in a fall), twists after a quick
turn, and is pushed off the thighs and shins, but never further than it stood off them in the file. The springs
run on the computer (`Cloth`, owned by `Biped`), the shape moves on the graphics card after the bones, and the
body's shadow moves with it.

## A body standing still

Every body plays the same `idle`. `src/client/render/idleLife.ts` lays small turns of the bones over it, and
`Biped` puts the bones back before the next frame's clips, so nothing builds up:

- Breath: the chest lifts and the shoulders rise with it, 14 times a minute at rest. A run leaves the body out
  of breath (quicker and deeper, up to 38 a minute) and it gets its breath back over some seconds.
- Bearing: each hero stands their own way at rest (`BEARING`): the warrior's head down over a forward chest,
  the templar upright and proud, the necromancer and rogue hunched, the cleric serene. It fades out while the
  body runs, casts, emotes or is down.
- Glances: a body on show (the menus, the line-ups) looks about now and then, and at times at the onlooker.
  A body in a match does not, so its head always shows where it aims.
- Weight: a body standing at rest stands on one leg, the hip up on that side, the other knee easy and the
  shoulders leaning a little the other way, and every few seconds shifts onto the other leg (`hip` in
  `BEARING`, most for the pyromancer, least for the templar). The feet stay where they stand while the body
  moves over them (see "Feet on steps and slopes"); in the menus the hero stands on level ground for this.

The idle also starts at a different moment and plays at a slightly different pace on each body, so a line-up
no longer sways as one.

## Feet on steps and slopes

Every clip was made on flat ground, and the rules hold a hero up by the middle, on the highest ground under them.
`src/client/render/footIk.ts` sets the feet on what is really under them, after the clips and the lean have
posed the legs: each foot looks down at the map's solid shapes under it (`groundOf` in `actors.ts`, a ray within
45 cm below and 35 cm above where the hero stands). The body is lowered as far as its lower foot's ground is
below (25 cm at most, so it is still drawn where it is struck), and each leg bends at the knee to bring its foot
onto its own ground, the knee kept bending forward the way the clip had it. A planted foot is turned to lie along
a slope, up to 25°. A foot raised in a stride stays as high above its own ground as the clip had it. A foot over a
deeper drop, or against a wall, is left as the clip has it.

The feet let go in the air, while down, sunk into the ground or in a beast's shape, and take hold again over about
a tenth of a second on landing. Menu bodies are not set on any ground.

The feet also tell where each one comes down in a stride (`Feet.footfalls`): where the clip stops lowering a foot
that had been lifted at least 7 cm, within 8 cm of its rest, since running clips never quite set a foot down flat.
There a little dust is kicked up (`fx.footDust`, wired through `dustFromFeet` in `actors.ts`), most from bare
earth, less from stone and hay, a wisp from grass and wood (`FOOT_DUST` in `fx.ts`, the ground from
`audio/ground.ts`), more for a heavy hero and for speed. A landing from a fall faster than 3 m/s throws a ring of
it, beasts too. Heroes out of sight kick up none.

## Streaks behind swung weapons

A weapon in hand leaves a short streak of light where its blade has just been while it sweeps fast about the body:
a blow, a throw, the big move of an ability (`src/client/render/swingTrail.ts`). The streak runs from part way up
the haft (from the hand, a little way for a knife) to the tip, brightest along the tip's path, and fades within a
sixth of a second. Its speed is taken in the body's own frame, so running or turning with a weapon held still leaves
none, and the arm's ordinary swing at a run is too slow to. Each hero's streak is pale in their own colour (`STREAK`
in `actors.ts`); the rogue's two knives each leave one, the warrior's shield none. Nothing is drawn for a weapon
thrown from the hand, a body that is down, or a druid in a beast's shape.

## Soft shade where a body meets the ground

The sun's shadow of a body falls away from it, long at this hour, and in the shade of a wall there is none at
all, so a body stood on stone looked laid over the ground rather than on it. `src/client/render/contactShade.ts`
(`ContactShade`, one instanced square for every patch, a single draw) puts soft dark patches where bodies meet
the ground, from `HeroActor.shadeGround` in `actors.ts` each frame (`SHADE` there):

- one under each foot (`Feet.soles`) or paw (`BeastLife.soles`), shaped like a foot laid the way the body faces,
  60 % dark at its middle planted and gone once lifted 30 cm;
- one broader and fainter (42 %) under the middle of the body, spreading and fading as the body rises, gone 2.2 m up;
- each lying on the ground found under it (the map's solid shapes, so on steps and ramps too), laid 5 cm above it
  so it clears cobbles and flagstones drawn standing proud of it,
  fading out between 30 and 55 m from the eye; as faint as the body is drawn when seen through or sinking away.

Grass blades stand over the ground and hide it, so on lawns it shows only where the grass is trodden flat; it
shows on stone, earth, wood and the tops of walls.

## Falling away from the felling blow

Every hero has one fall, `death`, which goes down onto the back. Felled from behind or from the side, the body still
fell the way it faced, so it fell back toward whoever felled it, or across their line. `src/client/render/fallAway.ts`
turns the body to face the felling blow as it goes down, so the fall onto the back goes away from it. On the `death`
event `HeroActor.fall` keeps the killer's id, and the next frame looks up where they stand (`fallFacing`, the way to
them across the ground). The body then turns there over the first 0.45 s of the fall (`FALL_AWAY.turn`, eased in and
out by `fallTurned`), the stagger before the clip's collapse, so it reads as spun round by the blow. Felled from the
front there is nothing to turn.

There is no turn with no one to face: a hero who brought themselves down, one already down when the match is
joined, or a killer standing right on the body. A fall into the river turns toward whoever knocked the hero in. A
druid in beast form keeps the beast's own fall.

## Glare painted into the pictures

The rogue man's hood had a large white patch on top, glare from a light that shone on the cloth when his picture
was made, so the hood looked bleached from every side. `tools/pictures/glare.py` paints bright, pale pixels on
coloured cloth back to the colour of the cloth around them, keeping the cloth's own brightness; it changed 2.7% of
his picture, all of it on the brightest pink cloth. `tools/pictures/swap.py` then puts the cleaned
picture in place of the old one and keeps every other byte of the file, so the meshes and skeleton are not touched.
The other heroes' white is meant to be there (the cleric's and templar's white cloth, the necromancer's bone), and
the rogue woman has next to none.

## Blows on the raised shield

A blow on a hero's body knocks the chest away from it (`flinch`), but a blow the warrior's tower shield takes never
touches his body, so as others saw him he stood stock still behind it however hard it was hit.
`src/client/render/shieldBlow.ts` gives each blow on the raised shield its own knock: the hero keeps the id of his
raised tower shield from the `barrier` event (until `barrierEnd`), and on each `barrierHit` on it he flinches away
from where it struck, by `shieldBlow` (from 0.45 for the lightest blow, plus 1/350 for each point of damage, up to
0.85; the blow that breaks it 1). The chest swings back and, on a heavy blow, the hips rock (stagger.ts), his weight
keeping it small. In his own view the shield is already driven back against him (`viewmodel.ts`).

## Heads with the aim

A hero aiming up or down leaned only the chest, a little over half the look (`HEAD_AIM.chest`, 0.55), and the head
rode on it, so a foe on a wall looked at a point half way up the wall rather than at whoever was below.
`src/client/render/headAim.ts` gives the neck and head the rest of the look: `headAim(pitch)` turns the neck by a
third of it (`HEAD_AIM.neck`, 0.35) and the head by the remainder, together never more than 0.6 radians (34 degrees)
past the chest. The rig turns them in `turnUpper`, after the chest's lean, about the same side-to-side line, through
`live()` so that a frame's turn is put back before the next one.

## Capes hang from the hips

Some capes and robes are held by the upper back and a shoulder all the way down (the rogue man's, the necromancer
and druid women's), so the tail followed every lean of the chest and every shrug: it stood out behind them at rest,
lifted out level behind them as they aimed down, and went through the legs as they aimed up. In `clothSwing.ts`,
what the upper back, the shoulders or the neck hold (`CHEST`: spine_02, spine_03, the clavicles and neck_01, not
the waist's spine_01) is held by the hips instead from a little above them down (`hangShare`, from 1.05 to 0.8 of
the height from the ankles to the hips, the third part of the `cloth` attribute). On the graphics card those
bones' turns are swapped for the pelvis's (`hangBones`: the pelvis's index and a mask of the chest bones, as each
mesh numbers them), so the cape bends where it leaves the back and hangs, and swings, from the hips.

## Weapons let go of as a body falls

The defeated went down still gripping their weapons, which fell with the hand and sank away with the body.
`src/client/render/dropped.ts` (`Dropped`, one for each item in a hand) lets go of them instead. After `fall()`,
`HeroActor.watchFall` follows each hand down and lets go as it strikes the ground (within 30 cm of the feet), or
1.6 s after the fall at the latest (`LET_GO` in `actors.ts`). `letGo` moves the item into the world (`attach`, so it
keeps where it is) and sends it on with the hand's own motion, knocked a little out from the body and up and tumbling
(`LET_GO_TOSS`). It falls, strikes the ground found under it (the map's solid shapes), bounces on a hard strike,
slides to a stop and tips over onto its thinnest axis, so it lies on its broadest side. After 2.6 s down it sinks
away with the body, and `takeBack` puts it back in the hand on respawn (and on dispose).

What is not in the hand just then (a thrown axe, a planted shield) is left as it is, and a druid in beast form drops
nothing.

## Reeling while stunned

A stun held a hero stock-still in their stance, stars turning over a head as alert as ever: nothing in the body
said that they could not act. `src/client/render/daze.ts` (`Daze`, one for each hero, `DAZE` numbers) has the body
reel while it is stunned (and not held in ice): the head hangs and lolls round in a slow, uneven circle, the chest
slumps and the shoulders drop, the weapon forearm (`lowerarm_r`) sags, and the whole body sways from the feet a beat
behind the head. It comes on in about a tenth of a second and wears off over half a second once the stun ends.
`Biped.daze` lays it over the clips with the same save-and-restore turns as the breath (`reel` in rig.ts); a beast
(`BeastMove.daze`) hangs its head, lolls it and sways the same way.

## Flailing when thrown

A knock threw a hero through the air in the pose of a jump of their own: legs tucked, arms easy, as if they had
leapt. `src/client/render/thrown.ts` (`Thrown`, one for each hero, `THROWN` numbers) throws the body about from the
`knock` event until it comes down (or 1.6 s at most): the whole body tips from the feet the way it flies, the chest
arches the same way and the head snaps after it, and the upper arms are flung out wide, trail the other way and wave.
How it flies is read each frame from the hero's speed along the ground, forward and to the right of the body.
`Biped.thrown` lays it over the clips (`fling` in rig.ts, the same save-and-restore turns as the breath); a beast
(`BeastMove.thrown`) tips the same way.

## Climbing onto a ledge

A pull-up onto a ledge (sim.ts `takeHold`, the `climb` event) carried the body up the face of a wall in the pose of a
jump: legs tucked, arms easy, as if it floated up. `src/client/render/pullUp.ts` (`PullUp`, one for each hero,
`PULL_UP` numbers) has the body climb it instead: the arms are thrown up over the head to take hold of the top and come
down as the body rises past it, pressing back by the sides as it comes over; the chest leans in over the top; the left
knee comes up as the body rises and the right as it steps in. The way up takes the time the rules give it
(`CLIMB.baseTime` and `timePerMetre`, `upShare` of it); a low top takes less of the pose than a high one (all of it
from 1.2 m). It eases away once the hero stands on top, and stops at once for a knock, a fall or a beast form.
`Biped.pullUp` lays it over the clips (`climbPose` in rig.ts, the same save-and-restore turns as the breath).

## Stepping round, turning on the spot

A hero standing still keeps their feet where they are while only the upper body turns to where they look, up to
`FEET_LAG` (actors.ts); past that the lower body went round after it, and both feet slid round with it, flat on the
ground. Now the feet step round (`TurnSteps` and `Feet.turning` in footIk.ts, set by `Biped.turnOnSpot`): each
foot is held where it stands, relative to the body's middle so that it goes along on a moving cart, and pointing the
way it did, until it steps; a step lifts it (`TURN_STEP.lift`, 10 cm at the top) and carries it round to where the
clip has it under the turned body in `TURN_STEP.time` (0.15 s). The foot on the side of the turn goes first, then
the other, and on in turn for as long as the turn lasts; a foot left out of place when the turn is over takes one
more step, lower for a shorter step. Moving off, jumping or going down gives the turn up, and the feet ease back to
the clips in a tenth of a second. The lower body now goes round at 5.5 radians a second (`FEET_TURN`), or faster for
a wide turn (`FEET_CATCH` times the gap), so that the steps keep up without the waist staying twisted round for long.

## Falling into the river

A hero thrown or stepping off Vowbridge is out of the match once they are below the map's `killY`, a little over
the river, and the rules hold the body there (sim.ts `stepFallen`). The body stopped on the face of the water, lay
there and only sank away seconds later, with no more than the splash's sound. Now, as a body goes below `killY` on a
map whose falls end in its river (`riverSplash` in actors.ts, the site's `water.level`), it throws up a splash
(`Effects.splash` in fx.ts, through `splashFromFalls`): a crown of drops thrown up and out that fall back, white water
heaving up in the middle with a breath of spray drifting off, and two rings running out over the water, a quick
bright one and a broad slow one; all of it bigger the faster the body fell. The body then goes on down under the
water (`SPLASH.sinks`, 1.6 m a second, to 3 m), and a team mate's outline through walls (`Skin.keepOutline`) is gone
from it in a quarter of a second, so it is not seen glowing under the water.

## Badly hurt

A hero on a sliver of health stood and ran exactly as one at full health: only the bar over their head said they
were nearly beaten. Now, below 40% health, a hero's wounds show (`woundOf`, `IdleLife.wounded` in idleLife.ts, set
each frame in actors.ts): coming on over a second, at its worst from 15% down, the hero stands bowed over (`HURT`,
the chest 13° forward, the head 7° lower, the shoulders dropped), breathes hard however long they have stood still,
and runs a little hunched (6°). Healed, they straighten again over a second or two. A hero who is down, dead or in a
beast's shape is left as before.

## Dropping from a height

A hero who stepped off a roof or a wall top fell all the way down in the pose of the jump clip: knees drawn up in
front, shins folded under, arms easy, as if they had sprung up and hung there. Now, once a fall has taken them more
than 1.4 m below its highest point (a jump on level ground tops out at 1.3 m, so it never shows), and fully by 2.4 m
(`Drop`, `DROP` in drop.ts, stepped in actors.ts):
  - the legs straighten and reach down for the ground, each ankle under its hip and a little ahead
    (`Feet.reachDown`, `REACH_DOWN` in footIk.ts), already while the feet are still easing off the ground;
  - the arms come up and out from the sides to balance and wave a little (`Biped.drop`, `dropPose` in rig.ts);
  - the chest leans back a touch.
It goes in a few hundredths of a second as they land, where the landing's give takes over. A hero thrown by a blow
or pulling up onto a ledge has its own pose instead, and a beast is left as it was.

## Leaning into slopes and stairs

Heroes ran up ramps and stairs as upright as on the flat, and came down them the same, as if the ground were level
under them. Now, while a hero runs on the ground at more than 1.2 m a second, the ground is looked at 0.7 m ahead and
0.7 m behind along the way they run (`gradeAlong` in slope.ts, from the map's own solid shapes), and the whole body
leans from the feet toward the climb as far as it is steep (`slopeLean`, `SLOPE`: 0.55 radians for each metre the
ground rises in a metre, at most 0.22, about 12°); going down, it leans back a little (0.2 for each metre it falls),
holding itself against the slope. It follows over a fifth of a second, adds to the lean into a start, a stop or a
turn (actors.ts), and leans the way they run, so a hero backing up a slope leans back into it. Beasts are left as
they were. Stairs are read as the slope they make, whatever step a foot is on.

## Hips toward the way they run

Running at an angle to where they aimed, a hero kept their hips square to the aim and blended the run forward with a
run sideways, so the legs scissored across each other and the feet slid. Now (`hipsToward`, `HIPS` in hips.ts, set
in actors.ts), running forward and to one side, the hips turn toward the way they run, up to 40° (`HIPS.most`), and
the run forward plays nearly straight; backing away at an angle, they turn the other way, so the run backward plays
nearly straight. A run off the aim by up to 45° turns them all the way, and less and less out to 85°, so a run
straight to the side stays a sidestep and nothing jumps as the run comes round. They turn from 1.2 m a second and
fully by 2.4. The chest turns back from the hips to where the eyes look (rig.ts `turnUpper`, as for a hero turning on
the spot), so the aim, the weapon and the head are where they were. The runs, the lean into a start or a turn and
the lean into a slope are all taken along the way the hips face. Standing, down, in a beast's shape or in an emote,
the hips stay to the aim.

## Swings and throws from the ground up

A swing or a throw moved only the arms and the chest: the hips and legs carried on as they were, so the templar's
mace came down, or the warrior's hatchet left his hand, from a body standing as still as a post. Now (`Blow`, `BLOW`
in blow.ts, begun with each swing and throw in actors.ts, `Biped.blow` in rig.ts) each one is thrown from the ground
up. Winding up, the weight rocks back a little and the hips turn away from the blow; as it lands (0.44 of the way
through the move) the hips drop 7.5 cm, the weight goes 12 cm forward, the hips turn 17° into the blow and the chest
bends 9° over it; then it all comes back by the end of the move. A blow struck across to the right turns the hips
the other way, and one that comes before the last is over carries on from it. The feet stay where they stand
(footIk.ts `Feet.lunge`, each foot turned back as the hips turn), so the knees bend and the back leg stretches. A
heavy hero puts more of the body into it (the templar all of it, the warrior a little more, the rogue half: heft.ts
`HEFT`); running at full pace keeps 55% of it; in the air, down, thrown, climbing or in an emote, none. A blow
quicker than 0.42 s puts less of the body in, and one of 0.2 s or less none (`blowPace`): the templar's hammers,
flung six times a second, are thrown from the arm, where the whole body would bob up and down with every one.

## Rocked by a heavy blow

A blow knocked the chest away from where it came from and the chest sprang back (rig.ts `Sway`), while the hips and
legs stood as they were, so a hero hit by a hammer or a fireball swayed from the waist up like a reed. Now (`Stagger`,
`STAGGER` in stagger.ts, kicked from `Biped.flinch` in rig.ts) a blow of some weight rocks the hips too. They are
pushed away from it and dip (`STAGGER.dip`, 45% of how far they go), then swing back a little past where they stood
before they settle, a slower, heavier swing than the chest's (1.7 a second). The feet stay where they stand
(footIk.ts `Feet.rock`), so the knees give. The harder the blow, the further, up to 10 cm: a blow of a fifth of a
hero's health moves a hero of heft 1 about 9 cm and the templar about 7 cm, as a heavy hero rocks less (by
`1 / heft`, heft.ts `HEFT`) and a light one more. A blow under a tenth of a full flinch (about 2% of the hero's
health) rocks only the chest, as before. Down, thrown or climbing, none.

## Abilities move the legs too

The body moves for abilities (castMoves.ts) were made from the waist up, so the legs carried on as they were: a
warrior drove his weapon into the ground bent double at the waist on straight legs, and a necromancer reached down to
the earth to call up the dead without bending a knee. Now each of the 18 moves has the hips and legs go with it
(`CAST_LEG_KEYS` in castLegs.ts, by the move's own seconds; played by blow.ts `Blow.play` from `Biped.castLegs` in
rig.ts, begun in actors.ts `castMove`). The feet stay where they stand (footIk.ts `Feet.lunge`):
- down into a crouch to reach the ground, as the hips drop up to 17 cm in a blow to the ground (`ab_slam`), 15 cm
  calling up the dead (`ab_summon`) and 13 cm driving something into the ground (`ab_plant`);
- a gathering crouch before a spring, a leap or a war cry, and a low arrival from a step through the air;
- forward behind a thrust, a push or a blessing, and back hauling a vine in;
- the hips turned with a sweep, and away, hunched, under a cloak.
A hero running puts 55% of it in, as into a swing; one in the air none. Swings and throws use the same player, with
their own moments (`swingKeys`).

## The necromancer's skeletons

The skeletons got none of the heroes' body work. Every strike flung both arms up over the head like a spell, their feet
hung off stairs and slopes, and a blow only made them flash. Now (actors.ts `SummonActor`, `SKELETON`):
- each strike is a swing across the body and back the other way, with the hips and weight going into it, as a
  hero's swing does (blow.ts); the giant brings its fists down in a heavier, slower blow;
- once risen out of the ground their feet stand on what is under them (footIk.ts), as a hero's do;
- a blow rocks them, the chest and the hips (rig.ts `flinch`, stagger.ts), the giant less than the others.
A rusher still flings its arms up as it bursts.

## Shots kick back

A caster's shot moved the arm that loosed it and nothing else: a fire bolt, a lance of bone, a fork of lightning all
left the body standing as still as a target. Now each shot kicks the chest back from where it aims, a few degrees with
the head going with it, and it springs forward again (recoil.ts `RECOIL`, rig.ts `Biped.recoil`, on the chest's
spring that a blow knocks). The heavier the shot, the harder: the shaman's lightning most, the rogue's knives least.
Shots that come quickly kick less (`recoilPace`: full from 0.45 s apart, none at 0.15 s), so a stream does not shake
the body and the cleric's held beam does not kick at all. Swings and throws carry the whole body instead (blow.ts),
and the melee forms of the rogue's and druid's main attacks (knifework, whipvine) kick none.

## Stopping out of a run

A hero stops within a tenth of a second of letting go, but the legs went over from the run to standing over half a
second, the feet gliding across the ground from the stride into the stance: about 0.7 m each. Now (actors.ts `STOP`,
footIk.ts `Feet.settle`, `TurnSteps.settle`) the feet stop where they are and step into the stance one after the
other, lifted, as when turning on the spot: the foot still in the air out of the stride first, while the other waits
where it came down, no further out than the leg can reach the ground (`SETTLE.reach`). The legs and arms go over to
standing quicker (in about a tenth of a second) so that each step goes where the stance will be. A hero that was only
walking, or moves off again, is left as before.

## Calls made with an arm

A team mate's call was a voice, a word in the calls list and a mark over the head, while the hero who made it stood
or ran on as if nothing had been said. Now they say it with an arm too, the moment the call is made (callMoves.ts
`CALL_MOVES`, `callMoveOf`; calls/play.ts `TeamCalls.heard`, rig.ts `Biped.gesture`):
- a ping, or a call to attack, points along the way they look, at the foe or the spot;
- a call to group up, to hold or for the ultimate throws a fist up;
- hello, thanks and "on my way" are a wave; "fall back" sweeps the arm back over the shoulder twice;
- "need healing" lays a hand on the chest.
Each is the free arm's from the waist up, so the legs carry on running, and the upper body is already turned where
the hero looks, so a point follows the aim. The warrior keeps his shield up and makes them with his axe hand. A call
made in the middle of a shot or an ability's move is said but not shown, since those moves are what foes read. Bots
gesture with their calls too.

## Lit from behind by the low sun

Matches are played with the sun low over the walls. Seen with the sun behind them, heroes were lit only by the
sky, a flat shape against a bright yard. `src/client/render/backLight.ts` adds the sun's light along their edges
then: where the sun shines from behind a hero as the eye sees them, the edges of the body that face it are lit in
the sun's colour, most at the very edge and fading over a short way in. `BACK_LIGHT` sets how strong it is, how
thin, how far round past side-on it reaches, and how much of it is lit whatever the colour underneath (`lift`):
light glancing off an edge catches dark steel and black leather too, and taken only from the painted colour the
line was lost on the warrior's dark plate. It is added in the body's shader right after the sun's own light, so it
keeps the sun's shadow: a hero standing in a wall's shadow has none. The edge is found from the body's own shape,
not from the painted relief, as the team's edge light is. `setBackLight({ strength: 0 })` turns it off, for
before-and-after pictures.

## Shading where a body shuts out the sky

Nothing in the files says where one part of a body hides the sky from another: the gap between a pauldron and
the chest, an armpit, under the chin, between the legs. `src/client/render/hollows.ts` works it out once for each
shape, as the body stands in the file: the surface is cut into small patches, and each corner adds up how much of
its sky the patches near it hide (out to 16 cm). The shape gets an attribute `hollow`, 0 where the sky is open and
up to 1 where it is shut, and as the body is drawn the light from the sky, the sky the metal mirrors and most of
the sun's light are cut by it there. It is worked out a few milliseconds at a time between frames (about a tenth of
a second in all for a body), and shaded as soon as it is known.

The game also makes some of a body's picture shine as metal (`src/client/render/heroMetal.ts`): the templar's
gilding and the warrior's and necromancer's steel, told apart by colour, and the cleric man's steel plate
(`BODY_METAL`, by the body's mesh name). The cleric woman's silver plate shines too (`BODY_METAL.cleric_female`):
it is darker than her white hair and hood and greyer than its teal inlays and her cape. Her arms in her own view
are white sleeves with a thin silver bracelet, so those have none.
The pyromancer man's gilt and bronze plate shines too (`BODY_METAL.pyromancer_male`, hues from orange to gold).
His gauntlets and vambraces, in his own view and as his hands with fingers, are a browner copper than his body's
picture, so those files have their own key (`ARMS_METAL`, by hero and file, `armsMetalOf`), which takes in the
whole gauntlet rather than only its brightest spots. The pyromancer woman's orange is leather, stitched and
buckled, as her own view shows close, and is left as it is.

## Dark paint raised

Several bodies are painted very dark: more than half of the warrior's picture gives back under a hundredth of the
light that falls on it, and the rogue's leather, the necromancer's robe, the druid's furs and most boots are little
lighter. Real black steel and black leather give back four or five times that. In the game those parts stood as
black patches with nothing to see in them, however the sun fell.

`src/client/render/heroSurface.ts` raises the darkest paint as the picture's colour is read, before any light
falls on it (`heroDarks` in the look, mood.ts; `setHeroDarks`): by up to 0.11 of the light for the darkest plate,
less and less up to paint that gives back 0.3, which is left alone, and hardly at all for the black of the gaps
between plates (under 0.003), so those stay the darkest thing on a body and the plates keep their edges. The paint
keeps its hue as far as six times its own brightness; what is raised beyond that comes up as grey, as black steel
does in the light. Darker paint never comes out the lighter (`raisedDark`, tested). Mid tones, skin in the sun,
gold and white are untouched. It is one sum in the body's shader and costs nothing that can be measured.

Weapons and shields in a hero's hand (`heldItem` in heroModel.ts) now wear the same surface as the bodies: the
painted relief read in the light, the picture read sharply at a slant, and their dark paint raised. The arms and
weapon in a player's own view have their own close-up surface and are as they were.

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

#### Running, turning and looking like an animal

Seen by others, a beast is moved on top of its clips by `src/client/render/beastLife.ts` (`BeastLife`, one per
`Beast` in `rig.ts`), with what it did this frame handed over by `actors.ts`:

- **It runs the way it goes.** Above 1.2 m/s the body turns (9 a second, eased) to face the way it is moving,
  not where the druid aims. Moving more than 1.95 radians from the aim (backing up) it faces the aim and plays
  `run` backwards. Below that speed it faces the aim.
- **Its head follows the aim** the body does not face: up to 1.1 radians to each side, shared over `spine_02`,
  `neck_01` and `Head` (20/35/45 %), and up or down (0.6 radians at most) over the neck and head.
- **It leans into turns and dips when it speeds up**, on `root`: 0.018 radians a radian a second of turn, at
  most 0.22, and 0.012 for each m/s² of speeding up, at most 0.12, eased in at 7 a second.
- **The cat's tail swings**: each link of `tail_01..04` is a spring (1.7 a second at the root, slower to the
  tip) that lags behind the body's turn and passes 85 % of its swing on to the next; at rest it sways a
  little on its own.
- **Its paws kick dust** where they come down (the same `Stride` that finds a hero's footfalls in
  `footIk.ts`: a paw lifted 5 cm that stops lowering within 7 cm of its rest, measured along the body as it
  lies), through the heroes' `footDust`.
- **It lies along the ground** (`lie`): the map's solid shapes are probed under its fore paws, its hind paws
  and to each side (`beastGroundOf` in `actors.ts`, 0.8 m above to 0.9 m below its footing). It tips nose up or
  down between the two ends (at most 0.5 radians), rolls with 60 % of a slope across it (at most 0.2), and is
  raised or lowered to meet both ends (at most 35 cm, for steps under the middle of the body), eased in at 10
  a second. Level in the air.

None of it runs while the beast is down or dead; then the body is set upright again.

#### The first-person view from behind the head

In a beast's shape the player sees the top and back of their own beast's head and neck at the foot of the
screen, from the same eye as on two legs. It is the same `cat.glb` or `bear.glb` everyone else sees, set in
the eye's space by `src/client/render/beastHead.ts` (`BeastHead`), which hangs the body by its `Head` joint
at a seat for each beast (`SEATS`: where the joint sits, size, tip, turn, brightness, light on its edges):

- The cat was modelled looking over its left shoulder, with its `Head` joint a hand to the left of its spine.
  Its body is swung half a radian about that joint so that its nose points where the eye looks.
- The bear carries its head low under a hump of shoulder, so on all fours the eye would see only the hump. It
  rides reared up, as a bear stands to fight, and drawn at 0.62 of its size.
- Both sit so that the ears stand clear of the dial in the middle of the foot of the screen and leave the
  crosshair alone. Tipping the cat nose-down more than a little brings its tail up through the eye.
- The body plays its own clips: `idle` blended with `run` by ground speed (`run` at `speed / run_speed`, held
  between 0.55 and 1.4 times its own rate), `attack` at each blow of the rules (the `melee` event) and `hit`
  at a hit taken unless a blow is on. The clips were made to be watched from across a yard (the bear throws
  its head up a head's height into each blow), so most of the head's own travel within a clip is taken back
  out (`STEADY`), and each blow adds a short drive forward and down, to one side and then the other.
- The fur is painted dark, so it is brightened and its edges catch a little light; the green markings glow
  through the fur's own texture as its emissive map, kept to where the texture is green.
- The blows themselves are drawn by the effects (`rake` in `render/kit/druid.ts`): claw marks torn across the air where
  the blow lands, three for the cat and four for the bear, from one side and then the other. Everyone else
  still sees the sweep of claws in front of the beast.

The view's sway, bob, landing and recoil go on the beast's `root`, as for the arms.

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

- The bodies' proportions were set by stretching and turning what the generator made (see "How the bodies
  are proportioned"). That mends lengths, depths and bearing. It cannot add what is not there: muscle and
  joints under the armour are as the generator shaped them.
- Each hero was made from one front-view painting, and its back and sides were painted afterwards over the
  shape its maker gave it (see "How the backs were painted"). The paint has the front's detail; the shape under it
  is still the maker's guess, smoother than the front, so hair and plates on a back are painted on a plain surface.
- The bodies' own hands are single blocks with no finger bones. The game draws them in and wears the
  first-person hands over them (see "Hands with fingers on the bodies"). Anything else that uses a body file
  sees the blocks.
- The first-person arms are files of their own, with their own painting and finger bones. See "First-person
  arms with fingers".
- Long capes, coat tails, tabards and hair are part of the body mesh and follow the pelvis, spine or head.
  The game swings what hangs below the belt and pushes it off the legs (see "Cloth that swings"); above the
  belt, capes and hair move only with the spine and head.
- Where a hand rested on a hip or a coat in the painting, the two surfaces were fused. The fused faces were
  cut away, which leaves small holes that the arm covers in most poses.
- Skin weights are automatic. Expect some stretching at the shoulders under big pauldrons.
- Faces are painted in the texture: no eye, jaw or brow movement.
- The free part of the animation library has no true strafes or backward run. The file's are made from the run
  forward, and the game sets their legs right as it loads them ("Running to the side", "Running backward"), but
  the arms and the back are still the forward run's.
- The two versions of a class are separate paintings of one design, not one model with two bodies, so their
  armour differs in detail.
