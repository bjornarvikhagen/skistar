"""Turn downloads and renders into the files the game loads.

usage: pack.py skies|textures|trees DOWNLOADS TREE_WORKDIR
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

import sdf

what, dl, work = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
OUT = Path(__file__).resolve().parent.parent / "public/assets"
LUM = np.array([0.2126, 0.7152, 0.0722])


def hdr(path, w, h):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vf", f"scale={w}:{h}:flags=area", "-f", "rawvideo", "-pix_fmt", "gbrpf32le", "-"],
                         capture_output=True, check=True).stdout
    g, b, r = np.frombuffer(raw, "<f4").reshape(3, h, w)
    return np.stack([r, g, b], -1)


def skies():
    """Upper half only: a big sRGB-ish jpg for looking at, a small linear one for light."""
    info = {}
    for key, name in (("day", "kloofendal_48d_partly_cloudy_puresky"), ("golden", "kloppenheim_06_puresky"), ("dusk", "belfast_sunset_puresky")):
        big = hdr(dl / name / f"{name}.hdr", 4096, 2048)[:1024]
        small = hdr(dl / name / f"{name}.hdr", 256, 128)[:64]
        lum = big @ LUM
        yy, xx = np.unravel_index(np.argsort(lum.ravel())[-40:], lum.shape)
        w = lum[yy, xx]
        ang = (xx + 0.5) / 4096 * 2 * np.pi
        az = np.arctan2((np.sin(ang) * w).sum(), (np.cos(ang) * w).sum()) % (2 * np.pi)
        el = np.pi / 2 - ((yy + 0.5) * w).sum() / w.sum() / 2048 * np.pi
        # expose so the average sky sits at 1
        k = 1 / np.median(lum[200:1000])
        top = 6.0
        enc = (np.clip(big * k, 0, top) / top) ** (1 / 2.4)
        enc = enc * 255 + np.random.default_rng(1).uniform(-0.5, 0.5, enc.shape)
        Image.fromarray(np.clip(enc.round(), 0, 255).astype(np.uint8)).save(OUT / f"sky_{key}.jpg", quality=90, subsampling=0)
        amb = np.clip(small * k, 0, 8)
        info[key] = dict(azimuth=round(float(az), 4), elevation=round(float(el), 4), top=top,
                         horizon=[round(float(x), 3) for x in np.median(big[960:1015] * k, axis=(0, 1))],
                         zenith=[round(float(x), 3) for x in np.median(big[:300] * k, axis=(0, 1))],
                         average=[round(float(x), 3) for x in amb.mean((0, 1))])
    (OUT / "skies.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


def textures():
    def im(a, m, size=1024):
        return Image.open(dl / a / f"{m}.jpg").convert("RGB").resize((size, size), Image.LANCZOS)
    for a, out in (("snow_02", "snow"), ("snow_01", "snow_rough")):
        n = np.asarray(im(a, "nor_gl")).astype(float)
        d = np.asarray(im(a, "Displacement").convert("L")).astype(float)
        lo, hi = np.percentile(d, [1, 99])
        n[..., 2] = np.clip((d - lo) / (hi - lo), 0, 1) * 255            # z is implied, so blue carries height
        Image.fromarray(n.astype(np.uint8)).save(OUT / f"{out}.jpg", quality=92, subsampling=0)
    for a, out, size in (("rock_face_03", "cliff", 1024), ("wood_planks", "wood", 1024), ("pine_bark", "bark", 512)):
        im(a, "Diffuse", size).save(OUT / f"{out}_col.jpg", quality=88)
        im(a, "nor_gl", size).save(OUT / f"{out}_nrm.jpg", quality=90, subsampling=0)
    im("scuba_suede", "nor_gl", 512).save(OUT / "fabric_nrm.jpg", quality=90, subsampling=0)
    tw = dl / "fir_tree_01/textures"
    c = Image.open(tw / "fir_tree_01_twig_diff_1k.png").convert("RGB")
    c.putalpha(Image.open(tw / "fir_tree_01_twig_alpha_1k.png").convert("L"))
    c.save(OUT / "twig.webp", quality=88, exact=True)


def bleed(rgb, a):
    """Carry edge colours outwards so mipmaps don't pull in black."""
    i = distance_transform_edt(a < 128, return_distances=False, return_indices=True)
    return rgb[tuple(i)]


def trees():
    parts = {}
    for v in range(4):
        z = np.load(work / f"near_{v}.npz")
        for p in ("twig", "bark"):
            f = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
            uv = z[f"{p}_uv"].astype(float)
            uv = np.stack([uv[:, 0], 1 - uv[:, 1]], 1)                   # glTF puts v = 0 at the top
            parts[f"{p}{v}"] = dict(pos=f(z[f"{p}_pos"]), nrm=f(z[f"{p}_nrm"]), uv=uv, ao=z[f"{p}_ao"], idx=z[f"{p}_idx"])
    sdf.write_glb(OUT / "trees.glb", parts)
    for kind in ("col", "nrm"):
        sheet = np.zeros((2048, 2048, 4), np.uint8)
        for v in range(4):
            for i in range(8):
                a = np.asarray(Image.open(work / f"far_{v}_{i}_col.png").getchannel("A").resize((256, 512), Image.BOX))
                im = np.asarray(Image.open(work / f"far_{v}_{i}_{kind}.png").convert("RGBA"))
                rgb = np.asarray(Image.fromarray(bleed(im[..., :3], im[..., 3])).resize((256, 512), Image.BOX))
                sheet[v * 512:(v + 1) * 512, i * 256:(i + 1) * 256] = np.dstack([rgb, a])
        if kind == "col":
            Image.fromarray(sheet).save(OUT / "trees_far.webp", quality=90, exact=True)
        else:
            Image.fromarray(sheet[..., :3]).save(OUT / "trees_far_nrm.jpg", quality=90, subsampling=0)


globals()[what]()
