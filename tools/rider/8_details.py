"""Adds what makes the rider look alive: a neck, hair that falls out from under the helmet, skin pores and creased cloth.

usage: 8_details.py PROJECT      (run after 7_assemble.py; it can be run again)
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree

import glb

PROJECT = Path(sys.argv[1])
ASSETS = PROJECT / "public/assets"
HEAD = np.array(next(b["at"] for b in json.load(open(PROJECT / "src/skier/rig.json"))["bones"] if b["name"] == "head"))
rng = np.random.default_rng(12)
meshes = glb.read(ASSETS / "rider.glb")


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


# --- neck: rings from inside the collar to inside the jaw -------------------------------------------------------


def make_neck():
    around, up = 48, 14
    angle = np.linspace(0, 2 * np.pi, around + 1)
    rings = []
    for y in np.linspace(1.445, 1.585, up):
        lean = 0.030 - 0.012 * smooth(1.44, 1.58, y)  # necks lean forwards
        x = np.sin(angle)
        z = -np.cos(angle)
        # two muscles run down from behind the ears to the notch between the collarbones
        muscle = 0.0045 * np.exp(-(((np.abs(np.arctan2(x, -z)) - 0.35 - 1.5 * smooth(1.42, 1.58, y)) / 0.24) ** 2))
        apple = 0.004 * np.exp(-((y - 1.515) / 0.014) ** 2 - (x / 0.18) ** 2) * (z < 0)
        r = 1 + (muscle + apple) / 0.058
        rings.append(np.stack([x * 0.0535 * r, np.full_like(x, y), lean + z * 0.058 * r], -1))
    v = np.array(rings)
    down, side = np.gradient(v, axis=0), np.gradient(v, axis=1)
    side[:, 0] = side[:, -1] = (v[:, 1] - v[:, -2]) / 2
    n = unit(np.cross(side, down)) * -1
    centre = v.mean(1, keepdims=True)
    n *= np.sign(((v - centre) * n).sum(-1, keepdims=True).mean())
    # borrow plain skin from below the jaw in the photo
    u = np.stack(np.meshgrid(np.linspace(0, 1, around + 1), np.linspace(0, 1, up)), -1)
    uv = np.stack([0.950 + 0.012 * u[..., 1], 0.49 + 0.02 * np.abs(u[..., 0] * 2 - 1)], -1)
    a = (np.arange(up - 1)[:, None] * (around + 1) + np.arange(around)).ravel()
    b = a + around + 1
    idx = np.concatenate([np.stack([a, a + 1, b], 1), np.stack([a + 1, b + 1, b], 1)])
    v, n = v.reshape(-1, 3), n.reshape(-1, 3)
    face = np.cross(v[idx[:, 1]] - v[idx[:, 0]], v[idx[:, 2]] - v[idx[:, 0]])
    if (face * n[idx[:, 0]]).sum() < 0:
        idx = idx[:, ::-1]
    return dict(POSITION=v - HEAD, NORMAL=n, TEXCOORD_0=uv.reshape(-1, 2), idx=idx)


# --- hair: ribbons that each carry a lock of painted strands ----------------------------------------------------

STEPS = 9
body = meshes["body"]
near_body = cKDTree(body["POSITION"])


def outside(p, gap):
    """Moves points out of the clothes, to `gap` above them."""
    distance, i = near_body.query(p)
    n = body["NORMAL"][i]
    depth = ((p - body["POSITION"][i]) * n).sum(-1)
    push = np.where((depth < gap) & (distance < 0.07), gap - depth, 0)
    return p + n * push[:, None]


def lock(root, first, length, curl, gap, wave):
    """A hanging strand: leaves the head in the direction `first`, then gives in to gravity."""
    p, d, out = root.copy(), unit(first), [root.copy()]
    phase = rng.uniform(0, 6.28, 3)
    for i in range(STEPS - 1):
        t = (i + 1) / (STEPS - 1)
        d = unit(d + np.array([0, -0.55, 0]) + curl * t + wave * np.sin(phase + t * 7))
        p = p + d * length / (STEPS - 1)
        q = outside(p[None], gap)[0]
        d = unit(q - out[-1])
        p = q
        out.append(p.copy())
    return np.array(out)


def ribbon(line, facing, width, column, tint):
    t = np.linspace(0, 1, STEPS)
    along = unit(np.gradient(line, axis=0))
    side = unit(np.cross(along, facing))
    normal = unit(np.cross(side, along))
    w = width * (0.75 + 0.35 * np.sin(np.pi * np.minimum(t * 1.4, 1))) * (1 - 0.55 * smooth(0.55, 1, t))
    # a slight arch across, so that it isn't flat
    rows = []
    for s in (-1, 0, 1):
        rows.append(line + side * (w * s / 2)[:, None] + normal * (0.0018 * (1 - abs(s))))
    v = np.stack(rows, 1)
    n = unit(normal[:, None] + side[:, None] * np.array([-0.55, 0, 0.55])[None, :, None])
    uv = np.stack([np.broadcast_to((column + np.array([0.02, 0.5, 0.98])) / 4, (STEPS, 3)), np.broadcast_to(1 - t[:, None], (STEPS, 3))], -1)
    colour = np.stack([np.broadcast_to(t[:, None], (STEPS, 3)), np.full((STEPS, 3), tint), np.full((STEPS, 3), rng.random())], -1)
    a = (np.arange(STEPS - 1)[:, None] * 3 + np.arange(2)).ravel()
    idx = np.concatenate([np.stack([a, a + 1, a + 3], 1), np.stack([a + 1, a + 4, a + 3], 1)])
    tangent = np.concatenate([np.repeat(along[:, None], 3, 1), np.ones((STEPS, 3, 1))], -1)
    return v.reshape(-1, 3), n.reshape(-1, 3), uv.reshape(-1, 2), colour.reshape(-1, 3), tangent.reshape(-1, 4), idx


def join(ribbons):
    parts, count = [[] for _ in range(6)], 0
    for r in ribbons:
        for k in range(5):
            parts[k].append(r[k])
        parts[5].append(r[5] + count)
        count += len(r[0])
    v, n, uv, colour, tangent, idx = (np.concatenate(p) for p in parts)
    return dict(POSITION=v - HEAD, NORMAL=n, TEXCOORD_0=uv, COLOR_0=colour, TANGENT=tangent, idx=idx)


def scalp(angle, y):
    """A point on the head; `angle` 0 is the face, positive to the right."""
    up = np.clip((y - 1.62) / 0.135, -1, 1)
    r = np.sqrt(np.maximum(0, 1 - up**2 * (up > 0)))
    return np.array([np.sin(angle) * 0.074 * r, y, 0.014 - np.cos(angle) * (0.098 if abs(angle) > np.pi / 2 else 0.112) * r])


def make_hair():
    ribbons = []
    # the back and the sides, in layers: the deepest first and longest
    for layer, (count, y0, length, lift) in enumerate([(46, 1.585, 0.165, 0.004), (44, 1.600, 0.150, 0.008), (40, 1.612, 0.125, 0.012)]):
        for i in range(count):
            across = (i + rng.uniform(0.1, 0.9)) / count * 2 - 1
            angle = np.pi + across * 1.62  # from behind one ear to behind the other
            root = scalp(angle, y0 + rng.normal(0, 0.006))
            facing = unit(np.array([np.sin(angle), 0.1, -np.cos(angle)]))
            root = root + facing * (lift + 0.002)
            curl = facing * rng.uniform(0.02, 0.22) + np.array([rng.normal(0, 0.10), 0, 0])
            behind = 0.5 - 0.5 * np.cos(angle)
            line = lock(root, facing * 0.35 + [0, -1, 0], length * rng.uniform(0.72, 1.1) * (0.72 + 0.28 * behind), curl, 0.004 + lift * 0.7, 0.10)
            ribbons.append(ribbon(line, facing, rng.uniform(0.015, 0.026), rng.integers(4), 0.55 + 0.2 * layer + rng.uniform(-0.12, 0.12)))
    # in front of the ears
    for side in (-1, 1):
        for i in range(9):
            angle = side * rng.uniform(1.12, 1.45)
            root = scalp(angle, 1.655 + rng.uniform(-0.01, 0.012))
            facing = unit(np.array([np.sin(angle), 0, -np.cos(angle)]))
            line = lock(root + facing * 0.004, facing * 0.2 + [0, -1, 0], rng.uniform(0.045, 0.085), facing * 0.05 + [0, 0, 0.12], 0.003, 0.06)
            ribbons.append(ribbon(line, facing, rng.uniform(0.008, 0.013), rng.integers(4), rng.uniform(0.6, 0.95)))
    # a fringe pushed to one side by the helmet
    for i in range(44):
        angle = -1.05 + 2.1 * (i + rng.random()) / 44
        root = scalp(angle, 1.700 + rng.uniform(-0.006, 0.006))
        facing = unit(np.array([np.sin(angle), 0.25, -np.cos(angle)]))
        sweep = np.array([0.9 + rng.normal(0, 0.25), 0, 0]) * (1 if angle > -0.35 else -1)
        line = lock(root + facing * 0.004, facing * 0.2 + sweep * 0.55 + [0, -1, 0], rng.uniform(0.046, 0.092), sweep * 0.16, 0.003, 0.08)
        # keep it on the forehead
        q = line - [0, 1.62, 0.014]
        r = np.sqrt((q[:, 0] / 0.0735) ** 2 + (q[:, 2] / 0.114) ** 2 + (np.maximum(q[:, 1], 0) / 0.15) ** 2)
        line[:, [0, 2]] = (q * np.maximum(1, 1.035 / r)[:, None])[:, [0, 2]] + [0, 0.014]
        ribbons.append(ribbon(line, facing, rng.uniform(0.012, 0.020), rng.integers(4), rng.uniform(0.6, 1.0)))
    return join(ribbons)


def paint_locks():
    """Four locks side by side, root at the top. Colour is the brightness of a strand, alpha its cover."""
    w, h = 256, 1024
    sheet = np.zeros((h, w * 4, 4))
    y = np.linspace(0, 1, h)
    x = np.arange(w)
    for k in range(4):
        light, cover = np.zeros((h, w)), np.zeros((h, w))
        for _ in range(150):
            at = rng.normal(0.5, 0.17)
            end = rng.uniform(0.62, 1.0)
            path = at + (0.5 - at) * 0.35 * y**2 + 0.030 * np.sin(y * rng.uniform(2, 6) + rng.uniform(0, 6.28)) * y + rng.normal(0, 0.05) * y**2
            size = rng.uniform(1.0, 2.6) * (1 - 0.7 * smooth(end - 0.35, end, y))
            a = np.clip(size[:, None] - np.abs(x[None] - (path * w)[:, None]), 0, 1) * (y < end)[:, None]
            shade = rng.uniform(0.35, 1.0)
            light = light * (1 - a) + shade * a
            cover = np.maximum(cover, a)
        light = np.where(cover > 0.02, light, nd.gaussian_filter(light, 6) / (nd.gaussian_filter(cover, 6) + 1e-3))
        cover *= 1 - 0.9 * smooth(0.40, 0.5, np.abs(x / w - 0.5))[None]
        sheet[:, k * w : (k + 1) * w, :3] = light[..., None]
        sheet[:, k * w : (k + 1) * w, 3] = cover
    Image.fromarray((np.clip(sheet, 0, 1) * 255).astype("u1"), "RGBA").resize((512, 512), 3).save(ASSETS / "rider/locks.webp", quality=90, exact=True)


# --- textures ---------------------------------------------------------------------------------------------------


def save_normals(height, strength, path, extra=None):
    """Red and green tilt, blue is `extra` (default: how high each point is)."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2 * strength
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / 2 * strength
    n = unit(np.stack([-dx, -dy, np.ones_like(dx)], -1))
    third = (height - height.min()) / np.ptp(height) if extra is None else extra
    rgb = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, third], -1)
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype("u1")).save(path, quality=92)


def noise(n, scale, stretch=1.0):
    """Smooth noise that repeats, with details about `scale` pixels big."""
    a = nd.gaussian_filter(rng.standard_normal((n, n)), (scale, scale * stretch), mode="wrap")
    return a / a.std()


def make_creases():
    """The way a crisp shell fabric creases: flat facets that meet in sharp soft-shouldered ridges."""
    n = 1024
    y, x = np.mgrid[0:n, 0:n].astype(float)
    height = np.zeros((n, n))
    for cells, amount in ((5, 1.0), (11, 0.45), (23, 0.18)):
        points = rng.random((cells * cells, 2)) * n
        tiled = np.concatenate([points + [i * n, j * n] for i in (-1, 0, 1) for j in (-1, 0, 1)])
        bend = n / cells * 0.35
        at = np.stack([y + noise(n, 60) * bend * 0.4, x + noise(n, 60) * bend * 0.4], -1).reshape(-1, 2)
        d, i = cKDTree(tiled).query(at, k=2)
        ridge = (d[:, 1] - d[:, 0]).reshape(n, n) / (n / cells)
        slope = rng.normal(0, 1, (cells * cells, 2))[i[:, 0] % (cells * cells)]
        facet = ((at - tiled[i[:, 0]]) * slope).sum(1).reshape(n, n) / (n / cells)
        fold = np.exp(-ridge / 0.10)
        height += amount * (nd.gaussian_filter(facet, 5, mode="wrap") * 0.35 + nd.gaussian_filter(fold, 3, mode="wrap") * 0.5 * np.sign(noise(n, 70)) * smooth(-0.3, 1.0, noise(n, 50)))
    height += 0.10 * noise(n, 26) + 0.02 * noise(n, 7)
    save_normals(height, 26, ASSETS / "rider/creases.webp")


def make_pores():
    """A tile of skin, about 3 cm across: pores, and the fine lines that connect them."""
    n = 512
    points = rng.random((2600, 2)) * n
    tiled = np.concatenate([points + [i * n, j * n] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    y, x = np.mgrid[0:n, 0:n].astype(float)
    d, _ = cKDTree(tiled).query(np.stack([y, x], -1).reshape(-1, 2), k=2)
    d = d.reshape(n, n, 2)
    pores = -np.exp(-((d[..., 0] / 2.1) ** 2))
    lines = np.minimum((d[..., 1] - d[..., 0]) / 5, 1) * 0.55
    height = nd.gaussian_filter(pores + lines, 0.8, mode="wrap") + 0.16 * noise(n, 9)
    save_normals(height, 1.5, ASSETS / "rider/pores.webp")


# --- repairs to the scan ----------------------------------------------------------------------------------------


def soften(values, idx, rounds):
    """Averages every point with its neighbours, `rounds` times. Points in the same place count as one."""
    _, same = np.unique(np.round(body["POSITION"] * 1e5).astype(np.int64), axis=0, return_inverse=True)
    same = same.ravel()
    count = same.max() + 1
    edges = np.unique(np.sort(np.concatenate([same[idx[:, [0, 1]]], same[idx[:, [1, 2]]], same[idx[:, [2, 0]]]]), 1), axis=0)
    a, b = np.concatenate([edges, edges[:, ::-1]]).T
    neighbours = np.bincount(a, minlength=count)
    v = np.bincount(same, values, count) / np.bincount(same, minlength=count)
    for _ in range(rounds):
        v = 0.5 * v + 0.5 * np.bincount(a, v[b], count) / np.maximum(neighbours, 1)
    return v[same]


def repair():
    """Only the first time: the second number of TEXCOORD_1 marks a file that has been repaired."""
    shade = body["COLOR_0"].copy()
    seam = body["TEXCOORD_1"].copy()
    if seam[:, 1].max() == 0:
        seam[:, 1] = 1
        # holes in the scan left dark specks; real folds are bigger than those
        shade[:, 0] = np.maximum(soften(shade[:, 0], body["idx"], 14), shade[:, 0] * 0.6 + 0.4 * soften(shade[:, 0], body["idx"], 60))
        body["COLOR_0"], body["TEXCOORD_1"] = shade, seam
        # the neck warmer goes in under the jacket instead of poking out through it
        for name in ("buff", "mask"):
            v = meshes[name]["POSITION"].copy() + HEAD
            tuck = 1 - 0.17 * smooth(1.474, 1.446, v[:, 1])
            v[:, 0] *= tuck
            v[:, 2] = 0.030 + (v[:, 2] - 0.030) * tuck
            meshes[name]["POSITION"] = v - HEAD


repair()
meshes["neck"] = make_neck()
meshes["locks"] = make_hair()
glb.write(ASSETS / "rider.glb", meshes)
paint_locks()
make_creases()
make_pores()
for name in ("neck", "locks"):
    print(name, len(meshes[name]["idx"]), "triangles")
