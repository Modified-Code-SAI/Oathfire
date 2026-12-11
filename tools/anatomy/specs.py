"""
What each body is reshaped to. Most of it is worked out from the body's own measurements against a few targets;
what the eye has to judge (how deep a chest, how far a head was thrust forward) is set by hand below.
"""
import numpy as np
from glb import Body

HEROES = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
BODIES = ['male', 'female']

# Targets, as shares of the body and in metres before the body is sized to its eye height again.
TARGET = {
    'male': dict(legs=0.58, neck=0.09, wrist=0.085),
    'female': dict(legs=0.60, neck=0.095, wrist=0.08),
}
SHIN = (0.90, 1.02)       # calf to thigh, kept within
FOREARM = (0.74, 0.90)    # forearm to upper arm, kept within
ARM_MOST = 1.3

# Judged by eye from the side and the front: chest and waist depth and width, how far the head is drawn back and the
# chest brought upright (degrees), the shoulders drawn in.
BY_EYE = {
    'warrior_male': dict(chestDepth=0.86, waistDepth=0.86, upright=5, headBack=0.03),
    'warrior_female': dict(chestDepth=0.9, waistDepth=0.88, upright=3, headBack=0.015),
    'templar_male': dict(chestDepth=0.9, waistDepth=0.92, upright=3, headBack=0.015),
    'pyromancer_male': dict(chestDepth=0.92, waistDepth=0.92, upright=5, headBack=0.03),
    'necromancer_male': dict(upright=2),
    'druid_male': dict(chestDepth=0.92, waistDepth=0.92, upright=3, headBack=0.015),
    'cleric_male': dict(chestDepth=0.94, waistDepth=0.94, upright=3, headBack=0.02),
    'shaman_male': dict(chestDepth=0.9, waistDepth=0.9, upright=5, headBack=0.025, shoulders=0.92, chestWidth=0.96),
}

def spec_for(hero, body, src):
    B = Body(src); h = B.head; t = TARGET[body]
    d = lambda a, b: float(np.linalg.norm(h[a] - h[b]))
    both = lambda a, b: (d(f'{a}_l', f'{b}_l') + d(f'{a}_r', f'{b}_r')) / 2
    s = dict(BY_EYE.get(f'{hero}_{body}', {}))
    s['legs'] = t['legs']
    s['shin'] = float(np.clip(both('calf', 'foot') / both('thigh', 'calf'), *SHIN))
    s['neckAdd'] = round(max(0.0, t['neck'] - d('neck_01', 'Head')), 4)
    s['wrist'] = t['wrist']
    s['forearm'] = float(np.clip(both('lowerarm', 'hand') / both('upperarm', 'lowerarm'), *FOREARM))
    return s
