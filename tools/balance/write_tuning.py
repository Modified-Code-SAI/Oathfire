"""Writes a DUEL_TUNING given as JSON (as forms.py suggests it) into src/sim/data.ts, each table's entries by hero.

    python3 tools/balance/write_tuning.py tuning.json --forms forms.json

Only the object's entries are rewritten: its comments, and everything else in data.ts, stay as they are. Shares of 1
are left out, as anything not named plays at 1.
"""
import argparse
import json
import re

HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
SLOTS = ['primary', 'alt', 'q', 'f', 'ult']
# Names the rules give to damage or healing that are not a form's own name, and the form they come from.
EXTRA = {'cinderBurst': 'cinderBolt', 'sparkBurst': 'sparkFan', 'noonstarBurst': 'noonstar', 'bleed': 'barbedKnives',
         'venom': 'venomFan', 'hemlock': 'hemlockFlask', 'skyforkArc': 'skyfork', 'thrall': 'raiseThralls'}

ap = argparse.ArgumentParser()
ap.add_argument('tuning')
ap.add_argument('--forms', required=True)
ap.add_argument('--data', default='src/sim/data.ts')
args = ap.parse_args()
tuning = json.load(open(args.tuning))
forms = json.load(open(args.forms))
order = {}
for h in HEROES:
    for slot in SLOTS:
        for i, form in enumerate(forms[h][slot]):
            order[form] = (HEROES.index(h), SLOTS.index(slot), i, 0)
for name, form in EXTRA.items():
    order[name] = order[form][:3] + (1,)


def table(name, values, indent='    '):
    kept = {k: v for k, v in values.items() if round(v, 3) != 1}
    if not kept:
        return f'{indent}{name}: {{}} as Record<string, number>,'
    keys = sorted(kept, key=lambda k: order.get(k, (99, 0, 0, 0)) + (k,))
    out, hero = [f'{indent}{name}: {{'], None
    for k in keys:
        h = order.get(k, (99,))[0]
        if h != hero:
            hero = h
            out.append(f'{indent}  // {HEROES[h] if h < len(HEROES) else "others"}')
        out.append(f'{indent}  {k}: {kept[k]:g},')
    out.append(f'{indent}}} as Record<string, number>,')
    return '\n'.join(out)


src = open(args.data).read()
start = src.index('export const DUEL_TUNING = {')
end = src.index('\n};\n', start)
body = src[start:end]
health = ', '.join(f'{h}: {tuning["health"][h]:g}' for h in HEROES)
body = re.sub(r'  health: \{[^}]*\} as Record<HeroId, number>,', f'  health: {{ {health} }} as Record<HeroId, number>,', body)
for name in ('damage', 'heal', 'shield', 'cooldown', 'standing', 'effect'):
    body = re.sub(rf'    {name}: \{{[^}}]*\}} as Record<string, number>,|  {name}: \{{[^}}]*\}} as Record<string, number>,',
                  lambda _: table(name, tuning.get(name, {}), '  '), body, count=1)
open(args.data, 'w').write(src[:start] + body + src[end:])
