#!/usr/bin/env python3
"""How evenly heroes are matched two against two, from a `duels.ts --size 2` run (see README.md beside this).

Each hero's win rate over every duel it was in, at each skill and together, with its side's share of the defeats in
brackets; then the best and worst team pairs, and how often the side with a Mender wins against one without.

    python3 tools/balance/pairs.py run.jsonl [more.jsonl ...]
"""
import json
import sys
from collections import defaultdict

HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
MENDERS = {'cleric', 'shaman'}


def main():
    rows = [json.loads(l) for p in sys.argv[1:] for l in open(p) if l.strip()]
    rows = [r for r in rows if r.get('a2')]
    skills = sorted({r['skill'] for r in rows})
    for skill in skills + [None]:
        won, played, kills = defaultdict(float), defaultdict(int), defaultdict(lambda: [0, 0])
        for r in rows:
            if skill is not None and r['skill'] != skill:
                continue
            res = 1 if r['winner'] == 0 else 0.5 if r['winner'] == -1 else 0
            for side, heroes, got in ((0, (r['a'], r['a2']), res), (1, (r['b'], r['b2']), 1 - res)):
                for h in heroes:
                    won[h] += got
                    played[h] += 1
                    kills[h][0] += r['score'][side]
                    kills[h][1] += r['score'][1 - side]
        rates = [100 * won[h] / max(1, played[h]) for h in HEROES]
        shares = [100 * kills[h][0] / max(1, sum(kills[h])) for h in HEROES]
        label = 'all' if skill is None else f'skill {skill}'
        print(f'{label:10}' + ''.join(f'{h[:4]:>6} {w:4.1f}({s:4.1f})' for h, w, s in zip(HEROES, rates, shares)) + f'   spread {max(rates) - min(rates):.1f}, {played[HEROES[0]]} duels a hero')
    pair_won, pair_played = defaultdict(float), defaultdict(int)
    mender = [0.0, 0]
    for r in rows:
        res = 1 if r['winner'] == 0 else 0.5 if r['winner'] == -1 else 0
        for heroes, got in (((r['a'], r['a2']), res), ((r['b'], r['b2']), 1 - res)):
            key = tuple(sorted(heroes))
            pair_won[key] += got
            pair_played[key] += 1
        ma = bool(MENDERS & {r['a'], r['a2']})
        mb = bool(MENDERS & {r['b'], r['b2']})
        if ma != mb:
            mender[0] += res if ma else 1 - res
            mender[1] += 1
    ranked = sorted((100 * pair_won[k] / pair_played[k], k) for k in pair_played)
    print('worst pairs:', ', '.join(f'{a}+{b} {w:.0f}%' for w, (a, b) in ranked[:5]))
    print('best pairs: ', ', '.join(f'{a}+{b} {w:.0f}%' for w, (a, b) in ranked[-5:]))
    if mender[1]:
        print(f'a side with a Mender against one without wins {100 * mender[0] / mender[1]:.0f}% ({mender[1]} duels)')


if __name__ == '__main__':
    main()
