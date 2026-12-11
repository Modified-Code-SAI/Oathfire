"""
Paints the backs and sides of the hero bodies with the detail their fronts have.

usage: python3 tools/anatomy/backs.py <work folder> [class_body ...]        (from the top of the repository)

Each body was made from one painting of its front, so its maker had to guess everything the painting does not show,
and it guessed plain colour: a back was a smooth grey shell or a black shape, two to five times plainer than the
front by the measure `plainness` below. Here each body is drawn flat-lit from behind, from above and behind, from the
two back quarters and from the two sides. An open painting model run on this machine (paint.py) paints detail over
each drawing, held to the body's own shape by a depth guide and to its own colours by starting from what is there and
by the words in LOOKS. Each painted drawing is then laid back on the body's picture: on the dots it sees squarely,
that the front painting does not cover, and that no earlier drawing has painted. A later drawing is made of the body
as the earlier ones left it, so it carries their work on round the body. The front stays as it was painted, and so
does the face, well round to the ears.

The model paints a little duller than it is given (a sixth of the colour's strength lost on average, on some bodies
half of it on the strongest reds and greens). So at the end `own_colours` gives each painted part its own colouring back: the
paint's colouring averaged over a few centimetres of the body is moved to what was there before, and the detail finer
than that stays the paint's. Where the paint made a different colour of a part (steel where the maker had guessed
pale blue) it is left as painted.

The work folder is the one all.py uses (its `node_modules` with gltf-transform and meshoptimizer, to read the packed files). Python needs numpy,
scipy and pillow, and for the painting torch, diffusers, transformers and peft; the models (about 3 GB) are fetched
on the first run, see paint.py. A body takes about five minutes on four processor cores.

A body already painted is passed over: painting over paint would drift further from the body's own colours each
time. To paint one again, put back its file from before (git) first. all.py keeps a painted picture when it reshapes.
"""
import io, os, shutil, subprocess, sys, time
import numpy as np
from PIL import Image
from scipy import ndimage
import glb as G

HERE = os.path.dirname(os.path.abspath(__file__))
NOTE = 'backs and sides painted'

# What each body wears, seen from behind: the words the painting model is given. Plain descriptions of what the front
# painting shows; no names of games, studios or artists.
LOOKS = {
    'warrior_male': ('a burly fantasy warrior', 'horned iron helmet, battered dark red plate armour with dark iron trim, riveted dark red back plate, layered red shoulder plates, leather belt, tattered dark red cloth skirt over black trousers, worn grey iron leg plates and boots'),
    'warrior_female': ('a fantasy warrior woman', 'horned iron helmet, long dark red hair, spiked dark red plate armour with dark iron trim, leather straps, layered dark red armoured skirt, iron leg plates, dark red boots'),
    'templar_male': ('a fantasy holy knight', 'winged golden helmet, ornate golden plate armour with engraved golden back plate, large golden shoulder plates, dark blue cloth under the armour, golden scale tassets, pale silver leg plates, golden boots'),
    'templar_female': ('a fantasy holy knight woman', 'short blonde hair, polished silver plate armour with gold trim, golden shoulder plates, dark brown cloth under the armour, golden scale skirt, silver leg plates with gold bands'),
    'cleric_male': ('an old fantasy cleric', 'long white hair falling over polished silver steel plate armour, engraved silver back plate, layered silver shoulder plates, teal cloth tabard, leather belt with pouches, silver steel leg plates'),
    'cleric_female': ('a fantasy cleric woman', 'long white hair, silver filigree armour, long flowing teal cloak with folds and a silver embroidered hem, teal sleeves, silver boots'),
    'druid_male': ('a muscular fantasy druid', 'large antlers, wild dark hair, mantle of green leaves and moss over the shoulders, bare muscular tanned back, fur belt, skirt of leaves and hide, fur boots wrapped with vines'),
    'druid_female': ('a fantasy druid woman', 'pale green antlers, very long dark green hair falling down the back, top of leaves and hide, skirt of leaves and moss, bare tanned skin, leather boots with straps'),
    'pyromancer_male': ('a stocky fantasy fire mage', 'short red hair, dark blue-grey padded coat, copper and orange shoulder plates, round bronze back plate, leather belt with pouches, layered red-brown leather tassets, grey cloth tabard, bronze-banded leg armour and brown boots'),
    'pyromancer_female': ('a fantasy fire mage woman', 'long wavy red hair, orange shoulder plates, fitted brown-grey leather coat with tattered tails, dark red cloth strips, grey trousers, brown leather boots'),
    'necromancer_male': ('a fantasy necromancer', 'long white hair, curved bone horns, dark steel and purple armour with bone spikes, tattered purple cloth tabard with embroidered trim, dark armoured boots'),
    'necromancer_female': ('a fantasy necromancer woman', 'long white hair, curved bone horns, long flowing purple cloak with folds, a dark tattered hem and bone-white trim, purple and bone armour at the shoulders'),
    'rogue_male': ('a fantasy rogue', 'magenta hood, long magenta cloak with folds, worn dark patches and stitched seams, black leather armour, leather belts and pouches, black trousers and boots'),
    'rogue_female': ('a fantasy rogue woman', 'black leather hood and long black leather coat with stitched seams, magenta trim and straps, leather belts and buckles, black boots'),
    'shaman_male': ('a muscular fantasy shaman', 'curled ram horns, grey hair in blue-wrapped braids, bare muscular tanned back with blue war paint, blue wrist wraps, wide leather belt, grey-brown fur kilt, blue trousers, fur-trimmed leather boots'),
    'shaman_female': ('a fantasy shaman woman', 'curled ram horns, long white and pale blue hair, bare brown skin with pale blue war paint, white fur top, bracers, sky-blue cloth sash hanging behind, fur-trimmed leather boots with straps'),
}
END = 'detailed hand-painted game character, crisp painted detail, grey background'
# name, eye round from the front (degrees), eye up (degrees), how far the painting may stray from what is there (0..1),
# and how the view is called. The back comes first and strays furthest: it has the least to keep.
VIEWS = (
    ('back', 180, 0, 0.62, 'back view of {who} seen from behind'),
    ('above', 180, 45, 0.5, 'view from above and behind of {who}'),
    ('back-left', 135, 0, 0.5, 'three-quarter back view of {who} seen from behind'),
    ('back-right', 225, 0, 0.5, 'three-quarter back view of {who} seen from behind'),
    ('left', 90, 0, 0.5, 'side view of {who} in profile'),
    ('right', 270, 0, 0.5, 'side view of {who} in profile'),
)
NOT_SIDE = 'blurry, smooth, flat, plain, text, watermark, signature, extra limbs, photo'
NOT_BACK = 'face, eyes, mouth, front view, ' + NOT_SIDE
PX = 400        # dots a metre the body is drawn at: a little under what its picture holds, and a size the model paints well
QUALITY = 84    # of the .webp the painted picture is kept as


def words(name, view):
    who, wears = LOOKS[name]
    return f'{view.format(who=who)}, {wears}, {END}'


def step(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def eye(az, el=0.0):
    """The way of looking (from the eye toward the body) for an eye az degrees round from the front and el degrees up."""
    a, e = np.radians(az), np.radians(el)
    return -np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)])


def raster(xy, H, W, z=None, eps=1e-5):
    """Fills triangles into a grid. xy: (T,3,2) in dots, dot centres on whole numbers. With z (T,3), the nearest wins.
    Returns the triangle at each dot (-1 for none), its three weights there, and the depth."""
    tri = -np.ones((H, W), np.int32); bary = np.zeros((H, W, 3), np.float32); zbuf = np.full((H, W), np.inf, np.float32)
    a, b, c = xy[:, 0], xy[:, 1], xy[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    x0 = np.clip(np.ceil(xy[..., 0].min(1) - eps), 0, W - 1).astype(int); x1 = np.clip(np.floor(xy[..., 0].max(1) + eps), 0, W - 1).astype(int)
    y0 = np.clip(np.ceil(xy[..., 1].min(1) - eps), 0, H - 1).astype(int); y1 = np.clip(np.floor(xy[..., 1].max(1) + eps), 0, H - 1).astype(int)
    for t in np.nonzero((np.abs(area) > 1e-9) & (x1 >= x0) & (y1 >= y0))[0]:
        px = np.arange(x0[t], x1[t] + 1)[None, :]; py = np.arange(y0[t], y1[t] + 1)[:, None]
        w0 = ((b[t, 0] - px) * (c[t, 1] - py) - (b[t, 1] - py) * (c[t, 0] - px)) / area[t]
        w1 = ((c[t, 0] - px) * (a[t, 1] - py) - (c[t, 1] - py) * (a[t, 0] - px)) / area[t]
        w2 = 1 - w0 - w1
        inside = (w0 >= -eps) & (w1 >= -eps) & (w2 >= -eps)
        if not inside.any(): continue
        sl = (slice(y0[t], y1[t] + 1), slice(x0[t], x1[t] + 1))
        if z is not None:
            depth = w0 * z[t, 0] + w1 * z[t, 1] + w2 * z[t, 2]
            inside &= depth < zbuf[sl]
            if not inside.any(): continue
            zbuf[sl][inside] = depth[inside]
        tri[sl][inside] = t
        bary[sl][inside] = np.stack([w0, w1, w2], -1)[inside]
    return tri, bary, zbuf


def sample(img, x, y):
    """Reads img (H,W,C floats) at dot positions x, y, between the dots around them."""
    H, W = img.shape[:2]
    x = np.clip(x, 0, W - 1.001); y = np.clip(y, 0, H - 1.001)
    x0 = np.floor(x).astype(np.int32); y0 = np.floor(y).astype(np.int32); fx = (x - x0)[:, None].astype(np.float32); fy = (y - y0)[:, None].astype(np.float32)
    return (img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy) + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy


class Painted:
    """A body at rest with its picture, and which point of the body each dot of the picture paints."""

    def __init__(self, path):
        body = G.Body(path); g = body.glb; m = body.meshes[0]
        data, _ = g.view(g.json['images'][0]['bufferView'])
        self.tex = np.asarray(Image.open(io.BytesIO(bytes(data))).convert('RGB'), np.float32) / 255
        self.pos, self.nor, self.uv, self.idx = m['pos'], m['nor'], m['uv'], m['idx'].reshape(-1, 3)
        TH, TW = self.tex.shape[:2]
        self.uvxy = np.stack([self.uv[:, 0] * TW - 0.5, self.uv[:, 1] * TH - 0.5], -1)
        ttri, tbary, _ = raster(self.uvxy[self.idx], TH, TW)
        self.covered = ttri >= 0
        self.ty, self.tx = np.nonzero(self.covered)
        corners = self.idx[ttri[self.ty, self.tx]]; w = tbary[self.ty, self.tx]
        self.P = (self.pos[corners] * w[..., None]).sum(1)
        N = (self.nor[corners] * w[..., None]).sum(1)
        self.N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        # How much of each dot hangs on the head bone.
        ids = [i for i, n in enumerate(m['jnames']) if n.lower() == 'head']
        hv = np.zeros(len(self.pos))
        for k in range(m['ji'].shape[1]): hv += np.where(np.isin(m['ji'][:, k], ids), m['w'][:, k], 0)
        self.head = (hv[corners] * w).sum(1).astype(np.float32)

    def frame(self, f, px, mult=8, pad=12):
        """A drawing board square to the way of looking f, px dots a metre, its sides whole multiples of `mult`."""
        up0 = np.array([0, 1, 0]) if abs(f[1]) < 0.95 else np.array([0, 0, 1])
        r = np.cross(up0, f); r /= np.linalg.norm(r); u = np.cross(f, r)
        X, Y = self.pos @ r, self.pos @ u
        W = int(np.ceil((X.max() - X.min()) * px)) + 2 * pad; H = int(np.ceil((Y.max() - Y.min()) * px)) + 2 * pad
        W2 = -(-W // mult) * mult; H2 = -(-H // mult) * mult
        return dict(r=r, u=u, f=f, px=px, xmin=X.min() - (pad + (W2 - W) / 2) / px, ymax=Y.max() + (pad + (H2 - H) / 2) / px, W=W2, H=H2)

    def draw(self, fr, tex=None, ground=0.5):
        """The body flat-lit on the board: the drawing, where the body is in it, and how deep."""
        tex = self.tex if tex is None else tex
        r, u, f, px = fr['r'], fr['u'], fr['f'], fr['px']
        vxy = np.stack([(self.pos @ r - fr['xmin']) * px, (fr['ymax'] - self.pos @ u) * px], -1)
        vtri, vbary, zbuf = raster(vxy[self.idx], fr['H'], fr['W'], (self.pos @ f)[self.idx])
        seen = vtri >= 0; vy, vx = np.nonzero(seen)
        vuv = (self.uvxy[self.idx[vtri[vy, vx]]] * vbary[vy, vx][..., None]).sum(1)
        view = np.full((fr['H'], fr['W'], 3), ground, np.float32)
        view[vy, vx] = sample(tex, vuv[:, 0], vuv[:, 1])
        return view, seen, zbuf

    def lay(self, fr, zbuf, seen, img, power=2.0):
        """Each dot of the picture as a drawing shows it: its colour there, and how far to trust it (nothing where the
        dot is hidden, edge-on, or beside a line where one part of the body hides another)."""
        r, u, f, px = fr['r'], fr['u'], fr['f'], fr['px']; H, W = fr['H'], fr['W']
        zf = np.where(seen, zbuf, 1e3); jump = np.zeros((H, W), bool)
        for ax in (0, 1):
            d = np.abs(np.diff(zf, axis=ax)) > 0.02
            if ax == 0: jump[:-1] |= d; jump[1:] |= d
            else: jump[:, :-1] |= d; jump[:, 1:] |= d
        clear = np.clip((ndimage.distance_transform_edt(~jump) - 1) / 4, 0, 1).astype(np.float32)
        cx, cy, cz = (self.P @ r - fr['xmin']) * px, (fr['ymax'] - self.P @ u) * px, self.P @ f
        facing = -(self.N @ f)
        inside = (cx >= 0) & (cx <= W - 1) & (cy >= 0) & (cy <= H - 1)
        ix = np.clip(np.rint(cx).astype(np.int32), 0, W - 1); iy = np.clip(np.rint(cy).astype(np.int32), 0, H - 1)
        slope = np.sqrt(np.maximum(1 - facing ** 2, 0)) / np.maximum(facing, 0.05)
        open_ = inside & (facing > 0.15) & (cz <= zbuf[iy, ix] + 0.004 + np.minimum(0.006 * slope, 0.03))
        return sample(img, cx, cy), np.where(open_, np.maximum(facing, 0) ** power * clear[iy, ix], 0).astype(np.float32)

    def whole(self, dots):
        """A full picture from per-dot colours, each patch's edge carried outward so no seam shows where it is read small."""
        out = np.zeros(self.tex.shape[:2] + dots.shape[1:], np.float32); out[self.ty, self.tx] = dots
        far = ndimage.distance_transform_edt(~self.covered, return_indices=True)[1]
        return out[far[0], far[1]]

    def front(self):
        """How much of each dot the front painting is to keep: all of what faces the front and is seen from it, and on
        the head everything round to the ears."""
        fr = self.frame(eye(0), 300); view, seen, z = self.draw(fr)
        _, w = self.lay(fr, z, seen, view, power=1.0)
        return np.maximum(step(0.25, 0.6, w), self.head * step(-0.15, 0.2, self.N[:, 2]))


def depth_guide(zbuf, seen):
    """Near is bright and the ground black, as the depth guide's network was taught."""
    z = zbuf[seen]; lo, hi = z.min(), z.max()
    d = np.zeros(zbuf.shape, np.float32); d[seen] = 0.25 + 0.75 * (hi - zbuf[seen]) / max(hi - lo, 1e-6)
    return d


def plainness(b, tex=None):
    """How plain a body's picture is on each side: the middle local contrast of its brightness, over spans of 17 dots,
    at the dots that face the front and at those that face the back. Before the painting the back's was 0.18 to
    0.44 of the front's, after it 0.37 to 0.83."""
    tex = b.tex if tex is None else tex
    L = tex @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    m = ndimage.uniform_filter(L, 17, mode='wrap'); m2 = ndimage.uniform_filter(L * L, 17, mode='wrap')
    fine = np.sqrt(np.maximum(m2 - m * m, 0))[b.ty, b.tx]
    return float(np.median(fine[b.N[:, 2] > 0.35])), float(np.median(fine[b.N[:, 2] < -0.35]))


LIN = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
LAB = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])


def oklab(rgb):
    """Screen colours (n,3 in 0..1) as Oklab: lightness, and two numbers for the colouring that add up as the eye sees."""
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    return np.cbrt(lin @ LIN.T) @ LAB.T


def screen(lab):
    lin = np.clip(((lab @ np.linalg.inv(LAB).T) ** 3) @ np.linalg.inv(LIN).T, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def spread(P, vals, w, h):
    """vals (n,k) at the body's points P averaged over the body with weights w, over about two cells of h metres:
    every point gives to the eight grid corners round it and takes back from them."""
    q = (P - P.min(0)) / h; i0 = np.floor(q).astype(np.int64); f = q - i0
    dims = i0.max(0) + 2; k = vals.shape[1]
    grid = np.zeros((int(np.prod(dims)), k + 1)); corners = []
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                share = np.where(dx, f[:, 0], 1 - f[:, 0]) * np.where(dy, f[:, 1], 1 - f[:, 1]) * np.where(dz, f[:, 2], 1 - f[:, 2])
                at = ((i0[:, 0] + dx) * dims[1] + (i0[:, 1] + dy)) * dims[2] + (i0[:, 2] + dz)
                corners.append((at, share))
                for c in range(k): grid[:, c] += np.bincount(at, share * w * vals[:, c], len(grid))
                grid[:, k] += np.bincount(at, share * w, len(grid))
    out = np.zeros((len(P), k + 1))
    for at, share in corners: out += grid[at] * share[:, None]
    return out[:, :k] / np.maximum(out[:, k:], 1e-12)


def own_colours(P, before, after, painted, h=0.025, lo=0.4, hi=0.8):
    """`after` (n,3 screen colours at the points P) with its colouring over a few centimetres brought back to what
    `before` had there, as far as each point was painted (0..1). The two colourings are compared as averages over the
    painted points: up to `lo` of the stronger one apart the paint has only dulled or nudged the colour and it goes back
    whole; from `hi` the paint has made another colour of the part and it stays. Returns the colours and how far back
    each went."""
    o, p = oklab(before.astype(np.float64)), oklab(after.astype(np.float64))
    low = spread(P, np.concatenate([o[:, 1:], p[:, 1:]], 1), painted.astype(np.float64) + 1e-6, h)
    apart = low[:, :2] - low[:, 2:]
    share = np.hypot(apart[:, 0], apart[:, 1]) / np.maximum(np.maximum(np.hypot(low[:, 0], low[:, 1]), np.hypot(low[:, 2], low[:, 3])), 0.02)
    back = (1 - step(lo, hi, share)) * painted
    p[:, 1:] += apart * back[:, None]
    return screen(p).astype(np.float32), back


def repaint(path, name, seed=1, keep=None, log=print):
    """The painted picture (H,W,3 floats) of the plain body file at path. keep: a folder for the drawings, to look at."""
    import paint
    b = Painted(path); t0 = time.time()
    dots = b.tex[b.ty, b.tx].copy()
    allowed = 1 - b.front(); done = np.zeros(len(dots), np.float32)
    log(f'{name}: the front painting keeps {np.mean(allowed < 0.5) * 100:.0f}% of the picture')
    for tag, az, el, stray, view in VIEWS:
        fr = b.frame(eye(az, el), PX)
        drawn, seen, z = b.draw(fr, b.whole(dots))
        painted, took = paint.paint(drawn, depth_guide(z, seen), words(name, view), stray=stray, seed=seed, avoid=NOT_BACK if az == 180 else NOT_SIDE)
        if keep:
            for a, k in ((drawn, 0), (painted, 1)): Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{keep}/{name}-{tag}-{k}.png')
        colour, trust = b.lay(fr, z, seen, painted)
        a = step(0.08, 0.5, trust) * allowed * (1 - done)
        dots = dots * (1 - a[:, None]) + colour * a[:, None]; done += a
        log(f'  {tag:10s} {fr["W"]}x{fr["H"]} painted in {took:.0f}s, laid on {np.mean(a > 0.5) * 100:.0f}% of the picture')
    dots, back = own_colours(b.P, b.tex[b.ty, b.tx], dots, done)
    tex = b.whole(dots)
    (f0, b0), (f1, b1) = plainness(b), plainness(b, tex)
    log(f'{name}: {np.mean(done > 0.5) * 100:.0f}% of the picture painted in {time.time() - t0:.0f}s, {np.mean(back > 0.5) * 100:.0f}% given its own colouring back; local contrast front {f0:.3f} -> {f1:.3f}, back {b0:.3f} -> {b1:.3f}')
    return tex


if __name__ == '__main__':
    work = os.path.abspath(sys.argv[1]); only = sys.argv[2:]
    if not os.path.isdir(f'{work}/node_modules/@gltf-transform'):
        raise SystemExit(f'install the packages first: (cd {work} && npm install @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer)')
    for d in ('plain', 'painted', 'drawings'): os.makedirs(f'{work}/{d}', exist_ok=True)
    shutil.copy(f'{HERE}/unpack.mjs', f'{work}/unpack.mjs')
    for name in LOOKS:
        if only and name not in only: continue
        hero, body = name.split('_'); file = f'public/assets/heroes/{hero}/{body}.glb'
        if G.note_of(file):
            print(f'{name}: painted already, passed over', flush=True); continue
        plain = f'{work}/plain/{name}.glb'; png = f'{work}/painted/{name}.png'
        subprocess.run(['node', f'{work}/unpack.mjs', file, plain], check=True, stdout=subprocess.DEVNULL)
        tex = repaint(plain, name, keep=f'{work}/drawings', log=lambda *a: print(*a, flush=True))
        Image.fromarray((np.clip(tex, 0, 1) * 255 + 0.5).astype(np.uint8)).save(png)
        # The painted picture goes in place of the old one; every other byte of the file stays as it was.
        subprocess.run([sys.executable, f'{HERE}/../pictures/swap.py', file, '0', png, file, str(QUALITY), NOTE], check=True, stdout=subprocess.DEVNULL)
