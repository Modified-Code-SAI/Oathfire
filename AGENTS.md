# Oathfire — Git, Merge & Live Deployment Rules

Always follow these rules when pulling, committing, pushing, merging, or deploying in this repository. For copy-pasteable PowerShell procedures and troubleshooting, read [`.agents/skills/oathfire-git-live/SKILL.md`](.agents/skills/oathfire-git-live/SKILL.md).

## Repository & Environment

- **Remote**: `origin` → `https://github.com/Modified-Code-SAI/Oathfire.git` (HTTPS via Git Credential Manager; `gh` CLI authenticated as `Modified-Code-SAI`).
- **Repo-local Git config** (`.git/config`, shared across worktrees):
  - `user.name=ModifiedCode`, `user.email=294345752+Modified-Code-SAI@users.noreply.github.com`
  - `core.autocrlf=false`, `core.eol=lf`, `core.longpaths=true`
  - `fetch.prune=true`, `push.autoSetupRemote=true`, `pull.rebase=false`
- **Line endings (critical)**: Keep all text files LF (`.gitattributes` enforces `* text=auto eol=lf`). `server/rulesMark.mjs` hashes raw bytes of `src/sim/` to ensure client/server rule parity; CRLF breaks both the hash match and several Vitest tests.
- **Windows shell**: In Windows PowerShell 5.1, chain commands with `;` and check `$LASTEXITCODE` — never use `&&` or `||`.

## Branching & Live Topology (`main` IS Live)

There is **no separate `live` branch**. Every push or merge to `main` triggers `.github/workflows/deploy.yml` (**Check, build and publish**) on `ubuntu-latest` (Node 22):

1. **8 parallel gate checks**:
   - `build`: `npm run typecheck` + `npx vite build` with `VITE_MATCH_SERVER=wss://oathfire-match-550907447942.us-east1.run.app/play`
   - `tests`: 3 parallel Vitest matrix parts (`server/`, `src/client/match/`, and the rest)
   - `rules`: Firestore emulator check (`firebase/check-rules.mts`)
   - `robot`: 2 Playwright smoke-test halves (`tools/robots/smoke.cjs`)
   - `kept`: Playwright cache/service-worker check (`tools/robots/kept.cjs`)
2. **Production rollout on `main` pushes** (after all checks pass):
   - `database`: publishes `firebase/firestore.rules` to Firebase project `oathfire-a77d7` if changed.
   - `server`: deploys Cloud Run service `oathfire-match` (`oathfire-516402`, `us-east1`, status JSON `https://oathfire-match-550907447942.us-east1.run.app/`, WebSocket `wss://oathfire-match-550907447942.us-east1.run.app/play`) **only** if watched paths changed: `server/`, `src/sim/`, `package.json`, `package-lock.json`, `tsconfig.json`, `Dockerfile`, `.gcloudignore` (excluding `server/tests/`, `*.test.ts`, `*.md`). Before deploying, `.github/scripts/wait-for-quiet.sh` waits up to 90 minutes for `people == 0` so live matches are not interrupted.
   - `publish`: deploys GitHub Pages to `https://modified-code-sai.github.io/Oathfire/` **only** after all checks, `database`, and `server` finish, guaranteeing clients match the live server's `__OATHFIRE_RULES__` hash.

`.github/workflows/proofs.yml` (**Proofs**) runs nightly and on PRs touching `server/`, `src/sim/`, `tools/proofs/`, or `package-lock.json`; it is informational and non-blocking.

## Mandatory Pull, Push, Merge & Live Rules

1. **Sync before branching or merging**:
   `git fetch --prune origin; git checkout main; git pull --ff-only origin main`
   (Run `npm ci` if `package-lock.json` changed.)
2. **Never force-push `main`** — `main` has no GitHub branch protection.
3. **Validate locally before pushing/merging to `main`**:
   - Run `npm run typecheck` and `npm test`.
   - Run `firebase/check-rules.mts` against the Firestore emulator if `firebase/firestore.rules` changed.
4. **Two merge paths to `main` / live**:
   - **PR flow (recommended for features & CI preview)**: push a feature branch (`git push -u origin <branch>`), open a PR (`gh pr create --base main --head <branch>`), wait for checks (`gh pr checks <num> --watch`), then merge (`gh pr merge <num> --squash --delete-branch` or `--merge`).
   - **Direct merge to `main` (only when the user explicitly asks to push/merge straight to `main`/live)**: pull latest `main` with `--ff-only`, merge locally, run local checks, and push `git push origin main`.
5. **Avoid rapid back-to-back pushes to `main`**: `concurrency.cancel-in-progress: true` cancels an in-flight publish run when a newer push arrives.
6. **Always verify live after any push/merge to `main`**:
   - Watch the `Check, build and publish` run (`gh run list` + `gh run watch <run-id> --exit-status`).
   - Confirm `https://modified-code-sai.github.io/Oathfire/` returns HTTP `200`.
   - Confirm `https://oathfire-match-550907447942.us-east1.run.app/` reports the expected `rules` hash from `node -e "import('./server/rulesMark.mjs').then(m => console.log(m.rulesMark()))"`.
7. **Never run manual `gcloud run deploy` or `gh workflow run deploy.yml`** unless the user explicitly asks — manual workflow dispatch skips `wait-for-quiet.sh` and immediately disconnects active online rooms.
