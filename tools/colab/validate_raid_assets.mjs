#!/usr/bin/env node
// Offline validator for Oathfire's Colab 3D Raid & Shrine assets.
// Verifies tools/colab/manifest.json, GLB binary headers/budgets/Draco metadata,
// bottom-center pivot bounds in *_manifest.json, and absence of raw intermediates.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../..');
export const MANIFEST_PATH = resolve(HERE, 'manifest.json');
export const RAID_DIR = resolve(REPO_ROOT, 'public/assets/raid');

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_JSON_CHUNK = 0x4e4f534a; // 'JSON'
const SAFE_WEB_PATH = /^[A-Za-z0-9._/-]+$/;
const DISALLOWED_EXT = /\.(fbx|obj|mtl|blend|blend1|bvh)$/i;
const PIVOT_TOLERANCE_M = 0.15;

/** Loads and validates the structure of tools/colab/manifest.json. */
export function loadPipelineManifest(manifestPath = MANIFEST_PATH) {
  const raw = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);
  const errors = [];

  if (!manifest || typeof manifest !== 'object') {
    errors.push('Manifest root must be a JSON object.');
    return { manifest: null, errors };
  }
  if (!manifest.drive || typeof manifest.drive.inbox !== 'string' || !manifest.drive.inbox) {
    errors.push('manifest.drive.inbox folder ID is required.');
  }
  if (!manifest.drive || typeof manifest.drive.outputs !== 'string' || !manifest.drive.outputs) {
    errors.push('manifest.drive.outputs folder ID is required.');
  }
  if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
    errors.push('manifest.assets must be a non-empty array.');
    return { manifest, errors };
  }

  const seenIds = new Set();
  const seenBasenames = new Set();
  const seenPaths = new Set();

  for (const [idx, asset] of manifest.assets.entries()) {
    const label = `assets[${idx}] (${asset?.id ?? 'unknown'})`;
    if (!asset.id || typeof asset.id !== 'string') errors.push(`${label}: missing id.`);
    if (!asset.kind || typeof asset.kind !== 'string') errors.push(`${label}: missing kind.`);
    if (!asset.colabBasename || typeof asset.colabBasename !== 'string') errors.push(`${label}: missing colabBasename.`);
    if (!['prop', 'vehicle', 'character', 'creature'].includes(asset.assetType)) {
      errors.push(`${label}: invalid assetType "${asset.assetType}".`);
    }
    if (typeof asset.targetTris !== 'number' || asset.targetTris <= 0) errors.push(`${label}: invalid targetTris.`);
    if (typeof asset.targetHeight !== 'number' || asset.targetHeight <= 0) errors.push(`${label}: invalid targetHeight.`);
    if (typeof asset.maxBytes !== 'number' || asset.maxBytes <= 0) errors.push(`${label}: invalid maxBytes.`);
    if (typeof asset.targetPath !== 'string' || !SAFE_WEB_PATH.test(asset.targetPath)) {
      errors.push(`${label}: invalid targetPath "${asset.targetPath}".`);
    }
    if (typeof asset.publicUrl !== 'string' || !SAFE_WEB_PATH.test(asset.publicUrl)) {
      errors.push(`${label}: invalid publicUrl "${asset.publicUrl}".`);
    }
    if (seenIds.has(asset.id)) errors.push(`${label}: duplicate id "${asset.id}".`);
    if (seenBasenames.has(asset.colabBasename)) errors.push(`${label}: duplicate colabBasename "${asset.colabBasename}".`);
    if (seenPaths.has(asset.targetPath)) errors.push(`${label}: duplicate targetPath "${asset.targetPath}".`);
    seenIds.add(asset.id);
    seenBasenames.add(asset.colabBasename);
    seenPaths.add(asset.targetPath);
  }

  return { manifest, errors };
}

/** Parses and validates a binary GLB file against Oathfire size and structure constraints. */
export function validateGlbFile(filePath, asset) {
  const errors = [];
  const warnings = [];
  const info = {
    bytes: 0,
    version: 0,
    draco: false,
    meshopt: false,
    meshes: 0,
    skins: 0,
    animations: 0,
  };

  if (!existsSync(filePath)) {
    errors.push(`GLB file does not exist: ${filePath}`);
    return { ok: false, errors, warnings, info };
  }

  const stat = statSync(filePath);
  info.bytes = stat.size;
  if (stat.size < 20) {
    errors.push(`GLB is too small (${stat.size} bytes) to contain a valid header.`);
    return { ok: false, errors, warnings, info };
  }
  if (asset?.maxBytes && stat.size > asset.maxBytes) {
    errors.push(
      `GLB exceeds size budget: ${(stat.size / (1024 * 1024)).toFixed(2)} MB > ${(asset.maxBytes / (1024 * 1024)).toFixed(2)} MB (${asset.maxBytes} bytes).`,
    );
  }

  const buf = readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const declaredLength = buf.readUInt32LE(8);
  info.version = version;

  if (magic !== GLB_MAGIC) {
    errors.push(`Invalid GLB magic header 0x${magic.toString(16)} (expected 0x${GLB_MAGIC.toString(16)} 'glTF').`);
    return { ok: false, errors, warnings, info };
  }
  if (version !== 2) {
    errors.push(`Unsupported glTF version ${version} (expected 2).`);
  }
  if (declaredLength > buf.length) {
    errors.push(`GLB truncated: header declares ${declaredLength} bytes, file has ${buf.length} bytes.`);
    return { ok: false, errors, warnings, info };
  }

  const chunkLength = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  if (chunkType !== GLB_JSON_CHUNK) {
    errors.push(`First GLB chunk is 0x${chunkType.toString(16)}, expected JSON chunk 0x${GLB_JSON_CHUNK.toString(16)}.`);
    return { ok: false, errors, warnings, info };
  }
  if (20 + chunkLength > buf.length) {
    errors.push(`GLB JSON chunk length (${chunkLength}) exceeds file size (${buf.length}).`);
    return { ok: false, errors, warnings, info };
  }

  let gltf;
  try {
    const jsonText = buf.subarray(20, 20 + chunkLength).toString('utf8').replace(/\0+$/, '').trim();
    gltf = JSON.parse(jsonText);
  } catch (err) {
    errors.push(`Failed to parse GLB JSON chunk: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, errors, warnings, info };
  }

  const extensionsUsed = Array.isArray(gltf.extensionsUsed) ? gltf.extensionsUsed : [];
  const extensionsRequired = Array.isArray(gltf.extensionsRequired) ? gltf.extensionsRequired : [];
  info.draco = extensionsUsed.includes('KHR_draco_mesh_compression') || extensionsRequired.includes('KHR_draco_mesh_compression');
  info.meshopt = extensionsUsed.includes('EXT_meshopt_compression') || extensionsRequired.includes('EXT_meshopt_compression');
  info.meshes = Array.isArray(gltf.meshes) ? gltf.meshes.length : 0;
  info.skins = Array.isArray(gltf.skins) ? gltf.skins.length : 0;
  info.animations = Array.isArray(gltf.animations) ? gltf.animations.length : 0;

  if (info.meshes === 0) {
    errors.push('GLB contains zero meshes.');
  }
  if (!info.draco && !info.meshopt && asset?.maxBytes && stat.size > asset.maxBytes * 0.5) {
    warnings.push('GLB does not declare KHR_draco_mesh_compression or EXT_meshopt_compression.');
  }
  if (asset?.expectedRigged && info.skins === 0) {
    warnings.push(`Expected rigged skeleton (${asset.riggingBackend}), but GLB has 0 skins.`);
  }

  // Check Y-up POSITION accessor min Y when uncompressed bounds are exposed in glTF metadata.
  if (Array.isArray(gltf.accessors)) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const acc of gltf.accessors) {
      if (acc?.type === 'VEC3' && Array.isArray(acc.min) && Array.isArray(acc.max) && acc.min.length >= 3 && acc.max.length >= 3) {
        if (typeof acc.min[1] === 'number' && acc.min[1] < minY) minY = acc.min[1];
        if (typeof acc.max[1] === 'number' && acc.max[1] > maxY) maxY = acc.max[1];
      }
    }
    if (Number.isFinite(minY) && Number.isFinite(maxY)) {
      info.accessorMinY = Number(minY.toFixed(4));
      info.accessorHeightY = Number((maxY - minY).toFixed(4));
    }
  }

  return { ok: errors.length === 0, errors, warnings, info };
}

/** Validates a Colab <asset>_manifest.json sidecar for bounds, bottom-center pivot, tri budget, and rig fields. */
export function validateAssetSidecarManifest(manifestFilePath, asset) {
  const errors = [];
  const warnings = [];
  let data;
  try {
    data = JSON.parse(readFileSync(manifestFilePath, 'utf8'));
  } catch (err) {
    return { ok: false, errors: [`Invalid JSON in ${manifestFilePath}: ${err instanceof Error ? err.message : String(err)}`], warnings, data: null };
  }

  if (typeof data.tri_count === 'number') {
    if (data.tri_count <= 0) {
      errors.push(`tri_count must be positive (got ${data.tri_count}).`);
    } else if (asset?.maxTris && data.tri_count > asset.maxTris) {
      warnings.push(`tri_count ${data.tri_count} exceeds maxTris budget ${asset.maxTris} (target ${asset.targetTris}).`);
    }
  }

  const bounds = data.bounds_meters;
  if (!bounds || typeof bounds !== 'object') {
    errors.push('Missing bounds_meters object in asset manifest.');
  } else {
    const min = bounds.min;
    if (!Array.isArray(min) || min.length < 3 || min.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      errors.push('bounds_meters.min must be a 3-number [x, y, z] array.');
    } else {
      // Blender finalizer emits Z-up bounds where min[2] ~= 0; Y-up glTF manifests emit min[1] ~= 0.
      const zUpOk = Math.abs(min[2]) <= PIVOT_TOLERANCE_M;
      const yUpOk = Math.abs(min[1]) <= PIVOT_TOLERANCE_M;
      if (!zUpOk && !yUpOk) {
        errors.push(
          `Pivot is not bottom-centered within ±${PIVOT_TOLERANCE_M}m: bounds_meters.min=[${min.map((n) => n.toFixed(3)).join(', ')}] (expected |min[2]| <= ${PIVOT_TOLERANCE_M} or |min[1]| <= ${PIVOT_TOLERANCE_M}).`,
        );
      }
    }

    const height = typeof bounds.height === 'number'
      ? bounds.height
      : Array.isArray(bounds.max) && Array.isArray(bounds.min) && bounds.max.length >= 3 && bounds.min.length >= 3
        ? Math.max(bounds.max[2] - bounds.min[2], bounds.max[1] - bounds.min[1])
        : NaN;

    if (!Number.isFinite(height) || height <= 0) {
      errors.push('bounds_meters.height must be a positive finite number.');
    } else if (asset?.targetHeight) {
      const ratio = asset.heightToleranceRatio ?? 0.25;
      const delta = Math.abs(height - asset.targetHeight) / asset.targetHeight;
      if (delta > ratio) {
        warnings.push(
          `bounds_meters.height=${height.toFixed(2)}m deviates ${(delta * 100).toFixed(1)}% from targetHeight=${asset.targetHeight}m.`,
        );
      }
    }
  }

  if (typeof data.is_rigged === 'boolean' && typeof asset?.expectedRigged === 'boolean') {
    if (data.is_rigged !== asset.expectedRigged) {
      warnings.push(`is_rigged=${data.is_rigged} does not match expectedRigged=${asset.expectedRigged}.`);
    }
  }
  if (asset?.expectedRigged && typeof data.bone_count === 'number' && data.bone_count < (asset.minBoneCount ?? 1)) {
    warnings.push(`bone_count=${data.bone_count} is below expected minimum ${asset.minBoneCount}.`);
  }

  return { ok: errors.length === 0, errors, warnings, data };
}

/** Checks public/assets/raid/ for raw pipeline intermediates that must never be committed. */
export function scanForDisallowedIntermediates(raidDir = RAID_DIR) {
  const errors = [];
  if (!existsSync(raidDir)) return errors;
  for (const name of readdirSync(raidDir)) {
    if (DISALLOWED_EXT.test(name) || /_raw\.glb$/i.test(name)) {
      errors.push(`Disallowed raw 3D intermediate in ${raidDir}: ${name}`);
    }
    if (!SAFE_WEB_PATH.test(name)) {
      errors.push(`Unsafe filename for Oathfire asset cache in ${raidDir}: ${name}`);
    }
  }
  return errors;
}

/** Runs complete offline validation across manifest and any downloaded raid GLBs. */
export function runValidation({ strict = false, manifestPath = MANIFEST_PATH, raidDir = RAID_DIR } = {}) {
  const { manifest, errors: manifestErrors } = loadPipelineManifest(manifestPath);
  const results = [];
  const globalErrors = [...manifestErrors, ...scanForDisallowedIntermediates(raidDir)];

  if (!manifest || !Array.isArray(manifest.assets)) {
    return { ok: false, globalErrors, results };
  }

  for (const asset of manifest.assets) {
    const glbPath = resolve(REPO_ROOT, asset.targetPath);
    const sidecarPath = asset.manifestPath ? resolve(REPO_ROOT, asset.manifestPath) : null;
    const hasGlb = existsSync(glbPath);
    const hasSidecar = Boolean(sidecarPath && existsSync(sidecarPath));

    if (!hasGlb) {
      results.push({
        id: asset.id,
        colabBasename: asset.colabBasename,
        status: strict ? 'missing' : 'pending_fallback',
        errors: strict ? [`Missing required GLB: ${asset.targetPath}`] : [],
        warnings: [],
      });
      continue;
    }

    const glbRes = validateGlbFile(glbPath, asset);
    const errors = [...glbRes.errors];
    const warnings = [...glbRes.warnings];

    let sidecarData = null;
    if (hasSidecar && sidecarPath) {
      const scRes = validateAssetSidecarManifest(sidecarPath, asset);
      errors.push(...scRes.errors);
      warnings.push(...scRes.warnings);
      sidecarData = scRes.data;
    } else {
      warnings.push(`Optional Colab sidecar manifest not present (${asset.manifestPath}).`);
    }

    results.push({
      id: asset.id,
      colabBasename: asset.colabBasename,
      status: errors.length === 0 ? 'valid' : 'invalid',
      bytes: glbRes.info.bytes,
      draco: glbRes.info.draco,
      meshes: glbRes.info.meshes,
      skins: glbRes.info.skins,
      animations: glbRes.info.animations,
      sidecar: sidecarData,
      errors,
      warnings,
    });
  }

  const ok = globalErrors.length === 0 && results.every((r) => r.errors.length === 0);
  return { ok, globalErrors, results };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const strict = args.has('--strict');
  const jsonOut = args.has('--json');

  const report = runValidation({ strict });
  if (jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Oathfire Raid 3D Asset Validator (${strict ? 'strict' : 'offline'})`);
    for (const err of report.globalErrors) console.error(`  [ERROR] ${err}`);
    for (const r of report.results) {
      if (r.status === 'pending_fallback') {
        console.log(`  [PENDING] ${r.id} (${r.colabBasename}) -> procedural PBR fallback active`);
      } else if (r.status === 'valid') {
        const mb = (r.bytes / (1024 * 1024)).toFixed(2);
        console.log(
          `  [OK]      ${r.id} (${mb} MB, draco=${r.draco}, meshes=${r.meshes}, skins=${r.skins}, anims=${r.animations})`,
        );
      } else {
        console.error(`  [FAIL]    ${r.id} (${r.status})`);
      }
      for (const w of r.warnings) console.warn(`            warn: ${w}`);
      for (const e of r.errors) console.error(`            error: ${e}`);
    }
    const validCount = report.results.filter((r) => r.status === 'valid').length;
    const pendingCount = report.results.filter((r) => r.status === 'pending_fallback').length;
    console.log(`Summary: ${validCount} valid GLB(s), ${pendingCount} pending fallback(s), ${report.ok ? 'PASS' : 'FAIL'}`);
  }

  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
