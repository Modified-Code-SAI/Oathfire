#!/usr/bin/env python3
"""How tough each hero's bot is at each bot setting, from a `duels.ts --levels` run (see README.md beside this).

For each setting and each foe hero: the stand-in's share of the defeats (pooled over every stand-in hero and seed),
its share of the damage dealt, and how often it won. The spread is the toughest foe's defeat share less the
easiest's, in points. With `--by-player` the same is shown for each stand-in hero, to see whether the order holds.

    python3 tools/balance/levels.py pl50.jsonl [more.jsonl ...] [--by-player]
"""
import json
import math
import sys
from collections import defaultdict

LEVELS = ['superEasy', 'easy', 'normal', 'tough', 'hard', 'extreme']
HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']


def load(paths):
    rows = []
    for p in paths:
        with open(p) as f:
            rows += [json.loads(l) for l in f if l.strip()]
    return [r for r in rows if r.get('level')]


def logit(p):
    p = min(max(p, 1e-3), 1 - 1e-3)
    return math.log(p / (1 - p))


def table(rows, key):
    """Per (level, key(row)): stand-in defeats, foe defeats, damage both ways, wins, duels."""
    t = defaultdict(lambda: [0, 0, 0.0, 0.0, 0, 0])
    for r in rows:
        k = (r['level'], key(r))
        c = t[k]
        c[0] += r['score'][0]
        c[1] += r['score'][1]
        c[2] += r['dealt'][0]
        c[3] += r['dealt'][1]
        c[4] += 1 if r['winner'] == 0 else 0.5 if r['winner'] == -1 else 0
        c[5] += 1
    return t


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    by_player = '--by-player' in sys.argv
    rows = load(args)
    t = table(rows, lambda r: r['b'])
    levels = [l for l in LEVELS if any(k[0] == l for k in t)]
    print('Stand-in defeat share (%) against each foe hero; lower is a tougher foe.')
    print(f"{'':10}" + ''.join(f'{h[:4]:>7}' for h in HEROES) + f"{'spread':>8}{'mean':>7}{'logit sd':>9}{'dmg%':>7}{'win%':>7}{'n':>6}")
    for l in levels:
        cells = [t[(l, h)] for h in HEROES]
        share = [100 * c[0] / max(1, c[0] + c[1]) for c in cells]
        lg = [logit(s / 100) for s in share]
        mean_lg = sum(lg) / len(lg)
        sd = math.sqrt(sum((x - mean_lg) ** 2 for x in lg) / len(lg))
        dmg = 100 * sum(c[2] for c in cells) / max(1, sum(c[2] + c[3] for c in cells))
        win = 100 * sum(c[4] for c in cells) / max(1, sum(c[5] for c in cells))
        n = sum(c[5] for c in cells)
        mean = 100 / (1 + math.exp(-mean_lg))
        print(f'{l:10}' + ''.join(f'{s:7.1f}' for s in share) + f'{max(share) - min(share):8.1f}{mean:7.1f}{sd:9.2f}{dmg:7.1f}{win:7.1f}{n:6}')
    print('\nStand-in damage share (%) against each foe hero.')
    for l in levels:
        cells = [t[(l, h)] for h in HEROES]
        dmg = [100 * c[2] / max(1, c[2] + c[3]) for c in cells]
        print(f'{l:10}' + ''.join(f'{s:7.1f}' for s in dmg) + f'{max(dmg) - min(dmg):8.1f}')
    print('\nStand-in win rate (%) against each foe hero.')
    for l in levels:
        cells = [t[(l, h)] for h in HEROES]
        win = [100 * c[4] / max(1, c[5]) for c in cells]
        print(f'{l:10}' + ''.join(f'{s:7.1f}' for s in win) + f'{max(win) - min(win):8.1f}')
    if by_player:
        t2 = table(rows, lambda r: (r['a'], r['b']))
        for l in levels:
            print(f'\n{l}: stand-in defeat share by its hero (rows) against each foe (columns)')
            for a in HEROES:
                cells = [t2[(l, (a, h))] for h in HEROES]
                share = [100 * c[0] / max(1, c[0] + c[1]) for c in cells]
                print(f'{a[:10]:10}' + ''.join(f'{s:7.1f}' for s in share))


if __name__ == '__main__':
    main()
