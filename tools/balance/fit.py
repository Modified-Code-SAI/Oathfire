"""Fits one strength to each hero from duels.ts's lines, so a whole table of matchups reads as one number a hero.

    python3 tools/balance/fit.py duels.jsonl [more.jsonl ...]

Each defeat in a duel is taken as a coin tossed between the two heroes, weighted by their strengths (a Bradley-Terry
fit on the defeats each scored against the other). A hero's strength is in log-odds about the average hero: +0.4
means it takes a life from an average hero about 60% of the time. Because how long a hero lasts scales the odds of
each life, the share of its health that would bring it back to even is about exp(-strength); a damped step towards
that is printed as a hint, not a rule.
"""
import json
import math
import sys
from collections import defaultdict

HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']

rows = [json.loads(line) for f in sys.argv[1:] for line in open(f) if line.strip()]
by_skill = defaultdict(list)
for r in rows:
    by_skill[r['skill']].append(r)

for skill, duels in sorted(by_skill.items()):
    k = defaultdict(float)
    for d in duels:
        if d['a'] == d['b']:
            continue
        k[(d['a'], d['b'])] += d['score'][0]
        k[(d['b'], d['a'])] += d['score'][1]
    present = [h for h in HEROES if any(k[(h, o)] for o in HEROES)]
    s = {h: 0.0 for h in present}
    for _ in range(500):
        # Minorisation-maximisation steps for Bradley-Terry, with strengths kept as exp(s).
        p = {h: math.exp(s[h]) for h in present}
        new = {}
        for h in present:
            won = sum(k[(h, o)] for o in present if o != h)
            denom = sum((k[(h, o)] + k[(o, h)]) / (p[h] + p[o]) for o in present if o != h)
            new[h] = math.log(won / denom) if won > 0 and denom > 0 else s[h]
        mean = sum(new.values()) / len(new)
        s = {h: v - mean for h, v in new.items()}
    print(f'\n=== skill {skill} ===')
    for h in sorted(present, key=lambda h: -s[h]):
        print(f'{h:>12}  strength {s[h]:+.2f}   life won vs average {100 / (1 + math.exp(-s[h])):5.1f}%   health share hint x{math.exp(-0.8 * s[h]):.2f}')
