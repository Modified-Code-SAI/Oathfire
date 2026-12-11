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
- `--scale PATH=FACTOR` multiplies what is there instead, `--with a,b` plays only the pairs those heroes are in, and
  `--first 101` starts the seeds there: check a change on seeds it was not found on.
- `--heroes a,b,c` plays only pairs among those heroes; `--mirrors yes` adds a hero against itself, which should
  come out near even and shows how much is luck.

## Forms

Bots in duels and the Gauntlet roll a form for every button, so most duels against a bot are not the standard build.
Play with `--builds rolled` (all 28 pairs, 96 seeds and two skills is about 16 minutes) and fit the forms:

```
npx tsx -e "import {ABILITY_SLOTS,HERO_IDS,formsOf} from './src/sim/data'; console.log(JSON.stringify(Object.fromEntries(HERO_IDS.map((h) => [h, Object.fromEntries(ABILITY_SLOTS.map((s) => [s, formsOf(h, s)]))]))))" > /tmp/bal/forms.json
npx tsx -e "import {DUEL_TUNING} from './src/sim/data'; console.log(JSON.stringify(DUEL_TUNING))" > /tmp/bal/now.json
python3 tools/balance/forms.py /tmp/bal/rolled.jsonl --forms /tmp/bal/forms.json --tuning /tmp/bal/now.json > /tmp/bal/fit.txt
python3 tools/balance/write_tuning.py /tmp/bal/next.json --forms /tmp/bal/forms.json   # next.json: the suggestion's JSON, edited
```

`forms.py` gives each form's number against its button's standard (log-odds of the share of defeats, with its noise)
and each hero's standard build against the bots, then suggests shares. Give it a standard-build run beside the rolled
one (`forms.py rolled.jsonl standard.jsonl ...`): that pins each hero's whole standard build, which the rolled duels
alone place badly (a build of five standard forms is not the sum of its parts).

Each hero's forms together against its standard build (printed last, "rolled forms against standard") must come out
about the same for every hero. Otherwise a player's standard build and a bot's rolled forms cannot both be even: health
moves both alike, so a hero whose other forms are stronger than its standard is either weak with the standard build
or strong as a rolled bot. `--target standard` moves only the other forms toward their standard (standard duels then
replay exactly as before); `--target health` sets health so that what is left of that gap falls half on each.
What worked (pass 2): forms toward their standard by their own damage (`--damage-lever` for forms that deal a little),
healing or shield, then health on a standard and a rolled run together, each checked on fresh seeds.
What was learned:

- A primary's damage moves its hero about 0.7 to 1.5 log-odds per log of the share; health about 1; a form dealing a
  tenth of its hero's damage about 0.25.
- A wait moves a form little (about 0.2 per log, often lost in the noise). Use a form's own damage, healing or shield
  where it has one, and keep waits for the forms that have none.
- Moving standard forms (`--target average`) evens the rolled duels but throws the standard builds out (a 53-point
  spread once): keep the standards as they are where the other forms can be moved instead.
- `effect` moves a form's guard, slow, haste, vanish or root (Ironhide, Rootfast, Arresting Light: about 0.2 per log).
  Hastes, vanishes and a planted shield's standing (Marching Roar, Moonless Hour, Slip Away, Planted Shield) moved
  nothing: bots make little of them in a duel, so they are left as they are rather than changed for bots alone.
- Tolling Mace and Knifework are played so badly by bots that a bot with one lost nearly every duel, so in a duel bots
  never pick them (`botBuild`'s `duel`); they are left out of the fit (`--skip`).
- Some forms flip with bot skill: Bolt from the Blue is far better than Skyfork at skill 0.5 and far worse at 1. The
  shares even out the two skills together.
- `--shares no` plays the team numbers, to see what the shares do.

## Each bot setting

Even on average is not even at each bot setting: with the shares above every hero is near 50% averaged over skills,
yet at Normal a druid's bot was beaten in about three duels of four where every other hero's was beaten every time,
and at Extreme the shaman's was the hardest to beat. So in a duel each hero's bot of the other team is moved along
the settings by `DUEL_TUNING.bots` (`duelFoeAt` in src/sim/bots/levels.ts): `{ cleric: { superEasy: 1 } }` plays
the cleric's Super easy bot as an Easy one. Hero numbers stay as they are, only how well the bot plays them moves.

    npx tsx tools/balance/duels.ts --levels superEasy,easy,normal,tough,hard,extreme --player 0.5 --seeds 12 --out pl.jsonl
    python3 tools/balance/levels.py pl.jsonl [--by-player]
    python3 tools/balance/shifts.py pl25.jsonl pl.jsonl pl85.jsonl [--now bots.json] --out bots.json

`--levels` plays a stand-in for the player (a bot of skill `--player` with the standard build, nothing held back)
against each setting's bot of each hero, every hero against every hero. `levels.py` shows the stand-in's share of the
defeats against each foe hero at each setting (lower is a tougher foe), and `shifts.py` suggests the moves that bring
each setting's heroes to its mean (at Extreme, where bots can only be eased, to its middle hero). Pool stand-ins of a
few skills (0.25, 0.5, 0.85): the order of the foes held across them and across the stand-in's heroes, so the aim does
not hang on one guess at how well a player plays. Try a move with `--set DUEL_TUNING.bots.cleric.superEasy=1`.

Below Super easy a bot holds back further (down to one setting below it, `foesAt`), and above Extreme it cannot go,
so at Extreme the toughest heroes are eased rather than the others sharpened. From Tough up, one setting moves a
foe's share much less than below it (about 0.7 log-odds a setting at the bottom, 0.2 at the top), so the moves there
are larger.

Each seed rolls each foe's forms once, and a foe's forms move how tough it is as much as its hero does, so a run's
luck shrinks with its seeds, not its duels: a hero's bot can look tough on one twelve seeds and even on the next.
`--stand-ins 1` plays one stand-in hero a seed, each in turn, for many more seeds in as many duels, and `shifts.py`
counts each run by its seeds. Pass 8 refit from 49,000 such duels (160 seeds in the largest run); the moves changed by
a sixth of a setting at most, and on 120 fresh seeds each setting's spread stayed about 2.5 to 4 points.

## Two against two

`--size 2` plays 2v2 duels to the duel's count for them: each seed draws four heroes, two a side and never two
Menders together, as a duel against bots picks them, so every hero meets every other as team mate and as foe. Give
it many seeds (800 at two skills is about 8 minutes). `pairs.py run.jsonl` shows each hero's win rate, the best and
worst team pairs and how a side with a Mender does against one without.

Two against two has numbers of its own on top of the duel's, `pairHealth` and `pairMending` (the healing and shields
a hero gives, itself and its team mate alike), so a change there leaves one against one as it is. A Mender's care of
its team mate is what 2v2 adds: halving only what the Cleric gives her team mate took her side from 94% of the wins
to 82%, so she gives less to both instead (`--set DUEL_TUNING.pairMending.cleric=0.55` took it to 74%; 0.42, with a
sturdier Warrior and Druid, to 58%; 0.39 and a sturdier Rogue, to 55%).

`--size 2 --levels ...` plays a stand-in and a team mate's bot at the setting against two of the setting's bots, the
four heroes drawn for each seed; `levels2.py` fits each foe hero's toughness with who else was in the duel taken out.
Measured after pass 6 (800 duels a setting, stand-ins pooled as above): each setting's spread was 2 to 6 points,
about what luck gives, so 2v2 bots needed no moves of their own.

## Single matchups

With every hero even against the field, some pairings still leaned one way at every skill and build: on live numbers
(96 fresh seeds, two skills) the Druid beat the Shaman in 95% of standard-build duels and the Warrior lost 80% to the
Druid, and 13 of the 28 standard pairings were outside 30-70%. No number of a hero's own can right one pairing
without upsetting its others, so `DUEL_TUNING.matchups` gives one hero's damage to one particular other hero a share
of its own, in duels only (its summons' damage too).

```
python3 tools/balance/matchups.py s.jsonl r.jsonl [tried.jsonl@matchups.json] --out m.json
```

fits each pairing's lean (its share of the defeats in log-odds, less the two heroes' standing against the field) in
each run and skill, averages them by seeds and shrinks what could be luck, then gives the damage shares that take
four fifths of each lean away, evened out so that no hero's standing against the field moves. Give it standard and
rolled runs alike: one share serves both, and standard pairings lean about twice as far as rolled ones.

Damage moves a duel further the more of it the hero who takes it heals or shields back, about 1 / (1 - what it
mends of what it takes): 2.0 for the Cleric, 1.5 for the Druid and Shaman, 1.4 for the Templar, 1.25 for the
Necromancer. More damage on a big mender moved its duels about twice as far again as that, and less damage on it
moved them less, so each pairing is evened by the damage dealt to the one of the two who mends less. The Cleric's own
damage moved her duels about 1.5 times as far as the pull of whoever took it, so her shares are smaller
(`--deals cleric=1.5`). Measured on fresh seeds (901-996, two skills) against the numbers before: standard pairings'
mean distance from an even 50% went from 19 to 9 points and those outside 30-70% from 11 to 4 (Druid over Shaman
91% to 82%, Warrior against Druid 17% to 60%); rolled from 9 to 6.5 points and 1 to 0. Single pairings still move a
lot from luck, and a small share can mean one hit more or fewer to a defeat, so it can do half or twice what it was
fitted to: check each change on fresh seeds. Evening a hero's big wins costs it more in wins than evening its big
losses gives back, so heroes' own win rates move a few points too (the Cleric and Shaman about 3 down): trim those
afterwards. Here a little more duel health did it (Cleric 0.985 to 1.007, Shaman 1.46 to 1.48, their `pairHealth`
holding 2v2 where it was): on fresh seeds 1101-1196 the Cleric went from 46% to 49.5% over both builds, and the spread
of heroes' win rates from 5.9 to 3.9 points.

## Reading it

A duel is ten defeats or more, so a small edge in each fight becomes a large one in who wins: a hero who takes 55% of
the defeats against another wins about three duels in four. Kill share (in brackets in the summary) moves less from
luck and shows the size of an edge; the win rate is what a player feels. The aim is every hero's overall win rate
near 50% and no pair far from even, at both bot skills.

Heroes are noisy too: at 48 seeds and two skills each hero's win rate moves about 2.7 points from luck (1.9 at 96), so
a spread of 8 heroes under about 10 to 15 points is mostly luck. Compare two sets of numbers on the same seeds (a
copy of `main` in a git worktree plays the live numbers), and check on fresh seeds before trusting a change.

Pairs are noisier than heroes: at 48 seeds a pair's share of defeats moves about 0.06 log-odds from luck, as much as
most of what is left to fix, so fitting all 28 pairs at once with heroes' own numbers (each number against each
pair) chased noise and was dropped. Pairings get a share of their own instead (see Single matchups), fitted from
hundreds of seeds, which is what it takes to tell a pairing's lean from luck.

Bots play some heroes better than others, so a hero who loses may be badly played rather than weak. Look at which
abilities do the damage (`by` in each line) before changing a number, and prefer the change that fits what the hero
is for.
