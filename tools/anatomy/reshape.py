"""
Reshapes a hero's body: moves the joints of the shared skeleton and carries the skin with them, so that the
proportions of the body change while every bone keeps the rest direction the shared clips need.

Each bone is given a stretch about its own joint (along the bone and across it, or along the world's lines), a turn
that is handed on to the bones it carries, and a shift. The joints are worked out anew from the hips outward, and
every point of the skin is carried by the bones it is bound to, as it would be by a pose, only that the result is
written back as the body's new resting shape. Cloth that hangs from the trunk below the hips is drawn down with the
legs. The feet are put back on the ground and the whole body is sized so that the eyes are at 1.62 m again.

usage: python3 reshape.py in.glb out.glb '<json spec>'      (plain .glb in and out: unpack.mjs before, pack.mjs after)
The spec's words are read in `plan`; all.py makes one for every body from specs.py.
"""
import json, struct, sys
import numpy as np
from glb import Body, Glb, CT, NC, skin_points

TORSO = ['root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head']
ORDER = ['root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
         'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
         'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']
EYE = 1.62

def rot_x(deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])

def rot_z(deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def along(axis, f, girth=1.0):
    """Stretch by f along a line, and by girth across it."""
    a = axis / np.linalg.norm(axis)
    return girth * np.eye(3) + (f - girth) * np.outer(a, a)

class Edit:
    """What is done to each bone: a stretch about its head (world axes), a turn (world axes, handed on to its children), a shift."""
    def __init__(self, body):
        self.body = body
        self.D = {b: np.eye(3) for b in ORDER}
        self.R = {b: np.eye(3) for b in ORDER}
        self.off = {b: np.zeros(3) for b in ORDER}
        self.drop = 1.0     # what hangs from the trunk below the hips is stretched by this, as the legs are
        self.hipY = body.head['thigh_l'][1]

    def solve(self):
        h = self.body.head; par = self.body.bparent
        self.h2 = {}; self.Rw = {}
        for b in ORDER:
            p = par[b]
            if p is None:
                self.h2[b] = h[b].copy(); self.Rw[b] = self.R[b].copy(); continue
            self.h2[b] = self.h2[p] + self.Rw[p] @ (self.D[p] @ (h[b] - h[p]) + self.off[b])
            self.Rw[b] = self.Rw[p] @ self.R[b]
        return self

    def point(self, bone, x):
        return self.h2[bone] + self.Rw[bone] @ self.D[bone] @ (np.asarray(x, float) - self.body.head[bone])

    def skin(self, mesh):
        h = self.body.head; P = mesh['pos']; N = mesh['nor']; ji = mesh['ji']; w = mesh['w']; names = mesh['jnames']
        out = np.zeros_like(P); lin = np.zeros((len(P), 3, 3))
        below = np.minimum(P[:, 1] - self.hipY, 0.0)
        for bi, b in enumerate(names):
            share = sum(w[:, k] * (ji[:, k] == bi) for k in range(ji.shape[1]))
            sel = share > 0
            if not sel.any(): continue
            x = P[sel] - h[b]
            M = self.Rw[b] @ self.D[b]
            Ms = np.broadcast_to(M, (sel.sum(), 3, 3)).copy()
            if b in TORSO and self.drop != 1.0:
                x = x.copy(); x[:, 1] += (self.drop - 1.0) * below[sel]
                stretch = np.where(below[sel] < 0, self.drop, 1.0)
                Ms[:, :, 1] = Ms[:, :, 1] * stretch[:, None]
            out[sel] += share[sel, None] * (self.h2[b] + x @ M.T)
            lin[sel] += share[sel, None, None] * Ms
        nor = np.einsum('nij,nj->ni', np.linalg.inv(lin).transpose(0, 2, 1), N)
        nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
        return out, nor

def plan(body, spec):
    """Turns a spec (what the body should measure) into an Edit."""
    h = body.head; e = Edit(body)
    g = lambda k, d: spec.get(k, d)
    # Trunk: depth and width of the chest and the waist; the shoulders drawn in.
    cw, cd = g('chestWidth', 1), g('chestDepth', 1); ww, wd = g('waistWidth', 1), g('waistDepth', 1)
    trunk = g('trunk', 1)           # length of the trunk, hips to the base of the neck
    for b, (sx, sz) in {'pelvis': (ww, wd), 'spine_01': (ww, wd), 'spine_02': ((cw + ww) / 2, (cd + wd) / 2), 'spine_03': (cw, cd)}.items():
        e.D[b] = np.diag([sx, trunk if b != 'pelvis' else 1.0, sz])
    sh = g('shoulders', 1)
    reach = {s: abs(h[f'upperarm_{s}'][0] - h[f'clavicle_{s}'][0]) for s in 'lr'}
    for s in 'lr':
        # The shoulders drawn in, and the two made alike: each collar bone reaches as far out as the other.
        e.D[f'clavicle_{s}'] = np.diag([sh * (reach['l'] + reach['r']) / 2 / reach[s], 1, cd])
        # The arms: upper arm and forearm lengths and girth.
        ua = h[f'lowerarm_{s}'] - h[f'upperarm_{s}']; fa = h[f'hand_{s}'] - h[f'lowerarm_{s}']
        e.D[f'upperarm_{s}'] = along(ua, g('upperArm', 1), g('armGirth', 1))
        e.D[f'lowerarm_{s}'] = along(fa, g('foreArm', 1), g('armGirth', 1))
        e.D[f'hand_{s}'] = np.eye(3) * g('hands', 1)
        e.off[f'clavicle_{s}'] = np.array([0, g('shoulderDrop', 0) * -1, 0])
    # Posture: the chest brought back upright, the neck and head keeping (or lifting) their own line.
    up = g('upright', 0)
    e.R['spine_02'] = rot_x(-up / 2); e.R['spine_03'] = rot_x(-up / 2)
    for s in 'lr': e.R[f'clavicle_{s}'] = rot_x(up)
    e.R['neck_01'] = rot_x(up * (1 - g('headWith', 0)) - g('chinUp', 0) / 2); e.R['Head'] = rot_x(-g('chinUp', 0) / 2)
    # Neck and head.
    e.off['neck_01'] = np.array([0, g('neckBase', 0), -g('headBack', 0) / 2])
    e.off['Head'] = np.array([0, g('neckAdd', 0), -g('headBack', 0) / 2])
    e.D['Head'] = np.eye(3) * g('head', 1); e.D['neck_01'] = np.diag([g('neckGirth', 1), 1, g('neckGirth', 1)])
    # Legs: first without, to see how high the eyes come over the hips; then long enough for the share asked for.
    feet = g('feet', 1)
    for s in 'lr':
        e.D[f'foot_{s}'] = np.diag([feet, 1, feet]); e.D[f'ball_{s}'] = np.diag([feet, 1, feet])
    e.solve()
    eye = np.array([0.0, EYE, h['Head'][2] + 0.08])
    upper = e.point('Head', eye)[1] - e.h2['thigh_l'][1]
    ankle = h['foot_l'][1]; leg = h['thigh_l'][1] - ankle
    want = g('legs', None)
    f = 1.0
    if want:
        hip = want * (upper + ankle) / (1 - want) + 0  # hip / (hip + upper) = want, hip measured from the ground
        hip = (want * upper) / (1 - want)
        f = max(1.0, (hip - ankle) / leg)
    # Both sides are made alike: each part of a leg comes to the same length on the left and on the right.
    seg = lambda a, b, s: float(np.linalg.norm(h[f'{b}_{s}'] - h[f'{a}_{s}']))
    thigh = (seg('thigh', 'calf', 'l') + seg('thigh', 'calf', 'r')) / 2; calf = (seg('calf', 'foot', 'l') + seg('calf', 'foot', 'r')) / 2
    shin = g('shin', None)
    ratio = calf / thigh if shin is None else shin
    ft = f * (thigh + calf) / (thigh * (1 + ratio)); fc = ft * ratio * thigh / calf
    lg = g('legGirth', 1)
    for s in 'lr':
        e.D[f'thigh_{s}'] = along(h[f'calf_{s}'] - h[f'thigh_{s}'], ft * thigh / seg('thigh', 'calf', s), g('thighGirth', lg))
        e.D[f'calf_{s}'] = along(h[f'foot_{s}'] - h[f'calf_{s}'], fc * calf / seg('calf', 'foot', s), g('calfGirth', lg))
        e.off[f'thigh_{s}'] = np.array([(1 if s == 'l' else -1) * g('hipsOut', 0), 0, 0])
    e.drop = f
    e.solve()
    e.legs = (f, ft, fc)
    # Arms: long enough that the wrist of a hanging arm comes `wrist` metres below the hip joint, at the body's final size.
    wrist = g('wrist', None)
    if wrist is not None:
        lift = h['foot_l'][1] - e.h2['foot_l'][1]
        size = EYE / (e.point('Head', eye)[1] + lift)
        upper = (seg('upperarm', 'lowerarm', 'l') + seg('upperarm', 'lowerarm', 'r')) / 2; fore = (seg('lowerarm', 'hand', 'l') + seg('lowerarm', 'hand', 'r')) / 2
        want = (e.h2['upperarm_l'][1] - e.h2['thigh_l'][1]) + wrist / size
        fa = float(np.clip(want / (upper + fore), 1.0 / size * 0.98, g('armMost', 1.3)))
        ratio = g('forearm', fore / upper)
        fu = fa * (upper + fore) / (upper * (1 + ratio)); ff = fu * ratio * upper / fore
        for s in 'lr':
            e.D[f'upperarm_{s}'] = along(h[f'lowerarm_{s}'] - h[f'upperarm_{s}'], fu * upper / seg('upperarm', 'lowerarm', s), g('armGirth', 1))
            e.D[f'lowerarm_{s}'] = along(h[f'hand_{s}'] - h[f'lowerarm_{s}'], ff * fore / seg('lowerarm', 'hand', s), g('armGirth', 1))
        e.solve(); e.arms = (fa, fu, ff)
    return e, eye

def reshape(src, dst, spec):
    body = Body(src)
    if any((n.get('extras') or {}).get('reshaped') for n in body.glb.json['nodes']):
        raise SystemExit(f'{src} has been reshaped already: start from the body as it was made')
    e, eye = plan(body, spec)
    h = body.head
    # Feet back on the ground, then the whole body sized so the eyes are where they were.
    skinned = [e.skin(m) for m in body.meshes]
    lift = body.meshes[0]['pos'][:, 1].min() - skinned[0][0][:, 1].min()
    eye2 = e.point('Head', eye)[1] + lift
    size = EYE / eye2 if spec.get('keepEyes', True) else 1.0
    place = lambda p: (p + np.array([0, lift, 0])) * size
    heads = {b: place(e.h2[b]) for b in ORDER}
    g = body.glb; j = g.json
    arrays = {}                                         # accessor index -> new array
    for m, (pos, nor) in zip(body.meshes, skinned):
        pos = place(pos)
        at = m['prim']['attributes']
        arrays[at['POSITION']] = pos.astype(np.float32); arrays[at['NORMAL']] = nor.astype(np.float32)
        m['new'] = pos
        # New bind: each joint where it now stands, turned as it always was.
        inv = []
        for n, name in zip(m['joints'], m['jnames']):
            W = np.eye(4); W[:3, :3] = m['world'][m['jnames'].index(name)][:3, :3]; W[:3, 3] = heads[name]
            inv.append(np.linalg.inv(W).T.ravel())
        arrays[j['skins'][m['skin']]['inverseBindMatrices']] = np.array(inv, dtype=np.float32)
    # Joints' own places, in their parents' frames.
    m0 = body.meshes[0]
    for n, name in zip(m0['joints'], m0['jnames']):
        p = body.bparent[name]
        node = j['nodes'][n]
        if p is None:
            pw = g.world(body.parents[n], body.parents) if n in body.parents else np.eye(4)
            node['translation'] = (np.linalg.inv(pw) @ np.append(heads[name], 1))[:3].tolist()
        else:
            Rp = body.bone[p][:3, :3]
            node['translation'] = (Rp.T @ (heads[name] - heads[p])).tolist()
    # What hangs on the hands keeps its place in the hand, at the body's new size.
    for node in j['nodes']:
        if node.get('name', '').endswith('_attach') and 'translation' in node:
            node['translation'] = (np.array(node['translation']) * size * spec.get('hands', 1)).tolist()
    for node in j['nodes']:
        ex = node.get('extras')
        if ex and 'hip_height' in ex:
            ex['reshaped'] = 1
            ex['hip_height'] = round(float(heads['pelvis'][1]), 4); ex['height'] = round(float(max(m['new'][:, 1].max() for m in body.meshes)), 4)
    write(g, arrays, dst)
    report = dict(size=round(size, 4), legs=[round(x, 3) for x in e.legs], arms=[round(x, 3) for x in getattr(e, 'arms', (1, 1, 1))], hip=round(float(heads['pelvis'][1]), 3), hipJoint=round(float(heads['thigh_l'][1]), 3),
                  neck=round(float(np.linalg.norm(heads['Head'] - heads['neck_01'])), 3), shoulders=round(float(2 * abs(heads['upperarm_l'][0])), 3),
                  arm=round(float(np.linalg.norm(heads['lowerarm_l'] - heads['upperarm_l']) + np.linalg.norm(heads['hand_l'] - heads['lowerarm_l'])), 3),
                  wrist=round(float(heads['upperarm_l'][1] - np.linalg.norm(heads['lowerarm_l'] - heads['upperarm_l']) - np.linalg.norm(heads['hand_l'] - heads['lowerarm_l'])), 3),
                  thigh=round(float(np.linalg.norm(heads['calf_l'] - heads['thigh_l'])), 3), calf=round(float(np.linalg.norm(heads['foot_l'] - heads['calf_l'])), 3),
                  top=round(float(body.meshes[0]['new'][:, 1].max()), 3))
    return report

def write(g, arrays, dst):
    """Writes the file again with some accessors' contents replaced, everything laid out afresh."""
    j = json.loads(json.dumps(g.json)); out = bytearray(); views = []
    def add(data, target=None):
        while len(out) % 4: out.append(0)
        v = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(data)}
        if target: v['target'] = target
        out.extend(data); views.append(v); return len(views) - 1
    index_acc = {p['indices'] for mesh in j['meshes'] for p in mesh['primitives'] if 'indices' in p}
    vertex_acc = {a for mesh in j['meshes'] for p in mesh['primitives'] for a in p['attributes'].values()}
    for i, a in enumerate(j['accessors']):
        arr = arrays[i] if i in arrays else g.accessor(i)
        if arr.dtype.kind == 'f':
            arr = arr.astype(np.float32); a['componentType'] = 5126; a.pop('normalized', None)
        a['bufferView'] = add(arr.tobytes(), 34963 if i in index_acc else 34962 if i in vertex_acc else None); a.pop('byteOffset', None)
        if a['type'] == 'VEC3' and i in arrays and 'min' in a:
            a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    for img in j.get('images', []):
        if 'bufferView' in img:
            data, _ = g.view(img['bufferView']); img['bufferView'] = add(data)
    j['bufferViews'] = views; j['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    while len(out) % 4: out.append(0)
    with open(dst, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(out)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(out), 0x004E4942)); f.write(bytes(out))

if __name__ == '__main__':
    src, dst, spec = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
    print(json.dumps(reshape(src, dst, spec)))
