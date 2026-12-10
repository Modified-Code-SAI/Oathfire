#!/usr/bin/env python3
"""How tough each hero's bot is at each bot setting two against two, from a `duels.ts --size 2 --levels` run.

For each setting and each foe hero: the stand-in's side's share of the defeats against sides that hero was on, fitted
so that who else was in each duel (the stand-in's hero, its team mate's, the other foe) is taken out (least squares on
the share's log-odds), and the stand-in's side's win rate against sides with that hero. The spread is the toughest
foe's fitted share less the easiest's, in points.

    python3 tools/balance/levels2.py l2p50.jsonl [more.jsonl ...]
"""
import json
import math
import sys

LEVELS = ['superEasy', 'easy', 'normal', 'tough', 'hard', 'extreme']
HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
N = len(HEROES)


def solve(a, b):
    """Least squares by the normal equations, with a little ridge so the hero effects of each kind sum near zero."""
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


def fit(rows):
    """Mean log-odds of the stand-in side's defeat share, and each foe hero's effect on it (centred)."""
    a, b = [], []
    for r in rows:
        x = [1.0] + [0.0] * (3 * N)
        x[1 + HEROES.index(r['a'])] += 1
        x[1 + N + HEROES.index(r['a2'])] += 1
        x[1 + 2 * N + HEROES.index(r['b'])] += 1
        x[1 + 2 * N + HEROES.index(r['b2'])] += 1
        s0, s1 = r['score']
        share = (s0 + 0.5) / (s0 + s1 + 1)
        a.append(x)
        b.append(math.log(share / (1 - share)))
    # Each kind of effect sums to zero: one more row each, weighted heavily.
    for kind in range(3):
        x = [0.0] * (1 + 3 * N)
        for h in range(N):
            x[1 + kind * N + h] = 1000.0
        a.append(x)
        b.append(0.0)
    beta = solve(a, b)
    return beta[0], beta[1 + 2 * N:]


def main():
    rows = [json.loads(l) for p in sys.argv[1:] for l in open(p) if l.strip()]
    rows = [r for r in rows if r.get('level') and r.get('a2')]
    print("Stand-in side's defeat share (%) against each foe hero, others in the duel taken out; lower is a tougher foe.")
    print(f"{'':10}" + ''.join(f'{h[:4]:>7}' for h in HEROES) + f"{'spread':>8}{'mean':>7}{'n':>6}   win% against each")
    for level in LEVELS:
        cut = [r for r in rows if r['level'] == level]
        if not cut:
            continue
        mean, foes = fit(cut)
        shares = [100 / (1 + math.exp(-(mean + e))) for e in foes]
        wins = []
        for h in HEROES:
            with_h = [r for r in cut if h in (r['b'], r['b2'])]
            won = sum(1 if r['winner'] == 0 else 0.5 if r['winner'] == -1 else 0 for r in with_h)
            wins.append(100 * won / max(1, len(with_h)))
        print(f'{level:10}' + ''.join(f'{s:7.1f}' for s in shares) + f'{max(shares) - min(shares):8.1f}{100 / (1 + math.exp(-mean)):7.1f}{len(cut):6}   '
              + ' '.join(f'{w:3.0f}' for w in wins))


if __name__ == '__main__':
    main()
