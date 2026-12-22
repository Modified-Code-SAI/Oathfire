---
name: oathfire-git-live
description: >-
  Use whenever pulling, branching, committing, pushing, opening or merging PRs,
  merging to main, deploying to live (GitHub Pages, Cloud Run match server,
  Firestore rules), or troubleshooting Oathfire CI/live rollout.
---

# Oathfire Git, Merge & Live Rollout Playbook

All commands below assume **Windows PowerShell 5.1** from `C:\Users\austi\.gemini\antigravity\Games\Oathfire` (chain with `;` and check `$LASTEXITCODE`; do not use `&&` or `||`).

Remember: **there is no separate `live` branch.** Pushing or merging to `main` triggers `.github/workflows/deploy.yml` ("Check, build and publish"), which gates and deploys Firestore rules, the Cloud Run match server, and GitHub Pages.

## 1. Sync & Pull Latest `main`

```powershell
git status --short
git fetch --prune origin
git checkout main
git pull --ff-only origin main
```

- If `package-lock.json` changed during the pull, run `npm ci`.
- If `git pull --ff-only` fails because local `main` diverged:
  - Inspect commits with `git log --oneline origin/main..main` and `git log --oneline main..origin/main`.
  - Move local-only commits to a backup/feature branch (`git branch backup/local-main`), reset local `main` to `origin/main` **only after confirming the backup branch exists** (or ask the user first), and rebase/merge the feature branch cleanly. **Never force-push `main`.**

## 2. Check Identity, Auth & Line Endings

```powershell
git config --local --list | Select-String -Pattern "user\.|autocrlf|eol|longpaths|prune|autosetupremote"
gh auth status
git status --short
```

Expected local values (set once in `.git/config`):
- `user.name=ModifiedCode`
- `user.email=294345752+Modified-Code-SAI@users.noreply.github.com`
- `core.autocrlf=false`, `core.eol=lf`, `core.longpaths=true`
- `fetch.prune=true`, `push.autosetupremote=true`, `pull.rebase=false`

If a new clone or tool wrote CRLF into a tracked text file, confirm `.gitattributes` is active and check with `git ls-files --eol`.

## 3. Branch & Push Work

```powershell
git fetch --prune origin
git checkout -b feat/<short-name> origin/main
# ... make edits ...
git status --short
git diff --stat
git add <specific-files>
git commit -m "feat: <clear summary>"
git push -u origin feat/<short-name>
```

## 4. Pre-Merge Validation Checklist

Run before pushing/merging to `main`:

```powershell
npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx vite build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node -e "import('./server/rulesMark.mjs').then(m => console.log('rulesMark=' + m.rulesMark()))"
```

- **If `firebase/firestore.rules` changed** (requires Java 21):
  ```powershell
  npx --yes firebase-tools@15.36.0 emulators:exec --config firebase/firebase.json --only firestore --project demo-oathfire "npx tsx firebase/check-rules.mts"
  ```
- **Check whether Cloud Run will redeploy**: any change under `server/`, `src/sim/`, `package.json`, `package-lock.json`, `tsconfig.json`, `Dockerfile`, or `.gcloudignore` (except `server/tests/`, `*.test.ts`, `*.md`) triggers a Cloud Run rebuild and `wait-for-quiet.sh` check.
- **Check `rulesMark()` parity**: any byte change to non-test/non-md files under `src/sim/` changes `rulesMark()`, so CI deploys Cloud Run before publishing Pages.

## 5. Merge to `main` (and Live)

### Path A: Pull Request Flow (Recommended)

```powershell
# Ensure branch is pushed
git push -u origin <branch>

# Open PR against main
gh pr create --base main --head <branch> --title "<title>" --body "<summary>"

# Wait for all PR checks (build, 3 test parts, database rules, 2 robot halves, kept)
gh pr checks <pr-number> --watch

# Merge once checks pass
gh pr merge <pr-number> --squash --delete-branch
# (or --merge to preserve individual commits)

# Return local repo to synced main
git checkout main; git pull --ff-only origin main
```

### Path B: Direct Local Merge to `main`

Use **only** when the user explicitly requests pushing/merging directly to `main`/live:

```powershell
git fetch --prune origin
git checkout main
git pull --ff-only origin main
git merge --no-ff <branch>   # or --ff-only
# Run Section 4 validation checklist here if not already run on the merged tree
git push origin main
```

Do not push multiple commits rapidly while a `Check, build and publish` run is still in progress — `concurrency.cancel-in-progress: true` cancels the previous run.

## 6. Watch & Verify the Live Rollout

Find the run matching the pushed commit SHA and watch it to completion:

```powershell
$sha = git rev-parse HEAD
gh run list --workflow "Check, build and publish" --branch main --limit 5 --json databaseId,headSha,status,conclusion,url
gh run watch <run-id> --exit-status
```

Notes on rollout timing:
- Normal CI checks take ~4–6 minutes across 8 parallel jobs.
- If server-watched paths changed and players are currently online (`people > 0`), `.github/scripts/wait-for-quiet.sh` waits up to **90 minutes** from the first undeployed server commit before deploying Cloud Run and then publishing GitHub Pages.
- **Do not** run manual `gh workflow run deploy.yml` or `gcloud run deploy` to bypass the wait unless the user explicitly asks — bypassing disconnects active online rooms.

After the workflow finishes, verify both live endpoints:

```powershell
$pages = Invoke-WebRequest -Uri "https://modified-code-sai.github.io/Oathfire/" -UseBasicParsing
Write-Output ("Pages HTTP=" + $pages.StatusCode)

$server = Invoke-RestMethod -Uri "https://oathfire-match-550907447942.us-east1.run.app/"
$localMark = node -e "import('./server/rulesMark.mjs').then(m => console.log(m.rulesMark()))"
Write-Output ("Server rules=" + $server.rules + " Local rules=" + $localMark + " People=" + $server.people)
```

Expected:
- `Pages HTTP=200`
- `Server rules` matches `Local rules` (`rulesMark()`).

## 7. Troubleshooting Failed CI Runs

```powershell
# Summary of jobs and steps
gh run view <run-id>

# Print logs for failed steps only
gh run view <run-id> --log-failed

# Download smoke-robot failure screenshots if robot (half 1/2) failed
gh run download <run-id> -n robot-pictures-1 -D ./robot-pictures-1
gh run download <run-id> -n robot-pictures-2 -D ./robot-pictures-2

# Check informational Proofs workflow (never blocks merge/publish)
gh run list --workflow "Proofs" --limit 5
```

Common causes:
- **CRLF drift / `rulesMark` mismatch**: verify `.gitattributes` and `core.autocrlf=false`, `core.eol=lf`.
- **Database rules warning**: check `firebase/README.md` ("Publishing the rules"); missing IAM grant emits a warning without blocking Pages.
- **Canceled run**: a newer push to `main` superseded the run (`concurrency.cancel-in-progress: true`); check the newest run on `main`.
- **Server deploy still waiting**: check `people` at `https://oathfire-match-550907447942.us-east1.run.app/` — players are still in a match and `wait-for-quiet.sh` is holding deployment.

## 8. Key Files Reference

| File | Purpose |
| --- | --- |
| `.github/workflows/deploy.yml` | Main CI gate + Firestore rules + Cloud Run + GitHub Pages publish workflow |
| `.github/workflows/proofs.yml` | Informational nightly & PR determinism/behavior diff checks |
| `.github/scripts/wait-for-quiet.sh` | Waits for `people == 0` (up to 90 min) before redeploying Cloud Run |
| `.gitattributes` | Enforces LF line endings for text files and marks binary assets |
| `server/pack.mjs` | Bundles the match server via esbuild with `__OATHFIRE_RULES__` |
| `server/rulesMark.mjs` | SHA-256 (12-hex) fingerprint of `src/sim/` for client/server rule parity |
| `server/README.md` | Match server architecture, env vars, and Cloud Run hosting details |
| `firebase/README.md` | Firebase Auth, Firestore saves, emulator check, and rules publishing |
| `Dockerfile` / `.gcloudignore` | Container build inputs for Cloud Run `oathfire-match` |
