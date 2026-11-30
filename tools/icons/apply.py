# Applies changed subjects or palettes to icons.json and sets aside pictures painted from the old wording.
# usage: python -I apply.py <overrides.json>     (a list of {name, subject?, pal?})
import json
import os
import shutil
import sys

here = os.path.dirname(os.path.abspath(__file__))
path = os.path.join(here, 'icons.json')
items = json.load(open(path, encoding='ascii'))
changes = json.load(open(sys.argv[1], encoding='ascii'))
old = os.path.join(here, 'raw', 'old')
os.makedirs(old, exist_ok=True)
stamp = os.path.splitext(os.path.basename(sys.argv[1]))[0]
for change in changes:
    item = next(i for i in items if i['name'] == change['name'])
    item.update({k: v for k, v in change.items() if k != 'name'})
    for name in os.listdir(os.path.join(here, 'raw')):
        if name.startswith(change['name'] + '_s') and name.endswith('.png'):
            shutil.move(os.path.join(here, 'raw', name), os.path.join(old, name[:-4] + '_' + stamp + '.png'))
with open(path, 'w', encoding='ascii') as f:
    f.write('[\n' + ',\n'.join(' ' + json.dumps(i) for i in items) + '\n]\n')
print('changed', [c['name'] for c in changes])
