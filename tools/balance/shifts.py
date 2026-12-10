#!/usr/bin/env python3
"""Suggests DUEL_TUNING.bots: how far to move each hero's duel bot along the settings so that, at every setting, the
stand-in finds each foe hero about as hard to beat (see README.md beside this).

From `duels.ts --levels` runs, at each setting: each foe hero's stand-in defeat share in log-odds against the
setting's mean is its gap (above 0, the stand-in beats it more easily than most). A run played with moves already
made (`run.jsonl@bots.json`) has each gap put back as it would have been without them: the move times how fast the
share falls per setting there (the hero's own fall, blended with all heroes'). The gaps of every run are averaged,
then each hero is moved by its gap over that fall, toward the move: up the settings for a foe beaten too easily,
down for one too hard. Runs count by their number of seeds. A gap is shrunk by how much of it the runs' spread says
could be luck. At Extreme, where bots can only be eased, the aim is the middle hero, not the mean.

    python3 tools/balance/shifts.py base.jsonl [tried.jsonl@bots.json] [skilled.jsonl:hard,extreme] [--damp 0.9] [--out bots.json]

A run named with `:settings` after it counts at those settings only: a stand-in who beats Extreme half the time says
more about Extreme than one who beats it one time in ten, and one who loses to Tough says more about the low settings.
Pool runs on different seeds and stand-ins: one run's gap at a setting from Tough up is about as large as its luck.
"""
import json
import math
import sys
from collections import defaultdict

LEVELS = ['superEasy', 'easy', 'normal', 'tough', 'hard', 'extreme']
HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
# How far a duel bot may be moved, in settings: down to one below Super easy, up to Extreme at most.
LOW, HIGH = -1.0, 5.0


def opt(name, fallback=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else fallback


def logit(p):
    p = min(max(p, 1e-3), 1 - 1e-3)
    return math.log(p / (1 - p))


def load(spec):
    """One run: its log-odds by (setting, foe hero), the moves it was played with, the settings it counts at."""
    spec, _, only = spec.partition(':')
    path, _, played = spec.partition('@')
    kills = defaultdict(lambda: [0, 0])
    seeds = set()
    for line in open(path):
        r = json.loads(line)
        if r.get('level'):
            c = kills[(r['level'], r['b'])]
            c[0] += r['score'][0]
            c[1] += r['score'][1]
            seeds.add(r['seed'])
    lg = {k: logit(c[0] / max(1, c[0] + c[1])) for k, c in kills.items()}
    there = [l for l in LEVELS if all((l, h) in lg for h in HEROES)]
    return lg, (json.load(open(played)) if played else {}), [l for l in there if not only or l in only.split(',')], there, len(seeds)


def fall(lg, there, a, b, h):
    """How fast the stand-in's share falls from setting a to b against foe h, in this run: its own and all heroes'."""
    every = sum(lg[(a, x)] - lg[(b, x)] for x in HEROES) / len(HEROES)
    return max(0.08, 0.5 * every + 0.5 * max(0.0, lg[(a, h)] - lg[(b, h)]))


def main():
    flags = {'--damp', '--out', '--cap'}
    specs = [a for i, a in enumerate(sys.argv[1:], 1) if a not in flags and sys.argv[i - 1] not in flags]
    damp = float(opt('--damp', '0.9'))
    cap = float(opt('--cap', '1.5'))
    runs = [load(s) for s in specs]
    # Each hero's gap at each setting as if no move had been made, and how fast the share falls each way, every run.
    gaps = defaultdict(list)
    falls = defaultdict(list)
    for lg, played, counts, there, seeds in runs:
        for l in counts:
            p = LEVELS.index(l)
            up = LEVELS[p + 1] if p + 1 < len(LEVELS) and LEVELS[p + 1] in there else None
            down = LEVELS[p - 1] if p > 0 and LEVELS[p - 1] in there else None
            raw = {}
            for h in HEROES:
                f_up = fall(lg, there, l, up, h) if up else None
                f_down = fall(lg, there, down, l, h) if down else None
                if f_up:
                    falls[(l, h, 'up')].append((f_up, seeds))
                if f_down:
                    falls[(l, h, 'down')].append((f_down, seeds))
                move = played.get(h, {}).get(l, 0.0)
                f_move = (f_up if move > 0 else f_down) or f_up or f_down or 0.3
                raw[h] = lg[(l, h)] + f_move * move
            middle = sorted(raw.values())
            aim = (middle[3] + middle[4]) / 2 if l == 'extreme' else sum(middle) / len(middle)
            for h in HEROES:
                gaps[(l, h)].append((raw[h] - aim, seeds))
    out = {}
    levels = [l for l in LEVELS if all((l, h) in gaps for h in HEROES)]
    print('gap in log-odds (runs) -> move in settings')
    print(f"{'':10}" + ''.join(f'{h[:4]:>13}' for h in HEROES))
    for l in levels:
        cells = []
        for h in HEROES:
            # Each run counts by its number of seeds: each seed rolls each foe's forms once, and a foe's forms move its
            # toughness as much as its hero does, so seeds, not duels, are what a run's luck shrinks with.
            each = gaps[(l, h)]
            total = sum(w for _, w in each)
            g = sum(x * w for x, w in each) / total
            # Shrunk by how much of it could be luck: the runs' spread about it, over the root of their number.
            if len(each) > 1:
                var = sum(w * (x - g) ** 2 for x, w in each) / total * len(each) / (len(each) - 1)
                se2 = var * sum(w * w for _, w in each) / total ** 2
                g *= max(0.0, 1 - se2 / max(g * g, 1e-9))
            way = 'up' if g > 0 else 'down'
            fs = falls.get((l, h, way)) or falls.get((l, h, 'down' if way == 'up' else 'up')) or [(0.3, 1)]
            move = max(-cap, min(cap, damp * g / (sum(f * w for f, w in fs) / sum(w for _, w in fs))))
            place = LEVELS.index(l)
            move = max(LOW - place, min(HIGH - place, move))
            cells.append(f'{g:+.2f}({len(gaps[(l, h)])}){move:+.2f}')
            if abs(move) >= 0.05:
                out.setdefault(h, {})[l] = round(move, 2)
        print(f'{l:10}' + ''.join(f'{c:>13}' for c in cells))
    if opt('--out'):
        json.dump(out, open(opt('--out'), 'w'), indent=1)
    print(json.dumps(out))


if __name__ == '__main__':
    main()
