"""
How far each shared clip stoops: the mean lean forward, in degrees, of the hips, the back, the neck and the head
against how the skeleton stands at rest. The numbers posture.ts and its test are written from.

usage: python3 pitch.py <plain anims.glb> [clip ...]     (the shared file unpacked with unpack.mjs; all clips if none named)
"""
import numpy as np, sys
from clips import Clips
C = Clips(sys.argv[1]); R = C.world()
def yxz(d):
    # d = Ry(yaw) Rx(pitch) Rz(roll); pitch + tips the top forward (+z)
    pitch = np.degrees(np.arcsin(np.clip(-d[1, 2], -1, 1))); yaw = np.degrees(np.arctan2(d[0, 2], d[2, 2])); roll = np.degrees(np.arctan2(d[1, 0], d[1, 1]))
    return pitch, yaw, roll
for clip in sys.argv[2:] or sorted(C.clips):
    dur = max(t[0].max() for t in C.clips[clip].values())
    rows = []
    for t in np.linspace(0, dur, 13)[:-1]:
        P = C.world(C.sample(clip, t))
        rows.append([yxz(P[b][:3, :3] @ R[b][:3, :3].T)[0] for b in ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head']] + [P['Head'][2, 3] - P['pelvis'][2, 3], P['foot_l'][0, 3] - P['foot_r'][0, 3]])
    rows = np.array(rows)
    print(f"{clip:12s} pitch mean pelvis {rows[:,0].mean():+5.1f} sp1 {rows[:,1].mean():+5.1f} sp2 {rows[:,2].mean():+5.1f} sp3 {rows[:,3].mean():+5.1f} (min {rows[:,3].min():+.0f} max {rows[:,3].max():+.0f}) neck {rows[:,4].mean():+5.1f} head {rows[:,5].mean():+5.1f} (min {rows[:,5].min():+.0f} max {rows[:,5].max():+.0f})  head ahead of hips {rows[:,6].mean():.2f} m  feet apart {rows[:,7].mean():.2f}")
