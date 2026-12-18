# Oathfire Raid & Shrine 3D Assets (`public/assets/raid/`)

This directory holds **mode-lazy** Draco-compressed `.glb` models and Colab sidecar `_manifest.json` files for **Siege of the Ashen Crown** (Raid / Crownfall) and **Ember Surge Shrines**.

## Mode-Lazy Streaming Guarantee

- **Zero title-boot or PvP-arena overhead:** `src/client/render/raidAssets.ts` never fetches any `.glb` under `assets/raid/` at boot, menu load, or in standard PvP arenas.
- Assets are requested strictly on demand via `loadRaidAsset(kind)` when entering **The Ashen Crucible** (Raid / Crownfall) or inspecting the **Ashen Crown** Codex view, and cached for subsequent spawns.
- **Seamless Procedural PBR Fallbacks:** When a `.glb` has not yet been pulled from the Colab GPU pipeline (or fails to download offline), `raidAssets.ts` constructs an articulated multi-part PBR procedural Three.js rig matching Oathfire's faceted obsidian plate, hammered gilded bronze filigree, glowing ember weakpoint core, grounded contact shadows, and Fresnel silhouette rim lighting.

## Asset Registry & Budgets

Source of truth: [`tools/colab/manifest.json`](../../../tools/colab/manifest.json)

| Asset ID | Colab Inbox Basename | Type | Rigging | Target Tris | Target Height | Max GLB Budget | Output Path |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `ashen_sovereign` | `creature_ashen_sovereign` | `creature` | UniRig | 28,000 | 4.40 m | 8.0 MB | `public/assets/raid/ashen_sovereign.glb` |
| `cinder_thrall` | `creature_cinder_thrall` | `creature` | UniRig | 12,000 | 1.65 m | 2.0 MB | `public/assets/raid/cinder_thrall.glb` |
| `ashguard_bulwark` | `char_ashguard_bulwark` | `character` | MIA | 15,000 | 2.15 m | 2.5 MB | `public/assets/raid/ashguard_bulwark.glb` |
| `pyre_warden` | `char_pyre_warden` | `character` | MIA | 15,000 | 1.95 m | 2.5 MB | `public/assets/raid/pyre_warden.glb` |
| `oath_hound` | `creature_oath_hound` | `creature` | UniRig | 14,000 | 1.15 m | 2.0 MB | `public/assets/raid/oath_hound.glb` |
| `ember_shrine` | `prop_ember_shrine` | `prop` | Static | 9,000 | 3.20 m | 1.8 MB | `public/assets/raid/ember_shrine.glb` |

## Google Drive Handoff Folders

- **Inbox (`My Drive/3D_Asset_Pipeline/inbox/`):** `1qARBK_Q4iYSH4n1QhoXdO33nkW9rHFJh`
- **Outputs (`My Drive/3D_Asset_Pipeline/outputs/`):** `1p2SM1thjXLQKp2XWN-vD8g_7YzoAQrj3`

When submitting references to `inbox/`, always upload `<asset_name>.json` **first**, then `<asset_name>.png`.

## Pulling & Validating Colab Outputs

```bash
# Pull any newly completed GLBs & manifests from Google Drive outputs/
node tools/colab/pull_raid_assets.mjs

# Dry-run check without writing local files
node tools/colab/pull_raid_assets.mjs --dry-run

# Validate manifest registry and any present GLB files (passes when pending fallback)
node tools/colab/validate_raid_assets.mjs

# Strict validation requiring all 6 GLBs to be downloaded and valid
node tools/colab/validate_raid_assets.mjs --strict
```

## Draco Decoder Configuration

Colab exports finalized `.glb` models with **Draco compression level 6**, Y-up orientation, bottom-center `(0, 0, 0)` pivot, and baked NLA tracks. `src/client/render/raidAssets.ts` attaches Three.js `DRACOLoader` (default decoder path `${BASE_URL}draco/`, overridable via `setRaidDracoDecoderPath()`) alongside `MeshoptDecoder`. When shipping Draco-compressed GLBs, copy `node_modules/three/examples/jsm/libs/draco/gltf/` into `public/draco/`.

## Git Hygiene

Never commit raw pipeline intermediates (`*.fbx`, `*.obj`, `*.mtl`, `*.blend`, `*.bvh`, `*_raw.glb`) into this directory; `validate_raid_assets.mjs` rejects any raw intermediate or non-URL-safe filename.
