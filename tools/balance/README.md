# Duel balance tools

How evenly the eight heroes are matched one against one, measured by bots, and the numbers that even them out.

The numbers live in `DUEL_TUNING` in `src/sim/data.ts`: shares laid over each hero's health, and over the damage,
healing, shields, waits and barriers of single abilities, in duels only (Duel 1v1 and 2v2, and the Gauntlet's
bouts). Team matches play the heroes' own numbers as they are.

## Measuring

```
npx tsx tools/balance/duels.ts --seeds 24 --skill 0.5,1 --mirrors no --out /tmp/bal/pass.jsonl
python3 tools/balance/summary.py /tmp/bal/pass.jsonl   # who beats whom, each hero overall
python3 tools/balance/fit.py /tmp/bal/pass.jsonl       # one strength a hero, and a hint for its health share
```

- Each duel is the game's own: the duel's yard, first to 10 defeats or 10 minutes, a bot of the same skill on each
  side, standard forms (`--builds rolled` gives each bot the forms bots pick in matches). Odd seeds swap the ends.
- One duel takes one to three seconds of one core; `--workers` (default 4) plays that many at once. All 28 pairs,
  24 seeds and two skills is about 25 minutes on four cores.
- `--set PATH=VALUE` tries a number before it is written down, for one run: `--set DUEL_TUNING.health.warrior=0.6`,
  `--set DUEL_TUNING.damage.sunhammer=0.8`, `--set ROGUE.throwingKnives.damage=170`. Repeat it for more.
- `--heroes a,b,c` plays only pairs among those heroes; `--mirrors yes` adds a hero against itself, which should
  come out near even and shows how much is luck.

## Reading it

A duel is ten defeats or more, so a small edge in each fight becomes a large one in who wins: a hero who takes 55% of
the defeats against another wins about three duels in four. Kill share (in brackets in the summary) moves less from
luck and shows the size of an edge; the win rate is what a player feels. The aim is every hero's overall win rate
near 50% and no pair far from even, at both bot skills.

Bots play some heroes better than others, so a hero who loses may be badly played rather than weak. Look at which
abilities do the damage (`by` in each line) before changing a number, and prefer the change that fits what the hero
is for.
