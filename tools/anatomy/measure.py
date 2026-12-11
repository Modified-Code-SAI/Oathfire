"""
The measures of every body: joint heights, widths and depths of chest and waist, limb lengths, the head's size.

usage: python3 measure.py <folder of plain files named <class>_<body>.glb>
"""
import sys, numpy as np
from glb import Body
heroes = ['warrior', 'templar', 'pyromancer', 'necromancer', 'rogue', 'druid', 'cleric', 'shaman']
print(f"{'body':20s} {'hip':>5s} {'thighY':>6s} {'knee':>5s} {'ankle':>5s} {'shldW':>5s} {'hipW':>5s} {'neckY':>5s} {'headY':>5s} {'headZ':>6s} {'sp3Z':>6s} {'arm':>5s} {'uarm':>5s} {'farm':>5s} {'thigh':>5s} {'calf':>5s} {'top':>5s} {'chestW':>6s} {'chestD':>6s} {'waistW':>6s} {'waistD':>6s} {'hdW':>5s} {'hdH':>5s} {'hdD':>5s}")
for h in heroes:
    for b in ['male', 'female']:
        B = Body(f'{sys.argv[1]}/{h}_{b}.glb'); H = B.head; m = B.meshes[0]
        P = m['pos']; jn = m['jnames']; ji = m['ji']; w = m['w']
        def wt(names):
            ids = [jn.index(n) for n in names]
            return sum((w[:, k] * np.isin(ji[:, k], ids)) for k in range(4))
        def band(y0, y1, names):
            sel = (P[:, 1] > y0) & (P[:, 1] < y1) & (wt(names) > 0.6)
            q = P[sel]
            if len(q) < 10: return (0, 0)
            return (np.percentile(q[:, 0], 98) - np.percentile(q[:, 0], 2), np.percentile(q[:, 2], 98) - np.percentile(q[:, 2], 2))
        torso = ['spine_01', 'spine_02', 'spine_03', 'pelvis']
        cy = H['spine_03'][1]; chest = band(cy - 0.1, cy + 0.02, torso)
        wy = H['spine_01'][1]; waist = band(wy - 0.03, wy + 0.07, torso)
        hd = P[wt(['Head']) > 0.8]
        hdW = np.percentile(hd[:, 0], 90) - np.percentile(hd[:, 0], 10); hdH = np.percentile(hd[:, 1], 97) - np.percentile(hd[:, 1], 3); hdD = np.percentile(hd[:, 2], 95) - np.percentile(hd[:, 2], 5)
        d = lambda a, c: np.linalg.norm(H[a] - H[c])
        print(f"{h + '_' + b:20s} {H['pelvis'][1]:5.3f} {H['thigh_l'][1]:6.3f} {H['calf_l'][1]:5.3f} {H['foot_l'][1]:5.3f} {2 * abs(H['upperarm_l'][0]):5.3f} {2 * abs(H['thigh_l'][0]):5.3f} {H['neck_01'][1]:5.3f} {H['Head'][1]:5.3f} {H['Head'][2]:6.3f} {H['spine_03'][2]:6.3f} {d('upperarm_l', 'hand_l'):5.3f} {d('upperarm_l', 'lowerarm_l'):5.3f} {d('lowerarm_l', 'hand_l'):5.3f} {d('thigh_l', 'calf_l'):5.3f} {d('calf_l', 'foot_l'):5.3f} {P[:, 1].max():5.3f} {chest[0]:6.3f} {chest[1]:6.3f} {waist[0]:6.3f} {waist[1]:6.3f} {hdW:5.3f} {hdH:5.3f} {hdD:5.3f}")
