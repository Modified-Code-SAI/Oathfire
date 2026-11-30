# Contact sheet of icon candidates, each tile labelled with its file name.
# usage: python -I sheet.py <out.jpg> <cols> <tile px> <glob> [<glob> ...]
import glob
import os
import sys

from PIL import Image, ImageDraw

out, cols, tile = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
files = []
for pattern in sys.argv[4:]:
    files += sorted(glob.glob(pattern))
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * tile, rows * (tile + 14)), (20, 14, 10))
pen = ImageDraw.Draw(sheet)
for i, path in enumerate(files):
    im = Image.open(path).convert('RGB').resize((tile, tile), Image.LANCZOS)
    x, y = (i % cols) * tile, (i // cols) * (tile + 14)
    sheet.paste(im, (x, y))
    pen.text((x + 3, y + tile + 1), os.path.splitext(os.path.basename(path))[0], fill=(239, 227, 200))
sheet.save(out, quality=88)
print(len(files), 'tiles ->', out)
