"""Reads the shared clips and poses a body's skeleton with one: world turns of each bone against its rest."""
import numpy as np, json
from glb import Glb, quat_mat, mat_quat

class Clips:
    def __init__(self, path):
        g = self.g = Glb(path); j = g.json
        self.names = [n.get('name', '') for n in j['nodes']]
        self.parents = g.parents()
        self.clips = {}
        for a in j['animations']:
            tr = {}
            for ch in a['channels']:
                s = a['samplers'][ch['sampler']]
                tr[(self.names[ch['target']['node']], ch['target']['path'])] = (g.accessor(s['input']).ravel(), g.accessor(s['output']), s.get('interpolation', 'LINEAR'))
            self.clips[a['name']] = tr
        self.rest = {self.names[i]: (np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float)) for i, n in enumerate(j['nodes'])}
        self.par = {self.names[c]: self.names[p] for c, p in self.parents.items()}

    def sample(self, clip, t):
        """Local rotation (quaternion) and translation by bone at time t."""
        out = {}
        for (bone, path), (times, vals, interp) in self.clips[clip].items():
            i = np.searchsorted(times, t, side='right') - 1; i = max(0, min(len(times) - 2, i)) if len(times) > 1 else 0
            if len(times) == 1: v = vals[0]
            else:
                u = (t - times[i]) / max(1e-9, times[i + 1] - times[i]); u = min(1, max(0, u))
                a, b = vals[i], vals[i + 1]
                if path == 'rotation':
                    if np.dot(a, b) < 0: b = -b
                    v = a * (1 - u) + b * u; v = v / np.linalg.norm(v)
                else: v = a * (1 - u) + b * u
            out[(bone, path)] = v
        return out

    def world(self, pose=None, order=None):
        """World matrices by bone for a pose (a dict from sample), rest where the pose says nothing."""
        W = {}
        def get(b):
            if b in W: return W[b]
            t, q = self.rest[b]
            if pose:
                q = pose.get((b, 'rotation'), q); t = pose.get((b, 'translation'), t)
            m = np.eye(4); m[:3, :3] = quat_mat(q); m[:3, 3] = t
            p = self.par.get(b)
            W[b] = (get(p) @ m) if p else m
            return W[b]
        for b in self.rest: get(b)
        return W

if __name__ == '__main__':
    import sys
    C = Clips()
    print({k: (round(float(max(t[0].max() for t in v.values())), 2), len(v)) for k, v in C.clips.items()})
    R = C.world()
    def turn(a, b):
        d = b[:3, :3] @ a[:3, :3].T
        ang = np.degrees(np.arccos(np.clip((np.trace(d) - 1) / 2, -1, 1)))
        # pitch forward about the side axis: where does the up axis go
        up = d @ np.array([0, 1, 0]); fwd = np.degrees(np.arctan2(up[2], up[1])); side = np.degrees(np.arctan2(up[0], up[1]))
        return ang, fwd, side
    for clip in sys.argv[1:] or ['idle']:
        for t in [0.0, 0.3]:
            P = C.world(C.sample(clip, t))
            print(clip, t, ' '.join(f"{b}:{turn(R[b], P[b])[1]:+.0f}/{turn(R[b], P[b])[2]:+.0f}" for b in ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'thigh_l', 'calf_l', 'thigh_r', 'calf_r']))
            print('   arms', ' '.join(f"{b}:{turn(R[b], P[b])[0]:.0f}" for b in ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r']),
                  'hand_l pos', P['hand_l'][:3, 3].round(2), 'hand_r', P['hand_r'][:3, 3].round(2), 'feet', P['foot_l'][:3, 3].round(2), P['foot_r'][:3, 3].round(2), 'pelvis', P['pelvis'][:3, 3].round(3), 'head', P['Head'][:3, 3].round(3), 'rest head', R['Head'][:3, 3].round(3), 'rest hand', R['hand_l'][:3,3].round(2))
