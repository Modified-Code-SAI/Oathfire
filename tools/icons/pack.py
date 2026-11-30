# Cuts the chosen painting of each ability down to a small square WebP for the game.
# usage: python -I pack.py <chosen.json> [size]
# chosen.json: { "<name>": <seed> }  or  { "<name>": { "seed": 22, "crop": [cx, cy, share] } }
# crop: the middle of the square to keep and its side, as shares of the painting (default 0.5, 0.5, 0.86).
import json
import os
import sys

from PIL import Image, ImageDraw

here = os.path.dirname(os.path.abspath(__file__))
chosen = json.load(open(sys.argv[1], encoding='ascii'))
size = int(sys.argv[2]) if len(sys.argv) > 2 else 160
out = os.path.join(here, 'final')
os.makedirs(out, exist_ok=True)
tiles = []
for name, pick in chosen.items():
    if not isinstance(pick, dict):
        pick = {'seed': pick}
    cx, cy, share = pick.get('crop', [0.5, 0.5, 0.86])
    im = Image.open(os.path.join(here, 'raw', '%s_s%s.png' % (name, pick['seed']))).convert('RGB')
    side = share * im.width
    left = min(max(cx * im.width - side / 2, 0), im.width - side)
    top = min(max(cy * im.height - side / 2, 0), im.height - side)
    cut = im.crop((round(left), round(top), round(left + side), round(top + side))).resize((size, size), Image.LANCZOS)
    cut.save(os.path.join(out, name + '.webp'), quality=88, method=6)
    tiles.append((name, cut))
# A sheet at the size the ability bar shows them, to judge whether each still reads.
small, cols = 64, 10
rows = (len(tiles) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (small + 8) + 8, rows * (small + 8) + 8), (20, 14, 10))
big = Image.new('RGB', (cols * size, rows * (size + 14)), (20, 14, 10))
pen = ImageDraw.Draw(big)
for i, (name, cut) in enumerate(tiles):
    sheet.paste(cut.resize((small, small), Image.LANCZOS), (8 + (i % cols) * (small + 8), 8 + (i // cols) * (small + 8)))
    big.paste(cut, ((i % cols) * size, (i // cols) * (size + 14)))
    pen.text(((i % cols) * size + 3, (i // cols) * (size + 14) + size + 1), name, fill=(239, 227, 200))
sheet.save(os.path.join(here, 'final_small.png'))
big.save(os.path.join(here, 'final_big.jpg'), quality=90)
total = sum(os.path.getsize(os.path.join(out, n + '.webp')) for n, _ in tiles)
print(len(tiles), 'icons,', total, 'bytes ->', out)
