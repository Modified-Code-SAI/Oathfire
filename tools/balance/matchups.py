#!/usr/bin/env python3
"""Suggests DUEL_TUNING.matchups: how much damage each hero should deal each other hero in a duel so that no single
pairing leans one way more than the two heroes' standing against the field says it should (see README.md beside this).

From `duels.ts` runs of every pair (standard or rolled builds, any skills): in each run and skill, each pair's share of
the defeats in log-odds is fitted as one number per hero (its standing against the field), and what is left over is
the pairing's lean. A run played with matchups already made (`run.jsonl@matchups.json`) has each lean put back as it
would have been without them. The leans are averaged over runs and skills, each counted by its seeds, and shrunk by
how much of each the cells' spread says could be luck; then each pairing is evened by both heroes' damage to each
other, the same share up for one and down for the other.

Damage pulls harder on a hero who mends: a hero who heals or shields back half of what it takes loses twice as fast
for each share more that it takes. So each hero's pull is 1 / (1 - what it mends of what it takes), measured from the
runs (`mended` against the foe's `dealt`), times `--pull`: on fresh seeds, a matchup's move came out within about 0.03
log-odds of that, except that raising the damage a big mender takes moved its duels about twice as far as that and
lowering it less. So each pairing is evened by the damage dealt to the one of the two who mends less: a lean g of
the first hero over the second, the second mending less, is the first dealing e^(-damp g / pull of the second) of
its damage to the second. The moves are evened out first so that each hero's standing against the field is left as
it was.

The damage a hero deals can pull harder too: the Cleric's moved her duels about 1.5 times as far as the pull of the
hero who took it, measured on fresh seeds (`--deals cleric=1.5`, the default; `--deals none` for none).

    python3 tools/balance/matchups.py s.jsonl r.jsonl [tried.jsonl@matchups.json] [--pull 1.0] [--damp 0.8]
        [--deals cleric=1.5] [--out m.json]
"""
import json
import math
import sys
from collections import defaultdict

HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
N = len(HEROES)


def opt(name, fallback=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else fallback


def solve(a, b):
    """Least squares by the normal equations, with a little ridge (hero numbers are known only up to one constant)."""
    k = len(a[0])
    m = [[sum(r[i] * r[j] for r in a) + (1e-6 if i == j else 0) for j in range(k)] for i in range(k)]
    v = [sum(r[i] * y for r, y in zip(a, b)) for i in range(k)]
    for c in range(k):
        p = max(range(c, k), key=lambda r: abs(m[r][c]))
        m[c], m[p] = m[p], m[c]
        v[c], v[p] = v[p], v[c]
        for r in range(k):
            if r != c and m[c][c]:
                f = m[r][c] / m[c][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
                v[r] -= f * v[c]
    return [v[i] / m[i][i] if m[i][i] else 0 for i in range(k)]


def leans(rows):
    """Each pairing's lean in log-odds of the first hero's share of the defeats, the heroes' standing taken out."""
    kills = defaultdict(lambda: [0, 0])
    for r in rows:
        if r['a'] == r['b']:
            continue
        i, j = HEROES.index(r['a']), HEROES.index(r['b'])
        sa, sb = r['score']
        if i > j:
            i, j, sa, sb = j, i, sb, sa
        kills[(i, j)][0] += sa
        kills[(i, j)][1] += sb
    keys = sorted(kills)
    y = [math.log((kills[k][0] + 0.5) / (kills[k][1] + 0.5)) for k in keys]
    x = []
    for i, j in keys:
        row = [0.0] * N
        row[i], row[j] = 1.0, -1.0
        x.append(row)
    beta = solve(x, y)
    return {k: yy - (beta[k[0]] - beta[k[1]]) for k, yy in zip(keys, y)}


def main():
    flags = {'--pull', '--damp', '--out', '--deals'}
    specs = [a for i, a in enumerate(sys.argv[1:], 1) if a not in flags and sys.argv[i - 1] not in flags]
    pull = float(opt('--pull', '1.0'))
    damp = float(opt('--damp', '0.8'))
    deals = {h: 1.0 for h in HEROES}
    for pair in opt('--deals', 'cleric=1.5').split(','):
        if '=' in pair:
            hero, _, factor = pair.partition('=')
            deals[hero] = float(factor)
    cells = defaultdict(list)
    runs = []
    mended, taken = defaultdict(float), defaultdict(float)
    for spec in specs:
        path, _, played = spec.partition('@')
        made = json.load(open(played)) if played else {}
        rows = [json.loads(l) for l in open(path) if l.strip()]
        rows = [r for r in rows if not r.get('level') and not r.get('a2')]
        runs.append((rows, made))
        for r in rows:
            for side, hero in enumerate((r['a'], r['b'])):
                mended[hero] += r['mended'][side]
                taken[hero] += r['dealt'][1 - side]
    # Each hero's pull: how far its share of the defeats moves per log of the damage it takes.
    hold = {h: pull / (1 - min(0.8, mended[h] / taken[h])) if taken[h] else pull for h in HEROES}
    print('pull per log of damage taken: ' + '  '.join(f'{h[:4]} {hold[h]:.2f}' for h in HEROES))
    for rows, made in runs:
        for skill in sorted({r['skill'] for r in rows}):
            cut = [r for r in rows if r['skill'] == skill]
            seeds = len({r['seed'] for r in cut})
            for (i, j), lean in leans(cut).items():
                a, b = HEROES[i], HEROES[j]
                # What the matchups played moved: the first hero's damage to the second, against the second's to the first.
                moved = (math.log(made.get(a, {}).get(b, 1.0)) * hold[b] * deals[a]
                         - math.log(made.get(b, {}).get(a, 1.0)) * hold[a] * deals[b])
                cells[(i, j)].append((lean - moved, seeds))
    ranked = []
    for (i, j), each in cells.items():
        total = sum(w for _, w in each)
        g = sum(x * w for x, w in each) / total
        se2 = 0.0
        if len(each) > 1:
            var = sum(w * (x - g) ** 2 for x, w in each) / total * len(each) / (len(each) - 1)
            se2 = var * sum(w * w for _, w in each) / total ** 2
            g *= max(0.0, 1 - se2 / max(g * g, 1e-9))
        ranked.append((i, j, g, len(each), math.sqrt(se2)))
    # The moves, less any part of them that would move a hero against the field (shrinking leans unevenly leaves some).
    move = {(i, j): -damp * g for i, j, g, _, _ in ranked}
    x = []
    for i, j in move:
        row = [0.0] * N
        row[i], row[j] = 1.0, -1.0
        x.append(row)
    beta = solve(x, list(move.values()))
    move = {(i, j): m - (beta[i] - beta[j]) for (i, j), m in move.items()}
    out = {}
    print('lean in log-odds (cells, luck) -> damage share')
    for i, j, g, n, se in sorted(ranked, key=lambda r: -abs(r[2])):
        a, b = HEROES[i], HEROES[j]
        # Each pairing is moved by the damage dealt to the one of the two who mends less: damage taken by a hero who
        # mends a lot moves its duels further than its pull says when raised, and less when lowered.
        if hold[b] <= hold[a]:
            by, to, share = a, b, math.exp(move[(i, j)] / (hold[b] * deals[a]))
        else:
            by, to, share = b, a, math.exp(-move[(i, j)] / (hold[a] * deals[b]))
        if abs(math.log(share)) >= 0.005:
            out.setdefault(by, {})[to] = round(share, 3)
        print(f'{a[:4]}-{b[:4]}  {g:+.3f} ({n}, {se:.3f})  {by[:4]} to {to[:4]} {share:.3f}')
    if opt('--out'):
        json.dump(out, open(opt('--out'), 'w'), indent=1)
    print(json.dumps(out))


if __name__ == '__main__':
    main()
