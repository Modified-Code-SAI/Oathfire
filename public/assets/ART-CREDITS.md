# Art credits and licences

Everything under `public/assets/` is listed here with where it came from and the terms it carries.
Original designs only: no prompt named an existing game, studio or artist.

## Models

| Files | What | How it was made | Terms |
| --- | --- | --- | --- |
| `heroes/*/male.glb`, `heroes/*/female.glb` | The sixteen heroes: two versions of each of the eight classes | Original concept painting (Stable Diffusion XL base 1.0), shape and first texture from the painting (Hunyuan3D-2), then cleaned, repainted from the painting, rigged and packed with Blender and glTF-Transform | See "Generated models" below |
| `heroes/*/axe.glb`, `shield.glb`, `mace.glb`, `staff.glb`, `scepter.glb`, `knife.glb`, `fork.glb` | The nine class weapons | Same route; display stands removed, shafts slimmed to fit a hand, the axe's haft shortened | See "Generated models" below |
| `heroes/*/arms_male.glb`, `heroes/*/arms_female.glb` | First-person arms of the sixteen heroes | Cut from the hero models above with Blender (no new generation); on five of them one arm is the mirror image of the other | See "Generated models" below |
| `heroes/necromancer/thrall.glb`, `giant.glb`, `heroes/druid/cat.glb`, `bear.glb`, `heroes/shaman/totem_*.glb` | The necromancer's two skeletons, the druid's cat and bear forms, the shaman's three totems | Same route as the heroes. The cat's and bear's clips and the totems' team hoops were made for this game in Blender | See "Generated models" below |
| `props/dummy.glb` | Straw training dummy | Same route | See "Generated models" below |

### Generated models

- **Stable Diffusion XL base 1.0** (Stability AI) is released under the CreativeML Open RAIL++-M licence. It
  places use restrictions on the model and claims no rights in the images made with it.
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

These rows replace the `props/dummy.glb` row in the table above: the first dummy was a generated model, the
dummies in the game now are built by hand.

| Files | What | How it was made | Terms |
| --- | --- | --- | --- |
| `props/dummy.glb`, `props/dummy_tough.glb` | The two straw training dummies | Built by hand in Blender (lathed sacks, boxes, tubes). Their materials are flat swatches painted by Stable Diffusion XL base 1.0 (burlap, wood, leather, straw, iron) and baked into one texture. No Hunyuan3D-2 output | Stable Diffusion XL terms only (see "Generated models") |
| `props/weapon_rack.glb`, `market_stall.glb`, `hay_cart.glb`, `well.glb`, `statue_knight.glb` | Weapon stand, market stall, hay cart, well, knight statue | Same route as the heroes: concept painting (Stable Diffusion XL), shape from Hunyuan3D-2, the painting projected back on, then levelled, sized and thinned in Blender. The cart's shafts were added by hand | See "Generated models" above |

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
