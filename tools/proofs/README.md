# Proofs: did a change alter what the game does?

Two robots that play the game the same way every time and write down what came of it, so that two copies of the
game can be compared. A change meant to alter nothing (moving code between files, splitting a long function, putting
rooms on other processor cores) should come out the same, to the byte. They were made for the work that split
`src/client/main.ts` and the server's match code, and are kept here so that such work can be checked again.

**Rooms** (`room-marks.mts`) plays online rooms of every kind on the match server's own code, in memory and on a
made-up clock: plain fights, each objective on each map, Quick play moving on to its next map, duels, a room of
people only, free play, and people who leave or drop. Its people run about, fight, call to their team, change hero
and team, drop and come back. It writes a mark of everything each room sent and of how it stood every second.
About six minutes.

```
npm ci
node --import tsx tools/proofs/room-marks.mts <copy of the repository> before.json [rooms whose name starts so]
node --import tsx tools/proofs/room-marks.mts . after.json
node tools/proofs/marks-diff.cjs before.json after.json
```

**Told** (`told.cjs`) plays sittings of every kind in a built game (the practice yard, a fight, each objective, a
duel) with the player's hero driven by a fixed script, team calls, pings and emotes at fixed moments, and writes
down every call the game makes to the display, the sound, the music, the subtitles, the menu, the effects and the
cards. About ten minutes. It needs Playwright and its Chromium, like the robots in `tools/robots/`.

```
npx vite build --outDir before-dist     # on the copy before
npx vite build                          # on the copy after
node tools/proofs/told.cjs before-dist --out=before.json
node tools/proofs/told.cjs before-dist --out=before-again.json
node tools/proofs/told.cjs dist --out=after.json
node tools/proofs/told-diff.cjs before.json after.json before-again.json
```

The second run on the same build matters: the sound starts up on the machine's own clock, so a few calls can differ
from one run to the next with nothing changed. `told-diff` sets those aside and names them.

## On GitHub

`.github/workflows/proofs.yml` runs them; they never hold a change back, and what they found is in each run's
summary.

- **Every night**, both robots play main twice, which must come out the same (a game that plays differently from one
  run to the next has stopped being predictable), and main as it stood a day before, which says what the day's
  changes altered. The rooms robot's two runs of main coming out different fails the night's run.
- **On a pull request** that changes `server/` or `src/sim/`, the rooms robot plays the change and the main it was
  made on. A change to the rules is expected to come out different; a change meant to alter nothing is not.
- **By hand**: Actions, Proofs, Run workflow, with a commit or branch to compare main (or the branch run) with.

## When a robot itself needs a change

Both reach into the game's insides: the rooms robot into a room's seats, units and calls (`server/match.ts`), the
told robot into the debug handle (`window.__oathfire` in `src/client/main.ts`). A change that renames one of those
makes the robot fail on the new copy and not the old. Change the robot in the same pull request, so that both copies
are played by the new robot, and say so in the pull request.
