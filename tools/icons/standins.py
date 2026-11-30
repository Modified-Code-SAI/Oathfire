# Makes the two stand-in pictures that wait for paintings: Shielding Vow, cut from the Winged Vow
# painting, and Radiant Rebuff, drawn by hand. Needs Pillow and numpy.
# usage: python -I standins.py <icons folder> <folder to write to>
import sys, math
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageEnhance
import numpy as np
icons = sys.argv[1]; out = sys.argv[2]

# --- Shielding Vow: the shield of light from the painted Winged Vow, drawn close.
src = Image.open(f'{icons}/wingedVow.webp').convert('RGB')
box = (2, 58, 98, 154)
crop = src.crop(box).resize((160, 160), Image.LANCZOS)
crop = crop.filter(ImageFilter.UnsharpMask(radius=1.6, percent=90, threshold=2))
# A soft glow round the shield, so it is the one bold subject.
g = Image.new('L', (160, 160), 0)
d = ImageDraw.Draw(g)
d.ellipse((18, 22, 118, 138), fill=255)
g = g.filter(ImageFilter.GaussianBlur(26))
glow = Image.new('RGB', (160, 160), (90, 235, 225))
lit = ImageChops.screen(crop, Image.composite(glow, Image.new('RGB', (160, 160), 0), g.point(lambda v: int(v * 0.42))))
# Darken the corners.
v = Image.new('L', (160, 160), 0)
ImageDraw.Draw(v).ellipse((-30, -30, 190, 190), fill=255)
v = v.filter(ImageFilter.GaussianBlur(30))
dark = ImageEnhance.Brightness(lit).enhance(0.55)
vow = Image.composite(lit, dark, v)
vow.save(f'{out}/shieldingVow.webp', quality=92)

# --- Radiant Rebuff: a burst of gold light thrown out from a raised gauntlet, drawn by hand.
W = 640
def layer(): return Image.new('RGBA', (W, W), (0, 0, 0, 0))
base = Image.new('RGB', (W, W), (26, 18, 12))
bd = ImageDraw.Draw(base)
for i in range(W):
    t = i / W
    bd.line([(0, i), (W, i)], fill=(int(30 + 26 * t), int(20 + 14 * t), int(14 + 4 * t)))
cx, cy = 150, 470   # where the light leaves
ang = -math.radians(38)
def arc_pts(r, half, n=60, thick=0):
    pts = []
    for i in range(n + 1):
        a = ang - half + (2 * half) * i / n
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts
rays = layer(); rd = ImageDraw.Draw(rays)
rng = np.random.default_rng(7)
for i in range(46):
    a = ang + rng.uniform(-0.95, 0.95)
    r0 = rng.uniform(40, 120); r1 = rng.uniform(300, 620)
    w = int(rng.uniform(2, 9))
    rd.line([(cx + math.cos(a) * r0, cy + math.sin(a) * r0), (cx + math.cos(a) * r1, cy + math.sin(a) * r1)], fill=(255, 205, 110, int(rng.uniform(60, 150))), width=w)
rays = rays.filter(ImageFilter.GaussianBlur(3))
waves = layer(); wd = ImageDraw.Draw(waves)
for r, half, w, col in [(170, 0.95, 30, (255, 214, 120, 235)), (290, 0.88, 40, (255, 196, 92, 225)), (420, 0.8, 50, (255, 176, 70, 210))]:
    # A crescent: thick in the middle, thin at the ends.
    n = 80
    for i in range(n):
        a0 = ang - half + (2 * half) * i / n; a1 = ang - half + (2 * half) * (i + 1) / n
        k = math.sin(math.pi * (i + 0.5) / n)
        wd.line([(cx + math.cos(a0) * r, cy + math.sin(a0) * r), (cx + math.cos(a1) * r, cy + math.sin(a1) * r)], fill=col, width=max(2, int(w * k)))
soft = waves.filter(ImageFilter.GaussianBlur(14))
core = layer(); cd = ImageDraw.Draw(core)
for r, half, w in [(170, 0.9, 10), (290, 0.83, 13), (420, 0.75, 16)]:
    n = 80
    for i in range(n):
        a0 = ang - half + (2 * half) * i / n; a1 = ang - half + (2 * half) * (i + 1) / n
        k = math.sin(math.pi * (i + 0.5) / n)
        cd.line([(cx + math.cos(a0) * r, cy + math.sin(a0) * r), (cx + math.cos(a1) * r, cy + math.sin(a1) * r)], fill=(255, 250, 225, 255), width=max(1, int(w * k)))
core = core.filter(ImageFilter.GaussianBlur(1.5))
burst = layer(); bd2 = ImageDraw.Draw(burst)
for r, a in [(190, 70), (130, 120), (80, 200), (46, 255)]:
    bd2.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 220, 140, a))
burst = burst.filter(ImageFilter.GaussianBlur(34))
# The gauntlet: an open armoured hand, palm out, in the corner the light comes from.
hand = layer(); hd = ImageDraw.Draw(hand)
gold = (150, 104, 44, 255); edge = (255, 222, 150, 255)
def rot(x, y, a=math.radians(-38)):
    return (cx - 30 + x * math.cos(a) - y * math.sin(a), cy + 40 + x * math.sin(a) + y * math.cos(a))
palm = [rot(-70, -52), rot(40, -60), rot(58, 50), rot(-70, 62)]
hd.polygon(palm, fill=gold, outline=edge, width=5)
for k, (y, L) in enumerate([(-50, 96), (-22, 112), (6, 108), (34, 90)]):
    f = [rot(40, y - 12), rot(40 + L, y - 9), rot(40 + L + 8, y + 3), rot(40 + L, y + 14), rot(40, y + 12)]
    hd.polygon(f, fill=gold, outline=edge, width=5)
thumb = [rot(-20, -56), rot(30, -112), rot(52, -104), rot(22, -52)]
hd.polygon(thumb, fill=gold, outline=edge, width=5)
cuff = [rot(-70, -64), rot(-170, -84), rot(-170, 96), rot(-70, 74)]
hd.polygon(cuff, fill=(112, 76, 32, 255), outline=edge, width=5)
hand = hand.filter(ImageFilter.GaussianBlur(1.2))
img = base.convert('RGBA')
for l in (burst, rays, soft, hand):
    img = Image.alpha_composite(img, l)
# Light is added, not laid over.
rgb = img.convert('RGB')
rgb = ImageChops.screen(rgb, Image.alpha_composite(Image.new('RGBA', (W, W), (0, 0, 0, 255)), soft).convert('RGB'))
rgb = ImageChops.screen(rgb, Image.alpha_composite(Image.new('RGBA', (W, W), (0, 0, 0, 255)), core).convert('RGB'))
# Small bright motes thrown outward.
md = ImageDraw.Draw(rgb)
for i in range(60):
    a = ang + rng.uniform(-0.9, 0.9); r = rng.uniform(140, 600); s = rng.uniform(1.5, 5)
    x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
    md.ellipse((x - s, y - s, x + s, y + s), fill=(255, 240, 190))
v = Image.new('L', (W, W), 0)
ImageDraw.Draw(v).ellipse((-90, -90, W + 90, W + 90), fill=255)
v = v.filter(ImageFilter.GaussianBlur(90))
rgb = Image.composite(rgb, ImageEnhance.Brightness(rgb).enhance(0.5), v)
rgb.resize((160, 160), Image.LANCZOS).save(f'{out}/radiantRebuff.webp', quality=92)
