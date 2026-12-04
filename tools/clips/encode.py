"""Cuts and packs the clips film.mjs filmed into public/assets/clips/<form>.webm.

    python3 tools/clips/encode.py [out]       every clip filmed into out/frames (out: clips-out)
    ONLY=sunhammer,lightwall python3 ...      only these forms

Each clip is cut a little after the last thing in it moves, so one that is over in a second does not sit still
for two more before it starts again, and never shorter than 1.8 s. VP9 at 640 x 360 and 20 pictures a second
keeps a clip to about 150 KB. Needs ffmpeg with libvpx, Pillow and numpy.
"""

import os
import subprocess
import sys

import numpy as np
from PIL import Image

FPS = 20
# Clips cut by hand, in pictures kept: the avalanche's landing is the end of it, though the dust still drifts.
KEEP = {'avalanche': 52}


def last_movement(pictures: list[str]) -> int:
    """The number of the last picture that differs plainly from the one before."""
    prev, change = None, []
    for path in pictures:
        grey = np.asarray(Image.open(path).convert('L').resize((192, 108)), dtype=np.float32)
        if prev is not None:
            change.append(float(np.mean(np.abs(grey - prev))))
        prev = grey
    peak = max(change, default=0)
    return max([i + 1 for i, c in enumerate(change) if c > max(1.2, 0.08 * peak)], default=0)


def main() -> None:
    root = os.path.join(sys.argv[1] if len(sys.argv) > 1 else 'clips-out', 'frames')
    dest = 'public/assets/clips'
    only = [s for s in os.environ.get('ONLY', '').split(',') if s]
    os.makedirs(dest, exist_ok=True)
    for form in sorted(os.listdir(root)):
        if only and form not in only:
            continue
        folder = os.path.join(root, form)
        pictures = sorted(os.path.join(folder, f) for f in os.listdir(folder) if f.endswith('.jpg'))
        keep = KEEP.get(form, min(len(pictures), max(round(1.8 * FPS), last_movement(pictures) + round(0.6 * FPS))))
        out = os.path.join(dest, f'{form}.webm')
        subprocess.run(
            ['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', os.path.join(folder, '%03d.jpg'), '-frames:v', str(keep),
             '-vf', 'scale=640:360:flags=lanczos', '-c:v', 'libvpx-vp9', '-crf', '45', '-b:v', '0', '-deadline', 'good',
             '-cpu-used', '1', '-row-mt', '1', '-g', '40', '-pix_fmt', 'yuv420p', '-an', out],
            check=True,
        )
        print(f'{form:18s} {keep / FPS:.2f} s {os.path.getsize(out) // 1024:4d} KB')


if __name__ == '__main__':
    main()
