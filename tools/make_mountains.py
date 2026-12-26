"""Real elevation of the Lyngen Alps, Norway -> public/assets/mountains.png

usage: make_mountains.py lyngen.npy
Height is packed as 16 bits in R (high) and G (low). B is a baked sky-visibility
term, so gullies and cirques stay dark however far away they are.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, median_filter, zoom

OUT = Path(__file__).resolve().parent.parent / "public/assets/mountains.png"
TOP = 2000.0

h = np.load(sys.argv[1]).astype(float)
# the source tiles have faint one-pixel seams; the median hides them without blunting ridges
h = np.maximum(gaussian_filter(median_filter(h, 3), 0.6), 0)
h = np.clip(zoom(h, 1024 / h.shape[0], order=1), 0, TOP)
cell = 47700 / 1024
occ = np.zeros_like(h)
for s, w in ((2, 0.35), (6, 0.35), (16, 0.3)):
    occ += w * np.clip((gaussian_filter(h, s) - h) / (s * cell * 0.55), -0.3, 1)
vis = np.clip(1 - occ * 1.1, 0.25, 1)
q = np.round(h / TOP * 65535).astype(np.uint16)
rgb = np.stack([q >> 8, q & 255, np.round(vis * 255).astype(np.uint16)], -1).astype(np.uint8)
Image.fromarray(rgb).save(OUT, optimize=True)
print(rgb.shape, f"{h.max():.0f} m", OUT.stat().st_size // 1024, "KB")
