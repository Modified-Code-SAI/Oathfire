# Paints glare baked into a hero's picture (bright, pale spots on coloured cloth, as if a light shone on it when
# the picture was made) back to the colour of the cloth around it, keeping the cloth's own brightness.
#
# usage: python3 glare.py <in.png> <out.png> <check.jpg> <hue_lo> <hue_hi> [cloth_sat] [reach] [glare_sat]
#   hue_lo, hue_hi  the cloth's hues, 0 to 1 (it may wrap past 1 to 0)
#   cloth_sat       how saturated a pixel must be to count as the cloth (0.3)
#   reach           how far around, in pixels, the cloth's colour is taken from (64)
#   glare_sat       how pale a bright pixel must be to count as glare (cloth_sat)
# check.jpg shows the picture with what was changed in green.
#
# The rogue man's hood: python3 glare.py rogue-male.png out.png check.jpg 0.72 0.98 0.3 64 0.42
import sys
import numpy as np
from PIL import Image

src, out, check = sys.argv[1:4]
lo, hi = float(sys.argv[4]), float(sys.argv[5])
cloth_sat = float(sys.argv[6]) if len(sys.argv) > 6 else 0.3
reach = int(sys.argv[7]) if len(sys.argv) > 7 else 64
glare_sat = float(sys.argv[8]) if len(sys.argv) > 8 else cloth_sat

img = Image.open(src).convert('RGB')
rgb = np.asarray(img).astype(float) / 255
hsv = np.asarray(img.convert('HSV')).astype(float) / 255
h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, r):
    """A box blur run three times by summed areas: near enough to a Gaussian, in floats."""
    for _ in range(3):
        p = np.pad(a, r, mode='edge')
        c = np.vstack([np.zeros((1, p.shape[1])), p.cumsum(0)])
        a = (c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)
        c = np.hstack([np.zeros((a.shape[0], 1)), a.cumsum(1)])
        a = (c[:, 2 * r + 1:] - c[:, :-2 * r - 1]) / (2 * r + 1)
    return a


in_hue = ((h >= lo) & (h <= hi)) if lo <= hi else ((h >= lo) | (h <= hi))
cloth = (in_hue & (s > cloth_sat) & (v > 0.25)).astype(float)
glare = smooth(0.7, 0.85, v) * (1 - smooth(glare_sat - 0.08, glare_sat + 0.02, s))
near = blur(cloth, reach)
weight = glare * smooth(0.12, 0.3, near)
# The cloth's colour around each pixel, and its brightness a touch lifted.
den = blur(cloth, reach) + 1e-6
around = np.stack([blur(rgb[..., k] * cloth, reach) / den for k in range(3)], -1)
bright = around.max(-1, keepdims=True) + 1e-6
target = around / bright * np.clip(np.minimum(v, bright[..., 0] * 1.15), 0, 1)[..., None]
result = rgb * (1 - weight[..., None]) + target * weight[..., None]
Image.fromarray(np.clip(result * 255 + 0.5, 0, 255).astype(np.uint8)).save(out)
shown = (rgb * 255).astype(np.uint8).copy()
shown[weight > 0.5] = [0, 255, 0]
Image.fromarray(shown).resize((1024, 1024)).save(check, quality=85)
print('changed', round(float((weight > 0.05).mean()) * 100, 2), '% of the picture')
