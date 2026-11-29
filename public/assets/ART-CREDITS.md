# Art credits and licences

Everything under `public/assets/` is listed here with where it came from and the terms it carries.
Original designs only: no prompt named an existing game, studio or artist.

## Models

| Files | What | How it was made | Terms |
| --- | --- | --- | --- |
| `heroes/ysolde/ysolde.glb` | Ysolde Emberquill, pyromancer | Original concept image (Stable Diffusion XL base 1.0), shape and first texture from the image (Hunyuan3D-2), then cleaned, reshaped, repainted from the concept, rigged and packed with Blender and glTF-Transform | See "Generated models" below |
| `heroes/ysolde/staff.glb` | Ysolde's ember staff | Same route; stand removed and shaft lengthened in Blender | See "Generated models" below |
| `props/dummy.glb` | Straw training dummy | Same route | See "Generated models" below |

### Generated models

- **Stable Diffusion XL base 1.0** (Stability AI) is released under the CreativeML Open RAIL++-M licence. It
  places use restrictions on the model and claims no rights in the images made with it.
- **Hunyuan3D-2** (Tencent) is released under the Tencent Hunyuan 3D 2.0 Community License Agreement. That
  agreement states that it does not apply in the European Union, the United Kingdom and South Korea, limits
  use of the model and of its output to the rest of the world, and asks anyone with more than one million
  monthly active users to obtain a separate licence. **Whether these models may ship in a build that is
  reachable from those three territories is the project owner's decision.** Until that decision is recorded
  here, treat the three files above as not cleared for release there.

## Animations

| Files | What | Source | Terms |
| --- | --- | --- | --- |
| `heroes/shared/anims.glb` | 21 animation clips on the shared hero skeleton | Universal Animation Library (Standard), by Quaternius, https://quaternius.com/packs/universalanimationlibrary.html | CC0 1.0 Universal (public domain dedication) |

Changes made to the library's animations: finger and leaf bones removed (23 bones kept), re-baked at 30
frames a second from frame 0, positions removed except the pelvis, and several clips derived from the
originals (backward run, strafes, victory, the staff arm clips). The hero skeleton uses the library's bone
names and rest orientations so that its clips play without retargeting.

## Tools

Blender (GPL; the licence covers the program, not what is made with it) and glTF-Transform (MIT).
