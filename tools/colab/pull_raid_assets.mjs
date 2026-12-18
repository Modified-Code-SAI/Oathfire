#!/usr/bin/env node
// Pulls completed Raid & Shrine .glb and _manifest.json artifacts from Google Drive
// 3D_Asset_Pipeline/outputs/ into public/assets/raid/, validating size budgets,
// GLB headers, Draco metadata, and bottom-center pivot bounds before promoting files.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  MANIFEST_PATH,
  RAID_DIR,
  REPO_ROOT,
  loadPipelineManifest,
  validateAssetSidecarManifest,
  validateGlbFile,
} from './validate_raid_assets.mjs';

function parseArgs(argv) {
  const opts = { dryRun: false, force: false, only: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '--only' && argv[i + 1]) opts.only = argv[++i];
    else if (arg.startsWith('--only=')) opts.only = arg.slice('--only='.length);
  }
  return opts;
}

/** Parses `gdrive readonly ls <folderId> --json` output into normalized `{ id, name, size }` entries. */
export function listDriveOutputs(folderId) {
  const stdout = execFileSync('gdrive', ['readonly', 'ls', folderId, '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(stdout);
  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.files)
      ? parsed.files
      : Array.isArray(parsed?.items)
        ? parsed.items
        : [];
  return items
    .map((entry) => ({
      id: entry.id ?? entry.ID ?? '',
      name: entry.name ?? entry.Name ?? '',
      size: Number(entry.size ?? entry.Size ?? 0),
    }))
    .filter((entry) => entry.id && entry.name);
}

function downloadDriveFile(fileId, destPath) {
  execFileSync('gdrive', ['readonly', 'download', fileId, '--out', destPath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function findMatchingEntry(entries, candidates) {
  for (const name of candidates) {
    const match = entries.find((e) => e.name === name);
    if (match) return match;
  }
  return null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { manifest, errors } = loadPipelineManifest(MANIFEST_PATH);
  if (!manifest || errors.length > 0) {
    console.error('Invalid tools/colab/manifest.json:');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  const outputsFolderId = manifest.drive.outputs;
  console.log(`Querying Google Drive outputs/ (${outputsFolderId})...`);

  let entries;
  try {
    entries = listDriveOutputs(outputsFolderId);
  } catch (err) {
    console.error(`Failed to list Drive outputs folder: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  console.log(`Found ${entries.length} file(s) in Drive outputs/.`);
  mkdirSync(RAID_DIR, { recursive: true });
  const stagingDir = mkdtempSync(join(tmpdir(), 'oathfire-colab-pull-'));

  let pulled = 0;
  let skipped = 0;
  let pending = 0;
  let failed = 0;

  try {
    const targets = opts.only
      ? manifest.assets.filter((a) => a.id === opts.only || a.colabBasename === opts.only || a.kind === opts.only)
      : manifest.assets;

    if (targets.length === 0) {
      console.error(`No manifest asset matched --only=${opts.only}`);
      process.exit(1);
    }

    for (const asset of targets) {
      const glbEntry = findMatchingEntry(entries, [`${asset.colabBasename}.glb`, `${asset.id}.glb`]);
      const sidecarEntry = findMatchingEntry(entries, [
        `${asset.colabBasename}_manifest.json`,
        `${asset.id}_manifest.json`,
      ]);

      if (!glbEntry) {
        pending++;
        console.log(`  [PENDING] ${asset.id} (${asset.colabBasename}.glb not yet in outputs/)`);
        continue;
      }

      const targetGlb = resolve(REPO_ROOT, asset.targetPath);
      const targetSidecar = resolve(REPO_ROOT, asset.manifestPath);
      if (!opts.force && existsSync(targetGlb)) {
        skipped++;
        console.log(`  [SKIP]    ${asset.id} already present at ${asset.targetPath} (pass --force to overwrite)`);
        continue;
      }

      if (opts.dryRun) {
        console.log(
          `  [DRY-RUN] would pull ${glbEntry.name} (${glbEntry.id}) -> ${asset.targetPath}` +
            (sidecarEntry ? ` + ${sidecarEntry.name}` : ''),
        );
        continue;
      }

      const stagedGlb = join(stagingDir, `${asset.id}.glb`);
      const stagedSidecar = join(stagingDir, `${asset.id}_manifest.json`);

      try {
        downloadDriveFile(glbEntry.id, stagedGlb);
        if (sidecarEntry) downloadDriveFile(sidecarEntry.id, stagedSidecar);

        const glbCheck = validateGlbFile(stagedGlb, asset);
        const sidecarCheck = sidecarEntry
          ? validateAssetSidecarManifest(stagedSidecar, asset)
          : { ok: true, errors: [], warnings: ['No _manifest.json sidecar found in Drive outputs/.'] };

        const allErrors = [...glbCheck.errors, ...sidecarCheck.errors];
        const allWarnings = [...glbCheck.warnings, ...sidecarCheck.warnings];

        if (allErrors.length > 0) {
          failed++;
          console.error(`  [REJECT]  ${asset.id} failed validation (not copied to public/assets/raid/):`);
          for (const e of allErrors) console.error(`            error: ${e}`);
          continue;
        }

        mkdirSync(dirname(targetGlb), { recursive: true });
        copyFileSync(stagedGlb, targetGlb);
        if (sidecarEntry) copyFileSync(stagedSidecar, targetSidecar);
        pulled++;

        const mb = (glbCheck.info.bytes / (1024 * 1024)).toFixed(2);
        console.log(`  [PULLED]  ${asset.id} -> ${asset.targetPath} (${mb} MB, draco=${glbCheck.info.draco})`);
        for (const w of allWarnings) console.warn(`            warn: ${w}`);
      } catch (err) {
        failed++;
        console.error(`  [ERROR]   ${asset.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }

  console.log(`Done: ${pulled} pulled, ${skipped} skipped, ${pending} pending, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
