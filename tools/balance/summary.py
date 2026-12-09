"""Sums up duels.ts's lines: how often each hero beats each other one, and each hero over all the rest.

    python3 tools/balance/summary.py duels.jsonl [more.jsonl ...]

A win counts 1, a draw a half. Kill share is the share of the pair's defeats scored by the row's hero, which moves
less from luck than who reached the count first. Mirror duels (a hero against itself) are a check on noise: each
should come out near 50%.
"""
import json
import math
import sys
from collections import defaultdict

HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
SHORT = {'warrior': 'war', 'templar': 'tem', 'pyromancer': 'pyr', 'necromancer': 'nec', 'rogue': 'rog', 'druid': 'dru', 'cleric': 'cle', 'shaman': 'sha'}

rows = [json.loads(line) for f in sys.argv[1:] for line in open(f) if line.strip()]
by_skill = defaultdict(list)
for r in rows:
    by_skill[r['skill']].append(r)

for skill, duels in sorted(by_skill.items()):
    wins = defaultdict(float)   # (x, y) -> wins of x over y
    games = defaultdict(int)
    kills = defaultdict(int)
    secs = []
    for d in duels:
        a, b = d['a'], d['b']
        w = {0: (1, 0), 1: (0, 1), -1: (0.5, 0.5)}[d['winner']]
        wins[(a, b)] += w[0]
        wins[(b, a)] += w[1]
        games[(a, b)] += 1
        if a != b:
            games[(b, a)] += 1
        kills[(a, b)] += d['score'][0]
        kills[(b, a)] += d['score'][1]
        secs.append(d['seconds'])
    present = [h for h in HEROES if any((h, o) in games for o in HEROES)]
    print(f'\n=== skill {skill}: {len(duels)} duels, mean length {sum(secs) / len(secs):.0f} s ===')
    print('win rate of the row against the column (kill share in brackets)')
    print('       ' + ''.join(f'{SHORT[h]:>11}' for h in present) + '   overall   kills')
    overall = {}
    for x in present:
        cells = []
        tw = tg = tk = tkk = 0
        for y in present:
            g = games[(x, y)]
            if not g:
                cells.append(f'{"":>11}')
                continue
            if x == y:
                rate = wins[(x, x)] / (2 * g)
                share = 0.5
                cells.append(f'{"m" + str(round(100 * (sum(1 for d in duels if d["a"] == x and d["b"] == x and d["winner"] == 0) + 0.5 * sum(1 for d in duels if d["a"] == x and d["b"] == x and d["winner"] == -1)) / g)):>11}')
                continue
            rate = wins[(x, y)] / g
            share = kills[(x, y)] / max(1, kills[(x, y)] + kills[(y, x)])
            cells.append(f'{round(100 * rate):>5} ({round(100 * share):>2})')
            tw += wins[(x, y)]
            tg += g
            tk += kills[(x, y)]
            tkk += kills[(x, y)] + kills[(y, x)]
        overall[x] = (tw / tg if tg else 0, tk / tkk if tkk else 0, tg)
        print(f'{SHORT[x]:>6} ' + ''.join(cells) + f'   {100 * overall[x][0]:5.1f}%  {100 * overall[x][1]:5.1f}%')
    rates = [v[0] for v in overall.values()]
    n = max(v[2] for v in overall.values())
    se = 100 * math.sqrt(0.25 / n) if n else 0
    print(f'spread of overall win rates: {100 * (max(rates) - min(rates)):.1f} points (best {max(overall, key=lambda h: overall[h][0])}, worst {min(overall, key=lambda h: overall[h][0])}); noise on each about ±{se:.1f}')
    off = [(x, y, wins[(x, y)] / games[(x, y)]) for i, x in enumerate(present) for y in present[i + 1:] if games[(x, y)]]
    far = [f'{SHORT[x]}-{SHORT[y]} {round(100 * r)}' for x, y, r in off if abs(r - 0.5) > 0.15]
    print(f'pairs outside 35-65: {len(far)} of {len(off)}: ' + ', '.join(far))

# Each hero over every skill measured, the plainest one number to report.
if len(by_skill) > 1:
    total = defaultdict(lambda: [0.0, 0])
    for d in rows:
        if d['a'] == d['b']:
            continue
        w = {0: (1, 0), 1: (0, 1), -1: (0.5, 0.5)}[d['winner']]
        for hero, won in ((d['a'], w[0]), (d['b'], w[1])):
            total[hero][0] += won
            total[hero][1] += 1
    rates = {h: 100 * v[0] / v[1] for h, v in total.items() if v[1]}
    print('\n=== every skill together ===')
    print('  '.join(f'{SHORT[h]} {rates[h]:.0f}%' for h in HEROES if h in rates))
    print(f'spread {max(rates.values()) - min(rates.values()):.1f} points (best {max(rates, key=rates.get)}, worst {min(rates, key=rates.get)})')
