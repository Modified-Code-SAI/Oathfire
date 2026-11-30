"""Draws the tufts of ripe wheat that stand in Harrowmill's fields.

Two tufts side by side, as in `grass/tuft.webp`: stalks with a heavy ear at the head of each. Drawn at
four times the size and brought down, so the stalks keep soft edges.

    python3 tools/maps/wheat.py
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

SCALE = 4
CELL = 256 * SCALE
OUT = Path(__file__).resolve().parents[2] / 'public' / 'assets' / 'world' / 'grass' / 'wheat.webp'

random.seed(1130)
# Transparent, but already straw coloured, so no dark edge shows where a stalk fades out.
sheet = Image.new('RGBA', (CELL * 2, CELL), (206, 170, 88, 0))
pen = ImageDraw.Draw(sheet)


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)


def stalk(cell, foot, lean, tall, tone):
    """One stalk from the ground to its ear, bowed a little by the ear's weight."""
    x0 = cell * CELL + foot
    points = []
    for i in range(25):
        t = i / 24
        points.append((x0 + lean * CELL * (t ** 1.8), CELL - 1 - t * tall * CELL))
    low, high = (118, 104, 46), (198, 160, 78)
    for i in range(24):
        t = i / 24
        pen.line([points[i], points[i + 1]], fill=mix(low, high, min(1, t * 1.6 + tone * 0.2)), width=round((4.6 - 2.0 * t) * SCALE / 2))
    # A blade or two, folded over.
    for _ in range(random.choice([0, 1, 1, 2])):
        t = random.uniform(0.15, 0.55)
        bx, by = points[round(t * 24)]
        side = random.choice([-1, 1])
        length = random.uniform(0.1, 0.2) * CELL
        blade = []
        for i in range(11):
            u = i / 10
            blade.append((bx + side * length * u, by - length * (0.9 * u - 0.85 * u * u)))
        for i in range(10):
            pen.line([blade[i], blade[i + 1]], fill=mix((132, 118, 52), (190, 156, 80), i / 10), width=max(2, round((2.6 - 2.0 * i / 10) * SCALE / 2)))
    # The ear: two rows of grains up a short spine, each with a long whisker.
    ex, ey = points[-1]
    dx, dy = points[-1][0] - points[-3][0], points[-1][1] - points[-3][1]
    turn = math.atan2(dx, -dy)
    ear = random.uniform(0.15, 0.2) * CELL
    grains = 9
    for g in range(grains):
        u = g / (grains - 1)
        cx = ex + math.sin(turn) * ear * u
        cy = ey - math.cos(turn) * ear * u
        size = (5.4 - 2.2 * u) * SCALE
        for side in (-1, 1):
            gx = cx + side * math.cos(turn) * size * 0.75
            gy = cy + side * math.sin(turn) * size * 0.75
            colour = mix((204, 162, 72), (246, 214, 132), random.uniform(0.2, 1) * (0.6 + 0.4 * tone))
            pen.ellipse([gx - size * 0.72, gy - size, gx + size * 0.72, gy + size], fill=colour)
            whisker = random.uniform(0.07, 0.12) * CELL
            wx = gx + (math.sin(turn) + side * 0.28) * whisker
            wy = gy - math.cos(turn) * whisker
            pen.line([(gx, gy), (wx, wy)], fill=mix((214, 176, 92), (244, 216, 140), random.random()), width=max(2, SCALE // 2))


for cell in range(2):
    stalks = []
    for i in range(30):
        foot = random.uniform(0.2, 0.8) * CELL
        lean = (foot / CELL - 0.5) * random.uniform(0.3, 0.8) + random.uniform(-0.07, 0.07)
        # No ear may reach over the edge of its cell, or it would be cut off there.
        lean = min(0.84, max(0.16, foot / CELL + lean)) - foot / CELL
        stalks.append((random.uniform(0.6, 0.8), foot, lean, random.random()))
    # Shorter stalks first, so the tallest ears are in front.
    for tall, foot, lean, tone in sorted(stalks):
        stalk(cell, foot, lean, tall, tone)

OUT.parent.mkdir(parents=True, exist_ok=True)
sheet.resize((512, 256), Image.LANCZOS).save(OUT, 'WEBP', quality=92, method=6, exact=True)
print('wrote', OUT)
