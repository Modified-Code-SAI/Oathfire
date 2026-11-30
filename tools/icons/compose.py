# Pictures the painter could not make in one go (it will not count to three, or paint two of a thing),
# put together from its paintings.
# usage: python3 -I compose.py <raw folder> <out folder>
# Writes <name>_smade.png, the name pack.py looks for when chosen.json says "made": give the raw folder
# as the out folder too.
import math
import sys

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

raw, out = sys.argv[1], sys.argv[2]
load = lambda name: Image.open('%s/%s.png' % (raw, name)).convert('RGB')


def glow(size, at, radius, colour):
    """A soft round light."""
    im = Image.new('RGB', size, (0, 0, 0))
    ImageDraw.Draw(im).ellipse((at[0] - radius, at[1] - radius, at[0] + radius, at[1] + radius), fill=colour)
    return im.filter(ImageFilter.GaussianBlur(radius * 0.55))


def soft_cut(im, box, feather):
    """A piece of a painting on black, fading out towards the edge of an oval."""
    piece = im.crop(box)
    mask = Image.new('L', piece.size, 0)
    ImageDraw.Draw(mask).ellipse((feather, feather, piece.width - feather, piece.height - feather), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(feather * 0.6))
    return Image.composite(piece, Image.new('RGB', piece.size, (0, 0, 0)), mask)


def taper(draw, a, b, wa, wb, fill):
    """A streak from a to b, wa wide at a and wb wide at b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy) or 1
    px, py = -dy / n, dx / n
    draw.polygon([(a[0] + px * wa / 2, a[1] + py * wa / 2), (b[0] + px * wb / 2, b[1] + py * wb / 2),
                  (b[0] - px * wb / 2, b[1] - py * wb / 2), (a[0] - px * wa / 2, a[1] - py * wa / 2)], fill=fill)


def spark_fan():
    """Three fire bolts leaving one point: the painted Cinder Bolt three times over, each with a trail back to where it left."""
    src = load('cinderBolt_s11')
    W, H = src.size
    back = src.getpixel((8, 8))
    orb = soft_cut(src, (round(0.12 * W), round(0.08 * H), round(0.88 * W), round(0.84 * H)), 70)
    orb = ImageChops.subtract(orb, Image.new('RGB', orb.size, tuple(c + 10 for c in back)))
    orb = ImageEnhance.Brightness(orb).enhance(1.2)
    size = round(0.40 * W)
    orb = orb.resize((size, size), Image.LANCZOS)
    apex = (0.17 * W, 0.84 * H)
    fire = Image.new('RGB', (W, H), (0, 0, 0))
    trails = Image.new('RGB', (W, H), (0, 0, 0))
    pen = ImageDraw.Draw(trails)
    spots = []
    for angle, reach in ((10, 0.60), (42, 0.66), (74, 0.60)):
        cx = apex[0] + reach * W * math.cos(math.radians(angle))
        cy = apex[1] - reach * W * math.sin(math.radians(angle))
        # The trail stops at the near side of the bolt, not in the middle of it.
        tx = apex[0] + (reach * W - size * 0.2) * math.cos(math.radians(angle))
        ty = apex[1] - (reach * W - size * 0.2) * math.sin(math.radians(angle))
        spots.append((cx, cy, tx, ty))
        taper(pen, apex, (tx, ty), 10, size * 0.42, (200, 50, 8))
    trails = trails.filter(ImageFilter.GaussianBlur(9))
    inner = Image.new('RGB', (W, H), (0, 0, 0))
    pen = ImageDraw.Draw(inner)
    for cx, cy, tx, ty in spots:
        taper(pen, apex, (tx, ty), 6, size * 0.22, (255, 170, 40))
    trails = ImageChops.screen(trails, inner.filter(ImageFilter.GaussianBlur(5)))
    core = Image.new('RGB', (W, H), (0, 0, 0))
    pen = ImageDraw.Draw(core)
    for cx, cy, tx, ty in spots:
        taper(pen, apex, (tx, ty), 3, size * 0.07, (255, 240, 190))
    trails = ImageChops.screen(trails, core.filter(ImageFilter.GaussianBlur(3)))
    for cx, cy, tx, ty in spots:
        layer = Image.new('RGB', (W, H), (0, 0, 0))
        layer.paste(orb, (round(cx - size / 2), round(cy - size * 0.56)))
        fire = ImageChops.lighter(fire, layer)
    fire = ImageChops.screen(trails, fire)
    fire = ImageChops.screen(fire, glow((W, H), apex, 60, (255, 180, 80)))
    fire = ImageChops.screen(fire, glow((W, H), apex, 22, (255, 250, 220)))
    backdrop = Image.new('RGB', (W, H), back)
    backdrop = ImageChops.screen(backdrop, glow((W, H), (0.52 * W, 0.5 * H), 340, (60, 18, 6)))
    return ImageChops.screen(backdrop, fire)


def ricochet():
    """A lance of fire glancing off stone at a sharp angle: a drawn beam in and out, over the painted rock."""
    src = load('ricochetLanceB_s11')
    W, H = src.size
    back = src.getpixel((8, 8))
    S = 2  # drawn at twice the size and brought down, for clean edges
    hit = (0.5 * W, 0.70 * H)
    start, end = (0.10 * W, 0.10 * H), (0.90 * W, 0.10 * H)
    def beam(width, fill, blur):
        im = Image.new('RGB', (W * S, H * S), (0, 0, 0))
        pen = ImageDraw.Draw(im)
        for a, b, wa, wb in ((start, hit, width * 0.8, width), (hit, end, width, width * 0.8)):
            taper(pen, (a[0] * S, a[1] * S), (b[0] * S, b[1] * S), wa * S, wb * S, fill)
        pen.ellipse((hit[0] * S - width * S / 2, hit[1] * S - width * S / 2, hit[0] * S + width * S / 2, hit[1] * S + width * S / 2), fill=fill)
        return im.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur))
    # The painted rock the beam glances off, kept as painted so that the stone shows.
    box = (round(0.05 * W), round(0.50 * H), round(0.75 * W), round(0.98 * H))
    rock = ImageEnhance.Brightness(src.crop(box)).enhance(0.92)
    mask = Image.new('L', rock.size, 0)
    ImageDraw.Draw(mask).ellipse((40, 30, rock.width - 40, rock.height + 60), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(30))
    base = Image.new('RGB', (W, H), back)
    base = ImageChops.screen(base, glow((W, H), (0.5 * W, 0.55 * H), 330, (50, 16, 6)))
    base.paste(rock, (round(0.5 * W - 0.40 * rock.width), round(0.59 * H)), mask)
    lit = ImageChops.screen(beam(120, (150, 30, 6), 26), beam(64, (255, 110, 20), 9))
    lit = ImageChops.screen(lit, beam(34, (255, 200, 80), 3))
    lit = ImageChops.screen(lit, beam(13, (255, 252, 235), 1.2))
    # Sparks thrown off where it glances.
    sparks = Image.new('RGB', (W, H), (0, 0, 0))
    pen = ImageDraw.Draw(sparks)
    seed = 7
    for i in range(46):
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        angle = math.radians(200 + 140 * (seed % 1000) / 1000 - 0)  # mostly up and out to the sides
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        far = 50 + 210 * (seed % 1000) / 1000
        long = 10 + far * 0.14
        x0, y0 = hit[0] + far * math.cos(angle), hit[1] + far * math.sin(angle) * 0.9
        x1, y1 = x0 + long * math.cos(angle), y0 + long * math.sin(angle) * 0.9
        pen.line((x0, y0, x1, y1), fill=(255, 215, 120) if i % 3 else (255, 140, 40), width=5 if i % 4 else 8)
    sparks = sparks.filter(ImageFilter.GaussianBlur(1.1))
    lit = ImageChops.screen(lit, sparks)
    lit = ImageChops.screen(lit, glow((W, H), hit, 95, (255, 170, 70)))
    lit = ImageChops.screen(lit, glow((W, H), hit, 34, (255, 250, 225)))
    return ImageChops.screen(base, lit)


def floorless(im):
    """A painting with its pale floor painted out to the dark of its backdrop."""
    W, H = im.size
    back = im.getpixel((8, 8))
    hsv = im.convert('HSV')
    pale = Image.eval(hsv.getchannel('S'), lambda s: 255 if s < 60 else 0)
    lit = Image.eval(hsv.getchannel('V'), lambda v: 255 if v > 60 else 0)
    floor = ImageChops.multiply(pale, lit)
    # Only the pale that is joined to the bottom edge is floor. The axe's steel is pale too, but stands apart.
    for x in range(0, W, 16):
        if floor.getpixel((x, H - 2)) == 255:
            ImageDraw.floodfill(floor, (x, H - 2), 128)
    floor = Image.eval(floor, lambda v: 255 if v == 128 else 0).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(5))
    return Image.composite(Image.new('RGB', (W, H), back), im, floor), back


def twin_hatchets():
    """Two hatchets in flight side by side: one painted hatchet, twice."""
    src, back = floorless(load('twinHatchetsC_s11'))
    W, H = src.size
    small = src.resize((round(W * 0.74), round(H * 0.74)), Image.LANCZOS)
    mask = Image.new('L', small.size, 0)
    inset = round(small.width * 0.06)
    mask.paste(255, (inset, inset, small.width - inset, small.height - inset))
    mask = mask.filter(ImageFilter.GaussianBlur(inset * 0.7))
    small = Image.composite(small, Image.new('RGB', small.size, back), mask)
    canvas = Image.new('RGB', (W, H), back)
    for dx, dy in ((-0.17, -0.09), (0.15, 0.11)):
        layer = Image.new('RGB', (W, H), back)
        layer.paste(small, (round((W - small.width) / 2 + dx * W), round((H - small.height) / 2 + dy * H)))
        canvas = ImageChops.lighter(canvas, layer)
    return canvas


def ember_rain():
    """Many small embers falling over a wide circle of ground: the painted plain, with the embers and the circle drawn on."""
    src = load('emberRainD_s11')
    W, H = src.size
    sky = (22, 14, 22)
    # Keep the painted ground and paint out the cloud above it.
    fade = Image.new('L', (W, H), 0)
    ImageDraw.Draw(fade).rectangle((0, round(0.60 * H), W, H), fill=255)
    fade = fade.filter(ImageFilter.GaussianBlur(40))
    ground = ImageEnhance.Brightness(src).enhance(0.8)
    base = Image.composite(ground, Image.new('RGB', (W, H), sky), fade)
    base = ImageChops.screen(base, glow((W, H), (0.5 * W, 0.62 * H), 300, (70, 22, 8)))
    S = 2
    centre, rx, ry = (0.5 * W, 0.77 * H), 0.40 * W, 0.115 * H
    def ring(width, fill, blur):
        im = Image.new('RGB', (W * S, H * S), (0, 0, 0))
        ImageDraw.Draw(im).ellipse(((centre[0] - rx) * S, (centre[1] - ry) * S, (centre[0] + rx) * S, (centre[1] + ry) * S), outline=fill, width=width * S)
        return im.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur))
    lit = ImageChops.screen(ring(26, (190, 50, 8), 14), ring(10, (255, 150, 40), 3))
    lit = ImageChops.screen(lit, ring(4, (255, 235, 170), 1))
    wide = Image.new('RGB', (W, H), (0, 0, 0))
    hot = Image.new('RGB', (W, H), (0, 0, 0))
    core = Image.new('RGB', (W, H), (0, 0, 0))
    pw, ph, pc = ImageDraw.Draw(wide), ImageDraw.Draw(hot), ImageDraw.Draw(core)
    seed = 11
    def rnd():
        nonlocal seed
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        return (seed >> 8) % 10000 / 10000
    lean = math.radians(76)  # they fall a little to the right
    placed = []
    tries = 0
    while len(placed) < 17 and tries < 400:
        tries += 1
        x, y = (0.10 + 0.80 * rnd()) * W, (0.10 + 0.62 * rnd()) * H
        if any(math.hypot(x - px, (y - py) * 0.7) < 0.15 * W for px, py in placed):
            continue
        placed.append((x, y))
    for x, y in placed:
        big = 1.1 + 0.7 * rnd()
        long = (0.10 + 0.07 * rnd()) * H * big
        tail = (x - long * math.cos(lean), y - long * math.sin(lean))
        taper(pw, tail, (x, y), 2, 30 * big, (200, 50, 8))
        taper(ph, tail, (x, y), 2, 17 * big, (255, 150, 30))
        taper(pc, tail, (x, y), 1, 7 * big, (255, 235, 170))
        r = 15 * big
        pw.ellipse((x - r * 1.5, y - r * 1.5, x + r * 1.5, y + r * 1.5), fill=(200, 50, 8))
        ph.ellipse((x - r, y - r, x + r, y + r), fill=(255, 150, 30))
        pc.ellipse((x - r * 0.5, y - r * 0.5, x + r * 0.5, y + r * 0.5), fill=(255, 245, 200))
    # Where some have landed inside the circle.
    for i in range(9):
        a, d = rnd() * math.tau, math.sqrt(rnd()) * 0.85
        x, y = centre[0] + rx * d * math.cos(a), centre[1] + ry * d * math.sin(a)
        r = 9 + 8 * rnd()
        pw.ellipse((x - r * 2.2, y - r, x + r * 2.2, y + r), fill=(200, 60, 10))
        ph.ellipse((x - r, y - r * 0.5, x + r, y + r * 0.5), fill=(255, 190, 80))
    lit = ImageChops.screen(lit, wide.filter(ImageFilter.GaussianBlur(7)))
    lit = ImageChops.screen(lit, hot.filter(ImageFilter.GaussianBlur(2.5)))
    lit = ImageChops.screen(lit, core.filter(ImageFilter.GaussianBlur(1.2)))
    return ImageChops.screen(base, lit)


for name, make in (('sparkFan', spark_fan), ('ricochetLance', ricochet), ('twinHatchets', twin_hatchets), ('emberRain', ember_rain)):
    make().save('%s/%s_smade.png' % (out, name))
    print('made', name)


def double_step():
    """Two of her, one a step ahead of the other: the painted runner, and a fading ember copy behind her."""
    src = load('doubleStep_s22')
    W, H = src.size
    back = src.getpixel((6, 6))
    small = src.resize((round(W * 0.78), round(H * 0.78)), Image.LANCZOS)
    mask = Image.new('L', small.size, 0)
    inset = round(small.width * 0.07)
    mask.paste(255, (inset, inset, small.width - inset, small.height - inset))
    mask = mask.filter(ImageFilter.GaussianBlur(inset * 0.6))
    small = Image.composite(small, Image.new('RGB', small.size, back), mask)
    ghost = ImageEnhance.Brightness(small.filter(ImageFilter.GaussianBlur(2.5))).enhance(0.7)
    ghost = ImageChops.multiply(ghost, Image.new('RGB', ghost.size, (255, 170, 120)))
    def placed(dx, im):
        canvas = Image.new('RGB', (W, H), back)
        canvas.paste(im, (round((W - im.width) / 2 + dx * W), round((H - im.height) / 2)))
        return canvas
    return ImageChops.lighter(placed(-0.18, ghost), placed(0.18, small))


double_step().save('%s/doubleStep_smade.png' % out)
print('made doubleStep')


def backdrop(size, inner, outer):
    """A dark ground, lighter in the middle."""
    w, h = size
    mask = Image.new('L', size, 0)
    ImageDraw.Draw(mask).ellipse((-0.1 * w, -0.1 * h, 1.1 * w, 1.1 * h), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(w * 0.22))
    return Image.composite(Image.new('RGB', size, inner), Image.new('RGB', size, outer), mask)


def round_cut(im, centre, radius, feather):
    """A round piece of a painting and the mask that cuts it out."""
    box = (centre[0] - radius, centre[1] - radius, centre[0] + radius, centre[1] + radius)
    piece = im.crop(box)
    mask = Image.new('L', piece.size, 0)
    ImageDraw.Draw(mask).ellipse((feather, feather, piece.width - feather, piece.height - feather), fill=255)
    return piece, mask.filter(ImageFilter.GaussianBlur(feather * 0.5))


def shielding_vow():
    """Two shields of light joined by a thread: the painted cleric in her sphere, and a smaller one beside her."""
    src = load('shieldingVowOne_s22')
    W, H = src.size
    # The sphere without the stand it was painted on.
    piece, mask = round_cut(src, (515, 445), 402, 7)
    canvas = backdrop((W, H), (7, 31, 37), (3, 9, 12))
    big, small = 650, 350
    at_big, at_small = (370, 400), (790, 760)
    canvas = ImageChops.screen(canvas, glow((W, H), at_big, big * 0.6, (10, 84, 84)))
    canvas = ImageChops.screen(canvas, glow((W, H), at_small, small * 0.64, (10, 84, 84)))
    # The thread of light from one sphere to the other, under both so that it meets their rims.
    bend = (at_big[0] + 120, at_big[1] + 430)
    points = []
    for i in range(61):
        t = i / 60
        points.append(((1 - t) ** 2 * at_big[0] + 2 * (1 - t) * t * bend[0] + t ** 2 * at_small[0],
                       (1 - t) ** 2 * at_big[1] + 2 * (1 - t) * t * bend[1] + t ** 2 * at_small[1]))
    wide = Image.new('RGB', (W, H), (0, 0, 0))
    ImageDraw.Draw(wide).line(points, fill=(40, 210, 200), width=44, joint='curve')
    core = Image.new('RGB', (W, H), (0, 0, 0))
    ImageDraw.Draw(core).line(points, fill=(225, 255, 250), width=16, joint='curve')
    canvas = ImageChops.screen(canvas, wide.filter(ImageFilter.GaussianBlur(18)))
    canvas = ImageChops.screen(canvas, core.filter(ImageFilter.GaussianBlur(2)))
    for size, at in ((big, at_big), (small, at_small)):
        canvas.paste(piece.resize((size, size), Image.LANCZOS), (at[0] - size // 2, at[1] - size // 2),
                     mask.resize((size, size), Image.LANCZOS))
    return canvas


shielding_vow().save('%s/shieldingVow_smade.png' % out)
print('made shieldingVow')
