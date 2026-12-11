"""
Reshapes every hero body (or those named) and puts them in the game's assets.

usage: python3 tools/anatomy/all.py <work folder> [class_body ...]        (from the top of the repository)

The work folder must hold a `node_modules` with `@gltf-transform/core`, `@gltf-transform/extensions`,
`@gltf-transform/functions` and `meshoptimizer` (npm install them there). Python needs numpy.

The bodies are always reshaped from the files as they were made, never from files already reshaped: reshaping
twice would stretch a body twice. So the files are taken from the last commit that holds them as made (FROM, below).
A body made anew goes in the work folder's `made/` as <class>_<body>.glb, where it is used in place of that commit's.
"""
import json, os, shutil, subprocess, sys
from specs import HEROES, BODIES, spec_for
from reshape import reshape

FROM = os.environ.get('FROM', 'a956b21')
HERE = os.path.dirname(os.path.abspath(__file__))
work = os.path.abspath(sys.argv[1]); only = sys.argv[2:]
if not os.path.isdir(f'{work}/node_modules/@gltf-transform'):
    raise SystemExit(f'install the packages first: (cd {work} && npm install @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer)')
for d in ('made', 'plain', 'out'): os.makedirs(f'{work}/{d}', exist_ok=True)
for f in ('unpack.mjs', 'pack.mjs'): shutil.copy(f'{HERE}/{f}', f'{work}/{f}')
rows = {}
for h in HEROES:
    for b in BODIES:
        n = f'{h}_{b}'
        if only and n not in only: continue
        made = f'{work}/made/{n}.glb'
        if not os.path.exists(made):
            with open(made, 'wb') as f: f.write(subprocess.run(['git', 'show', f'{FROM}:public/assets/heroes/{h}/{b}.glb'], check=True, capture_output=True).stdout)
        subprocess.run(['node', f'{work}/unpack.mjs', made, f'{work}/plain/{n}.glb'], check=True, stdout=subprocess.DEVNULL)
        spec = spec_for(h, b, f'{work}/plain/{n}.glb')
        rep = reshape(f'{work}/plain/{n}.glb', f'{work}/out/{n}.glb', spec)
        subprocess.run(['node', f'{work}/pack.mjs', f'{work}/out/{n}.glb', f'public/assets/heroes/{h}/{b}.glb'], check=True, stdout=subprocess.DEVNULL)
        rows[n] = dict(spec=spec, report=rep)
        print(n, json.dumps({k: (round(v, 3) if isinstance(v, float) else v) for k, v in spec.items()}), '\n   ', json.dumps(rep), flush=True)
json.dump(rows, open(f'{work}/report.json', 'w'), indent=1)
