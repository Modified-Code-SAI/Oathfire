"""Plain .glb reading and writing for the body tools: accessors as numpy arrays, nodes, skins. No compression."""
import json, struct
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

class Glb:
    def __init__(self, path):
        with open(path, 'rb') as f:
            magic, version, length = struct.unpack('<4sII', f.read(12))
            assert magic == b'glTF'
            n, kind = struct.unpack('<II', f.read(8)); self.json = json.loads(f.read(n))
            n, kind = struct.unpack('<II', f.read(8)); self.bin = f.read(n)

    def view(self, i):
        bv = self.json['bufferViews'][i]
        off = bv.get('byteOffset', 0)
        return self.bin[off:off + bv['byteLength']], bv.get('byteStride')

    def accessor(self, i):
        a = self.json['accessors'][i]
        data, stride = self.view(a['bufferView'])
        dt = np.dtype(CT[a['componentType']]); nc = NC[a['type']]
        off = a.get('byteOffset', 0); size = dt.itemsize * nc
        if stride and stride != size:
            raw = np.frombuffer(data, dtype=np.uint8, count=stride * (a['count'] - 1) + size, offset=off)
            idx = (np.arange(a['count'])[:, None] * stride + np.arange(size)[None, :]).ravel()
            arr = raw[idx].view(dt).reshape(a['count'], nc)
        else:
            arr = np.frombuffer(data, dtype=dt, count=a['count'] * nc, offset=off).reshape(a['count'], nc)
        arr = arr.astype(np.float64) if dt.kind == 'f' else arr.copy()
        if a.get('normalized'):
            arr = arr.astype(np.float64) / (np.iinfo(dt).max)
        return arr

    def local(self, n):
        node = self.json['nodes'][n]
        if 'matrix' in node: return np.array(node['matrix'], dtype=np.float64).reshape(4, 4).T
        m = np.eye(4)
        q = node.get('rotation', [0, 0, 0, 1]); m[:3, :3] = quat_mat(q) * np.array(node.get('scale', [1, 1, 1]))[None, :]
        m[:3, 3] = node.get('translation', [0, 0, 0])
        return m

    def parents(self):
        p = {}
        for i, node in enumerate(self.json['nodes']):
            for c in node.get('children', []): p[c] = i
        return p

    def world(self, n, parents=None):
        parents = parents or self.parents()
        m = self.local(n)
        while n in parents:
            n = parents[n]; m = self.local(n) @ m
        return m

def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])

def mat_quat(m):
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2; return [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, 0.25 * s]
    i = int(np.argmax(np.diag(m)))
    if i == 0:
        s = np.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]) * 2; return [0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s, (m[2, 1] - m[1, 2]) / s]
    if i == 1:
        s = np.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]) * 2; return [(m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s, (m[0, 2] - m[2, 0]) / s]
    s = np.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]) * 2; return [(m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s, (m[1, 0] - m[0, 1]) / s]

class Body:
    """A hero file's skeleton and its skinned meshes, in world space as it stands at rest."""
    def __init__(self, path):
        g = self.glb = Glb(path); j = g.json
        self.parents = g.parents()
        self.names = [n.get('name', '') for n in j['nodes']]
        self.meshes = []
        for ni, node in enumerate(j['nodes']):
            if 'mesh' not in node or 'skin' not in node: continue
            skin = j['skins'][node['skin']]
            joints = skin['joints']
            ibm = g.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
            world = np.stack([g.world(n, self.parents) for n in joints])
            prim = j['meshes'][node['mesh']]['primitives'][0]
            at = prim['attributes']
            pos = g.accessor(at['POSITION']); nor = g.accessor(at['NORMAL']); uv = g.accessor(at['TEXCOORD_0'])
            ji = g.accessor(at['JOINTS_0']).astype(np.int64); w = g.accessor(at['WEIGHTS_0']).astype(np.float64)
            w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
            idx = g.accessor(prim['indices']).ravel().astype(np.int64)
            skinm = world @ ibm                       # per joint: mesh space -> world at rest
            wp = skin_points(pos, skinm, ji, w); wn = skin_normals(nor, skinm, ji, w)
            self.meshes.append(dict(node=ni, name=node.get('name'), joints=joints, jnames=[self.names[n] for n in joints], world=world,
                                    pos=wp, nor=wn, uv=uv, ji=ji, w=w, idx=idx, prim=prim, skin=node['skin']))
        m = self.meshes[0]
        self.bone = {n: m['world'][i] for i, n in enumerate(m['jnames'])}
        self.head = {n: self.bone[n][:3, 3].copy() for n in self.bone}
        self.bparent = {}
        for i, n in enumerate(m['joints']):
            p = self.parents.get(n)
            self.bparent[self.names[n]] = self.names[p] if p in m['joints'] else None

def skin_points(pos, mats, ji, w):
    p = np.concatenate([pos, np.ones((len(pos), 1))], 1)
    out = np.zeros((len(pos), 3))
    for k in range(ji.shape[1]):
        out += w[:, k:k + 1] * np.einsum('nij,nj->ni', mats[ji[:, k]], p)[:, :3]
    return out

def skin_normals(nor, mats, ji, w):
    out = np.zeros((len(nor), 3))
    it = np.linalg.inv(mats[:, :3, :3]).transpose(0, 2, 1)
    for k in range(ji.shape[1]):
        out += w[:, k:k + 1] * np.einsum('nij,nj->ni', it[ji[:, k]], nor)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)

def note_of(path):
    """What a hero file says was done to its picture since it was made (backs.py), or None."""
    with open(path, 'rb') as f:
        f.seek(12); n = struct.unpack('<I', f.read(4))[0]; f.seek(20)
        return (json.loads(f.read(n)).get('asset', {}).get('extras') or {}).get('repainted')
