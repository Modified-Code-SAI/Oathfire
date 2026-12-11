# Puts a new picture in place of one of a glb's pictures, keeping every other byte of the file as it was: the
# meshes, the skeleton and its quantization are not touched (running the file through gltfpack again would bake
# the quantization into the inverse bind matrices). Knows the meshopt extension's own offsets into the buffer.
#
# usage: python3 swap.py <in.glb> <picture index> <new.png> <out.glb> [webp quality, 85] [note]
# The heroes' pictures are WebP at about quality 85: the same size as before.
# A note says on the file what was done to the picture (the file's `asset.extras.repainted`; tools/anatomy/backs.py).
import sys, json, struct, io
from PIL import Image
src, index, png, out = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
q = int(sys.argv[5]) if len(sys.argv) > 5 else 85
note = sys.argv[6] if len(sys.argv) > 6 else None
b = open(src, 'rb').read()
assert b[:4] == b'glTF'
jl = struct.unpack('<I', b[12:16])[0]; js = json.loads(b[20:20 + jl]); off = 20 + jl
bl, kind = struct.unpack('<II', b[off:off + 8]); assert kind == 0x004E4942
bin_ = b[off + 8:off + 8 + bl]
img = js['images'][index]
bv = js['bufferViews'][img['bufferView']]
assert bv['buffer'] == 0
start = bv.get('byteOffset', 0); end = start + bv['byteLength']
# Every span of the glb's own buffer: the plain views on it and the compressed data meshopt keeps there.
spans = []
for v in js['bufferViews']:
    if v['buffer'] == 0 and v is not bv: spans.append(v)
    m = v.get('extensions', {}).get('EXT_meshopt_compression')
    if m and m['buffer'] == 0: spans.append(m)
after = [s.get('byteOffset', 0) for s in spans if s.get('byteOffset', 0) >= end]
next_start = min(after) if after else len(bin_)
buf = io.BytesIO()
fmt = {'image/webp': 'WEBP', 'image/png': 'PNG', 'image/jpeg': 'JPEG'}[img['mimeType']]
Image.open(png).convert('RGB').save(buf, fmt, **({'quality': q, 'method': 6} if fmt != 'PNG' else {}))
new = buf.getvalue()
new_padded = new + b'\0' * ((-len(new)) % 8)
shift = (start + len(new_padded)) - next_start
for s in spans:
    if s.get('byteOffset', 0) >= end: s['byteOffset'] = s.get('byteOffset', 0) + shift
bv['byteLength'] = len(new)
body = bin_[:start] + new_padded + bin_[next_start:]
body += b'\0' * ((-len(body)) % 4)
js['buffers'][0]['byteLength'] = len(body)
if note: js['asset'].setdefault('extras', {})['repainted'] = note
j = json.dumps(js, separators=(',', ':')).encode()
j += b' ' * ((-len(j)) % 4)
outb = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(j) + 8 + len(body)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(body), 0x004E4942) + body
open(out, 'wb').write(outb)
print('image', end - start, '->', len(new), 'shift', shift, 'file', len(b), '->', len(outb))
