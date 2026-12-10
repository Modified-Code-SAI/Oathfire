"""How much each form of each button helps or hurts its hero in a duel, from duels played with `--builds rolled`.

    python3 tools/balance/forms.py duels.jsonl [more.jsonl ...] [--forms forms.json]

Bots in duels and the Gauntlet roll a form for every button, so a hero's duels are a mix of forms, and the standard
build alone says little about how a duel against a bot goes. Here every duel's share of defeats (as log-odds) is fitted
at once by each hero's strength at each skill plus one number per form other than the standard: how much picking that
form moves the hero's share, against the standard form of the same button. Each duel counts by how many defeats it had.

The form names come from `--forms`, a JSON of formsOf for every hero and button, made by:

    npx tsx -e "import {ABILITY_SLOTS,HERO_IDS,formsOf} from './src/sim/data'; console.log(JSON.stringify(Object.fromEntries(HERO_IDS.map((h) => [h, Object.fromEntries(ABILITY_SLOTS.map((s) => [s, formsOf(h, s)]))]))))" > forms.json

A form's number is in log-odds of the share of defeats; 0.1 is about 52.5% against 50%, which over a duel to 10 is
about 60% of wins. Its noise is shown beside it (one standard error).

With `--tuning now.json` (DUEL_TUNING as it stands, as JSON) it also suggests new shares. `--target average` moves
each form to the average of its button's three forms (forms named in `--skip`, which bots play badly, are left out and
left alone): a primary by its damage, any other form by its damage if it deals a fifth of its hero's or more, by the
healing or shield it gives itself under its own name if it does, else by its wait (an ultimate's by how long it takes
to fill); then each hero's health so that all eight come out even. `--target health` then moves health alone, so that
both a player's standard build and a bot's rolled forms are near even against the bots. How far a share moves a form
is a guess (`--pull-damage`, `--pull-mend`, `--pull-wait`), so play the suggestion and fit again.

Check standard builds too (duels.ts without `--builds`): a form left 0.1 off its standard is 20 or 30 points of wins
for the hero who has it, so a hero even with rolled forms can be far off with the standard ones, and the reverse.
Given the duels before it as well (`--was`, `--was-tuning`), how far each button's forms moved for the shares that
changed is measured, and that pull is used in place of the guess where the move was big enough to tell.
"""
import argparse
import json
import math
import os
import re
from collections import defaultdict

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
SLOTS = ['primary', 'alt', 'q', 'f', 'ult']

ap = argparse.ArgumentParser()
ap.add_argument('files', nargs='+')
ap.add_argument('--forms', required=True)
ap.add_argument('--tuning', help='DUEL_TUNING as JSON, to suggest new shares')
ap.add_argument('--skip', default='tollingMace,knifework', help='forms bots never pick in a duel (they play them badly): kept out of the averages and left as they are')
ap.add_argument('--pull-damage', type=float, default=1.0, help='log-odds a primary moves its hero per log of its damage')
ap.add_argument('--pull-health', type=float, default=1.05, help='log-odds a hero moves per log of their health')
ap.add_argument('--pull-wait', type=float, default=0.25, help='log-odds a form moves its hero per log of its wait, made shorter')
ap.add_argument('--pull-mend', type=float, default=0.3, help='log-odds a form moves its hero per log of the healing or shield it gives')
ap.add_argument('--target', choices=['average', 'standard', 'health'], default='standard',
                help='average: each form to its button\'s average, then health; standard: each form to its standard, '
                     'the standard and health left alone; health: health alone, so that each hero\'s standard build and '
                     'rolled forms are even on average')
ap.add_argument('--least', type=float, default=0.05, help='leave a form alone if it is nearer than this to where it should be')
ap.add_argument('--most', type=float, default=1.6, help='the furthest one suggestion moves a share, either way')
ap.add_argument('--wait-step', type=float, default=1.3, help='the furthest one suggestion moves a wait, either way')
ap.add_argument('--min-wait-pull', type=float, default=0.2, help='leave the waits of a button alone where they were measured to move it less')
ap.add_argument('--damage-lever', default='', help='forms to move by their damage and healing, whatever share of the damage they deal')
ap.add_argument('--was', help='duels played with the shares before the last suggestion (comma-separated files)')
ap.add_argument('--was-tuning', help='the shares those duels were played with, as JSON')
args = ap.parse_args()
FORMS = json.load(open(args.forms))

def fit(files):
    """Each hero's strength at each skill, and each form's number against its standard, from the duels in `files`."""
    rows = [r for f in files for r in (json.loads(line) for line in open(f) if line.strip()) if r['a'] != r['b']]
    skills = sorted({r['skill'] for r in rows})
    # Columns: each hero at each skill, then each (hero, button, form) other than the standard.
    cols = [('hero', h, s) for s in skills for h in HEROES] + [('form', h, slot, i) for h in HEROES for slot in SLOTS for i in (1, 2)]
    index = {c: i for i, c in enumerate(cols)}
    X = np.zeros((len(rows), len(cols)))
    y = np.zeros(len(rows))
    w = np.zeros(len(rows))
    uses = defaultdict(int)
    for n, r in enumerate(rows):
        for side, hero, sign in ((0, r['a'], 1), (1, r['b'], -1)):
            X[n, index[('hero', hero, r['skill'])]] += sign
            for slot in SLOTS:
                i = r['build'][side][slot]
                if i > 0:
                    X[n, index[('form', hero, slot, i)]] += sign
                uses[(hero, slot, i)] += 1
        a, b = r['score']
        y[n] = math.log((a + 0.5) / (b + 0.5))
        w[n] = a + b + 1
    # Weighted least squares, with a light ridge on the forms only so that a form never played stays at 0.
    ridge = np.array([0.0 if c[0] == 'hero' else 1.0 for c in cols])
    sw = np.sqrt(w)
    A = np.vstack([X * sw[:, None], np.diag(np.sqrt(ridge))])
    Y = np.concatenate([y * sw, np.zeros(len(cols))])
    x, *_ = np.linalg.lstsq(A, Y, rcond=None)
    resid = y - X @ x
    sigma2 = float(np.sum(w * resid ** 2) / max(1, len(rows) - len(cols)))
    se = np.sqrt(np.maximum(np.diag(sigma2 * np.linalg.pinv(A.T @ A)), 0))
    effect = {(h, slot, i): (0.0 if i == 0 else float(x[index[('form', h, slot, i)]])) for h in HEROES for slot in SLOTS for i in range(3)}
    error = {(h, slot, i): (0.0 if i == 0 else float(se[index[('form', h, slot, i)]])) for h in HEROES for slot in SLOTS for i in range(3)}
    strength = {h: sum(float(x[index[('hero', h, sk)]]) for sk in skills) / len(skills) for h in HEROES}
    return rows, skills, uses, effect, error, strength


rows, skills, uses, effect, error, strength = fit(args.files)
print(f'{len(rows)} duels, skills {", ".join(f"{s:g}" for s in skills)}')
print('each form against the standard form of its button (log-odds of the share of defeats, +- one standard error; '
      'how often it was rolled):')
for h in HEROES:
    print(f'  {h}')
    for slot in SLOTS:
        names = FORMS[h][slot]
        cells = [f'{names[0]} (standard, {uses[(h, slot, 0)]})']
        for i in (1, 2):
            e, se = effect[(h, slot, i)], error[(h, slot, i)]
            flag = '  <<' if abs(e) > 2.5 * se and abs(e) > 0.08 else ''
            cells.append(f'{names[i]} {e:+.2f} +-{se:.2f} ({uses[(h, slot, i)]}){flag}')
        print(f'    {slot:>7}: ' + ' | '.join(cells))
print('<< marks a form clearly off its standard (over 2.5 standard errors and 0.08).')

if not args.tuning:
    raise SystemExit
tuning = json.load(open(args.tuning))
skip = set(args.skip.split(','))

# The damage each form deals that no other form of its button does, per duel it was rolled in. Only duels with rolled
# builds count: standard-build duels given beside them would make a standard form's share of every name look small.
rolled_rows = [r for r in rows if any(r['build'][side][slot] for side in (0, 1) for slot in SLOTS)]
seen = defaultdict(int)
for r in rolled_rows:
    for side, hero in ((0, r['a']), (1, r['b'])):
        for slot in SLOTS:
            seen[(hero, slot, r['build'][side][slot])] += 1
dealt = defaultdict(lambda: defaultdict(float))
for r in rolled_rows:
    for side, hero in ((0, r['a']), (1, r['b'])):
        for slot in SLOTS:
            key = (hero, slot, r['build'][side][slot])
            for name, v in r['by'][side].items():
                dealt[key][name] += v / seen[key]
total = {h: sum(sum(dealt[(h, 'primary', i)].values()) * seen[(h, 'primary', i)] for i in range(3)) /
         max(1, sum(seen[(h, 'primary', i)] for i in range(3))) for h in HEROES}


def own_names(h, slot, i):
    mine = dealt[(h, slot, i)]
    return [n for n, v in mine.items() if all(v > 3 * dealt[(h, slot, j)].get(n, 0) for j in range(3) if j != i)]


# The forms whose healing or shields the rules give under the form's own name (`sim.heal(..., 'rootfast')`).
rules = '\n'.join(open(os.path.join(ROOT, 'src/sim/heroes', f)).read() for f in os.listdir(os.path.join(ROOT, 'src/sim/heroes')))
HEALS = set(re.findall(r"sim\.heal\([^;]*'([A-Za-z]+)'\)", rules))
SHIELDS = set(re.findall(r"sim\.addShield\([^;]*'([A-Za-z]+)'\)", rules))
MENDS = HEALS | SHIELDS


def mends(name):
    """The tables a name heals or shields under: only those of its shares mean anything."""
    return [table for table, names in (('heal', HEALS), ('shield', SHIELDS)) if name in names]


def lever(h, slot, i):
    """How a form is moved: by its damage (a primary, or a form that deals a fifth of its hero's or more), by the
    healing or shield it gives itself under its own name, or else by its wait."""
    form = FORMS[h][slot][i]
    own = own_names(h, slot, i)
    if slot == 'primary' or form in args.damage_lever.split(',') or sum(dealt[(h, slot, i)][n] for n in own) >= 0.2 * total[h]:
        return 'damage', own
    if form in MENDS:
        return 'mend', [form]
    return 'wait', [form]


def strength_of(t, h, slot, i):
    """A form's lever in a tuning, as the log of how much stronger it makes the form: more damage or mending, or a shorter wait."""
    kind, names = lever(h, slot, i)
    if kind == 'damage':
        return sum(math.log(t['damage'].get(n, 1)) for n in names) / max(1, len(names))
    if kind == 'mend':
        return math.log(max(t['heal'].get(names[0], 1), t['shield'].get(names[0], 1)))
    return -math.log(t['cooldown'].get(names[0], 1))


# How far each button's forms moved for what their levers moved, from the duels before the last suggestion.
pulls = {}
if args.was and args.was_tuning:
    _, _, _, was_effect, _, _ = fit(args.was.split(','))
    was = json.load(open(args.was_tuning))
    for h in HEROES:
        for slot in SLOTS:
            moved = [strength_of(tuning, h, slot, i) - strength_of(was, h, slot, i) for i in range(3)]
            gaps = [(moved[i] - moved[0], effect[(h, slot, i)] - was_effect[(h, slot, i)]) for i in (1, 2)
                    if FORMS[h][slot][i] not in skip]
            spread = sum(g * g for g, _ in gaps)
            if spread >= 0.02:
                pulls[(h, slot)] = min(3.0, max(0.1, sum(g * d for g, d in gaps) / spread))

clip = lambda f: min(args.most, max(1 / args.most, f))
# Every share stays between 0.4 and 2 (tests/duelTuning.test.ts allows 0.3 to 2).
bound = lambda v: round(min(2.0, max(0.4, v)), 2)
new = {table: dict(values) for table, values in tuning.items()}
lines = []
gain = defaultdict(float)
for h in HEROES:
    for slot in SLOTS:
        names = FORMS[h][slot]
        counted = [i for i in range(3) if names[i] not in skip]
        # Each form to its standard (the standard left as it is), or all three to their average.
        average = sum(effect[(h, slot, i)] for i in counted) / len(counted)
        target = 0.0 if args.target == 'standard' else average
        gain[h] += average
        for i in range(3):
            move = target - effect[(h, slot, i)]
            if abs(move) < args.least or names[i] in skip or (i == 0 and args.target == 'standard') or args.target == 'health':
                continue
            kind, own = lever(h, slot, i)
            share = sum(dealt[(h, slot, i)][n] for n in own) / max(1.0, total[h])
            guess = {'damage': args.pull_damage if slot == 'primary' else max(0.3, args.pull_damage * share),
                     'mend': args.pull_mend, 'wait': args.pull_wait}[kind]
            pull = pulls.get((h, slot), guess)
            told = 'measured' if (h, slot) in pulls else 'guessed'
            if kind == 'damage':
                f = clip(math.exp(move / pull))
                for n in own:
                    new['damage'][n] = bound(tuning['damage'].get(n, 1) * f)
                    # What a form heals or shields under its own name goes with its damage (a drain mends by what it takes).
                    for table in mends(n) if n == names[i] else []:
                        new[table][n] = bound(tuning[table].get(n, 1) * f)
                lines.append(f'  {h} {names[i]}: {move:+.2f} -> damage x{f:.2f} ({", ".join(own)}; pull {pull:.2f} {told})')
            elif kind == 'mend' and any(tuning[t].get(names[i], 1) < 2 if move > 0 else tuning[t].get(names[i], 1) > 0.4
                                        for t in mends(names[i])):
                # (Only while its healing or shield can still move that way: one held at its bound is moved by its wait.)
                f = clip(math.exp(move / pull))
                for table in mends(names[i]):
                    new[table][names[i]] = bound(tuning[table].get(names[i], 1) * f)
                lines.append(f'  {h} {names[i]}: {move:+.2f} -> healing and shields x{f:.2f} (pull {pull:.2f} {told})')
            elif told == 'measured' and pull < args.min_wait_pull:
                lines.append(f'  {h} {names[i]}: {move:+.2f} -> left (its wait moved it too little: pull {pull:.2f})')
            else:
                f = min(args.wait_step, max(1 / args.wait_step, math.exp(-move / pull)))
                new['cooldown'][names[i]] = bound(tuning['cooldown'].get(names[i], 1) * f)
                lines.append(f'  {h} {names[i]}: {move:+.2f} -> wait x{f:.2f} (pull {pull:.2f} {told})')
mean = sum(strength.values()) / len(HEROES)
if args.target != 'standard':
    for h in HEROES:
        if args.target == 'average':
            # Each hero once the forms are even: the standard build's strength (against bots rolling their forms)
            # plus the buttons' averages, which the standards move to.
            off = strength[h] - mean + gain[h]
        else:
            # The standard build's strength against the bots, and the rolled forms' against the standard, half each:
            # what is left of the forms' gap falls evenly on a player's standard build and on a bot's rolled one.
            off = strength[h] - mean + gain[h] / 2
        f = clip(math.exp(-off / args.pull_health))
        new['health'][h] = bound(tuning['health'][h] * f)
        held = '' if abs(new['health'][h] - tuning['health'][h] * f) < 0.01 else f' (held at {new["health"][h]})'
        lines.append(f'  {h} health: strength {off:+.2f} -> x{f:.2f}{held}')
# How far the forms the bots roll put each hero from their standard build, now (a hero's forms that are weaker on
# the whole make a bot of that hero easier than the same hero played with its standard forms). This wants to be about
# the same for every hero. In a duel the bots never pick the skipped forms.
for h in HEROES:
    lines.append(f'  {h}: rolled forms against standard {gain[h]:+.2f}')
print('\nsuggested moves:')
print('\n'.join(lines))
print('\nsuggested DUEL_TUNING:')
print(json.dumps(new, indent=1, sort_keys=True))
