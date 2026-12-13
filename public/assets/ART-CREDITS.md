# Art and sound credits and licences

Everything under `public/assets/` is listed here with where it came from and the terms it carries.
Original designs only: no prompt named an existing game, studio or artist.

## Models

| Files | What | How it was made | Terms |
| --- | --- | --- | --- |
| `heroes/*/male.glb`, `heroes/*/female.glb` | The sixteen heroes: two versions of each of the eight classes | Rebuilt via the GameDev 3D asset handoff pipeline: Stage 1 volume reconstruction (Hunyuan3D-2) from multi-view concept sheets, sculpted/retopologized in Blender with native 5-finger hands and full 2048×2048 WebP Stylized AAA PBR maps (delit BaseColor, Normal, ORM), rigged to the shared 23-bone skeleton, and Meshopt-packed with glTF-Transform | See "Generated models" below |
| `heroes/*/{axe,shield,mace,staff,scepter,knife,fork}_{male,female}.glb` (+ ungendered fallback `<weapon>.glb`) | Eighteen gender-specific class weapons and shields (male and female variants for all nine class weapons) | Rebuilt via the GameDev 3D asset handoff pipeline: Stage 1 volume reconstruction (Hunyuan3D-2) + Blender sculpt/retopology with exact `grip`/`tip` anchors, 4 WebP Stylized AAA PBR + Emissive maps (delit BaseColor, Normal, ORM, Emissive), and Meshopt-packed with glTF-Transform | See "Generated models" below |
| `heroes/*/fp_male.glb`, `heroes/*/fp_female.glb` | First-person arms of the sixteen heroes, with finger bones and clips | Each from two new paintings of that hero's hand and forearm, back and palm (Stable Diffusion XL base 1.0, painted over a plain hand built in Blender so that all sixteen share one pose), shape from the first painting (Hunyuan3D-2), then both paintings projected back on, skinned to a finger skeleton and animated in Blender with scripts written for this game. At runtime, PBR arm/hand meshes extracted from each hero's body GLB (`fpBodyArms.ts`) are skinned onto these clips | See "Generated models" below |
| `heroes/*/hands_male.glb`, `heroes/*/hands_female.glb` | The first-person hands, cut off at the wrist (legacy third-person fallback; skipped on PBR hero bodies) | Cut from that hero's `fp_*.glb` with `tools/hands/extract.mjs` (written for this game): the hands and a short cuff, simplified, painting cropped | Same as the first-person arms |
| `heroes/necromancer/thrall.glb`, `giant.glb`, `heroes/druid/cat.glb`, `bear.glb`, `heroes/shaman/totem_*.glb` | The necromancer's two skeletons, the druid's cat and bear forms, and the shaman's three totems | Rebuilt via the GameDev 3D asset handoff pipeline (Hunyuan3D-2 Stage 1 + Blender sculpt/retopology/rig + 4 WebP PBR & Emissive maps, Meshopt-packed with glTF-Transform). Skeletons share the 23-bone hero skeleton (LOD0 + `_lod1`); Druid beasts carry embedded clips; Shaman totems carry runtime-tintable `team_band` and `crown` nodes | See "Generated models" below |

### Generated models

- **Stable Diffusion XL base 1.0** (Stability AI) is released under the CreativeML Open RAIL++-M licence. It
  places use restrictions on the model and claims no rights in the images made with it.
- **DreamShaper 8** (Lykon; a Stable Diffusion 1.5 model) is released under the CreativeML OpenRAIL-M licence,
  **LCM-LoRA for Stable Diffusion 1.5** (Latent Consistency Models) under OpenRAIL++ and the **ControlNet 1.1
  depth** model (Lvmin Zhang) under OpenRAIL. Like Stable Diffusion XL's licence, they place use restrictions on
  the models and claim no rights in the images made with them. They painted the backs and sides of the sixteen
  hero bodies, from prompts that describe each hero's own clothing and name no game, studio or artist.
- **Hunyuan3D-2** (Tencent) is released under the Tencent Hunyuan 3D 2.0 Community License Agreement. That
  agreement states that it does not apply in the European Union, the United Kingdom and South Korea, limits
  use of the model and of its output to the rest of the world, and asks anyone with more than one million
  monthly active users to obtain a separate licence. **Whether these models may ship in a build that is
  reachable from those three territories is the project owner's decision.**

**Owner's decision, 2026-11-29:** use these models in the game for testing and for launch, on the public
link, knowing the territory limit above. This records the owner's choice; it is not a legal opinion. The
other routes offered were to keep the models off the public link, or to remake them from the same paintings
with a tool that has no territory limit. Either remains open if the decision changes.

## World props

The first dummy was a generated model; the dummies in the game now are built by hand.

| Files | What | How it was made | Terms |
| --- | --- | --- | --- |
| `props/dummy.glb`, `props/dummy_tough.glb` | The two straw training dummies | Built by hand in Blender (lathed sacks, boxes, tubes). Their materials are flat swatches painted by Stable Diffusion XL base 1.0 (burlap, wood, leather, straw, iron) and baked into one texture. No Hunyuan3D-2 output | Stable Diffusion XL terms only (see "Generated models") |
| `props/weapon_rack.glb`, `market_stall.glb`, `hay_cart.glb`, `well.glb`, `statue_knight.glb` | Weapon stand, market stall, hay cart, well, knight statue | Same route as the heroes: concept painting (Stable Diffusion XL), shape from Hunyuan3D-2, the painting projected back on, then levelled, sized and thinned in Blender. The cart's shafts were added by hand | See "Generated models" above |

## Pictures for the menu and the display

| Files | What | How it was made | Terms |
| --- | --- | --- | --- |
| `portraits/*.webp` | A tall picture and a face of each of the sixteen heroes | Photographs of the hero models and weapons above, taken in the game's own renderer by `tools/portraits/capture.cjs`. Nothing new was generated | The same as the hero models (see "Generated models" above) |
| `icons/*.webp` | A painted picture of each of the forty abilities, and of each other form a button can take | Painted by Stable Diffusion XL base 1.0 from a written description of what the ability does (`tools/icons/icons.json`), three or more tries each, the best chosen by eye, then cut square and reduced to 160 pixels. A few that show two or three of a thing were put together from those paintings (marked "made" in `tools/icons/chosen.json`) | Stable Diffusion XL terms only (see "Generated models" above) |

## The world's materials and sky

The yard is built to match the heroes from photographed
materials and a photographed sky from Poly Haven, https://polyhaven.com. Everything Poly Haven publishes is CC0 1.0
Universal (a public domain dedication): free for any use, with no credit required. They are credited here
all the same.

| Files | What | Poly Haven asset | Changes |
| --- | --- | --- | --- |
| `world/<name>/color.webp`, `normal.webp`, `arm.webp` | Stone, paving, roofing, timber, plaster, cloth, bark, metal, ground, and the mossy rock of Fanewood's wood | The texture of the same name (17 of them, the folder name is the asset's id) | Resized to 1024 pixels (512 for `arm`) and saved as WebP. `thatch_roof_angled` was lifted to a straw gold for hay, `rough_linen` was turned neutral grey so that banners can be dyed, and `clay_roof_tiles_02` was made less saturated. `white_rough_plaster`, the houses' lime plaster, had its colour taken 70% of the way to its average and the shade in its chips softened, so it reads weathered rather than crumbling |
| `world/quarry_wall/color.webp`, `normal.webp`, `arm.webp` | The pick-scored stone of Hewnhollow's cut faces and blocks | The texture `quarry_wall` | Resized to 1024 pixels (512 for `arm`) and saved as WebP. The colour was taken 70% of the way to grey, then laid on a pale warm limestone and its contrast nearly doubled, so the pick marks read on a light stone |
| `world/rock_ground/color.webp`, `normal.webp`, `arm.webp` | The chips and dust on Hewnhollow's quarry floors | The texture `rock_ground` | Resized to 1024 pixels (512 for `arm`) and saved as WebP. The colour was taken 55% of the way to grey and laid on the same pale stone |
| `world/sky/<name>.webp`, `<name>-light.webp` | The sky you see, and a small copy that lights the world | The HDRI `kloppenheim_06_puresky` | Tone mapped to ordinary pictures; the large copy keeps only the part above and just below the horizon |
| `world/leaves/green.webp`, `autumn.webp` | Leafy branches for the trees | Leaves from the texture of the model `island_tree_02` | Single leaves cut out and arranged into four branch clumps by a script written for this game; the autumn sheet is recoloured |
| `world/grass/tuft.webp` | Tufts of grass | None: drawn by a script written for this game | |
| `world/grass/wheat.webp` | Ears of wheat, for the fields of Harrowmill | None: drawn by a script written for this game (`tools/maps/wheat.py`) | |
| `maps/*.webp` | Small pictures of the match maps, for the menu | None: taken in the game's own renderer (`tools/maps/capture.cjs`) | |
| `world/detail/wood.webp` | Fine grain laid over a wooden staff in the first-person view | The colour picture of `rough_wood` | Reduced to its fine structure in grey, at 512 pixels |

## Sound recordings

Spell sounds are made by the game as it plays. Sounds with weight are built from real recordings: footsteps,
blows, things breaking, cloth and armour, weather, creatures and voices. Every recording used was published
under CC0 1.0 Universal (a public domain dedication): free for any use, with no credit required. They are
credited here all the same, with thanks.

The recordings are in `audio/<set>/<n>.mp3`: a set is one kind of sound, and each numbered file is one take
of it. There are 249 takes in 68 sets. The game layers them, never plays the same take twice running, and
shifts the pitch a little each time.

Changes made to every recording: single sounds cut out of longer recordings, silence trimmed, rumble below
the sound removed, a short fade at each end, loudness evened out across the takes of a set, mixed to one
channel and saved as MP3. Where a set is noted below as "darkened", the top was rolled off as well.
The birdsong is the one exception to one channel: its three takes keep both channels, as they are
heard all around rather than from one place.

### Packs

| Sets | Pack | By | From |
| --- | --- | --- | --- |
| `step_stone`, `step_grass` | Fantozzi's Footsteps (Grass/Sand & Stone) | Fantozzi | https://opengameart.org/content/fantozzis-footsteps-grasssand-stone |
| `gear_cloth`, `gear_leather`, `gear_plate` | Footsteps Leather, Cloth, Armor | HaelDB | https://opengameart.org/content/footsteps-leather-cloth-armor |
| `gear_plate`, `giant`, `shade` | RPG Sound Pack | artisticdude | https://opengameart.org/content/rpg-sound-pack |
| `cloth`, `slice`, `draw`, `creak` | RPG Audio | Kenney | https://kenney.nl/assets/rpg-audio |
| `hit_flesh`, `hit_heavy` | 37 hits/punches | Independent.nu | https://opengameart.org/content/37-hitspunches |
| `thump`, `hit_plate`, `hit_wood`, `hit_stone`, `glass`, `bell` | Impact Sounds | Kenney | https://kenney.nl/assets/impact-sounds |
| `hit_stone` | Impact | qubodup | https://opengameart.org/content/impact |
| `hit_stone`, `break_wood`, `break_rock`, `glass` | 75 CC0 breaking / falling / hit sfx | rubberduck | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx |
| `break_wood` | 35 wooden cracks/hits/destructions | Independent.nu | https://opengameart.org/content/35-wooden-crackshitsdestructions |
| `break_rock` | Breaking Rock | themightyglider | https://opengameart.org/content/breaking-rock |
| `blast` | 25 CC0 bang / firework SFX | rubberduck | https://opengameart.org/content/25-cc0-bang-firework-sfx |
| `boom` | Muffled Distant Explosion | NenadSimic | https://opengameart.org/content/muffled-distant-explosion |
| `clang`, `knock` | Medieval sound effects - Weapon impacts | Ben Jaszczak and Brian Nelson (Still North Media) | https://opengameart.org/content/medieval-sound-effects-weapon-impacts |
| `slice`, `chain` | 80 CC0 RPG SFX | rubberduck | https://opengameart.org/content/80-cc0-rpg-sfx |
| `ice` | Ice spells | bart | https://opengameart.org/content/ice-spells |
| `ice` | Freeze Spell | artisticdude | https://opengameart.org/content/freeze-spell-0 |
| `anvil` | Metal Impact Sounds | BMacZero | https://opengameart.org/content/metal-impact-sounds |
| `forge` | Blacksmith's Hammer | VishwaJai | https://opengameart.org/content/blacksmiths-hammer |
| `anvil_ring` | Hammer on Anvil | themightyglider, cut from "Hammer and anvil" by Duasun (Freesound 321889) | https://opengameart.org/content/hammer-on-anvil |
| `slam` | 100 CC0 metal and wood SFX ("metal_slam_01") | rubberduck | https://opengameart.org/content/100-cc0-metal-and-wood-sfx |
| `slam` | 100 CC0 SFX ("metal_09", "metal_07") | rubberduck | https://opengameart.org/content/100-cc0-sfx |
| `blast_big` | Chunky Explosion | Joth | https://opengameart.org/content/chunky-explosion |
| `fireball` | Fireball | Julien_Matthey ("JM_FX_Fireball 01.wav", Freesound 105016), shared on OpenGameArt by diligentcircle | https://opengameart.org/content/fireball-1 |
| `flame` | 80 CC0 RPG SFX ("spell_fire_07", "spell_fire_06", "spell_fire_05") | rubberduck | https://opengameart.org/content/80-cc0-rpg-sfx |
| `squish` | 8 wet squish, slurp impacts | Independent.nu | https://opengameart.org/content/8-wet-squish-slurp-impacts |
| `whoosh`, `whoosh_big` | Swish - bamboo stick weapon swhoshes | qubodup | https://opengameart.org/content/swish-bamboo-stick-weapon-swhoshes |
| `rustle` | 20 Rustles of dry leaves | qubodup | https://opengameart.org/content/20-rustles-dry-leaves |
| `shade` | Ghost breath | qubodup | https://opengameart.org/content/ghost-breath |
| `chime` | Magic Words + Healing Sound Effect | Spring Spring | https://opengameart.org/content/magic-words-healing-sound-effect |
| `drum` | Sound Effects Pack | OwlishMedia | https://opengameart.org/content/sound-effects-pack |
| `birds` | Ambient Bird Sounds | isaiah658 | https://opengameart.org/content/ambient-bird-sounds |
| `ui_hover`, `ui_press` | UI SFX Set ("rollover2", "rollover5", "rollover6", "click1", "click2", "click3") | Kenney | https://opengameart.org/content/51-ui-sound-effects-buttons-switches-and-clicks |

"Footsteps Leather, Cloth, Armor" is offered under either OGA-BY 3.0 or CC0; it is used here under CC0.

### Single recordings from Freesound

Each is at `https://freesound.org/s/<number>/`.

| Set | Recording | By | Number |
| --- | --- | --- | --- |
| `heel_stone` | Hiking Boot Footsteps on Stone | Fission9 | 521590 |
| `swish_grass` | Footsteps - Dirt, Grass, Ground, Nature | SecureSubset | 813621 |
| `swish_grass` | Dry Grass Steps | qubodup | 442826 |
| `step_wood` | Hiking Boot Footsteps on Wooden Planks | Fission9 | 521589 |
| `hollow_wood` | Wood Steps | Phil25 | 208104 |
| `land` | Footsteps_Mountain_Boots_Rock_Jump_Sequence_Mono.wav | Nox_Sound | 558477 |
| `chop` | Chopping wood 01 | micahlg | 421928 |
| `chop` | Chopping wood 02 | micahlg | 421929 |
| `chop` | Chop.ogg | egomassive | 536736 |
| `chop` | Axe Chop.mp3 | Evcy | 583272 |
| `break_rock` | Stone crash | discofield | 711657 |
| `debris` | Foley_Impact_Stones_Strong_Debris_Stereo_DS.wav | Nox_Sound | 554148 |
| `body_fall` | Body fall.wav | DylanTheFish | 417994 |
| `body_fall` | BODY FALL - V HVY - DIRT | leonelmail | 504626 |
| `body_fall` | Body fall_02.wav | a deleted account | 346694 |
| `body_fall` | BodyFall.wav | 000600 | 187136 |
| `slice` | stabs.wav | nicktermer | 259542 |
| `bell_big` | BELL.wav | kgeshev | 378799 |
| `anvil` | Anvil Hit 2 | michorvath | 270588 |
| `anvil` | Blacksmith Hammer | Kastenfrosch | 521972 |
| `bone` | Bone Breaks (celery snaps) | ericnorcross81 | 574752 |
| `bone` | Hard Candy / Bone Crunch | clif_creates | 392883 |
| `rattle` | Rattling Bones.wav | spookymodem | 202102 |
| `whoosh_big` | Woosh | florianreichelt | 683096 |
| `wings` | Wing Flap (Flag Flapping) 5a | ani_music | 244982 |
| `wings` | Birds Flapping Wings | Rickplayer | 530479 |
| `thunder` | Thunder Clap 1 | jzielke011 | 338091 |
| `thunder` | big thunder clap | seth-m | 458015 |
| `thunder` | Thunder Clap 2 | jzielke011 | 338090 |
| `zap` | Electric zap.wav | michael_grinnell | 512471 |
| `zap` | Spark | elliott.klein | 189630 |
| `zap` | Taser/High Voltage discharge | The_Chemical_Workshop | 403252 |
| `fire` | Basic Fire whoosh | LookIMadeAThing | 260554 |
| `fire` | fire-whoosh.wav | hnhnh | 244926 |
| `wind` | Wind Gust | crashoverride6 | 146932 |
| `splash` | Big Water Splash | qubodup | 442773 |
| `splash` | Splash | swordofkings128 | 398032 |
| `bubble` | Acid Bubbling.wav | spookymodem | 202094 |
| `puff` | Puff of Smoke | qubodup | 714257 |
| `puff` | Smoke Bomb | vckhaze | 332602 |
| `quake` | Cracking Earthquake (cracking soil, cracking stone) | uagadugu | 222521 |
| `bear` | Bear Angry Growl | celldroid | 763026 |
| `bear` | move and growl grizzly bear | Nivatius | 519596 |
| `cat` | tiger_roar.wav | Vaporpup | 571288 |
| `cat` | Tiger roar female | eZZin | 811790 |
| `cat` | lion_growls.wav | stratcat322 | 270383 |
| `breath` | breath_01.wav | Nightflame | 368615 |
| `choir` | Short Choir | Breviceps | 444491 |
| `choir` | choir_aah.wav | Diboz | 211494 |
| `chime` | Mystical Wind Chimes Transition FX | djlprojects | 419594 |
| `chime` | Wind Chime (G-003) +.wav | GnoteSoundz | 169855 |
| `horn` | War Horn Blast | jocmusic | 482686 |
| `horn` | medieval horn by kris klavenes .wav..wav | klavo1985 | 402753 |

Darkened sets: `heel_stone` and `hollow_wood`, so that they sit under the brighter layer of a footstep.

### The places

The loops each map keeps sounding are in `ambience/`; two more sets are in `audio/` with the rest. Each was cut to
loop without a seam (or to one take), filtered of rumble below about 100 Hz and set to an even loudness. All are
CC0 or in the public domain.

| File or set | Recording | By | Source | Terms |
| --- | --- | --- | --- | --- |
| `ambience/air.mp3` | Park ambiences: "park_ambience_wind" (an open field in a park, 160 s to 184 s) | Thimras | https://opengameart.org/content/park-ambiences | CC0 |
| `ambience/river.mp3` | Shallow small river with stony riverbed | stephan (from PDSounds) | https://commons.wikimedia.org/wiki/File:Shallow_small_river_with_stony_riverbed.ogg | Public domain |
| `ambience/fire.mp3` | Fireplace Sound loop | PagDev | https://opengameart.org/content/fireplace-sound-loop | CC0 |
| `ambience/crickets.mp3` | Crickets Ambient Noise - loopable | Wolfgang_ | https://opengameart.org/content/crickets-ambient-noise-loopable | CC0 |
| `ambience/rolling.mp3` | Bowling ball rolling (a marble ball rolled over wood), cut for the fire cart's wheels on the road | qubodup | https://opengameart.org/content/bowling-ball-rolling | CC0 |
| `timber` | Tree Creaking | Department64, cleaned up by AntumDeluge | https://opengameart.org/content/tree-creaking | CC0 |
| `peal` | SevenumBells (the last 16 s, as the ringing dies away) | Geke | https://commons.wikimedia.org/wiki/File:SevenumBells.ogg | Public domain |

## Music

The pieces are in `music/`. Each was published on OpenGameArt under CC0 1.0 Universal (a public domain
dedication): free for any use, with no credit required. They are credited here all the same, with thanks.

| File | Where it plays | Piece | By | From |
| --- | --- | --- | --- | --- |
| `music/menu.mp3` | The menu | Epic Main Menu Theme ~ Loop | CleytonKauffman | https://opengameart.org/content/epic-main-menu-theme-loop |
| `music/match.mp3` | The start of a match | Determined Pursuit (epic orchestra loop) | Emma_MA | https://opengameart.org/content/determined-pursuit-epic-orchestra-loop |
| `music/final.mp3` | The last stretch of a match | Battle Theme A | cynicmusic | https://opengameart.org/content/battle-theme-a |
| `music/win.mp3` | A match won | Medieval: Victory Theme | RandomMind | https://opengameart.org/content/medieval-victory-theme |
| `music/loss.mp3` | A match lost | Medieval: Defeat Theme | RandomMind | https://opengameart.org/content/medieval-defeat-theme |

Changes made: loudness evened out across the pieces and saved as MP3 in stereo. The menu and match pieces
are loops: the end of each is blended into its start over 20 milliseconds, and the loop is repeated inside
the file (four times for the menu, twice for the match), so that it goes round without a seam. The victory
and defeat tunes are cut to their first 16 seconds, with a fade at the end. The last stretch's piece is the part of Battle Theme A from 0.55 s to 79.46 s, where it begins again: its end is blended into its start over 50 milliseconds, and it is repeated twice in the file.

## Hero voices

`voice/<hero>/<male|female>/<kind>-<n>.mp3`: six spoken lines for each of the sixteen heroes (two ultimate
calls, ultimate ready, two for defeating someone, one for falling). There are no actors: every line was made on
a computer with two free voice programs, and the words were written for this game.

| What | Made with | Licence |
|---|---|---|
| The sixteen voices themselves | Kokoro 82M (hexgrad), one of its stock voices for each hero, reading a plain sentence | Apache 2.0 |
| Every line, in that voice | Chatterbox (Resemble AI), which reads each line in the voice of the Kokoro sentence, livelier than Kokoro reads it | MIT. Chatterbox marks what it makes with a watermark that cannot be heard, so the lines can be told apart from a real person |

Changes made to every line: several takes made and the clearest kept (checked by a speech reader, Whisper),
silence trimmed, loudness evened out, rumble below the voice removed, mixed to one channel and saved as MP3. The
druid's man's voice was lowered two semitones before Chatterbox heard it. The scripts and the casting are kept with
the project's files, not in the game.

### Cries

`voice/<hero>/<male|female>/hurt-<n>.mp3` and `effort-<n>.mp3`: three cries of pain and three grunts of effort
for each of the sixteen heroes. A voice program cannot make these, so they are real people's, cut from
recordings published under CC0 1.0 Universal (a public domain dedication) on OpenGameArt, and credited here
with thanks. Some heroes share one person's voice at a different pitch.

| Heroes | Recording | Author | Source |
|---|---|---|---|
| Ragnor, Kesh | RPG Male Adventurer voice clip pack | wolfwoot | https://opengameart.org/content/voice-clip-pack-male-adventurer-rpg |
| Iskren | 15 vocal male strain/hurt/pain/jump sounds | qubodup | https://opengameart.org/content/15-vocal-male-strainhurtpainjump-sounds |
| Ulvar | Pain sounds, and Playersounds 1 | Emopreben | https://opengameart.org/content/pain-sounds-by-emopreben, https://opengameart.org/content/playersounds-1-by-emopreben |
| Sorvan, Malrik, Vokar | Male Grunt/Yelling sounds | haeldb | https://opengameart.org/content/male-gruntyelling-sounds |
| Marek | grunts of male death and pain | thebardofblasphemy | https://opengameart.org/content/grunts-male-death-and-pain |
| Ragnhild, Ulva, Vokara, Sorcha, Iskra, Kessa | Female RPG Voice Starter Pack (its three voices) | cicifyre | https://opengameart.org/content/female-rpg-voice-starter-pack |
| Malys, Maren | Female Hurt Grunts & Groans | AuraVoice (nocturnalvanguard) | https://opengameart.org/content/female-hurt-grunts-groans |

Changes made to every cry: single sounds cut out of the recordings, pitched up or down by up to two semitones to
sit with the hero's speaking voice, silence trimmed, the longest cut short with a fade, loudness evened out,
rumble below the voice removed, mixed to one channel and saved as MP3. The game plays each a little higher or
lower every time.

### The match announcer

`voice/announcer/<line>.mp3`: the forty-six lines of the voice over the whole match, which calls its big moments
(the start of each mode and round, the turns of the objective, a change of lead, a team close to victory, the
last minute, runs of defeats, an oath catching fire or broken, and the result). Like the heroes' lines there is
no actor: the words were written for this game and the lines made with the same two free voice programs.

| What | Made with | Licence |
|---|---|---|
| The announcer's voice | Kokoro 82M (hexgrad), its stock voice bm_daniel (a British man), reading a plain sentence | Apache 2.0 |
| Every line, in that voice | Chatterbox (Resemble AI), as for the heroes; lines called out over the fight are read livelier than those told plainly | MIT, with the same unheard watermark |

Changes made to every line: as for the heroes' lines (several takes, the clearest kept by Whisper, silence
trimmed, loudness evened out, rumble removed, one channel, MP3).
The four oath lines (`oath.*.mp3`) were made later, with five of the announcer's own finished lines as the voice
to copy, and of each line's takes the one whose voice was nearest to the first forty-two lines was kept.

## Animations

| Files | What | Source | Terms |
| --- | --- | --- | --- |
| `heroes/shared/anims.glb` | 24 animation clips on the shared hero skeleton | Universal Animation Library (Standard), by Quaternius, https://quaternius.com/packs/universalanimationlibrary.html | CC0 1.0 Universal (public domain dedication) |

Changes made to the library's animations: finger and leaf bones removed (23 bones kept), re-baked at 30
frames a second from frame 0, positions removed except the pelvis, and several clips derived from the
originals (backward run, strafes, victory). The right-arm clips `hold_staff` and `staff_fire` and the left-arm clips
`hold_shield`, `raise_shield` and `shield_up` were made for this game on the same skeleton. The hero skeleton uses the library's bone names and rest orientations so
that its clips play without retargeting.

## Tools

Blender (GPL; the licence covers the program, not what is made with it) and glTF-Transform (MIT).
